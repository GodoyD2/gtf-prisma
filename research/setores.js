/* Guias setoriais (#/setores e #/setores/<setor>) e Temporada de resultados (#/resultados) do site público, desde
 * 24/11/2026. Regra do dono: tudo gerado pelos dados, sem texto da equipe e sem espaço para alguém preencher.
 *
 * - Guia setorial: para cada setor da B3, só com as ações e units do site (BDR fica no Guia de BDRs), as medianas dos
 *   múltiplos, o desempenho, quem está abaixo da própria história pelo Sistema de valor (como leitura, nunca compra ou
 *   venda), as recomendações que a equipe já publicou no Guia e rankings. Tudo do pacote do dia (window.PRISMA).
 * - Temporada: historico/resultados/temporada.json (scripts/site-temporada.mjs), com o resumo automático de cada
 *   trimestre divulgado e o calendário de quem ainda vai divulgar.
 *
 * Sem export: script comum, deixa tudo em PrismaSetores. Contas testadas em tests/site-setores.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const mediana = (xs) => { const a = xs.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  /** Mediana de um indicador no grupo; P/L, P/VP e EV/EBITDA só com valores positivos (prejuízo não entra na régua). */
  function medianaDe(emps, f, { positivo = false } = {}) { return mediana(emps.map(f).filter((v) => fin(v) && (!positivo || v > 0))); }
  /** Os setores das ações do site: nome, slug e as empresas (uma por prefixo, a mais líquida). */
  function setoresDe(lista) {
    const porPrefixo = new Map();
    for (const e of lista) { if (e.tipo === 'bdr' || !e.s) continue; const p = e.t.replace(/\d+$/, ''); if (!porPrefixo.has(p) || (e.liq || 0) > (porPrefixo.get(p).liq || 0)) porPrefixo.set(p, e); }
    const m = new Map();
    for (const e of porPrefixo.values()) { if (!m.has(e.s)) m.set(e.s, []); m.get(e.s).push(e); }
    return [...m.entries()].map(([nome, emps]) => ({ nome, slug: slug(nome), emps: emps.sort((a, b) => (b.vm || 0) - (a.vm || 0)) })).sort((a, b) => b.emps.length - a.emps.length);
  }
  const MULT = [
    ['P/L', (e) => e.ind?.pl, 'x', true], ['P/VP', (e) => e.ind?.pvp, 'x', true], ['EV/EBITDA', (e) => e.ind?.evEbitda, 'x', true],
    ['Dividend yield', (e) => e.ind?.dy, '%'], ['ROE', (e) => e.ind?.roe, '%'], ['Margem líquida', (e) => e.ind?.mLiq, '%'],
    ['Dív. líquida/EBITDA', (e) => e.ind?.dle, 'x'], ['Retorno em 12 meses', (e) => e.ret?.a1, '%s'],
  ];

  function paginas(dd) {
    const { $, $$, esc, num, brl, pct, deltaS, dataBr, aoSair, P, LISTA, EMP, linkAcao, recChip, chipV, empCel, nomeSetor, G, css } = dd;
    const f = (v, tipo) => (!fin(v) ? '—' : tipo === 'x' ? `${num(v, 1)}x` : tipo === '%s' ? pct(v, 1, true) : tipo === '%' ? pct(v, 1) : num(v, 2));
    const SETORES = setoresDe(LISTA);
    const fonte = `Fonte: demonstrações entregues à CVM (12 meses), preços da B3 do fechamento de ${dataBr(P.dataPreco)}, Sistema de valor do Prisma e Guia de Ações da The Link Research. Medianas das ações e units com página no site, uma por empresa; P/L, P/VP e EV/EBITDA só com valor positivo.`;

    /* ------------------------------------------------------------ setores */
    const Setores = {
      titulo: (arg) => (arg ? `Guia setorial: ${nomeSetor(SETORES.find((s) => s.slug === arg)?.nome || arg)}` : 'Guias setoriais'),
      html: (arg) => (arg ? `<div class="wrap mq gs" id="gs-pag"></div>` : `<div class="wrap mq gs"><div class="pag-cab"><div><p class="sobre">Research</p><h1 class="pag-titulo">Guias setoriais</h1><p class="pag-sub">Cada setor da bolsa em números: múltiplos e medianas, desempenho, quem está abaixo da própria história, as recomendações da equipe e os rankings. Refeito todo dia com o fechamento.</p></div><div class="mq-atalhos"><a class="btn" href="#/rotacao">Rotação dos setores</a></div></div>
        <div class="gs-grade">${SETORES.map((s) => `<a class="card gs-card" href="#/setores/${s.slug}"><h3 class="card-titulo">${esc(nomeSetor(s.nome))}</h3><p class="card-sub">${s.emps.length} empresas · ${s.emps.slice(0, 3).map((e) => esc(e.t)).join(', ')}</p>
          <div class="gs-mini">${MULT.filter((m) => ['P/L', 'Dividend yield', 'ROE', 'Retorno em 12 meses'].includes(m[0])).map(([rot, fn, tipo, pos]) => `<div><span>${rot}</span><b>${f(medianaDe(s.emps, fn, { positivo: pos }), tipo)}</b></div>`).join('')}</div></a>`).join('')}</div>
        <p class="mq-fonte">${esc(fonte)}</p></div>`),
      montar(arg) {
        if (!arg) return;
        const s = SETORES.find((x) => x.slug === arg);
        if (!s) { $('#gs-pag').innerHTML = '<div class="card" style="padding:28px"><p>Setor não encontrado.</p><a class="btn" href="#/setores">Ver os setores</a></div>'; return; }
        const es = s.emps;
        const abaixo = es.filter((e) => fin(e.v?.desconto) && e.v.desconto < -0.15).sort((a, b) => a.v.desconto - b.v.desconto);
        const comRec = es.filter((e) => e.guia?.rec);
        const ranking = (rot, fn, tipo, asc, pos) => {
          const xs = es.filter((e) => fin(fn(e)) && (!pos || fn(e) > 0)).sort((a, b) => (asc ? fn(a) - fn(b) : fn(b) - fn(a))).slice(0, 5);
          return xs.length ? `<div class="gs-rank"><h4>${rot}</h4><ol>${xs.map((e) => `<li><a href="${linkAcao(e.t)}">${esc(e.t)}</a><b>${f(fn(e), tipo)}</b></li>`).join('')}</ol></div>` : '';
        };
        $('#gs-pag').innerHTML = `<nav class="migalhas"><a href="#/setores">Guias setoriais</a><span class="barra">/</span><span>${esc(nomeSetor(s.nome))}</span></nav>
          <div class="pag-cab"><div><p class="sobre">Guia setorial</p><h1 class="pag-titulo">${esc(nomeSetor(s.nome))}</h1><p class="pag-sub">${es.length} empresas com página no site. Números do fechamento de ${dataBr(P.dataPreco)}, refeitos todo dia.</p></div></div>
          <div class="mq-lads">${MULT.map(([rot, fn, tipo, pos]) => `<div class="mq-lad"><span class="mq-lad-rot">${rot}</span><b class="mq-lad-val">${f(medianaDe(es, fn, { positivo: pos }), tipo)}</b><span class="mq-lad-sub">mediana do setor</span></div>`).join('')}</div>
          <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">Empresas do setor</h3><p class="card-sub">Múltiplos e desempenho de cada uma</p></div></div>
            <div class="tabela-envolve"><table class="tabela"><thead><tr><th>Empresa</th><th class="num">P/L</th><th class="num">P/VP</th><th class="num">DY</th><th class="num">ROE</th><th class="num">1 mês</th><th class="num">No ano</th><th class="num">12 meses</th><th>Equipe</th></tr></thead><tbody>
            ${es.map((e) => `<tr class="link" data-t="${e.t}"><td>${empCel(e)}</td><td class="num">${f(e.ind?.pl, 'x')}</td><td class="num">${f(e.ind?.pvp, 'x')}</td><td class="num">${f(e.ind?.dy, '%')}</td><td class="num">${f(e.ind?.roe, '%')}</td><td class="num">${deltaS(e.ret?.m1)}</td><td class="num">${deltaS(e.ret?.ytd)}</td><td class="num">${deltaS(e.ret?.a1)}</td><td>${recChip(e.guia?.rec) || '<span class="mudo">—</span>'}</td></tr>`).join('')}</tbody></table></div></section>
          <div class="mq-grade2">
            <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Abaixo da própria história</h3><p class="card-sub">Desconto composto do Sistema de valor contra os últimos anos da própria empresa, de 15% ou mais. Leitura, não recomendação</p></div></div>
              <div class="card-corpo">${abaixo.length ? `<table class="tabela"><tbody>${abaixo.map((e) => `<tr><td><a href="${linkAcao(e.t)}"><b>${esc(e.t)}</b></a> <span class="mudo">${esc(e.n)}</span></td><td class="num">${pct(e.v.desconto, 0)}</td><td>${chipV(e.v.veredito) || ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mudo" style="margin:0">Nenhuma empresa do setor com desconto de 15% ou mais contra a própria história hoje.</p>'}</div></section>
            <section class="card"><div class="card-cab"><div><h3 class="card-titulo">O que a equipe recomenda</h3><p class="card-sub">Recomendação e alvo publicados no Guia de Ações</p></div></div>
              <div class="card-corpo">${comRec.length ? `<table class="tabela rc-tab"><tbody>${comRec.map((e) => `<tr class="so-pro"><td><a href="${linkAcao(e.t)}"><b>${esc(e.t)}</b></a></td><td>${recChip(e.guia.rec)}</td><td class="num">${fin(e.guia.alvo) ? brl(e.guia.alvo) : '—'}</td><td class="num">${fin(e.guia.potencial) ? pct(e.guia.potencial, 0, true) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mudo" style="margin:0">A equipe não cobre empresas deste setor no Guia.</p>'}
                <p class="mq-fonte"><a href="#/historico-recomendacoes">Histórico das recomendações</a></p></div></section>
          </div>
          <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">Rankings do setor</h3></div></div><div class="card-corpo gs-ranks">
            ${ranking('Maior ROE', (e) => e.ind?.roe, '%')}${ranking('Maior dividend yield', (e) => e.ind?.dy, '%')}${ranking('Menor P/L', (e) => e.ind?.pl, 'x', true, true)}${ranking('Maior crescimento de receita em 5 anos', (e) => e.ind?.cagrR5, '%')}${ranking('Maior alta em 12 meses', (e) => e.ret?.a1, '%s')}${ranking('Menor dívida líquida/EBITDA', (e) => e.ind?.dle, 'x', true)}
          </div></section>
          <p class="mq-fonte">${esc(fonte)}</p>`;
        $('#gs-pag').addEventListener('click', (ev) => { if (ev.target.closest('a')) return; const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t); });
      },
    };

    /* ------------------------------------------------------------ temporada */
    const Resultados = {
      estado: { filtro: '', setor: '' },
      titulo: () => 'Temporada de resultados',
      html: () => `<div class="wrap mq tr"><div class="pag-cab"><div><p class="sobre">Research</p><h1 class="pag-titulo">Temporada de resultados</h1><p class="pag-sub" id="tr-sub">Quem já divulgou o trimestre, com o resumo dos números contra um ano antes, e quem ainda vai divulgar.</p></div></div>
        <div class="ac-ctl"><div class="seg" id="tr-filtro"><button type="button" data-f="" class="on">Todos</button><button type="button" data-f="lucro">Lucro subiu</button><button type="button" data-f="queda">Lucro caiu</button><button type="button" data-f="prej">Prejuízo</button></div>
          <select class="campo" id="tr-setor" style="height:34px"><option value="">Todos os setores</option>${SETORES.map((s) => `<option value="${esc(s.nome)}">${esc(nomeSetor(s.nome))}</option>`).join('')}</select><input class="campo" id="tr-busca" placeholder="Empresa" style="width:150px;height:34px"></div>
        <div class="ac-grade"><div id="tr-lista"><p class="mudo">Carregando…</p></div><aside id="tr-pend"></aside></div><p class="mq-fonte" id="tr-fonte"></p></div>`,
      async montar() {
        let vivo = true; aoSair(() => { vivo = false; });
        let j = null;
        try { const r = await fetch('/historico/resultados/temporada.json'); j = r.ok ? JSON.parse(await r.text()) : null; } catch (e) { j = null; }
        if (!vivo || !$('#tr-lista')) return;
        if (!j?.divulgados) { $('#tr-lista').innerHTML = '<div class="card" style="padding:22px"><p class="mudo" style="margin:0">A temporada ainda não saiu. Ela é refeita toda noite.</p></div>'; return; }
        const st = Resultados.estado; let busca = '';
        $('#tr-sub').textContent = `${j.trimestre}: ${j.divulgados.length} empresas já divulgaram e ${j.pendentes.length} ainda vão divulgar. Resumo automático dos números entregues à CVM, contra o mesmo trimestre do ano anterior.`;
        const desenhar = () => {
          const xs = j.divulgados.filter((d) => (!st.setor || d.setor === st.setor) && (!busca || norm(`${d.t} ${d.n}`).includes(busca))
            && (!st.filtro || (st.filtro === 'lucro' ? d.varLucro > 0 : st.filtro === 'queda' ? d.varLucro < 0 : d.numeros?.lucro < 0)));
          $('#tr-lista').innerHTML = xs.slice(0, 120).map((d) => `<article class="card tr-card"><div class="tr-cab">${EMP[d.t] ? empCel(EMP[d.t]) : `<b>${esc(d.t)}</b>`}<span class="mudo">${d.data ? `Divulgado em ${dataBr(d.data)}` : ''}${d.link ? ` · <a href="${esc(d.link)}" target="_blank" rel="noopener">documento</a>` : ''}</span></div>
            <div class="tr-nums"><div><span>Receita</span><b>${fin(d.numeros?.receita) ? brlCurto(d.numeros.receita) : '—'}</b>${deltaS(d.varReceita)}</div>${d.financeira ? '' : `<div><span>EBITDA</span><b>${fin(d.numeros?.ebitda) ? brlCurto(d.numeros.ebitda) : '—'}</b>${deltaS(d.varEbitda)}</div>`}<div><span>Lucro</span><b>${fin(d.numeros?.lucro) ? brlCurto(d.numeros.lucro) : '—'}</b>${deltaS(d.varLucro)}</div><div><span>Margem líquida</span><b>${fin(d.numeros?.mLiq) ? pct(d.numeros.mLiq, 1) : '—'}</b></div></div>
            <p class="tr-txt">${esc(d.texto)}</p></article>`).join('') + (xs.length > 120 ? `<p class="mudo">Mostrando 120 de ${xs.length}. Use o filtro.</p>` : '') || '<div class="card" style="padding:22px"><p class="mudo" style="margin:0">Nenhuma empresa nesse filtro.</p></div>';
        };
        const brlCurto = (v) => { const a = Math.abs(v); return a >= 1e9 ? `R$ ${num(v / 1e9, 1)} bi` : `R$ ${num(v / 1e6, 0)} mi`; };
        desenhar();
        $('#tr-pend').innerHTML = `<section class="card"><div class="card-cab"><div><h3 class="card-titulo">Ainda vão divulgar o ${esc(j.trimestre)}</h3><p class="card-sub">Pela data do calendário de eventos da CVM, quando a empresa informou</p></div></div><div class="card-corpo"><table class="tabela"><tbody>${j.pendentes.map((p) => `<tr><td>${EMP[p.t] ? `<a href="${linkAcao(p.t)}"><b>${esc(p.t)}</b></a>` : esc(p.t)} <span class="mudo">${esc(p.n || '')}</span></td><td class="num">${p.prevista ? dataBr(p.prevista) : '<span class="mudo">sem data</span>'}</td></tr>`).join('')}</tbody></table></div></section>`;
        $('#tr-fonte').textContent = `Fonte: demonstrações entregues à CVM (ITR e DFP; trimestre isolado), datas de entrega pela CVM e calendário de eventos corporativos da CVM. Texto de modelo fixo, gerado dos números; não é análise nem recomendação. Banco e seguradora sem EBITDA.`;
        $('#tr-filtro').addEventListener('click', (ev) => { const b = ev.target.closest('[data-f]'); if (!b) return; st.filtro = b.dataset.f; $$('#tr-filtro button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
        $('#tr-setor').addEventListener('change', (ev) => { st.setor = ev.target.value; desenhar(); });
        $('#tr-busca').addEventListener('input', (ev) => { busca = norm(ev.target.value.trim()); desenhar(); });
      },
    };
    return { Setores, Resultados, SETORES };
  }
  raiz.PrismaSetores = { setoresDe, medianaDe, slug, paginas };
})(typeof window !== 'undefined' ? window : globalThis);
