/* SEC na página do BDR, desde 30/11/2026: de onde vem a receita (último 10-K), quem tem mais ações (13F) e o que os
 * administradores compraram e venderam (Formulário 4). Dados de historico/sec-bdr/ (scripts/sec-bdr.mjs, rodada da noite).
 * Tudo é o que as companhias, as gestoras e os administradores declararam à SEC: fato, sem leitura de intenção, e por isso
 * sem verde e vermelho. Nome de segmento fica em inglês, como a companhia escreve. Sem export: deixa tudo em PrismaSecBdr.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const VISTAS = [['segmento', 'Segmento'], ['produto', 'Produto'], ['regiao', 'Região']];
  /** O nome da gestora como ela é conhecida: sem a forma jurídica e sem a caixa alta da SEC. */
  function gestora(s) {
    let t = String(s || '').replace(/\s*\/[A-Z]{2,3}\/?\s*$/, '').replace(/[,\s]+(LLC|L\.?L\.?C\.?|INC\.?|CORP\.?|CORPORATION|CO\.?|LTD\.?|L\.?P\.?|PLC|N\.?A\.?|S\.?A\.?)\.?$/i, '').trim();
    if (t === t.toUpperCase() && t.length > 4) t = t.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/\bFmr\b/, 'FMR').replace(/\bJpmorgan\b/, 'JPMorgan').replace(/\b(And|Of|The)\b/g, (x) => x.toLowerCase());
    t = t.replace(/\s*&$/, ' & Co');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  const mudou = (a, b) => (fin(a) && fin(b) && b > 0 ? a / b - 1 : null);
  function secao(j, dd) {
    const { esc, num, dataBr } = dd;
    const pct = (v, c = 1) => `${num(v * 100, c)}%`; const sin = (v, c = 1) => (fin(v) ? `${v > 0 ? '+' : ''}${pct(v, c)}` : '—');
    const moeda = (m) => ({ USD: 'US$', EUR: '€', BRL: 'R$' }[m] || m);
    const din = (v, m = 'USD') => `${moeda(m)} ${Math.abs(v) >= 1e9 ? `${num(v / 1e9, 1)} bi` : Math.abs(v) >= 1e6 ? `${num(v / 1e6, 1)} mi` : `${num(v / 1e3, 0)} mil`}`;
    const qtd = (v) => (v >= 1e9 ? `${num(v / 1e9, 2)} bi` : v >= 1e6 ? `${num(v / 1e6, 1)} mi` : num(v, 0));
    const card = (id, t, s, corpo, ctl = '') => `<section class="card" id="${id}"><div class="card-cab"><div><h3 class="card-titulo">${t}</h3><p class="card-sub">${s}</p></div>${ctl}</div><div class="card-corpo">${corpo}</div></section>`;
    const lk = (u, txt) => (/^https:\/\/www\.sec\.gov\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${txt}</a>` : txt);
    const partes = []; const s = j.seg; const vistas = s && !s.vazio ? VISTAS.filter(([k]) => s[k]?.length) : [];
    const barras = (k) => { const xs = s[k]; const tot = xs.reduce((a, x) => a + x[1], 0); const mx = Math.max(...xs.map((x) => Math.abs(x[1])), 1); return xs.slice(0, 10).map(([n, v, a]) => `<div class="cp-linha sb-linha"><span class="cp-rot" title="${esc(n)}">${esc(n)}</span><span class="cp-barra">${v > 0 ? `<i style="width:${((v / mx) * 100).toFixed(1)}%"></i>` : ''}</span><b>${pct(v / tot, 0)}</b><em>${sin(mudou(v, a), 0)}</em></div>`).join(''); };
    if (vistas.length) partes.push(card('sb-seg', 'De onde vem a receita', `${din(s.total, s.moeda)} no exercício até ${dataBr(s.fim)}`, `${vistas.map(([k, n]) => `${vistas.length > 1 ? `<h4 class="mq-h4">Por ${n.toLowerCase()}</h4>` : ''}${barras(k)}`).join('')}<p class="mq-fonte">Parte da receita e variação contra o exercício anterior. Fonte: SEC, ${lk(s.link, `${esc(s.forma)} com dados estruturados`)}. Os nomes são os da companhia, e só aparece a divisão que soma o total.</p>`));
    const i = j.inst;
    if (i?.maiores?.length) partes.push(card('sb-inst', 'Quem tem mais ações', `Gestoras que entregam o 13F, posição de ${dataBr(i.fim)}`, `<div class="cp-mini ri-mini"><span><b>${num(i.n, 0)}</b> gestoras${fin(i.nAntes) ? ` (eram ${num(i.nAntes, 0)})` : ''}</span><span><b>${qtd(i.total)}</b> de ações${fin(mudou(i.total, i.totalAntes)) ? `, ${sin(mudou(i.total, i.totalAntes))} no trimestre` : ''}</span>${fin(i.pct) ? `<span><b>${pct(i.pct, 0)}</b> da companhia</span>` : ''}</div><div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab sb-tab"><thead><tr><th>Gestora</th><th class="num">Ações</th><th class="num">No trimestre</th></tr></thead><tbody>${i.maiores.map(([n, q, a]) => `<tr><td title="${esc(n)}">${esc(gestora(n))}</td><td class="num">${qtd(q)}</td><td class="num">${sin(mudou(q, a))}</td></tr>`).join('')}</tbody></table></div><p class="mq-fonte">Fonte: SEC, Formulário 13F, só ações (sem opções), na quantidade de hoje. Sai até 45 dias depois do trimestre, só de gestoras com US$ 100 milhões ou mais, e não mostra posição vendida. Gestoras do mesmo grupo aparecem separadas, e a mesma ação pode ser contada por mais de uma.</p>`));
    const g = j.neg;
    if (g) {
      const lad = (r, x, um, varios) => `<div class="mq-lad"><span class="mq-lad-rot">${r}</span><b class="mq-lad-val">${x.v ? din(x.v) : 'nada'}</b><span class="mq-lad-sub">${x.n ? `${x.n} ${x.n === 1 ? um : varios}` : 'nenhum negócio'}</span></div>`;
      const linhas = g.l.map(([d, l, q, v, n, p, pl, u], k) => `<tr${k >= 8 ? ' class="sb-mais" hidden' : ''}><td>${lk(u, dataBr(d))}</td><td class="sb-quem"><b>${esc(n)}</b><span class="mudo sb-papel">${esc(p)}</span></td><td>${l === 'P' ? 'Compra' : 'Venda'}${pl ? '<span class="mudo sb-papel">plano</span>' : ''}</td><td class="num">${din(v)}</td><td class="num mq-esconde">${num(q, 0)}</td></tr>`).join('');
      partes.push(card('sb-neg', 'Administradores e controladores', 'Compras e vendas de ações em mercado, Formulário 4', `<div class="mq-lads mq-lads-in">${lad('Vendas em 3 meses', g.v3, 'pessoa', 'pessoas')}${lad('Compras em 3 meses', g.c3, 'pessoa', 'pessoas')}${lad('Vendas em 12 meses', g.v12, 'pessoa', 'pessoas')}${lad('Compras em 12 meses', g.c12, 'pessoa', 'pessoas')}</div>${g.l.length ? `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab sb-tab"><thead><tr><th>Data</th><th>Quem</th><th>Negócio</th><th class="num">Valor</th><th class="num mq-esconde">Ações</th></tr></thead><tbody>${linhas}</tbody></table></div>${g.l.length > 8 ? `<button class="btn" type="button" id="sb-ver" style="margin-top:10px">Ver mais ${g.l.length - 8}</button>` : ''}` : ''}<p class="mq-fonte">Fonte: SEC, Formulário 4, até a entrega de ${dataBr(String(j.em).slice(0, 10))}. Entram compras e vendas em mercado dos últimos 12 meses; prêmio em ações, exercício de opção, imposto retido e doação ficam fora. "Plano": venda de plano marcado meses antes (regra 10b5-1). O número não diz o motivo.${g.completo ? '' : ' A lista ainda está sendo completada.'}</p>`));
    }
    if (!partes.length) return '';
    const doc = j.doc?.link ? `<p class="mq-fonte sb-doc">Fatores de risco, negócio e demonstrações completas: ${lk(j.doc.link, `${esc(j.doc.forma)} entregue à SEC em ${dataBr(j.doc.data)}`)}, em inglês.</p>` : '';
    return `<section id="s-sec" class="secao mq" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Na SEC</p><h2 class="titulo-secao">Receita, gestoras e administradores</h2></div></div>${partes.length >= 2 ? `<div class="mq-grade2" style="margin-top:0">${partes.slice(0, 2).join('')}</div>${partes[2] || ''}` : partes[0]}${doc}</section>`;
  }
  async function montar(t, { vivo, dd }) {
    const e = dd.EMP?.[t]; if (e?.tipo !== 'bdr' || !e.us) return;
    let j = await fetch(`/historico/sec-bdr/${encodeURIComponent(e.us)}.json`).then((r) => (r.ok ? r.text() : null)).then((x) => { try { return JSON.parse(x); } catch (er) { return null; } }).catch(() => null);
    // De assinante, como os vendidos (30/11/2026): na vitrine o arquivo vem sem número e o plano pago o completa pela rota.
    if (j?.vitrine && raiz.PrismaPlano?.completar) j = await raiz.PrismaPlano.completar('sec-bdr', e.us, j);
    const alvo = document.getElementById('s-noticias') || document.querySelector('#conteudo .secao:last-of-type');
    if (!vivo() || !j?.t || !alvo || document.getElementById('s-sec')) return;
    const v = j.vitrine;
    const h = v ? (v.receita || v.gestoras || v.administradores ? `<section id="s-sec" class="secao mq" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Na SEC</p><h2 class="titulo-secao">Receita, gestoras e administradores</h2></div></div><div class="card"><div class="tabela-envolve"><table class="tabela"><tbody>${dd.linhasOcultas ? dd.linhasOcultas(9, 1) : ''}</tbody></table></div></div></section>` : '') : secao(j, { ...dd, us: e.us });
    if (!h) return;
    alvo.insertAdjacentHTML('beforebegin', dd.pro ? dd.pro(h, 'Receita, gestoras e administradores', 'De onde vem a receita, quem tem mais ações e o que os administradores negociaram ficam com os planos Investidor, Pro e Black.', 'investidor', { botao: 'Assinar', origem: 'papel', x: t }) : h);
    const s = document.getElementById('s-sec');
    s.addEventListener('click', (ev) => {
      if (ev.target.closest('#sb-ver')) { s.querySelectorAll('.sb-mais').forEach((x) => { x.hidden = false; }); ev.target.closest('#sb-ver').remove(); return; }
    });
  }
  raiz.PrismaSecBdr = { gestora, secao, montar };
})(typeof window !== 'undefined' ? window : globalThis);
