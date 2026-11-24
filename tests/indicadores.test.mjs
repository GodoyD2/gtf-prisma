// Testes da biblioteca de cálculo (`api/_indicadores.js`).
//
// Casos sintéticos com a conta feita na mão para cada fórmula, e no fim um
// teste de fumaça contra a base real (PETR, ITUB, WEGE, TAEE) que confere
// ordem de grandeza. O sintético pega fórmula errada; o real pega fórmula
// certa aplicada ao campo errado, que é o erro que a CVM produz em silêncio.
//
// Rodar: node --test tests/indicadores.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  indicadoresDaEmpresa, historicoDeIndicadores, multiplosNoTempo, desempenho,
  piotroski, altmanZ, formulaMagica, rankingFormulaMagica, valuation, percentis,
  fatores, valoresParaFatores, raioX, cagrAnual, menosMeses, somarDias, proventosNaEscalaDeHoje,
  CAMPOS_DE_PERCENTIL, estatisticas, ebitdaDe, razaoDeAcoes,
} from '../api/_indicadores.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const perto = (obtido, esperado, tol = 1e-9, rotulo = '') => {
  assert.ok(Number.isFinite(obtido), `${rotulo} deveria ser número, veio ${obtido}`);
  assert.ok(Math.abs(obtido - esperado) <= tol * Math.max(1, Math.abs(esperado)), `${rotulo}: ${obtido} != ${esperado}`);
};
const entre = (v, min, max, rotulo) => assert.ok(Number.isFinite(v) && v > min && v < max, `${rotulo}: ${v} fora de (${min}, ${max})`);

// ---------------------------------------------------------------------------
// Empresa sintética: quatro trimestres iguais, balanço redondo.
// ---------------------------------------------------------------------------

const tri = (fim, extra = {}) => ({ fim, tipo: 'ITR', plano: 'industrial', consolidado: true, ...extra });
const anu = (fim, extra = {}) => ({ fim, tipo: 'DFP', plano: 'industrial', consolidado: true, ...extra });

const FLUXO = {
  receita: 100, lucroBruto: 40, ebit: 20, depreciacaoAmortizacao: -5, valorAdicionado: 50,
  lucroLiquido: 10, lucroControladores: 9, lucroNaoControladores: 1, caixaOperacional: 15,
};
const BALANCO = {
  ativoTotal: 1000, ativoCirculante: 300, passivoCirculante: 150, passivoNaoCirculante: 350,
  patrimonioLiquido: 500, naoControladores: 50, dividaCurto: 50, dividaLongo: 200,
  caixa: 60, aplicacoesCurto: 40, imobilizado: 400,
};

function industrial() {
  return {
    encontrado: true,
    anuais: [
      anu('2020-12-31', { receita: 200, lucroLiquido: 20, lucroControladores: 18, lucroNaoControladores: 2, ebit: 40, ...BALANCO }),
      anu('2021-12-31', { receita: 250, lucroLiquido: 25, lucroControladores: 22, lucroNaoControladores: 3, ebit: 50, ...BALANCO }),
      anu('2025-12-31', {
        receita: 400, lucroBruto: 160, lucroLiquido: 40, lucroControladores: 36, lucroNaoControladores: 4, ebit: 80,
        depreciacaoAmortizacao: -20, valorAdicionado: 200, caixaOperacional: 60, dividendos: 12, jcp: 6, ...BALANCO,
      }),
    ],
    trimestrais: [
      tri('2025-09-30', { ...FLUXO }),
      tri('2025-12-31', { ...FLUXO, derivado: true }),
      tri('2026-03-31', { ...FLUXO }),
      tri('2026-06-30', { ...FLUXO, ...BALANCO }),
    ],
  };
}

const MERCADO = { valorDeMercado: 900, acoes: 100, financeira: false, preco: 9, precoEm: '2026-09-25' };
const HOJE = '2026-09-25';

// ---------------------------------------------------------------------------

test('o módulo é puro: sem import, sem fs, sem fetch', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'api', '_indicadores.js'), 'utf8');
  assert.equal(/^\s*import\s/m.test(fonte), false, 'não pode importar nada');
  assert.equal(/\bfetch\s*\(|readFileSync|require\s*\(|import\s*\(/.test(fonte), false, 'não pode ler dado');
});

test('datas: mês corrido preso ao fim do mês e soma de dias', () => {
  assert.equal(menosMeses('2026-03-31', 1), '2026-02-28');
  assert.equal(menosMeses('2024-03-31', 1), '2024-02-29');
  assert.equal(menosMeses('2026-01-15', 1), '2025-12-15');
  assert.equal(menosMeses('2026-09-25', 60), '2021-09-25');
  assert.equal(somarDias('2025-12-31', 90), '2026-03-31');
  assert.equal(somarDias('2026-03-31', 45), '2026-05-15');
});

test('indicadores correntes: cada fórmula contra a conta feita na mão', () => {
  const proventos = [
    { dataCom: '2025-09-25', valor: 1 },     // exatamente 12 meses antes: fora
    { dataCom: '2025-09-26', valor: 0.2 },
    { dataCom: '2026-03-10', valor: 0.25 },
    { dataCom: '2026-09-25', valor: 0.1 },   // no dia: dentro
    { dataCom: '2026-10-01', valor: 5 },     // data-com futura: fora
  ];
  const r = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: MERCADO, proventos, hoje: HOJE });
  const v = r.valores;
  assert.deepEqual(r.base, { tipo: '12 meses', fim: '2026-06-30' });
  assert.equal(r.componentes.lucroBase, 'lucroControladores');

  // Bases de 12 meses: soma dos quatro trimestres; lucro dos controladores.
  perto(v.receita12m, 400); perto(v.lucro12m, 36); perto(v.ebit12m, 80); perto(v.ebitda12m, 100);
  // PL dos controladores = 500 - 50; balanço do trimestre, mais novo que o anual.
  perto(v.patrimonio, 450); perto(v.ativoTotal, 1000);

  // Valuation.
  perto(v.pl, 900 / 36, 1e-12, 'P/L');
  perto(v.pvp, 2, 1e-12, 'P/VP');
  perto(v.lpa, 0.36); perto(v.vpa, 4.5);
  perto(v.ev, 900 + 250 - 100, 1e-12, 'EV');
  perto(v.evEbitda, 10.5); perto(v.evEbit, 1050 / 80); perto(v.pEbitda, 9); perto(v.pEbit, 11.25);
  perto(v.psr, 2.25); perto(v.pAtivo, 0.9); perto(v.pCapGiro, 6);
  assert.equal(v.pAtivoCircLiq, null); // 300 - 150 - 350 < 0
  assert.match(r.motivos.pAtivoCircLiq, /negativo/);

  // Endividamento: dívida sobre PL TOTAL (mesmo perímetro consolidado da dívida).
  perto(v.dividaLiquida, 150); perto(v.divLiqPl, 0.3); perto(v.divLiqEbitda, 1.5); perto(v.divLiqEbit, 1.875);
  perto(v.plAtivos, 0.5); perto(v.passivosAtivos, 0.5); perto(v.liquidezCorrente, 2);

  // Eficiência: margem líquida sobre o lucro consolidado.
  perto(v.margemBruta, 0.4); perto(v.margemEbitda, 0.25); perto(v.margemEbit, 0.2); perto(v.margemLiquida, 0.1);

  // Rentabilidade: ROIC = EBIT × 0,66 / (ativo total - caixa - aplicações - fornecedores).
  perto(v.roe, 36 / 450); perto(v.roa, 0.036); perto(v.giroAtivos, 0.4);
  perto(v.roic, (80 * 0.66) / (1000 - 60 - 40), 1e-12, 'ROIC');

  // Crescimento e PEG: receita e lucro dobram de 2020 a 2025.
  perto(v.cagrReceita5, 2 ** (1 / 5) - 1); perto(v.cagrLucro5, 2 ** (1 / 5) - 1);
  assert.deepEqual(r.componentes.cagr.receita, { de: 2020, ate: 2025, n: 5 });
  perto(v.peg, 25 / ((2 ** (1 / 5) - 1) * 100));

  // Proventos: janela (hoje - 12m, hoje], por ação; payout da DVA.
  perto(v.proventos12m, 0.55); perto(v.dy, 0.55 / 9); perto(v.payout, 18 / 36);

  // Componentes para Greenblatt.
  perto(r.componentes.capitalDeGiroOperacional, (300 - 100) - (150 - 50));
  perto(r.componentes.imobilizado, 400);
  // Proventos com data-com em 2025 (1 + 0,2 por papel, 100 papéis) sobre o lucro de 36: 333%,
  // contra 50% da DVA. As duas contas ficam, e a divergência vira aviso, que é o único.
  assert.equal(r.componentes.payout.base, 'DVA');
  perto(r.componentes.payout.proventos, 120 / 36);
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /Payout de 50% pela DVA de 2025, contra 333% pelos proventos/);
});

test('sem campos novos: cai no lucro líquido e no PL total, e recusa o que não tem', () => {
  const f = industrial();
  for (const p of [...f.anuais, ...f.trimestrais]) {
    delete p.lucroControladores; delete p.naoControladores; delete p.lucroBruto;
    delete p.ativoCirculante; delete p.passivoCirculante; delete p.passivoNaoCirculante;
    delete p.dividendos; delete p.jcp; delete p.imobilizado;
  }
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.equal(r.componentes.lucroBase, 'lucroLiquido');
  perto(r.valores.pl, 900 / 40); perto(r.valores.pvp, 900 / 500);
  assert.equal(r.valores.dy, 0); // lista vazia é "não pagou", não "não sei"
  for (const c of ['margemBruta', 'liquidezCorrente', 'pCapGiro']) {
    assert.equal(r.valores[c], null, c);
    assert.ok(r.motivos[c], `motivo de ${c}`);
  }
  // Sem DVA, o payout sai dos proventos do exercício: lista vazia é "não distribuiu".
  assert.equal(r.valores.payout, 0);
  assert.equal(r.componentes.payout.base, 'proventos');
  // Sem base de proventos (null) o DY é desconhecido, não zero; e o payout também.
  const s = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: null, hoje: HOJE });
  assert.equal(s.valores.dy, null);
  assert.match(s.motivos.dy, /proventos/);
  assert.equal(s.valores.payout, null);
  assert.ok(s.motivos.payout);
});

test('lucro dos controladores é tudo ou nada dentro dos doze meses', () => {
  const f = industrial();
  delete f.trimestrais[1].lucroControladores;
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.equal(r.componentes.lucroBase, 'lucroLiquido');
  perto(r.valores.lucro12m, 40);
});

test('lucro dos controladores que não fecha a identidade da DRE é descartado', () => {
  // Valores em reais, como a CVM publica: a tolerância tem piso de R$ 10 mil.
  const MI = 1e6;
  const comLucros = (lucros) => {
    const f = industrial();
    lucros.forEach(([ll, lc, lnc], k) => Object.assign(f.trimestrais[k], { lucroLiquido: ll * MI, lucroControladores: lc * MI, lucroNaoControladores: lnc * MI }));
    return indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  };
  const ok = [80, 67, 13];
  // Tegma e Locaweb 2025: linha em branco chega como zero, e o 4T derivado herda.
  const tegma = comLucros([ok, [52, -191, 0], ok, ok]);
  assert.equal(tegma.componentes.lucroBase, 'lucroLiquido');
  perto(tegma.valores.lucro12m, (80 * 3 + 52) * MI);
  // Americanas 1T26: sinal trocado.
  assert.equal(comLucros([ok, ok, [-329, 329, 0], ok]).componentes.lucroBase, 'lucroLiquido');
  // Minoritários de verdade (Energisa) e arredondamento de milhares passam.
  const energisa = comLucros([[490, 257, 233], [648, 439, 209.9], [975, 743, 232.001], [575, 466, 109]]);
  assert.equal(energisa.componentes.lucroBase, 'lucroControladores');
  perto(energisa.valores.lucro12m, (257 + 439 + 743 + 466) * MI);

  // No anual, payout, CAGR e histórico também caem no consolidado.
  const anual = industrial();
  Object.assign(anual.anuais[2], { lucroLiquido: 40 * MI, lucroControladores: 0, lucroNaoControladores: 0, dividendos: 12 * MI, jcp: 6 * MI });
  Object.assign(anual.anuais[0], { lucroLiquido: 20 * MI, lucroControladores: 18 * MI, lucroNaoControladores: 2 * MI });
  const c = indicadoresDaEmpresa({ fundamentos: anual, mercado: MERCADO, proventos: [], hoje: HOJE });
  perto(c.valores.payout, 18 / 40);
  perto(c.valores.cagrLucro5, 2 ** (1 / 5) - 1); // 20 -> 40 mi no consolidado, não 18 -> 0
  // Lucro consolidado com minoritário de 10% do PL: ROE no mesmo perímetro, contra o PL total.
  perto(historicoDeIndicadores(anual).anual[2].roe, (40 * MI) / 500);
});

