// Runs de renda fixa (api/_rf-runs.js) e a prateleira da tela #/bw-rf (api/_rf-prateleira.js).
// Tudo FICTÍCIO, no formato dos arquivos que o Corleta guarda (Safra, Ágora, BTG): o run é material de uso interno dos
// distribuidores e não entra no repositório, nem como teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normIdx, prazoDias, dataDaCelula, lerSafraCreditoPrivado, lerSafraTerceiros, lerSafraProprio, lerAgoraBancarios, lerAgoraCreditoPrivado, lerBtgSemanal, tipoDoArquivo } from '../api/_rf-runs.js';
import { montarPrateleira, aliquotaIr, equivalenteTributado } from '../api/_rf-prateleira.js';
import { tiersSemFalsos, nomeDoBanco } from '../api/_rf-nomes.js';
import { tierDoEmissor } from '../api/_bwp-cartoes.js';

test('prateleira: "Banco Caixa Geral" não herda o nível da Caixa Econômica, e o código da Cetip vira nome', () => {
  const tiers = [[1, ['caixa', 'itau']], [2, ['abc brasil', 'daycoval']]];
  const nivel = (n) => tierDoEmissor(nomeDoBanco(n), null, tiersSemFalsos(nomeDoBanco(n), tiers));
  assert.equal(nivel('Banco Caixa Geral Brasil'), 'sem dados');
  assert.equal(nivel('Caixa Econômica Federal'), 1);
  assert.equal(nivel('ABCBRASILBM'), 2);
  assert.equal(nivel('DAYCOVALBM'), 2);
  assert.equal(nomeDoBanco('OURINVEST'), 'Banco Ouribank');
});

const PDF = `Run | Crédito Privado
Safra Wealth Services — Secondary Market
DATA DE REFERÊNCIA 19/11/2026
◆ IPCA Isento 3 ativos
FINALIDADE TICKER NOME SETOR ESTOQUE TAXA VCTO DUR. JUROS | AMORTIZAÇÕES
Performance XPTO11 DEB Empresa Ficticia 2034 Energia - Geracao 500K +8,50% 15.jun.2034 5,10 J: Sem Dez-24 | A: Anual Jun-32
Radar 99X9999999 CRI Incorporadora Teste 2030 Imobiliario - Residencial 1,2M +12,00% 16.set.2030 2,80 J: Sem Mar-25 | A: Vcto Set-30
FINALIDADE TICKER NOME SETOR ESTOQUE TAXA VCTO DUR. JUROS | AMORTIZAÇÕES
Consistência CRA0000000Z CRA Cooperativa Exemplo 2032 Agro - Outros 300K +9,00% 15.out.2032 3,90
◆ PRE Isento 1 ativos
N/D ABCD13 DEB Petroleira Ficticia 2031 Oleo e Gas 200K 8,50% 15.mai.2031 2,82 J: Sem Nov-24 | A: Anual Mai-29
◆ Tributados 1 ativos
FINALIDADE TICKER NOME SETOR ÍNDICE ESTOQUE TAXA VCTO DUR. JUROS | AMORTIZAÇÕES
Performance LOCA11 DEB Locadora Exemplo 2029 Transporte - Locacao de Veiculos IPCA 545K +9,05% 15.abr.2029 2,21 J: Sem Out-22 | A: Vcto Abr-29
◆ Curto Prazo 2 ativos
Performance MRFX11 DEB Frigorifico Exemplo 2027 Consumo - Proteina Animal DI+ 242K +0,95% 11.nov.2027 0,93 J: Sem Mai-23 | A: Vcto Nov-27
Consistência 23H0000001 CRI Farmacia Exemplo 2027 Saude - Farmacia DI+ 257K +-0,05% 15.set.2027 0,78 J: Sem Mar-24 | A: Vcto Set-27
◆ CFF Cetipado 1 ativos
TICKER NOME FUNDO ESTOQUE
6081225UN1 CFF CETIPADO Fundo Exemplo 2040 Renda Estruturada 1,2M`;

