// Avisos das Trade Ideas (api/_trade-avisos.js). Dados fictícios; o registro vai para um arquivo temporário e
// o Slack é uma função de mentira: nenhum teste toca no Supabase nem envia mensagem.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARQ = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trade-avisos-')), 'avisos.json');
process.env.PRISMA_TRADE_AVISOS_ARQUIVO = ARQ;
delete process.env.SLACK_TRADE_IDEAS_WEBHOOK;
const { avisosDaRodada, despachar, webhookDoSlack, processarAvisos, HORAS_DE_VALIDADE } = await import('../api/_trade-avisos.js');

const DIAS = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-23', '2026-11-24'];
const serie = (precos) => ({ d: DIAS.slice(0, precos.length), c: precos });
const compra = (extra = {}) => ({ id: 'ti-a', data: '2026-11-17', analista: 'Analista de Teste, CNPI', perfil: 'Agressivo', pernas: [{ ticker: 'AAAA3', lado: 'compra', entrada: 10, alvo1: 11, alvo2: 12, stop: 9 }], ...extra });
const SEMEADO = { semeadoEm: '2026-11-01T00:00:00Z', fotos: {}, avisos: [] };
const rodar = (ideias, estado, series, extra = {}) => avisosDaRodada({ ideias, estado, series, hoje: '2026-11-24', agora: '2026-11-24T21:40:00Z', ...extra });
const seguir = (estado, r) => ({ ...estado, fotos: r.fotos, avisos: [...(estado.avisos || []), ...r.avisos] });

test('a primeira conferência só fotografa', () => {
  const r = rodar([compra()], null, { AAAA3: serie([10, 10, 8]) });
  assert.equal(r.semeando, true);
  assert.equal(r.avisos.length, 0);
  assert.equal(r.fotos['ti-a'].entrada, 'anterior');
  assert.equal(r.fotos['ti-a'].situ.estado, 'stop');
  // E o que já estava encerrado não vira aviso na conferência seguinte.
  const r2 = rodar([compra()], { semeadoEm: 'x', fotos: r.fotos }, { AAAA3: serie([10, 10, 8, 8]) });
  assert.equal(r2.avisos.length, 0);
});

test('operação nova avisa a entrada, com os níveis', () => {
  const r = rodar([compra({ data: '2026-11-24' })], SEMEADO, { AAAA3: serie([10, 10, 10, 10, 10, 10.1]) });
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['entrada']);
  const t = r.avisos[0].texto;
  assert.match(t, /Nova operação\* · Compra de AAAA3/);
  assert.match(t, /Entrada R\$ 10,00/);
  assert.match(t, /Alvo 1 R\$ 11,00 \(\+10,0%\)/);
  assert.match(t, /Stop R\$ 9,00 \(-10,0%\)/);
  assert.doesNotMatch(t, /The Link/i);
});

test('rascunho, data adiante e lançamento retroativo não avisam entrada', () => {
  const rascunho = compra({ id: 'r', pernas: [{ ticker: '', lado: 'compra', entrada: null }] });
  const semStop = compra({ id: 's', data: '2026-11-24', pernas: [{ ticker: 'AAAA3', lado: 'compra', entrada: 10, alvo1: 11 }] });
  const adiante = compra({ id: 'f', data: '2026-11-25' });
  const velha = compra({ id: 'v', data: '2026-11-02' });
  const fechada = compra({ id: 'x', data: '2026-11-23', pernas: [{ ticker: 'AAAA3', lado: 'compra', entrada: 10, alvo1: 11, stop: 9, fechamento: { dt: '2026-11-24', motivo: 'manual', retorno: 0.02 } }] });
  const r = rodar([rascunho, semStop, adiante, velha, fechada], SEMEADO, { AAAA3: serie([10, 10, 10]) });
  assert.equal(r.avisos.length, 0);
  assert.equal(r.fotos.v.entrada, 'retroativa');
  assert.equal(r.fotos.r.entrada, null);
  // No dia marcado, a que estava adiante avisa.
  const r2 = rodar([rascunho, semStop, adiante, velha, fechada], seguir(SEMEADO, r), { AAAA3: serie([10, 10, 10]) }, { hoje: '2026-11-25' });
  assert.deepEqual(r2.avisos.map((a) => a.tipo), ['entrada']);
});

