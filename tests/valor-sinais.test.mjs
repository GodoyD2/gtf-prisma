// Sistema de valor: sinais das casas, trimestre, sensibilidade a juros e dólar (api/_valor-sinais.js)
// e a conferência dos números da leitura dos relatórios (api/_valor-leitura.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { sinaisDasCasas, trimestreRecente, sensibilidade, regressao, menosDias } from '../api/_valor-sinais.js';
import { conferir, valoresDoTexto, trechoDoRelatorio } from '../api/_valor-leitura.js';

const perto = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
const HOJE = '2026-11-12';

// Registro do acervo, do mais recente ao mais antigo, como o `listaDaEmpresa` devolve.
const item = (casa, dt, extra = {}) => ({ casa, dt, tipo: 'empresa', chave: `${dt}/${casa}.txt`, alvo: `Empresa - ${casa}`, moeda: 'BRL', ...extra });

test('consenso pela última recomendação e pelo último alvo de cada casa; nota sem recomendação não apaga', () => {
  const lista = [
    item('Itaú BBA', '2026-10-30'), // comentário sem recomendação nem alvo
    item('BTG', '2026-10-21', { rating: 'compra', precoAlvo: 42 }),
    item('Itaú BBA', '2026-10-08', { rating: 'compra' }),
    item('UBS', '2026-10-08', { rating: 'neutro', precoAlvo: 40 }),
    item('Safra', '2025-08-01', { rating: 'venda', precoAlvo: 20 }), // mais de 12 meses: fora
  ];
  const s = sinaisDasCasas(lista, { hoje: HOJE, preco: 30 });
  assert.equal(s.consenso.casas, 3);
  assert.equal(s.consenso.compra, 2);
  assert.equal(s.consenso.neutro, 1);
  assert.equal(s.consenso.venda, 0);
  perto(s.consenso.alvoMediano, 41);
  perto(s.consenso.upside, 41 / 30 - 1, 1e-4);
});

test('revisão é por casa: a palavra de hoje contra a do começo da janela, e quem é novo não conta', () => {
  const inicio = menosDias(HOJE, 90);
  assert.equal(inicio, '2026-08-14');
  const proj = (eps, lucro) => ({ 2027: { eps, lucro, projetado: true, moedaEps: 'BRL' } });
  const lista = [
    item('BTG', '2026-10-21', { rating: 'compra', precoAlvo: 45, projecoes: proj(4.4, 1100) }),
    item('Santander', '2026-10-09', { rating: 'compra', precoAlvo: 50, projecoes: proj(3.6, 900) }),
    item('BTG', '2026-07-10', { rating: 'compra', precoAlvo: 50, projecoes: proj(4.0, 1000) }),
    item('Santander', '2026-06-01', { rating: 'compra', precoAlvo: 50, projecoes: proj(4.0, 1000) }),
    item('XP', '2026-10-01', { rating: 'compra', precoAlvo: 80, projecoes: proj(9, 2000) }), // casa nova: sem palavra anterior
  ];
  const s = sinaisDasCasas(lista, { hoje: HOJE, preco: 30 });
  // Alvo: BTG 50 -> 45 (-10%), Santander 50 -> 50 (0%); mediana -5%.
  assert.equal(s.alvo.casas, 2);
  perto(s.alvo.variacao, -0.05);
  // Lucro de 2027 pelo lucro (as duas palavras têm): BTG +10%, Santander -10%; mediana 0.
  assert.equal(s.lucroSeguinte.casas, 2);
  perto(s.lucroSeguinte.variacao, 0);
  assert.equal(s.lucroSeguinte.sobe, 1);
  assert.equal(s.lucroSeguinte.desce, 1);
});

test('revisão grande demais é troca de base e fica fora da mediana; LPA em outra base é barrado', () => {
  const proj = (eps, pe) => ({ 2027: { eps, pe, projetado: true, moedaEps: 'BRL' } });
  const lista = [
    item('UBS', '2026-10-21', { projecoes: proj(4.0, null) }),
    item('UBS', '2026-07-01', { projecoes: proj(1.0, null) }), // +300%: troca de base
    // LPA vezes P/E da própria casa longe do preço da data: outra base, nem entra.
    item('BTG', '2026-10-21', { precoNaData: 30, projecoes: proj(0.8, 10) }),
    item('BTG', '2026-07-01', { precoNaData: 30, projecoes: proj(3.0, 10) }),
  ];
  const s = sinaisDasCasas(lista, { hoje: HOJE });
  assert.equal(s.lucroSeguinte.casas, 0);
  assert.equal(s.lucroSeguinte.descartadas, 1);
});

test('mudanças de recomendação na janela, com o sentido', () => {
  const lista = [
    item('UBS', '2026-10-08', { rating: 'neutro' }),
    item('Safra', '2026-09-20', { rating: 'compra' }),
    item('UBS', '2026-08-01', { rating: 'compra' }),
    item('Safra', '2026-05-02', { rating: 'neutro' }),
  ];
  const s = sinaisDasCasas(lista, { hoje: HOJE });
  assert.deepEqual(s.mudancas.map((m) => `${m.casa}:${m.de}>${m.para}:${m.sentido}`), ['UBS:compra>neutro:desce', 'Safra:neutro>compra:sobe']);
});

