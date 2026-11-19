// Testes da quantidade de ações no tempo (scripts/_acoes-no-tempo.mjs): um caso sintético para cada
// armadilha medida na base real em 15/11/2026, com o nome da empresa que a mostrou.
//
// Rodar: node --test tests/acoes-no-tempo.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acoesNoTempo, ANTECESSOR_COM_OUTRO_CNPJ } from '../scripts/_acoes-no-tempo.mjs';
import { razaoDeAcoes } from '../api/_indicadores.js';

const perto = (obtido, esperado, tol = 0.005, rotulo = '') => {
  assert.ok(Number.isFinite(obtido), `${rotulo} deveria ser número, veio ${obtido}`);
  assert.ok(Math.abs(obtido / esperado - 1) <= tol, `${rotulo}: ${obtido} != ${esperado}`);
};

function diasUteis(de, ate) {
  const saida = [];
  for (let t = Date.parse(`${de}T12:00:00Z`); t <= Date.parse(`${ate}T12:00:00Z`); t += 864e5) {
    const dia = new Date(t);
    if (dia.getUTCDay() !== 0 && dia.getUTCDay() !== 6) saida.push(dia.toISOString().slice(0, 10));
  }
  return saida;
}

/*
 * Preço ajustado constante e o bruto que os eventos implicam: `q` é o fator de quantidade na data ex
 * (4 num desdobramento de 4 para 1, 0,05 num grupamento de 20 para 1, 1,1 numa bonificação de 10%),
 * e antes dela o ajustado é o bruto dividido por ele, como em cache/historico-precos.json.
 */
function preco({ de = '2009-01-02', ate = '2026-11-13', eventos = [] } = {}) {
  const d = diasUteis(de, ate);
  const fator = (t) => eventos.reduce((f, e) => (e.ex > t ? f / e.q : f), 1);
  const c = d.map(() => 10);
  const b = d.map((t) => 10 / fator(t));
  return { d, b, c };
}

// composicao: cnpj -> [[data, total, tesouro]]; formulario: cnpj -> [[aprovação, total, referência]].
function cvm(composicao = {}, formulario = {}) {
  return {
    composicao: new Map(Object.entries(composicao).map(([k, pts]) => [k, new Map(pts.map(([data, total, tesouro = 0]) => [data, { v: 1, total, tesouro }]))])),
    formulario: new Map(Object.entries(formulario).map(([k, pts]) => [k, new Map(pts.map(([data, total, ref]) => [data, { total, ref: ref || `${data.slice(0, 4)}-01-01`, v: 1 }]))])),
  };
}

const REF = '2026-11-13';

test('unidade e milhar no meio da série não viram salto', () => {
  const s = acoesNoTempo({
    cnpj: 'A', preco: preco(), acoesHoje: 1e6, ref: REF,
    cvm: cvm({ A: [['2020-03-31', 1e6], ['2020-06-30', 1e3], ['2020-09-30', 1e6], ['2026-09-30', 1e6]] }),
  });
  assert.deepEqual(s, [['2020-03-31', 1]]);
});

test('quem diluiu 400 vezes (Azevedo & Travassos): escala pela continuidade, sem faixa estreita', () => {
  const s = acoesNoTempo({
    cnpj: 'A', preco: preco({ eventos: [{ ex: '2026-06-26', q: 0.05 }] }), acoesHoje: 111225217, ref: REF,
    cvm: cvm({ A: [['2020-12-31', 19.8e6], ['2022-09-30', 77180.469], ['2023-12-31', 167810465], ['2025-03-31', 592753731], ['2026-06-30', 111225145]] }),
  });
  // Contra a quantidade de hoje, escolher a escala ponto a ponto punha 2020 mil vezes acima (8,9).
  perto(razaoDeAcoes(s, '2021-06-30'), 19.8e6 / 20 / 111225145, 0.005, '2021');
  perto(razaoDeAcoes(s, '2022-12-30'), 77180469 / 20 / 111225145, 0.005, 'ponto em milhar');
  perto(razaoDeAcoes(s, '2024-06-28'), 167810465 / 20 / 111225145, 0.005, '2024');
  perto(razaoDeAcoes(s, '2025-06-30'), 592753731 / 20 / 111225145, 0.005, '2025');
  perto(razaoDeAcoes(s, REF), 1);
});

