// Motor de alertas da Minha Carteira (scripts/_alertas.mjs). Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { papeisDaCarteira, mudancasDoGuia, alertasDoDia, fotoDoGuia } from '../scripts/_alertas.mjs';

test('papéis em carteira: compra menos venda, sem o que zerou', () => {
  const dados = { v: 5, lancamentos: [
    { t: 'AAAA3', tipo: 'inicial', qtd: 100 }, { t: 'AAAA3', tipo: 'venda', qtd: 40 },
    { t: 'BBBB4', tipo: 'compra', qtd: 10 }, { t: 'BBBB4', tipo: 'venda', qtd: 10 },
    { t: 'cccc11', tipo: 'compra', qtd: 5 }, { t: 'x', tipo: 'compra', qtd: 5 }, { t: 'DDDD3', tipo: 'compra', qtd: 0 },
  ], rf: [{ id: 'rf1' }] };
  assert.deepEqual(papeisDaCarteira(dados), ['AAAA3', 'CCCC11']);
  assert.deepEqual(papeisDaCarteira(null), []);
  assert.deepEqual(papeisDaCarteira({ lancamentos: 'x' }), []);
});

test('mudanças do Guia: recomendação e alvo, com limiar', () => {
  const antes = { AAAA3: { rec: 'compra', alvo: 10 }, BBBB4: { rec: 'neutro', alvo: 20 }, CCCC3: { rec: 'venda', alvo: null }, EEEE3: { rec: 'compra', alvo: 5 } };
  const agora = { AAAA3: { rec: 'neutro', alvo: 10.02 }, BBBB4: { rec: 'neutro', alvo: 22 }, DDDD3: { rec: 'compra', alvo: 8 }, EEEE3: { rec: 'compra', alvo: null } };
  assert.deepEqual(mudancasDoGuia(antes, agora), [
    { t: 'AAAA3', tipo: 'recomendacao', de: 'compra', para: 'neutro' },
    { t: 'BBBB4', tipo: 'alvo', de: 20, para: 22 },
    { t: 'CCCC3', tipo: 'recomendacao', de: 'venda', para: null },
    { t: 'DDDD3', tipo: 'alvo', de: null, para: 8 },
    { t: 'DDDD3', tipo: 'recomendacao', de: null, para: 'compra' },
    { t: 'EEEE3', tipo: 'alvo', de: 5, para: null },
  ]);
  assert.deepEqual(mudancasDoGuia(agora, agora), []);
});

const empresas = {
  AAAA3: { preco: 10.5, ret: { d1: 0.06 }, cvm: [{ dt: '2026-11-24', h: '19:00', cat: 'Fato relevante', assunto: 'Aquisição', link: 'https://exemplo/1' }, { dt: '2026-11-24', cat: 'Comunicado' }, { dt: '2026-11-23', cat: 'Fato relevante' }] },
  BBBB4: { preco: 30, ret: { d1: 0.01 }, cvm: [] },
  ZZZZ3: { preco: 50, ret: { d1: 0.2 }, cvm: [{ dt: '2026-11-24', cat: 'Fato relevante' }] },
};
const proventos = [
  { t: 'AAAA3', dataCom: '2026-11-24', pagamento: '2026-12-10', valor: 0.35, tipo: 'DIVIDENDO' },
  { t: 'BBBB4', dataCom: '2026-11-25', valor: 0.5, tipo: 'JCP' },
  { t: 'BBBB4', dataCom: '2026-12-20', valor: 0.5, tipo: 'DIVIDENDO' },
  { t: 'ZZZZ3', dataCom: '2026-11-24', valor: 1, tipo: 'DIVIDENDO' },
];

test('alertas do dia: só dos papéis em carteira, na ordem dos tipos', () => {
  const guiaAntes = { AAAA3: { rec: 'neutro', alvo: 10.4 }, BBBB4: { rec: 'compra', alvo: 40 }, ZZZZ3: { rec: 'compra', alvo: 60 } };
  const guiaAgora = { AAAA3: { rec: 'compra', alvo: 10.4 }, BBBB4: { rec: 'compra', alvo: 36 }, ZZZZ3: { rec: 'venda', alvo: 40 } };
  const r = alertasDoDia({ papeis: ['AAAA3', 'BBBB4'], guiaAntes, guiaAgora, empresas, proventos, dia: '2026-11-24', proximoPregao: '2026-11-25' });
  assert.deepEqual(r.map((a) => `${a.tipo}:${a.t}`), ['recomendacao:AAAA3', 'alvo:BBBB4', 'alvo-atingido:AAAA3', 'fato-relevante:AAAA3', 'data-com:AAAA3', 'data-com:BBBB4']);
  assert.match(r[0].texto, /de Neutro para Compra/);
  assert.match(r[1].texto, /reduziu o preço-alvo de BBBB4: de R\$ 40,00 para R\$ 36,00/);
  assert.match(r[2].texto, /alcançou o preço-alvo/);
  assert.equal(r[3].assunto, 'Aquisição');
  assert.match(r[4].texto, /Hoje é o último dia .* R\$ 0,35 por ação em dividendo, pago em 10\/12/);
  assert.match(r[5].texto, /O próximo pregão .* JCP/);
  // O que é da equipe vem marcado como pago; fato oficial, não.
  assert.deepEqual(r.map((a) => a.pago), [true, true, true, false, false, false]);
  // Nada do papel que não está na carteira.
  assert.ok(!JSON.stringify(r).includes('ZZZZ3'));
});

test('sem o Guia anterior não há alerta de mudança; alvo já passado ontem não repete', () => {
  const guiaAgora = { AAAA3: { rec: 'compra', alvo: 9 }, BBBB4: { rec: 'compra', alvo: 36 } };
  const r = alertasDoDia({ papeis: ['AAAA3', 'BBBB4'], guiaAntes: null, guiaAgora, empresas, proventos: [], dia: '2026-11-24' });
  // AAAA3 fechou ontem a 9,91, já acima do alvo de 9: não cruzou hoje.
  assert.deepEqual(r.map((a) => a.tipo), ['fato-relevante']);
  assert.deepEqual(alertasDoDia({}), []);
});

test('foto do Guia guarda só recomendação e alvo', () => {
  assert.deepEqual(fotoDoGuia({ AAAA3: { livro: 'acoes', rec: 'compra', alvo: 15, potencial: 0.5, faixa: 'Bancos' }, BBBB4: { livro: 'acoes', rec: null, alvo: null }, CCCC3: null }), { AAAA3: { rec: 'compra', alvo: 15 } });
});
