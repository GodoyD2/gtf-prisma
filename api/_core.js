// Núcleo compartilhado entre o servidor local (server.js) e as Functions da Vercel.
// Nada aqui depende de framework: cada função recebe parâmetros simples e devolve
// { status, body } pra quem chamou serializar.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NA_VERCEL = !!process.env.VERCEL;

// Na Vercel o disco é somente leitura fora do /tmp.
const CACHE_DIR = NA_VERCEL ? path.join(os.tmpdir(), 'prisma-cache') : path.join(ROOT, 'cache');
const DATA_DIR = NA_VERCEL ? path.join(os.tmpdir(), 'prisma-data') : path.join(ROOT, 'data');

for (const dir of [CACHE_DIR, DATA_DIR]) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ok */ }
}

// ---------------------------------------------------------------------------
// .env.local (o servidor local lê na mão; na Vercel as variáveis já vêm do env)
// ---------------------------------------------------------------------------

import { SINTETICOS, serieSintetica } from './_sinteticos.js';
import {
  acessoDe, abasDo, podeVerCarteira, podeEditarCarteira, lerPermissoes, gravarPermissoes,
  listarUsuariosDoAuth, AREAS, ADMINS_FIXOS, PADRAO_INICIAL, barrarArea,
} from './_permissoes.js';
export { barrarArea } from './_permissoes.js';

export function carregarEnv() {
  const arquivo = path.join(ROOT, '.env.local');
  if (!fs.existsSync(arquivo)) return;
  const texto = fs.readFileSync(arquivo, 'utf8');
  for (const linha of texto.split('\n')) {
    const limpa = linha.trim();
    if (!limpa || limpa.startsWith('#')) continue;
    const igual = limpa.indexOf('=');
    if (igual < 0) continue;
    const chave = limpa.slice(0, igual).trim();
    let valor = limpa.slice(igual + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    if (valor && !process.env[chave]) process.env[chave] = valor;
  }
}

// ---------------------------------------------------------------------------
// Cache em disco. Preço passado é imutável: buscar uma vez, guardar, reusar.
// ---------------------------------------------------------------------------

const memoria = new Map();

function caminhoCache(chave) {
  const seguro = chave.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 180);
  return path.join(CACHE_DIR, `${seguro}.json`);
}

export function cacheLer(chave, ttlMs) {
  const naMemoria = memoria.get(chave);
  if (naMemoria && Date.now() - naMemoria.ts < ttlMs) return naMemoria.data;
  try {
    const bruto = fs.readFileSync(caminhoCache(chave), 'utf8');
    const item = JSON.parse(bruto);
    if (Date.now() - item.ts < ttlMs) {
      memoria.set(chave, item);
      return item.data;
    }
  } catch { /* sem cache */ }
  return null;
}

export function cacheGravar(chave, data) {
  const item = { ts: Date.now(), data };
  memoria.set(chave, item);
  try { fs.writeFileSync(caminhoCache(chave), JSON.stringify(item)); } catch { /* ok */ }
}

const TTL = {
  quote: 5 * 60 * 1000,
  historical: 6 * 60 * 60 * 1000,
  dividends: 12 * 60 * 60 * 1000,
  tickers: 7 * 24 * 60 * 60 * 1000,
  macro: 6 * 60 * 60 * 1000,
  padrao: 60 * 60 * 1000,
};

function ttlDoCaminho(caminho) {
  if (caminho.includes('quote')) return TTL.quote;
  if (caminho.includes('historical')) return TTL.historical;
  if (caminho.includes('dividends')) return TTL.dividends;
  if (caminho.includes('tickers')) return TTL.tickers;
  if (caminho.includes('macro')) return TTL.macro;
  return TTL.padrao;
}

// ---------------------------------------------------------------------------
// brapi.dev
// ---------------------------------------------------------------------------

const CAMINHO_VALIDO = /^[a-zA-Z0-9/^._,%-]+$/;

/**
 * Tokens da brapi, em ordem de uso.
 *
 * A cota é por token e acaba no meio do mês. Em vez de trocar a variável na mão
 * quando isso acontece, o proxy passa para o próximo da lista e segue servindo.
 *
 * `BRAPI_TOKEN` é o principal; `BRAPI_TOKEN_2`, `_3` e assim por diante são as
 * reservas. Basta cadastrar mais uma variável para ampliar.
 */
function tokensDaBrapi() {
  const lista = [process.env.BRAPI_TOKEN];
  for (let i = 2; i <= 5; i++) lista.push(process.env[`BRAPI_TOKEN_${i}`]);
  return lista.map((t) => String(t || '').trim()).filter(Boolean);
}

/**
 * Token que já falhou por cota, com a hora em que falhou.
 *
 * Vale para a instância viva: sem isso, toda requisição gastaria uma ida à
 * brapi só para redescobrir que o primeiro token acabou. A cota vira no fim do
 * mês, mas meia hora de espera é suficiente para não martelar e ainda voltar
 * sozinho se a falha tiver sido passageira.
 */
const esgotados = new Map();
const DESCANSO_DO_TOKEN = 30 * 60 * 1000;

const disponivel = (token) => {
  const quando = esgotados.get(token);
  if (!quando) return true;
  if (Date.now() - quando < DESCANSO_DO_TOKEN) return false;
  esgotados.delete(token);
  return true;
};

/**
 * Falha que justifica trocar de token: cota, limite ou autorização.
 *
 * Erro de parâmetro (range fora do plano, ticker inválido) não é disso, e
 * repetir com outro token só gastaria a cota do reserva à toa.
 */
function ehProblemaDeToken(status, mensagem) {
  if (status === 401 || status === 402 || status === 403 || status === 429) return true;
  return /cota|quota|limit|excede|esgotad|rate/i.test(String(mensagem || ''));
}

