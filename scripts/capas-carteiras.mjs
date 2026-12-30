// Compõe a arte das capas das três carteiras a partir das fotos de dados/capas/.
//
//   node scripts/capas-carteiras.mjs            -> grava em app/img/capas/2027/
//   node scripts/capas-carteiras.mjs <pasta>    -> ensaio em outra pasta
//
// A arte é imagem pronta, com o corte, as faixas e o clarão já dentro dela: com
// máscara ou filtro no CSS o Chrome rasteriza em blocos no PDF e a emenda aparece.
// O texto continua sendo texto, desenhado pelo relatorio.js por cima.
//
// Cada carteira tem duas peças: o slide 16:9 e a capa em pé da nota A4. As medidas
// abaixo estão em pixels da página (1280 x 720 e 794 x 1123).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MODELO_DA_NOTA } from '../app/js/relatorio.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.resolve(process.argv[2] || path.join(RAIZ, 'app', 'img', 'capas', '2027'));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/* lado, x, y: tamanho e posição da foto (quadrada) na página. cor e luz: saturação e brilho da foto no painel. */
const PECAS = {
  bdrs: { deck: { lado: 1010, x: 478, y: -48 }, cor: 0.92, luz: 1.1 },
  agressiva: { deck: { lado: 860, x: 420, y: -84 }, cor: 0.9 },
  dividendos: { deck: { lado: 900, x: 420, y: -40 }, cor: 0.95 },
};

/* pe: onde o corte encosta no pé da área da foto. k: inclinação. */
const K = 0.42;
const TELAS = {
  deck: { l: 1280, a: 720, topo: 0, base: 720, pe: 590, some: 270 },
};