test('stop pelo fechamento encerra e leva o relatório; o stop ganha do alvo', () => {
  let estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  assert.deepEqual(estado.avisos.map((a) => a.tipo), ['entrada']);
  const quieto = rodar([compra()], estado, { AAAA3: serie([10, 10, 10.5]) });
  assert.equal(quieto.avisos.length, 0);
  estado = seguir(estado, quieto);
  const r = rodar([compra()], estado, { AAAA3: serie([10, 10, 10.5, 8.8]) });
  assert.deepEqual(r.avisos.map((a) => [a.tipo, a.estado]), [['encerrada', 'stop']]);
  const t = r.avisos[0].texto;
  assert.match(t, /Stop acionado\* · Compra de AAAA3/);
  assert.match(t, /Relatório da operação/);
  assert.match(t, /Resultado: \*-12,0%\* em 2 pregões/);
  assert.match(t, /Saída estimada pelo fechamento/);
  assert.equal(r.avisos[0].valor, -0.12);
  // Depois de encerrada, nada mais sai.
  assert.equal(rodar([compra()], seguir(estado, r), { AAAA3: serie([10, 10, 10.5, 8.8, 12.5]) }).avisos.length, 0);
});

test('alvo 1 e alvo 2 seguem a regra da tela: o primeiro nível tocado encerra', () => {
  const base = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  const a1 = rodar([compra()], base, { AAAA3: serie([10, 10, 11.2]) });
  assert.deepEqual(a1.avisos.map((a) => [a.tipo, a.estado]), [['encerrada', 'alvo1']]);
  assert.match(a1.avisos[0].texto, /Alvo 1 atingido/);
  const a2 = rodar([compra()], base, { AAAA3: serie([10, 10, 12.3]) });
  assert.deepEqual(a2.avisos.map((a) => [a.tipo, a.estado]), [['encerrada', 'alvo2']]);
});

test('entrou e stopou na mesma conferência: os dois avisos, na ordem', () => {
  const r = rodar([compra({ data: '2026-11-23' })], SEMEADO, { AAAA3: serie([10, 10, 10, 10, 10, 8.5]) });
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['entrada', 'encerrada']);
});

test('long e short: a ponta que sai avisa, e o relatório vem quando a última sai', () => {
  const ls = { id: 'ls', data: '2026-11-17', pernas: [
    { ticker: 'AAAA3', lado: 'compra', entrada: 10, alvo1: 11, stop: 9 },
    { ticker: 'BBBB4', lado: 'venda', entrada: 20, alvo1: 18, stop: 22 },
  ] };
  let estado = seguir(SEMEADO, rodar([ls], SEMEADO, { AAAA3: serie([10, 10]), BBBB4: serie([20, 20]) }));
  const r1 = rodar([ls], estado, { AAAA3: serie([10, 10, 8.9]), BBBB4: serie([20, 20, 19.5]) });
  assert.deepEqual(r1.avisos.map((a) => [a.tipo, a.estado]), [['perna', 'stop']]);
  assert.match(r1.avisos[0].texto, /Long AAAA3 · Short BBBB4/);
  estado = seguir(estado, r1);
  const r2 = rodar([ls], estado, { AAAA3: serie([10, 10, 8.9, 8.5]), BBBB4: serie([20, 20, 19.5, 17.9]) });
  assert.deepEqual(r2.avisos.map((a) => a.tipo), ['encerrada']);
  // A comprada parou em 8,90 (-11%), a vendida em 17,90 (+10,5%): o conjunto é a soma das pontas onde pararam.
  assert.match(r2.avisos[0].texto, /Resultado do conjunto: \*-0,5%\*/);
});

test('encerramento pela mesa sai da gravação da tela, sem olhar preço', () => {
  const estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10, 10.2]) }));
  const fechada = compra({ pernas: [{ ...compra().pernas[0], fechamento: { dt: '2026-11-24', motivo: 'manual', preco: 10.4, retorno: 0.04 } }] });
  const r = rodar([fechada], estado, { AAAA3: serie([10, 10, 10.2]) }, { comMercado: false });
  assert.deepEqual(r.avisos.map((a) => [a.tipo, a.estado]), [['encerrada', 'manual']]);
  assert.match(r.avisos[0].texto, /Encerrada pela mesa/);
  assert.match(r.avisos[0].texto, /registro da mesa/);
  assert.doesNotMatch(r.avisos[0].texto, /estimada/);
});

test('a gravação da tela não decide stop nem alvo', () => {
  const estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  const r = rodar([compra()], estado, { AAAA3: serie([10, 10, 8]) }, { comMercado: false });
  assert.equal(r.avisos.length, 0);
  assert.equal(r.fotos['ti-a'].situ.aberta, true);
});

