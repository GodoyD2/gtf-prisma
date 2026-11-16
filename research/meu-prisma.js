/* Meu Prisma · a carteira de quem visita o site, consolidada, dentro do research.
 *
 * Pedido do dono, 16/11/2026: "como as carteiras da casa e dos clientes... pra vc cadastrar seus preços
 * médios e acompanhar ela no dia a dia. Uma espécie de consolidador", e "o consolidador ficaria dentro do
 * research, uma feature". Fica escondido atrás de ?beta=1 até ele liberar (o app.js só registra a tela com
 * a chave ligada neste navegador).
 *
 * Primeira fatia: cadastro de posição (quantidade e preço médio), a tabela com a cotação do dia (os mesmos
 * marcadores data-vp/data-vds que o app.js atualiza no pregão), três números de resumo e a cópia de
 * segurança em arquivo. A carteira mora neste navegador (localStorage); a conta com login vem depois, num
 * projeto Supabase separado do da casa, para nenhuma conta do público chegar perto da carteira de cliente.
 *
 * O que fica guardado são os lançamentos, não a posição: "saldo" (a posição que a pessoa já tinha, ou o
 * ajuste de uma linha), "compra" e "venda". A posição sai deles com a convenção do Prisma interno
 * (app/js/engine.js): preço médio é média ponderada, venda não mexe no preço médio, custos entram no
 * preço médio na compra e saem do resultado na venda.
 *
 * Fora desta fatia, e por quê: FIIs e ETFs (o pacote do site só tem as 254 ações, units e BDRs); desdobramento
 * e grupamento (o pacote não traz evento societário, e sem isso quantidade x preço mostra perda falsa: trava o
 * lançamento, não o teste); proventos, agenda, prisma da carteira e composição (próxima fatia).
 */
