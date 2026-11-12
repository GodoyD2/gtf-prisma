// Simulador contra o benchmark: agrupamento por empresa, comparação setorial e leitura da carteira
// teórica da B3.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abrirEtfs, agrupar, compararComIndice, grupoDe, indicePadrao, nomeLegivel, pesoExecutavel, prefixoDe,
} from '../app/js/simulador-benchmark.js';
import { dataDaB3, lerCarteira } from '../scripts/simulador-indices.mjs';

const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('prefixo do emissor: ação, unit, BDR, papel com dígito no prefixo e sintético', () => {
  assert.equal(prefixoDe('ITUB4'), 'ITUB');
  assert.equal(prefixoDe('BPAC11'), 'BPAC');
  assert.equal(prefixoDe('B3SA3'), 'B3SA');
  assert.equal(prefixoDe('A1MD34'), 'A1MD');
  assert.equal(prefixoDe('GOGL35'), 'GOGL');
  assert.equal(prefixoDe('itub4f'), 'ITUB');
  assert.equal(prefixoDe('RENDAFIXA'), 'RENDAFIXA');
});

test('mesma exposição: Itaú e Itaúsa, Gerdau e Metalúrgica Gerdau, ON/PN/unit juntos', () => {
  for (const t of ['ITUB3', 'ITUB4', 'ITSA3', 'ITSA4']) assert.equal(grupoDe(t), 'ITUB', t);
  for (const t of ['GGBR3', 'GGBR4', 'GOAU3', 'GOAU4']) assert.equal(grupoDe(t), 'GGBR', t);
  for (const t of ['KLBN3', 'KLBN4', 'KLBN11']) assert.equal(grupoDe(t), 'KLBN', t);
  assert.equal(grupoDe('BRAP4'), 'VALE');
  assert.equal(grupoDe('GOGL34'), grupoDe('GOGL35'));
  // Ficam separados de propósito: holding diversificada e controladora com negócio próprio.
  assert.notEqual(grupoDe('CSAN3'), grupoDe('RAIL3'));
  assert.notEqual(grupoDe('BBSE3'), grupoDe('BBAS3'));
  assert.notEqual(grupoDe('CMIN3'), grupoDe('CSNA3'));
});

test('agrupar soma os pesos e guarda de que papéis o grupo é feito', () => {
  const g = agrupar([
    { ticker: 'ITUB4', peso: 6 }, { ticker: 'ITSA4', peso: 4 }, { ticker: 'GGBR4', peso: 5 },
    { ticker: 'GOAU4', peso: 3 }, { ticker: 'PETR4', peso: 0 }, { ticker: '', peso: 9 },
  ]);
  assert.deepEqual([...g.keys()].sort(), ['GGBR', 'ITUB']);
  assert.equal(g.get('ITUB').peso, 10);
  assert.deepEqual(g.get('ITUB').papeis.map((p) => p.ticker), ['ITUB4', 'ITSA4']);
  assert.equal(g.get('GGBR').peso, 8);
});

// Índice de brinquedo: soma 100, com Itaú em duas linhas e Gerdau em duas.
const INDICE = {
  papeis: [
    { ticker: 'VALE3', peso: 30, nome: 'VALE', setor: 'Materiais Básicos' },
    { ticker: 'ITUB4', peso: 20, nome: 'ITAUUNIBANCO', setor: 'Financeiro' },
    { ticker: 'ITSA4', peso: 10, nome: 'ITAUSA', setor: 'Financeiro' },
    { ticker: 'PETR4', peso: 15, nome: 'PETROBRAS', setor: 'Petróleo. Gás e Biocombustíveis' },
    { ticker: 'PETR3', peso: 10, nome: 'PETROBRAS', setor: 'Petróleo. Gás e Biocombustíveis' },
    { ticker: 'GGBR4', peso: 10, nome: 'GERDAU', setor: 'Materiais Básicos' },
    { ticker: 'GOAU4', peso: 5, nome: 'GERDAU MET', setor: 'Materiais Básicos' },
  ],
};

