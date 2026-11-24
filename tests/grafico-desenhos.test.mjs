// Régua de medida e geometria da camada de desenho do gráfico avançado (research/grafico-avancado.js): as contas
// puras, que o arquivo deixa em globalThis.PrismaGraficoDesenho. Dado fictício e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/grafico-avancado.js';

const D = globalThis.PrismaGraficoDesenho;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);

test('dias corridos em UTC: virada de mês, ano bissexto e ordem invertida', () => {
  assert.equal(D.diasEntre('2026-05-21', '2026-11-19'), 182);
  assert.equal(D.diasEntre('2024-02-28', '2024-03-01'), 2);   // 2024 é bissexto
  assert.equal(D.diasEntre('2026-02-28', '2026-03-01'), 1);
  assert.equal(D.diasEntre('2026-11-19', '2026-05-21'), -182);
  assert.equal(D.diasEntre('2026-11-19', '2026-11-19'), 0);
  // Horário de verão lá fora não muda a conta: as duas datas são lidas à meia-noite UTC.
  assert.equal(D.diasEntre('2026-03-07', '2026-03-09'), 2);
});

test('medida: variação em preço e em % do ponto de partida, velas e dias, com sinal de a para b', () => {
  // O exemplo do dono: de 22,90 em 21/05/2026 a 18,15 em 19/11/2026, 123 pregões depois.
  const m = D.medir({ d: '2026-05-21', p: 22.9, i: 10 }, { d: '2026-11-19', p: 18.15, i: 133 });
  perto(m.abs, -4.75); perto(m.pct, (18.15 / 22.9 - 1) * 100);
  assert.equal(m.sobe, false); assert.equal(m.velas, 123); assert.equal(m.dias, 182);
  // Para cima, e medindo para trás no tempo: o % é sempre do primeiro ponto para o segundo.
  const s = D.medir({ d: '2026-11-19', p: 18.15, i: 133 }, { d: '2026-05-21', p: 22.9, i: 10 });
  perto(s.pct, (22.9 / 18.15 - 1) * 100); assert.equal(s.sobe, true); assert.equal(s.velas, -123); assert.equal(s.dias, -182);
  // Mesmo ponto: zero, e conta como "sobe" (o rótulo nasce verde, sem sinal).
  const z = D.medir({ d: '2026-05-21', p: 22.9, i: 10 }, { d: '2026-05-21', p: 22.9, i: 10 });
  assert.deepEqual([z.abs, z.pct, z.sobe, z.velas, z.dias], [0, 0, true, 0, 0]);
  // Sem preço de partida positivo não há variação percentual.
  assert.equal(D.medir({ d: '2026-05-21', p: 0, i: 1 }, { d: '2026-05-22', p: 5, i: 2 }), null);
  assert.equal(D.medir({ d: '2026-05-21', p: NaN, i: 1 }, { d: '2026-05-22', p: 5, i: 2 }), null);
  assert.equal(D.medir(null, { d: '2026-05-22', p: 5, i: 2 }), null);
  // Sem índice de vela (ponto fora do histórico) fica só o preço.
  assert.equal(D.medir({ d: '2026-05-21', p: 10 }, { d: '2026-05-22', p: 11 }).velas, null);
});

test('rótulo da régua: a variação em % na frente, o tempo na unidade do período das velas', () => {
  const m = D.medir({ d: '2026-05-21', p: 22.9, i: 10 }, { d: '2026-11-19', p: 18.15, i: 133 });
  assert.deepEqual(D.rotuloDaMedida(m, 'D', 2), { variacao: '−20,74% (−4,75)', tempo: '123 pregões · 182 dias' });
  assert.equal(D.rotuloDaMedida(m, 'S', 2).tempo, '123 semanas · 182 dias');
  assert.equal(D.rotuloDaMedida(m, 'M', 2).tempo, '123 meses · 182 dias');
  // Para cima, singular e sem casas (índice acima de mil pontos): a diferença é de 2.346 pontos.
  const s = D.medir({ d: '2026-11-18', p: 10000, i: 5 }, { d: '2026-11-19', p: 12345.6, i: 6 });
  assert.deepEqual(D.rotuloDaMedida(s, 'D', 0), { variacao: '+23,46% (+2.346)', tempo: '1 pregão · 1 dia' });
  // Medindo para trás, o tempo sai sem sinal.
  const t = D.medir({ d: '2026-11-19', p: 10, i: 6 }, { d: '2026-11-17', p: 9, i: 4 });
  assert.deepEqual(D.rotuloDaMedida(t, 'D', 2), { variacao: '−10,00% (−1,00)', tempo: '2 pregões · 2 dias' });
  // Na mesma vela: só o preço mudou.
  const z = D.medir({ d: '2026-11-19', p: 10, i: 6 }, { d: '2026-11-19', p: 10.5, i: 6 });
  assert.deepEqual(D.rotuloDaMedida(z, 'D', 2), { variacao: '+5,00% (+0,50)', tempo: 'no mesmo pregão' });
  assert.equal(D.rotuloDaMedida(z, 'S', 2).tempo, 'na mesma semana');
  assert.equal(D.rotuloDaMedida(z, 'M', 2).tempo, 'no mesmo mês');
  assert.equal(D.rotuloDaMedida(null), null);
});

test('reta até a borda: semirreta a partir do primeiro ponto e reta inteira, recortadas no retângulo', () => {
  const p1 = { x: 100, y: 100 }; const p2 = { x: 200, y: 50 };
  // Semirreta: começa em p1 e vai até sair por cima (y = 0 em x = 300).
  assert.deepEqual(D.ateABorda(p1, p2, 800, 400, 'frente'), [{ x: 100, y: 100 }, { x: 300, y: 0 }]);
  // Reta inteira: entra pela esquerda (x = 0, y = 150) e sai por cima.
  assert.deepEqual(D.ateABorda(p1, p2, 800, 400, 'ambos'), [{ x: 0, y: 150 }, { x: 300, y: 0 }]);
  // Horizontal e vertical.
  assert.deepEqual(D.ateABorda({ x: 100, y: 80 }, { x: 150, y: 80 }, 800, 400, 'frente'), [{ x: 100, y: 80 }, { x: 800, y: 80 }]);
  assert.deepEqual(D.ateABorda({ x: 100, y: 80 }, { x: 100, y: 120 }, 800, 400, 'ambos'), [{ x: 100, y: 0 }, { x: 100, y: 400 }]);
  // Da direita para a esquerda: a semirreta vai para a borda esquerda.
  assert.deepEqual(D.ateABorda({ x: 300, y: 200 }, { x: 200, y: 200 }, 800, 400, 'frente'), [{ x: 300, y: 200 }, { x: 0, y: 200 }]);
  // Primeiro ponto fora da tela (o gráfico andou): fica o trecho que cruza o retângulo.
  assert.deepEqual(D.ateABorda({ x: -100, y: 200 }, { x: 0, y: 200 }, 800, 400, 'frente'), [{ x: 0, y: 200 }, { x: 800, y: 200 }]);
  // Semirreta que aponta para fora, reta que não cruza o retângulo e dois pontos iguais: nada a pintar.
  assert.equal(D.ateABorda({ x: -100, y: 200 }, { x: -200, y: 200 }, 800, 400, 'frente'), null);
  assert.equal(D.ateABorda({ x: 100, y: -50 }, { x: 200, y: -50 }, 800, 400, 'ambos'), null);
  assert.equal(D.ateABorda({ x: 100, y: 100 }, { x: 100, y: 100 }, 800, 400, 'ambos'), null);
});
