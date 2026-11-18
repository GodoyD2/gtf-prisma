// Tesouro Direto e renda fixa da posição da B3 e da Posição Consolidada da XP (research/importar-rf.js, com a
// leitura em research/importar.js). Tudo FICTÍCIO: títulos, emissores, códigos, contas, preços e o CDI são
// inventados aqui. O cabeçalho do Tesouro é o de uma planilha real da B3 (sem linhas); o da renda fixa é o
// lembrado e o de leitores abertos do relatório consolidado: nenhuma linha de dado dessas abas foi vista. O da
// renda fixa da XP é o de um arquivo real (só a subseção Pós-Fixada); o do Tesouro na XP é suposto.

import test from 'node:test';
import assert from 'node:assert/strict';
import { abasDoXlsx, extrair, dataDoNome } from '../research/importar.js';
import { tituloDoTesouro, estimarCompraTd, planejarRf, aplicarRf, valorDoItemEm, ixDoIndexador, puEm, comeCotasEntre } from '../research/importar-rf.js';
import { motorDaAplicacao, irEstimado, pelaCota, valorEm, curva } from '../research/carteira-rf.js';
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
const td = (produto, isin, ix, venc, q, aplicado, atual, inst = INST) => [produto, inst, isin, ix, venc, q, q, 0, '-', aplicado, atual, +(atual * 0.99).toFixed(2), atual];
const rf = (produto, emissor, cod, ix, emissao, venc, q, curva, inst = INST) => [produto, inst, emissor, cod, ix, 'DEPOSITADO', emissao, venc, q, q, 0, '-', '-', +(curva / q * 0.98).toFixed(6), +(curva * 0.98).toFixed(2), +(curva / q).toFixed(6), curva];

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

/* ------------------------------------------------------------ Posição Consolidada da XP */

