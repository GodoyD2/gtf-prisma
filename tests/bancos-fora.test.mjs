// Bancos lá fora na página do BDR (scripts/_bancos-fora.mjs e research/bancos-fora.js). Histórico, preços e alvos
// FICTÍCIOS, no formato do upgradeDowngradeHistory e do gráfico do Yahoo; só os nomes dos bancos são de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bancosDaAcao, classeDaNota, nomeDoBanco, chaveDoBanco, desdobramentosDoGrafico, fechamentosDoGrafico, precoDoGrafico, alvoNaEscala, fechamentoAte, dataNY } from '../scripts/_bancos-fora.mjs';
import '../research/bancos-fora.js';

const B = globalThis.PrismaBancosFora;
const HOJE = '2026-11-24';
// Meio-dia em Nova York (16h UTC) do dia pedido, em segundos.
const s = (d) => Date.parse(`${d}T16:00:00Z`) / 1000;
const linha = (d, firm, toGrade, action, priceTargetAction, priorPriceTarget, currentPriceTarget, fromGrade = toGrade) => ({ epochGradeDate: s(d), firm, toGrade, fromGrade, action, priceTargetAction, priorPriceTarget, currentPriceTarget });

test('nota por tabela exata: "Perform" dentro de Outperform e Underperform não engana', () => {
  assert.equal(classeDaNota('Outperform'), 'compra');
  assert.equal(classeDaNota('Underperform'), 'venda');
  assert.equal(classeDaNota('Market Perform'), 'neutro');
  assert.equal(classeDaNota('Perform'), 'neutro');
  assert.equal(classeDaNota('Equal-Weight'), 'neutro');
  assert.equal(classeDaNota('Equal Weight'), 'neutro');
  assert.equal(classeDaNota('Sector Weight'), 'neutro');
  assert.equal(classeDaNota('In-Line'), 'neutro');
  assert.equal(classeDaNota('Overweight'), 'compra');
  assert.equal(classeDaNota('Underweight'), 'venda');
  assert.equal(classeDaNota('Strong Buy'), 'compra');
  assert.equal(classeDaNota('Reduce'), 'venda');
  assert.equal(classeDaNota('Speculative Hold'), null);
  assert.equal(classeDaNota(''), null);
});

test('grafias do mesmo banco viram um só', () => {
  assert.equal(nomeDoBanco('B of A Securities'), 'BofA Securities');
  assert.equal(nomeDoBanco('JP Morgan'), 'JPMorgan');
  assert.equal(nomeDoBanco('Citigroup'), 'Citi');
  assert.equal(nomeDoBanco('Exane BNP Paribas'), 'BNP Paribas Exane');
  assert.equal(nomeDoBanco('Cowen & Co.'), 'TD Cowen');
  assert.equal(nomeDoBanco('Itau BBA'), 'Itaú BBA');
  assert.equal(nomeDoBanco('Goldman Sachs'), 'Goldman Sachs');
  assert.equal(chaveDoBanco('Keybanc'), chaveDoBanco('KeyBanc'));
});

test('a linha mais nova de cada banco, em até 12 meses; sem alvo nela, sem alvo (nunca o de antes)', () => {
  const historico = [
    linha('2026-11-12', 'Keybanc', 'Sector Weight', 'down', '', 0, 0, 'Overweight'),
    linha('2026-11-10', 'Goldman Sachs', 'Neutral', 'main', 'Lowers', 120, 100),
    linha('2026-09-01', 'KeyBanc', 'Overweight', 'main', 'Raises', 110, 140),
    linha('2026-06-01', 'UBS', 'Buy', 'main', 'Raises', 100, 130),
    linha('2026-03-01', 'Goldman Sachs', 'Buy', 'main', 'Raises', 100, 120),
    linha('2025-10-01', 'Exane BNP Paribas', 'Underperform', 'down', 'Lowers', 90, 60, 'Neutral'),
    linha('2026-02-01', 'Oppenheimer', 'Perform', 'down', 'Removes', 130, 0, 'Outperform'),
  ];
  const r = bancosDaAcao({ historico, hoje: HOJE });
  assert.deepEqual(r.bancos.map((b) => [b.c, b.r, b.a]), [
    ['KeyBanc', 'Sector Weight', null],
    ['Goldman Sachs', 'Neutral', 100],
    ['UBS', 'Buy', 130],
    ['Oppenheimer', 'Perform', null],
  ]);
  // O BNP de outubro de 2025 passou de 12 meses e sai, mesmo sendo a única linha dele.
  assert.equal(r.bancos.some((b) => b.c === 'BNP Paribas Exane'), false);
  assert.deepEqual(r.resumo, { n: 4, compra: 1, neutro: 3, venda: 0, semClasse: 0, comAlvo: 2, alvoMed: 115, alvoMin: 100, alvoMax: 130, ate: '2026-11-12' });
});

