import test from 'node:test';
import assert from 'node:assert/strict';
import { leituraTecnica, ifr, serieMediaSimples, mediaSimples } from '../app/js/leitura-tecnica.js';
import { disclaimerCompleto, assinaturaDe, formatoTecnico } from '../app/js/relatorio.js';

test('médias simples e a série batem', () => {
  const v = Array.from({ length: 60 }, (_, i) => i + 1);
  assert.equal(mediaSimples(v, 50), 35.5);
  const s = serieMediaSimples(v, 50);
  assert.equal(s[48], null);
  assert.equal(s[59], 35.5);
});

test('IFR: só alta dá 100, só queda dá 0, e o exemplo de Wilder', () => {
  assert.equal(ifr(Array.from({ length: 20 }, (_, i) => i)), 100);
  assert.equal(ifr(Array.from({ length: 20 }, (_, i) => 20 - i)), 0);
  const w = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  assert.ok(Math.abs(ifr(w) - 70.53) < 0.1);
});

test('tendência de alta, de baixa e lateral', () => {
  const sobe = Array.from({ length: 260 }, (_, i) => 10 + i * 0.1);
  assert.equal(leituraTecnica(sobe).tendencia, 'alta');
  assert.equal(leituraTecnica([...sobe].reverse()).tendencia, 'baixa');
  const volta = [...sobe, ...Array.from({ length: 40 }, (_, i) => 35 - i * 0.4)];
  assert.equal(leituraTecnica(volta).tendencia, 'lateral');
  assert.equal(leituraTecnica(sobe.slice(0, 100)).tendencia, null);
});

test('suporte e resistência de 3 meses e distância da máxima', () => {
  const v = Array.from({ length: 300 }, (_, i) => 100 + Math.sin(i / 10) * 10);
  const t = leituraTecnica(v);
  const tres = v.slice(-64);
  assert.equal(t.suporte, Math.min(...tres));
  assert.equal(t.resistencia, Math.max(...tres));
  assert.ok(t.daMaxima52 <= 0);
});

test('de dezembro de 2026 em diante: assinado por CNPI-T e sem o analista antigo', () => {
  const d = disclaimerCompleto('2026-12-01');
  assert.match(assinaturaDe('2026-12-01'), /CNPI-T$/);
  assert.ok(d.includes('CNPI-T'));
  assert.ok(d.includes('credenciado pela Apimec'));
  assert.ok(!d.includes('Eduardo'));
  assert.equal(formatoTecnico('2027-01-04'), true);
});

// Pedido do dono (29/11/2026): o formato novo vale a partir dos relatórios de dezembro, e os
// fechamentos já publicados continuam como saíram, com o analista e o texto da época.
test('até novembro de 2026: o relatório sai como saía antes, com o analista CNPI', () => {
  for (const corte of ['2026-11-03', '2026-10-01', '2025-07-01']) {
    const d = disclaimerCompleto(corte);
    assert.equal(formatoTecnico(corte), false);
    assert.equal(assinaturaDe(corte), 'Eduardo Augusto Stumpp Curvo, CNPI');
    assert.ok(d.includes('Eduardo Augusto Stumpp Curvo'));
    assert.ok(!d.includes('CNPI-T'));
    assert.ok(!d.includes('credenciado'));
  }
});

test('argumento técnico: alta, baixa e sem série', async () => {
  const { leituraTecnica, argumentoTecnico } = await import('../app/js/leitura-tecnica.js');
  const sobe = Array.from({ length: 260 }, (_, i) => 10 + i * 0.1 + (i % 3) * 0.05);
  const a = argumentoTecnico(leituraTecnica(sobe));
  assert.match(a, /^Argumento técnico: Tendência de alta/);
  assert.match(a, /suporte de 3 meses em R\$/);
  const desce = sobe.slice().reverse();
  const b = argumentoTecnico(leituraTecnica(desce));
  assert.match(b, /ainda de baixa/);
  assert.doesNotMatch(b, /tendência de alta/);
  assert.equal(argumentoTecnico(leituraTecnica([10])), null);
  assert.equal(argumentoTecnico(null), null);
});