const vCurva = (dt, ix, taxa, venc, ate = D) => valorEm(curva({ dt, ix, taxa, venc }, { cdi, ipca, ate }), ate);
const reais = (v) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const dBr = (iso) => iso.split('-').reverse().join('/');
const CAB_XP = ['Aplicação', 'Carência', 'Vencimento', 'Taxa', 'Disponível', 'Garantia', 'Valor aplicado', 'Posição', 'Valor líquido'];
const xpRf = (nome, apl, venc, taxa, aplicado, posicao) => [nome, dBr(apl), dBr(apl), dBr(venc), taxa, '1,00', '0,00', reais(aplicado), reais(posicao), reais(posicao * 0.99)];
const SEL = 'Tesouro Selic|2029-03-01'; const PRE = 'Tesouro Prefixado|2031-01-01';
const puC = (k, dt) => puEm(tesouro.titulos[k], DIAS, dt, 'c');
const XP_INST = 'XP INVESTIMENTOS CCTVM S/A';
// O mundo da XP, com as posições na data `dt`: o CDB de 110% do CDI desde 02/01/2025 (o mesmo da posição da B3
// acima), uma LCI de 95%, um CDB de IPCA + 6% com a posição 3% acima da curva daqui, uma LCA prefixada a 12% (a
// taxa sem o indexador, que vem da subseção), um CDB em IGP-M, uma debênture, uma CPR e dois títulos do Tesouro:
// a LFT na renda fixa, sem a quantidade, e o Prefixado na seção do Tesouro, com ela.
const XP = {
  cdb: (dt, aplicado = 10000) => xpRf('CDB BANCO FICTICIO S.A. - JAN/2028', '2025-01-02', '2028-01-02', '110,00% CDI', aplicado, aplicado * vCurva('2025-01-02', 'cdi', 110, '2028-01-02', dt)),
  lci: (dt) => xpRf('LCI BANCO FICTICIO - JUL/2027', '2025-07-01', '2027-07-01', '95,00% CDI', 20000, 20000 * vCurva('2025-07-01', 'cdi', 95, '2027-07-01', dt)),
  lft: (dt, q = 0.5) => xpRf('LFT - MAR/2029', '2025-03-10', '2029-03-01', 'SELIC + 0,05%', q * puC(SEL, '2025-03-10'), q * puEm(tesouro.titulos[SEL], DIAS, dt, 'v')),
  ipca: (dt) => xpRf('CDB BANCO FICTICIO S.A. - MAI/2030', '2025-03-03', '2030-05-02', 'IPCA + 6,00%', 5000, 5000 * vCurva('2025-03-03', 'ipca+', 6, '2030-05-02', dt) * 1.03),
  igpm: () => xpRf('CDB OUTRO BANCO S.A. - JUN/2029', '2025-06-02', '2029-06-01', 'IGP-M + 5,00%', 4000, 4300),
  deb: (aplicado = 3000, posicao = 3150) => xpRf('DEB FICTICIA ENERGIA - MAR/2033', '2024-05-15', '2033-03-15', 'IPCA + 7,00%', aplicado, posicao),
  lca: (dt) => xpRf('LCA AGRO FICTICIO - DEZ/2027', '2025-06-02', '2027-12-01', '12,00%', 8000, 8000 * vCurva('2025-06-02', 'pre', 12, '2027-12-01', dt)),
  cpr: () => xpRf('CPR FAZENDA FICTICIA - MAI/2027', '2025-05-12', '2027-05-10', '13,00%', 2000, 2200),
  pre: (dt) => ['Tesouro Prefixado 2031', '15/04/2025', '01/01/2031', '2,00', reais(2 * puC(PRE, '2025-04-15')), reais(2 * puEm(tesouro.titulos[PRE], DIAS, dt, 'v'))],
};
const numBr = (v) => v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const CAB_FUNDO_XP = ['Data cota', 'Valor cota', 'Qtd. cotas', 'Em cotização', 'Posição', 'Valor líquido'];
const xpFundo = (nome, dtCota, cota, cotas, emCotizacao = 0) => [nome, dBr(dtCota), reais(cota), numBr(cotas), reais(emCotizacao), reais(cota * cotas), reais(cota * cotas * 0.99)];
async function arquivoXp({ data = D, pos, infl, pre, td: tdx, fundos, cabFundo = CAB_FUNDO_XP } = {}) {
  pos ??= [XP.cdb(data), XP.lci(data), XP.lft(data)];
  infl ??= [XP.ipca(data), XP.igpm(), XP.deb()];
  pre ??= [XP.lca(data), XP.cpr()];
  tdx ??= [XP.pre(data)];
  fundos ??= [xpFundo('Fundo Fictício FIC FIM', data, 1.5, 100)];
  const L = [['XP', '', '', '', '', `Conta: 000000 | ${dBr(data)}, 10:00`], ['Este é o seu patrimônio', 'Total investido', 'Saldo Disponível', 'Saldo projetado'], [1, 1, 0, 0], ['80,0%|Renda Fixa', '', '', '', '', '', 'R$ 1,00']];
  if (pos.length) L.push(['40,00%|Pós-Fixada', ...CAB_XP], ...pos);
  if (infl.length) L.push(['20,00%|Inflação', ...CAB_XP], ...infl);
  if (pre.length) L.push(['20,00%|Prefixada', ...CAB_XP], ...pre);
  if (tdx.length) L.push(['10,00%|Tesouro Direto', 'Aplicação', 'Vencimento', 'Quantidade', 'Valor aplicado', 'Posição'], ...tdx);
  if (fundos.length) L.push(['10,0%|Fundos de Investimento', '', '', '', '', 'R$ 150,00'], ['10,00%|Fundos Multimercado', ...cabFundo], ...fundos);
  L.push(['Saldo projetado', '', '', '', '', '', '', '', '', '', 'R$ 0,00']);
  return xlsx({ 'Carteira Distribuída': L });
}
const lerXp = async (o) => ler('PosicaoConsolidada.xlsx', await arquivoXp(o));
const porTipo = (lista) => Object.fromEntries(lista.map((i) => [`${i.tipo}${i.ix ? `:${i.ix}` : ''}${i.td ? `:${i.td}` : ''}`, i]));

test('XP: a renda fixa vira `rf` com a data, a taxa e o valor aplicado; o indexador sem texto vem da subseção; o fundo, com as cotas', async () => {
  const x = await lerXp();
  assert.deepEqual(x.fontes, ['xp-posicao']);
  assert.equal(x.dataPosicao, D);
  assert.equal(x.rf.length, 10);
  assert.deepEqual(x.ignorados, []);
  const fd = x.rf.find((r) => r.tipo === 'FUNDO');
  assert.deepEqual([fd.produto, fd.cotas, fd.qtd, fd.valorCota, fd.dataCota, fd.valor, fd.emCotizacao], ['Fundo Fictício FIC FIM', 100, 100, 1.5, D, 150, null]);
  const cdb = x.rf.find((r) => r.produto.startsWith('CDB BANCO FICTICIO S.A. - JAN'));
  assert.deepEqual([cdb.fonte, cdb.classe, cdb.prefixo, cdb.emissor, cdb.aplicacao, cdb.venc, cdb.aplicado, cdb.taxaTxt, cdb.indexador, cdb.inst],
    ['xp', 'RF', 'CDB', 'BANCO FICTICIO', '2025-01-02', '2028-01-02', 10000, '110,00% CDI', 'DI', 'XP Investimentos']);
  assert.equal(x.rf.find((r) => r.prefixo === 'LCA').indexador, 'PREFIXADO');
  assert.equal(x.rf.find((r) => r.taxaTxt?.startsWith('IGP')).indexador, 'IGP-M');
  const lft = x.rf.find((r) => r.produto.startsWith('LFT'));
  assert.deepEqual([lft.classe, lft.titulo, lft.qtd], ['TD', 'LFT', null]);
  const pre = x.rf.find((r) => r.produto === 'Tesouro Prefixado 2031');
  assert.deepEqual([pre.classe, pre.qtd, pre.aplicacao, pre.venc], ['TD', 2, '2025-04-15', '2031-01-01']);
});

