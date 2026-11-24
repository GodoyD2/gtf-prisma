// ETFs do site: as contas do gerador (scripts/etfs-dados.mjs) e as da página (research/etf.js, que não tem export:
// entra pelo efeito e deixa tudo em globalThis.PrismaEtf). Dado fictício, no formato das fontes (listas e rendimentos
// da B3, cadastro de fundos da CVM), e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chaveDoNome, paraIso, paraNumero, nomeDeExibicao, nomeDeEmpresa, lerCsvCvm, indiceDoCadastro, doCadastro,
  rendimentosDaResposta, somaDe12Meses, filaDeRendimentos, separar, escalaNaData, diaSp,
} from '../scripts/etfs-dados.mjs';
import '../research/etf.js';

const E = globalThis.PrismaEtf;

test('nome de exibição: sem "classe/fundo de índice" e "responsabilidade limitada", com as grafias da marca', () => {
  const casos = {
    'ISHARES IBOVESPA CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA': 'iShares Ibovespa',
    'IT NOW IDIV FUNDO DE ÍNDICE RESPONSABILIDADE LIMITADA': 'It Now IDIV',
    'ISHARES S&P 500 CLASSE DE ÍNDICE EM COTAS DE CLASSES DE ÍNDICE IE - RESPONSABILIDADE LIMITADA': 'iShares S&P 500',
    'TREND ETF BLOOMBERG CHINA CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA INVESTIMENTO NO EXTERIOR': 'Trend ETF Bloomberg China',
    'CLASSE A DA INVESTO ETF SOLACTIVE GOLD SPOT INDEX DE FUNDO DE ÍNDICE  RESPONSABILIDADE LIMITADA': 'Investo ETF Solactive Gold Spot Index',
    'TREND ETF S&P 500 FUTURES USD-BRLCLASSE DE  ÍNDICE - RESPONSABILIDADE LIMITADA': 'Trend ETF S&P 500 Futures USD-BRL',
    'BUENA VISTA NASDAQ-100 NEOS HIGH INCOME ETF INDEX (NDXHIEN) FUNDO DE ÍNDICE - RESPONSABILIDADE LIM': 'Buena Vista Nasdaq-100 NEOS High Income ETF Index',
    'B- INDEX MORNINGSTAR SETORES CICLICOS BRASIL FUNDO DE INDICE - RESPONSABILIDADE LIMITADA': 'B-Index Morningstar Setores Cíclicos Brasil',
    'QR CME CF BITCOIN REFERENCE RATE FUNDO DE ÍNDICE - INVESTIMENTO NO EXTERIOR': 'QR CME CF Bitcoin Reference Rate',
    'BB ETF ÍNDICE FUTURO DE DOLAR S&P/B3 FUNDO DE ÍNDICE RESPONSABILIDADE LIMITADA': 'BB ETF Índice Futuro de Dólar S&P/B3',
    'INVESTO RARE EARTH/STRATEGIC METALS FUNDO DE ÍNDICE': 'Investo Rare Earth/Strategic Metals',
    'IT NOW S&P500® TRN FUNDO DE ÍNDICE RESPONSABILIDADE LIMITADA': 'It Now S&P 500 TRN',
  };
  for (const [oficial, esperado] of Object.entries(casos)) assert.equal(nomeDeExibicao(oficial), esperado, oficial);
  assert.equal(nomeDeEmpresa('BLACKROCK BRASIL GESTORA DE INVESTIMENTOS LTDA'), 'BlackRock Brasil Gestora de Investimentos');
  assert.equal(nomeDeEmpresa('BTG PACTUAL ASSET MANAGEMENT S/A DTVM'), 'BTG Pactual Asset Management S.A. DTVM');
  assert.equal(nomeDeEmpresa('BANCO BNP PARIBAS BRASIL S/A'), 'Banco BNP Paribas Brasil');
  assert.equal(nomeDeEmpresa(''), null);
});

