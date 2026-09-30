/* =============================================================================
   /api/quote — proxy de cotações B3 (função serverless da Vercel)
   -----------------------------------------------------------------------------
   O navegador não pode chamar o Yahoo Finance direto (sem CORS); esta função
   busca em lote no Yahoo (sufixo .SA) e completa o que faltar na brapi.dev.
   Uso:  GET /api/quote?tickers=PETR4,MXRF11,AAPL34
   Resposta: { "prices": { "PETR4": 39.25, ... }, "missing": ["XXXX11"] }

   Opcional: definir BRAPI_TOKEN nas Environment Variables da Vercel melhora o
   fallback (sem token, a brapi só responde os papéis mais líquidos).
   ========================================================================== */
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

module.exports = async (req, res) => {
  const tickers = String((req.query && req.query.tickers) || "")
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter((t) => /^[A-Z][A-Z0-9]{2,9}$/.test(t))
    .slice(0, 80); // limite de papéis por chamada

  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!tickers.length) {
    res.status(400).json({ error: "informe ?tickers=PETR4,VALE3,…" });
    return;
  }

  const prices = {};
  const debug = { yahoo: null };

  // 1) Yahoo Finance em lote (spark aceita vários símbolos de uma vez)
  try {
    const symbols = tickers.map((t) => t + ".SA").join(",");
    const r = await fetch(
      `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${encodeURIComponent(symbols)}&range=1d&interval=1d`,
      { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(9000) }
    );
    debug.yahoo = { status: r.status };
    if (r.ok) {
      const j = await r.json();
      const results = (j && j.spark && j.spark.result) || [];
      debug.yahoo.results = results.length;
      for (const item of results) {
        const meta = item && item.response && item.response[0] && item.response[0].meta;
        const p = meta && meta.regularMarketPrice;
        if (typeof p === "number" && p > 0) prices[String(meta.symbol).replace(/\.SA$/, "")] = p;
      }
    } else {
      debug.yahoo.body = (await r.text().catch(() => "")).slice(0, 120);
    }
  } catch (e) { debug.yahoo = { erro: String(e && e.message).slice(0, 120) }; }

  // 2) fallback brapi.dev para o que faltou (1 papel por chamada)
  const rest = tickers.filter((t) => !(t in prices));
  const token = process.env.BRAPI_TOKEN || "";
  await Promise.all(
    rest.map(async (t) => {
      try {
        const r = await fetch(
          `https://brapi.dev/api/quote/${encodeURIComponent(t)}${token ? "?token=" + encodeURIComponent(token) : ""}`,
          { signal: AbortSignal.timeout(9000) }
        );
        const j = await r.json();
        const p = j && j.results && j.results[0] && j.results[0].regularMarketPrice;
        if (typeof p === "number" && p > 0) prices[t] = p;
      } catch (e) { /* fica em missing */ }
    })
  );

  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300"); // 1 min de cache no edge
  const out = { prices, missing: tickers.filter((t) => !(t in prices)) };
  if (req.query && req.query.debug) out.debug = debug;
  res.status(200).json(out);
};
