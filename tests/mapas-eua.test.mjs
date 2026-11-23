// Mapas do S&P 500 e do Nasdaq-100 do site: a base que o script grava (scripts/mapas-eua.mjs) e as contas da
// página (research/mapas.js, que não tem export: entra só pelo efeito e deixa tudo em globalThis.PrismaMapas).
// Dado fictício, no formato das fontes (planilha de carteira da SSGA, cotações da CNBC), e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SETOR_DO_FUNDO, SETOR_DA_NASDAQ, numeroUs, tickerValido, tickerPadrao, carteiraDaSsga, chaveDaEmpresa, nomeCurto,
  juntarClasses, cotacoesDaCnbc, urlDaCnbc, montarBase, conferirBase, variacaoPonderada,
} from '../scripts/mapas-eua.mjs';
import '../research/mapas.js';

const M = globalThis.PrismaMapas;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);

// A planilha de carteira de um fundo da SSGA, como o leitor de .xlsx do projeto devolve: tudo texto.
const LINHAS_SSGA = [
  ['Fund Name:', 'Fundo Fictício de Índice'],
  ['Ticker Symbol:', 'FIC'],
  ['Holdings:', 'As of 19-Nov-2026'],
  ['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector', 'Shares Held', 'Local Currency'],
  ['EMPRESA UM INC', 'UM', '000000001', '0000001', '8.224947', '-', '1.77786149E8', 'USD'],
  ['ALFA INC CL A', 'ALFA', '000000002', '0000002', '2.5', '-', '1000', 'USD'],
  ['ALFA INC CL C', 'ALFC', '000000003', '0000003', '2.1', '-', '900', 'USD'],
  ['BETA HOLDINGS INC CL B', 'BET.B', '000000004', '0000004', '1.719', '-', '500', 'USD'],
  ['US DOLLAR', '-', '999USDZ92', '-', '0.05', '-', '5000', 'USD'],
  ['DIREITO SEM CODIGO', '2602335D', '000000005', '-', '0.01', '-', '10', 'USD'],
  ['EMPRESA SEM PESO CORP', 'ZERO', '000000006', '0000006', '0', '-', '0', 'USD'],
  [],
  ['Texto de rodapé do fundo, que não é linha de ação.'],
];

// A resposta da CNBC: número com separador de milhar, "UNCH" para quem não mexeu, variação que pode faltar.
const RESPOSTA_CNBC = { FormattedQuoteResult: { FormattedQuote: [
  { symbol: 'UM', name: 'Empresa Um Inc', last: '344.26', change_pct: '-1.42%', previous_day_closing: '349.22', curmktstatus: 'REG_MKT', last_time: '2026-11-20T14:14:03.572-0500' },
  { symbol: 'ALFA', name: 'Alfa Inc', last: '1,250.50', change_pct: 'UNCH', previous_day_closing: '1,250.50', curmktstatus: 'REG_MKT', last_time: '2026-11-20T14:13:59.000-0500' },
  { symbol: 'BET.B', name: 'Beta Holdings Inc', last: '50', change_pct: '', previous_day_closing: '40', curmktstatus: 'REG_MKT', last_time: '2026-11-20T14:14:01.000-0500' },
  { symbol: 'SEMPRECO', name: 'Sem Preço Corp', last: '', change_pct: '', curmktstatus: 'REG_MKT' },
  { symbol: '.SPX', name: 'Índice fictício', last: '6,998.06', change_pct: '-2.48%', previous_day_closing: '7,176.02', curmktstatus: 'REG_MKT', last_time: '2026-11-20T14:14:05.000-0500' },
] } };
const semIndice = (json) => ({ FormattedQuoteResult: { FormattedQuote: json.FormattedQuoteResult.FormattedQuote.filter((x) => x.symbol !== '.SPX') } });

const EMPRESAS = [
  { t: 'BET.B', nome: 'BETA HOLDINGS INC CL B', tam: 1.719, setor: null, cap: null, classes: [] },
  { t: 'UM', nome: 'EMPRESA UM INC', tam: 8.224947, setor: 'Tecnologia', cap: 5.07478e12, classes: [] },
  { t: 'ALFA', nome: 'ALFA INC CL A', tam: 4.6, setor: 'Comunicação', cap: 3.35208e12, classes: ['ALFC'] },
];
const baseFicticia = () => montarBase('sp500', { carteira: '2026-11-19', empresas: EMPRESAS, cot: cotacoesDaCnbc(RESPOSTA_CNBC), fonte: 'Fonte fictícia' });

test('número americano: milhar com vírgula, cifrão, percentual em fração e UNCH; o script e a página leem igual', () => {
  const casos = [['5,023,339,351,940', 5023339351940], ['$344.535', 344.535], ['7,041.37', 7041.37], ['UNCH', 0], ['unch', 0], ['', null], [null, null], [undefined, null], ['N/A', null], ['12', 12]];
  for (const [texto, esperado] of casos) {
    assert.equal(numeroUs(texto), esperado, `script: ${texto}`);
    assert.equal(M.numeroUs(texto), esperado, `página: ${texto}`);
  }
  perto(numeroUs('-1.34%'), -0.0134);
  perto(M.numeroUs('-1.34%'), -0.0134);
  perto(numeroUs('+0.5%'), 0.005);
});

test('código de ação: classe depois do ponto, a barra da Nasdaq vira ponto, e o que não é ação fica de fora', () => {
  assert.equal(tickerPadrao('brk/b'), 'BRK.B');
  assert.equal(tickerPadrao(' aapl '), 'AAPL');
  for (const t of ['AAPL', 'GOOGL', 'BRK.B', 'F']) assert.equal(tickerValido(t), true, t);
  for (const t of ['-', '', '2602335D', 'ABCDEF', 'BRK/B', 'brk.b', '.SPX', null]) assert.equal(tickerValido(t), false, String(t));
});

