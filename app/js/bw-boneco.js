// O boneco do assistente: um robozinho em pixel art, 16 x 18, nas cores da casa (azul-marinho e
// dourado) com o olho no ciano do Prisma. Desenhado a partir de um mapa de caracteres, sem arquivo
// de imagem: cada letra é uma cor e cada linha corrida da mesma cor vira um retângulo só.
//
// Estados por classe no contêiner (CSS em bw.css): parado pisca e flutua; .pensando olha de um lado
// para o outro com a antena piscando; .feliz fecha os olhos em arco por um instante.

const CORES = {
  o: '#0b1430', // contorno
  n: '#e9eefc', // cabeça, branco-gelo: aparece no tema claro e no escuro
  b: '#ffffff', // brilho da cabeça
  s: '#b8c3e6', // sombra do queixo
  N: '#2d4fa3', // corpo, azul da casa
  g: '#f2c94c', // dourado
  G: '#c9a227', // dourado escuro
  v: '#0a1024', // visor
  r: '#ff9db2', // bochecha
  m: '#3a4466', // boca
};

// Cabeça com visor, orelhas douradas, bochechas, corpo com a luz do peito, braços e pés. Os olhos
// ficam fora do mapa, em grupos próprios, para piscar e mudar de expressão sem redesenhar o resto.
const MAPA = [
  '.......gg.......',
  '.......GG.......',
  '.......oo.......',
  '...oooooooooo...',
  '..onnnnnnnnnno..',
  '.onbbnnnnnnnnno.',
  'Gonvvvvvvvvvvnog',
  'Gonvvvvvvvvvvnog',
  '.onvvvvvvvvvvno.',
  '.onvvvvvvvvvvno.',
  '.onrnnmnnmnnrno.',
  '..onsssmmsssno..',
  '...oooooooooo...',
  '.....oNNNNNo....',
  '...ooNNgGgNNoo..',
  '..oGoNNNNNNoGo..',
  '...ooNNNNNNoo...',
  '....oo....oo....',
];

/** Linhas corridas da mesma cor viram um <rect> só. */
function retangulos(mapa, deslocY = 0) {
  const out = [];
  mapa.forEach((linha, y) => {
    let x = 0;
    while (x < linha.length) {
      const c = linha[x];
      let fim = x;
      while (linha[fim + 1] === c) fim++;
      if (CORES[c]) out.push(`<rect x="${x}" y="${y + deslocY}" width="${fim - x + 1}" height="1" fill="${CORES[c]}"/>`);
      x = fim + 1;
    }
  });
  return out.join('');
}

const OLHO = '#7fe8ff';
const px = (x, y, cor = OLHO) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${cor}"/>`;
// Olho aberto: 2 x 2 com um ponto de brilho branco. Feliz: um arco (^) em cada olho.
const olhosAbertos = [[4, 7], [5, 7], [4, 8], [5, 8], [10, 7], [11, 7], [10, 8], [11, 8]].map(([x, y]) => px(x, y)).join('') + px(4, 7, '#ffffff') + px(10, 7, '#ffffff');
const olhosFelizes = [[4, 7], [5, 7], [3, 8], [6, 8], [10, 7], [11, 7], [9, 8], [12, 8]].map(([x, y]) => px(x, y)).join('');

/** SVG do boneco. `tamanho` em px de altura; a largura segue a proporção 16:18. */
export function bonecoSvg({ tamanho = 36, rotulo = 'Assistente' } = {}) {
  return `<svg class="bwi-boneco" viewBox="0 0 16 18" width="${Math.round((tamanho * 16) / 18)}" height="${tamanho}" shape-rendering="crispEdges" role="img" aria-label="${rotulo}">
    <g class="bwi-corpo">${retangulos(MAPA)}
      <rect class="bwi-antena" x="7" y="0" width="2" height="1" fill="#fff3c4"/>
      <rect class="bwi-peito" x="8" y="14" width="1" height="1" fill="#fff3c4"/>
      <g class="bwi-olhos">${olhosAbertos}</g>
      <g class="bwi-olhos-felizes">${olhosFelizes}</g>
    </g>
  </svg>`;
}
