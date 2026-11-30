// As contas das ferramentas do modo Trader (research/pro-ferramentas.js) e a lista da última vela
// (scripts/trader-varredura.mjs). Dado fictício, sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/grafico-avancado.js';
import '../research/pro-ferramentas.js';
import { ifr, mediaSimples } from '../app/js/leitura-tecnica.js';
import { ultimaVela } from '../scripts/trader-varredura.mjs';

const F = globalThis.PrismaFerramentas;
const GA = globalThis.PrismaGraficoAvancado;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);
const dias = (n, de = '2025-01-01') => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${de}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10));
const velas = (c, de) => ({ d: dias(c.length, de), c });

test('amplitude: sobre a abertura; sem ela, sobre o fechamento anterior; sem máxima ou mínima, nada', () => {
  perto(F.amplitude({ o: 10, h: 11, l: 9.5, ant: 20 }), 0.15);
  perto(F.amplitude({ o: null, h: 11, l: 9, ant: 20 }), 0.1);
  assert.equal(F.amplitude({ o: 10, h: null, l: 9 }), null);
  assert.equal(F.amplitude({ h: 11, l: 9 }), null);
  assert.equal(F.amplitude({ o: 10, h: 9, l: 11 }), null);
  assert.equal(F.amplitude(undefined), null);
});

test('volatilidade: desvio-padrão da amostra, anualizado por 252; a razão é a de 20 sobre a de 250', () => {
  perto(F.volatilidade([100, 110, 99], 2), Math.sqrt(0.02) * Math.sqrt(252), 1e-12); // +10% e -10%
  assert.equal(F.volatilidade([100, 110], 2), null);
  const c = [100];
  for (let i = 1; i <= 250; i++) c.push(c[i - 1] * (1 + (i % 2 ? 1 : -1) * (i > 230 ? 0.02 : 0.01)));
  const r = F.razaoVol(c);
  perto(r, 0.02 * Math.sqrt(20 / 19) / Math.sqrt((230 * 0.0001 + 20 * 0.0004) / 249), 1e-9);
  assert.equal(F.razaoVol(c.slice(1)), null, '250 retornos pedem 251 fechamentos');
  assert.equal(F.razaoVol(new Array(251).fill(10)), null, 'sem oscilação não há razão');
});

test('IFR: o da varredura é o do gráfico e o do relatório (exemplo de Wilder, 70,53 no 15º)', () => {
  const c = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.6140, 46.2820, 46.2820, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439];
  const de = (n) => F.tecnico({ d: dias(n), c: c.slice(0, n) }).ifr;
  perto(de(15), 70.53, 0.005); perto(de(20), 57.97, 0.005);
  perto(de(20), ifr(c), 1e-9); perto(de(20), GA.rsi(c, 14)[19], 0);
  assert.equal(F.tecnico({ d: dias(14), c: c.slice(0, 14) }), null);
  assert.equal(F.CONDICOES.ifrBaixo({ ifr: 29.99 }), true); assert.equal(F.CONDICOES.ifrBaixo({ ifr: 30 }), false);
  assert.equal(F.CONDICOES.ifrAlto({ ifr: 70 }), false); assert.equal(F.CONDICOES.ifrAlto({ ifr: null }), false);
});

test('preço de agora: troca o último ponto do mesmo dia, entra depois dele, e o de antes não conta', () => {
  const s = F.comPreco(['2026-11-26', '2026-11-27', '2026-11-30'], [10, null, 11], { d: '2026-11-30', c: 12, parcial: true });
  assert.deepEqual(s, { d: ['2026-11-26', '2026-11-30'], c: [10, 12], parcial: true });
  assert.deepEqual(F.comPreco(['2026-11-27'], [10], { d: '2026-11-30', c: 11, parcial: true }), { d: ['2026-11-27', '2026-11-30'], c: [10, 11], parcial: true });
  assert.deepEqual(F.comPreco(['2026-11-27'], [10], { d: '2026-11-26', c: 99, parcial: true }), { d: ['2026-11-27'], c: [10], parcial: false });
  assert.equal(F.comPreco(['2026-11-30'], [10], null, '2026-11-30').parcial, true, 'o pacote do pregão já traz o ponto de hoje');
  assert.deepEqual(F.fechados({ d: ['a', 'b'], c: [1, 2], parcial: true }).c, [1]);
});

