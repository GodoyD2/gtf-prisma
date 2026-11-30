/* Mercados do site público (#/mercados e #/mercados/<ID>), desde 24/11/2026. Pedido do dono: índices globais, câmbio
 * contra o real, commodities, VIX e os índices da B3 como ativos, "cada ativo com página no mesmo molde da página de
 * ação (cotação, gráfico avançado, desempenho por janela)".
 *
 * - LISTA e SÉRIES em historico/mercados/ (scripts/site-mercados.mjs, rodada da noite): Yahoo Finance para os de fora,
 *   B3 para os índices daqui, BCB para a PTAX. Cada página diz a fonte e a data do último fechamento: não há cotação
 *   ao vivo aqui (o Yahoo não é chamado do navegador), e a página diz isso.
 * - O Ibovespa tem página própria (#/ibovespa, desde 1995 e o P/L): o link do grupo B3 leva para lá.
 * - A página de cada ativo é o molde da cripto (research/cripto.js): topo com o último, retornos por janela, gráfico de
 *   linha com as mesmas faixas das ações e o gráfico avançado (velas onde a fonte dá abertura, máxima e mínima).
 * - Índice da B3 mostra a carteira teórica do dia, com link para a página do papel quando o site tem.
 *
 * Sem export: script comum, deixa tudo em PrismaMercados. Contas sem tela testadas em tests/site-mercados.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  let lista = null; let pedido = null; const espera = [];
  function carregarLista() {
    if (lista) return Promise.resolve(lista);
    if (!pedido) {
      pedido = fetch('/historico/mercados/lista.json').then((r) => (r.ok ? r.text() : null))
        .then((t) => { try { const j = JSON.parse(t); return Array.isArray(j?.ativos) && j.ativos.length ? j : null; } catch (e) { return null; } })
        .catch(() => null)
        .then((j) => { pedido = null; if (j) { lista = j; espera.splice(0).forEach((f) => { try { f(j); } catch (e) { /* nada */ } }); } return j; });
    }
    return pedido;
  }
  const aoChegar = (f) => { if (lista) f(lista); else espera.push(f); };
  const doId = (id) => (lista?.ativos || []).find((a) => a.id === String(id || '').toUpperCase()) || null;

  /* ------------------------------------------------------------ contas sem tela */
  /** O arquivo (d0 + diferença em dias) de volta a datas ISO, com velas quando o arquivo traz. */
  function decodificar(arq) {
    if (!arq?.d0 || !Array.isArray(arq.dd) || !Array.isArray(arq.c)) return null;
    let t = Date.parse(`${arq.d0}T00:00:00Z`);
    const d = arq.dd.map((dd) => { t += dd * 86400000; return new Date(t).toISOString().slice(0, 10); });
    const velas = Array.isArray(arq.o) && Array.isArray(arq.h) && Array.isArray(arq.l);
    return { d, c: arq.c, o: velas ? arq.o : arq.c, h: velas ? arq.h : arq.c, l: velas ? arq.l : arq.c, v: null, soFechamento: !velas };
  }
  /** Casas do número: o iene custa R$ 0,0373; o Dow, 50.018. */
  function casas(v) {
    if (!fin(v) || v === 0) return 2;
    const a = Math.abs(v);
    if (a >= 1000) return 0; if (a >= 10) return 2; if (a >= 1) return a < 10 ? 4 : 2;
    return Math.min(8, Math.ceil(-Math.log10(a)) + 3);
  }
  /** Busca: código, nome ou descrição; "mercados", "câmbio", "commodities" e "índices" trazem o grupo. */
  function achar(q, n = 6, ativos = lista?.ativos || []) {
    const t = norm(q).trim();
    if (!t || !ativos.length) return [];
    const GRUPO = { cambio: 'cambio', moeda: 'cambio', moedas: 'cambio', commodities: 'commodities', commodity: 'commodities', indices: 'globais', indice: 'globais', mercados: null, mercado: null };
    if (t.length >= 4 && Object.prototype.hasOwnProperty.call(GRUPO, t)) return ativos.filter((a) => !GRUPO[t] || a.g === GRUPO[t]).slice(0, n).map((a) => ({ ...a, exata: true }));
    const nota = (a) => {
      const id = norm(a.id); const nome = norm(a.n); const y = norm(a.y).replace(/[\^=]/g, ''); const sub = norm(a.sub);
      if (id === t || nome === t || y === t) return 0;
      if (id.startsWith(t) || nome.startsWith(t)) return 1;
      if (t.length >= 3 && (nome.includes(t) || sub.includes(t))) return 2;
      return null;
    };
    return ativos.map((a) => ({ a, k: nota(a) })).filter((x) => x.k !== null).sort((x, y) => x.k - y.k).slice(0, n).map((x) => ({ ...x.a, exata: x.k === 0 }));
  }
  /** Rótulo de duas a quatro letras para o quadradinho (os mercados não têm logo). */
  const sigla = (a) => (a.g === 'cambio' ? a.id.slice(0, 3) : a.id.slice(0, 4));
  /** Unidade junto do número: "R$ 5,93", "US$ 91,40/barril", "1.228,75 US¢/bushel", "50.018 pontos". */
  function comUnidade(v, a, num) {
    if (!fin(v)) return '—';
    const x = num(v, casas(v));
    const u = a?.u || '';
    if (u === 'R$') return `R$ ${x}`;
    if (u === 'US$') return `US$ ${x}`;
    if (u.startsWith('US$/')) return `US$ ${x}`;
    if (u === 'pontos') return x;
    return `${x}`;
  }
  const unidadeLonga = (a) => ({ pontos: 'pontos', 'R$': 'reais', 'US$': 'dólares' }[a?.u] || a?.u || '');

  function pagina(dd) {
    const { G, $, $$, esc, num, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, IC, EMP, linkAcao } = dd;
    const estado = { faixa: '1A' };
    const series = new Map();
    const baixarSerie = (id) => {
      if (!series.has(id)) {
        series.set(id, fetch(`/historico/mercados/${encodeURIComponent(id)}.json`).then((r) => (r.ok ? r.text() : null))
          .then((t) => { try { const j = JSON.parse(t); return j?.d0 ? j : null; } catch (e) { return null; } })
          .catch(() => null).then((j) => { if (!j) series.delete(id); return j; }));
      }
      return series.get(id);
    };
    const ico = (a, tam = '') => `<span class="mq-ico ${tam}">${esc(sigla(a))}</span>`;
    const linkDe = (a) => (a.id === 'IBOV' ? '#/ibovespa' : `#/mercados/${encodeURIComponent(a.id)}`);
    const dPrimeiro = (a, v) => (a.subirRuim && fin(v) ? `<span class="${cls(-v)}">${pct(v, 2, true)}</span>` : deltaS(v, 2));
    const linha = (a) => `<tr class="link" data-href="${linkDe(a)}">
        <td><a class="mq-emp" href="${linkDe(a)}">${ico(a)}<span class="mq-nome"><b>${esc(a.n)}</b><span>${esc(a.pais ? `${a.pais} · ${a.sub}` : a.sub)}</span></span></a></td>
        <td class="num">${comUnidade(a.ult, a, num)}</td>
        <td class="num">${dPrimeiro(a, a.d1)}</td>
        <td class="num mq-esconde">${dPrimeiro(a, a.ret?.ano)}</td>
        <td class="num mq-esconde">${dPrimeiro(a, a.ret?.a1)}</td>
        <td class="mq-spark">${a.spark?.length > 2 ? G.spark(a.spark, { w: 96, h: 28, cor: css((a.subirRuim ? -1 : 1) * (a.spark.at(-1) - a.spark[0]) >= 0 ? '--alta' : '--baixa') }) : ''}</td>
        <td class="num mudo mq-esconde" style="font-size:12px">${dataBr(a.data).slice(0, 5)}</td>
      </tr>`;
    const tabela = (ativos) => `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-ativos"><thead><tr><th>Ativo</th><th class="num">Último</th><th class="num">Dia</th><th class="num mq-esconde">No ano</th><th class="num mq-esconde">12 meses</th><th class="mq-spark">3 meses</th><th class="num mq-esconde">Data</th></tr></thead><tbody>${ativos.map(linha).join('')}</tbody></table></div>`;
    const ligarLinhas = (el) => el?.addEventListener('click', (ev) => { if (ev.target.closest('a')) return; const tr = ev.target.closest('tr[data-href]'); if (tr) location.hash = tr.dataset.href; });
    const notaFonte = (grupo) => ({
      globais: 'Fonte: Yahoo Finance, fechamento diário na data de cada bolsa. Os índices são marcas dos seus administradores (S&P Dow Jones, Nasdaq, FTSE Russell, STOXX, Deutsche Börse, Nikkei, Hang Seng, SSE, Cboe).',
      cambio: 'Fonte: Yahoo Finance (mercado internacional, fechamento às 0h de Londres) e Banco Central (PTAX, SGS 1). O DXY é da ICE.',
      commodities: 'Fonte: Yahoo Finance, contrato futuro de primeiro vencimento, sem ajuste na troca de vencimento (o salto do dia da troca está na série). Soja e milho em centavos de dólar por bushel; café, açúcar e cobre por libra-peso.',
      b3: 'Fonte: B3, fechamento diário do índice e carteira teórica do dia. Os índices são marca da B3.',
    }[grupo] || '');

    const htmlHub = () => `<div class="wrap mq">
      <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Mercados</h1><p class="pag-sub">Bolsas do mundo, câmbio, commodities e os índices da B3, com o gráfico de cada um. Juros e economia têm páginas próprias.</p></div>
        <div class="mq-atalhos"><a class="btn" href="#/juros">Juros</a><a class="btn" href="#/economia">Economia</a><a class="btn" href="#/ibovespa">Ibovespa</a><a class="btn" href="#/mercados/premios">Prêmio de ADR e BDR</a><a class="btn" href="#/rotacao">Rotação dos setores</a><a class="btn" href="#/posicoes">Posições em futuros</a><a class="btn" href="#/global">Economia global</a></div></div>
      <div id="mq-hub"><p class="mudo">Carregando…</p></div>
    </div>`;
    async function montarHub() {
      let vivo = true; aoSair(() => { vivo = false; });
      const l = await carregarLista();
      if (!vivo || !$('#mq-hub')) return;
      if (!l) { $('#mq-hub').innerHTML = '<div class="card" style="padding:28px"><p class="mudo" style="margin:0">Os mercados ainda não saíram. Eles são refeitos toda noite.</p></div>'; return; }
      const ibov = { id: 'IBOV', n: 'Ibovespa', g: 'b3', u: 'pontos', sub: 'O principal índice da B3, desde 1995', ult: raiz.PRISMA?.mercado?.ibovNivel, d1: raiz.PRISMA?.mercado?.ibovD1, ret: {}, spark: (raiz.PRISMA?.mercado?.ibovSerie || []).slice(-60).map((x) => x[1]), data: raiz.PRISMA?.mercado?.data };
      const grupos = Object.entries(l.grupos || {}).map(([g, nome]) => ({ g, nome, ativos: [...(g === 'b3' && fin(ibov.ult) ? [ibov] : []), ...l.ativos.filter((a) => a.g === g)] })).filter((x) => x.ativos.length);
      $('#mq-hub').innerHTML = grupos.map((x) => `<section class="card mq-sec" id="mq-g-${x.g}"><div class="card-cab"><div><h3 class="card-titulo">${esc(x.nome)}</h3><p class="card-sub">${x.ativos.length} ${x.ativos.length === 1 ? 'ativo' : 'ativos'}. Toque em um para ver o gráfico.</p></div></div>
        <div class="card-corpo" style="padding-top:6px">${tabela(x.ativos)}<p class="mq-fonte">${esc(notaFonte(x.g))} Último fechamento de cada um na coluna Data; refeito toda noite.</p></div></section>`).join('');
      ligarLinhas($('#mq-hub'));
    }

    /*
     * Prêmio de ADR e de BDR (historico/mercados/premios.json, scripts/site-premios.mjs): preço de lá vezes o dólar,
     * dividido pelas ações por recibo, contra o daqui, no mesmo dia. Prêmio não é bom nem ruim: sem verde e vermelho.
     */
    const pp = (v) => (fin(v) ? `${v > 0 ? '+' : ''}${num(v * 100, 2)}%` : '—');
    const htmlPremios = () => `<div class="wrap mq"><nav class="migalhas"><a href="#/mercados">Mercados</a><span class="barra">/</span><span>Prêmio de ADR e BDR</span></nav>
      <div class="pag-cab"><div><h1 class="pag-titulo">Prêmio de ADR e BDR</h1><p class="pag-sub">Quanto a ação brasileira custa a mais (ou a menos) em Nova York, e cada BDR contra a ação lá fora, no mesmo dia, pelo dólar.</p></div></div>
      <div id="mq-pr"><p class="mudo">Carregando…</p></div></div>`;
    async function montarPremios() {
      let vivo = true; aoSair(() => { vivo = false; });
      let j = null;
      try { const r = await fetch('/historico/mercados/premios.json'); j = r.ok ? JSON.parse(await r.text()) : null; } catch (e) { j = null; }
      if (!vivo || !$('#mq-pr')) return;
      if (!j?.adrs) { $('#mq-pr').innerHTML = '<div class="card" style="padding:24px"><p class="mudo" style="margin:0">Os prêmios ainda não saíram. Eles são refeitos toda noite.</p></div>'; return; }
      const spark = (serie) => (serie?.length > 5 ? G.spark(serie.slice(-60).map((x) => x[1]), { w: 96, h: 26, cor: css('--cobalto'), area: false }) : '');
      const linkAc = (t) => (EMP?.[t] ? `<a href="${linkAcao(t)}"><b>${esc(t)}</b></a>` : `<b>${esc(t)}</b>`);
      const tabAdr = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-ativos"><thead><tr><th>ADR</th><th>Ação daqui</th><th class="num mq-esconde">Ações por ADR</th><th class="num">Prêmio</th><th class="num">Mediana 60 pregões</th><th class="num mq-esconde">Mediana 1 ano</th><th class="mq-spark">60 pregões</th><th class="num mq-esconde">Data</th></tr></thead><tbody>
        ${j.adrs.map((a) => `<tr><td><b>${esc(a.adr)}</b> <span class="mudo">${esc(a.n)}</span></td><td>${linkAc(a.local)}</td><td class="num mq-esconde">${a.razao}</td><td class="num"><b>${pp(a.premio)}</b></td><td class="num">${pp(a.med60)}</td><td class="num mq-esconde">${pp(a.med250)}</td><td class="mq-spark">${spark(a.serie)}</td><td class="num mudo mq-esconde">${dataBr(a.data).slice(0, 5)}</td></tr>`).join('')}</tbody></table></div>`;
      const linhaBdr = (b) => `<tr data-q="${esc(`${b.bdr} ${b.us} ${b.n}`.toLowerCase())}"><td>${linkAc(b.bdr)} <span class="mudo">${esc(b.n || '')}</span></td><td><b>${esc(b.us)}</b></td><td class="num mq-esconde">${num(b.paridade, b.paridade < 1 ? 3 : 0)}</td><td class="num"><b>${pp(b.premio)}</b></td><td class="num">${pp(b.med60)}</td><td class="mq-spark">${spark(b.serie)}</td><td class="num mudo mq-esconde">${dataBr(b.data).slice(0, 5)}</td></tr>`;
      const foraAdr = Object.entries(j.fora?.adrs || {});
      $('#mq-pr').innerHTML = `<section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">ADRs em Nova York</h3><p class="card-sub">Prêmio = ADR x dólar ÷ ações por ADR, contra a ação daqui. Positivo: a ADR está mais cara</p></div></div><div class="card-corpo" style="padding-top:6px">${tabAdr}
          <p class="mq-fonte">Fonte: Yahoo Finance (ADR e dólar BRL=X) e B3 (ação). Os fechamentos não são no mesmo horário (B3 às 17h ou 18h, Nova York às 18h, o dólar à meia-noite de Londres): um ou dois pontos num dia são horário, não oportunidade, e por isso a mediana vai ao lado. Ações por ADR conferidas pelo preço a cada noite.${foraAdr.length ? ` Fora hoje: ${foraAdr.map(([k, v]) => `${esc(k)} (${esc(v)})`).join('; ')}.` : ''}</p></div></section>
        <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">BDRs contra a ação lá fora</h3><p class="card-sub">Prêmio = BDR ÷ (ação lá fora x dólar ÷ paridade). Positivo: o BDR está mais caro</p></div><input class="campo" id="mq-pr-busca" placeholder="Filtrar BDR" style="width:170px;height:34px"></div>
          <div class="card-corpo" style="padding-top:6px"><div class="tabela-envolve sem-cartoes"><table class="tabela mq-ativos"><thead><tr><th>BDR</th><th>Lá fora</th><th class="num mq-esconde">BDRs por ação</th><th class="num">Prêmio</th><th class="num">Mediana 60 pregões</th><th class="mq-spark">60 pregões</th><th class="num mq-esconde">Data</th></tr></thead><tbody id="mq-pr-bdrs">${j.bdrs.map(linhaBdr).join('')}</tbody></table></div>
          <p class="mq-fonte">Fonte: B3 (BDR), Yahoo Finance (ação lá fora e dólar), paridade conferida pela B3 e pela cotação. Ordem: do maior prêmio para o maior desconto. Prêmio não é recomendação.</p></div></section>`;
      $('#mq-pr-busca').addEventListener('input', (ev) => { const q = ev.target.value.trim().toLowerCase(); $$('#mq-pr-bdrs tr').forEach((tr) => { tr.hidden = Boolean(q) && !tr.dataset.q.includes(q); }); });
    }
    const htmlAtivo = (id) => `<div class="wrap mq" id="mq-pagina">
      <nav class="migalhas"><a href="#/mercados">Mercados</a><span class="barra">/</span><span id="mq-migalha">${esc(id)}</span></nav>
      <div id="mq-corpo"><p class="mudo" style="margin-top:24px">Carregando…</p></div>
    </div>`;
    async function montarAtivo(arg) {
      const id = String(arg || '').toUpperCase();
      if (id === 'IBOV') { location.replace('#/ibovespa'); return; }
      let vivo = true; let parar = null;
      aoSair(() => { vivo = false; parar?.(); });
      const l = await carregarLista();
      if (!vivo || !$('#mq-corpo')) return;
      const a = doId(id);
      if (!a) { $('#mq-corpo').innerHTML = `<div class="card" style="padding:44px;text-align:center;margin-top:24px"><h1 class="pag-titulo">${esc(id)}</h1><p class="pag-sub" style="margin:12px auto">${l ? 'Este ativo não está entre os mercados do Prisma.' : 'Os mercados ainda não saíram. Eles são refeitos toda noite.'}</p><a class="btn" href="#/mercados">Ver os mercados</a></div>`; return; }
      document.title = `${a.n} · Prisma by The Link Research`;
      $('#mq-migalha').textContent = a.n;
      const arq = await baixarSerie(a.id);
      if (!vivo || !$('#mq-corpo')) return;
      const s = decodificar(arq);
      const fimD = s ? s.d.at(-1) : a.data;
      $('#mq-corpo').innerHTML = `
        <div class="acao-topo">${ico(a, 'xl')}
          <div><div class="acao-nome"><h1>${esc(a.n)}</h1>${a.id !== a.n ? `<span class="ticker">${esc(a.id)}</span>` : ''}<span class="chip">${esc(l.grupos?.[a.g] || '')}</span></div>
            <div class="acao-sub"><span>${esc(a.sub)}</span>${a.pais ? `<span class="mudo">${esc(a.pais)}</span>` : ''}<span class="mudo">em ${esc(unidadeLonga(a))}</span></div></div>
          <div class="acao-dir"><div class="acao-preco"><div class="preco-g">${comUnidade(a.ult, a, num)}</div><div class="preco-var">${dPrimeiro(a, a.d1)} <span class="mudo" style="font-weight:500;font-size:13px">no dia</span></div><div class="preco-meta">Fechamento de ${dataBr(fimD)}</div></div></div>
        </div>
        <section class="card" style="margin-top:22px">
          <div class="cot-cab"><div class="cot-ret" id="mq-ret"></div>
            <div class="ctl"><div class="seg" id="mq-faixas" role="group" aria-label="Janela">${FAIXAS.map((f) => `<button type="button" data-f="${f}"${f === estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(f)}</button>`).join('')}</div>${carregarGraficoAvancado && s && !s.soFechamento ? `<button class="comp" id="mq-btn-ga" type="button" aria-pressed="false" title="Velas, indicadores e ferramentas de desenho">${IC?.velas || ''}Gráfico avançado</button>` : ''}</div></div>
          <div class="card-corpo" id="mq-linha" style="padding-top:10px"><p class="mudo" id="mq-periodo" style="margin:0 0 8px;font-size:13px"></p><div class="grafico" id="g-mk"></div></div>
          <div class="card-corpo" id="mq-ga-casa" style="padding-top:10px;display:none"></div>
          <div class="faixa-mini" id="mq-mini"></div>
          <p class="mudo cr-nota cr-nota-card" id="mq-fonte"></p>
        </section>
        <section class="card mq-sec" id="mq-desemp"><div class="card-cab"><div><h3 class="card-titulo">Desempenho por ano</h3><p class="card-sub">Variação do último fechamento de cada ano contra o do ano anterior</p></div></div><div class="card-corpo"><div class="grafico" id="g-mq-anos"></div></div></section>
        ${arq?.carteira?.papeis?.length ? `<section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">Carteira teórica</h3><p class="card-sub">${arq.carteira.papeis.length} papéis, participação de cada um no índice</p></div></div><div class="card-corpo" id="mq-comp"></div></section>` : ''}
        <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">${esc(l.grupos?.[a.g] || 'Mercados')}</h3></div></div><div class="card-corpo" style="padding-top:6px" id="mq-irmaos">${tabela(l.ativos.filter((x) => x.g === a.g))}</div></section>`;
      ligarLinhas($('#mq-irmaos'));
      if (!s) { $('#g-mk').innerHTML = '<p class="mudo">O histórico deste ativo ainda não saiu.</p>'; return; }
      const { d, c } = s;
      const varDe = (k) => (k >= 0 && k < c.length - 1 && c[k] > 0 ? c.at(-1) / c[k] - 1 : null);
      const retDe = (f) => { const k = inicioDaJanela(f, d); return k > 0 ? varDe(k) : null; };
      const kAno = d.findIndex((x) => x >= `${fimD.slice(0, 4)}-01-01`);
      $('#mq-ret').innerHTML = [['1 mês', retDe('1M')], ['6 meses', retDe('6M')], ['No ano', kAno > 0 ? varDe(kAno - 1) : null], ['12 meses', retDe('1A')], ['5 anos', retDe('5A')]]
        .filter(([, x]) => fin(x)).map(([k, x]) => `<span>${k}<b class="${cls(a.subirRuim ? -x : x)}">${pct(x, 1, true)}</b></span>`).join('');
      const corte = new Date(Date.parse(`${fimD}T00:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
      const ult = c.filter((x, i) => d[i] >= corte);
      const k52min = Math.min(...ult); const k52max = Math.max(...ult);
      $('#mq-mini').innerHTML = `<div>Mínima de 52 semanas<b>${comUnidade(k52min, a, num)}</b></div><div>Máxima de 52 semanas<b>${comUnidade(k52max, a, num)}</b></div><div>Distância da máxima<b class="${cls(c.at(-1) / k52max - 1)}">${pct(c.at(-1) / k52max - 1, 1, true)}</b></div><div>Histórico desde<b>${dataBr(d[0])}</b></div>`;
      const desenhar = () => {
        if (!vivo || !$('#g-mk')) return;
        const k0 = inicioDaJanela(estado.faixa, d);
        const vs = c.slice(k0); const dt = d.slice(k0);
        const r = vs.length > 1 && vs[0] > 0 ? vs.at(-1) / vs[0] - 1 : null;
        $('#mq-periodo').innerHTML = `<b class="${cls(a.subirRuim ? -r : r)}">${pct(r, 1, true)}</b> ${estado.faixa === 'MAX' || k0 === 0 ? `desde ${dataBr(dt[0])}` : `em ${NOME_DA_FAIXA[estado.faixa]}`}`;
        parar?.();
        parar = G.linha($('#g-mk'), { datas: dt, series: [{ nome: a.n, cor: css('--cobalto'), valores: vs, area: true }], altura: 320, fmtY: (x) => num(x, casas(x)), fmtDica: (x) => comUnidade(x, a, num) });
      };
      desenhar();
      $('#mq-faixas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; estado.faixa = b.dataset.f; $$('#mq-faixas button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      // Desempenho por ano: fechamento de dezembro contra o do ano anterior; o ano corrente até o último fechamento.
      const anos = [];
      for (let k = 0; k < d.length; k++) if (k === d.length - 1 || d[k + 1].slice(0, 4) !== d[k].slice(0, 4)) anos.push([d[k].slice(0, 4), c[k]]);
      const barrasAnos = anos.slice(1).map(([ano, v], k) => [ano, anos[k][1] > 0 ? v / anos[k][1] - 1 : null]).slice(-15);
      let pararAnos = null;
      if (barrasAnos.length > 1) pararAnos = G.barras($('#g-mq-anos'), { categorias: barrasAnos.map((x) => (x[0] === fimD.slice(0, 4) ? `${x[0].slice(2)}*` : x[0].slice(2))), valores: barrasAnos.map((x) => x[1]), cor: css('--cobalto'), fmt: (v) => pct(v, 0, true), altura: 200 });
      else $('#mq-desemp').remove();
      aoSair(() => pararAnos?.());
      $('#mq-fonte').innerHTML = `Fonte: ${esc(String(arq.fonte || a.fonte || '').replace(' · ', ', '))}; fechamento diário de ${dataBr(d[0])} a ${dataBr(fimD)}, na data da bolsa de origem${a.u && !['pontos', 'R$', 'US$'].includes(a.u) ? `, em ${esc(a.u)}` : ''}. Sem cotação ao vivo nesta página: o último ponto é o último fechamento, refeito toda noite.${a.g === 'commodities' ? ' Contrato de primeiro vencimento, sem ajuste na troca de vencimento.' : ''}${barrasAnos.length > 1 ? ' No desempenho por ano, o asterisco marca o ano em curso.' : ''}`;
      // Carteira teórica, com link para a página do papel quando o site tem (ação, FII ou ETF).
      if (arq.carteira?.papeis?.length && $('#mq-comp')) {
        const ps = arq.carteira.papeis; const max = ps[0].p;
        const link = (t) => (EMP?.[t] ? linkAcao(t) : a.id === 'IFIX' ? `#/fii/${t}` : null);
        const linhaC = (x) => { const h = link(x.t); return `<tr><td>${h ? `<a href="${h}"><b>${esc(x.t)}</b></a>` : `<b>${esc(x.t)}</b>`} <span class="mudo">${esc(x.n)}</span></td><td class="num">${num(x.p, 2)}%</td><td style="width:38%"><span class="barra-peso" style="width:${(x.p / max) * 100}%"></span></td></tr>`; };
        $('#mq-comp').innerHTML = `<div class="tabela-envolve sem-cartoes mq-comp"><table class="tabela"><thead><tr><th>Papel</th><th class="num">Peso</th><th></th></tr></thead><tbody>${ps.slice(0, 15).map(linhaC).join('')}</tbody><tbody id="mq-comp-resto" hidden>${ps.slice(15).map(linhaC).join('')}</tbody></table></div>${ps.length > 15 ? `<button class="btn" type="button" id="mq-comp-mais" style="margin-top:10px">Ver os ${ps.length}</button>` : ''}<p class="mq-fonte">Fonte: B3, carteira teórica de ${dataBr(arq.carteira.data)}. A participação muda todo dia com o preço; a carteira é refeita a cada quatro meses.</p>`;
        $('#mq-comp-mais')?.addEventListener('click', (ev) => { $('#mq-comp-resto').hidden = false; ev.currentTarget.remove(); });
      }
      // Gráfico avançado, onde a fonte dá abertura, máxima e mínima.
      const ga = { ligado: false, parar: null };
      const ligarGa = async (ligar) => {
        const btn = $('#mq-btn-ga'); const casa = $('#mq-ga-casa');
        if (!btn || !casa) return;
        ga.ligado = ligar;
        try { localStorage.setItem('prisma.site.graficoAvancado', ligar ? '1' : '0'); } catch { /* vale só agora */ }
        btn.classList.toggle('on', ligar); btn.setAttribute('aria-pressed', String(ligar));
        $('#mq-faixas').style.display = ligar ? 'none' : ''; $('#mq-linha').style.display = ligar ? 'none' : ''; casa.style.display = ligar ? '' : 'none';
        if (!ligar) { ga.parar?.(); ga.parar = null; desenhar(); return; }
        if (ga.parar) return;
        casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Carregando o gráfico avançado…</p>';
        try { await carregarGraficoAvancado(); } catch { if (vivo) casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Não deu para carregar o gráfico avançado agora.</p>'; return; }
        if (!vivo || !ga.ligado || ga.parar) return;
        casa.innerHTML = '';
        ga.parar = window.PrismaGraficoAvancado.montar(casa, { t: a.id, sub: `${l.grupos?.[a.g] || ''} · ${a.u}`, eventos: null, carregar: async () => s, pe: () => `Velas diárias, ${esc(String(arq.fonte || '').replace(' · ', ', '))}, até ${dataBr(fimD)}. ` });
      };
      if ($('#mq-btn-ga')) {
        $('#mq-btn-ga').addEventListener('click', () => ligarGa(!ga.ligado));
        aoSair(() => { ga.parar?.(); ga.parar = null; });
        let pref = false; try { pref = localStorage.getItem('prisma.site.graficoAvancado') === '1'; } catch { /* ok */ }
        if (pref) ligarGa(true);
      }
    }
    return {
      titulo: (arg) => { if (String(arg || '').toLowerCase() === 'premios') return 'Prêmio de ADR e BDR'; const a = arg && doId(arg); return a ? a.n : 'Mercados'; },
      html: (arg) => (String(arg || '').toLowerCase() === 'premios' ? htmlPremios() : arg ? htmlAtivo(String(arg).toUpperCase()) : htmlHub()),
      montar: (arg) => (String(arg || '').toLowerCase() === 'premios' ? montarPremios() : arg ? montarAtivo(arg) : montarHub()),
    };
  }
  /** A linha da busca do topo. */
  function linhaBusca(a, { esc, num, deltaS }) {
    return `<span class="emp"><span class="mq-ico">${esc(sigla(a))}</span><span class="emp-txt"><span class="emp-t">${esc(a.n)}</span><span class="emp-n">${esc(a.sub)}</span></span></span><span class="dir"><span class="tn">${comUnidade(a.ult, a, num)}</span>${deltaS(a.d1, 2)}</span>`;
  }
  raiz.PrismaMercados = { carregarLista, aoChegar, achar, linhaBusca, decodificar, casas, comUnidade, pagina, _usarLista: (l) => { lista = l; } };
})(typeof window !== 'undefined' ? window : globalThis);
