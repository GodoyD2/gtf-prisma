// Teste de regressão da análise de carteira: o Caso Sintético 01 da Brazil Wealth (ago/2026).
// O documento manda conferir as DUAS listas, o que deve disparar e o que não deve. Divergência é
// regressão. Onde a própria regra do cartão contradiz o gabarito, o teste segue a regra e diz por
// quê (ver DIVERGÊNCIAS DO GABARITO no fim).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analisarCarteira } from '../api/_bwp-analise.js';
import { tierDoEmissor, gestoraElegivel } from '../api/_bwp-cartoes.js';
import { CASO_SINTETICO_01 } from '../api/_bwp-exemplo.js';

const CASO = CASO_SINTETICO_01;
const copia = () => JSON.parse(JSON.stringify(CASO));
const ids = (r) => new Set(r.gatilhos.map((g) => g.id));
const doId = (r, id) => r.gatilhos.filter((g) => g.id === id);

const DEVEM = ['T-CRED-01', 'T-CRED-03', 'T-CRED-04', 'T-CRED-05', 'T-CRED-06', 'T-TRIB-02', 'T-TRIB-03', 'T-TRIB-05', 'T-TRIB-06', 'T-LIQ-01', 'T-LIQ-02', 'T-LIQ-06', 'T-LIQ-07',
  'T-ALO-02', 'T-ALO-04', 'T-ALO-05', 'T-PROD-02', 'T-PROD-03', 'T-PROD-04', 'T-PROD-05', 'T-PROD-06', 'T-PROD-07', 'T-PROD-08', 'T-PROD-09', 'T-FEE-03', 'T-FEE-04', 'T-FEE-05',
  'T-EST-02', 'T-EST-04'];
const NAO_DEVEM = ['T-CRED-02', 'T-CRED-07', 'T-TRIB-01', 'T-TRIB-04', 'T-TRIB-07', 'T-TRIB-08', 'T-LIQ-03', 'T-LIQ-04', 'T-LIQ-05', 'T-ALO-01', 'T-ALO-03', 'T-ALO-06', 'T-ALO-07',
  'T-ALO-08', 'T-PROD-01', 'T-PROD-10', 'T-FEE-01', 'T-FEE-02', 'T-FEE-06', 'T-EST-01', 'T-EST-03', 'T-EST-05'];

test('caso sintético 01: SELO-1 fecha e conta as marcas da fonte', () => {
  const r = analisarCarteira(copia());
  assert.equal(r.selo.posicoes, 36);
  assert.equal(r.selo.status, 'FECHA');
  assert.equal(r.selo.reconciliadas, '1/2');
  assert.deepEqual(r.selo.flags, { '[P/L CEGO]': 3, '[A CONFIRMAR]': 4, '[NÃO IDENTIFICADO]': 1 });
});

test('caso sintético 01: os 29 gatilhos esperados disparam e os 22 proibidos não (o T-EST-05 virou alerta em 17/11/2026)', () => {
  const r = analisarCarteira(copia());
  const achados = ids(r);
  assert.deepEqual(DEVEM.filter((id) => !achados.has(id)), [], 'faltou disparar');
  assert.deepEqual(NAO_DEVEM.filter((id) => achados.has(id)), [], 'falso positivo');
  assert.equal(achados.size, 29, `IDs a mais: ${[...achados].filter((id) => !DEVEM.includes(id))}`);
});

test('caso sintético 01: magnitudes do gabarito', () => {
  const r = analisarCarteira(copia());
  assert.equal(doId(r, 'T-CRED-01')[0].principal, 180000);
  const c6 = doId(r, 'T-CRED-03').find((g) => g.aids.includes('A02'));
  assert.equal(c6.principal, 70000);
  assert.equal(c6.sev, 'C', 'Tier 2 acima do FGC é Crítico');
  assert.ok(!doId(r, 'T-CRED-03').some((g) => g.aids.includes('A03')), 'Itaú soma 202 mil e não estoura');
  assert.equal(doId(r, 'T-CRED-04')[0].principal, 290000, 'Lebes e a securitizadora, fora do FGC');
  assert.equal(doId(r, 'T-CRED-05')[0].principal, 20000);
  assert.deepEqual(doId(r, 'T-CRED-06').map((g) => g.aids[0]), ['A06'], 'LC de financeira tem FGC: só o CRI');
  assert.deepEqual(doId(r, 'T-TRIB-02')[0].anual, [1140, 2280]);
  assert.ok(Math.abs(doId(r, 'T-TRIB-05')[0].principal - 28000) < 5, 'estate tax ≈ R$ 28.000');
  assert.equal(doId(r, 'T-LIQ-01')[0].principal, 268000);
  const liq = doId(r, 'T-LIQ-02')[0];
  assert.deepEqual(liq.meses, ['2026-12', '2027-01', '2027-02']);
  assert.equal(liq.principal, 38000);
  assert.deepEqual(doId(r, 'T-LIQ-06')[0].aids, ['A09', 'A13', 'A14', 'A15', 'A16']);
  assert.ok(!r.liquidez.buckets.Imediata.aids.includes('A07'), 'Tesouro D+1 marcado não é reserva');
  assert.ok(!r.liquidez.buckets.Imediata.aids.includes('A19'), 'não identificado não é reserva');
  // T-ALO pela SAA do perfil, na versão da carta usada (régua única, D3, 12/11/2026). Sem carta, a do mês da
  // análise (agosto/2026: a 2026, cujo Moderado é o mesmo da 2026-11-04). O gabarito de agosto, feito com as
  // bandas de mandato, esperava RF Pós (25% contra 30-50) e RF Inflação (10% contra 15-30); pela SAA do
  // Moderado saem RF Exterior (0% contra 8-12), RV Agressiva (3,44% contra 9,5-15,5) e Alternativos (12,19%
  // contra 3-7, com os três FIIs dentro). Revisão do gabarito com o dono do caso: pendência P8 do pacote.
  assert.deepEqual(doId(r, 'T-ALO-02').map((g) => g.aids[0]).sort(), ['Alternativos', 'RF Exterior', 'RV Agressiva']);
  assert.match(doId(r, 'T-ALO-04')[0].formula, /RF Pré 12,5% contra teto de 12% do perfil Moderado/, 'teto do perfil, não 10% fixo');
  assert.match(doId(r, 'T-PROD-06')[0].formula, /CSPX/);
  assert.deepEqual(doId(r, 'T-PROD-09')[0].aids.length, 18, 'small caps caem em T-PROD-09, não em T-PROD-01/02');
  assert.deepEqual(doId(r, 'T-PROD-02').map((g) => g.aids[0]), ['A10'], 'MGLU3 a 2,8% do PL é Médio');
  assert.equal(doId(r, 'T-FEE-03')[0].anual, 3040);
  assert.deepEqual(doId(r, 'T-FEE-04')[0].noAto, [4500, 9000]);
  assert.ok(Math.abs(doId(r, 'T-FEE-05')[0].anual - 5712) < 0.01);
  // Cartão vencido é alerta ao consultor, não gatilho (D13, 17/11/2026).
  const macro = r.alertas.find((x) => x.cartao === 'macro-vigente');
  assert.equal(macro.nivel, 'alto', 'vencido há 50 dias, mais de 45: alerta alto');
  assert.match(macro.texto, /vencido há 50 dias; a proposta usa esta versão/);
  assert.ok(Math.abs(r.produtos.mediana - 7056) < 1);
  assert.ok(r.custos.pctTotal < 1.5);
  assert.deepEqual(r.semCompra, [], 'cartão vencido não trava compra');
});

test('caso sintético 01: Dor Primária e secundárias', () => {
  const r = analisarCarteira(copia());
  assert.equal(r.dor.primaria.id, 'T-CRED-01');
  assert.equal(r.dor.primaria.magnitude, 180000);
  assert.equal(r.dor.primaria.regra, '§4.1');
  assert.deepEqual(r.dor.secundarias.map((s) => s.ids), [['T-LIQ-02'], ['T-TRIB-05', 'T-PROD-06']]);
  assert.equal(r.dor.demais.length, 25);
});

test('variante B: sem o SPY e com R$ 400 mil num CDB Itaú de liquidez diária', () => {
  const d = copia();
  d.posicoes = d.posicoes.filter((p) => p.aid !== 'A16');
  d.posicoes.push({ aid: 'A20', descricao: 'CDB ITAU LIQUIDEZ DIARIA', classe: 'RF Pós-fixada', subclasse: 'CDB', emissor: 'Itaú', emissorTipo: 'banco', custodia: 'Corretora A', valor: 400000, vencimento: 'n_a', liquidez: 'D+0', indexador: 'CDI%', flags: [] });
  const r = analisarCarteira(d);
  const achados = ids(r);
  assert.equal(doId(r, 'T-ALO-03')[0]?.sev, 'A', 'RV Exterior zerada no Moderado');
  const itau = doId(r, 'T-CRED-03').find((g) => g.aids.includes('A20'));
  assert.equal(itau.principal, 352000);
  assert.equal(itau.sev, 'M', 'Itaú é Tier 1');
  // Gabarito (bandas de mandato, RF Pós 30-50): sem T-ALO-02 em RF Pós. Pela SAA do Moderado (20-30), os
  // R$ 1,2 MM em RF Pós são 37,5% do PL, 7,5 pp acima do teto: dispara. Pendência P8 (revisar o gabarito).
  assert.match(doId(r, 'T-ALO-02').find((g) => g.aids[0] === 'RF Pós-fixada')?.formula || '', /RF Pós-fixada 37,5% contra a banda \[20-30\] do perfil Moderado: 7,5 pp/);
  for (const id of ['T-LIQ-01', 'T-LIQ-02', 'T-LIQ-07', 'T-TRIB-05', 'T-PROD-06']) assert.ok(!achados.has(id), `${id} não deveria disparar`);
  assert.deepEqual(doId(r, 'T-LIQ-06')[0].aids, ['A09', 'A13', 'A14', 'A15'], 'perde só o A16');
  assert.equal(r.dor.primaria.id, 'T-CRED-01', 'Itaú em Tier 1 é Médio e não entra na comparação de Críticos');
});

