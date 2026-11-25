// Avisos das Trade Ideas: o que mudou em cada operação desde a última conferência, e o envio ao Slack.
//
// O acompanhamento continua sendo o da tela (montarTradeIdea e itemDoPlacar, de app/js/trade-ideas.js): este
// módulo NÃO decide desfecho, só compara a foto de cada operação com a foto guardada e transforma a diferença
// em aviso. Por isso o aviso nunca traz um número que a tela não mostra.
//
// Avisos:
//   entrada     operação nova (cadastrada na tela, com data até hoje)
//   perna       num long e short, uma das pontas saiu (stop ou alvo) e a outra segue aberta
//   encerrada   a operação terminou: stop, alvo 1, alvo 2 ou encerramento pela mesa. Leva o relatório final
//   ajuste      operação já encerrada cujo resultado mudou (a mesa registrou a saída real, por exemplo)
//   correcao    o fechamento oficial não confirmou um aviso dado pelo último negócio do dia
//   reaberta    a mesa reabriu a operação
//   niveis      entrada, alvo ou stop alterados numa operação aberta
//   removida    a operação foi excluída
//
// Duas pontas chamam `processarAvisos`:
//   - a gravação da tela (gravarTradeIdeasComAvisos), sem olhar preço: só o que sai do cadastro (operação
//     nova, encerramento registrado pela mesa, reabertura, níveis, exclusão);
//   - as rodadas do Mac (scripts/trade-avisos.mjs), com o preço: também stop e alvos pelo fechamento.
// A foto e o registro moram na linha `trade-ideas:avisos` do sx_base, gravada condicionada ao carimbo lido.
// Nunca dentro da linha `trade-ideas`: a tela regrava aquela inteira, e uma aba aberta apagaria o registro.
//
// Slack: SLACK_TRADE_IDEAS_WEBHOOK (webhook de entrada do canal). Sem a variável nada é enviado: o aviso fica
// registrado como "desligado" e NÃO é enviado depois, quando a variável aparecer.

import fs from 'node:fs';
import path from 'node:path';
import { montarTradeIdea, itemDoPlacar, nomeDaOperacao, ROTULO_ESTADO } from '../app/js/trade-ideas.js';
import * as fmt from '../app/js/fmt.js';
import { gravarTradeIdeas, lerTradeIdeas, lerHistoricoLocal, DATA_DIR } from './_core.js';

export const LINHA = 'trade-ideas:avisos';
const VERSAO = 1;
/** Operação cadastrada com data mais velha que isto entra calada: é lançamento retroativo, não entrada. */
export const DIAS_DE_ENTRADA = 7;
/** Aviso que não saiu em tantas horas não sai mais (Slack fora do ar, variável posta dias depois). */
export const HORAS_DE_VALIDADE = 24;
const TENTATIVAS = 5;
const GUARDADOS = 400;

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const arred = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);
const brl = (x) => (fin(x) ? `R$ ${fmt.numero(x, 2)}` : '–');
const pct = (x) => (fin(x) ? fmt.pct(x, 1) : '–');
const dia = (iso) => (iso ? fmt.data(iso) : '–');
const somaDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// ------------------------------------------------------------------ fotos

/** O que o cadastro diz da operação, sem preço nenhum. */
function cadastroDe(ideia) {
  return {
    data: ideia.data || null,
    pernas: (ideia.pernas || []).map((p) => ({
      ticker: String(p.ticker || '').toUpperCase(),
      lado: p.lado === 'venda' ? 'venda' : 'compra',
      entrada: fin(p.entrada) ? p.entrada : null,
      alvo1: fin(p.alvo1) ? p.alvo1 : null,
      alvo2: fin(p.alvo2) ? p.alvo2 : null,
      stop: fin(p.stop) ? p.stop : null,
      fechada: !!p.fechamento?.dt,
      mantida: !!p.manterAberta,
    })),
    resultado: fin(ideia.resultado?.retorno),
  };
}