test('financeira pelo plano de contas: sem EV, sem dívida, sem margem bruta, com motivo', () => {
  const banco = {
    encontrado: true,
    anuais: [anu('2025-12-31', { plano: 'financeiro', receita: 380, lucroLiquido: 95, ativoTotal: 10000, patrimonioLiquido: 800 })],
    trimestrais: ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((fim) => tri(fim, {
      plano: 'financeiro', receita: 100, lucroLiquido: 25, ativoTotal: 10000, patrimonioLiquido: 800,
      depreciacaoAmortizacao: -3, valorAdicionado: 40,
    })),
  };
  const r = indicadoresDaEmpresa({ fundamentos: banco, mercado: { ...MERCADO, valorDeMercado: 1600 }, proventos: [], hoje: HOJE });
  perto(r.valores.pl, 16); perto(r.valores.pvp, 2); perto(r.valores.roe, 0.125); perto(r.valores.margemLiquida, 0.25);
  perto(r.valores.passivosAtivos, 0.92); // identidade contábil: (ativo - PL) / ativo
  for (const c of ['ev', 'evEbitda', 'evEbit', 'pEbitda', 'margemBruta', 'margemEbitda', 'liquidezCorrente', 'dividaLiquida', 'divLiqEbitda', 'pCapGiro', 'pAtivoCircLiq', 'roic', 'ebitda12m']) {
    assert.equal(r.valores[c], null, c);
    assert.match(r.motivos[c], /financeira/, `motivo de ${c}`);
  }
  assert.equal(formulaMagica(r), null);
});

test('financeira pela classificação da B3, mesmo escriturando pelo plano industrial', () => {
  const r = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, financeira: true }, proventos: [], hoje: HOJE });
  assert.equal(r.valores.ev, null);
  assert.equal(r.valores.evEbitda, null);
  assert.equal(r.valores.dividaLiquida, null);
  assert.match(r.motivos.evEbitda, /financeira/);
  perto(r.valores.pl, 25); // o que não depende de dívida continua valendo
});

test('denominador negativo não produz múltiplo', () => {
  const f = industrial();
  for (const p of f.trimestrais) { p.lucroLiquido = -10; p.lucroControladores = -9; p.ebit = -30; }
  f.trimestrais[3].patrimonioLiquido = -100;
  f.trimestrais[3].naoControladores = 0;
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  const v = r.valores;
  assert.equal(v.pl, null); assert.match(r.motivos.pl, /negativo/);
  assert.equal(v.pvp, null); assert.match(r.motivos.pvp, /negativo/);
  assert.equal(v.evEbitda, null); // EBITDA = -30 + 5 = -25 por trimestre
  assert.equal(v.divLiqEbitda, null);
  assert.equal(v.pEbit, null);
  assert.equal(v.peg, null);
  assert.equal(v.roe, null); // PL negativo
  perto(v.lpa, -0.36); // LPA negativo é informação, não múltiplo
  perto(v.vpa, -1);
  assert.ok(r.avisos.some((a) => /Patrimônio líquido negativo/.test(a)));
});

