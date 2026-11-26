/*
 * Painel de usuários do site público (Prisma by The Link Research), desde 26/11/2026, pedido do dono: "um
 * gerenciador de usuários para mim, e eu ter controle como tem hoje, ter liberdade de dar acessos e ver os usuários
 * com acesso e assinaturas vigentes". É o espelho da tela de Acessos do Prisma interno, para o projeto do público.
 *
 * Mora na mesma Function de /api/assinatura (`?acao=admin-*`), chamado pelo executarAssinatura: nenhuma Function
 * nova na Vercel.
 *
 * Quem entra: conta do site (token do Supabase do público, e-mail CONFIRMADO) cujo e-mail está na tabela
 * `site_admins` ou na variável MEUPRISMA_ADMINS (fixos: a tela não os remove). Tudo o resto recebe 403, e o token
 * de outra pessoa nunca chega à chave de serviço.
 *
 * Acesso dado à mão (cortesia) é uma linha da MESMA tabela `assinaturas`, com `origem: 'manual'`, guru_id
 * `cortesia-<sorteio>` e status 'cortesia': o nivelDe do site o lê sem regra nova, e um aviso da Guru nunca a toca
 * (o guru_id não colide). Tirar a cortesia a encerra (status 'revogada', `ate` agora), sem apagar: fica o rastro.
 * Assinatura paga da Guru não se edita daqui: ela é BLOQUEADA (`bloqueada: true`), o que corta o acesso sem mexer no
 * que a Guru manda, e desbloquear devolve. Cada mudança grava quem fez (`por`) e quando.
 */
import crypto from 'node:crypto';
import { usuarioDoToken, chaveDeServico, temAcesso, nivelDe } from './_assinaturas.js';

const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());
const EMAIL = /^[^\s@"'<>(),;]+@[^\s@"'<>(),;]+\.[^\s@"'<>(),;]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GURU_ID = /^[\w-]{1,191}$/;
const PLANOS = new Set(['investidor', 'pro']);

export function adminsFixos(env = process.env) {
  return new Set(texto(env.MEUPRISMA_ADMINS).toLowerCase().split(/[\s,;]+/).filter((e) => EMAIL.test(e)));
}

function banco(env, fetchFn) {
  const url = texto(env.MEUPRISMA_SUPABASE_URL).replace(/\/+$/, '');
  const servico = texto(env.MEUPRISMA_SUPABASE_SERVICE);
  if (!url || !chaveDeServico(servico)) return null;
  const cab = { apikey: servico, Authorization: `Bearer ${servico}`, 'Content-Type': 'application/json' };
  const pedir = async (caminho, op = {}) => {
    const r = await fetchFn(`${url}${caminho}`, { ...op, headers: { ...cab, ...(op.headers || {}) } });
    if (!r.ok) throw new Error(`supabase ${caminho.split('?')[0]} ${r.status}`);
    return r.status === 204 || op.method === 'PATCH' || op.method === 'DELETE' || op.headers?.Prefer?.includes('return=minimal') ? null : r.json();
  };
  return {
    async contas() {
      // A API de administração do Auth entrega no máximo 1.000 por página.
      const todas = [];
      for (let pagina = 1; pagina <= 50; pagina++) {
        const j = await pedir(`/auth/v1/admin/users?page=${pagina}&per_page=1000`);
        const lote = Array.isArray(j?.users) ? j.users : [];
        todas.push(...lote);
        if (lote.length < 1000) break;
      }
      return todas;
    },
    assinaturas: () => pedir('/rest/v1/assinaturas?select=*&order=atualizado_em.desc'),
    admins: () => pedir('/rest/v1/site_admins?select=email,por,criado_em&order=criado_em.asc'),
    ehAdmin: async (email) => (await pedir(`/rest/v1/site_admins?select=email&email=eq.${encodeURIComponent(email)}`)).length > 0,
    inserir: (tabela, linha) => pedir(`/rest/v1/${tabela}`, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([linha]) }),
    alterar: (guruId, campos) => pedir(`/rest/v1/assinaturas?guru_id=eq.${encodeURIComponent(guruId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(campos) }),
    linha: async (guruId) => (await pedir(`/rest/v1/assinaturas?select=*&guru_id=eq.${encodeURIComponent(guruId)}`))[0] || null,
    tirarAdmin: (email) => pedir(`/rest/v1/site_admins?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }),
  };
}