// A tela salva operação pela metade: só é operação, para avisar, com entrada, stop e alvo 1 em todas as pontas.
const completa = (cad) => !!cad.data && cad.pernas.length > 0 && cad.pernas.every((p) => p.ticker && fin(p.entrada) && fin(p.stop) && fin(p.alvo1));
const registrada = (cad) => cad.resultado || (cad.pernas.length > 0 && cad.pernas.every((p) => p.fechada));
const mantida = (cad) => !registrada(cad) && cad.pernas.some((p) => p.mantida);

/** A situação da operação como a tela a mostra. */
function situacaoDe(ideia, series, preliminarEm) {
  const d = montarTradeIdea(ideia, series || {});
  const item = itemDoPlacar(d);
  const pernas = d.pernas.map((p) => ({
    ticker: p.ticker,
    estado: p.situacao?.estado || 'aberta',
    dt: p.situacao?.dt || null,
    preco: fin(p.situacao?.preco) ? p.situacao.preco : null,
    retorno: arred(p.situacao?.retorno),
    registrada: !!p.situacao?.registrado,
    preliminar: !!preliminarEm && !p.situacao?.registrado && p.situacao?.estado !== 'aberta' && p.situacao?.dt === preliminarEm,
  }));
  const fechadas = pernas.filter((p) => p.estado !== 'aberta');
  return {
    aberta: item.aberta,
    estado: item.estado,
    saida: item.saida,
    valor: arred(item.valor),
    dias: item.dias,
    estimada: item.estimada,
    // Decidida pelo último negócio de hoje, antes de a B3 publicar o fechamento.
    preliminar: fechadas.some((p) => p.preliminar),
    pernas,
    d,
  };
}

const semMontagem = (s) => { if (!s) return s; const { d, ...resto } = s; return resto; };

/** Até onde vai a série dos papéis da operação (a mais curta manda). */
function serieAte(cad, series) {
  let ate = null;
  for (const p of cad.pernas) {
    const d = series?.[p.ticker]?.d;
    const fim = d?.length ? d[d.length - 1] : null;
    if (!fim) return null;
    if (!ate || fim < ate) ate = fim;
  }
  return ate;
}

// ------------------------------------------------------------------ textos

function linhaDeNiveis(p, numeros) {
  const n = numeros || {};
  const parte = (rotulo, valor, r) => (fin(valor) ? `${rotulo} ${brl(valor)}${fin(r) ? ` (${pct(r)})` : ''}` : null);
  return [
    `Entrada ${brl(p.entrada)}`,
    parte('Alvo 1', p.alvo1, n.aoAlvo1),
    parte('Alvo 2', p.alvo2, n.aoAlvo2),
    parte('Stop', p.stop, n.aoStop),
    fin(n.payoff) ? `Payoff ${fmt.numero(n.payoff, 1)}` : null,
  ].filter(Boolean).join(' · ');
}

function blocoDasPernas(d) {
  return d.pernas.map((p) => `• ${d.ehLongShort ? `${p.numeros.compra ? 'Compra' : 'Venda'} de ${p.ticker}: ` : ''}${linhaDeNiveis(p, p.numeros)}`).join('\n');
}

const ROTULO_SAIDA = { stop: 'Stop acionado', alvo1: 'Alvo 1 atingido', alvo2: 'Alvo 2 atingido', manual: 'Encerrada pela mesa' };

function saidaDaPerna(p, sit) {
  if (sit.estado === 'aberta') return `${p.ticker}: segue aberta`;
  const como = sit.registrada ? 'registro da mesa' : sit.preliminar ? 'último negócio do dia' : 'fechamento do pregão';
  return `${p.ticker}: ${ROTULO_SAIDA[sit.estado] || 'saída'} em ${dia(sit.dt)}${fin(sit.preco) ? ` a ${brl(sit.preco)}` : ''}${fin(sit.retorno) ? ` (${pct(sit.retorno)})` : ''}, ${como}`;
}

function ressalvas(s) {
  const r = [];
  if (s.preliminar) r.push('Pelo último negócio de hoje na B3; confirma com o fechamento oficial, à noite.');
  else if (s.estimada) r.push('Saída estimada pelo fechamento do pregão em que o nível foi rompido; vale o registro da mesa quando houver.');
  return r.length ? `\n_${r.join(' ')}_` : '';
}