test('capital que mudou depois do último ITR: a B3 vira o último degrau (Viveo), e o formulário também entra (Gafisa)', () => {
  const viveo = acoesNoTempo({
    cnpj: 'V', preco: preco(), acoesHoje: 1286324129, ref: REF,
    cvm: cvm({ V: [['2024-09-30', 322820608, 7012300], ['2026-09-30', 322820608, 7012300]] }),
  });
  assert.deepEqual(viveo[viveo.length - 1], [REF, 1]);
  perto(razaoDeAcoes(viveo, '2026-10-30'), (322820608 - 7012300) / 1286324129);
  // A Gafisa com o ITR de março como último e o aumento de capital de 30/09 no formulário.
  const gafisa = acoesNoTempo({
    cnpj: 'G', preco: preco(), acoesHoje: 157368970, ref: REF,
    cvm: cvm({ G: [['2025-12-31', 11162], ['2026-03-31', 24516]] }, { G: [['2026-09-30', 157368970, '2026-12-31']] }),
  });
  assert.deepEqual(gafisa[gafisa.length - 1], ['2026-09-30', 1]);
  perto(razaoDeAcoes(gafisa, '2026-06-30'), 24516e3 / 157368970);
  // Até 10% de diferença é definição (tesouraria): a razão fica contra o último ponto da CVM.
  const perto10 = acoesNoTempo({ cnpj: 'P', preco: preco(), acoesHoje: 1.05e6, ref: REF, cvm: cvm({ P: [['2021-12-31', 0.5e6], ['2026-09-30', 1e6]] }) });
  assert.deepEqual(perto10, [['2021-12-31', 0.5], ['2026-09-30', 1]]);
});

test('bonificação na contagem antes da data ex sai (Bradesco em 31 de março)', () => {
  const s = acoesNoTempo({
    cnpj: 'B', preco: preco({ eventos: [{ ex: '2022-04-18', q: 1.1 }] }), acoesHoje: 11e6, ref: REF,
    cvm: cvm({ B: [['2021-12-31', 10e6], ['2022-03-31', 11e6], ['2022-06-30', 11e6], ['2026-09-30', 11e6]] }),
  });
  perto(razaoDeAcoes(s, '2022-03-31'), 1);
  perto(razaoDeAcoes(s, '2021-12-30'), 1);
  assert.ok(s.every(([, r]) => Math.abs(r - 1) < 0.005), JSON.stringify(s));
});

test('patamar de trimestres digitado fora da escala sai (Automob: cem vezes acima em jun e set/2025)', () => {
  const s = acoesNoTempo({
    cnpj: 'A', preco: preco({ de: '2024-12-16', eventos: [{ ex: '2025-05-29', q: 0.02 }] }), acoesHoje: 37886057, ref: REF,
    cvm: cvm({ A: [['2024-12-31', 1894302852], ['2025-03-31', 1894302852], ['2025-06-30', 3788605704], ['2025-09-30', 3788605704], ['2025-12-31', 37886057], ['2026-09-30', 37886057]] }),
  });
  perto(razaoDeAcoes(s, '2025-08-29'), 1);
  assert.ok(s.every(([, r]) => Math.abs(r - 1) < 0.005), JSON.stringify(s));
  // Mudança de verdade que fica (não volta ao nível de antes) continua na série.
  const real = acoesNoTempo({
    cnpj: 'B', preco: preco(), acoesHoje: 2e9, ref: REF,
    cvm: cvm({ B: [['2024-12-31', 1e9], ['2025-03-31', 1e9], ['2025-06-30', 2e9], ['2025-09-30', 2e9], ['2026-09-30', 2e9]] }),
  });
  perto(razaoDeAcoes(real, '2025-03-31'), 0.5);
});

test('formulário com a data de aprovação velha e a contagem nova vai para a data ex (Odontoprev)', () => {
  // A aprovação de 2010 aparece com as ações dos desdobramentos de 2010 (4:1) e de 2012 (3:1).
  const s = acoesNoTempo({
    cnpj: 'O', preco: preco({ eventos: [{ ex: '2010-07-02', q: 4 }, { ex: '2012-04-03', q: 3 }] }), acoesHoje: 531e6, ref: REF,
    cvm: cvm({ O: [['2020-03-31', 531e6], ['2026-06-30', 531e6]] }, { O: [['2010-07-01', 531e6, '2022-01-01'], ['2019-04-01', 531e6, '2022-01-01']] }),
  });
  // A série antiga dava 12 vezes as ações de hoje de 2010 a 2019.
  perto(razaoDeAcoes(s, '2011-06-30'), 1);
  perto(razaoDeAcoes(s, '2015-06-30'), 1);
});

