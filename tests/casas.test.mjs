// Casas de análise no site (api/_casas.js e research/casas.js). Tudo FICTÍCIO: empresa, casa e relatório inventados no
// formato dos de verdade; texto de relatório de terceiro não entra no repositório.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recomendacaoConfiavel, confirmaNoTexto, casasDaEmpresa, mudancasDaEmpresa, mudancasDoMercado, manchetesDasCasas } from '../api/_casas.js';
import '../research/casas.js';

const C = globalThis.PrismaCasas;
const rel = (casa, dt, ratingBruto, rating, precoAlvo, extra = {}) => ({ casa, dt, ratingBruto, rating, precoAlvo, moeda: 'BRL', chave: `${dt}/${casa}/x.txt`, ...extra });

test('recomendação só com a palavra do cabeçalho da casa, e confirmada no texto quando há o mapa', () => {
  assert.equal(recomendacaoConfiavel(rel('Safra', '2026-11-18', 'Outperform', 'compra')), 'compra');
  // "sell" em minúscula é do meio do texto ("agreed to sell..."), não recomendação.
  assert.equal(recomendacaoConfiavel(rel('Safra', '2026-11-18', 'sell', 'venda')), null);
  assert.equal(recomendacaoConfiavel(rel('XP', '2026-11-11', 'BUY', 'compra')), 'compra', 'a XP escreve o cabeçalho em maiúsculas');
  assert.equal(recomendacaoConfiavel(rel('Casa Nova', '2026-11-11', 'Buy', 'compra')), null, 'casa sem vocabulário conferido');
  const i = rel('UBS', '2026-11-11', 'Sell', 'venda');
  assert.equal(recomendacaoConfiavel(i, { [`${i.chave}|Sell`]: false }), null);
  assert.equal(recomendacaoConfiavel(i, { [`${i.chave}|Sell`]: true }), 'venda');
  assert.equal(recomendacaoConfiavel(i, { [i.chave]: true }), null, 'confirmação de outra palavra não vale');
  assert.equal(recomendacaoConfiavel(i, {}), null, 'ainda não conferida: fica sem recomendação');
});

test('confirmação no texto: cabeçalho vale, palavra no meio de frase não', () => {
  const sell = { ratingBruto: 'Sell' };
  const neutral = { ratingBruto: 'Neutral' };
  // As três formas que enganaram o extrator em 2026 (com nomes trocados).
  assert.equal(confirmaNoTexto(sell, 'Feedback from CEO Roundtable with Sell Side Analysts\nExemplo (EXPL3) Neutral'), false);
  assert.equal(confirmaNoTexto(sell, 'Binding Agreement to Sell Foreign Asset Reinforcing Deleverage Trends'), false);
  assert.equal(confirmaNoTexto(sell, 'Sell-out rose +4.8%, with own stores up +3.8%'), false);
  assert.equal(confirmaNoTexto(neutral, 'Survey: Neutral Investor Perception, Negative Stock Reaction'), false);
  // Cabeçalhos de verdade.
  assert.equal(confirmaNoTexto(neutral, 'Ticker: EXPL3 BZ | Target Price: 2.80 (BRL) | Rating: NEUTRAL'), true);
  assert.equal(confirmaNoTexto({ ratingBruto: 'Market Perform' }, 'Brazil | Market Perform'), true);
  assert.equal(confirmaNoTexto({ ratingBruto: 'BUY' }, 'Exemplo (EXPL3) BUY'), true);
  assert.equal(confirmaNoTexto({ ratingBruto: 'Outperform' }, 'Construtora Exemplo e Incorporadora Outperform'), true);
  // A Safra escreve "Safra view. Neutral for the shares." como leitura do RESULTADO, com o quadro em Outperform.
  assert.equal(confirmaNoTexto(neutral, 'Our view. Neutral for the shares. Net income came in at BRL 1bn'), false);
  assert.equal(confirmaNoTexto({ ratingBruto: 'Outperform' }, 'We are upgrading EXPL to Outperform. Our constructive view rests on'), true);
  assert.equal(confirmaNoTexto({ ratingBruto: 'Outperform' }, 'Outperform'), true);
  assert.equal(confirmaNoTexto(sell, ''), false);
});