function relatorio(s) {
  const { d } = s;
  const linhas = [
    '*Relatório da operação*',
    `• Recomendação de ${dia(d.data)}${d.analista ? `, ${d.analista}` : ''}`,
    blocoDasPernas(d),
    ...d.pernas.map((p, i) => `• ${saidaDaPerna(p, s.pernas[i])}`),
    `• Resultado${d.ehLongShort ? ' do conjunto' : ''}: *${pct(s.valor)}*${fin(s.dias) ? ` em ${s.dias} ${s.dias === 1 ? 'pregão' : 'pregões'}` : ''}`,
    '• Resultado bruto, antes de corretagem e do aluguel das posições vendidas.',
  ];
  return linhas.join('\n');
}

function textoDe(tipo, s, extra = {}) {
  const nome = nomeDaOperacao(s.d);
  const link = extra.link ? `\n<${extra.link}|Abrir no Prisma>` : '';
  if (tipo === 'entrada') return `*Nova operação* · ${nome}\nRecomendação de ${dia(s.d.data)}${s.d.perfil ? ` · perfil ${s.d.perfil}` : ''}\n${blocoDasPernas(s.d)}${link}`;
  if (tipo === 'perna') return `*${ROTULO_SAIDA[extra.perna.estado] || 'Saída'} em uma ponta* · ${nome}\n• ${saidaDaPerna(extra.perna, extra.perna)}\nA outra ponta segue aberta.${ressalvas(s)}${link}`;
  // Pontas com desfechos diferentes: o título não escolhe um deles, o relatório mostra os dois.
  const titulo = new Set(s.pernas.map((p) => p.estado)).size > 1 && !s.d.resultado ? 'Operação encerrada' : (ROTULO_SAIDA[s.estado] || 'Operação encerrada');
  if (tipo === 'encerrada') return `*${titulo}* · ${nome}\n${relatorio(s)}${ressalvas(s)}${link}`;
  if (tipo === 'ajuste') return `*Resultado atualizado* · ${nome}\nAntes: ${ROTULO_ESTADO[extra.antes.estado] || 'encerrada'}, ${pct(extra.antes.valor)}.\n${relatorio(s)}${ressalvas(s)}${link}`;
  if (tipo === 'correcao') return `*Correção* · ${nome}\n${extra.antes.preliminar ? 'O fechamento oficial da B3 não confirmou o aviso anterior' : 'A conferência de hoje não vê mais o nível rompido do aviso anterior, porque os níveis ou a série de preço mudaram'} (${(ROTULO_SAIDA[extra.antes.estado] || 'saída').toLowerCase()}). A operação segue aberta${fin(s.valor) ? `, com ${pct(s.valor)} até ${dia(s.pernas[0]?.dt)}` : ''}.${link}`;
  if (tipo === 'reaberta') return `*Operação reaberta pela mesa* · ${nome}\n${extra.mantida ? 'O acompanhamento automático fica suspenso nela até a mesa registrar a saída ou religá-lo.' : 'O acompanhamento automático voltou a valer.'}${link}`;
  if (tipo === 'niveis') return `*Níveis alterados* · ${nome}\n${extra.mudancas.map((m) => `• ${m}`).join('\n')}${link}`;
  return '';
}

function mudancasDeNivel(antes, agora) {
  const out = [];
  const ROTULO = { entrada: 'Entrada', alvo1: 'Alvo 1', alvo2: 'Alvo 2', stop: 'Stop' };
  agora.pernas.forEach((p, i) => {
    const a = antes.pernas[i];
    if (!a || a.ticker !== p.ticker || a.lado !== p.lado) { out.push(`${p.lado === 'venda' ? 'Venda' : 'Compra'} de ${p.ticker}: ponta trocada`); return; }
    for (const campo of ['entrada', 'alvo1', 'alvo2', 'stop']) {
      if (a[campo] === p[campo]) continue;
      out.push(`${p.ticker} · ${ROTULO[campo]}: de ${brl(a[campo])} para ${brl(p[campo])}`);
    }
  });
  if (antes.pernas.length !== agora.pernas.length) out.push('Número de pontas alterado');
  return out;
}

// ------------------------------------------------------------------ o motor

