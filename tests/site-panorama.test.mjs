// Testes do panorama do site público (scripts/site-panorama.mjs): o texto dos dias sem pregão na B3. Sem rede:
// turno, motivo, pacote e texto automático, com cotações sintéticas.
//
// Rodar: node --test tests/site-panorama.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnoDoPanorama, motivoSemPregao, pacotePanorama, automatico } from '../scripts/site-panorama.mjs';

const min = (h, m = 0) => h * 60 + m;
const somaDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('turno: só em dia sem pregão, manhã, tarde e noite no feriado, um por dia no fim de semana', () => {
  assert.equal(turnoDoPanorama('2026-11-19', min(11)), null, 'quinta com pregão');
  assert.equal(turnoDoPanorama('2026-11-20', min(8)), null, 'feriado antes das 8h30');
  assert.equal(turnoDoPanorama('2026-11-20', min(8, 30)), 'manha');
  assert.equal(turnoDoPanorama('2026-11-20', min(12, 59)), 'manha');
  assert.equal(turnoDoPanorama('2026-11-20', min(13, 20)), 'tarde');
  assert.equal(turnoDoPanorama('2026-11-20', min(18, 19)), 'tarde');
  assert.equal(turnoDoPanorama('2026-11-20', min(18, 20)), 'noite');
  assert.equal(turnoDoPanorama('2026-11-21', min(9, 59)), null, 'sábado antes das 10h');
  assert.equal(turnoDoPanorama('2026-11-21', min(10, 5)), 'sabado');
  assert.equal(turnoDoPanorama('2026-11-22', min(16)), null, 'domingo antes das 17h');
  assert.equal(turnoDoPanorama('2026-11-22', min(18, 20)), 'domingo');
  assert.equal(motivoSemPregao('2026-11-20'), 'Consciência Negra');
  assert.equal(motivoSemPregao('2026-11-21'), 'fim de semana');
  assert.equal(motivoSemPregao('2026-12-24'), 'Véspera de Natal');
});

// Exterior sintético: o S&P 500 e o Nasdaq de hoje, o Treasury, o dólar lá fora e o EWZ.
const ext = (dia) => [
  { s: '^GSPC', nome: 'S&P 500', casas: 0, g: 'Nova York', preco: 7033, d1: -0.02, d5: -0.051, em: `${dia}T18:36:00Z`, dia },
  { s: '^IXIC', nome: 'Nasdaq', casas: 0, g: 'Nova York', preco: 23080, d1: -0.0335, d5: -0.07, em: `${dia}T18:36:00Z`, dia },
  { s: '^TNX', nome: 'Treasury de 10 anos (taxa, %)', casas: 3, g: 'Juros e dólar lá fora', preco: 4.944, d1: -0.0214, d5: -0.03, em: `${dia}T18:21:00Z`, dia },
  { s: 'BRL=X', nome: 'Dólar negociado no exterior (R$)', casas: 4, g: 'Brasil lá fora', preco: 5.9488, d1: 0.0114, d5: 0.02, em: `${dia}T18:19:00Z`, dia },
  { s: 'EWZ', nome: 'EWZ, ETF de ações brasileiras em Nova York (US$)', casas: 2, g: 'Brasil lá fora', preco: 28.8, d1: -0.0241, d5: -0.06, em: `${dia}T18:36:00Z`, dia },
];
const ctx = {
  DIA: '2026-11-19', somaDias,
  mercado: { ibovNivel: 166376.43, ibovD1: -0.0069, usd: 5.8889, usdD1: 0.0135, di31: 15.46, di31D: 0.25, selic: 13.75,
    ibovSerie: [['2026-11-12', 171324.31], ['2026-11-13', 172457.76], ['2026-11-16', 169295.41], ['2026-11-17', 169816.64], ['2026-11-18', 167537.95], ['2026-11-19', 166376.43]] },
  empresas: {}, agenda: [{ data: '2026-11-23', hora: '08:30', pais: 'BR', titulo: 'Boletim Focus', fonte: 'BCB' }],
};

