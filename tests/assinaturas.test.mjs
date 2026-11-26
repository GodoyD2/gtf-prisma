// Assinaturas do site público (api/_assinaturas.js): aviso da Guru, regra de acesso e a rota.
// Os avisos são montados aqui a partir do exemplo da documentação da Guru, com dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lerAviso, planoDoProduto, produtosConfigurados, acessoDoAviso, temAcesso, nivelDe, mesclarAviso,
  chaveDeServico, executarAssinatura, dataGuru,
} from '../api/_assinaturas.js';

const TOKEN = 'token-de-teste-000000000000000000000000';
const SERVICO = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const ANON = `x.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.y`;
const ENV = {
  GURU_ACCOUNT_TOKEN: TOKEN,
  GURU_PRODUTOS_INVESTIDOR: 'prod-investidor',
  GURU_PRODUTOS_PRO: 'prod-pro, oferta-pro-anual',
  MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co',
  MEUPRISMA_SUPABASE_ANON: ANON,
  MEUPRISMA_SUPABASE_SERVICE: SERVICO,
  PRISMA_LINK_SALA: 'https://zoom.exemplo/sala',
};
const USUARIO = '11111111-2222-4333-8444-555555555555';

function avisoAssinatura(extra = {}) {
  return {
    api_token: TOKEN,
    webhook_type: 'subscription',
    id: 'sub_TESTE0001',
    internal_id: '9ad693fe-4366-487b-8ac3-ff4831864929',
    subscription_code: 'sub_CODIGO0001',
    last_status: 'active',
    cancel_at_cycle_end: 0,
    dates: { cycle_end_date: '2026-12-18', next_cycle_at: '2026-12-19', last_status_at: '2026-11-18T13:00:00Z', started_at: '2026-11-18T13:00:00Z' },
    current_invoice: { status: 'paid', period_start: '2026-11-18', period_end: '2026-12-18', value: 48.9 },
    product: { id: 'prod-investidor', marketplace_id: '1702394333', internal_id: 'int-1', name: 'Prisma Investidor', offer: { id: 'oferta-mensal', name: 'Mensal' } },
    next_product: { id: 'prod-investidor', name: 'Prisma Investidor', offer: { id: 'oferta-mensal' } },
    subscriber: { id: 'c1', name: 'Nome Fictício', email: 'Assinante@Exemplo.com', doc: '01234567890', address: 'Rua Fictícia', phone_number: '1234567980' },
    last_transaction: { status: 'approved', contact: { email: 'assinante@exemplo.com', doc: '01234567890' }, source: { source: USUARIO }, payment: { credit_card: { last_digits: '0010' } } },
    credit_card: { last_four: '0010', brand: 'visa' },
    ...extra,
  };
}
function avisoVenda(extra = {}) {
  return {
    api_token: TOKEN,
    webhook_type: 'transaction',
    id: 'trans-1',
    status: 'refunded',
    dates: { updated_at: '2026-11-20T10:00:00Z' },
    contact: { email: 'assinante@exemplo.com', doc: '01234567890' },
    product: { id: 'prod-investidor', offer: { id: 'oferta-mensal' } },
    subscription: { id: 'sub_TESTE0001', internal_id: '9ad693fe-4366-487b-8ac3-ff4831864929', subscription_code: 'sub_CODIGO0001', last_status: 'canceled' },
    source: { source: '' },
    ...extra,
  };
}

test('lê o aviso de assinatura e guarda só o que o Prisma usa', () => {
  const a = lerAviso(avisoAssinatura());
  assert.equal(a.tipo, 'assinatura');
  assert.deepEqual(a.ids, ['sub_TESTE0001', '9ad693fe-4366-487b-8ac3-ff4831864929', 'sub_CODIGO0001']);
  assert.equal(a.status, 'active');
  assert.equal(a.email, 'assinante@exemplo.com');
  assert.equal(a.src, USUARIO);
  assert.equal(a.faturaPaga, true);
  assert.equal(a.fimDaFatura, dataGuru('2026-12-18'));
  const texto = JSON.stringify(a);
  for (const proibido of ['01234567890', 'Rua Fictícia', '0010', TOKEN, '1234567980']) assert.ok(!texto.includes(proibido), proibido);
});

