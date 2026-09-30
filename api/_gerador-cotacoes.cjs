/* =============================================================================
   /api/cotacoes — preços da B3
   -----------------------------------------------------------------------------
   O navegador não chama as fontes direto (CORS), e as fontes gratuitas limitam
   por IP — na Vercel o IP é compartilhado, então isso acontece de verdade.
   Por isso a busca é em camadas, da mais barata para a mais cara:

     1. Yahoo v7/quote em LOTE — 1 requisição para todos os papéis. Precisa de
        cookie + crumb, que ficam guardados em memória e valem por horas.
     2. Yahoo v8/chart papel a papel, no máximo 2 de cada vez, com uma nova
        tentativa se vier 429. Só roda para o que faltou no passo 1.
     3. brapi.dev, se BRAPI_TOKEN estiver definido (token grátis em brapi.dev).
     4. Último preço bom guardado em memória — melhor mostrar o preço das 15h32
        com o horário na tela do que deixar a carteira sem marcação a mercado.

   Uso:  GET /api/cotacoes?tickers=PETR4,VALE3
   Volta: { precos:{ PETR4:{preco,fechAnt,nome,em,velho} }, faltando:[], em }
   ========================================================================== */
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* Sobrevive entre invocações enquanto a instância estiver quente. */
const cacheUltimoBom = new Map();   // TICKER -> { preco, fechAnt, nome, em }
let sessao = { cookie: '', crumb: '', em: 0 };

/* ------------------------------------------------------- 1. lote (crumb) -- */
async function abrirSessao() {
  if (sessao.crumb && Date.now() - sessao.em < 6 * 3600e3) return sessao;

  const r1 = await fetch('https://fc.yahoo.com/', {
    headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(6000),
  });
  const bruto = typeof r1.headers.getSetCookie === 'function'
    ? r1.headers.getSetCookie()
    : [r1.headers.get('set-cookie')].filter(Boolean);
  const cookie = bruto.map((c) => String(c).split(';')[0]).join('; ');
  if (!cookie) throw new Error('sem cookie');

  const r2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
    headers: { 'User-Agent': UA, Cookie: cookie }, signal: AbortSignal.timeout(6000),
  });
  if (!r2.ok) throw new Error('crumb ' + r2.status);
  const crumb = (await r2.text()).trim();
  if (!crumb || crumb.length > 40 || /\s/.test(crumb)) throw new Error('crumb inválido');

  sessao = { cookie, crumb, em: Date.now() };
  return sessao;
}