test('números e datas no formato da B3 e da CVM', () => {
  assert.equal(paraIso('16/11/2026'), '2026-11-16');
  assert.equal(paraIso('2026-11-16'), null);
  assert.equal(paraNumero('0,19162490000'), 0.1916249);
  assert.equal(paraNumero('1.234,50'), 1234.5);
  assert.equal(paraNumero(''), null);
  assert.equal(chaveDoNome('iShares Ibovespa - Classe de Índice'), chaveDoNome('ISHARES IBOVESPA CLASSE DE INDICE'));
});

// Cadastro fictício no formato da CVM (registro_classe.csv e registro_fundo.csv, CVM 175).
const CLASSES = lerCsvCvm([
  'ID_Registro_Fundo;ID_Registro_Classe;CNPJ_Classe;Tipo_Classe;Denominacao_Social;Situacao;Patrimonio_Liquido;Data_Patrimonio_Liquido;Custodiante',
  '1;10;11111111000111;Classes de Cotas de Fundos FIIM;ALFA IBOVESPA CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA;Em Funcionamento Normal;18485873683.21;2026-11-13;BANCO CUSTODIANTE S/A',
  '2;20;22222222000122;Classes de Cotas de Fundos FIIM;BETA OURO FUNDO DE ÍNDICE;Fase Pré-Operacional;;;',
  '3;30;33333333000133;Classes de Cotas de Fundos FIIM;GAMA DUPLO FUNDO DE ÍNDICE;Em Funcionamento Normal;100.5;2026-11-13;',
  '4;40;44444444000144;Classes de Cotas de Fundos FIIM;GAMA DUPLO FUNDO DE ÍNDICE;Em Funcionamento Normal;200.5;2026-11-13;',
  '5;50;55555555000155;Classes de Cotas de Fundos FIF;DELTA AÇÕES FUNDO DE ÍNDICE;Em Funcionamento Normal;1;2026-11-13;',
].join('\n'));
const FUNDOS = lerCsvCvm([
  'ID_Registro_Fundo;CNPJ_Fundo;Denominacao_Social;Administrador;Gestor',
  '1;11111111000111;ALFA IBOVESPA FUNDO DE ÍNDICE;BANCO ADMINISTRADOR S/A;ALFA GESTORA DE RECURSOS LTDA',
  '2;22222222000122;BETA OURO FUNDO DE ÍNDICE;BANCO ADMINISTRADOR S/A;BETA ASSET LTDA',
].join('\n'));

test('cadastro da CVM: casa pelo nome oficial inteiro, da classe ou do fundo, e só fundo de índice', () => {
  const ind = indiceDoCadastro(CLASSES, FUNDOS);
  const alfa = doCadastro(ind, 'ALFA IBOVESPA CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA');
  assert.deepEqual(alfa, { cnpj: '11111111000111', gestor: 'Alfa Gestora de Recursos', admin: 'Banco Administrador', custodiante: 'Banco Custodiante', situacao: 'Em Funcionamento Normal', pl: 18485873683, plEm: '2026-11-13' });
  // O nome do fundo (e não o da classe) também casa: é a mesma classe.
  assert.equal(doCadastro(ind, 'Alfa Ibovespa Fundo de Índice')?.cnpj, '11111111000111');
  // Sem patrimônio no cadastro: null, não zero.
  const beta = doCadastro(ind, 'BETA OURO FUNDO DE ÍNDICE');
  assert.equal(beta.pl, null); assert.equal(beta.plEm, null); assert.equal(beta.situacao, 'Fase Pré-Operacional');
  // Dois CNPJs com o mesmo nome: ambíguo, não casa nenhum.
  assert.equal(doCadastro(ind, 'GAMA DUPLO FUNDO DE ÍNDICE'), null);
  // Classe que não é de fundo de índice (FIF) não entra, e nome parecido não casa.
  assert.equal(doCadastro(ind, 'DELTA AÇÕES FUNDO DE ÍNDICE'), null);
  assert.equal(doCadastro(ind, 'ALFA IBOVESPA'), null);
});