test('base: trimestres não seguidos ou anual mais novo levam ao exercício, com aviso', () => {
  const buraco = industrial();
  buraco.trimestrais.splice(2, 1); // some o 1T26
  buraco.trimestrais.unshift(tri('2025-06-30', { ...FLUXO }));
  const a = indicadoresDaEmpresa({ fundamentos: buraco, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.deepEqual(a.base, { tipo: 'último exercício', fim: '2025-12-31' });
  perto(a.valores.lucro12m, 36);
  assert.ok(a.avisos.some((x) => /Sem quatro trimestres seguidos/.test(x)));

  const semQuarto = industrial();
  semQuarto.trimestrais = [tri('2024-12-31', FLUXO), tri('2025-03-31', FLUXO), tri('2025-06-30', FLUXO), tri('2025-09-30', FLUXO)];
  const b = indicadoresDaEmpresa({ fundamentos: semQuarto, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.equal(b.base.fim, '2025-12-31'); // o anual é o dado mais recente
});

test('trimestre dominante é declarado, não corrigido', () => {
  const f = industrial();
  [5, 5, 5, 50].forEach((l, k) => { Object.assign(f.trimestrais[k], { lucroLiquido: l, lucroControladores: l, lucroNaoControladores: 0 }); });
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  perto(r.valores.pl, 900 / 65);
  assert.ok(r.avisos.some((a) => /30\/06\/2026 responde por 77% do lucro/.test(a)), r.avisos.join(' | '));
});

test('unit: LPA por papel cotado reproduz o preço sobre o P/L', () => {
  // 300 ações, cotadas em unit de 3: VM 900 a R$ 9 = 100 units.
  const r = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, acoes: 300 }, proventos: [], hoje: HOJE });
  perto(r.valores.lpa, 0.36);
  perto(9 / r.valores.lpa, r.valores.pl);
  assert.ok(r.avisos.some((a) => /equivale a 3 ações/.test(a)));
});

test('sem CVM: sobra o que depende só de preço', () => {
  const r = indicadoresDaEmpresa({ fundamentos: { encontrado: false }, mercado: MERCADO, proventos: [{ dataCom: '2026-05-01', valor: 0.9 }], hoje: HOJE });
  assert.equal(r.base, null);
  perto(r.valores.dy, 0.1);
  assert.equal(r.valores.pl, null);
  assert.match(r.motivos.pl, /CVM/);
});

test('CAGR: janela de 5 anos, distância mínima de 3 e pontas positivas', () => {
  const anuais = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((a, k) => anu(`${a}-12-31`, { receita: [50, 60, 100, 110, 120, 150, 180, 200][k] }));
  const c = cagrAnual(anuais, 'receita');
  assert.equal(c.de, 2020); assert.equal(c.n, 5);
  perto(c.valor, 2 ** (1 / 5) - 1);
  assert.equal(cagrAnual(anuais.slice(-3), 'receita').valor, null); // 2023 a 2025: n = 2
  assert.match(cagrAnual(anuais.slice(-3), 'receita').motivo, /menos de 3 anos/);
  const comPrejuizo = anuais.map((p) => ({ ...p }));
  comPrejuizo[2].receita = -10;
  assert.equal(cagrAnual(comPrejuizo, 'receita').valor, null);
  perto(cagrAnual(anuais.slice(-4), 'receita').valor, (200 / 120) ** (1 / 3) - 1);
});

test('histórico: trimestre sem ROE/ROA/payout, dívida/EBITDA sobre 12 meses', () => {
  const h = historicoDeIndicadores(industrial());
  const t = h.trimestral[h.trimestral.length - 1];
  assert.equal(t.roe, null); assert.equal(t.roa, null); assert.equal(t.roic, null); assert.equal(t.payout, null);
  perto(t.divLiqEbitda, 150 / 100);
  perto(t.margemBruta, 0.4); perto(t.margemEbitda, 0.25); perto(t.liquidezCorrente, 2);
  perto(t.ebitda, 25); perto(t.dividaLiquida, 150); perto(t.capitalDeGiro, 150);
  assert.equal(t.vaos, undefined);
  assert.equal(h.trimestral[0].divLiqEbitda, null); // sem quatro trimestres até ali

  const a = h.anual[h.anual.length - 1];
  perto(a.roe, 36 / 450); perto(a.payout, 0.5); perto(a.margemLiquida, 0.1);
  perto(a.divLiqEbitda, 150 / 100); // EBITDA anual = 80 + 20
  perto(a.roic, (80 * 0.66) / (1000 - 60 - 40));

  const banco = historicoDeIndicadores({ anuais: [anu('2025-12-31', { plano: 'financeiro', receita: 100, lucroLiquido: 20, patrimonioLiquido: 160, dividaCurto: 5 })] });
  assert.equal(banco.anual[0].dividaLiquida, null);
  perto(banco.anual[0].roe, 0.125);
});

// ---------------------------------------------------------------------------
// Múltiplos no tempo
// ---------------------------------------------------------------------------

function diasUteis(de, ate) {
  const d = [];
  for (let t = Date.parse(`${de}T00:00:00Z`); t <= Date.parse(`${ate}T00:00:00Z`); t += 864e5) {
    const dia = new Date(t).getUTCDay();
    if (dia !== 0 && dia !== 6) d.push(new Date(t).toISOString().slice(0, 10));
  }
  return d;
}

test('múltiplos no tempo: só usa demonstração já publicável naquela data', () => {
  const d = diasUteis('2025-01-02', '2026-09-25');
  const c = d.map((x) => (x >= '2026-09-01' ? 20 : 10));
  const pl = { patrimonioLiquido: 500 };
  const fundamentos = {
    anuais: [
      anu('2023-12-31', { lucroLiquido: 40, patrimonioLiquido: 500 }), // velho: não pode servir de base em 2025
      anu('2025-12-31', { lucroLiquido: 40, patrimonioLiquido: 500 }),
    ],
    trimestrais: [
      tri('2025-03-31', { lucroLiquido: 10, ...pl }), tri('2025-06-30', { lucroLiquido: 10, ...pl }),
      tri('2025-09-30', { lucroLiquido: 10, ...pl }), tri('2025-12-31', { lucroLiquido: 10, ...pl, derivado: true }),
      tri('2026-03-31', { lucroLiquido: 30, ...pl }), tri('2026-06-30', { lucroLiquido: 10, ...pl }),
    ],
  };
  const m = multiplosNoTempo({
    fundamentos, mercadoHoje: { valorDeMercado: 2000, precoEm: '2026-09-25' },
    precoAjustado: { d, c }, proventos: [{ dataCom: '2026-01-15', valor: 0.5 }], anos: 5,
  });
  const em = (data) => m.datas.indexOf(data);
  assert.equal(m.datas.length, 21);
  assert.equal(m.datas[m.datas.length - 1], '2026-09-25');

  // 31/12/2025: três trimestres publicáveis, e o exercício de 2023 é velho demais.
  assert.equal(m.pl[em('2025-12-31')], null);
  perto(m.pvp[em('2025-12-31')], 2); // balanço do 3T25 é fresco
  // 27/02/2026: o 4T25 só fica publicável no prazo da DFP (31/03).
  assert.equal(m.pl[em('2026-02-27')], null);
  perto(m.dy[em('2026-02-27')], 0.05);
  perto(m.pl[em('2026-03-31')], 25);
  // 30/04: o 1T26 (lucro 30) só entra em 15/05.
  perto(m.pl[em('2026-04-30')], 25);
  perto(m.pl[em('2026-05-29')], 1000 / 60, 1e-4);
  perto(m.pl[em('2026-08-31')], 1000 / 60, 1e-4);
  // Preço dobra em setembro: o valor de mercado acompanha a razão de preço.
  perto(m.pl[em('2026-09-25')], 2000 / 60, 1e-4);
  perto(m.dy[em('2026-09-25')], 0.025);
  assert.deepEqual(m.evEbitda.filter((x) => x != null), []); // sem EBITDA ancorado

  const est = m.estatisticas.pl;
  assert.equal(est.n, 7);
  perto(est.atual, m.pl[m.pl.length - 1], 1e-9);
  assert.equal(est.percentil, 100);
  // Média harmônica: o inverso da média de lucro/preço (2/25 + 4 × 60/1000 + 60/2000 = 0,35 em 7 meses).
  perto(est.media, 7 / 0.35, 1e-3);
  assert.equal(est.tipoMedia, 'harmonica');
  perto(est.mediana, 1000 / 60, 1e-3);
  assert.ok(est.banda.inferior < est.media && est.banda.superior > est.media, 'banda em volta da média');
  assert.equal(m.estatisticas.dy.tipoMedia, 'aritmetica');
  assert.match(m.premissa, /ações na data \/ ações de hoje/);
  assert.equal(m.acoes, null, 'sem série, a quantidade de hoje');
  assert.match(m.premissa, /45 dias/);
});

test('múltiplos no tempo: o ponto de hoje usa o balanço já entregue, antes do prazo da CVM', () => {
  // 05/11/2026: o 3T26 já está na base (entregue cedo, como o do Itaú), e o prazo do ITR é 14/11.
  const d = diasUteis('2025-01-02', '2026-11-05');
  const c = d.map(() => 10);
  const pl = { patrimonioLiquido: 500 };
  const fundamentos = {
    anuais: [anu('2025-12-31', { lucroLiquido: 40, ...pl })],
    trimestrais: [
      tri('2025-03-31', { lucroLiquido: 10, ...pl }), tri('2025-06-30', { lucroLiquido: 10, ...pl }),
      tri('2025-09-30', { lucroLiquido: 10, ...pl }), tri('2025-12-31', { lucroLiquido: 10, ...pl, derivado: true }),
      tri('2026-03-31', { lucroLiquido: 10, ...pl }), tri('2026-06-30', { lucroLiquido: 10, ...pl }),
      tri('2026-09-30', { lucroLiquido: 30, patrimonioLiquido: 625 }),
    ],
  };
  const mercado = { valorDeMercado: 2000, acoes: 200, preco: 10, precoEm: '2026-11-05' };
  const m = multiplosNoTempo({ fundamentos, mercadoHoje: mercado, precoAjustado: { d, c }, proventos: [], anos: 5 });
  const em = (data) => m.datas.indexOf(data);
  assert.equal(m.datas[m.datas.length - 1], '2026-11-05');
  // 30/10: pelo prazo, o 3T26 ainda não era publicável; doze meses até o 2T26.
  perto(m.pl[em('2026-10-30')], 2000 / 40);
  perto(m.pvp[em('2026-10-30')], 4);
  // Hoje: o 3T26 entra no lucro (10 + 10 + 10 + 30) e no balanço. A série guarda quatro casas.
  perto(m.pl[em('2026-11-05')], 2000 / 60, 1e-4);
  perto(m.pvp[em('2026-11-05')], 3.2);
  // E o `atual` da série é o número da tela.
  const ind = indicadoresDaEmpresa({ fundamentos, mercado, proventos: [], hoje: '2026-11-05' });
  perto(m.estatisticas.pl.atual, ind.valores.pl, 1e-4, 'P/L atual da série = P/L de 12 meses');
  perto(m.estatisticas.pvp.atual, ind.valores.pvp, 1e-9, 'P/VP atual da série = P/VP de hoje');
  assert.match(m.premissa, /ponto de hoje usa todas as já entregues/);

  // A DFP entregue em fevereiro: o 4T26 vale hoje, e não no fim de janeiro (prazo da DFP em 31/03).
  const d2 = diasUteis('2025-01-02', '2027-02-26');
  const f2 = {
    anuais: [...fundamentos.anuais, anu('2026-12-31', { lucroLiquido: 70, ...pl })],
    trimestrais: [...fundamentos.trimestrais, tri('2026-12-31', { lucroLiquido: 20, ...pl, derivado: true })],
  };
  const mercado2 = { ...mercado, precoEm: '2027-02-26' };
  const m2 = multiplosNoTempo({ fundamentos: f2, mercadoHoje: mercado2, precoAjustado: { d: d2, c: d2.map(() => 10) }, proventos: [], anos: 5 });
  perto(m2.pl[m2.datas.indexOf('2027-01-29')], 2000 / 60, 1e-4);
  perto(m2.pl[m2.datas.length - 1], 2000 / 70, 1e-4);
  perto(m2.estatisticas.pl.atual, indicadoresDaEmpresa({ fundamentos: f2, mercado: mercado2, proventos: [], hoje: '2027-02-26' }).valores.pl, 1e-4);
});

test('razão de ações: degrau que vale para o mês inteiro, o primeiro antes dele, 1 sem série', () => {
  const serie = [['2020-03-31', 0.5], ['2021-12-31', 0.8], ['2026-09-30', 1]];
  perto(razaoDeAcoes(serie, '2019-05-31'), 0.5);
  // A composição de 31/12 vale para o último pregão do ano (30/12); a de 30/09 ainda vale em novembro.
  perto(razaoDeAcoes(serie, '2021-12-30'), 0.8);
  perto(razaoDeAcoes(serie, '2021-11-30'), 0.5);
  perto(razaoDeAcoes(serie, '2026-11-13'), 1);
  assert.equal(razaoDeAcoes(null, '2026-11-13'), 1);
  assert.equal(razaoDeAcoes([], '2026-11-13'), 1);
});

test('múltiplos no tempo: valor de mercado do passado com a quantidade de ações da época', () => {
  const d = diasUteis('2025-01-02', '2026-09-25');
  const c = d.map((x) => (x >= '2026-09-01' ? 20 : 10));
  const pl = { patrimonioLiquido: 500 };
  const fundamentos = {
    anuais: [anu('2025-12-31', { lucroLiquido: 40, patrimonioLiquido: 500 })],
    trimestrais: [
      tri('2025-03-31', { lucroLiquido: 10, ...pl }), tri('2025-06-30', { lucroLiquido: 10, ...pl }),
      tri('2025-09-30', { lucroLiquido: 10, ...pl }), tri('2025-12-31', { lucroLiquido: 10, ...pl, derivado: true }),
      tri('2026-03-31', { lucroLiquido: 30, ...pl }), tri('2026-06-30', { lucroLiquido: 10, ...pl }),
    ],
  };
  const base = { fundamentos, mercadoHoje: { valorDeMercado: 2000, precoEm: '2026-09-25' }, precoAjustado: { d, c }, proventos: [], anos: 5 };
  // Metade das ações de hoje até o aumento de capital do 2T26.
  const acoes = [['2025-01-02', 0.5], ['2026-06-30', 1]];
  const sem = multiplosNoTempo(base);
  const com = multiplosNoTempo({ ...base, acoes });
  const em = (data) => com.datas.indexOf(data);
  assert.deepEqual(com.datas, sem.datas);
  perto(sem.pl[em('2026-05-29')], 1000 / 60, 1e-4);
  perto(com.pl[em('2026-05-29')], 500 / 60, 1e-4);
  perto(com.pvp[em('2025-12-31')], 1);
  // Depois do aumento e no pregão de referência, igual: o último ponto bate com o indicador de hoje.
  perto(com.pl[em('2026-08-31')], 1000 / 60, 1e-4);
  perto(com.pl[em('2026-09-25')], 2000 / 60, 1e-4);
  assert.deepEqual(com.acoes, acoes);
  // Série que não termina em 1 (último degrau a 0,98, dentro dos 10% da B3): a referência normaliza.
  const quase = multiplosNoTempo({ ...base, acoes: [['2025-01-02', 0.49], ['2026-06-30', 0.98]] });
  perto(quase.pl[em('2026-09-25')], 2000 / 60, 1e-4);
  perto(quase.pl[em('2026-05-29')], (1000 * 0.49) / 0.98 / 60, 1e-4);
});

test('proventos na escala de hoje: fator do evento até a data-limite', () => {
  const p = proventosNaEscalaDeHoje([{ dataCom: '2025-04-10', valor: 2 }, { dataCom: '2025-04-15', valor: 1 }], [{ ate: '2025-04-14', fator: 0.5 }]);
  perto(p[0].valor, 1); perto(p[1].valor, 1);
});

// ---------------------------------------------------------------------------
// Desempenho
// ---------------------------------------------------------------------------

test('desempenho: janelas de calendário, série parada e ponto de partida velho', () => {
  const d = diasUteis('2020-01-01', '2026-09-25');
  const c = d.map((x) => (x > '2026-08-25' ? 110 : 100));
  const r = desempenho({ precoAjustado: { d, c }, hoje: '2026-09-25' });
  perto(r.retornos.m1, 0.1); perto(r.retornos.m3, 0.1); perto(r.retornos.ytd, 0.1); perto(r.retornos.a5, 0.1);
  assert.equal(r.retornos.d1, 0);
  assert.equal(r.retornosTotais, null);
  // Retorno total: mesmas janelas, sem d1 (provento reinvestido não tem "ontem" útil).
  const total = desempenho({ precoAjustado: { d, c }, retornoTotal: { d, c: c.map((x, k) => x * (1 + k / 1e4)) }, hoje: '2026-09-25' });
  assert.deepEqual(Object.keys(total.retornosTotais), ['m1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5']);
  assert.ok(total.retornosTotais.a1 > total.retornos.a1);

  const curta = desempenho({ precoAjustado: { d: d.filter((x) => x >= '2023-01-02'), c: c.slice(d.indexOf('2023-01-02')) }, hoje: '2026-09-25' });
  assert.equal(curta.retornos.a5, null);
  perto(curta.retornos.a2, 0.1);

  const parada = desempenho({ precoAjustado: { d: d.filter((x) => x <= '2026-09-01'), c }, hoje: '2026-09-25' });
  assert.equal(parada.retornos.m1, null);
  assert.ok(parada.avisos.length);

  // Papel sem negócio de julho a setembro: o "1 mês" partiria de julho.
  const dg = d.filter((x) => x <= '2026-07-01' || x >= '2026-09-01');
  const iliquida = desempenho({ precoAjustado: { d: dg, c: dg.map(() => 100) }, hoje: '2026-09-25' });
  assert.equal(iliquida.retornos.m1, null);
  assert.equal(iliquida.retornos.a1, 0);
});

test('desempenho: vol anualizada por √252, beta exato e drawdown', () => {
  const d = diasUteis('2021-01-01', '2026-09-25');
  let soma = 0;
  const r = d.map((_, k) => (k === 0 ? 0 : 0.01 * Math.sin(k * 1.3)));
  const ibov = d.map((_, k) => { soma += r[k]; return 100 * Math.exp(soma); });
  const papel = ibov.map((x) => 50 * (x / 100) ** 2); // log-retorno exatamente o dobro
  const res = desempenho({ precoAjustado: { d, c: papel }, bench: { ibov: { d, c: ibov }, cdi: null }, hoje: '2026-09-25' });
  perto(res.risco.beta1a, 2, 1e-9, 'beta');

  // Vol conferida pela definição: log-retornos da janela de 12 meses, desvio amostral × √252.
  const inicio = d.findIndex((x) => x > '2025-09-25') - 1;
  const lr = [];
  for (let k = inicio + 1; k < d.length; k++) lr.push(Math.log(papel[k] / papel[k - 1]));
  const m = lr.reduce((a, b) => a + b, 0) / lr.length;
  const sd = Math.sqrt(lr.reduce((a, b) => a + (b - m) ** 2, 0) / (lr.length - 1));
  perto(res.risco.vol1a, sd * Math.sqrt(252), 1e-12, 'vol');
  assert.ok(res.bench.ibov && res.bench.cdi === null);

  // Drawdown: sobe a 120, cai a 60, volta a 90.
  const n = d.length;
  const dd = d.map((_, k) => (k < n / 3 ? 100 + (20 * k) / (n / 3) : k < (2 * n) / 3 ? 60 : 90));
  const x = desempenho({ precoAjustado: { d, c: dd }, hoje: '2026-09-25' });
  perto(x.risco.drawdownMax5a, -0.5, 1e-2);
  perto(x.risco.drawdownAtual, 90 / Math.max(...dd.slice(d.findIndex((t) => t > '2021-09-25'))) - 1, 1e-9);
  perto(x.risco.max52, 90); perto(x.risco.min52, 90); perto(x.risco.distMax52, 0);

  // Médias móveis em pregões.
  const rampa = d.map((_, k) => k + 1);
  const y = desempenho({ precoAjustado: { d, c: rampa }, hoje: '2026-09-25' });
  perto(y.risco.mm200, n - 99.5); perto(y.risco.mm50, n - 24.5);
  assert.equal(y.risco.acimaMm200, true);
});

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

const PIO_2024 = { lucroLiquido: 50, ativoTotal: 1000, caixaOperacional: 60, dividaLongo: 200, ativoCirculante: 300, passivoCirculante: 200, receita: 500, lucroBruto: 150 };
const PIO_2025 = { lucroLiquido: 80, ativoTotal: 1000, caixaOperacional: 100, dividaLongo: 150, ativoCirculante: 400, passivoCirculante: 200, receita: 600, lucroBruto: 200 };

test('Piotroski: oito critérios avaliáveis, emissão nula declarada', () => {
  const p = piotroski({ anuais: [anu('2024-12-31', PIO_2024), anu('2025-12-31', PIO_2025)] });
  assert.equal(p.pontos, 8); assert.equal(p.maximo, 8);
  assert.equal(p.criterios.find((c) => c.id === 'emissao').ok, null);
  perto(p.criterios.find((c) => c.id === 'deltaRoa').valor, 0.03);

  const pior = piotroski({ anuais: [anu('2024-12-31', PIO_2024), anu('2025-12-31', { ...PIO_2025, caixaOperacional: 70 })] });
  assert.equal(pior.pontos, 7);
  assert.equal(pior.criterios.find((c) => c.id === 'accrual').ok, false);

  assert.equal(piotroski({ anuais: [anu('2025-12-31', PIO_2025)] }), null);
  assert.equal(piotroski({ anuais: [anu('2023-12-31', PIO_2024), anu('2025-12-31', PIO_2025)] }), null);
  assert.equal(piotroski({ anuais: [anu('2024-12-31', PIO_2024), anu('2025-12-31', PIO_2025)] }, { financeira: true }), null);
  assert.equal(piotroski({ anuais: [anu('2024-12-31', { ...PIO_2024, plano: 'financeiro' }), anu('2025-12-31', { ...PIO_2025, plano: 'financeiro' })] }), null);
});

test("Altman Z'': coeficientes, zonas e prejuízo acumulado", () => {
  const a = altmanZ({ anuais: [anu('2025-12-31', {
    ativoTotal: 1000, ativoCirculante: 400, passivoCirculante: 200, passivoNaoCirculante: 300,
    patrimonioLiquido: 500, reservasLucro: 150, capitalSocial: 300, ebit: 100,
  })] });
  perto(a.z, 6.56 * 0.2 + 3.26 * 0.15 + 6.72 * 0.1 + 1.05 * 1);
  assert.equal(a.zona, 'segura');

  const b = altmanZ({ anuais: [anu('2025-12-31', {
    ativoTotal: 1000, ativoCirculante: 400, passivoCirculante: 200, passivoNaoCirculante: 600,
    patrimonioLiquido: 200, reservasLucro: 0, capitalSocial: 300, ebit: 20,
  })] });
  perto(b.componentes.x2, -0.1);
  assert.match(b.componentes.baseX2, /prejuízo acumulado/);
  perto(b.z, 1.3829, 1e-9);
  assert.equal(b.zona, 'cinzenta');

  assert.equal(altmanZ({ anuais: [anu('2025-12-31', { ativoTotal: 1000, ativoCirculante: 400, passivoCirculante: 200, patrimonioLiquido: 500, ebit: 100 })] }), null);
  assert.equal(altmanZ({ anuais: [anu('2025-12-31', { plano: 'financeiro', ativoTotal: 1000 })] }), null);
});

test('Fórmula Mágica: EY e ROIC de Greenblatt, e o ranking pela soma de postos', () => {
  const ind = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: MERCADO, proventos: [], hoje: HOJE });
  const fm = formulaMagica(ind);
  perto(fm.earningsYield, 80 / 1050); perto(fm.roicGreenblatt, 80 / (1000 - 60 - 40));
  const soValores = formulaMagica(ind.valores);
  perto(soValores.earningsYield, 80 / 1050);
  assert.equal(soValores.roicGreenblatt, null);

  const rank = rankingFormulaMagica({
    A: { earningsYield: 0.1, roicGreenblatt: 0.2 }, B: { earningsYield: 0.2, roicGreenblatt: 0.1 },
    C: { earningsYield: 0.05, roicGreenblatt: 0.05 }, D: { earningsYield: null, roicGreenblatt: 0.5 },
  });
  assert.deepEqual(rank, { A: 1, B: 2, C: 3 });
});