export async function chamarBrapi(caminho, params, opcoes = {}) {
  const limpo = String(caminho || '').replace(/^\/+/, '').replace(/^api\//, '');

  if (!limpo || !CAMINHO_VALIDO.test(limpo) || limpo.includes('..')) {
    return { status: 400, body: { erro: 'Caminho inválido para a brapi.' } };
  }

  const url = new URL(`https://brapi.dev/api/${limpo}`);
  for (const [chave, valor] of Object.entries(params || {})) {
    if (valor === undefined || valor === null || valor === '') continue;
    if (chave === 'token' || chave === 'path' || chave === '_') continue;
    url.searchParams.set(chave, String(valor));
  }

  const chaveCache = `brapi_${limpo}_${url.searchParams.toString()}`;
  const ttl = opcoes.ttl ?? ttlDoCaminho(limpo);
  if (!opcoes.semCache) {
    const guardado = cacheLer(chaveCache, ttl);
    if (guardado) return { status: 200, body: guardado, cache: true };
  }

  const todos = tokensDaBrapi();
  // Sem token nenhum, tenta uma vez sem cabeçalho: a brapi responde alguns
  // caminhos abertos e o erro que vier é mais útil que um erro nosso.
  /*
   * Sem nenhum token livre, tenta a lista inteira, não só o principal.
   *
   * Na Vercel cada instância guarda a própria lista de esgotados. Um 429
   * passageiro no token bom deixava a instância com todos marcados, e ela
   * passava a tentar só o principal, que já estava com a cota do mês estourada:
   * em 28/09/2026 um em cada quatro papéis voltava sem cotação, ao acaso, e a
   * tela caía no fechamento da véspera.
   */
  const candidatos = todos.filter(disponivel);
  const fila = candidatos.length ? candidatos : todos.length ? todos : [''];

  let ultima = null;
  for (let i = 0; i < fila.length; i++) {
    const token = fila[i];
    const cabecalhos = { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' };
    if (token) cabecalhos.Authorization = `Bearer ${token}`;

    let resposta;
    try {
      resposta = await fetch(url, { headers: cabecalhos, signal: AbortSignal.timeout(25000) });
    } catch (erro) {
      return { status: 502, body: { erro: `Falha ao falar com a brapi: ${erro.message}` } };
    }

    const texto = await resposta.text();
    let corpo;
    try { corpo = JSON.parse(texto); } catch { corpo = { erro: 'Resposta não-JSON da brapi', bruto: texto.slice(0, 400) }; }

    if (resposta.ok) {
      cacheGravar(chaveCache, corpo);
      // Numera pela lista completa, não pela fila: com o principal já queimado,
      // a fila começa no segundo e "1" apontaria para o token errado no log.
      return { status: 200, body: corpo, token: todos.indexOf(token) + 1 || null };
    }

    const mensagem = corpo?.message || corpo?.error || `HTTP ${resposta.status}`;
    ultima = { status: resposta.status, mensagem };

    // Cota estourada: marca este token e tenta o próximo da lista.
    if (token && ehProblemaDeToken(resposta.status, mensagem) && i < fila.length - 1) {
      esgotados.set(token, Date.now());
      continue;
    }
    if (token && ehProblemaDeToken(resposta.status, mensagem)) esgotados.set(token, Date.now());
    break;
  }

  const quantos = todos.length;
  return {
    status: ultima?.status ?? 502,
    body: {
      erro: ultima?.mensagem ?? 'Falha ao falar com a brapi.',
      dica: ehProblemaDeToken(ultima?.status, ultima?.mensagem)
        ? quantos > 1
          ? `Os ${quantos} tokens da brapi falharam por cota ou permissão. Cadastre outro em BRAPI_TOKEN_${quantos + 1}.`
          : 'Token da brapi ausente, sem permissão ou com cota esgotada. Cadastre uma reserva em BRAPI_TOKEN_2.'
        : /plano/i.test(String(ultima?.mensagem))
          ? 'O plano da brapi limita o histórico. Use o importador COTAHIST para histórico longo.'
          : undefined,
    },
  };
}

// ---------------------------------------------------------------------------
// Cotação ao vivo da própria B3. Pública, sem token.
// ---------------------------------------------------------------------------

/*
 * Reserva da brapi para o preço do dia.
 *
 * A brapi tem cota mensal por token e ela acaba; quando acaba, o papel volta
 * para o fechamento da véspera e a tela avisa "fechamento de 25/09 para 4
 * ativos" num dia de pregão aberto. O endpoint de cotação do site da B3 é o
 * mesmo que o `cotahist-hoje.mjs` e o `rebalancear.mjs --agora` usam, não pede
 * token e responde um papel por vez.
 *
 * Só vale em dia útil e com negócio no dia (`ttlQty` > 0): fora disso o
 * `curPrc` é o último negócio de outro pregão, e o fechamento do COTAHIST já é
 * a referência certa.
 */
const TICKER_B3 = /^[A-Z0-9]{4,8}$/;
const memoriaB3 = new Map();
const VALIDADE_B3 = 60 * 1000;

export async function cotacoesDaB3(lista) {
  const tickers = [...new Set(String(lista || '').toUpperCase().split(',').map((t) => t.trim()))]
    .filter((t) => TICKER_B3.test(t)).slice(0, 80);
  const agoraSp = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const diaUtil = agoraSp.getDay() >= 1 && agoraSp.getDay() <= 5;
  const cotacoes = {};
  const falhas = [];
  if (!diaUtil) return { cotacoes, falhas: tickers.map((ticker) => ({ ticker, motivo: 'fim de semana' })) };

  let i = 0;
  // 12 em paralelo: a carteira de BDR (~30 papéis) levava 2,8 s com 6.
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (i < tickers.length) {
      const ticker = tickers[i++];
      const guardada = memoriaB3.get(ticker);
      if (guardada && Date.now() - guardada.ts < VALIDADE_B3) { cotacoes[ticker] = guardada.dados; continue; }
      try {
        const r = await fetch(`https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${ticker}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: 'application/json' },
          signal: AbortSignal.timeout(12000),
        });
        const corpo = r.ok ? await r.json() : null;
        const negocio = corpo?.Trad?.[0];
        const q = negocio?.scty?.SctyQtn;
        const preco = Number(q?.curPrc);
        if (!Number.isFinite(preco) || preco <= 0 || !(negocio?.ttlQty > 0)) {
          falhas.push({ ticker, motivo: 'sem negócio hoje na B3' });
          continue;
        }
        const variacao = Number.isFinite(q.prcFlcn) ? q.prcFlcn / 100 : null;
        const quando = String(corpo?.Msg?.dtTm || '').replace(' ', 'T');
        const dados = {
          symbol: ticker,
          data: {
            longName: String(negocio.scty.desc || '').replace(/\s+/g, ' ').trim(),
            regularMarketPrice: preco,
            regularMarketChangePercent: variacao === null ? null : variacao * 100,
            regularMarketPreviousClose: variacao === null ? null : preco / (1 + variacao),
            // Abertura, máxima e mínima do dia: a vela de hoje do gráfico avançado do site acompanha o preço.
            regularMarketOpen: Number.isFinite(q.opngPric) && q.opngPric > 0 ? q.opngPric : null,
            regularMarketDayHigh: Number.isFinite(q.maxPric) && q.maxPric > 0 ? q.maxPric : null,
            regularMarketDayLow: Number.isFinite(q.minPric) && q.minPric > 0 ? q.minPric : null,
            regularMarketTime: quando ? `${quando}-03:00` : new Date().toISOString(),
          },
          fonte: 'b3',
        };
        memoriaB3.set(ticker, { ts: Date.now(), dados });
        cotacoes[ticker] = dados;
      } catch (erro) {
        falhas.push({ ticker, motivo: `B3: ${erro.message}` });
      }
    }
  }));
  return { cotacoes, falhas };
}

/*
 * A ação lá fora de um BDR no dia (pedido do dono, 24/11/2026: "MU ainda não tá com o preço de agora no
 * gráfico... não abriu vela hoje"). Na chave da ação lá fora, o gráfico avançado da página do BDR lê
 * historico/velas-fora (a rodada da noite) e ficava parado no pregão anterior com a bolsa de lá aberta. Aqui
 * vêm as velas dos últimos cinco pregões de lá pelo gráfico diário do Yahoo (o mesmo do
 * historico-velas-fora.mjs), a de hoje ainda aberta; quem junta ao arquivo, com a trava do fechamento, é a
 * página (`comVelaDeFora`, research/app.js). Pela mesma Function do /api/cotacao-b3 (`?fora=MU`).
 * - O Yahoo responde 429 ao User-Agent completo de navegador e aceita o curto (conferido em 24/11/2026); o
 *   limite é por host, e os dois se alternam.
 * - O dia da vela é o da bolsa de lá (`gmtoffset`); duas linhas no mesmo dia viram uma. Vela de hoje sem o
 *   fechamento (o Yahoo deixa vazio por horas depois do fim) leva o último preço, `regularMarketPrice`.
 */
const TICKER_FORA = /^[A-Z][A-Z0-9.-]{0,9}$/;
const memoriaFora = new Map();
const VALIDADE_FORA = 60 * 1000;

export function velasDoDiaDoYahoo(json) {
  const r = json?.chart?.result?.[0];
  const m = r?.meta; const q = r?.indicators?.quote?.[0];
  if (!m || !q || !Array.isArray(r.timestamp)) return null;
  const off = Number.isFinite(m.gmtoffset) ? m.gmtoffset : 0;
  const diaDe = (s) => new Date((s + off) * 1000).toISOString().slice(0, 10);
  const ok = (x) => Number.isFinite(x) && x > 0;
  const diaDoPreco = Number.isFinite(m.regularMarketTime) ? diaDe(m.regularMarketTime) : null;
  const velas = [];
  r.timestamp.forEach((s, i) => {
    const d = diaDe(s);
    let c = q.close?.[i];
    if (!ok(c) && d === diaDoPreco && ok(m.regularMarketPrice)) c = m.regularMarketPrice;
    const o = ok(q.open?.[i]) ? q.open[i] : c; const h = ok(q.high?.[i]) ? q.high[i] : c; const l = ok(q.low?.[i]) ? q.low[i] : c;
    if (![o, h, l, c].every(ok)) return;
    const v = Number.isFinite(q.volume?.[i]) ? q.volume[i] : null;
    const ant = velas[velas.length - 1];
    if (ant && d < ant.d) return;
    if (ant && d === ant.d) { Object.assign(ant, { h: Math.max(ant.h, h, c), l: Math.min(ant.l, l, c), c, v: v ?? ant.v }); return; }
    velas.push({ d, o, h: Math.max(h, o, c), l: Math.min(l, o, c), c, v });
  });
  if (!velas.length) return null;
  const reg = m.currentTradingPeriod?.regular;
  const agora = Date.now() / 1000;
  return {
    moeda: m.currency || null,
    bolsa: m.fullExchangeName || m.exchangeName || null,
    em: Number.isFinite(m.regularMarketTime) ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    aberta: !!reg && agora >= reg.start && agora < reg.end,
    velas,
  };
}

export async function cotacoesLaFora(lista) {
  const tickers = [...new Set(String(lista || '').toUpperCase().split(',').map((t) => t.trim()))]
    .filter((t) => TICKER_FORA.test(t)).slice(0, 5);
  const cotacoes = {};
  const falhas = [];
  await Promise.all(tickers.map(async (t) => {
    const guardada = memoriaFora.get(t);
    if (guardada && Date.now() - guardada.ts < VALIDADE_FORA) { cotacoes[t] = guardada.dados; return; }
    let motivo = 'sem resposta';
    for (const host of ['query1', 'query2']) {
      try {
        const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?interval=1d&range=5d&includePrePost=false`, {
          headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) { motivo = `Yahoo: HTTP ${r.status}`; continue; }
        const dados = velasDoDiaDoYahoo(await r.json());
        if (!dados) { motivo = 'Yahoo: resposta sem velas'; continue; }
        memoriaFora.set(t, { ts: Date.now(), dados });
        cotacoes[t] = dados;
        return;
      } catch (erro) {
        motivo = `Yahoo: ${erro.message}`;
      }
    }
    falhas.push({ ticker: t, motivo });
  }));
  return { cotacoes, falhas };
}