test('XP: entra com a data, a taxa e o valor aplicado; curva longe da XP entra pelo valor de hoje; Tesouro sem quantidade é calculado', async () => {
  const x = await lerXp();
  const p = plano({ rf: [] }, [x]);
  const L = Object.fromEntries(p.linhas.map((y) => [y.produto, y]));
  const cdb = L['CDB BANCO FICTICIO S.A. - JAN/2028'];
  assert.deepEqual([cdb.fonte, cdb.acao, cdb.ix, cdb.taxa, cdb.dtAplicacao, cdb.porCurva], ['xp', 'importar', 'cdi', 110, '2025-01-02', true]);
  perto(cdb.conferencia.desvio, 0, 1e-6); // a posição do arquivo vem em centavos
  const ipcaL = L['CDB BANCO FICTICIO S.A. - MAI/2030'];
  assert.deepEqual([ipcaL.acao, ipcaL.alerta, ipcaL.acoes], ['pelovalor', true, ['pelovalor', 'importar', 'pular']]);
  assert.match(ipcaL.motivo, /a curva daqui dá .* e a XP mostra/);
  assert.deepEqual([L['LCA AGRO FICTICIO - DEZ/2027'].ix, L['LCA AGRO FICTICIO - DEZ/2027'].taxa], ['pre', 12]);
  assert.equal(L['CDB OUTRO BANCO S.A. - JUN/2029'].podeTaxa, false);
  assert.match(L['DEB FICTICIA ENERGIA - MAR/2033'].motivo, /debênture, CRI e CRA entram pelo valor de hoje da XP/);
  assert.equal(L['CPR FAZENDA FICTICIA - MAI/2027'].tipo, 'OUTRO');
  const lft = L['LFT - MAR/2029'];
  assert.deepEqual([lft.td, lft.qtd, lft.qtdCalculada, lft.dtCompra, lft.acao], [SEL, 0.5, true, '2025-03-10', 'importar']);
  assert.match(lft.motivo, /a XP não mostra a quantidade/);
  assert.deepEqual([L['Tesouro Prefixado 2031'].qtd, L['Tesouro Prefixado 2031'].qtdCalculada], [2, false]);

  const r = aplicarRf({ rf: [] }, p, {}, {}, { fontes });
  assert.deepEqual(r.erros, []);
  assert.equal(r.resumo.novas, 10);
  const it = porTipo(r.rf);
  const c = r.rf.find((i) => i.tipo === 'CDB' && i.ix === 'cdi');
  assert.deepEqual([c.dt, c.taxa, c.valor, c.orig, c.inst, c.emissor, c.venc, c.cod, c.qb3], ['2025-01-02', 110, 10000, 'xp', 'XP Investimentos', 'BANCO FICTICIO', '2028-01-02', undefined, undefined]);
  perto(valorDoItemEm(c, D, fontes).valor, 10000 * fatorCdb, 0.01, 'a curva daqui com os dados da XP é a posição da XP');
  // O de IPCA + 6% entrou pelo valor de hoje (a curva daqui não fechava com a XP), com o aplicado da XP de quantidade.
  const ip = r.rf.find((i) => i.venc === '2030-05-02');
  assert.deepEqual([ip.dt, ip.ix, ip.qxp, ip.orig], [D, undefined, 5000, 'xp']);
  assert.equal(it['LCA:pre'].valor, 8000);
  assert.equal(r.rf.find((i) => i.tipo === 'DEB').qxp, 3000);
  const lftI = it[`TD:${SEL}`];
  assert.deepEqual([lftI.dt, lftI.qtd, lftI.preco, lftI.est, lftI.nome, lftI.orig], ['2025-03-10', 0.5, puC(SEL, '2025-03-10'), undefined, undefined, 'xp']);
  assert.equal(it[`TD:${PRE}`].nome, 'Tesouro Prefixado 2031');
  // Escolhendo a taxa no de IPCA +: entra pela curva, com o aplicado e a data da XP.
  const r2 = aplicarRf({ rf: [] }, p, { [ipcaL.k]: 'importar' }, {}, { fontes });
  const ip2 = r2.rf.find((i) => i.venc === '2030-05-02');
  assert.deepEqual([ip2.dt, ip2.ix, ip2.taxa, ip2.valor], ['2025-03-03', 'ipca+', 6, 5000]);
});