/** Data "AAAA-MM-DD" vira o fim desse dia em Brasília; vazio é sem prazo. */
export function fimDoDia(v) {
  const t = texto(v);
  if (!t) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined;
  const d = new Date(`${t}T23:59:59-03:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Uma linha de assinatura para a tela: sem os ids da Guru, só o que se lê. */
function assinaturaParaTela(l, agora) {
  return {
    guruId: l.guru_id,
    origem: l.origem === 'manual' ? 'manual' : 'guru',
    plano: l.plano,
    status: l.status,
    ate: l.ate || null,
    acesso: temAcesso(l, agora),
    bloqueada: Boolean(l.bloqueada),
    estornada: Boolean(l.estornada),
    cancelaNoFim: Boolean(l.cancela_no_fim),
    produto: l.produto?.nome || '',
    nota: l.nota || '',
    por: l.por || '',
    criadoEm: l.criado_em || null,
    atualizadoEm: l.atualizado_em || null,
  };
}

/**
 * Junta as contas do Auth com as assinaturas: pelo user_id ou, com o e-mail confirmado, pelo e-mail (a mesma regra
 * do daPessoa). Assinatura sem conta (comprou na Guru e ainda não entrou no site) vira uma linha só com o e-mail.
 */
export function montarPainel(contas, linhas, admins, fixos, agora = new Date()) {
  const porId = new Map();
  const porEmail = new Map();
  const usadas = new Set();
  const pessoas = (contas || []).map((u) => {
    const email = texto(u.email).toLowerCase();
    const confirmado = Boolean(u.email_confirmed_at || u.confirmed_at);
    const p = {
      id: u.id,
      email,
      confirmado,
      criadoEm: u.created_at || null,
      ultimoAcesso: u.last_sign_in_at || null,
      provedores: [...new Set([...(u.app_metadata?.providers || []), u.app_metadata?.provider].filter(Boolean))],
      linhas: [],
    };
    porId.set(u.id, p);
    if (email && confirmado) porEmail.set(email, p);
    return p;
  });
  for (const l of linhas || []) {
    const p = (l.user_id && porId.get(l.user_id)) || (l.email && porEmail.get(texto(l.email).toLowerCase()));
    if (p) { p.linhas.push(l); usadas.add(l.guru_id); }
  }
  const semConta = new Map();
  for (const l of linhas || []) {
    if (usadas.has(l.guru_id)) continue;
    const email = texto(l.email).toLowerCase() || '(sem e-mail)';
    if (!semConta.has(email)) semConta.set(email, { id: null, email, confirmado: false, criadoEm: null, ultimoAcesso: null, provedores: [], semConta: true, linhas: [] });
    semConta.get(email).linhas.push(l);
  }
  const listaAdmins = new Set([...(admins || []).map((a) => texto(a.email).toLowerCase()), ...fixos]);
  const usuarios = [...pessoas, ...semConta.values()].map((p) => ({
    ...p,
    nivel: nivelDe(p.linhas, agora),
    admin: listaAdmins.has(p.email),
    assinaturas: p.linhas.map((l) => assinaturaParaTela(l, agora)),
    linhas: undefined,
  }));
  usuarios.sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || '') || a.email.localeCompare(b.email));
  const ativas = (linhas || []).filter((l) => temAcesso(l, agora));
  const resumo = {
    contas: pessoas.length,
    comAcesso: usuarios.filter((u) => u.nivel !== 'essencial').length,
    investidor: usuarios.filter((u) => u.nivel === 'investidor').length,
    pro: usuarios.filter((u) => u.nivel === 'pro').length,
    guruAtivas: ativas.filter((l) => l.origem !== 'manual').length,
    cortesias: ativas.filter((l) => l.origem === 'manual').length,
    semConta: semConta.size,
  };
  return {
    usuarios,
    resumo,
    admins: [...listaAdmins].sort().map((email) => ({ email, fixo: fixos.has(email), ...((admins || []).find((a) => texto(a.email).toLowerCase() === email) || {}) })),
  };
}

const lerCorpo = (corpo) => {
  if (typeof corpo === 'string') { try { return JSON.parse(corpo); } catch { return null; } }
  return corpo && typeof corpo === 'object' ? corpo : null;
};

/** As ações do painel. Chamado pelo executarAssinatura quando a ação começa com "admin-". */
export async function executarAdmin({ metodo = 'GET', acao = '', cabecalhos = {}, corpo = null } = {}, deps = {}) {
  const env = deps.env || process.env;
  const fetchFn = deps.fetch || globalThis.fetch;
  const agora = deps.agora ? deps.agora() : new Date();
  const b = banco(env, fetchFn);

  // "Sou administrador?" (26/11/2026): o site só mostra o "Ver como" a quem o servidor confirma aqui. Nunca erro:
  // sem token, sem banco, token inválido ou falha na conferência, a resposta é sempre { admin: false }, sem dizer
  // por quê, e nada além do booleano sai daqui.
  if (acao === 'admin-eu') {
    let admin = false;
    const tk = texto(cabecalhos.authorization || cabecalhos.Authorization).replace(/^Bearer\s+/i, '');
    if (b && tk) {
      try {
        const u = await usuarioDoToken(env, fetchFn, tk);
        admin = Boolean(u?.confirmado && u.email && (adminsFixos(env).has(u.email) || await b.ehAdmin(u.email)));
      } catch { admin = false; }
    }
    return { status: 200, cache: 'private, no-store', corpo: { admin } };
  }

  if (!b) return { status: 503, corpo: { erro: 'O banco do site não está configurado (falta MEUPRISMA_SUPABASE_SERVICE).' } };

  const token = texto(cabecalhos.authorization || cabecalhos.Authorization).replace(/^Bearer\s+/i, '');
  if (!token) return { status: 401, corpo: { erro: 'entre na conta' } };
  let usuario;
  try { usuario = await usuarioDoToken(env, fetchFn, token); } catch { usuario = null; }
  if (!usuario) return { status: 401, corpo: { erro: 'sessão inválida' } };
  const fixos = adminsFixos(env);
  let admin = false;
  try { admin = usuario.confirmado && usuario.email && (fixos.has(usuario.email) || await b.ehAdmin(usuario.email)); } catch (e) {
    console.error(`admin: falha ao conferir o administrador (${e.message})`);
    return { status: 502, corpo: { erro: 'Falha do servidor ao conferir o acesso. Tente de novo em instantes.' } };
  }
  if (!admin) return { status: 403, corpo: { erro: 'Esta página é só para os administradores do site.' } };
  const por = usuario.email;

  try {
    if (acao === 'admin-usuarios') {
      if (metodo !== 'GET') return { status: 405, corpo: { erro: 'use GET' } };
      const [contas, linhas, admins] = await Promise.all([b.contas(), b.assinaturas(), b.admins()]);
      return { status: 200, corpo: { eu: por, agora: agora.toISOString(), ...montarPainel(contas, linhas, admins, fixos, agora) } };
    }
    if (metodo !== 'POST') return { status: 405, corpo: { erro: 'use POST' } };
    const d = lerCorpo(corpo);
    if (!d) return { status: 422, corpo: { erro: 'corpo inválido' } };

    if (acao === 'admin-conceder') {
      const email = texto(d.email).toLowerCase();
      const userId = UUID.test(texto(d.userId)) ? texto(d.userId).toLowerCase() : null;
      if (!EMAIL.test(email)) return { status: 422, corpo: { erro: 'E-mail inválido.' } };
      if (!PLANOS.has(d.plano)) return { status: 422, corpo: { erro: 'Plano inválido.' } };
      const ate = fimDoDia(d.ate);
      if (ate === undefined) return { status: 422, corpo: { erro: 'Data inválida.' } };
      if (ate && new Date(ate) <= agora) return { status: 422, corpo: { erro: 'A data final já passou.' } };
      const id = `cortesia-${crypto.randomUUID()}`;
      await b.inserir('assinaturas', {
        guru_id: id, guru_ids: [], email, user_id: userId, plano: d.plano, status: 'cortesia', ate,
        origem: 'manual', nota: texto(d.nota).slice(0, 300) || null, por,
        produto: { nome: 'Cortesia' }, criado_em: agora.toISOString(), atualizado_em: agora.toISOString(),
      });
      console.log(`admin: ${por} deu ${d.plano} a ${email}${ate ? ` até ${ate.slice(0, 10)}` : ''}`);
      return { status: 200, corpo: { ok: true, guruId: id } };
    }

    if (acao === 'admin-encerrar' || acao === 'admin-bloquear') {
      const guruId = texto(d.guruId);
      if (!GURU_ID.test(guruId)) return { status: 422, corpo: { erro: 'Assinatura inválida.' } };
      const l = await b.linha(guruId);
      if (!l) return { status: 404, corpo: { erro: 'Assinatura não encontrada.' } };
      if (acao === 'admin-encerrar') {
        if (l.origem !== 'manual') return { status: 422, corpo: { erro: 'Assinatura da Guru não se encerra daqui: bloqueie o acesso ou cancele na Guru.' } };
        await b.alterar(guruId, { status: 'revogada', ate: agora.toISOString(), por, atualizado_em: agora.toISOString() });
        console.log(`admin: ${por} encerrou a cortesia de ${l.email}`);
        return { status: 200, corpo: { ok: true } };
      }
      const bloquear = d.bloquear !== false;
      await b.alterar(guruId, { bloqueada: bloquear, por, atualizado_em: agora.toISOString() });
      console.log(`admin: ${por} ${bloquear ? 'bloqueou' : 'desbloqueou'} ${l.email}`);
      return { status: 200, corpo: { ok: true } };
    }

    if (acao === 'admin-admins') {
      const email = texto(d.email).toLowerCase();
      if (!EMAIL.test(email)) return { status: 422, corpo: { erro: 'E-mail inválido.' } };
      if (d.remover) {
        if (fixos.has(email)) return { status: 422, corpo: { erro: 'Este administrador é fixo (variável MEUPRISMA_ADMINS) e não sai pela tela.' } };
        if (email === por) return { status: 422, corpo: { erro: 'Você não pode tirar o seu próprio acesso.' } };
        await b.tirarAdmin(email);
        return { status: 200, corpo: { ok: true } };
      }
      if (await b.ehAdmin(email)) return { status: 200, corpo: { ok: true } };
      await b.inserir('site_admins', { email, por, criado_em: agora.toISOString() });
      return { status: 200, corpo: { ok: true } };
    }
  } catch (e) {
    console.error(`admin: ${acao} falhou (${e.message})`);
    return { status: 502, corpo: { erro: 'O banco do site não respondeu. Tente de novo.' } };
  }
  return { status: 404, corpo: { erro: 'ação desconhecida' } };
}
