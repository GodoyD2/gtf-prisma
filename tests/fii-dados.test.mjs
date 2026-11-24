// FIIs do site: as contas do gerador (scripts/fii-dados.mjs) e as da página (research/fii.js, que entra só pelo efeito e
// deixa tudo em globalThis.PrismaFii). Dado fictício e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lerCsvCvm, mesDe, fimDoMes, ultimaVersao, classificar, segmentoDe, vacanciaFisica, normalizarReceitas, nomeCurto,
  rendimentosDe, percentis, escolherPeloPreco, ateData, serieDoArquivo, recebidosEntre,
} from '../scripts/fii-dados.mjs';
import '../research/fii.js';

const F = globalThis.PrismaFii;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);

test('CSV da CVM: nomes de antes e de depois da Resolução 175 viram um só; a maior versão do mês vale', () => {
  const novo = lerCsvCvm('CNPJ_Fundo_Classe;Data_Referencia;Versao;Valor_Patrimonial_Cotas\n11.728.688/0001-47;2026-10-01;1;165.02\n11.728.688/0001-47;2026-10-01;2;165.10\n');
  const velho = lerCsvCvm('CNPJ_Fundo;Data_Referencia;Versao;Valor_Patrimonial_Cotas\n11.728.688/0001-47;2019-03-01;1;1138.6');
  assert.equal(novo[0].CNPJ_Fundo, '11.728.688/0001-47'); assert.equal(velho[0].CNPJ_Fundo, '11.728.688/0001-47');
  const u = ultimaVersao(novo);
  assert.equal(u.length, 1); assert.equal(u[0].Versao, '2'); assert.equal(u[0].Valor_Patrimonial_Cotas, '165.10');
  assert.equal(mesDe('2026-10-01'), '2026-10'); assert.equal(fimDoMes('2026-02'), '2026-02-28'); assert.equal(fimDoMes('2024-02'), '2024-02-29');
});

test('tipo pela composição do ativo: tijolo, papel, fundo de fundos, híbrido e desenvolvimento', () => {
  // Os números do informe de out/2026 (em milhões), arredondados.
  const hglg = classificar({ Total_Investido: '8374.3', Direitos_Bens_Imoveis: '6870', Imoveis_Renda_Acabados: '6870', Acoes_Sociedades_Atividades_FII: '1372.5', FII: '122.4', CRI_CRA: '9.3', Total_Necessidades_Liquidez: '326.6' });
  assert.equal(hglg.tipo, 'tijolo'); perto(hglg.mix.imoveis, 0.9843, 1e-4); perto(hglg.mix.caixa, 0.0375, 1e-4);
  assert.equal(classificar({ Total_Investido: '11181.5', CRI_CRA: '9486.4', FII: '1695.1' }).tipo, 'papel');
  assert.equal(classificar({ Total_Investido: '1564.7', FII: '1564.7' }).tipo, 'fof');
  assert.equal(classificar({ Total_Investido: '100', CRI: '45', FII: '30', Direitos_Bens_Imoveis: '25' }).tipo, 'hibrido');
  assert.equal(classificar({ Total_Investido: '100', Direitos_Bens_Imoveis: '90', Terrenos: '50', Imoveis_Renda_Acabados: '40' }).tipo, 'desenv');
  assert.equal(classificar({ Total_Investido: '0' }), null);
  assert.equal(classificar(null), null);
});

test('segmento: o tipo, a tabela à mão, o declarado específico, os imóveis pelo nome ou Multissegmento', () => {
  assert.deepEqual(segmentoDe('papel', 'Logística'), { seg: 'Recebíveis', fonte: 'tipo' }, 'o MXRF11 declara Logística');
  assert.deepEqual(segmentoDe('tijolo', 'Multicategoria', [], 'HGLG11'), { seg: 'Logística', fonte: 'mao' });
  assert.deepEqual(segmentoDe('tijolo', 'Shoppings', []), { seg: 'Shoppings', fonte: 'cvm' });
  assert.deepEqual(segmentoDe('tijolo', 'Escritórios', []), { seg: 'Lajes corporativas', fonte: 'cvm' });
  const galpoes = [{ n: 'Galpão Logístico Contagem', area: 50000 }, { n: 'CD Cajamar log', area: 30000 }, { n: 'Loja Centro', area: 5000 }];
  assert.deepEqual(segmentoDe('tijolo', 'Outros', galpoes), { seg: 'Logística', fonte: 'imoveis' });
  assert.deepEqual(segmentoDe('tijolo', 'Outros', [{ n: 'Ribeirão Preto', area: 1 }]), { seg: 'Multissegmento', fonte: null });
});

