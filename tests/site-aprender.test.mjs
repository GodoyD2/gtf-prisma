// Aprender e Encontrar ações no site: a resposta montada com o que o site tem alimenta o contexto do Prisma interno, e o
// filtro livre lê o endereço e conta quem fica de fora por falta de número.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/aprender.js';
import '../research/encontrar.js';
import { contexto, TOPICO } from '../app/js/ativo/aprender-conteudo.js';

const { PrismaAprender: AP, PrismaEncontrar: EN } = globalThis;

test('Aprender: os nomes dos indicadores do site viram os do Prisma interno, e a conta do exercício sai da DFP', () => {
  const e = { t: 'WEGE3', n: 'WEG', preco: 50.2, acoes: 4e9, vm: 2e11, ind: { mBruta: 0.33, dle: -0.29, dividaLiquida: -2.5e9, pl: 33.6 }, sc: { piotroski: 4 }, risco: { vol1a: 0.31 }, base: { fim: '2026-09-30' } };
  const bal = { anual: [{ fim: '2025-12-31', tipo: 'DFP', receita: 100, lucroBruto: 33, custo: -67 }, { fim: '2026-09-30', tipo: 'ITR', receita: 1 }] };
  const r = AP.respostaDoSite(e, bal);
  assert.equal(r.linha.indicadores.margemBruta, 0.33);
  assert.equal(r.linha.indicadores.divLiqEbitda, -0.29);
  assert.equal(r.linha.indicadores.ev, 2e11 - 2.5e9);
  assert.equal(r.linha.indicadores.piotroski, 4);
  assert.ok(Math.abs(r.linha.indicadores.ey - 1 / 33.6) < 1e-12);
  const d = contexto(r);
  assert.equal(d.ano, '2025', 'o ITR não conta como exercício');
  const passos = TOPICO.margemBruta.exemplo(d);
  assert.equal(passos.find((p) => p.destaque).val.replace(/\s/g, ''), '33,0%');
  assert.match(passos.at(-1).val, /33,0/);
});

test('Encontrar: filtros no endereço, em pontos percentuais, e indicador desconhecido sai', () => {
  const f = EN.lerFiltros('dy>6;pl<10,5;xpto>1;roe>=15');
  assert.deepEqual(f, [{ k: 'dy', op: '>', v: 6 }, { k: 'pl', op: '<', v: 10.5 }, { k: 'roe', op: '>=', v: 15 }]);
  assert.equal(EN.escreverFiltros(f), 'dy>6;pl<10.5;roe>=15');
});

test('Encontrar: quem passa em todas as condições, e quem fica de fora por falta de número é contado', () => {
  const lista = [
    { t: 'A3', ind: { dy: 0.08, pl: 6 }, s: 'Financeiro' },
    { t: 'B3', ind: { dy: 0.05, pl: 6 }, s: 'Financeiro' },
    { t: 'C3', ind: { dy: 0.09, pl: null }, s: 'Utilidade' },
    { t: 'D34', tipo: 'bdr', ind: { dy: 0.07, pl: 9 }, s: 'Tecnologia' },
  ];
  const r = EN.filtrar(lista, EN.lerFiltros('dy>6;pl<10'));
  assert.deepEqual(r.ok.map((e) => e.t), ['A3', 'D34']);
  assert.equal(r.semNumero, 1);
  assert.deepEqual(EN.filtrar(lista, EN.lerFiltros('dy>6'), { tipo: 'acao' }).ok.map((e) => e.t), ['A3', 'C3']);
  assert.deepEqual(EN.filtrar(lista, [], { setor: 'Tecnologia' }).ok.map((e) => e.t), ['D34']);
});

test('Encontrar: todo filtro pronto se lê inteiro', () => {
  for (const p of EN.PRONTOS) assert.equal(EN.lerFiltros(p.f).length, p.f.split(';').length, p.id);
});

test('Aprender na busca: nome inteiro sobe o tópico', () => {
  AP._usarTopicos([{ id: 'pl', nome: 'P/L', resumo: 'Preço sobre lucro' }, { id: 'roe', nome: 'ROE', resumo: 'Retorno' }, { id: 'payout', nome: 'Payout', resumo: '' }]);
  assert.equal(AP.achar('roe')[0].exata, true);
  assert.deepEqual(AP.achar('pa').map((x) => x.id), ['payout']);
  assert.deepEqual(AP.achar('x'), []);
});
