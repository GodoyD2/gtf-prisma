// Regras do motor da BW como dado: versão, histórico, conflito, simulação e mudança pedida ao Carlos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('regras: grava versão, guarda histórico, recusa conflito e regra errada, simula antes de salvar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwr-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const { esquecerRegras, aplicarCaminho } = await import('../api/_bw-regras.js');
    esquecerRegras();
    const chamar = (method, acao, body = {}, query = {}) => executarBwCarta({ method, query: { acao, ...query }, body });
    let r = await chamar('GET', 'regras');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.regras.versao, 0, 'sem nada gravado, as de fábrica');
    // De fábrica, a vigente do saa.json (Revisão 2, 11 classes); as bandas de mandato saíram (D3).
    assert.equal(r.body.regras.politicaSaa.id, '2026-12');
    assert.equal(r.body.regras.politicaSaa.classes.length, 11);
    assert.equal(r.body.regras.mandato.bandas, undefined, 'sem bandas de mandato');
    assert.ok(r.body.regras.tipos.some((t) => t.tipo === 'Fiagro' && t.classe === 'Fundos Imobiliários'));
    assert.deepEqual(r.body.conferencia.problemas, []);
    assert.ok(r.body.conferencia.avisos.some((a) => /Arrojado: as metas somam 104,5%/.test(a)), 'o Arrojado soma 104,5 e o motor normaliza (D2): aviso, não trava');

    const rascunho = structuredClone(r.body.regras);
    rascunho.custos.spreadBalcao = 1.2;
    const sim = await chamar('POST', 'regras-simular', { regras: rascunho });
    assert.equal(sim.status, 200, JSON.stringify(sim.body));
    assert.ok(sim.body.mudancas.some((m) => /custos\.spreadBalcao: 0\.6 → 1\.2/.test(m)), sim.body.mudancas.join(' | '));
    assert.ok(sim.body.comparacao.custos.depois.total > sim.body.comparacao.custos.antes.total, 'spread maior, custo maior');
    assert.ok(sim.body.rastro.posicoes.length > 30, 'o rastro mostra o motor posição a posição');
    assert.ok(sim.body.rastro.posicoes.every((x) => x.tributacao && x.liquidez), 'cada posição com tributação e prazo');

    const errado = structuredClone(rascunho);
    errado.politicaSaa.bandas['RV Exterior'][2] = [13, 30, 19];
    r = await chamar('PUT', 'regras', { regras: errado, versaoLida: 0 });
    assert.equal(r.status, 400); assert.match(r.body.erro, /fora de ordem/);

    r = await chamar('PUT', 'regras', { regras: rascunho, versaoLida: 0, motivo: 'BTG cobrando mais no balcão' });
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.versao, 1);
    assert.equal((await chamar('PUT', 'regras', { regras: rascunho, versaoLida: 0 })).status, 409, 'quem editou sobre a versão velha recebe conflito');

    r = await chamar('GET', 'regras');
    assert.equal(r.body.regras.versao, 1); assert.equal(r.body.regras.custos.spreadBalcao, 1.2);
    assert.equal(r.body.historico[0].motivo, 'BTG cobrando mais no balcão');
    assert.ok(r.body.historico[0].mudou.some((m) => /spreadBalcao/.test(m)));

    // Bandas da carta editadas viram política nova; a carta guarda as bandas que usou.
    const bandas = structuredClone(r.body.regras);
    bandas.politicaSaa.bandas['RF Pré'][1] = [8, 10, 12];
    bandas.politicaSaa.bandas['RF Pós-fixada'][1] = [20, 25, 30];
    r = await chamar('PUT', 'regras', { regras: bandas, versaoLida: 1 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await chamar('GET', 'regras')).body.regras.politicaSaa.id, '2026-12', 'bandas iguais não criam política nova');

    // Mudança pedida ao Carlos: caminho e valor, conferidos de novo e gravados como versão.
    const atuais = (await chamar('GET', 'regras')).body.regras;
    assert.match(aplicarCaminho(atuais, 'custos.inexistente', '1').recusa, /não existe/);
    assert.match(aplicarCaminho(atuais, 'custos.taxaBw', '1').recusa, /grupo de regras/);
    assert.match(aplicarCaminho(atuais, 'custos.spreadBalcao', 'muito').recusa, /não é número/);
    const ok = aplicarCaminho(atuais, 'custos.spreadBalcao', '0,5');
    assert.equal(ok.regras.custos.spreadBalcao, 0.5);
    r = await chamar('POST', 'regras-aplicar', { acoes: [{ tipo: 'regra', campo: 'custos.spreadBalcao', valor: '0,5' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await chamar('GET', 'regras');
    assert.equal(r.body.regras.custos.spreadBalcao, 0.5);
    assert.match(r.body.historico[0].motivo, /Pedido ao Carlos/);

    // Restaurar a versão 1 grava uma versão nova igual a ela.
    const v1 = (await chamar('GET', 'regras-versao', {}, { v: 1 })).body;
    r = await chamar('PUT', 'regras', { regras: v1.regras, versaoLida: (await chamar('GET', 'regras')).body.regras.versao, motivo: 'Restauração da versão 1' });
    assert.equal(r.status, 200);
    assert.equal((await chamar('GET', 'regras')).body.regras.custos.spreadBalcao, 1.2);
  } finally {
    delete process.env.PRISMA_BW_ARQUIVO;
    (await import('../api/_bw-regras.js')).esquecerRegras();
  }
});

test('regras gravadas antes da Revisão 2: política sem a lista de classes cai na vigente; bandas de mandato somem', async () => {
  const { normalizarRegras, regrasPadrao, conferirRegras } = await import('../api/_bw-regras.js');
  const padrao = regrasPadrao();
  const antiga = structuredClone(padrao);
  antiga.politicaSaa = { id: '2026b', bandas: { 'RF Pós-fixada': [[35.5, 40.5, 45.5], [20, 25, 30], [12, 15, 18], [2.5, 5, 7.5]] } };
  antiga.mandato = { bandas: { Conservador: [[55, 65, 75]] }, reservaMinima: { Conservador: 20, Moderado: 10, Arrojado: 8, Agressivo: 8 } };
  const n = normalizarRegras(antiga, padrao);
  assert.equal(n.politicaSaa.id, '2026-12', 'a política de 10 classes (sem classes gravadas) não vale para carta nova');
  assert.equal(n.politicaSaa.classes.length, 11);
  assert.equal(n.mandato.bandas, undefined);
  assert.equal(n.mandato.reservaMinima.Conservador, 20, 'o resto do mandato (reserva mínima) fica como estava gravado');
  assert.equal(antiga.mandato.bandas.Conservador.length, 1, 'não mexe no objeto de entrada');
  // Política editada já no formato novo (com as classes) continua valendo.
  const editada = structuredClone(padrao);
  editada.politicaSaa = { ...editada.politicaSaa, id: 'regras-v3' };
  assert.equal(normalizarRegras(editada, padrao).politicaSaa.id, 'regras-v3');
  assert.deepEqual(conferirRegras(n).problemas, []);
});