test('bloco da empresa: o alvo pela regra do Guia (última palavra), a recomendação pela última conferida', () => {
  const lista = [
    // mais recente primeiro, como o listaDaEmpresa devolve
    rel('BTG', '2026-11-16', null, null, null), // comentário sem nota nem alvo: não apaga a recomendação anterior
    rel('BTG', '2026-11-01', 'Buy', 'compra', 30),
    rel('UBS', '2026-11-10', 'Neutral', 'neutro', 20),
    rel('XP', '2026-11-09', 'Sell', 'venda', 5, { foraDeEscala: { razao: 0.2 } }), // alvo fora de escala: não conta
    rel('Santander', '2026-11-08', 'Outperform', 'compra', 12, { moeda: 'USD' }), // alvo em dólar: não conta
    rel('BBI', '2025-08-01', 'OUTPERFORM', 'compra', 50), // calada há mais de um ano: fora
  ];
  const confirmadas = Object.fromEntries(lista.map((i) => [`${i.chave}|${i.ratingBruto}`, true]));
  const r = casasDaEmpresa(lista, { hoje: '2026-11-24', confirmadas });
  // A linha vai pela data mais recente que ela mostra: o BTG mostra a compra de 01/11 e fica por último.
  assert.deepEqual(r.casas.map((x) => x.c), ['UBS', 'XP', 'Santander', 'BTG']);
  const btg = r.casas.find((x) => x.c === 'BTG');
  assert.equal(btg.r, 'compra', 'o comentário de 16/11 não apaga a compra de 01/11');
  assert.equal(btg.rd, '2026-11-01');
  assert.equal(btg.a, null, 'a última palavra (16/11) não tem alvo: na regra do Guia, a casa fica sem alvo');
  assert.equal(r.comAlvo, 1);
  assert.equal(r.alvoMed, 20);
  assert.deepEqual([r.compra, r.neutro, r.venda, r.n], [2, 1, 1, 4]);
});

test('mudanças: sempre com as duas datas, sem "início de cobertura", e alvo que atravessa desdobramento não conta', () => {
  const lista = [
    rel('UBS', '2026-11-18', 'Neutral', 'neutro', 4.75),
    rel('UBS', '2026-11-12', 'Sell', 'venda', 5.0),
    rel('BTG', '2026-11-16', 'Buy', 'compra', 30),
    rel('BTG', '2026-08-13', 'Neutral', 'neutro', 60),
    rel('XP', '2026-11-15', 'Buy', 'compra', 10), // primeira palavra da casa: não é estreia, é buraco do acervo
  ];
  const m = mudancasDaEmpresa(lista, { de: '2026-11-13', ate: '2026-11-19', ajustes: [{ ate: '2026-09-01' }] });
  assert.deepEqual(m.map((x) => x.casa), ['UBS', 'BTG']);
  const ubs = m[0];
  assert.deepEqual(ubs.rec, { de: 'venda', deDt: '2026-11-12', para: 'neutro', sentido: 'sobe' });
  assert.equal(ubs.alvo.variacao, -0.05);
  const btg = m[1];
  assert.equal(btg.rec.deDt, '2026-08-13');
  assert.equal(btg.alvo, undefined, 'desdobramento em 01/09, entre os dois relatórios: alvo não comparável');
  // Alvo que andou menos de 5% não é mudança.
  assert.deepEqual(mudancasDaEmpresa([rel('UBS', '2026-11-18', 'Sell', 'venda', 4.9), rel('UBS', '2026-11-12', 'Sell', 'venda', 5)], { de: '2026-11-13', ate: '2026-11-19' }), []);
  const mercado = mudancasDoMercado([{ t: 'EXPL3', n: 'Exemplo', lista }], { de: '2026-11-13', ate: '2026-11-19' });
  assert.equal(mercado[0].t, 'EXPL3');
});