test('indexador, prazo escrito e data de célula do Excel', () => {
  assert.equal(normIdx('CDI'), '%CDI');
  assert.equal(normIdx('DI+'), 'CDI+');
  assert.equal(normIdx('IPCA'), 'IPCA+');
  assert.equal(normIdx('PRÉ'), 'Pré');
  assert.equal(prazoDias('2 anos'), 730);
  assert.equal(prazoDias('18 meses'), 540);
  assert.equal(prazoDias('Liquidez diária'), 1);
  // Meio para o par, como o round() do Python do Corleta (a planilha dele é o gabarito): 912,5 -> 912, 547,5 -> 548.
  assert.equal(prazoDias('2,5 anos'), 912);
  assert.equal(prazoDias('1,5 anos'), 548);
  assert.equal(prazoDias('4,5 anos'), 1642);
  assert.equal(dataDaCelula('45658'), '2025-01-01', 'série do Excel');
  assert.equal(dataDaCelula('15/09/2039'), '2039-09-15');
  assert.deepEqual(tipoDoArquivo('safra_2026-11-19_credito_privado.pdf'), { fonte: 'safra', data: '2026-11-19', tipo: 'credito_privado.pdf' });
  assert.equal(tipoDoArquivo('outro.pdf'), null);
});

test('PDF de crédito privado da Safra: seção dá o índice e a isenção, e a contagem de cada seção confere a leitura', () => {
  const { linhas, avisos, secoes } = lerSafraCreditoPrivado(PDF, '2026-11-19', 'safra_2026-11-19_credito_privado.pdf');
  assert.deepEqual(avisos, []);
  assert.equal(linhas.length, 7, 'CFF fica de fora, como no parser do Corleta');
  assert.equal(secoes.find((s) => s.nome === 'IPCA Isento').lidos, 3, 'o cabeçalho repetido na quebra de página não conta');
  const p = Object.fromEntries(linhas.map((l) => [l.codigo, l]));
  assert.equal(p.XPTO11.indexador, 'IPCA+');
  assert.equal(p.XPTO11.taxa, 8.5);
  assert.equal(p.XPTO11.vencimento, '2034-06-15');
  assert.equal(p.XPTO11.duration, 5.1);
  assert.equal(p.XPTO11.emissor, 'Empresa Ficticia');
  assert.equal(p.XPTO11.setor, 'Energia - Geracao');
  assert.equal(p.XPTO11.isento_ir, 'Sim');
  assert.equal(p.CRA0000000Z.fluxo, null);
  assert.equal(p.LOCA11.indexador, 'IPCA+', 'em Tributados o índice vem na linha');
  assert.equal(p.LOCA11.setor, 'Transporte - Locacao de Veiculos');
  assert.equal(p.LOCA11.isento_ir, 'Não');
  assert.equal(p.MRFX11.indexador, 'CDI+');
  assert.equal(p.MRFX11.isento_ir, 'n/d', 'debênture fora de seção isenta: não se sabe');
  assert.equal(p['23H0000001'].taxa, -0.05, '"+-0,05%" é CDI menos 0,05');
  assert.equal(p['23H0000001'].isento_ir, 'Sim');
  assert.equal(p.ABCD13.indexador, 'Pré');
});

test('PDF: seção que não fecha a conta vira aviso, não some em silêncio', () => {
  const { avisos } = lerSafraCreditoPrivado(PDF.replace('IPCA Isento 3 ativos', 'IPCA Isento 4 ativos'), '2026-11-19', 'x.pdf');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /IPCA Isento.*4 ativos.*lidos 3/);
});