test('argumento técnico: a distância até o suporte é medida sobre o preço', async () => {
  const { argumentoTecnico } = await import('../app/js/leitura-tecnica.js');
  const base = { preco: 3.94, mm50: 2.94, mm200: 2.61, tendencia: 'alta', ifr14: 72, zonaIfr: 'sobrecompra' };
  assert.match(argumentoTecnico({ ...base, suporte: 2.03 }), /suporte de 3 meses em R\$\s2,03, 48% abaixo do preço,/);
  assert.match(argumentoTecnico({ ...base, suporte: 1.97 }), /50% abaixo do preço,/);
  // colado no suporte, a frase não traz distância
  assert.doesNotMatch(argumentoTecnico({ ...base, suporte: 3.94 }), /abaixo do preço/);
});

// Base técnica: vale do giro de janeiro de 2027 (fechamento de 30/12/2026) em diante, e nada antes muda.
test('base técnica começa no fechamento de 30/12/2026, com o mês da carteira no documento', async () => {
  const { baseTecnica, mesDoDocumento } = await import('../app/js/relatorio.js');
  assert.equal(baseTecnica('2026-12-01'), false);
  assert.equal(baseTecnica('2026-12-30'), true);
  assert.equal(baseTecnica('2027-02-01'), true);
  assert.equal(mesDoDocumento('2026-12-01'), 'Dezembro de 2026');
  assert.equal(mesDoDocumento('2026-12-30'), 'Janeiro de 2027');
  assert.equal(mesDoDocumento('2027-02-01'), 'Fevereiro de 2027');
  assert.equal(mesDoDocumento('2025-10-31'), 'Outubro de 2025');
});

test('racional técnico: diz a tendência que a regra deu e mede os níveis sobre o preço', async () => {
  const { racionalTecnico } = await import('../app/js/leitura-tecnica.js');
  const base = { preco: 100, mm50: 110, mm200: 120, tendencia: 'baixa', ifr14: 28.4, zonaIfr: 'sobrevenda', suporte: 80, resistencia: 125 };
  const t = racionalTecnico(base).map((x) => x.texto).join(' ');
  assert.match(t, /^De baixa\./);
  assert.match(t, /não dá sinal de tendência a favor/);
  assert.match(t, /sobrevenda \(30 ou menos\)/);
  assert.match(t, /20,0% abaixo do preço, e resistência em R\$\s125,00, 25,0% acima/);
  assert.match(racionalTecnico({ ...base, mm50: 95, tendencia: 'lateral' })[0].texto, /acima da média móvel de 50 pregões .* e abaixo da de 200/);
  assert.match(racionalTecnico({ ...base, suporte: 100 }).at(-2).texto, /^O preço está no suporte/);
  assert.deepEqual(racionalTecnico(null), []);
});

test('giro no fim do mês abre a janela do mês seguinte', async () => {
  const { retornosPorRebalanceamento } = await import('../app/js/metrics.js');
  const pontos = ['2026-12-01', '2026-12-15', '2026-12-30', '2027-01-15'].map((dt, i) => ({ dt, retorno: i ? 0.01 : 0 }));
  const j = retornosPorRebalanceamento(pontos, ['2026-12-01', '2026-12-30']);
  assert.deepEqual(j.map((x) => [x.mes, x.de, x.ate, x.parcial]), [['2026-12', '2026-12-01', '2026-12-30', false], ['2027-01', '2026-12-30', '2027-01-15', true]]);
});

test('região do preço: só fala em suporte ou resistência a até 5% do nível', async () => {
  const { racionalTecnico } = await import('../app/js/leitura-tecnica.js');
  const base = { preco: 100, mm50: 110, mm200: 120, tendencia: 'baixa', ifr14: 45, zonaIfr: 'neutro', suporte: 96, resistencia: 130 };
  const regiao = (x) => racionalTecnico({ ...base, ...x }).at(-1).texto;
  assert.match(regiao({}), /^Região de suporte: o preço está a 4,0% .* mesmo com a tendência de baixa/);
  assert.match(regiao({ suporte: 100 }), /na mínima de 3 meses.*sem reação/);
  const longe = regiao({ suporte: 86 });
  assert.match(longe, /fora da região de suporte \(14,0% abaixo\) e da de resistência \(30,0% acima\)/);
  assert.doesNotMatch(longe, /^Região/);
  assert.match(regiao({ suporte: 80, resistencia: 103, tendencia: 'alta' }), /^Região de resistência: o preço está a 3,0%.*tendência de alta favorece/);
  assert.match(regiao({ suporte: 80, resistencia: 100, tendencia: 'alta' }), /na máxima de 3 meses/);
  assert.match(regiao({ suporte: 97, resistencia: 103, tendencia: 'lateral' }), /^Faixa estreita/);
});
