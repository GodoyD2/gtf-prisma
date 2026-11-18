// Tesouro Direto e renda fixa da posição da B3 (research/importar-rf.js, com a leitura em research/importar.js).
// Tudo FICTÍCIO: títulos, emissores, códigos, preços e o CDI são inventados aqui. O cabeçalho do Tesouro é o
// de uma planilha real da B3 (sem linhas); o da renda fixa é o lembrado e o de leitores abertos do relatório
// consolidado: nenhuma linha de dado dessas abas foi vista.

import test from 'node:test';
import assert from 'node:assert/strict';
import { abasDoXlsx, extrair, dataDoNome } from '../research/importar.js';
import { tituloDoTesouro, estimarCompraTd, planejarRf, aplicarRf, valorDoItemEm, ixDoIndexador, puEm } from '../research/importar-rf.js';
import { motorDaAplicacao, irEstimado, pelaCota, valorEm } from '../research/carteira-rf.js';
import { xlsx } from './_xlsx-ficticio.mjs';

const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} != ${b}`);

/* ------------------------------------------------------------ o mundo fictício */
function diasUteis(de, ate) {
  const out = []; const d = new Date(`${de}T12:00:00Z`); const f = new Date(`${ate}T12:00:00Z`);
  for (; d <= f; d.setUTCDate(d.getUTCDate() + 1)) { const w = d.getUTCDay(); if (w && w < 6) out.push(d.toISOString().slice(0, 10)); }
  return out;
}
const D = '2026-11-16';
const DIAS = diasUteis('2024-01-02', D);
// CDI de 0,04% por pregão; Tesouro com séries que sobem em linha reta (o PU de compra 5 acima do de venda).
const cdi = { datas: DIAS, idx: DIAS.map((_, i) => 100 * 1.0004 ** i) };
const ipca = [];
for (let a = 2024; a <= 2026; a++) for (let m = 1; m <= 12; m++) ipca.push([`${a}-${String(m).padStart(2, '0')}`, 0.4]);
const reta = (ini, passo) => DIAS.map((_, k) => +(ini + passo * k).toFixed(2));
const titulo = (tipo, venc, v) => ({ nome: `${tipo} ${venc.slice(0, 4)}`, tipo, venc, i: 0, v, c: v.map((x) => +(x + 5).toFixed(2)) });
const tesouro = {
  datas: DIAS,
  titulos: {
    'Tesouro Selic|2029-03-01': titulo('Tesouro Selic', '2029-03-01', reta(13000, 2)),
    'Tesouro Prefixado|2031-01-01': titulo('Tesouro Prefixado', '2031-01-01', reta(500, 0.2)),
    'Tesouro Prefixado com Juros Semestrais|2031-01-01': titulo('Tesouro Prefixado com Juros Semestrais', '2031-01-01', reta(900, 0.1)),
    'Tesouro Educa+|2033-12-15': titulo('Tesouro Educa+', '2033-12-15', reta(2000, 0.5)),
  },
};
const fontes = { cdi, ipca, tesouro };
const puV = (k, dt) => puEm(tesouro.titulos[k], DIAS, dt, 'v');

const CAB_TD = ['Produto', 'Instituição', 'Código ISIN', 'Indexador', 'Vencimento', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Valor Aplicado', 'Valor bruto', 'Valor líquido', 'Valor Atualizado'];
const CAB_RF = ['Produto', 'Instituição', 'Emissor', 'Código', 'Indexador', 'Tipo de regime', 'Data de Emissão', 'Vencimento', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Contraparte', 'Preço Atualizado MTM', 'Valor Atualizado MTM', 'Preço Atualizado CURVA', 'Valor Atualizado CURVA'];
const INST = 'CORRETORA FICTICIA S.A.';
const td = (produto, isin, ix, venc, q, aplicado, atual) => [produto, INST, isin, ix, venc, q, q, 0, '-', aplicado, atual, +(atual * 0.99).toFixed(2), atual];
const rf = (produto, emissor, cod, ix, emissao, venc, q, curva) => [produto, INST, emissor, cod, ix, 'DEPOSITADO', emissao, venc, q, q, 0, '-', '-', +(curva / q * 0.98).toFixed(6), +(curva * 0.98).toFixed(2), +(curva / q).toFixed(6), curva];

// Valores de hoje coerentes com o mundo: 0,5 Selic a PU de venda de 16/11/2026; o CDB de 110% do CDI desde
// 02/01/2025 com 10.000 aplicados.
const valorSelic = (q) => +(q * puV('Tesouro Selic|2029-03-01', D)).toFixed(2);
const fatorCdb = (() => { let f = 1; for (let k = DIAS.indexOf('2025-01-02') + 1; k < DIAS.length; k++) f *= 1 + 0.0004 * 1.1; return f; })();

async function posicao({ selic = 0.5, aplicadoSelic = 6600, cdb = 10000 * fatorCdb, qCdb = 10, extraTd = [], extraRf = [] } = {}) {
  return xlsx({
    Acoes: [['Produto', 'Instituição', 'Código de Negociação', 'Quantidade', 'Preço de Fechamento', 'Valor Atualizado'], ['WEGE3 - WEG S.A.', INST, 'WEGE3', 100, 40, 4000]],
    'Tesouro Direto': [CAB_TD,
      td('Tesouro Selic 2029', 'BRSTNCLF1XX1', 'SELIC', '01/03/2029', selic, aplicadoSelic, valorSelic(selic)),
      td('Tesouro Prefixado 2031', 'BRSTNCLTN0X2', 'PREFIXADO', '01/01/2031', 2, 1000, 99999), // longe do preço do Tesouro
      ...extraTd,
      [], ['Total', '', '', '', '', '', '', '', '', '', '', '', 123]],
    'Renda Fixa': [CAB_RF,
      rf('CDB - CDB0FICT0001', 'BANCO FICTICIO S.A.', 'CDB0FICT0001', 'DI', '02/01/2025', '02/01/2028', qCdb, +cdb.toFixed(2)),
      rf('LCA - LCA0FICT0002', 'BANCO FICTICIO S.A.', 'LCA0FICT0002', 'IPCA', '01/07/2025', '01/07/2029', 5, 5300),
      rf('DEB - FICT11', 'FICTICIA ENERGIA S.A.', 'FICT11', 'IPCA', '15/03/2023', '15/03/2033', 3, 3150),
      rf('CPR - CPR0FICT0003', 'FAZENDA FICTICIA LTDA', 'CPR0FICT0003', 'PREFIXADO', '10/05/2025', '10/05/2027', 1, 2100),
      ...extraRf,
      [], ['Total', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 99]],
  });
}
const ler = async (nome, bytes) => extrair(nome, await abasDoXlsx(bytes));
const plano = (carteira, extraidos, o = {}) => planejarRf({ carteira, extraidos, fontes, hoje: '2026-11-17', ...o });
const porNome = (p) => Object.fromEntries(p.linhas.map((L) => [L.fora ? `fora:${L.nome}` : L.nome, L]));

/* ------------------------------------------------------------ leitura */

test('posição da B3: as abas de Tesouro e renda fixa viram `rf`, com o valor na curva e o código', async () => {
  const x = await ler('posicao-2026-11-16-21-00-00.xlsx', await posicao());
  assert.equal(x.dataPosicao, D);
  assert.deepEqual(x.posicoes.map((p) => p.codigo), ['WEGE3']);
  assert.equal(x.rf.length, 6);
  const selic = x.rf.find((r) => r.produto === 'Tesouro Selic 2029');
  assert.deepEqual([selic.classe, selic.cod, selic.venc, selic.qtd, selic.aplicado, selic.inst], ['TD', 'BRSTNCLF1XX1', '2029-03-01', 0.5, 6600, INST]);
  const cdb = x.rf.find((r) => r.cod === 'CDB0FICT0001');
  assert.deepEqual([cdb.classe, cdb.prefixo, cdb.emissor, cdb.indexador, cdb.emissao, cdb.venc, cdb.qtd], ['RF', 'CDB', 'BANCO FICTICIO S.A.', 'DI', '2025-01-02', '2028-01-02', 10]);
  perto(cdb.valor, 10000 * fatorCdb, 0.01, 'a curva vale, não a marcação a mercado');
  assert.equal(x.ignorados.length, 0);
});

test('relatório consolidado: abas "Posição - ...", data no fim do mês; coluna faltando vira aviso com o nome', async () => {
  assert.equal(dataDoNome('relatorio-consolidado-mensal-2026-outubro.xlsx'), '2026-10-31');
  assert.equal(dataDoNome('relatorio-consolidado-anual-2025.xlsx'), '2025-12-31');
  const bytes = await xlsx({
    'Posição - Tesouro Direto': [['Produto', 'Instituição', 'Indexador', 'Vencimento', 'Quantidade', 'Valor Aplicado', 'Valor Atualizado'], ['Tesouro Selic 2029', INST, 'SELIC', '01/03/2029', 0.2, 2700, 2900]],
    'Posição - Renda Fixa': [['Produto', 'Instituição', 'Emissor', 'Código', 'Indexador', 'Vencimento', 'Valor Atualizado CURVA'], ['CDB - CDB0FICT0009', INST, 'BANCO X', 'CDB0FICT0009', 'DI', '01/01/2028', 1000]],
  });
  const x = await ler('relatorio-consolidado-mensal-2026-outubro.xlsx', bytes);
  assert.equal(x.dataPosicao, '2026-10-31');
  assert.deepEqual(x.rf.map((r) => r.produto), ['Tesouro Selic 2029']);
  assert.match(x.ignorados[0].motivo, /sem a coluna Quantidade/);
});

/* ------------------------------------------------------------ Tesouro */

test('título do Tesouro: tipo exato e vencimento; nome antigo; ano do Educa+ é o do começo dos pagamentos', () => {
  assert.equal(tituloDoTesouro('Tesouro Prefixado 2031', '2031-01-01', tesouro), 'Tesouro Prefixado|2031-01-01');
  assert.equal(tituloDoTesouro('Tesouro Prefixado com Juros Semestrais 2031', '2031-01-01', tesouro), 'Tesouro Prefixado com Juros Semestrais|2031-01-01');
  assert.equal(tituloDoTesouro('LTN 2031', '2031-01-01', tesouro), 'Tesouro Prefixado|2031-01-01');
  assert.equal(tituloDoTesouro('TESOURO SELIC 2029', null, tesouro), 'Tesouro Selic|2029-03-01');
  assert.equal(tituloDoTesouro('Tesouro Educa+ 2029', null, tesouro), 'Tesouro Educa+|2033-12-15');
  assert.equal(tituloDoTesouro('Tesouro IPCA+ 2035', '2035-05-15', tesouro), null);
  assert.equal(ixDoIndexador('DI'), 'cdi'); assert.equal(ixDoIndexador('PREFIXADO'), 'pre'); assert.equal(ixDoIndexador('IPCA'), 'ipca+'); assert.equal(ixDoIndexador('IGP-M'), null);
});

test('data da compra estimada pelo preço médio: o último cruzamento; antes da série, o primeiro dia', () => {
  const t = tesouro.titulos['Tesouro Selic|2029-03-01'];
  // PU de compra = 13005 + 2k: 13.506 fica entre k = 250 e 251.
  assert.deepEqual(estimarCompraTd(t, DIAS, 13506, D), { dt: DIAS[251], cruzou: true });
  assert.deepEqual(estimarCompraTd(t, DIAS, 12000, D), { dt: DIAS[0], cruzou: false });
});

/* ------------------------------------------------------------ plano e aplicação */

test('importar: Tesouro com data estimada e conferência; CDB pela taxa bate com a B3; sem taxa e debênture pelo valor de hoje', async () => {
  const x = await ler(`posicao-${D}-10-00-00.xlsx`, await posicao());
  const p = plano({ rf: [] }, [x]);
  const L = porNome(p);
  const selic = L['Tesouro Selic 2029'];
  assert.equal(selic.acao, 'importar');
  assert.equal(selic.pm, 13200);
  assert.equal(selic.estimada.cruzou, true);
  // Prefixado com o valor da B3 longe do preço do Tesouro: título casado errado, fica de fora até confirmar.
  const pre = L['Tesouro Prefixado 2031'];
  assert.equal(pre.acao, 'pular'); assert.equal(pre.alerta, true); assert.match(pre.motivo, /confira se é este título/);
  const cdb = L['CDB BANCO FICTICIO S.A.'];
  assert.deepEqual([cdb.tipo, cdb.ix, cdb.podeTaxa, cdb.dtAplicacao], ['CDB', 'cdi', true, '2025-01-02']);
  assert.equal(L['Debênture FICTICIA ENERGIA S.A.'].podeTaxa, false);
  assert.match(L['Debênture FICTICIA ENERGIA S.A.'].motivo, /pagam juros e amortizam/);
  assert.equal(L['CPR - CPR0FICT0003'].tipo, 'OUTRO');

  const entradas = { [cdb.k]: { taxa: '110' } };
  const r = aplicarRf({ rf: [] }, p, {}, entradas, { fontes });
  assert.deepEqual(r.erros, []);
  assert.equal(r.resumo.novas, 5); // o Prefixado ficou de fora
  const it = Object.fromEntries(r.rf.map((i) => [i.cod, i]));
  assert.deepEqual(r.rf.map((i) => i.id), ['rf1', 'rf2', 'rf3', 'rf4', 'rf5']);
  // Tesouro: preço médio da B3, data estimada, nome da B3, ISIN.
  const s = it.BRSTNCLF1XX1;
  assert.deepEqual([s.tipo, s.td, s.qtd, s.preco, s.est, s.orig, s.nome, s.venc], ['TD', 'Tesouro Selic|2029-03-01', 0.5, 13200, 1, 'b3', 'Tesouro Selic 2029', '2029-03-01']);
  perto(valorDoItemEm(s, D, fontes).valor, valorSelic(0.5), 0.01, 'Tesouro pelo PU de venda');
  // CDB: aplicado de volta pela curva, e o valor de hoje é o da B3.
  const c = it.CDB0FICT0001;
  assert.deepEqual([c.ix, c.taxa, c.dt, c.qb3], ['cdi', 110, '2025-01-02', 10]);
  perto(c.valor, 10000, 0.01, 'o aplicado sai da curva');
  perto(valorDoItemEm(c, D, fontes).valor, 10000 * fatorCdb, 0.05, 'e o valor de hoje bate com a B3');
  // LCA sem a taxa: pelo valor de hoje, na data da posição, sem indexador.
  const lca = it.LCA0FICT0002;
  assert.deepEqual([lca.tipo, lca.dt, lca.valor, lca.ix, lca.qb3], ['LCA', D, 5300, undefined, 5]);
  assert.equal(pelaCota(lca), true);
  assert.equal(it.FICT11.tipo, 'DEB'); assert.equal(it.FICT11.ix, undefined);
  assert.deepEqual([it.CPR0FICT0003.tipo, it.CPR0FICT0003.nome], ['OUTRO', 'CPR - CPR0FICT0003']);
});

test('taxa errada ou data depois da posição: erro com o nome da aplicação, nada aplicado', async () => {
  const x = await ler(`posicao-${D}.xlsx`, await posicao());
  const p = plano({ rf: [] }, [x]);
  const cdb = p.linhas.find((L) => L.cod === 'CDB0FICT0001');
  let r = aplicarRf({ rf: [] }, p, {}, { [cdb.k]: { taxa: '1,1' } }, { fontes });
  assert.match(r.erros[0], /^CDB BANCO FICTICIO S\.A\.: em % do CDI a taxa é o percentual/);
  r = aplicarRf({ rf: [] }, p, {}, { [cdb.k]: { taxa: '6', ix: 'ipca+', dt: '2026-12-01' } }, { fontes });
  assert.match(r.erros[0], /antes da posição/);
});

test('importar de novo: nada novo; depois, Tesouro a mais vira compra e a menos vira resgate; sem taxa atualiza o valor', async () => {
  const x = await ler(`posicao-${D}.xlsx`, await posicao());
  const p1 = plano({ rf: [] }, [x]);
  const cdbK = p1.linhas.find((L) => L.cod === 'CDB0FICT0001').k;
  const { rf: carteira } = aplicarRf({ rf: [] }, p1, {}, { [cdbK]: { taxa: '110' } }, { fontes });
  // O mesmo arquivo de novo: tudo "manter", e aplicar não muda nada.
  const p2 = plano({ rf: carteira }, [x]);
  for (const L of p2.linhas.filter((y) => y.existente)) assert.equal(L.acao, 'manter', L.nome);
  assert.equal(p2.linhas.filter((L) => !L.existente && L.acao !== 'pular').length, 0);
  assert.deepEqual(aplicarRf({ rf: carteira }, p2, {}, {}, { fontes }).rf, carteira);

  // Um mês depois: Selic de 0,5 para 0,7 (com 2.900 a mais aplicados), CDB com metade resgatada, LCA valendo mais.
  const D2 = '2026-11-16';
  const fCdb = 10000 * fatorCdb;
  const x2 = await ler(`posicao-${D2}.xlsx`, await posicao({ selic: 0.7, aplicadoSelic: 9500, cdb: fCdb / 2, qCdb: 5 }));
  // A carteira de antes tem tudo com data anterior: recua a data das aplicações para a importação ter o que ajustar.
  const antes = carteira.map((i) => ({ ...i, dt: i.dt === D ? '2026-10-15' : i.dt }));
  const p3 = plano({ rf: antes }, [x2], { posicaoDe: (id) => (id === antes.find((i) => i.tipo === 'TD').id ? { qtd: 0.5, custo: 6600 } : null) });
  const L = Object.fromEntries(p3.linhas.map((y) => [y.cod, y]));
  assert.equal(L.BRSTNCLF1XX1.acao, 'ajustar');
  assert.deepEqual(L.BRSTNCLF1XX1.movsNovos, [{ dt: D2, tipo: 'aporte', qtd: 0.2, valor: 2900 }]);
  assert.equal(L.CDB0FICT0001.acao, 'ajustar');
  assert.equal(L.CDB0FICT0001.movsNovos[0].tipo, 'resgate');
  assert.equal(L.LCA0FICT0002.acao, 'atualizar');
  const r = aplicarRf({ rf: antes }, p3, {}, {}, { fontes });
  assert.deepEqual(r.erros, []);
  const it = Object.fromEntries(r.rf.map((i) => [i.cod, i]));
  // Tesouro: 0,7 títulos, e o custo da compra nova é o preço pago (14.500), não o do dia.
  const m = motorDaAplicacao(it.BRSTNCLF1XX1, { tesouro, ate: D2 });
  const compra = m.custo.find((c) => c.dt === D2);
  assert.deepEqual([compra.qtd, compra.preco], [0.2, 14500]);
  perto(valorDoItemEm(it.BRSTNCLF1XX1, D2, fontes).qtd, 0.7, 1e-9);
  // CDB: metade resgatada; o valor de hoje vai para o da B3.
  perto(valorDoItemEm(it.CDB0FICT0001, D2, fontes).valor, fCdb / 2, 0.05);
  assert.equal(it.CDB0FICT0001.qb3, 5);
});

test('pelo valor de hoje: quantidade menor na B3 é resgate, não perda', async () => {
  const lca = { id: 'rf1', tipo: 'LCA', dt: '2026-10-15', valor: 5300, emissor: 'BANCO FICTICIO S.A.', venc: '2029-07-01', cod: 'LCA0FICT0002', orig: 'b3', qb3: 5, inst: INST };
  // Agora 3 de 5, valendo 3.240 (1.080 cada): 2 resgatadas a 1.080, e o valor das 5 antes do resgate seria 5.400.
  const x = await ler(`posicao-${D}.xlsx`, await xlsx({ 'Renda Fixa': [CAB_RF, rf('LCA - LCA0FICT0002', 'BANCO FICTICIO S.A.', 'LCA0FICT0002', 'IPCA', '01/07/2025', '01/07/2029', 3, 3240)] }));
  const p = plano({ rf: [lca] }, [x]);
  const L = p.linhas[0];
  assert.equal(L.acao, 'atualizar');
  assert.deepEqual(L.movsNovos, [{ dt: D, tipo: 'valor', valor: 5400 }, { dt: D, tipo: 'resgate', valor: 2160 }]);
  const [it] = aplicarRf({ rf: [lca] }, p, {}, {}, { fontes }).rf;
  const m = motorDaAplicacao(it, { ate: D });
  perto(valorEm(m.serie, D), 5400 / 5300, 1e-12); // a cota subiu 1,9%: o rendimento, sem perda nenhuma
  const v = valorDoItemEm(it, D, fontes);
  perto(v.valor, 3240, 1e-6);
  assert.equal(irEstimado(it, { bruto: 3240, aplicado: 3180, ate: D }), 0);
});

test('aplicação importada que sumiu da posição pode ser resgatada; a lançada à mão parecida fica a da pessoa', async () => {
  const velho = { id: 'rf7', tipo: 'CDB', dt: '2026-10-15', valor: 2000, emissor: 'BANCO SUMIDO S.A.', venc: '2027-01-01', cod: 'CDB0SUMIDO01', orig: 'b3', qb3: 2, inst: INST };
  const aMao = { id: 'rf8', tipo: 'TD', td: 'Tesouro Selic|2029-03-01', dt: '2025-03-10', qtd: 0.5, preco: 13300, inst: 'Corretora Fictícia' };
  const x = await ler(`posicao-${D}.xlsx`, await posicao());
  const p = plano({ rf: [velho, aMao] }, [x]);
  const L = porNome(p);
  const fora = L['fora:CDB BANCO SUMIDO S.A.'];
  assert.deepEqual([fora.acao, fora.acoes], ['manter', ['manter', 'resgatar']]);
  assert.equal(L['Tesouro Selic 2029'].existente, 'rf8');
  assert.equal(L['Tesouro Selic 2029'].acao, 'manter');
  const r = aplicarRf({ rf: [velho, aMao] }, p, { [fora.k]: 'resgatar' }, {}, { fontes });
  assert.equal(r.resumo.resgatadas, 1);
  const v = valorDoItemEm(r.rf.find((i) => i.id === 'rf7'), D, fontes);
  perto(v.qtd, 0, 1e-9);
  // O Tesouro lançado à mão continua sozinho (o da B3 não foi acrescentado).
  assert.equal(r.rf.filter((i) => i.tipo === 'TD').length, 1);
});

test('aba do Tesouro presente e vazia (tudo vendido): o título importado antes pode ser resgatado', async () => {
  const antes = { id: 'rf3', tipo: 'TD', td: 'Tesouro Selic|2029-03-01', dt: '2025-06-02', qtd: 0.5, preco: 13500, venc: '2029-03-01', cod: 'BRSTNCLF1XX1', orig: 'b3', inst: INST, est: 1 };
  const x = await ler(`posicao-${D}.xlsx`, await xlsx({ 'Tesouro Direto': [CAB_TD] }));
  assert.deepEqual(x.abasRf, ['TD']);
  const p = plano({ rf: [antes] }, [x]);
  assert.equal(p.linhas.length, 1);
  assert.equal(p.linhas[0].fora, true);
  assert.deepEqual(p.linhas[0].movsNovos, [{ dt: D, tipo: 'resgate', qtd: 0.5, valor: valorSelic(0.5) }]);
  // Sem a aba no arquivo, nada é oferecido: a posição pode ter vindo só com ações.
  const soAcoes = await ler(`posicao-${D}.xlsx`, await xlsx({ Acoes: [['Produto', 'Instituição', 'Código de Negociação', 'Quantidade'], ['WEGE3 - WEG', INST, 'WEGE3', 10]] }));
  assert.equal(plano({ rf: [antes] }, [soAcoes]).linhas.length, 0);
});

test('dois arquivos de posição: vale a linha mais nova de cada aplicação', async () => {
  const velho = await ler('posicao-2026-10-15.xlsx', await posicao({ selic: 0.3, aplicadoSelic: 3900 }));
  const novo = await ler(`posicao-${D}.xlsx`, await posicao());
  const p = plano({ rf: [] }, [novo, velho]);
  const selic = p.linhas.filter((L) => L.td === 'Tesouro Selic|2029-03-01');
  assert.equal(selic.length, 1);
  assert.deepEqual([selic[0].qtd, selic[0].D], [0.5, D]);
});

test('motor: aplicação sem indexador anda pela cota; aporte de Tesouro com quantidade guarda o preço pago', () => {
  const semTaxa = { id: 'rf1', tipo: 'CDB', dt: '2026-01-05', valor: 1000, mov: [{ dt: '2026-06-01', tipo: 'valor', valor: 1060 }] };
  const m = motorDaAplicacao(semTaxa, { ate: D });
  assert.ok(!m.erro);
  perto(valorEm(m.serie, D), 1.06, 1e-12);
  const tdItem = { id: 'rf2', tipo: 'TD', td: 'Tesouro Selic|2029-03-01', dt: '2026-01-05', qtd: 1, preco: 14000, mov: [{ dt: '2026-06-01', tipo: 'aporte', qtd: 0.5, valor: 7200 }] };
  const t = motorDaAplicacao(tdItem, { tesouro, ate: D });
  const ap = t.custo.find((c) => c.dt === '2026-06-01');
  assert.deepEqual([ap.qtd, ap.preco], [0.5, 14400]);
  const naSerie = t.serieTx.find((c) => c.dt === '2026-06-01');
  assert.equal(naSerie.preco, puV('Tesouro Selic|2029-03-01', '2026-06-01'));
});