test('data sem hora vale até o fim do dia em Brasília', () => {
  assert.equal(dataGuru('2026-12-18'), '2026-12-19T02:59:59.000Z');
  assert.equal(dataGuru('2026-11-18T13:00:00Z'), '2026-11-18T13:00:00.000Z');
  assert.equal(dataGuru(''), null);
  assert.equal(dataGuru('lixo'), null);
});

test('o plano sai do produto, da oferta ou do marketplace_id configurados', () => {
  const p = produtosConfigurados(ENV);
  assert.equal(planoDoProduto({ id: 'prod-investidor' }, p), 'investidor');
  assert.equal(planoDoProduto({ id: 'outro', oferta: 'oferta-pro-anual' }, p), 'pro');
  assert.equal(planoDoProduto({ id: 'curso-qualquer' }, p), null);
  assert.equal(planoDoProduto(null, p), null);
});

test('regra de acesso por status', () => {
  const agora = new Date('2026-11-20T12:00:00Z');
  const base = lerAviso(avisoAssinatura());
  assert.deepEqual(acessoDoAviso(base), { acesso: true, ate: null });
  assert.deepEqual(acessoDoAviso({ ...base, status: 'trial' }), { acesso: true, ate: null });
  const atraso = acessoDoAviso({ ...base, status: 'pastdue', statusEm: '2026-12-19T03:00:00.000Z' });
  assert.equal(atraso.acesso, true);
  assert.equal(atraso.ate, '2026-12-24T03:00:00.000Z');
  assert.deepEqual(acessoDoAviso({ ...base, status: 'canceled' }), { acesso: true, ate: dataGuru('2026-12-18') });
  assert.deepEqual(acessoDoAviso({ ...base, status: 'canceled', faturaPaga: false }), { acesso: false, ate: null });
  for (const s of ['expired', 'inactive', 'started', 'desconhecido']) assert.equal(acessoDoAviso({ ...base, status: s }, { agora }).acesso, false, s);
  assert.equal(acessoDoAviso({ ...base, venda: 'chargeback' }).estornada, true);
});

test('aviso velho não passa por cima, o de mesma data passa', () => {
  const agora = new Date('2026-11-20T12:00:00Z');
  const guardada = { guru_id: 'sub_TESTE0001', guru_ids: ['sub_TESTE0001'], plano: 'investidor', status: 'canceled', status_em: '2026-11-19T10:00:00+00:00' };
  const velho = mesclarAviso(guardada, lerAviso(avisoAssinatura()), 'investidor', { agora });
  assert.equal(velho.linha, null);
  const mesma = mesclarAviso({ ...guardada, status: 'active', status_em: '2026-11-18T13:00:00+00:00' }, lerAviso(avisoAssinatura()), 'investidor', { agora });
  assert.equal(mesma.linha.status, 'active');
});

test('reembolso corta e fica marcado; venda aprovada não muda o acesso', () => {
  const agora = new Date('2026-11-20T12:00:00Z');
  const ativa = mesclarAviso(null, lerAviso(avisoAssinatura()), 'investidor', { agora }).linha;
  assert.ok(temAcesso(ativa, agora));
  const estorno = mesclarAviso(ativa, lerAviso(avisoVenda()), null, { agora }).linha;
  assert.equal(estorno.estornada, true);
  assert.equal(estorno.plano, 'investidor');
  assert.equal(temAcesso(estorno, agora), false);
  // Um aviso de assinatura "active" atrasado não devolve o acesso.
  const depois = mesclarAviso(estorno, lerAviso(avisoAssinatura()), 'investidor', { agora }).linha;
  assert.equal(temAcesso(depois, agora), false);
  assert.equal(mesclarAviso(ativa, lerAviso(avisoVenda({ status: 'approved' })), 'investidor', { agora }).linha, null);
});