/**
 * PURO. Compara as operações com as fotos guardadas e devolve os avisos novos e as fotos de agora.
 *
 *   ideias        payload.ideias da linha `trade-ideas`
 *   estado        payload da linha `trade-ideas:avisos` (null na primeira vez)
 *   series        { TICKER: { d, c } }, a mesma série da tela
 *   comMercado    false na gravação da tela: só o cadastro é comparado, e a série serve para contar pregões
 *   hoje          AAAA-MM-DD (Brasília)
 *   agora         ISO, carimbo dos avisos
 *   preliminarEm  AAAA-MM-DD quando o último ponto da série é o último negócio de hoje, não o fechamento
 *   link          endereço da tela, para o rodapé de cada aviso
 *
 * A primeira conferência só fotografa: nenhuma operação que já existia gera aviso.
 */
export function avisosDaRodada({ ideias = [], estado = null, series = null, comMercado = !!series, hoje, agora = new Date().toISOString(), preliminarEm = null, link = null } = {}) {
  const semeando = !estado?.semeadoEm;
  // A tela carimba a operação nova com a data em UTC: criada depois das 21h de Brasília, ela nasce com a data de amanhã.
  const ateQuando = [hoje, String(agora).slice(0, 10)].sort().at(-1);
  const fotosAntes = estado?.fotos || {};
  const fotos = {};
  const avisos = [];
  let n = 0;
  const avisar = (ideia, tipo, s, extra = {}) => {
    const texto = textoDe(tipo, s, { ...extra, link });
    avisos.push({
      id: `${ideia.id}:${tipo}:${Date.parse(agora).toString(36)}${(n++).toString(36)}`,
      ideia: ideia.id, tipo, em: agora,
      operacao: extra.nome || nomeDaOperacao(s.d),
      estado: tipo === 'perna' ? extra.perna.estado : (s?.estado || null),
      valor: tipo === 'encerrada' || tipo === 'ajuste' ? s.valor : null,
      preliminar: !!s?.preliminar && (tipo === 'encerrada' || tipo === 'perna'),
      rotulo: (texto.match(/^\*([^*]+)\*/) || [])[1] || null,
      texto,
      envio: 'pendente', tentativas: 0,
    });
  };

  for (const ideia of ideias) {
    if (!ideia?.id) continue;
    const cad = cadastroDe(ideia);
    const ant = fotosAntes[ideia.id] || null;
    const reg = registrada(cad);
    const mant = mantida(cad);
    const ate = comMercado ? serieAte(cad, series) : null;

    // A situação só é conhecida com a série, ou quando o cadastro a decide sozinho (registro da mesa, "continua aberta").
    // Série mais curta que a da última conferência (pacote velho, rodada sem a cotação do dia) não desfaz o que já se viu.
    const serieVelha = !!ant?.serieAte && (!ate || ate < ant.serieAte);
    const sabe = reg || mant || (comMercado && !serieVelha);
    const sit = sabe || !ant?.situ ? situacaoDe(ideia, series, preliminarEm) : null;
    const foto = { cad, situ: sabe ? semMontagem(sit) : (ant?.situ || null), entrada: ant?.entrada || null, serieAte: sabe && ate ? ate : (ant?.serieAte || null) };
    fotos[ideia.id] = foto;

    // ---- operação que a conferência ainda não conhecia
    if (!foto.entrada) {
      if (semeando) { foto.entrada = 'anterior'; continue; }
      if (!completa(cad) || cad.data > ateQuando) continue; // rascunho, ou entrada marcada para adiante: espera
      if (reg || cad.data < somaDias(hoje, -DIAS_DE_ENTRADA)) { foto.entrada = 'retroativa'; continue; }
      foto.entrada = 'avisada';
      avisar(ideia, 'entrada', sit || situacaoDe(ideia, series, preliminarEm));
      if (!sabe || sit.aberta) continue;
      // Entrou e saiu na mesma conferência (stop no próprio dia): segue para o encerramento, contra uma foto aberta.
    }
    // Operação avisada que ainda não passou por uma conferência com preço: vale como aberta.
    const antes = ant?.situ || (foto.entrada === 'avisada' ? { aberta: true, estado: 'aberta', pernas: [] } : null);

    // ---- níveis (só em operação que já era conhecida, que não está encerrada e que a mesa não registrou)
    if (ant?.entrada && ant.cad && !reg && !registrada(ant.cad) && completa(cad) && antes?.aberta !== false) {
      const mudancas = mudancasDeNivel(ant.cad, cad);
      if (mudancas.length) avisar(ideia, 'niveis', sit || situacaoDe(ideia, series, preliminarEm), { mudancas });
    }

    if (!sabe || !antes) continue;

    // ---- desfecho
    if (antes.aberta && !sit.aberta) {
      avisar(ideia, 'encerrada', sit);
    } else if (!antes.aberta && sit.aberta) {
      if (mant || registrada(ant?.cad || { pernas: [] })) avisar(ideia, 'reaberta', sit, { mantida: mant });
      else avisar(ideia, 'correcao', sit, { antes });
    } else if (!antes.aberta && !sit.aberta) {
      const valorMudou = fin(antes.valor) !== fin(sit.valor) || (fin(sit.valor) && Math.abs(antes.valor - sit.valor) >= 0.0005);
      const mudou = antes.estado !== sit.estado || antes.saida !== sit.saida || valorMudou;
      // O fechamento oficial trocando centavos do último negócio não é notícia; mudar o desfecho é.
      const soCentavos = antes.preliminar && antes.estado === sit.estado && antes.saida === sit.saida;
      if (mudou && !soCentavos) avisar(ideia, 'ajuste', sit, { antes });
    } else if (sit.pernas.length > 1) {
      sit.pernas.forEach((p, i) => {
        const a = antes.pernas?.[i];
        if (p.estado !== 'aberta' && (!a || a.estado === 'aberta')) avisar(ideia, 'perna', sit, { perna: p });
      });
    }
  }

  // ---- operações que sumiram
  const removidas = [];
  for (const [id, ant] of Object.entries(fotosAntes)) {
    if (fotos[id] || semeando || !ant.entrada) continue;
    removidas.push({ id, nome: ant.cad?.pernas?.map((p) => `${p.lado === 'venda' ? 'Venda' : 'Compra'} de ${p.ticker}`).join(' · ') || id });
  }
  const removida = (id, nome, texto) => avisos.push({ id: `${id}:removida:${Date.parse(agora).toString(36)}${(n++).toString(36)}`, ideia: id, tipo: 'removida', em: agora, operacao: nome, estado: null, valor: null, preliminar: false, texto, envio: 'pendente', tentativas: 0 });
  // Muitas de uma vez é limpeza (ou base gravada vazia por engano), e vira um aviso só.
  if (removidas.length > 3) removida('lote', `${removidas.length} operações`, `*${removidas.length} operações removidas do Prisma*\n${removidas.slice(0, 12).map((x) => `• ${x.nome}`).join('\n')}${removidas.length > 12 ? '\n• ...' : ''}`);
  else for (const x of removidas) removida(x.id, x.nome, `*Operação removida* · ${x.nome}`);

  return { avisos, fotos, semeando };
}

