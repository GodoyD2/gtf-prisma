import test from 'node:test';
import assert from 'node:assert/strict';
import { leituraTecnica, ifr, serieMediaSimples, mediaSimples } from '../app/js/leitura-tecnica.js';
import { disclaimerCompleto, ASSINATURA } from '../app/js/relatorio.js';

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

test('disclaimer assinado por CNPI-T e sem o analista antigo', () => {
  const d = disclaimerCompleto('2026-12-01');
  assert.match(ASSINATURA, /CNPI-T$/);
  assert.ok(d.includes('CNPI-T'));
  assert.ok(!d.includes('Eduardo'));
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