test('aumento de capital não vira grupamento só porque o salto fica menor (Vulcabras)', () => {
  const s = acoesNoTempo({
    cnpj: 'V', preco: preco({ eventos: [{ ex: '2011-01-06', q: 4 }, { ex: '2016-03-17', q: 0.25 }] }), acoesHoje: 314113170, ref: REF,
    cvm: cvm(
      { V: [['2020-03-31', 245756e3], ['2026-09-30', 314113170]] },
      { V: [['2011-04-25', 280e6, '2010-01-01'], ['2013-10-07', 336782447, '2016-01-01'], ['2013-11-29', 719610716, '2016-01-01'], ['2017-10-24', 245756346, '2017-01-01']] },
    ),
  });
  perto(razaoDeAcoes(s, '2013-10-31'), 336782447 / 4 / 314113170, 0.005, 'out/2013');
  perto(razaoDeAcoes(s, '2015-06-30'), 719610716 / 4 / 314113170, 0.005, '2015');
  // O grupamento de 2016 é neutro: depois dele a razão continua a do aumento de 2013.
  perto(razaoDeAcoes(s, '2016-06-30'), 719610716 / 4 / 314113170, 0.005, '2016');
  perto(razaoDeAcoes(s, '2018-06-29'), 245756346 / 314113170, 0.005, '2018');
});

test('sucessão que troca de CNPJ: antes da emenda vale a contagem do antecessor (Petz na AUAU3)', () => {
  const contagens = cvm({
    U: [['2023-12-31', 3686823], ['2025-03-31', 409653901], ['2026-03-31', 857680426]],
    P: [['2021-12-31', 459940195], ['2025-09-30', 462739925]],
  });
  const base = { cnpj: 'U', preco: preco({ de: '2020-09-11' }), acoesHoje: 857680426, ref: REF, cvm: contagens };
  const s = acoesNoTempo({ ...base, antecessor: { cnpj: 'P', ate: '2026-01-02' } });
  perto(razaoDeAcoes(s, '2024-06-28'), 459940195 / 857680426, 0.005, 'Petz em 2024');
  perto(razaoDeAcoes(s, '2025-12-31'), 462739925 / 857680426, 0.005, 'Petz no fim');
  // A contagem da sucessora vale desde o primeiro pregão dela, não só do primeiro ITR.
  perto(razaoDeAcoes(s, '2026-01-30'), 1);
  // Sem o antecessor, o veículo pré-fusão punha 4,3 vezes as ações de hoje no passado (o da base real).
  const sem = acoesNoTempo(base);
  perto(razaoDeAcoes(sem, '2024-06-28'), 3686823e3 / 857680426, 0.005, 'veículo');
  // O trecho do antecessor pode ter começo: a NATU3 era a própria Natura Cosméticos antes da holding.
  const natura = acoesNoTempo({
    cnpj: 'N', preco: preco({ de: '2015-01-02' }), acoesHoje: 1.374e9, ref: REF,
    cvm: cvm({ N: [['2020-03-31', 920e6], ['2025-09-30', 1.374e9]], H: [['2020-03-31', 1.38e9], ['2025-06-30', 1.374e9]] }, { N: [['2016-04-01', 862e6]] }),
    antecessor: { cnpj: 'H', de: '2019-12-18', ate: '2025-07-01' },
  });
  perto(razaoDeAcoes(natura, '2018-06-29'), 862e6 / 1.374e9, 0.005, 'Natura antes da holding');
  perto(razaoDeAcoes(natura, '2022-06-30'), 1.38e9 / 1.374e9, 0.005, 'holding');
});

test('contagem de antes da estreia na bolsa sai (Smart Fit antes do IPO)', () => {
  const s = acoesNoTempo({
    cnpj: 'S', preco: preco({ de: '2021-07-14' }), acoesHoje: 1e9, ref: REF,
    cvm: cvm({ S: [['2021-06-30', 36.4e6], ['2021-09-30', 1e9], ['2026-09-30', 1e9]] }),
  });
  assert.ok(!s.some(([d]) => d < '2021-07-14'), JSON.stringify(s));
  perto(razaoDeAcoes(s, '2021-07-30'), 1);
});