test('alvo de antes de um desdobramento vai na escala de hoje (o Yahoo não ajusta), e alvo fora de escala sai', () => {
  // Desdobramento de 10 por 1 em 2026-06-10: antes dele a ação valia uns 1.000, depois uns 100.
  const grafico = { chart: { result: [{
    meta: { regularMarketPrice: 150.5, regularMarketTime: s('2026-11-24'), currency: 'USD' },
    timestamp: [s('2026-05-20'), s('2026-06-09'), s('2026-06-10'), s('2026-11-20')],
    // O gráfico já vem na escala de hoje: 1.000 antes do desdobramento aparece como 100.
    indicators: { quote: [{ close: [100, 105, 104, 150] }] },
    events: { splits: { [s('2026-06-10')]: { date: s('2026-06-10'), numerator: 10, denominator: 1, splitRatio: '10:1' } } },
  }] } };
  const desdobramentos = desdobramentosDoGrafico(grafico);
  const fechamentos = fechamentosDoGrafico(grafico);
  assert.deepEqual(desdobramentos, [{ d: '2026-06-10', fator: 10 }]);
  assert.deepEqual(precoDoGrafico(grafico), { preco: 150.5, em: '2026-11-24', moeda: 'USD' });
  assert.equal(fechamentoAte(fechamentos, '2026-06-01'), 100);
  assert.equal(fechamentoAte(fechamentos, '2026-05-01'), null);
  assert.deepEqual(alvoNaEscala(1250, '2026-05-23', { desdobramentos, fechamentos }), { alvo: 125, aj: true });
  // No próprio dia do desdobramento o Yahoo já dá o alvo novo ("Adjusts 120 -> 145").
  assert.deepEqual(alvoNaEscala(145, '2026-06-10', { desdobramentos, fechamentos }), { alvo: 145, aj: false });
  const historico = [
    linha('2026-11-20', 'Wells Fargo', 'Overweight', 'main', 'Raises', 160, 2000),
    linha('2026-06-10', 'Barclays', 'Overweight', 'main', 'Adjusts', 120, 145),
    linha('2026-05-23', 'Mizuho', 'Buy', 'main', 'Raises', 1180, 1250),
  ];
  const r = bancosDaAcao({ historico, desdobramentos, fechamentos, hoje: HOJE });
  assert.deepEqual(r.bancos.map((b) => [b.c, b.a, b.aj || 0]), [['Wells Fargo', null, 0], ['Barclays', 145, 0], ['Mizuho', 125, 1]]);
  // 2.000 contra um fechamento de 150 (13 vezes) é erro de escala, não opinião: o banco fica, sem o alvo.
  assert.equal(r.foraDeEscala.length, 1);
  assert.equal(r.foraDeEscala[0].banco, 'Wells Fargo');
});

test('o que mudou em 30 dias: elevou, rebaixou, iniciou e alvo; manter e ajustar por desdobramento não são mudança', () => {
  const historico = [
    linha('2026-11-20', 'Morgan Stanley', 'Equal-Weight', 'down', 'Lowers', 300, 250, 'Overweight'),
    linha('2026-11-18', 'Citigroup', 'Buy', 'main', 'Raises', 200, 230),
    linha('2026-11-15', 'HSBC', 'Buy', 'init', 'Announces', 0, 240, ''),
    linha('2026-11-12', 'UBS', 'Buy', 'reit', 'Maintains', 220, 220),
    linha('2026-11-10', 'Barclays', 'Overweight', 'main', 'Adjusts', 2000, 200),
    linha('2026-11-05', 'JP Morgan', 'Overweight', 'up', '', 0, 0, 'Neutral'),
    linha('2026-10-01', 'Goldman Sachs', 'Buy', 'up', 'Raises', 180, 210, 'Neutral'),
  ];
  const r = bancosDaAcao({ historico, hoje: HOJE });
  assert.deepEqual(r.mudancas, [
    { d: '2026-11-20', c: 'Morgan Stanley', tipo: 'rebaixou', de: 'Overweight', para: 'Equal-Weight', alvoDe: 300, alvoPara: 250 },
    { d: '2026-11-18', c: 'Citi', tipo: 'alvo', alvoDe: 200, alvoPara: 230 },
    { d: '2026-11-15', c: 'HSBC', tipo: 'iniciou', para: 'Buy', alvoPara: 240 },
    { d: '2026-11-05', c: 'JPMorgan', tipo: 'elevou', de: 'Neutral', para: 'Overweight' },
  ]);
  assert.equal(B.textoMudanca(r.mudancas[0]), 'rebaixou de Overweight para Equal-Weight; alvo de US$ 300 para US$ 250 (−17%)');
  assert.equal(B.textoMudanca(r.mudancas[1]), 'preço-alvo de US$ 200 para US$ 230 (+15%)');
  assert.equal(B.textoMudanca(r.mudancas[2]), 'iniciou a cobertura com Buy; alvo de US$ 240');
  assert.equal(B.textoMudanca(r.mudancas[3]), 'elevou de Neutral para Overweight');
});