test('régua única (D3, 12/11/2026): caso 01 na carta de 10 classes e na de 11, T-ALO pela SAA do Moderado', () => {
  // Antes e depois, para a revisão do gabarito com o dono do caso (pendência P8; nenhum ID esperado foi mudado
  // para o teste passar: a régua mudou por decisão do Comitê).
  // ANTES, bandas de mandato da skill v2 (gabarito de agosto): T-ALO-02 em RF Pós-fixada (25% contra 30-50) e
  //   RF Inflação (10% contra 15-30); T-ALO-04 com RF Pré 12,5% contra o teto fixo de 10%.
  // DEPOIS, SAA do Moderado na versão da carta usada:
  //   2026-11-04 (10 classes): RF Exterior 0% contra 8-12, RV Agressiva 3,44% contra 9,5-15,5 e Alternativos
  //   12,19% contra 3-7 (os três FIIs sem sub-classe ficam em Alternativos);
  //   2026-12 (11 classes): só RF Exterior; os FIIs vão para Fundos Imobiliários (7,5%, dentro de 5-10).
  //   T-ALO-04 nas duas: 12,5% contra o teto de 12% do Moderado.
  const t = (r) => doId(r, 'T-ALO-02').map((g) => g.aids[0]).sort();
  const nov = analisarCarteira(copia(), { politica: '2026-11-04' });
  const dez = analisarCarteira(copia(), { politica: '2026-12' });
  assert.deepEqual([nov.politica.id, nov.politica.classes.length, dez.politica.id, dez.politica.classes.length], ['2026-11-04', 10, '2026-12', 11]);
  assert.deepEqual(t(nov), ['Alternativos', 'RF Exterior', 'RV Agressiva']);
  assert.deepEqual(t(dez), ['RF Exterior']);
  for (const r of [nov, dez]) assert.match(doId(r, 'T-ALO-04')[0].formula, /RF Pré 12,5% contra teto de 12% do perfil Moderado/);
  const fii = dez.alocacao.classes.find((c) => c.classe === 'Fundos Imobiliários');
  assert.deepEqual([fii.valor, fii.pct, fii.min, fii.max, fii.desvio], [240000, 7.5, 5, 10, 0]);
  assert.deepEqual(['A13', 'A14', 'A15'].map((aid) => [nov.classeNaCarta[aid], dez.classeNaCarta[aid]]), Array(3).fill(['Alternativos', 'Fundos Imobiliários']), 'o dossiê não muda: a classe é a da carta usada');
  // Fora do T-ALO-02, a análise é a mesma nas duas versões, e a Dor Primária também.
  const semAlo02 = (r) => r.gatilhos.filter((g) => g.id !== 'T-ALO-02').map((g) => `${g.id}:${(g.aids || []).join(',')}`).sort();
  assert.deepEqual(semAlo02(dez), semAlo02(nov));
  assert.equal(nov.dor.primaria.id, 'T-CRED-01'); assert.equal(dez.dor.primaria.id, 'T-CRED-01');
  // Com a sub-classe informada, a carta de 10 classes segue a regra de transição (D5): papel em RV Agressiva.
  const comSub = copia();
  for (const x of comSub.posicoes.filter((y) => ['A13', 'A14'].includes(y.aid))) x.subclasseFii = 'Papel High Grade';
  const nov2 = analisarCarteira(comSub, { politica: '2026-11-04' });
  assert.deepEqual([nov2.classeNaCarta.A13, nov2.classeNaCarta.A14, nov2.classeNaCarta.A15], ['RV Agressiva', 'RV Agressiva', 'Alternativos']);
  assert.ok(!doId(nov2, 'T-PROD-09').some((g) => g.aids.includes('A13')), 'FII de papel em RV Agressiva tem cartão: não é "sem universo"');
});

test('tier pelo lookup do cartão e gestora de FII por palavra-chave', () => {
  assert.equal(tierDoEmissor('Banco Genial'), 3);
  assert.equal(tierDoEmissor('C6 Bank'), 2);
  assert.equal(tierDoEmissor('Itaú Unibanco'), 1);
  // Chave de mais de uma palavra começando por "banco" (até 17/11/2026 o espaço duplo a fazia nunca casar).
  assert.equal(tierDoEmissor('Banco do Brasil'), 1);
  assert.equal(tierDoEmissor('BANCO DO BRASIL S.A.'), 1);
  assert.equal(tierDoEmissor('Banco do Nordeste'), 2);
  assert.equal(tierDoEmissor('BRB'), 'sem dados');
  assert.equal(tierDoEmissor('Banco Qualquer'), 'sem dados', 'fora do lookup e sem IF.data: sem dados, nunca chute');
  assert.equal(tierDoEmissor('Banco Qualquer', { basileia: 10.5, imobilizacao: 20 }), 3);
  assert.equal(gestoraElegivel('Pátria Investimentos'), 'Pátria/Vectis');
  assert.equal(gestoraElegivel('Mauá Capital'), null);
});

test('Banco Caixa Geral não é a Caixa Econômica: sai "sem dados" na proposta, como na prateleira (24/11/2026)', async () => {
  // A lista da casa devolve a PRIMEIRA chave que aparece no nome, e "Banco Caixa Geral Brasil" (o nome da Ágora) contém
  // "caixa", a chave da Caixa Econômica. Até 24/11/2026 a posição saía Tier 1, com o excedente do FGC em Médio.
  const cdb = (aid, emissor, valor, subclasse = 'CDB') => ({ aid, descricao: `${subclasse} ${emissor.toUpperCase()}`, classe: 'RF Pós-fixada', subclasse, emissor, emissorTipo: 'banco', custodia: 'Corretora A', valor, vencimento: '2028-06-15', liquidez: 'no_venc', indexador: 'CDI%', taxa: 110, flags: [] });
  const d = copia();
  d.posicoes.push(cdb('A90', 'Banco Caixa Geral Brasil', 300000), cdb('A91', 'CEF', 10000), cdb('A92', 'Caixa Econômica Federal', 10000), cdb('A93', 'CAIXA', 10000, 'LCI'));
  const nivel = (r, aid) => r.produtos.porAid.find((x) => x.aid === aid);
  const r = analisarCarteira(d);
  // O cartão não lista a Caixa Geral: sem dados, como o Banco XP, até ser classificada.
  assert.deepEqual([nivel(r, 'A90').tier, nivel(r, 'A90').adere], ['sem dados', 'não']);
  for (const aid of ['A91', 'A92', 'A93']) assert.equal(nivel(r, aid).tier, 1, `${aid}: a Caixa Econômica continua Tier 1`);
  assert.deepEqual(doId(r, 'T-CRED-02').map((g) => [g.aids, g.sev, g.principal]), [[['A90'], 'A', 300000]]);
  const fgc = doId(r, 'T-CRED-03').find((g) => g.aids.includes('A90'));
  assert.deepEqual([fgc.sev, fgc.principal], ['C', 50000], 'sem nível, o excedente do FGC é Crítico, não o Médio do Tier 1');
  assert.equal(r.dor.primaria.id, 'T-CRED-01', 'a Genial (R$ 180 mil) continua a Dor Primária');

  // Com a lista montada do guia do IF.data (06/2026), em que a Caixa Geral tem a chave própria "caixa geral" no Tier 2,
  // a chave vale: pela primeira que casar, "caixa" (Tier 1) vinha antes.
  const { regrasPadrao } = await import('../api/_bw-regras.js');
  const { guiaDoIfData, cartaoDoGuia } = await import('../api/_emissores.js');
  const ifdata = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ifdata-resumo-2026-06.json'), 'utf8'));
  const regras = regrasPadrao();
  regras.universo.emissores = cartaoDoGuia(guiaDoIfData(ifdata)).dados.tiers.map(([tier, nomes]) => ({ tier, nomes }));
  const g = analisarCarteira(d, { regras });
  assert.equal(nivel(g, 'A90').tier, 2);
  for (const aid of ['A91', 'A92', 'A93']) assert.equal(nivel(g, aid).tier, 1, `${aid}: pelo guia, a Caixa Econômica continua Tier 1`);
  assert.ok(!doId(g, 'T-CRED-02').some((x) => x.aids.includes('A90')));
});