// ------------------------------------------------------------------ Slack

/** O webhook do canal, ou null. Lido só aqui, e nunca impresso. */
export function webhookDoSlack(env = process.env) {
  const url = String(env.SLACK_TRADE_IDEAS_WEBHOOK || '').trim();
  return /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/.test(url) ? url : null;
}

export async function enviarAoSlack(texto, { webhook, fetchFn = fetch } = {}) {
  const r = await fetchFn(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texto, unfurl_links: false }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Slack HTTP ${r.status}`);
}

/**
 * Envia o que está pendente, na ordem, e marca cada aviso.
 *
 *   decide  true nas rodadas do Mac: sem webhook, o pendente vira "desligado" e não sai mais. A gravação da
 *           tela passa false: sem webhook na Vercel, deixa pendente para a rodada seguinte do Mac decidir.
 */
export async function despachar(avisos, { webhook = webhookDoSlack(), fetchFn = fetch, agora = new Date().toISOString(), decide = true } = {}) {
  const limite = Date.parse(agora) - HORAS_DE_VALIDADE * 3600000;
  let enviados = 0;
  for (const a of avisos) {
    if (a.envio !== 'pendente' && a.envio !== 'falhou') continue;
    if (Date.parse(a.em) < limite || a.tentativas >= TENTATIVAS) { a.envio = 'expirado'; continue; }
    if (!webhook) { if (decide) a.envio = 'desligado'; continue; }
    try {
      await enviarAoSlack(a.texto, { webhook, fetchFn });
      a.envio = 'enviado'; a.enviadoEm = agora; delete a.erro; enviados += 1;
    } catch (e) {
      a.envio = 'falhou'; a.tentativas = (a.tentativas || 0) + 1; a.erro = String(e.message || e).slice(0, 200);
    }
  }
  return enviados;
}

// ------------------------------------------------------------------ guarda

const supabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const cabecalhos = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' });
const arquivoLocal = () => process.env.PRISMA_TRADE_AVISOS_ARQUIVO || path.join(DATA_DIR, 'trade-ideas-avisos.json');
const usaArquivo = () => !!process.env.PRISMA_TRADE_AVISOS_ARQUIVO || !supabase();

export async function lerAvisos({ fetchFn = fetch } = {}) {
  if (usaArquivo()) {
    try { const j = JSON.parse(fs.readFileSync(arquivoLocal(), 'utf8')); return { estado: j.payload || null, carimbo: j.atualizado_em || null }; } catch { return { estado: null, carimbo: null }; }
  }
  const r = await fetchFn(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${encodeURIComponent(LINHA)}&select=payload,atualizado_em`, { headers: cabecalhos(), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`leitura dos avisos: HTTP ${r.status}`);
  const linha = (await r.json())[0];
  return { estado: linha?.payload || null, carimbo: linha?.atualizado_em || null };
}