test('saída estimada que a mesa registra no nível vira ajuste; reabrir avisa', () => {
  let estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  estado = seguir(estado, rodar([compra()], estado, { AAAA3: serie([10, 10, 8.7]) }));
  const noNivel = compra({ pernas: [{ ...compra().pernas[0], fechamento: { dt: '2026-11-18', motivo: 'stop', preco: 9, retorno: -0.1 } }] });
  const aj = rodar([noNivel], estado, { AAAA3: serie([10, 10, 8.7]) }, { comMercado: false });
  assert.deepEqual(aj.avisos.map((a) => a.tipo), ['ajuste']);
  assert.match(aj.avisos[0].texto, /Antes: Stop acionado, -13,0%/);
  assert.match(aj.avisos[0].texto, /Resultado: \*-10,0%\*/);
  estado = seguir(estado, aj);
  const reaberta = compra({ pernas: [{ ...compra().pernas[0], manterAberta: true }] });
  const re = rodar([reaberta], estado, { AAAA3: serie([10, 10, 8.7]) }, { comMercado: false });
  assert.deepEqual(re.avisos.map((a) => a.tipo), ['reaberta']);
  assert.match(re.avisos[0].texto, /suspenso/);
});

test('stop mexido numa operação aberta avisa os níveis', () => {
  const estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  const mexida = compra({ pernas: [{ ...compra().pernas[0], stop: 9.5 }] });
  const r = rodar([mexida], estado, { AAAA3: serie([10, 10, 10.3]) });
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['niveis']);
  assert.match(r.avisos[0].texto, /AAAA3 · Stop: de R\$ 9,00 para R\$ 9,50/);
});

test('último negócio do dia: aviso preliminar, a noite confirma calada ou corrige', () => {
  let estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10, 10, 10, 10]) }));
  const tarde = rodar([compra()], estado, { AAAA3: serie([10, 10, 10, 10, 10, 8.95]) }, { preliminarEm: '2026-11-24' });
  assert.deepEqual(tarde.avisos.map((a) => [a.tipo, a.preliminar]), [['encerrada', true]]);
  assert.match(tarde.avisos[0].texto, /último negócio de hoje/);
  estado = seguir(estado, tarde);
  // Rodada com a série mais curta (sem a cotação do dia) não desfaz o aviso.
  assert.equal(rodar([compra()], estado, { AAAA3: serie([10, 10, 10, 10, 10]) }).avisos.length, 0);
  // Fechamento oficial com centavos de diferença: nada.
  assert.equal(rodar([compra()], estado, { AAAA3: serie([10, 10, 10, 10, 10, 8.97]) }).avisos.length, 0);
  // Fechamento oficial acima do stop: correção.
  const noite = rodar([compra()], estado, { AAAA3: serie([10, 10, 10, 10, 10, 9.05]) });
  assert.deepEqual(noite.avisos.map((a) => a.tipo), ['correcao']);
  assert.match(noite.avisos[0].texto, /não confirmou/);
});

test('operação excluída avisa; muitas de uma vez viram um aviso só', () => {
  const estado = seguir(SEMEADO, rodar([compra()], SEMEADO, { AAAA3: serie([10, 10]) }));
  const r = rodar([], estado, {});
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['removida']);
  const muitas = [1, 2, 3, 4, 5].map((k) => compra({ id: `m${k}` }));
  const cheio = seguir(SEMEADO, rodar(muitas, SEMEADO, { AAAA3: serie([10, 10]) }));
  const vazio = rodar([], cheio, {});
  assert.equal(vazio.avisos.length, 1);
  assert.match(vazio.avisos[0].texto, /5 operações removidas/);
});

test('webhook: só endereço do Slack vale', () => {
  assert.equal(webhookDoSlack({}), null);
  assert.equal(webhookDoSlack({ SLACK_TRADE_IDEAS_WEBHOOK: 'https://exemplo.com/x' }), null);
  assert.equal(webhookDoSlack({ SLACK_TRADE_IDEAS_WEBHOOK: ' https://hooks.slack.com/services/T0/B0/abc ' }), 'https://hooks.slack.com/services/T0/B0/abc');
});