test('sem composição na CVM, sem CNPJ ou sem preço: null, e a conta fica com a quantidade de hoje', () => {
  assert.equal(acoesNoTempo({ cnpj: 'X', preco: preco(), acoesHoje: 1e6, ref: REF, cvm: cvm({}) }), null);
  assert.equal(acoesNoTempo({ cnpj: null, preco: preco(), acoesHoje: 1e6, ref: REF, cvm: cvm({ X: [['2021-12-31', 1e6]] }) }), null);
  assert.equal(acoesNoTempo({ cnpj: 'X', preco: { d: [], b: [], c: [] }, acoesHoje: 1e6, ref: REF, cvm: cvm({ X: [['2021-12-31', 1e6]] }) }), null);
  assert.equal(razaoDeAcoes(null, '2022-06-30'), 1);
});

test('tabela de antecessores: CNPJ de 14 algarismos e datas ISO', () => {
  for (const [t, e] of Object.entries(ANTECESSOR_COM_OUTRO_CNPJ)) {
    assert.match(t, /^[A-Z]{4}\d{1,2}$/);
    assert.match(e.cnpj, /^\d{14}$/, t);
    assert.match(e.ate, /^\d{4}-\d{2}-\d{2}$/, t);
    if (e.de) assert.ok(e.de < e.ate, t);
  }
});

test('formulário conferido à mão (Eneva): linha errada sai, contagem na escala certa e diluição de 19 vezes que é real', async () => {
  const { aplicarConferido, FORMULARIO_CONFERIDO } = await import('../scripts/_acoes-no-tempo.mjs');
  // Desdobramento de 3 para 1 (2012), grupamento de 100 para 1 (2016) e desdobramento de 4 para 1 (2021).
  const p = preco({ eventos: [{ ex: '2012-08-16', q: 3 }, { ex: '2016-05-12', q: 0.01 }, { ex: '2021-03-12', q: 4 }] });
  const base = () => cvm(
    { E: [['2020-03-31', 315483], ['2021-03-31', 1265094], ['2026-09-30', 1944391]] },
    { E: [['2012-07-25', 192747244], ['2012-08-15', 578241732], ['2013-10-30', 1458659593], ['2014-08-01', 840106107], ['2015-11-05', 161769820], ['2016-10-03', 239128430], ['2017-10-05', 314990499]] },
  );
  const sem = acoesNoTempo({ cnpj: 'E', preco: p, acoesHoje: 1944391265, ref: REF, cvm: base() });
  assert.ok(razaoDeAcoes(sem, '2014-09-30') > 5, 'sem a correção, o passado sai mil vezes acima (o erro que havia)');
  const certo = base();
  aplicarConferido(certo.formulario, { E: { '2013-10-30': null, '2015-11-05': { total: 16176982000, diluicao: true } } });
  const s = acoesNoTempo({ cnpj: 'E', preco: p, acoesHoje: 1944391265, ref: REF, cvm: certo });
  // Escala de hoje: antes de 2016, ações × 4 / 100.
  perto(razaoDeAcoes(s, '2014-09-30'), (840106107 * 0.04) / 1944391265, 0.01, '2014');
  perto(razaoDeAcoes(s, '2016-01-29'), (16176982000 * 0.04) / 1944391265, 0.01, 'depois da conversão de 2015');
  perto(razaoDeAcoes(s, '2017-01-31'), (239128430 * 4) / 1944391265, 0.01, 'depois do grupamento');
  assert.ok(!s.some(([d]) => d === '2013-10-30'), 'a linha errada de 2013 sai');
  // A tabela de verdade tem a Eneva pelo CNPJ.
  assert.equal(FORMULARIO_CONFERIDO['04423567000121']['2015-11-05'].diluicao, true);
});