test('a comparação usa o grupo: ITSA4 na carteira cobre o Itaú do índice', () => {
  const r = compararComIndice({
    carteira: [{ ticker: 'ITSA4', peso: 30 }, { ticker: 'PETR4', peso: 25 }, { ticker: 'GOAU4', peso: 15 }, { ticker: 'WEGE3', peso: 30 }],
    indice: INDICE,
    setorDe: (t) => ({ WEGE3: 'Bens Industriais' })[t] || null,
  });
  const itau = r.grupos.find((g) => g.chave === 'ITUB');
  assert.equal(itau.nome, 'Itaú');
  assert.equal(itau.carteira, 30);
  assert.equal(itau.indice, 30);
  assert.equal(itau.diferenca, 0);
  // Por papel, a carteira apareceria "sem ITUB4" (-20) e "acima em ITSA4" (+20). Por grupo, zero.
  assert.deepEqual(itau.papeisIndice.map((p) => p.ticker), ['ITUB4', 'ITSA4']);
  assert.equal(itau.setor, 'Financeiro');

  const petro = r.grupos.find((g) => g.chave === 'PETR');
  assert.equal(petro.diferenca, 0);

  const gerdau = r.grupos.find((g) => g.chave === 'GGBR');
  assert.equal(gerdau.carteira, 15);
  assert.equal(gerdau.indice, 15);

  const weg = r.grupos.find((g) => g.chave === 'WEGE');
  assert.equal(weg.indice, 0);
  assert.equal(weg.setor, 'Bens Industriais');

  // Ordenação: maior sobrepeso no topo, maior subpeso no fim.
  assert.equal(r.grupos[0].chave, 'WEGE');
  assert.equal(r.grupos.at(-1).chave, 'VALE');

  // Active share = metade da soma das diferenças absolutas: WEG +30, Vale -30.
  perto(r.activeShare, 30);
  perto(r.emComum, 70);
  perto(r.activeShare + r.emComum, 100);
  perto(r.foraDoIndice, 30);
  assert.equal(r.gruposForaDoIndice, 1);
  perto(r.indiceDescoberto, 30);
  assert.equal(r.gruposDescobertos, 1);
  assert.deepEqual(r.agrupados.sort(), ['GGBR', 'ITUB', 'PETR']);
});

test('setores: somam os grupos e fecham em 100 dos dois lados', () => {
  const r = compararComIndice({
    carteira: [{ ticker: 'ITUB4', peso: 50 }, { ticker: 'VALE3', peso: 25 }, { ticker: 'RENDAFIXA', peso: 25 }],
    indice: INDICE,
    setorDe: (t) => (t === 'RENDAFIXA' ? 'Renda fixa' : null),
  });
  const s = Object.fromEntries(r.setores.map((x) => [x.setor, x]));
  perto(s.Financeiro.carteira, 50);
  perto(s.Financeiro.indice, 30);
  perto(s.Financeiro.diferenca, 20);
  perto(s['Materiais Básicos'].carteira, 25);
  perto(s['Materiais Básicos'].indice, 45);
  perto(s['Materiais Básicos'].diferenca, -20);
  perto(s['Petróleo. Gás e Biocombustíveis'].diferenca, -25);
  perto(s['Renda fixa'].diferenca, 25);
  perto(r.setores.reduce((t, x) => t + x.carteira, 0), 100);
  perto(r.setores.reduce((t, x) => t + x.indice, 0), 100);
  perto(r.setores.reduce((t, x) => t + x.diferenca, 0), 0, 1e-9);
  // Ordenados do maior sobrepeso ao maior subpeso.
  assert.deepEqual(r.setores.map((x) => x.setor), ['Renda fixa', 'Financeiro', 'Materiais Básicos', 'Petróleo. Gás e Biocombustíveis']);
  assert.equal(s.Financeiro.grupos, 1);
});

test('carteira que não soma 100 é reescalada antes de comparar', () => {
  const r = compararComIndice({ carteira: [{ ticker: 'VALE3', peso: 30 }, { ticker: 'ITUB4', peso: 15 }], indice: INDICE });
  assert.equal(r.somaCarteira, 45);
  perto(r.grupos.find((g) => g.chave === 'VALE').carteira, 100 * 30 / 45);
  perto(r.grupos.reduce((t, g) => t + g.carteira, 0), 100);
});

