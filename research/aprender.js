/* Aprender no site público (#/aprender e #/aprender/<tópico>), desde 24/11/2026. Pedido do dono: levar ao site o Aprender
 * do Prisma interno (40 tópicos em 10 módulos: demonstrativos, margens, rentabilidade, endividamento, valuation,
 * proventos, crescimento, scores, risco, bancos).
 *
 * - O TEXTO é o mesmo arquivo do Prisma interno, app/js/ativo/aprender-conteudo.js, carregado por import() quando alguém
 *   abre a página: uma fonte só, e corrigir lá corrige aqui. Ele só depende de app/js/fmt.js.
 * - A CONTA DE EXEMPLO usa a DFP do último exercício da empresa escolhida (historico/balancos/<PREFIXO>.json, o mesmo
 *   arquivo da aba Resultados) e a última linha mostra o número do site, de 12 meses (window.PRISMA, `ind`). O
 *   contexto() do conteúdo espera a resposta do /api/ativo do Prisma interno (que pede login); aqui ela é montada com
 *   o que o site já tem (`respostaDoSite`), com os nomes dos indicadores traduzidos (`IND_DO_SITE`). Indicador que o
 *   site não publica aparece como traço, como no Prisma quando falta.
 * - Faixas de leitura são referência geral e o texto diz isso; nada aqui é recomendação.
 *
 * Sem export: script comum, deixa tudo em PrismaAprender. Testes em tests/site-aprender.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  let conteudo = null;
  /** O módulo de texto do Prisma interno, uma vez. */
  function carregar() {
    if (!conteudo) conteudo = import('/app/js/ativo/aprender-conteudo.js').catch((e) => { conteudo = null; throw e; });
    return conteudo;
  }
  // Nome do indicador no pacote do site -> nome no Prisma interno (linha.indicadores).
  const IND_DO_SITE = { mLiq: 'margemLiquida', mEbitda: 'margemEbitda', mBruta: 'margemBruta', dle: 'divLiqEbitda', cagrL5: 'cagrLucro5', cagrR5: 'cagrReceita5', liqCorrente: 'liquidezCorrente' };
  /** A resposta que o contexto() do conteúdo espera, com o que o site tem da empresa e o arquivo de balanços. */
  function respostaDoSite(e, balancos) {
    const ind = {};
    for (const [k, v] of Object.entries(e?.ind || {})) ind[IND_DO_SITE[k] || k] = v;
    if (fin(e?.vm) && fin(ind.dividaLiquida)) ind.ev = e.vm + ind.dividaLiquida;
    if (fin(e?.sc?.piotroski)) ind.piotroski = e.sc.piotroski;
    if (fin(e?.sc?.altman)) ind.altman = e.sc.altman;
    if (fin(e?.risco?.vol1a)) ind.vol1a = e.risco.vol1a;
    if (fin(e?.risco?.beta1a)) ind.beta1a = e.risco.beta1a;
    if (fin(ind.pl) && ind.pl > 0) ind.ey = 1 / ind.pl;
    return {
      ficha: { historico: { anual: (balancos?.anual || []).filter((x) => x && x.tipo !== 'ITR') } },
      linha: { ticker: e?.t, nome: e?.n, preco: e?.preco, acoes: e?.acoes, valorDeMercado: e?.vm, indicadores: ind, baseIndicadores: e?.base ? { fim: e.base.fim } : null, financeira: !!e?.fin, segmento: e?.sg },
      ativo: { principal: e?.t, nome: e?.n }, setor: {},
    };
  }
  /** Valor do indicador para o "hoje" do tópico (origem indicadores, scores ou risco: aqui todos ficam em `indicadores`). */
  const valorHoje = (t, d) => (t?.chave ? d?.ind?.[t.chave] : null);

  function pagina(dd) {
    const { $, $$, esc, num, aoSair, EMP, linkAcao } = dd;
    const estado = { ticker: 'WEGE3' };
    try { const g = localStorage.getItem('prisma.site.aprender.exemplo'); if (g && EMP[g]) estado.ticker = g; } catch { /* ok */ }
    const balancos = new Map();
    const baixarBalancos = (t) => {
      const p = String(t).replace(/\d+$/, '');
      if (!balancos.has(p)) balancos.set(p, fetch(`/historico/balancos/${encodeURIComponent(p)}.json`).then((r) => (r.ok ? r.text() : null)).then((x) => { try { const j = JSON.parse(x); return Array.isArray(j?.anual) ? j : null; } catch (e) { return null; } }).catch(() => null));
      return balancos.get(p);
    };
    const fmtValor = (v, formato) => {
      if (!fin(v)) return '—';
      if (formato === '%') return `${num(v * 100, 1)}%`;
      if (formato === 'x') return `${num(v, 2)}x`;
      if (formato === 'int') return num(v, 0);
      if (formato === 'rs') { const a = Math.abs(v); return a >= 1e9 ? `R$ ${num(v / 1e9, 1)} bi` : a >= 1e6 ? `R$ ${num(v / 1e6, 1)} mi` : `R$ ${num(v, 2)}`; }
      return num(v, 2);
    };
    const formulaHtml = (f) => {
      if (!f) return '';
      if (typeof f === 'string') return `<div class="ap-formula">${esc(f)}</div>`;
      return `<div class="ap-formula"><span class="ap-f-tit">${esc(f.titulo || '')}</span><span class="ap-f-termos">${(f.termos || []).map((x) => (/^[−+÷×=-]$/.test(x) ? `<i>${esc(x)}</i>` : `<b>${esc(x)}</b>`)).join(' ')}</span></div>`;
    };
    const reguaHtml = (r, v, formato) => {
      if (!r?.zonas?.length) return '';
      const larg = r.max - r.min;
      let ant = r.min;
      const zonas = r.zonas.map((z) => { const w = ((Math.min(z.ate, r.max) - ant) / larg) * 100; ant = z.ate; return `<span class="ap-z ap-z-${z.tom}" style="width:${w}%" title="${esc(z.rotulo)}"><em>${esc(z.rotulo)}</em></span>`; }).join('');
      const pos = fin(v) ? Math.max(0, Math.min(100, ((v - r.min) / larg) * 100)) : null;
      return `<div class="ap-regua"><div class="ap-z-trilho">${zonas}${pos !== null ? `<span class="ap-z-marca" style="left:${pos}%"><b>${esc(fmtValor(v, formato))}</b></span>` : ''}</div><p class="mq-fonte">Faixas de leitura como referência geral: o setor muda tudo. Não são recomendação.</p></div>`;
    };
    const secao = (titulo, corpo) => (corpo ? `<section class="ap-sec"><h3>${esc(titulo)}</h3>${corpo}</section>` : '');
    const paragrafos = (l) => (l?.length ? (Array.isArray(l) ? l : [l]).map((p) => `<p>${esc(p)}</p>`).join('') : '');

    const htmlIndice = () => `<div class="wrap mq ap">
      <div class="pag-cab"><div><p class="sobre">Estudo</p><h1 class="pag-titulo">Aprender</h1><p class="pag-sub">O que é cada indicador, como se calcula, como se lê e onde engana, com a conta feita na frente de você com os números de uma empresa de verdade.</p></div>
        <div class="mq-atalhos"><a class="btn" href="#/encontrar">Encontrar ações</a></div></div>
      <div id="ap-corpo"><p class="mudo">Carregando…</p></div></div>`;
    async function montarIndice() {
      let vivo = true; aoSair(() => { vivo = false; });
      let C; try { C = await carregar(); } catch { if ($('#ap-corpo')) $('#ap-corpo').innerHTML = '<p class="mudo">Não deu para carregar o conteúdo agora.</p>'; return; }
      if (!vivo || !$('#ap-corpo')) return;
      $('#ap-corpo').innerHTML = `<div class="ap-mods">${C.MODULOS.map((m, i) => `<section class="card ap-mod"><div class="card-cab"><div><span class="ap-num">${String(i + 1).padStart(2, '0')}</span><h3 class="card-titulo">${esc(m.titulo)}</h3><p class="card-sub">${esc(m.resumo)}</p></div></div>
        <div class="card-corpo"><ul class="ap-lista">${C.TOPICOS_DO_MODULO(m.id).map((t) => `<li><a href="#/aprender/${encodeURIComponent(t.id)}"><b>${esc(t.nome)}</b><span>${esc(t.resumo || '')}</span></a></li>`).join('')}</ul></div></section>`).join('')}</div>
        <p class="mq-fonte">${C.TOPICOS.length} tópicos em ${C.MODULOS.length} módulos. As contas de exemplo usam as demonstrações entregues à CVM e os preços da B3.</p>`;
    }

    const htmlTopico = () => `<div class="wrap mq ap"><nav class="migalhas"><a href="#/aprender">Aprender</a><span class="barra">/</span><span id="ap-mig"></span></nav><div id="ap-corpo"><p class="mudo">Carregando…</p></div></div>`;
    async function montarTopico(id) {
      let vivo = true; aoSair(() => { vivo = false; });
      let C; try { C = await carregar(); } catch { if ($('#ap-corpo')) $('#ap-corpo').innerHTML = '<p class="mudo">Não deu para carregar o conteúdo agora.</p>'; return; }
      if (!vivo || !$('#ap-corpo')) return;
      const t = C.TOPICO[id];
      if (!t) { $('#ap-corpo').innerHTML = '<div class="card" style="padding:28px"><p>Tópico não encontrado.</p><a class="btn" href="#/aprender">Ver os tópicos</a></div>'; return; }
      document.title = `${t.nome} · Aprender · Prisma by The Link Research`;
      $('#ap-mig').textContent = t.nome;
      const mod = C.MODULOS.find((m) => m.id === t.modulo);
      const irmaos = C.TOPICOS_DO_MODULO(t.modulo);
      const k = irmaos.findIndex((x) => x.id === t.id);
      const desenhar = async () => {
        const e = EMP[estado.ticker];
        const bal = e ? await baixarBalancos(e.t) : null;
        if (!vivo || !$('#ap-corpo')) return;
        const d = e ? C.contexto(respostaDoSite(e, bal)) : null;
        let pratica = '';
        if (t.financeira && d?.financeira) pratica = `<p class="ap-aviso">${esc(t.financeira)}</p>`;
        else if (t.exemplo && d?.a) { try { pratica = `<table class="ap-passos"><tbody>${t.exemplo(d).filter(Boolean).map((p) => `<tr class="${p.destaque ? 'destaque' : ''}${p.oficial ? ' oficial' : ''}"><td>${esc(p.rot)}${p.nota ? `<small>${esc(p.nota)}</small>` : ''}</td><td>${esc(String(p.val ?? '—').replace(/^–$/, '—'))}</td></tr>`).join('')}</tbody></table>`; } catch { pratica = ''; } }
        else if (t.exemplo) pratica = '<p class="mudo">Sem demonstrações desta empresa na base. Escolha outro exemplo.</p>';
        else if (t.tipo && e) pratica = `<p>Veja as demonstrações de ${esc(e.n)} completas, desde 2010, na <a href="${linkAcao(e.t)}">página da empresa</a>, aba Resultados.</p>`;
        const hoje = valorHoje(t, d);
        const chips = C.EXEMPLOS.filter((x) => EMP[x.ticker]).map((x) => `<button type="button" class="chip-f${x.ticker === estado.ticker ? ' on' : ''}" data-ex="${x.ticker}" title="${esc(x.porque)}">${esc(x.nome)}</button>`).join('');
        $('#ap-corpo').innerHTML = `<div class="ap-topo"><p class="sobre">${esc(mod?.titulo || '')}</p><h1 class="pag-titulo">${esc(t.nome)}</h1><p class="pag-sub">${esc(t.resumo || '')}</p></div>
          <div class="ap-grade">
            <div class="ap-texto card">
              ${secao('O que é', paragrafos(t.oQueE))}
              ${formulaHtml(t.formula)}
              ${secao('Como ler', paragrafos(t.comoLer))}
              ${t.regua ? secao('Faixas de leitura', reguaHtml(t.regua, hoje, t.formato)) : ''}
              ${secao('Onde engana', t.armadilhas?.length ? `<ul class="ap-ul">${t.armadilhas.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')}
              ${secao('O setor muda a leitura', t.setor ? `<p>${esc(t.setor)}</p>` : '')}
              ${secao('Bancos e seguradoras', t.financeira ? `<p>${esc(t.financeira)}</p>` : '')}
              ${secao('Para fixar', t.perguntas?.length ? t.perguntas.map((q) => `<details class="ap-q"><summary>${esc(q.p)}</summary><p>${esc(q.r)}</p></details>`).join('') : '')}
            </div>
            <aside class="ap-lado">
              <section class="card"><div class="card-cab"><div><h3 class="card-titulo">A conta, com uma empresa de verdade</h3><p class="card-sub">${d?.a ? `Exercício de ${esc(d.ano)} (DFP da CVM) e o número de 12 meses do site` : 'Escolha uma empresa'}</p></div></div>
                <div class="card-corpo"><div class="ap-chips">${chips}</div>
                  <label class="ap-outra">Outra empresa <input class="campo" id="ap-tk" placeholder="Ticker, ex.: VALE3" maxlength="7" autocomplete="off"></label>
                  ${e ? `<p class="ap-emp"><a href="${linkAcao(e.t)}"><b>${esc(e.t)}</b> ${esc(e.n)}</a>${t.chave ? ` · hoje: <b>${esc(fmtValor(hoje, t.formato))}</b>` : ''}</p>` : ''}
                  ${pratica}
                  <p class="mq-fonte">Fonte: demonstrações entregues à CVM e preços da B3. A conta do exercício e o número de 12 meses diferem; o tópico "12 meses ou exercício?" explica por quê.</p></div></section>
              ${t.relacionados?.length ? `<section class="card" style="margin-top:14px"><div class="card-cab"><div><h3 class="card-titulo">Relacionados</h3></div></div><div class="card-corpo"><ul class="ap-lista">${t.relacionados.filter((r) => C.TOPICO[r]).map((r) => `<li><a href="#/aprender/${r}"><b>${esc(C.TOPICO[r].nome)}</b></a></li>`).join('')}</ul></div></section>` : ''}
              <div class="ap-nav">${k > 0 ? `<a class="btn" href="#/aprender/${irmaos[k - 1].id}">‹ ${esc(irmaos[k - 1].nome)}</a>` : ''}${k < irmaos.length - 1 ? `<a class="btn" href="#/aprender/${irmaos[k + 1].id}">${esc(irmaos[k + 1].nome)} ›</a>` : ''}</div>
            </aside>
          </div>`;
        $$('[data-ex]').forEach((b) => b.addEventListener('click', () => trocar(b.dataset.ex)));
        $('#ap-tk')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const tk = ev.target.value.trim().toUpperCase(); if (EMP[tk]) trocar(tk); else ev.target.setCustomValidity('Ticker fora do site'), ev.target.reportValidity(); } });
      };
      const trocar = (tk) => { estado.ticker = tk; try { localStorage.setItem('prisma.site.aprender.exemplo', tk); } catch { /* ok */ } desenhar(); };
      desenhar();
    }
    return {
      titulo: () => 'Aprender',
      html: (arg) => (arg ? htmlTopico() : htmlIndice()),
      montar: (arg) => (arg ? montarTopico(arg) : montarIndice()),
    };
  }
  /** Tópicos para a busca do topo (depois que o conteúdo carregou): nome ou id. */
  let topicos = null;
  function prepararBusca() { carregar().then((C) => { topicos = C.TOPICOS.map((t) => ({ id: t.id, nome: t.nome, resumo: t.resumo || '' })); }).catch(() => {}); }
  function achar(q, n = 5) {
    const t = String(q || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    if (!t || t.length < 2 || !topicos) return [];
    const nm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return topicos.map((x) => ({ x, k: nm(x.id) === t || nm(x.nome) === t ? 0 : nm(x.nome).startsWith(t) ? 1 : t.length >= 3 && nm(x.nome).includes(t) ? 2 : null }))
      .filter((y) => y.k !== null).sort((a, b) => a.k - b.k).slice(0, n).map((y) => ({ ...y.x, exata: y.k === 0 }));
  }
  const linhaBusca = (x, { esc }) => `<span class="emp-txt"><span class="emp-t">${esc(x.nome)}</span><span class="emp-n">Aprender · ${esc(x.resumo)}</span></span>`;
  raiz.PrismaAprender = { pagina, respostaDoSite, IND_DO_SITE, carregar, prepararBusca, achar, linhaBusca, _usarTopicos: (l) => { topicos = l; } };
})(typeof window !== 'undefined' ? window : globalThis);