test('manchetes: casa com ação de recomendação, pelos tickers do próprio título', () => {
  const itens = [
    { t: 'ABCD3', titulo: 'EXPL3: Banco Lá Fora não; JPMorgan rebaixa Exemplo para venda e corta preço-alvo', url: 'https://x/1', veiculo: 'Veículo', em: '2026-11-24' },
    { t: 'ABCD3', titulo: 'Citi eleva Exemplo (EXPL3) e Outra (OUTR3) para compra', url: 'https://x/2', veiculo: 'Veículo', em: '2026-11-23' },
    { t: 'EXPL3', titulo: 'Plano da Exemplo mostra gastos maiores, diz XP', url: 'https://x/3', veiculo: 'Veículo', em: '2026-11-24' },
    { t: 'EXPL3', titulo: 'Morgan Stanley rebaixa ações brasileiras', url: 'https://x/4', veiculo: 'Veículo', em: '2026-11-24' },
  ];
  const r = manchetesDasCasas(itens, new Set(['EXPL3', 'OUTR3']));
  assert.deepEqual(r.map((x) => [x.casa, x.ts.join(',')]), [['JPMorgan', 'EXPL3'], ['Citi', 'EXPL3,OUTR3']]);
});

test('tela: textos com as duas datas, sem o selo da equipe, e o aviso de que não é a recomendação da casa', () => {
  const brl = (v) => `R$ ${v.toFixed(2).replace('.', ',')}`;
  const m = { rec: { de: 'neutro', deDt: '2026-11-09', para: 'compra', sentido: 'sobe' }, alvo: { de: 54, deDt: '2025-11-04', para: 30, variacao: -0.4444 } };
  assert.equal(C.textoRec(m, '2026-11-24'), 'de Neutro (09/11) para Compra');
  assert.equal(C.textoAlvo(m, brl, '2026-11-24'), 'de R$ 54,00 (04/11/25) para R$ 30,00 (−44%)');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const e = { t: 'EXPL3', n: 'Exemplo', preco: 25, cs: { ate: '2026-11-16', n: 2, compra: 1, neutro: 1, venda: 0, comAlvo: 2, alvoMed: 30, alvoMin: 20, alvoMax: 40, casas: [{ c: 'BTG', r: 'compra', rd: '2026-11-16', a: 40, ad: '2026-11-16' }, { c: 'UBS', r: 'neutro', rd: '2026-11-10', a: 20, ad: '2026-11-10' }] } };
  const html = C.bloco(e, { P: { hoje: '2026-11-24', casas: { ate: '2026-11-19', mudancas: [{ t: 'EXPL3', casa: 'BTG', dt: '2026-11-16', ...m }], imprensa: [] } }, EMP: { EXPL3: e }, esc, brl, dataBr: (d) => d.split('-').reverse().join('/'), linkAcao: (t) => `#/acao/${t}`, pro: (h) => h });
  assert.match(html, /Não é a recomendação da The Link Research/);
  assert.match(html, /1 compra · 1 neutro · 0 venda/);
  assert.match(html, /\+20%/, 'alvo mediano de R$ 30 sobre R$ 25');
  assert.doesNotMatch(html, /class="rec\b|chip-v/, 'sem o selo de recomendação da equipe');
  assert.equal(C.bloco({ t: 'EXPL4', n: 'Exemplo', principal: 'EXPL3' }, { P: {}, EMP: { EXPL3: e }, esc, brl, dataBr: (d) => d, linkAcao: (t) => `#/acao/${t}`, pro: (h) => h }).includes('As casas cobrem a EXPL3'), true);
  assert.equal(C.bloco({ t: 'NADA3', n: 'Nada' }, { P: {}, EMP: {}, esc, brl, dataBr: (d) => d, linkAcao: (t) => t, pro: (h) => h }), '');
});