test('rendimentos da B3: só a cota negociada, em ordem do mais novo, e fundo desconhecido é null', () => {
  const resposta = {
    code: 'ALFA', fund: 'ALFA IBOV',
    cashDividends: [
      { assetIssued: 'BRALFACTF001', isinCode: 'BRALFACTF001', paymentDate: '16/10/2026', rate: '0,50', label: 'RENDIMENTO', lastDatePrior: '08/10/2026' },
      { assetIssued: 'BRALFACTF001', isinCode: 'BRALFACTF001', paymentDate: '16/11/2026', rate: '0,25', label: 'RENDIMENTO', lastDatePrior: '09/11/2026' },
      { assetIssued: 'BRALFAR01M00', isinCode: 'BRALFAR01M00', paymentDate: '16/11/2026', rate: '0,10', label: 'RENDIMENTO', lastDatePrior: '09/11/2026' },
      { assetIssued: 'BRALFACTF001', isinCode: 'BRALFACTF001', paymentDate: '20/11/2026', rate: '1,00', label: 'AMORTIZACAO', lastDatePrior: '10/11/2026' },
      { assetIssued: 'BRALFACTF001', isinCode: 'BRALFACTF001', paymentDate: '20/11/2026', rate: '0,00', label: 'RENDIMENTO', lastDatePrior: '10/11/2026' },
    ],
  };
  const r = rendimentosDaResposta(resposta, 'ALFA', 'BRALFACTF001');
  assert.deepEqual(r, [['2026-11-10', '2026-11-20', 1, 'amortizacao'], ['2026-11-09', '2026-11-16', 0.25, 'rendimento'], ['2026-10-08', '2026-10-16', 0.5, 'rendimento']]);
  // Sem o ISIN do COTAHIST, vale o padrão da cota (BR<código>CTF).
  assert.equal(rendimentosDaResposta(resposta, 'ALFA', null).length, 3);
  assert.equal(rendimentosDaResposta({ quotedPer: null, code: null }, 'ZZZZ', null), null);
  assert.equal(rendimentosDaResposta(null, 'ZZZZ', null), null);
  // Doze meses pela data com, sem a amortização.
  assert.deepEqual(somaDe12Meses(r, '2026-11-23'), { soma: 0.75, n: 2 });
  assert.deepEqual(somaDe12Meses(r, '2027-10-08'), { soma: 0.25, n: 1 });
});

test('rendimento na escala de hoje: a razão ajustado/bruto do preço no último pregão até a data com', () => {
  const datas = ['2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08'];
  // Desdobramento de 2:1 com o primeiro pregão novo em 07/01: antes dele o ajustado é metade do bruto.
  const serie = { i: 1, b: [100, 102, 51, 52], c: [50, 51, 51, 52] };
  assert.equal(escalaNaData(serie, datas, '2026-01-05'), 0.5);
  assert.equal(escalaNaData(serie, datas, '2026-01-06'), 0.5);
  assert.equal(escalaNaData(serie, datas, '2026-01-07'), 1);
  // Data com num dia sem pregão vale o último antes dela; antes da série, ou sem série, 1.
  assert.equal(escalaNaData(serie, datas, '2026-01-09'), 1);
  assert.equal(escalaNaData(serie, datas, '2026-01-01'), 1);
  assert.equal(escalaNaData(null, datas, '2026-01-05'), 1);
  // A data de Brasília: 21h30 de 24/11 é 00h30 de 25/11 em UTC.
  assert.equal(diaSp(Date.parse('2026-11-25T00:30:00Z')), '2026-11-24');
  assert.equal(diaSp(Date.parse('2026-11-25T03:30:00Z')), '2026-11-25');
});