/*
 * Velas de 5 minutos e de 1 hora para o gráfico do modo Pro (pedido do dono, 24/11/2026: "nos gráficos do prisma pro,
 * dê a opção de 60min (1h) e 5min se possível"). Fonte: o gráfico do Yahoo, `interval=5m` (os últimos 60 pregões) e
 * `60m` (uns três anos), com o atraso de uns 15 minutos da B3; tempo real é contrato de dados com a B3. Pela mesma
 * Function do /api/cotacao-b3 (`?intradiario=PETR4&intervalo=5m`; a ação lá fora do BDR com `&lafora=1`).
 * - O tempo de cada vela vai no HORÁRIO DA BOLSA escrito como UTC, que o motor do gráfico desenha como está: a vela
 *   das 10h00 da B3 fica em 10h00 no eixo. O fuso é o da bolsa (`exchangeTimezoneName`), com o horário de verão de
 *   Nova York contado vela a vela (o `gmtoffset` do Yahoo é só o de hoje).
 * - A vela em curso pode vir com o horário do último negócio, fora da grade: ela vai para o começo da vela dela e,
 *   caindo numa que já existe, as duas viram uma. Vela sem preço sai, e tempo que não anda para frente também (o motor
 *   recusa tempo repetido ou fora de ordem, e o gráfico sairia em branco).
 * - O Yahoo não ajusta toda bonificação (a da CYRE3 em 30/12/2025 não): a escala é conferida no navegador, contra o
 *   diário ajustado do Prisma (`cortarPelaEscala`, research/grafico-avancado.js).
 */
export const INTERVALOS_INTRA = { '5m': { faixa: '60d', s: 300 }, '60m': { faixa: '730d', s: 3600 } };
const memoriaIntra = new Map();
const VALIDADE_INTRA = 60 * 1000;

/** Função que leva o instante UTC (segundos) à hora da bolsa escrita como UTC; sem o fuso, o deslocamento fixo. */
export function horaDaBolsa(fuso, reserva = 0) {
  let fmt = null;
  try {
    if (fuso) fmt = new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch { fmt = null; }
  const desloc = new Map(); // por hora cheia em UTC: a troca de horário de verão cai sempre numa
  return (s) => {
    if (!fmt) return s + (Number.isFinite(reserva) ? reserva : 0);
    const h = s - (((s % 3600) + 3600) % 3600);
    let d = desloc.get(h);
    if (d == null) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(h * 1000)).map((x) => [x.type, x.value]));
      d = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000 - h;
      desloc.set(h, d);
    }
    return s + d;
  };
}

export function velasIntradiariasDoYahoo(json, intervalo, agora = Date.now() / 1000) {
  const cfg = INTERVALOS_INTRA[intervalo];
  const r = json?.chart?.result?.[0];
  const m = r?.meta; const q = r?.indicators?.quote?.[0];
  if (!cfg || !m || !q || !Array.isArray(r.timestamp) || !r.timestamp.length) return null;
  const fuso = m.exchangeTimezoneName || null;
  const local = horaDaBolsa(fuso, m.gmtoffset);
  const ok = (x) => Number.isFinite(x) && x > 0;
  const arred = (x) => { const k = x >= 1 ? 100 : 10000; return Math.round(x * k) / k; };
  const passo = cfg.s;
  // A grade das velas em UTC: 5 min e 1 h passam pela troca de horário de verão sem mudar (a hora é múltiplo dos dois).
  const fase = ((r.timestamp[0] % passo) + passo) % passo;
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
  r.timestamp.forEach((s0, i) => {
    const c = q.close?.[i];
    if (!Number.isFinite(s0) || !ok(c)) return;
    const o = ok(q.open?.[i]) ? q.open[i] : c; const h = ok(q.high?.[i]) ? q.high[i] : c; const l = ok(q.low?.[i]) ? q.low[i] : c;
    const t = local(s0 - ((((s0 - fase) % passo) + passo) % passo));
    const v = Number.isFinite(q.volume?.[i]) && q.volume[i] > 0 ? q.volume[i] : 0;
    const n = out.t.length;
    if (n && t === out.t[n - 1]) {
      out.h[n - 1] = Math.max(out.h[n - 1], arred(Math.max(h, c))); out.l[n - 1] = Math.min(out.l[n - 1], arred(Math.min(l, c)));
      out.c[n - 1] = arred(c); out.v[n - 1] = Math.max(out.v[n - 1], v);
      return;
    }
    if (n && t < out.t[n - 1]) return;
    out.t.push(t); out.o.push(arred(o)); out.h.push(arred(Math.max(h, o, c))); out.l.push(arred(Math.min(l, o, c))); out.c.push(arred(c)); out.v.push(v);
  });
  if (!out.t.length) return null;
  const reg = m.currentTradingPeriod?.regular;
  return {
    intervalo, fuso, moeda: m.currency || null,
    bolsa: m.fullExchangeName || m.exchangeName || null,
    em: Number.isFinite(m.regularMarketTime) ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    aberta: !!reg && agora >= reg.start && agora < reg.end,
    ...out,
  };
}

