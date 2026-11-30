// Indicadores de estrutura do gráfico avançado (research/grafico-avancado.js, globalThis.PrismaGraficoEstrutura): swings,
// quebras, liquidez, blocos de ordem, lacunas, banda por ATR e perfil de volume. Velas montadas à mão, nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../research/grafico-avancado.js';

const E = globalThis.PrismaGraficoEstrutura;
const GA = globalThis.PrismaGraficoAvancado;
/** [abertura, máxima, mínima, fechamento, volume] */
const velas = (...l) => l.map(([open, high, low, close, v = null], time) => ({ time, open, high, low, close, v }));
/** Vela de meio ponto em volta do fechamento. */
const deFech = (...cs) => velas(...cs.map((c) => [c, c + 0.5, c - 0.5, c]));
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);

test('swings: topo e fundo confirmados pelas n velas de cada lado; no empate, a primeira', () => {
  const s = E.swings(deFech(10, 11, 14, 12, 9, 10, 11), 2);
  assert.deepEqual(s, [{ i: 2, dir: 1, p: 14.5, conf: 4 }, { i: 4, dir: -1, p: 8.5, conf: 6 }]);
  const emp = E.swings(deFech(10, 14, 14, 10, 9), 1).filter((x) => x.dir > 0);
  assert.deepEqual(emp.map((x) => x.i), [1], 'máximas iguais: só a primeira');
});

test('swings: nada nas n últimas velas (a vela de hoje não vira topo) e nada em série curta', () => {
  assert.deepEqual(E.swings(deFech(1, 2, 3, 4, 9), 1), []);
  assert.deepEqual(E.swings(deFech(1, 5, 1), 2), []);
  assert.deepEqual(E.swings([], 5), []);
});

test('swings não redesenham o passado: a série cortada dá os mesmos swings já confirmados', () => {
  const c = Array.from({ length: 120 }, (_, i) => 50 + 8 * Math.sin(i / 4) + 3 * Math.sin(i * 1.7));
  const todas = deFech(...c);
  for (const n of [40, 77, 100]) assert.deepEqual(E.swings(todas.slice(0, n), 3), E.swings(todas, 3).filter((s) => s.conf < n));
  const q = (b) => E.quebrasDeEstrutura(b, E.swings(b, 3));
  for (const n of [40, 77, 100]) assert.deepEqual(q(todas.slice(0, n)), q(todas).filter((x) => x.j < n));
});

test('quebras: BOS no sentido, CHoCH na virada, cada nível uma vez só', () => {
  //          0   1   2   3   4   5   6   7   8  9
  const b = deFech(10, 12, 10, 13, 11, 14, 12, 10, 9, 8);
  const q = E.quebrasDeEstrutura(b, E.swings(b, 1));
  // Topo 12,5 (vela 1) quebrado na 3; topo 13,5 (vela 3) na 5; fundo 10,5 (vela 4) perdido na 7.
  assert.deepEqual(q.map((x) => [x.tipo, x.dir, x.i, x.j, x.p]), [['BOS', 1, 1, 3, 12.5], ['BOS', 1, 3, 5, 13.5], ['CHoCH', -1, 4, 7, 10.5]]);
});

test('quebra é pelo fechamento: pavio acima do topo não conta', () => {
  const b = velas([10, 10.5, 9.5, 10], [12, 12.5, 11.5, 12], [10, 10.5, 9.5, 10], [12, 15, 11.5, 12], [11, 11.5, 10.5, 11]);
  assert.deepEqual(E.quebrasDeEstrutura(b, E.swings(b, 1)).filter((x) => x.p === 12.5), []);
});