test('planilhas da Safra e da Ágora: cabeçalho achado pela primeira coluna, nomes com quebra de linha normalizados', () => {
  const terceiros = lerSafraTerceiros([{ nome: 'Primários', linhas: [['Primários do dia'], ['Mercadoria', 'Emissor', 'Indexador', 'Taxa a.a', 'Rating', 'Vencimento', 'DC', 'Disponível (R$)'], ['CDB', 'BANCOTESTEBM', 'CDI', '107.5', 'AA-', '45658', '410', '20000000'], ['LCA', 'OUTROBM', 'PRE', '13.2', 'A', '2027-11-23', '365', '5000'], ['Total', '', '', '', '', '', '', '']] }], '2026-11-19', 'a.xlsx');
  assert.equal(terceiros.length, 2);
  assert.equal(terceiros[0].indexador, '%CDI');
  assert.equal(terceiros[0].taxa, 107.5);
  assert.equal(terceiros[0].vencimento, '2025-01-01');
  assert.equal(terceiros[1].isento_ir, 'Sim');
  assert.equal(terceiros[0].estoque, 20000000);
  const proprio = lerSafraProprio([{ nome: 'Prateleira', linhas: [['Produto', 'Indexador', 'Taxa', 'Vencimento', 'DC', 'Carência'], ['LF', 'CDI+', '1.15', '2028-11-23', '730', '2 anos']] }], '2026-11-19', 'b.xlsx');
  assert.equal(proprio[0].aplicacao_minima, 50000);
  assert.equal(proprio[0].emissor, 'SAFRA');
  const ag = lerAgoraBancarios([{ nome: 'Resumo', linhas: [['x']] }, { nome: 'Todos', linhas: [['Emissor', 'Ativo', 'Indexador', 'Taxa', 'Taxa Eq. CDB', 'Classe', 'Rating', 'Prazo', 'Investimento Mínimo', 'Cupom', 'FGC'], ['Banco Exemplo', 'LCA', 'CDI', '0.92', '1.1082', 'Isento', 'AA', '2 anos', '1000', 'No vencimento', 'Sim'], ['Banco Erro', 'LCA', 'CDI', '-1.08', '', 'Isento', 'A', '1 ano', '1000', '', 'Sim']] }], '2026-11-19', 'c.xlsx');
  assert.equal(ag.linhas.length, 1);
  assert.equal(ag.linhas[0].taxa, 92);
  assert.equal(ag.linhas[0].taxa_eq_cdb, 110.82);
  assert.equal(ag.linhas[0].prazo_dias, 730);
  assert.equal(ag.avisos.length, 1, 'taxa negativa da origem é descartada com aviso');
  const cp = lerAgoraCreditoPrivado([{ nome: 'Ranking_Gestoras', linhas: [['Ativo', 'Cód. Cetip', 'Setor', 'Indexador', 'Taxa de  Prateleira', 'Taxa  Eq. CDB', 'IR', 'Rating', 'Vencimento', 'Duration', 'Apl. Mínima', 'Estoque de Abertura', 'Público', 'Fluxo de Juros', 'Amortização'], ['DEB Empresa Exemplo - jun/2034', 'XPTO11', 'Energia', 'IPCA', '0.0812', '0.0955', 'Isento', 'AA+', '2034-06-15', '5.2', '1000', '2.000.000', 'Geral', 'Semestral', 'Anual']] }], '2026-11-19', 'd.xlsx');
  assert.equal(cp[0].taxa, 8.12);
  assert.equal(cp[0].codigo, 'XPTO11');
  assert.equal(cp[0].emissor, 'Empresa Exemplo');
  assert.equal(cp[0].isento_ir, 'Sim');
});

test('BTG: a taxa é a máxima, a sugerida e o ROA vão à parte', () => {
  const csv = 'categoria;produto;emissor;ativo;codigo;setor;indexador;taxa_sugerida;taxa_maxima;isento_ir;rating;vencimento;prazo_dias;prazo_texto;duration;aplicacao_minima;roa;fluxo;finalidade\nCrédito Privado;DEB;Empresa;Deb. Empresa;XPTO11;Energia;IPCA+;7.56;8.16;Sim;AAA;2038-01-15;;;7.45;;4.46;J: Semestral;Secundário BTG\nBancário;CDB;Banco Exemplo;CDB Banco Exemplo;;;%CDI;105.00;109.00;Não;;;730;2 anos;;1000;1.35;;';
  const r = lerBtgSemanal(csv, '2026-11-16', 'btg.csv');
  assert.equal(r.length, 2);
  assert.equal(r[0].taxa, 8.16);
  assert.equal(r[0].taxa_sugerida, 7.56);
  assert.equal(r[0].roa, 4.46);
  assert.equal(r[1].prazo_dias, 730);
});