test('data de Nova York: o mesmo instante pode ser outro dia em UTC', () => {
  assert.equal(dataNY(Date.parse('2026-11-25T02:00:00Z') / 1000), '2026-11-24');
});

test('a seção da página: resumo das linhas mostradas, a palavra de cada banco, dez linhas e o resto atrás do botão', () => {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dataBr = (d) => d.split('-').reverse().join('/');
  const bancos = Array.from({ length: 12 }, (_, i) => ({ c: `Banco ${i + 1}`, r: i === 0 ? 'Overweight' : 'Neutral', k: i === 0 ? 'compra' : 'neutro', d: '2026-11-20', a: 100 + i }));
  const d = { t: 'EXPL', em: HOJE, preco: 100, precoEm: HOJE, mudancasDias: 30, bancos, mudancas: [], resumo: { n: 12, compra: 1, neutro: 11, venda: 0, semClasse: 0, comAlvo: 12, alvoMed: 105.5, alvoMin: 100, alvoMax: 111, ate: '2026-11-20' } };
  const html = B.bloco(d, { e: { n: 'Exemplo Inc.', us: 'EXPL', cadastro: { bolsas: ['Nasdaq'] } }, esc, dataBr, pro: (h) => h });
  assert.match(html, /id="s-bancos"/);
  assert.match(html, /1 compra · 11 neutro · 0 venda/);
  assert.match(html, /US\$ 105,50/);
  assert.match(html, /Overweight/);
  assert.match(html, /na Nasdaq, em dólares/);
  assert.match(html, /Não é a recomendação da The Link Research/);
  assert.equal((html.match(/class="bf-mais" hidden/g) || []).length, 2);
  assert.match(html, /Ver os 12 bancos/);
  assert.equal(B.bloco({ bancos: [] }, { e: {}, esc, dataBr, pro: (h) => h }), '');
  assert.equal(B.usd(1100), 'US$ 1.100');
  assert.equal(B.usd(20.5), 'US$ 20,50');
});

test('os grandes bancos primeiro, na ordem fixa; as outras casas depois, na ordem do arquivo (a mais recente antes)', () => {
  const esc = (x) => String(x);
  const dataBr = (d) => d.split('-').reverse().join('/');
  const bancos = [
    { c: 'Rosenblatt', r: 'Buy', k: 'compra', d: '2026-11-20', a: 190 },
    { c: 'UBS', r: 'Buy', k: 'compra', d: '2026-11-10', a: 162.5 },
    { c: 'Needham', r: 'Buy', k: 'compra', d: '2026-11-01', a: 165 },
    { c: 'Goldman Sachs', r: 'Neutral', k: 'neutro', d: '2026-06-25', a: 110 },
  ];
  const { grandes, outras } = B.ordenar(bancos);
  assert.deepEqual(grandes.map((b) => b.c), ['Goldman Sachs', 'UBS']);
  assert.deepEqual(outras.map((b) => b.c), ['Rosenblatt', 'Needham']);
  const d = { t: 'EXPL', em: HOJE, preco: 100, bancos, mudancas: [], resumo: { n: 4, compra: 3, neutro: 1, venda: 0, comAlvo: 4, alvoMed: 163.75, alvoMin: 110, alvoMax: 190, ate: '2026-11-20' } };
  const html = B.bloco(d, { e: { n: 'Exemplo Inc.', us: 'EXPL' }, esc, dataBr, pro: (h) => h });
  const ordem = [...html.matchAll(/<td><b>([^<]+)<\/b><\/td>/g)].map((m) => m[1]);
  assert.deepEqual(ordem, ['Goldman Sachs', 'UBS', 'Rosenblatt', 'Needham']);
  assert.ok(html.indexOf('Grandes bancos') < html.indexOf('Goldman Sachs'));
  assert.ok(html.indexOf('Outras casas') < html.indexOf('Rosenblatt'));
  assert.match(html, /para a ação lá fora, em dólares/);
});
