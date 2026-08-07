// Autenticação por email e senha, contra o Supabase Auth.
//
// Fala direto com a API REST do Supabase em vez de trazer o supabase-js: são
// três chamadas, e o projeto vive de não ter dependência.
//
// As contas ficam no projeto Supabase "sextante", criado só para este painel.
// Novo usuário se cria em Authentication > Users, no painel do Supabase.

const CHAVE_SESSAO = 'prisma.sessao.v1';

let config = null;      // { supabaseUrl, supabaseAnonKey }
let sessao = null;      // { access_token, refresh_token, expira_em, usuario }

function carregarSessao() {
  try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null'); } catch { return null; }
}

function guardarSessao(nova) {
  sessao = nova;
  try {
    if (nova) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(nova));
    else localStorage.removeItem(CHAVE_SESSAO);
  } catch { /* navegador sem espaço */ }
}

function daResposta(corpo) {
  if (!corpo?.access_token) return null;
  return {
    access_token: corpo.access_token,
    refresh_token: corpo.refresh_token,
    // 60s de folga: melhor renovar cedo do que levar 401 no meio de uma tela.
    expira_em: Date.now() + Math.max(0, (corpo.expires_in || 3600) - 60) * 1000,
    usuario: { id: corpo.user?.id, email: corpo.user?.email },
  };
}

export function configurar(estado) {
  config = estado?.supabaseUrl && estado?.supabaseAnonKey
    ? { url: estado.supabaseUrl, chave: estado.supabaseAnonKey }
    : null;
  sessao = carregarSessao();
  return !!config;
}

export function exigeLogin() { return !!config; }
export function usuario() { return sessao?.usuario || null; }

async function chamar(caminho, corpo) {
  const resposta = await fetch(`${config.url}/auth/v1/${caminho}`, {
    method: 'POST',
    headers: { apikey: config.chave, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = new Error(dados.error_description || dados.msg || dados.message || `HTTP ${resposta.status}`);
    erro.status = resposta.status;
    throw erro;
  }
  return dados;
}

export async function entrar(email, senha) {
  if (!config) throw new Error('Login não está configurado neste ambiente.');
  const dados = await chamar('token?grant_type=password', { email: email.trim(), password: senha });
  const nova = daResposta(dados);
  if (!nova) throw new Error('O Supabase não devolveu sessão.');
  guardarSessao(nova);
  return nova.usuario;
}

export async function sair() {
  if (config && sessao?.access_token) {
    try {
      await fetch(`${config.url}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: config.chave, Authorization: `Bearer ${sessao.access_token}` },
      });
    } catch { /* a sessão local some de qualquer jeito */ }
  }
  guardarSessao(null);
}

/** Token válido, renovando quando está perto de vencer. null se não há sessão. */
export async function token() {
  if (!config || !sessao) return null;
  if (Date.now() < sessao.expira_em) return sessao.access_token;

  if (!sessao.refresh_token) { guardarSessao(null); return null; }
  try {
    const dados = await chamar('token?grant_type=refresh_token', { refresh_token: sessao.refresh_token });
    const nova = daResposta(dados);
    if (!nova) throw new Error('sem sessão');
    guardarSessao(nova);
    return nova.access_token;
  } catch {
    guardarSessao(null);
    return null;
  }
}

/** Cabeçalho pronto para as chamadas de dados. Vazio quando não há login. */
export async function cabecalho() {
  const t = await token();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

export async function temSessaoValida() {
  return !!(await token());
}