test('IR da tabela regressiva e equivalente tributado só onde a conta é direta', () => {
  assert.equal(aliquotaIr(180), 0.225);
  assert.equal(aliquotaIr(365), 0.175);
  assert.equal(aliquotaIr(1000), 0.15);
  assert.equal(equivalenteTributado({ isento_ir: 'Sim', indexador: '%CDI', taxa: 92, prazo_dias: 700 }), Math.round((92 / 0.825) * 1e4) / 1e4, 'até 720 dias, 17,5%');
  assert.equal(equivalenteTributado({ isento_ir: 'Sim', indexador: '%CDI', taxa: 92, prazo_dias: 730 }), Math.round((92 / 0.85) * 1e4) / 1e4, 'acima de 720, 15%');
  assert.equal(equivalenteTributado({ isento_ir: 'Sim', indexador: 'IPCA+', taxa: 7, prazo_dias: 730 }), null);
  assert.equal(equivalenteTributado({ isento_ir: 'Não', indexador: '%CDI', taxa: 107 }), null);
});

test('prateleira: ANBIMA da véspera, índice conferido, curva, nível do banco, mesmo papel em duas lojas', () => {
  const { linhas } = lerSafraCreditoPrivado(PDF, '2026-11-19', 'safra_2026-11-19_credito_privado.pdf');
  const btg = lerBtgSemanal('categoria;produto;emissor;ativo;codigo;setor;indexador;taxa_sugerida;taxa_maxima;isento_ir;rating;vencimento;prazo_dias;prazo_texto;duration;aplicacao_minima;roa;fluxo;finalidade\nCrédito Privado;DEB;Empresa;Deb. Empresa;XPTO11;Energia;IPCA+;8.00;8.60;Sim;AAA;2034-06-15;;;5.1;;3.06;;Secundário BTG', '2026-11-16', 'btg_2026-11-16_semanal.csv');
  const banco = lerSafraTerceiros([{ nome: 'P', linhas: [['Mercadoria', 'Emissor', 'Indexador', 'Taxa a.a', 'Rating', 'Vencimento', 'DC', 'Disponível (R$)'], ['LCA', 'BANCOTESTEBM', 'CDI', '92', 'AA', '2028-11-20', '730', '1000000']] }], '2026-11-19', 'safra_2026-11-19_bancarios_terceiros.xlsx');
  const curva = { vertices: [{ du: 252, ipca: 6, pre: 14.5 }, { du: 1260, ipca: 7.5, pre: 15.2 }] };
  const dias = [
    { data: '2026-11-18', curva, papeis: [{ codigo: 'XPTO11', emissor: 'EMPRESA FICTICIA S.A.', indice: 'IPCA', indicativa: 9.0, spread: 1.2, duracaoDu: 1260, minimo: 8.8, maximo: 9.2 }, { codigo: 'MRFX11', emissor: 'FRIGORIFICO', indice: 'IPCA', indicativa: 7, spread: 1, duracaoDu: 230 }] },
  ];
  const p = montarPrateleira({
    linhas: [...linhas, ...btg, ...banco], dias,
    nivelDoBanco: (nome) => ({ nome, traduzido: false, casa: 'sem dados', guia: 2 }),
    fgcDoProduto: (prod) => ({ LCA: true }[prod] ?? null),
    grupoDe: () => null,
  });
  const o = (codigo, dist = 'Safra') => p.ofertas.find((x) => x.codigo === codigo && x.distribuidor === dist);
  // XPTO11: a loja a 8,50 com a ANBIMA a 9,00 na véspera = 50 bps abaixo, preço uns 2,3% acima da tabela.
  assert.equal(o('XPTO11').anbima.data, '2026-11-18');
  assert.equal(o('XPTO11').difAnbima, -0.5);
  assert.ok(o('XPTO11').precoAnbima > 2 && o('XPTO11').precoAnbima < 2.5, String(o('XPTO11').precoAnbima));
  assert.equal(o('XPTO11').foraDoIntervalo, 'abaixo');
  // MRFX11: a loja diz CDI+, a ANBIMA diz IPCA: alerta e nenhuma conta.
  assert.equal(o('MRFX11').difAnbima, undefined);
  assert.match(o('MRFX11').alertas[0], /diferente/);
  // ABCD13: prefixado a 8,50 com a curva pré perto de 15: índice errado na fonte.
  assert.match(o('ABCD13').alertas.join(' '), /curva prefixada/);
  // CRI sem ANBIMA: prêmio sobre a curva IPCA no prazo dele.
  assert.ok(Number.isFinite(o('99X9999999').premioCurva));
  // Banco: nível da casa e do guia, FGC pelo tipo, equivalente tributado da LCA.
  const lca = p.ofertas.find((x) => x.produto === 'LCA');
  assert.equal(lca.banco.casa, 'sem dados');
  assert.equal(lca.fgc, true);
  assert.equal(lca.equivalente, Math.round((92 / 0.85) * 1e4) / 1e4, '730 dias: alíquota de 15%');
  assert.deepEqual(p.bancosSemNome, ['BANCOTESTEBM']);
  // XPTO11 na Safra (19/11) e no BTG (16/11): mesmo papel em duas lojas, com a diferença de taxa.
  const mp = p.mesmoPapel.find((x) => x.codigo === 'XPTO11');
  assert.deepEqual(mp.ofertas.map((x) => x.distribuidor), ['BTG', 'Safra']);
  assert.equal(mp.diferenca, 0.1);
  assert.equal(p.resumo.comAnbima, 1);
  assert.deepEqual(p.frescor.map((f) => `${f.distribuidor} ${f.tipo} ${f.data}`), ['BTG semanal.csv 2026-11-16', 'Safra bancarios_terceiros.xlsx 2026-11-19', 'Safra credito_privado.pdf 2026-11-19']);
});