test('diluição de 521 vezes na composição conferida (Sequoia): o trimestre de antes fica na escala em que veio', async () => {
  const { aplicarConferido, COMPOSICAO_CONFERIDA } = await import('../scripts/_acoes-no-tempo.mjs');
  // Grupamentos de 20 para 1 (2024), 10 para 1 (2025) e 150 para 1 (2026): antes de 2024, 30 mil ações antigas por ação de hoje.
  const p = preco({ eventos: [{ ex: '2024-05-31', q: 0.05 }, { ex: '2025-12-02', q: 0.1 }, { ex: '2026-11-03', q: 1 / 150 }] });
  const base = () => cvm({ S: [['2020-12-31', 127150021], ['2023-06-30', 140702013], ['2024-03-31', 389648916], ['2024-06-30', 20039539],
    ['2025-03-31', 35361107], ['2025-12-31', 11984556], ['2026-03-31', 6249033484], ['2026-09-30', 6370488672]] });
  const sem = acoesNoTempo({ cnpj: 'S', preco: p, acoesHoje: 42840688, ref: REF, cvm: base() });
  assert.ok(razaoDeAcoes(sem, '2021-06-30') > 0.05, 'sem a marca, o passado sai mil vezes acima (o erro que havia)');
  const certo = base();
  aplicarConferido(certo.composicao, { S: { '2026-03-31': { diluicao: true } } });
  const s = acoesNoTempo({ cnpj: 'S', preco: p, acoesHoje: 42840688, ref: REF, cvm: certo });
  const ultimo = 6370488672 / 150;
  perto(razaoDeAcoes(s, '2021-06-30'), 127150021 / 30000 / ultimo, 0.01, '2021: 0,01% das ações de hoje');
  perto(razaoDeAcoes(s, '2025-12-31'), 11984556 / 150 / ultimo, 0.01, 'dez/2025');
  perto(razaoDeAcoes(s, '2026-06-30'), 6249033484 / 150 / ultimo, 0.01, 'depois da conversão');
  assert.equal(COMPOSICAO_CONFERIDA['01599101000193']['2026-03-31'].diluicao, true);
});

test('âncora da B3 (IMC): trimestres novos a 20 e 110 vezes da contagem de hoje saem, e o passado não desce no milhar', () => {
  const s = acoesNoTempo({
    cnpj: 'M', preco: preco({ de: '2015-03-31' }), acoesHoje: 286676540, ref: REF,
    cvm: cvm(
      { M: [['2020-03-31', 195919530, 925600], ['2020-09-30', 286369530, 926500], ['2025-06-30', 286676540], ['2025-09-30', 286676540],
        ['2025-12-31', 5727390600, 18530000], ['2026-03-31', 5733530800], ['2026-06-30', 31534419400], ['2026-09-30', 31534419400]] },
      { M: [['2015-11-27', 166531600], ['2019-08-28', 195919530]] },
    ),
  });
  perto(razaoDeAcoes(s, '2026-08-31'), 1, 0.001, 'set/2026');
  perto(razaoDeAcoes(s, '2018-01-31'), 166531600 / 286676540, 0.01, '2018');
  assert.ok(s.every(([, r]) => r > 0.5 && r < 1.01), JSON.stringify(s));
});

test('linha conferida que o formulário não tem entra (o aumento de capital da Oi de 2014)', async () => {
  const { aplicarConferido, FORMULARIO_CONFERIDO } = await import('../scripts/_acoes-no-tempo.mjs');
  const p = preco({ eventos: [{ ex: '2014-12-22', q: 0.1 }] });
  const base = () => cvm({ O: [['2020-03-31', 858472010]] }, { O: [['2013-03-21', 1797086404], ['2015-02-25', 858472010]] });
  const sem = acoesNoTempo({ cnpj: 'O', preco: p, acoesHoje: 858472010, ref: REF, cvm: base() });
  perto(razaoDeAcoes(sem, '2014-06-30'), 0.2093, 0.01, 'sem a linha, o aumento de maio só aparece em 2015');
  const certo = base();
  aplicarConferido(certo.formulario, { O: { '2014-05-05': { total: 8584720100 } } });
  const s = acoesNoTempo({ cnpj: 'O', preco: p, acoesHoje: 858472010, ref: REF, cvm: certo });
  perto(razaoDeAcoes(s, '2014-03-31'), 1797086404 / 8584720100, 0.01, 'antes do aumento');
  perto(razaoDeAcoes(s, '2014-06-30'), 1, 0.01, 'depois do aumento');
  assert.equal(FORMULARIO_CONFERIDO['76535764000143']['2014-05-05'].total, 8584720100);
});

test('as tabelas conferidas têm CNPJ, data e valor no formato', async () => {
  const { FORMULARIO_CONFERIDO, COMPOSICAO_CONFERIDA } = await import('../scripts/_acoes-no-tempo.mjs');
  for (const tabelaConferida of [FORMULARIO_CONFERIDO, COMPOSICAO_CONFERIDA]) {
    for (const [cnpj, porData] of Object.entries(tabelaConferida)) {
      assert.match(cnpj, /^\d{14}$/);
      for (const [data, x] of Object.entries(porData)) {
        assert.match(data, /^\d{4}-\d{2}-\d{2}$/, `${cnpj} ${data}`);
        assert.ok(x === null || x.total > 0 || x.diluicao === true, `${cnpj} ${data}`);
      }
    }
  }
});