test('src com id de conta liga a assinatura; src estranho não impede a gravação', () => {
  const comConta = mesclarAviso(null, lerAviso(avisoAssinatura()), 'pro').linha;
  assert.equal(comConta.user_id, USUARIO);
  const semConta = mesclarAviso(null, lerAviso(avisoAssinatura({ last_transaction: { source: { source: 'campanha-x' } } })), 'pro').linha;
  assert.equal(semConta.user_id, null);
  assert.equal(semConta.guru_id, 'sub_TESTE0001');
});

test('o nível é o maior plano com acesso', () => {
  const agora = new Date('2026-11-20T12:00:00Z');
  assert.equal(nivelDe([], agora), 'essencial');
  assert.equal(nivelDe([{ plano: 'investidor', status: 'active' }, { plano: 'pro', status: 'expired' }], agora), 'investidor');
  assert.equal(nivelDe([{ plano: 'investidor', status: 'active' }, { plano: 'pro', status: 'canceled', ate: '2026-12-01T00:00:00Z' }], agora), 'pro');
  assert.equal(nivelDe([{ plano: 'pro', status: 'active', estornada: true }], agora), 'essencial');
  assert.equal(nivelDe([{ plano: 'pro', status: 'pastdue', ate: '2026-11-19T00:00:00Z' }], agora), 'essencial');
});

test('a chave de serviço não pode ser a pública', () => {
  assert.equal(chaveDeServico(SERVICO), true);
  assert.equal(chaveDeServico('sb_secret_abc123'), true);
  assert.equal(chaveDeServico(ANON), false);
  assert.equal(chaveDeServico('sb_publishable_abc'), false);
  assert.equal(chaveDeServico(''), false);
});

/** Supabase de mentira: guarda as linhas e anota os pedidos. */
function bancoFalso({ linhas = [], falharGravacao = false, usuario = { id: USUARIO, email: 'Assinante@Exemplo.com', email_confirmed_at: '2026-11-18T00:00:00Z' } } = {}) {
  const pedidos = [];
  const fetch = async (url, op = {}) => {
    pedidos.push({ url, op });
    const r = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });
    if (url.includes('/auth/v1/user')) return op.headers?.Authorization === 'Bearer token-bom' ? r(200, usuario) : r(401, {});
    if (url.includes('/rest/v1/assinaturas') && (op.method || 'GET') === 'GET') return r(200, linhas);
    if (url.includes('/rest/v1/assinaturas') && op.method === 'POST') {
      if (falharGravacao) return r(500, {});
      const [l] = JSON.parse(op.body);
      linhas.splice(0, linhas.length, l);
      return r(201, null);
    }
    return r(404, {});
  };
  return { fetch, pedidos, linhas };
}
const POST = (corpo, env = ENV, banco = bancoFalso()) => executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=guru', cabecalhos: { 'x-request-id': 'req-1' }, corpo }, { env, fetch: banco.fetch, agora: () => new Date('2026-11-20T12:00:00Z') });

test('rota: token, produto e gravação', async () => {
  assert.equal((await POST(avisoAssinatura(), { ...ENV, GURU_ACCOUNT_TOKEN: '' })).status, 503);
  assert.equal((await POST(avisoAssinatura({ api_token: 'errado' }))).status, 401);
  const fora = await POST(avisoAssinatura({ product: { id: 'curso-qualquer' } }));
  assert.equal(fora.status, 200);
  assert.equal(fora.corpo.ignorado, 'produto fora do Prisma');
  const banco = bancoFalso();
  const ok = await POST(avisoAssinatura(), ENV, banco);
  assert.equal(ok.status, 200);
  const gravada = banco.linhas[0];
  assert.equal(gravada.plano, 'investidor');
  assert.equal(gravada.email, 'assinante@exemplo.com');
  assert.equal(gravada.ultimo_aviso, 'req-1');
  const corpo = banco.pedidos.find((p) => p.op.method === 'POST').op.body;
  for (const proibido of ['01234567890', 'Rua Fictícia', TOKEN]) assert.ok(!corpo.includes(proibido), proibido);
  assert.equal((await POST(avisoAssinatura(), ENV, bancoFalso({ falharGravacao: true }))).status, 500);
  assert.equal((await POST('não é json')).status, 422);
});

