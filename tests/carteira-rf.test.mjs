// Renda fixa da Minha Carteira (research/carteira-rf.js): curva pela taxa contratada, Tesouro pelo PU, valor informado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { curva, motorDaAplicacao, irEstimado, aliquotaRegressiva, exposicaoFgc, rotuloTaxa, valorEm } from '../research/carteira-rf.js';

// CDI fictício: 0,05% ao pregão, em dias úteis de janeiro de 2025.
const dias = ['2025-01-02', '2025-01-03', '2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10', '2025-01-13', '2025-01-14', '2025-01-15', '2025-01-16'];
const cdi = { datas: dias, idx: dias.map((_, i) => 1.0005 ** i) };
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('% do CDI e CDI + taxa, pregão a pregão', () => {
  const c100 = curva({ dt: '2025-01-02', ix: 'cdi', taxa: 100 }, { cdi, ate: '2025-01-16' });
  perto(c100.u.at(-1), 1.0005 ** 10);
  const c110 = curva({ dt: '2025-01-02', ix: 'cdi', taxa: 110 }, { cdi, ate: '2025-01-16' });
  perto(c110.u.at(-1), (1 + 0.0005 * 1.1) ** 10);
  const mais = curva({ dt: '2025-01-02', ix: 'cdi+', taxa: 2 }, { cdi, ate: '2025-01-16' });
  perto(mais.u.at(-1), 1.0005 ** 10 * 1.02 ** (10 / 252));
});

test('prefixado: a taxa ao ano em 252 pregões; IPCA + espalha o IPCA do mês nos dias úteis', () => {
  const pre = curva({ dt: '2025-01-02', ix: 'pre', taxa: 12 }, { cdi, ate: '2025-01-16' });
  perto(pre.u.at(-1), 1.12 ** (10 / 252));
  const ip = curva({ dt: '2025-01-02', ix: 'ipca+', taxa: 6 }, { cdi, ipca: [['2025-01', 0.46]], ate: '2025-01-16' });
  perto(ip.u.at(-1), (1.0046 ** (10 / 23)) * 1.06 ** (10 / 252)); // janeiro de 2025 tem 23 dias úteis (seg a sex)
});

test('CDB: resgate parcial e vencimento viram venda; IR regressivo sobre o rendimento', () => {
  const item = { id: 'rf1', tipo: 'CDB', ix: 'cdi', taxa: 100, dt: '2025-01-02', valor: 10000, venc: '2025-01-14', mov: [{ dt: '2025-01-08', tipo: 'resgate', valor: 4000 }] };
  const m = motorDaAplicacao(item, { cdi, ate: '2025-01-16' });
  assert.equal(m.custo[0].qtd, 10000);
  const vendas = m.custo.filter((x) => x.tipo === 'venda');
  assert.equal(vendas.length, 2);
  perto(vendas[0].qtd * vendas[0].preco, 4000, 1e-6);
  assert.equal(vendas[1].dt, '2025-01-14');
  assert.equal(m.vencida, true);
  perto(vendas.reduce((s, x) => s + x.qtd, 0), 10000, 1e-6);
  assert.equal(aliquotaRegressiva(100), 0.225);
  assert.equal(aliquotaRegressiva(400), 0.175);
  assert.equal(aliquotaRegressiva(800), 0.15);
  perto(irEstimado(item, { bruto: 11000, aplicado: 10000, ate: '2025-05-01' }), 1000 * 0.225, 1e-9);
  assert.equal(irEstimado({ ...item, tipo: 'LCI' }, { bruto: 11000, aplicado: 10000, ate: '2025-05-01' }), 0);
});

test('Tesouro: série pelo PU de venda; antes do começo dela, a rentabilidade entra pelo primeiro preço', () => {
  const tesouro = { datas: ['2025-01-02', '2025-01-03', '2025-01-06'], titulos: { 'Tesouro Selic|2029-03-01': { i: 0, v: [16000, 16010, 16020], c: [16010, 16020, 16030] } } };
  const item = { id: 'rf2', tipo: 'TD', td: 'Tesouro Selic|2029-03-01', dt: '2024-11-10', qtd: 0.5, preco: 15500, venc: '2029-03-01' };
  const m = motorDaAplicacao(item, { tesouro, ate: '2025-01-06' });
  assert.deepEqual(m.custo[0], { ticker: 'rf2', taxas: 0, dt: '2024-11-10', tipo: 'compra', qtd: 0.5, preco: 15500 });
  assert.deepEqual(m.serieTx[0], { ticker: 'rf2', taxas: 0, dt: '2025-01-02', tipo: 'compra', qtd: 0.5, preco: 16000 });
  assert.equal(valorEm(m.serie, '2025-01-06'), 16020);
});

test('título com juros semestrais: o cupom é a queda do PU no dia do pagamento', () => {
  const tesouro = { datas: ['2025-02-13', '2025-02-14', '2025-02-17'], titulos: { 'Tesouro IPCA+ com Juros Semestrais|2035-05-15': { i: 0, v: [4400, 4402, 4280] } } };
  const m = motorDaAplicacao({ id: 'rf3', tipo: 'TD', td: 'Tesouro IPCA+ com Juros Semestrais|2035-05-15', dt: '2025-02-13', qtd: 2, preco: 4400 }, { tesouro, ate: '2025-02-17' });
  assert.equal(m.proventos.length, 1);
  assert.equal(m.proventos[0].qtd, 2);
  assert.equal(m.proventos[0].preco, 122);
});

test('fundo pelo valor informado: atualizações mudam a cota, aporte muda as cotas', () => {
  const item = { id: 'rf4', tipo: 'FUNDO', dt: '2025-01-02', valor: 1000, mov: [{ dt: '2025-02-01', tipo: 'valor', valor: 1100 }, { dt: '2025-02-10', tipo: 'aporte', valor: 550 }, { dt: '2025-03-01', tipo: 'valor', valor: 1700 }] };
  const m = motorDaAplicacao(item, { ate: '2025-03-10' });
  perto(valorEm(m.serie, '2025-02-05'), 1.1);
  const aporte = m.custo.find((x) => x.dt === '2025-02-10');
  perto(aporte.qtd, 500); // 550 a 1,10 a cota
  perto(valorEm(m.serie, '2025-03-05'), 1700 / 1500); // 1.700 sobre 1.500 cotas
  assert.equal(irEstimado(item, { bruto: 1700, aplicado: 1550, ate: '2025-03-10' }), 0);
});

test('FGC por emissor e rótulo da taxa', () => {
  const e = exposicaoFgc([{ tipo: 'CDB', emissor: 'Banco A', bruto: 200000 }, { tipo: 'LCI', emissor: 'Banco A', bruto: 100000 }, { tipo: 'LF', emissor: 'Banco A', bruto: 500000 }, { tipo: 'CDB', emissor: 'Banco B', bruto: 10000 }]);
  assert.deepEqual(e[0], { emissor: 'Banco A', valor: 300000, acima: true });
  assert.equal(e.length, 2);
  assert.equal(rotuloTaxa({ ix: 'cdi', taxa: 110 }), '110% do CDI');
  assert.equal(rotuloTaxa({ ix: 'ipca+', taxa: 6.2 }), 'IPCA + 6,20%');
});
