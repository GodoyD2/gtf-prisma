/*
 * Prisma Trader · FIIs e ETFs (desde 24/11/2026). Pedido do dono: "pq tem papéis que não estão no modo trader? etfs e
 * fiis", e sobre os painéis: "não precisa tirar do painel as coisas, é só quando for FIIs, substituir por outra coisa
 * automaticamente.. vacância, etc.".
 *
 * - DE ONDE VÊM: não estão no pacote do dia (window.PRISMA). Vêm das listas das seções do site: historico/fii/lista.json
 *   (scripts/fii-dados.mjs) e historico/etfs/lista.json mais os BDRs de ETF de historico/etfs/fora.json. Entram no MESMO
 *   EMP do Trader, com tipo 'fii' ou 'etf' e a linha da lista em `fundo`: busca, listas, cabeçalho, gráfico (velas de
 *   historico/velas, 5 min e 1 h do Yahoo) e preço ao vivo valem para eles pelo caminho das ações. Os ETFs americanos
 *   (em dólar, sem pregão na B3) ficam na página de ETFs do site.
 * - O QUE MUDA é o conteúdo. No trilho, o FII mostra o Raio-X da página dele no site (PrismaFii.analise, research/fii.js:
 *   renda, regularidade, preço e patrimônio, imóveis e vacância, o que o fundo tem, dívida, tamanho; fato contra os pares,
 *   nunca compra ou venda) e a cotação; o ETF, o fundo, os retornos, o risco e os rendimentos. Na doca, no lugar de opções,
 *   aluguel, resultados e comunicados: rendimentos, imóveis, VP e P/VP, composição e ficha (FII); retornos, rendimentos e
 *   ficha (ETF). Nada é recalculado aqui além de juntar, fora a faixa de 52 semanas e a volatilidade do FII, que a lista
 *   dele não traz e saem das velas do gráfico.
 */