test('proposta contra a prateleira: mesmo índice, isenção e prazo; banco sem nível na casa fica de fora e é contado', async () => {
  const { comparaveis } = await import('../app/js/rf-comparar.js');
  const prateleira = {
    ate: '2026-11-19',
    ofertas: [
      { categoria: 'Bancário', produto: 'CDB', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'CDB A', emissor: 'ABM', banco: { nome: 'Banco A', casa: 2 }, indexador: '%CDI', isento_ir: 'Não', taxa: 105, prazo_dias: 760 },
      { categoria: 'Bancário', produto: 'CDB', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'CDB B', emissor: 'BBM', banco: { nome: 'Banco B', casa: 'sem dados' }, indexador: '%CDI', isento_ir: 'Não', taxa: 112, prazo_dias: 730 },
      { categoria: 'Bancário', produto: 'LCA', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'LCA C', emissor: 'CBM', banco: { nome: 'Banco C', casa: 1 }, indexador: '%CDI', isento_ir: 'Sim', taxa: 93, prazo_dias: 730 },
      { categoria: 'Bancário', produto: 'CDB', distribuidor: 'Ágora', data_run: '2026-11-18', ativo: 'CDB D', emissor: 'D', banco: { nome: 'Banco D', casa: 1 }, indexador: '%CDI', isento_ir: 'Não', taxa: 101, prazo_dias: 3000 },
      { categoria: 'Crédito Privado', produto: 'DEB', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'DEB X 2030', codigo: 'XPTO11', indexador: 'IPCA+', isento_ir: 'Sim', taxa: 8.2, vencimento: '2030-11-15', difAnbima: -0.3 },
    ],
  };
  const r = comparaveis([
    { aid: 'A01', descricao: 'CDB Banco Antigo', classe: 'RF Pós-fixada', subclasse: 'CDB', indexador: 'CDI%', taxa: 100, vencimento: '2028-11-20' },
    { aid: 'A02', descricao: 'Debênture Y', classe: 'RF Inflação', subclasse: 'Deb incentivada', emissorTipo: 'empresa', indexador: 'IPCA+', taxa: 7.5, vencimento: '2030-06-15' },
    { aid: 'A03', descricao: 'Ação', classe: 'RV Conservadora', subclasse: 'Ação' },
  ], prateleira, { hoje: '2026-11-19' });
  assert.equal(r.length, 2, 'ação não entra');
  const cdb = r.find((x) => x.aid === 'A01');
  assert.deepEqual(cdb.ofertas.map((o) => o.emissor), ['Banco A'], 'LCA (isenta) e o CDB de 8 anos ficam fora; o de 112% é de banco sem nível');
  assert.equal(cdb.semNivel, 1);
  assert.equal(cdb.diferenca, 5);
  const deb = r.find((x) => x.aid === 'A02');
  assert.equal(deb.credito, true);
  assert.deepEqual(deb.ofertas.map((o) => o.ativo), ['DEB X 2030']);
});

