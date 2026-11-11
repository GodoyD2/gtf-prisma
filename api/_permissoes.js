// Permissões por login: quem entra, em quais carteiras, se edita, e quais áreas vê.
//
// Mora numa linha própria do `sx_base` (`id='permissoes'`), ou em data/permissoes.json
// no servidor local sem Supabase. Toda decisão é tomada AQUI, no servidor, a partir do
// usuário do token conferido no Supabase Auth: esconder item do menu é conforto, o que
// barra é o endpoint. Quem não está na lista recebe o `padrao`.
//
// O padrão inicial é o comportamento de antes (tudo liberado e editável), para o deploy
// não trancar ninguém do lado de fora. Quem restringe é o administrador, pela tela Acessos.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVO = path.join(RAIZ, 'data', 'permissoes.json');

/*
 * Administrador fixo: não sai da lista nem pela tela. Sem isso, um clique errado na
 * própria linha trancaria a única pessoa capaz de destrancar.
 */
export const ADMINS_FIXOS = ['asouza@brazilwealth.com.br'];

/** Áreas da plataforma. A chave é o que vai em `abas` e no `data-aba` do menu. */
export const AREAS = {
  carteiras: 'Carteiras compartilhadas',
  ativo: 'Ações e research (Ações, Busca avançada, Setores, Comparador)',
  noticias: 'Notícias',
  gerador: 'Assessoria (gerador de carteiras)',
  simulador: 'Simulador',
  tradeIdeas: 'Trade Ideas',
  bw: 'Brazil Wealth (painel macro e Carta Macro)',
  guia: 'Guia de Ações (ver as edições publicadas)',
  guiaEditar: 'Guia de Ações (editar o rascunho)',
  guiaPublicar: 'Guia de Ações (publicar a edição)',
};

/*
 * Áreas que nascem FECHADAS. O padrão das outras é liberado para o deploy não trancar ninguém;
 * estas são novas e restritas (o comitê da BW, o trabalho da equipe no Guia), e um padrão
 * liberado as abriria para todo login que já existe.
 */
const FECHADAS = new Set(['bw', 'guia', 'guiaEditar', 'guiaPublicar']);

export const PADRAO_INICIAL = {
  bloqueado: false,
  admin: false,
  // 'todas' ou lista de ids de carteira compartilhada.
  carteiras: 'todas',
  // Edita as carteiras que vê (transações, nome, exclusão).
  editar: true,
  // Cria carteira compartilhada nova.
  criar: true,
  areas: Object.fromEntries(Object.keys(AREAS).map((a) => [a, !FECHADAS.has(a)])),
};

/** Entradas que a tela Acessos pode fixar. Administrador não é perfil: é a chave `admin`. */
export const PERFIS = ['cliente', 'equipe'];

/**
 * Por qual entrada o login começa: 'admin', 'cliente' ou 'equipe'. O perfil gravado manda;
 * sem ele, cliente é o login com carteira de entrada e sem edição, e o resto é equipe.
 * Só desenho: a barreira continua sendo a regra de áreas e carteiras.
 */
export function perfilDe(r) {
  if (!r) return 'equipe';
  if (r.admin) return 'admin';
  if (PERFIS.includes(r.perfil)) return r.perfil;
  return r.inicial && r.editar === false ? 'cliente' : 'equipe';
}

const vazio = () => ({ versao: 1, padrao: PADRAO_INICIAL, usuarios: {} });
const normalizarEmail = (e) => String(e || '').trim().toLowerCase();
const supabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const cabecalho = () => ({
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
});

let memoria = null;
let lidoEm = 0;
const VALIDADE = 30 * 1000;

export function esquecerPermissoes() { memoria = null; lidoEm = 0; }