test('cruzamento da média de 200: para cima, para baixo, quando, e fora da janela de 5 pregões', () => {
  const base = (fim) => [...new Array(220).fill(0).map((_, i) => 100 - i * 0.01), ...fim];
  const ver = (fim) => { const c = base(fim); return F.cruzamento(c, dias(c.length)); };
  const c1 = ver([110, 111, 112]);
  assert.equal(c1.para, 'cima'); assert.equal(c1.i, 220); assert.equal(c1.d, dias(221)[220]); assert.equal(c1.ultimo, false);
  perto(c1.media, mediaSimples(base([110]), 200), 1e-9);
  const c2 = F.cruzamento([...new Array(219).fill(100).map((x, i) => x + i), 90], dias(220));
  assert.equal(c2.para, 'baixo'); assert.equal(c2.ultimo, true);
  assert.equal(F.cruzamento([...new Array(219).fill(0).map((_, i) => 98 + i * 0.01), 110, 111, 112, 113, 114], dias(224)), null, 'já estava acima');
  assert.equal(F.cruzamento([...new Array(230).fill(100).map((x, i) => x - i * 0.1), 200, 201, 202, 203, 204, 205], dias(236)), null, 'cruzou há 6 pregões');
  assert.equal(F.cruzamento([1, 2, 3], dias(3)), null);
});

test('52 semanas: o último contra os 251 anteriores; igualar não é novo, e 251 pregões não bastam', () => {
  const c = new Array(251).fill(10);
  assert.equal(F.extremos52(c), null);
  assert.deepEqual(F.extremos52([...c, 10.01]), { maxAnterior: 10, minAnterior: 10, novaMax: true, novaMin: false });
  assert.equal(F.extremos52([...c, 10]).novaMax, false);
  assert.equal(F.extremos52([...c, 9.99]).novaMin, true);
  assert.equal(F.extremos52([50, ...c, 11]).novaMax, true, 'a máxima de 253 pregões atrás já saiu da janela');
});

test('regra incompleta não roda, e diz o que falta', () => {
  assert.ok(F.erroDaRegra({})); assert.ok(F.erroDaRegra({ tipo: 'medias', curta: 20, longa: 10 }));
  assert.ok(F.erroDaRegra({ tipo: 'medias', curta: 1.5, longa: 10 })); assert.ok(F.erroDaRegra({ tipo: 'ifr', entra: 60, sai: 40 }));
  assert.ok(F.erroDaRegra({ tipo: 'rompimento', n: 20 })); assert.ok(F.erroDaRegra({ tipo: 'ifr', entra: 30, sai: 60, custo: 0.5 }));
  assert.equal(F.erroDaRegra({ tipo: 'medias', curta: 9, longa: 21, custo: 0.001 }), null);
  assert.ok(F.testarRegra(velas([1, 2, 3]), {}).erro);
});

test('teste: sem operação, o acumulado é zero e o comprar e segurar anda', () => {
  const r = F.testarRegra(velas([10, 10, 10, 9, 8, 7]), { tipo: 'rompimento', n: 2, m: 2 });
  assert.equal(r.operacoes, 0); assert.equal(r.acumulado, 0); assert.equal(r.acertos, null); assert.equal(r.queda, 0); assert.equal(r.mediaPregoes, null); assert.equal(r.tempoDentro, 0);
  perto(r.acumuladoSegurar, -0.3); perto(r.quedaSegurar, -0.3);
});

test('teste: uma operação de rompimento, no fechamento do evento, com a janela sem o próprio pregão', () => {
  const v = velas([10, 10, 11, 12, 13, 12, 9, 9]);
  const r = F.testarRegra(v, { tipo: 'rompimento', n: 2, m: 2 });
  assert.equal(r.operacoes, 1); assert.equal(r.encerradas, 1);
  assert.deepEqual({ ...r.ops[0], r: null }, { de: v.d[2], ate: v.d[6], pe: 11, ps: 9, r: null, pregoes: 4, aberta: false });
  perto(r.ops[0].r, 9 / 11 - 1); perto(r.acumulado, 9 / 11 - 1); assert.equal(r.acertos, 0);
  perto(r.queda, 9 / 13 - 1); perto(r.acumuladoSegurar, -0.1); perto(r.tempoDentro, 4 / 7);
});

test('teste: rompimento usa a máxima e a mínima do dia quando há velas', () => {
  const v = { ...velas([10, 10, 11, 12]), h: [10, 11.5, 11, 12], l: [10, 10, 11, 12] };
  assert.equal(F.testarRegra(v, { tipo: 'rompimento', n: 2, m: 2 }).operacoes, 0, '11 não passa da máxima de 11,5, e o último pregão não abre operação');
});