test('fila de rendimentos: nunca consultados primeiro, depois os mais velhos, e no empate os mais negociados', () => {
  const agora = Date.parse('2026-11-24T12:00:00Z');
  const etfs = [{ a: 'AAAA', liq: 10 }, { a: 'BBBB', liq: 99 }, { a: 'CCCC', liq: 50 }, { a: 'DDDD', liq: 70 }, { a: 'EEEE', liq: 80 }];
  const guardados = { AAAA: { em: '2026-11-01T00:00:00Z' }, CCCC: { em: '2026-11-23T00:00:00Z' }, DDDD: { em: '2026-11-10T00:00:00Z' } };
  assert.deepEqual(filaDeRendimentos(etfs, guardados, 7, agora).map((e) => e.a), ['BBBB', 'EEEE', 'AAAA', 'DDDD']);
});

test('quem tem página: lista de ETF da B3 (renda variável ou cripto) e giro de página; o resto sai com o motivo', () => {
  const linha = (ticker, liquidez, extra = {}) => ({ ticker, liquidez, ...extra });
  const listas = {
    ETF: [{ acronym: 'ALFA', fundName: 'ALFA IBOVESPA FUNDO DE ÍNDICE' }, { acronym: 'POUC', fundName: 'POUCO GIRO FUNDO DE ÍNDICE' }],
    'ETF-CRIPTO': [{ acronym: 'BITX', fundName: 'BIT FUNDO DE ÍNDICE' }],
    'ETF-RF': [{ acronym: 'RFIX', fundName: 'RENDA FIXA FUNDO DE ÍNDICE' }],
    'FI-INFRA': [{ acronym: 'INFR', fundName: 'INFRA FI INFRA' }],
  };
  const { entram, fora } = separar([
    linha('ALFA11', 5e6), linha('BITX11', 3e5), linha('POUC11', 1e5), linha('INFR11', 9e6), linha('IVVB39', 9e6),
    linha('SOLT11', 9e6), linha('VELH11', 9e6, { sucedidaPor: 'ALFA11' }),
  ], listas, 200000);
  assert.deepEqual(entram.map((x) => `${x.l.ticker}:${x.tf}`), ['ALFA11:ETF', 'BITX11:ETF-CRIPTO']);
  assert.deepEqual(fora, {
    POUC11: 'giro abaixo de R$ 200 mil por dia',
    INFR11: 'FI-Infra (a B3 lista como FI-Infra, não como ETF)',
    IVVB39: 'BDR de ETF lá fora (a B3 lista como BDR)',
    SOLT11: 'fora das listas de ETF da B3',
  });
});

test('página: a busca acha pelo código, pelo nome e pela gestora, e o código inteiro sobe o grupo', () => {
  const etfs = [
    { t: 'BOVA11', a: 'BOVA', n: 'iShares Ibovespa', oficial: 'ISHARES IBOVESPA', gestor: 'BlackRock Brasil', liq: 9e8, g: 'rv' },
    { t: 'GOLD11', a: 'GOLD', n: 'Trend ETF LBMA Ouro', oficial: 'TREND ETF LBMA OURO', gestor: 'XP Allocation', liq: 3e7, g: 'rv' },
    { t: 'OURO11', a: 'OURO', n: 'B-Index ETF Ouro BRL B3', oficial: 'B-INDEX ETF OURO', gestor: 'Banco do Brasil', liq: 4e5, g: 'rv' },
    { t: 'HASH11', a: 'HASH', n: 'Hashdex Nasdaq CME Crypto Index', oficial: 'HASHDEX NASDAQ', gestor: 'Hashdex', liq: 1e7, g: 'cripto' },
  ];
  assert.deepEqual(E.achar('BOVA11', 6, etfs).map((x) => [x.t, x.exata]), [['BOVA11', true]]);
  assert.deepEqual(E.achar('bova', 6, etfs).map((x) => [x.t, x.exata]), [['BOVA11', false]]);
  // "ouro": o código OURO11 começa com o texto e vem primeiro; o nome do GOLD11 contém.
  assert.deepEqual(E.achar('ouro', 6, etfs).map((x) => x.t), ['OURO11', 'GOLD11']);
  assert.deepEqual(E.achar('blackrock', 6, etfs).map((x) => x.t), ['BOVA11']);
  assert.deepEqual(E.achar('etf', 2, etfs).map((x) => [x.t, x.exata]), [['BOVA11', true], ['GOLD11', true]]);
  assert.deepEqual(E.achar('petr', 6, etfs), []);
  assert.deepEqual(E.achar('', 6, etfs), []);
});