test('carteira da SSGA: só as linhas de ação com peso, e a data do "As of"', () => {
  const c = carteiraDaSsga(LINHAS_SSGA);
  assert.equal(c.data, '2026-11-19');
  assert.deepEqual(c.itens.map((x) => x.t), ['UM', 'ALFA', 'ALFC', 'BET.B']);
  assert.deepEqual(c.itens[0], { t: 'UM', nome: 'EMPRESA UM INC', peso: 8.224947 });
  // Dia com um dígito, e planilha que não é de carteira.
  assert.equal(carteiraDaSsga([['Holdings:', 'As of 5-Jan-2027'], ['Name', 'Ticker', 'Weight'], ['EMPRESA UM INC', 'UM', '1']]).data, '2027-01-05');
  assert.deepEqual(carteiraDaSsga([['Qualquer', 'coisa'], ['sem', 'cabeçalho']]), { data: null, itens: [] });
  assert.equal(carteiraDaSsga([['Name', 'Ticker', 'Weight'], ['EMPRESA UM INC', 'UM', '1']]).data, null);
});

test('a mesma empresa em duas classes: as duas grafias da fonte dão a mesma chave', () => {
  assert.equal(chaveDaEmpresa('ALFA INC CL A'), 'ALFA INC');
  assert.equal(chaveDaEmpresa('ALFA INC CL C'), 'ALFA INC');
  assert.equal(chaveDaEmpresa('Alfa Inc. Class C Capital Stock'), 'ALFA INC');
  assert.equal(chaveDaEmpresa('Alfa Inc. Class A Common Stock'), 'ALFA INC');
  assert.equal(chaveDaEmpresa('EMPRESA UM INC'), 'EMPRESA UM INC');
  // "CL" só conta como classe solto e seguido de uma letra: não corta nome que começa com as mesmas letras.
  assert.equal(chaveDaEmpresa('CLARA INDUSTRIES INC'), 'CLARA INDUSTRIES INC');
});

test('nome curto: sem o tipo societário, sem a classe e sem o "The" do começo', () => {
  const casos = {
    'Empresa Um Inc.': 'Empresa Um',
    'Irmaos Beta and Co': 'Irmaos Beta',
    'Omega & Co.': 'Omega',
    'Alfa Inc. Class C Capital Stock': 'Alfa',
    'Visa Ficticia Inc. Class A': 'Visa Ficticia',
    'ALFA INC CL A': 'ALFA',
    'Gama Holdings PLC': 'Gama Holdings',
    'Kappa Group N.V.': 'Kappa Group',
    'Delta Corp': 'Delta',
    'The Lambda Company': 'Lambda',
    'The Sigma Group, Inc.': 'Sigma Group',
    'Theta Labs Inc': 'Theta Labs',
    'Zeta': 'Zeta',
    '': '',
  };
  for (const [nome, esperado] of Object.entries(casos)) assert.equal(nomeCurto(nome), esperado, nome);
});

test('classes juntas: no peso do índice somam, no valor de mercado vale o maior, e o código é o da maior classe', () => {
  const daCarteira = carteiraDaSsga(LINHAS_SSGA).itens.map((x) => ({ t: x.t, nome: x.nome, tam: x.peso }));
  const somadas = juntarClasses(daCarteira, { somar: true });
  assert.deepEqual(somadas.map((x) => x.t), ['UM', 'ALFA', 'BET.B']);
  const alfa = somadas.find((x) => x.t === 'ALFA');
  perto(alfa.tam, 4.6);
  assert.deepEqual(alfa.classes, ['ALFC']);
  assert.deepEqual(somadas.find((x) => x.t === 'UM').classes, []);
  assert.equal('maiorClasse' in alfa, false);
  // A ordem em que as classes chegam não muda quem dá o código.
  const invertidas = juntarClasses([...daCarteira].reverse(), { somar: true }).find((x) => x.classes.length);
  assert.equal(invertidas.t, 'ALFA');
  assert.deepEqual(invertidas.classes, ['ALFC']);
  // Três classes: a terceira é comparada com a maior classe, não com a soma das duas primeiras.
  const tres = juntarClasses([{ t: 'TRA', nome: 'TRIO INC CL A', tam: 1 }, { t: 'TRB', nome: 'TRIO INC CL B', tam: 2 }, { t: 'TRC', nome: 'TRIO INC CL C', tam: 2.5 }], { somar: true });
  assert.equal(tres.length, 1);
  assert.equal(tres[0].t, 'TRC');
  perto(tres[0].tam, 5.5);
  assert.deepEqual([...tres[0].classes].sort(), ['TRA', 'TRB']);
  // Valor de mercado: cada classe já vem com a empresa inteira.
  const maior = juntarClasses([
    { t: 'ALFC', nome: 'Alfa Inc. Class C Capital Stock', tam: 3.33e12 },
    { t: 'ALFA', nome: 'Alfa Inc. Class A Common Stock', tam: 3.35e12 },
  ], { somar: false });
  assert.equal(maior.length, 1);
  assert.equal(maior[0].t, 'ALFA');
  assert.equal(maior[0].tam, 3.35e12);
  assert.deepEqual(maior[0].classes, ['ALFC']);
});