test('envio: desligado não sai depois, falha tenta de novo, velho expira', async () => {
  const aviso = (extra = {}) => ({ id: 'x', em: '2026-11-24T21:00:00Z', texto: 'oi', envio: 'pendente', tentativas: 0, ...extra });
  const agora = '2026-11-24T21:05:00Z';
  const chamadas = [];
  const ok = async (url, op) => { chamadas.push(JSON.parse(op.body).text); return { ok: true }; };

  const desligado = [aviso()];
  assert.equal(await despachar(desligado, { webhook: null, agora }), 0);
  assert.equal(desligado[0].envio, 'desligado');
  assert.equal(await despachar(desligado, { webhook: 'https://hooks.slack.com/services/a/b/c', fetchFn: ok, agora }), 0);
  assert.equal(chamadas.length, 0);

  // A gravação da tela, sem webhook, deixa pendente para a rodada do Mac decidir.
  const daTela = [aviso()];
  await despachar(daTela, { webhook: null, agora, decide: false });
  assert.equal(daTela[0].envio, 'pendente');
  assert.equal(await despachar(daTela, { webhook: 'https://hooks.slack.com/services/a/b/c', fetchFn: ok, agora }), 1);
  assert.equal(daTela[0].envio, 'enviado');
  assert.deepEqual(chamadas, ['oi']);

  const falha = [aviso()];
  await despachar(falha, { webhook: 'https://hooks.slack.com/services/a/b/c', fetchFn: async () => ({ ok: false, status: 500 }), agora });
  assert.equal(falha[0].envio, 'falhou');
  assert.equal(falha[0].tentativas, 1);

  const velho = [aviso({ em: new Date(Date.parse(agora) - (HORAS_DE_VALIDADE + 1) * 3600000).toISOString() })];
  await despachar(velho, { webhook: 'https://hooks.slack.com/services/a/b/c', fetchFn: ok, agora });
  assert.equal(velho[0].envio, 'expirado');
  assert.equal(chamadas.length, 1);
});

test('conferência inteira: registra, envia uma vez e não repete', async () => {
  fs.rmSync(ARQ, { force: true });
  const enviados = [];
  const slack = async (url, op) => { enviados.push(JSON.parse(op.body).text); return { ok: true }; };
  const base = { fetchFn: slack, webhook: 'https://hooks.slack.com/services/a/b/c', hoje: '2026-11-24' };
  const s1 = { AAAA3: serie([10, 10]) };
  const r0 = await processarAvisos({ ...base, ideias: [], series: {}, agora: '2026-11-24T12:00:00Z' });
  assert.equal(r0.semeando, true);
  const r1 = await processarAvisos({ ...base, ideias: [compra()], series: s1, agora: '2026-11-24T13:00:00Z' });
  assert.equal(r1.enviados, 1);
  const r2 = await processarAvisos({ ...base, ideias: [compra()], series: s1, agora: '2026-11-24T13:30:00Z' });
  assert.equal(r2.avisos.length, 0);
  const r3 = await processarAvisos({ ...base, ideias: [compra()], series: { AAAA3: serie([10, 10, 8]) }, agora: '2026-11-24T21:40:00Z' });
  assert.equal(r3.enviados, 1);
  assert.equal(enviados.length, 2);
  assert.match(enviados[1], /Stop acionado/);
  const guardado = JSON.parse(fs.readFileSync(ARQ, 'utf8')).payload;
  assert.deepEqual(guardado.avisos.map((a) => [a.tipo, a.envio]), [['entrada', 'enviado'], ['encerrada', 'enviado']]);

  // Sem webhook: registra como desligado, e ligar depois não envia o que passou.
  const r4 = await processarAvisos({ ...base, webhook: null, ideias: [], series: {}, agora: '2026-11-24T22:00:00Z' });
  assert.equal(r4.avisos.length, 1);
  await processarAvisos({ ...base, ideias: [], series: {}, agora: '2026-11-24T22:10:00Z' });
  assert.equal(enviados.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(ARQ, 'utf8')).payload.avisos.at(-1).envio, 'desligado');

  // Conferência sem gravar não muda o arquivo.
  const antes = fs.readFileSync(ARQ, 'utf8');
  await processarAvisos({ ...base, gravar: false, ideias: [compra({ id: 'nova', data: '2026-11-24' })], series: s1, agora: '2026-11-24T22:20:00Z' });
  assert.equal(fs.readFileSync(ARQ, 'utf8'), antes);
});

test('operação criada à noite nasce com a data de amanhã em UTC e avisa na hora', () => {
  const r = avisosDaRodada({ ideias: [compra({ data: '2026-11-25' })], estado: SEMEADO, series: {}, comMercado: false, hoje: '2026-11-24', agora: '2026-11-25T01:30:00Z' });
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['entrada']);
});