test('pacote do feriado: B3 fechada com o motivo, Treasury em pontos-base, Brasil lá fora e agenda do próximo pregão', () => {
  const { texto } = pacotePanorama({ ctx, ext: ext('2026-11-20'), gerais: [], turno: 'tarde', dia: '2026-11-20', agoraIso: '2026-11-20T18:39:00Z' });
  assert.match(texto, /Hoje não há pregão na B3: feriado nacional \(Consciência Negra\)/);
  assert.match(texto, /Wall Street/);
  assert.match(texto, /Treasury de 10 anos \(taxa, %\): 4,944 \(−11 pontos-base no dia\)/);
  assert.match(texto, /Dólar negociado no exterior \(R\$\): 5,9488 \(\+1,14% no dia\)/);
  assert.match(texto, /Ibovespa: 166\.376 pontos, −0,69% no dia/);
  assert.match(texto, /23\/11\/2026 08:30 · Brasil · Boletim Focus/);
  assert.doesNotMatch(texto, /cinco sessões/, 'a semana só no fim de semana');
});

test('pacote do sábado: a semana na B3 e as variações de cinco sessões lá fora', () => {
  const sexta = ext('2026-11-20');
  const { texto, ibovSemana } = pacotePanorama({ ctx, ext: sexta, gerais: [], turno: 'sabado', dia: '2026-11-21', agoraIso: '2026-11-21T13:05:00Z' });
  assert.match(texto, /Hoje é sábado: a B3 e as bolsas de Nova York, da Europa e da Ásia não abrem/);
  assert.match(texto, /Ibovespa de 12\/11\/2026 a 19\/11\/2026: 171\.324 para 166\.376 pontos, −2,89% em cinco pregões/);
  assert.match(texto, /S&P 500: 7\.033 \(−2,00% em 20\/11\/2026, −5,10% em cinco sessões\), fechamento de 20\/11\/2026/);
  assert.ok(Math.abs(ibovSemana - (166376.43 / 171324.31 - 1)) < 1e-9);
});

test('texto automático: manchete com o S&P 500 e o dólar no feriado, a semana no sábado', () => {
  const f = automatico({ ext: ext('2026-11-20'), dia: '2026-11-20', turno: 'tarde', ibovSemana: null, ctx });
  assert.equal(f.titulo, 'S&P 500 cai 2,0% e o dólar vai a R$ 5,95 no exterior com a B3 fechada no feriado');
  assert.match(f.linhaFina, /^A B3 não abre nesta sexta, feriado de Consciência Negra\./);
  assert.ok(f.corpo.length >= 3);
  assert.ok(!f.corpo.join(' ').includes('Treasury'), 'taxa não sai em % na lista do automático');
  const s = automatico({ ext: ext('2026-11-20'), dia: '2026-11-21', turno: 'sabado', ibovSemana: -0.0289, ctx });
  assert.equal(s.titulo, 'Ibovespa cai 2,9% na semana; S&P 500 caiu 5,1% em cinco sessões');
  assert.match(s.linhaFina, /O próximo pregão da B3 é na segunda, 23\/11\/2026\.$/);
});

test('texto automático leva os fatos do dia das manchetes, com o link, e as fotos pelo assunto delas', () => {
  const gerais = [
    { titulo: 'Bolsas de NY ampliam perdas', url: 'https://exemplo.com/a', fonte: 'Valor', em: '2026-11-20T14:52:00Z', resumo: 'As bolsas de Nova York ampliaram as perdas.' },
    { titulo: 'Cook pede urgência no Fed', url: 'https://exemplo.com/b', fonte: 'Money Times', em: '2026-11-20T18:18:00Z', resumo: '' },
    { titulo: 'Petróleo cai', url: 'https://exemplo.com/c', fonte: 'Valor', em: '2026-11-20T11:32:00Z' },
    { titulo: 'Quarta manchete', url: 'https://exemplo.com/d', fonte: 'Valor', em: '2026-11-20T10:00:00Z' },
  ];
  const f = automatico({ ext: ext('2026-11-20'), dia: '2026-11-20', turno: 'tarde', ibovSemana: null, ctx, gerais });
  assert.equal(f.destaques.length, 3);
  assert.equal(f.destaques[0].fontes[0].url, 'https://exemplo.com/a');
  assert.equal(f.destaques[0].texto, 'As bolsas de Nova York ampliaram as perdas.');
  assert.deepEqual(f.fotos, ['wall-street', 'wall-street-placa', 'fed'], 'bolsas de NY, depois o Fed');
  assert.equal(f.capaKicker, 'LÁ FORA');
  // Sem manchete: Wall Street no feriado, a bolsa no fim de semana.
  assert.equal(automatico({ ext: ext('2026-11-20'), dia: '2026-11-20', turno: 'tarde', ibovSemana: null, ctx }).fotos[0], 'wall-street');
  assert.equal(automatico({ ext: ext('2026-11-20'), dia: '2026-11-21', turno: 'sabado', ibovSemana: -0.0289, ctx }).fotos[0], 'bolsa');
});
