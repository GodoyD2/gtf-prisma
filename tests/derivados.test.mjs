// Arquivo por papel do site com o aluguel e as opções (scripts/derivados.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { arquivoDoPapel, doSite, rankingDoAluguel, umMesAntes } from '../scripts/derivados.mjs';

test('papel do site: ação, unit ou BDR com liquidez de R$ 1 milhão, e não sucedido', () => {
  assert.equal(doSite({ tipo: 'acao', liquidez: 2e6 }), true);
  assert.equal(doSite({ tipo: 'etf', liquidez: 2e9 }), false);
  assert.equal(doSite({ tipo: 'acao', liquidez: 5e5 }), true, 'piso de R$ 200 mil por dia desde 23/11/2026');
  assert.equal(doSite({ tipo: 'acao', liquidez: 1.5e5 }), false);
  assert.equal(doSite({ tipo: 'acao', liquidez: 2e6, sucedidaPor: 'XXXX3' }), false);
});

test('dias para cobrir: saldo x preço sobre a liquidez média; sem nada, sem arquivo', () => {
  const l = { ticker: 'PETR4', preco: 44, liquidez: 2.2e9 };
  const aluguel = { papeis: { PETR4: { d: '2026-11-16', saldo: 2e8, valor: 8.8e9, taxa: null, float: { qtd: 4e9 }, pctFloat: 0.05, serie: [] } } };
  const opcoes = { d: '2026-11-17', dPosicoes: '2026-11-16', colunas: ['serie'], papeis: { PETR4: { preco: 44, resumo: {}, venc: [] } } };
  const arq = arquivoDoPapel(l, aluguel, opcoes);
  assert.equal(arq.aluguel.diasParaCobrir, 4);
  assert.equal(arq.opcoes.d, '2026-11-17');
  assert.equal(arq.opcoes.dPosicoes, '2026-11-16');
  assert.equal(arquivoDoPapel({ ticker: 'XXXX3' }, aluguel, opcoes), null);
  assert.equal(arquivoDoPapel({ ticker: 'PETR4', preco: 44, liquidez: 0 }, aluguel, null).aluguel.diasParaCobrir, null);
});

test('um mês antes: mesmo dia, ou o último do mês quando ele não existe', () => {
  assert.equal(umMesAntes('2026-11-16'), '2026-10-16');
  assert.equal(umMesAntes('2026-03-31'), '2026-02-28');
  assert.equal(umMesAntes('2026-01-15'), '2025-12-15');
});

