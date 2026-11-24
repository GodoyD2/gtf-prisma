// A recomendação do acervo sell side lida do quadro da casa (scripts/_sellside-recomendacao.mjs). Tudo FICTÍCIO: empresa,
// ticker e texto inventados no formato dos relatórios de verdade; texto de relatório de terceiro não entra no repositório.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recomendacaoDoQuadro, normalizarRating, tickersDoNome, NOTA_PELO_EXTRATOR } from '../scripts/_sellside-recomendacao.mjs';

const ler = (casa, texto, tickers, nome) => recomendacaoDoQuadro(casa, texto, { tickers, nome });
const palavra = (casa, texto, tickers) => ler(casa, texto, tickers).ratingBruto;

test('a palavra no meio da frase não é recomendação; o quadro é', () => {
  // As formas que enganaram o extrator em 2026, com nomes trocados.
  const safra = "What's new? Exemplo has agreed to sell its asset management arm to a global firm.\nEXPL3\nRating Outperform\nLocal price BRL 36.24\nTarget price BRL 50.00";
  assert.deepEqual(ler('Safra', safra), { rating: 'compra', ratingBruto: 'Outperform' });
  const xp = 'Exemplo (EXPL3)\nNew Team, New Priorities\nNotes from a Meeting with Sell Side Analysts\n' +
    'unlock growth and improve customer experience rather than as a cost-        Exemplo (EXPL3)              Neutral\n' +
    '                                                                            Target Price (R$/sh.)        16.0';
  assert.deepEqual(ler('XP', xp), { rating: 'neutro', ratingBruto: 'Neutral' });
  const ubs = 'Sell-out grew 5% in the quarter\n12-month rating Neutral *\n12m price target R$27.00\nRIC: EXPL3.SA BBG: EXPL3 BZ';
  assert.deepEqual(ler('UBS', ubs), { rating: 'neutro', ratingBruto: 'Neutral' });
  // Sem quadro, não há nota: a XP não escreve nenhuma numa nota curta, e a enquete não é recomendação.
  assert.equal(palavra('XP', 'Agreement to Sell a Foreign Unit Helps Deleveraging\nSHORT NOTE'), null);
  assert.equal(palavra('XP', 'Investor Poll: Neutral Perception, Weak Stock Reaction'), null);
  // Minúscula do meio do texto e aviso legal do fim também não.
  assert.equal(palavra('Safra', 'we would buy the dip, and investors may sell into strength'), null);
});

test('Safra: "Neutral for the shares" é a leitura do resultado, e vale o quadro', () => {
  const t = 'Safra view. Neutral for the shares. Net income came in slightly below our estimate.\nEXPL\nRating Outperform\nLocal price USD 10.00';
  assert.equal(palavra('Safra', t), 'Outperform');
  assert.equal(palavra('Safra', 'Our take. Neutral for Exemplo. The month had fewer business days'), null);
});