test('vacância física pela área, só dos imóveis para renda prontos; receita em percentual ou em fração', () => {
  const im = [
    { classe: 'Imóveis para renda acabados', area: 1000, vac: 0.1 },
    { classe: 'Imóveis para renda acabados', area: 3000, vac: 0 },
    { classe: 'Imóveis para renda em construção', area: 9000, vac: 1 },
  ];
  perto(vacanciaFisica(im), 0.025);
  assert.equal(vacanciaFisica([{ classe: 'Imóveis para venda acabados', area: 10, vac: 1 }]), null);
  assert.deepEqual(normalizarReceitas([{ rec: 60 }, { rec: 40 }]).map((x) => x.rec), [0.6, 0.4], 'percentual vira fração');
  assert.deepEqual(normalizarReceitas([{ rec: 0.6 }, { rec: 0.4 }]).map((x) => x.rec), [0.6, 0.4]);
  assert.deepEqual(normalizarReceitas([{ rec: 0 }, { rec: 0 }]).map((x) => x.rec), [null, null], 'zero em todos é não informado');
});

test('nome curto do informe', () => {
  assert.equal(nomeCurto('PÁTRIA LOG - FUNDO DE INVESTIMENTO IMOBILIÁRIO - RESPONSABILIDADE LIMITADA'), 'Pátria Log');
  assert.equal(nomeCurto('MAXI RENDA FUNDO DE INVESTIMENTO IMOBILIARIO - FII RL'), 'Maxi Renda');
  assert.equal(nomeCurto('XP MALLS FII RESP LTDA'), 'XP Malls');
  assert.equal(nomeCurto('AZ QUEST PANORAMA LOGISTICA FII RESP LIM'), 'AZ Quest Panorama Logistica');
  assert.equal(nomeCurto('F.I.I. INDUSTRIAL DO BRASIL RESPONSABILIDADE LIMITADA'), 'Industrial do Brasil');
  assert.equal(nomeCurto('V2 PRIME PROPERTIES. FII'), 'V2 Prime Properties');
  assert.equal(nomeCurto('RIO BRAVO CRÉDITO IMOB HIGH YIELD FUNDO DE INV. IMOB. - FII'), 'Rio Bravo Crédito Imob High Yield');
});

test('rendimentos: 12 meses, último, regularidade, tendência; restituição fora do yield', () => {
  const pv = [];
  for (let m = 1; m <= 12; m++) pv.push([`2025-${String(m).padStart(2, '0')}-28`, 1.0, `2025-${String(m).padStart(2, '0')}-15`, 'rendimento']);
  for (let m = 1; m <= 10; m++) pv.push([`2026-${String(m).padStart(2, '0')}-28`, 1.1, null, 'rendimento']);
  pv.push(['2026-06-10', 5, '2026-06-20', 'restituicao']);
  const r = rendimentosDe(pv, '2026-11-20');
  assert.equal(r.n12, 12, 'data com de 21/11/2025 a 20/11/2026: nov/25 a out/26'); perto(r.soma12, 2 * 1.0 + 10 * 1.1, 1e-9);
  assert.equal(r.ult.com, '2026-10-28'); assert.equal(r.ult.v, 1.1);
  assert.equal(r.meses24, 22);
  assert.ok(r.var12 > 0, 'os 12 meses somam mais que os 12 anteriores');
  assert.ok(r.lista.some((x) => x[3] === 'restituicao'), 'a restituição fica na lista');
  assert.deepEqual(rendimentosDe([], '2026-11-20').ult, null);
});

test('ISIN repetido na CVM: fica o fundo com o valor patrimonial perto do preço', () => {
  const mensal = new Map([
    ['A', new Map([['2026-10', { Valor_Patrimonial_Cotas: '96.7', Total_Numero_Cotistas: '354483' }]])],
    ['B', new Map([['2026-10', { Valor_Patrimonial_Cotas: '0.7463', Total_Numero_Cotistas: '1' }]])],
  ]);
  assert.equal(escolherPeloPreco(['B', 'A'], mensal, 52.85), 'A', 'o TRXF11 e o fundo que repetiu o ISIN');
  assert.equal(escolherPeloPreco(['B'], mensal, 52.85), null, 'razão fora de 0,05 a 5');
});

