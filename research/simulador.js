/* Simulador de carteiras no site público (#/simulador), desde 24/11/2026. Decisão do dono: o Simulador do Prisma interno
 * entra no site ATRÁS DA CONTA GRÁTIS. Quem tem conta monta a carteira por peso e roda o backtest no /api/simular (o mesmo
 * do Prisma, que aceita o token da conta do site e continua exigindo login); quem não tem vê a tela com um exemplo feito
 * só com dado público (Ibovespa e CDI desde 2015, dos arquivos do site) e o convite para criar a conta.
 *
 * PONTO ÚNICO DE INTEGRAÇÃO com o login do site: `temConta()`, abaixo. Ele pergunta primeiro a `window.PrismaConta`
 * (o módulo de conta que a frente de conversão mantém: `sessao()` devolve { access_token } ou null, `entrar()` abre o
 * login, `loginAberto()` diz se o botão pode aparecer) e, sem ele, lê a sessão que a Minha Carteira guarda no navegador
 * (`prisma.site.meu-prisma.sessao`). Nada de cadastro, trava ou plano aqui.
 *
 * Sem export: script comum, deixa tudo em PrismaSimulador. Contas testadas em tests/site-simulador.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const CHAVE_SESSAO = 'prisma.site.meu-prisma.sessao';

  /**
   * A sessão da conta do site ({ access_token }), ou null. Único lugar que sabe de onde ela vem: o módulo de conta, se
   * existir (window.PrismaConta.sessao); senão o do plano (window.PrismaPlano.sessao, research/plano.js, que renova o
   * token); senão a sessão guardada pela Minha Carteira, se não venceu.
   */
  async function temConta() {
    try { if (raiz.PrismaConta?.sessao) return (await raiz.PrismaConta.sessao()) || null; } catch (e) { return null; }
    try {
      if (raiz.PrismaPlano?.sessao) { const s = await raiz.PrismaPlano.sessao(); return s?.token ? { access_token: s.token, email: s.email || null } : null; }
    } catch (e) { return null; }
    try {
      const s = JSON.parse(raiz.localStorage?.getItem(CHAVE_SESSAO) || 'null');
      return s?.access_token && (!fin(s.expira) || Date.now() < s.expira - 60000) ? s : null;
    } catch (e) { return null; }
  }
  /** Se o login pode aparecer (o Google ainda em teste: só com a configuração entregue). */
  async function loginDisponivel() {
    try { if (raiz.PrismaConta?.loginAberto) return Boolean(await raiz.PrismaConta.loginAberto()); } catch (e) { return false; }
    try { if (raiz.PrismaPlano?.loginDisponivel) return Boolean(await raiz.PrismaPlano.loginDisponivel()); } catch (e) { return false; }
    return false;
  }

  /** Retorno total, ao ano, volatilidade anual e maior queda de uma série em base 100 (dias úteis). */
  function medidas(indice, datas) {
    const v = indice.filter(fin);
    if (v.length < 2) return null;
    const total = v[v.length - 1] / v[0] - 1;
    const anos = (Date.parse(datas[datas.length - 1]) - Date.parse(datas[0])) / (365.25 * 86400000);
    const rets = []; for (let k = 1; k < v.length; k++) if (v[k - 1] > 0) rets.push(v[k] / v[k - 1] - 1);
    const media = rets.reduce((s, x) => s + x, 0) / (rets.length || 1);
    const vol = rets.length > 20 ? Math.sqrt(rets.reduce((s, x) => s + (x - media) ** 2, 0) / (rets.length - 1)) * Math.sqrt(252) : null;
    let pico = v[0]; let queda = 0;
    for (const x of v) { if (x > pico) pico = x; queda = Math.min(queda, x / pico - 1); }
    return { total, anual: anos > 0.9 ? (1 + total) ** (1 / anos) - 1 : null, vol, queda };
  }
  /** Linhas da carteira: pesos positivos, tickers únicos, soma; a API normaliza, mas a tela mostra a soma. */
  function lerCarteira(linhas) {
    const visto = new Map();
    for (const l of linhas) {
      const t = String(l.ticker || '').trim().toUpperCase(); const p = Number(String(l.peso).replace(',', '.'));
      if (!t || !fin(p) || p <= 0) continue;
      visto.set(t, (visto.get(t) || 0) + p);
    }
    const pesos = [...visto.entries()].map(([ticker, peso]) => ({ ticker, peso }));
    return { pesos, soma: pesos.reduce((s, x) => s + x.peso, 0) };
  }
  const EXEMPLO = [{ ticker: 'BOVA11', peso: 40 }, { ticker: 'IVVB11', peso: 20 }, { ticker: 'RENDAFIXA', peso: 40 }];

  function pagina(dd) {
    const { G, $, $$, esc, num, pct, css, dataBr, aoSair, baixarLongo } = dd;
    const estado = { linhas: EXEMPLO.map((x) => ({ ...x })), anos: '5', rebal: 'mensal', proventos: true, comparar: new Set(['CDI', 'BOVA11']) };
    try { const g = JSON.parse(localStorage.getItem('prisma.site.simulador') || 'null'); if (Array.isArray(g?.linhas) && g.linhas.length) estado.linhas = g.linhas; } catch (e) { /* ok */ }
    const guardar = () => { try { localStorage.setItem('prisma.site.simulador', JSON.stringify({ linhas: estado.linhas })); } catch (e) { /* ok */ } };
    const html = () => `<div class="wrap mq si">
      <div class="pag-cab"><div><p class="sobre">Estudo</p><h1 class="pag-titulo">Simulador de carteiras</h1><p class="pag-sub">Monte uma carteira por peso, com ações, FIIs, ETFs e BDRs da B3, e veja como ela teria andado desde 2020, com rebalanceamento e proventos, contra o CDI e o Ibovespa.</p></div></div>
      <div id="si-corpo"><p class="mudo">Carregando…</p></div></div>`;

    async function montar() {
      let vivo = true; const paradas = [];
      aoSair(() => { vivo = false; paradas.forEach((f) => { try { f(); } catch (e) { /* nada */ } }); });
      const sessao = await temConta();
      if (!vivo || !$('#si-corpo')) return;
      if (!sessao) return montarConvite(paradas, () => vivo);
      let cat = null;
      try {
        const r = await fetch('/api/simular', { headers: { Authorization: `Bearer ${sessao.access_token}` } });
        if (r.status === 401) return montarConvite(paradas, () => vivo, 'A sessão da conta expirou. Entre de novo para usar o Simulador.');
        cat = r.ok ? await r.json() : null;
      } catch (e) { cat = null; }
      if (!vivo || !$('#si-corpo')) return;
      if (!cat?.ativos) { $('#si-corpo').innerHTML = '<div class="card" style="padding:24px"><p class="mudo" style="margin:0">O Simulador não respondeu agora. Tente de novo em instantes.</p></div>'; return; }
      const tickers = cat.ativos.map((a) => a.ticker).sort();
      $('#si-corpo').innerHTML = `<div class="si-grade">
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Carteira</h3><p class="card-sub">Peso de cada ativo; a soma não precisa dar 100, o Simulador reparte na proporção</p></div></div>
          <div class="card-corpo"><datalist id="si-tks">${tickers.map((t) => `<option value="${t}">`).join('')}</datalist><div id="si-linhas"></div>
            <button class="btn" type="button" id="si-mais">Adicionar ativo</button>
            <div class="si-ops"><label>Período<select class="campo" id="si-anos"><option value="1">1 ano</option><option value="3">3 anos</option><option value="5" selected>5 anos</option><option value="max">Desde ${dataBr(cat.primeiro)}</option></select></label>
              <label>Rebalanceamento<select class="campo" id="si-rebal"><option value="mensal">Mensal</option><option value="trimestral">Trimestral</option><option value="semestral">Semestral</option><option value="anual">Anual</option><option value="nunca">Nunca</option></select></label>
              <label class="si-chk"><input type="checkbox" id="si-prov" checked> Reinvestir proventos</label></div>
            <div class="si-ops"><span class="mudo">Comparar com:</span>${['CDI', 'BOVA11', 'IVVB11', 'SMAL11', 'DIVO11'].map((x) => `<label class="si-chk"><input type="checkbox" data-cmp="${x}"${estado.comparar.has(x) ? ' checked' : ''}> ${x === 'CDI' ? 'CDI' : x}</label>`).join('')}</div>
            <button class="btn btn-cobalto" type="button" id="si-rodar">Simular</button>
            <p class="mq-fonte">RENDAFIXA é o CDI do Banco Central como cota, para representar um ETF de Tesouro Selic. Base: preços e proventos da B3 desde ${dataBr(cat.primeiro)}, até ${dataBr(cat.ultimo)}.</p></div></section>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Resultado</h3><p class="card-sub" id="si-sub">Monte a carteira e toque em Simular</p></div></div>
          <div class="card-corpo"><div class="grafico" id="si-g"></div><div id="si-tab"></div><div id="si-av"></div></div></section></div>
        <p class="mq-fonte">Simulação com preço de fechamento, sem custo de corretagem, imposto ou taxa de administração dos fundos. Desempenho passado não garante resultado futuro. Não é recomendação.</p>`;
      const desenharLinhas = () => {
        $('#si-linhas').innerHTML = estado.linhas.map((l, i) => `<div class="si-linha"><input class="campo" list="si-tks" data-i="${i}" data-f="ticker" value="${esc(l.ticker)}" placeholder="Ticker" maxlength="10" autocapitalize="characters"><input class="campo si-peso" data-i="${i}" data-f="peso" value="${esc(String(l.peso))}" inputmode="decimal" aria-label="Peso"><span class="mudo">%</span><button class="btn" type="button" data-tira="${i}" aria-label="Tirar">×</button></div>`).join('')
          + `<p class="si-soma mudo">Soma: ${num(lerCarteira(estado.linhas).soma, 1)}%</p>`;
      };
      desenharLinhas();
      $('#si-linhas').addEventListener('input', (ev) => { const x = ev.target.closest('[data-f]'); if (!x) return; estado.linhas[Number(x.dataset.i)][x.dataset.f] = x.value; guardar(); $('.si-soma').textContent = `Soma: ${num(lerCarteira(estado.linhas).soma, 1)}%`; });
      $('#si-linhas').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tira]'); if (!b) return; estado.linhas.splice(Number(b.dataset.tira), 1); guardar(); desenharLinhas(); });
      $('#si-mais').addEventListener('click', () => { estado.linhas.push({ ticker: '', peso: 10 }); desenharLinhas(); $$('#si-linhas input[data-f="ticker"]').at(-1)?.focus(); });
      $$('[data-cmp]').forEach((c) => c.addEventListener('change', () => { if (c.checked) estado.comparar.add(c.dataset.cmp); else estado.comparar.delete(c.dataset.cmp); }));
      let pararG = null; paradas.push(() => pararG?.());
      $('#si-rodar').addEventListener('click', async () => {
        const { pesos } = lerCarteira(estado.linhas);
        if (!pesos.length) { $('#si-sub').textContent = 'Ponha pelo menos um ativo com peso.'; return; }
        const anos = $('#si-anos').value;
        const ate = cat.ultimo;
        const de = anos === 'max' ? cat.primeiro : new Date(Date.parse(`${ate}T12:00:00Z`) - Number(anos) * 365.25 * 86400000).toISOString().slice(0, 10);
        $('#si-sub').textContent = 'Simulando…';
        const s = await temConta();
        let r = null;
        try {
          const resp = await fetch('/api/simular', { method: 'POST', headers: { Authorization: `Bearer ${s?.access_token || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ pesos, de, ate, rebalanceamento: $('#si-rebal').value, comProventos: $('#si-prov').checked, comparar: [...estado.comparar], nome: 'Sua carteira' }) });
          r = await resp.json().catch(() => null);
          if (!resp.ok) { $('#si-sub').textContent = r?.erro || 'O Simulador recusou a carteira.'; return; }
        } catch (e) { $('#si-sub').textContent = 'O Simulador não respondeu agora.'; return; }
        if (!vivo || !$('#si-g')) return;
        const cores = [css('--cobalto'), css('--tinta-4'), css('--e4'), css('--e5'), css('--e1'), css('--cmp-5')];
        pararG?.();
        pararG = G.linha($('#si-g'), { datas: r.datas, series: r.series.map((x, i) => ({ nome: x.nome, cor: cores[i % cores.length], valores: x.indice, area: i === 0, tracejada: x.tipo === 'cdi' })), altura: 300, fmtY: (v) => num(v, 0), fmtDica: (v) => `${num(v, 1)} (${pct(v / 100 - 1, 1, true)})` });
        $('#si-sub').textContent = `De ${dataBr(r.periodo.de)} a ${dataBr(r.periodo.ate)}, base 100`;
        $('#si-tab').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela"><thead><tr><th>Série</th><th class="num">No período</th><th class="num">Ao ano</th><th class="num">Volatilidade</th><th class="num">Maior queda</th></tr></thead><tbody>
          ${r.series.map((x, i) => { const m = medidas(x.indice, r.datas); return m ? `<tr><td><i class="si-cor" style="background:${cores[i % cores.length]}"></i>${esc(x.nome)}</td><td class="num">${pct(m.total, 1, true)}</td><td class="num">${fin(m.anual) ? pct(m.anual, 1, true) : '—'}</td><td class="num">${fin(m.vol) ? pct(m.vol, 1) : '—'}</td><td class="num">${pct(m.queda, 1)}</td></tr>` : ''; }).join('')}</tbody></table></div>`;
        $('#si-av').innerHTML = r.avisos?.length ? `<p class="mq-fonte">${r.avisos.map(esc).join(' ')}</p>` : '';
      });
    }

    /** Sem conta: a tela com um exemplo feito só com dado público e o convite. */
    async function montarConvite(paradas, vivo, recado) {
      const podeEntrar = await loginDisponivel();
      $('#si-corpo').innerHTML = `<div class="si-grade">
        <section class="card si-trava"><div class="card-cab"><div><h3 class="card-titulo">Carteira</h3><p class="card-sub">Exemplo: o que a tela faz com a sua carteira</p></div></div>
          <div class="card-corpo">${EXEMPLO.map((l) => `<div class="si-linha si-linha-ex"><span class="campo">${esc(l.ticker)}</span><span class="campo si-peso">${l.peso}</span><span class="mudo">%</span></div>`).join('')}
            <div class="si-convite"><b>O Simulador é da conta grátis.</b><p>Com ela você monta a carteira com qualquer ação, FII, ETF ou BDR da base, escolhe o período e o rebalanceamento e compara com o CDI e o Ibovespa.</p>
              ${podeEntrar ? '<a class="btn btn-cobalto" id="si-entrar" href="#/minha-carteira">Criar conta grátis</a>' : '<p class="mudo" style="margin:0">A conta grátis abre em breve.</p>'}
              ${recado ? `<p class="mudo" style="margin:8px 0 0">${esc(recado)}</p>` : ''}</div></div></section>
        <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Exemplo com dado público</h3><p class="card-sub" id="si-ex-sub">Ibovespa e CDI desde 2015, base 100</p></div></div>
          <div class="card-corpo"><div class="grafico" id="si-ex-g"></div><p class="mq-fonte">Fonte: índice Ibovespa (B3) e CDI (Banco Central, SGS 12), dos arquivos do site. Ilustração do tipo de gráfico que o Simulador devolve; não é a carteira de exemplo ao lado.</p></div></section></div>`;
      // Com o módulo de conta, o botão abre o login direto; sem ele, leva à Minha Carteira, onde o login está.
      $('#si-entrar')?.addEventListener('click', (ev) => { if (raiz.PrismaConta?.entrar) { ev.preventDefault(); try { raiz.PrismaConta.entrar(); } catch (e) { /* nada */ } } });
      try {
        const [cal, ibov, cdi] = await Promise.all([baixarLongo('datas'), baixarLongo('IBOV'), baixarLongo('CDI')]);
        if (!vivo() || !$('#si-ex-g') || !cal?.datas) return;
        const k0 = cal.datas.findIndex((d) => d >= '2015-01-01');
        const serie = (arq) => cal.datas.slice(k0).map((d, j) => { const v = arq?.c?.[k0 + j - (arq.i || 0)]; return fin(v) ? v : null; });
        const a = serie(ibov); const b = serie(cdi);
        const base = (arr) => { const p = arr.find(fin); return arr.map((x) => (fin(x) && p ? (x / p) * 100 : null)); };
        paradas.push(G.linha($('#si-ex-g'), { datas: cal.datas.slice(k0), series: [{ nome: 'Ibovespa', cor: css('--cobalto'), valores: base(a), area: true }, { nome: 'CDI', cor: css('--e4'), valores: base(b), tracejada: true }], altura: 280, fmtY: (v) => num(v, 0), fmtDica: (v) => num(v, 1) }));
      } catch (e) { if ($('#si-ex-g')) $('#si-ex-g').innerHTML = '<p class="mudo">Sem o exemplo agora.</p>'; }
    }
    return { titulo: () => 'Simulador', html, montar };
  }
  raiz.PrismaSimulador = { temConta, medidas, lerCarteira, pagina };
})(typeof window !== 'undefined' ? window : globalThis);