test('Safra: sigla, nota na linha de baixo, português e relatório de duas empresas', () => {
  assert.deepEqual(ler('Safra', 'EXPL3\nRating OP\nLocal price BRL 6.57'), { rating: 'compra', ratingBruto: 'Outperform' }, 'a sigla por extenso');
  assert.deepEqual(ler('Safra', 'Rating: N 12M TP: BRL 4.20'), { rating: 'neutro', ratingBruto: 'Neutral' });
  assert.equal(palavra('Safra', 'Rating      Current price BRL 52.29\n                      Outperform'), 'Outperform');
  assert.equal(palavra('Safra', '      Rating      Outperform      26E      27E      28E      Mkt cap      BRL 44.5 bn'), 'Outperform');
  // O quadro traz o papel negociado; o acervo pode chamar a empresa pelo emissor que não negocia (BTGH para BPAC11).
  // Quem chama passa os dois (sellside.mjs, pela PAPEL_DA_EMPRESA); com um só, o quadro parece de outra empresa.
  assert.equal(palavra('Safra', 'EXPL11\nRating Outperform', ['EXHO', 'EXPL11']), 'Outperform');
  assert.equal(palavra('Safra', 'EXPL11\nRating Outperform', ['EXHO']), null);
  assert.deepEqual(ler('Safra', 'da média histórica e abaixo de seus pares.        Recomendação        Compra'), { rating: 'compra', ratingBruto: 'Compra' });
  // Dois quadros com notas diferentes: vale o do papel do relatório, e sem saber qual é, nenhum.
  const dois = 'AAAA3\nRating Outperform\nLocal price BRL 5.97\nBBBB3\nRating Neutral\nLocal price BRL 5.60';
  assert.equal(palavra('Safra', dois, ['BBBB']), 'Neutral');
  assert.equal(palavra('Safra', dois, ['AAAA3']), 'Outperform');
  assert.equal(palavra('Safra', dois), null);
  assert.equal(palavra('Safra', dois, ['CCCC']), null, 'arquivo com o nome de outra empresa: nem um nem outro');
  // O anúncio de mudança no começo vence o quadro que ficou com a nota velha, mas só o do próprio papel.
  assert.equal(palavra('Safra', 'Model update: Upgrade to Outperform. New target price.\nEXPL3\nRating Neutral\nLocal price BRL 11.58'), 'Outperform');
  assert.equal(palavra('Safra', 'Upgrading EXPL to Outperform\nEXPL3\nRating Neutral', ['EXPL']), 'Outperform');
  assert.equal(ler('Safra', 'We are upgrading Exemplo & Co to Outperform\nEXPL3\nRating Neutral', ['EXPL'], 'Exemplo & Co').ratingBruto, 'Outperform', 'o nome do arquivo');
  assert.equal(palavra('Safra', 'Safra on Staples - Update: upgrading OUTR to Outperform\nTicker Rating Target price\nEXPL4 N 9.5 10.5 -9% 6.0', ['EXPL']), 'Neutral', 'o anúncio era de outra empresa');
  assert.equal(palavra('Safra', 'Upgrade to Outperform\nAAAA3\nRating Outperform\nBBBB3\nRating Neutral', ['BBBB']), 'Neutral', 'com quadros de duas empresas, o anúncio pode ser de qualquer uma');
  // A etiqueta dos diários: só a do próprio papel.
  const diario = '• Exemplo Um (EXUM3; Outperform; TP BRL 26.0) announced a buyback\n• Exemplo Dois (EXDO3; Neutral; TP BRL 12.0) focuses on stores';
  assert.equal(palavra('Safra', diario, ['EXDO']), 'Neutral');
  assert.equal(palavra('Safra', diario), null);
});

test('XP: o quadro acima do preço-alvo, o ticker entre parênteses e os blocos do setorial', () => {
  assert.equal(palavra('XP', 'leaving limited scope for a re-rating.\nEXPL3 Neutral\nTarget Price (R$/shr.) 15.0'), 'Neutral');
  assert.equal(palavra('XP', 'Banco Exemplo Neutral\nTarget Price (R$/shr.) 21.0'), 'Neutral');
  // O ticker na coluna do nome, e o quadro de um par mais abaixo: vale o do papel.
  const comPar = 'a long text in the left column here. Exemplo     Exemplo (EXPL3)       Neutral\n           Target Price (R$/sh.)     R$ 60.00\n' +
    'and other text here                         Outra (OUTR4)          Buy\n           Target Price (R$/sh.)     R$ 12.00';
  assert.equal(palavra('XP', comPar, ['EXPL3']), 'Neutral');
  assert.equal(palavra('XP', comPar, ['OUTR']), 'Buy');
  assert.deepEqual(ler('XP', 'Grupo Exemplo (EXPL3) BUY'), { rating: 'compra', ratingBruto: 'BUY' });
  assert.equal(palavra('XP', 'Rating Neutral\nTarget Price R$ 20.00'), 'Neutral');
  // Setorial com várias empresas, salvo com o nome de cada uma: o bloco do próprio papel, mesmo longe do começo, e
  // nunca o bloco de outra empresa (era assim que a Renner recebia a nota da Magazine Luiza).
  const setorial = 'Exemplo Um (EXUM3)\nNeutral; TP R$7.50\n' + 'texto da análise. '.repeat(1500) + '\nExemplo Dois (EXDO3)\nBuy; TP R$20.00\n' +
    'Disclaimer. Buy: expected return above the benchmark. Neutral: in line. Sell: below.';
  assert.equal(palavra('XP', setorial, ['EXDO']), 'Buy');
  assert.equal(palavra('XP', setorial, ['EXUM']), 'Neutral');
  assert.equal(palavra('XP', setorial, ['EXTR']), null, 'nenhum bloco da empresa do arquivo');
  assert.equal(palavra('XP', setorial), 'Neutral', 'sem saber a empresa, só o começo do texto vale');
  // Quadro da Safra com o ticker de fora da B3 ("XP", da XP Inc.) não contradiz o papel deduzido do nome.
  assert.equal(palavra('Safra', 'XP\nRating Outperform\nLocal price USD 14.78', ['XPBR']), 'Outperform');
  // A tabela de cobertura lista os pares: só a linha do papel, e só sem quadro.
  const tabela = 'Price Upside Rec. Exemplo EXPL4 R$ 25.26 R$ 32.00 27% Buy EBITDA\nOutra OUTR5 R$ 4.97 R$ 6.00 21% Neutral 2,464';
  assert.equal(palavra('XP', tabela, ['EXPL']), 'Buy');
  assert.equal(palavra('XP', tabela), null);
});