test('trimestre contra o mesmo trimestre do ano anterior, com prejuízo e virada marcados', () => {
  const q = (fim, lucro, receita, extra = {}) => ({ fim, mesesDoFluxo: 3, tipo: 'ITR', lucroLiquido: lucro, lucroControladores: lucro, lucroNaoControladores: 0, receita, margemEbitda: 0.2, ...extra });
  const t = trimestreRecente([q('2025-09-30', 100, 1000), q('2026-06-30', 90, 1100), q('2026-09-30', 80, 1200)], { hoje: HOJE });
  assert.equal(t.periodo, '3T26');
  perto(t.lucroVar, -0.2);
  perto(t.receitaVar, 0.2);
  assert.equal(t.diasDesdeOFim, 43);
  const p = trimestreRecente([q('2025-09-30', 100, 1000), q('2026-09-30', -5, 900)], { hoje: HOJE });
  assert.equal(p.sinal, 'prejuizo');
  const v = trimestreRecente([q('2025-09-30', -10, 1000), q('2026-09-30', 50, 900)], { hoje: HOJE });
  assert.equal(v.sinal, 'virouLucro');
  assert.equal(v.lucroVar, null);
});

test('regressão de dois fatores recupera os coeficientes de uma série sem ruído', () => {
  const x1 = []; const x2 = []; const y = [];
  for (let i = 0; i < 60; i++) {
    const a = Math.sin(i) * 0.3;
    const b = Math.cos(i * 1.7) * 0.02;
    x1.push(a); x2.push(b); y.push(0.001 - 0.07 * a - 0.5 * b + (i % 2 ? 1e-6 : -1e-6));
  }
  const r = regressao(y, x1, x2);
  perto(r.b[1], -0.07, 1e-4);
  perto(r.b[2], -0.5, 1e-3);
  assert.ok(r.r2 > 0.999);
});

test('sensibilidade semanal: pega o último fechamento de cada semana e ignora salto de evento', () => {
  // 120 semanas de dias úteis; o papel cai 6% por ponto de juros e 0,5 x o retorno do dólar.
  const datas = []; const pre5 = []; const usd = []; const d = []; const c = [];
  let juros = 14; let dolar = 5; let preco = 20;
  const inicio = Date.parse('2024-01-01T12:00:00Z');
  for (let k = 0; k < 120 * 7; k++) {
    const dia = new Date(inicio + k * 864e5);
    const dow = dia.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = dia.toISOString().slice(0, 10);
    if (dow === 5) {
      const dj = Math.sin(k / 7) * 0.2;
      const du = Math.cos(k / 5) * 0.01;
      juros += dj; dolar *= Math.exp(du);
      preco *= Math.exp(-0.06 * dj - 0.5 * du);
    }
    datas.push(iso); pre5.push(juros); usd.push(dolar);
    d.push(iso); c.push(preco);
  }
  const s = sensibilidade({ d, c }, { diario: { datas, pre5, usd } }, { minimo: 60 });
  perto(s.juros.beta, -0.06, 1e-3);
  perto(s.dolar.beta, -0.5, 1e-2);
  assert.ok(s.semanas >= 100);
  // Um desdobramento não ajustado (preço cai 90% num dia) não entra.
  const c2 = c.map((v, i) => (i > 300 ? v / 10 : v));
  const s2 = sensibilidade({ d, c: c2 }, { diario: { datas, pre5, usd } }, { minimo: 60 });
  perto(s2.juros.beta, -0.06, 1e-3);
});

test('conferência: número das fontes passa nos dois formatos; número inventado derruba a frase', () => {
  const fontes = 'Net income of R$1,231 mn (+23% y/y), ROE of 73.0%. Target Price R$42.00. Lucro do 3T26: R$ 314 mi.';
  const analise = {
    veredito: 'compra', confianca: 'alta',
    tese: 'Lucro de R$ 1.231 mi e ROE de 73,0%. Alvo de R$ 42,00.',
    porQueEstaBarata: 'O lucro cresceu 23%. A margem foi de 31,5%.',
    oQueOTrimestreMostrou: 'Lucro de R$ 314 mi no 3T26, com 2 casas comentando.',
    oQueAsCasasDizem: '', jurosEDolar: '', gatilhoDeEntrada: '', gatilhoDeSaida: '',
    riscos: ['Distratos acima de 15% das vendas'], sinaisDeArmadilha: [],
    fontes: [{ casa: 'BTG', data: '21/10/2026', trecho: 'Net income of R$1,231 mn (+23% y/y)' }, { casa: 'BTG', data: '21/10/2026', trecho: 'frase que não existe no relatório' }],
  };
  const { analise: a, conferencia } = conferir(analise, fontes);
  assert.equal(a.tese, 'Lucro de R$ 1.231 mi e ROE de 73,0%. Alvo de R$ 42,00.');
  assert.equal(a.porQueEstaBarata, 'O lucro cresceu 23%.', 'a margem de 31,5% não está nas fontes');
  assert.equal(a.oQueOTrimestreMostrou, 'Lucro de R$ 314 mi no 3T26, com 2 casas comentando.');
  assert.deepEqual(a.riscos, [], '15% não está nas fontes');
  assert.equal(a.fontes.length, 1);
  assert.equal(conferencia.fontesRecusadas, 1);
  assert.equal(conferencia.removidas.length, 2);
  assert.ok(valoresDoTexto('1.85').includes(1.85) && valoresDoTexto('1.85').includes(185));
});

test('recorte do relatório: começo do texto mais os parágrafos de resultado e risco', () => {
  const longo = `${'Tese principal. '.repeat(400)}\n\n${'Paragrafo neutro sobre o clima e a paisagem da cidade. '.repeat(3)}\n\n${'O lucro do 3T26 caiu e a margem piorou com o guidance cortado. '.repeat(3)}`;
  const t = trechoDoRelatorio(longo, 3000);
  assert.ok(t.length <= 3000 + 20);
  assert.ok(t.includes('guidance cortado'));
  assert.ok(!t.includes('clima e a paisagem'));
});
