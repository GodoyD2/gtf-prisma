// Testes do motor (node --test), do pacote BW-motores-v3 (2-motor/motor.test.mjs), com os caminhos do Prisma:
// o motor e a SAA são módulos em app/js/ (servidor e tela leem o mesmo); os casos ficam em tests/fixtures/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { versaoSaa, rodar, pesosDaCarta, liquidez12m, pisosDaCarteira, alvoDoCliente, propostaDoMotor } from '../app/js/motor.js';
import { SAA as SAA_MODULO } from '../app/js/saa.js';

const ler = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const SAA = ler('./fixtures/saa.json');
const CASOS = ler('./fixtures/casos_teste_motor.json').casos;
const PROPOSTA = ler('./fixtures/casos_teste_proposta.json').casos;
const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} contra ${b}`);
const daRef = (x) => ({ patrimonio: x.patrimonio, perfil: x.perfil, scores: x.scores, necessidadeLiquidez: x.necessidade_liquidez,
  discricionariedade: x.discricionariedade, multiplicadores: x.multiplicadores, fixas: x.classes_fixas_rs });

test('bate com os 14 casos do motor de referência (Passo 1)', () => {
  for (const c of CASOS) {
    if (c.tipo === 'carta') {
      assert.deepEqual(pesosDaCarta(versaoSaa(SAA, c.versao_saa), c.scores), c.esperado, c.id);
    } else if (c.tipo === 'cliente') {
      const r = rodar(versaoSaa(SAA, c.entrada.versao_saa), daRef(c.entrada));
      r.classes.forEach((x, k) => {
        const y = c.esperado.carteira[k];
        assert.equal(x.classe, y.classe, c.id);
        perto(x.final, y.peso_final_pct, 0.01, `${c.id} ${x.classe} %`);
        perto(x.valor, y.valor_rs, 1, `${c.id} ${x.classe} R$`);
      });
      assert.equal(r.avisos.length, c.esperado.avisos.length, `${c.id} avisos`);
    } else {
      assert.throws(() => rodar(versaoSaa(SAA, c.entrada.versao_saa), daRef(c.entrada)), c.id);
    }
  }
});

test('carta de novembro: republicada (2026-11-04) e primeira impressão (2026)', () => {
  const nov = CASOS.find((c) => c.id === 'C1').scores;
  assert.equal(pesosDaCarta(versaoSaa(SAA, '2026-11-04'), nov).Conservador['RF Pós-fixada'], 63.61);
  assert.equal(pesosDaCarta(versaoSaa(SAA, '2026'), nov).Conservador['RF Pré'], 10.34);
  for (const v of ['2026', '2026-11-04', '2026-12']) {
    const s = v === '2026-12' ? { ...nov, 'Fundos Imobiliários': 0 } : nov;
    for (const [p, w] of Object.entries(pesosDaCarta(versaoSaa(SAA, v), s))) perto(Object.values(w).reduce((a, b) => a + b, 0), 100, 1e-9, `${v} ${p} soma 100`);
  }
});

test('liquidez de 12 meses a partir do Bloco 0', () => {
  assert.equal(liquidez12m({ tipo: 'mensal', valor: 30000, inicio: '01/2027' }, '2026-11').valor, 300000, 'começa em jan: 10 retiradas até out/27');
  assert.equal(liquidez12m({ tipo: 'mensal', valor: 30000, inicio: '03/2026' }, '2026-11').valor, 360000, 'já começou: 12 retiradas');
  assert.equal(liquidez12m({ tipo: 'evento', valor: 800000, data: '2027-06' }, '2026-11').valor, 800000);
  assert.equal(liquidez12m({ tipo: 'evento', valor: 800000, data: '2028-01' }, '2026-11').valor, 0, 'evento fora da janela');
  assert.equal(liquidez12m({ tipo: 'nenhuma' }, '2026-11').valor, 0);
  const nd = liquidez12m({ tipo: 'não_declarado' }, '2026-11', 240000);
  assert.equal(nd.valor, 240000); assert.equal(nd.marca, '[PRELIMINAR]');
  assert.equal(liquidez12m(undefined, '2026-11').marca, '[PRELIMINAR]');
});

test('pisos: só fixam quando o motor daria menos, e a soma fecha o patrimônio', () => {
  for (const c of PROPOSTA) {
    const V = versaoSaa(SAA, c.entrada.versao);
    const r = propostaDoMotor(V, c.entrada);
    const soma = r.alvo.reduce((a, x) => a + x.valor, 0);
    perto(soma, c.entrada.patrimonio, 0.001, `${c.id} soma em R$ fecha no centavo`);
    const { pisos } = pisosDaCarteira(V, c.entrada);
    for (const x of r.alvo) if (pisos[x.classe]) assert.ok(x.valor >= pisos[x.classe] - 0.01, `${c.id} ${x.classe} respeita o piso`);
    for (const x of r.alvo) perto(x.valor, c.esperado.alvo[x.classe], 0.01, `${c.id} ${x.classe}`);
    assert.deepEqual(r.cenarios.map((s) => s.nome), c.esperado.cenarios, `${c.id} cenários`);
  }
});

test('classe livre mantém a proporção do motor entre si depois das fixações', () => {
  const c = PROPOSTA.find((x) => x.id === 'PR2');
  const V = versaoSaa(SAA, c.entrada.versao);
  const r = propostaDoMotor(V, c.entrada);
  const puro = rodar(V, { patrimonio: 1, perfil: c.entrada.perfil, scores: c.entrada.scores });
  const livres = r.alvo.filter((x) => !(x.classe in r.fixadas) && x.classe !== 'RF Pós-fixada' && x.valor > 0);
  const razao = (a, b) => a.valor / b.valor;
  const tat = Object.fromEntries(puro.classes.map((x) => [x.classe, x.tatico]));
  for (let k = 1; k < livres.length; k++) perto(razao(livres[k], livres[0]), tat[livres[k].classe] / tat[livres[0].classe], 1e-6, livres[k].classe);
});

test('erros que travam', () => {
  const V = versaoSaa(SAA, '2026-12');
  const s = CASOS.find((c) => c.id === 'C3-FII50').scores;
  assert.throws(() => rodar(V, { patrimonio: 1e6, perfil: 'Moderado', scores: s, multiplicadores: { 'RV Agressiva': 2 } }), /Multiplicador/);
  assert.throws(() => alvoDoCliente(V, { patrimonio: 1e6, perfil: 'Moderado', scores: s }, { 'RF Inflação': 2e6 }), /capital de risco/);
  assert.throws(() => versaoSaa(SAA, '2026b'), /desconhecida/);
});

test('app/js/saa.js é o saa.json do pacote, sem tirar nem pôr', () => {
  assert.deepEqual(SAA_MODULO, SAA);
});