/** Grava condicionado ao carimbo lido. Devolve o carimbo novo, ou null se outra ponta gravou no meio. */
export async function gravarAvisos(estado, carimbo, { fetchFn = fetch } = {}) {
  // O carimbo é a trava entre as duas pontas, então nunca repete o lido: duas gravações no mesmo milissegundo
  // dariam o mesmo carimbo, e a segunda passaria por cima da primeira sem perceber.
  let novo = new Date().toISOString();
  if (carimbo && novo <= carimbo) novo = new Date(Date.parse(carimbo) + 1).toISOString();
  if (usaArquivo()) {
    let atual = null;
    try { atual = JSON.parse(fs.readFileSync(arquivoLocal(), 'utf8')).atualizado_em || null; } catch { /* primeira gravação */ }
    if (atual !== carimbo) return null;
    fs.mkdirSync(path.dirname(arquivoLocal()), { recursive: true });
    fs.writeFileSync(`${arquivoLocal()}.tmp`, JSON.stringify({ payload: estado, atualizado_em: novo }));
    fs.renameSync(`${arquivoLocal()}.tmp`, arquivoLocal());
    return novo;
  }
  const base = `${process.env.SUPABASE_URL}/rest/v1/sx_base`;
  const corpo = JSON.stringify({ id: LINHA, payload: estado, atualizado_em: novo });
  // Primeira gravação: POST sem merge, e a linha criada por outra ponta no meio devolve 409.
  const r = carimbo
    ? await fetchFn(`${base}?id=eq.${encodeURIComponent(LINHA)}&atualizado_em=eq.${encodeURIComponent(carimbo)}`, { method: 'PATCH', headers: { ...cabecalhos(), Prefer: 'return=representation' }, body: corpo, signal: AbortSignal.timeout(20000) })
    : await fetchFn(base, { method: 'POST', headers: { ...cabecalhos(), Prefer: 'return=representation' }, body: corpo, signal: AbortSignal.timeout(20000) });
  if (r.status === 409) return null;
  if (!r.ok) throw new Error(`gravação dos avisos: HTTP ${r.status}`);
  const linhas = await r.json().catch(() => []);
  return Array.isArray(linhas) && linhas.length ? novo : null;
}