/** `papel` da B3 (vira PETR4.SA no Yahoo) ou, com laFora, o código lá fora como está. { erro } quando não deu. */
export async function cotacoesIntradiarias(papel, intervalo, { laFora = false } = {}) {
  const t = String(papel || '').toUpperCase().trim();
  const cfg = INTERVALOS_INTRA[intervalo];
  if (!TICKER_FORA.test(t) || !cfg) return { erro: 'Papel ou intervalo inválido (intervalo: 5m ou 60m).', status: 400 };
  const simbolo = laFora ? t : `${t}.SA`;
  const chave = `${simbolo}|${intervalo}`;
  const guardada = memoriaIntra.get(chave);
  if (guardada && Date.now() - guardada.ts < VALIDADE_INTRA) return guardada.dados;
  let motivo = 'sem resposta';
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?interval=${intervalo}&range=${cfg.faixa}&includePrePost=false`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) { motivo = `Yahoo: HTTP ${r.status}`; continue; }
      const velas = velasIntradiariasDoYahoo(await r.json(), intervalo);
      if (!velas) { motivo = 'Yahoo: resposta sem velas'; continue; }
      const dados = { papel: t, fonte: 'Yahoo Finance', ...velas };
      memoriaIntra.set(chave, { ts: Date.now(), dados });
      return dados;
    } catch (erro) {
      motivo = `Yahoo: ${erro.message}`;
    }
  }
  return { erro: motivo, status: 502 };
}

// ---------------------------------------------------------------------------
// Banco Central (SGS). Público, sem token. Serve CDI, Selic, IPCA, dólar, Ibovespa.
// ---------------------------------------------------------------------------

export const SERIES_BCB = {
  cdi: { codigo: 12, nome: 'CDI', tipo: 'taxa_diaria', frequencia: 'diaria' },
  selic: { codigo: 11, nome: 'Selic', tipo: 'taxa_diaria', frequencia: 'diaria' },
  ipca: { codigo: 433, nome: 'IPCA', tipo: 'variacao_mensal', frequencia: 'mensal' },
  igpm: { codigo: 189, nome: 'IGP-M', tipo: 'variacao_mensal', frequencia: 'mensal' },
  dolar: { codigo: 1, nome: 'Dólar', tipo: 'nivel', frequencia: 'diaria' },
  ibov: { codigo: 7, nome: 'Ibovespa', tipo: 'nivel', frequencia: 'mensal' },
  poupanca: { codigo: 195, nome: 'Poupança', tipo: 'variacao_mensal', frequencia: 'mensal' },
};

export async function chamarBcb(serie, inicio, fim) {
  const meta = SERIES_BCB[serie];
  if (!meta) return { status: 400, body: { erro: `Série desconhecida: ${serie}` } };

  const de = formatarDataBr(inicio) || '01/01/2015';
  const ate = formatarDataBr(fim) || formatarDataBr(new Date().toISOString().slice(0, 10));

  const chaveCache = `bcb_${serie}_${de}_${ate}`;
  const guardado = cacheLer(chaveCache, TTL.macro);
  if (guardado) return { status: 200, body: guardado, cache: true };

  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${meta.codigo}/dados?formato=json&dataInicial=${de}&dataFinal=${ate}`;

  let resposta;
  try {
    resposta = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
      signal: AbortSignal.timeout(25000),
    });
  } catch (erro) {
    return { status: 502, body: { erro: `Falha ao falar com o Banco Central: ${erro.message}` } };
  }

  if (!resposta.ok) return { status: resposta.status, body: { erro: `Banco Central respondeu HTTP ${resposta.status}` } };

  let bruto;
  try { bruto = JSON.parse(await resposta.text()); } catch { return { status: 502, body: { erro: 'Resposta inválida do Banco Central' } }; }

  const pontos = (Array.isArray(bruto) ? bruto : [])
    .map((item) => ({ data: paraIso(item.data), valor: Number(String(item.valor).replace(',', '.')) }))
    .filter((item) => item.data && Number.isFinite(item.valor));

  const corpo = { serie, ...meta, pontos };
  cacheGravar(chaveCache, corpo);
  return { status: 200, body: corpo };
}

function formatarDataBr(valor) {
  if (!valor) return null;
  const texto = String(valor);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) return texto;
  const casa = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return casa ? `${casa[3]}/${casa[2]}/${casa[1]}` : null;
}

