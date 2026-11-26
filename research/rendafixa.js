/* Bancos emissores (#/bancos) e fundos de ações (#/fundos e #/fundos/<CNPJ>) do site público, desde 25/11/2026.
 * Dados de historico/rendafixa/bancos.json e historico/fundos/ (scripts/site-rendafixa.mjs, rodada da noite).
 * - Bancos: só os números do IF.data. O nível de cada banco (o guia de emissores) é do Research e ainda não foi
 *   publicado: não aparece aqui. A tela diz o que cada número mede e não diz "compre" nem "evite".
 * - Fundos: cota diária da CVM, já líquida de taxas; retornos, volatilidade e maior queda, contra o Ibovespa e o CDI.
 * Sem export: script comum, deixa tudo em PrismaRendaFixa.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const ler = (url) => fetch(url).then((r) => (r.ok ? r.text() : null)).then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  let listaFundos = null;
  const carregarFundos = () => (listaFundos ? Promise.resolve(listaFundos) : ler('/historico/fundos/lista.json').then((j) => { if (j?.fundos) listaFundos = j; return j; }));
  function achar(q, n = 5) {
    const t = norm(q).trim();
    if (!listaFundos || t.length < 3) return [];
    return listaFundos.fundos.filter((f) => norm(f.n).includes(t) || norm(f.oficial).includes(t) || f.cnpj.startsWith(t.replace(/\D/g, '') || 'x')).slice(0, n).map((f) => ({ ...f, exata: norm(f.n) === t }));
  }

  function paginas(dd) {
    const { G, $, $$, esc, num, pct, deltaS, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, baixarLongo } = dd;
    const grande = (v) => { if (!fin(v)) return '—'; const a = Math.abs(v); return a >= 1e12 ? `R$ ${num(v / 1e12, 2)} tri` : a >= 1e9 ? `R$ ${num(v / 1e9, 1)} bi` : `R$ ${num(v / 1e6, 0)} mi`; };
    const p = (v, c = 1) => (fin(v) ? pct(v, c) : '—');

    const Bancos = {
      estado: { ord: 'ativo', dir: -1, busca: '' },
      titulo: () => 'Bancos emissores',
      html: () => `<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Renda fixa</p><h1 class="pag-titulo">Bancos emissores</h1><p class="pag-sub">Quem emite CDB, LCI, LCA e LF, com os números do Banco Central: tamanho, capital, lucro e rentabilidade de cada conglomerado.</p></div><div class="mq-atalhos"><a class="btn" href="#/juros">Juros</a><a class="btn" href="#/fundos">Fundos</a></div></div>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo" id="bc-n">Bancos</h3><p class="card-sub" id="bc-sub"></p></div><input class="campo" id="bc-busca" placeholder="Banco" style="width:170px;height:34px"></div><div class="tabela-envolve" id="bc-tab"><p class="mudo" style="padding:20px">Carregando…</p></div>
        <div class="card-corpo"><p class="mq-fonte" id="bc-fonte"></p></div></section></div>`,
      async montar() {
        let vivo = true; aoSair(() => { vivo = false; });
        const j = await ler('/historico/rendafixa/bancos.json');
        if (!vivo || !$('#bc-tab')) return;
        if (!j?.bancos) { $('#bc-tab').innerHTML = '<p class="mudo" style="padding:20px">Os números dos bancos ainda não saíram.</p>'; return; }
        const st = Bancos.estado;
        const COLS = [['ativo', 'Ativo total', grande], ['credito', 'Carteira de crédito', grande], ['pl', 'Patrimônio', grande], ['lucro', j.periodoDoLucro ? `Lucro (${j.periodoDoLucro})` : 'Lucro', grande], ['basileia', 'Basileia', (v) => p(v)], ['imobilizacao', 'Imobilização', (v) => p(v)], ['roe', j.periodoDoLucro ? `ROE (${j.periodoDoLucro})` : 'ROE', (v) => p(v)]];
        const desenhar = () => {
          const q = norm(st.busca);
          const xs = j.bancos.filter((b) => !q || norm(b.nome).includes(q)).sort((a, b) => { const x = a[st.ord]; const y = b[st.ord]; if (!fin(x)) return 1; if (!fin(y)) return -1; return (x - y) * st.dir; });
          $('#bc-n').textContent = `${xs.length} bancos`;
          $('#bc-tab').innerHTML = `<table class="tabela"><thead><tr><th>Banco</th>${COLS.map(([k, r]) => `<th class="num ord${k === st.ord ? ' on' : ''}" data-c="${k}" style="cursor:pointer">${esc(r)}</th>`).join('')}</tr></thead><tbody>${xs.map((b) => `<tr><td><b>${esc(b.nome)}</b> <span class="mudo">${esc([b.sr, b.controle].filter(Boolean).join(' · '))}</span></td>${COLS.map(([k, , f]) => `<td class="num">${f(b[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        };
        desenhar();
        $('#bc-sub').textContent = `Data-base ${j.dataBase}. Toque numa coluna para ordenar.`;
        $('#bc-fonte').textContent = `Fonte: ${j.fonte}, data-base ${j.dataBase}. Basileia: capital do banco sobre os ativos ponderados pelo risco (o mínimo regulatório com os adicionais fica perto de 10,5%). Imobilização: quanto do capital está em ativo fixo. O lucro do IF.data é o acumulado no semestre (três meses em março e setembro), e o ROE é esse lucro sobre o patrimônio, sem anualizar. Segmento S1 a S5 é o porte, pela regra do Banco Central. O FGC cobre até R$ 250 mil por CPF e por conglomerado financeiro em CDB, LCI e LCA (o limite vale para o grupo, não para cada banco dele); LF não tem FGC. Números, não recomendação.`;
        $('#bc-busca').addEventListener('input', (ev) => { st.busca = ev.target.value; desenhar(); });
        $('#bc-tab').addEventListener('click', (ev) => { const th = ev.target.closest('th[data-c]'); if (!th) return; if (st.ord === th.dataset.c) st.dir *= -1; else { st.ord = th.dataset.c; st.dir = -1; } desenhar(); });
      },
    };

    const Fundos = {
      estado: { ord: 'pl', dir: -1, busca: '', cat: '', faixa: '1A' },
      titulo: (arg) => (arg ? (listaFundos?.fundos.find((f) => f.cnpj === arg)?.n || 'Fundo') : 'Fundos de ações'),
      html: (arg) => (arg ? '<div class="wrap mq" id="fd-pag"><p class="mudo" style="margin-top:24px">Carregando…</p></div>' : `<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Fundos</p><h1 class="pag-titulo">Fundos de ações</h1><p class="pag-sub">Os fundos de ações com mais patrimônio, pela cota diária da CVM, já líquida das taxas.</p></div><div class="mq-atalhos"><a class="btn" href="#/bancos">Bancos emissores</a></div></div>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo" id="fd-n">Fundos</h3><p class="card-sub" id="fd-sub"></p></div><div class="en-filtros" style="margin:0"><select class="campo" id="fd-cat" style="height:34px"><option value="">Abertos (todas as categorias)</option><option value="*">Todos, com os fechados</option></select><input class="campo" id="fd-busca" placeholder="Fundo ou CNPJ" style="width:170px;height:34px"></div></div>
        <div class="tabela-envolve" id="fd-tab"><p class="mudo" style="padding:20px">Carregando…</p></div><div class="card-corpo"><p class="mq-fonte" id="fd-fonte"></p></div></section></div>`),
      async montar(arg) {
        let vivo = true; const paradas = []; aoSair(() => { vivo = false; paradas.forEach((f) => f?.()); });
        const l = await carregarFundos();
        if (!vivo) return;
        if (arg) return montarFundo(arg, l, () => vivo, paradas);
        if (!l?.fundos) { $('#fd-tab').innerHTML = '<p class="mudo" style="padding:20px">A lista dos fundos ainda não saiu.</p>'; return; }
        const st = Fundos.estado;
        const cats = [...new Set(l.fundos.map((f) => f.anbima).filter(Boolean))].sort();
        // Fundo fechado não aceita aplicação nova: fica fora da lista de saída e entra pelo filtro.
        const fechado = (f) => /^Fechados/.test(f.anbima || '');
        $('#fd-cat').insertAdjacentHTML('beforeend', cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
        const COLS = [['pl', 'Patrimônio', grande], ['m1', '1 mês', (v) => deltaS(v)], ['ano', 'No ano', (v) => deltaS(v)], ['a1', '12 meses', (v) => deltaS(v)], ['a3', '3 anos', (v) => deltaS(v)], ['vol1a', 'Volatilidade', (v) => p(v)]];
        const desenhar = () => {
          const q = norm(st.busca);
          const xs = l.fundos.filter((f) => (st.cat === '*' || (st.cat ? f.anbima === st.cat : !fechado(f))) && (!q || norm(f.n).includes(q) || norm(f.oficial).includes(q) || f.cnpj.includes(q.replace(/\D/g, '') || 'x'))).sort((a, b) => { const x = a[st.ord]; const y = b[st.ord]; if (!fin(x)) return 1; if (!fin(y)) return -1; return (x - y) * st.dir; });
          $('#fd-n').textContent = `${xs.length} fundos`;
          const ate = xs.reduce((m, f) => (f.ate > m ? f.ate : m), '');
          $('#fd-sub').textContent = `Cotas até ${ate ? dataBr(ate) : '—'}. Toque numa coluna para ordenar e num fundo para ver o gráfico.`;
          $('#fd-tab').innerHTML = `<table class="tabela"><thead><tr><th>Fundo</th>${COLS.map(([k, r]) => `<th class="num${k === st.ord ? ' on' : ''}" data-c="${k}" style="cursor:pointer">${r}</th>`).join('')}</tr></thead><tbody>${xs.slice(0, 200).map((f) => `<tr class="link" data-h="#/fundos/${f.cnpj}"><td><b>${esc(f.n)}</b> <span class="mudo">${esc(f.anbima || '')}${f.ate && f.ate < ate ? ` · cota de ${dataBr(f.ate)}` : ''}</span></td>${COLS.map(([k, , fm]) => `<td class="num">${fm(f[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        };
        desenhar();
        $('#fd-fonte').textContent = `Fonte: ${l.fonte}. Entram os fundos de ações com patrimônio acima de ${l.corte ? grande(l.corte) : 'R$ 300 mi'}; a cota já desconta taxa de administração e de performance, e fundo não distribui: o retorno é o total. Retorno passado não garante retorno futuro. Não é recomendação.`;
        $('#fd-busca').addEventListener('input', (ev) => { st.busca = ev.target.value; desenhar(); });
        $('#fd-cat').addEventListener('change', (ev) => { st.cat = ev.target.value; desenhar(); });
        $('#fd-tab').addEventListener('click', (ev) => { const th = ev.target.closest('th[data-c]'); if (th) { if (st.ord === th.dataset.c) st.dir *= -1; else { st.ord = th.dataset.c; st.dir = -1; } desenhar(); return; } const tr = ev.target.closest('tr[data-h]'); if (tr) location.hash = tr.dataset.h; });
      },
    };

    async function montarFundo(cnpj, l, vivo, paradas) {
      const f = l?.fundos.find((x) => x.cnpj === cnpj);
      const arq = await ler(`/historico/fundos/${encodeURIComponent(cnpj)}.json`);
      if (!vivo() || !$('#fd-pag')) return;
      if (!f || !arq?.d0) { $('#fd-pag').innerHTML = '<div class="card" style="padding:28px;margin-top:24px"><p>Fundo fora da lista.</p><a class="btn" href="#/fundos">Ver os fundos</a></div>'; return; }
      let t = Date.parse(`${arq.d0}T00:00:00Z`); const d = arq.dd.map((x) => { t += x * 86400000; return new Date(t).toISOString().slice(0, 10); }); const c = arq.c;
      const cnpjFmt = cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
      $('#fd-pag').innerHTML = `<nav class="migalhas"><a href="#/fundos">Fundos</a><span class="barra">/</span><span>${esc(f.n)}</span></nav>
        <div class="acao-topo"><span class="mq-ico xl">FIA</span><div><div class="acao-nome"><h1>${esc(f.n)}</h1><span class="chip">${esc(f.anbima || 'Ações')}</span></div><div class="acao-sub"><span>CNPJ ${cnpjFmt}</span><span class="mudo">Patrimônio de ${grande(f.pl)}</span></div></div>
          <div class="acao-dir"><div class="acao-preco"><div class="preco-g">${num(c.at(-1), 4)}</div><div class="preco-meta">Cota de ${dataBr(d.at(-1))}</div></div></div></div>
        <section class="card" style="margin-top:22px"><div class="cot-cab"><div class="cot-ret">${[['1 mês', f.m1], ['6 meses', f.m6], ['No ano', f.ano], ['12 meses', f.a1], ['3 anos', f.a3]].filter(([, x]) => fin(x)).map(([k, x]) => `<span>${k}<b>${deltaS(x)}</b></span>`).join('')}</div>
          <div class="ctl"><button class="comp" data-comp="ibov" type="button"><i style="background:var(--tinta-4)"></i>Ibovespa</button><button class="comp" data-comp="cdi" type="button"><i style="background:var(--e4)"></i>CDI</button><div class="seg" id="fd-faixas">${FAIXAS.map((x) => `<button type="button" data-f="${x}"${x === Fundos.estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(x)}</button>`).join('')}</div></div></div>
          <div class="card-corpo"><p class="mudo" id="fd-per" style="margin:0 0 8px;font-size:13px"></p><div class="grafico" id="g-fd"></div></div>
          <div class="faixa-mini"><div>Volatilidade em 12 meses<b>${p(f.vol1a)}</b></div><div>Maior queda desde ${dataBr(f.desde).slice(-4)}<b>${p(f.quedaMax)}</b></div><div>Patrimônio<b>${grande(f.pl)}</b></div><div>Cota desde<b>${dataBr(f.desde)}</b></div></div>
          <p class="mudo cr-nota cr-nota-card">Fonte: CVM, informe diário (cota líquida de taxas, retorno total). ${esc(f.oficial || '')}. Ibovespa (B3) e CDI (Banco Central) até o último pregão dos arquivos do site. Não é recomendação.</p></section>`;
      const comp = { ibov: false, cdi: false };
      const [cal, ib, cd] = await Promise.all([baixarLongo('datas'), baixarLongo('IBOV'), baixarLongo('CDI')]);
      const pos = new Map((cal?.datas || []).map((x, j) => [x, j]));
      const alinhar = (a, ds) => ds.map((x) => { const j = pos.get(x); const v = j == null || !a ? null : a.c[j - (a.i || 0)]; return fin(v) ? v : null; });
      let parar = null; paradas.push(() => parar?.());
      const desenhar = () => {
        const k0 = inicioDaJanela(Fundos.estado.faixa, d); const ds = d.slice(k0); const vs = c.slice(k0);
        const base = (arr) => { const b0 = arr.find(fin); return arr.map((x) => (fin(x) && b0 ? x / b0 - 1 : null)); };
        const series = [{ nome: f.n, cor: css('--cobalto'), valores: base(vs), area: true }];
        if (comp.ibov) series.push({ nome: 'Ibovespa', cor: css('--tinta-4'), valores: base(alinhar(ib, ds)) });
        if (comp.cdi) series.push({ nome: 'CDI', cor: css('--e4'), valores: base(alinhar(cd, ds)), tracejada: true });
        const r = vs.at(-1) / vs[0] - 1;
        $('#fd-per').innerHTML = `<b>${pct(r, 1, true)}</b> ${Fundos.estado.faixa === 'MAX' || k0 === 0 ? `desde ${dataBr(ds[0])}` : `em ${NOME_DA_FAIXA[Fundos.estado.faixa]}`}`;
        parar?.(); parar = G.linha($('#g-fd'), { datas: ds, series, altura: 300, fmtY: (x) => pct(x, 0, true), fmtDica: (x) => pct(x, 1, true) });
      };
      desenhar();
      $('#fd-faixas').addEventListener('click', (ev) => { const b = ev.target.closest('[data-f]'); if (!b) return; Fundos.estado.faixa = b.dataset.f; $$('#fd-faixas button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $$('#fd-pag .comp[data-comp]').forEach((b) => b.addEventListener('click', () => { comp[b.dataset.comp] = !comp[b.dataset.comp]; b.classList.toggle('on', comp[b.dataset.comp]); desenhar(); }));
    }
    return { Bancos, Fundos };
  }
  const linhaBusca = (f, { esc }) => `<span class="emp-txt"><span class="emp-t">${esc(f.n)}</span><span class="emp-n">Fundo · ${esc(f.anbima || 'Ações')}</span></span>`;
  raiz.PrismaRendaFixa = { paginas, carregarFundos, achar, linhaBusca };
})(typeof window !== 'undefined' ? window : globalThis);