test('Carlos: a consulta de renda fixa filtra e leva o risco em cada linha', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const f = path.join(os.tmpdir(), `bw-rf-teste-${process.pid}.json`);
  const serie = [{ data: '2026-11-19', IPCA: { mediana: 0.7 }, DI: { mediana: 1 } }];
  fs.writeFileSync(f, JSON.stringify({
    mercado: { ultimoDia: '2026-11-19', datas: ['2026-11-19'], termometro: { serie, mudancas: {} }, radar: { semana: { piora: [] } } },
    prateleira: { ate: '2026-11-19', frescor: [], ofertas: [
      { categoria: 'Bancário', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'LCA A', indexador: '%CDI', isento_ir: 'Sim', taxa: 93, prazo_dias: 730, banco: { nome: 'Banco A', casa: 2, guia: 1 }, fgc: true },
      { categoria: 'Bancário', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'CDB B', indexador: '%CDI', isento_ir: 'Não', taxa: 110, prazo_dias: 730, banco: { nome: 'Banco B', casa: 'sem dados' } },
      { categoria: 'Crédito Privado', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'CRA Z', indexador: 'IPCA+', isento_ir: 'Sim', taxa: 14.9, prazo_dias: 1400, vencimento: '2030-09-16', grupo: { ticker: 'BEEF3', divLiqEbitda: 3.2 } },
      { categoria: 'Crédito Privado', distribuidor: 'Safra', data_run: '2026-11-19', ativo: 'DEB W', indexador: 'IPCA+', isento_ir: 'Sim', taxa: 7.1, prazo_dias: 900, vencimento: '2029-05-15' },
    ] },
  }));
  process.env.PRISMA_BW_RF = f;
  try {
    const { consultarRendaFixa } = await import('../api/_bw-rf.js');
    const todos = await consultarRendaFixa({ categoria: 'bancario' });
    assert.equal(todos.encontradas, 1, 'banco sem nível na casa fica de fora por padrão');
    assert.equal(todos.foraPorNivel, 1);
    assert.equal((await consultarRendaFixa({ categoria: 'bancario', incluirBancoSemNivel: true })).encontradas, 2);
    const r = await consultarRendaFixa({ categoria: 'bancario', isento: true });
    assert.equal(r.encontradas, 1);
    assert.equal(r.ofertas[0].banco.nivelNaCasa, 2);
    assert.equal(r.ofertas[0].fgc, true);
    const c = await consultarRendaFixa({ categoria: 'credito', indexador: 'IPCA+' });
    assert.deepEqual(c.ofertas.map((o) => o.ativo), ['DEB W', 'CRA Z'], 'crédito pelo vencimento, não pela taxa');
    assert.equal(c.ofertas[1].grupo.ticker, 'BEEF3');
    const m = await consultarRendaFixa({ categoria: 'mercado' });
    assert.equal(m.mercado.premioMedianoPp.ipcaSobreNtnb, 0.7);
    assert.equal(m.ofertas, undefined);
  } finally { delete process.env.PRISMA_BW_RF; fs.unlinkSync(f); }
});