test('cotações da CNBC no script: UNCH é zero, variação que falta sai do fechamento anterior, sem preço fica de fora', () => {
  const c = cotacoesDaCnbc(RESPOSTA_CNBC);
  assert.deepEqual(c.q.UM, [344.26, -0.0142]);
  assert.deepEqual(c.q.ALFA, [1250.5, 0]);
  assert.deepEqual(c.q['BET.B'], [50, 0.25]);
  assert.deepEqual(c.q['.SPX'], [6998.06, -0.0248]);
  assert.equal('SEMPRECO' in c.q, false);
  assert.equal(c.nomes.UM, 'Empresa Um Inc');
  assert.equal(c.status['.SPX'], 'REG_MKT');
  // A hora e o estado são os das ações (a cotação mais nova, o estado mais comum), não os do índice.
  assert.equal(c.em, '2026-11-20T14:14:03.572-0500');
  assert.equal(c.estado, 'REG_MKT');
  // Uma cotação só vem como objeto, não como lista; resposta vazia não quebra.
  assert.deepEqual(cotacoesDaCnbc({ FormattedQuoteResult: { FormattedQuote: RESPOSTA_CNBC.FormattedQuoteResult.FormattedQuote[0] } }).q, { UM: [344.26, -0.0142] });
  assert.deepEqual(cotacoesDaCnbc({}).q, {});
  assert.equal(cotacoesDaCnbc(null).em, null);
});

test('o script e a página pedem as cotações no mesmo endereço, sem os campos de balanço', () => {
  const tickers = ['UM', 'BET.B', '.SPX'];
  assert.equal(urlDaCnbc(tickers), M.urlDasCotacoes(tickers));
  const u = new URL(urlDaCnbc(tickers));
  assert.equal(u.host, 'quote.cnbc.com');
  assert.equal(u.searchParams.get('symbols'), 'UM|BET.B|.SPX');
  assert.equal(u.searchParams.get('fund'), '0');
  assert.equal(u.searchParams.get('exthrs'), '0');
  assert.equal(u.searchParams.get('output'), 'json');
});

test('setores: os onze do S&P 500, e a tabela da Nasdaq só usa nomes que já existem', () => {
  const doIndice = new Set(Object.values(SETOR_DO_FUNDO));
  assert.equal(Object.keys(SETOR_DO_FUNDO).length, 11);
  assert.equal(doIndice.size, 11);
  for (const s of Object.values(SETOR_DA_NASDAQ)) assert.ok(doIndice.has(s), s);
});

test('base do S&P 500: da maior para a menor, peso como veio, valor de mercado em bilhões e só a cotação de quem está nela', () => {
  const base = baseFicticia();
  assert.equal(base.indice, 'sp500');
  assert.equal(base.nome, 'S&P 500');
  assert.equal(base.simbolo, '.SPX');
  assert.equal(base.tamanho, 'peso');
  assert.equal(base.carteira, '2026-11-19');
  assert.deepEqual(base.colunas, ['t', 'n', 's', 'w', 'cap', 'cls']);
  assert.deepEqual(base.empresas, [
    ['UM', 'Empresa Um', 'Tecnologia', 8.2249, 5074.78, null],
    ['ALFA', 'Alfa', 'Comunicação', 4.6, 3352.08, ['ALFC']],
    ['BET.B', 'Beta Holdings', 'Outros', 1.719, null, null],
  ]);
  assert.deepEqual(Object.keys(base.cotacoes.q).sort(), ['ALFA', 'BET.B', 'UM']);
  assert.deepEqual(base.cotacoes.indice, [6998.06, -0.0248]);
  assert.equal(base.cotacoes.status, 'REG_MKT');
  assert.equal(base.cotacoes.em, '2026-11-20T14:14:03.572-0500');
  assert.ok(!Number.isNaN(Date.parse(base.geradoEm)));
  // Sem as cotações a base ainda sai (a conferência é que decide se grava), com o nome da carteira.
  const seca = montarBase('sp500', { carteira: null, empresas: EMPRESAS, cot: null, fonte: 'Fonte fictícia' });
  assert.equal(seca.empresas[0][1], 'EMPRESA UM');
  assert.deepEqual(seca.cotacoes, { em: null, status: null, indice: null, q: {} });
});

test('base do Nasdaq-100: o bloco é a fatia do valor de mercado somado', () => {
  const base = montarBase('nasdaq100', { carteira: null, cot: null, fonte: 'Fonte fictícia', empresas: [
    { t: 'TRES', nome: 'Tres Inc', tam: 1e12, cap: 1e12, setor: 'Saúde', classes: [] },
    { t: 'UM', nome: 'Um Inc', tam: 6e12, cap: 6e12, setor: 'Tecnologia', classes: [] },
    { t: 'DOIS', nome: 'Dois Inc', tam: 3e12, cap: 3e12, setor: 'Tecnologia', classes: ['DOIB'] },
  ] });
  assert.equal(base.tamanho, 'valor');
  assert.equal(base.simbolo, '.NDX');
  assert.deepEqual(base.empresas.map((l) => [l[0], l[3], l[4]]), [['UM', 60, 6000], ['DOIS', 30, 3000], ['TRES', 10, 1000]]);
});

// Uma base sintética do tamanho de um índice, para a conferência.
function baseDe(indice, n, { peso = 100 / n, semSetor = 0, semCotacao = 0 } = {}) {
  const empresas = Array.from({ length: n }, (_, i) => [`T${i}`, `Empresa ${i}`, i < semSetor ? 'Outros' : 'Tecnologia', peso, 10, null]);
  return { indice, colunas: ['t', 'n', 's', 'w', 'cap', 'cls'], empresas, cotacoes: { q: Object.fromEntries(empresas.slice(semCotacao).map((l) => [l[0], [10, 0.01]])) } };
}