function paraIso(valor) {
  const casa = String(valor || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return casa ? `${casa[3]}-${casa[2]}-${casa[1]}` : null;
}

// ---------------------------------------------------------------------------
// Histórico local vindo do COTAHIST (scripts/cotahist.mjs)
// ---------------------------------------------------------------------------

// O cotahist.json vai versionado e é servido do bundle. O CACHE_DIR (/tmp na
// Vercel) só serve para o que o servidor escreve em runtime.
/*
 * Em produção `cache/` não existe, e o bundle é a fonte.
 *
 * A pasta inteira está no `.vercelignore` porque arquivo na raiz vira estático
 * público na Vercel. O COTAHIST mora lá e some junto, e sem ele o cliente cai
 * no fallback de TRÊS MESES da brapi: a carteira de dividendos, que começa em
 * junho de 2025, aparecia começando em junho de 2026. `require` porque os dois
 * leitores são síncronos e transformá-los em assíncronos respinga em tudo.
 */
const exigir = createRequire(import.meta.url);
let doBundle;
function dadosDaCarteira() {
  if (doBundle === undefined) {
    try { doBundle = exigir('./_dados-carteira.cjs'); } catch { doBundle = null; }
  }
  return doBundle;
}

function caminhoCotahist() {
  const noRepo = path.join(ROOT, 'cache', 'cotahist.json');
  if (fs.existsSync(noRepo)) return noRepo;
  return path.join(CACHE_DIR, 'cotahist.json');
}

/*
 * Eventos societários oficiais (B3), na convenção do motor.
 *
 * O coletor do simulador guarda `{ dt, razao }` com a data do último pregão na
 * escala antiga e a razão pela qual o preço foi dividido. O motor quer a data
 * do PRIMEIRO pregão na escala nova e o fator multiplicador de quantidade
 * (5 para um desdobramento 5:1), que é o que a transação de desdobramento
 * carrega. A conversão mora aqui, num lugar só, para tela e script lerem o
 * mesmo evento do mesmo jeito.
 *
 * Por que o relatório precisa disso além das transações: quem entrou na
 * carteira hoje não tem transação de evento, e a página do papel desenha os
 * doze meses anteriores à entrada. Sem o evento, o ServiceNow aparecia caindo
 * 80% em dezembro de 2025 e a Sabesp, 80% em abril de 2026.
 */
let eventosOficiais = null;
function lerEventosOficiais() {
  if (eventosOficiais) return eventosOficiais;
  try {
    const arquivo = path.join(ROOT, 'cache', 'simulador-eventos.json');
    eventosOficiais = JSON.parse(fs.readFileSync(arquivo, 'utf8')).series || {};
  } catch { eventosOficiais = dadosDaCarteira()?.eventos?.series || {}; }
  return eventosOficiais;
}

function eventosNaConvencaoDoMotor(ticker, serie) {
  const lista = lerEventosOficiais()[ticker] || [];
  const saida = [];
  for (const e of lista) {
    const razao = Number(e.razao);
    if (!(razao > 0) || Math.abs(razao - 1) < 1e-9) continue;
    // Evento anterior ao começo da série não tem preço a corrigir.
    if (!serie?.d?.length || e.dt < serie.d[0]) continue;
    const primeiroNovo = serie.d.find((d) => d > e.dt) || null;
    if (!primeiroNovo) continue;
    saida.push({ dt: primeiroNovo, fator: 1 / razao, descricao: e.descricao || '' });
  }
  return saida;
}

export function lerHistoricoLocal(tickers) {
  let base = null;
  try { base = JSON.parse(fs.readFileSync(caminhoCotahist(), 'utf8')); } catch { base = dadosDaCarteira()?.cotahist || null; }
  if (!base?.series) return { series: {}, eventos: {}, disponivel: false };

  const pedidos = (tickers || '').split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);
  const series = {};
  const eventos = {};
  const fonte = base.series || {};
  for (const ticker of (pedidos.length ? pedidos : Object.keys(fonte))) {
    if (!fonte[ticker]) {
      // Caixinha CDI, bitcoin, saldo em conta e papel fora do COTAHIST: série
      // construída ou externa, no mesmo formato (api/_sinteticos.js).
      const ultimo = Object.values(fonte).reduce((m, x) => (x?.d?.length && x.d[x.d.length - 1] > m ? x.d[x.d.length - 1] : m), '');
      const sintetica = serieSintetica(ticker, ultimo || null);
      if (sintetica?.d?.length) series[ticker] = sintetica;
      continue;
    }
    series[ticker] = fonte[ticker];
    // Série externa completa o que o COTAHIST não trouxe (o LFTS11 parou em 01/09).
    const externa = SINTETICOS[ticker] ? null : serieSintetica(ticker);
    const fim = series[ticker].d[series[ticker].d.length - 1];
    if (externa?.d?.length && externa.d[externa.d.length - 1] > fim) {
      const k = externa.d.findIndex((d) => d > fim);
      series[ticker] = { d: [...series[ticker].d, ...externa.d.slice(k)], c: [...series[ticker].c, ...externa.c.slice(k)] };
    }
    const lista = eventosNaConvencaoDoMotor(ticker, fonte[ticker]);
    if (lista.length) eventos[ticker] = lista;
  }
  return { series, eventos, disponivel: true, anos: base.anos || [], geradoEm: base.geradoEm || null };
}

// ---------------------------------------------------------------------------
// Autenticação (Supabase Auth)
//
// O domínio de produção da Vercel é público. Em vez de esconder os dados, o
// endpoint que serve a base exige um token válido e o servidor confere com o
// Supabase. As contas são as mesmas do Dashboard de Operações da GTF.
// ---------------------------------------------------------------------------

export function autenticacaoConfigurada() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY);
}

const usuariosEmCache = new Map();
const TTL_USUARIO = 60 * 1000;

export async function usuarioDoToken(token) {
  if (!autenticacaoConfigurada()) return null;
  if (!token) return null;

  const guardado = usuariosEmCache.get(token);
  if (guardado && Date.now() - guardado.ts < TTL_USUARIO) return guardado.usuario;

  try {
    const resposta = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!resposta.ok) return null;
    const corpo = await resposta.json();
    if (!corpo?.id) return null;
    const usuario = { id: corpo.id, email: corpo.email };
    usuariosEmCache.set(token, { ts: Date.now(), usuario });
    return usuario;
  } catch {
    return null;
  }
}

/** Lê o Bearer do cabeçalho, seja objeto de headers ou Headers do fetch. */
export function tokenDoCabecalho(cabecalhos) {
  const bruto = cabecalhos?.authorization || cabecalhos?.Authorization
    || (typeof cabecalhos?.get === 'function' ? cabecalhos.get('authorization') : null);
  const casa = String(bruto || '').match(/^Bearer\s+(.+)$/i);
  return casa ? casa[1].trim() : null;
}

// ---------------------------------------------------------------------------
// Persistência: arquivo local, ou Supabase se estiver configurado.
// ---------------------------------------------------------------------------

const ARQUIVO_DB = path.join(DATA_DIR, 'db.json');
const BASE_VAZIA = { versao: 1, carteiras: [], transacoes: [], preferencias: {} };

function supabaseConfigurado() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * Junta os textos do relatório que vão versionados no repositório.
 *
 * Os textos de histórico e racional são conteúdo editorial, não dado de
 * usuário: nascem aqui e vão no deploy. Mas em produção a base vem do Supabase,
 * e o que está no `sx_base` não conhece esses textos, então eles simplesmente
 * não apareciam. Aqui o que está guardado na base vence o que veio do
 * repositório, papel a papel, para que uma edição feita pela tela não seja
 * desfeita no deploy seguinte.
 */
async function comTextosDoRepo(payload) {
  let doRepo;
  try {
    ({ default: doRepo } = await import('./_textos.js'));
  } catch {
    return payload; // sem textos publicados ainda
  }
  const guardados = payload?.preferencias?.relatorioTextos || {};
  const juntos = {};
  for (const carteiraId of new Set([...Object.keys(doRepo), ...Object.keys(guardados)])) {
    juntos[carteiraId] = { ...(doRepo[carteiraId] || {}), ...(guardados[carteiraId] || {}) };
  }
  return { ...payload, preferencias: { ...(payload?.preferencias || {}), relatorioTextos: juntos } };
}

/* Trade Ideas: qualquer conta autenticada pode ler e gravar. A validação da
 * sessão fica no servidor, junto da proteção das demais áreas do Prisma. */

/**
 * As trade ideas moram numa linha própria da mesma tabela (`id='trade-ideas'`).
 *
 * Linha separada, e não uma chave dentro da base das carteiras, porque o GET
 * de `/api/data` devolve o payload inteiro: manter as ideias separadas preserva
 * a função e o fluxo de gravação próprios desta área. Nenhuma migração é
 * necessária, o `sx_base` já é chaveado por id.
 */
const ARQUIVO_TRADE_IDEAS = path.join(DATA_DIR, 'trade-ideas.json');
const TRADE_IDEAS_VAZIO = { versao: 1, ideias: [] };

async function guardaDaAba(token) {
  if (!autenticacaoConfigurada()) {
    // Servidor local sem Supabase: não há login para apresentar nem gate a
    // aplicar. O mesmo critério do lerBase, pelo mesmo motivo.
    return null;
  }
  const usuario = await usuarioDoToken(token);
  if (!usuario) return { status: 401, body: { erro: 'Faça login para ver as trade ideas.', precisaLogin: true } };
  return barrarArea({ token, area: 'tradeIdeas', usuarioDoToken, autenticacaoConfigurada });
}

