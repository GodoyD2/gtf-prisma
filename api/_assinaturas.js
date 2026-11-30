/*
 * Assinaturas do site público (Prisma by The Link Research), cobradas na Digital Manager Guru.
 *
 * Planos (decisão do dono, 18/11/2026): Essencial grátis, Investidor e Pro pagos por mês. Quem compra é avisado
 * pela Guru num webhook (o mesmo aviso que o Diogo usa para liberar o Edu e o app do Desafio; a conta da Guru
 * aceita vários webhooks por produto, e o do Prisma é só mais um destino). Este módulo:
 *   - lê o aviso de ASSINATURA (webhook_type "subscription") e o de VENDA (webhook_type "transaction", que é
 *     por onde chegam o reembolso e o estorno), guardando só id, status, datas, produto e e-mail: nada de CPF,
 *     endereço, cartão ou o api_token;
 *   - decide até quando a assinatura dá acesso;
 *   - grava na tabela `assinaturas` do Supabase do público (projeto meu-prisma, separado do da casa), que tem o
 *     RLS ligado e NENHUMA política: só esta rota, com a chave de serviço, lê e escreve;
 *   - responde ao site qual é o plano de quem está logado (e, no Pro, os links do Zoom, do Edu e do app).
 *   - entrega o LADO PAGO do pacote do site (24/11/2026): a recomendação e o preço-alvo da equipe (Investidor e Pro)
 *     e a composição das carteiras recomendadas (Pro), que com a cobrança ligada saem do research/dados.js
 *     (scripts/_site-separar.mjs) e só chegam ao navegador por aqui, conferido o plano;
 *   - conta, para o raio-X da Minha Carteira, quantos papéis de uma lista têm recomendação e de que tipo, sem
 *     dizer quais.
 *
 * Documentação da Guru conferida em 18/11/2026 (api.docs.digitalmanager.guru, webhooks-geral e
 * webhooks-assinaturas): o `api_token` do corpo é o Account Token da conta e é ele que prova que o aviso veio
 * da Guru (o token não dá acesso à API); resposta 2xx é sucesso; falha é reenviada de minuto em minuto até 10
 * vezes, exceto 401, 403, 404, 406, 410 e 422, que não são reenviadas; com mais de 60% de falhas em 100 avisos
 * o webhook é desligado sozinho. Por isso: 401 para token errado, 200 para produto que não é do Prisma e 5xx
 * quando a gravação falha (a Guru tenta de novo).
 *
 * Regras de acesso:
 *   - active e trial: acesso, sem prazo (vale enquanto o status for esse);
 *   - pastdue (a renovação não foi paga): carência de CARENCIA_DIAS a partir da data do status;
 *   - canceled: até o fim do período pago, se a fatura do ciclo está paga; sem fatura paga, corta;
 *   - expired, inactive (primeira cobrança em boleto ou PIX ainda sem pagamento, ou estorno), started: sem acesso;
 *   - reembolso e estorno (venda refunded ou chargeback): corta na hora, e a assinatura fica marcada para sempre.
 *   - Aviso mais VELHO que o guardado (pela data do status) não passa por cima; o de mesma data passa, porque a
 *     renovação pode chegar sem a data do status mudar.
 * A data que significa "pago até" ainda precisa ser conferida num aviso real (o exemplo da documentação tem
 * datas que não batem entre si): hoje vale o fim do período da fatura paga e, sem ele, o fim do ciclo.
 */
import crypto from 'node:crypto';