test('base com cara de resposta parcial não é gravada', () => {
  assert.deepEqual(conferirBase(baseDe('sp500', 500)), []);
  assert.deepEqual(conferirBase(baseDe('sp500', 503)), []);
  assert.deepEqual(conferirBase(baseDe('nasdaq100', 100)), []);
  assert.match(conferirBase(baseDe('sp500', 300)).join(';'), /300 empresas/);
  assert.match(conferirBase(baseDe('nasdaq100', 80)).join(';'), /80 empresas/);
  assert.match(conferirBase(baseDe('nasdaq100', 500)).join(';'), /500 empresas/);
  assert.match(conferirBase(baseDe('sp500', 500, { peso: 0.16 })).join(';'), /somam 80[.,]00%/);
  assert.match(conferirBase(baseDe('sp500', 500, { peso: 0.21 })).join(';'), /somam 105[.,]00%/);
  // Até 5% sem setor e até 10% sem cotação passam; acima disso, não.
  assert.deepEqual(conferirBase(baseDe('sp500', 500, { semSetor: 25 })), []);
  assert.match(conferirBase(baseDe('sp500', 500, { semSetor: 26 })).join(';'), /26 empresas sem setor/);
  assert.deepEqual(conferirBase(baseDe('sp500', 500, { semCotacao: 50 })), []);
  assert.match(conferirBase(baseDe('sp500', 500, { semCotacao: 51 })).join(';'), /só 449 de 500 com cotação/);
});

test('média ponderada pelo tamanho do bloco: quem não tem cotação fica fora da conta', () => {
  const base = { empresas: [['A', 'A', 'x', 60, null, null], ['B', 'B', 'x', 40, null, null], ['C', 'C', 'x', 10, null, null]], cotacoes: { q: { A: [1, -0.02], B: [1, 0.01] } } };
  perto(variacaoPonderada(base), -0.008);
  assert.equal(variacaoPonderada({ empresas: base.empresas, cotacoes: { q: {} } }), null);
});

test('cotações da CNBC na página: o índice sai da lista e dá a hora e o estado', () => {
  const c = M.lerCotacoes(RESPOSTA_CNBC, '.SPX');
  assert.deepEqual(Object.keys(c.q).sort(), ['ALFA', 'BET.B', 'UM']);
  assert.equal(c.q.UM[0], 344.26);
  perto(c.q.UM[1], -0.0142);
  assert.deepEqual(c.q.ALFA, [1250.5, 0]);
  perto(c.q['BET.B'][1], 0.25);
  assert.equal(c.indice[0], 6998.06);
  perto(c.indice[1], -0.0248);
  assert.equal(c.em, '2026-11-20T14:14:03.572-0500');
  assert.equal(c.status, 'REG_MKT');
  // Sem o índice na resposta: a cotação mais nova e o estado mais comum.
  const s = M.lerCotacoes(semIndice(RESPOSTA_CNBC), '.SPX');
  assert.equal(s.indice, null);
  assert.equal(s.em, '2026-11-20T14:14:03.572-0500');
  assert.equal(s.status, 'REG_MKT');
  const misto = M.lerCotacoes({ FormattedQuoteResult: { FormattedQuote: [
    { symbol: 'A', last: '1', change_pct: '1%', curmktstatus: 'POST_MKT' },
    { symbol: 'B', last: '1', change_pct: '1%', curmktstatus: 'REG_MKT' },
    { symbol: 'C', last: '1', change_pct: '1%', curmktstatus: 'REG_MKT' },
  ] } }, '.SPX');
  assert.equal(misto.status, 'REG_MKT');
  assert.equal(misto.em, null);
  assert.deepEqual(M.lerCotacoes(null, '.SPX'), { q: {}, em: null, status: null, indice: null });
  assert.deepEqual(M.lerCotacoes({ erro: 'fora do ar' }, '.SPX').q, {});
});

// O que a CNBC respondia às 18h05 de Brasília de 20/11/2026, cinco minutos depois do fechamento de Nova York: o
// índice ainda como REG_MKT, com a hora andando junto com o relógio, e as ações em POST_MKT, na hora do fechamento.
const DEPOIS_DO_FECHAMENTO = { FormattedQuoteResult: { FormattedQuote: [
  { symbol: '.SPX', name: 'Índice fictício', last: '6,910.39', change_pct: '-3.70%', curmktstatus: 'REG_MKT', last_time: '2026-11-20T16:05:59.000-0500' },
  { symbol: 'UM', name: 'Empresa Um Inc', last: '342.85', change_pct: '-1.82%', curmktstatus: 'POST_MKT', last_time: '2026-11-20T16:00:00.000-0500' },
  { symbol: 'ALFA', name: 'Alfa Inc', last: '484.97', change_pct: '-2.68%', curmktstatus: 'POST_MKT', last_time: '2026-11-20T16:00:00.000-0500' },
  { symbol: 'BET.B', name: 'Beta Holdings Inc', last: '125.84', change_pct: '-13.80%', curmktstatus: 'POST_MKT', last_time: '2026-11-20T16:00:00.000-0500' },
] } };