// ---------------------------------------------------------------------------
// Valuation
// ---------------------------------------------------------------------------

test('valuation: cada método com a própria premissa, e nulo com motivo quando não se aplica', () => {
  const ind = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: MERCADO, proventos: [{ dataCom: '2026-05-01', valor: 0.6 }], hoje: HOJE });
  const proventos = [
    { dataCom: '2026-05-01', valor: 0.6 }, { dataCom: '2025-05-01', valor: 0.5 }, { dataCom: '2024-05-01', valor: 0.4 },
  ];
  const v = valuation({
    indicadores: ind, fundamentos: industrial(), proventos, hoje: HOJE,
    consenso: { alvoMediano: 12, casas: 4 }, historico: { estatisticas: { pl: { media: 20 } } },
    setor: { medianas: { pl: 20, pvp: 1.5 } },
  });
  perto(v.graham.preco, Math.sqrt(22.5 * 0.36 * 4.5));
  perto(v.bazin.dpaMedio, 0.5); perto(v.bazin.preco, 0.5 / 0.06); assert.equal(v.bazin.anos, 3);
  perto(v.gordon.g, 0.05); perto(v.gordon.d1, 0.63); perto(v.gordon.preco, 0.63 / 0.07);
  perto(v.historico.preco, 0.36 * 20);
  perto(v.setorial.precoPl, 7.2); perto(v.setorial.precoPvp, 6.75); perto(v.setorial.preco, (7.2 + 6.75) / 2);
  assert.deepEqual(v.consenso, { preco: 12, casas: 4 });

  // LPA negativo: sem Graham, sem histórico. Proventos só em 2 dos 3 anos: sem Bazin.
  const neg = { valores: { ...ind.valores, lpa: -0.5, lpaPapel: -0.5, cagrLucro5: null, proventos12m: 0.6 } };
  const w = valuation({ indicadores: neg, proventos: proventos.slice(0, 2), hoje: HOJE, historico: { estatisticas: { pl: { media: 20 } } } });
  assert.equal(w.graham, null); assert.match(w.motivos.graham, /negativo/);
  assert.equal(w.bazin, null); assert.match(w.motivos.bazin, /3 anos/);
  assert.equal(w.historico, null);
  perto(w.gordon.g, 0); perto(w.gordon.preco, 0.6 / 0.12); // sem CAGR, g = 0 declarado
  assert.equal(w.setorial, null); assert.equal(w.consenso, null);
  assert.ok(w.motivos.setorial && w.motivos.consenso);

  // Crescimento negativo não vira g negativo.
  const q = valuation({ indicadores: { valores: { ...ind.valores, cagrLucro5: -0.2 } }, proventos: [], hoje: HOJE });
  perto(q.gordon.g, 0);
});

// ---------------------------------------------------------------------------
// Percentis, fatores e raio-X
// ---------------------------------------------------------------------------

test('percentis: empate pela média dos postos, nulo fora, menor-é-melhor invertido', () => {
  const v = { A: 1, B: 2, C: 2, D: 3, E: null, F: NaN };
  assert.deepEqual(percentis(v), { A: 0, B: 50, C: 50, D: 100 });
  assert.deepEqual(percentis(v, { menorEhMelhor: true }), { A: 100, B: 50, C: 50, D: 0 });
  assert.deepEqual(percentis({ X: 5 }), { X: 50 });
  assert.deepEqual(percentis({}), {});
  const cinco = percentis({ A: 10, B: 20, C: 20, D: 20, E: 30 });
  assert.equal(cinco.B, 50); assert.equal(cinco.A, 0); assert.equal(cinco.E, 100);
});

test('fatores: média dos percentis orientados, com mínimo de componentes', () => {
  const linha = {
    prefixo: 'AAAA', preco: 10, temFundamentos: true,
    indicadores: { lpa: 1, vpa: 5, evEbitda: 6, psr: 1, pl: 10, pvp: 2, roe: 0.2, roic: 0.15, margemLiquida: 0.1, divLiqEbitda: 1, cagrReceita5: 0.1, cagrLucro5: 0.12, dy: 0.06 },
    scores: { piotroski: 6, piotroskiMax: 8 },
    retornos: { m6: 0.1, a1: 0.2 }, risco: { distMax52: -0.05, vol1a: 0.3, beta1a: 1, drawdownMax5a: -0.4 },
  };
  const planos = valoresParaFatores(linha);
  perto(planos.lucroSobrePreco, 0.1); perto(planos.patrimonioSobrePreco, 0.5); perto(planos.piotroski, 0.75);
  for (const campo of Object.keys(CAMPOS_DE_PERCENTIL)) assert.ok(campo in planos, campo);

  const pct = { lucroSobrePreco: 80, patrimonioSobrePreco: 60, evEbitda: 40, roe: 90, dy: 30, m6: 50, vol1a: 20, beta1a: 40 };
  const f = fatores(linha, pct);
  perto(f.valor, 60);
  assert.equal(f.qualidade, null); // só o ROE: abaixo do mínimo de 2 componentes
  assert.equal(f.crescimento, null);
  perto(f.dividendos, 30); perto(f.momento, 50); perto(f.risco, 30);

  // Mapa do mercado inteiro ({ campo: { PREFIXO: pct } }) dá o mesmo resultado.
  const mercado = Object.fromEntries(Object.entries(pct).map(([k, x]) => [k, { AAAA: x, BBBB: 0 }]));
  assert.deepEqual(fatores(linha, mercado), f);

  // Sem fundamentos (BDR, ETF): só os fatores de mercado.
  const bdr = fatores({ ...linha, temFundamentos: false }, pct);
  assert.equal(bdr.valor, null); perto(bdr.momento, 50);

  // Prejuízo continua no fator valor, no fim da fila, em vez de sumir.
  const prejuizo = valoresParaFatores({ ...linha, indicadores: { ...linha.indicadores, lpa: -1, pl: null } });
  perto(prejuizo.lucroSobrePreco, -0.1);
});

const temComparacao = /mediana|média|contra|percentil|do mercado|corte|cotação|valor de mercado/;

test('raio-X: de 6 a 10 frases, cada uma com número e comparação', () => {
  const f = industrial();
  const ind = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [{ dataCom: '2026-05-01', valor: 0.6 }], hoje: HOJE });
  const historico = historicoDeIndicadores(f);
  const d = diasUteis('2021-09-01', '2026-09-25');
  const multiplos = {
    datas: d.filter((x, k) => k === d.length - 1 || x.slice(0, 7) !== d[k + 1].slice(0, 7)),
    estatisticas: { pl: { media: 18, desvio: 3, atual: 25, percentil: 92, n: 61 }, pvp: { media: 2.1, desvio: 0.2, atual: 2, percentil: 40, n: 61 } },
  };
  const linha = {
    prefixo: 'AAAA', preco: 9, valorDeMercado: 900, financeira: false,
    indicadores: ind.valores,
    retornos: { a1: 0.35 }, risco: { vol1a: 0.32, distMax52: -0.18, max52: 10.98 },
    scores: { piotroski: 7, piotroskiMax: 8, altman: 0.8, altmanZona: 'risco' },
    research: { casas: 8, alvoMediano: 11.25 },
    percentisMercado: { a1: 90, vol1a: 30, cagrReceita5: 80, piotroski: 85 },
  };
  const setor = { nome: 'Bancos', nivel: 'segmento', empresas: 12, medianas: { pl: 12, pvp: 1.9, evEbitda: 8, dy: 0.05, roe: 0.15, divLiqEbitda: 1.2 } };
  const frases = raioX({ linha, setor, historico, multiplos });
  assert.ok(frases.length >= 6 && frases.length <= 10, `${frases.length} frases`);
  for (const { tom, texto } of frases) {
    assert.ok(['positivo', 'negativo', 'neutro'].includes(tom), tom);
    assert.match(texto, /\d/, texto);
    assert.match(texto, temComparacao, texto);
    assert.equal(/—/.test(texto), false, 'sem travessão');
  }
  assert.deepEqual(frases[0], { tom: 'negativo', texto: 'P/L de 25,0x, acima da mediana de 12,0x no segmento Bancos.' });
  assert.deepEqual(frases[1], { tom: 'negativo', texto: 'P/L de 25,0x, acima da média de 18,0x dos últimos 5 anos (percentil 92 da própria série).' });
  assert.ok(frases.some((x) => x.texto === 'Preço-alvo mediano de R$ 11,25 entre 8 casas, 25,0% acima da cotação de R$ 9,00.' && x.tom === 'positivo'));
  // Com dado de sobra, o teto de 10 corta pela ordem de leitura: a vol fica de fora.
  assert.equal(frases.length, 10);
  assert.equal(frases.some((x) => /Volatilidade/.test(x.texto)), false);

  // Percentil de vol orientado: 30 quer dizer mais volátil que 70% do mercado.
  const enxuta = raioX({ linha: { ...linha, research: null, scores: {} }, setor, historico, multiplos });
  assert.ok(enxuta.some((x) => x.texto === 'Volatilidade de 32,0% ao ano, maior que a de 70% do mercado.' && x.tom === 'negativo'));

  // Grupo pequeno não serve de régua; empresa sem dado recebe menos frases, sem enchimento.
  const pouco = raioX({ linha: { indicadores: { pl: 10 } }, setor: { ...setor, empresas: 2 } });
  assert.deepEqual(pouco, []);
});

