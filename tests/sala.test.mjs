// A sala do dia do Trading Floor: o Apps Script (scripts/sala-zoom.gs) e a rota /api/sala. node --test tests/sala.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Readable } from 'node:stream';

delete process.env.SUPABASE_URL; delete process.env.SUPABASE_PUBLISHABLE_KEY; delete process.env.SALA_DB_TOKEN; delete process.env.VERCEL;
process.env.SALA_WEBHOOK_SECRET = 'segredo-de-teste';
const { default: handler, inscricaoLimpa, _memoria, proxima } = await import('../api/_sala.mjs');

const gs = vm.createContext({});
vm.runInContext(readFileSync(new URL('../scripts/sala-zoom.gs', import.meta.url), 'utf8'), gs);
const lerLembrete = (e) => JSON.parse(JSON.stringify(gs.lerLembrete(e)));

// Como chega o lembrete do Zoom (tokens inventados).
const TK = 'TOKENPESSOAL123abc';
const EMAIL = {
  assunto: 'Lembrete: Trading Floor - Sala ao Vivo começará em 1 hora',
  texto: `Olá Arthur,

Este é um lembrete de que "Trading Floor - Sala ao Vivo" começará em 1 hora.

Data e hora: 3 dez. 2026 08:00 AM São Paulo

Participe pelo PC, Mac, iPad ou Android:
https://us06web.zoom.us/w/85811283813?tk=${TK}.DQcAAAAUZm9v

ID do webinar: 858 1128 3813

Você pode cancelar a inscrição a qualquer momento: https://us06web.zoom.us/webinar/register/WN_AbCdEf12345-xy?tk=${TK}&cancel=1
`,
  html: `<p>Data e hora: 3 dez. 2026 08:00 AM São Paulo</p><a href="https://us06web.zoom.us/w/85811283813?tk=${TK}">Clique aqui para participar</a>`,
  recebido: new Date('2026-12-03T10:00:00Z'),
};

test('o lembrete do Zoom vira só o ID, o início e a inscrição limpa', () => {
  const s = lerLembrete(EMAIL);
  assert.deepEqual(s, { webinar: '85811283813', inicio: '2026-12-03T11:00:00.000Z', inscricao: 'https://us06web.zoom.us/webinar/register/WN_AbCdEf12345-xy' });
  assert.ok(!JSON.stringify(s).includes(TK), 'o token pessoal não pode sair');
});

test('data em inglês e sem data no texto', () => {
  const en = lerLembrete({ ...EMAIL, texto: EMAIL.texto.replace('3 dez. 2026 08:00 AM', 'Dec 4, 2026 08:00 AM'), html: '' });
  assert.equal(en.inicio, '2026-12-04T11:00:00.000Z');
  const sem = lerLembrete({ ...EMAIL, texto: EMAIL.texto.replace(/Data e hora:.*\n/, ''), html: '' });
  assert.equal(sem.inicio, '2026-12-03T11:00:00.000Z');
});

test('e-mail sem link de inscrição ou de outro webinar não vira sala', () => {
  assert.equal(gs.lerLembrete({ ...EMAIL, texto: EMAIL.texto.replace(/https:\/\/us06web.zoom.us\/webinar\/register\/\S+/, ''), html: '' }), null);
  assert.equal(gs.lerLembrete({ assunto: 'Outro webinar', texto: 'https://us06web.zoom.us/webinar/register/WN_AbCdEf12345 ID do webinar: 858 1128 3813', html: '' }), null);
});

test('só o link de inscrição limpo passa', () => {
  assert.equal(inscricaoLimpa('https://us06web.zoom.us/webinar/register/WN_AbCdEf12345?tk=x'), 'https://us06web.zoom.us/webinar/register/WN_AbCdEf12345');
  assert.equal(inscricaoLimpa('https://us06web.zoom.us/w/85811283813?tk=x'), null);
  assert.equal(inscricaoLimpa('https://zoom.us.mal.com/webinar/register/WN_AbCdEf12345'), null);
  assert.equal(inscricaoLimpa('http://us06web.zoom.us/webinar/register/WN_AbCdEf12345'), null);
});