test('primeira passagem bate com a busca vela a vela, com e sem empate', () => {
  const c = Array.from({ length: 200 }, (_, i) => Math.round(50 + 9 * Math.sin(i / 7) + 5 * Math.sin(i * 2.3)));
  const b = deFech(...c);
  const itens = c.map((p, i) => ({ p: p + (i % 5) - 2, dir: i % 2 ? 1 : -1, de: (i * 7) % 190 }));
  for (const estrito of [false, true]) {
    const bruto = itens.map((x) => { for (let j = x.de; j < b.length; j++) if (x.dir > 0 ? (estrito ? b[j].high > x.p : b[j].high >= x.p) : (estrito ? b[j].low < x.p : b[j].low <= x.p)) return j; return null; });
    assert.deepEqual(E.primeiraPassagem(b, itens, estrito), bruto);
  }
});

test('liquidez: some quando o preço toca o nível (igual também é toque)', () => {
  const b = deFech(10, 14, 10, 12, 8, 11);
  assert.deepEqual(E.liquidez(b, E.swings(b, 1)).map((x) => [x.i, x.p]), [[1, 14.5], [3, 12.5], [4, 7.5]]);
  const tocada = [...b, { time: 6, open: 12, high: 14.5, low: 11, close: 12 }];
  assert.ok(!E.liquidez(tocada, E.swings(tocada, 1)).some((x) => x.i === 1));
});

test('bloco de ordem: a vela mais baixa entre o topo e a quebra; morre só quando o preço atravessa', () => {
  const b = deFech(10, 12, 9, 10, 13, 12);
  const ob = (v) => E.blocosDeOrdem(v, E.quebrasDeEstrutura(v, E.swings(v, 1)));
  assert.deepEqual(ob(b), [{ i: 2, j: 4, dir: 1, alto: 9.5, base: 8.5, fim: null }]);
  const naBase = [...b, { time: 6, open: 12, high: 12, low: 8.5, close: 11 }];
  assert.equal(ob(naBase)[0].fim, null, 'encostar na base não atravessa');
  const fura = [...b, { time: 6, open: 12, high: 12, low: 8.4, close: 11 }];
  assert.equal(ob(fura)[0].fim, 6);
});

test('bloco de ordem não depende de volume', () => {
  const b = deFech(10, 12, 9, 10, 13, 12);
  const comVol = b.map((x) => ({ ...x, v: 100 }));
  const ob = (v) => E.blocosDeOrdem(v, E.quebrasDeEstrutura(v, E.swings(v, 1)));
  assert.deepEqual(ob(b), ob(comVol));
});

test('lacuna: o vão entre a primeira e a terceira vela, até o preço voltar a tocá-lo', () => {
  const alta = velas([10, 11, 9, 10.5], [11, 14, 11, 13.5], [13.5, 15, 13, 14.5], [14, 16, 13.5, 15]);
  assert.deepEqual(E.lacunas(alta), [{ i: 1, dir: 1, alto: 13, base: 11, fim: null }]);
  const volta = [...alta, { time: 4, open: 14, high: 14, low: 13, close: 13.5 }];
  assert.equal(E.lacunas(volta)[0].fim, 4, 'tocar a borda já conta');
  const baixa = velas([15, 16, 14, 14.5], [13.5, 13.5, 11, 11.5], [11, 12, 10, 10.5]);
  assert.deepEqual(E.lacunas(baixa), [{ i: 1, dir: -1, alto: 14, base: 12, fim: null }]);
  assert.deepEqual(E.lacunas(velas([10, 11, 9, 10], [10, 12, 10, 11], [11, 13, 11, 12])), [], 'encostou: não há vão');
  // O vão existe, mas a vela do meio fechou contra: não é lacuna.
  assert.deepEqual(E.lacunas(velas([10, 11, 9, 10], [13, 14, 11, 12], [13, 15, 12, 14])), []);
});