// ---------------------------------------------------------------------------
// Fumaça com a base real
// ---------------------------------------------------------------------------

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * Outros processos reescrevem `cache/` enquanto este teste roda (o coletor de
 * fundamentos grava o arquivo inteiro de novo). JSON pela metade não é
 * defeito do cálculo: espera e lê de novo. E os leitores dos módulos guardam
 * a primeira leitura, inclusive a vazia, então cada tentativa importa uma
 * instância nova.
 */
async function comPaciencia(rotulo, fn, { tentativas = 10, intervalo = 3000 } = {}) {
  let erro = null;
  for (let k = 0; k < tentativas; k++) {
    try {
      const r = await fn(k);
      if (r) return r;
      erro = new Error(`${rotulo}: resultado vazio`);
    } catch (e) { erro = e; }
    await esperar(intervalo);
  }
  throw new Error(`${rotulo}: ${erro?.message}`);
}

const lerJson = (arquivo) => comPaciencia(arquivo, () => JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', arquivo), 'utf8')));
const importar = (arquivo, k) => import(`${new URL(`../api/${arquivo}`, import.meta.url).href}?tentativa=${k}-${process.pid}`);

test('fumaça com dados reais: PETR, ITUB, WEGE e TAEE em ordem de grandeza', async () => {
  await lerJson('fundamentos.json');
  const proventosBase = (await lerJson('simulador-proventos.json')).series;
  const eventos = (await lerJson('simulador-eventos.json')).series;
  const cdi = await lerJson('simulador-cdi.json');

  const carregar = async (prefixo, ticker) => comPaciencia(`base real de ${ticker}`, async (k) => {
    const { consultarFundamentos } = await importar('_fundamentos.js', k);
    const { multiplosDoAtivo } = await importar('_multiplos.js', k);
    const { serieDoAtivo, precoDaClasse } = await importar('_precos-ativo.js', k);
    const fundamentos = await consultarFundamentos(prefixo);
    const serie = await serieDoAtivo(ticker, { estrito: true });
    const bova = await serieDoAtivo('BOVA11', { estrito: true });
    if (!fundamentos.encontrado || !serie.c.length || !bova.c.length) return null;
    const preco = serie.c[serie.c.length - 1];
    const m = await multiplosDoAtivo({ prefixo, ticker, preco, fundamentos, precoDe: precoDaClasse });
    return { fundamentos, serie, bova, preco, m };
  });

  const ajustar = (s, t) => {
    const c = [...s.c];
    for (const e of eventos[t] || []) for (let k = 0; k < s.d.length && s.d[k] <= e.dt; k++) c[k] *= e.razao;
    return { d: s.d, c };
  };
  let fator = 1;
  const indiceCdi = { d: cdi.d, c: cdi.t.map((t) => (fator *= 1 + t)) };

  const resultado = {};
  for (const [prefixo, ticker] of [['PETR', 'PETR4'], ['ITUB', 'ITUB4'], ['WEGE', 'WEGE3'], ['TAEE', 'TAEE11']]) {
    const { fundamentos, serie, bova, preco, m } = await carregar(prefixo, ticker);
    const hoje = serie.d[serie.d.length - 1];
    const p = proventosBase[ticker];
    const proventos = p.d.map((d, k) => ({ dataCom: d, valor: p.v[k], tipo: p.t?.[k] ?? null, pagamento: p.p?.[k] ?? null }));
    const mercado = { valorDeMercado: m.valorDeMercado, acoes: m.acoes, financeira: m.financeira, preco, precoEm: hoje, mercadoAproximado: m.mercadoAproximado };
    const ind = indicadoresDaEmpresa({ fundamentos, mercado, proventos, hoje });
    const precoAjustado = ajustar(serie, ticker);
    const mt = multiplosNoTempo({ fundamentos, mercadoHoje: mercado, precoAjustado, proventos, anos: 5 });
    const de = desempenho({ precoAjustado, bench: { ibov: bova, cdi: indiceCdi }, hoje });
    const h = historicoDeIndicadores(fundamentos, { financeira: m.financeira });
    resultado[prefixo] = { ind, mt, de, h, m, preco, hoje, fundamentos };

    const v = ind.valores;
    assert.equal(ind.base.tipo, '12 meses', `${prefixo}: base`);
    // O P/L e o P/VP daqui são os de `_multiplos.js` quando a base de lucro e
    // de patrimônio é a mesma (sem os campos novos, é).
    if (ind.componentes.lucroBase === 'lucroLiquido') perto(v.pl, m.pl, 1e-9, `${prefixo} P/L igual ao _multiplos`);
    else perto(v.pl, m.pl, 0.15, `${prefixo} P/L perto do _multiplos`);
    if (v.patrimonio === m.patrimonio) perto(v.pvp, m.pvp, 1e-9, `${prefixo} P/VP igual ao _multiplos`);
    if (!m.financeira && Number.isFinite(m.evEbitda)) perto(v.evEbitda, m.evEbitda, 1e-9, `${prefixo} EV/EBITDA igual ao _multiplos`);
    // preço / LPA por papel cotado reproduz o P/L, inclusive na unit; o LPA é por ação em circulação.
    perto(preco / v.lpaPapel, v.pl, 1e-9, `${prefixo} preço/LPA do papel`);
    if (prefixo === 'TAEE') perto(v.lpa, v.lpaPapel, 1e-12, 'TAEE11: na unit os dois são por unit');
    else perto(v.lpa, v.lucro12m / m.acoes, 1e-9, `${prefixo} LPA por ação`);
    // O último ponto da série mensal é o de hoje.
    assert.equal(mt.datas[mt.datas.length - 1], hoje);
    perto(mt.estatisticas.pl.atual, v.pl, 1e-4, `${prefixo} P/L atual da série`);
    assert.ok(mt.datas.length >= 55 && mt.datas.length <= 62, `${prefixo}: ${mt.datas.length} meses`);
    // Depois da regra de base fresca, nenhum mês da Petrobras a 60 vezes.
    for (const x of mt.pl) if (x != null) assert.ok(x > 0 && x < 80, `${prefixo}: P/L histórico ${x}`);
    entre(de.risco.vol1a, 0.08, 0.8, `${prefixo} vol`);
    entre(de.risco.beta1a, 0, 2.5, `${prefixo} beta`);
    entre(de.risco.drawdownMax5a, -0.9, 0, `${prefixo} drawdown`);
    entre(de.bench.cdi.a1, 0.02, 0.3, 'CDI de 12 meses');
    entre(de.bench.ibov.a1, -0.5, 1, 'Ibovespa de 12 meses');
    entre(v.dy, 0.01, 0.35, `${prefixo} DY`);
    assert.ok(h.anual.length >= 4, `${prefixo}: exercícios`);
  }

  const petr = resultado.PETR.ind.valores;
  entre(petr.pl, 2, 15, 'PETR P/L'); entre(petr.pvp, 0.5, 3, 'PETR P/VP');
  entre(petr.evEbitda, 1.5, 8, 'PETR EV/EBITDA'); entre(petr.divLiqEbitda, 0.2, 4, 'PETR DL/EBITDA');
  entre(petr.roe, 0.05, 0.6, 'PETR ROE'); entre(petr.margemLiquida, 0.03, 0.5, 'PETR margem');
  entre(petr.receita12m, 3e11, 8e11, 'PETR receita'); entre(petr.lucro12m, 2e10, 3e11, 'PETR lucro');
  // Campos novos da CVM: só conferidos quando o coletor já os entrega.
  const balPetr = resultado.PETR.fundamentos.trimestrais.at(-1);
  if (Number.isFinite(balPetr.ativoCirculante)) entre(petr.liquidezCorrente, 0.3, 3, 'PETR liquidez corrente');
  if (petr.margemBruta != null) entre(petr.margemBruta, 0.2, 0.7, 'PETR margem bruta');
  if (petr.payout != null) entre(petr.payout, 0.1, 1.5, 'PETR payout');
  const alt = altmanZ(resultado.WEGE.fundamentos);
  if (alt) assert.equal(alt.zona, 'segura', `WEG com Z'' ${alt.z}`);
  const petr2025 = resultado.PETR.h.anual.find((p) => p.fim === '2025-12-31');
  perto(petr2025.margemLiquida, petr2025.lucroLiquido / petr2025.receita, 1e-12, 'PETR margem 2025');

  const itub = resultado.ITUB.ind;
  assert.equal(resultado.ITUB.m.financeira, true);
  assert.equal(itub.valores.ev, null); assert.equal(itub.valores.evEbitda, null);
  assert.match(itub.motivos.evEbitda, /financeira/);
  entre(itub.valores.pvp, 1, 4, 'ITUB P/VP'); entre(itub.valores.roe, 0.12, 0.35, 'ITUB ROE'); entre(itub.valores.pl, 5, 18, 'ITUB P/L');
  assert.equal(piotroski(resultado.ITUB.fundamentos, { financeira: true }), null);
  assert.equal(altmanZ(resultado.ITUB.fundamentos, { financeira: true }), null);
  const pio = piotroski(resultado.PETR.fundamentos);
  assert.ok(pio && pio.maximo >= 5 && pio.pontos <= pio.maximo, 'Piotroski da Petrobras');

  const wege = resultado.WEGE.ind.valores;
  entre(wege.pl, 15, 60, 'WEGE P/L'); entre(wege.roe, 0.15, 0.5, 'WEGE ROE'); entre(wege.margemEbit, 0.1, 0.35, 'WEGE margem EBIT');
  assert.ok(wege.dividaLiquida < 0, 'WEG tem caixa líquido');

  const taee = resultado.TAEE.ind;
  entre(taee.valores.dy, 0.04, 0.2, 'TAEE DY'); entre(taee.valores.pl, 4, 20, 'TAEE P/L');
  assert.ok(taee.avisos.some((a) => /papel cotado/.test(a)), 'TAEE11 é unit');

  // Raio-X com a Petrobras de verdade: grupo e percentis de mentira, números reais.
  const r = resultado.PETR;
  const frases = raioX({
    linha: {
      prefixo: 'PETR', preco: r.preco, valorDeMercado: r.m.valorDeMercado, financeira: false,
      indicadores: r.ind.valores, retornos: r.de.retornos, risco: r.de.risco,
      research: { casas: 10, alvoMediano: r.preco * 1.2 }, percentisMercado: { a1: 80, vol1a: 60 },
    },
    setor: { nome: 'Petróleo. Gás e Biocombustíveis', nivel: 'setor', empresas: 10, medianas: { pl: 7, evEbitda: 4, dy: 0.08, roe: 0.18, divLiqEbitda: 1.5 } },
    historico: r.h, multiplos: r.mt,
  });
  assert.ok(frases.length >= 6 && frases.length <= 10, `PETR: ${frases.length} frases`);
  for (const { texto } of frases) { assert.match(texto, /\d/); assert.match(texto, temComparacao, texto); }
});

// ---------------------------------------------------------------------------
// Achados dos verificadores independentes (28/09/2026): cada um com o caso que
// o reproduziu, para a regra não voltar sem ninguém ver.
// ---------------------------------------------------------------------------

test('duas classes: LPA e VPA por ação em circulação, preço justo pelo papel cotado', () => {
  // VM de 1.080 ao preço de 9 são 120 "papéis", mas as ações em circulação são 100 (a CMIG4).
  const r = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, valorDeMercado: 1080 }, proventos: [], hoje: HOJE });
  const v = r.valores;
  perto(v.lpa, 36 / 100); perto(v.vpa, 450 / 100);
  perto(v.lpaPapel, 36 / 120); perto(v.vpaPapel, 450 / 120);
  perto(9 / v.lpaPapel, v.pl, 1e-12, 'o P/L sai do papel cotado');
  assert.ok(r.avisos.some((a) => /duas classes/.test(a)), 'avisa a diferença');
  const g = valuation({ indicadores: r, proventos: [], hoje: HOJE });
  perto(g.graham.preco, Math.sqrt(22.5 * 0.3 * 3.75));
  // Classe única e unit: um número só (na unit, por unit, como o Fundamentus).
  const unit = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, acoes: 300 }, proventos: [], hoje: HOJE });
  perto(unit.valores.lpa, 0.36); perto(unit.valores.lpaPapel, 0.36);
  assert.ok(unit.avisos.some((a) => /papel cotado, que equivale a 3 ações/.test(a)));
  assert.equal(unit.avisos.some((a) => /duas classes/.test(a)), false);
});

