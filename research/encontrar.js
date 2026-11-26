/* Encontrar ações (#/encontrar e #/encontrar/<filtros>), desde 24/11/2026. Pedido do dono: um filtro livre no site, como o
 * Prisma interno tem, para a pessoa montar a própria busca ("P/L abaixo de 10, DY acima de 6%, dívida baixa").
 *
 * - Roda no navegador sobre o pacote do dia (window.PRISMA.empresas): os mesmos números da página de cada ação, sem
 *   chamada nova. As condições vão no endereço (#/encontrar/dy>6;pl<10), então a busca pode ser guardada e mandada.
 * - "Filtros prontos" são combinações de condições, com o nome do que elas fazem ("dividend yield acima de 6%"), nunca
 *   "compre". O que o site recomenda é só o que a equipe publica no Guia, e a coluna dela aparece ao lado, como fato.
 * - Indicador sem número (prejuízo no P/L, banco sem EBITDA) não passa na condição: fica de fora, e a página conta
 *   quantos ficaram por isso.
 *
 * Sem export: script comum, deixa tudo em PrismaEncontrar. Contas testadas em tests/site-aprender.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  /*
   * Catálogo: `v(e)` lê o número da empresa; `pct`: a pessoa digita em pontos percentuais e a conta é em fração;
   * `bi`/`mi`: em bilhões ou milhões de reais. `dir`: qual lado costuma interessar (só para a ordem inicial).
   */
  const IND = [
    { k: 'pl', rot: 'P/L', grupo: 'Valuation', v: (e) => e.ind?.pl, fmt: 'x', dica: 'Preço sobre lucro de 12 meses; prejuízo fica sem número' },
    { k: 'pvp', rot: 'P/VP', grupo: 'Valuation', v: (e) => e.ind?.pvp, fmt: 'x' },
    { k: 'evEbitda', rot: 'EV/EBITDA', grupo: 'Valuation', v: (e) => e.ind?.evEbitda, fmt: 'x' },
    { k: 'dy', rot: 'Dividend yield', grupo: 'Proventos', v: (e) => e.ind?.dy, pct: true },
    { k: 'payout', rot: 'Payout', grupo: 'Proventos', v: (e) => e.ind?.payout, pct: true },
    { k: 'roe', rot: 'ROE', grupo: 'Rentabilidade', v: (e) => e.ind?.roe, pct: true },
    { k: 'roic', rot: 'ROIC', grupo: 'Rentabilidade', v: (e) => e.ind?.roic, pct: true },
    { k: 'mLiq', rot: 'Margem líquida', grupo: 'Rentabilidade', v: (e) => e.ind?.mLiq, pct: true },
    { k: 'mEbitda', rot: 'Margem EBITDA', grupo: 'Rentabilidade', v: (e) => e.ind?.mEbitda, pct: true },
    { k: 'dle', rot: 'Dív. líquida/EBITDA', grupo: 'Endividamento', v: (e) => e.ind?.dle, fmt: 'x' },
    { k: 'divLiqPl', rot: 'Dív. líquida/patrimônio', grupo: 'Endividamento', v: (e) => e.ind?.divLiqPl, fmt: 'x' },
    { k: 'liqCorrente', rot: 'Liquidez corrente', grupo: 'Endividamento', v: (e) => e.ind?.liqCorrente, fmt: 'n' },
    { k: 'cagrR5', rot: 'Receita: crescimento 5 anos', grupo: 'Crescimento', v: (e) => e.ind?.cagrR5, pct: true, dica: 'Ao ano' },
    { k: 'cagrL5', rot: 'Lucro: crescimento 5 anos', grupo: 'Crescimento', v: (e) => e.ind?.cagrL5, pct: true, dica: 'Ao ano' },
    { k: 'a1', rot: 'Variação em 12 meses', grupo: 'Mercado', v: (e) => e.ret?.a1, pct: true },
    { k: 'ytd', rot: 'Variação no ano', grupo: 'Mercado', v: (e) => e.ret?.ytd, pct: true },
    { k: 'dmax', rot: 'Distância da máxima de 52 semanas', grupo: 'Mercado', v: (e) => (fin(e.preco) && fin(e.risco?.max52) && e.risco.max52 > 0 ? e.preco / e.risco.max52 - 1 : null), pct: true },
    { k: 'vol', rot: 'Volatilidade 12 meses', grupo: 'Mercado', v: (e) => e.risco?.vol1a, pct: true },
    { k: 'beta', rot: 'Beta', grupo: 'Mercado', v: (e) => e.risco?.beta1a, fmt: 'n' },
    { k: 'vm', rot: 'Valor de mercado (R$ bi)', grupo: 'Tamanho', v: (e) => (fin(e.vm) ? e.vm / 1e9 : null), fmt: 'n' },
    { k: 'liq', rot: 'Giro por dia (R$ mi)', grupo: 'Tamanho', v: (e) => (fin(e.liq) ? e.liq / 1e6 : null), fmt: 'n' },
    { k: 'piotroski', rot: 'Piotroski', grupo: 'Scores', v: (e) => e.sc?.piotroski, fmt: 'int' },
  ];
  const IND_K = Object.fromEntries(IND.map((x) => [x.k, x]));
  const PRONTOS = [
    { id: 'dividendos', rot: 'Dividend yield acima de 6% e dívida até 3x o EBITDA', f: 'dy>6;dle<3' },
    { id: 'lucro', rot: 'P/L até 8 com ROE acima de 12%', f: 'pl<8;roe>12' },
    { id: 'semdivida', rot: 'ROE acima de 15% e caixa líquido', f: 'roe>15;dle<0' },
    { id: 'crescimento', rot: 'Receita e lucro crescendo mais de 10% ao ano em 5 anos', f: 'cagrR5>10;cagrL5>10' },
    { id: 'quedas', rot: 'Mais de 25% abaixo da máxima de 52 semanas', f: 'dmax<-25' },
  ];

  /** "dy>6;pl<10" -> [{k:'dy', op:'>', v:6}, ...]; condição com indicador desconhecido ou número inválido sai. */
  function lerFiltros(txt) {
    return String(txt || '').split(';').map((s) => /^([a-zA-Z0-9]+)(<=|>=|<|>)(-?\d+(?:[.,]\d+)?)$/.exec(s.trim())).filter((m) => m && IND_K[m[1]])
      .map((m) => ({ k: m[1], op: m[2], v: Number(m[3].replace(',', '.')) }));
  }
  const escreverFiltros = (fs) => fs.map((f) => `${f.k}${f.op}${f.v}`).join(';');
  /** As empresas que passam em todas as condições, e quantas ficaram de fora só por falta de número. */
  function filtrar(lista, filtros, { tipo = '', setor = '' } = {}) {
    let semNumero = 0;
    const ok = lista.filter((e) => {
      if (tipo && (tipo === 'bdr' ? e.tipo !== 'bdr' : e.tipo === 'bdr')) return false;
      if (setor && e.s !== setor) return false;
      for (const f of filtros) {
        const ind = IND_K[f.k];
        const x = ind.v(e);
        if (!fin(x)) { semNumero++; return false; }
        const alvo = ind.pct ? f.v / 100 : f.v;
        if ((f.op === '>' && !(x > alvo)) || (f.op === '>=' && !(x >= alvo)) || (f.op === '<' && !(x < alvo)) || (f.op === '<=' && !(x <= alvo))) return false;
      }
      return true;
    });
    return { ok, semNumero };
  }

  function pagina(dd) {
    const { $, $$, esc, num, pct, brl, aoSair, P, LISTA, empCel, recChip, linkAcao, nomeSetor } = dd;
    const st = { tipo: '', setor: '', ord: null, dir: -1 };
    const fmtV = (ind, x) => (!fin(x) ? '—' : ind.pct ? pct(x, 1) : ind.fmt === 'x' ? `${num(x, 1)}x` : ind.fmt === 'int' ? num(x, 0) : num(x, ind.k === 'vm' || ind.k === 'liq' ? 1 : 2));
    const html = (arg) => {
      const setores = [...new Set(LISTA.map((e) => e.s).filter(Boolean))].sort();
      const grupos = [...new Set(IND.map((x) => x.grupo))];
      return `<div class="wrap mq en">
      <div class="pag-cab"><div><p class="sobre">Estudo</p><h1 class="pag-titulo">Encontrar ações</h1><p class="pag-sub">Monte o seu filtro com os indicadores do Prisma: ${LISTA.length} ações e BDRs com os números do último fechamento. O filtro vai no endereço da página, para guardar ou mandar.</p></div>
        <div class="mq-atalhos"><a class="btn" href="#/acoes">Busca avançada</a><a class="btn" href="#/aprender">Aprender</a></div></div>
      <section class="card"><div class="card-corpo">
        <div class="en-prontos"><span class="mudo">Filtros prontos:</span>${PRONTOS.map((p) => `<a class="chip-f" href="#/encontrar/${encodeURIComponent(p.f)}">${esc(p.rot)}</a>`).join('')}</div>
        <div id="en-conds" class="en-conds"></div>
        <div class="en-add"><select class="campo" id="en-ind" aria-label="Indicador">${grupos.map((g) => `<optgroup label="${esc(g)}">${IND.filter((x) => x.grupo === g).map((x) => `<option value="${x.k}">${esc(x.rot)}${x.pct ? ' (%)' : ''}</option>`).join('')}</optgroup>`).join('')}</select>
          <select class="campo" id="en-op" aria-label="Condição"><option value=">">maior que</option><option value="<">menor que</option></select>
          <input class="campo" id="en-val" inputmode="decimal" placeholder="valor" aria-label="Valor">
          <button class="btn btn-cobalto" type="button" id="en-mais">Adicionar</button></div>
        <div class="en-filtros"><div class="seg" id="en-tipo" role="group" aria-label="Tipo"><button type="button" data-t="" class="on">Todos</button><button type="button" data-t="acao">Ações</button><button type="button" data-t="bdr">BDRs</button></div>
          <select class="campo" id="en-setor" aria-label="Setor"><option value="">Todos os setores</option>${setores.map((s) => `<option value="${esc(s)}">${esc(nomeSetor(s))}</option>`).join('')}</select></div>
      </div></section>
      <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo" id="en-n">Resultado</h3><p class="card-sub" id="en-sub"></p></div></div><div class="tabela-envolve" id="en-tab"></div>
        <div class="card-corpo" style="padding-top:8px"><p class="mq-fonte">Fonte: demonstrações entregues à CVM (12 meses) e preços da B3, do fechamento de ${P?.dataPreco ? esc(P.dataPreco.split('-').reverse().join('/')) : 'ontem'}. Filtro não é recomendação: a recomendação da equipe está na coluna Equipe, para quem a tem.</p></div></section>
    </div>`;
    };
    function montar(arg) {
      let filtros = lerFiltros(arg);
      const irPara = (fs) => { history.replaceState(null, '', `#/encontrar${fs.length ? `/${encodeURIComponent(escreverFiltros(fs))}` : ''}`); filtros = fs; desenhar(); };
      const desenhar = () => {
        $('#en-conds').innerHTML = filtros.length ? filtros.map((f, i) => { const ind = IND_K[f.k]; return `<span class="en-cond"><b>${esc(ind.rot)}</b> ${f.op.startsWith('>') ? 'maior que' : 'menor que'} <b>${num(f.v, Number.isInteger(f.v) ? 0 : 2)}${ind.pct ? '%' : ind.fmt === 'x' ? 'x' : ''}</b><button type="button" data-tira="${i}" aria-label="Tirar">×</button></span>`; }).join('') : '<p class="mudo" style="margin:0">Nenhuma condição: a lista mostra todas. Escolha um filtro pronto ou adicione uma condição.</p>';
        const { ok, semNumero } = filtrar(LISTA, filtros, st);
        const cols = [...new Set([...filtros.map((f) => f.k), 'pl', 'dy', 'roe', 'dle'])].slice(0, 6).map((k) => IND_K[k]);
        const ordK = st.ord && cols.find((c) => c.k === st.ord) ? st.ord : cols[0].k;
        const oi = IND_K[ordK];
        const linhas = ok.slice().sort((a, b) => { const x = oi.v(a); const y = oi.v(b); if (!fin(x)) return 1; if (!fin(y)) return -1; return (x - y) * (st.ord ? st.dir : (filtros[0]?.op.startsWith('<') ? 1 : -1)); });
        $('#en-n').textContent = `${linhas.length} ${linhas.length === 1 ? 'empresa' : 'empresas'}`;
        $('#en-sub').textContent = semNumero ? `${semNumero} ficaram de fora por não ter o número de algum indicador (prejuízo no P/L, banco sem EBITDA).` : 'Toque numa coluna para ordenar.';
        $('#en-tab').innerHTML = `<table class="tabela"><thead><tr><th>Empresa</th>${cols.map((c) => `<th class="num ord${c.k === ordK ? ' on' : ''}" data-c="${c.k}"${c.dica ? ` title="${esc(c.dica)}"` : ''}>${esc(c.rot)}</th>`).join('')}<th class="num">Preço</th><th>Equipe</th></tr></thead><tbody>
          ${linhas.slice(0, 200).map((e) => `<tr class="link" data-t="${e.t}"><td>${empCel(e)}</td>${cols.map((c) => `<td class="num">${fmtV(c, c.v(e))}</td>`).join('')}<td class="num">${brl(e.preco)}</td><td>${recChip(e.guia?.rec) || '<span class="mudo">—</span>'}</td></tr>`).join('')}</tbody></table>${linhas.length > 200 ? `<p class="mudo" style="padding:10px 22px">Mostrando 200 de ${linhas.length}. Aperte o filtro para ver o resto.</p>` : ''}`;
      };
      desenhar();
      $('#en-conds').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tira]'); if (b) irPara(filtros.filter((x, i) => i !== Number(b.dataset.tira))); });
      const adicionar = () => {
        const v = Number(String($('#en-val').value).replace(',', '.'));
        if (!String($('#en-val').value).trim() || !fin(v)) { $('#en-val').focus(); return; }
        irPara([...filtros, { k: $('#en-ind').value, op: $('#en-op').value, v }]); $('#en-val').value = '';
      };
      $('#en-mais').addEventListener('click', adicionar);
      $('#en-val').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') adicionar(); });
      $('#en-tipo').addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (!b) return; st.tipo = b.dataset.t; $$('#en-tipo button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#en-setor').addEventListener('change', (ev) => { st.setor = ev.target.value; desenhar(); });
      $('#en-tab').addEventListener('click', (ev) => {
        const th = ev.target.closest('th[data-c]'); if (th) { if (st.ord === th.dataset.c) st.dir *= -1; else { st.ord = th.dataset.c; st.dir = -1; } desenhar(); return; }
        const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t);
      });
      aoSair(() => {});
    }
    return { titulo: () => 'Encontrar ações', html, montar };
  }
  raiz.PrismaEncontrar = { IND, PRONTOS, lerFiltros, escreverFiltros, filtrar, pagina };
})(typeof window !== 'undefined' ? window : globalThis);