test('papel sem setor em lugar nenhum vira "Não classificado", não some', () => {
  const r = compararComIndice({ carteira: [{ ticker: 'XPTO3', peso: 100 }], indice: INDICE });
  const s = r.setores.find((x) => x.setor === 'Não classificado');
  perto(s.carteira, 100);
  assert.equal(s.indice, 0);
});

test('carteira vazia devolve o índice inteiro como subpeso e sem active share', () => {
  const r = compararComIndice({ carteira: [], indice: INDICE });
  assert.equal(r.activeShare, null);
  assert.equal(r.grupos.length, 4);
  perto(r.indiceDescoberto, 100);
});

test('ETF de índice é aberto pela carteira teórica: BOVA11 contra o Ibovespa é neutro', () => {
  const { carteira, abertos } = abrirEtfs([{ ticker: 'BOVA11', peso: 40 }, { ticker: 'WEGE3', peso: 60 }, { ticker: 'IVVB11', peso: 0 }], { IBOV: INDICE });
  assert.deepEqual(abertos, [{ ticker: 'BOVA11', indice: 'IBOV', peso: 40 }]);
  perto(carteira.reduce((t, p) => t + p.peso, 0), 100);
  const r = compararComIndice({ carteira, indice: INDICE });
  // 40% de índice + 60% fora dele: o active share é exatamente a parte fora.
  perto(r.activeShare, 60);
  perto(r.grupos.find((g) => g.chave === 'ITUB').carteira, 12);
  // Sem a composição do índice o ETF fica como está.
  assert.equal(abrirEtfs([{ ticker: 'DIVO11', peso: 10 }], { IBOV: INDICE }).abertos.length, 0);
});

test('índice padrão pelo nome, nomes legíveis e peso executável', () => {
  assert.equal(indicePadrao('Carteira Dividendos dez/26'), 'IDIV');
  assert.equal(indicePadrao("BDR's"), 'BDRX');
  assert.equal(indicePadrao('Agressiva'), 'IBOV');
  assert.equal(indicePadrao(''), 'IBOV');
  assert.equal(nomeLegivel('AXIA ENERGIA'), 'Axia Energia');
  assert.equal(nomeLegivel('SUZANO S.A.'), 'Suzano');
  assert.equal(nomeLegivel('AMBEV S/A'), 'Ambev');
  assert.equal(pesoExecutavel(2.664), 2.5);
  assert.equal(pesoExecutavel(0.12), 0.5);
  assert.equal(pesoExecutavel(4.8), 5);
});

test('leitura da carteira teórica da B3: vírgula decimal, data do cabeçalho e travas', () => {
  const resposta = {
    header: { date: '12/11/26' },
    results: [
      { cod: 'ITUB4 ', asset: 'ITAUUNIBANCO', type: 'PN      N1', part: '60,500' },
      { cod: 'VALE3', asset: 'VALE', type: 'ON      NM', part: '39,500' },
    ],
  };
  const c = lerCarteira(resposta, { minimo: 2 });
  assert.equal(c.data, '2026-11-12');
  assert.deepEqual(c.papeis.map((p) => [p.ticker, p.peso, p.tipo]), [['ITUB4', 60.5, 'PN N1'], ['VALE3', 39.5, 'ON NM']]);
  assert.throws(() => lerCarteira(resposta, { minimo: 50 }), /2 papéis/);
  assert.throws(() => lerCarteira({ results: [{ cod: 'VALE3', part: '39,5' }] }), /somam/);
  assert.equal(dataDaB3('lixo'), null);
});

test('rota do servidor entrega os índices com setor em cada papel', async () => {
  const { indicesDeReferencia } = await import('../api/_simulador.js');
  const indices = indicesDeReferencia();
  if (!indices.IBOV) return; // base sem o arquivo (CI sem cache): nada a conferir
  const soma = indices.IBOV.papeis.reduce((t, p) => t + p.peso, 0);
  assert.ok(Math.abs(soma - 100) < 1, `IBOV soma ${soma}`);
  assert.ok(indices.IBOV.papeis.every((p) => p.setor), 'todo papel do Ibovespa tem setor da B3');
  assert.match(indices.IBOV.data, /^\d{4}-\d{2}-\d{2}$/);
});