test('lucro consolidado com minoritário relevante: ROE no mesmo perímetro, com aviso', () => {
  const f = industrial();
  delete f.trimestrais[2].lucroControladores; // a Klabin deixou a linha em branco no 2T26
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.equal(r.componentes.lucroBase, 'lucroLiquido');
  perto(r.valores.roe, 40 / 500); // e não 40 / 450, lucro do grupo sobre o capital de uma parte
  assert.equal(r.componentes.perimetroDoRoe, 'consolidado');
  assert.ok(r.avisos.some((a) => /Lucro consolidado.*10,0% do PL/.test(a)), r.avisos.join(' | '));
  // Minoritário irrelevante (2% do PL): o ROE fica sobre os controladores, sem aviso.
  f.trimestrais[3].naoControladores = 10;
  const s = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  perto(s.valores.roe, 40 / 490);
  assert.equal(s.avisos.some((a) => /Lucro consolidado/.test(a)), false);
});

test('giro do ativo: receita zero é linha não aberta, não giro zero', () => {
  const f = industrial();
  for (const p of f.trimestrais) p.receita = 0;
  const r = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  assert.equal(r.valores.giroAtivos, null);
  assert.match(r.motivos.giroAtivos, /receita zerada/);
});

test('payout: DVA sem distribuição cai nos proventos do exercício, e nunca vira zero sem prova', () => {
  const semDva = () => {
    const f = industrial();
    Object.assign(f.anuais[2], { dividendos: 0, jcp: 0, lucrosRetidos: 36 }); // a Vale de 2025
    return f;
  };
  // R$ 0,18 por papel com data-com em 2025, 100 papéis, lucro dos controladores de 36: 50%.
  const r = indicadoresDaEmpresa({ fundamentos: semDva(), mercado: MERCADO, proventos: [{ dataCom: '2025-06-01', valor: 0.18 }, { dataCom: '2026-02-01', valor: 9 }], hoje: HOJE });
  perto(r.valores.payout, 0.5);
  assert.equal(r.componentes.payout.base, 'proventos');
  assert.ok(r.avisos.some((a) => /DVA do exercício não abre/.test(a)));
  // Sem base de proventos e com dividendo pago no caixa: nulo, com motivo.
  const f = semDva();
  f.anuais[2].dividendosPagos = -20;
  const s = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: null, hoje: HOJE });
  assert.equal(s.valores.payout, null);
  assert.match(s.motivos.payout, /DVA não abre a distribuição/);
  // Sem prova nenhuma de distribuição, a DVA zerada vale: 0%.
  const t = indicadoresDaEmpresa({ fundamentos: semDva(), mercado: MERCADO, proventos: null, hoje: HOJE });
  assert.equal(t.valores.payout, 0);
  // O histórico usa a mesma regra, exercício a exercício.
  const h = historicoDeIndicadores(semDva(), { proventos: [{ dataCom: '2025-06-01', valor: 0.18 }], acoesDoPapel: 100 });
  perto(h.anual[2].payout, 0.5);
});

test('estatísticas de múltiplo: mês de lucro quase zero não domina a média', () => {
  // A Minerva: um mês a 4.376 vezes punha a média simples em 606,9.
  const e = estatisticas([20, 21, 19, 4376, 22], { harmonica: true });
  assert.equal(e.tipoMedia, 'harmonica');
  entre(e.media, 20, 30, 'média harmônica');
  perto(e.mediana, 21);
  perto(e.media, 5 / (1 / 20 + 1 / 21 + 1 / 19 + 1 / 4376 + 1 / 22), 1e-4);
  entre(e.desvio, 0, 20, 'desvio pelo rendimento');
  assert.ok(e.banda.inferior < e.media, 'banda inferior abaixo da média');
  // DY é rendimento: média simples.
  const dy = estatisticas([0.04, 0.06]);
  perto(dy.media, 0.05);
  assert.equal(dy.tipoMedia, 'aritmetica');
});

test('EBITDA: depreciação positiva é erro de subtração, não depreciação', () => {
  perto(ebitdaDe({ ebit: 100, depreciacaoAmortizacao: -30, valorAdicionado: 1 }), 130);
  assert.equal(ebitdaDe({ ebit: 100, depreciacaoAmortizacao: 481, valorAdicionado: 1 }), null); // o 4T25 da Rumo
});

test('raio-X: sair de caixa líquido para dívida é piora, e a comparação é pela diferença', () => {
  const frase = (antes, agora) => raioX({
    linha: { prefixo: 'X', valorDeMercado: 1000, indicadores: { dividaLiquida: 100, divLiqEbitda: agora } },
    historico: { anual: [anu('2020-12-31', { divLiqEbitda: antes })] },
  }).find((f) => /Dívida líquida/.test(f.texto));
  const alpa = frase(-1, 0.5); // a Alpargatas saía com tom positivo
  assert.equal(alpa.tom, 'negativo');
  assert.match(alpa.texto, /caixa líquido/);
  assert.equal(frase(3, 2).tom, 'positivo');
  assert.equal(frase(2.2, 2).tom, 'neutro');
  assert.equal(frase(1, 2).tom, 'negativo');
});

test('financeira pela B3 no plano industrial: sem EBIT, e o histórico também', () => {
  // A BR Partners: P/EBIT de 320 vezes e margem EBIT de 1,5%.
  const r = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, financeira: true }, proventos: [], hoje: HOJE });
  for (const c of ['pEbit', 'margemEbit', 'ebit12m', 'evEbit']) {
    assert.equal(r.valores[c], null, c);
    assert.match(r.motivos[c], /sem EBIT/, `motivo de ${c}`);
  }
  const h = historicoDeIndicadores(industrial(), { financeira: true });
  for (const linha of [...h.anual, ...h.trimestral]) {
    for (const c of ['ebitda', 'dividaBruta', 'dividaLiquida', 'margemEbit', 'capitalDeGiro']) assert.equal(linha[c], null, `${linha.fim} ${c}`);
  }
});

test('Piotroski: dívida de longo prazo ausente é desconhecida, não zero', () => {
  const f = industrial();
  for (const p of f.anuais) delete p.dividaLongo;
  f.anuais[1].fim = '2024-12-31';
  const pio = piotroski(f);
  const alav = pio.criterios.find((c) => c.id === 'alavancagem');
  assert.equal(alav.ok, null);
  assert.equal(alav.valor, null);
});

test('coletor e fundamentos na base real: os casos dos verificadores', async () => {
  const f = (await lerJson('fundamentos.json')).empresas;
  const { consultarFundamentos } = await import(`${new URL('../api/_fundamentos.js', import.meta.url).href}?verificadores-${process.pid}`);

  // Prefixo com dígito no fim (Águas do Rio 4, Vert-10, B100): a chave exata vem antes do corte.
  for (const p of ['RIS4', 'VE10', 'B100']) if (f[p]) assert.equal((await consultarFundamentos(p)).encontrado, true, p);
  assert.equal((await consultarFundamentos('PETR4')).prefixo, 'PETR');

  // Nenhuma saída de caixa positiva, nem depreciação, depois de isolar ou derivar.
  let trimestres = 0;
  for (const p of Object.keys(f)) {
    const fu = await consultarFundamentos(p);
    for (const q of fu.trimestrais) {
      trimestres++;
      for (const c of ['capex', 'dividendosPagos', 'depreciacaoAmortizacao']) {
        assert.ok(!(q[c] > 0), `${p} ${q.fim} ${c} = ${q[c]}`);
      }
      assert.notEqual(q.ativoTotal, 0, `${p} ${q.fim} ativo total zerado`);
    }
  }
  assert.ok(trimestres > 5000, `${trimestres} trimestres varridos`);

  // TIM: o consolidado de 2024 e 2025 veio zerado; o individual preenche, e o 4T25 é conta de verdade.
  const tim = await consultarFundamentos('TIMS');
  const quatro = tim.trimestrais.slice(-4);
  entre(quatro.reduce((t, q) => t + q.lucroLiquido, 0), 3e9, 6e9, 'TIMS lucro de 12 meses');
  for (const q of tim.trimestrais) if (q.fim >= '2024-01-01') assert.ok(q.receita > 0, `TIMS ${q.fim} receita ${q.receita}`);

  // Cyrela: o minoritário de sinal trocado é corrigido pela identidade, e o controlador fica.
  const cyre = await consultarFundamentos('CYRE');
  for (const q of cyre.trimestrais.slice(-4)) {
    assert.ok(Number.isFinite(q.lucroControladores), `CYRE ${q.fim} sem controlador`);
    perto(q.lucroControladores + q.lucroNaoControladores, q.lucroLiquido, 1e-3, `CYRE ${q.fim} identidade`);
  }

  // Cemig: o investimento em ativo de contrato é capex, e o FCF de 2025 é negativo.
  const cmig = (await consultarFundamentos('CMIG')).anuais.find((q) => q.fim === '2025-12-31');
  if (cmig) assert.ok(cmig.fcf < 0 && cmig.capex < -4e9, `CMIG capex ${cmig.capex} fcf ${cmig.fcf}`);

  // Metalúrgica Gerdau: o dividendo pago é o da controladora, não o que a Gerdau paga aos sócios dela.
  const goau = (await consultarFundamentos('GOAU')).anuais.find((q) => q.fim === '2025-12-31');
  if (goau) entre(goau.dividendosPagos, -8e8, -1e8, 'GOAU dividendo pago da controladora');

  // Vale 2022: custo com sinal trocado corrigido pela identidade do 3.03.
  const vale = (await consultarFundamentos('VALE')).anuais.find((q) => q.fim === '2022-12-31');
  if (vale) { assert.ok(vale.custo < 0); perto(vale.receita + vale.custo, vale.lucroBruto, 1e-3, 'VALE 2022'); }

  // BB Seguridade: receita zerada com lucro é linha não aberta.
  const bbse = (await consultarFundamentos('BBSE')).anuais.at(-1);
  assert.notEqual(bbse.receita, 0);
});

// ---------------------------------------------------------------------------
// Coletor da CVM: as regras puras, com os números dos casos que as motivaram
// ---------------------------------------------------------------------------

const coletor = () => import(`${new URL('../scripts/fundamentos.mjs', import.meta.url).href}?regras-${process.pid}`);
const MIL = 1e3;

