// Regras do ranking "Mais baratas contra a própria história" (tela #/valor): leitura e gravação.
//
//   GET ?acao=valor-regras   { regras, carimbo, podeEditar, historico }
//   POST ?acao=valor-regras  { regras, carimbo, motivo } -> grava se ninguém gravou depois da leitura
// (em produção por /api/data?acao=...; no server.js também)
//
// Onde mora: linha `valor:regras` do `sx_base`, { versao, regras, historico, salvoEm }. A gravação
// é condicionada ao carimbo lido (PATCH atualizado_em=eq.<lido>), como o rascunho do Guia: quem leu
// antes de outra gravação não a desfaz, recebe 409 e recarrega. Sem nada gravado vale
// `regrasPadrao()` (app/js/valor-regras.js), que traz os cortes e vereditos do estudo de 12/11.
// Sem Supabase (servidor local), data/valor-regras.json.
//
// Acesso: ver é a área `ativo` (a mesma de Ações); editar é de quem edita o Guia (`guiaEditar`) ou
// administrador, porque corte e veredito são julgamento da equipe de research. O nome de quem
// grava sai do token conferido, nunca do corpo do pedido.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { acessoDe } from './_permissoes.js';
import { regrasPadrao, normalizarRegras, errosDasRegras, diferencasDeRegras } from '../app/js/valor-regras.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = 'valor:regras';
const HISTORICO_MAXIMO = 200;
const TEMPO_DO_BANCO = 15000;
const MSG_CONFLITO = 'As regras foram alteradas em outra sessão. Recarregue a página.';

const arquivoLocal = () => path.join(process.env.VALOR_DIR || path.join(RAIZ, 'data'), 'valor-regras.json');
const nuvem = () => !process.env.VALOR_DIR && !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const conflito = () => Object.assign(new Error(MSG_CONFLITO), { status: 409 });
const falhaDoBanco = (m) => Object.assign(new Error(m), { status: 502 });
const cabecalho = (extra = {}) => ({
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
  ...extra,
});
const noBanco = (consulta) => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${consulta}`;
const carimboDepois = (lido) => new Date(Math.max(Date.now(), (Date.parse(lido || '') || 0) + 1)).toISOString();

const vazio = () => ({ versao: 1, regras: null, historico: [], salvoEm: null });

/** Documento guardado e o carimbo com que foi lido (null = ainda não existe). */
async function ler() {
  if (nuvem()) {
    const r = await fetch(noBanco(`id=eq.${encodeURIComponent(ID)}&select=payload,atualizado_em`), {
      headers: cabecalho(), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
    });
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao ler as regras do ranking.`);
    const linha = (await r.json())?.[0] || null;
    return { doc: { ...vazio(), ...(linha?.payload || {}) }, carimbo: linha ? linha.atualizado_em : null };
  }
  let st = null;
  try { st = fs.statSync(arquivoLocal()); } catch { return { doc: vazio(), carimbo: null }; }
  let dados = null;
  try { dados = JSON.parse(fs.readFileSync(arquivoLocal(), 'utf8')); } catch { dados = null; }
  return { doc: { ...vazio(), ...(dados || {}) }, carimbo: `${st.mtimeMs}|${st.size}` };
}