test('depois do fechamento o índice segue "aberto" na CNBC: valem o estado e a hora das ações', () => {
  const agora = Date.parse('2026-11-20T16:06:00-05:00');
  const c = M.lerCotacoes(DEPOIS_DO_FECHAMENTO, '.SPX');
  assert.equal(c.status, 'POST_MKT');
  assert.equal(c.em, '2026-11-20T16:00:00.000-0500');
  assert.equal(c.indice[0], 6910.39);
  assert.equal(M.fraseDasCotacoes(c, true, agora), 'Bolsa fechada · pregão de 20/11');
  // O retrato da base leva a mesma hora e o mesmo estado: "Retrato de 20/11 às 18h00", não a hora em que o script rodou.
  const s = cotacoesDaCnbc(DEPOIS_DO_FECHAMENTO);
  assert.equal(s.estado, 'POST_MKT');
  assert.equal(s.em, '2026-11-20T16:00:00.000-0500');
  const base = montarBase('sp500', { carteira: '2026-11-19', empresas: EMPRESAS, cot: s, fonte: 'Fonte fictícia' });
  assert.equal(base.cotacoes.status, 'POST_MKT');
  assert.equal(base.cotacoes.em, '2026-11-20T16:00:00.000-0500');
  assert.equal(M.fraseDasCotacoes(base.cotacoes, false), 'Retrato de 20/11 às 18h00 (Brasília): a cotação ao vivo não respondeu');
  // Só o índice na resposta: aí valem os dele.
  const soIndice = { FormattedQuoteResult: { FormattedQuote: [DEPOIS_DO_FECHAMENTO.FormattedQuoteResult.FormattedQuote[0]] } };
  assert.equal(M.lerCotacoes(soIndice, '.SPX').status, 'REG_MKT');
  assert.equal(M.lerCotacoes(soIndice, '.SPX').em, '2026-11-20T16:05:59.000-0500');
  assert.equal(cotacoesDaCnbc(soIndice).estado, 'REG_MKT');
  assert.equal(cotacoesDaCnbc(soIndice).em, '2026-11-20T16:05:59.000-0500');
});

test('uma ação com negócio fora de hora não muda o dia do pregão das outras', () => {
  // Segunda de manhã, antes da abertura: três ações com o fechamento de sexta e uma com um negócio da madrugada.
  const cot = (symbol, last_time) => ({ symbol, last: '10', change_pct: '1%', curmktstatus: 'PRE_MKT', last_time });
  const resposta = { FormattedQuoteResult: { FormattedQuote: [
    cot('UM', '2026-11-20T16:00:00.000-0500'), cot('ALFA', '2026-11-20T16:00:00.000-0500'), cot('BET.B', '2026-11-20T15:59:58.000-0500'),
    cot('MADRUGA', '2026-11-23T04:05:00.000-0500'),
    { symbol: '.SPX', last: '6,910.39', change_pct: '-3.70%', curmktstatus: 'REG_MKT', last_time: '2026-11-23T08:10:00.000-0500' },
  ] } };
  const c = M.lerCotacoes(resposta, '.SPX');
  assert.equal(c.em, '2026-11-20T16:00:00.000-0500');
  assert.equal(c.status, 'PRE_MKT');
  assert.equal(M.fraseDasCotacoes(c, true, Date.parse('2026-11-23T08:10:00-05:00')), 'Bolsa fechada · pregão de 20/11');
  assert.equal(cotacoesDaCnbc(resposta).em, '2026-11-20T16:00:00.000-0500');
  // Com o mesmo número de ações em cada dia, vale o dia mais novo.
  const empate = { FormattedQuoteResult: { FormattedQuote: [cot('UM', '2026-11-20T16:00:00.000-0500'), cot('ALFA', '2026-11-23T09:31:00.000-0500')] } };
  assert.equal(M.lerCotacoes(empate, '.SPX').em, '2026-11-23T09:31:00.000-0500');
  assert.equal(cotacoesDaCnbc(empate).em, '2026-11-23T09:31:00.000-0500');
});

test('a página lê a base que o script grava, e a média dela é a que o script confere contra o índice', () => {
  const base = JSON.parse(JSON.stringify(baseFicticia()));
  const empresas = M.empresasDoMapa(base, base.cotacoes);
  assert.deepEqual(empresas.map((e) => e.t), ['UM', 'ALFA', 'BET.B']);
  assert.deepEqual(empresas[1], { t: 'ALFA', n: 'Alfa', s: 'Comunicação', w: 4.6, cap: 3352.08, cls: ['ALFC'], p: 1250.5, v: 0 });
  assert.deepEqual(empresas[2], { t: 'BET.B', n: 'Beta Holdings', s: 'Outros', w: 1.719, cap: null, cls: null, p: 50, v: 0.25 });
  const r = M.resumoDoMapa(empresas);
  perto(r.media, variacaoPonderada(base), 1e-12);
  assert.deepEqual([r.altas, r.baixas, r.estaveis, r.semCotacao], [1, 1, 1, 0]);
  assert.deepEqual(r.maioresAltas.map((e) => e.t), ['BET.B']);
  assert.deepEqual(r.maioresBaixas.map((e) => e.t), ['UM']);
  // E com a cotação ao vivo no lugar do retrato, no mesmo formato.
  const aoVivo = M.empresasDoMapa(base, M.lerCotacoes(RESPOSTA_CNBC, base.simbolo));
  assert.deepEqual(aoVivo.map((e) => [e.t, e.p]), [['UM', 344.26], ['ALFA', 1250.5], ['BET.B', 50]]);
});

test('empresas do mapa: as colunas são lidas pelo nome, bloco sem tamanho sai e quem não tem cotação fica sem cor', () => {
  const base = { colunas: ['s', 't', 'w', 'n', 'cap', 'cls'], empresas: [['Saúde', 'X', 1, 'Xis', null, null], ['Energia', 'Y', 3, 'Ypsilon', 20, ['YB']], ['Energia', 'Z', 0, 'Zero', 1, null], [null, 'W', 2, 'Dábliu', 5, null]] };
  const e = M.empresasDoMapa(base, { q: { Y: [10, 0.02], W: [7, null] } });
  assert.deepEqual(e.map((x) => x.t), ['Y', 'W', 'X']);
  assert.deepEqual(e[0], { t: 'Y', n: 'Ypsilon', s: 'Energia', w: 3, cap: 20, cls: ['YB'], p: 10, v: 0.02 });
  assert.deepEqual(e[1], { t: 'W', n: 'Dábliu', s: 'Outros', w: 2, cap: 5, cls: null, p: 7, v: null });
  assert.deepEqual([e[2].p, e[2].v], [null, null]);
  assert.deepEqual(M.empresasDoMapa(base, null).map((x) => x.v), [null, null, null]);
  assert.deepEqual(M.empresasDoMapa({}, null), []);
});