test('XP de novo: o mesmo arquivo não muda nada; o mais novo traz o resgate parcial, o valor novo e o que sumiu', async () => {
  const D1 = '2026-10-15';
  const x1 = await lerXp({ data: D1 });
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [x1]), {}, {}, { fontes });
  assert.equal(carteira.length, 10);
  const p1 = plano({ rf: carteira }, [x1]);
  for (const L of p1.linhas) assert.equal(L.acao, 'manter', L.nome);
  assert.deepEqual(aplicarRf({ rf: carteira }, p1, {}, {}, { fontes }).rf, carteira);

  // Um mês depois: metade do CDB resgatada, a debênture com 1/3 vendido e valendo mais, a LCI e a CPR fora, 0,2 LFT vendida.
  const x2 = await lerXp({ data: D, pos: [XP.cdb(D, 5000), XP.lft(D, 0.3)], infl: [XP.ipca(D), XP.igpm(), XP.deb(2000, 2200)], pre: [XP.lca(D)] });
  const p2 = plano({ rf: carteira }, [x2]);
  const L = Object.fromEntries(p2.linhas.map((y) => [y.fora ? `fora:${y.nome}` : y.produto, y]));
  const cdb = L['CDB BANCO FICTICIO S.A. - JAN/2028'];
  assert.equal(cdb.acao, 'ajustar');
  perto(cdb.movsNovos[0].valor, 5000 * vCurva('2025-01-02', 'cdi', 110, '2028-01-02', D), 0.01, 'resgate da metade, pela curva');
  const deb = L['DEB FICTICIA ENERGIA - MAR/2033'];
  assert.equal(deb.acao, 'atualizar');
  assert.deepEqual(deb.movsNovos, [{ dt: D, tipo: 'valor', valor: 3300 }, { dt: D, tipo: 'resgate', valor: 1100 }]);
  assert.equal(deb.qxpNovo, 2000);
  const lft = L['LFT - MAR/2029'];
  assert.deepEqual([lft.acao, lft.movsNovos[0].tipo, lft.movsNovos[0].qtd], ['ajustar', 'resgate', 0.2]);
  assert.deepEqual([L['fora:LCI BANCO FICTICIO'].acao, L['fora:LCI BANCO FICTICIO'].acoes], ['manter', ['manter', 'resgatar']]);
  assert.ok(L['fora:CPR FAZENDA FICTICIA - MAI/2027']);
  assert.match(L['fora:LCI BANCO FICTICIO'].motivo, /não aparece na posição da XP/);
  const r = aplicarRf({ rf: carteira }, p2, { [L['fora:LCI BANCO FICTICIO'].k]: 'resgatar' }, {}, { fontes });
  assert.deepEqual(r.erros, []);
  const it = Object.fromEntries(r.rf.map((i) => [i.venc, i]));
  perto(valorDoItemEm(it['2028-01-02'], D, fontes).valor, 5000 * vCurva('2025-01-02', 'cdi', 110, '2028-01-02', D), 0.01);
  perto(valorDoItemEm(it['2033-03-15'], D, fontes).valor, 2200, 1e-6);
  assert.equal(it['2033-03-15'].qxp, 2000);
  perto(valorDoItemEm(it['2029-03-01'], D, fontes).qtd, 0.3, 1e-9);
  perto(valorDoItemEm(it['2027-07-01'], D, fontes).qtd, 0, 1e-9);
});

// A posição da B3 com o mesmo CDB e a mesma LFT, custodiados na XP.
const posicaoNaXp = ({ cdb = 10000 * fatorCdb, selic = 0.5, extraRf = [] } = {}) => xlsx({
  'Tesouro Direto': [CAB_TD, td('Tesouro Selic 2029', 'BRSTNCLF1XX1', 'SELIC', '01/03/2029', selic, 6600, valorSelic(selic), XP_INST)],
  'Renda Fixa': [CAB_RF, rf('CDB - CDB0FICT0001', 'BANCO FICTICIO S.A.', 'CDB0FICT0001', 'DI', '02/01/2025', '02/01/2028', 10, +cdb.toFixed(2), XP_INST), ...extraRf],
});
const soCdbELft = (o = {}) => lerXp({ pos: [XP.cdb(D), XP.lft(D)], infl: [], pre: [], td: [], fundos: [], ...o });

test('XP e B3: a mesma aplicação conta uma vez só, primeiro a XP e depois a B3', async () => {
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [await soCdbELft()]), {}, {}, { fontes });
  assert.equal(carteira.length, 2);
  const b3 = await ler(`posicao-${D}.xlsx`, await posicaoNaXp());
  const p = plano({ rf: carteira }, [b3]);
  assert.equal(p.linhas.length, 2);
  for (const L of p.linhas) {
    assert.equal(L.acao, 'manter', L.nome);
    assert.match(L.motivo, /veio da posição da XP/);
  }
  assert.deepEqual(aplicarRf({ rf: carteira }, p, {}, {}, { fontes }).rf, carteira);
});

