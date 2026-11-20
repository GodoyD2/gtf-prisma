/* Mapas do S&P 500 e do Nasdaq-100 (research/#/mapa/sp500 e #/mapa/nasdaq100). Pedido do dono em 20/11/2026:
 * "adicionar um SP500 heatmap também, e um da nasdaq".
 *
 * Duas peças:
 * - A BASE de cada índice (historico/mapas/<índice>.json, de scripts/mapas-eua.mjs, refeita toda noite): as
 *   empresas, o setor, o tamanho do bloco e um retrato das cotações.
 * - A COTAÇÃO DO DIA, que esta página busca direto na CNBC, no navegador de quem abre, e refaz de 2 em 2
 *   minutos. As rodadas do site não servem para isso: sobem só o pacote da B3, de 30 em 30 minutos, e em
 *   feriado daqui rodam três vezes, com a bolsa americana aberta. A CNBC responde a qualquer origem
 *   (access-control-allow-origin: *) e as 503 do S&P 500 vêm numa chamada, com 53 KB comprimidos.
 *
 * Regras:
 * - Uma empresa por bloco, como no mapa do Ibovespa. No S&P 500 o bloco é do tamanho do PESO no índice (a
 *   carteira do ETF SPY); no Nasdaq-100, do VALOR DE MERCADO (o índice limita o peso das maiores, e a
 *   carteira dele não está disponível). O subtítulo diz qual.
 * - Só a variação do dia: as fontes não dão semana, mês e ano para 500 empresas.
 * - A hora que aparece é a da cotação (`last_time` da CNBC), nunca a de agora. A página só diz que o pregão
 *   está aberto com o estado REG_MKT e a cotação do índice com menos de meia hora; fora disso, mostra o pregão
 *   da data da cotação. (Os estados de pré-abertura e de depois do fechamento não foram vistos: 20/11/2026
 *   foi escrito com o pregão aberto. Por isso a idade da cotação entra na conta.)
 * - Se a CNBC não responder, fica o retrato da base, com a data dele à vista.
 * - Clicar ou tocar num bloco não sai da página: mostra a empresa no quadro embaixo do mapa (no celular não
 *   há balão). Empresa com BDR no site ganha o logo, o nome que o site usa e o botão para a página do BDR.
 *
 * As contas ficam em funções sem tela (testadas em tests/mapas-eua.test.mjs); `pagina` recebe do app.js as
 * peças dele. Este arquivo não tem export: carrega como script comum e deixa tudo em PrismaMapas.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const INDICES = {
    sp500: { rot: 'S&P 500', titulo: 'Mapa do S&P 500', sub: 'As 500 maiores empresas dos Estados Unidos. Cada bloco é uma empresa, do tamanho do peso dela no índice e da cor da variação no dia.', rotTam: 'Peso no índice' },
    nasdaq100: { rot: 'Nasdaq-100', titulo: 'Mapa do Nasdaq-100', sub: 'As 100 maiores empresas não financeiras da Nasdaq. Cada bloco é uma empresa, do tamanho do valor de mercado dela e da cor da variação no dia.', rotTam: 'Fatia do mapa' },
  };
  const idDe = (arg) => (INDICES[arg] ? arg : arg === 'nasdaq' ? 'nasdaq100' : 'sp500');
  const LIMITE = 0.03; // a cor satura em ±3% no dia, como no mapa do Ibovespa
  const INTERVALO_MS = 120000;
  const RECENTE_MS = 30 * 60000; // cotação do índice com menos de meia hora: o pregão está mesmo aberto

  /** "7,041.37", "$344.53", "-1.87%" e "UNCH" em número (percentual vira fração). */
  function numeroUs(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return null;
    if (/^unch/i.test(s)) return 0;
    const pct = s.endsWith('%');
    const n = Number(s.replace(/[$,%\s]/g, ''));
    if (!Number.isFinite(n)) return null;
    return pct ? n / 100 : n;
  }
  const tickerPadrao = (t) => String(t || '').trim().toUpperCase().replace('/', '.');
  /**
   * O instante de uma hora da CNBC ("2026-11-20T14:14:03.572-0500"). O fuso vem sem os dois-pontos, fora do
   * formato que todo navegador é obrigado a ler: vira "-05:00" antes, para a hora não sumir num navegador antigo.
   */
  const instante = (iso) => (iso ? Date.parse(String(iso).trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN);
  /** BRK.B, BRK-B e BRKB são o mesmo papel na hora de procurar o BDR. */
  const chaveDoTicker = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  /** O endereço das cotações na CNBC, sem os campos de balanço. */
  function urlDasCotacoes(tickers) {
    return `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(tickers.join('|'))}&requestMethod=itv&noform=1&partnerId=2&fund=0&exthrs=0&output=json`;
  }

  /**
   * A resposta da CNBC no formato do retrato da base: { q: { T: [último, variação] }, em, status, indice }.
   * A hora e o estado são os das AÇÕES (a cotação mais nova e o estado mais comum), nunca os do índice (`simbolo`),
   * que só valem se não vier ação nenhuma: depois do fechamento a CNBC segue dando o índice como REG_MKT, com a
   * hora andando junto com o relógio, enquanto as ações já estão em POST_MKT com a hora do fechamento (visto em
   * 20/11/2026, das 18h00 às 18h06 de Brasília: a página dizia "Pregão aberto" com a bolsa fechada).
   */
  function lerCotacoes(json, simbolo) {
    const bruto = json && json.FormattedQuoteResult && json.FormattedQuoteResult.FormattedQuote;
    const lista = Array.isArray(bruto) ? bruto : bruto ? [bruto] : [];
    const q = {}; const estados = {};
    let em = null; let doIndice = null;
    for (const x of lista) {
      const t = tickerPadrao(x && x.symbol);
      const ultimo = numeroUs(x && x.last);
      if (!t || !fin(ultimo) || !(ultimo > 0)) continue;
      let v = numeroUs(x.change_pct);
      const ant = numeroUs(x.previous_day_closing);
      if (!fin(v) && fin(ant) && ant > 0) v = ultimo / ant - 1;
      const quando = x.last_time && !Number.isNaN(instante(x.last_time)) ? String(x.last_time) : null;
      if (t === simbolo) { doIndice = { v: [ultimo, fin(v) ? v : null], em: quando, status: x.curmktstatus || null }; continue; }
      q[t] = [ultimo, fin(v) ? v : null];
      if (x.curmktstatus) estados[x.curmktstatus] = (estados[x.curmktstatus] || 0) + 1;
      if (quando && (!em || instante(quando) > instante(em))) em = quando;
    }
    const comum = Object.keys(estados).sort((a, b) => estados[b] - estados[a])[0] || null;
    return { q, em: em || (doIndice && doIndice.em) || null, status: comum || (doIndice && doIndice.status) || null, indice: doIndice ? doIndice.v : null };
  }

  /** As empresas da base com a cotação: [{ t, n, s, w, cap, cls, p, v }], da maior para a menor. */
  function empresasDoMapa(base, cot) {
    const C = {};
    (base.colunas || []).forEach((k, i) => { C[k] = i; });
    const q = (cot && cot.q) || {};
    return (base.empresas || []).map((l) => {
      const c = q[l[C.t]] || null;
      return { t: l[C.t], n: l[C.n], s: l[C.s] || 'Outros', w: l[C.w], cap: l[C.cap], cls: l[C.cls] || null, p: c ? c[0] : null, v: c && fin(c[1]) ? c[1] : null };
    }).filter((e) => fin(e.w) && e.w > 0).sort((a, b) => b.w - a.w);
  }

  /** Quantas sobem e caem, a média ponderada pelo tamanho do bloco e as cinco maiores altas e baixas. */
  function resumoDoMapa(empresas, quantas) {
    const n = quantas || 5;
    const com = empresas.filter((e) => fin(e.v));
    let w = 0; let s = 0;
    for (const e of com) { w += e.w; s += e.w * e.v; }
    const ordem = [...com].sort((a, b) => b.v - a.v);
    return {
      altas: com.filter((e) => e.v > 0.00005).length,
      baixas: com.filter((e) => e.v < -0.00005).length,
      estaveis: com.filter((e) => Math.abs(e.v) <= 0.00005).length,
      semCotacao: empresas.length - com.length,
      media: w > 0 ? s / w : null,
      maioresAltas: ordem.filter((e) => e.v > 0.00005).slice(0, n),
      maioresBaixas: ordem.filter((e) => e.v < -0.00005).slice(-n).reverse(),
    };
  }

  /**
   * A hora da cotação em Brasília e o dia do pregão: { dia: '20/11', hora: '15h59', pregao: '20/11' }. O dia do
   * pregão sai do próprio texto da CNBC, que vem no horário de Nova York ("2026-11-20T13:59:49.500-0500").
   */
  function quandoEmBrasilia(iso) {
    const t = instante(iso);
    if (Number.isNaN(t)) return null;
    const partes = {};
    for (const p of new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t))) partes[p.type] = p.value;
    const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(String(iso));
    return { dia: `${partes.day}/${partes.month}`, hora: `${partes.hour === '24' ? '00' : partes.hour}h${partes.minute}`, pregao: m ? `${m[3]}/${m[2]}` : `${partes.day}/${partes.month}` };
  }

  /**
   * A frase de quando são as cotações. `aoVivo` falso é o retrato da base (a CNBC não respondeu). "Pregão
   * aberto" pede duas coisas: o estado REG_MKT e a cotação do índice com menos de meia hora. Só o estado não
   * basta: se ele ficar parado depois do fechamento, a página diria "aberto" o fim de semana inteiro. `agora`
   * (milissegundos) é a hora de quem abre a página; só entra nos testes.
   */
  function fraseDasCotacoes(cot, aoVivo, agora) {
    const q = quandoEmBrasilia(cot && cot.em);
    if (!q) return 'Sem cotação no momento';
    if (!aoVivo) return `Retrato de ${q.dia} às ${q.hora} (Brasília): a cotação ao vivo não respondeu`;
    const idade = (fin(agora) ? agora : Date.now()) - instante(cot.em);
    if (cot.status === 'REG_MKT' && idade < RECENTE_MS) return `Pregão aberto · ${q.dia} às ${q.hora} (Brasília), atualiza a cada 2 minutos`;
    return `Bolsa fechada · pregão de ${q.pregao}`;
  }

  /** A tela. `d` são as peças do app.js (formatos, EMP, logos, G.mapa). */
  function pagina(d) {
    const { G, $, $$, esc, num, pct, deltaS, cls, EMP, LOGOS, logoSrc, linkAcao, aoSair } = d;
    const bases = {};
    const baixarBase = (id) => {
      if (!bases[id]) bases[id] = fetch(`/historico/mapas/${id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((b) => { if (!b) delete bases[id]; return b; });
      return bases[id];
    };
    // Empresa com BDR no site: o código de lá fora leva ao BDR (logo, nome e página).
    const bdrDe = new Map();
    for (const e of Object.values(EMP || {})) if (e && e.tipo === 'bdr' && e.us && !bdrDe.has(chaveDoTicker(e.us))) bdrDe.set(chaveDoTicker(e.us), e);
    const usd = (v) => (fin(v) ? `US$ ${num(v, 2)}` : '—');
    const capTxt = (bi) => (!fin(bi) ? '—' : bi >= 1000 ? `US$ ${num(bi / 1000, 2)} tri` : `US$ ${num(bi, 1)} bi`);
    const comBdr = (e) => {
      const b = bdrDe.get(chaveDoTicker(e.t)) || (e.cls || []).map((c) => bdrDe.get(chaveDoTicker(c))).find(Boolean) || null;
      return { ...e, bdr: b ? b.t : null, nome: (b && b.n) || e.n, logo: b && LOGOS.has(b.t) ? logoSrc(b.t) : null };
    };
    const dica = (e, def) => `<div class="tmd-cab">${e.logo ? `<img src="${e.logo}" alt="">` : ''}<span><b>${esc(e.t)}</b><small>${esc(e.nome)}</small></span></div>
      <div class="tmd-lin"><span>Variação no dia</span>${fin(e.v) ? deltaS(e.v, 2) : '<b>—</b>'}</div>
      <div class="tmd-lin"><span>Preço</span><b>${usd(e.p)}</b></div>
      <div class="tmd-lin"><span>${def.rotTam}</span><b>${num(e.w, 2)}%</b></div>
      ${fin(e.cap) ? `<div class="tmd-lin"><span>Valor de mercado</span><b>${capTxt(e.cap)}</b></div>` : ''}
      <div class="tmd-lin"><span>Setor</span><b>${esc(e.s)}</b></div>
      ${e.bdr ? `<div class="tmd-lin"><span>BDR na B3</span><b>${esc(e.bdr)}</b></div>` : ''}`;
    const gruposDe = (empresas, id, def) => {
      const setores = new Map();
      for (const e of empresas) {
        const st = setores.get(e.s) || { itens: [], soma: 0, peso: 0 };
        st.itens.push({ id: e.t, valor: e.w, cor: G.corVariacao(e.v, LIMITE), rotulo: e.t, sub: fin(e.v) ? pct(e.v, 1, true) : '', href: `#/mapa/${id}/${encodeURIComponent(e.t)}`, titulo: `${e.nome}${fin(e.v) ? ` ${pct(e.v, 2, true)} no dia` : ''}`, logo: e.logo, dica: dica(e, def) });
        if (fin(e.v)) { st.soma += e.v * e.w; st.peso += e.w; }
        setores.set(e.s, st);
      }
      return [...setores.entries()].map(([nome, st]) => ({ nome, itens: st.itens, sub: st.peso ? deltaS(st.soma / st.peso, 1) : '' }));
    };
    const legenda = () => `<span>${pct(-LIMITE, 0)}</span>${[-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1].map((k) => `<i style="background:${G.corVariacao(k * LIMITE, LIMITE)}"></i>`).join('')}<span>+${pct(LIMITE, 0)}</span>`;

    return {
      titulo: (arg) => INDICES[idDe(arg)].titulo,
      html(arg) {
        const id = idDe(arg);
        const def = INDICES[id];
        return `<div class="wrap me">
          <div class="pag-cab"><div><p class="sobre">Mercado lá fora</p><h1 class="pag-titulo">${def.titulo}</h1><p class="pag-sub">${def.sub}</p></div>
            <div class="seg me-ind" id="me-ind" role="group" aria-label="Índice">${Object.entries(INDICES).map(([k, x]) => `<button type="button" data-i="${k}"${k === id ? ' class="on"' : ''}>${x.rot}</button>`).join('')}</div></div>
          <section class="card me-card">
            <div class="card-cab"><div><h3 class="card-titulo">${def.rot}</h3><p class="card-sub" id="me-sub">Carregando as cotações…</p></div><div class="me-idx" id="me-idx"></div></div>
            <div class="card-corpo">
              <div class="treemap me-mapa" id="me-mapa"><p class="mudo me-espera">Carregando o mapa…</p></div>
              <div class="home-mapa-pe"><div class="legenda-cor" id="me-leg"></div><span class="me-amp" id="me-amp"></span></div>
              <div class="me-sel" id="me-sel"></div>
            </div>
          </section>
          <section class="grade g-2 me-listas" id="me-listas"></section>
          <p class="mudo der-fonte" id="me-fonte"></p>
        </div>`;
      },
      async montar(arg, extra) {
        const id = idDe(arg);
        const def = INDICES[id];
        let vivo = true; let parar = null; let relogio = null; let assinatura = '';
        let sel = extra ? tickerPadrao(extra) : null;
        let cot = null; let aoVivo = false; let empresas = [];
        const estilo = document.createElement('style');
        document.head.appendChild(estilo);
        const aoVoltar = () => { if (!document.hidden) buscar(); };
        aoSair(() => { vivo = false; if (parar) parar(); clearInterval(relogio); document.removeEventListener('visibilitychange', aoVoltar); estilo.remove(); });
        $('#me-ind').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-i]'); if (b && b.dataset.i !== id) location.hash = `#/mapa/${b.dataset.i}`; });

        const base = await baixarBase(id);
        if (!vivo || !$('#me-mapa')) return;
        if (!base) { $('#me-mapa').innerHTML = '<p class="mudo me-espera">O mapa não carregou. Recarregue a página em instantes.</p>'; return; }

        const pintarSel = () => {
          const cx = $('#me-sel');
          const e = sel ? empresas.find((x) => x.t === sel || (x.cls || []).includes(sel)) : null;
          // O bloco escolhido ganha o contorno por uma regra de estilo, que vale mesmo quando o mapa é redesenhado.
          // Dois anéis, o de fora na cor do texto e o de dentro branco: só o branco sumia no tema claro, em que o
          // vão entre os blocos também é branco.
          estilo.textContent = e ? `#me-mapa a.tm-no[href="#/mapa/${id}/${encodeURIComponent(e.t)}"]{box-shadow:inset 0 0 0 2px var(--tinta),inset 0 0 0 4px #fff;z-index:3}` : '';
          if (!e) { cx.innerHTML = '<p class="me-sel-vazio">Passe o mouse ou toque num bloco para ver a empresa.</p>'; return; }
          cx.innerHTML = `<div class="me-sel-cx">
            <div class="me-sel-nome">${e.logo ? `<img src="${e.logo}" alt="">` : ''}<span><b>${esc(e.t)}${e.cls ? ` <small>e ${esc(e.cls.join(', '))}</small>` : ''}</b><span>${esc(e.nome)} · ${esc(e.s)}</span></span></div>
            <div class="me-sel-num"><span>No dia</span><b class="${fin(e.v) ? cls(e.v) : ''}">${fin(e.v) ? pct(e.v, 2, true) : '—'}</b></div>
            <div class="me-sel-num"><span>Preço</span><b>${usd(e.p)}</b></div>
            <div class="me-sel-num"><span>${def.rotTam}</span><b>${num(e.w, 2)}%</b></div>
            ${fin(e.cap) ? `<div class="me-sel-num"><span>Valor de mercado</span><b>${capTxt(e.cap)}</b></div>` : ''}
            ${e.bdr ? `<a class="btn" href="${linkAcao(e.bdr)}">Ver o BDR ${esc(e.bdr)}</a>` : ''}
          </div>`;
        };
        const selecionar = (t) => {
          sel = t;
          try { history.replaceState(null, '', `${location.pathname}${location.search}#/mapa/${id}/${encodeURIComponent(t)}`); } catch (e) { /* o endereço fica como está */ }
          pintarSel();
        };
        const pintar = () => {
          empresas = empresasDoMapa(base, cot).map(comBdr);
          const r = resumoDoMapa(empresas);
          $('#me-sub').textContent = fraseDasCotacoes(cot, aoVivo);
          const idx = cot && cot.indice;
          $('#me-idx').innerHTML = idx ? `<b>${num(idx[0], 2)}</b><small>pontos</small>${fin(idx[1]) ? deltaS(idx[1], 2) : ''}` : fin(r.media) ? `<small>Média do mapa</small>${deltaS(r.media, 2)}` : '';
          $('#me-leg').innerHTML = legenda();
          $('#me-amp').innerHTML = `<b class="baixa">${r.baixas}</b> em queda · <b class="alta">${r.altas}</b> em alta${r.estaveis ? ` · ${r.estaveis === 1 ? '1 estável' : `${r.estaveis} estáveis`}` : ''}`;
          // O mapa só é refeito quando a cotação muda: com a bolsa fechada a resposta é a mesma a cada volta.
          const nova = `${cot && cot.em}|${Object.keys((cot && cot.q) || {}).length}|${aoVivo}`;
          if (nova !== assinatura) {
            assinatura = nova;
            if (parar) parar();
            parar = G.mapa($('#me-mapa'), gruposDe(empresas, id, def));
          }
          const lista = (titulo, sub, itens) => `<div class="card me-lista"><div class="card-cab"><div><h3 class="card-titulo">${titulo}</h3><p class="card-sub">${sub}</p></div></div>
            <ol>${itens.map((e) => `<li><button type="button" data-t="${esc(e.t)}"><b>${esc(e.t)}</b><span>${esc(e.nome)}</span>${deltaS(e.v, 2)}</button></li>`).join('') || '<li class="mudo me-vazio">Nenhuma no momento.</li>'}</ol></div>`;
          $('#me-listas').innerHTML = lista('Maiores altas', `As cinco que mais sobem no ${def.rot}`, r.maioresAltas) + lista('Maiores baixas', `As cinco que mais caem no ${def.rot}`, r.maioresBaixas);
          $('#me-fonte').textContent = `Fonte: ${base.fonte}.${base.carteira ? ` Carteira do índice de ${base.carteira.slice(8, 10)}/${base.carteira.slice(5, 7)}/${base.carteira.slice(0, 4)}.` : ''} Uma empresa por bloco: as classes de ação da mesma empresa, como as da Alphabet, ficam juntas.`;
          pintarSel();
        };
        // Clique e toque: não sai da página, mostra a empresa embaixo do mapa.
        $('#me-mapa').addEventListener('click', (ev) => {
          const a = ev.target.closest('a.tm-no');
          if (!a) return;
          ev.preventDefault();
          const t = decodeURIComponent(String(a.getAttribute('href') || '').split('/')[3] || '');
          if (t) selecionar(t);
        });
        $('#me-listas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) { selecionar(b.dataset.t); $('#me-sel').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });

        cot = base.cotacoes || { q: {} };
        pintar();
        $('#me-sub').textContent = 'Buscando as cotações de agora…';
        const C = {};
        (base.colunas || []).forEach((k, i) => { C[k] = i; });
        const url = urlDasCotacoes([...base.empresas.map((l) => l[C.t]), base.simbolo]);
        let buscando = false;
        async function buscar() {
          if (buscando || !vivo) return;
          buscando = true;
          try {
            const resp = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const nova = lerCotacoes(await resp.json(), base.simbolo);
            // Resposta pela metade não troca o que está na tela.
            if (Object.keys(nova.q).length < base.empresas.length * 0.8) throw new Error('resposta parcial');
            if (!vivo) return;
            cot = nova; aoVivo = true;
            pintar();
          } catch (e) {
            if (vivo && !aoVivo) $('#me-sub').textContent = fraseDasCotacoes(cot, false);
          } finally { buscando = false; }
        }
        buscar();
        relogio = setInterval(() => { if (!document.hidden) buscar(); }, INTERVALO_MS);
        document.addEventListener('visibilitychange', aoVoltar);
      },
    };
  }

  raiz.PrismaMapas = { INDICES, numeroUs, urlDasCotacoes, lerCotacoes, empresasDoMapa, resumoDoMapa, quandoEmBrasilia, fraseDasCotacoes, pagina };
})(typeof globalThis !== 'undefined' ? globalThis : window);