(function () {
  'use strict';

  const CHAVE = 'prisma.site.meu-prisma';
  const VERSAO = 1;
  const TIPOS = new Set(['saldo', 'compra', 'venda']);

  /*
   * Número digitado no padrão daqui ou no de lá: "1.234,56", "1234.56", "1,5", "R$ 12,30"; "1.000" é mil
   * (ponto seguido de três dígitos é milhar). O mesmo critério do lerNumero do Prisma interno (app/js/fmt.js).
   */
  function lerNumero(texto) {
    if (typeof texto === 'number') return texto;
    let limpo = String(texto || '').replace(/[R$\s%]/g, '').trim();
    if (!limpo) return NaN;
    const temVirgula = limpo.includes(',');
    const temPonto = limpo.includes('.');
    if (temVirgula && temPonto) limpo = limpo.replace(/\./g, '').replace(',', '.');
    else if (temVirgula) limpo = limpo.replace(',', '.');
    else if (temPonto && /\.\d{3}(\D|$)/.test(limpo)) limpo = limpo.replace(/\./g, '');
    const v = Number(limpo);
    return Number.isFinite(v) ? v : NaN;
  }

  /** Lançamento válido ou null (arquivo de cópia e o que estava guardado passam pelo mesmo crivo). */
  function lancamento(x, n) {
    if (!x || typeof x !== 'object') return null;
    const t = String(x.t || '').trim().toUpperCase();
    const qtd = Number(x.qtd);
    const preco = Number(x.preco);
    const data = typeof x.data === 'string' ? x.data : '';
    if (!/^[A-Z0-9]{4,7}$/.test(t) || !TIPOS.has(x.tipo)) return null;
    if (!Number.isFinite(qtd) || qtd <= 0 || !Number.isFinite(preco) || preco < 0) return null;
    if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null;
    if (x.tipo !== 'venda' && preco <= 0) return null;
    return { n: Number.isInteger(x.n) ? x.n : n, t, tipo: x.tipo, data, qtd, preco, ...(Number(x.custos) > 0 ? { custos: Number(x.custos) } : {}) };
  }
  function carteiraValida(c) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.movimentos)) return null;
    const movimentos = [];
    for (let i = 0; i < c.movimentos.length; i++) {
      const m = lancamento(c.movimentos[i], i + 1);
      if (!m) return null;
      movimentos.push(m);
    }
    const n = Math.max(0, ...movimentos.map((m) => m.n));
    const nome = limparNome(c.nome);
    return { v: VERSAO, n, movimentos, ...(nome ? { nome } : {}) };
  }
  /** Nome que a pessoa deu à carteira: uma linha, até 40 letras. */
  const limparNome = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 40) : '');
  const vazia = () => ({ v: VERSAO, n: 0, movimentos: [] });

  /*
   * Guardar e ler de volta: navegador em modo privado ou sem espaço recusa calado, e a pessoa acharia que
   * a carteira está salva. O que não passar no crivo não é apagado: vai para a chave .ilegivel.
   */
  let problema = null; // 'sem-armazenamento' | 'ilegivel'
  function ler() {
    let bruto;
    try { bruto = localStorage.getItem(CHAVE); } catch (e) { problema = 'sem-armazenamento'; return vazia(); }
    if (!bruto) return vazia();
    let c = null;
    try { c = carteiraValida(JSON.parse(bruto)); } catch (e) { c = null; }
    if (c) return c;
    try { localStorage.setItem(`${CHAVE}.ilegivel`, bruto); localStorage.removeItem(CHAVE); } catch (e) { /* fica como estava */ }
    problema = 'ilegivel';
    return vazia();
  }
  function gravar(c) {
    const txt = JSON.stringify(c);
    try {
      localStorage.setItem(CHAVE, txt);
      if (localStorage.getItem(CHAVE) !== txt) throw new Error('não leu de volta');
      if (problema === 'sem-armazenamento') problema = null;
      return true;
    } catch (e) { problema = 'sem-armazenamento'; return false; }
  }

  /** A posição de cada ativo, dos lançamentos em ordem de data (o "já tinha", sem data, vem primeiro). */
  function posicoes(movs) {
    const m = new Map();
    const ordem = [...movs].sort((a, b) => (a.data || '').localeCompare(b.data || '') || a.n - b.n);
    for (const x of ordem) {
      const p = m.get(x.t) || { t: x.t, qtd: 0, pm: 0, realizado: 0 };
      if (x.tipo === 'saldo') { p.qtd = x.qtd; p.pm = x.preco; }
      else if (x.tipo === 'compra') {
        const custo = p.qtd * p.pm + x.qtd * x.preco + (x.custos || 0);
        p.qtd += x.qtd;
        p.pm = custo / p.qtd;
      } else if (x.tipo === 'venda') {
        const q = Math.min(x.qtd, p.qtd);
        p.realizado += q * (x.preco - p.pm) - (x.custos || 0);
        p.qtd -= q;
        if (p.qtd < 1e-6) { p.qtd = 0; p.pm = 0; }
      }
      m.set(x.t, p);
    }
    return [...m.values()].filter((p) => p.qtd > 0);
  }

  window.MeuPrisma = function (S) {
    const { P, G, $, fin, esc, num, brl, pct, deltaS, cls, css, dataBr, EMP, logo, empCel, linkAcao, pro, aoSair, avisar, acharEmpresas, rotuloPreco, inicioDaJanela } = S;

    let cart = vazia();
    let editando = null; // ticker da linha aberta para edição

    // Nome da carteira (pedido do dono, 16/11/2026: "é possível trocar o nome da sua carteira?"): quem
    // não escolhe fica com o padrão; vai no título, no gráfico e na cópia em arquivo.
    const NOME_PADRAO = 'Sua carteira';
    const nomeDaCarteira = () => cart.nome || NOME_PADRAO;

    /*
     * Gráfico "Sua carteira contra os índices" (pedido do dono, 16/11/2026: "não tem gráfico? da sua carteira,
     * pra comparar com benchmarks"). Sem a data de cada compra não há rentabilidade das compras; o que dá
     * para mostrar desde o primeiro dia é a carteira de hoje no passado: as mesmas quantidades desde o
     * começo do período, cada ação com os proventos reinvestidos nela (o `pv` do pacote, data-com e valor na
     * escala de hoje, como a série de preço). Sem os proventos a carteira perderia para Ibovespa, IDIV e CDI,
     * que já os levam: o ITUB4 de 12 meses dá 7,7% só no preço e 16,4% com eles.
     */
    const FAIXAS_MP = ['1M', '6M', '1A', '3A'];
    const BENCH_MP = [['BOVA11', '--tinta-4'], ['CDI', '--e4'], ['DIVO11', '--e1'], ['SMAL11', '--e3'], ['IVVB11', '--e5']];
    let faixa = '1A';
    const benchLigado = new Set(['BOVA11', 'CDI']);
    let pararGrafico = null;

    const hoje = () => P.hoje || new Date().toISOString().slice(0, 10);
    const precoDe = (t) => (EMP[t] && fin(EMP[t].preco) && EMP[t].preco > 0 ? EMP[t].preco : null);
    const brlS = (v) => (fin(v) ? `<span class="${cls(v)}">${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${brl(Math.abs(v))}</span>` : '—');

    /** Posições com o preço do dia, as cotadas antes (por valor), as que saíram da cobertura no fim. */
    function montarLinhas() {
      const pos = posicoes(cart.movimentos).map((p) => {
        const preco = precoDe(p.t);
        const d1 = EMP[p.t]?.ret?.d1;
        const valor = preco ? p.qtd * preco : null;
        return { ...p, preco, d1: fin(d1) ? d1 : null, valor, custo: p.qtd * p.pm, dia: valor && fin(d1) ? valor - valor / (1 + d1) : null };
      });
      const total = pos.reduce((s, p) => s + (p.valor || 0), 0);
      pos.forEach((p) => { p.peso = p.valor && total > 0 ? p.valor / total : null; });
      return pos.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || a.t.localeCompare(b.t));
    }
    function resumoDe(pos) {
      const cot = pos.filter((p) => p.valor);
      const valor = cot.reduce((s, p) => s + p.valor, 0);
      const custo = cot.reduce((s, p) => s + p.custo, 0);
      const dia = cot.reduce((s, p) => s + (p.dia || 0), 0);
      return {
        valor, custo, dia,
        diaPct: valor - dia > 0 ? dia / (valor - dia) : null,
        res: valor - custo,
        resPct: custo > 0 ? valor / custo - 1 : null,
        semPreco: pos.length - cot.length,
      };
    }

    /* ------------------------------------------------------------ gráfico contra os índices */
    /** O pacote tem os proventos da janela? (o `pv` entrou em 16/11/2026; um pacote antigo não tem.) */
    const temProventos = () => Object.values(EMP).some((e) => Array.isArray(e.pv));

    /**
     * Retorno acumulado da carteira de hoje desde o índice k0 de P.datas: cada ação vira um índice de
     * retorno total (provento somado ao preço no pregão seguinte à data-com, a data ex) e pesa pela
     * quantidade de hoje vezes o preço do começo. Quem não tinha preço no começo fica fora, e é dito.
     */
    function retornoDaCarteira(pos, k0) {
      const datas = P.datas || [];
      const fim = datas.length - 1;
      const dentro = [];
      const fora = [];
      for (const p of pos) {
        if (!p.preco) continue;
        const s = P.series?.[p.t];
        if (!s || !fin(s[k0]) || s[k0] <= 0) { fora.push(p.t); continue; }
        const pv = Array.isArray(EMP[p.t]?.pv) ? EMP[p.t].pv : [];
        let j = 0;
        while (j < pv.length && pv[j][0] < datas[k0]) j++;
        dentro.push({ q: p.qtd * s[k0], s, pv, j, idx: 1 });
      }
      if (!dentro.length || fim <= k0) return { valores: null, fora };
      const base = dentro.reduce((t, x) => t + x.q, 0);
      const valores = [0];
      for (let d = k0 + 1; d <= fim; d++) {
        let v = 0;
        for (const x of dentro) {
          let div = 0;
          while (x.j < x.pv.length && x.pv[x.j][0] < datas[d]) { div += x.pv[x.j][1]; x.j++; }
          const a = x.s[d - 1]; const b = x.s[d];
          if (fin(a) && a > 0 && fin(b)) x.idx *= (b + div) / a;
          v += x.q * x.idx;
        }
        valores.push(v / base - 1);
      }
      return { valores, fora };
    }

    const graficoHtml = () => `<div class="card mp-graf-card">
        <div class="card-cab"><div><h3 class="card-titulo">${esc(nomeDaCarteira())} contra os índices</h3><p class="card-sub">As quantidades de hoje desde o começo do período, com os proventos reinvestidos. A rentabilidade das suas compras depende de quando você comprou.</p></div>
          <div class="seg" id="mp-faixas" role="group" aria-label="Período">${FAIXAS_MP.map((f) => `<button type="button" data-faixa="${f}" class="${f === faixa ? 'on' : ''}">${f}</button>`).join('')}</div></div>
        <div class="card-corpo">
          <div class="mp-bench" role="group" aria-label="Índices no gráfico">${BENCH_MP.filter(([k]) => P.benchmarks?.[k]).map(([k, cor]) => `<button type="button" class="mp-bench-bt${benchLigado.has(k) ? ' on' : ''}" data-bench="${k}" aria-pressed="${benchLigado.has(k)}"><i style="background:var(${cor})"></i>${esc(P.benchmarks[k].nome)}</button>`).join('')}</div>
          <div class="grafico" id="mp-grafico"></div>
          <div class="legenda mp-legenda" id="mp-legenda"></div>
          <p class="mp-graf-nota" id="mp-graf-nota"></p>
        </div>
      </div>`;

    function desenharGrafico() {
      const el = raiz && $('#mp-grafico', raiz);
      if (!el) return;
      pararGrafico?.(); pararGrafico = null;
      const nota = $('#mp-graf-nota', raiz);
      const legenda = $('#mp-legenda', raiz);
      if (!temProventos()) {
        el.innerHTML = '<p class="mudo mp-graf-vazio">O gráfico com proventos chega com o pacote da noite.</p>';
        if (legenda) legenda.innerHTML = '';
        if (nota) nota.textContent = '';
        return;
      }
      const datas = P.datas || [];
      const k0 = inicioDaJanela(faixa);
      const { valores, fora } = retornoDaCarteira(montarLinhas(), k0);
      if (!valores) {
        el.innerHTML = '<p class="mudo mp-graf-vazio">Nenhuma ação da carteira negociava no começo deste período.</p>';
        if (legenda) legenda.innerHTML = '';
        if (nota) nota.textContent = '';
        return;
      }
      const series = [{ nome: nomeDaCarteira(), cor: css('--cobalto'), valores, area: true }];
      for (const [k, cor] of BENCH_MP) {
        const c = P.benchmarks?.[k]?.c;
        if (!benchLigado.has(k) || !c || !fin(c[k0])) continue;
        series.push({ nome: P.benchmarks[k].nome, cor: css(cor), valores: c.slice(k0).map((v) => (fin(v) ? v / c[k0] - 1 : null)), tracejada: k === 'CDI' });
      }
      pararGrafico = G.linha(el, { datas: datas.slice(k0), series, altura: 280, fmtY: (x) => pct(x, 0, true), fmtDica: (x) => pct(x, 2, true) });
      const ultimo = (arr) => { for (let i = arr.length - 1; i >= 0; i--) if (fin(arr[i])) return arr[i]; return null; };
      if (legenda) legenda.innerHTML = series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)} <b class="${cls(ultimo(s.valores))}">${pct(ultimo(s.valores), 1, true)}</b></span>`).join('');
      if (nota) nota.textContent = `De ${dataBr(datas[k0])} a ${dataBr(datas[datas.length - 1])}, nos fechamentos.${fora.length ? ` ${fora.join(', ')} ${fora.length === 1 ? 'não negociava' : 'não negociavam'} no começo do período e ${fora.length === 1 ? 'fica' : 'ficam'} fora da conta.` : ''}`;
    }

    /* ------------------------------------------------------------ desenho */
    const avisoHtml = () => (problema === 'sem-armazenamento'
      ? '<div class="mp-aviso">Este navegador não deixou guardar a carteira (modo privado ou sem espaço). O que você lançar some ao fechar a aba: baixe uma cópia antes de sair.</div>'
      : problema === 'ilegivel'
        ? '<div class="mp-aviso">A carteira guardada neste navegador não pôde ser lida e foi posta de lado, sem apagar. Se você tem uma cópia em arquivo, restaure por ela.</div>'
        : '');

    const formHtml = (primeira) => `<form class="mp-form" id="mp-form" autocomplete="off" novalidate>
        <div class="mp-campo mp-campo-ativo"><label for="mp-ativo">Ativo</label><input class="mp-entrada" id="mp-ativo" placeholder="ITUB4 ou Itaú" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-autocomplete="list" aria-controls="mp-sug"><div class="mp-sug" id="mp-sug" role="listbox" hidden></div></div>
        <div class="mp-campo"><label for="mp-qtd">Quantidade</label><input class="mp-entrada" id="mp-qtd" inputmode="numeric" placeholder="100"></div>
        <div class="mp-campo"><label for="mp-pm">Preço médio</label><input class="mp-entrada" id="mp-pm" inputmode="decimal" placeholder="R$ 32,50"></div>
        <button class="btn btn-cobalto mp-add" type="submit">${primeira ? 'Começar a carteira' : 'Adicionar'}</button>
        <p class="mp-erro" id="mp-erro" role="alert"></p>
      </form>`;

    function resumoHtml(r) {
      return `<div class="mp-resumo">
        <div class="card mp-num"><span class="mp-rot">Patrimônio</span><b>${brl(r.valor)}</b><span class="mp-sub">Custo de ${brl(r.custo)}${r.semPreco ? `; ${r.semPreco === 1 ? 'um ativo sem cotação fica' : `${r.semPreco} ativos sem cotação ficam`} fora da soma` : ''}</span></div>
        <div class="card mp-num"><span class="mp-rot">Variação no dia</span><b class="${cls(r.dia)}">${brlS(r.dia)}</b><span class="mp-sub">${fin(r.diaPct) ? `${deltaS(r.diaPct, 2)} · ` : ''}<span data-vq>${esc(rotuloPreco())}</span></span></div>
        <div class="card mp-num"><span class="mp-rot">Resultado</span><b class="${cls(r.res)}">${brlS(r.res)}</b><span class="mp-sub">${fin(r.resPct) ? `${deltaS(r.resPct, 2)} sobre o preço médio` : 'Sobre o preço médio'}</span></div>
      </div>`;
    }

    function linhaHtml(p) {
      const e = EMP[p.t];
      const ativo = e ? `<a class="mp-emp" href="${linkAcao(p.t)}">${empCel(e)}</a>` : `<span class="emp">${logo(p.t, 's')}<span class="emp-txt"><span class="emp-t">${esc(p.t)}</span><span class="emp-n">fora da cobertura do Prisma</span></span></span>`;
      const acoes = `<td class="mp-acoes"><button class="mp-icone" type="button" data-editar="${p.t}" aria-label="Editar ${p.t}" title="Editar">✎</button><button class="mp-icone" type="button" data-remover="${p.t}" aria-label="Tirar ${p.t} da carteira" title="Tirar da carteira">×</button></td>`;
      // As classes mp-c-* montam o cartão do celular (meu-prisma.css); os marcadores data-vp/data-vds ficam
      // num span, porque o app.js troca o conteúdo inteiro do elemento marcado.
      if (editando === p.t) {
        return `<tr class="mp-editando" data-linha="${p.t}"><td class="mp-c-ativo">${ativo}</td>
          <td class="num mp-c-qtd"><label class="mp-so-cel" for="mp-ed-qtd">Quantidade</label><input class="mp-entrada mp-mini" id="mp-ed-qtd" inputmode="numeric" value="${esc(num(p.qtd, 0))}" aria-label="Quantidade de ${p.t}"></td>
          <td class="num mp-c-pm"><label class="mp-so-cel" for="mp-ed-pm">Preço médio</label><input class="mp-entrada mp-mini" id="mp-ed-pm" inputmode="decimal" value="${esc(num(p.pm, 2))}" aria-label="Preço médio de ${p.t}"></td>
          <td class="num mp-c-nota" colspan="5"><span class="mp-ed-nota">Vale a posição de hoje: quantidade e preço médio como estão na corretora.</span></td>
          <td class="mp-acoes"><button class="btn mp-btn-p btn-cobalto" type="button" data-salvar="${p.t}">Salvar</button><button class="btn mp-btn-p" type="button" data-cancelar>Cancelar</button></td></tr>`;
      }
      const qtdPm = `${num(p.qtd, 0)}<span class="mp-so-cel"> ${p.qtd === 1 ? 'ação' : 'ações'} · <span class="mp-nw">preço médio ${brl(p.pm)}</span></span>`;
      if (!p.preco) {
        return `<tr class="mp-sem-preco" data-linha="${p.t}"><td class="mp-c-ativo">${ativo}</td><td class="num mp-c-qtd">${qtdPm}</td><td class="num mp-c-pm">${brl(p.pm)}</td><td class="num mudo mp-c-nota" colspan="5">Sem cotação no Prisma: fica fora da soma</td>${acoes}</tr>`;
      }
      return `<tr data-linha="${p.t}"><td class="mp-c-ativo">${ativo}</td>
        <td class="num mp-c-qtd">${qtdPm}</td>
        <td class="num mp-c-pm">${brl(p.pm)}</td>
        <td class="num mp-c-cot"><span data-vp="${p.t}">${brl(p.preco)}</span></td>
        <td class="num mp-c-dia"><span class="mp-so-cel">Dia </span><span data-vds="${p.t}">${deltaS(p.d1, 2)}</span></td>
        <td class="num mp-c-valor"><b>${brl(p.valor)}</b></td>
        <td class="num mp-c-peso">${pct(p.peso, 1)}</td>
        <td class="num mp-c-res"><span class="mp-res">${deltaS(p.pm > 0 ? p.preco / p.pm - 1 : null, 1)}<small>${brlS(p.valor - p.custo)}</small></span></td>
        ${acoes}</tr>`;
    }

    function tabelaHtml(pos) {
      return `<div class="card mp-tabela-card">
        <div class="card-cab"><div><h3 class="card-titulo">Posições</h3><p class="card-sub">Quantidade e preço médio que você lançou, com a cotação do dia</p></div></div>
        <div class="card-corpo">${formHtml(false)}</div>
        <div class="tabela-envolve"><table class="tabela mp-tabela"><thead><tr><th>Ativo</th><th class="num">Quantidade</th><th class="num">Preço médio</th><th class="num">Cotação</th><th class="num">Dia</th><th class="num">Valor</th><th class="num">Peso</th><th class="num">Resultado</th><th></th></tr></thead>
        <tbody id="mp-linhas">${pos.map(linhaHtml).join('')}</tbody></table></div>
      </div>`;
    }

    const copiaHtml = () => `<div class="mp-copia">
        <p>A carteira fica guardada neste navegador. O login, para ver no celular e no computador, vem com as assinaturas; até lá, guarde uma cópia.</p>
        <div class="mp-copia-bts"><button class="btn" type="button" data-baixar-copia>Baixar cópia</button><button class="btn" type="button" data-restaurar-copia>Restaurar cópia</button><input type="file" id="mp-arquivo" accept="application/json,.json" hidden></div>
      </div>`;

    function corpoHtml() {
      const pos = montarLinhas();
      if (!pos.length) {
        return `${avisoHtml()}<div class="card mp-vazio">
          <h3>Comece pela posição que você já tem</h3>
          <p>Lance cada ação ou BDR com a quantidade e o preço médio que a corretora mostra. Daí em diante a carteira anda com a cotação do dia.</p>
          ${formHtml(true)}
          <p class="mp-nota">Por enquanto entram as ${Object.keys(EMP).length} ações, units e BDRs que o Prisma cobre. FIIs e ETFs vêm depois.</p>
        </div>${copiaHtml()}`;
      }
      return `${avisoHtml()}<div id="mp-resumo-box">${resumoHtml(resumoDe(pos))}</div>${graficoHtml()}${tabelaHtml(pos)}${copiaHtml()}`;
    }

    const html = () => `<div class="wrap mp">
      <div class="pag-cab"><div><p class="sobre">Meu Prisma <span class="mp-beta">beta</span></p><h1 class="pag-titulo mp-titulo" id="mp-titulo">${esc(NOME_PADRAO)}</h1><p class="pag-sub">A quantidade e o preço médio de cada ação, com a cotação do dia. A recomendação da equipe e a leitura do Sistema de valor entram em cada papel na próxima etapa.</p></div></div>
      ${pro('<div id="mp-raiz"></div>', 'Meu Prisma é dos assinantes', 'Cadastre a sua carteira e acompanhe com o research da The Link nos planos Investidor e Pro.')}
    </div>`;

    /* ------------------------------------------------------------ ações */
    let raiz = null;
    function desenhar() {
      if (!raiz) return;
      pararGrafico?.(); pararGrafico = null;
      raiz.innerHTML = corpoHtml();
      pintarNome();
      desenharGrafico();
    }

    /* O título da página é o nome da carteira, com o lápis para trocar (fora do #mp-raiz, no cabeçalho). */
    function pintarNome() {
      const t = document.getElementById('mp-titulo');
      if (!t) return;
      t.innerHTML = `<span class="mp-nome">${esc(nomeDaCarteira())}</span><button class="mp-icone mp-renomear" type="button" data-renomear aria-label="Trocar o nome da carteira" title="Trocar o nome">✎</button>`;
    }
    function abrirNome() {
      const t = document.getElementById('mp-titulo');
      if (!t) return;
      t.innerHTML = `<input class="mp-entrada mp-nome-campo" id="mp-nome-campo" maxlength="40" value="${esc(cart.nome || '')}" placeholder="${esc(NOME_PADRAO)}" aria-label="Nome da carteira" autocomplete="off"><span class="mp-nome-bts"><button class="btn btn-cobalto mp-btn-p" type="button" data-nome-salvar>Salvar</button><button class="btn mp-btn-p" type="button" data-nome-cancelar>Cancelar</button></span>`;
      const c = document.getElementById('mp-nome-campo');
      c?.focus(); c?.select();
    }
    function salvarNome() {
      const v = limparNome(document.getElementById('mp-nome-campo')?.value);
      const novo = { ...cart };
      if (v && v !== NOME_PADRAO) novo.nome = v; else delete novo.nome;
      const ok = gravar(novo);
      cart = novo;
      desenhar();
      avisar(!ok ? 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.' : novo.nome ? `A carteira agora se chama ${novo.nome}.` : 'A carteira voltou ao nome padrão.');
    }
    /** Cotação nova do pregão: refaz o resumo e as linhas, sem mexer no formulário nem na linha aberta. */
    function aoPreco() {
      if (!raiz || editando) return;
      const pos = montarLinhas();
      const caixa = $('#mp-resumo-box', raiz);
      const corpo = $('#mp-linhas', raiz);
      if (caixa) caixa.innerHTML = resumoHtml(resumoDe(pos));
      if (corpo) corpo.innerHTML = pos.map(linhaHtml).join('');
    }
    function salvar(novo, mensagem) {
      const ok = gravar(novo);
      cart = novo;
      editando = null;
      desenhar();
      if (mensagem) avisar(ok ? mensagem : 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.');
    }
    const proximo = () => cart.n + 1;
    const lancar = (m) => ({ ...cart, n: m.n, movimentos: [...cart.movimentos, m] });

    /** O ticker digitado: o da lista, o código exato ou o fracionário (ITUB4F é ITUB4). */
    function tickerDe(txt) {
      const t = String(txt || '').trim().toUpperCase().replace(/\s+/g, '');
      if (EMP[t]) return t;
      if (/F$/.test(t) && EMP[t.slice(0, -1)]) return t.slice(0, -1);
      return null;
    }
    function erroDoTicker(txt) {
      const t = String(txt || '').trim().toUpperCase();
      if (!t) return 'Escolha o ativo.';
      if (/^[A-Z]{4}1[1-3]$/.test(t)) return `${t} parece FII ou ETF. Por enquanto entram as ações, units e BDRs que o Prisma cobre.`;
      return `${t} não está entre as ações e BDRs que o Prisma cobre. Escolha na lista.`;
    }

    let sugestoes = [];
    let sel = -1;
    function mostrarSugestoes(q) {
      const caixa = $('#mp-sug', raiz);
      if (!caixa) return;
      const txt = String(q || '').trim();
      sugestoes = txt ? acharEmpresas(txt, 6) : [];
      sel = sugestoes.length ? 0 : -1;
      if (!sugestoes.length) { caixa.hidden = true; caixa.innerHTML = ''; return; }
      caixa.innerHTML = sugestoes.map((e, i) => `<button type="button" role="option" class="mp-sug-item${i === sel ? ' on' : ''}" data-escolher="${e.t}">${empCel(e)}<span class="tn">${brl(e.preco)}</span></button>`).join('');
      caixa.hidden = false;
    }
    function marcarSugestao() { $$sug().forEach((b, i) => b.classList.toggle('on', i === sel)); }
    const $$sug = () => [...(raiz?.querySelectorAll('.mp-sug-item') || [])];
    function escolher(t) {
      const campo = $('#mp-ativo', raiz);
      if (campo) campo.value = t;
      const caixa = $('#mp-sug', raiz);
      if (caixa) { caixa.hidden = true; caixa.innerHTML = ''; }
      sugestoes = []; sel = -1;
      $('#mp-qtd', raiz)?.focus();
    }

    function enviar() {
      const erro = (txt) => { const el = $('#mp-erro', raiz); if (el) el.textContent = txt; };
      const txtAtivo = $('#mp-ativo', raiz)?.value;
      const t = tickerDe(txtAtivo);
      if (!t) return erro(erroDoTicker(txtAtivo));
      const qtd = lerNumero($('#mp-qtd', raiz)?.value);
      if (!fin(qtd) || qtd <= 0) return erro('Quantidade: um número maior que zero.');
      if (!Number.isInteger(qtd)) return erro('Quantidade: um número inteiro de ações.');
      const pm = lerNumero($('#mp-pm', raiz)?.value);
      if (!fin(pm) || pm <= 0) return erro('Preço médio: o valor em reais, como 32,50.');
      const ref = precoDe(t);
      // Preço médio a mais de 20 vezes a cotação (ou um vigésimo dela) é quase sempre vírgula no lugar errado.
      if (ref && (pm > ref * 20 || pm < ref / 20) && !$('#mp-form', raiz)?.dataset.confirmado) {
        $('#mp-form', raiz).dataset.confirmado = '1';
        return erro(`Preço médio de ${brl(pm)} contra cotação de ${brl(ref)}. Se está certo, clique de novo.`);
      }
      const jaTem = posicoes(cart.movimentos).some((p) => p.t === t);
      const n = proximo();
      const m = jaTem ? { n, t, tipo: 'compra', data: hoje(), qtd, preco: pm } : { n, t, tipo: 'saldo', data: '', qtd, preco: pm };
      const novo = lancar(m);
      const depois = posicoes(novo.movimentos).find((p) => p.t === t);
      salvar(novo, jaTem
        ? `${t} já estava na carteira: somei ${num(qtd, 0)} e o preço médio foi para ${brl(depois?.pm)}.`
        : `${t} entrou na carteira.`);
      setTimeout(() => $('#mp-ativo', raiz)?.focus(), 30);
    }

    function salvarEdicao(t) {
      const qtd = lerNumero($('#mp-ed-qtd', raiz)?.value);
      const pm = lerNumero($('#mp-ed-pm', raiz)?.value);
      if (!fin(qtd) || qtd <= 0 || !Number.isInteger(qtd)) { avisar('Quantidade: um número inteiro maior que zero.'); return; }
      if (!fin(pm) || pm <= 0) { avisar('Preço médio: o valor em reais, como 32,50.'); return; }
      // A edição corrige a posição: troca os lançamentos do ativo por um saldo sem data ("já tinha"). Somar
      // um ajuste datado deixava o saldo errado de antes valendo para o passado (provento de data-com antiga
      // sairia sobre a quantidade digitada errado).
      const n = proximo();
      salvar({ ...cart, n, movimentos: [...cart.movimentos.filter((m) => m.t !== t), { n, t, tipo: 'saldo', data: '', qtd, preco: pm }] }, `${t} atualizado.`);
    }
    function remover(t) {
      if (!window.confirm(`Tirar ${t} da carteira? Os lançamentos dele saem junto.`)) return;
      salvar({ ...cart, movimentos: cart.movimentos.filter((m) => m.t !== t) }, `${t} saiu da carteira.`);
    }

    function baixarCopia() {
      const txt = JSON.stringify({ app: 'Prisma by The Link Research', tipo: 'meu-prisma', v: VERSAO, exportadoEm: new Date().toISOString(), ...(cart.nome ? { nome: cart.nome } : {}), movimentos: cart.movimentos }, null, 1);
      const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `meu-prisma-${hoje()}.json` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
    async function restaurarCopia(arquivo) {
      let c = null;
      try { const j = JSON.parse(await arquivo.text()); c = j?.tipo === 'meu-prisma' ? carteiraValida(j) : null; } catch (e) { c = null; }
      if (!c) { avisar('Esse arquivo não é uma cópia do Meu Prisma.'); return; }
      const n = posicoes(c.movimentos).length;
      if (cart.movimentos.length && !window.confirm(`Trocar a carteira deste navegador pela do arquivo (${n} ${n === 1 ? 'ativo' : 'ativos'})?`)) return;
      if (problema === 'ilegivel') problema = null;
      salvar(c, `Cópia restaurada: ${n} ${n === 1 ? 'ativo' : 'ativos'}.`);
    }

    function montar() {
      raiz = document.getElementById('mp-raiz');
      if (!raiz) return;
      problema = null;
      cart = ler();
      editando = null;
      desenhar();

      // O cabeçalho, com o nome da carteira, fica fora do #mp-raiz; nasce de novo a cada visita, com os ouvintes.
      const cab = raiz.closest('.mp')?.querySelector('.pag-cab');
      cab?.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-renomear]')) abrirNome();
        else if (ev.target.closest('[data-nome-salvar]')) salvarNome();
        else if (ev.target.closest('[data-nome-cancelar]')) pintarNome();
      });
      cab?.addEventListener('keydown', (ev) => {
        if (ev.target.id !== 'mp-nome-campo') return;
        if (ev.key === 'Enter') { ev.preventDefault(); salvarNome(); }
        else if (ev.key === 'Escape') pintarNome();
      });

      raiz.addEventListener('submit', (ev) => { if (ev.target.id === 'mp-form') { ev.preventDefault(); enviar(); } });
      raiz.addEventListener('input', (ev) => {
        if (ev.target.id === 'mp-ativo') mostrarSugestoes(ev.target.value);
        if (ev.target.closest('#mp-form')) { const f = $('#mp-form', raiz); if (f) delete f.dataset.confirmado; const er = $('#mp-erro', raiz); if (er) er.textContent = ''; }
      });
      raiz.addEventListener('keydown', (ev) => {
        if (ev.target.id === 'mp-ativo' && sugestoes.length) {
          if (ev.key === 'ArrowDown') { sel = Math.min(sugestoes.length - 1, sel + 1); marcarSugestao(); ev.preventDefault(); }
          else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); marcarSugestao(); ev.preventDefault(); }
          else if (ev.key === 'Enter' && sel >= 0) { escolher(sugestoes[sel].t); ev.preventDefault(); }
          else if (ev.key === 'Escape') { const c = $('#mp-sug', raiz); if (c) { c.hidden = true; c.innerHTML = ''; } sugestoes = []; sel = -1; }
        }
        if (editando && ev.target.closest('.mp-editando')) {
          if (ev.key === 'Enter') { salvarEdicao(editando); ev.preventDefault(); }
          else if (ev.key === 'Escape') { editando = null; desenhar(); }
        }
      });
      raiz.addEventListener('click', (ev) => {
        const f = ev.target.closest('[data-faixa]');
        if (f) {
          faixa = f.dataset.faixa;
          raiz.querySelectorAll('[data-faixa]').forEach((x) => x.classList.toggle('on', x === f));
          desenharGrafico();
          return;
        }
        const bb = ev.target.closest('[data-bench]');
        if (bb) {
          const k = bb.dataset.bench;
          if (benchLigado.has(k)) benchLigado.delete(k); else benchLigado.add(k);
          bb.classList.toggle('on', benchLigado.has(k)); bb.setAttribute('aria-pressed', benchLigado.has(k));
          desenharGrafico();
          return;
        }
        const b = ev.target.closest('[data-escolher],[data-editar],[data-remover],[data-salvar],[data-cancelar],[data-baixar-copia],[data-restaurar-copia]');
        if (!b) return;
        if (b.dataset.escolher) escolher(b.dataset.escolher);
        else if (b.dataset.editar) { editando = b.dataset.editar; desenhar(); setTimeout(() => $('#mp-ed-qtd', raiz)?.select(), 20); }
        else if (b.dataset.remover) remover(b.dataset.remover);
        else if (b.dataset.salvar) salvarEdicao(b.dataset.salvar);
        else if ('cancelar' in b.dataset) { editando = null; desenhar(); }
        else if ('baixarCopia' in b.dataset) baixarCopia();
        else if ('restaurarCopia' in b.dataset) $('#mp-arquivo', raiz)?.click();
      });
      raiz.addEventListener('change', (ev) => { if (ev.target.id === 'mp-arquivo' && ev.target.files?.[0]) { restaurarCopia(ev.target.files[0]); ev.target.value = ''; } });
      // Fora do campo do ativo, a lista de sugestões fecha.
      const fora = (ev) => { if (raiz && !ev.target.closest?.('.mp-campo-ativo')) { const c = $('#mp-sug', raiz); if (c && !c.hidden) { c.hidden = true; sugestoes = []; sel = -1; } } };
      document.addEventListener('click', fora);
      document.addEventListener('prisma:precos', aoPreco);
      aoSair(() => { document.removeEventListener('click', fora); document.removeEventListener('prisma:precos', aoPreco); pararGrafico?.(); pararGrafico = null; raiz = null; });
    }

    return { titulo: () => 'Meu Prisma', html, montar };
  };
})();