function chamar({ method = 'GET', url = '/api/sala', headers = {}, corpo = '' }) {
  const req = Readable.from(corpo ? [Buffer.from(corpo)] : []);
  Object.assign(req, { method, url, headers });
  return new Promise((ok) => {
    const res = { statusCode: 200, cab: {}, setHeader(k, v) { this.cab[k] = v; }, end(b) { ok({ status: this.statusCode, json: JSON.parse(b), cab: this.cab }); } };
    handler(req, res);
  });
}

test('POST sem o segredo é recusado; com o segredo grava; link com token é recusado', async () => {
  _memoria.clear();
  const sala = JSON.stringify(lerLembrete(EMAIL));
  assert.equal((await chamar({ method: 'POST', corpo: sala })).status, 401);
  assert.equal((await chamar({ method: 'POST', corpo: sala, headers: { authorization: 'Bearer errado' } })).status, 401);
  const r = await chamar({ method: 'POST', corpo: sala, headers: { authorization: 'Bearer segredo-de-teste' } });
  assert.equal(r.status, 200);
  const comTk = JSON.stringify({ webinar: '85811283813', inicio: '2026-12-03T11:00:00Z', inscricao: `https://us06web.zoom.us/w/85811283813?tk=${TK}` });
  assert.equal((await chamar({ method: 'POST', corpo: comTk, headers: { authorization: 'Bearer segredo-de-teste' } })).status, 400);
  assert.ok(![..._memoria.values()].some((l) => JSON.stringify(l).includes(TK)));
});

test('GET ?acao=hoje: sem sessão 401; com sessão a sala, sem o ID nem o token', async () => {
  assert.equal((await chamar({ url: '/api/sala?acao=hoje' })).status, 401);
  const r = await chamar({ url: '/api/sala?acao=hoje', headers: { authorization: 'Bearer sessao-qualquer' } });
  assert.equal(r.status, 200);
  assert.equal(r.cab['cache-control'], 'private, no-store');
  assert.ok(r.json.sala === null || r.json.sala.inscricao.endsWith('WN_AbCdEf12345-xy'));
});

test('o mesmo webinar em dias diferentes vira duas salas', async () => {
  _memoria.clear();
  const ok = { authorization: 'Bearer segredo-de-teste' };
  for (const inicio of ['2026-12-01T11:00:00Z', '2026-12-03T11:00:00Z', '2026-12-02T11:00:00Z'])
    await chamar({ method: 'POST', headers: ok, corpo: JSON.stringify({ webinar: '85811283813', inicio, inscricao: 'https://us06web.zoom.us/webinar/register/WN_AbCdEf12345' }) });
  assert.equal(_memoria.size, 3);
  assert.equal((await proxima(new Date('2026-12-03T10:00:00Z'))).inicio, '2026-12-03T11:00:00.000Z');
});

test('a próxima sala: a de hoje até 4h depois do início, depois a seguinte', async () => {
  _memoria.clear();
  _memoria.set('1', { webinar: '111111111', inicio: '2026-12-03T11:00:00.000Z', inscricao: 'https://us06web.zoom.us/webinar/register/WN_hoje000' });
  _memoria.set('2', { webinar: '222222222', inicio: '2026-12-04T11:00:00.000Z', inscricao: 'https://us06web.zoom.us/webinar/register/WN_amanha0' });
  assert.equal((await proxima(new Date('2026-12-03T10:30:00Z'))).webinar, '111111111');
  assert.equal((await proxima(new Date('2026-12-03T14:59:00Z'))).webinar, '111111111');
  assert.equal((await proxima(new Date('2026-12-03T15:01:00Z'))).webinar, '222222222');
  assert.equal(await proxima(new Date('2026-12-05T12:00:00Z')), null);
});
