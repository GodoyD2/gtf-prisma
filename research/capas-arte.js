/* Edição editorial. As gravuras não contêm texto. A data e os totais vêm do pacote do dia.
 * As propriedades do SVG são compartilhadas pelas capas da home, dos planos e do PDF.
 * Na impressão, a origem local é substituída por uma URI de dados no gerador do site. */
(function (raiz) {
  'use strict';
  const CAPAS = {
    acoes: ['#234bce', '#fffce9'],
    bdrs: ['#c8c2fa', '#1b1346'],
    setores: ['#ff864b', '#33130c'],
    carteiras: ['#07584f', '#fffbe5'],
    abertura: ['#80042c', '#fff7ef'],
    mercado: ['#cfdde1', '#0a264a'],
  };
  const obter = (qual) => Object.prototype.hasOwnProperty.call(CAPAS, qual) ? CAPAS[qual] : null;
  const fundo = (qual) => obter(qual)?.[0] || '';
  const tinta = (qual) => obter(qual)?.[1] || '';
  const caminho = (qual) => obter(qual) ? `/research/editorial/${qual}.webp` : '';
  function arte(qual, { cls = '', id = 'pc', dados = '' } = {}) {
    if (!obter(qual)) return '';
    const origem = dados ? `data:image/webp;base64,${dados}` : caminho(qual);
    if (qual === 'abertura') return `<svg class="${cls}" viewBox="0 0 1200 1600" aria-hidden="true"><image width="1200" height="1600" href="${origem}"/></svg>`;
    // Vários fechamentos podem coexistir em Salvos. A imagem diária não precisa de id.
    const identificador = qual === 'mercado' ? '' : ` id="${id}-${qual}-b"`;
    return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 400 250" aria-hidden="true"><image${identificador} href="${origem}" width="400" height="288" preserveAspectRatio="none"/></svg>`;
  }
  raiz.PrismaCapas = { arte, fundo, tinta, caminho, RELATORIOS: ['acoes', 'bdrs', 'setores'] };
})(typeof window !== 'undefined' ? window : globalThis);