async function loteYahoo(tickers) {
  const s = await abrirSessao();
  const url = 'https://query1.finance.yahoo.com/v7/finance/quote' +
    `?symbols=${tickers.map((t) => t + '.SA').join(',')}` +
    `&crumb=${encodeURIComponent(s.crumb)}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, Cookie: s.cookie, Accept: 'application/json' },
    signal: AbortSignal.timeout(9000),
  });
  if (r.status === 401 || r.status === 403) { sessao = { cookie:'', crumb:'', em:0 }; throw new Error('sessão expirou'); }
  if (!r.ok) throw new Error('lote ' + r.status);

  const j = await r.json();
  const res = (j && j.quoteResponse && j.quoteResponse.result) || [];
  const out = {};
  for (const q of res) {
    if (typeof q.regularMarketPrice === 'number' && q.regularMarketPrice > 0) {
      out[String(q.symbol).replace(/\.SA$/, '')] = {
        preco: q.regularMarketPrice,
        fechAnt: typeof q.regularMarketPreviousClose === 'number' ? q.regularMarketPreviousClose : null,
        nome: q.longName || q.shortName || null,
        em: q.regularMarketTime ? q.regularMarketTime * 1000 : Date.now(),
      };
    }
  }
  return out;
}

/* ------------------------------------------------- 2. chart papel a papel --
   O limite de requisições do Yahoo é POR HOST: dá para o query1 responder 429
   enquanto o query2 responde 200 normalmente. Então cada papel começa por um
   host diferente e, se levar 429, repete no outro. Na prática isso dobra a
   folga e é o que faz a cotação funcionar de verdade em IP compartilhado. */
const HOSTS = ['query2', 'query1'];

async function chartNoHost(host, ticker) {
  const r = await fetch(
    `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}.SA?interval=1d&range=1d`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) }
  );
  if (r.status === 429) return 'limite';
  if (!r.ok) return null;

  const j = await r.json();
  const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
  if (!m || typeof m.regularMarketPrice !== 'number' || !(m.regularMarketPrice > 0)) return null;
  return {
    preco: m.regularMarketPrice,
    fechAnt: typeof m.chartPreviousClose === 'number' ? m.chartPreviousClose : null,
    nome: m.longName || m.shortName || null,
    em: m.regularMarketTime ? m.regularMarketTime * 1000 : Date.now(),
  };
}

/** `alterna` distribui os papéis entre os hosts para não concentrar num só. */
async function chartYahoo(ticker, alterna = 0) {
  const ordem = alterna % 2 ? [HOSTS[1], HOSTS[0]] : HOSTS;
  for (const host of ordem) {
    let r = null;
    try { r = await chartNoHost(host, ticker); } catch (e) { continue; }
    if (r === 'limite') { await espera(250); continue; }   // tenta o outro host
    if (r) return r;
  }
  return null;
}

/** Roda a fila com no máximo `n` em paralelo — evita tomar 429 em rajada. */
async function fila(itens, n, tarefa) {
  const q = [...itens];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) await tarefa(q.shift());
  }));
}

/* ------------------------------------------------------- 2b. Fundamentus ---
   Fonte que sobrou depois que o Yahoo passou a bloquear IP de datacenter (a
   Vercel toma 429 sempre) e a brapi passou a exigir token. Não pede cadastro,
   responde da Vercel e traz o preço com a data.

   Importante: é o FECHAMENTO do último pregão, não intradiário — durante o
   pregão o número é o de ontem. Por isso a cotação vem carimbada com a data,
   que o dashboard mostra na tela. */
async function fundamentus(ticker) {
  const r = await fetch(`https://www.fundamentus.com.br/detalhes.php?papel=${encodeURIComponent(ticker)}`,
    { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) return null;

  // a página é ISO-8859-1; decodificar errado quebra os acentos dos rótulos
  const html = new TextDecoder('iso-8859-1').decode(await r.arrayBuffer());

  const campo = (rotulo) => {
    const m = html.match(new RegExp(rotulo + '\\s*</span>[\\s\\S]{0,300}?<span class="txt">\\s*([^<]{1,40})</span>'));
    return m ? m[1].trim() : null;
  };
  const numero = (s) => {
    if (!s) return null;
    const v = Number(String(s).replace(/\./g, '').replace(',', '.'));
    return isFinite(v) && v > 0 ? v : null;
  };

  const preco = numero(campo('Cotação'));
  if (preco == null) return null;

  const dataBr = campo('Data últ cot');                       // "28/07/2026"
  const iso = dataBr && /^\d{2}\/\d{2}\/\d{4}$/.test(dataBr)
    ? dataBr.split('/').reverse().join('-') : null;

  return {
    preco,
    fechAnt: null,                       // a página não traz o fechamento anterior
    nome: campo('Empresa') || null,
    em: iso ? new Date(iso + 'T18:00:00-03:00').getTime() : Date.now(),
    fechamentoDe: iso,                   // marca que é preço de fechamento
  };
}

/* ------------------------------------------------------------- 3. brapi ---
   Fonte preferida quando há token: é brasileira, feita pra B3, e responde
   todos os papéis numa requisição só. Token grátis em brapi.dev/dashboard,
   depois `vercel env add BRAPI_TOKEN`. */
async function brapiLote(tickers, token) {
  const r = await fetch(
    `https://brapi.dev/api/quote/${tickers.join(',')}?token=${encodeURIComponent(token)}`,
    { signal: AbortSignal.timeout(9000) }
  );
  if (!r.ok) throw new Error('brapi ' + r.status);
  const j = await r.json();
  const out = {};
  for (const q of (j && j.results) || []) {
    if (typeof q.regularMarketPrice === 'number' && q.regularMarketPrice > 0) {
      out[String(q.symbol).toUpperCase()] = {
        preco: q.regularMarketPrice,
        fechAnt: typeof q.regularMarketPreviousClose === 'number' ? q.regularMarketPreviousClose : null,
        nome: q.longName || q.shortName || null,
        em: Date.now(),
      };
    }
  }
  return out;
}

