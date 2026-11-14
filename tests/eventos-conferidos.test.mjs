import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFERIDOS, DESCARTADOS, NAO_SAO_EVENTOS, FRE_DESCARTADOS, aplicarConferidos, manterDaRodadaAnterior, FONTE_CONFERIDO } from '../scripts/_eventos-conferidos.mjs';

test('coleta mantém o que a B3 já listou e tirou da resposta', () => {
  const anteriores = {
    BSOX39: [{ dt: '2024-03-06', razao: 1 / 3, descricao: 'desdobramento 3:1' }],
    // mesmo evento que a B3 agora traz cinco dias depois: vale a data nova
    XPTO3: [{ dt: '2024-01-10', razao: 0.5, descricao: 'desdobramento 2:1' }, { dt: '2023-01-02', razao: 0.9, descricao: 'bonificação 11,11%', fonte: FONTE_CONFERIDO }],
    BTAG11: [{ dt: '2025-02-07', razao: 7, descricao: 'grupamento 7:1' }],
    SAIU3: [{ dt: '2022-05-05', razao: 0.5, descricao: 'desdobramento 2:1' }],
  };
  const agora = {
    BSOX39: [{ dt: '2026-11-04', razao: 1 / 3, descricao: 'desdobramento 3:1' }],
    XPTO3: [{ dt: '2024-01-15', razao: 0.5, descricao: 'desdobramento 2:1' }],
  };
  const { series, mantidos } = manterDaRodadaAnterior(agora, anteriores, new Set(['BSOX39', 'XPTO3', 'BTAG11']));
  assert.deepEqual(series.BSOX39.map((e) => e.dt), ['2024-03-06', '2026-11-04']);
  assert.deepEqual(series.XPTO3.map((e) => e.dt), ['2024-01-15'], 'data nova da B3 e conferido de fora');
  assert.equal(series.BTAG11, undefined, 'descartado não volta');
  assert.equal(series.SAIU3, undefined, 'papel fora da base fica de fora');
  assert.deepEqual(mantidos, ['BSOX39 2024-03-06 desdobramento 3:1']);
  assert.equal(agora.BSOX39.length, 1, 'não mexe na entrada');
});

const iso = /^\d{4}-\d{2}-\d{2}$/;

test('tabela de eventos conferidos: data, razão e descrição em todo evento', () => {
  const papeis = Object.keys(CONFERIDOS);
  assert.ok(papeis.length >= 50, `${papeis.length} papéis`);
  for (const [t, lista] of Object.entries(CONFERIDOS)) {
    for (const e of lista) {
      assert.match(e.dt, iso, `${t}: data`);
      assert.ok(Number.isFinite(e.razao) && e.razao > 0 && Math.abs(Math.log(e.razao)) > 0.005, `${t} ${e.dt}: razão ${e.razao}`);
      assert.ok(e.descricao && e.prova, `${t} ${e.dt}: descrição e prova`);
      // grupamento sobe o preço, desdobramento e bonificação derrubam
      assert.equal(/grupamento/.test(e.descricao), e.razao > 1, `${t} ${e.dt}: sentido da razão`);
    }
    for (let k = 1; k < lista.length; k++) assert.ok(lista[k - 1].dt <= lista[k].dt, `${t}: em ordem`);
  }
  for (const [t, lista] of Object.entries({ ...NAO_SAO_EVENTOS })) for (const x of lista) assert.match(x.data, iso, `${t}: data do salto`);
  for (const [t, lista] of Object.entries(FRE_DESCARTADOS)) for (const x of lista) assert.match(x.aprovacao, iso, `${t}: aprovação`);
  for (const [t, lista] of Object.entries(DESCARTADOS)) for (const x of lista) assert.ok(iso.test(x.dt) && x.descricao, `${t}: descarte`);
});

test('fusão na lista da B3: entra marcado, não duplica, cede à B3 e descarta o que o preço não mostra', () => {
  const b3 = {
    BBDC4: [{ dt: '2022-04-18', razao: 0.90909091, descricao: 'bonificação 10%' }],
    // a B3 passou a listar um dos conferidos (a 2 dias da data da tabela)
    ITUB4: [{ dt: '2025-03-19', razao: 0.90909091, descricao: 'bonificação 10%' }],
    BTAG11: [{ dt: '2025-02-07', razao: 7, descricao: 'grupamento 7:1' }],
  };
  const { series, aplicados, jaNaLista, descartados } = aplicarConferidos(b3);
  const bbdc = series.BBDC4.map((e) => `${e.dt}${e.fonte ? '*' : ''}`);
  assert.deepEqual(bbdc, ['2020-04-13*', '2021-04-16*', '2022-04-18']);
  assert.equal(series.BBDC4[0].fonte, FONTE_CONFERIDO);
  assert.deepEqual(series.ITUB4.map((e) => e.dt), ['2025-03-19'], 'vale o da B3');
  assert.ok(jaNaLista.some((x) => x.startsWith('ITUB4 2025-03-17')));
  assert.equal(series.BTAG11, undefined, 'o grupamento que o preço não mostra sai');
  assert.deepEqual(descartados, ['BTAG11 2025-02-07 grupamento 7:1']);
  assert.ok(aplicados.length > 50);
  // A entrada original não é alterada.
  assert.equal(b3.BBDC4.length, 1);

  // Rodar de novo sobre a saída não muda nada (a rodada da noite herda o arquivo anterior).
  const de_novo = aplicarConferidos(series);
  assert.deepEqual(de_novo.series, series);
});