export async function lerTradeIdeas({ token = null } = {}) {
  const barrado = await guardaDaAba(token);
  if (barrado) return barrado;

  if (supabaseConfigurado()) {
    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.trade-ideas&select=payload,atualizado_em`;
    const resposta = await fetch(url, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}` } };
    const linhas = await resposta.json();
    return { status: 200, body: { ...(linhas?.[0]?.payload || TRADE_IDEAS_VAZIO), atualizadoEm: linhas?.[0]?.atualizado_em || null } };
  }

  if (NA_VERCEL) return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };

  try {
    return { status: 200, body: JSON.parse(fs.readFileSync(ARQUIVO_TRADE_IDEAS, 'utf8')) };
  } catch {
    return { status: 200, body: TRADE_IDEAS_VAZIO };
  }
}

export async function gravarTradeIdeas(payload, { token = null } = {}) {
  const barrado = await guardaDaAba(token);
  if (barrado) return barrado;

  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.ideias)) {
    return { status: 400, body: { erro: 'Payload inválido.' } };
  }

  if (supabaseConfigurado()) {
    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?on_conflict=id`;
    const resposta = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ id: 'trade-ideas', payload, atualizado_em: new Date().toISOString() }),
    });
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}: ${await resposta.text()}` } };
    return { status: 200, body: { ok: true, destino: 'supabase' } };
  }

  if (NA_VERCEL) return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temporario = `${ARQUIVO_TRADE_IDEAS}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(payload, null, 2));
  fs.renameSync(temporario, ARQUIVO_TRADE_IDEAS);
  return { status: 200, body: { ok: true, destino: 'arquivo' } };
}

/*
 * Carteira privada: só o dono do login vê.
 *
 * A base compartilhada (`id='default'`) é uma linha só, e todo usuário logado lê
 * a linha inteira. Uma flag "privada" dentro dela seria esconder na tela o que o
 * servidor continua entregando a qualquer login. Por isso a privada mora numa
 * linha própria, `privado:<id do usuário no Supabase Auth>`, e o id vem do token
 * conferido aqui no servidor, nunca do corpo da requisição: não há como pedir a
 * linha de outra pessoa.
 *
 * O cliente continua vendo UMA base: a leitura junta as duas, e a gravação
 * separa de novo pela flag `privada` de cada carteira (transações e textos do
 * relatório vão junto com a carteira dona deles). Carteira que troca de flag
 * muda de linha na gravação seguinte.
 */
const idDaLinhaPrivada = (usuario) => `privado:${usuario.id}`;

function separarPrivadas(payload) {
  const carteiras = Array.isArray(payload?.carteiras) ? payload.carteiras : [];
  const privadas = new Set(carteiras.filter((c) => c?.privada === true).map((c) => c.id));
  const textos = payload?.preferencias?.relatorioTextos || {};
  const textosPrivados = {};
  const textosCompartilhados = {};
  for (const [id, t] of Object.entries(textos)) (privadas.has(id) ? textosPrivados : textosCompartilhados)[id] = t;
  const transacoes = Array.isArray(payload?.transacoes) ? payload.transacoes : [];
  return {
    compartilhada: {
      ...Object.fromEntries(Object.entries(payload || {}).filter(([k]) => k !== 'atualizadoEmPrivada')),
      // `privada: false` é só o pedido de tornar pública; na linha compartilhada não precisa ficar.
      carteiras: carteiras.filter((c) => !privadas.has(c.id)).map(({ privada, ...c }) => c),
      transacoes: transacoes.filter((t) => !privadas.has(t.carteiraId)),
      preferencias: { ...(payload?.preferencias || {}), relatorioTextos: textosCompartilhados },
    },
    privada: {
      versao: 1,
      carteiras: carteiras.filter((c) => privadas.has(c.id)),
      transacoes: transacoes.filter((t) => privadas.has(t.carteiraId)),
      relatorioTextos: textosPrivados,
    },
  };
}

function juntarPrivadas(compartilhada, privada) {
  // Carteira marcada privada que por algum motivo ficou na linha compartilhada não sai para ninguém.
  const base = separarPrivadas(compartilhada).compartilhada;
  if (!privada) return base;
  const idsComuns = new Set((base.carteiras || []).map((c) => c.id));
  return {
    ...base,
    // Mesma carteira nas duas linhas (tornada compartilhada depois de importada como privada): vale a compartilhada.
    carteiras: [...base.carteiras, ...(privada.carteiras || []).filter((c) => !idsComuns.has(c.id)).map((c) => ({ ...c, privada: true }))],
    transacoes: [...base.transacoes, ...(privada.transacoes || []).filter((t) => !idsComuns.has(t.carteiraId))],
    preferencias: {
      ...base.preferencias,
      relatorioTextos: { ...(base.preferencias?.relatorioTextos || {}), ...(privada.relatorioTextos || {}) },
    },
  };
}

/*
 * Recorte da base compartilhada pelo acesso do usuário (api/_permissoes.js).
 *
 * Carteira que ele não vê não sai do servidor, com as transações e os textos dela.
 * As que ele vê mas não edita saem marcadas `somenteLeitura`, para a tela travar a
 * edição; quem garante é a gravação, que ignora mudança nelas.
 */
function recortarPorAcesso(base, acesso) {
  if (!acesso || acesso.admin) return base;
  const visiveis = new Set((base.carteiras || []).filter((c) => podeVerCarteira(acesso, c.id)).map((c) => c.id));
  const textos = base.preferencias?.relatorioTextos || {};
  return {
    ...base,
    carteiras: (base.carteiras || []).filter((c) => visiveis.has(c.id))
      .map((c) => (podeEditarCarteira(acesso, c.id) ? c : { ...c, somenteLeitura: true })),
    transacoes: (base.transacoes || []).filter((t) => visiveis.has(t.carteiraId)),
    preferencias: {
      ...(base.preferencias || {}),
      relatorioTextos: Object.fromEntries(Object.entries(textos).filter(([id]) => visiveis.has(id))),
    },
  };
}

/*
 * Gravação de quem não é administrador: parte da base GUARDADA e só troca o que ele
 * pode editar. Sem isso, quem vê três carteiras mandaria uma base com três e apagaria
 * as outras; e quem só lê desfaria na próxima gravação o que um editor mudou.
 */
function mesclarPorAcesso(guardada, entrada, acesso) {
  const base = guardada || BASE_VAZIA;
  const existentes = new Set((base.carteiras || []).map((c) => c.id));
  const editavel = (id) => (existentes.has(id) ? podeEditarCarteira(acesso, id) : !!(acesso.criar && acesso.areas?.carteiras));
  const textosG = base.preferencias?.relatorioTextos || {};
  const textosE = entrada.preferencias?.relatorioTextos || {};
  const novas = (entrada.carteiras || []).filter((c) => !existentes.has(c.id) && editavel(c.id)).map((c) => c.id);
  return {
    novas,
    base: {
      ...base,
      carteiras: [
        ...(base.carteiras || []).filter((c) => !editavel(c.id)),
        ...(entrada.carteiras || []).filter((c) => editavel(c.id)),
      ],
      transacoes: [
        ...(base.transacoes || []).filter((t) => !editavel(t.carteiraId)),
        ...(entrada.transacoes || []).filter((t) => editavel(t.carteiraId)),
      ],
      preferencias: {
        ...(base.preferencias || {}),
        relatorioTextos: {
          ...Object.fromEntries(Object.entries(textosG).filter(([id]) => !editavel(id))),
          ...Object.fromEntries(Object.entries(textosE).filter(([id]) => editavel(id))),
        },
      },
    },
  };
}

const semMarcasDaTela = (payload) => ({
  ...payload,
  carteiras: (payload.carteiras || []).map(({ somenteLeitura, ...c }) => c),
});

async function lerLinhaPrivada(usuario) {
  if (!usuario) return null;
  const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${encodeURIComponent(idDaLinhaPrivada(usuario))}&select=payload,atualizado_em`;
  const resposta = await fetch(url, {
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  // Falha ao ler a privada derruba a leitura: devolver a base sem ela faria a próxima gravação apagá-la.
  if (!resposta.ok) throw new Error(`Supabase HTTP ${resposta.status} na base privada`);
  const linha = (await resposta.json())?.[0];
  return linha ? { payload: linha.payload || null, atualizadoEm: linha.atualizado_em || null } : null;
}

export async function lerBase({ token = null } = {}) {
  // Com login ligado, a base só sai para quem está autenticado.
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) {
    return { status: 401, body: { erro: 'Faça login para ver as carteiras.', precisaLogin: true } };
  }
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (erro) { return { status: 502, body: { erro: erro.message } }; }
  if (acesso.bloqueado) return { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.', bloqueado: true } };
  // Quais áreas o menu mostra. Cada endpoint confere de novo.
  const abas = abasDo(acesso);
  // `fixo` (administrador fixo) e `local` (servidor sem login) dizem à tela quem é o dono: a casca
  // nova (app/js/casca-bandeira.js) liga sozinha para ele. `perfil` é a entrada escolhida em Acessos.
  const meuAcesso = { admin: !!acesso.admin, editar: !!acesso.editar, criar: !!acesso.criar, email: acesso.email || null, inicial: acesso.inicial || null, fixo: !!acesso.fixo, local: !!acesso.local, perfil: acesso.perfil || null };

  if (supabaseConfigurado()) {
    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=payload,atualizado_em`;
    // As duas linhas (compartilhada e privada) saem juntas: em fila, uma esperava a outra.
    const [resposta, lidaPrivada] = await Promise.all([
      fetch(url, {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }),
      lerLinhaPrivada(usuario).then((v) => ({ v }), (erro) => ({ erro })),
    ]);
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}` } };
    const linhas = await resposta.json();
    if (lidaPrivada.erro) return { status: 502, body: { erro: lidaPrivada.erro.message } };
    const privada = lidaPrivada.v;
    const compartilhada = recortarPorAcesso(await comTextosDoRepo(linhas?.[0]?.payload || BASE_VAZIA), acesso);
    const corpo = { ...juntarPrivadas(compartilhada, privada?.payload || null), atualizadoEmPrivada: privada?.atualizadoEm || null };
    // Carimbo de versão: volta na gravação para detectar aba desatualizada.
    return { status: 200, body: { ...corpo, atualizadoEm: linhas?.[0]?.atualizado_em || null, abas, acesso: meuAcesso } };
  }

  if (NA_VERCEL) {
    // Sem Supabase não dá pra gravar na Vercel, mas dá pra LER: a base vai
    // versionada no repositório. Vira painel de leitura, atualizado por push.
    //
    // Falha fechada de propósito: o domínio de produção é público, então a base
    // só sai se o login estiver configurado. Esquecer de definir SUPABASE_URL
    // não pode virar exposição silenciosa.
    if (!autenticacaoConfigurada()) {
      return {
        status: 503,
        body: {
          erro: 'Login não configurado neste ambiente, e sem ele a base não é servida.',
          dica: 'Defina SUPABASE_URL e SUPABASE_ANON_KEY nas variáveis do projeto.',
        },
      };
    }
    try {
      // Import dinâmico: o módulo só existe depois de scripts/publicar-base.mjs.
      const { default: doBundle } = await import('./_base.js');
      return { status: 200, body: { ...recortarPorAcesso(await comTextosDoRepo(doBundle), acesso), somenteLeitura: true, abas, acesso: meuAcesso } };
    } catch {
      return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };
    }
  }

  try {
    return { status: 200, body: { ...(await comTextosDoRepo(JSON.parse(fs.readFileSync(ARQUIVO_DB, 'utf8')))), abas, acesso: meuAcesso } };
  } catch {
    return { status: 200, body: { ...BASE_VAZIA, abas, acesso: meuAcesso } };
  }
}