async function gravar(doc, carimbo) {
  if (nuvem()) {
    const linha = { id: ID, payload: doc, atualizado_em: carimboDepois(carimbo) };
    const r = carimbo
      ? await fetch(noBanco(`id=eq.${encodeURIComponent(ID)}&atualizado_em=eq.${encodeURIComponent(carimbo)}`), {
        method: 'PATCH', headers: cabecalho({ Prefer: 'return=representation' }), body: JSON.stringify(linha), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
      })
      // Primeira gravação INSERE, sem merge: quem chegar junto leva 409 do banco.
      : await fetch(noBanco(''), {
        method: 'POST', headers: cabecalho({ Prefer: 'return=representation' }), body: JSON.stringify(linha), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
      });
    if (r.status === 409) throw conflito();
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao gravar as regras do ranking.`);
    const gravadas = await r.json().catch(() => []);
    if (!Array.isArray(gravadas) || !gravadas.length) throw conflito();
    return gravadas[0].atualizado_em || linha.atualizado_em;
  }
  if (process.env.VERCEL) throw Object.assign(new Error('O banco das regras não está configurado neste servidor.'), { status: 503 });
  let atual = null;
  try { const st = fs.statSync(arquivoLocal()); atual = `${st.mtimeMs}|${st.size}`; } catch { atual = null; }
  if (atual !== carimbo) throw conflito();
  fs.mkdirSync(path.dirname(arquivoLocal()), { recursive: true });
  fs.writeFileSync(`${arquivoLocal()}.tmp`, JSON.stringify(doc, null, 2));
  fs.renameSync(`${arquivoLocal()}.tmp`, arquivoLocal());
  const st = fs.statSync(arquivoLocal());
  return `${st.mtimeMs}|${st.size}`;
}

/** Quem pede e o que pode. Sem login configurado (servidor local), quem grava assina "preview". */
async function quemPede(token) {
  if (!autenticacaoConfigurada()) return { por: 'preview', podeEditar: true };
  const usuario = await usuarioDoToken(token);
  if (!usuario) return { erro: { status: 401, body: { erro: 'Faça login no Prisma.', precisaLogin: true } } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (e) { return { erro: { status: 502, body: { erro: e.message } } }; }
  if (acesso.bloqueado) return { erro: { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.' } } };
  const todas = !!(acesso.admin || acesso.fixo);
  if (!todas && !acesso.areas?.ativo) return { erro: { status: 403, body: { erro: 'Você não tem acesso a esta área do Prisma.', semAcesso: 'ativo' } } };
  return { por: usuario.email || usuario.id, podeEditar: todas || !!acesso.areas?.guiaEditar };
}

const resposta = (doc, carimbo, quem) => ({
  status: 200,
  body: {
    regras: normalizarRegras(doc.regras || regrasPadrao()),
    padrao: !doc.regras,
    carimbo,
    salvoEm: doc.salvoEm || null,
    podeEditar: quem.podeEditar,
    historico: (doc.historico || []).slice(-30).reverse(),
  },
});

export async function executarValorRegras({ method = 'GET', body = null, token = null } = {}) {
  const quem = await quemPede(token);
  if (quem.erro) return quem.erro;
  try {
    if (method === 'GET') {
      const { doc, carimbo } = await ler();
      return resposta(doc, carimbo, quem);
    }
    if (method !== 'POST') return { status: 405, body: { erro: 'Método não permitido' } };
    if (!quem.podeEditar) return { status: 403, body: { erro: 'Só quem edita o Guia de Ações muda as regras do ranking.' } };
    const pedidas = body?.regras;
    const erros = errosDasRegras(pedidas);
    if (erros.length) return { status: 400, body: { erro: erros.join(' '), erros } };
    const { doc, carimbo } = await ler();
    if ((body?.carimbo ?? null) !== carimbo) throw conflito();
    const antes = normalizarRegras(doc.regras || regrasPadrao());
    const depois = normalizarRegras(pedidas);
    const mudou = diferencasDeRegras(antes, depois);
    if (!mudou.length) return resposta(doc, carimbo, quem);
    const agora = new Date().toISOString();
    // Veredito e corte de papel ganham data e autor na hora de gravar, nunca pelo corpo do pedido.
    // O que não mudou guarda a data e a origem que já tinha (o pedido não reescreve autoria).
    const carimbar = (e, x, mudou) => {
      for (const k of ['em', 'por', 'origem']) delete e[k];
      if (mudou) { e.em = agora.slice(0, 10); e.por = quem.por; return; }
      for (const k of ['em', 'por', 'origem']) if (x?.[k]) e[k] = x[k];
    };
    for (const [t, e] of Object.entries(depois.papeis)) {
      const x = antes.papeis[t];
      carimbar(e, x, !x || e.veredito !== x.veredito || e.corte !== x.corte || e.mediana !== x.mediana || e.nota !== x.nota);
    }
    for (const [t, e] of Object.entries(depois.fora)) {
      const x = antes.fora[t];
      carimbar(e, x, !x || x.motivo !== e.motivo);
    }
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim().slice(0, 300) : '';
    const novo = {
      versao: 1,
      regras: depois,
      historico: [...(doc.historico || []), { em: agora, por: quem.por, motivo, mudou }].slice(-HISTORICO_MAXIMO),
      salvoEm: agora,
    };
    const carimboNovo = await gravar(novo, carimbo);
    return resposta(novo, carimboNovo, quem);
  } catch (erro) {
    return { status: erro.status || 500, body: { erro: erro.message } };
  }
}
