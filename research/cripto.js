/* Criptomoedas do site (research/#/cripto e #/cripto/<SÍMBOLO>, desde 24/11/2026). Pedido do dono: "adicionar as
 * principais criptos também pra conseguirmos pesquisar e ver gráfico. bota top 10 marketcap".
 *
 * - A LISTA e as SÉRIES vêm de historico/cripto/ (scripts/historico-cripto.mjs, refeito na tarefa da noite): as dez
 *   maiores por valor de mercado na CoinGecko, sem stablecoin e sem token de outro ativo (a regra da faixa do topo),
 *   e o fechamento diário em dólares de cada uma, do Yahoo Finance. O dia é o UTC: fecha às 21h de Brasília.
 * - A posição (nº 1 a 10) é na lista, sem as stablecoins: a Hyperliquid é a 7ª aqui e a 10ª na CoinGecko, e a página
 *   diz as duas.
 * - O PREÇO DE AGORA é o da CoinGecko: a faixa do topo já busca a lista no navegador (app.js, carregarCriptos) e
 *   entrega aqui por `receberVivas`; com mais de 3 minutos, a página pede de novo (as dez numa chamada), e de 2 em 2
 *   minutos enquanto está aberta e visível. Sem a CoinGecko, a Binance da moeda aberta (par contra USDT, só ticker
 *   de hoje e a 15% do último fechamento); sem nenhuma, o último fechamento, com a data.
 * - Em dólar, como o mercado cota cripto (a regra da faixa, 16/11/2026).
 * - Mesmos períodos do gráfico das ações (FAIXAS do app.js, de 1M a Máx) e a mesma régua da janela
 *   (`inicioDaJanela`: meses de calendário até o último ponto); moeda mais nova que a janela começa no primeiro dia e
 *   o texto diz "desde".
 * - Arquivo que não existe chega na Vercel como a página do site, com status 200: JSON que não lê vale como "não tem".
 *
 * Sem export: carrega como script comum e deixa tudo em PrismaCripto. As contas sem tela (busca, casas do preço,
 * ponto de agora) são testadas em tests/cripto-site.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const VIVAS_MS = 3 * 60000; // cotação da CoinGecko com mais que isso: pede de novo ao abrir a página
  const INTERVALO_MS = 2 * 60000;

  /* ------------------------------------------------------------ lista e preço de agora */
  let lista = null; let pedidoLista = null;
  const aoChegarLista = [];
  /** historico/cripto/lista.json, uma vez por página; falha de rede tenta de novo no próximo pedido. */
  function carregarLista() {
    if (lista) return Promise.resolve(lista);
    if (!pedidoLista) {
      pedidoLista = fetch('/historico/cripto/lista.json')
        .then((r) => (r.ok ? r.text() : null))
        .then((t) => { try { const j = JSON.parse(t); return Array.isArray(j?.criptos) && j.criptos.length ? j : null; } catch (e) { return null; } })
        .catch(() => null)
        .then((j) => {
          pedidoLista = null;
          if (j) { lista = j; aoChegarLista.splice(0).forEach((f) => { try { f(j); } catch (e) { /* nada */ } }); }
          return j;
        });
    }
    return pedidoLista;
  }
  const aoChegar = (f) => { if (lista) f(lista); else aoChegarLista.push(f); };
  const daLista = (s) => (lista?.criptos || []).find((c) => c.s === String(s || '').toUpperCase()) || null;

  // símbolo -> { id, preco, d1, vm, vol, img, em (ms da cotação), fonte }
  const vivas = new Map();
  let vivasEm = 0;
  /** A lista da CoinGecko (/coins/markets, em dólar): a da faixa do topo ou a pedida aqui. */
  function receberVivas(arr) {
    let n = 0;
    for (const c of arr || []) {
      if (!c || !c.symbol || !fin(c.current_price)) continue;
      const s = String(c.symbol).toUpperCase();
      // Dois tokens com o mesmo símbolo: vale o da lista (pelo id); fora dela, o que chegou primeiro (o de maior valor).
      const daqui = daLista(s);
      if (daqui?.id && c.id && daqui.id !== c.id) continue;
      if (!daqui && vivas.has(s) && vivas.get(s).id !== c.id) continue;
      const em = Date.parse(c.last_updated || '') || Date.now();
      vivas.set(s, { id: c.id, preco: c.current_price, d1: fin(c.price_change_percentage_24h) ? c.price_change_percentage_24h / 100 : null, vm: fin(c.market_cap) && c.market_cap > 0 ? c.market_cap : null, vol: fin(c.total_volume) ? c.total_volume : null, img: c.image || null, em, fonte: 'CoinGecko' });
      n++;
    }
    if (n) vivasEm = Date.now();
    return n;
  }
  let pedidoVivas = null;
  function atualizarVivas() {
    if (pedidoVivas) return pedidoVivas;
    const ids = (lista?.criptos || []).map((c) => c.id).filter(Boolean);
    pedidoVivas = (async () => {
      try {
        const url = ids.length
          ? `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(','))}&price_change_percentage=24h`
          : 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=40&page=1&price_change_percentage=24h';
        const r = await fetch(url);
        if (r.ok) receberVivas(await r.json());
      } catch (e) { /* fica a anterior, ou a Binance da moeda aberta */ }
      pedidoVivas = null;
    })();
    return pedidoVivas;
  }
  /** Reserva da moeda aberta: Binance, par contra USDT, só ticker de hoje e perto do último fechamento. */
  async function vivaDaBinance(s, ultimo) {
    try {
      const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(s)}USDT`);
      if (!r.ok) return null;
      const x = await r.json();
      const preco = Number(x.lastPrice);
      if (!(preco > 0) || !(Date.now() - Number(x.closeTime) < 3600000)) return null;
      if (fin(ultimo) && Math.abs(preco / ultimo - 1) > 0.15) return null;
      const viva = { id: null, preco, d1: fin(Number(x.priceChangePercent)) ? Number(x.priceChangePercent) / 100 : null, vm: null, vol: Number(x.quoteVolume) || null, img: null, em: Number(x.closeTime) || Date.now(), fonte: 'Binance' };
      vivas.set(String(s).toUpperCase(), viva);
      return viva;
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------ contas sem tela */
  /** Casas do preço: nenhuma de 10 mil para cima, duas de 1 a 10 mil, quatro algarismos significativos abaixo de 1. */
  function casasDoPreco(v) {
    if (!fin(v) || v === 0) return 2;
    const a = Math.abs(v);
    if (a >= 10000) return 0;
    if (a >= 1) return 2;
    return Math.min(10, Math.ceil(-Math.log10(a)) + 3);
  }
  /** Casas do eixo: as que as marcas pedem, e nenhuma a mais (0,06 e 0,07 com duas; 0,055 e 0,060 com três). */
  function casasDosTicks(ticks) {
    let casas = 0;
    for (const v of ticks || []) {
      if (!fin(v)) continue;
      const s = String(Number(Math.abs(v).toFixed(10)));
      const e = /e-(\d+)$/.exec(s);
      const c = e ? Number(e[1]) + ((s.split('e')[0].split('.')[1] || '').length) : (s.split('.')[1] || '').length;
      casas = Math.max(casas, c);
    }
    return Math.min(casas, 10);
  }
  /**
   * As da lista que casam com o texto da busca, na ordem da lista; "cripto" (e o começo de "criptomoedas") traz as dez.
   * `exata`: o símbolo ou o nome é o texto inteiro (BTC, bitcoin), ou o texto é "cripto", e o grupo sobe na busca.
   */
  function achar(q, n = 10, criptos = lista?.criptos || []) {
    const t = norm(q).trim().replace(/\s+/g, ' ');
    if (!t || !criptos.length) return [];
    if (t.length >= 4 && ('criptomoedas'.startsWith(t) || /^cripto/.test(t) || t === 'crypto')) return criptos.slice(0, n).map((c) => ({ ...c, exata: true }));
    const nota = (c) => {
      const s = norm(c.s); const nome = norm(c.n); const id = norm(c.id);
      if (s === t || nome === t) return 0;
      if (s.startsWith(t)) return 1;
      if (nome.startsWith(t) || id.startsWith(t)) return 2;
      if (t.length >= 3 && (nome.includes(t) || id.includes(t))) return 3;
      return null;
    };
    return criptos.map((c) => ({ c, k: nota(c) })).filter((x) => x.k !== null)
      .sort((a, b) => a.k - b.k || (a.c.pos || 99) - (b.c.pos || 99)).slice(0, n)
      .map((x) => ({ ...x.c, exata: x.k === 0 }));
  }
  /** A série com o preço de agora no fim, quando ele é de um dia (UTC) depois do último fechamento. */
  function comPrecoDeAgora(d, c, viva) {
    if (!viva || !fin(viva.preco) || !d.length) return { d, c, agora: false };
    const dia = new Date(viva.em || Date.now()).toISOString().slice(0, 10);
    if (!(dia > d[d.length - 1])) return { d, c, agora: false };
    return { d: [...d, dia], c: [...c, viva.preco], agora: true };
  }
  /*
   * O diário do gráfico avançado (research/grafico-avancado.js, { d, o, h, l, c, v, soFechamento }) a partir do arquivo
   * da moeda (pedido do dono, 24/11/2026: "pq não tem gráfico de vela pras criptos?"). Velas quando o arquivo traz
   * abertura, máxima e mínima (desde 24/11/2026); arquivo mais velho, só com o fechamento, vira a linha. `hoje`: a vela
   * do dia UTC ainda aberto, que só entra depois do último dia do arquivo.
   */
  function diarioDaMoeda(arq, hoje = null) {
    if (!arq || !Array.isArray(arq.d) || !Array.isArray(arq.c)) return null;
    const velas = Array.isArray(arq.o) && Array.isArray(arq.h) && Array.isArray(arq.l);
    const out = { d: [], o: [], h: [], l: [], c: [], v: velas && Array.isArray(arq.v) ? [] : null, soFechamento: !velas };
    for (let k = 0; k < arq.d.length; k++) {
      const c = arq.c[k];
      if (!fin(c) || !(c > 0) || (out.d.length && !(arq.d[k] > out.d[out.d.length - 1]))) continue;
      const o = velas && fin(arq.o[k]) ? arq.o[k] : c; const h = velas && fin(arq.h[k]) ? arq.h[k] : c; const l = velas && fin(arq.l[k]) ? arq.l[k] : c;
      out.d.push(arq.d[k]); out.o.push(o); out.h.push(Math.max(h, o, c)); out.l.push(Math.min(l, o, c)); out.c.push(c);
      if (out.v) out.v.push(fin(arq.v[k]) ? arq.v[k] : null);
    }
    if (!out.d.length) return null;
    if (hoje && hoje.d > out.d[out.d.length - 1] && [hoje.o, hoje.h, hoje.l, hoje.c].every((x) => fin(x) && x > 0)) {
      const so = out.soFechamento;
      out.d.push(hoje.d); out.c.push(hoje.c);
      out.o.push(so ? hoje.c : hoje.o); out.h.push(so ? hoje.c : Math.max(hoje.h, hoje.o, hoje.c)); out.l.push(so ? hoje.c : Math.min(hoje.l, hoje.o, hoje.c));
      if (out.v) out.v.push(null);
      out.doDia = { d: hoje.d };
    }
    return out;
  }
  /*
   * A vela do dia UTC ainda aberto: a da Binance (par contra USDT, abertura, máxima e mínima do dia de verdade),
   * fechando no preço de agora; sem ela (o Monero não está lá), abertura no último fechamento e o preço de agora.
   * Mesma trava do vivaDaBinance: a 15% do último fechamento.
   */
  async function velaDeHoje(s, ultimo, viva, agora = Date.now()) {
    const dia = new Date(agora).toISOString().slice(0, 10);
    const preco = viva && fin(viva.preco) ? viva.preco : null;
    try {
      const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(s)}USDT&interval=1d&limit=1`);
      const k = r.ok ? (await r.json())?.[0] : null;
      const [o, h, l, c] = k ? [1, 2, 3, 4].map((i) => Number(k[i])) : [];
      if (k && new Date(k[0]).toISOString().slice(0, 10) === dia && [o, h, l, c].every((x) => x > 0) && (!fin(ultimo) || Math.abs(c / ultimo - 1) <= 0.15)) {
        const p = preco ?? c;
        return { d: dia, o, h: Math.max(h, p), l: Math.min(l, p), c: p };
      }
    } catch { /* sem a Binance, a vela simples */ }
    if (!fin(preco) || !fin(ultimo) || Math.abs(preco / ultimo - 1) > 0.15) return null;
    return { d: dia, o: ultimo, h: Math.max(ultimo, preco), l: Math.min(ultimo, preco), c: preco };
  }
  /** Variação do ponto k0 até o último. */
  function variacaoEm(c, k0) {
    const a = c[k0]; const b = c[c.length - 1];
    return fin(a) && fin(b) && a > 0 && k0 < c.length - 1 ? b / a - 1 : null;
  }
  /** No ano: contra o último fechamento do ano anterior; série que começou neste ano não tem. */
  function noAno(d, c) {
    const k = d.findIndex((x) => x >= `${d[d.length - 1].slice(0, 4)}-01-01`);
    return k > 0 ? variacaoEm(c, k - 1) : null;
  }
  /** "Yahoo Finance · BTC-USD" -> "Yahoo Finance (BTC-USD)". */
  const fonteLegivel = (f) => { const [a, b] = String(f || '').split(' · '); return b ? `${a} (${b})` : a || ''; };

  /* ------------------------------------------------------------ página */
  function pagina(dd) {
    const { G, $, $$, esc, num, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, IC } = dd;
    const usd = (v) => (fin(v) ? `US$ ${num(v, casasDoPreco(v))}` : '—');
    const usdGrande = (v) => {
      if (!fin(v)) return '—';
      const a = Math.abs(v);
      if (a >= 1e12) return `US$ ${num(v / 1e12, 2)} tri`;
      if (a >= 1e9) return `US$ ${num(v / 1e9, 1)} bi`;
      if (a >= 1e6) return `US$ ${num(v / 1e6, 1)} mi`;
      return `US$ ${num(v, 0)}`;
    };
    const horaBr = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
    const diaBr = (ms) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const estado = { faixa: '1A' };
    const series = new Map();
    const baixarSerie = (s) => {
      if (!series.has(s)) {
        series.set(s, fetch(`/historico/cripto/${encodeURIComponent(s)}.json`)
          .then((r) => (r.ok ? r.text() : null))
          .then((t) => { try { const j = JSON.parse(t); return Array.isArray(j?.d) && Array.isArray(j?.c) && j.d.length > 1 ? j : null; } catch (e) { return null; } })
          .catch(() => null)
          .then((j) => { if (!j) series.delete(s); return j; }));
      }
      return series.get(s);
    };
    const regraTxt = (l) => {
      const st = (l.fora || []).filter((x) => x.motivo === 'stablecoin').map((x) => x.s);
      const tk = (l.fora || []).filter((x) => x.motivo !== 'stablecoin').map((x) => x.n || x.s);
      const sem = [st.length ? `stablecoins (${st.join(', ')})` : 'stablecoins', tk.length ? `tokens de outro ativo (${tk.join(', ')})` : null].filter(Boolean).join(' e ');
      return `Lista: as ${l.criptos?.length || ''} maiores por valor de mercado na CoinGecko, sem ${esc(sem)}, refeita toda noite.`;
    };
    const quandoVivas = () => { const ems = [...vivas.values()].map((x) => x.em).filter(fin); return ems.length ? Math.max(...ems) : null; };
    const retratoTxt = (l) => { const em = Date.parse(l.mercadoEm || ''); return fin(em) ? `CoinGecko, retrato de ${diaBr(em)} às ${horaBr(em)}` : 'CoinGecko'; };
    const linhaTabela = (c, aberta) => {
      const v = vivas.get(c.s);
      return `<tr class="link${aberta ? ' cr-aberta' : ''}" data-href="#/cripto/${encodeURIComponent(c.s)}">
        <td class="cr-pos">${c.pos}</td>
        <td><a class="emp" href="#/cripto/${encodeURIComponent(c.s)}">${logoCripto(c, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(c.s)}</span><span class="emp-n">${esc(c.n)}</span></span></a></td>
        <td class="num" data-cr-p="${esc(c.s)}">${usd(v?.preco ?? c.preco)}</td>
        <td class="num" data-cr-d="${esc(c.s)}">${deltaS(v ? v.d1 : c.d1, 2)}</td>
        <td class="num cr-vm" data-cr-vm="${esc(c.s)}">${usdGrande(v?.vm ?? c.vm)}</td>
      </tr>`;
    };
    const tabela = (l, aberta) => `<div class="tabela-envolve"><table class="tabela cr-tabela"><thead><tr><th>#</th><th>Moeda</th><th class="num">Preço</th><th class="num">24 horas</th><th class="num cr-vm">Valor de mercado</th></tr></thead>
      <tbody>${l.criptos.map((c) => linhaTabela(c, c.s === aberta)).join('')}</tbody></table></div>`;
    const notaLista = (l) => { const em = quandoVivas(); return `${regraTxt(l)} Preço, variação em 24 horas e valor de mercado, em dólares: ${em ? `CoinGecko, ${diaBr(em)} às ${horaBr(em)}` : retratoTxt(l)}.`; };
    // Refaz os números da tabela no lugar, sem redesenhar a página.
    const pintarTabela = () => {
      for (const [s, v] of vivas) {
        const p = document.querySelector(`[data-cr-p="${s}"]`); if (p) p.textContent = usd(v.preco);
        const d = document.querySelector(`[data-cr-d="${s}"]`); if (d) d.innerHTML = deltaS(v.d1, 2);
        const m = document.querySelector(`[data-cr-vm="${s}"]`); if (m && fin(v.vm)) m.textContent = usdGrande(v.vm);
      }
    };
    const ligarTabela = (el) => {
      el?.addEventListener('click', (ev) => {
        if (ev.target.closest('a')) return;
        const tr = ev.target.closest('tr[data-href]');
        if (tr) location.hash = tr.dataset.href;
      });
    };
    // Laço do preço de agora: pede ao abrir (se o da faixa for velho, ou se ela não trouxe) e de 2 em 2 minutos com a
    // aba visível. O pedido de abrir sai mesmo com a aba escondida (link aberto em segundo plano).
    const ligarVivas = (aoAtualizar) => {
      let vivo = true;
      const rodar = async (forcar, abrindo) => {
        if (!vivo || (document.hidden && !abrindo)) return;
        const antes = vivasEm;
        // A faixa do topo pede as 40 maiores; da lista de 50, a que ficou sem preço de agora pede de novo, pelos ids.
        const faltam = (lista?.criptos || []).some((c) => !vivas.has(String(c.s).toUpperCase()));
        if (forcar || faltam || Date.now() - vivasEm > VIVAS_MS) await atualizarVivas();
        if (vivo) await aoAtualizar(vivasEm !== antes);
      };
      rodar(false, true);
      const relogio = setInterval(() => rodar(true), INTERVALO_MS);
      const visivel = () => { if (!document.hidden) rodar(false); };
      document.addEventListener('visibilitychange', visivel);
      aoSair(() => { vivo = false; clearInterval(relogio); document.removeEventListener('visibilitychange', visivel); });
    };

    const htmlLista = () => `<div class="wrap">
        <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Criptomoedas</h1><p class="pag-sub">As maiores por valor de mercado, em dólares, com o gráfico de cada uma.</p></div></div>
        <section class="card" id="cr-lista"><p class="mudo" style="padding:22px;margin:0">Carregando…</p></section>
        <p class="mudo cr-nota" id="cr-lista-nota"></p>
      </div>`;
    async function montarLista() {
      let vivo = true; aoSair(() => { vivo = false; });
      const l = await carregarLista();
      if (!vivo || !$('#cr-lista')) return;
      if (!l) { $('#cr-lista').innerHTML = '<p class="mudo" style="padding:22px;margin:0">A lista das criptomoedas ainda não saiu. Ela é refeita toda noite.</p>'; return; }
      $('#cr-lista').innerHTML = tabela(l, null);
      $('#cr-lista-nota').innerHTML = notaLista(l);
      ligarTabela($('#cr-lista'));
      ligarVivas(() => { pintarTabela(); if ($('#cr-lista-nota')) $('#cr-lista-nota').innerHTML = notaLista(l); });
    }

    const htmlMoeda = (s) => `<div class="wrap" id="cr-pagina">
        <nav class="migalhas"><a href="#/cripto">Criptomoedas</a><span class="barra">/</span><span id="cr-migalha">${esc(s)}</span></nav>
        <div id="cr-corpo"><p class="mudo" style="margin-top:24px">Carregando…</p></div>
      </div>`;
    async function montarMoeda(arg) {
      const s = String(arg || '').toUpperCase();
      let vivo = true; let parar = null;
      aoSair(() => { vivo = false; parar?.(); });
      const l = await carregarLista();
      if (!vivo || !$('#cr-corpo')) return;
      const c = l && l.criptos.find((x) => x.s === s);
      if (!c) {
        $('#cr-corpo').innerHTML = `<div class="card" style="padding:44px;text-align:center;margin-top:24px"><h1 class="pag-titulo">${esc(s)}</h1><p class="pag-sub" style="margin:12px auto">${l ? `O Prisma mostra as ${l.criptos.length} maiores criptomoedas por valor de mercado, e esta não está entre elas hoje.` : 'A lista das criptomoedas ainda não saiu. Ela é refeita toda noite.'}</p><a class="btn" href="#/cripto">Ver as criptomoedas</a></div>`;
        return;
      }
      document.title = `${c.n} (${c.s}) · Prisma by The Link Research`;
      $('#cr-migalha').textContent = c.n;
      const naCg = c.rankCg && c.rankCg !== c.pos ? `nº ${c.rankCg} na CoinGecko, contando stablecoins` : '';
      $('#cr-corpo').innerHTML = `
        <div class="acao-topo">
          ${logoCripto(c, 'xl', esc)}
          <div>
            <div class="acao-nome"><h1>${esc(c.n)}</h1><span class="ticker">${esc(c.s)}</span><span class="chip">nº ${c.pos} em valor de mercado</span></div>
            <div class="acao-sub"><span>Criptomoeda, cotada em dólares 24 horas por dia</span>${naCg ? `<span class="mudo">${naCg}</span>` : ''}</div>
          </div>
          <div class="acao-dir">
            <div class="acao-preco"><div class="preco-g" id="cr-preco">${usd(c.ult)}</div><div class="preco-var"><span id="cr-d1"></span> <span class="mudo" style="font-weight:500;font-size:13px" id="cr-d1-rot"></span></div><div class="preco-meta" id="cr-quando"></div></div>
          </div>
        </div>
        <section class="card" style="margin-top:22px">
          <div class="cot-cab"><div class="cot-ret" id="cr-ret"></div>
            <div class="ctl"><div class="seg" id="cr-faixas" role="group" aria-label="Janela">${FAIXAS.map((f) => `<button type="button" data-f="${f}"${f === estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(f)}</button>`).join('')}</div>${carregarGraficoAvancado ? `<button class="comp" id="cr-btn-ga" type="button" aria-pressed="false" title="Velas, volume, indicadores e ferramentas de desenho, no estilo do TradingView">${IC?.velas || ''}Gráfico avançado</button>` : ''}</div></div>
          <div class="card-corpo" id="cr-linha" style="padding-top:10px"><p class="mudo" id="cr-periodo" style="margin:0 0 8px;font-size:13px">Carregando o histórico…</p><div class="grafico" id="g-cripto"></div></div>
          <div class="card-corpo" id="cr-ga-casa" style="padding-top:10px;display:none"></div>
          <div class="faixa-mini" id="cr-mini"></div>
          <p class="mudo cr-nota cr-nota-card" id="cr-fonte"></p>
        </section>
        <section class="card" style="margin-top:18px" id="cr-maiores">
          <div class="card-cab"><div><h3 class="card-titulo">As maiores criptomoedas</h3><p class="card-sub">Por valor de mercado, sem stablecoins</p></div></div>
          <div class="cr-corpo-tabela" id="cr-tabela">${tabela(l, c.s)}</div>
        </section>`;
      ligarTabela($('#cr-tabela'));
      // Volatilidade, futuros e opções de BTC e ETH (research/deribit.js).
      raiz.PrismaDeribit?.montar({ s: c.s, alvo: $('#cr-maiores'), vivo: () => vivo, dd: { G, $, $$, esc, num, css, dataBr, aoSair } });
      const arq = await baixarSerie(c.s);
      if (!vivo || !$('#g-cripto')) return;
      const desenhar = () => {
        if (!vivo || !$('#g-cripto')) return;
        const v = vivas.get(c.s) || null;
        const comViva = !!(v && fin(v.preco));
        const fimArq = arq ? arq.d[arq.d.length - 1] : c.ate;
        // Cabeçalho: o preço de agora, ou o último fechamento com a data.
        $('#cr-preco').textContent = usd(comViva ? v.preco : arq ? arq.c[arq.c.length - 1] : c.ult ?? c.preco);
        $('#cr-d1').innerHTML = comViva && fin(v.d1) ? deltaS(v.d1, 2) : '';
        $('#cr-d1-rot').textContent = comViva && fin(v.d1) ? 'em 24 horas' : '';
        $('#cr-quando').textContent = comViva ? `${v.fonte}, ${diaBr(v.em)} às ${horaBr(v.em)}` : fimArq ? `Fechamento de ${dataBr(fimArq)}, 21h de Brasília` : Date.parse(c.em || '') ? `CoinGecko, ${diaBr(Date.parse(c.em))} às ${horaBr(Date.parse(c.em))}` : '';
        const vm = (comViva && fin(v.vm) ? v.vm : null) ?? c.vm;
        const vol = (comViva && fin(v.vol) ? v.vol : null) ?? c.vol;
        const fonteAgora = comViva ? `${esc(v.fonte)}, ${diaBr(v.em)} às ${horaBr(v.em)}` : retratoTxt(l);
        if (!arq) {
          $('#cr-periodo').textContent = '';
          $('#g-cripto').innerHTML = `<p class="mudo" style="margin:0">${c.fonte ? 'O histórico desta moeda ainda não saiu. Ele é refeito toda noite.' : 'Sem série diária desta moeda nas fontes abertas que o Prisma usa (Yahoo Finance e Binance): a página mostra só o retrato da CoinGecko.'}</p>`;
          $('#cr-mini').innerHTML = `<div>Valor de mercado<b>${usdGrande(vm)}</b></div><div>Volume em 24 horas<b>${usdGrande(vol)}</b></div><div>Posição<b>nº ${c.pos}</b></div><div>Símbolo<b>${esc(c.s)}</b></div>`;
          $('#cr-fonte').innerHTML = `Preço de agora, variação em 24 horas e valor de mercado: ${fonteAgora}. ${regraTxt(l)}`;
          pintarTabela();
          return;
        }
        const ser = comPrecoDeAgora(arq.d, arq.c, comViva ? v : null);
        const { d } = ser; const vals = ser.c; const n = d.length;
        // Retornos de cima, pela régua da janela das ações (meses de calendário até o último ponto).
        const retDe = (f) => { const k = inicioDaJanela(f, d); return k > 0 ? variacaoEm(vals, k) : null; };
        $('#cr-ret').innerHTML = [['1 mês', retDe('1M')], ['6 meses', retDe('6M')], ['No ano', noAno(d, vals)], ['12 meses', retDe('1A')], ['5 anos', retDe('5A')]]
          .filter(([, x]) => fin(x)).map(([k, x]) => `<span>${k}<b class="${cls(x)}">${pct(x, 1, true)}</b></span>`).join('');
        // Mínima e máxima de 52 semanas, pelos fechamentos dos últimos 365 dias.
        const corte52 = new Date(Date.parse(`${d[n - 1]}T00:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
        const ult52 = vals.filter((x, i) => d[i] >= corte52 && fin(x));
        $('#cr-mini').innerHTML = `<div>Mínima de 52 semanas<b>${usd(ult52.length ? Math.min(...ult52) : null)}</b></div><div>Máxima de 52 semanas<b>${usd(ult52.length ? Math.max(...ult52) : null)}</b></div><div>Valor de mercado<b>${usdGrande(vm)}</b></div><div>Volume em 24 horas<b>${usdGrande(vol)}</b></div>`;
        // Gráfico na janela escolhida.
        const k0 = inicioDaJanela(estado.faixa, d);
        const vs = vals.slice(k0); const dt = d.slice(k0);
        const periodo = estado.faixa === 'MAX' || k0 === 0 ? `desde ${dataBr(dt[0])}` : `em ${NOME_DA_FAIXA[estado.faixa]}`;
        const r = variacaoEm(vs, 0);
        $('#cr-periodo').innerHTML = `<b class="${cls(r)}">${pct(r, 1, true)}</b> ${periodo}`;
        // As marcas que o G.linha vai pôr (mesma folga de 8%), para o eixo ter as casas que elas pedem.
        let lo = Infinity; let hi = -Infinity;
        for (const x of vs) if (fin(x)) { if (x < lo) lo = x; if (x > hi) hi = x; }
        const folga = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
        const casasY = casasDosTicks(G.ticks(lo - folga, hi + folga, 4));
        parar?.();
        parar = G.linha($('#g-cripto'), { datas: dt, series: [{ nome: c.s, cor: css('--cobalto'), valores: vs, area: true }], altura: 320, fmtY: (x) => num(x, casasY), fmtDica: (x) => usd(x) });
        const moeda = arq.moeda === 'USDT' ? 'USDT (dólar digital)' : 'dólares';
        $('#cr-fonte').innerHTML = `Fonte: fechamento diário em ${moeda} às 21h de Brasília (0h UTC), ${esc(fonteLegivel(arq.fonte || c.fonte))}, de ${dataBr(arq.d[0])} a ${dataBr(fimArq)}.${ser.agora ? ` O último ponto do gráfico é o preço de agora (${esc(v.fonte)}, ${horaBr(v.em)}).` : ''} Preço de agora, variação em 24 horas e valor de mercado: ${fonteAgora}. ${regraTxt(l)}`;
        pintarTabela();
      };
      desenhar();
      $('#cr-faixas').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-f]'); if (!b) return;
        estado.faixa = b.dataset.f;
        $$('#cr-faixas button').forEach((x) => x.classList.toggle('on', x === b));
        desenhar();
      });
      /*
       * Gráfico avançado (pedido do dono, 24/11/2026: "pq não tem gráfico de vela pras criptos? o gráfico avançado?"):
       * o mesmo da página da ação (research/grafico-avancado.js), com as velas do arquivo da moeda e a de hoje. A
       * escolha é a mesma guardada pela página da ação: quem ligou lá abre aqui ligado.
       */
      const ga = { ligado: false, parar: null, controles: null, ultima: '' };
      const ultimoFech = () => (arq ? arq.c[arq.c.length - 1] : null);
      const diario = async () => diarioDaMoeda(arq, await velaDeHoje(c.s, ultimoFech(), vivas.get(c.s) || null));
      const chaveDoFim = (dia) => { const n = dia?.d?.length; return n ? [dia.d[n - 1], dia.o[n - 1], dia.h[n - 1], dia.l[n - 1], dia.c[n - 1]].join('|') : ''; };
      const opGa = () => ({
        t: c.s, sub: 'Cripto · US$', eventos: null,
        carregar: async () => { const dia = await diario(); ga.ultima = chaveDoFim(dia); return dia; },
        controles: (x) => { ga.controles = x; },
        pe: (dia) => `${dia.soFechamento ? 'Fechamento diário' : 'Velas diárias'} em ${arq.moeda === 'USDT' ? 'USDT (dólar digital)' : 'dólares'}, dia UTC (fecha às 21h de Brasília), ${esc(fonteLegivel(arq.fonte || c.fonte))}, até ${dataBr(arq.d[arq.d.length - 1])}${dia.doDia ? '; a última vela é a de hoje até agora (Binance, ou o preço de agora sobre o último fechamento)' : ''}. `,
      });
      const ligarGa = async (ligar) => {
        const btn = $('#cr-btn-ga'); const casa = $('#cr-ga-casa');
        if (!btn || !casa) return;
        ga.ligado = ligar;
        try { localStorage.setItem('prisma.site.graficoAvancado', ligar ? '1' : '0'); } catch { /* sem armazenamento: vale só agora */ }
        btn.classList.toggle('on', ligar); btn.setAttribute('aria-pressed', String(ligar));
        $('#cr-faixas').style.display = ligar ? 'none' : '';
        $('#cr-linha').style.display = ligar ? 'none' : '';
        casa.style.display = ligar ? '' : 'none';
        if (!ligar) { ga.parar?.(); ga.parar = null; ga.controles = null; desenhar(); return; }
        if (ga.parar) return;
        casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Carregando o gráfico avançado…</p>';
        try { await carregarGraficoAvancado(); } catch {
          if (vivo && ga.ligado) casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Não deu para carregar o gráfico avançado agora. Tente de novo em instantes.</p>';
          return;
        }
        if (!vivo || !ga.ligado || ga.parar) return;
        casa.innerHTML = '';
        ga.parar = window.PrismaGraficoAvancado.montar(casa, opGa());
      };
      if (arq && carregarGraficoAvancado && $('#cr-btn-ga')) {
        $('#cr-btn-ga').addEventListener('click', () => ligarGa(!ga.ligado));
        aoSair(() => { ga.parar?.(); ga.parar = null; ga.controles = null; });
        let preferido = false;
        try { preferido = localStorage.getItem('prisma.site.graficoAvancado') === '1'; } catch { /* ok */ }
        if (preferido) ligarGa(true);
      } else $('#cr-btn-ga')?.remove();
      // Sem a CoinGecko depois de pedir, a Binance da moeda aberta; e só redesenha quando a cotação mudou (a primeira
      // pintura já usou a que havia). Com o avançado aberto, a vela de hoje é refeita sem remontar o gráfico.
      ligarVivas(async (mudou) => {
        if (!vivas.has(c.s) || vivas.get(c.s).fonte === 'Binance') {
          if (await vivaDaBinance(c.s, arq ? arq.c[arq.c.length - 1] : c.ult)) mudou = true;
        }
        if (mudou && !ga.ligado) desenhar();
        const ctl = ga.controles;
        if (mudou && ga.ligado && ctl) {
          const dia = await diario();
          const chave = chaveDoFim(dia);
          if (vivo && ga.controles === ctl && chave && chave !== ga.ultima) { ga.ultima = chave; ctl.novosDados(dia); }
        }
      });
    }

    return {
      titulo: (arg) => { const c = arg && daLista(arg); return c ? `${c.n} (${c.s})` : arg ? String(arg).toUpperCase() : 'Criptomoedas'; },
      html: (arg) => (arg ? htmlMoeda(String(arg).toUpperCase()) : htmlLista()),
      montar: (arg) => (arg ? montarMoeda(arg) : montarLista()),
    };
  }

  /*
   * Logo da moeda: a cópia do site, `research/logos/<SÍMBOLO>.svg`, como o das empresas. As dez de 24/11/2026 vieram da
   * CoinGecko, a pedido do dono ("coloca os logos das criptos também"), para não depender do endereço de lá. Sem o
   * arquivo (moeda que entrou na lista depois), vale o da rodada da noite (historico/logos) e o da CoinGecko; sem eles, o símbolo.
   */
  function logoCripto(c, tam, esc) {
    const img = vivas.get(c.s)?.img || c.img;
    const s4 = esc(String(c.s).slice(0, 4));
    const t = encodeURIComponent(c.s);
    const r = [`/historico/logos/${t}.svg`, ...(/^https:/.test(img || '') ? [img] : [])].map(esc).join('|');
    return `<span class="logo ${tam || ''}"><img src="/research/logos/${t}.svg" alt="" loading="lazy" referrerpolicy="no-referrer" data-r="${r}" onerror="var r=this.dataset.r?this.dataset.r.split('|'):[];if(r.length){this.dataset.r=r.slice(1).join('|');this.src=r[0]}else{this.outerHTML='<span class=mono>${s4}</span>'}"></span>`;
  }
  /** A linha da busca do topo (o app.js põe dentro do item dele). */
  function linhaBusca(c, { esc, num, deltaS }) {
    const v = vivas.get(c.s);
    const preco = v?.preco ?? c.preco;
    return `<span class="emp">${logoCripto(c, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(c.s)}</span><span class="emp-n">${esc(c.n)}</span></span></span><span class="dir"><span class="tn">${fin(preco) ? `US$ ${num(preco, casasDoPreco(preco))}` : '—'}</span>${deltaS(v ? v.d1 : c.d1, 2)}</span>`;
  }

  raiz.PrismaCripto = { carregarLista, aoChegar, receberVivas, atualizarVivas, vivaDaBinance, achar, linhaBusca, casasDoPreco, casasDosTicks, comPrecoDeAgora, diarioDaMoeda, velaDeHoje, variacaoEm, noAno, fonteLegivel, pagina, _usarLista: (l) => { lista = l; } };
})(typeof window !== 'undefined' ? window : globalThis);