test('banda por ATR: conta à mão, só anda a favor e vira quando o fechamento atravessa', () => {
  const b = deFech(10, 11, 12, 13, 10, 9);
  const r = E.bandaAtr(b, 1, 1);
  // ATR de 1 período = amplitude verdadeira: 1; 1,5; 1,5; 1,5; 3,5; 1,5.
  assert.deepEqual(r.dir, [1, 1, 1, 1, -1, -1]);
  [9, 9.5, 10.5, 11.5, 13.5, 10.5].forEach((v, i) => perto(r.v[i], v));
  const longa = E.bandaAtr(deFech(...Array.from({ length: 200 }, (_, i) => 50 + 9 * Math.sin(i / 9))), 10, 3);
  assert.equal(longa.v[8], null); assert.ok(longa.v[9] != null);
  for (let i = 11; i < 200; i++) if (longa.dir[i] === longa.dir[i - 1]) assert.ok(longa.dir[i] > 0 ? longa.v[i] >= longa.v[i - 1] : longa.v[i] <= longa.v[i - 1]);
});

test('perfil de volume: volume espalhado entre mínima e máxima, POC e soma que fecha', () => {
  const b = velas([1, 4, 0, 2, 100], [1, 2, 1, 2, 50], [3, 4, 3, 3, 10]);
  const p = E.perfilDeVolume(b, 0, 2, 4);
  assert.deepEqual([p.lo, p.hi, p.passo], [0, 4, 1]);
  [25, 75, 25, 35].forEach((v, k) => perto(p.vol[k], v));
  assert.equal(p.poc, 1); perto(p.pocPreco, 1.5);
  perto(p.vol.reduce((a, v) => a + v, 0), p.total); assert.equal(p.total, 160);
});

test('perfil de volume: só as velas da janela, vela sem volume fora e papel sem volume nulo', () => {
  const b = velas([1, 2, 1, 2, 100], [5, 6, 5, 6, 10], [9, 99, 9, 9, null]);
  assert.deepEqual([E.perfilDeVolume(b, 1, 9, 10).lo, E.perfilDeVolume(b, 1, 9, 10).hi], [5, 6]);
  assert.equal(E.perfilDeVolume(b, 2, 2, 10), null);
  assert.equal(E.perfilDeVolume(deFech(1, 2, 3), 0, 2, 10), null);
  const parado = E.perfilDeVolume(velas([5, 5, 5, 5, 7], [5, 5, 5, 5, 3]), 0, 1, 10);
  assert.deepEqual([parado.pocPreco, parado.total], [5, 10], 'máxima igual à mínima não divide por zero');
});

test('os seis tipos: no grupo Estrutura, desligados de fábrica, achados na busca e sem linguagem de recomendação', () => {
  const tipos = Object.entries(GA.TIPOS).filter(([, t]) => t.grupo === 'estrutura').map(([k]) => k);
  assert.deepEqual(tipos, ['estr', 'liq', 'ob', 'fvg', 'pvol', 'batr']);
  assert.ok(!GA.listaDasEscolhas(undefined, { volume: true, rsi: true, mme9: true }).some((x) => tipos.includes(x.tipo)));
  for (const t of tipos) {
    assert.deepEqual(GA.instanciaValida(GA.instanciaNova(t)).tipo, t);
    assert.ok(GA.TIPOS[t].ajuda);
    assert.doesNotMatch(`${GA.TIPOS[t].nome} ${GA.TIPOS[t].ajuda}`, /\b(compra|venda|compre|venda|alvo|sinal|stop|order|block|gap|trend)\b|—/i);
  }
  assert.deepEqual(GA.tiposDaBusca('supertrend'), ['batr']);
  assert.deepEqual(GA.tiposDaBusca('poc'), ['pvol']);
  assert.equal(GA.rotuloDaInstancia(GA.instanciaNova('batr')), 'Banda ATR 10 3');
});

test('a licença do código portado vai junto', () => {
  const t = readFileSync(new URL('../research/vendor/LICENSE-smart-money-concepts.txt', import.meta.url), 'utf8');
  assert.match(t, /MIT License/); assert.match(t, /Copyright \(c\) 2020 NeuralNine/);
});
