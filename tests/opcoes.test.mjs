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
  assert.deepEqual(totaisEmAberto(cad, posicoes), { PETR4: { C: [285800, 1], P: [0, 0] } });
});