test('teste: posição aberta no fim é marcada, entra no acumulado e não conta como acerto', () => {
  const r = F.testarRegra(velas([10, 10, 11, 12, 15]), { tipo: 'rompimento', n: 2, m: 2 });
  assert.equal(r.operacoes, 1); assert.equal(r.encerradas, 0); assert.equal(r.acertos, null); assert.equal(r.ops[0].aberta, true);
  perto(r.acumulado, 15 / 11 - 1);
});

test('teste: o custo sai uma vez por operação e uma vez do comprar e segurar; duas operações compõem', () => {
  const c = [10, 10, 11, 12, 9, 9, 12, 13, 8];
  const s = F.testarRegra(velas(c), { tipo: 'rompimento', n: 2, m: 2 });
  const r = F.testarRegra(velas(c), { tipo: 'rompimento', n: 2, m: 2, custo: 0.01 });
  assert.equal(r.operacoes, 2);
  perto(1 + s.acumulado, (9 / 11) * (8 / 12)); perto(1 + r.acumulado, (9 / 11) * (8 / 12) * 0.99 ** 2);
  perto(r.ops.reduce((x, o) => x * (1 + o.r), 1), 1 + r.acumulado);
  perto(r.acumuladoSegurar, 0.8 * 0.99 - 1);
});

test('teste: médias entram só no cruzamento, e o período usa a história de antes para a média', () => {
  const c = [10, 10, 10, 9, 8, 12, 14, 15, 9, 7, 6];
  const v = velas(c); const a = GA.sma(c, 2); const b = GA.sma(c, 3);
  const r = F.testarRegra(v, { tipo: 'medias', media: 'MMS', curta: 2, longa: 3 });
  const i = c.findIndex((_, k) => k > 3 && a[k] > b[k] && a[k - 1] <= b[k - 1]);
  const j = c.findIndex((_, k) => k > i && a[k] < b[k] && a[k - 1] >= b[k - 1]);
  assert.equal(r.operacoes, 1); assert.equal(r.ops[0].de, v.d[i]); assert.equal(r.ops[0].ate, v.d[j]);
  assert.equal(F.testarRegra(velas([1, 2, 3, 4, 5, 6, 7]), { tipo: 'medias', curta: 2, longa: 3 }).operacoes, 0, 'curta que já nasce acima não é cruzamento');
  // 1 ano de teste com média longa de 300: só funciona se a média vier de antes do período.
  const longo = Array.from({ length: 800 }, (_, k) => 100 + 10 * Math.sin(k / 30));
  const t = F.testarRegra(velas(longo, '2024-01-01'), { tipo: 'medias', media: 'MME', curta: 10, longa: 300, anos: 1 });
  assert.ok(t.operacoes >= 1); assert.ok(t.ops.every((o) => o.de >= t.de)); assert.equal(t.datas.length, 366);
});

test('teste: IFR entra abaixo de um nível e sai acima do outro', () => {
  const c = [...Array.from({ length: 20 }, (_, i) => 100 - i), ...Array.from({ length: 20 }, (_, i) => 82 + 2 * i)];
  const v = velas(c); const x = GA.rsi(c, 14);
  const r = F.testarRegra(v, { tipo: 'ifr', entra: 30, sai: 60 });
  assert.equal(r.ops[0].de, v.d[14]); assert.equal(r.ops[0].ate, v.d[x.findIndex((y, i) => i > 14 && y > 60)]); assert.equal(r.acertos, 1);
});

test('período: o último pregão até N anos antes; papel mais novo que a janela começa no primeiro', () => {
  const d = ['2024-11-25', '2025-11-26', '2025-11-28', '2026-11-27'];
  assert.equal(F.inicioDoPeriodo(d, 1), 1); assert.equal(F.inicioDoPeriodo(d, 5), 0); assert.equal(F.inicioDoPeriodo(d, 0), 0);
});

test('última vela: o último pregão com negócio e o fechamento anterior a ele', () => {
  const datas = ['a', 'b', 'c', 'd'];
  assert.deepEqual(ultimaVela({ i: 0, o: [1, 2, null, 4], h: [1, 3, null, 5], l: [1, 1, null, 3], c: [1, 2, null, 4] }, datas), ['d', 4, 5, 3, 4, 2]);
  assert.equal(ultimaVela({ i: 3, o: [1], h: [1], l: [1], c: [1] }, datas), null);
});
