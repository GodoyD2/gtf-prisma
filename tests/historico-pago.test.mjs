// Arquivos pagos de historico/ (scripts/_historico-pago.mjs) e a rota que os entrega
// (api/_assinaturas.js, ?acao=arquivo). Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vitrineDoBalanco, vitrineDosDerivados, vitrineDosBancos, moduloDoArquivo, moduloDoIndice, PASTAS_PAGAS, NOME_DE_ARQUIVO, VITRINE_BALANCOS } from '../scripts/_historico-pago.mjs';
import { executarAssinatura } from '../api/_assinaturas.js';

const balanco = () => {
  const anual = Array.from({ length: 16 }, (_, i) => ({ fim: `${2010 + i}-12-31`, receita: 100 + i }));
  const trimestral = Array.from({ length: 63 }, (_, i) => ({ fim: `t${i}`, lucro: i }));
  const d = Array.from({ length: 189 }, (_, i) => `m${i}`);
  return { geradoEm: 'x', prefixo: 'AAAA', financeira: false, anual, trimestral,
    multiplos: { d, pl: d.map((_, i) => i), pvp: d.map((_, i) => i / 10), evEbitda: d.map(() => null), basePl: d.map(() => 'b'), distorcaoPl: d.map(() => null), acoes: [['2011-01-01', 1.2], ['2020-01-01', 1]], estatisticas: { pl: { media: 9 } } } };
};

test('vitrine do balanço: os últimos períodos, e a marca de quanto ficou de fora', () => {
  const j = balanco();
  const v = vitrineDoBalanco(j);
  assert.equal(v.anual.length, VITRINE_BALANCOS.anual);
  assert.equal(v.anual.at(-1).fim, '2025-12-31');
  assert.equal(v.anual[0].fim, '2020-12-31');
  assert.equal(v.trimestral.length, VITRINE_BALANCOS.trimestral);
  assert.equal(v.trimestral.at(-1).fim, 't62');
  for (const k of ['d', 'pl', 'pvp', 'evEbitda', 'basePl', 'distorcaoPl']) assert.equal(v.multiplos[k].length, 60, k);
  assert.equal(v.multiplos.d.at(-1), 'm188');
  // A série de ações é de degraus (não alinhada com os meses): fica; as estatísticas da série inteira saem.
  assert.deepEqual(v.multiplos.acoes, j.multiplos.acoes);
  assert.equal(v.multiplos.estatisticas, undefined);
  assert.deepEqual(v.vitrine, { anual: 16, trimestral: 63, meses: 189, desde: '2010' });
  assert.equal(v.prefixo, 'AAAA');
  // Nada de 2010 a 2019 no que o visitante baixa, e a entrada não muda.
  assert.ok(!JSON.stringify(v).includes('2015-12-31'));
  assert.equal(j.anual.length, 16);
  assert.equal(j.multiplos.estatisticas.pl.media, 9);
});

test('vitrine do balanço: empresa nova e arquivo sem múltiplos', () => {
  const v = vitrineDoBalanco({ prefixo: 'NOVA', anual: [{ fim: '2025-12-31' }], trimestral: [], multiplos: null });
  assert.equal(v.anual.length, 1);
  assert.equal(v.multiplos, null);
  assert.deepEqual(v.vitrine, { anual: 1, trimestral: 0, meses: 0, desde: '2025' });
  assert.equal(vitrineDoBalanco(null), null);
});

test('vitrine de aluguel e opções: só o que existe, sem número', () => {
  const j = { t: 'AAAA3', geradoEm: 'g', aluguel: { saldo: 123456, taxa: 0.0615, pctFloat: 0.17, serie: [['2026-11-20', 1, 0.05, 2]] },
    opcoes: { preco: 40.5, resumo: { C: { volume: 9 }, P: { volume: 0 } }, venc: [{ v: '2026-12-18', series: [['AAAAL40', 40, 1.2]] }] } };
  const v = vitrineDosDerivados(j);
  assert.deepEqual(v, { t: 'AAAA3', geradoEm: 'g', vitrine: { aluguel: true, opcoes: true } });
  assert.deepEqual(vitrineDosDerivados({ t: 'B', opcoes: { venc: [{ series: [1, 2] }], resumo: { C: { volume: 0 }, P: { volume: 0 } } } }).vitrine, { aluguel: false, opcoes: false });
  assert.ok(!/0\.0615|123456|40\.5/.test(JSON.stringify(v)));
});