// DIVERGÊNCIAS DO GABARITO, mantidas de propósito (a regra do cartão vence o exemplo):
// 1. T-CRED-03 também dispara no BMG (A08, R$ 400 mil, Tier 2: R$ 150 mil acima do FGC). O
//    gabarito só cita o C6, mas cita o BMG em T-CRED-07 e o inclui em T-FEE-05. A Dor Primária não
//    muda: a comparação é por posição, e 180 mil (Genial) > 150 mil (BMG) > 70 mil (C6).
// 2. T-TRIB-03 inclui o A01 (vence em 652 dias, menos de 720). O gabarito só cita A02 e A03.
// 3. O A01 cai no bucket Médio (até 2 anos), não no Longo da tabela do gabarito; o próprio
//    gabarito o exclui do "acima de 2 anos" em T-LIQ-04 (R$ 840 mil).
// 4. T-PROD-08 lista também KNCR11 (33% da parcela de FIIs), a gestora Mauá (42% contra 35%) e os
//    setores de varejo e financeiro (56% e 44% contra 30%).
// 5. Custo total: a corretagem de 0,3% incide sobre ações, FIIs e ETF (R$ 910 mil); o gabarito usa
//    R$ 360 mil sem dizer quais. Total 0,70% contra 0,65%; T-FEE-01 continua sem disparar.
// 6. Buckets: Curto soma R$ 1.650.000 (51,6%), não os R$ 1.710.000 da tabela do gabarito, cujos
//    cinco buckets somam R$ 3.260.000 para um patrimônio de R$ 3.200.000.
test('divergências do gabarito ficam como a regra manda', () => {
  const r = analisarCarteira(copia());
  assert.ok(doId(r, 'T-CRED-03').some((g) => g.aids.includes('A08') && g.principal === 150000));
  assert.deepEqual(doId(r, 'T-TRIB-03')[0].aids, ['A01', 'A02', 'A03']);
  assert.ok(r.liquidez.buckets['Médio'].aids.includes('A01'));
  assert.match(doId(r, 'T-PROD-08')[0].formula, /KNCR11/);
  assert.equal(Object.values(r.liquidez.buckets).reduce((a, b) => a + b.valor, 0), 3200000, 'buckets fecham no patrimônio');
  assert.equal(r.liquidez.buckets.Curto.valor, 1650000);
});

test('endpoint: criar, posições, selo que não fecha, selo que fecha, análise e selo desfeito', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  const { executarBwCarta } = await import('../api/_bw-carta.js');
  const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
  try {
    const lista0 = await chamar('GET', 'propostas');
    assert.equal(lista0.status, 200);
    assert.deepEqual(lista0.body.propostas, []);
    const nova = await chamar('POST', 'proposta-criar', { corpo: { cliente: 'Cliente X' } });
    const id = nova.body.id;
    let r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.analise, null, 'sem selo, sem análise');
    assert.ok(r.body.perguntas.some((q) => /Titularidade/.test(q)), 'pergunta obrigatória de titularidade');
    // classe inventada é recusada, não adivinhada
    const ruim = await chamar('PUT', 'proposta-posicoes', { id, corpo: { versao: r.body.versao, posicoes: [{ descricao: 'X', classe: 'Renda Fixa', valor: 100 }] } });
    assert.equal(ruim.status, 400);
    assert.match(ruim.body.erro, /11 classes/);
    const caso = structuredClone(CASO);
    r = await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { ...caso.bloco0, usdBrl: 5.5, patrimonioDeclarado: 3000000 } } });
    assert.equal(r.status, 200, r.body.erro);
    r = await chamar('GET', 'proposta', { id });
    r = await chamar('PUT', 'proposta-posicoes', { id, corpo: { versao: r.body.versao, posicoes: caso.posicoes.map((p) => ({ ...p, valor: String(p.valor).replace(/(\d)(?=(\d{3})+$)/g, '$1.') })) } });
    assert.equal(r.status, 200, r.body.erro);
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.selo.soma, 3200000, 'valor "180.000" lido como 180 mil');
    const naoFecha = await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } });
    assert.equal(naoFecha.status, 409, 'R$ 3,2 MM contra R$ 3,0 MM declarados');
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { patrimonioDeclarado: 3200000 } } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal((await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } })).status, 200);
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.analise.dor.primaria.id, 'T-CRED-01');
    assert.equal(new Set(r.body.analise.gatilhos.map((g) => g.id)).size, 29);
    // mexer nas posições desfaz o selo e a análise some até selar de novo
    await chamar('PUT', 'proposta-posicoes', { id, corpo: { versao: r.body.versao, posicoes: caso.posicoes.slice(1) } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.proposta.selo, null);
    assert.equal(r.body.analise, null);
    // versão velha não sobrescreve
    assert.equal((await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: '2000-01-01T00:00:00.000Z', bloco0: { cliente: 'Y' } } })).status, 409);
    const ex = await chamar('POST', 'proposta-criar', { corpo: { exemplo: 'caso-sintetico-01' } });
    const lista = await chamar('GET', 'propostas');
    assert.equal(lista.body.propostas.length, 2);
    assert.ok(lista.body.propostas.find((p) => p.id === ex.body.id).exemplo);
  } finally {
    delete process.env.PRISMA_BW_ARQUIVO;
  }
});

test('planilha de posições: colar do Excel e voltar para texto', async () => {
  globalThis.document ??= { addEventListener() {}, getElementById() { return null; } };
  const { lerPlanilha, emPlanilha } = await import('../app/js/views/bw-propostas.js');
  const linhas = lerPlanilha('aid\tdescricao\tclasse\tvalor\tflags\nA01\tCDB X\tRF Pós-fixada\t180.000\t[P/L CEGO] [A CONFIRMAR]');
  assert.deepEqual(linhas, [{ aid: 'A01', descricao: 'CDB X', classe: 'RF Pós-fixada', valor: '180.000', flags: '[P/L CEGO] [A CONFIRMAR]' }]);
  assert.throws(() => lerPlanilha('ativo;valor\nX;1'), /Coluna desconhecida: ativo/);
  const texto = emPlanilha(CASO.posicoes.slice(0, 2));
  assert.equal(lerPlanilha(texto).length, 2);
});

test('posição: aplicado sai de quantidade × preço médio, e o aplicado informado vence', async () => {
  const { sanearPosicao } = await import('../api/_bwp.js');
  const p = sanearPosicao({ descricao: 'Magazine Luiza ON', classe: 'RV Agressiva', subclasse: 'Ação', quantidade: '10.000', precoMedio: '11,50', valor: '90.000' }, 0);
  assert.equal(p.quantidade, 10000);
  assert.equal(p.precoMedio, 11.5);
  assert.equal(p.aplicado, 115000);
  assert.equal(sanearPosicao({ classe: 'RF Pré', valor: 100, quantidade: 1, precoMedio: 90, aplicado: 95 }, 0).aplicado, 95);
});

// ------------------------------------------------------------------ Agente 1 · leitura do extrato