export async function gravarBase(payload, { token = null } = {}) {
  /*
   * Escrita exige o mesmo login que a leitura.
   *
   * O `lerBase` já barrava anônimo, mas esta função não recebia token nenhum:
   * um PUT em /api/data de qualquer lugar da internet substituía a base inteira
   * das carteiras. O domínio de produção é público, então isso era gravável por
   * qualquer um que soubesse a URL. Conferido em produção em 13/08/2026: o GET
   * devolvia 401 e o PUT chegava até a validação de payload.
   *
   * A condição é a mesma do `lerBase`, e não "sempre exigir", porque no servidor
   * local não há Supabase configurado e não existe login para apresentar.
   */
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) {
    return { status: 401, body: { erro: 'Faça login para alterar as carteiras.', precisaLogin: true } };
  }

  if (!payload || typeof payload !== 'object') return { status: 400, body: { erro: 'Payload inválido.' } };

  let acesso;
  try { acesso = await acessoDe(usuario); } catch (erro) { return { status: 502, body: { erro: erro.message } }; }
  if (acesso.bloqueado) return { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso.', bloqueado: true } };

  if (supabaseConfigurado()) {
    const carimboPrivadaTrazido = payload.atualizadoEmPrivada ?? null;
    // Lida uma vez só: serve à privacidade pegajosa aqui e ao carimbo lá embaixo.
    const guardadaPrivada = usuario ? await lerLinhaPrivada(usuario).catch(() => undefined) : null;
    if (guardadaPrivada === undefined) return { status: 502, body: { erro: 'Não consegui conferir a base privada.' } };
    /*
     * Privacidade pegajosa: carteira que JÁ está na linha privada do usuário continua
     * privada, a não ser que a tela mande `privada: false` explícito (o botão do
     * cadeado). Marca ausente não é "tornar pública": é código velho ou uma
     * normalização que perdeu o campo, e foi exatamente assim que a primeira privada
     * vazou em 29/09/2026. O carimbo abaixo já barra aba velha; isto barra o resto.
     */
    const idsPrivados = new Set((guardadaPrivada?.payload?.carteiras || []).map((c) => c.id));
    if (idsPrivados.size) {
      payload = {
        ...payload,
        carteiras: (payload.carteiras || []).map((c) => (idsPrivados.has(c.id) && c.privada !== false && c.privada !== true ? { ...c, privada: true } : c)),
      };
    }
    const partes = separarPrivadas(semMarcasDaTela(payload));
    if (partes.privada.carteiras.length && !usuario) {
      return { status: 400, body: { erro: 'Carteira privada exige login.' } };
    }
    payload = partes.compartilhada;
    if (!acesso.admin) {
      // Parte da base guardada e troca só o que este login pode editar.
      const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=payload`, {
        headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
      });
      if (!r.ok) return { status: 502, body: { erro: `Supabase HTTP ${r.status}` } };
      const mescla = mesclarPorAcesso((await r.json())?.[0]?.payload || null, payload, acesso);
      payload = { ...mescla.base, atualizadoEm: payload.atualizadoEm };
      // Quem vê só algumas carteiras e cria uma nova passa a ver a nova.
      if (mescla.novas.length && Array.isArray(acesso.carteiras)) {
        const dados = await lerPermissoes();
        const email = String(usuario?.email || '').toLowerCase();
        const atual = dados.usuarios?.[email] || { ...dados.padrao };
        await gravarPermissoes({
          ...dados,
          usuarios: { ...dados.usuarios, [email]: { ...atual, carteiras: [...new Set([...(atual.carteiras === 'todas' ? [] : atual.carteiras || []), ...mescla.novas])] } },
        });
      }
    }
    /*
     * Escrita cega apaga o trabalho de quem gravou antes.
     *
     * Uma aba aberta guarda a base do momento em que carregou e regrava tudo a
     * cada edição. Enquanto ela estiver aberta, qualquer gravação feita por
     * fora volta atrás sozinha: aconteceu com a correção do desdobramento da
     * Dell, publicada às 04:42 e desfeita às 04:50 por uma aba que ainda tinha
     * a base velha. Aqui a gravação só passa se o carimbo que o cliente
     * carregou for o que está guardado.
     */
    const atual = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=atualizado_em`, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (atual.ok) {
      const guardado = (await atual.json())?.[0]?.atualizado_em || null;
      const trazido = payload.atualizadoEm ?? null;
      if (guardado && trazido && guardado !== trazido) {
        return {
          status: 409,
          body: {
            erro: 'A base foi alterada por outra sessão depois que esta tela carregou.',
            dica: 'Recarregue a página para pegar a versão nova antes de salvar.',
            desatualizado: true,
          },
        };
      }
    }

    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?on_conflict=id`;
    const cabecalhoGravacao = {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    };
    /*
     * A linha privada tem carimbo próprio, conferido como o da compartilhada.
     *
     * Ela é regravada INTEIRA a cada salvamento, e sem conferência uma aba aberta
     * antes de uma importação apagava o que foi importado: em 29/09/2026 a C1 foi
     * gravada direto no Supabase e sumiu minutos depois, levada por uma aba que
     * ainda tinha a versão sem ela. Aba sem carimbo (código antigo) também é
     * recusada quando a linha existe, porque não há como saber o que ela viu.
     */
    let carimboPrivada = null;
    if (usuario) {
      const guardada = guardadaPrivada;
      if (guardada && guardada.atualizadoEm !== carimboPrivadaTrazido) {
        return {
          status: 409,
          body: {
            erro: 'Suas carteiras privadas mudaram depois que esta tela carregou.',
            dica: 'Recarregue a página para pegar a versão nova antes de salvar.',
            desatualizado: true,
          },
        };
      }
    }
    // A privada primeiro: se ela falhar, a compartilhada não é tocada e o cliente guarda tudo no navegador.
    if (usuario) {
      const privada = await fetch(url, {
        method: 'POST',
        headers: cabecalhoGravacao,
        body: JSON.stringify({ id: idDaLinhaPrivada(usuario), payload: partes.privada, atualizado_em: new Date().toISOString() }),
      });
      if (!privada.ok) return { status: 502, body: { erro: `Supabase HTTP ${privada.status} na base privada: ${await privada.text()}` } };
      carimboPrivada = (await lerLinhaPrivada(usuario).catch(() => null))?.atualizadoEm || null;
    }
    const resposta = await fetch(url, {
      method: 'POST',
      headers: cabecalhoGravacao,
      body: JSON.stringify({ id: 'default', payload, atualizado_em: new Date().toISOString() }),
    });
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}: ${await resposta.text()}` } };
    // Devolve o carimbo novo para a aba seguir gravando sem recarregar.
    const depois = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=atualizado_em`, {
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
    }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    return { status: 200, body: { ok: true, destino: 'supabase', atualizadoEm: depois?.[0]?.atualizado_em || null, atualizadoEmPrivada: carimboPrivada } };
  }

  if (NA_VERCEL) return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };

  // Grava atômico: escreve temporário e renomeia, pra nunca deixar db.json pela metade.
  const temporario = `${ARQUIVO_DB}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(payload, null, 2));
  fs.renameSync(temporario, ARQUIVO_DB);
  return { status: 200, body: { ok: true, destino: 'arquivo', caminho: ARQUIVO_DB } };
}