test('ranking das mais alugadas: só ação e unit do site com free float, nos números da página da ação', () => {
  const dias = ['2026-10-15', '2026-10-16', '2026-11-13', '2026-11-16'];
  const papel = (saldo, float, extra = {}) => ({ d: '2026-11-16', saldo, valor: saldo * 10, taxa: { min: 0.01, media: 0.02, max: 0.03 }, float: { qtd: float, data: '2026-09-01' }, pctFloat: saldo / float, serie: [['2026-10-15', saldo / 4, 0.02, 0], ['2026-10-16', saldo / 2, 0.02, 0], ['2026-11-16', saldo, 0.02, 0]], ...extra });
  const emp = (ticker, tipo = 'acao', liquidez = 2e6) => ({ ticker, tipo, preco: 10, liquidez });
  const universo = { empresas: {
    A: emp('AAAA3'), B: emp('BBBB11', 'unit'), C: emp('CCCC34', 'bdr'), D: emp('DDDD3', 'acao', 1e5),
    E: emp('EEEE3'), F: emp('FFFF3'), G: emp('GGGG3'), H: emp('HHHH3'),
  } };
  const aluguel = { ultimo: '2026-11-16', dias, papeis: {
    AAAA3: papel(1e6, 1e7), BBBB11: papel(3e6, 1e7), CCCC34: { ...papel(9e6, 1e7), float: null, pctFloat: null },
    DDDD3: papel(5e6, 1e7), EEEE3: papel(8e6, 1e7), FFFF3: { ...papel(7e6, 1e7), d: '2026-11-13' },
    GGGG3: { ...papel(6e6, 1e7), float: null, pctFloat: null },
    HHHH3: { ...papel(2e6, 1e7, { taxa: null }), float: { qtd: 1e7, data: '2026-11-10' } },
  } };
  const eventos = { EEEE3: [{ dt: '2026-10-01', razao: 0.5 }], HHHH3: [{ dt: '2026-11-05', razao: 0.5 }] };
  const r = rankingDoAluguel(universo, aluguel, eventos);
  // BDR (sem float), ilíquida, sem pregão de hoje e sem float ficam de fora; evento depois do float também.
  assert.deepEqual(r.linhas.map((x) => x.t), ['BBBB11', 'HHHH3', 'AAAA3']);
  assert.equal(r.foraPorEvento, 1);
  assert.equal(r.d, '2026-11-16');
  assert.equal(r.ref, '2026-10-16');
  const a = r.linhas.find((x) => x.t === 'AAAA3');
  const pagina = arquivoDoPapel(universo.empresas.A, aluguel, null).aluguel;
  assert.equal(a.pct, pagina.pctFloat);
  assert.equal(a.dias, pagina.diasParaCobrir);
  assert.equal(a.taxa, 0.02);
  // Variação em pontos do float: (1e6 - 5e5) / 1e7 = 5 p.p.
  assert.equal(a.var1m, 0.05);
  // Evento entre a referência e hoje (antes da data do float): fica no ranking, sem variação. Sem taxa: nulo.
  const h = r.linhas.find((x) => x.t === 'HHHH3');
  assert.equal(h.var1m, null);
  assert.equal(h.taxa, null);
});

test('ranking: arquivo mais curto que um mês compara com o primeiro pregão dele', () => {
  const universo = { empresas: { A: { ticker: 'AAAA3', tipo: 'acao', preco: 10, liquidez: 2e6 } } };
  const aluguel = { ultimo: '2026-11-16', dias: ['2026-11-03', '2026-11-16'], papeis: { AAAA3: { d: '2026-11-16', saldo: 2e6, valor: 2e7, taxa: null, float: { qtd: 1e7, data: '2026-09-01' }, pctFloat: 0.2, serie: [['2026-11-03', 1e6, null, 0], ['2026-11-16', 2e6, null, 0]] } } };
  const r = rankingDoAluguel(universo, aluguel, {});
  assert.equal(r.ref, '2026-11-03');
  assert.equal(r.linhas[0].var1m, 0.1);
  assert.equal(rankingDoAluguel(universo, { papeis: {} }, {}), null);
});

test('histórico das opções: em aberto e descoberto por dia; o formato antigo fica sem o descoberto', async () => {
  const { historicoDasOpcoes } = await import('../scripts/derivados.mjs');
  const dias = [
    { data: '2026-11-17', colunas: ['emAberto', 'series', 'coberto', 'travado', 'descoberto'], papeis: { PETR4: { C: [100, 3, 10, 50, 40], P: [80, 2, 0, 60, 20] } } },
    { data: '2026-11-16', colunas: ['emAberto', 'series'], papeis: { PETR4: { C: [90, 3], P: [70, 2] } } },
    { data: 'lixo', colunas: ['emAberto'], papeis: { PETR4: { C: [1] } } },
  ];
  assert.deepEqual(historicoDasOpcoes(dias).PETR4, [['2026-11-16', 90, null, 70, null], ['2026-11-17', 100, 40, 80, 20]]);
  const l = { ticker: 'PETR4', preco: 44, liquidez: 2e9 };
  const opcoes = { d: '2026-11-17', colunas: ['serie'], papeis: { PETR4: { preco: 44, resumo: {}, venc: [] } } };
  assert.equal(arquivoDoPapel(l, null, opcoes, historicoDasOpcoes(dias)).opcoes.hist.linhas.length, 2);
  assert.equal(arquivoDoPapel(l, null, opcoes).opcoes.hist, undefined);
});
