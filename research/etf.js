/* ETFs do site (research/#/etf e #/etf/<TICKER>, desde 24/11/2026). Pedidos do dono: "conseguimos colocar ETFs não? no
 * Prisma. Os da bolsa do Brasil pelo menos"; depois "Sim, coloque" (os BDRs de ETF) e "eu quero também os ETFs lá de
 * fora em si, como QQQ, IVV.. ou ao menos os maiores". O Prisma interno já tinha a página de ETF (a tela Ativo).
 *
 * Quatro grupos:
 * - rv e cripto: os ETFs das listas oficiais da B3 (historico/etfs/lista.json, scripts/etfs-dados.mjs), com o cadastro
 *   da CVM e os rendimentos que a B3 publica;
 * - bdr: os BDRs de ETF da B3 (código terminado em 39), com o ETF lá fora quando o preço confirma a ligação;
 * - eua: os maiores ETFs americanos por patrimônio e os que têm BDR aqui, EM DÓLARES.
 * Os dois últimos vêm de historico/etfs/fora.json (scripts/etfs-fora.mjs), arquivo à parte: a lista da B3 é lida pela
 * página como se tudo fosse em reais.
 *
 * - SÉRIE: a da B3 (historico/precos/<TICKER>.json no calendário de datas.json) nos três grupos daqui; nos EUA, as velas
 *   do Yahoo em historico/etfs/eua/<TICKER>.json (calendário de lá, desde 2000).
 * - PREÇO DO DIA: o /api/cotacao-b3 (último negócio da B3, 15 min de atraso) nos daqui, com a trava do topo das ações
 *   (fechamento anterior da B3 a 1% do último do arquivo, só depois dele, e preço idêntico com variação é cotação velha);
 *   nos EUA, a CNBC no navegador (a dos mapas, research/mapas.js), com a mesma trava contra o último fechamento.
 * - O RETORNO É SÓ DO PREÇO, nos quatro. Rendimento e dividendo ficam em cartão próprio, cada um com o que é: bruto (ETF
 *   da B3, com 15% de IR retido na fonte pela Lei 14.754/2023, art. 24 e 26), líquido do imposto lá fora (BDR) ou
 *   dividend yield bruto do Yahoo (EUA).
 * - Arquivo que não existe chega na Vercel como erro ou como a página do site: JSON que não lê vale como "não tem".
 *
 * Sem export: carrega como script comum e deixa tudo em PrismaEtf. As contas sem tela são testadas em
 * tests/etfs-dados.test.mjs e tests/etfs-fora.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const VIVO_MS = 5 * 60000;
  const GRUPO = { rv: 'ETF de renda variável', cripto: 'ETF de cripto', rf: 'ETF de renda fixa', infra: 'FI-Infra', bdr: 'BDR de ETF', eua: 'ETF americano' };
  const GRUPOS_LISTA = [['b3', 'Na B3'], ['rv', 'Renda variável'], ['cripto', 'Cripto'], ['rf', 'Renda fixa'], ['infra', 'FI-Infra'], ['bdr', 'BDRs de ETF'], ['eua', 'EUA']];
  const NA_B3 = new Set(['rv', 'cripto', 'rf', 'infra', 'bdr']);
  // Renda fixa e FI-Infra não estão no COTAHIST: a série é a do Yahoo, em historico/etfs/rf/ (scripts/etfs-rf.mjs).
  const doYahoo = (e) => e?.g === 'rf' || e?.g === 'infra';
  const emDolar = (e) => e?.g === 'eua';

  /* ------------------------------------------------------------ lista */
  let lista = null; let pedidoLista = null;
  const aoChegarLista = [];
  const lerArquivo = (url) => fetch(url).then((r) => (r.ok ? r.text() : null))
    .then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  /** A lista dos ETFs da B3 e a de fora (BDRs de ETF e EUA) numa só; sem uma das duas, fica a outra. */
  function juntar(l, f, rf) {
    const daqui = [...(Array.isArray(l?.etfs) ? l.etfs : []), ...(Array.isArray(rf?.etfs) ? rf.etfs : [])];
    const bdrs = Array.isArray(f?.bdrs) ? f.bdrs.map((x) => ({ ...x, g: 'bdr' })) : [];
    const eua = Array.isArray(f?.etfs) ? f.etfs.map((x) => ({ ...x, g: 'eua' })) : [];
    const etfs = [...daqui, ...bdrs, ...eua];
    if (!etfs.length) return null;
    return {
      ...(l || {}), etfs, fora: { ...(l?.fora || {}), ...(rf?.fora || {}), ...(f?.fora || {}) },
      foraInfo: f ? { regraEua: f.regraEua || null, regraBdrs: f.regraBdrs || null, listaEm: f.listaEm || null } : null,
    };
  }
  /** historico/etfs/lista.json e fora.json, uma vez por página; falha de rede tenta de novo no próximo pedido. */
  function carregarLista() {
    if (lista) return Promise.resolve(lista);
    if (!pedidoLista) {
      pedidoLista = Promise.all([lerArquivo('/historico/etfs/lista.json'), lerArquivo('/historico/etfs/fora.json'), lerArquivo('/historico/etfs/rf.json')])
        .then(([l, f, rf]) => {
          pedidoLista = null;
          const j = juntar(l, f, rf);
          if (j) { lista = j; aoChegarLista.splice(0).forEach((cb) => { try { cb(j); } catch (e) { /* nada */ } }); }
          return j;
        });
    }
    return pedidoLista;
  }
  const aoChegar = (f) => { if (lista) f(lista); else aoChegarLista.push(f); };
  const daLista = (t) => (lista?.etfs || []).find((e) => e.t === String(t || '').toUpperCase()) || null;

  /* ------------------------------------------------------------ contas sem tela */
  /**
   * Os ETFs que casam com o texto da busca: código igual (exata: o grupo sobe e o Enter abre a página), código que
   * começa, nome que começa, nome que contém, gestora ou nome oficial; no empate, os mais negociados (em reais, os
   * daqui; os americanos depois, pelo patrimônio). "etf" e "etfs" trazem os mais negociados, também na frente.
   */
  function achar(q, n = 6, etfs = lista?.etfs || []) {
    const t = norm(q).trim().replace(/\s+/g, ' ');
    if (!t || !etfs.length) return [];
    if (/^etfs?$/.test(t) || (t.length >= 6 && 'fundos de indice'.startsWith(t))) return etfs.slice(0, n).map((e) => ({ ...e, exata: true }));
    const nota = (e) => {
      const tk = norm(e.t); const nome = norm(e.n);
      if (tk === t) return 0;
      if (tk.startsWith(t)) return 1;
      if (nome.startsWith(t)) return 2;
      if (t.length >= 3 && nome.includes(t)) return 3;
      if (t.length >= 4 && (norm(e.gestor).includes(t) || norm(e.oficial).includes(t))) return 4;
      return null;
    };
    const peso = (e) => (emDolar(e) ? -1 / (1 + (e.aum || 0)) : e.liq || 0);
    return etfs.map((e) => ({ e, k: nota(e) })).filter((x) => x.k !== null)
      .sort((a, b) => a.k - b.k || peso(b.e) - peso(a.e)).slice(0, n)
      .map((x) => ({ ...x.e, exata: x.k === 0 }));
  }
  /** A série do arquivo longo da B3 ({ i, c }) no calendário: { d, c }, só os pontos com preço. */
  function serieDoArquivo(arq, datas) {
    if (!arq || !Array.isArray(arq.c) || !fin(arq.i) || !Array.isArray(datas)) return null;
    const d = []; const c = [];
    for (let k = 0; k < arq.c.length; k++) {
      const dia = datas[arq.i + k]; const v = arq.c[k];
      if (dia && fin(v) && v > 0 && (!d.length || dia > d[d.length - 1])) { d.push(dia); c.push(v); }
    }
    return d.length > 1 ? { d, c } : null;
  }
  /**
   * As velas de um ETF americano (historico/etfs/eua/<TICKER>.json: a primeira data em `d0` e as seguintes como dias
   * desde a anterior em `dd`, o formato das velas lá fora dos BDRs) em { d, o, h, l, c, v }.
   */
  function serieDasVelas(arq) {
    if (!arq || !Array.isArray(arq.c) || !Array.isArray(arq.dd) || !/^\d{4}-\d{2}-\d{2}$/.test(arq.d0 || '')) return null;
    const out = { d: [], o: [], h: [], l: [], c: [], v: [] };
    let t = Date.parse(`${arq.d0}T00:00:00Z`);
    for (let k = 0; k < arq.c.length; k++) {
      if (k) t += (fin(arq.dd[k]) ? arq.dd[k] : 0) * 864e5;
      const c = arq.c[k];
      if (!fin(c) || !(c > 0)) continue;
      const d = new Date(t).toISOString().slice(0, 10);
      if (out.d.length && d <= out.d[out.d.length - 1]) continue;
      const o = fin(arq.o?.[k]) ? arq.o[k] : c;
      out.d.push(d); out.o.push(o); out.h.push(Math.max(fin(arq.h?.[k]) ? arq.h[k] : c, o, c)); out.l.push(Math.min(fin(arq.l?.[k]) ? arq.l[k] : c, o, c)); out.c.push(c);
      out.v.push(fin(arq.v?.[k]) ? arq.v[k] : null);
    }
    return out.d.length > 1 ? out : null;
  }
  /** O valor de outro arquivo longo (Ibovespa, CDI) em cada data de `d`, pela posição no calendário. */
  function alinhar(arq, pos, d) {
    if (!arq || !Array.isArray(arq.c) || !fin(arq.i)) return d.map(() => null);
    return d.map((dia) => { const j = pos.get(dia); const v = j == null ? null : arq.c[j - arq.i]; return fin(v) && v > 0 ? v : null; });
  }
  /** Data de hoje em Brasília (AAAA-MM-DD), dia útil e minutos do dia. */
  function agoraSp(agora = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(agora).map((x) => [x.type, x.value]));
    return { dia: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), util: !['Sat', 'Sun'].includes(p.weekday) };
  }
  /**
   * Vale a pena pedir a cotação do dia: na B3, dia útil, depois das 10h05 e o arquivo ainda sem o pregão de hoje; nos
   * EUA, dia útil (o pregão de lá abre às 11h30 ou 12h30 de Brasília, e a CNBC devolve o último se ainda não abriu).
   */
  const pedirCotacao = (ultimaData, a = agoraSp(), dolar = false) => a.util && (dolar || (a.min >= 10 * 60 + 5 && a.dia > (ultimaData || '')));
  /**
   * A cotação da B3 (/api/cotacao-b3, formato do _core.js) contra o último fechamento do arquivo: só vale num dia depois
   * dele, e com o fechamento anterior da B3 a 1% dele (a trava do topo das ações).
   */
  function vivaValida(q, ultimoFech, ultimaData, hoje) {
    const preco = Number(q?.regularMarketPrice); const d1 = Number(q?.regularMarketChangePercent) / 100;
    if (!fin(preco) || preco <= 0 || !fin(d1) || !fin(ultimoFech) || ultimoFech <= 0) return null;
    if (!hoje || !(hoje > (ultimaData || ''))) return null;
    if (Math.abs(preco / (1 + d1) / ultimoFech - 1) > 0.01) return null;
    // Feriado em dia útil: a B3 devolve o pregão anterior, com o preço igual ao nosso último fechamento e a variação
    // daquele dia, e a trava de 1% deixa passar quando ele mexeu menos que isso. Preço idêntico com variação é cotação
    // velha (a regra dos "parados" do site-dados).
    if (Math.abs(preco / ultimoFech - 1) < 1e-9 && Math.abs(d1) > 0.0005) return null;
    const pos = (x) => { const y = Number(x); return x != null && fin(y) && y > 0 ? y : null; };
    const hora = String(q.regularMarketTime || '').slice(11, 16);
    return { d: hoje, preco, d1, o: pos(q.regularMarketOpen), h: pos(q.regularMarketDayHigh), l: pos(q.regularMarketDayLow), hora: /^\d{2}:\d{2}$/.test(hora) ? hora : null };
  }
  /**
   * A cotação da CNBC de um ETF americano (`lerCotacoes` do mapas.js: [último, variação] e a hora de lá) contra as velas:
   * só vale num pregão depois do último delas, com o fechamento anterior que a variação implica a 1% do último.
   */
  function vivaDaCnbc(q, em, ultimoFech, ultimaData, hora = null) {
    const preco = Array.isArray(q) ? Number(q[0]) : null; const d1 = Array.isArray(q) ? Number(q[1]) : null;
    const dia = String(em || '').slice(0, 10);
    if (!fin(preco) || preco <= 0 || !fin(d1) || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || !fin(ultimoFech) || ultimoFech <= 0) return null;
    if (!(dia > (ultimaData || ''))) return null;
    if (Math.abs(preco / (1 + d1) / ultimoFech - 1) > 0.01) return null;
    return { d: dia, preco, d1, o: null, h: null, l: null, hora, fonte: 'CNBC' };
  }
  /** A série com o preço de hoje no fim, quando ele vale. */
  function comPrecoDeHoje(s, viva) {
    if (!s || !viva || !(viva.d > s.d[s.d.length - 1])) return s;
    return { d: [...s.d, viva.d], c: [...s.c, viva.preco], hoje: true };
  }
  /** O diário do gráfico avançado com a vela de hoje (abertura, máxima e mínima da B3; sem elas, o preço sobre o último fechamento). */
  function comVelaDeHoje(dia, viva) {
    const n = dia?.d?.length;
    if (!n || !viva || !(viva.d > dia.d[n - 1])) return dia;
    const so = dia.soFechamento;
    const o = so ? viva.preco : (viva.o ?? dia.c[n - 1]);
    const h = so ? viva.preco : Math.max(viva.h ?? viva.preco, o, viva.preco);
    const l = so ? viva.preco : Math.min(viva.l ?? viva.preco, o, viva.preco);
    return { ...dia, d: [...dia.d, viva.d], o: [...dia.o, o], h: [...dia.h, h], l: [...dia.l, l], c: [...dia.c, viva.preco], v: dia.v ? [...dia.v, null] : dia.v, doDia: { d: viva.d } };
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
  /** "10406511000161" -> "10.406.511/0001-61". */
  const cnpjFmt = (s) => { const x = String(s || '').replace(/\D/g, ''); return x.length ? x.padStart(14, '0').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : ''; };
  /** Rendimento de 12 meses sobre o preço (fração): o pago na B3 (ETF e BDR), ou o dividend yield do Yahoo (EUA). */
  const yieldDe = (e, preco = e?.preco) => {
    if (emDolar(e)) return fin(e.yield) ? e.yield : null;
    return e?.rend?.n12m && fin(e.rend.soma12m) && fin(preco) && preco > 0 ? e.rend.soma12m / preco : null;
  };
  /** As linhas da lista: o grupo (`b3` são os três daqui; '' são todos) e o texto (código, nome, gestora). */
  function filtrar(etfs, grupo, texto) {
    const q = norm(texto).trim();
    const doGrupo = (e) => (!grupo ? true : grupo === 'b3' ? NA_B3.has(e.g) : e.g === grupo);
    return (etfs || []).filter((e) => doGrupo(e) && (!q || norm(e.t).includes(q) || norm(e.n).includes(q) || norm(e.gestor).includes(q) || norm(e.oficial).includes(q)));
  }
  /** Colunas que ordenam a lista: o valor de cada uma (null vai para o fim, nos dois sentidos). */
  const VALOR_DA_COLUNA = {
    t: (e) => e.t, preco: (e) => e.preco, d1: (e) => e.ret?.d1, a1: (e) => e.ret?.a1, pl: (e) => (emDolar(e) ? e.aum : e.pl), liq: (e) => (emDolar(e) ? e.volUsd : e.liq), dy: (e) => yieldDe(e),
  };
  function ordenar(etfs, col, dir) {
    const v = VALOR_DA_COLUNA[col] || VALOR_DA_COLUNA.liq;
    return [...etfs].sort((a, b) => {
      const x = v(a); const y = v(b);
      const sx = typeof x === 'string'; const sy = typeof y === 'string';
      if (sx || sy) return String(x).localeCompare(String(y)) * dir;
      if (!fin(x)) return fin(y) ? 1 : 0;
      if (!fin(y)) return -1;
      return (x - y) * dir;
    });
  }
  // Dinheiro na moeda do ETF: reais nos daqui, dólares nos americanos.
  const NF = {};
  const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
  const usd = (v, c = 2) => (fin(v) ? `US$ ${nf(c).format(v)}` : '—');
  const usdGrande = (v) => {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e12) return `US$ ${nf(2).format(v / 1e12)} tri`;
    if (a >= 1e9) return `US$ ${nf(1).format(v / 1e9)} bi`;
    if (a >= 1e6) return `US$ ${nf(1).format(v / 1e6)} mi`;
    return `US$ ${nf(0).format(v)}`;
  };
  /** BDRs por cota lá fora, arredondado ao que a razão aguenta: 39,88 -> "40"; 39,46 -> "39,5". */
  function paridadeTxt(p) {
    if (!fin(p) || p <= 0) return null;
    const r = Math.round(p);
    if (Math.abs(p / r - 1) < 0.01) return nf(0).format(r);
    return nf(1).format(p);
  }

  /* ------------------------------------------------------------ cotação do dia (navegador) */
  // ticker -> { em (ms do pedido), viva (vivaValida ou vivaDaCnbc) }
  const vivas = new Map();
  /**
   * Pede a cotação de hoje: os daqui ao /api/cotacao-b3 (até 80 por pedido; a lista ordenada deixa o endereço estável
   * para o cache da Vercel), os americanos à CNBC, como os mapas (research/mapas.js, `urlDasCotacoes` e `lerCotacoes`).
   */
  async function pedirVivas(etfs, hoje) {
    const fila = etfs.filter((e) => Date.now() - (vivas.get(e.t)?.em || 0) >= VIVO_MS - 15000);
    const daqui = fila.filter((e) => !emDolar(e)); const eua = fila.filter(emDolar);
    for (let k = 0; k < daqui.length; k += 80) {
      const parte = daqui.slice(k, k + 80);
      try {
        const r = await fetch(`/api/cotacao-b3?site=1&tickers=${parte.map((e) => e.t).sort().join(',')}`);
        if (!r.ok) continue;
        const { cotacoes = {} } = await r.json();
        for (const e of parte) vivas.set(e.t, { em: Date.now(), viva: vivaValida(cotacoes[e.t]?.data, e.ult ?? e.preco, e.ate ?? e.dataPreco, hoje) });
      } catch (err) { /* sem resposta: fica o fechamento */ }
    }
    const M = raiz.PrismaMapas;
    if (eua.length && M?.urlDasCotacoes && M?.lerCotacoes) {
      for (let k = 0; k < eua.length; k += 100) {
        const parte = eua.slice(k, k + 100);
        try {
          const r = await fetch(M.urlDasCotacoes(parte.map((e) => e.t).sort()));
          if (!r.ok) continue;
          const cot = M.lerCotacoes(await r.json());
          const quando = cot.em && M.quandoEmBrasilia ? M.quandoEmBrasilia(cot.em) : null;
          for (const e of parte) vivas.set(e.t, { em: Date.now(), viva: vivaDaCnbc(cot.q?.[e.t], cot.em, e.ult ?? e.preco, e.ate ?? e.dataPreco, quando?.hora || null) });
        } catch (err) { /* sem a CNBC: fica o fechamento */ }
      }
    }
  }
  const vivaDe = (t) => vivas.get(t)?.viva || null;

  /* ------------------------------------------------------------ página */
  function pagina(dd) {
    const { G, $, $$, esc, num, brl, grande, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, velasDoPapel, baixarLongo, IC } = dd;
    const estado = { faixa: '1A', ibov: false, cdi: false, grupo: 'b3', busca: '', ord: 'liq', dir: -1 };
    const din = (e, v, c) => (emDolar(e) ? usd(v, c) : brl(v, c));
    const grandeDe = (e, v) => (emDolar(e) ? usdGrande(v) : grande(v));
    const hora = (v) => (v?.hora ? v.hora.replace(':', 'h') : '');
    const quandoTxt = (e, v) => {
      if (emDolar(e)) return v ? `Cotação de ${dataBr(v.d)}${v.hora ? ` (${hora(v)} em Brasília)` : ''}, CNBC` : `Fechamento de ${dataBr(e.ate || e.dataPreco)} em Nova York`;
      return v ? `Cotação de ${dataBr(v.d)}${v.hora ? ` às ${hora(v)}` : ''}, com atraso de 15 min` : `Fechamento de ${dataBr(e.ate || e.dataPreco)}`;
    };
    const precoDe = (e) => vivaDe(e.t)?.preco ?? e.ult ?? e.preco;
    const d1De = (e) => { const v = vivaDe(e.t); return v ? v.d1 : e.ret?.d1; };

    // Laço do preço do dia: pede ao abrir e de 5 em 5 minutos com a aba visível, só no horário em que pode haver.
    const ligarVivas = (etfsDe, aoAtualizar) => {
      let vivo = true;
      const rodar = async (abrindo) => {
        if (!vivo || (document.hidden && !abrindo)) return;
        const a = agoraSp();
        const etfs = etfsDe().filter((e) => pedirCotacao(e.ate || e.dataPreco, a, emDolar(e)));
        if (!etfs.length) return;
        await pedirVivas(etfs, a.dia);
        if (vivo) aoAtualizar();
      };
      rodar(true);
      const relogio = setInterval(() => rodar(false), 60 * 1000);
      const visivel = () => { if (!document.hidden) rodar(false); };
      document.addEventListener('visibilitychange', visivel);
      aoSair(() => { vivo = false; clearInterval(relogio); document.removeEventListener('visibilitychange', visivel); });
    };

    const semLista = '<p class="mudo" style="padding:22px;margin:0">A lista dos ETFs ainda não saiu. Ela é refeita toda noite.</p>';
    const linhaTabela = (e) => `<tr class="link" data-href="#/etf/${encodeURIComponent(e.t)}">
        <td><a class="emp" href="#/etf/${encodeURIComponent(e.t)}">${logoEtf(e, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(e.t)}</span><span class="emp-n">${esc(e.n)}</span></span></a></td>
        <td class="num" data-etf-p="${esc(e.t)}">${din(e, precoDe(e))}</td>
        <td class="num" data-etf-d="${esc(e.t)}">${deltaS(d1De(e), 2)}</td>
        <td class="num etf-col-a1">${deltaS(e.ret?.a1, 1)}</td>
        <td class="num etf-col-pl">${grandeDe(e, emDolar(e) ? e.aum : e.pl)}</td>
        <td class="num etf-col-liq">${grandeDe(e, emDolar(e) ? e.volUsd : e.liq)}</td>
        <td class="num etf-col-dy">${fin(yieldDe(e)) ? pct(yieldDe(e), 1) : '<span class="mudo">—</span>'}</td>
      </tr>`;
    const COLS = [['t', 'ETF', ''], ['preco', 'Preço', ''], ['d1', 'Dia', ''], ['a1', '12 meses', 'etf-col-a1'], ['pl', 'Patrimônio', 'etf-col-pl'], ['liq', 'Giro por dia', 'etf-col-liq'], ['dy', 'Rendimento 12m', 'etf-col-dy']];
    const DICAS = {
      liq: 'Média diária de negócios: dois meses na B3, três nos EUA',
      dy: 'Na B3, os rendimentos e dividendos pagos por cota nos últimos 12 meses sobre o preço (ETF: bruto, antes dos 15% de IR na fonte; BDR: já sem o imposto lá fora); nos EUA, o dividend yield bruto do Yahoo',
      pl: 'Patrimônio do fundo: cadastro da CVM nos daqui, Yahoo nos americanos',
    };
    const tabela = (etfs, ordenavel) => `<div class="tabela-envolve"><table class="tabela etf-tabela"><thead><tr>${COLS.map(([id, rot, c]) => `<th class="${id === 't' ? '' : 'num '}${c}${ordenavel ? ' ord' : ''}${ordenavel && estado.ord === id ? ' on' : ''}" data-c="${id}"${DICAS[id] ? ` title="${esc(DICAS[id])}"` : ''}>${rot}${ordenavel && estado.ord === id ? (estado.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
      <tbody>${etfs.map((e) => linhaTabela(e)).join('')}</tbody></table></div>`;
    // Refaz preço e dia no lugar, sem redesenhar.
    const pintarTabela = () => {
      for (const [t, x] of vivas) {
        if (!x.viva) continue;
        const e = daLista(t);
        const p = document.querySelector(`[data-etf-p="${t}"]`); if (p) p.textContent = e ? din(e, x.viva.preco) : brl(x.viva.preco);
        const d = document.querySelector(`[data-etf-d="${t}"]`); if (d) d.innerHTML = deltaS(x.viva.d1, 2);
      }
    };
    const ligarLinhas = (el) => el?.addEventListener('click', (ev) => {
      if (ev.target.closest('a') || ev.target.closest('th')) return;
      const tr = ev.target.closest('tr[data-href]');
      if (tr) location.hash = tr.dataset.href;
    });
    const notaLista = (l) => {
      const c = l.contagem || {};
      const fi = l.foraInfo;
      return `Na B3: ${esc(l.regra || 'ETFs das listas oficiais da B3')}${fi?.regraBdrs ? `, e os ${esc(fi.regraBdrs.charAt(0).toLowerCase() + fi.regraBdrs.slice(1))}` : ''}; preço do fechamento de ${dataBr(l.dataPreco)} e, no pregão, a cotação da B3 com 15 minutos de atraso; patrimônio do cadastro de fundos da CVM${l.cadastroEm ? ` de ${dataBr(l.cadastroEm)}` : ''}.${fi?.regraEua ? ` EUA: ${esc(fi.regraEua.charAt(0).toLowerCase() + fi.regraEua.slice(1))}; preço em dólares, do Yahoo (fechamento) e da CNBC (cotação do dia); patrimônio, taxa e dividend yield do Yahoo.` : ''} 12 meses é a variação do preço.${c.rendaFixaSemPreco ? ` Os ${c.rendaFixaSemPreco} ETFs de renda fixa da B3 ficam de fora: a série histórica da B3 (COTAHIST) não traz o preço deles.` : ''}`;
    };

    const htmlLista = () => `<div class="wrap">
        <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">ETFs</h1><p class="pag-sub" id="etf-sub">Os fundos de índice negociados na B3 e os maiores dos Estados Unidos, com o gráfico de cada um. Clique numa coluna para ordenar e numa linha para abrir o ETF.</p></div></div>
        <section class="card" id="etf-lista"><p class="mudo" style="padding:22px;margin:0">Carregando…</p></section>
        <p class="mudo etf-nota" id="etf-nota"></p>
      </div>`;
    async function montarLista() {
      let vivo = true; aoSair(() => { vivo = false; });
      const l = await carregarLista();
      if (!vivo || !$('#etf-lista')) return;
      if (!l) { $('#etf-lista').innerHTML = semLista; return; }
      const conta = (g) => filtrar(l.etfs, g, '').length;
      const nB3 = conta('b3'); const nEua = conta('eua');
      $('#etf-sub').textContent = `${nB3} ETFs e BDRs de ETF negociados na B3${nEua ? ` e ${nEua} ETFs americanos` : ''}. Clique numa coluna para ordenar e numa linha para abrir o ETF.`;
      const grupos = GRUPOS_LISTA.filter(([k]) => conta(k));
      if (!grupos.some(([k]) => k === estado.grupo)) estado.grupo = grupos[0]?.[0] || '';
      $('#etf-lista').innerHTML = `<div class="filtros"><input class="campo etf-campo" id="etf-busca" placeholder="Código, nome ou gestora" value="${esc(estado.busca)}" autocomplete="off">
          <div class="seg etf-grupos" id="etf-grupos" role="group" aria-label="Grupo">${grupos.map(([k, r]) => `<button type="button" data-g="${k}"${k === estado.grupo ? ' class="on"' : ''}>${r} (${conta(k)})</button>`).join('')}</div></div>
        <div id="etf-corpo-lista"></div>`;
      const desenhar = () => {
        const linhas = ordenar(filtrar(l.etfs, estado.grupo, estado.busca), estado.ord, estado.dir);
        $('#etf-corpo-lista').innerHTML = linhas.length ? tabela(linhas, true) : '<p class="mudo" style="padding:22px;margin:0">Nenhum ETF com esse texto.</p>';
        pintarTabela();
      };
      desenhar();
      $('#etf-nota').innerHTML = notaLista(l);
      $('#etf-busca').addEventListener('input', (ev) => { estado.busca = ev.target.value; desenhar(); });
      $('#etf-grupos').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (!b) return; estado.grupo = b.dataset.g; $$('#etf-grupos button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#etf-corpo-lista').addEventListener('click', (ev) => {
        const th = ev.target.closest('th.ord');
        if (!th) return;
        if (estado.ord === th.dataset.c) estado.dir *= -1; else { estado.ord = th.dataset.c; estado.dir = th.dataset.c === 't' ? 1 : -1; }
        desenhar();
      });
      ligarLinhas($('#etf-corpo-lista'));
      // A cotação do dia só dos que estão na tela (o grupo aberto), e a dos outros quando o grupo muda.
      ligarVivas(() => filtrar(l.etfs, estado.grupo, ''), () => pintarTabela());
    }

    const htmlEtf = (t) => `<div class="wrap" id="etf-pagina">
        <nav class="migalhas"><a href="#/etf">ETFs</a><span class="barra">/</span><span id="etf-migalha">${esc(t)}</span></nav>
        <div id="etf-corpo"><p class="mudo" style="margin-top:24px">Carregando…</p></div>
      </div>`;
    const ficha = (titulo, sub, linhas, fonte) => `<section class="card" id="etf-ficha-sec" style="margin-top:18px">
        <div class="card-cab"><div><h3 class="card-titulo">${titulo}</h3><p class="card-sub">${sub}</p></div></div>
        <dl class="etf-ficha">${linhas.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <p class="mudo etf-nota etf-nota-card">${fonte}</p>
      </section>`;
    /*
     * Leituras (desde 24/11/2026, pedido do dono: "ETFs com leituras no padrão da página de FIIs"): cada número do ETF
     * contra os do mesmo grupo, com a posição e a mediana. Só fato: nenhum "caro" ou "barato", e a régua é neutra.
     */
    const leiturasHtml = (e, l) => {
      const pares = l.etfs.filter((x) => x.g === e.g);
      if (pares.length < 5) return '';
      const linhas = [
        ['Retorno em 12 meses', (x) => x.ret?.a1, (v) => pct(v, 1, true), 'maior primeiro'],
        ['Retorno em 6 meses', (x) => x.ret?.m6, (v) => pct(v, 1, true), 'maior primeiro'],
        ['Volatilidade em 12 meses', (x) => x.risco?.vol1a, (v) => pct(v, 1), 'menor primeiro', true],
        ['Distância da máxima de 52 semanas', (x) => (fin(x.risco?.max52) && fin(x.preco) && x.risco.max52 > 0 ? x.preco / x.risco.max52 - 1 : null), (v) => pct(v, 1, true), 'mais perto primeiro'],
        [emDolar(e) ? 'Giro médio por dia (US$)' : 'Giro médio por dia', (x) => (emDolar(x) ? x.volUsd : x.liq), (v) => grandeDe(e, v), 'maior primeiro'],
        ['Rendimento em 12 meses sobre o preço', (x) => yieldDe(x), (v) => pct(v, 1), 'maior primeiro'],
      ].map(([rot, f, fmt, ordem, menor]) => {
        const v = f(e); const vals = pares.map(f).filter(fin);
        if (!fin(v) || vals.length < 5) return null;
        const ord = [...vals].sort((a, b) => (menor ? a - b : b - a));
        const pos = ord.findIndex((x) => x === v) + 1;
        const med = [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)];
        const frac = vals.length > 1 ? (pos - 1) / (vals.length - 1) : 0;
        return `<tr><td>${rot}</td><td class="num"><b>${fmt(v)}</b></td><td class="num mudo">${fmt(med)}</td><td class="num">${pos}º de ${vals.length}</td><td class="etf-lei-reg"><span class="regua-trilho"><i style="left:${(100 - frac * 100).toFixed(1)}%"></i></span><small>${ordem}</small></td></tr>`;
      }).filter(Boolean);
      if (!linhas.length) return '';
      return `<section class="card" style="margin-top:18px" id="etf-leituras"><div class="card-cab"><div><h3 class="card-titulo">Leituras</h3><p class="card-sub">${esc(e.t)} contra os ${pares.length} ${esc(GRUPO[e.g] ? `do grupo ${GRUPO[e.g].replace(/^ETF de /, '')}` : 'do grupo')}${e.g === 'infra' ? '' : ''}</p></div></div>
        <div class="tabela-envolve sem-cartoes"><table class="tabela etf-leituras"><thead><tr><th>Número</th><th class="num">${esc(e.t)}</th><th class="num">Mediana do grupo</th><th class="num">Posição</th><th></th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>
        <p class="mudo etf-nota etf-nota-card">Comparação só entre os ETFs do mesmo grupo com página no Prisma, com os números do último fechamento. A barra mostra a posição no grupo; não é recomendação.</p></section>`;
    };
    const fichaHtml = (e, l) => {
      if (e.g === 'bdr') {
        const lig = e.us ? daLista(e.us) : null;
        return ficha('Sobre o BDR', 'BDR de ETF americano negociado na B3', [
          ['Nome na B3', esc(e.oficial)],
          ['ETF lá fora', e.us ? `${lig ? `<a href="#/etf/${encodeURIComponent(e.us)}">${esc(e.us)}</a>` : esc(e.us)} <span class="mudo">${esc(lig?.n || e.n)}</span>` : null],
          ['BDRs por cota lá fora', e.us && paridadeTxt(e.paridade) ? `≈ ${paridadeTxt(e.paridade)} <span class="mudo">(preço de lá vezes o dólar sobre o do BDR)</span>` : null],
          ['Ligação com o ETF lá fora', e.us ? null : `Não confirmada${e.semLigacao ? ` <span class="mudo">(${esc(e.semLigacao)})</span>` : ''}`],
          ['Negocia na B3 desde', e.desde ? dataBr(e.desde) : null],
          ['Dividendos', e.rend && !e.rend.n12m ? `Nenhum nos 12 meses que a B3 mostra <span class="mudo">(consulta de ${dataBr(e.rend.em)})</span>` : null],
        ], `Fonte: série histórica de preços e complemento do emissor da B3; o ETF lá fora sai do Yahoo Finance pelo nome e só fica ligado quando o preço de lá vezes o dólar (PTAX) sobre o do BDR é estável nos últimos 60 pregões.`);
      }
      if (e.g === 'eua') {
        const bdr = e.bdr ? daLista(e.bdr) : null;
        return ficha('Sobre o ETF', 'ETF negociado nos Estados Unidos', [
          ['Nome', esc(e.n)],
          ['Bolsa', esc(e.bolsa)],
          ['Patrimônio', fin(e.aum) ? usdGrande(e.aum) : null],
          ['Taxa de administração', fin(e.taxa) ? `${pct(e.taxa, 2)} ao ano` : null],
          ['Dividend yield', fin(e.yield) ? `${pct(e.yield, 2)} <span class="mudo">(12 meses, bruto)</span>` : null],
          ['Negocia desde', e.desde ? dataBr(e.desde) : null],
          ['Na B3', e.bdr ? `${bdr ? `<a href="#/etf/${encodeURIComponent(e.bdr)}">${esc(e.bdr)}</a>` : esc(e.bdr)}${bdr && paridadeTxt(bdr.paridade) ? ` <span class="mudo">(≈ ${paridadeTxt(bdr.paridade)} BDRs por cota)</span>` : ''}` : null],
          ['Na lista', e.maiores ? 'Entre os maiores ETFs americanos por patrimônio' : 'Tem BDR na B3'],
        ], `Fonte: Yahoo Finance (nome, bolsa, patrimônio, taxa e dividend yield, como ele publica${l.foraInfo?.listaEm ? `, em ${dataBr(l.foraInfo.listaEm.slice(0, 10))}` : ''}).`);
      }
      if (doYahoo(e)) {
        return ficha('Sobre o fundo', e.g === 'infra' ? 'FI-Infra listado na B3' : 'ETF de renda fixa listado na B3', [
          ['Nome oficial', esc(e.oficial)],
          ['Nome no pregão', esc(e.pregao)],
          ['Lista da B3', e.g === 'infra' ? 'Fundos de infraestrutura (FI-Infra)' : 'ETFs de renda fixa'],
          ['Série no Prisma desde', e.desde ? dataBr(e.desde) : null],
          ['Tributação', e.g === 'infra' ? 'Rendimento e ganho isentos de IR para pessoa física (Lei 12.431/2011), conforme o regulamento do fundo' : null],
        ], `Fonte: listas de ETF de renda fixa e de FI-Infra da B3 e série do Yahoo Finance.${e.g === 'infra' ? ' A isenção vale para o fundo que cumpre as regras da Lei 12.431; confira no regulamento.' : ''}`);
      }
      return ficha('Sobre o fundo', 'Cadastro de fundos da CVM e lista de ETFs da B3', [
        ['Nome oficial', esc(e.oficial)],
        ['CNPJ', e.cnpj ? cnpjFmt(e.cnpj) : null],
        ['Gestora', esc(e.gestor)],
        ['Administradora', esc(e.admin)],
        ['Custodiante', esc(e.custodiante)],
        ['Patrimônio', fin(e.pl) ? `${grande(e.pl)}${e.plEm ? ` <span class="mudo">em ${dataBr(e.plEm)}</span>` : ''}` : null],
        ['Negocia na B3 desde', e.desde ? dataBr(e.desde) : null],
        ['Lista da B3', e.g === 'cripto' ? 'ETFs de cripto' : 'ETFs de renda variável'],
        ['Situação na CVM', e.situacao && e.situacao !== 'Em Funcionamento Normal' ? esc(e.situacao) : null],
        ['Rendimentos', e.rend && !e.rend.n12m ? `Nenhum nos 12 meses que a B3 mostra <span class="mudo">(consulta de ${dataBr(e.rend.em)})</span>` : null],
      ], `Fonte: ${e.cnpj ? `cadastro de fundos da CVM${l.cadastroEm ? ` (arquivo de ${dataBr(l.cadastroEm)})` : ''}, ` : ''}lista de ETFs e série histórica de preços da B3.${e.cnpj ? '' : ' O nome oficial da B3 não casou com nenhum fundo do cadastro da CVM, e por isso o ETF sai sem gestora e patrimônio.'}`);
    };
    const rendHtml = (e) => {
      if (emDolar(e) || !e.rend?.n12m) return '';
      const bdr = e.g === 'bdr';
      const corte = new Date(Date.parse(`${e.ate || e.dataPreco}T12:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
      const doAno = (e.rend.lista || []).filter(([dc, , , tp]) => dc > corte && tp === 'rendimento');
      const y = yieldDe(e, precoDe(e));
      return `<section class="card" style="margin-top:18px" id="etf-rend">
          <div class="card-cab"><div><h3 class="card-titulo">${bdr ? 'Dividendos' : 'Rendimentos'}</h3><p class="card-sub">${bdr ? 'Pagos ao BDR na B3, por BDR, com data com nos últimos 12 meses' : 'Pagos aos cotistas, por cota, com data com nos últimos 12 meses'}</p></div></div>
          <div class="faixa-mini etf-rend-mini"><div>Em 12 meses${bdr ? '' : ' (bruto)'}<b>${brl(e.rend.soma12m, 2)} por ${bdr ? 'BDR' : 'cota'}</b></div><div>Sobre o preço${bdr ? '' : ' (bruto)'}<b id="etf-rend-y">${pct(y, 1)}</b></div><div>Pagamentos<b>${e.rend.n12m}</b></div><div>Último<b>${doAno[0] ? brl(doAno[0][2], 4) : '—'}</b></div></div>
          <div class="tabela-envolve"><table class="tabela etf-tabela-rend"><thead><tr><th>Data com</th><th>Pagamento</th><th class="num">Valor por ${bdr ? 'BDR' : 'cota'}</th></tr></thead>
            <tbody>${doAno.map(([dc, pg, v]) => `<tr><td>${dataBr(dc)}</td><td>${pg ? dataBr(pg) : '—'}</td><td class="num">${brl(v, 4)}</td></tr>`).join('')}</tbody></table></div>
          <p class="mudo etf-nota etf-nota-card">${bdr
            ? `Fonte: B3 (complemento do emissor do BDR), consulta de ${dataBr(e.rend.em)}. Valor por BDR, já sem o imposto retido nos Estados Unidos, na escala do BDR de hoje (desdobramento no meio é descontado). O gráfico e os retornos acima são só do preço.`
            : `Fonte: B3 (fundos listados), consulta de ${dataBr(e.rend.em)}. Valor bruto, como a B3 publica: o rendimento distribuído por ETF tem 15% de imposto de renda retido na fonte (Lei 14.754/2023, art. 24 e 26). O gráfico e os retornos acima são só do preço: o rendimento é pago à parte e não entra neles.`}</p>
        </section>`;
    };
    const subDoTopo = (e) => {
      if (e.g === 'bdr') return `<span>${e.us ? `BDR do ETF americano <a href="#/etf/${encodeURIComponent(e.us)}">${esc(e.us)}</a>` : 'BDR de ETF americano'}</span>${e.us && paridadeTxt(e.paridade) ? `<span class="mudo">≈ ${paridadeTxt(e.paridade)} BDRs por cota lá fora</span>` : ''}`;
      if (e.g === 'eua') return `<span>${esc(e.bolsa || 'Bolsa americana')}${fin(e.taxa) ? ` · taxa de ${pct(e.taxa, 2)} ao ano` : ''}</span>${fin(e.aum) ? `<span class="mudo">Patrimônio de ${usdGrande(e.aum)}</span>` : ''}${e.bdr ? `<span class="mudo">Na B3 como <a href="#/etf/${encodeURIComponent(e.bdr)}">${esc(e.bdr)}</a></span>` : ''}`;
      return `<span>${e.gestor ? `Gestora: ${esc(e.gestor)}` : 'Fundo de índice negociado na B3'}</span>${fin(e.pl) ? `<span class="mudo">Patrimônio de ${grande(e.pl)}</span>` : ''}`;
    };
    const tituloOutros = (e) => ({ rv: 'Outros ETFs de renda variável', cripto: 'Outros ETFs de cripto', rf: 'Outros ETFs de renda fixa', infra: 'Outros FI-Infra', bdr: 'Outros BDRs de ETF', eua: 'Outros ETFs americanos' }[e.g] || 'Outros ETFs');

    async function montarEtf(arg) {
      const t = String(arg || '').toUpperCase();
      let vivo = true; let parar = null;
      aoSair(() => { vivo = false; parar?.(); });
      const l = await carregarLista();
      if (!vivo || !$('#etf-corpo')) return;
      const e = l && l.etfs.find((x) => x.t === t);
      if (!e) {
        const motivo = l?.fora?.[t];
        $('#etf-corpo').innerHTML = `<div class="card" style="padding:44px;text-align:center;margin-top:24px"><h1 class="pag-titulo">${esc(t)}</h1><p class="pag-sub" style="margin:12px auto">${!l ? 'A lista dos ETFs ainda não saiu. Ela é refeita toda noite.' : motivo ? `Este papel não tem página de ETF no Prisma: ${esc(motivo)}.` : 'O Prisma mostra os ETFs e BDRs de ETF da B3 com giro de página e os maiores ETFs americanos, e este não está entre eles hoje.'}</p><a class="btn" href="#/etf">Ver os ETFs</a></div>`;
        return;
      }
      const dolar = emDolar(e);
      document.title = `${e.n} (${e.t}) · Prisma by The Link Research`;
      $('#etf-migalha').textContent = e.t;
      const outros = l.etfs.filter((x) => x.g === e.g && x.t !== e.t).slice(0, 8);
      const mini = [
        ['Mínima de 52 semanas', din(e, e.risco?.min52)],
        ['Máxima de 52 semanas', din(e, e.risco?.max52)],
        ['Giro médio por dia', grandeDe(e, dolar ? e.volUsd : e.liq), dolar ? 'Média diária de negócios nos últimos três meses' : 'Média diária de negócios nos últimos dois meses'],
        ['Volatilidade em 12 meses', pct(e.risco?.vol1a, 1)],
      ];
      $('#etf-corpo').innerHTML = `
        <div class="acao-topo">
          ${logoEtf(e, 'xl', esc)}
          <div>
            <div class="acao-nome"><h1>${esc(e.n)}</h1><span class="ticker">${esc(e.t)}</span><span class="chip">${GRUPO[e.g] || 'ETF'}</span></div>
            <div class="acao-sub">${subDoTopo(e)}</div>
          </div>
          <div class="acao-dir">
            <div class="acao-preco"><div class="preco-g" id="etf-preco">${din(e, e.preco)}</div><div class="preco-var"><span id="etf-d1">${deltaS(e.ret?.d1, 2)}</span> <span class="mudo" style="font-weight:500;font-size:13px">no dia</span></div><div class="preco-meta" id="etf-quando">${quandoTxt(e, null)}</div></div>
          </div>
        </div>
        <section class="card" style="margin-top:22px">
          <div class="cot-cab"><div class="cot-ret" id="etf-ret"></div>
            <div class="ctl">${carregarGraficoAvancado ? `<button class="comp" id="etf-btn-ga" type="button" aria-pressed="false" title="Velas, volume, indicadores e ferramentas de desenho, no estilo do TradingView">${IC?.velas || ''}Gráfico avançado</button>` : ''}${dolar ? '' : '<button class="comp" data-comp="ibov" type="button"><i style="background:var(--tinta-4)"></i>Ibovespa</button><button class="comp" data-comp="cdi" type="button"><i style="background:var(--e4)"></i>CDI</button>'}<div class="seg" id="etf-faixas" role="group" aria-label="Janela">${FAIXAS.map((f) => `<button type="button" data-f="${f}"${f === estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(f)}</button>`).join('')}</div></div></div>
          <div class="card-corpo" id="etf-linha" style="padding-top:10px"><p class="mudo" id="etf-periodo" style="margin:0 0 8px;font-size:13px">Carregando o histórico…</p><div class="grafico" id="g-etf"></div></div>
          <div class="card-corpo" id="etf-ga-casa" style="padding-top:10px;display:none"></div>
          <div class="faixa-mini" id="etf-mini">${mini.map(([k, v, dica]) => `<div>${k}<b${dica ? ` title="${esc(dica)}"` : ''}>${v}</b></div>`).join('')}</div>
          <p class="mudo etf-nota etf-nota-card" id="etf-fonte"></p>
        </section>
        ${leiturasHtml(e, l)}
        ${rendHtml(e)}
        ${fichaHtml(e, l)}
        ${outros.length ? `<section class="card" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">${tituloOutros(e)}</h3><p class="card-sub">${dolar ? 'Os maiores por patrimônio' : 'Os mais negociados'}</p></div><a class="mais" href="#/etf">Ver todos ${IC?.seta || ''}</a></div>
          <div id="etf-outros">${tabela(outros, false)}</div>
        </section>` : ''}`;
      ligarLinhas($('#etf-outros'));
      // Composição (research/composicao.js): nos americanos e no BDR com o ETF de lá confirmado pelo preço.
      const usDoEtf = dolar ? e.t : e.g === 'bdr' ? e.us : null;
      if (usDoEtf) raiz.PrismaComposicao?.montar({ us: usDoEtf, alvo: $('#etf-ficha-sec'), vivo: () => vivo, dd: { esc, num, dataBr } });

      // A série: a da B3 nos daqui, as velas do Yahoo nos americanos.
      let base = null; let velasEua = null; let pos = new Map();
      if (dolar) {
        velasEua = serieDasVelas(await lerArquivo(`/historico/etfs/eua/${encodeURIComponent(e.t)}.json`));
        base = velasEua ? { d: velasEua.d, c: velasEua.c } : null;
      } else if (doYahoo(e)) {
        const [cal, arq] = await Promise.all([baixarLongo('datas'), lerArquivo(`/historico/etfs/rf/${encodeURIComponent(e.t)}.json`)]);
        velasEua = serieDasVelas(arq);
        base = velasEua ? { d: velasEua.d, c: velasEua.c } : null;
        pos = new Map((cal?.datas || []).map((d, j) => [d, j]));
      } else {
        const [cal, arq] = await Promise.all([baixarLongo('datas'), baixarLongo(e.t)]);
        base = serieDoArquivo(arq, cal?.datas);
        pos = new Map((cal?.datas || []).map((d, j) => [d, j]));
      }
      if (!vivo || !$('#g-etf')) return;
      if (base) { e.ult = base.c[base.c.length - 1]; e.ate = base.d[base.d.length - 1]; }
      let vez = 0;
      // O topo (preço, dia, de quando é, rendimento sobre o preço) se pinta à parte do gráfico: com o gráfico avançado
      // aberto, o laço da cotação só refaz a vela de hoje, e o preço do topo ficava no fechamento da véspera.
      const pintarTopo = () => {
        if (!vivo || !$('#etf-preco')) return;
        const v = vivaDe(e.t);
        $('#etf-preco').textContent = din(e, v ? v.preco : base ? e.ult : e.preco);
        $('#etf-d1').innerHTML = deltaS(v ? v.d1 : base && base.c.length > 1 && dolar ? base.c[base.c.length - 1] / base.c[base.c.length - 2] - 1 : e.ret?.d1, 2);
        $('#etf-quando').textContent = quandoTxt(e, v);
        const y = $('#etf-rend-y'); if (y) y.textContent = pct(yieldDe(e, v ? v.preco : e.ult ?? e.preco), 1);
      };
      const desenhar = async () => {
        const minha = ++vez;
        if (!vivo || !$('#g-etf')) return;
        const v = vivaDe(e.t);
        pintarTopo();
        if (!base) {
          $('#etf-periodo').textContent = '';
          $('#g-etf').innerHTML = '<p class="mudo" style="margin:0">O histórico deste ETF ainda não saiu. Ele é refeito toda noite.</p>';
          $('#etf-fonte').textContent = '';
          return;
        }
        const s = comPrecoDeHoje(base, v);
        const { d } = s; const vals = s.c;
        const retDe = (f) => { const k = inicioDaJanela(f, d); return k > 0 ? variacaoEm(vals, k) : null; };
        $('#etf-ret').innerHTML = [['1 mês', retDe('1M')], ['6 meses', retDe('6M')], ['No ano', noAno(d, vals)], ['12 meses', retDe('1A')], ['5 anos', retDe('5A')]]
          .filter(([, x]) => fin(x)).map(([k, x]) => `<span>${k}<b class="${cls(x)}">${pct(x, 1, true)}</b></span>`).join('');
        const comp = !dolar && (estado.ibov || estado.cdi);
        const [ibovArq, cdiArq] = comp ? await Promise.all([estado.ibov ? baixarLongo('IBOV') : null, estado.cdi ? baixarLongo('CDI') : null]) : [null, null];
        if (!vivo || minha !== vez || !$('#g-etf')) return;
        const k0 = inicioDaJanela(estado.faixa, d);
        const vs = vals.slice(k0); const dt = d.slice(k0);
        const normalizar = (arr) => { const b0 = arr.find(fin); return arr.map((x) => (fin(x) && b0 ? x / b0 - 1 : null)); };
        // O dia de hoje do Ibovespa e do CDI não está no arquivo: a comparação vai até o último pregão dele.
        const ib = comp && estado.ibov ? alinhar(ibovArq, pos, dt) : null;
        const cd = comp && estado.cdi ? alinhar(cdiArq, pos, dt) : null;
        const varSerie = (arr) => { const a = arr.filter(fin); return a.length > 1 ? a[a.length - 1] / a[0] - 1 : null; };
        const periodo = estado.faixa === 'MAX' || k0 === 0 ? `desde ${dataBr(dt[0])}` : `em ${NOME_DA_FAIXA[estado.faixa]}`;
        const r = variacaoEm(vs, 0);
        $('#etf-periodo').innerHTML = `<b class="${cls(r)}">${pct(r, 1, true)}</b> ${periodo}${dolar ? ' <span class="mudo">em dólares</span>' : ''}${ib ? ` · Ibovespa ${pct(varSerie(ib), 1, true)}` : ''}${cd ? ` · CDI ${pct(varSerie(cd), 1, true)}` : ''}`;
        const series = [{ nome: e.t, cor: css('--cobalto'), valores: comp ? normalizar(vs) : vs, area: true }];
        if (ib) series.push({ nome: 'Ibovespa', cor: css('--tinta-4'), valores: normalizar(ib) });
        if (cd) series.push({ nome: 'CDI', cor: css('--e4'), valores: normalizar(cd), tracejada: true });
        parar?.();
        parar = G.linha($('#g-etf'), { datas: dt, series, altura: 320, fmtY: comp ? (x) => pct(x, 0, true) : (x) => num(x, x >= 100 ? 0 : 2), fmtDica: comp ? (x) => pct(x, 1, true) : (x) => din(e, x) });
        $('#etf-fonte').innerHTML = doYahoo(e)
          ? `Fonte: velas diárias do Yahoo Finance (${esc(e.t)}.SA), em reais, de ${dataBr(base.d[0])} a ${dataBr(e.ate)}. ${e.g === 'infra' ? 'FI-Infra' : 'ETF de renda fixa'} não está no arquivo de cotações da B3 (COTAHIST), por isso a série vem do Yahoo.${e.cortadoEm ? ` Antes de ${dataBr(e.cortadoEm)} o Yahoo tinha preço parado ou salto que um fundo de renda fixa não faz, e esse trecho ficou de fora.` : ''}${s.hoje ? ` O último ponto é a cotação de hoje${v.hora ? ` às ${hora(v)}` : ''}, com atraso de 15 min.` : ''} Retorno só do preço${e.g === 'infra' ? ': o FI-Infra distribui rendimentos, que não entram aqui' : ''}.${ib || cd ? ` Ibovespa (B3) e CDI (Banco Central) até ${dataBr(base.d[base.d.length - 1])}.` : ''}`
          : dolar
          ? `Fonte: velas diárias do Yahoo Finance, em dólares, ajustadas por desdobramento, de ${dataBr(base.d[0])} a ${dataBr(e.ate)} (o arquivo começa em 2000).${s.hoje ? ` O último ponto é a cotação de hoje da CNBC${v.hora ? `, às ${hora(v)} de Brasília` : ''}.` : ''} Retornos só do preço, sem os dividendos.`
          : `Fonte: fechamento diário da B3 (série histórica COTAHIST), ajustado por desdobramento e grupamento, de ${dataBr(base.d[0])} a ${dataBr(e.ate)}.${s.hoje ? ` O último ponto é a cotação de hoje${v.hora ? ` às ${hora(v)}` : ''}, com atraso de 15 min.` : ''} Retornos só do preço${e.rend?.n12m ? `: os ${e.g === 'bdr' ? 'dividendos pagos' : 'rendimentos pagos'} estão no cartão abaixo` : ''}.${ib || cd ? ` Ibovespa (B3) e CDI (Banco Central) até ${dataBr(base.d[base.d.length - 1])}.` : ''}`;
      };
      await desenhar();
      $('#etf-faixas').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-f]'); if (!b) return;
        estado.faixa = b.dataset.f;
        $$('#etf-faixas button').forEach((x) => x.classList.toggle('on', x === b));
        desenhar();
      });
      $$('#etf-corpo .comp[data-comp]').forEach((b) => {
        b.classList.toggle('on', !!estado[b.dataset.comp]);
        b.addEventListener('click', () => { estado[b.dataset.comp] = !estado[b.dataset.comp]; b.classList.toggle('on', estado[b.dataset.comp]); desenhar(); });
      });

      /*
       * Gráfico avançado: o mesmo da página da ação (research/grafico-avancado.js). Nos daqui, as velas de
       * historico/velas/ (`velasDoPapel` do app.js); nos americanos, as do Yahoo deste ETF. A vela de hoje sai da cotação
       * do dia. A escolha é a mesma guardada pela página da ação.
       */
      const ga = { ligado: false, parar: null, controles: null, ultima: '' };
      const chaveDoFim = (dia) => { const n = dia?.d?.length; return n ? [dia.d[n - 1], dia.o[n - 1], dia.h[n - 1], dia.l[n - 1], dia.c[n - 1]].join('|') : ''; };
      const diario = async () => comVelaDeHoje(dolar || doYahoo(e) ? (velasEua ? { ...velasEua, soFechamento: false } : null) : await velasDoPapel(e.t), vivaDe(e.t));
      const opGa = () => ({
        t: e.t, sub: dolar ? 'ETF · US$' : e.g === 'bdr' ? 'BDR de ETF · R$' : 'ETF · R$', eventos: null,
        carregar: async () => { const dia = await diario(); ga.ultima = chaveDoFim(dia); return dia; },
        controles: (x) => { ga.controles = x; },
        pe: (dia) => (doYahoo(e)
          ? `Velas diárias do Yahoo Finance (${esc(e.t)}.SA), em reais, até ${dataBr(e.ate || e.dataPreco)}${dia?.doDia ? '; a última vela é a de hoje, com a cotação da B3 (15 min de atraso)' : ''}. `
          : dolar
          ? `Velas diárias do Yahoo Finance, em dólares, ajustadas por desdobramento, até ${dataBr(e.ate || e.dataPreco)}${dia?.doDia ? '; a última é a de hoje, com a cotação da CNBC' : ''}. `
          : `${dia?.soFechamento ? 'Fechamento diário' : 'Velas diárias'} da B3, ajustadas por desdobramento e grupamento, até ${dataBr(e.ate || e.dataPreco)}${dia?.doDia ? '; a última vela é a de hoje, com a cotação da B3 (15 min de atraso)' : ''}. `),
      });
      const ligarGa = async (ligar) => {
        const btn = $('#etf-btn-ga'); const casa = $('#etf-ga-casa');
        if (!btn || !casa) return;
        ga.ligado = ligar;
        try { localStorage.setItem('prisma.site.graficoAvancado', ligar ? '1' : '0'); } catch { /* sem armazenamento: vale só agora */ }
        btn.classList.toggle('on', ligar); btn.setAttribute('aria-pressed', String(ligar));
        for (const sel of ['#etf-faixas', '#etf-linha']) { const el = $(sel); if (el) el.style.display = ligar ? 'none' : ''; }
        $$('#etf-corpo .comp[data-comp]').forEach((b) => { b.style.display = ligar ? 'none' : ''; });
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
      if (base && carregarGraficoAvancado && (dolar || doYahoo(e) || velasDoPapel) && $('#etf-btn-ga')) {
        $('#etf-btn-ga').addEventListener('click', () => ligarGa(!ga.ligado));
        aoSair(() => { ga.parar?.(); ga.parar = null; ga.controles = null; });
        let preferido = false;
        try { preferido = localStorage.getItem('prisma.site.graficoAvancado') === '1'; } catch { /* ok */ }
        if (preferido) ligarGa(true);
      } else $('#etf-btn-ga')?.remove();

      // Cotação do dia: este ETF e os da tabela de baixo. Com o avançado aberto, a vela de hoje é refeita sem remontar.
      ligarVivas(() => [e, ...outros], async () => {
        pintarTabela();
        pintarTopo();
        if (!ga.ligado) { desenhar(); return; }
        const ctl = ga.controles;
        if (!ctl) return;
        const dia = await diario();
        const chave = chaveDoFim(dia);
        if (vivo && ga.controles === ctl && chave && chave !== ga.ultima) { ga.ultima = chave; ctl.novosDados(dia); }
      });
    }

    return {
      titulo: (arg) => { const e = arg && daLista(arg); return e ? `${e.n} (${e.t})` : arg ? String(arg).toUpperCase() : 'ETFs'; },
      html: (arg) => (arg ? htmlEtf(String(arg).toUpperCase()) : htmlLista()),
      montar: (arg) => (arg ? montarEtf(arg) : montarLista()),
    };
  }

  /*
   * Logo da gestora (pedido do dono, 24/11/2026: "Sim, coloque"), em research/logos/etf/: nos daqui e nos BDRs de ETF, o
   * do próprio código (o SVG do icons.brapi.dev, que já é a marca da gestora: iShares, It Now, Trend, Investo...; os seis
   * sem logo lá levam o mais comum da mesma gestora); nos americanos, um por marca, pelo começo do nome (iShares, VanEck,
   * Global X, Schwab e State Street do brapi; Invesco e Dimensional do ícone do próprio site; o "V" da Vanguard recortado
   * do logotipo oficial do Wikimedia Commons, porque o site dela só tem o favicon de 32 px). Conferidos numa folha.
   * Sem arquivo, o código num quadrado na cor do grupo (renda variável no cobalto, cripto no âmbar, BDR de ETF no violeta,
   * EUA no verde-azulado).
   */
  const CLASSE_DO_GRUPO = { rv: 'etf-rv', cripto: 'etf-cr', bdr: 'etf-bdr', eua: 'etf-eua' };
  const MARCAS_EUA = [[/^iShares/i, 'ishares'], [/^Vanguard/i, 'vanguard'], [/^(State Street|SPDR)/i, 'spdr'], [/^Invesco/i, 'invesco'], [/^Schwab/i, 'schwab'], [/^Global X/i, 'globalx'], [/^VanEck/i, 'vaneck'], [/^(DFA|Dimensional)/i, 'dimensional']];
  const marcaEua = (n) => MARCAS_EUA.find(([re]) => re.test(String(n || '')))?.[1] || null;
  /** O arquivo do logo: o do código (B3 e BDR de ETF) ou o da marca (EUA); null quando a marca não é conhecida. */
  const logoDe = (e) => {
    if (e?.g === 'eua') { const m = marcaEua(e.n); return m ? `/research/logos/etf/marca-${m}.svg` : null; }
    return e?.t ? `/research/logos/etf/${encodeURIComponent(e.t)}.svg` : null;
  };
  function logoEtf(e, tam, esc) {
    const txt = esc(String(e.g === 'eua' ? e.t : e.a || e.t).slice(0, 4));
    // Sem o arquivo do repositório, o que a rodada da noite achou (scripts/logos.mjs), depois as letras.
    const novo = `/historico/logos/${encodeURIComponent(e.t)}.svg`; const src = logoDe(e);
    return `<span class="logo ${tam || ''} etf-logo ${CLASSE_DO_GRUPO[e.g] || 'etf-rv'}"><img src="${src || (e.g === 'eua' ? `/research/logos/etf/${encodeURIComponent(e.t)}.svg` : novo)}" alt="" loading="lazy" data-r="${novo}" onerror="var r=this.dataset.r?this.dataset.r.split('|'):[];if(r.length){this.dataset.r=r.slice(1).join('|');this.src=r[0]}else{this.outerHTML='<span class=mono>${txt}</span>'}"></span>`;
  }
  /** A linha da busca do topo (o app.js põe dentro do item dele). */
  function linhaBusca(e, { esc, brl, deltaS }) {
    const v = vivaDe(e.t);
    const preco = v?.preco ?? e.preco;
    return `<span class="emp">${logoEtf(e, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(e.t)}</span><span class="emp-n">${esc(e.n)}</span></span></span><span class="dir"><span class="tn">${emDolar(e) ? usd(preco) : brl(preco)}</span>${deltaS(v ? v.d1 : e.ret?.d1, 2)}</span>`;
  }

  raiz.PrismaEtf = { carregarLista, aoChegar, achar, linhaBusca, juntar, marcaEua, logoDe, serieDoArquivo, serieDasVelas, alinhar, agoraSp, pedirCotacao, vivaValida, vivaDaCnbc, comPrecoDeHoje, comVelaDeHoje, variacaoEm, noAno, cnpjFmt, yieldDe, filtrar, ordenar, paridadeTxt, usd, usdGrande, pagina, _usarLista: (l) => { lista = l; } };
})(typeof window !== 'undefined' ? window : globalThis);
