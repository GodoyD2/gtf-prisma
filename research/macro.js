/* Juros (#/juros) e Economia (#/economia) do site público, desde 24/11/2026. Pedido do dono: "página de juros" com a
 * curva do DI, a ETTJ, o Tesouro do dia e os Treasuries, e "página de economia" com Selic, IPCA, Focus, atividade e
 * fiscal, só com números de fonte oficial.
 *
 * - Os arquivos são historico/macro/juros.json e economia.json (scripts/site-macro.mjs, na rodada da noite), tirados do
 *   painel macro campo a campo (LISTA_JUROS e LISTA_ECONOMIA): nada da Carta Macro, nada de conta da casa.
 * - O número que o site já mostra em outro lugar vem do research/dados.js (window.PRISMA.mercado): DI jan/31, curva,
 *   Selic, IPCA e Focus. Assim a faixa do topo, a home e esta página nunca discordam.
 * - Todo cartão diz a fonte e a data do dado (`carimbo`). Dado mensal é carimbado com o mês; o Tesouro Transparente
 *   chega com dias de atraso, e a data dele vai escrita.
 * - Taxas em pontos percentuais (13,75 é 13,75% ao ano), diferente do fmt.pct do site, que recebe fração.
 *
 * Sem export: script comum, deixa tudo em PrismaMacro. As contas sem tela são testadas em tests/site-macro.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const cache = new Map();
  /** Arquivo que não existe chega na Vercel como a página do site com status 200: JSON que não lê vale como "não tem". */
  function baixar(nome) {
    if (!cache.has(nome)) {
      cache.set(nome, fetch(`/historico/macro/${nome}.json`).then((r) => (r.ok ? r.text() : null))
        .then((t) => { try { const j = JSON.parse(t); return j && typeof j === 'object' && j.geradoEm ? j : null; } catch (e) { return null; } })
        .catch(() => null).then((j) => { if (!j) cache.delete(nome); return j; }));
    }
    return cache.get(nome);
  }

  /* ------------------------------------------------------------ contas sem tela */
  /** Vencimento "2031-01" em anos a partir de `hoje` (meio do mês, que é o que o rótulo diz). */
  function anosAte(venc, hoje) {
    const m = /^(\d{4})-(\d{2})/.exec(String(venc || ''));
    if (!m) return null;
    return (Date.UTC(Number(m[1]), Number(m[2]) - 1, 1) - Date.parse(`${hoje}T00:00:00Z`)) / (365.25 * 86400000);
  }
  /** Valor da curva (vértices {anos, campo}) em `anos`, interpolado em linha; fora da curva, nulo. */
  function naCurva(vertices, anos, campo) {
    const v = (vertices || []).filter((x) => fin(x.anos) && fin(x[campo])).sort((a, b) => a.anos - b.anos);
    for (let k = 0; k < v.length; k++) {
      if (v[k].anos === anos) return v[k][campo];
      if (k && v[k - 1].anos < anos && v[k].anos > anos) {
        const f = (anos - v[k - 1].anos) / (v[k].anos - v[k - 1].anos);
        return v[k - 1][campo] + f * (v[k][campo] - v[k - 1][campo]);
      }
    }
    return null;
  }
  /** Diferença em pontos-base (1 bp = 0,01 ponto percentual), arredondada. */
  const bps = (a, b) => (fin(a) && fin(b) ? Math.round((a - b) * 100) : null);
  /** "DI1F31" -> "jan/31". */
  function rotuloDi(c) {
    const m = /^DI1([FGHJKMNQUVXZ])(\d{2})$/.exec(c || '');
    return m ? `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']['FGHJKMNQUVXZ'.indexOf(m[1])]}/${m[2]}` : c;
  }
  /** Tesouro: os títulos do dia agrupados pelo tipo, cada um com a taxa da semana anterior ao lado. */
  function tesouroPorTipo(t) {
    const antes = new Map((t?.titulosSemanaAntes || []).map((x) => [`${x.titulo}|${x.vencimento}`, x]));
    const grupos = new Map();
    for (const x of t?.titulos || []) {
      const g = x.titulo;
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push({ ...x, antes: antes.get(`${x.titulo}|${x.vencimento}`) || null });
    }
    const ORDEM = ['Tesouro Selic', 'Tesouro Prefixado', 'Tesouro Prefixado com Juros Semestrais', 'Tesouro IPCA+', 'Tesouro IPCA+ com Juros Semestrais', 'Tesouro Renda+ Aposentadoria Extra', 'Tesouro Educa+', 'Tesouro IGPM+ com Juros Semestrais'];
    const ordem = (g) => { const k = ORDEM.indexOf(g); return k < 0 ? 99 : k; };
    return [...grupos.entries()].sort((a, b) => ordem(a[0]) - ordem(b[0]) || a[0].localeCompare(b[0]))
      .map(([tipo, lista]) => ({ tipo, titulos: lista.sort((a, b) => a.vencimento.localeCompare(b.vencimento)) }));
  }
  /** A série de taxa de um título no arquivo ({datas, titulos:[{titulo, venc, i, v}]}). */
  function serieDoTitulo(hist, titulo, venc) {
    const t = (hist?.titulos || []).find((x) => x.titulo === titulo && x.venc === venc);
    if (!t || t.i < 0) return null;
    const d = []; const v = [];
    t.v.forEach((x, k) => { if (fin(x)) { d.push(hist.datas[t.i + k]); v.push(x); } });
    return d.length > 1 ? { d, v } : null;
  }

  /* ------------------------------------------------------------ peças de tela */
  function pecas(dd) {
    const { esc, num, dataBr } = dd;
    const taxa = (v, c = 2) => (fin(v) ? `${num(v, c)}%` : '—');
    const mesBr = (iso) => { const m = /^(\d{4})-(\d{2})/.exec(String(iso || '')); return m ? `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m[2]) - 1]}/${m[1].slice(2)}` : ''; };
    /** "Fonte: BCB · SGS 432. Dado de 24/11/2026." `mensal`: o mês, não o dia. */
    const carimbo = (fonte, data, { mensal = false, extra = '' } = {}) => `<p class="mq-fonte">${fonte ? `Fonte: ${esc(fonte)}.` : ''}${data ? ` Dado de ${mensal ? mesBr(data) : dataBr(data)}.` : ''}${extra ? ` ${extra}` : ''}</p>`;
    const dBps = (v) => (fin(v) ? `<span class="${v > 0 ? 'baixa' : v < 0 ? 'alta' : 'neutra'}">${v > 0 ? '+' : ''}${v} bps</span>` : '<span class="mudo">—</span>');
    const dPp = (v, c = 2) => (fin(v) ? `<span>${v > 0 ? '+' : ''}${num(v, c)} pp</span>` : '');
    /** Ladrilho: rótulo, número, linha de baixo e a fonte com a data, que vai na dica e no texto miúdo. */
    const ladrilho = (rot, valor, sub, o) => `<div class="mq-lad"><span class="mq-lad-rot">${rot}</span><b class="mq-lad-val">${valor}</b>${sub ? `<span class="mq-lad-sub">${sub}</span>` : ''}${o?.fonte ? `<span class="mq-lad-fonte" title="${esc(o.fonte)}">${esc(String(o.fonte).split(' · ')[0])}${o.data ? `, ${o.mensal ? mesBr(o.data) : dataBr(o.data)}` : ''}</span>` : ''}</div>`;
    return { taxa, mesBr, carimbo, dBps, dPp, ladrilho };
  }

  /*
   * Gráfico x-y das curvas (o G.linha do site tem eixo de datas): séries [{nome, cor, pontos:[[x, y]], tracejada}],
   * fmtX e fmtY. Redesenha quando o contêiner muda de largura; a dica mostra o valor de cada série no x mais perto.
   */
  function curvaXY(el, { series, fmtX, fmtY, altura = 280, fmtDica }) {
    const desenhar = () => {
      const W = Math.max(280, el.clientWidth); const H = altura;
      const m = { t: 14, r: 52, b: 28, l: 10 };
      const iw = W - m.l - m.r; const ih = H - m.t - m.b;
      const pts = series.flatMap((s) => s.pontos.filter((p) => fin(p[0]) && fin(p[1])));
      if (!pts.length) { el.innerHTML = '<p class="mudo">Sem dados.</p>'; return; }
      let x0 = Math.min(...pts.map((p) => p[0])); let x1 = Math.max(...pts.map((p) => p[0]));
      let y0 = Math.min(...pts.map((p) => p[1])); let y1 = Math.max(...pts.map((p) => p[1]));
      if (x1 === x0) x1 = x0 + 1;
      const folga = (y1 - y0) * 0.1 || 0.5; y0 -= folga; y1 += folga;
      const X = (v) => m.l + ((v - x0) / (x1 - x0)) * iw; const Y = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
      const cs = getComputedStyle(el);
      const grade = cs.getPropertyValue('--grade').trim(); const eixo = cs.getPropertyValue('--eixo').trim();
      const G = raiz.Graficos;
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
      for (const v of G.ticks(y0, y1, 4).filter((v) => v >= y0 && v <= y1)) {
        s += `<line x1="${m.l}" x2="${m.l + iw}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${grade}"/><text x="${W - m.r + 8}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="${eixo}" font-family="Inter, sans-serif">${fmtY(v)}</text>`;
      }
      const tx = G.ticks(x0, x1, W < 480 ? 4 : 7).filter((v) => v >= x0 && v <= x1);
      tx.forEach((v, k) => { s += `<text x="${X(v).toFixed(1)}" y="${H - 8}" font-size="11" fill="${eixo}" text-anchor="${k === 0 && X(v) < m.l + 20 ? 'start' : 'middle'}" font-family="Inter, sans-serif">${fmtX(v)}</text>`; });
      for (const ser of series) {
        const p = ser.pontos.filter((q) => fin(q[0]) && fin(q[1]));
        if (!p.length) continue;
        s += `<path d="${p.map((q, k) => `${k ? 'L' : 'M'}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join('')}" fill="none" stroke="${ser.cor}" stroke-width="${ser.largura || 2}"${ser.tracejada ? ' stroke-dasharray="5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
        if (ser.pontosVisiveis !== false && p.length <= 24) for (const q of p) s += `<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="2.6" fill="${ser.cor}"/>`;
      }
      s += `<line class="mq-xy-guia" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" stroke="${eixo}" stroke-dasharray="3 3" opacity="0"/>`;
      s += `<rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="mq-xy-cap"/></svg><div class="mq-xy-dica" hidden></div>`;
      el.innerHTML = s;
      el.style.position = 'relative';
      const cap = el.querySelector('.mq-xy-cap'); const guia = el.querySelector('.mq-xy-guia'); const dica = el.querySelector('.mq-xy-dica');
      const mostrar = (ev) => {
        const r = el.querySelector('svg').getBoundingClientRect();
        const xv = x0 + ((ev.clientX - r.left - m.l) / iw) * (x1 - x0);
        let melhor = null;
        for (const ser of series) for (const q of ser.pontos) if (fin(q[1]) && (!melhor || Math.abs(q[0] - xv) < Math.abs(melhor - xv))) melhor = q[0];
        if (!fin(melhor)) return;
        guia.setAttribute('x1', X(melhor)); guia.setAttribute('x2', X(melhor)); guia.setAttribute('opacity', '0.7');
        const linhas = series.map((ser) => { const q = ser.pontos.find((p) => p[0] === melhor); return q && fin(q[1]) ? `<span><i style="background:${ser.cor}"></i>${ser.nome} <b>${(fmtDica || fmtY)(q[1])}</b></span>` : ''; }).filter(Boolean);
        dica.innerHTML = `<b>${fmtX(melhor, true)}</b>${linhas.join('')}`;
        dica.hidden = false;
        const esq = X(melhor) + 12; dica.style.left = `${Math.min(esq, W - dica.offsetWidth - 4)}px`; dica.style.top = `${m.t}px`;
      };
      cap.addEventListener('pointermove', mostrar); cap.addEventListener('pointerdown', mostrar);
      cap.addEventListener('pointerleave', () => { dica.hidden = true; guia.setAttribute('opacity', '0'); });
    };
    desenhar();
    let largura = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== largura) { largura = el.clientWidth; desenhar(); } });
    ro.observe(el);
    const tema = () => desenhar();
    window.addEventListener('prisma:tema', tema);
    return () => { ro.disconnect(); window.removeEventListener('prisma:tema', tema); };
  }

  /* ------------------------------------------------------------ Juros */
  function paginaJuros(dd) {
    const { G, $, $$, esc, num, dataBr, css, aoSair } = dd;
    const P = raiz.PRISMA || {}; const M = P.mercado || {};
    const pc = pecas(dd);
    const { taxa, carimbo, dBps, ladrilho } = pc;
    const fmtAnos = (v, longo) => (longo ? `${num(v, 1)} ${v === 1 ? 'ano' : 'anos'}` : `${num(v, v < 2 ? 1 : 0)}a`);
    const html = () => `<div class="wrap mq">
      <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Juros</h1><p class="pag-sub">A curva do DI futuro, as taxas de juros de longo prazo, o Tesouro Direto e os Treasuries, com a fonte e a data de cada número.</p></div></div>
      <div class="mq-lads" id="jr-lads"></div>
      <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">Curva do DI futuro</h3><p class="card-sub">Taxa de cada vencimento, % ao ano, contra uma semana e um mês antes</p></div></div>
        <div class="card-corpo mq-di"><div><div id="jr-di-g"></div><div id="jr-di-l"></div></div><div id="jr-di-t"></div></div><div class="card-corpo" style="padding-top:0" id="jr-di-f"></div></section>
      <div class="mq-grade2">
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Estrutura a termo</h3><p class="card-sub">Curva zero da ANBIMA, % ao ano</p></div>
          <div class="seg" id="jr-ettj-seg" role="group" aria-label="Curva"><button type="button" data-c="pre" class="on">Prefixada</button><button type="button" data-c="ipca">IPCA+</button><button type="button" data-c="implicita">Implícita</button></div></div>
          <div class="card-corpo"><div id="jr-ettj-g"></div><div id="jr-ettj-f"></div></div></section>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Treasuries</h3><p class="card-sub">Curva dos títulos do governo americano, % ao ano</p></div></div>
          <div class="card-corpo"><div id="jr-ust-g"></div><div id="jr-ust-f"></div></div></section>
      </div>
      <section class="card mq-sec" id="jr-td"><div class="card-cab"><div><h3 class="card-titulo">Tesouro Direto</h3><p class="card-sub">Taxa de compra dos títulos à venda, contra uma semana antes. Toque num título para ver a taxa dele no tempo.</p></div></div>
        <div class="card-corpo"><div id="jr-td-g" class="mq-td-g" hidden></div><div id="jr-td-t"><p class="mudo">Carregando…</p></div><div id="jr-td-f"></div></div></section>
      <div class="mq-grade2">
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Treasuries no tempo</h3><p class="card-sub" id="jr-ust2-sub">2 e 10 anos, % ao ano</p></div>
          <div class="seg" id="jr-ust-seg" role="group" aria-label="Série"><button type="button" data-s="taxas" class="on">2 e 10</button><button type="button" data-s="spread">10 menos 2</button><button type="button" data-s="real">Juro real</button></div></div>
          <div class="card-corpo"><div id="jr-ust2-g"></div><div id="jr-ust2-f"></div></div></section>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Crédito lá fora</h3><p class="card-sub">Prêmio sobre os Treasuries, em pontos percentuais (OAS)</p></div></div>
          <div class="card-corpo"><div id="jr-cred-g"></div><div id="jr-cred-f"></div></div></section>
      </div>
    </div>`;

    async function montar() {
      let vivo = true; const paradas = [];
      aoSair(() => { vivo = false; paradas.forEach((f) => { try { f(); } catch (e) { /* nada */ } }); });
      const J = await baixar('juros');
      if (!vivo || !$('#jr-lads')) return;
      const curva = M.curva || J?.juros?.curvaAtual || null;
      const curvaAntes = J?.juros?.curvaMesAntes || null;
      const intl = J?.internacional || {};
      const selic = J?.juros?.selic;
      const ust = intl.treasuries?.curva || null;
      const fonteCurva = J?.juros?.fonteCurva || 'ANBIMA · Estrutura a Termo (ETTJ)';
      // Ladrilhos do alto.
      const pre5 = naCurva(curva?.vertices, 5, 'pre'); const ipca10 = naCurva(curva?.vertices, 10, 'ipca'); const imp5 = naCurva(curva?.vertices, 5, 'implicita');
      $('#jr-lads').innerHTML = [
        ladrilho('Selic', taxa(M.selic ?? selic?.valor), selic?.desde ? `meta desde ${dataBr(selic.desde)}` : '', { fonte: selic?.fonte || 'BCB · SGS 432', data: selic?.data }),
        ladrilho('DI jan/31', taxa(M.di31, 2), fin(M.di31D) ? dBps(Math.round(M.di31D * 100)) + ' no dia' : '', { fonte: 'B3 · DI1F31', data: M.data || J?.di?.hoje?.data }),
        // O "Juro 5 anos" da faixa do topo é o prefixado do Tesouro interpolado em 5 anos (research/dados.js); a curva zero
        // da ANBIMA no mesmo prazo é outra medida e leva outro nome, para os dois não parecerem o mesmo número divergindo.
        (() => { const d = M.diario; const k = d?.pre5 ? d.pre5.map((x, i) => (fin(x) ? i : -1)).filter((i) => i >= 0).at(-1) : -1; return k >= 0 ? ladrilho('Juro 5 anos', taxa(d.pre5[k]), 'prefixado do Tesouro', { fonte: 'Tesouro Nacional · prefixado interpolado em 5 anos', data: d.d[k] }) : ''; })(),
        ladrilho('Curva pré 5 anos', taxa(pre5), 'curva zero da ANBIMA', { fonte: fonteCurva, data: curva?.data }),
        ladrilho('IPCA+ 10 anos', taxa(ipca10), 'juro real', { fonte: fonteCurva, data: curva?.data }),
        ladrilho('Inflação implícita 5 anos', taxa(imp5), 'pré contra IPCA+', { fonte: fonteCurva, data: curva?.data }),
        intl.fedFunds ? ladrilho('Fed Funds', taxa(intl.fedFunds.efetiva), `alvo de ${num(intl.fedFunds.alvoDe, 2)}% a ${num(intl.fedFunds.alvoAte, 2)}%`, { fonte: intl.fedFunds.fonte, data: intl.fedFunds.data }) : '',
        ust ? ladrilho('Treasury 10 anos', taxa(ust['10 Yr']), fin(ust['2 Yr']) ? `2 anos: ${taxa(ust['2 Yr'])}` : '', { fonte: 'U.S. Treasury', data: ust.data }) : '',
        intl.spread10x2 ? ladrilho('Spread 10 menos 2', `${num(intl.spread10x2.valor, 2)} pp`, intl.spread10x2.valor < 0 ? 'curva invertida' : 'curva positiva', { fonte: intl.spread10x2.fonte, data: intl.spread10x2.data }) : '',
      ].join('');
      if (!J) {
        for (const id of ['#jr-di-g', '#jr-ettj-g', '#jr-td-t', '#jr-ust-g', '#jr-ust2-g', '#jr-cred-g']) $(id).innerHTML = '<p class="mudo">Os dados de juros ainda não saíram. Eles são refeitos toda noite.</p>';
        return;
      }
      // Curva do DI.
      const di = J.di;
      const hojeDi = di?.hoje?.data || M.data;
      const contratosHoje = M.di && Object.keys(M.di).length ? { data: M.data, contratos: M.di } : di?.hoje;
      if (di && contratosHoje) {
        const pontos = (c) => (di.contratos || []).map(({ c: k, venc }) => [anosAte(venc, hojeDi), c?.contratos?.[k] ?? null]);
        const series = [{ nome: `Hoje (${dataBr(contratosHoje.data)})`, cor: css('--cobalto'), pontos: pontos(contratosHoje), largura: 2.4 }];
        if (di.semana) series.push({ nome: `Uma semana antes (${dataBr(di.semana.data)})`, cor: css('--tinta-3'), pontos: pontos(di.semana), tracejada: true, largura: 1.6 });
        if (di.mes) series.push({ nome: `Um mês antes (${dataBr(di.mes.data)})`, cor: css('--tinta-4'), pontos: pontos(di.mes), tracejada: true, largura: 1.4 });
        const rotX = (v, longo) => { const c = (di.contratos || []).find((x) => Math.abs(anosAte(x.venc, hojeDi) - v) < 0.05); return longo && c ? rotuloDi(c.c) : fmtAnos(v); };
        paradas.push(curvaXY($('#jr-di-g'), { series, fmtX: rotX, fmtY: (v) => `${num(v, 1)}%`, fmtDica: (v) => `${num(v, 2)}%` }));
        $('#jr-di-l').innerHTML = `<div class="mq-leg">${series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>`;
        const comMes = !!di.mes;
        $('#jr-di-t').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab"><thead><tr><th>Vencimento</th><th class="num">Taxa</th><th class="num">Em 1 semana</th>${comMes ? '<th class="num">Em 1 mês</th>' : ''}</tr></thead><tbody>
          ${(di.contratos || []).map(({ c }) => { const v = contratosHoje.contratos[c]; return `<tr><td><b>${rotuloDi(c)}</b> <span class="mudo">${c}</span></td><td class="num">${taxa(v, 3)}</td><td class="num">${dBps(bps(v, di.semana?.contratos?.[c]))}</td>${comMes ? `<td class="num">${dBps(bps(v, di.mes?.contratos?.[c]))}</td>` : ''}</tr>`; }).join('')}
          </tbody></table></div>`;
        $('#jr-di-f').innerHTML = carimbo(di.fonte, contratosHoje.data, { extra: `O arquivo começa em 04/11/2026${comMes ? '' : ', e a comparação de um mês aparece quando ele completar um mês'}.` });
      } else $('#jr-di-g').innerHTML = '<p class="mudo">Sem o DI futuro guardado.</p>';
      // ETTJ.
      let campo = 'pre';
      let pararEttj = null;
      const desenharEttj = () => {
        pararEttj?.();
        const nome = { pre: 'Prefixada', ipca: 'IPCA+', implicita: 'Inflação implícita' }[campo];
        const series = [{ nome: `${nome} em ${dataBr(curva?.data)}`, cor: css('--cobalto'), pontos: (curva?.vertices || []).map((v) => [v.anos, v[campo]]), largura: 2.4, pontosVisiveis: false }];
        if (curvaAntes) series.push({ nome: `Em ${dataBr(curvaAntes.data)}`, cor: css('--tinta-4'), pontos: curvaAntes.vertices.map((v) => [v.anos, v[campo]]), tracejada: true, largura: 1.6, pontosVisiveis: false });
        pararEttj = curvaXY($('#jr-ettj-g'), { series, fmtX: (v, longo) => fmtAnos(v, longo), fmtY: (v) => `${num(v, 1)}%`, fmtDica: (v) => `${num(v, 2)}%` });
        $('#jr-ettj-f').innerHTML = `<div class="mq-leg">${series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>${carimbo(fonteCurva, curva?.data, { extra: campo === 'implicita' ? 'Inflação implícita: a que iguala o prefixado ao IPCA+ do mesmo prazo, pela própria ANBIMA.' : '' })}`;
      };
      if (curva) {
        desenharEttj();
        paradas.push(() => pararEttj?.());
        $('#jr-ettj-seg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b) return; campo = b.dataset.c; $$('#jr-ettj-seg button').forEach((x) => x.classList.toggle('on', x === b)); desenharEttj(); });
      } else $('#jr-ettj-g').innerHTML = '<p class="mudo">Sem a curva da ANBIMA.</p>';
      // Tesouro Direto.
      const td = J.tesouro;
      if (td?.titulos?.length) {
        const grupos = tesouroPorTipo(td);
        $('#jr-td-t').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab mq-td"><thead><tr><th>Título</th><th class="num">Vencimento</th><th class="num">Taxa</th><th class="num">Na semana</th><th class="num">Preço</th></tr></thead><tbody>
          ${grupos.map((g) => `<tr class="mq-td-grupo"><td colspan="5">${esc(g.tipo)}</td></tr>${g.titulos.map((x) => {
          const pos = /Selic/.test(x.titulo) ? 'Selic + ' : /IPCA|IGPM|Renda|Educa/.test(x.titulo) ? 'IPCA + ' : '';
          return `<tr class="link" data-t="${esc(x.titulo)}" data-v="${esc(x.vencimento)}"><td>${esc(x.titulo.replace(/^Tesouro /, ''))}</td><td class="num">${dataBr(x.vencimento)}</td><td class="num"><b>${pos}${taxa(x.taxaCompra)}</b></td><td class="num">${dBps(bps(x.taxaCompra, x.antes?.taxaCompra))}</td><td class="num">R$ ${num(x.puCompra, 2)}</td></tr>`;
        }).join('')}`).join('')}</tbody></table></div>`;
        $('#jr-td-f').innerHTML = carimbo(td.fonte, td.data, { extra: `Taxa e preço de compra da manhã${td.semanaAntes ? `; a comparação é com ${dataBr(td.semanaAntes)}` : ''}. O Tesouro Transparente publica com alguns dias de atraso. Título que não está à venda não aparece.` });
        let pararTd = null;
        $('#jr-td-t').addEventListener('click', (ev) => {
          const tr = ev.target.closest('tr[data-t]'); if (!tr) return;
          $$('#jr-td-t tr.on').forEach((x) => x.classList.remove('on')); tr.classList.add('on');
          const s = serieDoTitulo(td.historico, tr.dataset.t, tr.dataset.v);
          const box = $('#jr-td-g'); box.hidden = false;
          pararTd?.();
          if (!s) { box.innerHTML = '<p class="mudo">Sem histórico de taxa para este título.</p>'; return; }
          box.innerHTML = `<p class="mq-td-tit"><b>${esc(tr.dataset.t)} ${tr.dataset.v.slice(0, 4)}</b> · taxa de compra desde ${dataBr(s.d[0])}</p><div class="grafico" id="jr-td-g2"></div>`;
          pararTd = G.linha($('#jr-td-g2'), { datas: s.d, series: [{ nome: 'Taxa', cor: css('--cobalto'), valores: s.v, area: false }], altura: 220, fmtY: (v) => `${num(v, 1)}%`, fmtDica: (v) => `${num(v, 2)}%` });
          box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
        paradas.push(() => pararTd?.());
      } else $('#jr-td-t').innerHTML = '<p class="mudo">Sem os títulos do Tesouro Direto.</p>';
      // Treasuries: curva.
      if (ust) {
        const PRAZOS = [['1 Mo', 1 / 12, '1m'], ['3 Mo', 0.25, '3m'], ['6 Mo', 0.5, '6m'], ['1 Yr', 1, '1a'], ['2 Yr', 2, '2a'], ['3 Yr', 3, '3a'], ['5 Yr', 5, '5a'], ['7 Yr', 7, '7a'], ['10 Yr', 10, '10a'], ['20 Yr', 20, '20a'], ['30 Yr', 30, '30a']];
        paradas.push(curvaXY($('#jr-ust-g'), { series: [{ nome: `Em ${dataBr(ust.data)}`, cor: css('--cobalto'), pontos: PRAZOS.map(([k, a]) => [a, ust[k]]), largura: 2.4 }], fmtX: (v, longo) => { const p = PRAZOS.find((x) => Math.abs(x[1] - v) < 0.01); return p ? p[2] : fmtAnos(v, longo); }, fmtY: (v) => `${num(v, 1)}%`, fmtDica: (v) => `${num(v, 2)}%`, altura: 240 }));
        $('#jr-ust-f').innerHTML = `<div class="mq-mini">${['2 Yr', '5 Yr', '10 Yr', '30 Yr'].map((k) => `<div>${k.replace(' Yr', ' anos')}<b>${taxa(ust[k])}</b></div>`).join('')}</div>${carimbo(intl.treasuries.fonte, ust.data)}`;
      } else $('#jr-ust-g').innerHTML = '<p class="mudo">Sem a curva dos Treasuries.</p>';
      // Treasuries no tempo.
      let serieUst = 'taxas'; let pararUst = null;
      const desenharUst = () => {
        pararUst?.();
        let datas = []; let series = []; let fonte = ''; let data = null; let sub = '';
        if (serieUst === 'taxas' && intl.treasuries?.serie?.length) {
          const s = intl.treasuries.serie; datas = s.map((x) => x.data);
          series = [{ nome: '2 anos', cor: css('--cobalto'), valores: s.map((x) => x.y2) }, { nome: '10 anos', cor: css('--e4'), valores: s.map((x) => x.y10) }];
          fonte = intl.treasuries.fonte; data = datas.at(-1); sub = '2 e 10 anos, % ao ano';
        } else {
          const o = serieUst === 'spread' ? intl.spread10x2 : intl.juroReal10;
          const s = o?.serie || []; datas = s.map((x) => x.data);
          series = [{ nome: serieUst === 'spread' ? '10 menos 2' : 'TIPS 10 anos', cor: css('--cobalto'), valores: s.map((x) => x.valor), area: true }];
          fonte = o?.fonte; data = o?.data; sub = serieUst === 'spread' ? '10 anos menos 2 anos, pontos percentuais' : 'Juro real dos títulos indexados à inflação (TIPS), % ao ano';
        }
        $('#jr-ust2-sub').textContent = sub;
        if (datas.length < 2) { $('#jr-ust2-g').innerHTML = '<p class="mudo">Sem a série.</p>'; $('#jr-ust2-f').innerHTML = ''; return; }
        pararUst = G.linha($('#jr-ust2-g'), { datas, series, altura: 240, fmtY: (v) => num(v, 2), fmtDica: (v) => `${num(v, 2)}${serieUst === 'spread' ? ' pp' : '%'}`, linhaRef: serieUst === 'spread' ? { valor: 0, rotulo: '0' } : null });
        const extra = serieUst === 'real' && intl.implicita10 ? `Inflação implícita de 10 anos: ${num(intl.implicita10.valor, 2)}% (${dataBr(intl.implicita10.data)}); de 5 anos: ${num(intl.implicita5?.valor, 2)}%.` : '';
        $('#jr-ust2-f').innerHTML = `${series.length > 1 ? `<div class="mq-leg">${series.map((s) => `<span><i style="background:${s.cor}"></i>${s.nome}</span>`).join('')}</div>` : ''}${carimbo(fonte, data, { extra })}`;
      };
      desenharUst(); paradas.push(() => pararUst?.());
      $('#jr-ust-seg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; serieUst = b.dataset.s; $$('#jr-ust-seg button').forEach((x) => x.classList.toggle('on', x === b)); desenharUst(); });
      // Crédito lá fora.
      const cred = [['highYield', 'High yield', '--cobalto'], ['grauInvestimento', 'Grau de investimento', '--e4'], ['creditoEmergente', 'Emergentes', '--e5']].filter(([k]) => intl[k]?.serie?.length);
      if (cred.length) {
        const base = intl[cred[0][0]].serie;
        const datas = base.map((x) => x.data);
        const series = cred.map(([k, nome, cor]) => { const mapa = new Map(intl[k].serie.map((x) => [x.data, x.valor])); return { nome, cor: css(cor) || css('--cobalto'), valores: datas.map((d) => (mapa.has(d) ? mapa.get(d) : null)) }; });
        paradas.push(G.linha($('#jr-cred-g'), { datas, series, altura: 240, fmtY: (v) => num(v, 1), fmtDica: (v) => `${num(v, 2)} pp` }));
        $('#jr-cred-f').innerHTML = `<div class="mq-leg">${series.map((s, i) => `<span><i style="background:${s.cor}"></i>${s.nome} <b>${num(intl[cred[i][0]].valor, 2)} pp</b></span>`).join('')}</div>${carimbo('FRED · ICE BofA (OAS)', intl[cred[0][0]].data)}`;
      } else $('#jr-cred-g').closest('section').remove();
    }
    return { titulo: () => 'Juros', html, montar };
  }

  /* ------------------------------------------------------------ Economia */
  function paginaEconomia(dd) {
    const { G, $, esc, num, dataBr, css, aoSair } = dd;
    const P = raiz.PRISMA || {}; const M = P.mercado || {};
    const pc = pecas(dd);
    const { taxa, mesBr, carimbo, ladrilho } = pc;
    const html = () => `<div class="wrap mq">
      <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Economia</h1><p class="pag-sub">Inflação, juros, atividade, contas públicas e externas do Brasil, as expectativas do Focus e os principais números dos Estados Unidos, todos de fonte oficial.</p></div><div class="mq-atalhos"><a class="btn" href="#/global">Economia global</a></div></div>
      <div id="ec-corpo"><p class="mudo">Carregando…</p></div>
    </div>`;
    const sec = (titulo, sub, corpo, id) => `<section class="card mq-sec"${id ? ` id="${id}"` : ''}><div class="card-cab"><div><h3 class="card-titulo">${titulo}</h3>${sub ? `<p class="card-sub">${sub}</p>` : ''}</div></div><div class="card-corpo">${corpo}</div></section>`;
    const o = (x, mensal = true) => (x ? { fonte: x.fonte, data: x.data || x.periodo, mensal } : null);
    async function montar() {
      let vivo = true; const paradas = [];
      aoSair(() => { vivo = false; paradas.forEach((f) => { try { f(); } catch (e) { /* nada */ } }); });
      const E = await baixar('economia');
      if (!vivo || !$('#ec-corpo')) return;
      if (!E) { $('#ec-corpo').innerHTML = '<div class="card" style="padding:28px"><p class="mudo" style="margin:0">Os dados de economia ainda não saíram. Eles são refeitos toda noite.</p></div>'; return; }
      const I = E.inflacao || {}; const A = E.atividade || {}; const F = E.fiscal || {}; const X = E.externo || {}; const U = E.internacional || {};
      const focus = M.focus || E.focus;
      const lad = (rot, x, fmt, sub, mensal = true) => (x && fin(x.valor) ? ladrilho(rot, fmt(x.valor), sub || '', o(x, mensal)) : '');
      const nuc = I.nucleos || {};
      const credito = A.credito || {};
      const ano = (x) => (x?.anoAntes && fin(x.anoAntes.valor) ? `um ano antes: ${num(x.anoAntes.valor, 1)}` : '');
      const focusTab = focus?.tabela?.length ? (() => {
        const indicadores = [...new Set(focus.tabela.map((x) => x.indicador))];
        const anos = [...new Set(focus.tabela.map((x) => x.ano))].sort();
        const UNIDADE = { 'Câmbio': (v) => `R$ ${num(v, 2)}` };
        const fmtF = (ind, v) => (fin(v) ? (UNIDADE[ind] || ((x) => `${num(x, 2)}%`))(v) : '—');
        const NOME = { 'PIB Total': 'PIB', 'Dívida líquida do setor público': 'Dívida líquida (% do PIB)', 'Dívida bruta do governo geral': 'Dívida bruta (% do PIB)', 'Resultado primário': 'Resultado primário (% do PIB)', 'Câmbio': 'Câmbio (R$ por US$)', 'Selic': 'Selic (fim do ano)', 'IPCA': 'IPCA' };
        return `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab mq-focus"><thead><tr><th>Mediana das projeções</th>${anos.map((a) => `<th class="num">${a}</th>`).join('')}</tr></thead><tbody>
          ${indicadores.map((ind) => `<tr><td>${esc(NOME[ind] || ind)}</td>${anos.map((a) => { const r = focus.tabela.find((x) => x.indicador === ind && x.ano === a); const d = r && fin(r.hoje) && fin(r.sem4) ? r.hoje - r.sem4 : null; return `<td class="num"><b>${fmtF(ind, r?.hoje)}</b>${fin(d) && Math.abs(d) >= 0.005 ? `<span class="mq-focus-d">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d), 2)} em 4 sem.</span>` : ''}</td>`; }).join('')}</tr>`).join('')}
          </tbody></table></div>${carimbo(focus.fonte || 'BCB · Sistema de Expectativas (Focus)', focus.datas?.hoje, { extra: `Contra quatro semanas antes (${dataBr(focus.datas?.sem4)}).` })}`;
      })() : '<p class="mudo">Sem o Focus.</p>';
      const grafico = (id) => `<div class="grafico mq-g" id="${id}"></div>`;
      $('#ec-corpo').innerHTML = [
        `<div class="mq-lads">${[
          ladrilho('Selic', taxa(M.selic ?? E.juros?.selic?.valor), 'meta do Copom', o(E.juros?.selic, false)),
          lad('IPCA 12 meses', I.ipca12, (v) => taxa(v), fin(I.ipcaMes?.valor) ? `no mês: ${num(I.ipcaMes.valor, 2)}%` : ''),
          I.ipca15 ? ladrilho('IPCA-15 12 meses', taxa(I.ipca15.doze), `no mês: ${num(I.ipca15.mes, 2)}%`, { fonte: I.ipca15.fonte, data: I.ipca15.periodo, mensal: true }) : '',
          A.pib ? ladrilho('PIB', `${num(A.pib.contraAnoAnterior, 1)}%`, `${esc(String(A.pib.periodo).replace(/^(\d{4})T(\d)$/, (_, a, t) => `${t}º tri de ${a}`))} contra um ano antes; ${num(A.pib.contraTrimestreAnterior, 1)}% contra o trimestre anterior`, { fonte: A.pib.fonte, data: null }) : '',
          A.desocupacao ? ladrilho('Desemprego', taxa(A.desocupacao.valor, 1), esc(A.desocupacao.periodo), { fonte: A.desocupacao.fonte }) : '',
          lad('Dívida bruta', F.dividaBruta, (v) => `${num(v, 1)}% do PIB`, ''),
          E.cambio?.ptax ? ladrilho('Dólar PTAX', `R$ ${num(E.cambio.ptax.valor, 4)}`, 'venda', o(E.cambio.ptax, false)) : '',
          lad('Reservas', X.reservas, (v) => `US$ ${num(v / 1000, 1)} bi`, '', false),
        ].join('')}</div>`,
        sec('Focus', 'O que o mercado projeta, pela pesquisa semanal do Banco Central', focusTab),
        sec('Inflação', 'IPCA e as medidas que tiram o ruído dele, em 12 meses', `<div class="mq-lads mq-lads-in">${[
          lad('IPCA', I.ipca12, (v) => taxa(v), fin(I.ipcaMes?.valor) ? `no mês: ${num(I.ipcaMes.valor, 2)}%` : ''),
          lad('Núcleo médias aparadas', nuc.ms, (v) => taxa(v), 'com suavização'),
          lad('Núcleo sem aparar', nuc.ma, (v) => taxa(v), 'médias aparadas'),
          lad('Núcleo exclusão', nuc.ex0, (v) => taxa(v), 'sem monitorados e alimentos'),
          lad('Núcleo dupla ponderação', nuc.dp, (v) => taxa(v), ''),
          lad('Serviços', I.servicos12, (v) => taxa(v), ''),
          lad('Preços livres', I.livres12, (v) => taxa(v), ''),
          lad('Monitorados', I.monitorados12, (v) => taxa(v), 'energia, combustível, tarifas'),
          lad('IGP-M', I.igpm12, (v) => taxa(v), 'FGV'),
          lad('IPCA esperado', I.expectativa12m, (v) => taxa(v), '12 meses à frente, Focus', false),
        ].join('')}</div>${I.difusao?.historico?.length ? `<h4 class="mq-h4">Difusão: % dos itens do IPCA que subiram no mês</h4>${grafico('ec-difusao')}${carimbo(I.difusao.fonte, I.difusao.data, { mensal: true })}` : ''}`),
        sec('Atividade e crédito', '', `<div class="mq-lads mq-lads-in">${[
          A.ibcbr ? ladrilho('IBC-Br', `${num(A.ibcbr.mes, 2)}%`, `no mês, com ajuste; ${num(A.ibcbr.doze, 2)}% contra um ano antes`, o(A.ibcbr)) : '',
          lad('Inadimplência PF', credito.inadimplenciaPF, (v) => taxa(v), ano(credito.inadimplenciaPF)),
          lad('Endividamento das famílias', credito.endividamento, (v) => `${num(v, 1)}% da renda`, ano(credito.endividamento)),
          lad('Comprometimento de renda', credito.comprometimento, (v) => `${num(v, 1)}%`, ano(credito.comprometimento)),
          lad('Crédito', credito.creditoPib, (v) => `${num(v, 1)}% do PIB`, ''),
          lad('Juro médio do crédito', credito.juroMedio, (v) => taxa(v, 1), ano(credito.juroMedio)),
          lad('Spread do crédito', credito.spread, (v) => `${num(v, 1)} pp`, ''),
        ].join('')}</div>${A.pib?.historico?.length ? `<h4 class="mq-h4">PIB: variação contra o mesmo trimestre do ano anterior</h4>${grafico('ec-pib')}${carimbo(A.pib.fonte, null)}` : ''}`),
        sec('Contas públicas', 'Em % do PIB, 12 meses', `<div class="mq-lads mq-lads-in">${[
          lad('Dívida bruta', F.dividaBruta, (v) => `${num(v, 1)}%`, 'governo geral'),
          lad('Dívida líquida', F.dividaLiquida, (v) => `${num(v, 1)}%`, ano(F.dividaLiquida)),
          lad('Resultado primário', F.primario12m, (v) => `${num(-v, 2)}%`, F.primario12m && -F.primario12m.valor < 0 ? 'déficit' : 'superávit'),
          lad('Resultado nominal', F.nominal12m, (v) => `${num(-v, 2)}%`, 'com os juros'),
          lad('Juros nominais', F.juros12m, (v) => `${num(v, 2)}%`, 'nominal menos primário'),
        ].join('')}</div>${F.primarioHistorico?.length ? `<h4 class="mq-h4">Resultado primário em 12 meses, % do PIB</h4>${grafico('ec-primario')}${carimbo('BCB · SGS 5793 (sinal trocado: positivo é superávit)', F.primarioHistorico.at(-1).data, { mensal: true })}` : ''}`),
        sec('Contas externas', '', `<div class="mq-lads mq-lads-in">${[
          lad('Transações correntes', X.transacoes12m, (v) => `${num(v, 2)}% do PIB`, ano(X.transacoes12m)),
          lad('Balança comercial', X.balanca12m, (v) => `US$ ${num(v / 1000, 1)} bi`, fin(X.balanca12m?.mes) ? `no mês: US$ ${num(X.balanca12m.mes / 1000, 1)} bi` : '12 meses'),
          lad('Reservas internacionais', X.reservas, (v) => `US$ ${num(v / 1000, 1)} bi`, '', false),
        ].join('')}</div>`),
        sec('Estados Unidos', 'Inflação, emprego, atividade e o Fed', `<div class="mq-lads mq-lads-in">${[
          lad('CPI 12 meses', U.cpi12, (v) => taxa(v * 100), fin(U.cpiNucleo12?.valor) ? `núcleo: ${num(U.cpiNucleo12.valor * 100, 2)}%` : ''),
          lad('PCE 12 meses', U.pce12, (v) => taxa(v * 100), fin(U.pceNucleo12?.valor) ? `núcleo: ${num(U.pceNucleo12.valor * 100, 2)}%` : ''),
          lad('Payroll', U.payroll, (v) => `${v > 0 ? '+' : ''}${num(v, 0)} mil`, 'vagas criadas no mês'),
          lad('Desemprego', U.desemprego, (v) => taxa(v, 1), ''),
          U.pib ? ladrilho('PIB', `${num(U.pib.valor, 1)}%`, 'trimestre anualizado', { fonte: U.pib.fonte, data: U.pib.data, mensal: true }) : '',
          lad('Pedidos de seguro-desemprego', U.pedidosSeguro, (v) => `${num(v / 1000, 0)} mil`, fin(U.pedidosSeguro?.media4) ? `média de 4 semanas: ${num(U.pedidosSeguro.media4 / 1000, 0)} mil` : '', false),
          lad('Vagas abertas (JOLTS)', U.vagas, (v) => `${num(v / 1000, 2)} mi`, ''),
          lad('Confiança (Michigan)', U.michigan, (v) => num(v, 1), ''),
          U.fedFunds ? ladrilho('Fed Funds', taxa(U.fedFunds.efetiva), `alvo de ${num(U.fedFunds.alvoDe, 2)}% a ${num(U.fedFunds.alvoAte, 2)}%`, o(U.fedFunds, false)) : '',
          lad('Balanço do Fed', U.balancoFed, (v) => `US$ ${num(v / 1e6, 2)} tri`, '', false),
          lad('BCE, taxa de depósito', U.bce, (v) => taxa(v), '', false),
        ].join('')}</div>${U.payroll?.historico?.length ? `<h4 class="mq-h4">Payroll: vagas criadas por mês, em milhares</h4>${grafico('ec-payroll')}${carimbo(U.payroll.fonte, U.payroll.data, { mensal: true })}` : ''}`),
        `<p class="mq-fonte">Como ler: dado mensal leva o mês de referência, não o dia da divulgação. Números arredondados como o órgão publica. Mais juros e curvas em <a href="#/juros">Juros</a>.</p>`,
      ].join('');
      const barras = (id, pts, fmt, dest) => { const el = $(`#${id}`); if (el && pts.length) paradas.push(G.barras(el, { categorias: pts.map((p) => p[0]), valores: pts.map((p) => p[1]), cor: css('--cobalto'), fmt, altura: 190, destaque: dest })); };
      barras('ec-difusao', (I.difusao?.historico || []).map((x) => [mesBr(x.data), x.valor]), (v) => num(v, 0));
      barras('ec-pib', [...(A.pib?.historico || []), { periodo: A.pib?.periodo, contraAnoAnterior: A.pib?.contraAnoAnterior }].filter((x, k, arr) => x.periodo && arr.findIndex((y) => y.periodo === x.periodo) === k).map((x) => [x.periodo.replace(/^(\d{4})T(\d)$/, (_, a, t) => `${t}T${a.slice(2)}`), x.contraAnoAnterior]), (v) => `${num(v, 1)}%`);
      barras('ec-primario', (F.primarioHistorico || []).map((x) => [mesBr(x.data), -x.valor]), (v) => num(v, 2));
      barras('ec-payroll', (U.payroll?.historico || []).map((x) => [mesBr(x.data), x.valor]), (v) => num(v, 0));
    }
    return { titulo: () => 'Economia', html, montar };
  }

  raiz.PrismaMacro = { baixar, anosAte, naCurva, bps, rotuloDi, tesouroPorTipo, serieDoTitulo, curvaXY, paginaJuros, paginaEconomia };
})(typeof window !== 'undefined' ? window : globalThis);