/* --------------------------------------------------------------- handler -- */
module.exports = async (req, res) => {
  const tickers = String((req.query && req.query.tickers) || '')
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter((t) => /^[A-Z]{4}[0-9]{1,2}$/.test(t))
    .filter((t, i, a) => a.indexOf(t) === i)
    .slice(0, 60);

  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!tickers.length) { res.status(400).json({ erro: 'informe ?tickers=PETR4,VALE3' }); return; }

  // Teto de tempo: quando as fontes estão bloqueando, é melhor devolver o que
  // tiver rápido — o front completa o resto com a lista de preços manuais.
  const comecou = Date.now();
  const estourou = (ms) => Date.now() - comecou > ms;

  const precos = {};
  const fontes = {};
  const guardar = (t, cot, fonte) => {
    if (!cot) return;
    precos[t] = cot;
    fontes[t] = fonte;
    cacheUltimoBom.set(t, { ...cot, guardadoEm: Date.now() });
  };

  // 1) brapi em lote — só com token, mas é a única que dá preço INTRADIÁRIO.
  //    Token grátis em brapi.dev + `vercel env add BRAPI_TOKEN`.
  const token = process.env.BRAPI_TOKEN || '';
  if (token) {
    try {
      const lote = await brapiLote(tickers, token);
      for (const t of Object.keys(lote)) guardar(t, lote[t], 'brapi');
    } catch (e) { fontes._brapi = String(e && e.message).slice(0, 60); }
  }

  // 2) Fundamentus — fechamento do último pregão. É o que funciona de graça a
  //    partir da Vercel, então na prática é a fonte que sustenta o dashboard.
  let faltam = tickers.filter((t) => !(t in precos));
  if (faltam.length) {
    await fila(faltam, 3, async (t) => {
      if (estourou(9000)) return;    // desiste do resto em vez de segurar a resposta
      try { guardar(t, await fundamentus(t), 'fundamentus'); } catch (e) { /* segue */ }
    });
  }

  // 3) Yahoo, alternando os dois hosts. De IP residencial costuma funcionar; de
  //    datacenter (Vercel) quase sempre responde 429. Fica como reserva.
  faltam = tickers.filter((t) => !(t in precos));
  if (faltam.length && !estourou(11000)) {
    let i = 0;
    await fila(faltam, 2, async (t) => {
      if (estourou(13000)) return;
      try { guardar(t, await chartYahoo(t, i++), 'yahoo'); } catch (e) { /* segue */ }
    });
  }

  // 4) último preço bom conhecido, marcado como velho
  for (const t of tickers) {
    if (t in precos) continue;
    const velho = cacheUltimoBom.get(t);
    if (velho) { precos[t] = { ...velho, velho: true }; fontes[t] = 'cache'; }
  }

  const faltando = tickers.filter((t) => !(t in precos));

  /* Quanto tempo a borda pode guardar a resposta depende do TIPO de preço:
     preço de fechamento muda uma vez por dia, então segurar por 2 minutos era
     mandar a função rodar centenas de vezes por dia para devolver o mesmo
     número. Meia hora aqui corta isso em ~15x sem a cliente perceber nada. */
  const valores = Object.values(precos);
  const soFechamento = valores.length && valores.every((p) => p.fechamentoDe);

  res.setHeader('Cache-Control',
    faltando.length  ? 's-maxage=30, stale-while-revalidate=300'      // tenta de novo logo
    : soFechamento   ? 's-maxage=1800, stale-while-revalidate=21600'  // fechamento: 30 min
                     : 's-maxage=120, stale-while-revalidate=900');   // intradiário: 2 min

  const out = { precos, faltando, em: new Date().toISOString() };
  if (req.query && req.query.debug) out.fontes = fontes;
  res.status(200).json(out);
};