test('XP e B3: primeiro a B3, depois a XP troca a data suposta pela da XP e leva o código da B3', async () => {
  const b3 = await ler(`posicao-${D}.xlsx`, await posicaoNaXp());
  const pb = plano({ rf: [] }, [b3]);
  const cdbK = pb.linhas.find((L) => L.cod === 'CDB0FICT0001').k;
  const { rf: carteira } = aplicarRf({ rf: [] }, pb, {}, { [cdbK]: { taxa: '110' } }, { fontes });
  const p = plano({ rf: carteira }, [await soCdbELft()]);
  assert.equal(p.linhas.length, 2);
  for (const L of p.linhas) assert.equal(L.acao, 'substituir', L.nome);
  const r = aplicarRf({ rf: carteira }, p, {}, {}, { fontes });
  assert.deepEqual(r.resumo, { novas: 0, substituidas: 2, atualizadas: 0, resgatadas: 0 });
  const it = Object.fromEntries(r.rf.map((i) => [i.tipo, i]));
  assert.deepEqual([it.CDB.orig, it.CDB.dt, it.CDB.valor, it.CDB.cod, it.CDB.inst, it.CDB.qb3], ['xp', '2025-01-02', 10000, 'CDB0FICT0001', XP_INST, 10]);
  assert.deepEqual([it.TD.orig, it.TD.dt, it.TD.est, it.TD.cod, it.TD.qtd], ['xp', '2025-03-10', undefined, 'BRSTNCLF1XX1', 0.5]);
  // E a B3 de novo acha as duas pelo código.
  const p2 = plano({ rf: r.rf }, [b3]);
  assert.deepEqual(p2.linhas.map((L) => [L.acao, L.existente]), [['manter', it.TD.id], ['manter', it.CDB.id]]);
});

test('XP e B3 no mesmo envio: fica a linha da XP, com o código da B3; várias da XP podem somar uma da B3; valor que não fecha é aviso', async () => {
  const b3 = await ler(`posicao-${D}.xlsx`, await posicaoNaXp());
  const p = plano({ rf: [] }, [b3, await soCdbELft()]);
  assert.deepEqual(p.linhas.map((L) => L.fonte), ['xp', 'xp']);
  for (const L of p.linhas) assert.match(L.motivo, /a posição da B3 deste envio traz a mesma aplicação/);
  const { rf } = aplicarRf({ rf: [] }, p, {}, {}, { fontes });
  const it = Object.fromEntries(rf.map((i) => [i.tipo, i]));
  assert.deepEqual([it.CDB.cod, it.CDB.qb3, it.CDB.inst, it.CDB.orig], ['CDB0FICT0001', 10, XP_INST, 'xp']);
  assert.equal(it.TD.cod, 'BRSTNCLF1XX1');

  // Duas aplicações da XP no mesmo CDB, que a B3 mostra numa linha só (a soma).
  const outra = xpRf('CDB BANCO FICTICIO S.A. - JAN/2028', '2025-06-02', '2028-01-02', '110,00% CDI', 4000, 4000 * vCurva('2025-06-02', 'cdi', 110, '2028-01-02'));
  const duas = await lerXp({ pos: [XP.cdb(D), outra], infl: [], pre: [], td: [], fundos: [] });
  const soma = 10000 * fatorCdb + 4000 * vCurva('2025-06-02', 'cdi', 110, '2028-01-02');
  const pSoma = plano({ rf: [] }, [await ler(`posicao-${D}.xlsx`, await posicaoNaXp({ cdb: soma })), duas]);
  assert.deepEqual(pSoma.linhas.filter((L) => L.classe === 'RF').map((L) => L.fonte), ['xp', 'xp']);
  assert.match(pSoma.linhas.find((L) => L.dtAplicacao === '2025-06-02').motivo, /junta esta e mais 1 aplicação da XP/);

  // Mesmo tipo e vencimento, valor muito diferente: as duas ficam, e a da B3 sai marcada, sem importar.
  const pDuvida = plano({ rf: [] }, [await ler(`posicao-${D}.xlsx`, await posicaoNaXp({ cdb: 6000 * fatorCdb })), await soCdbELft()]);
  const daB3 = pDuvida.linhas.find((L) => L.fonte === 'b3' && L.classe === 'RF');
  assert.deepEqual([daB3.acao, daB3.alerta], ['pular', true]);
  assert.match(daB3.motivo, /a posição da XP deste envio traz aplicação do mesmo tipo e vencimento com outro valor/);
  assert.equal(pDuvida.linhas.find((L) => L.fonte === 'xp' && L.classe === 'RF').acao, 'importar');
});