function sse(json, { model = 'claude-sonnet-5-5', entrada = 20000, saida = 3000 } = {}) {
  const texto = JSON.stringify(json);
  const ev = (o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`;
  const corpo = [
    ev({ type: 'message_start', message: { model, usage: { input_tokens: entrada } } }),
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: texto } }),
    ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: saida } }),
    ev({ type: 'message_stop' }),
  ].join('');
  return new Response(corpo, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const posLida = (o) => ({ descricao: '', moeda: 'BRL', classe: 'RF Pós-fixada', subclasse: 'CDB', emissor: null, emissorTipo: 'banco', ticker: null, gestora: null, quantidade: null, precoMedio: null, valor: null, aplicado: null, valorUsd: null, vencimento: 'n_a', liquidez: 'no_venc', indexador: null, domicilio: null, taxaAdm: null, flags: [], evidencia: '', ...o });

test('Excel vira texto sem biblioteca: células compartilhadas, inline e números', async () => {
  const { textoDoXlsx } = await import('../api/_planilha.js');
  const t = textoDoXlsx(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bwp-extrato.xlsx')));
  assert.match(t, /### Aba: Posição & saldo/);
  assert.match(t, /CDB BANCO C6 105% CDI\tCDB\t\t\t320000\.5/);
  assert.match(t, /PETR4\tAção\t1000\t31\.7\t36540/);
  assert.match(t, /Total\t\t\t\tR\$ 356\.540,50/, 'linha 4 vazia some e a célula E5 fica na coluna certa');
});

test('conferência da leitura: valor fora da planilha, soma contra o total e P/L cego', async () => {
  const { conferirLeitura, numeroNaFonte } = await import('../api/_bwp-leitura.js');
  assert.ok(numeroNaFonte(356540.5, 'Total R$ 356.540,50'));
  assert.ok(numeroNaFonte(320000.5, '320000.5'));
  assert.ok(!numeroNaFonte(320000, '320000.5'));
  const r = conferirLeitura({ totalFonte: 356540.5, posicoes: [posLida({ descricao: 'CDB C6', valor: 320000.5 }), posLida({ descricao: 'PETR4', classe: 'RV Conservadora', subclasse: 'Ação', valor: 30000, quantidade: 1000, precoMedio: 31.7 })] }, 'CDB C6 320000.5\nPETR4 1000 31.7 36540\nTotal R$ 356.540,50');
  assert.deepEqual(r.posicoes[0].flags, ['[P/L CEGO]'], 'sem aplicado nem preço médio');
  assert.deepEqual(r.posicoes[1].flags, ['[A CONFIRMAR]'], '30.000 não está na planilha (é 36.540)');
  assert.ok(r.avisos.some((a) => /difere do total da fonte/.test(a)));
  assert.equal(r.posicoes[0].emissor, undefined, 'null do modelo some, não vira campo');
});

test('leitura pelo endpoint: Sonnet barato, posições somadas, custódia nova, selo desfeito e teto', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  process.env.PRISMA_BWP_TETO_USD = '0.42';
  const fetchOriginal = globalThis.fetch;
  const pedidos = [];
  globalThis.fetch = async (url, req) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages', 'nenhuma outra rede');
    const b = JSON.parse(req.body);
    pedidos.push(b);
    return sse({ custodia: 'XP Investimentos', dataExtrato: '2026-10-31', totalFonte: 356540.5, avisos: [], perguntas: [], posicoes: [
      posLida({ descricao: 'CDB BANCO C6 105% CDI', emissor: 'C6 Bank', valor: 320000.5, vencimento: '2027-03' }),
      posLida({ descricao: 'PETR4', classe: 'RV Conservadora', subclasse: 'Ação', emissorTipo: 'empresa', ticker: 'PETR4', quantidade: 1000, precoMedio: 31.7, valor: 36540, liquidez: 'D+2' }),
    ] });
  };
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { cliente: 'Cliente Y' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    const xlsx = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bwp-extrato.xlsx')).toString('base64');
    const lido = await chamar('POST', 'proposta-ler', { id, corpo: { versao: r.body.versao, nome: 'extrato-xp.xlsx', base64: xlsx } });
    assert.equal(lido.status, 200, lido.body.erro);
    assert.equal(pedidos[0].model, 'claude-sonnet-5-5');
    assert.equal(pedidos[0].output_config.effort, 'low');
    const conteudo = pedidos[0].messages[0].content;
    assert.ok(conteudo.some((c) => c.type === 'text' && /PLANILHA extrato-xp\.xlsx/.test(c.text)), 'planilha vai como texto, não como arquivo');
    assert.match(pedidos[0].system[0].text, /- FII \(Fundo imobiliário, de papel ou de tijolo; também chamado .*\): classe Fundos Imobiliários/, 'regra de classe vem da tabela de tipos');
    assert.match(pedidos[0].system[0].text, /- Fiagro .*classe Fundos Imobiliários.*Nunca RF Inflação/, 'Fiagro nunca é RF Inflação');
    assert.match(pedidos[0].system[0].text, /"subclasseFii"[\s\S]*SÓ se a fonte disser/, 'sub-classe de FII só pela fonte');
    assert.match(pedidos[0].system[0].text, /- FII .*cota ou ação, sai pelo preço do dia/, 'FII é cota');
    assert.match(pedidos[0].system[0].text, /- CDB .*título com vencimento/, 'CDB é título');
    r = await chamar('GET', 'proposta', { id });
    const p = r.body.proposta;
    assert.deepEqual(p.posicoes.map((x) => x.aid), ['A01', 'A02']);
    assert.equal(p.posicoes[1].aplicado, 31700, 'aplicado = quantidade × preço médio');
    assert.equal(p.bloco0.custodias[0].nome, 'XP Investimentos');
    assert.equal(p.bloco0.custodias[0].reconciliada, false);
    assert.equal(p.bloco0.patrimonioDeclarado, 356540.5, 'total da própria fonte');
    assert.equal(r.body.selo.status, 'FECHA');
    assert.ok(r.body.gastoUsd > 0 && r.body.gastoUsd < 0.2, `custo registrado: ${r.body.gastoUsd}`);
    // segundo arquivo: numeração continua, não substitui
    await chamar('POST', 'proposta-ler', { id, corpo: { versao: r.body.versao, nome: 'extrato-2.xlsx', base64: xlsx } });
    r = await chamar('GET', 'proposta', { id });
    assert.deepEqual(r.body.proposta.posicoes.map((x) => x.aid), ['A01', 'A02', 'A03', 'A04']);
    assert.equal(r.body.proposta.bloco0.custodias.length, 1, 'mesma custódia não duplica');
    // teto: cada leitura simulada custa US$ 0,07; com teto de US$ 0,42 e previsão de US$ 0,30, a terceira é recusada antes de chamar
    const antes = pedidos.length;
    const recusa = await chamar('POST', 'proposta-ler', { id, corpo: { versao: r.body.versao, nome: 'x.xlsx', base64: xlsx } });
    assert.equal(recusa.status, 402);
    assert.equal(pedidos.length, antes, 'nada chamado');
    // formato antigo e arquivo grande são recusados sem chamar
    const xls = await chamar('POST', 'proposta-ler', { id, corpo: { nome: 'velho.xls', base64: xlsx } });
    assert.ok([402, 415].includes(xls.status));
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.ANTHROPIC_API_KEY; delete process.env.PRISMA_BWP_TETO_USD;
  }
});

test('dólar: Avenue entra em dólar, o digitado é US$ e o valor em reais sai do câmbio do Bloco 0', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { cliente: 'Cliente Z' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    // Custódia com nome de corretora lá fora já nasce "em dólar"; a brasileira, em reais.
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { custodias: [{ nome: 'Avenue' }, { nome: 'XP Investimentos' }] } } });
    r = await chamar('GET', 'proposta', { id });
    assert.deepEqual(r.body.proposta.bloco0.custodias.map((c) => c.moeda), ['USD', 'BRL']);
    // sem câmbio: posição em dólar fica zerada, marcada e com pergunta
    r = await chamar('PUT', 'proposta-posicoes', { id, corpo: { versao: r.body.versao, posicoes: [
      { descricao: 'VOO', classe: 'RV Exterior', subclasse: 'ETF', custodia: 'Avenue', moeda: 'USD', quantidade: 10, precoMedio: 400, valorOriginal: 5000, domicilio: 'US', ticker: 'VOO' },
      { descricao: 'CDB XP', classe: 'RF Pós-fixada', subclasse: 'CDB', custodia: 'XP Investimentos', moeda: 'BRL', valor: 100000 },
    ] } });
    assert.equal(r.status, 200, r.body.erro);
    r = await chamar('GET', 'proposta', { id });
    const voo0 = r.body.proposta.posicoes[0];
    assert.equal(voo0.valor, 0);
    assert.ok(voo0.flags.includes('[A CONFIRMAR]'));
    assert.ok(r.body.perguntas.some((q) => /Cotação do dólar/.test(q)));
    // informar o câmbio reconverte tudo o que está em dólar
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { usdBrl: 5.5 } } });
    r = await chamar('GET', 'proposta', { id });
    const [voo, cdb] = r.body.proposta.posicoes;
    assert.equal(voo.valor, 27500, 'US$ 5.000 × 5,5');
    assert.equal(voo.valorUsd, 5000, 'o original vai para o gatilho de estate tax');
    assert.equal(voo.aplicado, 22000, '10 × US$ 400 × 5,5');
    assert.equal(voo.cambio, 5.5);
    assert.equal(cdb.valor, 100000, 'posição em reais não muda');
    assert.equal(r.body.selo.soma, 127500);
    // selar, mudar o câmbio: o valor muda e o selo cai
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { patrimonioDeclarado: 127500 } } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal((await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } })).status, 200);
    r = await chamar('GET', 'proposta', { id });
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { usdBrl: 6 } } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.proposta.posicoes[0].valor, 30000);
    assert.equal(r.body.proposta.selo, null, 'câmbio novo muda o Bloco 1');
    // desmarcar "em dólar" na XP não mexe; marcar reinterpreta o número digitado como US$
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { custodias: [{ nome: 'Avenue', moeda: 'USD' }, { nome: 'XP Investimentos', moeda: 'USD' }] } } });
    r = await chamar('GET', 'proposta', { id });
    const cdbUsd = r.body.proposta.posicoes[1];
    assert.equal(cdbUsd.moeda, 'USD');
    assert.equal(cdbUsd.valorOriginal, 100000);
    assert.equal(cdbUsd.valor, 600000);
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { custodias: [{ nome: 'Avenue', moeda: 'USD' }, { nome: 'XP Investimentos', moeda: 'BRL' }] } } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.proposta.posicoes[1].valor, 100000, 'volta ao número digitado, em reais');
    assert.equal(r.body.proposta.posicoes[1].moeda, 'BRL');
  } finally {
    delete process.env.PRISMA_BW_ARQUIVO;
  }
});

test('leitura de extrato da Avenue: o modelo devolve US$ e o Prisma converte; total da fonte também', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const fetchOriginal = globalThis.fetch;
  let sistema = '';
  globalThis.fetch = async (_url, req) => {
    sistema = JSON.parse(req.body).system[0].text;
    return sse({ custodia: 'Avenue Securities', cliente: 'Cliente Fictício', perfilSuitability: 'Arrojado', dataExtrato: '2026-10-31', totalFonte: 12000, avisos: [], perguntas: [], posicoes: [
      posLida({ descricao: 'Vanguard S&P 500 ETF', moeda: 'USD', classe: 'RV Exterior', subclasse: 'ETF', emissorTipo: 'gestora', ticker: 'VOO', quantidade: 20, precoMedio: 500, valor: 12000, domicilio: 'US', liquidez: 'D+1' }),
    ] });
  };
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { cliente: 'Cliente W' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { usdBrl: 5 } } });
    r = await chamar('GET', 'proposta', { id });
    const lido = await chamar('POST', 'proposta-ler', { id, corpo: { versao: r.body.versao, nome: 'avenue.csv', base64: Buffer.from('ticker,qty,value\nVOO,20,12000').toString('base64') } });
    assert.equal(lido.status, 200, lido.body.erro);
    assert.match(sistema, /Valores na MOEDA DA FONTE, sem converter/);
    r = await chamar('GET', 'proposta', { id });
    const voo = r.body.proposta.posicoes[0];
    assert.equal(voo.moeda, 'USD');
    assert.equal(voo.valor, 60000);
    assert.equal(voo.aplicado, 50000);
    assert.equal(r.body.proposta.bloco0.custodias[0].moeda, 'USD');
    assert.equal(r.body.proposta.bloco0.perfil, 'Arrojado', 'perfil impresso no extrato entra como suitability');
    assert.equal(r.body.proposta.bloco0.perfilOrigem, 'suitability_corretora');
    assert.equal(r.body.proposta.bloco0.cliente, 'Cliente W', 'nome digitado pelo consultor não é trocado');
    assert.equal(r.body.proposta.bloco0.patrimonioDeclarado, 60000, 'total da fonte em dólar também convertido');
    assert.equal(r.body.selo.status, 'FECHA');
    await chamar('PUT', 'proposta-bloco0', { id, corpo: { versao: r.body.versao, bloco0: { usdBrl: 6 } } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.proposta.bloco0.patrimonioDeclarado, 72000, 'câmbio novo refaz o patrimônio da fonte');
    assert.equal(r.body.selo.status, 'FECHA');
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.ANTHROPIC_API_KEY;
  }
});

test('Excel da XP: lido em código, classe BW (não a categoria da XP), sem custo e conferido', async () => {
  // Arquivo FICTÍCIO no formato exato da "Posição Consolidada" da XP (tags com prefixo x:, BOM).
  const { lerExtrato } = await import('../api/_bwp-leitura.js');
  const b64 = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bwp-xp-consolidada-ficticia.xlsx')).toString('base64');
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('não pode chamar a API'); };
  try {
    const r = await lerExtrato({ nome: 'Posição Consolidada - 999999.xlsx', base64: b64, semChave: true });
    assert.equal(r.custo, 0);
    assert.equal(r.modelo, 'XP (código)');
    assert.equal(r.custodia, 'XP Investimentos');
    assert.equal(r.dataExtrato, '2026-11-05');
    assert.equal(r.totalFonte, 1250000.5);
    assert.ok(Math.abs(r.delta) < 1e-9, 'soma bate com o patrimônio da XP');
    const [lci, cdb, ntnb, fundo] = r.posicoes;
    assert.deepEqual([lci.classe, lci.subclasse, lci.emissor, lci.emissorTipo, lci.vencimento, lci.indexador, lci.aplicado], ['RF Pós-fixada', 'LCI', 'CEF', 'banco', '2027-10', 'CDI%', 700000]);
    assert.deepEqual([cdb.emissor, cdb.valor], ['BANCO GENIAL', 150000], 'valor bruto a mercado, não o líquido');
    assert.deepEqual([ntnb.classe, ntnb.subclasse, ntnb.emissorTipo, ntnb.liquidez, ntnb.marcadoMercado], ['RF Inflação', 'Título público', 'soberano', 'D+1', true]);
    assert.deepEqual([fundo.classe, fundo.subclasse, fundo.quantidade], ['Multimercados', 'Fundo', 100000.2]);
    assert.ok(fundo.flags.includes('[P/L CEGO]'));
    assert.ok(r.avisos.some((a) => /cotização do fundo/.test(a)), 'fundo sem cotização vira aviso, não D+0 inventado');
  } finally { globalThis.fetch = fetchOriginal; }
  const { tierDoEmissor } = await import('../api/_bwp-cartoes.js');
  assert.equal(tierDoEmissor('CEF'), 1, 'CEF é a Caixa');
});

// ------------------------------------------------------------------ Fase 3 · transcrição da call

const CALL = `Assessor: Então, Pedro, me conta um pouco do que você espera dessa carteira.
Cliente: Olha, eu quero viver de renda, preciso tirar uns vinte mil por mês a partir de janeiro do ano que vem.
Assessor: Entendi. E o seu perfil, como você se vê?
Cliente: Eu me considero moderado, não gosto de ver a carteira cair muito.
Cliente: Uma coisa que eu não quero de jeito nenhum é ação de estatal, não confio.
Cliente: E aquele CDB do C6 eu quero manter até o vencimento, já combinei com o gerente.
Cliente: Ah, e esse dinheiro veio de herança do meu pai, tenho dois filhos pequenos.
Cliente: Na verdade eu tenho uns quatro milhões aplicados no total, contando tudo.`;

test('premissas da call: trecho conferido, ajuste por campo, recusa sem fala e divergência com o extrato', async () => {
  const { trechoNaTranscricao, ajusteDa } = await import('../api/_bwp-call.js');
  assert.ok(trechoNaTranscricao('eu me considero moderado não gosto de ver a carteira cair', CALL), 'sem acento e pontuação');
  assert.ok(!trechoNaTranscricao('eu me considero arrojado', CALL));
  assert.deepEqual(ajusteDa({ campo: 'perfil', texto: 'Moderado' }), { perfil: 'Moderado', perfilOrigem: 'declarado_na_call' });
  assert.deepEqual(ajusteDa({ campo: 'necessidadeCaixa', texto: 'mensal', numero: 20000, data: '01/2027' }), { necessidadeCaixa: { tipo: 'mensal', valor: 20000, inicio: '01/2027' } });
  assert.ok(ajusteDa({ campo: 'perfil', texto: 'Ousado' }).recusa);
});

test('Fase 3 pelo endpoint: transcrição, premissas, aplicar só o conferido, R2 e histórico', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const fetchOriginal = globalThis.fetch;
  let pedido = null;
  const pm = (o) => ({ tema: 'perfil', definicao: '', citacao: '', campo: 'nenhum', texto: null, numero: null, data: null, divergencia: null, ...o });
  globalThis.fetch = async (_url, req) => {
    pedido = JSON.parse(req.body);
    return sse({ premissas: [
      pm({ tema: 'perfil', definicao: 'Cliente se declara moderado.', citacao: 'Eu me considero moderado, não gosto de ver a carteira cair muito.', campo: 'perfil', texto: 'Moderado' }),
      pm({ tema: 'fluxo', definicao: 'Retirada de R$ 20 mil por mês a partir de jan/2027.', citacao: 'preciso tirar uns vinte mil por mês a partir de janeiro do ano que vem', campo: 'necessidadeCaixa', texto: 'mensal', numero: 20000, data: '01/2027' }),
      pm({ tema: 'objetivo', definicao: 'Objetivo é renda.', citacao: 'eu quero viver de renda', campo: 'objetivoPrimario', texto: 'renda' }),
      pm({ tema: 'restricoes', definicao: 'Não quer estatal.', citacao: 'não quero de jeito nenhum é ação de estatal', campo: 'restricao', texto: 'sem ações de estatais' }),
      pm({ tema: 'posicoes_mantidas', definicao: 'Mantém o CDB do C6 até o vencimento.', citacao: 'aquele CDB do C6 eu quero manter até o vencimento', campo: 'manter', texto: 'A02' }),
      pm({ tema: 'sucessao', definicao: 'Patrimônio de herança; dois filhos pequenos.', citacao: 'esse dinheiro veio de herança do meu pai, tenho dois filhos pequenos', campo: 'nenhum', divergencia: 'Cliente fala em R$ 4 milhões; o extrato soma R$ 3,2 milhões.' }),
      pm({ tema: 'horizonte', definicao: 'Horizonte de 20 anos.', citacao: 'eu penso em vinte anos de horizonte', campo: 'horizonteAnos', numero: 20 }),
    ] });
  };
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { exemplo: 'caso-sintetico-01' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } });
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.analise.dor.primaria.id, 'T-CRED-01');
    assert.equal((await chamar('PUT', 'proposta-transcricao', { id, corpo: { versao: r.body.versao, nome: 'call.txt', base64: Buffer.from(CALL).toString('base64') } })).status, 200);
    r = await chamar('GET', 'proposta', { id });
    const ext = await chamar('POST', 'proposta-premissas', { id, corpo: { versao: r.body.versao } });
    assert.equal(ext.status, 200, ext.body.erro);
    assert.equal(pedido.model, 'claude-sonnet-5-5');
    assert.match(pedido.messages[0].content[0].text, /A02 · CDB C6 BANK/, 'o modelo recebe as posições com AID para citar');
    r = await chamar('GET', 'proposta', { id });
    const pms = r.body.proposta.premissas;
    assert.equal(pms.find((x) => x.tema === 'horizonte').recusa, 'o trecho citado não está na transcrição', 'fala inventada não se aplica');
    assert.equal(ext.body.aplicaveis, 6);
    const ap = await chamar('PUT', 'proposta-aplicar', { id, corpo: { versao: r.body.versao, ids: pms.map((x) => x.id) } });
    assert.equal(ap.body.aplicadas, 6, 'a recusada não entra mesmo selecionada');
    r = await chamar('GET', 'proposta', { id });
    const b = r.body.proposta.bloco0;
    assert.equal(r.body.proposta.revisao, 'R2');
    assert.equal(r.body.proposta.status, 'Proposta de fechamento');
    assert.equal(r.body.proposta.historico[0].revisao, 'R1');
    assert.deepEqual(b.necessidadeCaixa, { tipo: 'mensal', valor: 20000, inicio: '01/2027' });
    assert.equal(b.objetivoOrigem, 'call');
    assert.equal(b.perfilOrigem, 'declarado_na_call');
    assert.equal(b.horizonteAnos, 10, 'horizonte sem trecho não mudou');
    assert.deepEqual(b.restricoes, ['sem ações de estatais']);
    assert.deepEqual(b.manter, ['A02']);
    assert.equal(r.body.proposta.posicoes.find((x) => x.aid === 'A02').valor, 320000, 'call não mexe em posição');
    assert.ok(r.body.perguntas.some((q) => /\[A CONFIRMAR\] Call diverge do extrato/.test(q)));
    assert.ok(r.body.analise, 'Bloco 1 intacto: o selo continua e a análise é refeita com as premissas');
    const liq = r.body.analise.gatilhos.find((g) => g.id === 'T-LIQ-02');
    assert.ok(!liq || !liq.meses.includes('2026-12'), 'retirada começa em jan/2027 agora');
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.ANTHROPIC_API_KEY;
  }
});

// ------------------------------------------------------------------ Agente 7 · apresentação

const PESOS_MODERADO = { 'RF Pós-fixada': 28.94, 'RF Inflação': 15.04, 'RF Pré': 8.87, 'RF Exterior': 10.8, Multimercados: 0, 'RV Conservadora': 12.05, 'RV Agressiva': 10.61, 'RV Exterior': 10.03, Alternativos: 3.66, Previdência: 0 };

test('conferência do texto dos slides: número tem de estar nos fatos, voz BW, pt-BR', async () => {
  const { conferirFrase, fatosDaProposta, movimentosPropostos, trocasDeterminadas } = await import('../api/_bwp-apresentacao.js');
  const p = copia();
  const a = analisarCarteira(p, { alvoMotor: PESOS_MODERADO });
  const carta = { mes: '2026-11', pesos: { Moderado: PESOS_MODERADO }, grade: [] };
  const fatos = fatosDaProposta(p, a, carta);
  assert.equal(conferirFrase('R$ 180.000, ou 5,6% do patrimônio, em emissor fora do filtro de solvência.', fatos), null);
  assert.match(conferirFrase('R$ 190.000 em emissor fora do filtro.', fatos), /sem origem/);
  for (const t of ['O A01 está acima do FGC.', 'Dispara o T-CRED-03.', 'Emissor Tier 3.', 'Encaminhar à mesa.', 'Posição [P/L CEGO].']) assert.match(conferirFrase(t, fatos), /código interno/, t);
  assert.match(conferirFrase('A carteira é extremamente concentrada.', fatos), /vetado/);
  assert.match(conferirFrase('Custo de 0.70% ao ano.', fatos), /pt-BR/);
  assert.equal(conferirFrase('Execução em 3 fases ao longo de 2027.', fatos), null, 'contagem e ano passam');
  const movs = movimentosPropostos(p, a, carta);
  const pos = movs.find((m) => m.classe === 'RF Pós-fixada');
  // Multimercados (11,9%, teto 10%) e Previdência (7,5%) ficam tolerados em 17,5%; o resto da carta
  // é redistribuído na proporção dela, para a proposta fechar em 100%.
  assert.ok(Math.abs(pos.delta - (0.2894 * 0.825 * 3200000 - 800000)) < 0.01, 'alvo da carta × PL − atual');
  const { alvoDaProposta } = await import('../app/js/bwp-alvo.js');
  const alvo = alvoDaProposta(a.alocacao.classes, PESOS_MODERADO);
  assert.ok(Math.abs(Object.values(alvo).reduce((x, y) => x + y, 0) - 100) < 1e-9, 'a proposta soma 100%');
  assert.equal(alvo.Multimercados, 10, 'multimercado corta só o excesso acima do teto');
  assert.ok(movs.every((m) => !('compraSuspensa' in m)), 'cartão vencido não suspende compra em classe nenhuma');
  const trocas = trocasDeterminadas(p, a);
  assert.ok(trocas.some((t) => t.aid === 'A16' && /CSPX/.test(t.destino)), 'SPY troca por CSPX');
  assert.ok(trocas.some((t) => t.aid === 'A01' && /solvência/.test(t.acao)), 'Genial: vender');
  assert.ok(!trocas.some((t) => /escalar|mesa|Tier|—/.test(`${t.acao} ${t.destino}`)), 'troca em palavras de cliente');
  p.bloco0.manter = ['A01'];
  assert.ok(!trocasDeterminadas(p, a).some((t) => t.aid === 'A01'), 'o que o cliente mantém não é vendido');
});

test('apresentação pelo endpoint: trava sem carta publicada, texto conferido e slides montados', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwp-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => sse({ fraseTese: 'R$ 180.000, ou 5,6% do patrimônio, estão em emissor fora do filtro de solvência.', slides: [
    { chave: 'diagnostico', titulo: 'R$ 180.000 em emissor fora do filtro de solvência, a venda vem primeiro.', pontos: ['A taxa de 118% do CDI não altera a recomendação.', 'Descoberto de R$ 99.999 em dezembro.', 'O veículo do SPY expõe a estate tax.'] },
    { chave: 'custos', titulo: 'Custos extremamente altos.', pontos: [] },
  ] });
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const { gravarRegistro } = await import('../api/_bw-registros.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { exemplo: 'caso-sintetico-01' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } });
    r = await chamar('GET', 'proposta', { id });
    const semCarta = await chamar('POST', 'proposta-slides', { id, corpo: { versao: r.body.versao } });
    assert.equal(semCarta.status, 409);
    assert.match(semCarta.body.erro, /Carta Macro publicada/);
    await gravarRegistro('bw:carta:2026-11', { mes: '2026-11', status: 'publicada', publicadaEm: '2026-11-05T00:00:00Z', alocacao: { pesos: { Moderado: PESOS_MODERADO } }, grade: { classes: [] } }, null);
    r = await chamar('GET', 'proposta', { id });
    assert.equal(r.body.carta.mes, '2026-11');
    assert.ok(r.body.movimentos.length, 'movimentos calculados com o alvo da carta');
    const g = await chamar('POST', 'proposta-slides', { id, corpo: { versao: r.body.versao } });
    assert.equal(g.status, 200, g.body.erro);
    r = await chamar('GET', 'proposta', { id });
    const ap = r.body.proposta.apresentacao;
    assert.equal(ap.fraseTese, 'R$ 180.000, ou 5,6% do patrimônio, estão em emissor fora do filtro de solvência.');
    assert.deepEqual(ap.slides.diagnostico.pontos.length, 2, 'o ponto com R$ 99.999 sai');
    assert.equal(ap.slides.custos.titulo, null, 'título com termo vetado sai e a tela usa o de reserva');
    assert.ok(ap.conferencia.removidos.length >= 2);
    // os slides montam no navegador sem o modelo, a partir da análise e do texto conferido
    globalThis.document ??= { addEventListener() {}, getElementById() { return null; } };
    const { apresentacaoEmHtml, apresentacaoEmMarkdown, slidesDaProposta } = await import('../app/js/bwp-apresentacao.js');
    const d = { ...r.body };
    const S = slidesDaProposta(d);
    assert.ok(S.length >= 14, `${S.length} slides`);
    const html = apresentacaoEmHtml(d);
    assert.match(html, /BRAZIL<\/b><span>wealth/);
    assert.match(html, /CSPX/, 'troca de veículo nomeada pelo cartão');
    assert.ok(!/undefined|NaN/.test(html), 'sem undefined nem NaN no slide');
    const md = apresentacaoEmMarkdown(d);
    assert.match(md, /^# SLIDE 1 — CAPA$/m);
    assert.match(md, /\*\*Seção:\*\* Alinhamento e ressalvas/);
    // o cliente não lê código: nada de AID, gatilho, marca entre colchetes, tier ou "mesa"
    const { RE_CODIGO } = await import('../app/js/bwp-linguagem.js');
    const texto = html.replace(/<[^>]+>/g, ' ');
    for (const alvo of [texto, md]) {
      assert.ok(!RE_CODIGO.test(alvo), `código interno: ${alvo.match(RE_CODIGO)?.[0]}`);
      assert.ok(!/\[(A CONFIRMAR|PRELIMINAR)\]|\bTier\b|escalar à mesa|gatilho|Agente \d|Dor prim/i.test(alvo), `termo de mesa: ${alvo.match(/\[(A CONFIRMAR|PRELIMINAR)\]|\bTier\b|escalar à mesa|gatilho|Agente \d|Dor prim/i)?.[0]}`);
    }
    assert.match(texto, /Emissor fora do filtro de solvência da casa/, 'achado pelo nome');
    assert.match(texto, /0,50% ao ano/, 'proposta comercial');
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.ANTHROPIC_API_KEY;
  }
});

// ------------------------------------------------------------------ taxa contratada

test('taxa: lê "% do CDI", "CDI +", "IPCA +" e prefixado; ano do título não vira taxa', async () => {
  const { lerTaxa, taxaEmTexto, equivalenteBruto } = await import('../app/js/taxa.js');
  const casos = { '85,00% CDI': '85% do CDI', 'CDI + 3,00%': 'CDI + 3,00%', 'IPCA + 7,50%': 'IPCA + 7,50%', '13,50% a.a.': '13,50% a.a.', 'CDB PRE 13,5% BMG': '13,50% a.a.', 'LC LEBES FINANCEIRA CDI+3%': 'CDI + 3,00%', 'CDI 105%': '105% do CDI' };
  for (const [t, esperado] of Object.entries(casos)) assert.equal(taxaEmTexto(lerTaxa(t)), esperado, t);
  assert.equal(lerTaxa('TESOURO IPCA+ 2035').taxa, null, 'o ano não é taxa');
  assert.equal(lerTaxa('VGBL EMPRESARIAL PREVIDENCIA'), null, '"PRE" dentro de palavra não é prefixado');
  assert.deepEqual(equivalenteBruto({ subclasse: 'LCI', indexador: 'CDI%', taxa: 95 }), { indexador: 'CDI%', taxa: 111.76, aliquota: 15 });
  assert.equal(equivalenteBruto({ subclasse: 'CDB', indexador: 'CDI%', taxa: 95 }), null, 'tributado não tem equivalente');
  assert.equal(equivalenteBruto({ subclasse: 'LCI', indexador: 'CDI%', taxa: 95 }, { titularidade: 'PJ' }), null, 'PJ não tem isenção');
});

test('taxa na posição: digitada, tirada do nome, e no Excel da XP pela coluna Taxa', async () => {
  const { sanearPosicao, referenciasDaCarta } = await import('../api/_bwp.js');
  assert.deepEqual((({ indexador, taxa }) => ({ indexador, taxa }))(sanearPosicao({ descricao: 'CDB X', classe: 'RF Pós-fixada', valor: 1, taxaTexto: '110% CDI' }, 0)), { indexador: 'CDI%', taxa: 110 });
  assert.deepEqual((({ indexador, taxa }) => ({ indexador, taxa }))(sanearPosicao({ descricao: 'CDB BANCO GENIAL 118% CDI', classe: 'RF Pós-fixada', valor: 1 }, 0)), { indexador: 'CDI%', taxa: 118 }, 'sem taxa digitada, sai do nome');
  assert.equal(sanearPosicao({ descricao: 'PETR4', classe: 'RV Conservadora', valor: 1 }, 0).taxa, undefined, 'ação não tem taxa');
  const { lerExtrato } = await import('../api/_bwp-leitura.js');
  const b64 = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bwp-xp-consolidada-ficticia.xlsx')).toString('base64');
  const r = await lerExtrato({ nome: 'x.xlsx', base64: b64, semChave: true });
  assert.deepEqual(r.posicoes.slice(0, 3).map((x) => [x.indexador, x.taxa]), [['CDI%', 85], ['CDI%', 118], ['IPCA+', 7.5]]);
  const ref = referenciasDaCarta({ juros: { selic: { valor: 13.75 } }, tesouroDireto: { data: '2026-10-30', titulos: [
    { titulo: 'Tesouro IPCA+', vencimento: '2029-05-15', taxaCompra: 7.8 }, { titulo: 'Tesouro IPCA+', vencimento: '2032-08-15', taxaCompra: 7.89 }, { titulo: 'Tesouro IPCA+', vencimento: '2045-05-15', taxaCompra: 7.32 },
    { titulo: 'Tesouro Prefixado', vencimento: '2028-01-01', taxaCompra: 14.32 }, { titulo: 'Tesouro Selic', vencimento: '2027-03-01', taxaCompra: 0.02 }, { titulo: 'Tesouro IPCA+ com Juros Semestrais', vencimento: '2030-08-15', taxaCompra: 7.7 },
  ] } });
  assert.deepEqual(ref['RF Inflação'].map((t) => t.titulo), ['Tesouro IPCA+ 2029', 'Tesouro IPCA+ 2032'], 'vértices de 1 a 7 anos, sem juros semestrais');
  assert.deepEqual(ref['RF Pré'].map((t) => t.taxa), [14.32]);
  assert.equal(ref['RF Pós-fixada'].length, 0, 'Selic 2027 vence em menos de 1 ano');
});

test('patrimônio da fonte: print sem total soma o que foi lido, e o mesmo extrato lido duas vezes não dobra', async () => {
  const { patrimonioDasLeituras } = await import('../api/_bwp.js');
  const p = { bloco0: { premissas: { usdBrl: 5.47 } }, leituras: [
    { custodia: 'XP Investimentos', moeda: 'BRL', totalFonte: 1551956.59, soma: 1551956.59 },
    { custodia: 'XP Investimentos', moeda: 'BRL', totalFonte: 1551956.59, soma: 1551956.59 },
    { custodia: 'Avenue', moeda: 'USD', totalFonte: null, soma: 37285.15 },
  ] };
  patrimonioDasLeituras(p);
  assert.equal(p.bloco0.patrimonioDeclarado, Math.round((1551956.59 + 37285.15 * 5.47) * 100) / 100);
  assert.equal(p.bloco0.patrimonioOrigem, 'fonte');
});

// ------------------------------------------------------------------ assistente

test('assistente: pedido vira alteração conferida; aplicar muda a posição e derruba o selo; carta troca trecho', async () => {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bwi-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const fetchOriginal = globalThis.fetch;
  let pedido = null;
  let resposta = null;
  globalThis.fetch = async (_u, req) => { pedido = JSON.parse(req.body); return sse(resposta); };
  const vazio = { aid: '', campo: '', valor: '', secao: '', de: '', para: '', classe: '', score: '' };
  try {
    const { executarBwCarta } = await import('../api/_bw-carta.js');
    const { gravarRegistro, lerRegistro } = await import('../api/_bw-registros.js');
    const chamar = (method, acao, extra = {}) => executarBwCarta({ method, query: { acao, ...(extra.id ? { id: extra.id } : {}), ...(extra.mes ? { mes: extra.mes } : {}) }, body: extra.corpo || {} });
    const id = (await chamar('POST', 'proposta-criar', { corpo: { exemplo: 'caso-sintetico-01' } })).body.id;
    let r = await chamar('GET', 'proposta', { id });
    await chamar('POST', 'proposta-selar', { id, corpo: { versao: r.body.versao } });
    resposta = { resposta: 'Vou mudar a classe do CDB do C6.', acoes: [{ ...vazio, tipo: 'posicao', aid: 'A02', campo: 'classe', valor: 'RF Pré' }, { ...vazio, tipo: 'posicao', aid: 'A99', campo: 'classe', valor: 'RF Pré' }, { ...vazio, tipo: 'posicao', aid: 'A02', campo: 'valor', valor: '1' }] };
    r = await chamar('POST', 'proposta-assistente', { id, corpo: { pergunta: 'muda a classe do CDB do C6 para RF Pré' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(pedido.messages[0].content[0].text, /MANUAL TÉCNICO[\s\S]*Spread de balcão[\s\S]*A02 \| CDB C6 BANK/, 'o modelo recebe o manual e as posições');
    const [ok, semPosicao, campoTravado] = r.body.acoes;
    assert.ok(!ok.recusa && /CDB C6 BANK.*RF Pós-fixada.*RF Pré/.test(ok.descricao), ok.descricao);
    assert.match(semPosicao.recusa, /não existe/);
    assert.match(campoTravado.recusa, /não se muda/, 'valor do extrato não se edita conversando');
    const p0 = (await lerRegistro(`bw:proposta:${id}`)).payload;
    assert.equal(p0.custos.at(-1).etapa, 'assistente', 'o custo fica registrado');
    r = await chamar('POST', 'proposta-assistente-aplicar', { id, corpo: { versao: r.body.versao, acoes: [ok] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p1 = (await lerRegistro(`bw:proposta:${id}`)).payload;
    assert.equal(p1.posicoes.find((x) => x.aid === 'A02').classe, 'RF Pré');
    assert.equal(p1.selo, null, 'mudou posição, o diagnóstico precisa ser conferido de novo');
    assert.equal((await chamar('POST', 'proposta-assistente-aplicar', { id, corpo: { versao: r.body.versao, acoes: [semPosicao] } })).status, 400, 'o servidor confere de novo');

    // Carta: troca de trecho exato e mudança de score.
    await gravarRegistro('bw:carta:2026-12', { mes: '2026-12', status: 'rascunho', tese: 'x', grade: { confirmada: true, classes: ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'Multimercados', 'RV Conservadora', 'RV Agressiva', 'RV Exterior', 'Alternativos', 'Previdência'].map((c) => ({ classe: c, score: 50, anterior: 50 })) }, custos: [] }, null);
    await gravarRegistro('bw:carta:2026-12:internacional', { secoes: [{ id: 'internacional', titulo: 'Cenário Internacional', manchete: 'Fed dividido, alta em dezembro no preço.', blocos: [] }], numeros: [] }, null);
    resposta = { resposta: 'Manchete trocada e score ajustado.', acoes: [{ ...vazio, tipo: 'trecho', secao: 'internacional', de: 'Fed dividido', para: 'Fed em pausa' }, { ...vazio, tipo: 'trecho', secao: 'internacional', de: 'texto que não existe', para: 'x' }, { ...vazio, tipo: 'score', classe: 'Multimercados', score: '40' }, { ...vazio, tipo: 'score', classe: 'RF Exterior', score: '85' }] };
    r = await chamar('POST', 'assistente', { mes: '2026-12', corpo: { pergunta: 'encurta a manchete do internacional' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [t1, t2, s1, s2] = r.body.acoes;
    assert.ok(!t1.recusa); assert.match(t2.recusa, /não está na seção/); assert.match(s1.recusa, /0 a 10/); assert.ok(!s2.recusa);
    r = await chamar('POST', 'assistente-aplicar', { mes: '2026-12', corpo: { acoes: [t1, s2] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.refazerRedacao, true);
    assert.equal((await lerRegistro('bw:carta:2026-12:internacional')).payload.secoes[0].manchete, 'Fed em pausa, alta em dezembro no preço.');
    assert.equal((await lerRegistro('bw:carta:2026-12')).payload.grade.classes.find((c) => c.classe === 'RF Exterior').score, 85);
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.ANTHROPIC_API_KEY;
  }
});

test('tabela de tipos: a classe sai do tipo, não da corretora nem do modelo', async () => {
  const { classePelaTabela, conferirLeitura } = await import('../api/_bwp-leitura.js');
  const fiagro = classePelaTabela({ descricao: 'FIAGRO XYZ11', subclasse: 'Fiagro', classe: 'RF Inflação', indexador: 'IPCA+' });
  assert.equal(fiagro.classe, 'Fundos Imobiliários', 'Fiagro com meta IPCA+ é fundo imobiliário, nunca RF Inflação');
  assert.match(fiagro.aviso, /trocada de RF Inflação para Fundos Imobiliários/);
  // Carta de 10 classes (novembro/2026): o FII entra pela sub-classe (Regras da casa §2.1, D5).
  const { CLASSES_10 } = await import('../app/js/bw-classes.js');
  const em10 = (x) => classePelaTabela({ descricao: 'X', classe: 'Alternativos', ...x }, undefined, { classes: CLASSES_10 }).classe;
  assert.equal(em10({ subclasse: 'Fiagro' }), 'Alternativos');
  assert.equal(em10({ subclasse: 'FII', subclasseFii: 'Tijolo' }), 'RV Conservadora');
  assert.equal(em10({ subclasse: 'FII', subclasseFii: 'Papel High Grade' }), 'RV Agressiva');
  assert.equal(em10({ subclasse: 'FII', subclasseFii: 'FoF' }), 'RV Agressiva');
  assert.equal(em10({ subclasse: 'FII', subclasseFii: '[A CONFIRMAR]' }), 'Alternativos', 'sem sub-classe, onde o FII estava (pendência levada à diretoria)');
  assert.equal(classePelaTabela({ descricao: 'CDB X', subclasse: 'CDB', classe: 'RF Pré', indexador: 'CDI%' }).classe, 'RF Pós-fixada', 'CDB em % do CDI é Pós, pelo indexador');
  assert.equal(classePelaTabela({ descricao: 'Bond', subclasse: 'Deb', classe: 'RF Pós-fixada', indexador: 'Pré', domicilio: 'US' }).classe, 'RF Exterior');
  const fia = classePelaTabela({ descricao: 'FIA', subclasse: 'Fundo de ações', classe: 'RF Inflação' });
  assert.equal(fia.classe, 'RV Conservadora'); assert.ok(fia.confirmar);
  const lido = conferirLeitura({ posicoes: [{ descricao: 'FIAGRO XYZ11', subclasse: 'Fiagro', classe: 'RF Inflação', valor: 1000, flags: [] }, { descricao: 'KNCR11', subclasse: 'FII', classe: 'Alternativos', valor: 500, flags: [] }, { descricao: 'CDB', subclasse: 'CDB', classe: 'RF Pós-fixada', indexador: 'CDI%', subclasseFii: 'Tijolo', valor: 100, flags: [] }] }, null);
  assert.equal(lido.posicoes[0].classe, 'Fundos Imobiliários');
  assert.deepEqual(lido.posicoes.map((x) => x.subclasseFii), ['Fiagro', '[A CONFIRMAR]', undefined], 'Fiagro é a própria sub-classe; FII sem fonte fica a confirmar; quem não é FII não tem');
  assert.ok(lido.avisos.some((a) => /pela tabela de tipos/.test(a)));
});

test('LF e LIG não contam para o FGC, CDB sim; regras gravadas mudam a próxima análise', async () => {
  const { analisarCarteira } = await import('../api/_bwp-analise.js');
  const { regrasPadrao, conferirRegras } = await import('../api/_bw-regras.js');
  const base = { bloco0: { cliente: 'x', titularidade: 'PF', perfil: 'Moderado', dataAnalise: '2026-11-05', necessidadeCaixa: { tipo: 'nenhuma' }, custodias: [] },
    posicoes: [
      { aid: 'A01', descricao: 'LF Itaú', classe: 'RF Pós-fixada', subclasse: 'LF', emissor: 'Itaú', emissorTipo: 'banco', valor: 900000, liquidez: 'no_venc', vencimento: '2028-01', flags: [] },
      { aid: 'A02', descricao: 'CDB Itaú', classe: 'RF Pós-fixada', subclasse: 'CDB', emissor: 'Itaú', emissorTipo: 'banco', valor: 400000, liquidez: 'no_venc', vencimento: '2028-01', flags: [] },
    ] };
  const a = analisarCarteira(base);
  assert.equal(a.tributacao.fgc[0].total, 400000, 'só o CDB soma na exposição coberta pelo FGC');
  const r = regrasPadrao();
  r.garantias.fgcPorInstituicao = 500000;
  r.mandato.reservaMinima.Moderado = 20;
  const b = analisarCarteira(base, { regras: r });
  assert.equal(b.liquidez.reservaMinPct, 20, 'regra editada vale na análise');
  assert.equal(b.tributacao.fgc[0].excedente, 0);
  assert.equal(analisarCarteira(base).liquidez.reservaMinPct, 10, 'e não vaza para a análise seguinte');
  const erradas = regrasPadrao();
  erradas.politicaSaa.bandas['RF Pré'][0] = [20, 10, 5];
  assert.ok(conferirRegras(erradas).problemas.some((x) => /fora de ordem/.test(x)));
  assert.deepEqual(conferirRegras(regrasPadrao()).problemas, [], 'o padrão passa na conferência');
});

test('spread de renda fixa contra a referência de mesmo prazo, e rebate estimado pela premissa da casa', async () => {
  const { analisarCarteira } = await import('../api/_bwp-analise.js');
  const { regrasPadrao } = await import('../api/_bw-regras.js');
  const curva = { data: '2026-10-30', vertices: [{ anos: 1, pre: 14.29, ipca: 6.5 }, { anos: 2, pre: 14.83, ipca: 7.67 }, { anos: 5, pre: 14.6, ipca: 7.8 }] };
  const base = { bloco0: { cliente: 'x', titularidade: 'PF', perfil: 'Moderado', dataAnalise: '2026-11-05', necessidadeCaixa: { tipo: 'nenhuma' }, custodias: [] },
    posicoes: [
      { aid: 'A01', descricao: 'CDB 105% CDI', classe: 'RF Pós-fixada', subclasse: 'CDB', emissor: 'Itaú', emissorTipo: 'banco', valor: 100000, indexador: 'CDI%', taxa: 105, vencimento: '2028-11', liquidez: 'no_venc', flags: [] },
      { aid: 'A02', descricao: 'LCA 90% CDI', classe: 'RF Pós-fixada', subclasse: 'LCA', emissor: 'Itaú', emissorTipo: 'banco', valor: 100000, indexador: 'CDI%', taxa: 90, vencimento: '2028-11', liquidez: 'no_venc', flags: [] },
      { aid: 'A03', descricao: 'CRA IPCA+8', classe: 'RF Inflação', subclasse: 'CRA', emissor: 'X', emissorTipo: 'securitizadora', valor: 100000, indexador: 'IPCA+', taxa: 8, vencimento: '2028-11', liquidez: 'no_venc', flags: [] },
      { aid: 'A04', descricao: 'FIM', classe: 'Multimercados', subclasse: 'Fundo multimercado', valor: 100000, taxaAdm: 2, liquidez: 'D+30', vencimento: 'n_a', flags: [] },
    ] };
  const a = analisarCarteira(base, { curva });
  const s = Object.fromEntries(a.rendaFixa.map((x) => [x.aid, x]));
  assert.equal(s.A01.spread, 5, '105% do CDI = 5 pp acima do CDI');
  assert.equal(s.A02.equivalenteBruto, 105.88, 'isento comparado pelo bruto');
  assert.equal(s.A02.spread, 5.88);
  assert.ok(Math.abs(s.A03.referencia - 7.67) < 0.05, 'IPCA+ contra a curva real no prazo de 2 anos');
  assert.ok(Math.abs(s.A03.spread - 0.33) < 0.05);
  assert.equal(a.custos.comissaoEmbutida, 0, 'sem premissa da casa, não estima rebate');
  const r = regrasPadrao(); r.custos.rebateSobreTaxaAdm['Fundo multimercado'] = 0.5;
  assert.equal(analisarCarteira(base, { curva, regras: r }).custos.comissaoEmbutida, 1000, '2% de taxa × 50% de rebate × R$ 100 mil');
});

test('Etapa 0 (D13, 17/11/2026): com os cartões vencidos, nada fica sem compra e a tela recebe os alertas', async () => {
  const { CARTOES } = await import('../api/_bwp-cartoes.js');
  // O macro vigente passa a ser a Carta publicada: aqui, vigente; os outros quatro venceram em 30/09.
  const cartoes = { ...CARTOES, 'macro-vigente': { ...CARTOES['macro-vigente'], vigenciaAte: '2026-12-31' } };
  const d = copia();
  d.bloco0.dataAnalise = '2026-11-17';
  const r = analisarCarteira(d, { cartoes });
  assert.deepEqual(r.semCompra, []);
  assert.ok(!r.gatilhos.some((g) => g.id === 'T-EST-05'), 'cartão vencido não é gatilho');
  assert.deepEqual(r.alertas.map((x) => [x.cartao, x.nivel]).sort(), [['acoes-conservadoras', 'alto'], ['emissores-bancarios', 'alto'], ['fiis-recomendados', 'alto'], ['offshore', 'alto']]);
  assert.match(r.alertas.find((x) => x.cartao === 'offshore').texto, /vencido há 48 dias; a proposta usa esta versão .*Pedir republicação à The Link Research/);
  assert.ok(!r.dor.secundarias.flatMap((s) => s.ids).includes('T-EST-05') && r.dor.primaria.id !== 'T-EST-05', 'fora da Dor Primária');
});