function svg(foto, tela, p, cor, luz = 1) {
  const { l, a, topo, base, pe, some } = tela;
  const x = (y, d = 0) => pe + d + K * (base - y);
  // Paralelogramo entre dois cortes paralelos; `ate` nulo vai até a borda direita.
  const faixa = (de, ate, y0 = topo, y1 = base) => (ate === null
    ? `${x(y0, de)},${y0} ${l + 400},${y0} ${l + 400},${y1} ${x(y1, de)},${y1}`
    : `${x(y0, de)},${y0} ${x(y0, ate)},${y0} ${x(y1, ate)},${y1} ${x(y1, de)},${y1}`);
  const img = (extra) => `<image href="${foto}" x="${p.x}" y="${p.y}" width="${p.lado}" height="${p.lado}" preserveAspectRatio="none" ${extra}/>`;
  const meio = topo + (base - topo) * 0.42;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${a}" viewBox="0 0 ${l} ${a}">
  <defs>
    <filter id="duo" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
      <feColorMatrix values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0"/>
      <feComponentTransfer><feFuncR type="table" tableValues=".055 .17 .42 .74 .95"/><feFuncG type="table" tableValues=".065 .20 .46 .77 .96"/><feFuncB type="table" tableValues=".235 .45 .72 .90 1"/></feComponentTransfer>
    </filter>
    <filter id="claro" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
      <feColorMatrix values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0"/>
      <feComponentTransfer><feFuncR type="table" tableValues=".78 .90 1"/><feFuncG type="table" tableValues=".80 .91 1"/><feFuncB type="table" tableValues=".90 .96 1"/></feComponentTransfer>
    </filter>
    <filter id="cor" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix type="saturate" values="${cor}"/><feComponentTransfer><feFuncR type="linear" slope="${luz}"/><feFuncG type="linear" slope="${luz}"/><feFuncB type="linear" slope="${luz}"/></feComponentTransfer></filter>
    <linearGradient id="some" gradientUnits="userSpaceOnUse" x1="${x(meio, -some)}" y1="${meio}" x2="${x(meio)}" y2="${meio + K * some}"><stop offset="0" stop-color="#000"/><stop offset=".5" stop-color="#5a5a5a"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="m"><rect width="${l}" height="${a}" fill="url(#some)"/></mask>
    <!-- a foto acaba antes da página: a beirada esquerda dela se dissolve no branco -->
    <linearGradient id="gb" gradientUnits="userSpaceOnUse" x1="${p.x}" y1="0" x2="${p.x + 130}" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="borda"><rect width="${l}" height="${a}" fill="url(#gb)"/></mask>
    <linearGradient id="gd" gradientUnits="userSpaceOnUse" x1="0" y1="${base * 0.12}" x2="0" y2="${base * 0.62}"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="desce"><rect width="${l}" height="${a}" fill="url(#gd)"/></mask>
    <linearGradient id="sombra" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="#0d1038" stop-opacity="0"/><stop offset="1" stop-color="#0d1038" stop-opacity=".55"/></linearGradient>
    <linearGradient id="lado" gradientUnits="userSpaceOnUse" x1="${x(meio)}" y1="${meio}" x2="${x(meio, 210)}" y2="${meio + K * 210}"><stop offset="0" stop-color="#171b52" stop-opacity=".38"/><stop offset="1" stop-color="#171b52" stop-opacity="0"/></linearGradient>
    <linearGradient id="fio" gradientUnits="userSpaceOnUse" x1="${x(base) - 40}" y1="0" x2="${l}" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/></linearGradient>
    <clipPath id="area"><rect x="0" y="${topo}" width="${l}" height="${base - topo}"/></clipPath>
    <clipPath id="painel"><polygon points="${faixa(0, null)}"/></clipPath>
    <clipPath id="f1"><polygon points="${faixa(-44, 0)}"/></clipPath>
    <clipPath id="f2"><polygon points="${faixa(-104, -44)}"/></clipPath>
  </defs>
  <rect width="${l}" height="${a}" fill="#fff"/>
  <g clip-path="url(#area)">
    <g mask="url(#m)"><g mask="url(#borda)">${img('filter="url(#claro)"')}</g></g>
    <g mask="url(#desce)"><g clip-path="url(#f2)"><rect width="${l}" height="${a}" fill="#2b3180" opacity=".18"/>${img('filter="url(#duo)" opacity=".45"')}</g></g>
    <g clip-path="url(#f1)"><rect width="${l}" height="${a}" fill="#171b52"/>${img('filter="url(#duo)"')}<rect width="${l}" height="${a}" fill="#2b3180" opacity=".42"/></g>
    <g clip-path="url(#painel)">
      <rect width="${l}" height="${a}" fill="#0d1038"/>
      ${img('filter="url(#cor)"')}
      <rect y="${topo}" width="${l}" height="${base - topo}" fill="url(#sombra)"/>
      <rect width="${l}" height="${a}" fill="url(#lado)"/>
    </g>
    <line x1="${x(base) - 40}" x2="${l}" y1="${base - 62}" y2="${base - 62}" stroke="url(#fio)" stroke-width="1.4"/>
    <line x1="${l - 212}" y1="${base - 132}" x2="${l - 212 + 132 * 0.62}" y2="${base}" stroke="#fff" stroke-opacity=".9" stroke-width="1.4"/>
  </g></svg>`;
}

/*
 * A nota é uma página em pé e tem desenho próprio, em dois modelos (o que vale é MODELO_DA_NOTA, no relatorio.js):
 * a: a foto toma a página e escurece no pé, onde ficam o título e a ficha, em branco;
 * b: o da capa antiga, com a foto em azul-marinho saindo do branco, as faixas e os fios.
 */
const NOTA = { l: 794, a: 1123 };
const FOTO_NOTA = {
  a: { bdrs: { lado: 1060, x: -76, y: 0, topo: 0.62 }, agressiva: { lado: 1000, x: -196, y: -46, topo: 0.3 }, dividendos: { lado: 1060, x: -250, y: 0, topo: 0.3 } },
  b: { bdrs: { lado: 868, x: -39, y: 256, sobe: 215, some: 160 }, agressiva: { lado: 900, x: -96, y: 224 }, dividendos: { lado: 884, x: -80, y: 240 } },
};
const PE = '#08182b';

function svgNota(modelo, foto, p, cor, luz = 1) {
  const { l, a } = NOTA;
  // sobe e some: quanto o clarão da diagonal sobe e a altura do clarão do topo. A bandeira só se lê inteira.
  const { sobe = 0, some = 300 } = p;
  const img = (filtro) => `<image href="${foto}" x="${p.x}" y="${p.y}" width="${p.lado}" height="${p.lado}" filter="url(#${filtro})"/>`;
  const parada = (o, op, c = '#fff') => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`;
  const abre = `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${a}" viewBox="0 0 ${l} ${a}"><defs>`;
  if (modelo === 'a') {
    const fim = p.y + p.lado;
    return `${abre}
    <filter id="cor" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix type="saturate" values="${cor}"/><feComponentTransfer><feFuncR type="linear" slope="${luz}"/><feFuncG type="linear" slope="${luz}"/><feFuncB type="linear" slope="${luz}"/></feComponentTransfer></filter>
    <linearGradient id="alto" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="250">${parada(0, p.topo, PE)}${parada(1, 0, PE)}</linearGradient>
    <linearGradient id="pe" gradientUnits="userSpaceOnUse" x1="0" y1="540" x2="0" y2="${Math.min(fim, 990)}">${parada(0, 0, PE)}${parada(0.62, 0.9, PE)}${parada(1, 1, PE)}</linearGradient></defs>
    <rect width="${l}" height="${a}" fill="${PE}"/>${img('cor')}
    <rect width="${l}" height="250" fill="url(#alto)"/><rect y="540" width="${l}" height="${a - 540}" fill="url(#pe)"/></svg>`;
  }
  return `${abre}
    <filter id="duo" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="table" tableValues=".07 .20 .50 .80 1"/><feFuncG type="table" tableValues=".075 .23 .54 .83 1"/><feFuncB type="table" tableValues=".27 .50 .77 .94 1"/></feComponentTransfer></filter>
    <linearGradient id="diagonal" gradientUnits="userSpaceOnUse" x1="300" y1="${330 - sobe}" x2="440" y2="${700 - sobe}">${parada(0, 1)}${parada(0.35, 0.86)}${parada(1, 0)}</linearGradient>
    <linearGradient id="topo" x1="0" y1="0" x2="0" y2="1">${parada(0, 1)}${parada(1, 0)}</linearGradient>
    <radialGradient id="claro" gradientUnits="userSpaceOnUse" cx="40" cy="1130" r="760" gradientTransform="translate(0 700) scale(1 .38)">${parada(0, 1)}${parada(0.6, 0.94)}${parada(1, 0)}</radialGradient>
    <linearGradient id="faixa" gradientUnits="userSpaceOnUse" x1="0" y1="420" x2="0" y2="760">${parada(0, 0, '#2b3180')}${parada(1, 0.6, '#2b3180')}</linearGradient></defs>
    <rect width="${l}" height="${a}" fill="#fff"/>${img('duo')}
    <polygon points="430,420 540,420 245,1123 135,1123" fill="url(#faixa)"/><polygon points="600,420 794,420 794,1123 305,1123" fill="url(#faixa)"/>
    <rect width="${l}" height="${a}" fill="url(#diagonal)"/><rect width="${l}" height="${p.y + 1}" fill="#fff"/><rect y="${p.y}" width="${l}" height="${some}" fill="url(#topo)"/><rect width="${l}" height="${a}" fill="url(#claro)"/>
    <line x1="560" x2="${l}" y1="1030" y2="1030" stroke="#fff" stroke-width="1.4"/><line x1="700" y1="930" x2="${l}" y2="1082" stroke="#fff" stroke-width="1.4"/></svg>`;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capas-'));
fs.mkdirSync(SAIDA, { recursive: true });
for (const [nome, peca] of Object.entries(PECAS)) {
  const foto = `data:image/jpeg;base64,${fs.readFileSync(path.join(RAIZ, 'dados', 'capas', `${nome}.jpg`)).toString('base64')}`;
  for (const [tipo, tela] of Object.entries({ ...TELAS, nota: NOTA })) {
    const html = path.join(tmp, `${nome}-${tipo}.html`);
    const png = path.join(tmp, `${nome}-${tipo}.png`);
    const jpg = path.join(SAIDA, `${nome}${tipo === 'nota' ? '-nota' : ''}.jpg`);
    fs.writeFileSync(html, `<!doctype html><style>*{margin:0}svg{display:block}</style>${tipo === 'nota' ? svgNota(MODELO_DA_NOTA, foto, FOTO_NOTA[MODELO_DA_NOTA][nome], peca.cor, peca.luz) : svg(foto, tela, peca[tipo], peca.cor, peca.luz)}`);
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2',
      `--window-size=${tela.l},${tela.a}`, `--screenshot=${png}`, `file://${html}`], { stdio: 'ignore' });
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', png, '--out', jpg], { stdio: 'ignore' });
    console.log(`  ${path.basename(jpg).padEnd(22)} ${(fs.statSync(jpg).size / 1024).toFixed(0)} KB`);
  }
}
fs.rmSync(tmp, { recursive: true });
