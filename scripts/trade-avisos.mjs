// Avisos das Trade Ideas: confere cada operação contra o preço e avisa o que mudou (api/_trade-avisos.js).
//
//   node scripts/trade-avisos.mjs                      CONFERE: mostra o que sairia, não grava nem envia
//   node scripts/trade-avisos.mjs --confirmar          grava o registro e envia ao Slack, se houver webhook
//   --cotacao-do-dia     depois das 17h55 de um dia de pregão, soma o último negócio de hoje na B3 à série:
//                        o aviso sai no mesmo dia, marcado como preliminar, e a rodada da noite confirma
//   --arquivo=<json>     lê as operações de um arquivo (o formato da linha `trade-ideas`), não do Supabase
//   --testar-slack       envia uma mensagem de teste ao webhook e sai (só quando alguém pedir)
//
// Roda em toda rodada do scripts/cotacoes-diarias.sh (as do pregão e a da noite). A série é a da tela
// (cache/cotahist.json, fechamento oficial): stop e alvo são decididos pelo fechamento, o stop ganha do alvo.
// Slack: SLACK_TRADE_IDEAS_WEBHOOK no .env.local. Sem ela o aviso fica só registrado, como "desligado".
// Para ensaiar sem tocar em produção: PRISMA_TRADE_AVISOS_ARQUIVO=<arquivo> guarda o registro num arquivo.

import fs from 'node:fs';
import path from 'node:path';
import { carregarEnv, lerHistoricoLocal, cotacoesDaB3, DATA_DIR } from '../api/_core.js';
import { processarAvisos, webhookDoSlack, enviarAoSlack, hojeEmBrasilia } from '../api/_trade-avisos.js';
import { temPregao } from './_feriados-b3.mjs';

carregarEnv();
const arg = (nome) => (process.argv.find((a) => a.startsWith(`--${nome}=`)) || '').slice(nome.length + 3) || null;
const tem = (nome) => process.argv.includes(`--${nome}`);

async function lerIdeias() {
  if (arg('arquivo')) return JSON.parse(fs.readFileSync(path.resolve(arg('arquivo')), 'utf8')).ideias || [];
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: chave } = process.env;
  if (url && chave) {
    const r = await fetch(`${url}/rest/v1/sx_base?id=eq.trade-ideas&select=payload`, { headers: { apikey: chave, Authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`leitura das trade ideas: HTTP ${r.status}`);
    const ideias = (await r.json())[0]?.payload?.ideias;
    // Linha ausente ou sem lista não é "nenhuma operação": conferir contra o vazio avisaria a remoção de todas.
    if (!Array.isArray(ideias)) throw new Error('a linha trade-ideas veio sem a lista de operações');
    return ideias;
  }
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'trade-ideas.json'), 'utf8')).ideias || []; } catch { return []; }
}

/** O último negócio de hoje, somado à série dos papéis em operação aberta. Devolve o dia, ou null se não somou nada. */
async function somarCotacaoDoDia(ideias, series, hoje) {
  const horaSp = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(':', ''));
  if (!temPregao(hoje) || horaSp < 1755) return null;
  const abertos = new Set();
  for (const i of ideias) {
    if (Number.isFinite(i.resultado?.retorno)) continue;
    for (const p of i.pernas || []) if (p.ticker && !p.fechamento?.dt && !p.manterAberta) abertos.add(String(p.ticker).toUpperCase());
  }
  const faltam = [...abertos].filter((t) => series[t]?.d?.length && series[t].d.at(-1) < hoje);
  let somados = 0;
  for (let k = 0; k < faltam.length; k += 80) {
    const { cotacoes } = await cotacoesDaB3(faltam.slice(k, k + 80).join(','));
    for (const [t, c] of Object.entries(cotacoes)) {
      const preco = c?.data?.regularMarketPrice;
      const quando = c?.data?.regularMarketTime ? hojeEmBrasilia(new Date(c.data.regularMarketTime)) : null;
      if (!Number.isFinite(preco) || quando !== hoje) continue;
      series[t] = { d: [...series[t].d, hoje], c: [...series[t].c, preco] };
      somados += 1;
    }
  }
  return somados ? hoje : null;
}

async function principal() {
  if (tem('testar-slack')) {
    const webhook = webhookDoSlack();
    if (!webhook) throw new Error('SLACK_TRADE_IDEAS_WEBHOOK não está no .env.local (ou não é um webhook do Slack)');
    await enviarAoSlack('*Teste* · Avisos das Trade Ideas do Prisma ligados a este canal.', { webhook });
    console.log('mensagem de teste enviada');
    return;
  }
  const hoje = hojeEmBrasilia();
  const ideias = await lerIdeias();
  const tickers = [...new Set(ideias.flatMap((i) => (i.pernas || []).map((p) => String(p.ticker || '').toUpperCase())).filter(Boolean))];
  const series = { ...(tickers.length ? lerHistoricoLocal(tickers.join(',')).series : {}) };
  const preliminarEm = tem('cotacao-do-dia') ? await somarCotacaoDoDia(ideias, series, hoje) : null;
  const gravar = tem('confirmar');
  const r = await processarAvisos({ ideias, series, comMercado: true, preliminarEm, gravar, decide: true, hoje });

  const semSerie = tickers.filter((t) => !series[t]?.d?.length);
  if (semSerie.length) console.log(`aviso: sem série de preço para ${semSerie.join(', ')} (entram no cotahist da noite)`);
  if (!gravar) {
    console.log(JSON.stringify({ conferencia: true, hoje, operacoes: ideias.length, primeiraVez: r.semeando, slack: r.slack ? 'ligado' : 'desligado', preliminarEm, novos: r.avisos.map((a) => ({ tipo: a.tipo, operacao: a.operacao, texto: a.texto })), pendentes: r.pendentes.length }, null, 2));
    console.log('Nada foi gravado nem enviado. Para valer: --confirmar');
    return;
  }
  const por = r.avisos.reduce((m, a) => ({ ...m, [a.tipo]: (m[a.tipo] || 0) + 1 }), {});
  const lista = Object.entries(por).map(([t, q]) => `${q} ${t}`).join(', ');
  console.log(`trade ideas: ${ideias.length} operações${r.semeando ? ', primeira conferência (só a foto, sem aviso)' : ''} · ${r.avisos.length ? `avisos: ${lista}` : 'nenhum aviso novo'} · Slack ${r.slack ? `ligado, ${r.enviados} enviados` : 'desligado'}${preliminarEm ? ' · com o último negócio de hoje' : ''}`);
}

principal().catch((e) => { console.error(`ERRO ${e.message}`); process.exit(1); });