test('vitrine dos bancos lá fora: o resumo fica, banco a banco sai', () => {
  const j = { t: 'NVDA', preco: 155, resumo: { n: 2, compra: 1, neutro: 1, venda: 0, alvoMed: 200 }, bancos: [{ c: 'Banco Um', r: 'Buy', a: 210 }, { c: 'Banco Dois', r: 'Hold', a: 190 }], mudancas: [{ c: 'Banco Um' }] };
  const v = vitrineDosBancos(j);
  assert.deepEqual(v, { t: 'NVDA', preco: 155, resumo: j.resumo, vitrine: { bancos: 2, mudancas: 1 } });
  assert.ok(!JSON.stringify(v).includes('Banco Um'));
});

test('módulos do bundle: o arquivo volta igual e o índice tem um import literal por arquivo', async () => {
  const texto = JSON.stringify({ a: 'aspas " e \\ barra', n: [1, 2] });
  const mod = await import(`data:text/javascript,${encodeURIComponent(moduloDoArquivo(texto))}`);
  assert.equal(mod.default, texto);
  const indice = moduloDoIndice(['derivados/PETR4', 'balancos/PETR', 'bancos-fora/BRK.B']);
  assert.match(indice, /"balancos\/PETR": \(\) => import\("\.\/balancos\/PETR\.js"\),/);
  assert.match(indice, /"bancos-fora\/BRK\.B": \(\) => import\("\.\/bancos-fora\/BRK\.B\.js"\),/);
  assert.ok(indice.indexOf('balancos/PETR') < indice.indexOf('derivados/PETR4'));
});

test('o que fica público e os nomes aceitos', () => {
  assert.deepEqual(PASTAS_PAGAS.derivados.abertos, ['ranking-aluguel.json']);
  assert.deepEqual(PASTAS_PAGAS.balancos.abertos, ['indice.json']);
  for (const ok of ['PETR', 'PETR4', 'B3SA', 'BRK.B', 'BF-B', 'NVDA']) assert.ok(NOME_DE_ARQUIVO.test(ok), ok);
  for (const ruim of ['', '../x', 'a/b', '.env', 'x'.repeat(30), 'PETR4.json/..']) assert.ok(!NOME_DE_ARQUIVO.test(ruim), ruim);
});

/* ------------------------------------------------------------ a rota */

