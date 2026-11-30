/* Derivativos de bitcoin e ether (seção das páginas #/cripto/BTC e #/cripto/ETH), desde 30/11/2026. API pública da
 * Deribit, sem chave: índice de volatilidade DVOL, curva de futuros, funding do perpétuo e opções em aberto.
 * - O histórico (DVOL e funding) vem de historico/cripto-derivativos/<MOEDA>.json (scripts/cripto-derivativos.mjs, noite).
 * - A foto de agora (curva, opções) é pedida à Deribit no navegador e montada por `resumo`, a MESMA função que a rodada
 *   da noite usa; sem resposta, fica a foto do arquivo, com a hora dela.
 * - Futuro e perpétuo da Deribit são inversos: o em aberto vem em DÓLARES. Opção vem em MOEDA. Não somar os dois.
 * Ideia do provedor deribit do OpenBB (github.com/OpenBB-finance/OpenBB, Apache License 2.0), sem código copiado.
 * Sem export: deixa tudo em PrismaDeribit. Testes em tests/cripto-derivativos.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const MOEDAS = ['BTC', 'ETH'];
  const API = 'https://www.deribit.com/api/v2/public';
  const MES = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  /** "25DEC26" -> "2026-12-25" (a Deribit vence às 8h UTC). */
  function dataDe(v) {
    const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(String(v || ''));
    return m && MES[m[2]] ? `20${m[3]}-${String(MES[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  }
  const anosAte = (venc, em) => (Date.parse(`${venc}T08:00:00Z`) - em) / (365 * 864e5);
  /** A dor máxima: o preço de vencimento, entre os strikes, em que as opções em aberto valeriam menos. */
  function dorMaxima(linhas) {
    let melhor = null;
    for (const { k } of linhas) {
      const v = linhas.reduce((s, x) => s + x.c * Math.max(0, k - x.k) + x.p * Math.max(0, x.k - k), 0);
      if (!melhor || v < melhor.v) melhor = { k, v };
    }
    return melhor?.k ?? null;
  }
  /** A foto: curva de futuros, perpétuo e opções por vencimento e por strike do vencimento com mais em aberto. */
  function resumo(futuros, opcoes, indice, em) {
    if (!fin(indice) || !(indice > 0)) return null;
    const curva = []; let perp = null;
    for (const f of futuros || []) {
      const v = /^[A-Z]+-(.+)$/.exec(f.instrument_name || '')?.[1];
      if (v === 'PERPETUAL') { perp = { preco: f.mark_price, aberto: f.open_interest, vol: f.volume_usd, f8: fin(f.funding_8h) ? f.funding_8h : null }; continue; }
      const d = dataDe(v); if (!d || !fin(f.mark_price)) continue;
      const a = anosAte(d, em); if (a <= 0) continue;
      const dif = f.mark_price / indice - 1;
      // A poucos dias do vencimento a taxa anualizada explode por centavos: só a partir de uma semana.
      curva.push({ d, preco: f.mark_price, aberto: f.open_interest || 0, dif, aa: a >= 7 / 365 ? (1 + dif) ** (1 / a) - 1 : null });
    }
    curva.sort((x, y) => x.d.localeCompare(y.d));
    const venc = new Map(); let calls = 0; let puts = 0; let vc = 0; let vp = 0;
    for (const o of opcoes || []) {
      const m = /^[A-Z]+-(\w+)-([\d.]+)-([CP])$/.exec(o.instrument_name || ''); const d = m && dataDe(m[1]);
      if (!d || anosAte(d, em) <= 0) continue;
      const q = o.open_interest || 0; const c = m[3] === 'C'; const k = Number(m[2]);
      if (c) { calls += q; vc += o.volume || 0; } else { puts += q; vp += o.volume || 0; }
      if (!venc.has(d)) venc.set(d, { d, c: 0, p: 0, strikes: new Map() });
      const v = venc.get(d); v[c ? 'c' : 'p'] += q;
      if (!v.strikes.has(k)) v.strikes.set(k, { k, c: 0, p: 0, iv: null });
      const s = v.strikes.get(k); s[c ? 'c' : 'p'] += q; if (fin(o.mark_iv) && (c ? k >= indice : k < indice)) s.iv = o.mark_iv;
    }
    const lista = [...venc.values()].sort((a, b) => a.d.localeCompare(b.d));
    const principal = lista.reduce((a, b) => (!a || b.c + b.p > a.c + a.p ? b : a), null);
    const r1 = (x) => Number(x.toFixed(1));
    const strikes = principal ? [...principal.strikes.values()].sort((a, b) => a.k - b.k).filter((s) => s.c + s.p > 0).map((s) => ({ k: s.k, c: r1(s.c), p: r1(s.p), iv: s.iv })) : [];
    return { em, indice, perp, curva, opcoes: lista.length ? { calls: r1(calls), puts: r1(puts), vc: r1(vc), vp: r1(vp), venc: lista.map((v) => ({ d: v.d, c: r1(v.c), p: r1(v.p) })), principal: { d: principal.d, c: r1(principal.c), p: r1(principal.p), strikes, dor: dorMaxima(strikes) } } : null };
  }
  /** Os strikes perto do preço, no máximo `n`: o gráfico de 60 strikes não se lê. */
  function strikesPerto(strikes, preco, n) {
    const xs = [...strikes].sort((a, b) => Math.abs(Math.log(a.k / preco)) - Math.abs(Math.log(b.k / preco)));
    const tot = (s) => s.c + s.p; const perto = xs.filter((s) => s.k > preco * 0.4 && s.k < preco * 2.2);
    return (perto.length > n ? [...perto].sort((a, b) => tot(b) - tot(a)).slice(0, n) : perto).sort((a, b) => a.k - b.k);
  }
  /** Funding de cada dia em taxa: a soma das 24 taxas de uma hora. `[[ms, taxa1h]]` -> [[data, soma]]. */
  function fundingPorDia(horas) {
    const m = new Map();
    for (const [t, v] of horas) if (fin(v)) { const d = new Date(t).toISOString().slice(0, 10); const x = m.get(d) || [0, 0]; x[0] += v; x[1] += 1; m.set(d, x); }
    return [...m].filter(([, x]) => x[1] >= 20).sort((a, b) => a[0].localeCompare(b[0])).map(([d, x]) => [d, Number(x[0].toFixed(8))]);
  }
  const jsonDe = (url, ms = 12000) => fetch(url, { signal: AbortSignal.timeout(ms) }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.result ?? null).catch(() => null);
  async function fotoDeAgora(s) {
    const [f, o, i] = await Promise.all([jsonDe(`${API}/get_book_summary_by_currency?currency=${s}&kind=future`), jsonDe(`${API}/get_book_summary_by_currency?currency=${s}&kind=option`), jsonDe(`${API}/get_index_price?index_name=${s.toLowerCase()}_usd`)]);
    return f && o && i ? resumo(f, o, i.index_price, Date.now()) : null;
  }

  /** A seção, posta antes de `alvo`. */
  async function montar({ s, alvo, vivo, dd }) {
    if (!MOEDAS.includes(s) || !alvo) return;
    const { G, $, $$, esc, num, css, dataBr, aoSair } = dd;
    const arq = await fetch(`/historico/cripto-derivativos/${s}.json`).then((r) => (r.ok ? r.text() : null)).then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
    if (!vivo() || !alvo.isConnected || document.getElementById('cr-deriv')) return;
    let foto = arq?.foto || null;
    if (!arq && !(foto = await fotoDeAgora(s))) return;
    if (!vivo() || !alvo.isConnected || document.getElementById('cr-deriv')) return;
    alvo.insertAdjacentHTML('beforebegin', `<section id="cr-deriv" class="mq"><h2 class="titulo-secao" style="margin:34px 0 14px">Volatilidade, futuros e opções</h2><div class="mq-lads" id="dr-lads"></div>
      <div class="mq-grade2" style="margin-top:18px"><section class="card"><div class="card-cab"><div><h3 class="card-titulo">Volatilidade esperada (DVOL)</h3><p class="card-sub">O que as opções embutem para os próximos 30 dias, em % ao ano</p></div><div class="seg" id="dr-dv-s"><button type="button" data-n="365" class="on">1A</button><button type="button" data-n="99999">Tudo</button></div></div><div class="card-corpo"><div class="grafico" id="dr-dv"></div><div id="dr-dv-f"></div></div></section>
      <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Funding do contrato perpétuo</h3><p class="card-sub">Quanto o comprado pagou ao vendido por dia, em % (negativo: o vendido pagou)</p></div></div><div class="card-corpo"><div class="grafico" id="dr-fu"></div><div id="dr-fu-f"></div></div></section></div>
      <div class="mq-grade2"><section class="card"><div class="card-cab"><div><h3 class="card-titulo">Opções em aberto por preço de exercício</h3><p class="card-sub" id="dr-op-s"></p></div></div><div class="card-corpo"><div id="dr-op"></div></div></section>
      <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Curva de futuros</h3><p class="card-sub">Preço de cada vencimento contra o índice à vista</p></div></div><div class="card-corpo"><div id="dr-cv"></div></div></section></div></section>`);
    const pct = (v, c = 1, sinal) => (fin(v) ? `${sinal && v > 0 ? '+' : ''}${num(v * 100, c)}%` : '—');
    const usd = (v) => (v >= 1e9 ? `US$ ${num(v / 1e9, 2)} bi` : `US$ ${num(v / 1e6, v < 1e7 ? 1 : 0)} mi`);
    const qtd = (v) => `${num(v, v >= 1e3 ? 0 : 1)}`;
    const hora = (ms) => `${new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} às ${new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h')}`;
    const lad = (r, v, sub) => `<div class="mq-lad"><span class="mq-lad-rot">${r}</span><b class="mq-lad-val">${v}</b>${sub ? `<span class="mq-lad-sub">${sub}</span>` : ''}</div>`;
    const paradas = []; aoSair(() => paradas.forEach((f) => f?.()));
    const dv = arq?.dvol || []; const fu = arq?.funding || [];
    const pintarFoto = () => {
      if (!$('#dr-lads')) return;
      const f = foto; const ult = dv.at(-1);
      const f30 = fu.slice(-30); const ano = f30.length >= 20 ? (f30.reduce((a, x) => a + x[1], 0) / f30.length) * 365 : null;
      const longo = f?.curva?.filter((x) => fin(x.aa)).reduce((a, b) => (!a || b.aberto > a.aberto ? b : a), null);
      $('#dr-lads').innerHTML = [ult ? lad('DVOL', `${num(ult[1], 1)}%`, `fechamento de ${dataBr(ult[0])}`) : '', longo ? lad('Futuro mais carregado', pct(longo.aa, 1, true), `ao ano até ${dataBr(longo.d)}`) : '', fin(ano) ? lad('Funding em 30 dias', pct(ano, 1, true), 'anualizado') : '', f?.perp ? lad('Em aberto no perpétuo', usd(f.perp.aberto)) : '', f?.opcoes ? lad('Opções em aberto', `${qtd(f.opcoes.calls + f.opcoes.puts)} ${s}`, usd((f.opcoes.calls + f.opcoes.puts) * f.indice)) : '', f?.opcoes && f.opcoes.calls ? lad('Puts por call', num(f.opcoes.puts / f.opcoes.calls, 2), 'contratos em aberto') : ''].join('');
      const fonte = f ? `Fonte: Deribit, API pública, ${hora(f.em)} de Brasília.` : '';
      if (f?.curva?.length) {
        const mx = Math.max(...f.curva.map((x) => Math.abs(x.dif)), 0.001);
        $('#dr-cv').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab dr-tab"><thead><tr><th>Vencimento</th><th class="num">Preço</th><th class="num">Contra o à vista</th><th class="num">Ao ano</th><th class="num mq-esconde">Em aberto</th></tr></thead><tbody>${f.curva.map((x) => `<tr><td>${dataBr(x.d)}</td><td class="num">${num(x.preco, 0)}</td><td class="num"><span class="dr-b" style="--l:${((Math.abs(x.dif) / mx) * 100).toFixed(0)}%">${pct(x.dif, 2, true)}</span></td><td class="num">${pct(x.aa, 1, true)}</td><td class="num mq-esconde">${usd(x.aberto)}</td></tr>`).join('')}</tbody></table></div><p class="mq-fonte">Índice à vista da Deribit: US$ ${num(f.indice, 0)}. A taxa ao ano só sai a partir de uma semana do vencimento. ${fonte}</p>`;
      } else $('#dr-cv').innerHTML = '<p class="mudo">Sem a curva agora.</p>';
      const p = f?.opcoes?.principal;
      if (p?.strikes?.length) {
        const xs = strikesPerto(p.strikes, f.indice, 16); const mx = Math.max(...xs.flatMap((x) => [x.c, x.p]), 1);
        const acima = xs.findIndex((x) => x.k >= f.indice);
        $('#dr-op-s').textContent = `Vencimento de ${dataBr(p.d)}, o que tem mais contratos, em ${s}`;
        $('#dr-op').innerHTML = `<div class="dr-esc"><div class="dr-l dr-cab"><span>Venda (put)</span><b>US$</b><span>Compra (call)</span></div>${xs.map((x, i) => `${i === acima ? `<div class="dr-agora"><span>à vista US$ ${num(f.indice, 0)}</span></div>` : ''}<div class="dr-l" title="${num(x.k, 0)}: ${qtd(x.p)} puts e ${qtd(x.c)} calls"><span class="dr-p"><em>${qtd(x.p)}</em><i style="width:${((x.p / mx) * 70).toFixed(1)}%"></i></span><b>${num(x.k, 0)}</b><span class="dr-c"><i style="width:${((x.c / mx) * 70).toFixed(1)}%"></i><em>${qtd(x.c)}</em></span></div>`).join('')}</div><p class="mq-fonte">No vencimento: ${qtd(p.p)} puts e ${qtd(p.c)} calls (${num(p.c ? p.p / p.c : 0, 2)} put por call)${xs.length < p.strikes.length ? `; o gráfico mostra ${xs.length} dos ${p.strikes.length} preços de exercício` : ''}. Preço em que as opções em aberto valeriam menos no vencimento: US$ ${num(p.dor, 0)}. Contratos em aberto dizem onde há posição, não de que lado está quem a tem. ${fonte}</p>`;
      } else { $('#dr-op').innerHTML = '<p class="mudo">Sem as opções agora.</p>'; }
    };
    let n = 365; let pararDv = null;
    const pintarDv = () => { pararDv?.(); const x = dv.slice(-n); if (x.length < 2) { $('#dr-dv').innerHTML = '<p class="mudo">O histórico ainda não saiu. Ele é refeito toda noite.</p>'; return; } pararDv = G.linha($('#dr-dv'), { datas: x.map((y) => y[0]), series: [{ nome: 'DVOL', cor: css('--cobalto'), valores: x.map((y) => y[1]), area: true }], altura: 250, fmtY: (v) => num(v, 0), fmtDica: (v) => `${num(v, 1)}%` }); $('#dr-dv-f').innerHTML = `<p class="mq-fonte">De ${dataBr(x[0][0])} a ${dataBr(x.at(-1)[0])}: mínima de ${num(Math.min(...x.map((y) => y[1])), 1)}% e máxima de ${num(Math.max(...x.map((y) => y[1])), 1)}%. Fonte: Deribit, fechamento diário às 21h de Brasília.</p>`; };
    pintarDv(); paradas.push(() => pararDv?.());
    $('#dr-dv-s').addEventListener('click', (ev) => { const b = ev.target.closest('[data-n]'); if (!b) return; n = Number(b.dataset.n); $$('#dr-dv-s button').forEach((x) => x.classList.toggle('on', x === b)); pintarDv(); });
    if (fu.length > 1) {
      paradas.push(G.linha($('#dr-fu'), { datas: fu.map((x) => x[0]), series: [{ nome: 'Funding do dia', cor: css('--e1'), valores: fu.map((x) => x[1] * 100), area: false }], altura: 250, fmtY: (v) => num(v, 3), fmtDica: (v) => `${num(v, 4)}%`, linhaRef: { valor: 0, rotulo: '0' } }));
      $('#dr-fu-f').innerHTML = `<p class="mq-fonte">Soma das taxas de cada hora do dia (UTC) do ${s}-PERPETUAL, de ${dataBr(fu[0][0])} a ${dataBr(fu.at(-1)[0])}. Fonte: Deribit.</p>`;
    } else $('#dr-fu').innerHTML = '<p class="mudo">O histórico ainda não saiu. Ele é refeito toda noite.</p>';
    pintarFoto();
    if (arq) { const nova = await fotoDeAgora(s); if (vivo() && nova) { foto = nova; pintarFoto(); } }
  }
  raiz.PrismaDeribit = { MOEDAS, API, dataDe, dorMaxima, resumo, strikesPerto, fundingPorDia, montar };
})(typeof window !== 'undefined' ? window : globalThis);