test('coletor: IR zerado com o lucro igual ao LAIR, e o trimestre que só fecha no acumulado', async () => {
  const { descartarIncoerentes } = await coletor();
  const tres = (campos) => Object.fromEntries(campos.map((c) => [c, 3]));
  const trio = ['lucroLiquido', 'lucroControladores', 'lucroNaoControladores', 'lucroAntesIr', 'irCsll'];

  // Santander 2T26: IR zero no 3M, lucro = LAIR = 3.393.953; controlador 2.893.754 + minoritário 68.929.
  const sanb = () => ({ lucroLiquido: 3393953 * MIL, lucroControladores: 2893754 * MIL, lucroNaoControladores: 68929 * MIL, lucroAntesIr: 3393953 * MIL, irCsll: 0 });
  const p = sanb();
  const r = descartarIncoerentes(p, tres(trio), {}, { declaraIr: true });
  perto(p.lucroLiquido, 2962683 * MIL);
  perto(p.lucroControladores, 2893754 * MIL);
  assert.equal(p.irCsll, undefined);
  assert.ok(r.fora.includes('irCsll') && r.corrigidos.includes('lucroLiquido'));
  assert.match(r.motivos.irCsll, /IR entregue zerado/);

  // Empresa que não declara IR (prejuízo fiscal, holding): lucro = LAIR é de verdade, e os filhos que não fecham saem.
  const q = sanb();
  descartarIncoerentes(q, tres(trio), {}, { declaraIr: false });
  perto(q.lucroLiquido, 3393953 * MIL);
  assert.equal(q.lucroControladores, undefined);

  // Filhos em branco com IR zero: somá-los zeraria o lucro. O lucro fica, os filhos saem.
  const branco = { lucroLiquido: -23.4e6, lucroControladores: 0, lucroNaoControladores: 0, lucroAntesIr: -23.4e6, irCsll: 0 };
  descartarIncoerentes(branco, tres(trio), {}, { declaraIr: true });
  perto(branco.lucroLiquido, -23.4e6);
  assert.equal(branco.lucroControladores, undefined);

  // BTG 2T26: o 3M não fecha (4.929.600 + 234.425 contra 5.137.107), o 6M fecha. Vale o acumulado, com o vão dele.
  const vaos = tres(['lucroLiquido', 'lucroControladores', 'lucroNaoControladores']);
  const bpac = { lucroLiquido: 5137107 * MIL, lucroControladores: 4929600 * MIL, lucroNaoControladores: 234425 * MIL };
  const longo = {
    lucroLiquido: { valor: 10072273 * MIL, vao: 6 }, lucroControladores: { valor: 9663323 * MIL, vao: 6 }, lucroNaoControladores: { valor: 408950 * MIL, vao: 6 },
  };
  const b = descartarIncoerentes(bpac, vaos, {}, { longo });
  perto(bpac.lucroControladores, 9663323 * MIL);
  assert.equal(vaos.lucroControladores, 6);
  assert.deepEqual(b.fora, []);
  // Nenhuma das duas janelas fecha: os filhos saem, com o porquê.
  const nada = { lucroLiquido: 100e6, lucroControladores: 50e6, lucroNaoControladores: 10e6 };
  const n = descartarIncoerentes(nada, tres(['lucroLiquido', 'lucroControladores', 'lucroNaoControladores']), {}, {});
  assert.deepEqual(n.fora, ['lucroControladores', 'lucroNaoControladores']);
  assert.match(n.motivos.lucroControladores, /não somam/);
});

test('coletor: escala declarada errada vira mil vezes, e só com âncora', async () => {
  const { escalasTrocadas } = await coletor();
  const doc = (chave, refer, escala, valores) => [chave, { chave, cnpj: chave.split('|')[0], refer, escala, valores }];
  // Pine: o mesmo 31/12/2023 vem como MIL no 1T24 e como UNIDADE no 2T24.
  const pine = new Map([
    doc('P|DFP|2023-12-31|1', '2023-12-31', 'MIL', { 'con|2023-12-31': 20548981e3, 'con|2022-12-31': 19e9 }),
    doc('P|ITR|2024-03-31|1', '2024-03-31', 'MIL', { 'con|2023-12-31': 20548981e3, 'con|2024-03-31': 23178200e3 }),
    doc('P|ITR|2024-06-30|2', '2024-06-30', 'UNIDADE', { 'con|2023-12-31': 20548981, 'con|2024-06-30': 24750777 }),
  ]);
  assert.deepEqual([...escalasTrocadas(pine)], [['P|ITR|2024-06-30|2', 1000]]);

  // Quem publica em reais de verdade, em todos os documentos, fica como está.
  const pequena = new Map([
    doc('S|DFP|2024-12-31|1', '2024-12-31', 'UNIDADE', { 'ind|2024-12-31': 125, 'ind|2023-12-31': 123 }),
    doc('S|ITR|2025-03-31|1', '2025-03-31', 'UNIDADE', { 'ind|2024-12-31': 125, 'ind|2025-03-31': 58 }),
  ]);
  assert.equal(escalasTrocadas(pequena).size, 0);

  // Em cadeia: a DFP de 2021 só é desmentida depois de a de 2022 ser corrigida pelos ITRs de 2023.
  const cadeia = new Map([
    doc('N|DFP|2021-12-31|1', '2021-12-31', 'UNIDADE', { 'ind|2021-12-31': 11409833, 'ind|2020-12-31': 10199984 }),
    doc('N|DFP|2022-12-31|1', '2022-12-31', 'UNIDADE', { 'ind|2022-12-31': 11836227, 'ind|2021-12-31': 11409833 }),
    doc('N|ITR|2023-03-31|1', '2023-03-31', 'MIL', { 'ind|2022-12-31': 11836227e3, 'ind|2023-03-31': 12e9 }),
    doc('N|ITR|2023-06-30|1', '2023-06-30', 'MIL', { 'ind|2022-12-31': 11836227e3, 'ind|2023-06-30': 12.1e9 }),
  ]);
  const f = escalasTrocadas(cadeia);
  assert.equal(f.get('N|DFP|2022-12-31|1'), 1000);
  assert.equal(f.get('N|DFP|2021-12-31|1'), 1000);
  assert.equal(f.has('N|ITR|2023-03-31|1'), false);
});

test('coletor: o reapresentado só entra no ano cuja DFP não fecha com os ITRs originais', async () => {
  const { sinaisDePerimetro } = await coletor();
  const q = (fim, campos) => ({ fim, meses: Object.fromEntries(Object.keys(campos).map((k) => [k, 3])), ...campos });
  // Motiva 2025: R$ 357 mi de operação descontinuada na DFP que os ITRs originais não mostram.
  const motiva = { receita: 18850.6e6, lucroLiquido: 3503.5e6, resultadoDescontinuado: 357.3e6 };
  const tri25 = [q('2025-03-31', { receita: 4.4e9, resultadoDescontinuado: 0 }), q('2025-06-30', { receita: 4.9e9, resultadoDescontinuado: 0 }), q('2025-09-30', { receita: 6.3e9, resultadoDescontinuado: 0 })];
  assert.deepEqual(sinaisDePerimetro(motiva, tri25), ['operação descontinuada na DFP que os ITRs originais não mostram']);
  // Vamos 2024: a DFP tem receita de 4.699,3 e o 9M original, 5.584,7 (o 3T acumulado): 4T negativo.
  const vamos = { receita: 4699.3e6, custo: -1693.9e6 };
  const acum = [
    { fim: '2024-03-31', receita: 1.8e9, custo: -0.9e9, meses: { receita: 3, custo: 3 } },
    { fim: '2024-06-30', receita: 3.7e9, custo: -1.9e9, meses: { receita: 6, custo: 6 } },
    { fim: '2024-09-30', receita: 5584.7e6, custo: -3072.1e6, meses: { receita: 9, custo: 9 } },
  ];
  assert.deepEqual(sinaisDePerimetro(vamos, acum), ['receita do 4T negativa com a do ano positiva', 'custo do 4T positivo']);
  // Ano normal: nenhum sinal, e o original fica.
  assert.deepEqual(sinaisDePerimetro({ receita: 400, custo: -200, resultadoDescontinuado: 0 }, [q('2025-03-31', { receita: 100, custo: -50 }), q('2025-06-30', { receita: 100, custo: -50 }), q('2025-09-30', { receita: 100, custo: -50 })]), []);
});

test('coletor: controlador pela DRE individual só depois de a empresa provar a igualdade', async () => {
  const { controladorPelaIndividual, unificarFonteDoDividendo } = await coletor();
  const reg = (fim, ll, c) => ({ fim, tipo: 'ITR', consolidado: true, lucroLiquido: ll, ...(c != null ? { lucroControladores: c, lucroNaoControladores: ll - c } : {}), vaos: { lucroLiquido: 3, ...(c != null ? { lucroControladores: 3, lucroNaoControladores: 3 } : {}) } });
  // Klabin: 1T25 e 2T25 batem ao milhar com a individual; o 3T25 veio com o controlador em branco.
  const klabin = [reg('2025-03-31', 446.5e6, 401.2e6), reg('2025-06-30', 585.3e6, 572.1e6), reg('2025-09-30', 477.9e6, null)];
  const indiv = [{ lucroIndividual: { 3: { valor: 401.2e6 } } }, { lucroIndividual: { 3: { valor: 572.1e6 } } }, { lucroIndividual: { 3: { valor: 348.6e6 } } }];
  controladorPelaIndividual(klabin, indiv, {});
  perto(klabin[2].lucroControladores, 348.6e6);
  perto(klabin[2].lucroNaoControladores, 477.9e6 - 348.6e6);
  assert.match(klabin[2].origens.lucroControladores, /individual/);
  // Banco: a individual é BRGAAP e não bate com o controlador consolidado; nada é preenchido.
  const banco = [reg('2025-03-31', 3.2e9, 3.1e9), reg('2025-06-30', 3.0e9, 2.9e9), reg('2025-09-30', 3.9e9, null)];
  controladorPelaIndividual(banco, [{ lucroIndividual: { 3: { valor: 3.5e9 } } }, { lucroIndividual: { 3: { valor: 3.3e9 } } }, { lucroIndividual: { 3: { valor: 3.6e9 } } }], {});
  assert.equal(banco[2].lucroControladores, undefined);

  // Fonte do dividendo trocada no exercício: com o consolidado em todos os períodos, o exercício inteiro passa para ele.
  const div = (fim, tipo, valor, fonte) => ({ fim, tipo, dividendosPagos: valor, fontes: { dividendosPagos: fonte }, vaos: { dividendosPagos: 3 } });
  const regs = [div('2025-03-31', 'ITR', -1.29e9, 'controladora'), div('2025-06-30', 'ITR', -3.88e9, 'consolidado'), div('2025-12-31', 'DFP', -5.97e9, 'controladora')];
  unificarFonteDoDividendo(regs, [{ dividendoConsolidado: { valor: -1.3e9, vao: 3 } }, { dividendoConsolidado: { valor: -3.88e9, vao: 6 } }, { dividendoConsolidado: { valor: -6.1e9, vao: 12 } }], {});
  assert.deepEqual(regs.map((r) => r.fontes.dividendosPagos), ['consolidado', 'consolidado', 'consolidado']);
  perto(regs[0].dividendosPagos, -1.3e9);
  assert.equal(regs[1].vaos.dividendosPagos, 6);
  // Faltando o consolidado num deles, fica como está (e a isolação anula com o porquê).
  const falta = [div('2025-03-31', 'ITR', -1.29e9, 'controladora'), div('2025-06-30', 'ITR', -3.88e9, 'consolidado')];
  unificarFonteDoDividendo(falta, [{ dividendoConsolidado: null }, { dividendoConsolidado: { valor: -3.88e9, vao: 6 } }], {});
  assert.equal(falta[0].fontes.dividendosPagos, 'controladora');
});

// ---------------------------------------------------------------------------
// Rodada 4 dos verificadores: definições e recusas
// ---------------------------------------------------------------------------