test('rota: reembolso de assinatura já guardada corta o acesso', async () => {
  const banco = bancoFalso();
  await POST(avisoAssinatura(), ENV, banco);
  const r = await POST(avisoVenda(), ENV, banco);
  assert.equal(r.corpo.motivo, 'reembolso ou estorno');
  assert.equal(banco.linhas[0].estornada, true);
});

test('rota: configuração pública e plano de quem está logado', async () => {
  const cfg = await executarAssinatura({ url: '/api/assinatura?acao=config' }, { env: { ...ENV, PRISMA_COBRANCA: '1', GURU_CHECKOUT_PRO: 'https://pay.exemplo/pro', GURU_CHECKOUT_INVESTIDOR_ANUAL: 'https://pay.exemplo/inv-anual' } });
  assert.deepEqual(cfg.corpo, {
    cobranca: true,
    checkout: { investidor: null, pro: 'https://pay.exemplo/pro', proSemDesafio: null },
    checkoutPorPeriodo: {
      investidor: { mensal: null, semestral: null, anual: 'https://pay.exemplo/inv-anual' },
      pro: { mensal: 'https://pay.exemplo/pro', semestral: null, anual: null },
      proSemDesafio: { mensal: null, semestral: null, anual: null },
    },
    cupom: null,
    portal: 'https://digitalmanager.guru/myorders',
    login: true, // o ENV tem o Supabase do site, e o login é aberto por padrão desde 26/11/2026
    emailParametro: null,
  });
  const comCupom = await executarAssinatura({ url: '/api/assinatura?acao=config' }, { env: { ...ENV, GURU_CUPOM_BLACK: 'black10', GURU_CUPOM_BLACK_DESCONTO: '10' } });
  assert.deepEqual(comCupom.corpo.cupom, { plano: 'pro', codigo: 'BLACK10', desconto: 10, parametro: 'coupon' });
  // Desconto fora de 0 a 100 ou código estranho: sem cupom, e a tela não mostra o botão.
  assert.equal((await executarAssinatura({ url: '/api/assinatura?acao=config' }, { env: { ...ENV, GURU_CUPOM_BLACK: 'BLACK10', GURU_CUPOM_BLACK_DESCONTO: '120' } })).corpo.cupom, null);
  assert.equal((await executarAssinatura({ url: '/api/assinatura' }, { env: ENV })).status, 401);
  const banco = bancoFalso({ linhas: [{ plano: 'pro', status: 'active', produto: { nome: 'Prisma Pro' } }] });
  const r = await executarAssinatura({ url: '/api/assinatura', cabecalhos: { authorization: 'Bearer token-bom' } }, { env: ENV, fetch: banco.fetch });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.nivel, 'pro');
  assert.equal(r.corpo.links.sala, 'https://zoom.exemplo/sala');
  const filtro = decodeURIComponent(banco.pedidos.find((p) => p.url.includes('/rest/v1/')).url);
  assert.ok(filtro.includes(`user_id.eq.${USUARIO}`) && filtro.includes('email.eq."assinante@exemplo.com"'), filtro);
  // E-mail não confirmado não serve para achar a assinatura (senão bastaria criar conta com o e-mail de outro).
  const semConfirmar = bancoFalso({ usuario: { id: USUARIO, email: 'a@b.com' } });
  await executarAssinatura({ url: '/api/assinatura', cabecalhos: { authorization: 'Bearer token-bom' } }, { env: ENV, fetch: semConfirmar.fetch });
  assert.ok(!decodeURIComponent(semConfirmar.pedidos.find((p) => p.url.includes('/rest/v1/')).url).includes('email.eq'));
  // Investidor não recebe os links do Pro.
  const inv = bancoFalso({ linhas: [{ plano: 'investidor', status: 'active' }] });
  const ri = await executarAssinatura({ url: '/api/assinatura', cabecalhos: { authorization: 'Bearer token-bom' } }, { env: ENV, fetch: inv.fetch });
  assert.equal(ri.corpo.nivel, 'investidor');
  assert.equal(ri.corpo.links, null);
  assert.equal((await executarAssinatura({ url: '/api/assinatura', cabecalhos: { authorization: 'Bearer token-ruim' } }, { env: ENV, fetch: inv.fetch })).status, 401);
});