test('resumo do mapa: quantas sobem e caem, a média ponderada e as maiores altas e baixas, a pior primeiro', () => {
  const e = [
    { t: 'A', w: 2, v: 0.05 }, { t: 'B', w: 1, v: 0.03 }, { t: 'C', w: 1, v: 0.01 }, { t: 'D', w: 1, v: 0 },
    { t: 'E', w: 1, v: -0.01 }, { t: 'F', w: 1, v: -0.02 }, { t: 'G', w: 3, v: -0.04 }, { t: 'H', w: 5, v: null },
  ];
  const r = M.resumoDoMapa(e, 2);
  assert.deepEqual([r.altas, r.baixas, r.estaveis, r.semCotacao], [3, 3, 1, 1]);
  perto(r.media, -0.001);
  assert.deepEqual(r.maioresAltas.map((x) => x.t), ['A', 'B']);
  assert.deepEqual(r.maioresBaixas.map((x) => x.t), ['G', 'F']);
  // Cinco por padrão, e nunca uma estável nem quem está do outro lado.
  const todas = M.resumoDoMapa(e);
  assert.deepEqual(todas.maioresAltas.map((x) => x.t), ['A', 'B', 'C']);
  assert.deepEqual(todas.maioresBaixas.map((x) => x.t), ['G', 'F', 'E']);
  const vazio = M.resumoDoMapa([]);
  assert.deepEqual([vazio.altas, vazio.baixas, vazio.estaveis, vazio.semCotacao, vazio.media], [0, 0, 0, 0, null]);
});

test('a hora da cotação em Brasília, com o dia do pregão tirado da hora de Nova York', () => {
  assert.deepEqual(M.quandoEmBrasilia('2026-11-20T14:14:03.572-0500'), { dia: '20/11', hora: '16h14', pregao: '20/11' });
  assert.deepEqual(M.quandoEmBrasilia('2026-11-20T14:14:03-05:00'), { dia: '20/11', hora: '16h14', pregao: '20/11' });
  // Fechamento no inverno e no verão de lá (o Brasil não muda o relógio).
  assert.equal(M.quandoEmBrasilia('2026-11-20T16:00:00.000-0500').hora, '18h00');
  assert.deepEqual(M.quandoEmBrasilia('2026-07-10T16:00:00.000-0400'), { dia: '10/07', hora: '17h00', pregao: '10/07' });
  // Depois da meia-noite daqui o dia vira, e o pregão continua sendo o de lá.
  assert.deepEqual(M.quandoEmBrasilia('2026-11-20T22:00:00.000-0500'), { dia: '21/11', hora: '00h00', pregao: '20/11' });
  assert.deepEqual(M.quandoEmBrasilia('2026-11-20T23:30:00.000-0500'), { dia: '21/11', hora: '01h30', pregao: '20/11' });
  for (const ruim of [null, undefined, '', 'ontem']) assert.equal(M.quandoEmBrasilia(ruim), null);
});

test('a frase de quando são as cotações: pregão aberto só com o estado dele e cotação recente, retrato quando a fonte não respondeu', () => {
  const em = '2026-11-20T14:14:03.572-0500';
  const t = Date.parse('2026-11-20T14:14:03.572-05:00');
  const MIN = 60000;
  const aberto = 'Pregão aberto · 20/11 às 16h14 (Brasília), atualiza a cada 2 minutos';
  const fechada = 'Bolsa fechada · pregão de 20/11';
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, true, t + MIN), aberto);
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, true, t + 29 * MIN), aberto);
  // O estado parado em "aberto" com a cotação velha: a bolsa fechou (depois do fechamento, fim de semana, feriado de lá).
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, true, t + 31 * MIN), fechada);
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, true, t + 2 * 24 * 60 * MIN), fechada);
  // Relógio de quem abre atrasado não fecha a bolsa.
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, true, t - 5 * MIN), aberto);
  for (const status of ['POST_MKT', 'PRE_MKT', 'CLOSED', null]) assert.equal(M.fraseDasCotacoes({ em, status }, true, t + MIN), fechada, String(status));
  assert.equal(M.fraseDasCotacoes({ em, status: 'REG_MKT' }, false, t + MIN), 'Retrato de 20/11 às 16h14 (Brasília): a cotação ao vivo não respondeu');
  assert.equal(M.fraseDasCotacoes({ em: null, status: 'REG_MKT' }, true, t), 'Sem cotação no momento');
  assert.equal(M.fraseDasCotacoes(null, false), 'Sem cotação no momento');
  // Sem `agora`, vale a hora de quem abre a página.
  assert.match(M.fraseDasCotacoes({ em: new Date().toISOString(), status: 'REG_MKT' }, true), /^Pregão aberto · /);
  assert.match(M.fraseDasCotacoes({ em: new Date(Date.now() - 3 * 60 * MIN).toISOString(), status: 'REG_MKT' }, true), /^Bolsa fechada · pregão de /);
});