test('XP de novo: dois CDBs do mesmo dia e vencimento em bancos diferentes não trocam de lugar (nem com o arquivo em outra ordem)', async () => {
  const cdbDe = (banco, aplicado) => xpRf(`CDB BANCO ${banco} S.A. - FEV/2028`, '2025-02-03', '2028-02-01', '110,00% CDI', aplicado, aplicado * vCurva('2025-02-03', 'cdi', 110, '2028-02-01'));
  const x = await lerXp({ pos: [cdbDe('ZETA', 5000), cdbDe('ALFA', 20000)], infl: [], pre: [], td: [], fundos: [] });
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [x]), {}, {}, { fontes });
  assert.deepEqual(carteira.map((i) => [i.emissor, i.valor]), [['BANCO ALFA', 20000], ['BANCO ZETA', 5000]]);
  const p = plano({ rf: carteira }, [x]);
  for (const L of p.linhas) assert.equal(L.acao, 'manter', L.nome);
  assert.deepEqual(p.linhas.map((L) => [L.emissor, carteira.find((i) => i.id === L.existente).emissor]), [['BANCO ALFA', 'BANCO ALFA'], ['BANCO ZETA', 'BANCO ZETA']]);
  // Sem o emissor (editado na carteira), o desempate é pelo valor.
  const editada = carteira.map((i) => ({ ...i, emissor: i.emissor === 'BANCO ZETA' ? 'Zeta (meu nome)' : i.emissor }));
  const p2 = plano({ rf: editada }, [x]);
  assert.deepEqual(p2.linhas.map((L) => [L.emissor, L.acao, editada.find((i) => i.id === L.existente).valor]), [['BANCO ALFA', 'manter', 20000], ['BANCO ZETA', 'manter', 5000]]);
});

test('XP: a subseção do Tesouro dentro da Renda Fixa vale só para as linhas dela', async () => {
  const L = [['XP', '', '', '', '', `Conta: 000000 | ${dBr(D)}, 10:00`], ['Este é o seu patrimônio', 'Total investido', 'Saldo Disponível', 'Saldo projetado'], [1, 1, 0, 0],
    ['80,0%|Renda Fixa', '', '', '', '', '', 'R$ 1,00'],
    ['10,00%|Tesouro Direto', 'Aplicação', 'Vencimento', 'Quantidade', 'Valor aplicado', 'Posição'], XP.pre(D),
    ['70,00%|Pós-Fixada', ...CAB_XP], XP.cdb(D)];
  const x = await ler('PosicaoConsolidada.xlsx', await xlsx({ 'Carteira Distribuída': L }));
  assert.deepEqual(x.rf.map((r) => [r.classe, r.produto.slice(0, 18)]), [['TD', 'Tesouro Prefixado '], ['RF', 'CDB BANCO FICTICIO']]);
});