export const hojeEmBrasilia = (quando = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(quando);
export const linkDaTela = () => `${String(process.env.PRISMA_URL || 'https://gtf-prisma.vercel.app').replace(/\/+$/, '')}/#/trade-ideas`;

/**
 * Uma conferência inteira: lê o registro, compara, grava (o que reserva os avisos para esta ponta), envia e
 * grava o resultado do envio. `gravar: false` só mostra o que sairia.
 */
export async function processarAvisos({ ideias, series = null, comMercado = !!series, preliminarEm = null, gravar = true, decide = true, fetchFn = fetch, webhook = webhookDoSlack(), agora = new Date().toISOString(), hoje = hojeEmBrasilia(new Date(agora)) } = {}) {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { estado, carimbo } = await lerAvisos({ fetchFn });
    const r = avisosDaRodada({ ideias, estado, series, comMercado, hoje, agora, preliminarEm, link: linkDaTela() });
    const guardados = [...(estado?.avisos || []), ...r.avisos];
    const novo = { versao: VERSAO, semeadoEm: estado?.semeadoEm || agora, conferidoEm: agora, slack: webhook ? 'ligado' : 'desligado', fotos: r.fotos, avisos: guardados.slice(-GUARDADOS) };
    if (!gravar) {
      await despachar(novo.avisos, { webhook: null, agora, decide: false });
      return { ...r, gravado: false, slack: !!webhook, pendentes: novo.avisos.filter((a) => a.envio === 'pendente' || a.envio === 'falhou') };
    }
    // Só a rodada do Mac (decide) grava a foto quando nada mudou; a gravação da tela não disputa a linha à toa.
    const haPendente = novo.avisos.some((a) => a.envio === 'pendente' || a.envio === 'falhou');
    if (!decide && !r.avisos.length && estado?.semeadoEm) return { ...r, gravado: false, slack: !!webhook, enviados: 0 };
    const reservado = await gravarAvisos(novo, carimbo, { fetchFn });
    if (!reservado) continue; // outra ponta gravou no meio: relê e compara de novo
    if (!haPendente) return { ...r, gravado: true, slack: !!webhook, enviados: 0 };
    const enviados = await despachar(novo.avisos, { webhook, fetchFn, agora, decide });
    await gravarAvisos(novo, reservado, { fetchFn }).catch(() => null);
    return { ...r, gravado: true, slack: !!webhook, enviados };
  }
  throw new Error('o registro dos avisos mudou três vezes seguidas durante a conferência');
}

/** O registro para a tela: os últimos avisos, do mais novo para o mais velho. Mesmo acesso das trade ideas. */
export async function lerAvisosDaTela({ token = null } = {}) {
  const acesso = await lerTradeIdeas({ token });
  if (acesso.status !== 200) return acesso;
  try {
    const { estado } = await lerAvisos();
    const avisos = (estado?.avisos || []).slice(-40).reverse().map(({ erro, tentativas, ...a }) => a);
    return { status: 200, body: { slack: estado?.slack || 'desligado', conferidoEm: estado?.conferidoEm || null, desde: estado?.semeadoEm || null, avisos } };
  } catch (e) {
    return { status: 502, body: { erro: `Não consegui ler os avisos (${e.message}).` } };
  }
}

/**
 * A gravação da tela, com os avisos que saem do cadastro. É o que `api/trade-ideas.js` e o `server.js` chamam.
 * Aviso que falha nunca derruba a gravação: a rodada seguinte do Mac compara de novo e avisa.
 */
export async function gravarTradeIdeasComAvisos(payload, { token = null } = {}) {
  const r = await gravarTradeIdeas(payload, { token });
  if (r.status === 200) {
    try {
      const tickers = [...new Set(payload.ideias.flatMap((i) => (i.pernas || []).map((p) => String(p.ticker || '').toUpperCase())).filter(Boolean))];
      // A série aqui só conta pregões no relatório; stop e alvo pelo preço ficam com as rodadas do Mac.
      const series = tickers.length ? lerHistoricoLocal(tickers.join(',')).series : {};
      await processarAvisos({ ideias: payload.ideias, series, comMercado: false, decide: false });
    } catch (e) { console.error(`aviso: trade ideas gravadas, avisos não processados (${e.message})`); }
  }
  return r;
}