test('a página: os dois índices, o título de cada um e a casca sem campo vazio', () => {
  assert.deepEqual(Object.keys(M.INDICES), ['sp500', 'nasdaq100']);
  const pg = M.pagina({
    G: {}, $: () => null, $$: () => [], esc: (s) => String(s), num: (v) => String(v), pct: (v) => String(v), deltaS: (v) => String(v), cls: () => '',
    EMP: { FICT34: { t: 'FICT34', tipo: 'bdr', us: 'UM', n: 'Empresa Um' }, ACAO3: { t: 'ACAO3', tipo: 'acao' } },
    LOGOS: new Set(), logoSrc: () => '', linkAcao: (t) => `#/acao/${t}`, aoSair: () => {},
  });
  assert.equal(pg.titulo('sp500'), 'Mapa do S&P 500');
  assert.equal(pg.titulo('nasdaq100'), 'Mapa do Nasdaq-100');
  assert.equal(pg.titulo('nasdaq'), 'Mapa do Nasdaq-100');
  assert.equal(pg.titulo(undefined), 'Mapa do S&P 500');
  assert.equal(pg.titulo('outra-coisa'), 'Mapa do S&P 500');
  const html = pg.html('nasdaq100');
  assert.match(html, /data-i="nasdaq100" class="on"/);
  assert.doesNotMatch(html, /data-i="sp500" class="on"/);
  assert.match(html, /id="me-mapa"/);
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
  assert.match(pg.html('sp500'), /data-i="sp500" class="on"/);
});

// O laço de cotação (`ligar`, o mesmo da página do mapa e do cartão da home) com a rede e a página de mentira: a
// base e a CNBC respondem o que cada teste mandar (objeto, null para 404, Error para rede fora, PENDURADA para a
// resposta que não vem até o prazo abortar o pedido).
const PENDURADA = Symbol('pendurada');
function ambiente({ base, cnbc }) {
  const pedidos = []; const ouvintes = new Set(); const desenhos = []; const pinturas = [];
  let paradas = 0; let falhas = 0;
  const antes = { fetch: globalThis.fetch, document: globalThis.document };
  globalThis.document = { hidden: false, addEventListener: (tipo, f) => ouvintes.add(f), removeEventListener: (tipo, f) => ouvintes.delete(f) };
  globalThis.fetch = async (url, init) => {
    pedidos.push(String(url).startsWith('/historico/mapas/') ? String(url) : new URL(url).host);
    const r = String(url).startsWith('/historico/mapas/') ? base() : cnbc();
    if (r === PENDURADA) return new Promise((ok, falha) => init?.signal?.addEventListener('abort', () => falha(new Error('abortada'))));
    if (r instanceof Error) throw r;
    return { ok: r !== null, status: r === null ? 404 : 200, json: async () => r };
  };
  const pg = M.pagina({
    G: { mapa: (el, grupos) => { desenhos.push(grupos); return () => { paradas += 1; }; }, corVariacao: () => 'rgb(0,0,0)' },
    $: () => null, $$: () => [], esc: (s) => String(s), num: (v) => String(v), pct: (v) => String(v), deltaS: (v) => String(v), cls: () => '',
    EMP: {}, LOGOS: new Set(), logoSrc: () => '', linkAcao: (t) => `#/acao/${t}`, aoSair: () => {},
  });
  return {
    pg, pedidos, ouvintes, desenhos, pinturas,
    ligar: (id = 'sp500', extra = {}) => pg.ligar({}, id, { aoPintar: (x) => pinturas.push(x), aoFalhar: () => { falhas += 1; }, ...extra }),
    paradas: () => paradas,
    falhas: () => falhas,
    assentar: () => new Promise((r) => setTimeout(r, 15)),
    desfazer() { globalThis.fetch = antes.fetch; if (antes.document === undefined) delete globalThis.document; else globalThis.document = antes.document; },
  };
}
const baseDoFechamento = () => JSON.parse(JSON.stringify(montarBase('sp500', { carteira: '2026-11-19', empresas: EMPRESAS, cot: cotacoesDaCnbc(DEPOIS_DO_FECHAMENTO), fonte: 'Fonte fictícia' })));
const RETRATO = 'Retrato de 20/11 às 18h00 (Brasília): a cotação ao vivo não respondeu';

test('o laço de cotação: espera a cotação ao vivo, sem pintar antes o retrato da base, e desliga tudo quando mandam', async () => {
  const a = ambiente({ base: baseDoFechamento, cnbc: () => RESPOSTA_CNBC });
  let parar = null;
  try {
    parar = a.ligar();
    await a.assentar();
    assert.deepEqual(a.pedidos, ['/historico/mapas/sp500.json', 'quote.cnbc.com']);
    // Pedido do dono, 23/11/2026: o retrato da noite anterior aparecia antes e era trocado segundos depois.
    assert.equal(a.pinturas.length, 1);
    assert.equal(a.pinturas[0].aoVivo, true);
    assert.deepEqual(a.pinturas[0].empresas.map((e) => [e.t, e.p]), [['UM', 344.26], ['ALFA', 1250.5], ['BET.B', 50]]);
    assert.equal(a.pinturas[0].frase, M.fraseDasCotacoes(a.pinturas[0].cot, true));
    assert.equal(a.pinturas[0].id, 'sp500');
    assert.equal(a.pinturas[0].def.titulo, 'Mapa do S&P 500');
    assert.equal(a.pinturas[0].resumo.altas, 1);
    assert.equal(a.desenhos.length, 1);
    assert.deepEqual(a.desenhos[0].flatMap((g) => g.itens.map((i) => i.href)).sort(), ['#/mapa/sp500/ALFA', '#/mapa/sp500/BET.B', '#/mapa/sp500/UM']);
    assert.equal(a.ouvintes.size, 1);
    parar();
    parar = null;
    assert.equal(a.ouvintes.size, 0);
    assert.ok(a.paradas() >= 1);
  } finally { if (parar) parar(); a.desfazer(); }
});