export function estadoDoAmbiente() {
  // A URL e a chave publicável do Supabase são feitas para ficar no navegador.
  // A service role key nunca aparece aqui.
  // Na Vercel só é "leitura" se a base realmente veio no bundle. Sem ela o app
  // cai no navegador, e dizer outra coisa na tela seria mentira.
  const baseNoBundle = NA_VERCEL && fs.existsSync(path.join(ROOT, 'api', '_base.js'));
  return {
    brapiToken: !!process.env.BRAPI_TOKEN,
    supabase: supabaseConfigurado(),
    persistencia: supabaseConfigurado() ? 'supabase'
      : NA_VERCEL ? (baseNoBundle && autenticacaoConfigurada() ? 'leitura' : 'navegador')
      : 'arquivo',
    vercel: NA_VERCEL,
    cotahist: fs.existsSync(caminhoCotahist()) || !!dadosDaCarteira()?.cotahist?.series,
    login: autenticacaoConfigurada(),
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || null,
    // Telas que só funcionam nesta máquina (saúde lida dos logs).
    recursosLocais: recursosLocais(),
  };
}

/**
 * PRISMA_RECURSOS_LOCAIS=1 liga o que depende do disco desta máquina: a saúde dos dados lida de
 * cache/ e dos logs. (O Guia de Ações saiu daqui: mora no sx_base, api/_guia.js.)
 * O server.js liga; na Vercel fica desligado, e as rotas respondem 404.
 */
export function recursosLocais() {
  return process.env.PRISMA_RECURSOS_LOCAIS === '1';
}

export { ROOT, CACHE_DIR, DATA_DIR };

/**
 * Tela Acessos: lista os logins do Supabase Auth com a regra de cada um, e grava.
 * Só administrador; a lista de carteiras é a compartilhada inteira (as privadas são
 * de cada dono e não entram em permissão de ninguém).
 */
export async function executarAcessos({ method = 'GET', body = null, token = null } = {}) {
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) return { status: 401, body: { erro: 'Faça login.', precisaLogin: true } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (erro) { return { status: 502, body: { erro: erro.message } }; }
  if (!acesso.admin) return { status: 403, body: { erro: 'Só administradores gerenciam acessos.' } };

  try {
    if (method === 'PUT' || method === 'POST') {
      const salvo = await gravarPermissoes(body || {});
      return { status: 200, body: { ok: true, atualizadoEm: salvo.atualizadoEm } };
    }
    if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
    const dados = await lerPermissoes();
    let usuarios = [];
    try { usuarios = await listarUsuariosDoAuth(); } catch (erro) { return { status: 502, body: { erro: erro.message } }; }
    let carteiras = [];
    if (supabaseConfigurado()) {
      const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=payload`, {
        headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
      });
      if (r.ok) carteiras = ((await r.json())?.[0]?.payload?.carteiras || []).map((c) => ({ id: c.id, nome: c.nome, cor: c.cor || null }));
    } else {
      try { carteiras = JSON.parse(fs.readFileSync(ARQUIVO_DB, 'utf8')).carteiras.map((c) => ({ id: c.id, nome: c.nome, cor: c.cor || null })); } catch { /* sem base local */ }
    }
    return {
      status: 200,
      body: { areas: AREAS, adminsFixos: ADMINS_FIXOS, padraoInicial: PADRAO_INICIAL, permissoes: dados, usuarios, carteiras, eu: acesso.email || null },
    };
  } catch (erro) {
    return { status: 500, body: { erro: erro.message } };
  }
}