test('página: a série do arquivo longo no calendário, e o Ibovespa e o CDI alinhados a ela', () => {
  const datas = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-21', '2026-11-23'];
  const s = E.serieDoArquivo({ t: 'X', i: 1, c: [10, null, 11, 12] }, datas);
  assert.deepEqual(s, { d: ['2026-11-18', '2026-11-21', '2026-11-23'], c: [10, 11, 12] });
  assert.equal(E.serieDoArquivo({ i: 4, c: [5] }, datas), null);
  const pos = new Map(datas.map((d, j) => [d, j]));
  assert.deepEqual(E.alinhar({ i: 0, c: [100, 101, 102, 103, 104] }, pos, s.d), [101, 103, 104]);
  assert.deepEqual(E.alinhar(null, pos, s.d), [null, null, null]);
});

test('página: a cotação do dia só vale depois do último fechamento e com o fechamento anterior da B3 a 1% dele', () => {
  const q = { regularMarketPrice: 101, regularMarketChangePercent: 1, regularMarketOpen: 100.2, regularMarketDayHigh: 101.5, regularMarketDayLow: 99.9, regularMarketTime: '2026-11-24T13:05:00-03:00' };
  const v = E.vivaValida(q, 100, '2026-11-23', '2026-11-24');
  assert.deepEqual(v, { d: '2026-11-24', preco: 101, d1: 0.01, o: 100.2, h: 101.5, l: 99.9, hora: '13:05' });
  // Feriado: a B3 devolve o pregão anterior, cujo fechamento de antes não é o nosso último.
  assert.equal(E.vivaValida({ ...q, regularMarketPrice: 100, regularMarketChangePercent: 2 }, 100, '2026-11-23', '2026-11-24'), null);
  // Feriado com o pregão anterior mexendo menos de 1%: passava na trava; o preço idêntico ao último com variação o barra.
  assert.equal(E.vivaValida({ ...q, regularMarketPrice: 100, regularMarketChangePercent: 0.4 }, 100, '2026-11-23', '2026-11-24'), null);
  // Papel que não mexeu hoje (variação zero) continua valendo.
  assert.equal(E.vivaValida({ ...q, regularMarketPrice: 100, regularMarketChangePercent: 0 }, 100, '2026-11-23', '2026-11-24')?.preco, 100);
  // O arquivo já tem o pregão de hoje (a rodada da noite passou).
  assert.equal(E.vivaValida(q, 100, '2026-11-24', '2026-11-24'), null);
  assert.equal(E.vivaValida({}, 100, '2026-11-23', '2026-11-24'), null);
  // Série e velas com o dia de hoje.
  assert.deepEqual(E.comPrecoDeHoje({ d: ['2026-11-23'], c: [100] }, v), { d: ['2026-11-23', '2026-11-24'], c: [100, 101], hoje: true });
  assert.deepEqual(E.comPrecoDeHoje({ d: ['2026-11-24'], c: [100] }, v), { d: ['2026-11-24'], c: [100] });
  const dia = { d: ['2026-11-23'], o: [99], h: [100.5], l: [98], c: [100], v: [5], soFechamento: false };
  const comHoje = E.comVelaDeHoje(dia, v);
  assert.deepEqual([comHoje.d[1], comHoje.o[1], comHoje.h[1], comHoje.l[1], comHoje.c[1], comHoje.v[1]], ['2026-11-24', 100.2, 101.5, 99.9, 101, null]);
  const linha = E.comVelaDeHoje({ ...dia, soFechamento: true }, v);
  assert.deepEqual([linha.o[1], linha.h[1], linha.l[1]], [101, 101, 101]);
  // Hora de pedir: dia útil depois das 10h05 e o arquivo sem o pregão de hoje.
  assert.equal(E.pedirCotacao('2026-11-23', { dia: '2026-11-24', min: 10 * 60 + 5, util: true }), true);
  assert.equal(E.pedirCotacao('2026-11-23', { dia: '2026-11-24', min: 9 * 60, util: true }), false);
  assert.equal(E.pedirCotacao('2026-11-24', { dia: '2026-11-24', min: 15 * 60, util: true }), false);
  assert.equal(E.pedirCotacao('2026-11-20', { dia: '2026-11-22', min: 15 * 60, util: false }), false);
});