test('o laço de cotação desligado antes de a base chegar não pinta nem pede cotação (troca rápida de índice na home)', async () => {
  const a = ambiente({ base: baseDoFechamento, cnbc: () => RESPOSTA_CNBC });
  try {
    const parar = a.ligar('nasdaq100');
    parar();
    await a.assentar();
    assert.deepEqual(a.pedidos, ['/historico/mapas/nasdaq100.json']);
    assert.equal(a.pinturas.length, 0);
    assert.equal(a.desenhos.length, 0);
    assert.equal(a.ouvintes.size, 0);
    assert.equal(a.falhas(), 0);
  } finally { a.desfazer(); }
});

test('o laço de cotação sem a CNBC, ou com a resposta pela metade: fica o retrato da base, com a data dele', async () => {
  const metade = { FormattedQuoteResult: { FormattedQuote: RESPOSTA_CNBC.FormattedQuoteResult.FormattedQuote.filter((x) => x.symbol === 'UM' || x.symbol === '.SPX') } };
  for (const cnbc of [() => new Error('rede fora'), () => null, () => metade, () => ({ erro: 'resposta que não é cotação' })]) {
    const a = ambiente({ base: baseDoFechamento, cnbc });
    let parar = null;
    try {
      parar = a.ligar();
      await a.assentar();
      assert.deepEqual(a.pinturas.map((x) => [x.aoVivo, x.frase]), [[false, RETRATO]]);
      assert.deepEqual(a.pinturas[0].empresas.map((e) => e.p), [342.85, 484.97, 125.84]);
      assert.equal(a.desenhos.length, 1);
    } finally { if (parar) parar(); a.desfazer(); }
  }
});

test('o laço de cotação com a CNBC pendurada: nada na tela até o prazo, depois o retrato com a data dele', async () => {
  const a = ambiente({ base: baseDoFechamento, cnbc: () => PENDURADA });
  let parar = null;
  try {
    parar = a.ligar('sp500', { prazoMs: 30 });
    await a.assentar();
    assert.equal(a.pinturas.length, 0);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(a.pinturas.map((x) => [x.aoVivo, x.frase]), [[false, RETRATO]]);
  } finally { if (parar) parar(); a.desfazer(); }
});

test('voltar ao mesmo índice antes da volta seguinte do laço mostra a cotação ao vivo guardada, nunca o retrato', async () => {
  let resposta = RESPOSTA_CNBC;
  const a = ambiente({ base: baseDoFechamento, cnbc: () => resposta });
  const parar = [];
  try {
    parar.push(a.ligar());
    await a.assentar();
    parar.pop()();
    // Na segunda visita a CNBC fica pendurada: o que aparece é a cotação ao vivo da primeira, na hora.
    resposta = PENDURADA;
    parar.push(a.ligar('sp500', { prazoMs: 30 }));
    await a.assentar();
    assert.deepEqual(a.pinturas.map((x) => x.aoVivo), [true, true]);
    assert.deepEqual(a.pinturas[1].empresas.map((e) => e.p), [344.26, 1250.5, 50]);
    await new Promise((r) => setTimeout(r, 60));
    // O prazo da segunda consulta passou sem resposta: fica a ao vivo, o retrato não entra.
    assert.ok(a.pinturas.every((x) => x.aoVivo));
  } finally { parar.forEach((f) => f()); a.desfazer(); }
});

test('o laço de cotação sem a base: avisa quem chamou, não pede cotação, e a tentativa seguinte busca a base de novo', async () => {
  const a = ambiente({ base: () => null, cnbc: () => RESPOSTA_CNBC });
  const parar = [];
  try {
    parar.push(a.ligar());
    await a.assentar();
    assert.equal(a.falhas(), 1);
    assert.equal(a.pinturas.length, 0);
    parar.push(a.ligar());
    await a.assentar();
    assert.deepEqual(a.pedidos, ['/historico/mapas/sp500.json', '/historico/mapas/sp500.json']);
    assert.equal(a.falhas(), 2);
    assert.equal(a.ouvintes.size, 0);
  } finally { parar.forEach((f) => f()); a.desfazer(); }
});

test('a página entrega o laço e a legenda ao cartão da home', () => {
  const a = ambiente({ base: baseDoFechamento, cnbc: () => RESPOSTA_CNBC });
  try {
    assert.equal(typeof a.pg.ligar, 'function');
    assert.match(a.pg.legenda(), /^<span>.*<i style="background:rgb\(0,0,0\)"><\/i>.*<\/span>$/);
    assert.equal((a.pg.legenda().match(/<i /g) || []).length, 7);
  } finally { a.desfazer(); }
});

test('logos das maiores sem página de BDR no site: todo código da tabela tem o arquivo, SVG sem script', async () => {
  const fs = await import('node:fs');
  const codigos = Object.values(M.LOGO_LA_FORA);
  assert.ok(codigos.length >= 20);
  assert.equal(new Set(codigos).size, codigos.length, 'código repetido');
  for (const [us, bdr] of Object.entries(M.LOGO_LA_FORA)) {
    const svg = fs.readFileSync(new URL(`../research/logos/${bdr}.svg`, import.meta.url), 'utf8');
    assert.match(svg, /^<svg[\s>]/, `${us}: ${bdr}.svg`);
    assert.doesNotMatch(svg, /<script|javascript:|\son[a-z]+=|href="http/i, `${us}: ${bdr}.svg com script ou endereço externo`);
  }
  // Os que a conferência visual barrou não podem voltar sem conferir de novo.
  for (const fora of ['PEP', 'LIN', 'ARM']) assert.equal(M.LOGO_LA_FORA[fora], undefined, fora);
});
