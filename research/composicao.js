/* Composição do ETF (cartão da página #/etf/<TICKER> dos ETFs americanos e dos BDRs de ETF ligados), desde 30/11/2026.
 * Dados de historico/etfs/composicao/<TICKER>.json (scripts/etfs-composicao.mjs, semanal, Yahoo Finance): as dez maiores
 * posições, os setores e as classes de ativo. O Yahoo não diz a data da carteira nem os países, e a tela não inventa.
 * Ação da lista só vira link com o código americano igual ao de um BDR do site. Sem export: deixa tudo em
 * PrismaComposicao. Testes em tests/etfs-composicao.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const ler = (url) => fetch(url).then((r) => (r.ok ? r.text() : null)).then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  const CLASSES = [['acoes', 'Ações'], ['bonus', 'Títulos de renda fixa'], ['caixa', 'Caixa'], ['preferenciais', 'Preferenciais'], ['conversiveis', 'Conversíveis'], ['outros', 'Outros']];
  /** Código americano -> papel do site (só BDR, casamento exato). */
  function papeisPorUs(P) {
    const m = new Map();
    const lista = Array.isArray(P?.empresas) ? P.empresas : Object.values(P?.empresas || {});
    for (const e of lista) if (e?.tipo === 'bdr' && e.us && !m.has(e.us)) m.set(e.us, e.t);
    return m;
  }
  function html(j, { esc, num, dataBr, t, linkAcao, por }) {
    if (!j || j.vazio) return '';
    const p = (v, c = 1) => `${num(v * 100, c)}%`;
    const barras = (xs, max) => xs.map((x) => `<div class="cp-linha"><span class="cp-rot">${x.html}</span><span class="cp-barra"><i style="width:${Math.max(1, Math.min(100, (x.p / max) * 100)).toFixed(1)}%"></i></span><b>${p(x.p, x.c ?? 1)}</b></div>`).join('');
    const ehAcoes = (j.classes?.acoes || 0) >= 0.5;
    const pos = (j.posicoes || []).map((h) => { const bdr = h.s && por?.get(h.s); return { p: h.p, c: 2, html: bdr ? `<a href="${linkAcao(bdr)}" title="${esc(h.n)}: abrir o BDR ${esc(bdr)}">${esc(h.n)}</a>` : esc(h.n) }; });
    const set = ehAcoes ? (j.setores || []).map((x) => ({ p: x.p, html: esc(x.n) })) : [];
    const cls = CLASSES.filter(([k]) => fin(j.classes?.[k]) && Math.abs(j.classes[k]) >= 0.001);
    const colunas = [];
    if (pos.length) colunas.push(`<div><h4 class="mq-h4">Maiores posições</h4>${barras(pos, pos[0].p)}<p class="cp-soma">As ${pos.length} maiores somam <b>${p(j.soma)}</b> do fundo.</p></div>`);
    if (set.length) colunas.push(`<div><h4 class="mq-h4">Setores</h4>${barras(set, set[0].p)}</div>`);
    const mini = [...(set.length && cls.length === 1 ? [] : cls.map(([k, n]) => [n, p(j.classes[k])])), ...(fin(j.duration) && j.duration > 0 ? [['Duration', `${num(j.duration, 1)} anos`]] : []), ...(fin(j.prazo) && j.prazo > 0 ? [['Prazo médio', `${num(j.prazo, 1)} anos`]] : [])];
    if (!colunas.length && !mini.length) return '';
    return `<section class="card cp" style="margin-top:18px" id="etf-composicao">
      <div class="card-cab"><div><h3 class="card-titulo">Composição</h3><p class="card-sub">O que há dentro do ${esc(t)}${pos.length ? ', pelas maiores posições' : ''}</p></div></div>
      <div class="card-corpo">${colunas.length ? `<div class="cp-grade${colunas.length === 1 ? ' cp-uma' : ''}">${colunas.join('')}</div>` : ''}
      ${mini.length ? `<div class="cp-mini">${mini.map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')}</div>` : ''}
      <p class="mq-fonte">Fonte: Yahoo Finance, consulta de ${dataBr(String(j.em).slice(0, 10))}. O Yahoo não informa a data da carteira${set.length ? '; os setores são os da Morningstar, não os da B3' : ''}. Refeito toda semana.</p></div></section>`;
  }
  /** Põe o cartão antes de `alvo`, se houver composição. */
  async function montar({ etf, us, alvo, vivo, dd }) {
    if (!us || !alvo) return;
    const j = await ler(`/historico/etfs/composicao/${encodeURIComponent(us)}.json`);
    if (!vivo() || !alvo.isConnected || document.getElementById('etf-composicao')) return;
    const h = html(j, { ...dd, t: us, linkAcao: (x) => `#/acao/${encodeURIComponent(x)}`, por: papeisPorUs(raiz.PRISMA) });
    if (h) alvo.insertAdjacentHTML('beforebegin', h);
  }
  raiz.PrismaComposicao = { papeisPorUs, html, montar };
})(typeof window !== 'undefined' ? window : globalThis);
