// Aluguel de ações (scripts/aluguel.mjs): leitura das tabelas do BDI da B3 e o free float por classe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linhasDaTabela, lerPosicoes, lerRegistrados, floatDoPapel, cnpj14, resumir } from '../scripts/aluguel.mjs';

test('posições: vale a linha "Total"; sem ela, a soma dos mercados (somar tudo contaria em dobro)', () => {
  const tabela = {
    columns: ['TckrSymb', 'Market', 'StockBalance', 'Balance'].map((name) => ({ name })),
    values: [
      ['PETR4', 'Registro', 100, 1000], ['PETR4', 'Neg. Eletrônica D+1', 50, 500], ['PETR4', 'Total', 150, 1500],
      ['VALE3', 'Registro', 30, 300], ['VALE3', 'Neg. Eletrônica D+0', 20, 200],
    ],
  };
  const p = lerPosicoes(linhasDaTabela(tabela));
  assert.deepEqual(p.PETR4, { qtd: 150, valor: 1500 });
  assert.deepEqual(p.VALE3, { qtd: 50, valor: 500 });
});

test('registrados: soma contratos e quantidade dos mercados; a taxa é a do papel, em fração ao ano', () => {
  const linhas = [
    { TckrSymb: 'MGLU3', Market: 'Registro', QtyCtrctsDay: 374, ValCtrctsDay: 4310972, BRLValue: 32246070.56, DnrMinRate: 0.0441, DnrAvrgRate: 0.0615, DnrMaxRate: 0.08 },
    { TckrSymb: 'MGLU3', Market: 'Neg. Eletrônica D+0', QtyCtrctsDay: 0, ValCtrctsDay: 0, BRLValue: 0, DnrMinRate: 0.0441, DnrAvrgRate: 0.0615, DnrMaxRate: 0.08 },
    { TckrSymb: 'MGLU3', Market: 'Neg. Eletrônica D+1', QtyCtrctsDay: 15, ValCtrctsDay: 1104335, BRLValue: 8260425.8, DnrMinRate: 0.0441, DnrAvrgRate: 0.0615, DnrMaxRate: 0.08 },
  ];
  const r = lerRegistrados(linhas).MGLU3;
  assert.equal(r.contratos, 389);
  assert.equal(r.qtd, 5415307);
  assert.equal(r.valor, 40506496.36);
  assert.deepEqual(r.taxa, { min: 0.0441, media: 0.0615, max: 0.08 });
});

test('float por classe: ON, PN, PNA/PNB declaradas ou não, unit em ações equivalentes', () => {
  const f = { on: 3478479815, pn: 4410957710 };
  assert.deepEqual(floatDoPapel('PETR3', f), { qtd: 3478479815 });
  assert.deepEqual(floatDoPapel('PETR4', f), { qtd: 4410957710 });
  assert.deepEqual(floatDoPapel('XXXX6', { on: 1, pn: 900, pnb: 400 }), { qtd: 400 });
  assert.deepEqual(floatDoPapel('XXXX5', { on: 1, pn: 900 }), { qtd: 900 }, 'PNA sem classe declarada usa o PN');
  // TAEE11: 3 ações por unit; bate com a quantidade teórica da unit no Ibovespa (218.568.234).
  assert.deepEqual(floatDoPapel('TAEE11', { on: 218568234, pn: 437136507 }, { acoesPorUnit: 3 }), { qtd: 218568247, equivalente: true });
  assert.equal(floatDoPapel('TAEE11', { on: 1, pn: 2 }, { acoesPorUnit: null }), null);
  assert.equal(floatDoPapel('AAPL34', f), null, 'BDR não tem float');
  assert.equal(floatDoPapel('PETR4', null), null);
});

test('CNPJ com os 14 dígitos: o universo guarda o do Banco do Brasil como "191"', () => {
  assert.equal(cnpj14('191'), '00000000000191');
  assert.equal(cnpj14('00.000.000/0001-91'), '00000000000191');
});

test('resumo: série por papel em ordem e o percentual do float do último pregão', () => {
  const dias = [
    { data: '2026-11-13', posicoes: { PETR4: { qtd: 100, valor: 10 } }, registrados: { PETR4: { contratos: 1, qtd: 5, valor: 1, taxa: { min: 0.001, media: 0.002, max: 0.003 } } } },
    { data: '2026-11-16', posicoes: { PETR4: { qtd: 200, valor: 20 } }, registrados: {} },
  ];
  const r = resumir(dias, { floats: { '33000167000101': { on: 1000, pn: 4000, data: '2026-09-11' } }, empresas: { PETR: { prefixo: 'PETR', cnpj: '33000167000101', tickers: ['PETR4', 'PETR3'] } }, acoes: {} });
  assert.equal(r.PETR4.saldo, 200);
  assert.equal(r.PETR4.pctFloat, 0.05);
  assert.equal(r.PETR4.taxa, null, 'sem empréstimo registrado no último dia, sem taxa do dia');
  assert.deepEqual(r.PETR4.serie, [['2026-11-13', 100, 0.002, 5], ['2026-11-16', 200, null, 0]]);
  assert.deepEqual(r.PETR4.float, { qtd: 4000, equivalente: false, data: '2026-09-11' });
});