test('página: retornos, CNPJ, rendimento sobre o preço, filtro e ordem da lista', () => {
  const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} contra ${b}`);
  perto(E.variacaoEm([100, 110, 121], 0), 0.21);
  assert.equal(E.variacaoEm([100], 0), null);
  perto(E.noAno(['2025-12-30', '2026-01-02', '2026-11-23'], [100, 101, 120]), 0.2);
  assert.equal(E.noAno(['2026-01-02', '2026-11-23'], [100, 120]), null);
  assert.equal(E.cnpjFmt('10406511000161'), '10.406.511/0001-61');
  assert.equal(E.cnpjFmt('406511000161'), '00.406.511/0001-61');
  assert.equal(E.cnpjFmt(null), '');
  const etfs = [
    { t: 'AAAA11', n: 'Alfa Ibovespa', gestor: 'Gestora Um', oficial: '', g: 'rv', preco: 100, liq: 5e6, pl: 1e9, ret: { d1: 0.01, a1: 0.2 }, rend: { n12m: 12, soma12m: 12 } },
    { t: 'BBBB11', n: 'Beta Bitcoin', gestor: 'Gestora Dois', oficial: '', g: 'cripto', preco: 50, liq: 9e6, pl: null, ret: { d1: -0.02, a1: null }, rend: { n12m: 0, soma12m: 0 } },
    { t: 'CCCC11', n: 'Gama S&P 500', gestor: 'Gestora Um', oficial: '', g: 'rv', preco: 20, liq: 1e6, pl: 5e8, ret: { d1: 0, a1: 0.1 }, rend: null },
  ];
  assert.equal(E.yieldDe(etfs[0]), 0.12);
  assert.equal(E.yieldDe(etfs[1]), null);
  assert.equal(E.yieldDe(etfs[2]), null);
  assert.deepEqual(E.filtrar(etfs, 'rv', '').map((e) => e.t), ['AAAA11', 'CCCC11']);
  assert.deepEqual(E.filtrar(etfs, '', 'gestora um').map((e) => e.t), ['AAAA11', 'CCCC11']);
  assert.deepEqual(E.filtrar(etfs, 'cripto', 'bitcoin').map((e) => e.t), ['BBBB11']);
  assert.deepEqual(E.ordenar(etfs, 'liq', -1).map((e) => e.t), ['BBBB11', 'AAAA11', 'CCCC11']);
  // Sem valor vai para o fim nos dois sentidos.
  assert.deepEqual(E.ordenar(etfs, 'a1', -1).map((e) => e.t), ['AAAA11', 'CCCC11', 'BBBB11']);
  assert.deepEqual(E.ordenar(etfs, 'a1', 1).map((e) => e.t), ['CCCC11', 'AAAA11', 'BBBB11']);
  assert.deepEqual(E.ordenar(etfs, 'dy', -1).map((e) => e.t), ['AAAA11', 'BBBB11', 'CCCC11']);
  assert.deepEqual(E.ordenar(etfs, 't', 1).map((e) => e.t), ['AAAA11', 'BBBB11', 'CCCC11']);
});
