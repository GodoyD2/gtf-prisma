/* FIIs do site (research/#/fii e #/fii/<TICKER>, desde 24/11/2026). Pedido do dono: "crie também uma sessão completa de
 * FIIs. Com análise. Como tem em ações, como funds explorer."
 *
 * - LISTA E FUNDO: historico/fii/lista.json e historico/fii/<TICKER>.json (scripts/fii-dados.mjs), com os informes da
 *   CVM (patrimônio, valor patrimonial, cotistas, composição do ativo, imóveis e vacância) e os rendimentos da Minha
 *   Carteira; a série de preço é a do site (historico/precos e historico/velas), como nas ações e nos ETFs.
 * - O TIPO (tijolo, papel, fundo de fundos, híbrido) sai da composição do ativo; o segmento do tijolo, do que o fundo
 *   declara à CVM quando é específico, de uma tabela conferida à mão ou do nome dos imóveis (ver o gerador).
 * - A ANÁLISE é leitura dos números do fundo contra os do segmento e do tipo, nunca compra ou venda: a equipe da
 *   The Link Research não cobre FIIs, e o site só põe recomendação onde a equipe escreveu uma.
 * - PREÇO DO DIA: o /api/cotacao-b3 só na página do fundo (o fundo e a tabela dos parecidos), com as travas da página
 *   do ETF (PrismaEtf.vivaValida); a lista fica no fechamento, para não pedir 144 cotações a cada visita.
 *
 * Sem export: carrega como script comum e deixa tudo em PrismaFii. As contas do gerador são testadas em
 * tests/fii-dados.test.mjs; as daqui, em tests/fii-site.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const VIVO_MS = 5 * 60000;
  const TIPO = { tijolo: 'Tijolo', papel: 'Papel', fof: 'Fundo de fundos', hibrido: 'Híbrido', desenv: 'Desenvolvimento' };
  const TIPO_PLURAL = { tijolo: 'fundos de tijolo', papel: 'fundos de papel', fof: 'fundos de fundos', hibrido: 'fundos híbridos', desenv: 'fundos de desenvolvimento' };
  const ORDEM_TIPO = ['tijolo', 'papel', 'fof', 'hibrido', 'desenv'];
  const EXPLICA_TIPO = {
    tijolo: 'imóveis prontos para renda, aluguel no caixa',
    papel: 'CRI e outros títulos de crédito imobiliário',
    fof: 'cotas de outros fundos imobiliários',
    hibrido: 'imóveis, crédito e cotas de outros fundos, nenhum com 60% ou mais',
    desenv: 'terrenos, obras e imóveis para venda',
  };
  const E = () => raiz.PrismaEtf || {};

  /* ------------------------------------------------------------ lista */
  let lista = null; let pedidoLista = null;
  const aoChegarLista = [];
  const lerArquivo = (url) => fetch(url).then((r) => (r.ok ? r.text() : null))
    .then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  function carregarLista() {
    if (lista) return Promise.resolve(lista);
    if (!pedidoLista) {
      pedidoLista = lerArquivo('/historico/fii/lista.json').then((l) => {
        pedidoLista = null;
        if (l && Array.isArray(l.fiis) && l.fiis.length) { lista = l; aoChegarLista.splice(0).forEach((cb) => { try { cb(l); } catch (e) { /* nada */ } }); }
        return lista;
      });
    }
    return pedidoLista;
  }
  const aoChegar = (f) => { if (lista) f(lista); else aoChegarLista.push(f); };
  const daLista = (t) => (lista?.fiis || []).find((f) => f.t === String(t || '').toUpperCase()) || null;
  const detalhes = new Map();
  const carregarFundo = (t) => {
    if (!detalhes.has(t)) detalhes.set(t, lerArquivo(`/historico/fii/${encodeURIComponent(t)}.json`).then((d) => { if (!d) detalhes.delete(t); return d; }));
    return detalhes.get(t);
  };

  /* ------------------------------------------------------------ contas sem tela */
  /**
   * Os FIIs que casam com o texto da busca: código igual (exata), código que começa, nome que começa, nome que contém,
   * segmento; no empate, os mais negociados. "fii", "fiis" e "fundos imobiliarios" trazem os mais negociados.
   */
  function achar(q, n = 6, fiis = lista?.fiis || []) {
    const t = norm(q).trim().replace(/\s+/g, ' ');
    if (!t || !fiis.length) return [];
    if (/^fiis?$/.test(t) || (t.length >= 6 && 'fundos imobiliarios'.startsWith(t))) return fiis.slice(0, n).map((f) => ({ ...f, exata: true }));
    const nota = (f) => {
      const tk = norm(f.t); const nome = norm(f.n);
      if (tk === t || tk.slice(0, 4) === t && t.length === 4) return tk === t ? 0 : 1;
      if (tk.startsWith(t)) return 1;
      if (nome.startsWith(t)) return 2;
      if (t.length >= 3 && nome.includes(t)) return 3;
      if (t.length >= 4 && norm(f.seg).includes(t)) return 4;
      return null;
    };
    return fiis.map((f) => ({ f, k: nota(f) })).filter((x) => x.k !== null)
      .sort((a, b) => a.k - b.k || (b.f.giro || 0) - (a.f.giro || 0)).slice(0, n)
      .map((x) => ({ ...x.f, exata: x.k === 0 }));
  }
  /** Mediana de uma lista de números (os que não são número ficam fora). */
  function mediana(arr) { const a = arr.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  /** O valor no percentil p (0 a 1) de uma lista, por interpolação. */
  function quantil(arr, p) { const a = arr.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const i = (a.length - 1) * p; const lo = Math.floor(i); const hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); }
  /** Os fundos para comparar com um: os do mesmo segmento quando são pelo menos cinco; senão, os do mesmo tipo. */
  function pares(f, fiis) {
    const seg = fiis.filter((x) => x.seg && x.seg === f.seg);
    if (seg.length >= 5) return { lista: seg, nome: f.seg === 'Recebíveis' ? 'fundos de recebíveis' : f.seg === 'Fundo de fundos' ? 'fundos de fundos' : f.seg === 'Híbrido' ? 'fundos híbridos' : `fundos de ${f.seg.toLowerCase()}`, porSegmento: true };
    return { lista: fiis.filter((x) => x.tipo && x.tipo === f.tipo), nome: TIPO_PLURAL[f.tipo] || 'fundos', porSegmento: false };
  }
  /**
   * Rendimentos acumulados por pregão: acc[k] é a soma dos que têm data com ANTES do pregão k (no pregão da data com a
   * cota ainda vale com o rendimento; ele sai do preço no seguinte). Valores e preços na escala de hoje.
   */
  function rendimentosAcumulados(d, rend) {
    const lista = (rend || []).filter(([com, v]) => com && fin(v) && v > 0).map(([com, v]) => [com, v]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const acc = new Array(d.length).fill(0);
    let s = 0; let j = 0;
    for (let k = 0; k < d.length; k++) {
      while (j < lista.length && lista[j][0] < d[k]) { s += lista[j][1]; j++; }
      acc[k] = s;
    }
    return acc;
  }
  /**
   * Retorno com os rendimentos de quem comprou no fechamento do pregão k e olha no pregão j: a cota de j mais o que
   * recebeu no meio (data com de k, inclusive, até j, exclusive), sobre a cota de k. Sem reinvestir: a conta de quem
   * recebe o dinheiro e guarda.
   */
  function retornoTotal(c, acc, k, j) {
    return fin(c[k]) && c[k] > 0 && fin(c[j]) ? (c[j] + acc[j] - acc[k]) / c[k] - 1 : null;
  }
  /** Rendimento de cada pagamento sobre o preço da data com (fração), da série do site. */
  function yieldNaData(com, v, d, c) {
    let lo = 0; let hi = d.length - 1; let r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= com) { r = m; lo = m + 1; } else hi = m - 1; }
    return r >= 0 && fin(c[r]) && c[r] > 0 ? v / c[r] : null;
  }
  /** O primeiro mês inteiro a partir de uma data ('AAAA-MM'): o próprio, se ela é dia 1; senão o seguinte. */
  function primeiroMesCheio(d) {
    if (!d) return null;
    const [a, m, dia] = String(d).slice(0, 10).split('-').map(Number);
    return dia === 1 ? String(d).slice(0, 7) : new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7);
  }
  /** Quantos meses de `de` a `ate` ('AAAA-MM'), os dois contados. */
  function mesesEntre(de, ate) { return (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5, 7)) - Number(de.slice(5, 7)) + 1; }
  /**
   * Agrupa os rendimentos por mês da data com (soma no mês) dos últimos n meses até `ate`, com zero no mês sem pagamento.
   * Mês antes de `mesIni` ('AAAA-MM') fica de fora: antes do histórico do site ou do fundo não é "sem pagamento", é sem dado.
   */
  function porMes(rend, ate, n = 24, mesIni = null) {
    const meses = [];
    const [a, m] = ate.slice(0, 7).split('-').map(Number);
    for (let k = n - 1; k >= 0; k--) { const dt = new Date(Date.UTC(a, m - 1 - k, 1)).toISOString().slice(0, 7); if (!mesIni || dt >= mesIni) meses.push(dt); }
    const soma = new Map(meses.map((x) => [x, 0]));
    for (const [com, v, , tipo] of rend || []) { const k = String(com).slice(0, 7); if (soma.has(k) && tipo !== 'restituicao' && fin(v)) soma.set(k, soma.get(k) + v); }
    // O mês corrente sem pagamento ainda não acabou (a data com costuma ser o último dia útil): sai, em vez de uma barra vazia.
    if (meses.length && !soma.get(meses[meses.length - 1])) { soma.delete(meses[meses.length - 1]); meses.pop(); }
    return { meses, valores: meses.map((x) => soma.get(x)) };
  }

  /* ------------------------------------------------------------ análise (fatos, não recomendação) */
  /**
   * Os itens do Raio-X de um fundo: cada um com o título, o texto e, quando cabe, a régua contra os pares. Só fatos e
   * comparações; o tom é o do número, nunca "compre" ou "venda".
   */
  function analise(f, d, l, fmt) {
    const { pct, num, brl, grande, dataBr, mesAno } = fmt;
    const giroFmt = (v) => (fin(v) && Math.abs(v) < 1e6 ? `R$ ${num(v / 1e3, 0)} mil` : grande(v));
    const itens = [];
    const p = pares(f, l.fiis);
    const doPar = (campo) => p.lista.map((x) => x[campo]);
    const regua = (campo, atual, fm) => {
      const vals = doPar(campo).filter(fin);
      if (vals.length < 5 || !fin(atual)) return null;
      return { min: quantil(vals, 0.05), max: quantil(vals, 0.95), mediana: mediana(vals), atual, fmt: fm };
    };
    const posicao = (campo) => {
      const v = f[campo]; const vals = doPar(campo).filter(fin);
      if (!fin(v) || vals.length < 5) return null;
      return vals.filter((x) => x < v).length / vals.length;
    };

    // Renda
    if (fin(f.dy12) && f.n12) {
      const med = mediana(doPar('dy12'));
      const pos = posicao('dy12');
      const nt = l.ntnb;
      const premio = nt && fin(nt.taxa) ? f.dy12 * 100 - nt.taxa : null;
      itens.push({
        k: 'renda', titulo: 'Renda', valor: pct(f.dy12, 1), rot: 'em 12 meses',
        txt: `${brl(f.rend12, 2)} por cota em ${f.n12} ${f.n12 === 1 ? 'pagamento' : 'pagamentos'} nos últimos 12 meses, ${pct(f.dy12, 1)} sobre o fechamento de ${dataBr(f.ate)}. ${fin(med) ? `A mediana dos ${p.nome} é ${pct(med, 1)}${fin(pos) ? `, e o fundo rende mais que ${pct(pos, 0)} deles` : ''}.` : ''}${fin(premio) ? ` A NTN-B de 10 anos paga IPCA + ${num(nt.taxa, 2)}% (${dataBr(nt.d)}), ${premio >= 0 ? `${num(premio, 1)} ponto${Math.abs(premio) >= 2 ? 's' : ''} abaixo do rendimento do fundo` : `${num(-premio, 1)} ponto${Math.abs(premio) >= 2 ? 's' : ''} acima dele`}; no título do Tesouro a correção pela inflação é garantida, no fundo não.` : ''}`,
        regua: regua('dy12', f.dy12, (x) => pct(x, 1)),
      });
    }
    // Regularidade e tendência
    if (f.n12) {
      const partes = [];
      if (fin(f.meses24)) partes.push(`pagou em ${f.meses24} dos últimos 24 meses`);
      if (fin(f.cv12) && fin(d?.rend?.media12)) partes.push(`os pagamentos de 12 meses ficaram em torno de ${brl(d.rend.media12, 2)}, com ${pct(f.cv12, 0)} de variação`);
      if (fin(f.var12)) partes.push(`a soma de 12 meses está ${f.var12 >= 0 ? `${pct(f.var12, 0)} acima` : `${pct(-f.var12, 0)} abaixo`} da dos 12 anteriores`);
      itens.push({
        k: 'regularidade', titulo: 'Regularidade', valor: fin(f.meses24) ? `${f.meses24}/24` : '—', rot: 'meses com rendimento',
        txt: `${partes.length ? `${partes.join('; ').replace(/^./, (c) => c.toUpperCase())}.` : ''}${f.ultRend ? ` O último, de ${brl(f.ultRend.v, 2)} por cota, teve data com em ${dataBr(f.ultRend.com)}${f.ultRend.pag ? ` e pagamento em ${dataBr(f.ultRend.pag)}` : ''}${fin(f.ultRend.dy) ? ` (${pct(f.ultRend.dy, 2)} sobre o preço daquele dia)` : ''}.` : ''}`,
      });
    }
    // Preço contra o patrimônio
    if (fin(f.pvp)) {
      const med = mediana(doPar('pvp'));
      const hist = (d?.mensal?.pvp || []).slice(-60).filter(fin);
      const medHist = hist.length >= 24 ? mediana(hist) : null;
      const desc = 1 - f.pvp;
      itens.push({
        k: 'preco', titulo: 'Preço e patrimônio', valor: num(f.pvp, 2), rot: 'P/VP',
        txt: `A cota negocia ${desc >= 0 ? `${pct(desc, 0)} abaixo` : `${pct(-desc, 0)} acima`} do valor patrimonial de ${brl(f.vp, 2)} (informe de ${mesAno(f.vpMes)}).${fin(med) ? ` A mediana dos ${p.nome} é ${num(med, 2)}.` : ''}${fin(medHist) ? ` Nos últimos ${Math.round(hist.length / 12)} anos, o P/VP do próprio fundo ficou em ${num(medHist, 2)} na mediana (de ${num(Math.min(...hist), 2)} a ${num(Math.max(...hist), 2)}).` : ''}${f.pvp < 0.4 ? ' É dos maiores descontos da lista: o preço que o mercado paga está muito longe do patrimônio que o fundo declara.' : ''}`,
        regua: regua('pvp', f.pvp, (x) => num(x, 2)),
      });
    }
    // Imóveis (tijolo)
    if (fin(f.vac) && f.nImoveis) {
      const tij = l.fiis.filter((x) => x.tipo === 'tijolo' || x.tipo === 'desenv');
      const medVac = mediana(tij.map((x) => x.vac));
      const hist = (d?.vacHist || []).filter(([, v]) => fin(v));
      const antes = hist.length >= 2 ? hist[hist.length - 2] : null;
      itens.push({
        k: 'imoveis', titulo: 'Imóveis', valor: pct(f.vac, 1), rot: 'vacância física',
        txt: `${f.nImoveis} ${f.nImoveis === 1 ? 'imóvel' : 'imóveis'} para renda; a vacância pela área é de ${pct(f.vac, 1)} no informe de ${dataBr(d?.imoveis?.tri)}${antes ? `, contra ${pct(antes[1], 1)} no trimestre anterior` : ''}.${fin(medVac) ? ` A mediana dos fundos de tijolo é ${pct(medVac, 1)}.` : ''}${fin(f.maiorRec) ? ` O imóvel que mais rende responde por ${pct(f.maiorRec, 0)} da receita do fundo.` : ''}`,
        regua: tij.filter((x) => fin(x.vac)).length >= 5 ? { min: quantil(tij.map((x) => x.vac), 0.05), max: quantil(tij.map((x) => x.vac), 0.95), mediana: medVac, atual: f.vac, fmt: (x) => pct(x, 1) } : null,
      });
    }
    // O que o fundo tem (papel, fundo de fundos, híbrido)
    if (f.mix && f.tipo !== 'tijolo') {
      const m = f.mix;
      const partes = [['em CRI e outros títulos de crédito', m.papel], ['em cotas de outros FIIs', m.fii], ['em imóveis e participações em imóveis', m.imoveis], ['em outros ativos', m.outros]].filter(([, v]) => fin(v) && v >= 0.02).sort((a, b) => b[1] - a[1]);
      itens.push({
        k: 'carteira', titulo: 'O que o fundo tem', valor: TIPO[f.tipo] || '—', rot: 'pela composição',
        txt: `Do que o fundo investe, ${partes.map(([k, v]) => `${pct(v, 0)} ${k}`).join(', ')}${fin(m.caixa) && m.caixa >= 0.02 ? `; o caixa e a renda fixa somam ${pct(m.caixa, 0)} do ativo` : ''} (informe de ${mesAno(d?.ativo?.mes || f.vpMes)}).`,
      });
    }
    // Dívida
    if (fin(f.alav) && f.alav >= 0.05) {
      const pt = d?.ativo?.partes || {};
      const securit = pt.Obrigacoes_Securitizacao_Recebiveis || 0; const aquis = pt.Obrigacoes_Aquisicao_Imoveis || 0;
      const maior = securit >= aquis && securit > 0 ? 'o maior item são CRIs emitidos para comprar imóveis' : aquis > 0 ? 'o maior item são parcelas de imóveis comprados a prazo' : '';
      itens.push({
        k: 'divida', titulo: 'Dívida', valor: pct(f.alav, 0), rot: 'do ativo é passivo',
        txt: `O passivo soma ${pct(f.alav, 0)} do ativo do fundo${maior ? `; ${maior}` : ''}. Dívida paga antes dos cotistas: quanto maior, mais o rendimento depende dela.`,
      });
    }
    // Tamanho, liquidez e custo
    {
      const posG = posicao('giro');
      const medTaxa = mediana(doPar('taxa12'));
      itens.push({
        k: 'tamanho', titulo: 'Tamanho e liquidez', valor: giroFmt(f.giro), rot: 'por dia',
        txt: `Gira ${giroFmt(f.giro)} por dia na mediana dos últimos dois meses${fin(posG) ? `, mais que ${pct(posG, 0)} dos ${p.nome}` : ''}. ${fin(f.pl) ? `Patrimônio de ${grande(f.pl)}` : ''}${fin(f.cotistas) ? ` e ${num(f.cotistas, 0)} cotistas` : ''}.${fin(f.taxa12) ? ` A taxa de administração somou ${pct(f.taxa12, 2)} do patrimônio em 12 meses${fin(medTaxa) ? ` (mediana dos ${p.nome}: ${pct(medTaxa, 2)})` : ''}.` : ''}`,
      });
    }
    return { itens, pares: p };
  }

  /* ------------------------------------------------------------ cotação do dia (navegador) */
  const vivas = new Map();
  async function pedirVivas(fiis, hoje) {
    const valida = E().vivaValida;
    if (!valida) return;
    const fila = fiis.filter((f) => Date.now() - (vivas.get(f.t)?.em || 0) >= VIVO_MS - 15000);
    for (let k = 0; k < fila.length; k += 40) {
      const parte = fila.slice(k, k + 40);
      try {
        const r = await fetch(`/api/cotacao-b3?site=1&tickers=${parte.map((f) => f.t).sort().join(',')}`);
        if (!r.ok) continue;
        const { cotacoes = {} } = await r.json();
        for (const f of parte) vivas.set(f.t, { em: Date.now(), viva: valida(cotacoes[f.t]?.data, f.ult ?? f.preco, f.ateSerie ?? f.ate, hoje) });
      } catch (err) { /* sem resposta: fica o fechamento */ }
    }
  }
  const vivaDe = (t) => vivas.get(t)?.viva || null;

  /* ------------------------------------------------------------ peças */
  const CLASSE_TIPO = { tijolo: 'fii-ti', papel: 'fii-pa', fof: 'fii-fo', hibrido: 'fii-hi', desenv: 'fii-de' };
  function logoFii(f, tam, esc) {
    // Arquivo do repositório, depois o que a rodada da noite achou (scripts/logos.mjs), depois as letras.
    const t = encodeURIComponent(f.t); const s4 = esc(String(f.t).slice(0, 4));
    return `<span class="logo ${tam || ''} fii-logo ${CLASSE_TIPO[f.tipo] || 'fii-hi'}"><img src="/research/logos/${t}.svg" alt="" loading="lazy" data-r="/historico/logos/${t}.svg" onerror="var r=this.dataset.r?this.dataset.r.split('|'):[];if(r.length){this.dataset.r=r.slice(1).join('|');this.src=r[0]}else{this.outerHTML='<span class=mono>${s4}</span>'}"></span>`;
  }
  function linhaBusca(f, { esc, brl, deltaS }) {
    const v = vivaDe(f.t);
    return `<span class="emp">${logoFii(f, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(f.t)}</span><span class="emp-n">${esc(f.n)}</span></span></span><span class="dir"><span class="tn">${brl(v ? v.preco : f.preco)}</span>${deltaS(v ? v.d1 : f.d1, 2)}</span>`;
  }
  const VALOR_DA_COLUNA = {
    t: (f) => f.t, seg: (f) => f.seg || '', preco: (f) => f.preco, d1: (f) => f.d1, dy12: (f) => f.dy12, ult: (f) => f.ultRend?.dy, pvp: (f) => f.pvp,
    giro: (f) => f.giro, pl: (f) => f.pl, cotistas: (f) => f.cotistas, vac: (f) => f.vac, ret12: (f) => f.ret12Total,
  };
  function ordenar(fiis, col, dir) {
    const v = VALOR_DA_COLUNA[col] || VALOR_DA_COLUNA.giro;
    return [...fiis].sort((a, b) => {
      const x = v(a); const y = v(b);
      if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * dir;
      if (!fin(x)) return fin(y) ? 1 : 0;
      if (!fin(y)) return -1;
      return (x - y) * dir;
    });
  }
  function filtrar(fiis, { tipo = '', seg = '', texto = '', giroMin = 0 } = {}) {
    const q = norm(texto).trim();
    return (fiis || []).filter((f) => (!tipo || f.tipo === tipo) && (!seg || f.seg === seg) && (!giroMin || (f.giro || 0) >= giroMin)
      && (!q || norm(f.t).includes(q) || norm(f.n).includes(q) || norm(f.seg).includes(q)));
  }

  /* ------------------------------------------------------------ página */
  function pagina(dd) {
    const { G, $, $$, esc, num, brl, grande, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, velasDoPapel, baixarLongo, IC } = dd;
    const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const mesAno = (m) => (m ? `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}` : '—');
    const fmt = { pct, num, brl, grande, dataBr, mesAno };
    const giroFmt = (v) => (fin(v) && Math.abs(v) < 1e6 ? `R$ ${num(v / 1e3, 0)} mil` : grande(v));
    const estado = { tipo: '', seg: '', busca: '', giroMin: 0, ord: 'giro', dir: -1, faixa: '1A', cdi: false, total: true };
    const chipTipo = (f) => (f.tipo ? `<span class="chip fii-chip ${CLASSE_TIPO[f.tipo]}">${TIPO[f.tipo]}</span>` : '');
    const traco = '<span class="mudo">—</span>';

    // ---------------------------------------------------------- a lista
    const COLS = [
      ['t', 'Fundo', ''], ['seg', 'Segmento', 'fii-c-seg'], ['preco', 'Preço', ''], ['dy12', 'DY 12m', ''], ['ult', 'Último', 'fii-c-ult'], ['pvp', 'P/VP', ''],
      ['giro', 'Giro/dia', 'fii-c-giro'], ['pl', 'Patrimônio', 'fii-c-pl'], ['cotistas', 'Cotistas', 'fii-c-cot'], ['vac', 'Vacância', 'fii-c-vac'],
    ];
    const DICAS = {
      dy12: 'Rendimentos com data com nos últimos 12 meses, por cota, sobre o preço (sem a restituição de capital)',
      ult: 'O último rendimento sobre o preço da cota na data com',
      pvp: 'Preço sobre o valor patrimonial da cota do último informe mensal da CVM',
      giro: 'Mediana do valor negociado por dia nos últimos dois meses',
      vac: 'Vacância física (pela área) dos imóveis para renda, no último informe trimestral da CVM',
      pl: 'Patrimônio líquido do último informe mensal da CVM',
    };
    const linhaTabela = (f) => `<tr class="link" data-href="#/fii/${encodeURIComponent(f.t)}">
        <td><a class="emp" href="#/fii/${encodeURIComponent(f.t)}">${logoFii(f, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(f.t)}</span><span class="emp-n">${esc(f.n)}</span></span></a></td>
        <td class="fii-c-seg"><span class="fii-seg-cel"><i class="fii-ponto ${CLASSE_TIPO[f.tipo] || ''}"></i>${esc(f.seg || '—')}</span></td>
        <td class="num">${brl(f.preco)}</td>
        <td class="num"><b>${fin(f.dy12) ? pct(f.dy12, 1) : traco}</b></td>
        <td class="num fii-c-ult">${f.ultRend ? `${brl(f.ultRend.v, 2)}<small class="mudo"> · ${pct(f.ultRend.dy, 2)}</small>` : traco}</td>
        <td class="num">${fin(f.pvp) ? num(f.pvp, 2) : traco}</td>
        <td class="num fii-c-giro">${giroFmt(f.giro)}</td>
        <td class="num fii-c-pl">${grande(f.pl)}</td>
        <td class="num fii-c-cot">${fin(f.cotistas) ? num(f.cotistas, 0) : traco}</td>
        <td class="num fii-c-vac">${fin(f.vac) ? pct(f.vac, 1) : traco}</td>
      </tr>`;
    const tabela = (fiis, ordenavel) => `<div class="tabela-envolve"><table class="tabela fii-tabela"><thead><tr>${COLS.map(([id, rot, c]) => `<th class="${id === 't' || id === 'seg' ? '' : 'num '}${c}${ordenavel ? ' ord' : ''}${ordenavel && estado.ord === id ? ' on' : ''}" data-c="${id}"${DICAS[id] ? ` title="${esc(DICAS[id])}"` : ''}>${rot}${ordenavel && estado.ord === id ? (estado.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
      <tbody>${fiis.map(linhaTabela).join('')}</tbody></table></div>`;
    const ligarLinhas = (el) => el?.addEventListener('click', (ev) => {
      if (ev.target.closest('a') || ev.target.closest('th')) return;
      const tr = ev.target.closest('tr[data-href]');
      if (tr) location.hash = tr.dataset.href;
    });
    const cartaoSegmento = (seg, x, l) => {
      const dosSeg = l.fiis.filter((f) => f.seg === seg);
      const tipo = dosSeg[0]?.tipo;
      const topo = [...dosSeg].sort((a, b) => (b.giro || 0) - (a.giro || 0)).slice(0, 3).map((f) => f.t).join(' · ');
      return `<button type="button" class="card fii-segcard ${CLASSE_TIPO[tipo] || ''}" data-seg="${esc(seg)}"${estado.seg === seg ? ' aria-pressed="true"' : ''}>
        <span class="fii-segcard-cab"><i class="fii-ponto ${CLASSE_TIPO[tipo] || ''}"></i>${esc(seg)}<span class="fii-segcard-n">${x.n}</span></span>
        <span class="fii-segcard-nums"><span><small>DY 12m</small><b>${fin(x.dy12) ? pct(x.dy12, 1) : '—'}</b></span><span><small>P/VP</small><b>${fin(x.pvp) ? num(x.pvp, 2) : '—'}</b></span>${fin(x.vac) && (tipo === 'tijolo') ? `<span><small>Vacância</small><b>${pct(x.vac, 1)}</b></span>` : ''}</span>
        <span class="fii-segcard-pe">${esc(topo)}</span>
      </button>`;
    };
    const listaRapida = (titulo, sub, itens, valor, nota) => `<div class="card fii-rapida">
        <div class="card-cab"><div><h3 class="card-titulo">${titulo}</h3><p class="card-sub">${sub}</p></div></div>
        <ol class="fii-rapida-ol">${itens.map((f, i) => `<li><a href="#/fii/${encodeURIComponent(f.t)}"><span class="fii-rapida-n">${i + 1}</span>${logoFii(f, 's', esc)}<span class="emp-txt"><span class="emp-t">${esc(f.t)}</span><span class="emp-n">${esc(f.seg || f.n)}</span></span><span class="fii-rapida-v">${valor(f)}</span></a></li>`).join('')}</ol>
        ${nota ? `<p class="mudo fii-nota fii-nota-card">${nota}</p>` : ''}
      </div>`;

    const htmlLista = () => `<div class="wrap fii-pag">
        <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Fundos imobiliários</h1><p class="pag-sub" id="fii-sub">Os FIIs negociados na B3 com os números dos informes da CVM: rendimento, valor patrimonial, imóveis e vacância.</p></div></div>
        <div id="fii-corpo-lista"><section class="card"><p class="mudo" style="padding:22px;margin:0">Carregando…</p></section></div>
      </div>`;

    async function montarLista() {
      let vivo = true; aoSair(() => { vivo = false; });
      const l = await carregarLista();
      if (!vivo || !$('#fii-corpo-lista')) return;
      if (!l) { $('#fii-corpo-lista').innerHTML = '<section class="card"><p class="mudo" style="padding:22px;margin:0">A lista dos FIIs ainda não saiu. Ela é refeita toda noite.</p></section>'; return; }
      const tipos = ORDEM_TIPO.filter((k) => l.tipos?.[k]);
      const todos = l.fiis;
      const dyMed = mediana(todos.map((f) => f.dy12)); const pvpMed = mediana(todos.map((f) => f.pvp));
      const plSoma = todos.reduce((s, f) => s + (f.pl || 0), 0);
      const segs = Object.entries(l.segmentos || {}).sort((a, b) => b[1].n - a[1].n);
      const liquidos = todos.filter((f) => (f.giro || 0) >= 1e6);
      const maiorDy = [...liquidos].filter((f) => fin(f.dy12) && f.n12 >= 10).sort((a, b) => b.dy12 - a.dy12).slice(0, 5);
      const descontoRegular = [...liquidos].filter((f) => fin(f.pvp) && f.pvp >= 0.4 && (f.meses24 || 0) >= 23 && fin(f.cv12) && f.cv12 <= 0.2).sort((a, b) => a.pvp - b.pvp).slice(0, 5);
      const maisNegociados = [...todos].sort((a, b) => (b.giro || 0) - (a.giro || 0)).slice(0, 5);
      $('#fii-sub').textContent = `${todos.length} FIIs negociados na B3, os que giram uns R$ 100 mil por dia ou mais, com os números dos informes da CVM: rendimento, valor patrimonial, imóveis e vacância. Clique numa coluna para ordenar e numa linha para abrir o fundo.`;
      $('#fii-corpo-lista').innerHTML = `
        <div class="faixa-mini fii-kpis">
          <div>DY mediano em 12 meses<b>${pct(dyMed, 1)}</b></div>
          <div>P/VP mediano<b>${num(pvpMed, 2)}</b></div>
          <div title="Taxa da NTN-B de 10 anos (Tesouro Direto), para comparar com o rendimento dos FIIs">NTN-B de 10 anos<b>${l.ntnb ? `IPCA + ${num(l.ntnb.taxa, 2)}%` : '—'}</b></div>
          <div>Patrimônio somado<b>${grande(plSoma)}</b></div>
        </div>
        <section class="secao fii-secao">
          <div class="secao-cab"><div><p class="sobre">Por tipo e segmento</p><h2 class="titulo-secao">Onde cada fundo põe o dinheiro</h2></div></div>
          <div class="fii-tipos">${tipos.map((k) => `<span class="fii-tipo-leg"><i class="fii-ponto ${CLASSE_TIPO[k]}"></i><b>${TIPO[k]}</b><span class="fii-tipo-exp">${esc(EXPLICA_TIPO[k])}</span><span class="mudo">(${l.tipos[k].n})</span></span>`).join('')}</div>
          <div class="fii-segcards" id="fii-segcards">${segs.map(([s, x]) => cartaoSegmento(s, x, l)).join('')}</div>
        </section>
        <section class="secao fii-secao">
          <div class="secao-cab"><div><p class="sobre">Destaques</p><h2 class="titulo-secao">Entre os que giram R$ 1 milhão por dia ou mais</h2></div></div>
          <div class="grade g-3 fii-rapidas">
            ${listaRapida('Maior rendimento em 12 meses', 'Rendimentos sobre o preço de hoje', maiorDy, (f) => `<b>${pct(f.dy12, 1)}</b><small>P/VP ${num(f.pvp, 2)}</small>`, 'Rendimento de 12 meses ao lado do P/VP: no Raio-X de cada fundo estão a regularidade, a dívida e o que o informe mostra da carteira.')}
            ${listaRapida('Menor P/VP com rendimento regular', 'Pagou 23 meses ou mais de 24, sem grande oscilação', descontoRegular, (f) => `<b>${num(f.pvp, 2)}</b><small>DY ${pct(f.dy12, 1)}</small>`)}
            ${listaRapida('Mais negociados', 'Mediana do giro por dia em dois meses', maisNegociados, (f) => `<b>${giroFmt(f.giro)}</b><small>DY ${pct(f.dy12, 1)}</small>`)}
          </div>
        </section>
        <section class="secao fii-secao" id="fii-ranking">
          <div class="secao-cab"><div><p class="sobre">Todos os FIIs</p><h2 class="titulo-secao">A lista completa</h2></div></div>
          <section class="card">
            <div class="filtros fii-filtros">
              <input class="campo fii-campo" id="fii-busca" placeholder="Código, nome ou segmento" value="${esc(estado.busca)}" autocomplete="off">
              <div class="seg fii-tipos-seg" id="fii-tipos-seg" role="group" aria-label="Tipo">${[['', `Todos (${todos.length})`], ...tipos.map((k) => [k, `${TIPO[k]} (${l.tipos[k].n})`])].map(([k, r]) => `<button type="button" data-tipo="${k}"${k === estado.tipo ? ' class="on"' : ''}>${r}</button>`).join('')}</div>
              <select class="campo fii-sel" id="fii-giro" aria-label="Giro mínimo por dia">${[[0, 'Qualquer giro'], [5e5, 'Giro de R$ 500 mil ou mais'], [1e6, 'Giro de R$ 1 milhão ou mais'], [5e6, 'Giro de R$ 5 milhões ou mais']].map(([v, r]) => `<option value="${v}"${v === estado.giroMin ? ' selected' : ''}>${r}</option>`).join('')}</select>
              <span class="fii-filtro-seg" id="fii-filtro-seg"></span>
            </div>
            <div id="fii-tabela"></div>
          </section>
          <p class="mudo fii-nota" id="fii-nota"></p>
        </section>`;
      const desenhar = () => {
        const linhas = ordenar(filtrar(todos, estado), estado.ord, estado.dir);
        $('#fii-tabela').innerHTML = linhas.length ? tabela(linhas, true) : '<p class="mudo" style="padding:22px;margin:0">Nenhum FII com esse filtro.</p>';
        $('#fii-filtro-seg').innerHTML = estado.seg ? `<button type="button" class="chip fii-chip-x" id="fii-tira-seg">${esc(estado.seg)} ×</button>` : '';
        $('#fii-tira-seg')?.addEventListener('click', () => { estado.seg = ''; marcarSeg(); desenhar(); });
      };
      const marcarSeg = () => $$('#fii-segcards [data-seg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.seg === estado.seg)));
      desenhar();
      $('#fii-nota').innerHTML = `${esc(l.regra || 'FIIs com série de preço no site')}. Preço e giro: fechamento da B3 de ${dataBr(l.ate)}. Patrimônio, valor patrimonial, cotistas e composição: informe mensal da CVM (o mais recente é de ${mesAno(l.cvmAte)}); imóveis e vacância: informe trimestral. Rendimentos: data com nos últimos 12 meses, por cota, sem a restituição de capital. O tipo sai da composição do ativo (60% ou mais em imóveis, em crédito ou em cotas de FII; senão, híbrido); o segmento do tijolo é o que o fundo declara à CVM quando é específico e, quando não é, o dos imóveis. Números do fundo, não recomendação: a The Link Research não cobre FIIs.`;
      $('#fii-busca').addEventListener('input', (ev) => { estado.busca = ev.target.value; desenhar(); });
      $('#fii-giro').addEventListener('change', (ev) => { estado.giroMin = Number(ev.target.value) || 0; desenhar(); });
      $('#fii-tipos-seg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tipo]'); if (!b) return; estado.tipo = b.dataset.tipo; estado.seg = ''; marcarSeg(); $$('#fii-tipos-seg button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#fii-segcards').addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-seg]'); if (!b) return;
        estado.seg = estado.seg === b.dataset.seg ? '' : b.dataset.seg;
        if (estado.seg) { estado.tipo = ''; $$('#fii-tipos-seg button').forEach((x) => x.classList.toggle('on', x.dataset.tipo === '')); }
        marcarSeg(); desenhar();
        if (estado.seg) $('#fii-ranking')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      $('#fii-tabela').addEventListener('click', (ev) => {
        const th = ev.target.closest('th.ord'); if (!th) return;
        if (estado.ord === th.dataset.c) estado.dir *= -1; else { estado.ord = th.dataset.c; estado.dir = ['t', 'seg', 'pvp', 'vac'].includes(th.dataset.c) ? 1 : -1; }
        desenhar();
      });
      ligarLinhas($('#fii-tabela'));
    }

    // ---------------------------------------------------------- o fundo
    const htmlFundo = (t) => `<div class="wrap fii-pag" id="fii-pagina">
        <nav class="migalhas"><a href="#/fii">FIIs</a><span class="barra">/</span><span id="fii-migalha">${esc(t)}</span></nav>
        <div id="fii-corpo"><p class="mudo" style="margin-top:24px">Carregando…</p></div>
      </div>`;
    const cnpjFmt = (s) => (E().cnpjFmt ? E().cnpjFmt(s) : esc(s));

    async function montarFundo(arg) {
      const t = String(arg || '').toUpperCase();
      let vivo = true; let parar = null; const pararGraficos = [];
      aoSair(() => { vivo = false; parar?.(); pararGraficos.forEach((p) => p?.()); });
      const [l, d] = await Promise.all([carregarLista(), carregarFundo(t)]);
      if (!vivo || !$('#fii-corpo')) return;
      const f = l && l.fiis.find((x) => x.t === t);
      if (!f) {
        $('#fii-corpo').innerHTML = `<div class="card" style="padding:44px;text-align:center;margin-top:24px"><h1 class="pag-titulo">${esc(t)}</h1><p class="pag-sub" style="margin:12px auto">${!l ? 'A lista dos FIIs ainda não saiu. Ela é refeita toda noite.' : 'O Prisma mostra os FIIs que giram uns R$ 100 mil por dia ou mais, e este não está entre eles hoje.'}</p><a class="btn" href="#/fii">Ver os FIIs</a></div>`;
        return;
      }
      document.title = `${f.n} (${f.t}) · Prisma by The Link Research`;
      $('#fii-migalha').textContent = f.t;
      const { itens, pares: p } = analise(f, d, l, fmt);
      const parecidos = p.lista.filter((x) => x.t !== f.t).sort((a, b) => (b.giro || 0) - (a.giro || 0)).slice(0, 8);
      const cad = d?.cadastro || {};
      const ultimo = f.ultRend;
      // Sem linha de rendimento nenhuma é falta de dado na fonte (o fundo fica fora do consolidador), não fundo que não paga.
      const temRend = !!d?.rend?.lista?.length;
      const semDadoRend = !temRend && !ultimo;

      const kpis = [
        ['DY em 12 meses', `<b>${fin(f.dy12) ? pct(f.dy12, 1) : '—'}</b><small>${fin(f.dy12) && fin(f.rend12) ? `${brl(f.rend12, 2)} por cota, sobre o fechamento` : semDadoRend ? 'sem dado de rendimentos' : 'nenhum com data com em 12 meses'}</small>`],
        ['Último rendimento', `<b>${ultimo ? brl(ultimo.v, 2) : '—'}</b><small>${ultimo ? `com em ${dataBr(ultimo.com)}${ultimo.pag ? ` · pago ${dataBr(ultimo.pag)}` : ''}` : ''}</small>`],
        ['P/VP', `<b>${fin(f.pvp) ? num(f.pvp, 2) : '—'}</b><small>${fin(f.vp) ? `VP de ${brl(f.vp, 2)} (${mesAno(f.vpMes)})` : ''}</small>`],
        ['Giro por dia', `<b>${giroFmt(f.giro)}</b><small>mediana de dois meses</small>`],
        ['Patrimônio', `<b>${grande(f.pl)}</b><small>${fin(f.cotistas) ? `${num(f.cotistas, 0)} cotistas` : ''}</small>`],
      ];
      const reguaHtml = (r) => (r && G.regua ? G.regua({ min: r.min, max: r.max, mediana: r.mediana, atual: r.atual, fmt: r.fmt }) : '');
      const imoveis = d?.imoveis?.lista || [];
      const imovelLinha = (x) => `<tr><td><span class="fii-im-n">${esc(x.n || '—')}</span>${x.end ? `<small class="mudo fii-im-end">${esc(String(x.end).slice(0, 90))}</small>` : ''}</td><td class="num">${fin(x.area) && x.area > 0 ? `${num(x.area, 0)} m²` : traco}</td><td class="num">${fin(x.vac) ? pct(x.vac, 1) : traco}</td><td class="num fii-c-inad">${fin(x.inad) ? pct(x.inad, 1) : traco}</td><td class="num">${fin(x.rec) ? pct(x.rec, 1) : traco}</td></tr>`;
      const mix = f.mix || null;
      const PARTES_MIX = [['imoveis', 'Imóveis e participações', '--e2'], ['papel', 'CRI e crédito', '--e1'], ['fii', 'Cotas de FII', '--e4'], ['outros', 'Outros', '--tinta-4']];
      const partesMix = mix ? PARTES_MIX.map(([k, r, cor]) => ({ k, r, cor: css(cor), valor: fin(mix[k]) ? mix[k] : 0 })).filter((x) => x.valor > 0.001) : [];

      $('#fii-corpo').innerHTML = `
        <div class="acao-topo">
          ${logoFii(f, 'xl', esc)}
          <div>
            <div class="acao-nome"><h1>${esc(f.n)}</h1><span class="ticker">${esc(f.t)}</span>${chipTipo(f)}${f.seg && f.seg !== TIPO[f.tipo] && f.seg !== 'Recebíveis' && f.seg !== 'Fundo de fundos' && f.seg !== 'Híbrido' ? `<span class="chip">${esc(f.seg)}</span>` : f.seg === 'Recebíveis' ? '<span class="chip">Recebíveis</span>' : ''}</div>
            <div class="acao-sub"><span>${cad.adm ? `Administrador: ${esc(cad.adm)}` : 'Fundo imobiliário negociado na B3'}</span>${cad.gestao ? `<span class="mudo">Gestão ${esc(String(cad.gestao).toLowerCase())}</span>` : ''}</div>
          </div>
          <div class="acao-dir">
            <div class="acao-preco"><div class="preco-g" id="fii-preco">${brl(f.preco)}</div><div class="preco-var"><span id="fii-d1">${deltaS(f.d1, 2)}</span> <span class="mudo" style="font-weight:500;font-size:13px">no dia</span></div><div class="preco-meta" id="fii-quando">Fechamento de ${dataBr(f.ate)}</div></div>
          </div>
        </div>
        ${f.avisoSerie || f.informeVelho ? `<p class="fii-aviso">${[f.avisoSerie ? `Atenção: ${esc(f.avisoSerie)}; o retorno e o gráfico podem não refletir o que o cotista viveu.` : '', f.informeVelho ? `O último informe mensal da CVM deste fundo é de ${mesAno(f.vpMes)}: o patrimônio e o P/VP estão defasados.` : ''].filter(Boolean).join(' ')}</p>` : ''}
        <div class="faixa-mini fii-kpis fii-kpis-fundo">${kpis.map(([k, v]) => `<div>${k}${v}</div>`).join('')}</div>

        <section class="card" style="margin-top:18px">
          <div class="cot-cab"><div class="cot-ret" id="fii-ret"></div>
            <div class="ctl">${carregarGraficoAvancado ? `<button class="comp" id="fii-btn-ga" type="button" aria-pressed="false" title="Velas, volume, indicadores e ferramentas de desenho, no estilo do TradingView">${IC?.velas || ''}Gráfico avançado</button>` : ''}${temRend ? '<button class="comp" data-comp="total" type="button" title="Soma à cota o que o fundo pagou no período"><i style="background:var(--e4)"></i>Com rendimentos</button>' : ''}<button class="comp" data-comp="cdi" type="button"><i style="background:var(--tinta-4)"></i>CDI</button><div class="seg" id="fii-faixas" role="group" aria-label="Janela">${FAIXAS.map((x) => `<button type="button" data-f="${x}"${x === estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(x)}</button>`).join('')}</div></div></div>
          <div class="card-corpo" id="fii-linha" style="padding-top:10px"><p class="mudo" id="fii-periodo" style="margin:0 0 8px;font-size:13px">Carregando o histórico…</p><div class="grafico" id="g-fii"></div></div>
          <div class="card-corpo" id="fii-ga-casa" style="padding-top:10px;display:none"></div>
          <p class="mudo fii-nota fii-nota-card" id="fii-fonte"></p>
        </section>

        <section class="card fii-raiox" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">Raio-X do fundo</h3><p class="card-sub">Os números de ${esc(f.t)} contra os dos ${esc(p.nome)} (${p.lista.length}). Leitura dos dados, não recomendação.</p></div></div>
          <div class="fii-raiox-grade">${itens.map((x) => `<article class="fii-rx fii-rx-${x.k}">
              <div class="fii-rx-cab"><span class="fii-rx-tit">${x.titulo}</span><span class="fii-rx-v"><b>${x.valor}</b><small>${x.rot}</small></span></div>
              <p>${x.txt}</p>
              ${x.regua ? `<div class="fii-rx-regua">${reguaHtml(x.regua)}<small class="mudo">Do 5º ao 95º percentil dos ${esc(x.k === 'imoveis' ? 'fundos de tijolo' : p.nome)}, com a mediana</small></div>` : ''}
            </article>`).join('')}</div>
        </section>

        ${d?.rend?.lista?.length ? `<section class="card" style="margin-top:18px" id="fii-rend">
          <div class="card-cab"><div><h3 class="card-titulo">Rendimentos</h3><p class="card-sub" id="fii-rend-sub">Por cota, somados pelo mês da data com</p></div><div class="seg" id="fii-rend-jan" role="group" aria-label="Meses"></div></div>
          <div class="card-corpo"><div class="grafico" id="g-fii-rend"></div></div>
          <div class="tabela-envolve fii-rend-tab"><table class="tabela"><thead><tr><th>Data com</th><th>Pagamento</th><th class="num">Valor por cota</th><th class="num" title="Sobre o preço da cota na data com">Sobre o preço</th><th>Tipo</th></tr></thead><tbody id="fii-rend-linhas"></tbody></table></div>
          <p class="mudo fii-nota fii-nota-card">Fonte: B3, Fundamentus e FundosNet (os avisos de rendimento), os mesmos da Minha Carteira. Valores na escala da cota de hoje (desdobramento e grupamento descontados). Restituição de capital é devolução do dinheiro aplicado: aparece na lista e fica fora do DY.</p>
        </section>` : ''}

        ${d?.mensal?.d?.length ? `<div class="grade g-2 fii-grade" style="margin-top:18px">
          <section class="card"><div class="card-cab"><div><h3 class="card-titulo">P/VP mês a mês</h3><p class="card-sub">Fechamento do mês sobre o valor patrimonial da cota do informe</p></div><div class="seg" id="fii-pvp-jan">${[['5A', '5 anos'], ['MAX', 'Tudo']].map(([k, r]) => `<button type="button" data-j="${k}"${k === '5A' ? ' class="on"' : ''}>${r}</button>`).join('')}</div></div><div class="card-corpo"><div class="grafico" id="g-fii-pvp"></div></div></section>
          <section class="card"><div class="card-cab"><div><h3 class="card-titulo">Valor patrimonial e cotistas</h3><p class="card-sub" id="fii-vp-sub">Valor patrimonial por cota, informe mensal da CVM</p></div><div class="seg" id="fii-vp-qual">${[['vp', 'VP por cota'], ['cotistas', 'Cotistas']].map(([k, r]) => `<button type="button" data-q="${k}"${k === 'vp' ? ' class="on"' : ''}>${r}</button>`).join('')}</div></div><div class="card-corpo"><div class="grafico" id="g-fii-vp"></div></div></section>
        </div>` : ''}

        ${mix ? `<section class="card" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">Composição do ativo</h3><p class="card-sub">Do que o fundo investe, informe mensal de ${mesAno(d?.ativo?.mes || f.vpMes)}</p></div></div>
          <div class="card-corpo fii-mix">
            <div class="fii-mix-rosca">${G.rosca ? G.rosca(partesMix.map((x) => ({ valor: x.valor, cor: x.cor })), { tam: 150, esp: 18, centro: `<span class="fii-mix-centro"><b>${TIPO[f.tipo] || '—'}</b><small>pela composição</small></span>` }) : ''}</div>
            <ul class="fii-mix-leg">${partesMix.map((x) => `<li><i style="background:${x.cor}"></i><span>${x.r}</span><b>${pct(x.valor, 1)}</b></li>`).join('')}${fin(mix.caixa) ? `<li class="fii-mix-caixa"><i></i><span>Caixa e renda fixa, sobre o ativo</span><b>${pct(mix.caixa, 1)}</b></li>` : ''}${fin(f.alav) ? `<li class="fii-mix-caixa"><i></i><span>Passivo sobre o ativo</span><b>${pct(f.alav, 1)}</b></li>` : ''}</ul>
          </div>
        </section>` : ''}

        ${imoveis.length ? `<section class="card" style="margin-top:18px" id="fii-imoveis">
          <div class="card-cab"><div><h3 class="card-titulo">Imóveis</h3><p class="card-sub">${d.imoveis.total} no informe trimestral de ${dataBr(d.imoveis.tri)}, pela fatia da receita${fin(f.vac) ? ` · vacância física de ${pct(f.vac, 1)}` : ''}</p></div>${(d.vacHist || []).length >= 2 ? `<div class="fii-vac-spark" title="Vacância física por trimestre">${G.spark ? G.spark(d.vacHist.map(([, v]) => v), { w: 120, h: 30, cor: css('--ambar') }) : ''}<small class="mudo">vacância por trimestre</small></div>` : ''}</div>
          <div class="tabela-envolve"><table class="tabela fii-imoveis"><thead><tr><th>Imóvel</th><th class="num">Área</th><th class="num">Vacância</th><th class="num fii-c-inad">Inadimplência</th><th class="num">Da receita</th></tr></thead><tbody id="fii-im-linhas">${imoveis.slice(0, 12).map(imovelLinha).join('')}</tbody></table></div>
          ${imoveis.length > 12 ? `<div class="fii-mais-casa"><button type="button" class="btn" id="fii-im-mais">Ver os ${imoveis.length}${d.imoveis.total > imoveis.length ? ` de ${d.imoveis.total}` : ''} imóveis</button></div>` : ''}
          <p class="mudo fii-nota fii-nota-card">Fonte: informe trimestral do fundo à CVM. Vacância e inadimplência como o fundo informa, por imóvel; "da receita" é a fatia de cada imóvel nas receitas do fundo (alguns fundos não informam).</p>
        </section>` : ''}

        <section class="card" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">Sobre o fundo</h3><p class="card-sub">Cadastro do informe mensal à CVM</p></div></div>
          <dl class="etf-ficha">${[
            ['Nome oficial', esc(d?.nomeOficial)],
            ['CNPJ', d?.cnpj ? cnpjFmt(d.cnpj) : null],
            ['Administrador', cad.adm ? `${esc(cad.adm)}${cad.cnpjAdm ? ` <span class="mudo">${cnpjFmt(cad.cnpjAdm)}</span>` : ''}` : null],
            ['Gestão', esc(cad.gestao)],
            ['Público', cad.publico ? esc(String(cad.publico).charAt(0) + String(cad.publico).slice(1).toLowerCase()) : null],
            ['Em funcionamento desde', cad.inicio ? dataBr(cad.inicio) : null],
            ['Prazo', esc(cad.prazo)],
            ['Segmento declarado à CVM', cad.segDeclarado ? `${esc(cad.segDeclarado)}${f.segFonte === 'cvm' ? '' : ` <span class="mudo">(o site usa ${esc(f.seg || '—')}${f.segFonte === 'mao' ? ', conferido pelos imóveis' : f.segFonte === 'imoveis' ? ', pelo nome dos imóveis' : ', pela composição do ativo'})</span>`}` : null],
            ['ISIN', esc(d?.isin)],
            ['Site', cad.site ? `<a href="${/^https?:/i.test(cad.site) ? esc(cad.site) : `https://${esc(cad.site)}`}" target="_blank" rel="noopener noreferrer">${esc(String(cad.site).replace(/^https?:\/\//i, ''))}</a>` : null],
            ['Documentos', d?.cnpj ? `<a href="https://fnet.bmfbovespa.com.br/fnet/publico/abrirGerenciadorDocumentosCVM?cnpjFundo=${String(d.cnpj).replace(/\D/g, '')}" target="_blank" rel="noopener noreferrer">Relatórios, fatos relevantes e avisos na FundosNet</a>` : null],
          ].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        </section>

        ${parecidos.length ? `<section class="card" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">Outros ${esc(p.nome)}</h3><p class="card-sub">Os mais negociados</p></div><a class="mais" href="#/fii">Ver todos ${IC?.seta || ''}</a></div>
          <div id="fii-outros">${tabela(parecidos, false)}</div>
        </section>` : ''}`;
      ligarLinhas($('#fii-outros'));

      // Imóveis: a lista inteira no clique.
      $('#fii-im-mais')?.addEventListener('click', (ev) => { $('#fii-im-linhas').innerHTML = imoveis.map(imovelLinha).join(''); ev.target.closest('.fii-mais-casa')?.remove(); });

      // A série de preço do site.
      const [cal, arq] = await Promise.all([baixarLongo('datas'), baixarLongo(f.t)]);
      if (!vivo || !$('#g-fii')) return;
      const base = (E().serieDoArquivo || (() => null))(arq, cal?.datas);
      const pos = new Map((cal?.datas || []).map((x, j) => [x, j]));
      if (base) { f.ult = base.c[base.c.length - 1]; f.ateSerie = base.d[base.d.length - 1]; }
      const rendLista = d?.rend?.lista || [];
      // O histórico de rendimentos do site começa em l.rendDesde (o do consolidador). Lista velha sem o campo: o primeiro
      // pagamento do fundo, que nunca estica a conta para antes do que existe.
      const rendDesde = l.rendDesde || rendLista.reduce((m, x) => (!m || x[0] < m ? x[0] : m), null);

      // Rendimentos: barras por mês e a tabela dos 12 meses.
      let pararRend = null;
      pararGraficos.push(() => pararRend?.());
      // O mês em que o gráfico começa: o primeiro inteiro do histórico do site, ou o do fundo, se ele é mais novo.
      const iniFundo = [rendLista.reduce((m, x) => (!m || x[0] < m ? x[0] : m), null), base?.d?.[0]].filter(Boolean).sort()[0] || null;
      const mesIni = [primeiroMesCheio(rendDesde), iniFundo ? iniFundo.slice(0, 7) : null].filter(Boolean).sort().at(-1) || null;
      const nDesde = mesIni ? mesesEntre(mesIni, f.ate.slice(0, 7)) : 24;
      const subRend = (n) => `Por cota, somados pelo mês da data com, ${n === 24 && nDesde > 24 ? 'nos últimos 24 meses' : `desde ${mesAno(mesIni)}${mesIni === primeiroMesCheio(rendDesde) ? `, o primeiro mês inteiro do histórico de rendimentos do site (começa em ${dataBr(rendDesde)})` : ''}`}`;
      const desenharRend = (n) => {
        const el = $('#g-fii-rend'); if (!el) return;
        const ate = f.ate;
        $('#fii-rend-sub').textContent = subRend(n);
        const pm = porMes(rendLista, ate, n, mesIni);
        pararRend?.();
        pararRend = (G.barras(el, { valores: pm.valores, categorias: pm.meses.map((m) => mesAno(m)), cor: css('--e4'), fmt: (v) => (v ? brl(v, 2).replace('R$ ', '') : ''), altura: 220, larguraRotulo: 46, extraDica: (i) => { const v = pm.valores[i]; const y = base ? yieldNaData(`${pm.meses[i]}-28`, v, base.d, base.c) : null; return v ? `${brl(v, 2)} por cota${fin(y) ? ` · ${pct(y, 2)} sobre o preço` : ''}` : 'sem rendimento com data com no mês'; } }));
      };
      if ($('#g-fii-rend')) {
        if (nDesde > 24) $('#fii-rend-jan').innerHTML = [[24, '24 meses'], [nDesde, `Desde ${mesAno(mesIni)}`]].map(([n, r]) => `<button type="button" data-n="${n}"${n === 24 ? ' class="on"' : ''}>${r}</button>`).join('');
        desenharRend(Math.min(24, Math.max(1, nDesde)));
        const desde = new Date(Date.parse(`${f.ate}T12:00:00Z`) - 400 * 864e5).toISOString().slice(0, 10);
        const recentes = rendLista.filter(([com]) => com > desde).slice().reverse();
        $('#fii-rend-linhas').innerHTML = recentes.map(([com, v, pag, tipo]) => { const y = base ? yieldNaData(com, v, base.d, base.c) : null; return `<tr><td>${dataBr(com)}</td><td>${pag ? dataBr(pag) : '—'}</td><td class="num">${brl(v, v < 1 ? 4 : 2)}</td><td class="num">${fin(y) ? pct(y, 2) : '—'}</td><td>${tipo === 'restituicao' ? '<span class="chip">Restituição de capital</span>' : 'Rendimento'}</td></tr>`; }).join('');
        $('#fii-rend-jan')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-n]'); if (!b) return; $$('#fii-rend-jan button').forEach((x) => x.classList.toggle('on', x === b)); desenharRend(Number(b.dataset.n)); });
      }

      // P/VP e valor patrimonial mês a mês.
      const m = d?.mensal;
      if (m?.d?.length && $('#g-fii-pvp')) {
        let pvpJan = '5A'; let vpQual = 'vp';
        let pararPvp = null; let pararVp = null;
        const desenharPvp = () => {
          const n0 = pvpJan === '5A' ? Math.max(0, m.d.length - 60) : 0;
          const ds = m.d.slice(n0).map((x) => `${x}-28`); const vs = m.pvp.slice(n0);
          const medP = mediana(vs);
          pararPvp?.();
          pararPvp = G.linha($('#g-fii-pvp'), { datas: ds, series: [{ nome: 'P/VP', cor: css('--cobalto'), valores: vs, area: false }], altura: 240, fmtY: (x) => num(x, 2), fmtDica: (x) => num(x, 2), linhaRef: { valor: 1, rotulo: 'P/VP 1', cor: css('--tinta-4') } });
          void medP;
        };
        const desenharVp = () => {
          const vs = vpQual === 'vp' ? (m.vpAj?.length ? m.vpAj : m.vp) : m.cotistas;
          $('#fii-vp-sub').textContent = vpQual === 'vp' ? 'Valor patrimonial por cota, informe mensal da CVM, na escala da cota de hoje' : 'Número de cotistas, informe mensal da CVM';
          pararVp?.();
          pararVp = G.linha($('#g-fii-vp'), { datas: m.d.map((x) => `${x}-28`), series: [{ nome: vpQual === 'vp' ? 'VP por cota' : 'Cotistas', cor: css(vpQual === 'vp' ? '--e2' : '--e1'), valores: vs, area: true }], altura: 240, fmtY: (x) => (vpQual === 'vp' ? num(x, x >= 100 ? 0 : 2) : grandeNum(x)), fmtDica: (x) => (vpQual === 'vp' ? brl(x, 2) : num(x, 0)) });
        };
        const grandeNum = (x) => (Math.abs(x) >= 1e6 ? `${num(x / 1e6, 1)} mi` : Math.abs(x) >= 1e3 ? `${num(x / 1e3, 0)} mil` : num(x, 0));
        desenharPvp(); desenharVp();
        pararGraficos.push(() => pararPvp?.(), () => pararVp?.());
        $('#fii-pvp-jan')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-j]'); if (!b) return; pvpJan = b.dataset.j; $$('#fii-pvp-jan button').forEach((x) => x.classList.toggle('on', x === b)); desenharPvp(); });
        $('#fii-vp-qual')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-q]'); if (!b) return; vpQual = b.dataset.q; $$('#fii-vp-qual button').forEach((x) => x.classList.toggle('on', x === b)); desenharVp(); });
      }

      // O gráfico de cotação: preço, com os rendimentos e o CDI.
      let vez = 0;
      const pintarTopo = () => {
        if (!vivo || !$('#fii-preco')) return;
        const v = vivaDe(f.t);
        $('#fii-preco').textContent = brl(v ? v.preco : base ? f.ult : f.preco);
        $('#fii-d1').innerHTML = deltaS(v ? v.d1 : f.d1, 2);
        $('#fii-quando').textContent = v ? `Cotação de ${dataBr(v.d)}${v.hora ? ` às ${v.hora.replace(':', 'h')}` : ''}, com atraso de 15 min` : `Fechamento de ${dataBr(f.ateSerie || f.ate)}`;
      };
      const desenhar = async () => {
        const minha = ++vez;
        if (!vivo || !$('#g-fii')) return;
        pintarTopo();
        if (!base) { $('#fii-periodo').textContent = ''; $('#g-fii').innerHTML = '<p class="mudo" style="margin:0">O histórico deste fundo ainda não saiu. Ele é refeito toda noite.</p>'; return; }
        const s = E().comPrecoDeHoje ? E().comPrecoDeHoje(base, vivaDe(f.t)) : base;
        const { d: dts, c: vals } = s;
        const ult = vals.length - 1;
        // O que foi pago até cada pregão; o retorno de uma janela soma só o que caiu dentro dela.
        const acc = rendimentosAcumulados(dts, rendLista);
        const cobre = (k) => temRend && (!rendDesde || dts[k] >= rendDesde);
        const retDe = (fx) => { const k = inicioDaJanela(fx, dts); return k > 0 && fin(vals[k]) ? vals[ult] / vals[k] - 1 : null; };
        const retTotDe = (fx) => { const k = inicioDaJanela(fx, dts); return k > 0 && cobre(k) ? retornoTotal(vals, acc, k, ult) : null; };
        $('#fii-ret').innerHTML = [['1 mês', retDe('1M')], ['6 meses', retDe('6M')], ['12 meses', retDe('1A')], ['12 meses com rendimentos', retTotDe('1A')], ['3 anos com rendimentos', retTotDe('3A')]]
          .filter(([, x]) => fin(x)).map(([k, x]) => `<span>${k}<b class="${cls(x)}">${pct(x, 1, true)}</b></span>`).join('');
        const cdiArq = estado.cdi ? await baixarLongo('CDI') : null;
        if (!vivo || minha !== vez || !$('#g-fii')) return;
        const k0 = inicioDaJanela(estado.faixa, dts);
        const dt = dts.slice(k0);
        // Janela que começa antes do histórico de rendimentos fica sem a linha deles: somar só uma parte mostraria
        // um retorno com rendimentos menor do que o cotista teve.
        const total = estado.total && cobre(k0);
        const faltaRend = estado.total && temRend && !cobre(k0);
        const btnTot = $('#fii-corpo .comp[data-comp="total"]');
        if (btnTot) { btnTot.classList.toggle('fii-indisp', faltaRend); btnTot.title = faltaRend ? `O histórico de rendimentos do site começa em ${dataBr(rendDesde)}: a linha aparece nas janelas de até 3 anos` : 'Soma à cota o que o fundo pagou no período'; }
        const comp = total || estado.cdi;
        const normalizar = (arr) => { const b0 = arr.find(fin); return arr.map((x) => (fin(x) && b0 ? x / b0 - 1 : null)); };
        const precoJ = vals.slice(k0);
        const totJ = total ? dt.map((_, i) => retornoTotal(vals, acc, k0, k0 + i)) : null;
        const totFim = totJ ? totJ[totJ.length - 1] : null;
        const cd = estado.cdi && E().alinhar ? E().alinhar(cdiArq, pos, dt) : null;
        const series = [{ nome: f.t, cor: css('--cobalto'), valores: comp ? normalizar(precoJ) : precoJ, area: !total }];
        if (total) series.push({ nome: 'Com rendimentos', cor: css('--e4'), valores: totJ, area: true });
        if (cd) series.push({ nome: 'CDI', cor: css('--tinta-4'), valores: normalizar(cd), tracejada: true });
        const varS = (arr) => { const a = arr.filter(fin); return a.length > 1 ? a[a.length - 1] / a[0] - 1 : null; };
        const periodo = estado.faixa === 'MAX' || k0 === 0 ? `desde ${dataBr(dt[0])}` : `em ${NOME_DA_FAIXA[estado.faixa]}`;
        $('#fii-periodo').innerHTML = `Cota <b class="${cls(varS(precoJ))}">${pct(varS(precoJ), 1, true)}</b> ${periodo}${total && fin(totFim) ? ` · com rendimentos <b class="${cls(totFim)}">${pct(totFim, 1, true)}</b>` : ''}${faltaRend ? ` · com rendimentos só em janela que comece a partir de ${dataBr(rendDesde)}, o começo do histórico de rendimentos do site` : ''}${cd ? ` · CDI ${pct(varS(cd), 1, true)}` : ''}`;
        parar?.();
        parar = G.linha($('#g-fii'), { datas: dt, series, altura: 320, fmtY: comp ? (x) => pct(x, 0, true) : (x) => num(x, x >= 100 ? 0 : 2), fmtDica: comp ? (x) => pct(x, 1, true) : (x) => brl(x) });
        $('#fii-fonte').innerHTML = `Fonte: fechamento diário da B3 (série histórica COTAHIST), ajustado por desdobramento e grupamento, de ${dataBr(base.d[0])} a ${dataBr(f.ateSerie)}.${s.hoje ? ' O último ponto é a cotação de hoje, com atraso de 15 min.' : ''}${temRend ? ` "Com rendimentos" soma à cota o que o fundo pagou na janela, pela data com (rendimentos e restituição de capital), sem reinvestir${rendDesde ? `; o histórico de rendimentos do site começa em ${dataBr(rendDesde)}` : ''}.` : ' Sem dado de rendimentos deste fundo na fonte: o gráfico mostra só a cota.'}${cd ? ' CDI: Banco Central.' : ''}`;
      };
      await desenhar();
      $('#fii-faixas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; estado.faixa = b.dataset.f; $$('#fii-faixas button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $$('#fii-corpo .comp[data-comp]').forEach((b) => {
        b.classList.toggle('on', !!estado[b.dataset.comp]);
        b.addEventListener('click', () => { estado[b.dataset.comp] = !estado[b.dataset.comp]; b.classList.toggle('on', estado[b.dataset.comp]); desenhar(); });
      });

      // Gráfico avançado: o mesmo da página da ação, com as velas do fundo (historico/velas/).
      const ga = { ligado: false, parar: null, controles: null };
      const opGa = () => ({
        t: f.t, sub: 'FII · R$', eventos: null,
        carregar: async () => (E().comVelaDeHoje ? E().comVelaDeHoje(await velasDoPapel(f.t), vivaDe(f.t)) : velasDoPapel(f.t)),
        controles: (x) => { ga.controles = x; },
        pe: (dia) => `${dia?.soFechamento ? 'Fechamento diário' : 'Velas diárias'} da B3, ajustadas por desdobramento e grupamento, até ${dataBr(f.ateSerie || f.ate)}${dia?.doDia ? '; a última vela é a de hoje, com a cotação da B3 (15 min de atraso)' : ''}. `,
      });
      const ligarGa = async (ligar) => {
        const btn = $('#fii-btn-ga'); const casa = $('#fii-ga-casa');
        if (!btn || !casa) return;
        ga.ligado = ligar;
        try { localStorage.setItem('prisma.site.graficoAvancado', ligar ? '1' : '0'); } catch { /* vale só agora */ }
        btn.classList.toggle('on', ligar); btn.setAttribute('aria-pressed', String(ligar));
        for (const sel of ['#fii-faixas', '#fii-linha']) { const el = $(sel); if (el) el.style.display = ligar ? 'none' : ''; }
        $$('#fii-corpo .comp[data-comp]').forEach((b) => { b.style.display = ligar ? 'none' : ''; });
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
      if (base && carregarGraficoAvancado && velasDoPapel && $('#fii-btn-ga')) {
        $('#fii-btn-ga').addEventListener('click', () => ligarGa(!ga.ligado));
        aoSair(() => { ga.parar?.(); ga.parar = null; });
        let preferido = false;
        try { preferido = localStorage.getItem('prisma.site.graficoAvancado') === '1'; } catch { /* ok */ }
        if (preferido) ligarGa(true);
      } else $('#fii-btn-ga')?.remove();

      // Cotação do dia: o fundo e os parecidos, de 5 em 5 minutos no horário de pregão.
      const A = E();
      if (A.agoraSp && A.pedirCotacao) {
        const rodar = async (abrindo) => {
          if (!vivo || (document.hidden && !abrindo)) return;
          const a = A.agoraSp();
          const fila = [f, ...parecidos].filter((x) => A.pedirCotacao(x.ateSerie || x.ate, a));
          if (!fila.length) return;
          await pedirVivas(fila, a.dia);
          if (vivo) { pintarTopo(); if (!ga.ligado) desenhar(); }
        };
        rodar(true);
        const relogio = setInterval(() => rodar(false), 60 * 1000);
        aoSair(() => clearInterval(relogio));
      }
    }

    return {
      titulo: (arg) => { const f = arg && daLista(arg); return f ? `${f.n} (${f.t})` : arg ? String(arg).toUpperCase() : 'Fundos imobiliários'; },
      html: (arg) => (arg ? htmlFundo(String(arg).toUpperCase()) : htmlLista()),
      montar: (arg) => (arg ? montarFundo(arg) : montarLista()),
    };
  }

  raiz.PrismaFii = { carregarLista, aoChegar, achar, linhaBusca, pagina, analise, pares, mediana, quantil, rendimentosAcumulados, retornoTotal, primeiroMesCheio, mesesEntre, yieldNaData, porMes, ordenar, filtrar, _usarLista: (l) => { lista = l; } };
})(typeof window !== 'undefined' ? window : globalThis);
