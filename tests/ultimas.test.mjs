// Webhook das últimas notícias (api/_ultimas.mjs): payloads fictícios por HTTP de verdade, com o banco em memória.
// Rodar: node --test tests/ultimas.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';

for (const k of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'NOTICIAS_DB_TOKEN', 'VERCEL']) delete process.env[k];
const SEGREDO = randomBytes(32).toString('hex'); // fictício, só deste teste
process.env.NOTICIAS_WEBHOOK_SECRET = SEGREDO;
const { default: handler, _memoria, data, semMarca } = await import('../api/_ultimas.mjs');

let servidor, base;
before(async () => {
  servidor = http.createServer(handler);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}/api/ultimas`;
});
after(() => servidor.close());
beforeEach(() => _memoria.clear());

const enviar = (corpo, { tipo = 'application/json', cab = {}, q = '' } = {}) =>
  fetch(base + q, { method: 'POST', headers: { 'content-type': tipo, ...cab }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
const comToken = { authorization: `Bearer ${SEGREDO}` };
const lista = async () => (await (await fetch(`${base}?acao=lista`)).json()).noticias;

test('JSON simples com Bearer', async () => {
  const r = await enviar({ title: 'Petrobras anuncia dividendos', summary: 'R$ 1,20 por ação', url: 'https://exemplo.com/a', source: 'Agência X', published_at: '2026-12-02T13:05:00Z', tickers: ['petr4', 'PETR3'] }, { cab: comToken });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, recebidas: 1, novas: 1 });
  const [n] = await lista();
  assert.equal(n.titulo, 'Petrobras anuncia dividendos');
  assert.equal(n.texto, 'R$ 1,20 por ação');
  assert.equal(n.link, 'https://exemplo.com/a');
  assert.equal(n.fonte, 'Agência X');
  assert.equal(n.publicado_em, '2026-12-02T13:05:00.000Z');
  assert.deepEqual(n.tickers, ['PETR4', 'PETR3']);
  assert.equal(n.bruto, undefined, 'a lista não devolve o bruto');
  const guardada = [..._memoria.values()][0];
  assert.equal(guardada.bruto.corpo.title, 'Petrobras anuncia dividendos');
  assert.equal(guardada.bruto.cabecalhos.authorization, undefined, 'cabeçalho de autenticação não é guardado');
});

test('lista de objetos, com chaves em português e ?token', async () => {
  const r = await enviar([{ titulo: 'Vale sobe', texto: 'Minério em alta', link: 'https://x.com/1', fonte: 'Agência X', data: '02/12/2026 10:30', ticker: 'VALE3' },
    { manchete: 'Itaú bate recorde', resumo: 'Lucro de R$ 11 bi', data: 1764681000 }], { q: `?token=${SEGREDO}` });
  assert.deepEqual(await r.json(), { ok: true, recebidas: 2, novas: 2 });
  const ns = await lista();
  assert.equal(ns.length, 2);
  const vale = ns.find((n) => n.titulo === 'Vale sobe');
  assert.equal(vale.publicado_em, '2026-12-02T13:30:00.000Z', 'DD/MM/AAAA HH:MM em Brasília');
  assert.deepEqual(vale.tickers, ['VALE3']);
});

test('objeto com lista dentro ({noticias: [...]}) herda a fonte', async () => {
  const r = await enviar({ source: 'Agência X', news: [{ headline: 'A' }, { headline: 'B' }] }, { cab: { 'x-webhook-secret': SEGREDO } });
  assert.equal((await r.json()).recebidas, 2);
  assert.ok((await lista()).every((n) => n.fonte === 'Agência X'));
});

test('formato do Slack (form com payload) e do Discord (embeds)', async () => {
  const slack = JSON.stringify({ text: 'Nova notícia', username: 'Agência X', attachments: [{ title: 'Copom mantém Selic', title_link: 'https://x.com/s', text: 'Juros em 15%', ts: 1764681000 }] });
  let r = await enviar(new URLSearchParams({ payload: slack }).toString(), { tipo: 'application/x-www-form-urlencoded', cab: { 'x-webhook-secret': SEGREDO } });
  assert.deepEqual(await r.json(), { ok: true, recebidas: 1, novas: 1 });
  r = await enviar({ content: 'urgente', username: 'Agência X', embeds: [{ title: 'Ibovespa renova máxima', description: '**140 mil** pontos', url: 'https://x.com/d', timestamp: '2026-12-02T15:00:00.000Z', image: { url: 'https://x.com/i.png' } }] }, { cab: comToken });
  assert.deepEqual(await r.json(), { ok: true, recebidas: 1, novas: 1 });
  const ns = await lista();
  const s = ns.find((n) => n.titulo === 'Copom mantém Selic');
  assert.equal(s.link, 'https://x.com/s');
  assert.equal(s.fonte, 'Agência X');
  const d = ns.find((n) => n.titulo === 'Ibovespa renova máxima');
  assert.equal(d.texto, '140 mil pontos');
  assert.equal(d.imagem, 'https://x.com/i.png');
});

test('formulário simples e texto puro', async () => {
  let r = await enviar(new URLSearchParams({ title: 'Form', body: 'corpo do form', url: 'https://x.com/f' }).toString(), { tipo: 'application/x-www-form-urlencoded', cab: comToken });
  assert.equal((await r.json()).novas, 1);
  r = await enviar('Notícia só em texto', { tipo: 'text/plain', cab: comToken });
  assert.equal((await r.json()).novas, 1);
  const ns = await lista();
  assert.ok(ns.some((n) => n.titulo === 'Form' && n.texto === 'corpo do form'));
  assert.ok(ns.some((n) => n.texto === 'Notícia só em texto'));
});

test('assinatura HMAC do corpo cru', async () => {
  const corpo = JSON.stringify({ title: 'Assinada' });
  const sig = createHmac('sha256', SEGREDO).update(corpo).digest('hex');
  let r = await enviar(corpo, { cab: { 'x-hub-signature-256': `sha256=${sig}` } });
  assert.equal(r.status, 200);
  r = await enviar(corpo, { cab: { 'x-signature': createHmac('sha256', SEGREDO).update(corpo).digest('base64') } });
  assert.equal(r.status, 200);
  r = await enviar(corpo + ' ', { cab: { 'x-hub-signature-256': `sha256=${sig}` } });
  assert.equal(r.status, 401, 'corpo diferente do assinado');
});

test('sem token e token errado: 401, nada gravado', async () => {
  let r = await enviar({ title: 'X' });
  assert.equal(r.status, 401);
  r = await enviar({ title: 'X' }, { cab: { authorization: 'Bearer errado' } });
  assert.equal(r.status, 401);
  r = await enviar({ title: 'X' }, { q: '?token=errado' });
  assert.equal(r.status, 401);
  assert.equal(_memoria.size, 0);
});

test('duplicata: mesmo id ou mesmo conteúdo não grava de novo', async () => {
  const n = { id: 'abc-1', title: 'Repetida', text: 'igual' };
  assert.equal((await (await enviar(n, { cab: comToken })).json()).novas, 1);
  assert.equal((await (await enviar({ ...n, text: 'mudou o texto' }, { cab: comToken })).json()).novas, 0, 'mesmo id');
  const semId = { title: 'Sem id', text: 'x' };
  assert.equal((await (await enviar(semId, { cab: comToken })).json()).novas, 1);
  assert.deepEqual(await (await enviar([semId, semId], { cab: comToken })).json(), { ok: true, recebidas: 1, novas: 0 });
  assert.equal(_memoria.size, 2);
});

test('corpo sem nada reconhecível fica guardado, fora da lista', async () => {
  const r = await enviar({ foo: 1 }, { cab: comToken });
  assert.equal((await r.json()).novas, 1);
  assert.equal(_memoria.size, 1);
  assert.equal((await lista()).length, 0);
});

test('link e imagem só http(s)', async () => {
  await enviar({ title: 'Perigosa', url: 'javascript:alert(1)', image: 'data:image/png;base64,AAA' }, { cab: comToken });
  const [n] = await lista();
  assert.equal(n.link, null);
  assert.equal(n.imagem, null);
});

test('GET de teste do bot e corpo acima de 1 MB', async () => {
  assert.equal((await fetch(base)).status, 401);
  const r = await fetch(`${base}?token=${SEGREDO}`);
  assert.deepEqual(await r.json(), { ok: true });
  const grande = await enviar(JSON.stringify({ title: 'x'.repeat(1024 * 1024 + 10) }), { cab: comToken }).catch(() => null);
  assert.ok(!grande || grande.status === 413);
});

test('datas: ISO, epoch em s e ms, DD/MM/AAAA', () => {
  assert.equal(data('2026-12-02T10:00:00-03:00'), '2026-12-02T13:00:00.000Z');
  assert.equal(data('2026-12-02T10:00:00'), '2026-12-02T13:00:00.000Z');
  assert.equal(data(1764681000), '2025-12-02T13:10:00.000Z');
  assert.equal(data(1764681000000), '2025-12-02T13:10:00.000Z');
  assert.equal(data('02/12/2026'), '2026-12-02T03:00:00.000Z');
  assert.equal(data('lixo'), null);
});

test('formato do MEMO: etiqueta no título, lead + corpo, por que importa, sem o message', async () => {
  const memo = {
    headline: '[CÂMBIO] Fluxo cambial de novembro é negativo em US$ 3,7 bi',
    lead: 'O canal financeiro registrou saída de US$ 7,9 bi.',
    body: 'O comercial teve entrada de US$ 4,2 bi.',
    nut_graph: 'Viés negativo para o real no curto prazo.',
    message: '*Fluxo cambial*\nO canal financeiro...\nPor que importa: ...\nFonte: ...',
    category: 'macro', source: 'Broadcast/AE News', source_url: 'https://broadcast.example.com/n/1',
    published_at: '2026-12-02T17:34:01Z', tickers: null, tier: 'paid', is_update: false,
  };
  const r = await enviar(memo, { cab: comToken });
  assert.deepEqual(await r.json(), { ok: true, recebidas: 1, novas: 1 });
  await enviar({ ...memo, headline: '[JUROS] Copom mantém a Selic', category: 'macro', is_update: true, source_url: 'https://broadcast.example.com/n/2' }, { cab: comToken });
  await enviar({ tipo: 'teste', origem: 'MEMO', mensagem: 'Teste de conexão. Ignorar.' }, { cab: comToken });
  const ns = await lista();
  assert.equal(ns.length, 2, 'o teste do MEMO fica guardado, mas fora da lista');
  assert.equal(_memoria.size, 3);
  const n = ns.find((x) => x.link.endsWith('/1'));
  assert.equal(n.titulo, 'Fluxo cambial de novembro é negativo em US$ 3,7 bi');
  assert.equal(n.categoria, 'CÂMBIO');
  assert.equal(n.texto, 'O canal financeiro registrou saída de US$ 7,9 bi.\n\nO comercial teve entrada de US$ 4,2 bi.');
  assert.equal(n.por_que, 'Viés negativo para o real no curto prazo.');
  assert.equal(n.fonte, 'Broadcast/AE News');
  assert.equal(n.publicado_em, '2026-12-02T17:34:01.000Z');
  assert.deepEqual(n.tickers, []);
  assert.equal(n.atualizacao, false);
  const u = ns.find((x) => x.link.endsWith('/2'));
  assert.equal(u.categoria, 'JUROS');
  assert.equal(u.atualizacao, true);
});

test('sem etiqueta no título, a categoria vem do campo category', async () => {
  await enviar({ headline: 'Petrobras sobe', body: 'x', category: 'empresas' }, { cab: comToken });
  const [n] = await lista();
  assert.equal(n.titulo, 'Petrobras sobe');
  assert.equal(n.categoria, 'empresas');
});


test('trava da marca: fonte, categoria e etiqueta do título saem; o resto fica', async () => {
  for (const f of ['Mover', 'TC Mover', 'mover']) assert.equal(semMarca({ fonte: f }).fonte, null, f);
  assert.equal(semMarca({ fonte: 'Broadcast/AE News' }).fonte, 'Broadcast/AE News');
  assert.equal(semMarca({ categoria: 'TC MOVER' }).categoria, null);
  assert.equal(semMarca({ categoria: 'macro' }).categoria, 'macro');
  assert.equal(semMarca({ titulo: '[MOVER] Petrobras sobe' }).titulo, 'Petrobras sobe');
  assert.equal(semMarca({ titulo: '[EMPRESAS] Petrobras sobe' }).titulo, '[EMPRESAS] Petrobras sobe');
  assert.equal(semMarca({ titulo: 'Removerá o teto', texto: 'O TC Mover informou' }).texto, 'O TC Mover informou', 'texto corrido não muda');
  // de ponta a ponta, pelo HTTP: o que entra com a marca sai sem ela na lista pública
  await enviar({ headline: '[MOVER] Petrobras sobe', body: 'x', source: 'TC Mover' }, { cab: comToken });
  await enviar({ title: 'Vale cai', body: 'y', source: 'Broadcast/AE News', category: 'Mover' }, { cab: comToken });
  const ns = await lista();
  const p = ns.find((n) => n.titulo === 'Petrobras sobe');
  assert.equal(p.fonte, null);
  assert.equal(p.categoria, null);
  const v = ns.find((n) => n.titulo === 'Vale cai');
  assert.equal(v.fonte, 'Broadcast/AE News');
  assert.equal(v.categoria, null);
  assert.ok(!/\bmover\b/i.test(JSON.stringify(ns)));
});

test('o registro bruto guarda a forma de autenticação, nunca o valor', async () => {
  const corpo = JSON.stringify({ title: 'Forma' });
  const formas = [
    [{ authorization: `Bearer ${SEGREDO}` }, '', 'bearer'],
    [{ 'x-webhook-secret': SEGREDO }, '', 'x-webhook-secret'],
    [{}, `?token=${SEGREDO}`, 'token'],
    [{ 'x-signature': createHmac('sha256', SEGREDO).update(corpo).digest('hex') }, '', 'hmac'],
  ];
  for (const [cab, q, forma] of formas) {
    _memoria.clear();
    assert.equal((await enviar(corpo, { cab, q })).status, 200, forma);
    const [g] = [..._memoria.values()];
    assert.equal(g.bruto.autenticacao, forma);
    assert.ok(!JSON.stringify(g.bruto).includes(SEGREDO), 'o segredo não fica guardado');
  }
});