export const NIVEIS = ['essencial', 'investidor', 'pro'];
const ORDEM = { essencial: 0, investidor: 1, pro: 2 };
export const CARENCIA_DIAS = 5;
export const PORTAL_GURU = 'https://digitalmanager.guru/myorders';
// 'cortesia' é o acesso dado à mão pelo painel de usuários (api/_admin-site.js); a Guru nunca manda esse status.
const STATUS_COM_ACESSO = new Set(['active', 'trial', 'cortesia']);
const VENDA_QUE_CORTA = new Set(['refunded', 'chargeback']);
const ID_SEGURO = /^[\w-]{1,191}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());
/** Data da Guru em ISO. Data sem hora ("2025-12-13") vale até o fim daquele dia em Brasília. */
export function dataGuru(v) {
  const t = texto(v);
  if (!t) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T23:59:59-03:00` : t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
const maisTarde = (a, b) => (!a ? b : !b ? a : (a > b ? a : b));

/**
 * Os produtos (ou ofertas) da Guru de cada plano, da Vercel: GURU_PRODUTOS_INVESTIDOR e GURU_PRODUTOS_PRO. O Pro
 * sem o Desafio entra na lista do Pro: para o Prisma é o mesmo nível (o Edu e o app são do webhook do Diogo, que
 * não libera para esse produto).
 */
export function produtosConfigurados(env = process.env) {
  const lista = (v) => texto(v).split(/[\s,;]+/).filter(Boolean);
  return { investidor: new Set(lista(env.GURU_PRODUTOS_INVESTIDOR)), pro: new Set(lista(env.GURU_PRODUTOS_PRO)) };
}

const produtoDe = (p) => (p && typeof p === 'object'
  ? { id: texto(p.id), marketplace_id: texto(p.marketplace_id), internal_id: texto(p.internal_id), oferta: texto(p.offer?.id), nome: texto(p.name) }
  : null);

/**
 * O plano de um produto da Guru. Até ver um aviso real não se sabe qual dos identificadores o Diogo vai mandar,
 * então a lista configurada é comparada com o id, o marketplace_id, o internal_id e o id da oferta.
 */
export function planoDoProduto(produto, produtos) {
  if (!produto) return null;
  const chaves = [produto.id, produto.marketplace_id, produto.internal_id, produto.oferta].filter(Boolean);
  for (const plano of ['pro', 'investidor']) if (chaves.some((c) => produtos[plano].has(c))) return plano;
  return null;
}

/** O aviso da Guru reduzido ao que o Prisma usa. Nada de CPF, endereço, cartão nem o api_token. */
export function lerAviso(corpo) {
  if (!corpo || typeof corpo !== 'object') return null;
  const tipo = texto(corpo.webhook_type);
  if (tipo === 'subscription') {
    const d = corpo.dates || {};
    const fatura = corpo.current_invoice || {};
    const lt = corpo.last_transaction || {};
    const ids = [corpo.id, corpo.internal_id, corpo.subscription_code].map(texto).filter((x) => ID_SEGURO.test(x));
    return {
      tipo: 'assinatura',
      ids,
      id: ids[0] || '',
      status: texto(corpo.last_status).toLowerCase(),
      cancelaNoFim: Number(corpo.cancel_at_cycle_end) === 1 || corpo.cancel_at_cycle_end === true,
      statusEm: dataGuru(d.last_status_at),
      fimDoCiclo: dataGuru(d.cycle_end_date),
      proximoCiclo: dataGuru(d.next_cycle_at),
      faturaPaga: texto(fatura.status).toLowerCase() === 'paid',
      fimDaFatura: dataGuru(fatura.period_end),
      produto: produtoDe(corpo.product),
      proximoProduto: produtoDe(corpo.next_product),
      email: texto(corpo.subscriber?.email || lt.contact?.email).toLowerCase(),
      src: texto(lt.source?.source),
      venda: texto(lt.status).toLowerCase(),
    };
  }
  if (tipo === 'transaction') {
    const s = corpo.subscription || {};
    const ids = [s.id, s.internal_id, s.subscription_code].map(texto).filter((x) => ID_SEGURO.test(x));
    return {
      tipo: 'venda',
      ids,
      id: ids[0] || '',
      status: texto(s.last_status).toLowerCase(),
      venda: texto(corpo.status).toLowerCase(),
      statusEm: dataGuru(corpo.dates?.updated_at) || dataGuru(s.last_status_at),
      produto: produtoDe(corpo.product),
      email: texto(corpo.contact?.email).toLowerCase(),
      src: texto(corpo.source?.source),
    };
  }
  return { tipo: 'outro', ids: [] };
}

/** Até quando o aviso dá acesso: { acesso, ate } (ate null com acesso = enquanto o status durar). */
export function acessoDoAviso(a, { carenciaDias = CARENCIA_DIAS, agora = new Date() } = {}) {
  if (VENDA_QUE_CORTA.has(a.venda)) return { acesso: false, ate: null, estornada: true };
  if (STATUS_COM_ACESSO.has(a.status)) return { acesso: true, ate: null };
  if (a.status === 'pastdue') {
    const base = a.statusEm ? new Date(a.statusEm) : agora;
    return { acesso: true, ate: new Date(base.getTime() + carenciaDias * 864e5).toISOString() };
  }
  if (a.status === 'canceled') {
    const fim = a.faturaPaga ? (a.fimDaFatura || a.fimDoCiclo) : null;
    return fim ? { acesso: true, ate: fim } : { acesso: false, ate: null };
  }
  return { acesso: false, ate: null };
}

/** Se a linha guardada dá acesso agora. */
export function temAcesso(linha, agora = new Date()) {
  // Bloqueada: o administrador cortou o acesso pelo painel, sem mexer no que a Guru manda.
  if (!linha || linha.estornada || linha.bloqueada) return false;
  if (linha.ate) return new Date(linha.ate) > agora;
  return STATUS_COM_ACESSO.has(linha.status);
}

/** O maior plano com acesso entre as assinaturas da pessoa. */
export function nivelDe(linhas, agora = new Date()) {
  let nivel = 'essencial';
  for (const l of linhas || []) if (temAcesso(l, agora) && (ORDEM[l.plano] || 0) > ORDEM[nivel]) nivel = l.plano;
  return nivel;
}

/**
 * A linha nova da tabela a partir da guardada (ou nenhuma) e do aviso. Devolve { linha, motivo } com linha null
 * quando o aviso não muda nada (velho, ou venda que não é reembolso nem estorno).
 */
export function mesclarAviso(guardada, aviso, plano, { carenciaDias = CARENCIA_DIAS, agora = new Date(), pedido = '' } = {}) {
  const corte = VENDA_QUE_CORTA.has(aviso.venda);
  if (aviso.tipo === 'venda' && !corte) return { linha: null, motivo: 'venda sem efeito no acesso' };
  // Datas comparadas como data: o Supabase devolve "2026-11-18T10:00:00+00:00", e o aviso vem em ISO com "Z".
  if (guardada && !corte && aviso.statusEm && guardada.status_em && new Date(aviso.statusEm) < new Date(guardada.status_em)) {
    return { linha: null, motivo: 'aviso mais velho que o guardado' };
  }
  const acesso = acessoDoAviso(aviso, { carenciaDias, agora });
  const ids = [...new Set([...(guardada?.guru_ids || []), ...aviso.ids])];
  const src = UUID.test(aviso.src) ? aviso.src.toLowerCase() : null;
  const linha = {
    guru_id: guardada?.guru_id || aviso.id,
    guru_ids: ids,
    email: aviso.email || guardada?.email || '',
    user_id: guardada?.user_id || src,
    plano: plano || guardada?.plano,
    status: aviso.tipo === 'assinatura' ? aviso.status : (aviso.status || guardada?.status || 'canceled'),
    ate: aviso.tipo === 'assinatura' ? acesso.ate : null,
    estornada: Boolean(guardada?.estornada || acesso.estornada),
    cancela_no_fim: aviso.tipo === 'assinatura' ? aviso.cancelaNoFim : Boolean(guardada?.cancela_no_fim),
    produto: aviso.produto || guardada?.produto || null,
    proximo_produto: aviso.tipo === 'assinatura' ? aviso.proximoProduto : (guardada?.proximo_produto || null),
    status_em: aviso.tipo === 'assinatura' ? (aviso.statusEm || guardada?.status_em || null) : (guardada?.status_em || aviso.statusEm || null),
    ultimo_aviso: texto(pedido).slice(0, 120) || null,
    atualizado_em: agora.toISOString(),
  };
  return { linha, motivo: corte ? 'reembolso ou estorno' : 'aplicado' };
}

/* ------------------------------------------------------------ Supabase (projeto meu-prisma) */

/** A chave de serviço não pode ser a pública: com ela as gravações bateriam no RLS sem política. */
export function chaveDeServico(k) {
  const v = texto(k);
  if (!v) return false;
  if (/^sb_secret_[A-Za-z0-9_-]+$/.test(v)) return true;
  const partes = v.split('.');
  if (partes.length !== 3) return false;
  try { return JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'))?.role === 'service_role'; } catch { return false; }
}

function supabase(env, fetchFn) {
  const url = texto(env.MEUPRISMA_SUPABASE_URL).replace(/\/+$/, '');
  const servico = texto(env.MEUPRISMA_SUPABASE_SERVICE);
  if (!url || !chaveDeServico(servico)) return null;
  const cab = { apikey: servico, Authorization: `Bearer ${servico}`, 'Content-Type': 'application/json' };
  return {
    url,
    async buscarPorIds(ids) {
      if (!ids.length) return [];
      const filtro = `(${ids.map((i) => `guru_ids.cs.{${i}}`).join(',')})`;
      const r = await fetchFn(`${url}/rest/v1/assinaturas?select=*&or=${encodeURIComponent(filtro)}`, { headers: cab });
      if (!r.ok) throw new Error(`supabase leitura ${r.status}`);
      return r.json();
    },
    async gravar(linha) {
      const r = await fetchFn(`${url}/rest/v1/assinaturas?on_conflict=guru_id`, { method: 'POST', headers: { ...cab, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([linha]) });
      if (!r.ok) throw new Error(`supabase gravação ${r.status}`);
    },
    async daPessoa(usuario) {
      const partes = [`user_id.eq.${usuario.id}`];
      if (usuario.email && usuario.confirmado) partes.push(`email.eq."${usuario.email.replace(/"/g, '')}"`);
      const r = await fetchFn(`${url}/rest/v1/assinaturas?select=plano,status,ate,estornada,bloqueada,cancela_no_fim,proximo_produto,produto&or=${encodeURIComponent(`(${partes.join(',')})`)}`, { headers: cab });
      if (!r.ok) throw new Error(`supabase leitura ${r.status}`);
      return r.json();
    },
  };
}