test('XP, fundos: entram pelo valor de hoje com as cotas; depois, cota nova remarca e cota a mais ou a menos é aplicação ou resgate', async () => {
  const D1 = '2026-10-15';
  const so = (fundos, data, o = {}) => lerXp({ data, pos: [], infl: [], pre: [], td: [], fundos, ...o });
  const x1 = await so([xpFundo('Fundo Alfa FIC FIM', '2026-10-14', 1.5, 1000), xpFundo('Fundo Beta RF Simples', '2026-10-14', 10, 200), xpFundo('Fundo Gama Ações FIA', '2026-10-14', 2, 500, 300)], D1);
  const p1 = plano({ rf: [] }, [x1]);
  const L1 = Object.fromEntries(p1.linhas.map((y) => [y.produto, y]));
  assert.deepEqual([L1['Fundo Alfa FIC FIM'].tipo, L1['Fundo Alfa FIC FIM'].acao, L1['Fundo Alfa FIC FIM'].cotas, L1['Fundo Alfa FIC FIM'].dataCota], ['FUNDO', 'importar', 1000, '2026-10-14']);
  assert.match(L1['Fundo Alfa FIC FIM'].motivo, /fundo: entra pelo valor de hoje da XP \(cota de 14\/10\/2026\)/);
  assert.match(L1['Fundo Gama Ações FIA'].motivo, /em cotização na XP/);
  const { rf: carteira, erros } = aplicarRf({ rf: [] }, p1, {}, {}, { fontes });
  assert.deepEqual(erros, []);
  const a = carteira.find((i) => i.nome === 'Fundo Alfa FIC FIM');
  assert.deepEqual([a.tipo, a.dt, a.valor, a.qxp, a.orig, a.inst, a.ix, a.venc], ['FUNDO', D1, 1500, 1000, 'xp', 'XP Investimentos', undefined, undefined]);
  assert.equal(pelaCota(a), true);
  // O mesmo arquivo de novo: nada.
  const p2 = plano({ rf: carteira }, [x1]);
  for (const L of p2.linhas) assert.equal(L.acao, 'manter', L.nome);
  // Um mês depois: Alfa com cota 1,60 e 200 cotas a mais, Beta com cota 10,20 e 50 a menos, Gama fora.
  const x3 = await so([xpFundo('Fundo Beta RF Simples', '2026-11-13', 10.2, 150), xpFundo('Fundo Alfa FIC FIM', '2026-11-13', 1.6, 1200)], D);
  const p3 = plano({ rf: carteira }, [x3]);
  const L3 = Object.fromEntries(p3.linhas.map((y) => [y.fora ? `fora:${y.nome}` : y.produto, y]));
  assert.deepEqual(L3['Fundo Alfa FIC FIM'].movsNovos, [{ dt: D, tipo: 'valor', valor: 1600 }, { dt: D, tipo: 'aporte', valor: 320 }]);
  assert.match(L3['Fundo Alfa FIC FIM'].motivo, /as cotas foram de 1000 para 1200/);
  assert.deepEqual(L3['Fundo Beta RF Simples'].movsNovos, [{ dt: D, tipo: 'valor', valor: 2040 }, { dt: D, tipo: 'resgate', valor: 510 }]);
  assert.deepEqual([L3['fora:Fundo Gama Ações FIA'].acao, L3['fora:Fundo Gama Ações FIA'].acoes], ['manter', ['manter', 'resgatar']]);
  const r = aplicarRf({ rf: carteira }, p3, { [L3['fora:Fundo Gama Ações FIA'].k]: 'resgatar' }, {}, { fontes });
  const v = (nome) => valorDoItemEm(r.rf.find((i) => i.nome === nome), D, fontes);
  perto(v('Fundo Alfa FIC FIM').valor, 1920, 1e-6, 'cotas novas a cota nova');
  perto(v('Fundo Beta RF Simples').valor, 1530, 1e-6);
  perto(v('Fundo Gama Ações FIA').qtd, 0, 1e-9);
  assert.deepEqual(r.rf.filter((i) => i.qxp).map((i) => [i.nome, i.qxp]), [['Fundo Alfa FIC FIM', 1200], ['Fundo Beta RF Simples', 150], ['Fundo Gama Ações FIA', 500]]);
  // A valorização não vira aplicação: rendimento de 6,7% no Alfa (1,50 para 1,60), sem perda nem ganho no Beta além da cota.
  const m = motorDaAplicacao(r.rf.find((i) => i.nome === 'Fundo Alfa FIC FIM'), { ate: D });
  perto(valorEm(m.serie, D) / valorEm(m.serie, D1), 1.6 / 1.5, 1e-12);
});

test('XP, fundos: o lançado à mão com nome parecido fica o da pessoa; sem a coluna de cotas, só o valor anda', async () => {
  const aMao = { id: 'rf1', tipo: 'FUNDO', dt: '2026-01-05', valor: 1000, nome: 'Alfa' };
  const x = await lerXp({ pos: [], infl: [], pre: [], td: [], fundos: [xpFundo('Fundo Alfa FIC FIM', D, 1.5, 1000), xpFundo('Fundo Ômega Multimercado', D, 3, 10)] });
  const p = plano({ rf: [aMao] }, [x]);
  const L = Object.fromEntries(p.linhas.map((y) => [y.produto, y]));
  assert.deepEqual([L['Fundo Alfa FIC FIM'].acao, L['Fundo Alfa FIC FIM'].existente], ['manter', 'rf1']);
  assert.match(L['Fundo Alfa FIC FIM'].motivo, /parece ser o fundo lançado à mão/);
  assert.equal(L['Fundo Ômega Multimercado'].acao, 'importar'); // "Fundo" e "Multimercado" sozinhos não fazem dois fundos parecidos

  const semCotas = ['Data cota', 'Valor cota', 'Em cotização', 'Posição', 'Valor líquido'];
  const linhaSem = (dt, cota) => [`Fundo Delta FIC FIM`, dBr(dt), reais(cota), 'R$ 0,00', reais(cota * 100), reais(cota * 99)];
  const x1 = await lerXp({ data: '2026-10-15', pos: [], infl: [], pre: [], td: [], fundos: [linhaSem('2026-10-14', 2)], cabFundo: semCotas });
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [x1]), {}, {}, { fontes });
  assert.deepEqual([carteira[0].valor, carteira[0].qxp], [200, undefined]);
  const x2 = await lerXp({ pos: [], infl: [], pre: [], td: [], fundos: [linhaSem('2026-11-13', 2.5)], cabFundo: semCotas });
  assert.deepEqual(plano({ rf: carteira }, [x2]).linhas[0].movsNovos, [{ dt: D, tipo: 'valor', valor: 250 }]);
});