test('financeira: sem PSR nem giro, e o banco avisa que a base é IFRS e não o BRGAAP do RI', () => {
  const banco = {
    encontrado: true,
    anuais: [anu('2025-12-31', { plano: 'financeiro', receita: 380, lucroLiquido: 95, ativoTotal: 10000, patrimonioLiquido: 800 })],
    trimestrais: ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((fim) => tri(fim, {
      plano: 'financeiro', receita: 100, lucroLiquido: 25, ativoTotal: 10000, patrimonioLiquido: 800, patrimonioIndividual: 620,
    })),
  };
  const r = indicadoresDaEmpresa({ fundamentos: banco, mercado: { ...MERCADO, valorDeMercado: 1600 }, proventos: [], hoje: HOJE });
  for (const c of ['psr', 'giroAtivos']) { assert.equal(r.valores[c], null, c); assert.match(r.motivos[c], /financeira/); }
  perto(r.valores.margemLiquida, 0.25); // a margem fica; o universo só não a compara com a da indústria
  assert.ok(r.avisos.some((a) => /IFRS.*BRGAAP/.test(a)), r.avisos.join(' | '));
  // PL de 800 contra 620 do individual: 29% acima, e o P/VP pelo individual seria 1.600 / 620.
  assert.ok(r.avisos.some((a) => /29% acima.*P\/VP seria 2,58/.test(a)), r.avisos.join(' | '));
  // Indústria continua com PSR e giro.
  const i = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: MERCADO, proventos: [], hoje: HOJE });
  perto(i.valores.psr, 900 / 400); perto(i.valores.giroAtivos, 400 / 1000);
  // Sem despesas com vendas e G&A no sintético, o EBIT do Fundamentus é nulo, não zero.
  assert.equal(i.valores.ebitOperacional12m, null);
});

test('unit é o tipo do papel: duas classes com k alto não viram unit', () => {
  // TFCO4: PN cotada, k = 6,15 (as ações em circulação são 6,15 vezes os "papéis" que o VM compra ao preço da PN).
  const pn = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, acoes: 615, tipo: 'acao' }, proventos: [], hoje: HOJE });
  perto(pn.valores.lpa, 36 / 615); perto(pn.valores.lpaPapel, 36 / 100);
  assert.equal(pn.avisos.some((a) => /equivale a/.test(a)), false);
  assert.ok(pn.avisos.some((a) => /duas classes/.test(a)));
  // A mesma conta com o papel declarado unit: por unit, como antes.
  const unit = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, acoes: 300, tipo: 'unit' }, proventos: [], hoje: HOJE });
  perto(unit.valores.lpa, 0.36);
  assert.ok(unit.avisos.some((a) => /equivale a 3 ações/.test(a)));
  // Pelo caminho do valor de mercado, sem o tipo.
  const pelaUnit = indicadoresDaEmpresa({ fundamentos: industrial(), mercado: { ...MERCADO, acoes: 300, metodoDoMercado: 'unit de 3 ações' }, proventos: [], hoje: HOJE });
  perto(pelaUnit.valores.lpa, 0.36);
});

test("Altman Z'': reserva e prejuízo acumulado pela linha, e PL abaixo do capital só sem as duas", () => {
  const base = { ativoTotal: 1000, ativoCirculante: 400, passivoCirculante: 200, passivoNaoCirculante: 600, ebit: 20 };
  // A Leve: reserva positiva, PL abaixo do capital por tesouraria. X2 é a reserva, não PL - capital.
  const leve = altmanZ({ anuais: [anu('2025-12-31', { ...base, patrimonioLiquido: 200, reservasLucro: 150, capitalSocial: 300, lucrosAcumulados: 0 })] });
  perto(leve.componentes.x2, 0.15);
  assert.match(leve.componentes.baseX2, /reservas de lucros/);
  // Prejuízo acumulado na linha 2.03.05: soma com a reserva.
  const prej = altmanZ({ anuais: [anu('2025-12-31', { ...base, patrimonioLiquido: 200, reservasLucro: 0, capitalSocial: 300, lucrosAcumulados: -100 })] });
  perto(prej.componentes.x2, -0.1);
  assert.match(prej.componentes.baseX2, /acumulados/);
  // Arquivo sem a linha e sem reserva: sobra a inferência de antes, dita.
  const velho = altmanZ({ anuais: [anu('2025-12-31', { ...base, patrimonioLiquido: 200, capitalSocial: 300 })] });
  perto(velho.componentes.x2, -0.1);
  assert.match(velho.componentes.baseX2, /inferido/);
});

test('Fórmula Mágica: capital pelo lado do ativo; sem ativo total, o capital do livro, e acima de 300% não é retorno', () => {
  const f = industrial();
  const ind = indicadoresDaEmpresa({ fundamentos: f, mercado: MERCADO, proventos: [], hoje: HOJE });
  perto(formulaMagica(ind).roicGreenblatt, 80 / (1000 - 60 - 40));
  // Sem ativo total sobra o capital do livro (giro operacional + imobilizado + propriedade para investimento).
  const semAtivo = { ...ind, componentes: { ...ind.componentes, capitalInvestido: null, propriedadesInvestimento: 500 } };
  perto(formulaMagica(semAtivo).roicGreenblatt, 80 / (100 + 400 + 500));
  // Capital minúsculo: o retorno de 1.600% vira nulo com o motivo.
  const minusculo = { ...ind, componentes: { ...ind.componentes, capitalInvestido: 5 } };
  const fm = formulaMagica(minusculo);
  assert.equal(fm.roicGreenblatt, null);
  assert.match(fm.motivo, /não está no imobilizado/);
  assert.ok(Number.isFinite(fm.earningsYield));
});

test('múltiplos no tempo: a média do P/L só usa meses na mesma base de lucro de hoje', () => {
  const d = diasUteis('2025-01-02', '2026-09-25');
  const c = d.map(() => 10);
  const pl = { patrimonioLiquido: 500 };
  // Controlador (fechando a identidade) só do 3T25 em diante: antes disso o P/L é do consolidado.
  const ctl = (l) => ({ lucroLiquido: l, lucroControladores: l, lucroNaoControladores: 0 });
  const fundamentos = {
    anuais: [anu('2025-12-31', { lucroLiquido: 40, ...pl })],
    trimestrais: [
      tri('2025-03-31', { lucroLiquido: 10, ...pl }), tri('2025-06-30', { lucroLiquido: 10, ...pl }),
      tri('2025-09-30', { ...ctl(10), ...pl }), tri('2025-12-31', { ...ctl(10), ...pl, derivado: true }),
      tri('2026-03-31', { ...ctl(10), ...pl }), tri('2026-06-30', { ...ctl(10), ...pl }),
    ],
  };
  const m = multiplosNoTempo({ fundamentos, mercadoHoje: { valorDeMercado: 1000, precoEm: '2026-09-25' }, precoAjustado: { d, c }, proventos: [], anos: 5 });
  assert.equal(m.basePl.length, m.datas.length);
  assert.equal(m.basePl[m.basePl.length - 1], 'controladores');
  const doControlador = m.basePl.filter((b) => b === 'controladores').length;
  const doConsolidado = m.basePl.filter((b) => b === 'consolidado').length;
  assert.ok(doControlador >= 2 && doConsolidado >= 2, `${doControlador} e ${doConsolidado}`);
  assert.equal(m.estatisticas.pl.n, doControlador);
  assert.equal(m.estatisticas.pl.baseDoLucro, 'controladores');
  assert.match(m.premissa, /mesma base/);
});

test('base real: os casos da quarta rodada dos verificadores', async () => {
  const f = (await lerJson('fundamentos.json')).empresas;
  const { consultarFundamentos } = await import(`${new URL('../api/_fundamentos.js', import.meta.url).href}?rodada4-${process.pid}`);
  const t = async (prefixo, fim) => (await consultarFundamentos(prefixo)).trimestrais.find((q) => q.fim === fim);

  // Nenhum trimestre de indústria com receita negativa ou custo positivo, nem margem sobre receita que não é positiva.
  const vistos = new Set();
  for (const [p, e] of Object.entries(f)) {
    if (vistos.has(e.cnpj)) continue;
    vistos.add(e.cnpj);
    for (const q of (await consultarFundamentos(p)).trimestrais) {
      if ((q.plano || 'industrial') === 'industrial') assert.ok(!(q.receita < 0) && !(q.custo > 0), `${p} ${q.fim} receita ${q.receita} custo ${q.custo}`);
      if (q.margemLiquida != null) assert.ok(q.receita > 0, `${p} ${q.fim} margem sobre receita ${q.receita}`);
    }
  }

  // Santander 2T26: o lucro é controlador mais minoritário, e o IR em branco sai.
  const sanb = await t('SANB', '2026-06-30');
  if (sanb) { perto(sanb.lucroLiquido, 2962683e3, 1e-6, 'SANB 2T26'); assert.equal(sanb.irCsll, null); }
  // BTG 2T26: o controlador do trimestre sai do acumulado, que fecha.
  const bpac = await t('BPAC', '2026-06-30');
  if (bpac) perto(bpac.lucroControladores, 4902682e3, 1e-6, 'BPAC 2T26');
  // Klabin 2T26: o controlador em branco no consolidado vem da DRE individual.
  const klbn = await t('KLBN', '2026-06-30');
  if (klbn) { perto(klbn.lucroControladores, 277156e3, 1e-6, 'KLBN 2T26'); assert.match(klbn.origens.lucroControladores, /individual/); }
  // Motiva: 3T25 e 4T25 em perímetros diferentes até o ITR do 3T26, mas os doze meses fecham (DFP menos o 6M reapresentado).
  const motv = await Promise.all(['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((d) => t('MOTV', d)));
  if (motv.every(Boolean)) perto(motv.reduce((s, q) => s + q.ebit, 0), 8464.2e6, 1e-4, 'MOTV EBIT de 12 meses');
  // Vamos 4T24: com os trimestres reapresentados, receita de 4.699,3 - 3.506,1.
  const vamo = await t('VAMO', '2024-12-31');
  if (vamo) perto(vamo.receita, 1193.2e6, 1e-3, 'VAMO 4T24');
  // WEGE: o +0,6 mi de arredondamento no 2T25 vira zero e não derruba o 3T e o 4T.
  const [w3, w4] = [await t('WEGE', '2025-09-30'), await t('WEGE', '2025-12-31')];
  if (w3 && w4) { assert.ok(w3.dividendosPagos < -1e9, `WEGE 3T25 ${w3.dividendosPagos}`); assert.ok(w4.dividendosPagos < -1e9, `WEGE 4T25 ${w4.dividendosPagos}`); }
  // Pine 2T24: o ITR declarado em UNIDADE com valores em milhares é reescalado.
  const pine = await t('PINE', '2024-06-30');
  if (pine) { assert.ok(pine.ativoTotal > 2e10, `PINE 2T24 ativo ${pine.ativoTotal}`); assert.ok(pine.corrigidos.includes('escala')); }

  // Universo: o que a rodada 4 corrigiu nas linhas e nos rankings.
  const u = await lerJson('universo.json');
  const E = u.empresas;
  if (E.VALE) assert.equal(E.VALE.mercadoAproximado, false, 'golden share não aproxima o valor de mercado');
  if (E.VIVT?.indicadores?.dy > 0) assert.ok(E.VIVT.indicadores.dyComRestituicao >= E.VIVT.indicadores.dy);
  for (const l of Object.values(E)) {
    if (l.financeira && l.indicadores) { assert.equal(l.indicadores.psr, null, `${l.prefixo} PSR`); assert.equal(l.indicadores.giroAtivos, null, `${l.prefixo} giro`); }
  }
  assert.equal((u.mercado.rankings.maioresMargens || []).filter((p) => E[p]?.financeira).length, 0, 'maiores margens sem financeira');
  assert.equal((u.mercado.rankings.formulaMagica || []).filter((p) => E[p]?.setor === 'Utilidade Pública').length, 0, 'Fórmula Mágica sem utilidade pública');
  for (const p of u.mercado.rankings.formulaMagica || []) assert.ok(!(E[p].scores.roicG > 3), `${p} roicG ${E[p].scores.roicG}`);
  assert.ok(u.mercado.criterios.definicoes?.ebit, 'definição do EBIT nos critérios');
});

test('papel com menos de 6 meses: mínima e máxima ficam, distância da máxima e queda máxima não (entram nos percentis)', async () => {
  const { desempenho } = await import('../api/_indicadores.js');
  const d = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23'];
  const r = desempenho({ precoAjustado: { d, c: [70, 71.7, 68, 66, 64.25] }, hoje: '2026-11-23' });
  assert.equal(r.risco.max52, 71.7);
  assert.equal(r.risco.min52, 64.25);
  assert.equal(r.risco.distMax52, null);
  assert.equal(r.risco.drawdownMax5a, null);
  assert.ok(r.risco.drawdownAtual < 0, 'a queda desde o topo continua para a tela');
});
