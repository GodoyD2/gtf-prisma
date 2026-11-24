// Leitor de PDF pela posição das letras (api/_pdf-texto.js), o que lê o run de crédito privado da Safra.
// O PDF é montado AQUI, com conteúdo FICTÍCIO, no jeito do arquivo real (Chrome/Skia): fonte Type3 com /FontMatrix de
// 1/2048 e eixo y invertido, cada letra num Td/Tj próprio, a fonte trocando no meio da palavra (uma Type0 Identity-H de
// dois bytes) e trechos fora de ordem no conteúdo. É exatamente o que fazia o PDFKit devolver "Imobi / iario".
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { textoDoPdf, lerCMap, montarLinhas } from '../api/_pdf-texto.js';
import { lerSafraCreditoPrivado } from '../api/_rf-runs.js';

/** PDF 1.4 com tabela xref clássica a partir de corpos de objeto (índice + 1 = número do objeto). */
function montarPdf(corpos) {
  const partes = ['%PDF-1.4\n'];
  let pos = Buffer.byteLength(partes[0], 'latin1');
  const offs = [];
  corpos.forEach((c, i) => {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c, 'latin1');
    const cab = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
    const fim = Buffer.from('\nendobj\n', 'latin1');
    offs.push(pos);
    partes.push(Buffer.concat([cab, b, fim]));
    pos += cab.length + b.length + fim.length;
  });
  const xref = [`xref\n0 ${corpos.length + 1}\n0000000000 65535 f \n`, ...offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  partes.push(`${xref}trailer\n<< /Size ${corpos.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`);
  return Buffer.concat(partes.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1'))));
}

const stream = (dict, dados, comprimir = true) => {
  const b = comprimir ? zlib.deflateSync(Buffer.from(dados, 'latin1')) : Buffer.from(dados, 'latin1');
  return Buffer.concat([Buffer.from(`<< ${dict} /Length ${b.length}${comprimir ? ' /Filter /FlateDecode' : ''} >>\nstream\n`, 'latin1'), b, Buffer.from('\nendstream', 'latin1')]);
};

// Letras da Type0 (dois bytes): as que o arquivo real tirava do lugar. O resto vai na Type3 (um byte).
const NA_TYPE0 = new Set(['l', 'o', '0', '◆']);
const CODIGO3 = new Map();
const CODIGO0 = new Map();
const codigoDe = (c) => {
  const mapa = NA_TYPE0.has(c) ? CODIGO0 : CODIGO3;
  if (!mapa.has(c)) mapa.set(c, mapa.size + (mapa === CODIGO3 ? 1 : 0x100));
  return mapa.get(c);
};

/** Td/Tj por letra, a partir de (x, y), corpo 10 e meio em de avanço; espaço só avança; "|" de coluna avança 1,5 em. */
function letras(texto, x, y) {
  const ops = [];
  let fonteAtual = null;
  let px = x;
  let ultimo = x;
  ops.push(`1 0 0 -1 ${x} ${y} Tm`);
  for (const c of texto) {
    if (c === ' ') { px += 2.5; continue; }
    if (c === '\t') { px += 15; continue; }
    const fonte = NA_TYPE0.has(c) ? '/F2' : '/F1';
    if (fonte !== fonteAtual) { ops.push(`${fonte} 10 Tf`); fonteAtual = fonte; }
    const cod = codigoDe(c);
    const hex = fonte === '/F2' ? cod.toString(16).padStart(4, '0') : cod.toString(16).padStart(2, '0');
    ops.push(`${(px - ultimo).toFixed(4)} 0 Td <${hex}> Tj`);
    ultimo = px;
    px += 5;
  }
  return ops;
}

/** Um BT por pedaço, na ordem dada: a ordem do conteúdo NÃO é a da página. */
const bloco = (pedacos) => pedacos.map((p) => ['BT', ...letras(...p), 'ET'].join('\n')).join('\n');

function pdfDeTeste() {
  const linha1 = '◆ IPCA Isento\t1 ativos';
  const linha2 = 'Radar\t99X0000001\tCRI Imobiliaria Exemplo 2030\tImobiliario - Teste\t100K\t+7,50%\t15.jan.2030\t2,00\tJ: Sem Jan-26 | A: Vcto Jan-30';
  const posX = (s, n) => 20 + [...s.slice(0, n)].reduce((a, c) => a + (c === ' ' ? 2.5 : c === '\t' ? 15 : 5), 0);
  // A linha 2 vem ANTES da 1 no conteúdo, e o fim da linha 2 (a partir do "Imobiliario") vem num bloco separado, no fim.
  const corte = linha2.indexOf('Imobiliario');
  const conteudo = [
    '.24 0 0 -.24 0 841.92 cm',
    'q',
    '2.0833333 0 0 2.0833333 0 0 cm',
    bloco([[linha2.slice(0, corte), 20, 80]]),
    bloco([[linha1, 20, 50]]),
    bloco([[linha2.slice(corte), posX(linha2, corte), 80]]),
    'Q',
  ].join('\n');
  // Fecha os mapas de código depois de montar o conteúdo.
  const larg3 = [...CODIGO3.values()];
  const max3 = Math.max(...larg3);
  const widths = Array.from({ length: max3 + 1 }, () => 1024).join(' ');
  const cmap3 = `begincmap\n${CODIGO3.size} beginbfchar\n${[...CODIGO3].map(([c, k]) => `<${k.toString(16).padStart(2, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar\nendcmap`;
  const zero = [...CODIGO0];
  const cmap0 = `begincmap\n1 beginbfrange\n<0100> <0101> [${zero.slice(0, 2).map(([c]) => `<${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join(' ')}]\nendbfrange\n${zero.length - 2} beginbfchar\n${zero.slice(2).map(([c, k]) => `<${k.toString(16).padStart(4, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar\nendcmap`;
  return montarPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 5 0 R /F2 7 0 R >> >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',
    stream('', conteudo),
    `<< /Type /Font /Subtype /Type3 /FontMatrix [.00048828125 0 0 -.00048828125 0 0] /FirstChar 0 /LastChar ${max3} /Widths [${widths}] /FontBBox [0 0 1000 1000] /CharProcs << >> /Encoding << /Type /Encoding /Differences [0] >> /ToUnicode 6 0 R >>`,
    stream('', cmap3),
    '<< /Type /Font /Subtype /Type0 /BaseFont /Exemplo /Encoding /Identity-H /DescendantFonts [8 0 R] /ToUnicode 9 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Exemplo /DW 500 /W [256 [500 500]] >>',
    stream('', cmap0),
  ]);
}

test('remonta as linhas pela posição, mesmo com fonte trocando no meio da palavra e conteúdo fora de ordem', () => {
  const { texto, paginas, avisos } = textoDoPdf(pdfDeTeste());
  assert.equal(paginas, 1);
  assert.deepEqual(avisos, []);
  assert.deepEqual(texto.split('\n'), [
    '◆ IPCA Isento  1 ativos',
    'Radar  99X0000001  CRI Imobiliaria Exemplo 2030  Imobiliario - Teste  100K  +7,50%  15.jan.2030  2,00  J: Sem Jan-26 | A: Vcto Jan-30',
  ]);
});

test('o texto remontado é lido pelo leitor do run e a seção fecha', () => {
  const { linhas, avisos, secoes } = lerSafraCreditoPrivado(textoDoPdf(pdfDeTeste()).texto, '2026-11-19', 'safra_2026-11-19_credito_privado.pdf');
  assert.deepEqual(avisos, []);
  assert.deepEqual(secoes.map((s) => [s.nome, s.lidos, s.esperado]), [['IPCA Isento', 1, 1]]);
  const [l] = linhas;
  assert.equal(l.codigo, '99X0000001');
  assert.equal(l.ativo, 'CRI Imobiliaria Exemplo 2030');
  assert.equal(l.setor, 'Imobiliario - Teste');
  assert.equal(l.indexador, 'IPCA+');
  assert.equal(l.taxa, 7.5);
  assert.equal(l.vencimento, '2030-01-15');
  assert.equal(l.duration, 2);
});

test('o que o leitor não cobre vira aviso, não texto fora do lugar', () => {
  const pdf = montarPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    Buffer.concat([Buffer.from('<< /Length 8 /Filter /LZWDecode >>\nstream\n', 'latin1'), Buffer.from('12345678', 'latin1'), Buffer.from('\nendstream', 'latin1')]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]);
  const r = textoDoPdf(pdf);
  assert.equal(r.texto, '');
  assert.ok(r.avisos.some((a) => /LZWDecode/.test(a)), r.avisos.join(' | '));
});

test('ToUnicode: bfchar, bfrange com lista e bfrange que incrementa', () => {
  const m = lerCMap('beginbfchar\n<01> <0041>\nendbfchar\nbeginbfrange\n<10> <12> <0061>\n<20> <21> [<00E9> <25C6>]\nendbfrange');
  assert.equal(m.get(1), 'A');
  assert.equal([0x10, 0x11, 0x12].map((c) => m.get(c)).join(''), 'abc');
  assert.equal(m.get(0x20), 'é');
  assert.equal(m.get(0x21), '◆');
});

test('linhas: mesma altura junta, vão pequeno não vira espaço, vão de coluna vira dois', () => {
  const g = (c, x, y) => ({ c, x, y, adv: 5, fs: 10 });
  assert.deepEqual(montarLinhas([g('b', 5, 100), g('a', 0, 100.5), g('c', 30, 100), g('x', 0, 80)]), ['ab  c', 'x']);
});