test('UBS, Morgan Stanley e Santander', () => {
  assert.equal(palavra('UBS', 'Net income miss          12-month rating (UR)          Buy *'), 'Buy', 'em revisão, a nota continua a palavra');
  assert.equal(palavra('UBS', 'Neutral quarter, with a message of discipline\n12-month rating Buy'), 'Buy');
  assert.equal(palavra('UBS', 'Valuation:Buy rating; PT of R$4.9/sh'), 'Buy', 'sem quadro, a frase da casa');
  assert.deepEqual(ler('Morgan Stanley', '                 Stock Rating            Equal-weight\n   Industry View      In-Line'), { rating: 'neutro', ratingBruto: 'Equal-weight' });
  assert.equal(palavra('Morgan Stanley', 'we see the stock as a sell-side favorite'), null);
  // Santander: o título não conta, a palavra do quadro sim.
  assert.equal(palavra('Santander', 'Exemplo\nNeutral Monthly Traffic Data\nFlashNote\nOutperform\nCurrent Price R$15.00\nBBG EXPL3 BZ'), 'Outperform');
  assert.equal(palavra('Santander', 'Exemplo\nClient Trims Its Order Book; Mostly Neutral\nDevelopment\nOutperform'), 'Outperform');
  assert.equal(palavra('Santander', '   Exemplo          Neutral'), 'Neutral');
  assert.equal(palavra('Santander', 'Exemplo\nClient Trims Its Order Book; Mostly Neutral'), null);
});

test('a frase da casa só vale sem quadro, no começo do texto e se todas concordarem', () => {
  assert.equal(palavra('XP', 'domestic demand. We therefore reiterate our Neutral view on EXPL4.'), 'Neutral');
  assert.equal(palavra('XP', 'Upgrade from Neutral to Buy on valuation'), 'Buy', 'a nota nova, não a velha');
  assert.equal(palavra('Santander', 'Momentum Builds; Upgrading to Outperform'), 'Outperform');
  assert.equal(palavra('XP', 'Keep our Neutral. Other company: keep our Buy.'), null, 'duas notas, nenhuma');
  assert.equal(palavra('XP', 'texto. '.repeat(1500) + 'We reiterate our Buy rating.'), null, 'longe do começo é sobre os pares');
  assert.equal(palavra('Safra', 'Iniciamos a cobertura da Exemplo (EXPL3) com recomendação Compra.'), 'Compra');
  // Quadro ambíguo não vira frase de outro trecho.
  assert.equal(palavra('Safra', 'We maintain our Outperform rating.\nAAAA3\nRating Outperform\nBBBB3\nRating Neutral'), null);
});

test('casa sem leitor próprio: só a palavra junto de um rótulo', () => {
  assert.equal(palavra('Casa Nova', 'Ticker: EXPL3 | Rating: Buy'), 'Buy');
  assert.equal(palavra('Casa Nova', 'Exemplo (EXPL3) Neutral'), 'Neutral');
  assert.equal(palavra('Casa Nova', 'investors would buy the shares and sell the bonds'), null);
  assert.ok(NOTA_PELO_EXTRATOR.has('BTG') && NOTA_PELO_EXTRATOR.has('BBI') && NOTA_PELO_EXTRATOR.has('Itaú BBA'));
});

test('normalização e tickers do nome do arquivo', () => {
  assert.equal(normalizarRating('Equal-weight'), 'neutro', 'o hífen do Morgan Stanley');
  assert.equal(normalizarRating('Market Perform'), 'neutro');
  assert.equal(normalizarRating('OUTPERFORM'), 'compra');
  assert.equal(normalizarRating('Under review'), null);
  assert.deepEqual(tickersDoNome('Exemplo (EXPL) e Outra'), ['EXPL']);
  assert.deepEqual(tickersDoNome('EXPL3'), ['EXPL3']);
  assert.deepEqual(tickersDoNome('Exemplo Participações'), []);
});