test('XP, fundos: nome mudado no ✎ ainda é achado (nome parecido ou mesmas cotas); sem achar, o fundo novo vem com aviso', async () => {
  const so = (fundos, data = D) => lerXp({ data, pos: [], infl: [], pre: [], td: [], fundos });
  const D1 = '2026-10-15';
  const x = await so([xpFundo('Fundo Fictício Caixa CIC de Classes RF Simples RL', D1, 162.29, 115.73), xpFundo('Fundo Fictício Macro FIC FIM', D1, 1.13, 5012.64)], D1);
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [x]), {}, {}, { fontes });
  // Um nome encurtado pela pessoa (parecido) e outro trocado de vez (acha pelas cotas).
  const renomeada = carteira.map((i) => ({ ...i, nome: /Caixa/.test(i.nome) ? 'Caixa' : 'Meu multimercado' }));
  const p = plano({ rf: renomeada }, [x]);
  assert.deepEqual(p.linhas.map((L) => [L.acao, !!L.fora]), [['manter', false], ['manter', false]]);
  // Nome trocado e cotas diferentes: não dá para saber; entra com aviso, e o antigo aparece como fora da posição.
  const outra = await so([xpFundo('Fundo Fictício Caixa CIC de Classes RF Simples RL', D, 162.29, 115.73), xpFundo('Fundo Fictício Macro FIC FIM', D, 1.13, 6000)]);
  const p2 = plano({ rf: renomeada }, [outra]);
  const novo = p2.linhas.find((L) => L.produto === 'Fundo Fictício Macro FIC FIM');
  assert.deepEqual([novo.acao, novo.alerta], ['importar', true]);
  assert.match(novo.motivo, /fundo da XP que não aparece neste arquivo \(Meu multimercado\): se for o mesmo com outro nome/);
  assert.ok(p2.linhas.find((L) => L.fora && L.nome === 'Meu multimercado'));
});

test('XP, fundos: cotas a menos com o come-cotas no meio são imposto, não resgate (fundo de ações e queda grande, resgate)', async () => {
  assert.equal(comeCotasEntre('2026-05-15', '2026-06-15'), '2026-05-29');
  assert.equal(comeCotasEntre('2026-10-15', '2026-12-10'), '2026-11-30');
  assert.equal(comeCotasEntre('2026-06-01', '2026-11-27'), null);
  const D1 = '2026-05-15'; const D2 = '2026-06-15';
  const so = (fundos, data) => lerXp({ data, pos: [], infl: [], pre: [], td: [], fundos });
  const x1 = await so([xpFundo('Fundo Alfa FIC FIM', D1, 1.5, 1000), xpFundo('Fundo Beta Ações FIA', D1, 2, 1000), xpFundo('Fundo Gama RF Simples', D1, 10, 100)], D1);
  const { rf: carteira } = aplicarRf({ rf: [] }, plano({ rf: [] }, [x1]), {}, {}, { fontes });
  const x2 = await so([xpFundo('Fundo Alfa FIC FIM', D2, 1.52, 990), xpFundo('Fundo Beta Ações FIA', D2, 2.02, 990), xpFundo('Fundo Gama RF Simples', D2, 10.1, 90)], D2);
  const p = plano({ rf: carteira }, [x2]);
  const L = Object.fromEntries(p.linhas.map((y) => [y.produto, y]));
  const alfa = L['Fundo Alfa FIC FIM'];
  assert.deepEqual([alfa.acao, alfa.comeCotas, alfa.movsNovos], ['atualizar', '2026-05-29', [{ dt: D2, tipo: 'valor', valor: 1504.8 }]]);
  assert.deepEqual(alfa.movsPorAcao.ajustar, [{ dt: D2, tipo: 'valor', valor: 1520 }, { dt: D2, tipo: 'resgate', valor: 15.2 }]);
  assert.match(alfa.motivo, /come-cotas de 29\/05\/2026 no meio: é o imposto/);
  assert.equal(L['Fundo Beta Ações FIA'].movsNovos[1].tipo, 'resgate', 'fundo de ações não tem come-cotas');
  assert.match(L['Fundo Gama RF Simples'].motivo, /resgate de .*o come-cotas de 29\/05\/2026 entra junto/);
  // Padrão: o imposto reduz o rendimento (a cota da carteira cai junto), sem dinheiro devolvido.
  const r = aplicarRf({ rf: carteira }, p, {}, {}, { fontes });
  const a = r.rf.find((i) => i.nome === 'Fundo Alfa FIC FIM');
  assert.deepEqual([a.mov, a.qxp], [[{ dt: D2, tipo: 'valor', valor: 1504.8 }], 990]);
  perto(valorDoItemEm(a, D2, fontes).valor, 1504.8, 1e-6);
  // Escolhendo "lançar como resgate".
  const r2 = aplicarRf({ rf: carteira }, p, { [alfa.k]: 'ajustar' }, {}, { fontes });
  assert.equal(r2.rf.find((i) => i.nome === 'Fundo Alfa FIC FIM').mov.length, 2);
});
