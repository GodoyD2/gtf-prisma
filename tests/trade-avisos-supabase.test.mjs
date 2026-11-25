// O caminho do Supabase dos avisos das Trade Ideas, com um banco de mentira: nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';

delete process.env.PRISMA_TRADE_AVISOS_ARQUIVO;
process.env.SUPABASE_URL = 'https://banco.exemplo';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-de-teste';
const { processarAvisos, LINHA } = await import('../api/_trade-avisos.js');

const WEBHOOK = 'https://hooks.slack.com/services/a/b/c';
const compra = { id: 'ti-a', data: '2026-11-24', pernas: [{ ticker: 'AAAA3', lado: 'compra', entrada: 10, alvo1: 11, stop: 9 }] };

/** Uma linha só, com as regras do PostgREST que o módulo usa: POST sem merge dá 409, PATCH condicionado devolve [] sem casar. */
function banco() {
  const b = { linha: null, slack: [], pedidos: [], antesDoProximo: null };
  b.fetch = async (url, op = {}) => {
    const metodo = op.method || 'GET';
    if (url === WEBHOOK) { b.slack.push(JSON.parse(op.body).text); return { ok: true, status: 200 }; }
    assert.ok(url.startsWith('https://banco.exemplo/rest/v1/sx_base'), url);
    assert.equal(op.headers.apikey, 'chave-de-teste');
    b.pedidos.push(metodo);
    const resposta = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });
    if (metodo === 'GET') {
      const r = resposta(200, b.linha ? [{ payload: b.linha.payload, atualizado_em: b.linha.atualizado_em }] : []);
      if (b.antesDoProximo) { b.antesDoProximo(); b.antesDoProximo = null; }
      return r;
    }
    const corpo = JSON.parse(op.body);
    assert.equal(corpo.id, LINHA);
    if (metodo === 'POST') {
      if (b.linha) return resposta(409, {});
      b.linha = corpo;
      return resposta(201, [corpo]);
    }
    const carimbo = decodeURIComponent(url.match(/atualizado_em=eq\.([^&]+)/)[1]);
    if (!b.linha || b.linha.atualizado_em !== carimbo) return resposta(200, []);
    b.linha = corpo;
    return resposta(200, [corpo]);
  };
  return b;
}
const base = (b) => ({ fetchFn: b.fetch, webhook: WEBHOOK, hoje: '2026-11-24', series: { AAAA3: { d: ['2026-11-24'], c: [10] } } });

test('primeira gravação cria a linha; a seguinte grava condicionada e envia', async () => {
  const b = banco();
  const r0 = await processarAvisos({ ...base(b), ideias: [], agora: '2026-11-24T12:00:00Z' });
  assert.equal(r0.semeando, true);
  assert.deepEqual(b.pedidos, ['GET', 'POST']);
  const r1 = await processarAvisos({ ...base(b), ideias: [compra], agora: '2026-11-24T13:00:00Z' });
  assert.equal(r1.enviados, 1);
  assert.equal(b.slack.length, 1);
  assert.equal(b.linha.payload.avisos[0].envio, 'enviado');
  assert.equal(b.linha.payload.slack, 'ligado');
});

test('outra ponta criou a linha no meio: 409, relê e segue sem perder nem repetir', async () => {
  const b = banco();
  b.antesDoProximo = () => { b.linha = { id: LINHA, payload: { versao: 1, semeadoEm: '2026-11-01T00:00:00Z', fotos: {}, avisos: [] }, atualizado_em: '2026-11-24T12:59:00.000Z' }; };
  const r = await processarAvisos({ ...base(b), ideias: [compra], agora: '2026-11-24T13:00:00Z' });
  assert.deepEqual(b.pedidos.slice(0, 4), ['GET', 'POST', 'GET', 'PATCH']);
  assert.deepEqual(r.avisos.map((a) => a.tipo), ['entrada']);
  assert.equal(b.slack.length, 1);
});

test('outra ponta gravou entre a leitura e a gravação: o PATCH não casa, relê e não avisa em dobro', async () => {
  const b = banco();
  await processarAvisos({ ...base(b), ideias: [], agora: '2026-11-24T12:00:00Z' });
  // A gravação da tela avisa a entrada enquanto a rodada do Mac está no meio da conferência.
  const original = b.fetch;
  let interpor = true;
  b.fetch = async (url, op = {}) => {
    const r = await original(url, op);
    if (interpor && (op.method || 'GET') === 'GET') { interpor = false; await processarAvisos({ fetchFn: original, webhook: WEBHOOK, hoje: '2026-11-24', series: {}, ideias: [compra], comMercado: false, decide: false, agora: '2026-11-24T13:00:00Z' }); }
    return r;
  };
  const r = await processarAvisos({ ...base(b), ideias: [compra], agora: '2026-11-24T13:00:05Z' });
  assert.equal(r.avisos.length, 0);
  assert.equal(b.slack.length, 1);
  assert.deepEqual(b.linha.payload.avisos.map((a) => [a.tipo, a.envio]), [['entrada', 'enviado']]);
});