export async function lerPermissoes() {
  if (memoria && Date.now() - lidoEm < VALIDADE) return memoria;
  let dados = null;
  if (supabase()) {
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.permissoes&select=payload`, { headers: cabecalho() });
    // Falha de leitura NÃO vira "padrão liberado": sem a lista, não há como saber quem está bloqueado.
    if (!r.ok) throw new Error(`Supabase HTTP ${r.status} nas permissões`);
    dados = (await r.json())?.[0]?.payload || null;
  } else {
    try { dados = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')); } catch { dados = null; }
  }
  memoria = { ...vazio(), ...(dados || {}) };
  lidoEm = Date.now();
  return memoria;
}

export async function gravarPermissoes(dados) {
  const limpo = validar(dados);
  if (supabase()) {
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?on_conflict=id`, {
      method: 'POST',
      headers: { ...cabecalho(), Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 'permissoes', payload: limpo, atualizado_em: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error(`Supabase HTTP ${r.status} ao gravar permissões`);
  } else {
    fs.mkdirSync(path.dirname(ARQUIVO), { recursive: true });
    fs.writeFileSync(`${ARQUIVO}.tmp`, JSON.stringify(limpo, null, 2));
    fs.renameSync(`${ARQUIVO}.tmp`, ARQUIVO);
  }
  memoria = limpo;
  lidoEm = Date.now();
  return limpo;
}

/** Só os campos conhecidos, com o tipo certo: o corpo vem do navegador. */
function regra(bruta, base = PADRAO_INICIAL) {
  const r = bruta && typeof bruta === 'object' ? bruta : {};
  const areas = {};
  for (const a of Object.keys(AREAS)) areas[a] = typeof r.areas?.[a] === 'boolean' ? r.areas[a] : base.areas[a];
  const carteiras = r.carteiras === 'todas' ? 'todas'
    : Array.isArray(r.carteiras) ? [...new Set(r.carteiras.map(String).filter(Boolean))].slice(0, 500) : base.carteiras;
  return {
    bloqueado: typeof r.bloqueado === 'boolean' ? r.bloqueado : base.bloqueado,
    admin: typeof r.admin === 'boolean' ? r.admin : base.admin,
    carteiras,
    editar: typeof r.editar === 'boolean' ? r.editar : base.editar,
    criar: typeof r.criar === 'boolean' ? r.criar : base.criar,
    // Carteira em que o login cai ao entrar no site (opcional). Só um id; se ele não
    // puder ver essa carteira, a entrada ignora e segue o caminho de sempre.
    inicial: typeof r.inicial === 'string' && r.inicial ? r.inicial.slice(0, 120) : (r.inicial === null ? null : base.inicial ?? null),
    // Entrada escolhida na tela Acessos: 'cliente' ou 'equipe'. Sem escolha (null), vale a regra
    // automática (`perfilDe`): cliente é quem tem carteira de entrada e não edita.
    perfil: PERFIS.includes(r.perfil) ? r.perfil : (r.perfil === null ? null : (PERFIS.includes(base.perfil) ? base.perfil : null)),
    areas,
  };
}

function validar(dados) {
  const padrao = { ...regra(dados?.padrao), admin: false, bloqueado: !!dados?.padrao?.bloqueado };
  const usuarios = {};
  for (const [email, r] of Object.entries(dados?.usuarios || {})) {
    const e = normalizarEmail(email);
    if (!e || !e.includes('@')) continue;
    usuarios[e] = regra(r, padrao);
  }
  return { versao: 1, padrao, usuarios, atualizadoEm: new Date().toISOString() };
}

/** Permissão efetiva de um usuário (objeto do Supabase Auth: { id, email }). */
export async function acessoDe(usuario) {
  // Servidor local sem login: não há usuário para restringir.
  if (!usuario) return { ...PADRAO_INICIAL, admin: true, local: true };
  const dados = await lerPermissoes();
  const email = normalizarEmail(usuario.email);
  if (ADMINS_FIXOS.includes(email)) {
    return { ...PADRAO_INICIAL, admin: true, fixo: true, email };
  }
  const propria = dados.usuarios?.[email];
  const efetiva = propria ? regra(propria, dados.padrao) : regra(dados.padrao);
  // Administrador vê e edita tudo: a regra dele é a da tela, não a da lista.
  if (efetiva.admin && !efetiva.bloqueado) return { ...PADRAO_INICIAL, admin: true, email, inicial: efetiva.inicial ?? null };
  return { ...efetiva, email, doPadrao: !propria };
}

export function podeVerCarteira(acesso, id) {
  if (!acesso?.areas?.carteiras) return false;
  return acesso.carteiras === 'todas' || (Array.isArray(acesso.carteiras) && acesso.carteiras.includes(id));
}

export function podeEditarCarteira(acesso, id) {
  return !!acesso?.editar && podeVerCarteira(acesso, id);
}

/** Abas que o cliente usa para montar o menu. Dica de navegação, não controle. */
export function abasDo(acesso) {
  const abas = {};
  for (const a of Object.keys(AREAS)) abas[a] = !acesso?.bloqueado && (!!acesso?.admin || !!acesso?.areas?.[a]);
  // Quem edita ou publica o Guia também o vê (api/_guia.js decide igual): o item do menu é `guia`.
  abas.guia = abas.guia || abas.guiaEditar || abas.guiaPublicar;
  abas.acessos = !!acesso?.admin;
  return abas;
}

/**
 * Barreira de área para os endpoints. Devolve null quando passa, ou a resposta pronta.
 * `usuarioDoToken` e `autenticacaoConfigurada` vêm de fora para não criar import circular.
 */
export async function barrarArea({ token, area, usuarioDoToken, autenticacaoConfigurada }) {
  if (!autenticacaoConfigurada()) return null;
  const usuario = await usuarioDoToken(token);
  if (!usuario) return { status: 401, body: { erro: 'Faça login no Prisma.', precisaLogin: true } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (e) { return { status: 502, body: { erro: e.message } }; }
  if (acesso.bloqueado) return { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.' } };
  if (area && !acesso.admin && !acesso.areas?.[area]) return { status: 403, body: { erro: 'Você não tem acesso a esta área do Prisma.', semAcesso: area } };
  return null;
}

/** Lista de usuários do Supabase Auth para a tela de acessos (só admin chama). */
export async function listarUsuariosDoAuth() {
  if (!supabase()) return [];
  const saida = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/users?page=${pagina}&per_page=200`, { headers: cabecalho() });
    if (!r.ok) throw new Error(`Supabase Auth HTTP ${r.status}`);
    const lista = (await r.json())?.users || [];
    for (const u of lista) {
      saida.push({ id: u.id, email: normalizarEmail(u.email), criadoEm: u.created_at || null, ultimoAcesso: u.last_sign_in_at || null });
    }
    if (lista.length < 200) break;
  }
  return saida.filter((u) => u.email).sort((a, b) => a.email.localeCompare(b.email));
}