const SERVICO = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const ANON = `x.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.y`;
const ENV = { MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co', MEUPRISMA_SUPABASE_ANON: ANON, MEUPRISMA_SUPABASE_SERVICE: SERVICO };
const INTEIRO = JSON.stringify({ prefixo: 'AAAA', anual: [1, 2, 3] });
let carregados = 0;
const INDICE = { 'balancos/AAAA': async () => { carregados++; return { default: INTEIRO }; }, 'derivados/AAAA3': async () => ({ default: '{"t":"AAAA3"}' }) };
const planoDoToken = { 'tok-investidor': 'investidor', 'tok-pro': 'pro', 'tok-nada': null };
const fetchFalso = async (url, op = {}) => {
  const u = String(url); const tok = (op.headers?.Authorization || '').replace('Bearer ', '');
  if (u.includes('/auth/v1/user')) return tok in planoDoToken ? { ok: true, json: async () => ({ id: '11111111-2222-4333-8444-555555555555', email: 'a@exemplo.com', email_confirmed_at: 'x' }) } : { ok: false, status: 401, json: async () => ({}) };
  if (u.includes('/rest/v1/assinaturas')) return { ok: true, json: async () => (fetchFalso.plano ? [{ plano: fetchFalso.plano, status: 'active', ate: null, estornada: false }] : []) };
  throw new Error(`pedido inesperado: ${u}`);
};
const pedir = (query, { token = null, env = {}, casa } = {}) => {
  fetchFalso.plano = token ? planoDoToken[token] : null;
  return executarAssinatura({ metodo: 'GET', url: `/api/assinatura?acao=arquivo&${query}`, cabecalhos: token ? { authorization: `Bearer ${token}` } : {} },
    { env: { ...ENV, ...env }, fetch: fetchFalso, indice: INDICE, ...(casa ? { casa } : {}) });
};

test('arquivo: com a cobrança desligada sai inteiro para qualquer um', async () => {
  const r = await pedir('pasta=balancos&nome=AAAA');
  assert.equal(r.status, 200);
  assert.equal(r.texto, INTEIRO);
  assert.match(r.cache, /public/);
});

test('arquivo: com a cobrança ligada, só Investidor, Pro e o login da casa', async () => {
  const ligada = { PRISMA_COBRANCA: '1' };
  carregados = 0;
  for (const token of [null, 'token-qualquer', 'tok-nada']) {
    const r = await pedir('pasta=balancos&nome=AAAA', { token, env: ligada });
    assert.equal(r.status, 403, String(token));
    assert.equal(r.texto, undefined);
  }
  assert.equal(carregados, 0, 'arquivo carregado para quem não tem o plano');
  for (const token of ['tok-investidor', 'tok-pro']) {
    const r = await pedir('pasta=balancos&nome=AAAA', { token, env: ligada });
    assert.equal(r.status, 200, token);
    assert.equal(r.texto, INTEIRO);
    assert.equal(r.cache, undefined);
  }
  // O Prisma interno: vale o login da casa, não o plano do público.
  const dentro = await pedir('pasta=balancos&nome=AAAA&casa=1', { env: ligada, casa: async () => true });
  assert.equal(dentro.status, 200);
  const fora = await pedir('pasta=balancos&nome=AAAA&casa=1', { env: ligada, casa: async () => false });
  assert.equal(fora.status, 403);
  // casa=1 com token de assinante do site não entra pelo caminho da casa.
  assert.equal((await pedir('pasta=balancos&nome=AAAA&casa=1', { token: 'tok-pro', env: ligada, casa: async () => false })).status, 403);
});

test('arquivo: pedido torto, arquivo que não existe e bundle ausente', async () => {
  for (const q of ['pasta=cache&nome=AAAA', 'pasta=balancos&nome=../x', 'pasta=balancos', 'nome=AAAA', 'pasta=precos&nome=PETR4', 'pasta=balancos&nome=__proto__']) {
    assert.equal((await pedir(q)).status, 400, q);
  }
  assert.equal((await pedir('pasta=balancos&nome=ZZZZ')).status, 404);
  assert.equal((await pedir('pasta=balancos&nome=constructor')).status, 404);
  // Com a cobrança ligada, quem não tem o plano não descobre o que existe: 403 nos dois casos.
  assert.equal((await pedir('pasta=balancos&nome=ZZZZ', { env: { PRISMA_COBRANCA: '1' } })).status, 403);
  assert.equal((await executarAssinatura({ metodo: 'GET', url: '/api/assinatura?acao=arquivo&pasta=balancos&nome=AAAA' }, { env: ENV, indice: null })).status, 503);
  assert.equal((await executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=arquivo&pasta=balancos&nome=AAAA' }, { env: ENV, indice: INDICE })).status, 405);
});

test('vendidos a descoberto nos EUA: na vitrine só que existe e a data, sem número', async () => {
  const { VITRINE_DA_PASTA } = await import('../scripts/_historico-pago.mjs');
  const v = VITRINE_DA_PASTA['vendidos-eua']({ t: 'NVDA', em: '2026-11-30', data: '2026-11-13', vendido: 305, volume: 312, dias: 0.9, pct: 0.01, s: [['2026-11-13', 305, 312]] });
  assert.deepEqual(v, { t: 'NVDA', em: '2026-11-30', data: '2026-11-13', vitrine: { vendidos: true } });
});

test('SEC na página do BDR: na vitrine só o que existe e o link do 10-K', async () => {
  const { VITRINE_DA_PASTA } = await import('../scripts/_historico-pago.mjs');
  const doc = { forma: '10-K', link: 'https://www.sec.gov/x' };
  assert.deepEqual(VITRINE_DA_PASTA['sec-bdr']({ t: 'X', em: 'e', neg: { n: 3, l: [[1]] }, inst: null, seg: { total: 9, produto: [['a', 1]] }, doc }), { t: 'X', em: 'e', doc, vitrine: { receita: true, gestoras: false, administradores: true } });
});
