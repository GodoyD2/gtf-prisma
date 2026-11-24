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

test('canal paralelo: a paralela fica à distância vertical que o terceiro ponto tem da base', () => {
  // A base passa por y = 50 no x do terceiro ponto: a paralela fica 30 px abaixo dela, nas duas pontas.
  assert.deepEqual(D.paralelaDoCanal({ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 50, y: 80 }), { oy: 30, a: { x: 0, y: 130 }, b: { x: 100, y: 30 } });
  assert.deepEqual(D.paralelaDoCanal({ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 50, y: 20 }), { oy: -30, a: { x: 0, y: 70 }, b: { x: 100, y: -30 } });
  // Terceiro ponto fora do trecho da base: vale a reta da base esticada até o x dele.
  assert.equal(D.paralelaDoCanal({ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 200, y: -90 }).oy, 10);
  // Base em pé (as duas pontas na mesma vela) ou sem o terceiro ponto: não há paralela.
  assert.equal(D.paralelaDoCanal({ x: 50, y: 100 }, { x: 50, y: 0 }, { x: 60, y: 50 }), null);
  assert.equal(D.paralelaDoCanal({ x: 0, y: 100 }, { x: 100, y: 0 }, null), null);
});

test('clique nos tipos novos: alças por nome, traços próprios no lugar do segmento e a linha vertical', () => {
  const GA = globalThis.PrismaGraficoAvancado;
  // Canal: a alça da largura (c) é ponta; a paralela pega o clique; o meio do canal, não.
  const canal = { tipo: 'canal', a: { x: 0, y: 100 }, b: { x: 100, y: 0 }, c: { x: 50, y: 80 }, pontas: ['a', 'b', 'c'], segs: [[0, 100, 100, 0], [0, 130, 100, 30]] };
  assert.equal(GA.parteNoPonto(canal, 52, 82, 7).parte, 'c');
  assert.deepEqual(GA.parteNoPonto(canal, 25, 105, 7), { parte: 'corpo', dist: 0 });
  assert.equal(GA.parteNoPonto(canal, 25, 90, 7), null);
  // Retângulo: a borda pega, o miolo não (continua sendo do gráfico) e o canto é alça.
  const ret = { tipo: 'retangulo', a: { x: 0, y: 0 }, b: { x: 100, y: 50 }, pontas: ['a', 'b'], segs: [[0, 0, 100, 0], [100, 0, 100, 50], [100, 50, 0, 50], [0, 50, 0, 0]] };
  assert.equal(GA.parteNoPonto(ret, 50, 25, 7), null);
  assert.deepEqual(GA.parteNoPonto(ret, 50, 3, 7), { parte: 'corpo', dist: 3 });
  assert.equal(GA.parteNoPonto(ret, 98, 48, 7).parte, 'b');
  // Semirreta: pega depois do segundo ponto, onde o traço continua, e não antes do primeiro.
  const semi = { tipo: 'semirreta', a: { x: 100, y: 100 }, b: { x: 200, y: 100 }, pontas: ['a', 'b'], segs: [[100, 100, 800, 100]] };
  const longe = GA.parteNoPonto(semi, 500, 104, 7);
  assert.equal(longe.parte, 'corpo'); perto(longe.dist, 4);
  assert.equal(GA.parteNoPonto(semi, 60, 100, 7), null);
  // Vertical: só o x conta, em qualquer altura.
  assert.deepEqual(GA.parteNoPonto({ tipo: 'vertical', x: 100 }, 103, 5, 7), { parte: 'corpo', dist: 3 });
  assert.equal(GA.parteNoPonto({ tipo: 'vertical', x: 100 }, 110, 300, 7), null);
  // Desenho antigo, sem pontas nem traços: continua valendo o segmento de a até b.
  const antigo = { tipo: 'tendencia', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };
  assert.equal(GA.parteNoPonto(antigo, 50, 4, 7).parte, 'corpo');
  assert.equal(GA.parteNoPonto(antigo, 150, 0, 7), null);
});

test('arrasto do gráfico: para cima ou para baixo solta o preço, para o lado mantém o automático', () => {
  assert.equal(D.direcaoDoArrasto(0, 6), 'livre');
  assert.equal(D.direcaoDoArrasto(0, -8), 'livre');
  assert.equal(D.direcaoDoArrasto(10, 6), 'livre');     // diagonal: 6 na vertical contra 10 para o lado
  assert.equal(D.direcaoDoArrasto(-12, 0), 'auto');
  assert.equal(D.direcaoDoArrasto(15, 1), 'auto');      // quase reto para o lado
  assert.equal(D.direcaoDoArrasto(300, 12), 'auto');    // 12 px de desvio em 300 não soltam o preço
  assert.equal(D.direcaoDoArrasto(4, 3), null);         // ainda sem direção
  assert.equal(D.direcaoDoArrasto(11, 5), null);
});

test('peça dos desenhos: exportada para o modo Pro, e a vela de cada dia no diário, na semana e no mês', () => {
  const GA = globalThis.PrismaGraficoAvancado;
  // A mesma peça serve o gráfico avançado da página da ação e o do modo Pro (research/pro-base.js).
  assert.equal(typeof GA.desenhos, 'function');
  assert.equal(typeof GA.pontoNoPainel, 'function');
  const diario = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-21'].map((time) => ({ time }));
  // No diário, a vela do pregão; dia sem pregão vai para o seguinte; depois da última, nenhuma.
  assert.equal(GA.velaDoDiaEm(diario, 'D', '2026-11-18'), '2026-11-18');
  assert.equal(GA.velaDoDiaEm(diario, 'D', '2026-11-20'), '2026-11-21');
  assert.equal(GA.velaDoDiaEm(diario, 'D', '2026-11-22'), null);
  // Na semana e no mês, a vela que contém o dia (a que começa nele ou antes); antes da primeira, nenhuma.
  const semanas = ['2026-11-02', '2026-11-09', '2026-11-16'].map((time) => ({ time }));
  assert.equal(GA.velaDoDiaEm(semanas, 'S', '2026-11-12'), '2026-11-09');
  assert.equal(GA.velaDoDiaEm(semanas, 'S', '2026-11-01'), null);
  assert.equal(GA.velaDoDiaEm([], 'D', '2026-11-18'), null);
});
