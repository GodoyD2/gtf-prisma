/* A arte das capas dos relatórios do Research (desde 27/11/2026).
 * Pedido do dono: no vídeo de divulgação as capas do Guia de Ações e do Guia de BDRs ganharam desenho próprio, porque as
 * do site eram "muito genérico e igual um ao outro", e ele pediu o mesmo "no próprio site". Cada relatório tem a sua
 * tinta e o seu desenho: as velas e a linha que sobe (ações), o globo e a rota entre dois mercados (BDRs) e a rosca dos
 * setores (setoriais).
 *
 * Quem usa: a estante da home (research/estante.js) e a capa do PDF dos guias (scripts/site-guias-pdf.mjs, que entrega a
 * arte ao app/js/guia-pdf.js). Script comum, sem import nem export: deixa tudo em PrismaCapas, no site e no Node.
 * É só desenho: nenhum traço aqui é dado, e número nenhum sai deste arquivo.
 */
(function (raiz) {
  // [abertura, fechamento, máxima, mínima, alta?] de cada vela, em y do desenho (400 x 250).
  const VELAS = [[176, 196, 168, 204, 0], [160, 184, 150, 192, 1], [150, 168, 142, 178, 1], [156, 172, 146, 180, 0], [128, 158, 118, 166, 1], [112, 134, 104, 142, 1], [118, 132, 108, 140, 0], [88, 120, 78, 128, 1], [62, 92, 52, 100, 1]]
    .map(([a, b, h, l, alta], i) => {
      const x = 48 + i * 38; const c = alta ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.36)';
      return `<path d="M${x} ${h}V${l}" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/><rect x="${x - 10}" y="${a}" width="20" height="${b - a}" rx="3" fill="${c}"/>`;
    }).join('');
  const SOBE = 'M28 214C90 204 130 196 170 186S250 160 290 146S350 116 372 96';
  const FATIAS = (() => {
    const C = 2 * Math.PI * 70; const partes = [0.30, 0.24, 0.18, 0.16, 0.12]; const cores = ['#e8a23a', '#ef6b4d', '#a994ff', '#4fb6ff', '#3fd3c4'];
    let ini = 0;
    return partes.map((f, i) => {
      const len = f * C - 5;
      const s = `<circle cx="150" cy="128" r="70" fill="none" stroke="${cores[i]}" stroke-width="30" stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${(-ini).toFixed(1)}" transform="rotate(-90 150 128)"/>`;
      ini += f * C; return s;
    }).join('');
  })();

  const CAPAS = {
    // Guia de Ações: velas e a linha que sobe.
    acoes: {
      fundo: 'linear-gradient(160deg,#1a2a8f 0%,#0b1245 55%,#070a24 100%)', tinta: '#c9d5ff',
      arte: (id) => `<defs><filter id="${id}-b" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="6"/></filter></defs>
        <path d="M28 60H372M28 120H372M28 180H372" stroke="rgba(255,255,255,.1)" stroke-width="1"/>${VELAS}
        <path d="${SOBE}" fill="none" stroke="#9fb4ff" stroke-width="8" filter="url(#${id}-b)" opacity=".8"/>
        <path d="${SOBE}" fill="none" stroke="#c9d5ff" stroke-width="3.5" stroke-linecap="round"/><circle cx="372" cy="96" r="6" fill="#fff"/>`,
    },
    // Guia de BDRs: o globo e a rota entre dois mercados.
    bdrs: {
      fundo: 'linear-gradient(160deg,#0c5a66 0%,#0a2b45 55%,#081226 100%)', tinta: '#7df0e2',
      arte: () => `<circle cx="200" cy="128" r="96" fill="rgba(125,240,226,.09)"/>
        <g fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2"><ellipse cx="200" cy="128" rx="58" ry="96"/><ellipse cx="200" cy="128" rx="20" ry="96"/><path d="M104 128H296M117 80H283M117 176H283"/></g>
        <circle cx="200" cy="128" r="96" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="2.5"/>
        <path d="M150 156Q186 58 254 92" fill="none" stroke="#7df0e2" stroke-width="3.5" stroke-dasharray="1 9" stroke-linecap="round"/>
        <circle cx="150" cy="156" r="15" fill="rgba(125,240,226,.25)"/><circle cx="150" cy="156" r="7" fill="#7df0e2"/><circle cx="254" cy="92" r="15" fill="rgba(125,240,226,.25)"/><circle cx="254" cy="92" r="7" fill="#7df0e2"/>`,
    },
    // Guias setoriais: a rosca dos setores.
    setores: {
      fundo: 'linear-gradient(160deg,#6a3a12 0%,#2b1710 55%,#120b0a 100%)', tinta: '#f3c27a',
      arte: () => `${FATIAS}<rect x="264" y="86" width="108" height="14" rx="7" fill="#e8a23a"/><rect x="264" y="121" width="80" height="14" rx="7" fill="#ef6b4d"/><rect x="264" y="156" width="54" height="14" rx="7" fill="#a994ff"/>`,
    },
  };

  /** O desenho de um relatório, em SVG (400 x 250). `id` separa os ids internos quando a mesma arte sai duas vezes na página. */
  function arte(qual, { cls = '', id = 'pc' } = {}) {
    const c = CAPAS[qual];
    return c ? `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 400 250" aria-hidden="true">${c.arte(`${id}-${qual}`)}</svg>` : '';
  }
  const fundo = (qual) => CAPAS[qual]?.fundo || '';
  const tinta = (qual) => CAPAS[qual]?.tinta || '';

  raiz.PrismaCapas = { arte, fundo, tinta, RELATORIOS: Object.keys(CAPAS) };
})(typeof window !== 'undefined' ? window : globalThis);