test('percentis dentro do grupo e série do arquivo de preço', () => {
  const g = [{ v: 1 }, { v: 2 }, { v: 3 }, { v: 4 }, { v: null }];
  const p = percentis(g, (x) => x.v);
  assert.equal(p.get(g[0]), 0.125); assert.equal(p.get(g[3]), 0.875); assert.equal(p.has(g[4]), false);
  const s = serieDoArquivo({ i: 1, c: [10, null, 11] }, ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']);
  assert.deepEqual(s, { d: ['2026-11-18', '2026-11-20'], c: [10, 11] });
  assert.deepEqual(ateData(s, '2026-11-19'), { d: '2026-11-18', v: 10, k: 0 });
});

test('retorno com rendimentos de uma janela: só o que foi pago dentro dela, igual no gerador e na página', () => {
  const d = ['2026-08-31', '2026-09-30', '2026-10-01', '2026-10-30', '2026-11-03'];
  const c = [100, 100, 50, 50, 50];
  // Data com em 30/09 e em 30/10 (a cota do dia ainda vale com o rendimento) e uma restituição com data com em 03/11.
  const pv = [['2026-09-30', 1, null, 'rendimento'], ['2026-10-30', 1, null, 'rendimento'], ['2026-11-03', 4, null, 'restituicao']];
  const acc = F.rendimentosAcumulados(d, pv);
  assert.deepEqual(acc, [0, 0, 1, 1, 2], 'o pagamento entra no pregão seguinte ao da data com');
  // Quem comprou em 01/10, a 50, e olha em 03/11: recebeu só o de 30/10.
  perto(F.retornoTotal(c, acc, 2, 4), (50 + 1) / 50 - 1);
  perto(F.retornoTotal(c, acc, 0, 4), (50 + 2) / 100 - 1);
  perto(F.retornoTotal(c, acc, 2, 4), (c[4] + recebidosEntre(pv, d[2], d[4])) / c[2] - 1, 1e-12);
  perto(F.retornoTotal(c, acc, 1, 3), (c[3] + recebidosEntre(pv, d[1], d[3])) / c[1] - 1, 1e-12);
  assert.equal(recebidosEntre(pv, '2026-09-30', '2026-11-03'), 2, 'a data com do começo entra, a do fim não');
  assert.equal(recebidosEntre(pv, '2026-09-30', '2026-11-04'), 6, 'a restituição é dinheiro devolvido e entra');
  assert.equal(F.retornoTotal([null, 10], [0, 0], 0, 1), null);
});

test('página: busca, rendimento por mês e na data com', () => {
  const fiis = [{ t: 'HGLG11', n: 'Pátria Log', seg: 'Logística', giro: 16e6 }, { t: 'KNCR11', n: 'Kinea Rendimentos Imobiliários', seg: 'Recebíveis', giro: 28e6 }, { t: 'KNRI11', n: 'Kinea Renda Imobiliária', seg: 'Multissegmento', giro: 6e6 }];
  assert.deepEqual(F.achar('hglg11', 6, fiis).map((x) => [x.t, x.exata]), [['HGLG11', true]]);
  assert.deepEqual(F.achar('kinea', 6, fiis).map((x) => x.t), ['KNCR11', 'KNRI11'], 'no empate, o mais negociado primeiro');
  assert.equal(F.achar('fii', 6, fiis).length, 3);
  const pm = F.porMes([['2026-09-30', 1.17, null, 'rendimento'], ['2026-10-30', 1.17, null, 'rendimento'], ['2026-10-15', 3, null, 'restituicao']], '2026-11-20', 4);
  assert.deepEqual(pm.meses, ['2026-08', '2026-09', '2026-10'], 'novembro ainda sem pagamento sai');
  assert.deepEqual(pm.valores, [0, 1.17, 1.17]);
  const corte = F.porMes([['2026-09-30', 1.17, null, 'rendimento'], ['2026-10-30', 1.17, null, 'rendimento']], '2026-11-20', 4, '2026-09');
  assert.deepEqual(corte.meses, ['2026-09', '2026-10'], 'antes do começo do histórico o mês é sem dado, não zero');
  assert.equal(F.primeiroMesCheio('2023-11-03'), '2023-12', 'o histórico do site começa em 03/11/2023: novembro está pela metade');
  assert.equal(F.primeiroMesCheio('2023-11-01'), '2023-11');
  assert.equal(F.primeiroMesCheio('2023-12-15'), '2024-01');
  assert.equal(F.mesesEntre('2023-12', '2026-11'), 36);
  perto(F.yieldNaData('2026-10-30', 1.17, ['2026-10-29', '2026-10-30'], [140, 150]), 1.17 / 150);
  assert.equal(F.yieldNaData('2026-01-01', 1, ['2026-10-29'], [140]), null);
  assert.equal(F.mediana([3, 1, null, 2]), 2); perto(F.quantil([0, 10], 0.25), 2.5);
});
