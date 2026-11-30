/* Rotação relativa dos setores (#/rotacao), desde 30/11/2026. Dados de historico/rotacao/rotacao.json
 * (scripts/site-rotacao.mjs, rodada da noite; a conta está em scripts/_rotacao.mjs). A página só desenha: força no eixo
 * de baixo, impulso no de lado, e a cauda das últimas semanas. É descrição do passado, sem compra nem venda: as cores
 * separam os quadrantes e não julgam. Sem export: deixa tudo em PrismaRotacao. Testes em tests/site-rotacao.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const Q = { frente: ['Na frente', '--e4'], perdendo: ['Perdendo impulso', '--e5'], atras: ['Atrás', '--cmp-5'], ganhando: ['Ganhando impulso', '--e1'] };
  const DESC = { frente: 'força acima do normal e subindo', perdendo: 'força acima do normal, mas caindo', atras: 'força abaixo do normal e caindo', ganhando: 'força abaixo do normal, mas subindo' };
  /** A escala dos dois eixos: simétrica em torno de 100, com todos os pontos da cauda dentro. */
  function escala(itens, cauda) {
    let d = 1;
    for (const x of itens) for (const p of x.p.slice(-cauda)) if (p) d = Math.max(d, Math.abs(p[0] - 100), Math.abs(p[1] - 100));
    return d * 1.12;
  }
  function desenho({ itens, cauda, W, H, cor, esc, sel, nome }) {
    const m = { t: 10, r: 10, b: 26, l: 30 }; const iw = W - m.l - m.r; const ih = H - m.t - m.b;
    const e = escala(itens, cauda);
    const X = (v) => m.l + ((v - (100 - e)) / (2 * e)) * iw; const Y = (v) => m.t + ih - ((v - (100 - e)) / (2 * e)) * ih;
    const cx = X(100); const cy = Y(100);
    const fundo = (x, y, k) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(iw / 2).toFixed(1)}" height="${(ih / 2).toFixed(1)}" fill="${cor(Q[k][1])}" opacity="0.07"/>`;
    const rot = (x, y, k, a) => `<text x="${x}" y="${y}" font-size="11.5" font-weight="650" fill="${cor('--tinta-3')}" text-anchor="${a}">${Q[k][0]}</text>`;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rotação relativa" font-family="Inter, sans-serif">`;
    s += fundo(m.l, m.t, 'ganhando') + fundo(cx, m.t, 'frente') + fundo(m.l, cy, 'atras') + fundo(cx, cy, 'perdendo');
    s += `<line x1="${cx}" x2="${cx}" y1="${m.t}" y2="${m.t + ih}" stroke="${cor('--linha')}"/><line x1="${m.l}" x2="${m.l + iw}" y1="${cy}" y2="${cy}" stroke="${cor('--linha')}"/>`;
    s += rot(m.l + 8, m.t + 17, 'ganhando', 'start') + rot(m.l + iw - 8, m.t + 17, 'frente', 'end') + rot(m.l + 8, m.t + ih - 8, 'atras', 'start') + rot(m.l + iw - 8, m.t + ih - 8, 'perdendo', 'end');
    s += `<text x="${m.l + iw}" y="${H - 8}" font-size="11" fill="${cor('--tinta-3')}" text-anchor="end">Força contra ${esc(nome)} →</text><text transform="translate(16 ${m.t}) rotate(-90)" font-size="11" fill="${cor('--tinta-3')}" text-anchor="end">Impulso →</text>`;
    const ocupado = [];
    const ordem = [...itens].sort((a, b) => (a.id === sel) - (b.id === sel));
    for (const x of ordem) {
      const p = x.p.slice(-cauda).filter(Boolean); if (!p.length) continue;
      const c = cor(Q[x.q][1]); const apagado = sel && sel !== x.id;
      s += `<g opacity="${apagado ? 0.16 : 1}" data-id="${esc(x.id)}" class="rr-item">`;
      s += `<path d="${p.map((q, k) => `${k ? 'L' : 'M'}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join('')}" fill="none" stroke="${c}" stroke-width="${sel === x.id ? 2.6 : 1.7}" stroke-linejoin="round" opacity="0.75"/>`;
      p.slice(0, -1).forEach((q) => { s += `<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="2" fill="${c}"/>`; });
      const [fx, fy] = p.at(-1); const px = X(fx); let py = Y(fy);
      s += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5.5" fill="${c}" stroke="${cor('--papel')}" stroke-width="1.5"/>`;
      // O nome do lado em que cabe, descendo enquanto bater em outro já escrito.
      const txt = W < 480 ? x.curto || x.n : x.n; const lg = txt.length * 6.1; const dir = px + 10 + lg < W - 4;
      let ty = py + 4; const x0 = dir ? px + 9 : px - 9 - lg;
      for (let k = 0; k < 8 && ocupado.some((o) => Math.abs(o.y - ty) < 12 && o.x < x0 + lg && o.x + o.l > x0); k++) ty += 12;
      ocupado.push({ x: x0, y: ty, l: lg });
      s += `<text x="${(dir ? px + 9 : px - 9).toFixed(1)}" y="${ty.toFixed(1)}" font-size="11" font-weight="600" fill="${cor('--tinta')}" text-anchor="${dir ? 'start' : 'end'}" paint-order="stroke" stroke="${cor('--papel')}" stroke-width="3">${esc(txt)}</text></g>`;
    }
    return `${s}</svg>`;
  }
  const CURTO = { 'Petróleo, Gás e Biocombustíveis': 'Petróleo', 'Tecnologia da Informação': 'Tecnologia', 'Consumo não Cíclico': 'Cons. básico', 'Consumo Cíclico': 'Cons. cíclico', 'Materiais Básicos': 'Materiais', 'Utilidade Pública': 'Utilidade', 'Bens Industriais': 'Industriais', 'Materiais básicos': 'Materiais', 'Utilidade pública': 'Utilidade' };

  function pagina(dd) {
    const { $, $$, esc, num, css, dataBr, aoSair, nomeSetor } = dd;
    const estado = { g: 'b3', cauda: 8, sel: null };
    return {
      titulo: () => 'Rotação dos setores',
      html: () => `<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Rotação dos setores</h1><p class="pag-sub">Que setores andam melhor ou pior que o índice, e para que lado cada um está indo. Um ponto por semana; a bolinha grande é a última.</p></div></div>
        <div class="ac-ctl"><div class="seg rolavel" id="rr-g"></div><div class="seg" id="rr-c" aria-label="Semanas na cauda">${[4, 8, 13, 26].map((n) => `<button type="button" data-c="${n}"${n === 8 ? ' class="on"' : ''}>${n} sem.</button>`).join('')}</div></div>
        <div class="mq-di rr-grade"><section class="card"><div class="card-corpo"><div id="rr-d"><p class="mudo">Carregando…</p></div></div></section><section class="card"><div class="card-cab"><div><h3 class="card-titulo">Onde cada um está</h3><p class="card-sub">Toque para destacar no gráfico</p></div></div><div id="rr-t"></div></section></div>
        <section class="card mq-sec"><div class="card-corpo"><h3 class="card-titulo">Como ler</h3><ul class="rr-ler">${Object.entries(Q).map(([k, [n, c]]) => `<li><i style="background:var(${c})"></i><b>${n}</b>: ${DESC[k]}.</li>`).join('')}</ul><p class="mq-fonte" id="rr-f"></p></div></section></div>`,
      async montar() {
        let vivo = true; let ro = null; aoSair(() => { vivo = false; ro?.disconnect(); });
        let j = null;
        try { const r = await fetch('/historico/rotacao/rotacao.json'); j = r.ok ? JSON.parse(await r.text()) : null; } catch (e) { j = null; }
        if (!vivo || !$('#rr-d')) return;
        if (!j?.grupos?.length) { $('#rr-d').innerHTML = '<p class="mudo" style="margin:0">A rotação ainda não saiu. Ela é refeita toda noite.</p>'; return; }
        if (!j.grupos.some((g) => g.id === estado.g)) estado.g = j.grupos[0].id;
        $('#rr-g').innerHTML = j.grupos.map((g) => `<button type="button" data-g="${g.id}"${g.id === estado.g ? ' class="on"' : ''}>${esc(g.nome)}</button>`).join('');
        $$('#rr-c button').forEach((b) => b.classList.toggle('on', Number(b.dataset.c) === estado.cauda));
        const pintar = () => {
          const el = $('#rr-d'); if (!vivo || !el) return;
          const g = j.grupos.find((x) => x.id === estado.g);
          const itens = g.itens.map((x) => ({ ...x, n: nomeSetor ? nomeSetor(x.n) : x.n, curto: CURTO[x.n] || x.n }));
          const W = Math.max(260, el.clientWidth);
          el.innerHTML = desenho({ itens, cauda: estado.cauda, W, H: Math.round(Math.min(560, Math.max(330, W * 0.82))), cor: (v) => css(v), esc, sel: estado.sel, nome: g.ref });
          $('#rr-t').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab"><thead><tr><th>Setor</th><th>Posição</th><th class="num">Força</th><th class="num">Impulso</th></tr></thead><tbody>${[...itens].sort((a, b) => b.p.at(-1)[0] - a.p.at(-1)[0]).map((x) => `<tr class="link${estado.sel === x.id ? ' on' : ''}" data-id="${esc(x.id)}"><td><b>${esc(W < 480 ? x.curto : x.n)}</b>${x.papeis && W >= 480 ? ` <span class="mudo">${x.papeis}</span>` : ''}</td><td><i class="rr-cor" style="background:var(${Q[x.q][1]})"></i>${Q[x.q][0]}</td><td class="num">${num(x.p.at(-1)[0], 1)}</td><td class="num">${num(x.p.at(-1)[1], 1)}</td></tr>`).join('')}</tbody></table></div>`;
          $('#rr-f').innerHTML = `Força: o preço do setor sobre o do ${esc(g.ref)}, na média de ${j.params.suav} semanas, em desvios da própria média de ${j.params.z} semanas, somado a 100. Impulso: quanto a força mudou em ${j.params.mom} semanas, medido do mesmo jeito. Acima de 100 é acima do normal do próprio setor no último ano, o que não quer dizer alta: um setor pode estar na frente caindo menos que o índice. ${esc(g.nota)} Descreve o que já aconteceu, não é previsão nem recomendação. Fonte: ${g.id === 'eua' ? 'Yahoo Finance' : 'B3'}, semanas até ${dataBr(g.ate)}. Conta do Prisma inspirada na do OpenBB (Apache 2.0).`;
        };
        pintar();
        let w = $('#rr-d').clientWidth; ro = new ResizeObserver(() => { const n = $('#rr-d')?.clientWidth; if (n && n !== w) { w = n; pintar(); } }); ro.observe($('#rr-d'));
        $('#rr-g').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (!b) return; estado.g = b.dataset.g; estado.sel = null; $$('#rr-g button').forEach((x) => x.classList.toggle('on', x === b)); pintar(); });
        $('#rr-c').addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b) return; estado.cauda = Number(b.dataset.c); $$('#rr-c button').forEach((x) => x.classList.toggle('on', x === b)); pintar(); });
        const marcar = (ev) => { const x = ev.target.closest('[data-id]'); const id = x?.dataset.id || null; estado.sel = estado.sel === id ? null : id; pintar(); };
        $('#rr-t').addEventListener('click', marcar); $('#rr-d').addEventListener('click', marcar);
      },
    };
  }
  raiz.PrismaRotacao = { pagina, escala, desenho, QUADRANTES: Q };
})(typeof window !== 'undefined' ? window : globalThis);
