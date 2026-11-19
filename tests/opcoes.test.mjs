// Opções (scripts/opcoes.mjs): cadastro, posições em aberto e a grade por papel-objeto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cadastroDasOpcoes, posicoesDasOpcoes, montarGrades, totaisEmAberto, COLUNAS } from '../scripts/opcoes.mjs';

const cad = cadastroDasOpcoes([
  { SctyCtgyNm: 'OPTION ON EQUITIES', TckrSymb: 'PETRK441', Asst: 'PETR4', OptnTp: 'Call', ExrcPric: 42.41, XprtnDt: '2026-11-19T20:59:59', OptnStyle: 'AMER', PricFctr: 1 },
  { SctyCtgyNm: 'OPTION ON EQUITIES', TckrSymb: 'PETRW441', Asst: 'PETR4', OptnTp: 'Put', ExrcPric: 42.41, XprtnDt: '2026-11-19T00:00:00', OptnStyle: 'EURO', PricFctr: 1 },
  { SctyCtgyNm: 'OPTION ON EQUITIES', TckrSymb: 'PETRK999', Asst: 'PETR4', OptnTp: 'Call', ExrcPric: 99, XprtnDt: '2026-11-19T00:00:00', OptnStyle: 'EURO' },
  { SctyCtgyNm: 'OPTION ON EQUITIES', TckrSymb: 'PETRJ400', Asst: 'PETR4', OptnTp: 'Call', ExrcPric: 40, XprtnDt: '2026-10-16T00:00:00', OptnStyle: 'EURO' },
  { SctyCtgyNm: 'FUNDS', TckrSymb: 'XPML11', Asst: 'XPML11' },
]);

test('cadastro: só opção sobre ação, com a data do vencimento sem a hora', () => {
  assert.deepEqual(Object.keys(cad).sort(), ['PETRJ400', 'PETRK441', 'PETRK999', 'PETRW441']);
  assert.deepEqual(cad.PETRK441, { objeto: 'PETR4', tipo: 'C', strike: 42.41, venc: '2026-11-19', estilo: 'A', fator: 1 });
});

test('grade: entra quem vence depois do pregão e negociou ou tem posição; o total em aberto por papel', () => {
  const posicoes = posicoesDasOpcoes([
    { SgmtNm: 'EQUITY CALL', TckrSymb: 'PETRK441', TtlPos: 285800, CvrdQty: 4000, TtlBlckdPos: 256800, UcvrdQty: 25000, BrrwrQty: 9, LndrQty: 33 },
    { SgmtNm: 'EQUITY FORWARD', TckrSymb: 'PETR4T', TtlPos: 5 },
  ]);
  const pregao = { vista: { PETR4: 44.02 }, opcoes: { PETRW441: { negocios: 42, ultimo: 0.13, quantidade: 241100, volume: 25611, strike: 42.41 }, PETRJ400: { negocios: 3, ultimo: 4 } } };
  const { papeis, conferencia } = montarGrades({ cadastro: cad, pregao, posicoes, d: '2026-11-16' });
  const I = Object.fromEntries(COLUNAS.map((k, i) => [k, i]));
  assert.equal(papeis.PETR4.preco, 44.02);
  assert.deepEqual(papeis.PETR4.venc.map((v) => v.series.map((s) => s[I.serie])), [['PETRK441', 'PETRW441']], 'PETRK999 sem negócio nem posição e PETRJ400 vencida ficam fora');
  assert.equal(papeis.PETR4.venc[0].series[0][I.ultimo], null, 'sem negócio no pregão, sem preço');
  assert.equal(papeis.PETR4.resumo.C.emAberto, 285800);
  assert.equal(papeis.PETR4.resumo.P.volume, 25611);
  assert.deepEqual(conferencia.strikeDiferente, []);
  assert.deepEqual(totaisEmAberto(cad, posicoes), { PETR4: { C: [285800, 1, 4000, 256800, 25000], P: [0, 0, 0, 0, 0] } });
});

test('histórico reconstituído: série do cadastro de hoje, e a vencida pela classe dominante da raiz', async () => {
  const { mapasDoCadastro, totaisDoDia } = await import('../scripts/opcoes-historico.mjs');
  const I = Object.fromEntries(COLUNAS.map((k, i) => [k, i]));
  const serie = (s, tipo, emAberto) => { const x = new Array(COLUNAS.length).fill(null); x[I.serie] = s; x[I.tipo] = tipo; x[I.emAberto] = emAberto; return x; };
  const cache = { colunas: COLUNAS, papeis: {
    PETR4: { venc: [{ d: '2026-12-18', series: [serie('PETRL400', 'C', 1000), serie('PETRX400', 'P', 500)] }] },
    PETR3: { venc: [{ d: '2026-12-18', series: [serie('PETRL410', 'C', 30)] }] },
  } };
  const mapas = mapasDoCadastro(cache);
  assert.equal(mapas.serie.PETRL410, 'PETR3');
  assert.equal(mapas.raiz.PETR, 'PETR4');
  const { papeis, pelaRaiz, semObjeto } = totaisDoDia([
    { SgmtNm: 'EQUITY CALL', TckrSymb: 'PETRL400', Asst: 'PETR', TtlPos: 1000, CvrdQty: 100, TtlBlckdPos: 600, UcvrdQty: 300 },
    { SgmtNm: 'EQUITY CALL', TckrSymb: 'PETRL410', Asst: 'PETR', TtlPos: 30, CvrdQty: 0, TtlBlckdPos: 10, UcvrdQty: 20 },
    { SgmtNm: 'EQUITY PUT', TckrSymb: 'PETRW350', Asst: 'PETR', TtlPos: 200, CvrdQty: 0, TtlBlckdPos: 50, UcvrdQty: 150 },
    { SgmtNm: 'EQUITY CALL', TckrSymb: 'ZZZZA10', Asst: 'ZZZZ', TtlPos: 5, CvrdQty: 0, TtlBlckdPos: 0, UcvrdQty: 5 },
    { SgmtNm: 'EQUITY FORWARD', TckrSymb: 'PETR4T', Asst: 'PETR', TtlPos: 9 },
  ], mapas);
  assert.deepEqual(papeis.PETR4, { C: [1000, 1, 100, 600, 300], P: [200, 1, 0, 50, 150] }, 'a put vencida PETRW350 vai para a PETR4 pela raiz');
  assert.deepEqual(papeis.PETR3.C, [30, 1, 0, 10, 20]);
  assert.equal(pelaRaiz, 1);
  assert.equal(semObjeto, 1);
});