(function (raiz) {
  'use strict';
  const PP = raiz.PP;
  if (!PP) return;
  const { EMP, P, fin, num, brl, pct, grande, dataBr, mesAno, cls, delta, esc, baixarJson } = PP;
  const F = () => raiz.PrismaFii || {};

  const TIPO_FII = { tijolo: 'Tijolo', papel: 'Papel', fof: 'Fundo de fundos', hibrido: 'Híbrido', desenv: 'Desenvolvimento' };
  const GRUPO_ETF = { rv: 'ETF de renda variável', cripto: 'ETF de cripto', bdr: 'BDR de ETF' };
  const ehFundo = (e) => !!e?.fundo;
  const cnpjFmt = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : (s || '—'); };
  const sinal = (v, c = 1) => `<b class="${cls(v)}">${pct(v, c, true)}</b>`;

  /* ---------------------------------------------------------------- as listas */
  let listaFii = null; let rendDesde = null; let pronto = null;
  /** Lê as listas uma vez e põe cada fundo no EMP e na busca. Falha de rede: o Trader segue com ações e BDRs. */
  function carregar() {
    if (pronto) return pronto;
    pronto = Promise.all([baixarJson('/historico/fii/lista.json'), baixarJson('/historico/etfs/lista.json'), baixarJson('/historico/etfs/fora.json')])
      .then(([fii, etf, fora]) => {
        const busca = P.busca || (P.busca = []);
        const pos = (x) => fin(x) && x > 0;
        // Código que já é papel do pacote (ação, unit, BDR) não é trocado.
        const novo = (t, x) => { if (!t || EMP[t] || !pos(x.preco)) return; EMP[t] = x; busca.push({ t, n: x.n, s: x.sg }); };
        if (Array.isArray(fii?.fiis)) {
          listaFii = fii; rendDesde = fii.rendDesde || null;
          for (const f of fii.fiis) {
            const tipo = TIPO_FII[f.tipo] || 'FII';
            novo(f.t, { t: f.t, n: f.n, tipo: 'fii', fundo: f, preco: f.preco, precoEm: f.ate, ret: { d1: f.d1, a1: f.ret12 }, liq: f.giro, sg: f.seg && f.seg !== tipo ? `${tipo} · ${f.seg}` : tipo });
          }
        }
        const etfs = [...(Array.isArray(etf?.etfs) ? etf.etfs : []), ...(Array.isArray(fora?.bdrs) ? fora.bdrs.map((b) => ({ ...b, g: 'bdr' })) : [])];
        for (const x of etfs) {
          if (x.g === 'eua') continue;
          // `ret` é cópia: o preço ao vivo escreve em EMP[t].ret, e a linha da lista fica como veio.
          novo(x.t, { t: x.t, n: x.n, tipo: 'etf', fundo: x, preco: x.preco, precoEm: x.dataPreco, ret: { ...(x.ret || {}) }, liq: x.liq, risco: x.risco || null, sg: GRUPO_ETF[x.g] || 'ETF' });
        }
        return true;
      })
      .catch(() => false);
    return pronto;
  }
  const doTipo = (tipo) => Object.values(EMP).filter((e) => e.tipo === tipo && ehFundo(e)).sort((a, b) => (b.liq || 0) - (a.liq || 0)).map((e) => e.t);
  PP.LISTAS.fii = { rot: 'FIIs', papeis: () => doTipo('fii') };
  PP.LISTAS.etf = { rot: 'ETFs', papeis: () => doTipo('etf') };
  /** "fii" ou "etf" na busca: os mais negociados do tipo, como no site. */
  function buscarTipo(z, n) {
    const tipo = /^fiis?$/.test(z) ? 'fii' : /^etfs?$/.test(z) ? 'etf' : null;
    return tipo ? doTipo(tipo).slice(0, n).map((t) => ({ t, n: EMP[t].n, s: EMP[t].sg })) : null;
  }

  /* ---------------------------------------------------------------- detalhe de um fundo */
  // O arquivo do FII (informes da CVM, imóveis, rendimentos) e as velas do gráfico (as mesmas, pelo cache do baixarJson).
  const pedidos = new Map(); const prontos = new Map();
  function detalhe(t) {
    if (!pedidos.has(t)) {
      const e = EMP[t];
      const p = Promise.all([
        e?.tipo === 'fii' ? baixarJson(`/historico/fii/${encodeURIComponent(t)}.json`) : null,
        PP.diarioDe(t).catch(() => null),
      ]).then(([arq, dia]) => {
        const det = { fii: arq || null, serie: dia?.d?.length ? dia : null };
        if (e && !e.risco && det.serie) e.risco = riscoDaSerie(det.serie);
        prontos.set(t, det);
        return det;
      });
      pedidos.set(t, p);
    }
    return pedidos.get(t);
  }
  const det = (t) => prontos.get(t) || null;
  /** Faixa de 52 semanas, volatilidade de um ano e média de 200 pregões, das velas (o FII não traz na lista). */
  function riscoDaSerie(s) {
    const n = s.c.length;
    if (n < 60) return null;
    const i0 = Math.max(0, n - 252);
    let max52 = -Infinity; let min52 = Infinity;
    for (let i = i0; i < n; i++) {
      const h = fin(s.h?.[i]) ? s.h[i] : s.c[i]; const l = fin(s.l?.[i]) ? s.l[i] : s.c[i];
      if (fin(h) && h > max52) max52 = h; if (fin(l) && l > 0 && l < min52) min52 = l;
    }
    const r = [];
    for (let i = Math.max(1, i0); i < n; i++) if (s.c[i] > 0 && s.c[i - 1] > 0) r.push(Math.log(s.c[i] / s.c[i - 1]));
    const m = r.reduce((a, b) => a + b, 0) / (r.length || 1);
    const vol1a = r.length > 20 ? Math.sqrt((r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * 252) : null;
    const ult = s.c.slice(-200).filter(fin);
    return { max52: fin(max52) ? max52 : null, min52: fin(min52) ? min52 : null, vol1a, mm200: ult.length >= 150 ? ult.reduce((a, b) => a + b, 0) / ult.length : null };
  }
  /** Rendimentos do fundo como [data com, valor, pagamento, tipo] (o ETF guarda [data com, pagamento, valor, tipo]). */
  function rendimentos(e) {
    if (e?.tipo === 'fii') return det(e.t)?.fii?.rend?.lista || [];
    return (e?.fundo?.rend?.lista || []).map(([com, pag, v, tipo]) => [com, v, pag, tipo]);
  }
  /** As marcas de provento do gráfico (letra D), pela data com, como as do dividendo das ações. */
  async function eventos(t) {
    const e = EMP[t];
    if (!ehFundo(e)) return [];
    await detalhe(t);
    return rendimentos(e).filter(([com, v]) => com && fin(v) && v > 0)
      .map(([com, v, , tipo]) => ({ data: com, tipo: 'prov', titulo: `${tipo === 'restituicao' ? 'Restituição de capital' : 'Rendimento'} de ${brl(v, v < 1 ? 4 : 2)} por cota (data com)`, link: null }));
  }

  /* ---------------------------------------------------------------- linha da lista: a linha fina do mês */
  // Sem série no pacote do dia: os últimos 23 fechamentos de historico/precos/<T>.json, só das linhas que estão na lista
  // aberta (até 40, quatro pedidos por vez), uma vez por visita.
  const filaSp = new Set(); let ativosSp = 0;
  function sparks(ts, aoChegar) {
    for (const t of ts) { if (filaSp.size >= 40) break; if (ehFundo(EMP[t]) && !EMP[t].sp) filaSp.add(t); }
    const proximo = () => {
      while (ativosSp < 4 && filaSp.size) {
        const t = filaSp.values().next().value; filaSp.delete(t); ativosSp++;
        baixarJson(`/historico/precos/${encodeURIComponent(t)}.json`)
          .then((a) => { if (EMP[t]) { EMP[t].sp = (a?.c || []).filter(fin).slice(-23); aoChegar?.(t); } })
          .finally(() => { ativosSp--; proximo(); });
      }
    };
    proximo();
  }

  /* ---------------------------------------------------------------- cabeçalho */
  const chip = (rot, val, titulo = '') => `<span class="cp-chip"${titulo ? ` title="${esc(titulo)}"` : ''}><span class="cp-fonte">${rot}</span><b>${val}</b></span>`;
  function cabecalho(e, { grande: g = true, link = false } = {}) {
    const f = e.fundo;
    const tipo = e.tipo === 'fii' ? 'FII' : f.g === 'bdr' ? 'BDR de ETF' : 'ETF';
    const id = `<div class="cp-t">${esc(e.t)}<span class="cp-tipo">${tipo}</span></div><div class="cp-n" title="${esc(f.oficial || e.n)}">${esc(e.n)} · ${esc(e.sg)}</div>`;
    const href = `/research/#/${e.tipo === 'fii' ? 'fii' : 'etf'}/${encodeURIComponent(e.t)}`;
    let chips = '';
    if (e.tipo === 'fii') {
      chips = [
        fin(f.dy12) ? chip('DY 12m', pct(f.dy12, 1), `Rendimentos com data com nos últimos 12 meses sobre o fechamento de ${dataBr(f.ate)}`) : chip('Rendimentos', 'sem dado'),
        fin(f.pvp) ? chip('P/VP', num(f.pvp, 2), `Valor patrimonial de ${brl(f.vp, 2)} por cota, informe de ${mesAno(f.vpMes)}`) : '',
        fin(f.vac) && f.nImoveis ? chip('Vacância', pct(f.vac, 1), 'Vacância física pela área, do informe trimestral da CVM')
          : f.ultRend ? chip('Último', brl(f.ultRend.v, 2), `Com em ${dataBr(f.ultRend.com)}`) : '',
      ].join('');
    } else {
      const r12 = f.rend?.n12m ? f.rend.soma12m / f.preco : null;
      chips = [
        fin(f.pl) ? chip('Patrimônio', grande(f.pl), `Em ${dataBr(f.plEm)}`) : '',
        fin(f.ret?.a1) ? chip('12 meses', `<span class="${cls(f.ret.a1)}">${pct(f.ret.a1, 1, true)}</span>`, 'Só o preço, sem rendimento') : '',
        fin(r12) && r12 > 0 ? chip('Rendimento 12m', pct(r12, 1), 'Rendimentos com data com em 12 meses sobre o preço, brutos') : '',
      ].join('');
    }
    return `<div class="cp">
      ${PP.logo(e.t, g ? 34 : 26)}
      ${link ? `<a class="cp-id cp-ir" href="${href}" title="Abrir a página completa de ${esc(e.t)} no site">${id}</a>` : `<div class="cp-id">${id}</div>`}
      <div class="cp-p"><b>${brl(e.preco)}</b><span>${delta(e.ret?.d1, 2)}</span></div>
      <div class="cp-chips">${chips}</div>
    </div>`;
  }

  /* ---------------------------------------------------------------- trilho */
  /** Régua do Raio-X do site: do 5º ao 95º percentil dos pares, a mediana e o fundo. */
  function regua(r, t) {
    if (!r || !fin(r.min) || !fin(r.max) || !(r.max > r.min) || !fin(r.atual)) return '';
    const x = (v) => `${(Math.max(0, Math.min(1, (v - r.min) / (r.max - r.min))) * 100).toFixed(1)}%`;
    return `<div class="fx-reg"><i class="fx-reg-t"></i>${fin(r.mediana) ? `<i class="fx-reg-m" style="left:${x(r.mediana)}" title="Mediana ${esc(r.fmt(r.mediana))}"></i>` : ''}<i class="fx-reg-a" style="left:${x(r.atual)}" title="${esc(t)} ${esc(r.fmt(r.atual))}"></i></div>
      <div class="fx-reg-pe"><span>${esc(r.fmt(r.min))}</span>${fin(r.mediana) ? `<span>mediana ${esc(r.fmt(r.mediana))}</span>` : ''}<span>${esc(r.fmt(r.max))}</span></div>`;
  }
  function faixa52(e) {
    const r = e.risco;
    if (!r || !fin(r.max52) || !fin(r.min52) || !fin(e.preco) || !(r.max52 > r.min52)) return '';
    const pos = (e.preco - r.min52) / (r.max52 - r.min52);
    return `<div class="rk-faixa"><span>${brl(r.min52)}</span><span class="rk-b"><i style="left:${(Math.max(0, Math.min(1, pos)) * 100).toFixed(1)}%"></i></span><span>${brl(r.max52)}</span></div>
      <div class="bl-nota" style="margin-top:4px">Faixa de 52 semanas · ${pct(e.preco / r.max52 - 1, 1, true)} da máxima</div>`;
  }
  const fmt = () => ({ pct, num, brl, grande, dataBr, mesAno });
  function trilhoFii(e) {
    const f = e.fundo; const d = det(e.t);
    const blocos = [];
    const an = F().analise && listaFii ? F().analise(f, d?.fii || null, listaFii, fmt()) : null;
    for (const x of an?.itens || []) {
      blocos.push(`<div class="bl"><div class="bl-t">${esc(x.titulo)}${x.k === 'renda' && an.pares ? `<span class="bl-tm">contra os ${esc(an.pares.nome)} (${an.pares.lista.length})</span>` : ''}</div>
        <div class="fx-v"><b>${x.valor}</b><span>${esc(x.rot)}</span></div>${regua(x.regua, e.t)}<p class="bl-p">${x.txt}</p></div>`);
    }
    if (!an) blocos.push('<div class="bl"><p class="mudo bl-p">Carregando o Raio-X do fundo…</p></div>');
    blocos.push(`<div class="bl"><div class="bl-t">Cotação</div>${faixa52(e)}
      <div class="kv-g">
        <div><span>12 meses, só a cota</span>${sinal(f.ret12)}</div>
        <div><span>12 meses com rendimentos</span>${fin(f.ret12Total) ? sinal(f.ret12Total) : '<b>—</b>'}<small>${fin(f.ret12Total) ? 'somados, sem reinvestir' : 'sem dado de rendimentos'}</small></div>
        <div><span>Volatilidade 1 ano</span><b>${pct(e.risco?.vol1a, 0)}</b></div>
        <div><span>Média de 200 dias</span><b>${brl(e.risco?.mm200)}</b></div>
      </div>
      <div class="bl-nota">Leitura dos números do fundo contra os dos pares, como na página dele no site. Não é recomendação: a equipe não cobre FIIs.</div></div>`);
    return blocos.join('');
  }
  function trilhoEtf(e) {
    const f = e.fundo; const r = e.risco || {};
    const rd = f.rend || {};
    const y12 = rd.n12m && fin(rd.soma12m) ? rd.soma12m / f.preco : null;
    const ult = rendimentos(e).filter(([, v, , tp]) => fin(v) && tp !== 'restituicao').sort((a, b) => (a[0] < b[0] ? 1 : -1))[0];
    return [
      // Só o que a fonte traz: o BDR de ETF não tem gestora nem patrimônio na B3, tem o ETF lá fora e a paridade.
      `<div class="bl"><div class="bl-t">O fundo</div>
        <div class="kv-g" style="margin-top:4px">${[
          f.gestor ? `<div><span>Gestora</span><b title="${esc(f.gestor)}">${esc(f.gestor)}</b></div>` : '',
          fin(f.pl) ? `<div><span>Patrimônio</span><b>${grande(f.pl)}</b><small>${f.plEm ? `em ${dataBr(f.plEm)}` : ''}</small></div>` : '',
          f.g === 'bdr' && f.us ? `<div><span>ETF lá fora</span><b>${esc(f.us)}</b></div>` : '',
          f.g === 'bdr' && fin(f.paridade) ? `<div><span>BDRs por cota lá fora</span><b>${num(f.paridade, 2)}</b></div>` : '',
          f.desde ? `<div><span>Negocia desde</span><b>${dataBr(f.desde)}</b></div>` : '',
          fin(f.liq) ? `<div><span>Giro por dia</span><b>${grande(f.liq)}</b></div>` : '',
        ].join('')}</div></div>`,
      `<div class="bl"><div class="bl-t">Retornos <span class="bl-tm">só o preço</span></div>
        <div class="kv-g" style="margin-top:4px">${[['1 mês', 'm1'], ['3 meses', 'm3'], ['6 meses', 'm6'], ['No ano', 'ytd'], ['12 meses', 'a1'], ['5 anos', 'a5']].map(([rot, k]) => `<div><span>${rot}</span>${fin(f.ret?.[k]) ? sinal(f.ret[k]) : '<b>—</b>'}</div>`).join('')}</div>
        <div class="bl-nota">Fechamentos da B3 até ${dataBr(f.dataPreco)}, ajustados por desdobramento e grupamento.</div></div>`,
      `<div class="bl"><div class="bl-t">Preço e risco</div>${faixa52(e)}
        <div class="kv-g">
          <div><span>Volatilidade 1 ano</span><b>${pct(r.vol1a, 0)}</b></div>
          <div><span>Queda desde o topo</span><b class="${cls(r.dd)}">${pct(r.dd, 1, true)}</b></div>
          <div><span>Maior queda</span><b>${pct(r.ddMax, 1, true)}</b></div>
          <div><span>Média de 200 dias</span><b>${brl(r.mm200)}</b></div>
        </div></div>`,
      `<div class="bl"><div class="bl-t">Rendimentos ${fin(y12) && y12 > 0 ? `<span class="bl-tm">${pct(y12, 1)} em 12 meses</span>` : ''}</div>
        ${rd.n12m ? `<div class="kv-g" style="margin-top:4px"><div><span>Em 12 meses, por cota</span><b>${brl(rd.soma12m, 2)}</b><small>${rd.n12m} ${rd.n12m === 1 ? 'pagamento' : 'pagamentos'}</small></div><div><span>Último</span><b>${ult ? brl(ult[1], ult[1] < 1 ? 4 : 2) : '—'}</b><small>${ult ? `com ${dataBr(ult[0])}` : ''}</small></div></div>`
          : `<p class="mudo bl-p">Nenhum nos 12 meses que a B3 mostra${rd.em ? ` (consulta de ${dataBr(rd.em)})` : ''}.</p>`}
        ${f.g === 'bdr' ? '<div class="bl-nota">No BDR de ETF, o que a B3 pagou ao BDR, já sem o imposto retido lá fora.</div>' : rd.n12m ? '<div class="bl-nota">Valores brutos: o ETF da B3 retém 15% de IR na fonte (Lei 14.754/2023).</div>' : ''}</div>`,
    ].join('');
  }
  const trilho = (e) => (e.tipo === 'fii' ? trilhoFii(e) : trilhoEtf(e));

  /* ---------------------------------------------------------------- doca */
  const ABAS_FII = [['rd', 'Rendimentos'], ['im', 'Imóveis'], ['vp', 'VP e P/VP'], ['cp', 'Composição'], ['fc', 'Ficha']];
  const ABAS_ETF = [['rt', 'Retornos'], ['rd', 'Rendimentos'], ['fc', 'Ficha']];
  const kv = (pares) => `<div class="kv-g kv-4">${pares.map(([rot, v, s]) => `<div><span>${rot}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('')}</div>`;
  /** Barras dos rendimentos por mês (data com), com o valor no título de cada uma. */
  function barrasRend(pm) {
    if (!pm?.meses?.length) return '<p class="mudo bl-p">Sem rendimento no período.</p>';
    const mx = Math.max(...pm.valores, 0.0001);
    return `<div class="fx-bars">${pm.meses.map((m, i) => { const v = pm.valores[i]; return `<div class="fx-bar" title="${mesAno(m)}: ${v ? `${brl(v, v < 1 ? 4 : 2)} por cota` : 'sem rendimento com data com no mês'}"><i style="height:${v ? Math.max(2, (v / mx) * 100).toFixed(1) : 0}%"></i></div>`; }).join('')}</div>
      <div class="fx-bars-x"><span>${mesAno(pm.meses[0])}</span><span>${mesAno(pm.meses.at(-1))}</span></div>`;
  }
  function tabelaRend(e, lista, serie, n = 12) {
    const y = (com, v) => (serie && F().yieldNaData ? F().yieldNaData(com, v, serie.d, serie.c) : null);
    const linhas = lista.filter(([com, v]) => com && fin(v)).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, n);
    if (!linhas.length) return '';
    // A coluna do tipo só quando há restituição de capital na lista: sem ela, todas diriam "Rendimento".
    const comRest = linhas.some(([, , , tipo]) => tipo === 'restituicao');
    return `<table class="anual fx-tab"><thead><tr><th>Data com</th><th>Pagamento</th><th>Por cota</th><th>Sobre o preço</th>${comRest ? '<th>Tipo</th>' : ''}</tr></thead><tbody>${linhas.map(([com, v, pag, tipo]) => { const yy = y(com, v); return `<tr><td>${dataBr(com)}</td><td>${pag ? dataBr(pag) : '—'}</td><td>${brl(v, v < 1 ? 4 : 2)}</td><td>${fin(yy) ? pct(yy, 2) : '—'}</td>${comRest ? `<td>${tipo === 'restituicao' ? 'Restituição' : 'Rendimento'}</td>` : ''}</tr>`; }).join('')}</tbody></table>`;
  }
  function docaFii(e, aba) {
    const f = e.fundo; const d = det(e.t); const a = d?.fii;
    const lista = rendimentos(e);
    const pode = { rd: lista.length > 0, im: !!a?.imoveis?.lista?.length, vp: !!a?.mensal?.d?.length, cp: !!f.mix, fc: true };
    if (!pode[aba]) aba = ABAS_FII.find(([k]) => pode[k])?.[0] || 'fc';
    const abas = ABAS_FII.map(([k, r]) => [k, r, pode[k]]);
    if (!d) return { abas, aba, info: '', html: '<p class="mudo">Carregando o fundo…</p>' };
    let html = ''; let info = '';
    if (aba === 'rd') {
      // Mês a mês desde o primeiro mês inteiro do histórico de rendimentos do site (ou do começo do fundo, se mais novo),
      // a mesma janela do "Desde" da página do fundo.
      const ini = [F().primeiroMesCheio?.(rendDesde), [lista.reduce((m, x) => (!m || x[0] < m ? x[0] : m), null), d.serie?.d?.[0]].filter(Boolean).sort()[0]?.slice(0, 7)].filter(Boolean).sort().at(-1) || null;
      const n = ini && F().mesesEntre ? Math.min(60, F().mesesEntre(ini, f.ate.slice(0, 7))) : 24;
      const pm = F().porMes ? F().porMes(lista, f.ate, n, ini) : null;
      html = `<div class="res-dois"><div><div class="fx-sub">Por cota, somados pelo mês da data com${ini ? `, desde ${mesAno(ini)}` : ''}</div>${barrasRend(pm)}
          ${kv([['12 meses', brl(f.rend12, 2), `${f.n12 || 0} pagamentos`], ['DY 12 meses', pct(f.dy12, 1), `fechamento de ${dataBr(f.ate)}`], ['Meses pagos', fin(f.meses24) ? `${f.meses24}/24` : '—', 'nos últimos 24'], ['Contra os 12 anteriores', fin(f.var12) ? `<span class="${cls(f.var12)}">${pct(f.var12, 0, true)}</span>` : '—', '']])}</div>
        <div>${tabelaRend(e, lista, d.serie)}</div></div>`;
      info = 'B3, Fundamentus e FundosNet · escala da cota de hoje';
    } else if (aba === 'im') {
      const im = a.imoveis.lista.slice().sort((x, y) => (y.rec || 0) - (x.rec || 0) || (y.area || 0) - (x.area || 0));
      const vac = (a.vacHist || []).filter(([, v]) => fin(v));
      html = `<div class="res-dois"><div><table class="anual fx-tab"><thead><tr><th>Imóvel</th><th>Área</th><th>Vacância</th><th>Inadimplência</th><th>Receita</th></tr></thead><tbody>${im.slice(0, 14).map((x) => `<tr><td title="${esc(x.end || '')}">${esc(x.n || '—')}</td><td>${fin(x.area) && x.area > 0 ? `${num(x.area, 0)} m²` : '—'}</td><td>${fin(x.vac) ? pct(x.vac, 1) : '—'}</td><td>${fin(x.inad) ? pct(x.inad, 1) : '—'}</td><td>${fin(x.rec) ? pct(x.rec, 1) : '—'}</td></tr>`).join('')}</tbody></table>${im.length > 14 ? `<div class="bl-nota">E mais ${im.length - 14}. A lista inteira está na página do fundo no site.</div>` : ''}</div>
        <div>${kv([['Vacância física', pct(f.vac, 1), 'pela área'], ['Imóveis', num(f.nImoveis || im.length, 0), ''], ['Maior receita', pct(f.maiorRec, 0), 'de um imóvel só'], ['Segmento', esc(f.seg || '—'), '']])}
          ${vac.length >= 2 ? `<div class="fx-sub" style="margin-top:14px">Vacância física por trimestre</div>${PP.linhaSvg(vac, { h: 96, cor: '#c98500', fmt: (x) => pct(x, 1), fmtX: mesAno })}` : ''}</div></div>`;
      info = `CVM, informe trimestral de ${dataBr(a.imoveis.tri)}`;
    } else if (aba === 'vp') {
      const m = a.mensal;
      const serie = (k, n) => m.d.map((x, i) => [x, m[k]?.[i]]).slice(-n);
      html = `<div class="fx-tres">
        <div><div class="fx-sub">P/VP, mês a mês</div>${PP.linhaSvg(serie('pvp', 60), { h: 120, cor: '#7c97ff', area: false, fmt: (x) => num(x, 2), fmtX: mesAno })}</div>
        <div><div class="fx-sub">Valor patrimonial por cota</div>${PP.linhaSvg(serie(m.vpAj?.length ? 'vpAj' : 'vp', 120), { h: 120, cor: '#34c48b', fmt: (x) => brl(x, 2), fmtX: mesAno })}</div>
        <div><div class="fx-sub">Cotistas</div>${PP.linhaSvg(serie('cotistas', 120), { h: 120, cor: '#9085e9', fmt: (x) => num(x, 0), fmtX: mesAno })}</div></div>`;
      info = 'CVM, informe mensal · VP na escala da cota de hoje';
    } else if (aba === 'cp') {
      const mx = f.mix || {};
      const partes = [['Imóveis e participações', mx.imoveis, '#34c48b'], ['CRI e crédito', mx.papel, '#7c97ff'], ['Cotas de FII', mx.fii, '#9085e9'], ['Outros', mx.outros, '#8e95ab'], ['Caixa e renda fixa', mx.caixa, '#c98500']].filter(([, v]) => fin(v) && v > 0.0005);
      html = `<div class="res-dois"><div><div class="fx-sub">Onde está o dinheiro do fundo</div><div class="ft fx-cp">${partes.map(([r, v, c]) => `<div class="ft-l"><span>${r}</span><span class="ft-b"><i style="width:${Math.max(1, v * 100).toFixed(1)}%;background:${c}"></i></span><b>${pct(v, 0)}</b></div>`).join('')}</div>
          <div class="bl-nota">Investido mais o caixa, do informe mensal; o caixa é contado à parte do que o fundo investe.</div></div>
        <div>${kv([['Tipo', esc(TIPO_FII[f.tipo] || '—'), 'pela composição'], ['Ativo total', grande(a?.ativo?.total), a?.ativo?.mes ? mesAno(a.ativo.mes) : ''], ['Passivo', pct(f.alav, 0), 'do ativo'], ['Patrimônio', grande(f.pl), `${num(f.cotistas, 0)} cotistas`]])}</div></div>`;
      info = `CVM, informe mensal de ${mesAno(a?.ativo?.mes || f.vpMes)}`;
    } else {
      const c = a?.cadastro || {};
      html = `${kv([['CNPJ', cnpjFmt(a?.cnpj), ''], ['Administrador', esc(c.adm || '—'), ''], ['Gestão', esc(c.gestao || f.gestao || '—'), ''], ['Público', esc(c.publico ? c.publico.toLowerCase() : '—'), ''], ['Início', dataBr(c.inicio), ''], ['Prazo', esc(c.prazo || '—'), ''], ['Exercício', esc(c.exercicio || '—'), ''], ['Último informe', dataBr(c.informeEm), '']])}
        <div class="fx-links">${a?.cnpj ? `<a href="https://fnet.bmfbovespa.com.br/fnet/publico/abrirGerenciadorDocumentosCVM?cnpjFundo=${String(a.cnpj).replace(/\D/g, '')}" target="_blank" rel="noopener noreferrer">Documentos na FundosNet</a>` : ''}<a href="/research/#/fii/${encodeURIComponent(e.t)}" target="_blank" rel="noopener">Página completa no site</a></div>`;
      info = 'CVM, cadastro e informes';
    }
    return { abas, aba, info, html };
  }
  function docaEtf(e, aba) {
    const f = e.fundo;
    const lista = rendimentos(e);
    const pode = { rt: true, rd: lista.length > 0, fc: true };
    if (!pode[aba]) aba = 'rt';
    const abas = ABAS_ETF.map(([k, r]) => [k, r, pode[k]]);
    let html = ''; let info = '';
    if (aba === 'rt') {
      const jan = [['1 mês', 'm1'], ['3 meses', 'm3'], ['6 meses', 'm6'], ['No ano', 'ytd'], ['12 meses', 'a1'], ['2 anos', 'a2'], ['5 anos', 'a5']].filter(([, k]) => fin(f.ret?.[k]));
      const mx = Math.max(...jan.map(([, k]) => Math.abs(f.ret[k])), 0.0001);
      html = `<div class="res-dois"><div class="sb">${jan.map(([r, k]) => `<div class="sb-l"><span class="sb-n">${r}</span><span class="sb-b"><i class="${f.ret[k] >= 0 ? 'pos' : 'neg'}" style="width:${((Math.abs(f.ret[k]) / mx) * 50).toFixed(1)}%"></i></span><b class="${cls(f.ret[k])}">${pct(f.ret[k], 1, true)}</b></div>`).join('')}</div>
        <div>${kv([['Patrimônio', grande(f.pl), f.plEm ? dataBr(f.plEm) : ''], ['Giro por dia', grande(f.liq), 'mediana'], ['Volatilidade 1 ano', pct(e.risco?.vol1a, 0), ''], ['Maior queda', pct(e.risco?.ddMax, 1, true), 'desde a estreia']])}
          <div class="bl-nota">Retorno só do preço; ${f.rend?.n12m ? 'os rendimentos estão na aba ao lado.' : 'nenhum rendimento nos 12 meses que a B3 mostra.'}</div></div></div>`;
      info = `B3, fechamento de ${dataBr(f.dataPreco)}`;
    } else if (aba === 'rd') {
      html = `<div class="res-dois"><div>${tabelaRend(e, lista, det(e.t)?.serie, 14)}</div><div>${kv([['Em 12 meses', brl(f.rend?.soma12m, 2), `${f.rend?.n12m || 0} pagamentos`], ['Sobre o preço', f.rend?.n12m ? pct(f.rend.soma12m / f.preco, 1) : '—', 'em 12 meses']])}
        <div class="bl-nota">${f.g === 'bdr' ? 'O que a B3 pagou ao BDR, já sem o imposto retido lá fora.' : 'Valores brutos, como a B3 publica: o ETF retém 15% de IR na fonte (Lei 14.754/2023).'}</div></div></div>`;
      info = 'B3, avisos de rendimento';
    } else {
      html = `${kv([['CNPJ', cnpjFmt(f.cnpj), ''], ['Gestora', esc(f.gestor || '—'), ''], ['Administrador', esc(f.admin || '—'), ''], ['Custodiante', esc(f.custodiante || '—'), ''], ['Situação', esc(f.situacao || '—'), ''], ['Negocia desde', dataBr(f.desde), ''], ['Nome oficial', esc(f.oficial || f.n), ''], ['No pregão', esc(f.pregao || '—'), '']])}
        <div class="fx-links"><a href="/research/#/etf/${encodeURIComponent(e.t)}" target="_blank" rel="noopener">Página completa no site</a></div>`;
      info = f.g === 'bdr' ? 'B3' : 'CVM e B3';
    }
    return { abas, aba, info, html };
  }
  const doca = (e, aba) => (e.tipo === 'fii' ? docaFii(e, aba) : docaEtf(e, aba));

  PP.fundos = { carregar, buscarTipo, detalhe, det, eventos, sparks, cabecalho, trilho, doca, ehFundo, rendimentos };
})(window);