/** Quem está logado no site, pelo token do Supabase do público. E-mail só conta se estiver confirmado. */
export async function usuarioDoToken(env, fetchFn, token) {
  const url = texto(env.MEUPRISMA_SUPABASE_URL).replace(/\/+$/, '');
  const anon = texto(env.MEUPRISMA_SUPABASE_ANON);
  if (!url || !anon || !token) return null;
  const r = await fetchFn(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  if (!u?.id || !UUID.test(u.id)) return null;
  return { id: u.id, email: texto(u.email).toLowerCase(), confirmado: Boolean(u.email_confirmed_at || u.confirmed_at) };
}

const igualSeguro = (a, b) => {
  const ha = crypto.createHash('sha256').update(texto(a)).digest();
  const hb = crypto.createHash('sha256').update(texto(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/* ------------------------------------------------------------ lado pago do pacote do site */

/** O pacote pago (api/_site-pago.js, regravado pelo site-dados.mjs). null enquanto for a casca do repositório. */
async function pacotePago(deps) {
  if (deps.pago !== undefined) return deps.pago;
  try { return (await import('./_site-pago.js')).default || null; } catch { return null; }
}

/** Quem pede e o plano dele. Sem token, token inválido ou banco fora: Essencial (nunca libera na dúvida). */
async function planoDoPedido(env, fetchFn, cabecalhos, agora) {
  const token = texto(cabecalhos.authorization || cabecalhos.Authorization).replace(/^Bearer\s+/i, '');
  if (!token) return { usuario: null, nivel: 'essencial' };
  try {
    const usuario = await usuarioDoToken(env, fetchFn, token);
    if (!usuario) return { usuario: null, nivel: 'essencial' };
    const banco = supabase(env, fetchFn);
    if (!banco) return { usuario, nivel: 'essencial' };
    return { usuario, nivel: nivelDe(await banco.daPessoa(usuario), agora) };
  } catch (e) {
    console.error(`assinatura: falha ao ler o plano (${e.message})`);
    return { usuario: null, nivel: 'essencial', falha: true };
  }
}

/** O que cada plano recebe do lado pago. */
export function conteudoDoNivel(pago, nivel) {
  const n = ORDEM[nivel] || 0;
  return {
    guia: n >= ORDEM.investidor ? (pago?.guia || {}) : null,
    valor: n >= ORDEM.investidor ? (pago?.valor || {}) : null,
    carteiras: n >= ORDEM.pro ? (pago?.carteiras || {}) : null,
  };
}

/** Os papéis com posição hoje numa carteira guardada da Minha Carteira (inicial e compra menos venda). Sem renda fixa. */
export function papeisDaCarteira(dados) {
  const saldo = new Map();
  for (const l of Array.isArray(dados?.lancamentos) ? dados.lancamentos : []) {
    const t = texto(l?.t).toUpperCase();
    const q = Number(l?.qtd);
    if (!/^[A-Z0-9]{4,8}$/.test(t) || !(q > 0)) continue;
    saldo.set(t, (saldo.get(t) || 0) + (l.tipo === 'venda' ? -q : q));
  }
  return [...saldo.entries()].filter(([, q]) => q > 1e-9).map(([t]) => t).sort();
}

/** A carteira que a pessoa guardou na conta, lida com o token DELA (o RLS só entrega a própria linha). */
async function carteiraDaConta(env, fetchFn, token, usuario) {
  const url = texto(env.MEUPRISMA_SUPABASE_URL).replace(/\/+$/, '');
  const anon = texto(env.MEUPRISMA_SUPABASE_ANON);
  const r = await fetchFn(`${url}/rest/v1/meu_prisma_carteiras?select=dados&user_id=eq.${usuario.id}`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`supabase carteira ${r.status}`);
  return (await r.json())[0]?.dados || null;
}

// Abaixo disso a contagem por tipo não sai: com um ou dois papéis cobertos, "1 venda" já diz qual é.
export const RAIOX_MINIMO = 3;
const TICKER = /^[A-Z0-9]{4,8}$/;

/**
 * Raio-X: quantos papéis da lista têm recomendação da equipe e quantas de cada tipo. Só números.
 * Com menos de RAIOX_MINIMO papéis cobertos devolve só o total coberto (`poucos`).
 */
export function contarRaioX(pago, papeis) {
  const lista = [...new Set((Array.isArray(papeis) ? papeis : []).map((t) => texto(t).toUpperCase()).filter((t) => TICKER.test(t)))].slice(0, 400);
  const c = { compra: 0, neutro: 0, venda: 0 };
  let com = 0; let alvo = 0;
  for (const t of lista) {
    const g = pago?.guia?.[t];
    if (!g || !(g.rec in c)) continue;
    com++; c[g.rec]++;
    if (typeof g.alvo === 'number' && Number.isFinite(g.alvo)) alvo++;
  }
  if (com < RAIOX_MINIMO) return { papeis: lista.length, com, poucos: true };
  return { papeis: lista.length, com, comAlvo: alvo, ...c };
}

/* ------------------------------------------------------------ arquivos pagos de historico/ */

// As pastas de historico/ com conteúdo de assinante (scripts/_historico-pago.mjs): com a cobrança ligada a cópia
// pública é a de vitrine e o arquivo inteiro só sai por aqui.
const PASTAS_PAGAS = new Set(['balancos', 'derivados', 'bancos-fora', 'vendidos-eua', 'sec-bdr']);
const NOME_DE_ARQUIVO = /^[A-Za-z0-9][A-Za-z0-9.-]{0,23}$/;

/** O índice dos arquivos no bundle (api/_historico/, gerado e fora do git). null sem ele. */
async function indiceDoHistorico(deps) {
  if (deps.indice !== undefined) return deps.indice;
  try { return (await import('./_historico/_indice.js')).CARREGAR || null; } catch { return null; }
}

/** O índice dos guias em PDF no bundle (api/_guias/, gerado e fora do git). null sem ele. */
async function indiceDosGuias(deps) {
  if (deps.guias !== undefined) return deps.guias;
  try { return await import('./_guias/_indice.js'); } catch { return null; }
}

/** O login da casa (o Prisma interno lê os mesmos balanços): vale quem entra na área de ações. Erro é "não". */
async function loginDaCasa(deps, cabecalhos) {
  if (deps.casa) return deps.casa(cabecalhos);
  try {
    const core = await import('./_core.js');
    const { barrarArea } = await import('./_permissoes.js');
    if (!core.autenticacaoConfigurada()) return false;
    const barrado = await barrarArea({ token: core.tokenDoCabecalho(cabecalhos), area: 'ativo', usuarioDoToken: core.usuarioDoToken, autenticacaoConfigurada: core.autenticacaoConfigurada });
    return !barrado;
  } catch (e) {
    console.error(`arquivo: falha ao conferir o login da casa (${e.message})`);
    return false;
  }
}

/* ------------------------------------------------------------ a rota */

function cupomDoBlack(env) {
  const codigo = texto(env.GURU_CUPOM_BLACK).toUpperCase();
  const desconto = Number(env.GURU_CUPOM_BLACK_DESCONTO);
  if (!/^[A-Z0-9_-]{3,24}$/.test(codigo) || !(desconto > 0 && desconto < 100)) return null;
  const parametro = texto(env.GURU_CUPOM_PARAMETRO);
  return { plano: 'pro', codigo, desconto, parametro: /^[a-z_]{2,24}$/i.test(parametro) ? parametro : 'coupon' };
}

/**
 * POST ?acao=guru  aviso da Guru (assinatura ou venda)
 * GET  ?acao=config  configuração pública da cobrança (ligada ou não, links de compra, portal da Guru)
 * GET              o plano de quem está logado (Authorization: Bearer <token do Supabase do público>)
 * GET  ?acao=conteudo  o lado pago do pacote do site, pelo plano de quem pede (token opcional). Com a cobrança
 *                      desligada entrega tudo a qualquer um, como o site sempre fez.
 * GET  ?acao=arquivo&pasta=balancos|derivados|bancos-fora|vendidos-eua|sec-bdr&nome=PETR   um arquivo de historico/ inteiro (devolve
 *                      `texto`, o JSON como está). Cobrança desligada: a qualquer um. Ligada: Investidor ou Pro
 *                      (token do público) ou, com `casa=1`, o login da casa com a área de ações
 * POST ?acao=raiox     quantos papéis têm recomendação e de que tipo, só números. Com a cobrança desligada conta a
 *                      lista do corpo ({ papeis: [...] }); ligada, exige a conta e conta SÓ a carteira guardada nela
 *                      (decisão do dono, 25/11/2026: fecha a descoberta do rótulo comparando duas listas)
 */
export async function executarAssinatura({ metodo = 'GET', url = '/', cabecalhos = {}, corpo = null } = {}, deps = {}) {
  const env = deps.env || process.env;
  const fetchFn = deps.fetch || globalThis.fetch;
  const agora = deps.agora ? deps.agora() : new Date();
  let acao = '';
  try { acao = new URL(url, 'http://local').searchParams.get('acao') || ''; } catch { acao = ''; }

  // Painel de usuários do site (#/admin): só administradores, conferido lá dentro.
  if (acao.startsWith('admin-')) {
    const { executarAdmin } = await import('./_admin-site.js');
    return executarAdmin({ metodo, acao, cabecalhos, corpo }, deps);
  }

  if (acao === 'guru') {
    if (metodo !== 'POST') return { status: 405, corpo: { erro: 'use POST' } };
    const conta = texto(env.GURU_ACCOUNT_TOKEN);
    if (!conta) return { status: 503, corpo: { erro: 'cobrança não configurada' } };
    let dados = corpo;
    if (typeof dados === 'string') { try { dados = JSON.parse(dados); } catch { dados = null; } }
    if (!dados || typeof dados !== 'object') return { status: 422, corpo: { erro: 'corpo inválido' } };
    if (!igualSeguro(dados.api_token, conta)) return { status: 401, corpo: { erro: 'token' } };
    const aviso = lerAviso(dados);
    if (!aviso || aviso.tipo === 'outro') return { status: 200, corpo: { ignorado: 'tipo de aviso' } };
    const plano = planoDoProduto(aviso.produto, produtosConfigurados(env));
    if (!aviso.id) return { status: 200, corpo: { ignorado: 'aviso sem assinatura' } };
    const banco = supabase(env, fetchFn);
    if (!banco) return { status: 503, corpo: { erro: 'banco não configurado' } };
    try {
      const guardada = (await banco.buscarPorIds(aviso.ids))[0] || null;
      // Produto que não é do Prisma: só interessa se a assinatura já é nossa (o reembolso pode vir de outro jeito).
      if (!plano && !guardada) return { status: 200, corpo: { ignorado: 'produto fora do Prisma' } };
      const pedido = cabecalhos['x-request-id'] || cabecalhos['X-Request-ID'] || '';
      const { linha, motivo } = mesclarAviso(guardada, aviso, plano, { agora, pedido, carenciaDias: Number(env.PRISMA_CARENCIA_DIAS) || CARENCIA_DIAS });
      if (!linha) return { status: 200, corpo: { ignorado: motivo } };
      if (!linha.plano) return { status: 200, corpo: { ignorado: 'produto fora do Prisma' } };
      await banco.gravar(linha);
      console.log(`guru: ${aviso.tipo} ${linha.guru_id.slice(0, 12)} ${aviso.status || aviso.venda} -> ${linha.plano} (${motivo})`);
      return { status: 200, corpo: { ok: true, motivo } };
    } catch (e) {
      console.error(`guru: falha ao gravar (${e.message})`);
      return { status: 500, corpo: { erro: 'falha ao gravar' } };
    }
  }

  if (acao === 'config') {
    return {
      status: 200,
      cache: 'public, max-age=300, s-maxage=300',
      corpo: {
        cobranca: env.PRISMA_COBRANCA === '1',
        checkout: { investidor: texto(env.GURU_CHECKOUT_INVESTIDOR) || null, pro: texto(env.GURU_CHECKOUT_PRO) || null, proSemDesafio: texto(env.GURU_CHECKOUT_PRO_SEM_DESAFIO) || null },
        // Semestral e anual (o semestral entrou no lugar do trimestral em 25/11/2026): um link de compra por período, com o sufixo _SEMESTRAL ou _ANUAL na mesma
        // variável (GURU_CHECKOUT_INVESTIDOR_ANUAL...). O `checkout` de cima continua sendo o do mensal. As ofertas
        // novas entram nas mesmas listas GURU_PRODUTOS_INVESTIDOR e GURU_PRODUTOS_PRO, sem mudar nada aqui.
        checkoutPorPeriodo: Object.fromEntries([['investidor', 'GURU_CHECKOUT_INVESTIDOR'], ['pro', 'GURU_CHECKOUT_PRO'], ['proSemDesafio', 'GURU_CHECKOUT_PRO_SEM_DESAFIO']]
          .map(([plano, nome]) => [plano, { mensal: texto(env[nome]) || null, semestral: texto(env[`${nome}_SEMESTRAL`]) || null, anual: texto(env[`${nome}_ANUAL`]) || null }])),
        // Cupom do Black (25/11/2026): o botão "Resgatar cupom" da tela dos planos só aparece, com a cobrança ligada,
        // se o cupom estiver aqui, e ele tem de existir na Guru com o mesmo código e o mesmo desconto. O plano é a
        // chave do servidor ('pro' é o Pro com o Desafio, que a tela chama de Black).
        cupom: cupomDoBlack(env),
        portal: PORTAL_GURU,
        // Cadastro e login abertos ao público (research/conta.js, 26/11/2026): o site só mostra "Entrar" e só pede
        // a configuração do Supabase quando isto vem verdadeiro. É a mesma chave do /api/meu-prisma-config: aberto
        // por padrão desde 26/11/2026, MEUPRISMA_LOGIN_ABERTO=0 fecha.
        login: env.MEUPRISMA_LOGIN_ABERTO !== '0' && Boolean(texto(env.MEUPRISMA_SUPABASE_URL) && texto(env.MEUPRISMA_SUPABASE_ANON)),
        // Nome do parâmetro que preenche o e-mail no checkout da Guru; vazio, o e-mail não vai no link.
        emailParametro: /^[a-z_]{2,24}$/i.test(texto(env.GURU_CHECKOUT_PARAMETRO_EMAIL)) ? texto(env.GURU_CHECKOUT_PARAMETRO_EMAIL) : null,
      },
    };
  }

  if (acao === 'conteudo') {
    if (metodo !== 'GET') return { status: 405, corpo: { erro: 'use GET' } };
    const pago = await pacotePago(deps);
    const base = { geradoEm: pago?.geradoEm || null, dataPreco: pago?.dataPreco || null, ...(pago ? {} : { semPacote: true }) };
    if (env.PRISMA_COBRANCA !== '1') {
      // Cobrança desligada: tudo liberado. É igual para todos, então pode ficar um minuto no cache.
      return { status: 200, cache: 'public, max-age=60, s-maxage=60', corpo: { cobranca: false, nivel: 'pro', ...base, ...conteudoDoNivel(pago, 'pro') } };
    }
    const { usuario, nivel, falha } = await planoDoPedido(env, fetchFn, cabecalhos, agora);
    return { status: 200, corpo: { cobranca: true, nivel, entrou: Boolean(usuario), ...(falha ? { falha: true } : {}), ...base, ...conteudoDoNivel(pago, nivel) } };
  }

  if (acao === 'arquivo') {
    if (metodo !== 'GET') return { status: 405, corpo: { erro: 'use GET' } };
    let q;
    try { q = new URL(url, 'http://local').searchParams; } catch { q = new URLSearchParams(); }
    const pasta = texto(q.get('pasta')); const nome = texto(q.get('nome'));
    if (!PASTAS_PAGAS.has(pasta) || !NOME_DE_ARQUIVO.test(nome)) return { status: 400, corpo: { erro: 'arquivo inválido' } };
    const indice = await indiceDoHistorico(deps);
    if (!indice) return { status: 503, corpo: { erro: 'sem os arquivos do dia' } };
    const carregar = Object.hasOwn(indice, `${pasta}/${nome}`) ? indice[`${pasta}/${nome}`] : null;
    const ligada = env.PRISMA_COBRANCA === '1';
    if (ligada) {
      const pode = q.get('casa') === '1'
        ? await loginDaCasa(deps, cabecalhos)
        : (ORDEM[(await planoDoPedido(env, fetchFn, cabecalhos, agora)).nivel] || 0) >= ORDEM.investidor;
      // A recusa vem antes do "não existe": quem não tem o plano não fica sabendo quais arquivos há.
      if (!pode) return { status: 403, corpo: { erro: 'disponível nos planos Investidor e Pro' } };
    }
    if (!carregar) return { status: 404, corpo: { erro: 'arquivo não encontrado' } };
    try {
      const mod = await carregar();
      return { status: 200, texto: mod.default, ...(ligada ? {} : { cache: 'public, max-age=300, s-maxage=300' }) };
    } catch (e) {
      console.error(`arquivo: falha ao carregar ${pasta}/${nome} (${e.message})`);
      return { status: 500, corpo: { erro: 'falha ao ler o arquivo' } };
    }
  }

  // O Guia de Ações e o de BDRs em PDF (scripts/site-guias-pdf.mjs). ?acao=guias diz o que existe (só o cabeçalho:
  // mês, páginas, se é rascunho), aberto a todos; ?acao=guia-pdf entrega o arquivo, que traz recomendação e alvo da
  // equipe: com a cobrança ligada, só para Investidor e Pro (ou o login da casa, com casa=1).
  if (acao === 'guias' || acao === 'guia-pdf') {
    if (metodo !== 'GET') return { status: 405, corpo: { erro: 'use GET' } };
    let q;
    try { q = new URL(url, 'http://local').searchParams; } catch { q = new URLSearchParams(); }
    const guias = await indiceDosGuias(deps);
    if (!guias) return { status: 503, corpo: { erro: 'os guias em PDF ainda não foram gerados' } };
    const ligada = env.PRISMA_COBRANCA === '1';
    if (acao === 'guias') return { status: 200, cache: 'public, max-age=300, s-maxage=300', corpo: { cobranca: ligada, guias: guias.META || {} } };
    const livro = texto(q.get('livro'));
    if (!Object.hasOwn(guias.CARREGAR || {}, livro)) return { status: 404, corpo: { erro: 'guia não encontrado' } };
    if (ligada) {
      const pode = q.get('casa') === '1'
        ? await loginDaCasa(deps, cabecalhos)
        : (ORDEM[(await planoDoPedido(env, fetchFn, cabecalhos, agora)).nivel] || 0) >= ORDEM.investidor;
      if (!pode) return { status: 403, corpo: { erro: 'o guia completo é dos planos Investidor e Black' } };
    }
    try {
      const mod = await guias.CARREGAR[livro]();
      const meta = (guias.META || {})[livro] || {};
      return {
        status: 200, binario: Buffer.from(mod.default, 'base64'), tipo: 'application/pdf',
        arquivo: meta.arquivo || `${livro}.pdf`,
        ...(ligada ? {} : { cache: 'public, max-age=600, s-maxage=600' }),
      };
    } catch (e) {
      console.error(`guia-pdf: falha ao carregar ${livro} (${e.message})`);
      return { status: 500, corpo: { erro: 'falha ao ler o guia' } };
    }
  }

  if (acao === 'raiox') {
    if (metodo !== 'POST') return { status: 405, corpo: { erro: 'use POST' } };
    let dados = corpo;
    if (typeof dados === 'string') { try { dados = JSON.parse(dados); } catch { dados = null; } }
    const pago = await pacotePago(deps);
    if (!pago) return { status: 503, corpo: { erro: 'sem o pacote do dia' } };
    if (env.PRISMA_COBRANCA === '1') {
      const token = texto(cabecalhos.authorization || cabecalhos.Authorization).replace(/^Bearer\s+/i, '');
      if (!token) return { status: 401, corpo: { erro: 'entre na conta' } };
      try {
        const usuario = await usuarioDoToken(env, fetchFn, token);
        if (!usuario) return { status: 401, corpo: { erro: 'sessão inválida' } };
        return { status: 200, corpo: { ...contarRaioX(pago, papeisDaCarteira(await carteiraDaConta(env, fetchFn, token, usuario))), daConta: true } };
      } catch (e) {
        console.error(`raio-x: falha ao ler a carteira (${e.message})`);
        return { status: 502, corpo: { erro: 'não deu para ler a carteira agora' } };
      }
    }
    if (!dados || !Array.isArray(dados.papeis)) return { status: 422, corpo: { erro: 'mande { papeis: [...] }' } };
    return { status: 200, corpo: contarRaioX(pago, dados.papeis) };
  }

  if (metodo !== 'GET') return { status: 405, corpo: { erro: 'use GET' } };
  const token = texto(cabecalhos.authorization || cabecalhos.Authorization).replace(/^Bearer\s+/i, '');
  if (!token) return { status: 401, corpo: { erro: 'entre na conta' } };
  try {
    const usuario = await usuarioDoToken(env, fetchFn, token);
    if (!usuario) return { status: 401, corpo: { erro: 'sessão inválida' } };
    const banco = supabase(env, fetchFn);
    if (!banco) return { status: 200, corpo: { nivel: 'essencial', assinaturas: [], portal: PORTAL_GURU, semCobranca: true } };
    const linhas = await banco.daPessoa(usuario);
    const nivel = nivelDe(linhas, agora);
    const assinaturas = linhas.map((l) => ({ plano: l.plano, status: l.status, ate: l.ate, acesso: temAcesso(l, agora), cancelaNoFim: Boolean(l.cancela_no_fim), estornada: Boolean(l.estornada), produto: l.produto?.nome || '' }));
    const links = nivel === 'pro'
      ? { sala: texto(env.PRISMA_LINK_SALA) || null, aula: texto(env.PRISMA_LINK_AULA) || null, edu: texto(env.PRISMA_LINK_EDU) || null, app: texto(env.PRISMA_LINK_APP) || null }
      : null;
    return { status: 200, corpo: { nivel, email: usuario.email, assinaturas, links, portal: PORTAL_GURU } };
  } catch (e) {
    console.error(`assinatura: falha ao ler (${e.message})`);
    return { status: 502, corpo: { erro: 'não deu para consultar a assinatura agora' } };
  }
}
