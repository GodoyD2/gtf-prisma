/* Meu Prisma · a carteira de quem visita o site, consolidada, dentro do research.
 *
 * Pedido do dono, 16/11/2026: "como as carteiras da casa e dos clientes... pra vc cadastrar seus preços
 * médios e acompanhar ela no dia a dia. Uma espécie de consolidador", "uma feature do research" e, depois
 * da primeira versão, "tá simples de forma exagerada... tem que ficar algo completo, meio como é o design
 * nas carteiras internas do prisma". Fica escondido atrás de ?beta=1 até ele liberar.
 *
 * O desenho é o das carteiras internas (Resumo, Rentabilidade, Proventos, Operações e Lançamentos, com
 * período e comparação com índices), no visual do site. A CONTA é a do Prisma interno: o motor e as
 * métricas (app/js/engine.js e app/js/metrics.js, módulos sem dependência) entram por import dinâmico e
 * não são editados aqui; este arquivo é o adaptador em volta deles. Conferido contra a carteira Dividendos
 * da casa (16/11/2026): com a convenção de proventos da casa, retorno de 16,17% contra 16,14% e TIR de
 * 10,74% contra 10,71% na tela interna.
 *
 * Regras do adaptador (cada uma custou um número errado em algum lugar):
 * - Escala de hoje. A série do pacote (P.series) já vem ajustada por desdobramento, grupamento e
 *   bonificação; a compra antiga vai para a mesma escala pelo `ev` do pacote (quantidade dividida pelo
 *   fator, preço multiplicado), e o motor nunca recebe lançamento de evento (ajustaria duas vezes).
 * - Posição inicial ("o que eu já tenho") é quantidade e preço médio de HOJE, como na corretora, desde uma
 *   data. Para o preço médio e o resultado vale o preço da pessoa; para rentabilidade, TIR, mês a mês e
 *   drawdown ela entra pelo fechamento do dia em que começa. Pelo preço médio, a fórmula do motor
 *   ((valor + saídas - entradas) / valor anterior - 1) contaria o ganho de anos como retorno de um dia.
 * - Proventos não são digitados: saem do `pv` do pacote (data-com, valor por ação na escala de hoje,
 *   pagamento, natureza), pela quantidade no FIM da data-com, a regra da B3 (comprou na data-com, recebe;
 *   vendeu nela, não). Ficam na data-com, como a casa lança, e o que ainda não foi pago aparece como a
 *   receber. Valor bruto: o JCP tem 15% de IR na fonte. A casa conta a posição do começo do dia, porque
 *   rebalanceia no fechamento; aqui é a pessoa física, que compra e vende durante o pregão.
 * - Datas a partir do primeiro pregão do pacote (P.datas[0], uns três anos): antes disso não há preço
 *   nem provento para conferir. Fim da série no último pregão do pacote.
 *
 * Guarda no localStorage (`prisma.site.meu-prisma`), com cópia em arquivo; a conta, com login, vem num
 * projeto Supabase separado do da casa. A versão 1 (posições sem data) é convertida na leitura.
 */
(function () {
  'use strict';

  const CHAVE = 'prisma.site.meu-prisma';
  // 3 (17/11/2026): a renda fixa (`rf`). 4 (17/11/2026): a importação do Tesouro e da renda fixa da B3, com
  // aplicação sem indexador (pelo valor de hoje), LIG e LCD, e o código e a quantidade da B3 em cada aplicação.
  // Uma aba velha não lê nem sobrescreve a carteira de versão mais nova (ela apagaria o que não conhece).
  const VERSAO = 5;
  /*
   * Compliance: a coluna Equipe (recomendação e alvo do Guia ao lado da posição de cada pessoa) depende do
   * aval do compliance da casa. `false` tira a coluna e o alvo da tela, sem mexer no resto.
   */
  const MOSTRAR_EQUIPE = true;
  /*
   * Planos (decisão do dono, 18/11/2026): a Minha Carteira é do plano grátis, "mas sem análise de AI nem
   * análise dos analistas". A recomendação e o alvo da equipe e a leitura do Sistema de valor em cada papel
   * são do Investidor e do Pro: no modo visitante as duas colunas saem desfocadas, com o selo no título.
   */
  const CADEADO_PAGO = '<a class="mp-cad pill-pro" href="#/planos" title="Disponível nos planos Investidor, Pro e Black">Assinantes</a>';
  /*
   * IR retido na fonte sobre o JCP: 15% até 2025 e 17,5% desde 1º/01/2026 (Lei Complementar 224/2025, art. 8º,
   * que deu nova redação ao § 2º do art. 9º da Lei 9.249/1995; conferido no Planalto em 16/11/2026). A lei
   * retém na data do pagamento ou do crédito; o crédito costuma ser na deliberação, perto da data-com, que é
   * a data usada aqui. É estimativa: os 10% sobre dividendos acima de R$ 50 mil por mês de uma mesma empresa
   * (desde 2026) dependem de cada pessoa e não entram; no BDR, o imposto de lá já vem descontado.
   */
  const aliquotaJcp = (dataCom) => (dataCom >= '2026-01-01' ? 0.175 : 0.15);
  const TIPOS_LANC = { inicial: 'Posição inicial', compra: 'Compra', venda: 'Venda' };
  const ORDEM_TIPO = { inicial: 0, compra: 1, venda: 2 };

  let modulos = null;
  const carregarMotor = () => (modulos ||= Promise.all([import('/app/js/engine.js'), import('/app/js/metrics.js')])
    .then(([E, M]) => ({ E, M }))
    .catch((e) => { modulos = null; throw e; }));

  /** Número digitado: "1.234,56", "1234.56", "1,5", "R$ 12,30"; "1.000" é mil. O lerNumero do Prisma interno. */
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
  /** Data do campo: ISO (input de data) ou dd/mm/aaaa digitado. */
  function lerData(texto) {
    const s = String(texto || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return s;
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (!m) return null;
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const limparNome = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 40) : '');

  /* ------------------------------------------------------------ guarda */
  function lancamento(x, n) {
    if (!x || typeof x !== 'object') return null;
    const t = String(x.t || '').trim().toUpperCase();
    const qtd = Number(x.qtd);
    const preco = Number(x.preco);
    const taxas = Number(x.taxas) || 0;
    const dt = typeof x.dt === 'string' ? x.dt : '';
    if (!/^[A-Z0-9]{4,7}$/.test(t) || !TIPOS_LANC[x.tipo] || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) return null;
    if (!(qtd > 0) || !(preco > 0) || taxas < 0 || !Number.isFinite(taxas)) return null;
    // `est`: posição inicial sem a data da compra, posta no último pregão em que o papel negociou no preço médio;
    // quantidade e preço médio são os da corretora agora, na escala de hoje.
    // `inst` (corretora) e `orig` (de onde veio: extrato da B3, posição da XP, planilha) vêm da importação.
    const inst = typeof x.inst === 'string' ? x.inst.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    const orig = ORIGENS[x.orig] ? x.orig : null;
    return { n: Number.isInteger(x.n) ? x.n : n, dt, tipo: x.tipo, t, qtd, preco, ...(taxas > 0 ? { taxas } : {}), ...(x.est && x.tipo === 'inicial' ? { est: 1 } : {}), ...(inst ? { inst } : {}), ...(orig ? { orig } : {}) };
  }
  const ORIGENS = { b3: 'B3', xp: 'XP', planilha: 'planilha' };
  /** A última posição da B3 por corretora (importação), para a alocação por corretora. */
  function custodiaValida(x) {
    if (!x || typeof x !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.em || '')) || !Array.isArray(x.itens)) return null;
    const itens = x.itens.map((i) => ({ t: String(i?.t || '').trim().toUpperCase(), inst: String(i?.inst || '').replace(/\s+/g, ' ').trim().slice(0, 80), qtd: Number(i?.qtd) }))
      .filter((i) => /^[A-Z0-9]{4,7}$/.test(i.t) && i.inst && i.qtd > 0).slice(0, 1000);
    return itens.length ? { em: x.em, itens } : null;
  }
  /*
   * Renda fixa e outros (research/carteira-rf.js): cada aplicação com id `rf<n>`. Tesouro Direto pelo título e
   * pela quantidade; bancários e crédito privado pela taxa contratada; fundos, previdência, cripto e outros
   * pelo valor informado. `mov`: resgates, aportes e atualizações de valor. Bancário ou de crédito sem `ix` é
   * pelo valor informado também (importado da B3 sem a taxa). Da importação: `cod` (código da B3, o ISIN no
   * Tesouro), `orig` ('b3' ou 'xp': de que posição veio), `qb3` (a quantidade na B3), `qxp` (o valor aplicado na XP,
   * da que entrou pelo valor de hoje) e `est` (Tesouro com a data da compra estimada). A versão 5 da carteira é a
   * que conhece `orig` 'xp' e `qxp`: a 4 os jogaria fora ao regravar.
   */
  const TIPOS_RF_VALIDOS = new Set(['TD', 'CDB', 'LCI', 'LCA', 'LC', 'RDB', 'LF', 'LIG', 'LCD', 'CRI', 'CRA', 'DEB', 'DEBINC', 'CONTA', 'FUNDO', 'PREV', 'CRIPTO', 'OUTRO']);
  const RF_MANUAL = new Set(['FUNDO', 'PREV', 'CRIPTO', 'OUTRO']);
  const ehData = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const texto = (x, n) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  function rfValida(lista) {
    if (!Array.isArray(lista)) return null;
    const out = [];
    for (const x of lista.slice(0, 300)) {
      if (!x || typeof x !== 'object' || !/^rf\d{1,5}$/.test(String(x.id)) || !TIPOS_RF_VALIDOS.has(x.tipo) || !ehData(x.dt)) continue;
      const it = { id: x.id, tipo: x.tipo, dt: x.dt };
      const nome = texto(x.nome, 60); const emissor = texto(x.emissor, 60); const inst = texto(x.inst, 80);
      if (nome) it.nome = nome; if (emissor) it.emissor = emissor; if (inst) it.inst = inst;
      if (ehData(x.venc)) it.venc = x.venc;
      if (x.liq === 'diaria' || x.liq === 'venc') it.liq = x.liq;
      if (x.tipo === 'TD') {
        if (typeof x.td !== 'string' || !(Number(x.qtd) > 0) || !(Number(x.preco) > 0)) continue;
        it.td = x.td.slice(0, 80); it.qtd = Number(x.qtd); it.preco = Number(x.preco);
        if (x.est) it.est = 1;
      } else {
        if (!(Number(x.valor) > 0)) continue;
        it.valor = Number(x.valor);
        if (!RF_MANUAL.has(x.tipo) && x.ix != null && x.ix !== '') {
          if (!['cdi', 'cdi+', 'ipca+', 'pre'].includes(x.ix) || !Number.isFinite(Number(x.taxa)) || Number(x.taxa) < 0 || Number(x.taxa) > 1000) continue;
          it.ix = x.ix; it.taxa = Number(x.taxa);
        }
      }
      const cod = texto(x.cod, 40).toUpperCase();
      if (/^[A-Z0-9][A-Z0-9.\-/]{2,39}$/.test(cod)) it.cod = cod;
      if (x.orig === 'b3' || x.orig === 'xp') it.orig = x.orig;
      if (Number(x.qb3) > 0 && Number.isFinite(Number(x.qb3))) it.qb3 = Number(x.qb3);
      if (Number(x.qxp) > 0 && Number.isFinite(Number(x.qxp))) it.qxp = Number(x.qxp);
      const mov = (Array.isArray(x.mov) ? x.mov : []).filter((m) => m && ehData(m.dt) && ['aporte', 'resgate', 'valor'].includes(m.tipo) && Number(m.valor) > 0)
        .slice(0, 500).map((m) => ({ dt: m.dt, tipo: m.tipo, valor: Number(m.valor), ...(Number(m.qtd) > 0 ? { qtd: Number(m.qtd) } : {}) }));
      if (mov.length) it.mov = mov;
      out.push(it);
    }
    return out.length ? out : null;
  }
  /** Metas de alocação: código → % do total (a aba Metas e aporte). */
  function metasValidas(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    const out = {};
    for (const [t, v] of Object.entries(x).slice(0, 300)) {
      const tt = String(t || '').trim().toUpperCase(); const n = Number(v);
      if (/^[A-Z0-9]{4,7}$/.test(tt) && Number.isFinite(n) && n > 0 && n <= 100) out[tt] = Math.round(n * 100) / 100;
    }
    return Object.keys(out).length ? out : null;
  }
  /*
   * Carteira gravada por uma versão mais nova do site (com tipos que esta não conhece): não é lida nem
   * sobrescrita, nem aqui nem na conta. Sem isso, uma aba velha apagaria a carteira nova na nuvem.
   */
  const daVersaoNova = (c) => Number(c?.v) > VERSAO;
  /** Versão 1 (a primeira fatia): `movimentos` saldo/compra/venda, data opcional. Saldo vira posição inicial. */
  function daVersao1(c, hoje) {
    const ultimoSaldo = new Map();
    const fora = [];
    (c.movimentos || []).forEach((m, i) => {
      const x = { n: Number.isInteger(m.n) ? m.n : i + 1, t: m.t, tipo: m.tipo === 'saldo' ? 'inicial' : m.tipo, dt: m.data || hoje, qtd: m.qtd, preco: m.preco, taxas: m.custos };
      if (x.tipo === 'inicial') ultimoSaldo.set(String(m.t), x); else fora.push(x);
    });
    return [...ultimoSaldo.values(), ...fora];
  }
  function carteiraValida(c, hoje) {
    if (!c || typeof c !== 'object' || daVersaoNova(c)) return null;
    const brutos = Array.isArray(c.lancamentos) ? c.lancamentos : Array.isArray(c.movimentos) ? daVersao1(c, hoje) : null;
    if (!brutos) return null;
    const lancamentos = brutos.map((x, i) => lancamento(x, i + 1));
    if (!lancamentos.every(Boolean)) return null;
    const nome = limparNome(c.nome);
    // A ordem das posições que a pessoa escolheu (os códigos, do primeiro ao último); sem ela, por valor.
    const ordem = Array.isArray(c.ordem) ? [...new Set(c.ordem.map((t) => String(t || '').trim().toUpperCase()).filter((t) => /^[A-Z0-9]{4,7}$/.test(t)))].slice(0, 300) : [];
    const custodia = custodiaValida(c.custodia);
    const metas = metasValidas(c.metas);
    const rf = rfValida(c.rf);
    return { v: VERSAO, n: Math.max(0, ...lancamentos.map((l) => l.n)), lancamentos, ...(nome ? { nome } : {}), ...(ordem.length ? { ordem } : {}), ...(custodia ? { custodia } : {}), ...(metas ? { metas } : {}), ...(rf ? { rf } : {}) };
  }
  const vazia = () => ({ v: VERSAO, n: 0, lancamentos: [] });

  /*
   * Conta (login pelo Google no projeto Supabase SEPARADO do da casa, a configuração em /api/meu-prisma-config).
   * Volta do login (fluxo PKCE): o Supabase devolve ?code=... na raiz do site. O código fica guardado para a tela
   * trocar pela sessão, e o endereço vai para o Meu Prisma antes de o app.js escolher a rota (este arquivo carrega
   * antes dele). Só age se o pedido de login saiu deste navegador (o verificador na sessionStorage).
   */
  const CHAVE_SESSAO = `${CHAVE}.sessao`;
  const CHAVE_PKCE = `${CHAVE}.pkce`;
  const CHAVE_CODIGO = `${CHAVE}.codigo`;
  const CHAVE_ERRO_LOGIN = `${CHAVE}.erro-login`;
  (() => {
    try {
      const q = new URLSearchParams(location.search);
      const codigo = q.get('code');
      const erro = q.get('error_description') || q.get('error');
      if (!(codigo || erro) || !sessionStorage.getItem(CHAVE_PKCE)) return;
      if (codigo) sessionStorage.setItem(CHAVE_CODIGO, codigo);
      if (erro) sessionStorage.setItem(CHAVE_ERRO_LOGIN, erro);
      history.replaceState(null, '', `${location.pathname}#/minha-carteira`);
    } catch (e) { /* segue sem login */ }
  })();
  /** Quem quer saber de cada gravação bem-sucedida (a sincronização com a conta). */
  let aoGravar = null;

  let problema = null; // 'sem-armazenamento' | 'ilegivel' | 'versao-nova'
  function ler(hoje) {
    let bruto;
    try { bruto = localStorage.getItem(CHAVE); } catch (e) { problema = 'sem-armazenamento'; return vazia(); }
    if (!bruto) {
      // A página da versão 1, ainda em cache no navegador, não conhece os lançamentos e põe a carteira de
      // lado na chave .ilegivel. Se o que está lá passa no crivo daqui, volta para o lugar.
      try {
        const posta = localStorage.getItem(`${CHAVE}.ilegivel`);
        const c = posta ? carteiraValida(JSON.parse(posta), hoje) : null;
        if (c && c.lancamentos.length) { localStorage.setItem(CHAVE, JSON.stringify(c)); localStorage.removeItem(`${CHAVE}.ilegivel`); return c; }
      } catch (e) { /* fica vazia */ }
      return vazia();
    }
    let c = null;
    let j = null;
    try { j = JSON.parse(bruto); c = carteiraValida(j, hoje); } catch (e) { c = null; }
    if (c) return c;
    if (daVersaoNova(j)) { problema = 'versao-nova'; return vazia(); }
    try { localStorage.setItem(`${CHAVE}.ilegivel`, bruto); localStorage.removeItem(CHAVE); } catch (e) { /* fica como estava */ }
    problema = 'ilegivel';
    return vazia();
  }
  function gravar(c) {
    if (problema === 'versao-nova') return false;
    const txt = JSON.stringify(c);
    try {
      localStorage.setItem(CHAVE, txt);
      if (localStorage.getItem(CHAVE) !== txt) throw new Error('não leu de volta');
      if (problema === 'sem-armazenamento') problema = null;
      try { aoGravar?.(c); } catch (e) { /* a nuvem não derruba a gravação local */ }
      return true;
    } catch (e) { problema = 'sem-armazenamento'; return false; }
  }

  window.MeuPrisma = function (S) {
    const { P, G, $, fin, esc, num, brl, pct, deltaS, cls, css, dataBr, EMP, logo, empCel, linkAcao, pro, aoSair, avisar, acharEmpresas, rotuloPreco, recChip, chipV } = S;

    const NOME_PADRAO = 'Sua carteira';
    const ABAS = [['resumo', 'Resumo'], ['rentabilidade', 'Rentabilidade'], ['proventos', 'Proventos'], ['operacoes', 'Operações'], ['metas', 'Metas e aporte'], ['ir', 'Imposto de renda'], ['lancamentos', 'Lançamentos']];
    const PERIODOS = [['completo', 'Completo'], ['3M', '3M'], ['6M', '6M'], ['1A', '1A'], ['ano', 'No ano']];
    const BENCH = [['CDI', '--e4'], ['BOVA11', '--tinta-4'], ['DIVO11', '--e1'], ['SMAL11', '--e3'], ['IVVB11', '--e5']].filter(([k]) => P.benchmarks?.[k]);
    const nomeBench = (k) => P.benchmarks?.[k]?.nome || k;
    const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const NATUREZA = { dividendo: 'Dividendo', jcp: 'JCP', restituicao: 'Restituição', rendimento: 'Rendimento', cupom: 'Cupom' };

    const datasPacote = P.datas || [];
    const primeiroDia = datasPacote[0] || null;
    const ultimoDia = datasPacote[datasPacote.length - 1] || null;
    const hojeIso = () => P.hoje || new Date().toISOString().slice(0, 10);

    let cart = vazia();
    let aba = 'resumo';
    let periodo = 'completo';
    let principal = BENCH.some(([k]) => k === 'BOVA11') ? 'BOVA11' : (BENCH[0]?.[0] || 'CDI');
    const benchLigado = new Set(['CDI', 'BOVA11']);
    let motor = null;
    let erroMotor = null;
    let ctx = null;
    let raiz = null;
    let paradas = [];
    let modal = null; // { tipo, n (edição), t }
    let creditosTodos = false;
    let editandoPos = false;
    let filtroLanc = null; // código: a aba Lançamentos mostra só ele

    const nomeDaCarteira = () => cart.nome || NOME_PADRAO;
    const brlS = (v) => (fin(v) ? `<span class="${cls(v)}">${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${brl(Math.abs(v))}</span>` : '—');
    const mesAno = (iso) => `${MES_C[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
    const menosMeses = (iso, meses) => {
      let m = Number(iso.slice(5, 7)) - 1 - meses;
      const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
      m = ((m % 12) + 12) % 12;
      const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
      return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(iso.slice(8, 10)), ultimo)).padStart(2, '0')}`;
    };
    const qtdTxt = (q) => num(q, Math.abs(q - Math.round(q)) > 1e-6 ? 2 : 0);

    /*
     * Papéis fora das 254 do pacote (FIIs, Fiagros, ETFs e ações menos líquidas, pedido do dono de 16/11/2026:
     * "corrija essas coisas pra ficar completo"): o historico/consolidador.json (scripts/consolidador-dados.mjs)
     * traz nome, tipo, proventos (`pv`) e eventos (`ev`) de cada um, e o motivo de quem ficou de fora; a série
     * de preço é a longa do site (historico/precos/<T>.json), baixada só para os papéis da carteira. Preço é o
     * último fechamento dela, sem a cotação do pregão e sem variação do dia.
     */
    let OUTROS = {};
    let FORA = {};
    let outrosProm = null;
    const carregarOutros = () => (outrosProm ||= fetch('/historico/consolidador.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { OUTROS = j?.papeis || {}; FORA = j?.fora || {}; })
      .catch(() => { outrosProm = null; }));
    let datasLongas = null;
    const seriesLongas = new Map();
    async function garantirSeries(tickers) {
      const faltam = [...new Set(tickers)].filter((t) => !EMP[t] && OUTROS[t] && !seriesLongas.has(t));
      if (!faltam.length) return;
      try {
        if (!datasLongas) { const r = await fetch('/historico/precos/datas.json'); datasLongas = r.ok ? (await r.json()).datas : null; }
        if (!datasLongas) return;
        await Promise.all(faltam.map(async (t) => {
          try {
            const r = await fetch(`/historico/precos/${encodeURIComponent(t)}.json`);
            const j = r.ok ? await r.json() : null;
            const d = []; const c = [];
            (j?.c || []).forEach((v, k) => { const dt = datasLongas[j.i + k]; if (fin(v) && v > 0 && dt && (!primeiroDia || dt >= primeiroDia)) { d.push(dt); c.push(v); } });
            seriesLongas.set(t, d.length ? { d, c } : null);
          } catch (e) { /* tenta de novo na próxima conta */ }
        }));
      } catch (e) { /* fica sem: a tela diz sem cotação */ }
    }
    const TIPO_OUTRO = { fii: 'FII', fiagro: 'Fiagro', etf: 'ETF', acao: 'Ação', unit: 'Unit' };
    const SETOR_OUTRO = { fii: 'Fundos imobiliários', fiagro: 'Fiagro', etf: 'ETFs', acao: 'Outras ações', unit: 'Outras ações' };
    /** O que a conta precisa de um papel, venha do pacote do site ou do consolidador. */
    function info(t) {
      if (ehRf(t)) {
        const it = rfItem(t); const u = ctx?.rf?.[t]?.serie?.u;
        return it ? { site: false, n: rfNome(it), setor: rfClasse(it), rotulo: rfTipoNome(it), preco: u?.length ? u[u.length - 1] : null, d1: null, pv: [], ev: [] } : null;
      }
      const e = EMP[t];
      if (e) return { site: true, n: e.n, setor: e.s, preco: fin(e.preco) && e.preco > 0 ? e.preco : null, d1: fin(e.ret?.d1) ? e.ret.d1 : null, pv: e.pv || [], ev: e.ev || [] };
      const o = OUTROS[t];
      if (!o) return null;
      const s = seriesLongas.get(t);
      return { site: false, n: o.n, setor: SETOR_OUTRO[o.tipo] || 'Outros', rotulo: TIPO_OUTRO[o.tipo] || 'Outro', preco: s ? s.c[s.c.length - 1] : null, dataPreco: s ? s.d[s.d.length - 1] : null, d1: null, pv: o.pv || [], ev: o.ev || [] };
    }
    const conhecido = (t) => !!(EMP[t] || OUTROS[t]);
    function serieDoPacote(t) {
      if (!EMP[t]) return seriesLongas.get(t) || null;
      const s = P.series?.[t];
      if (!s) return null;
      const d = []; const c = [];
      s.forEach((v, i) => { if (v != null && fin(v)) { d.push(datasPacote[i]); c.push(v); } });
      return d.length ? { d, c } : null;
    }
    /** Série no calendário do pacote (P.datas), com o último preço repetido nos dias sem negócio. */
    function serieAlinhada(t) {
      if (EMP[t]) return P.series?.[t] || null;
      const s = seriesLongas.get(t);
      if (!s) return null;
      const mapa = new Map(s.d.map((d, i) => [d, s.c[i]]));
      let ult = null;
      return datasPacote.map((d) => { const v = mapa.get(d); if (fin(v)) ult = v; return ult; });
    }
    function fechamentoEm(serie, dt) {
      if (!serie) return null;
      let lo = 0; let hi = serie.d.length - 1; let k = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (serie.d[m] <= dt) { k = m; lo = m + 1; } else hi = m - 1; }
      return k >= 0 ? serie.c[k] : null;
    }
    /*
     * Data da posição inicial lançada sem data (pedido do dono, 17/11/2026: "deixe automaticamente a última data
     * que aquele ativo atingiu aquele preço, como o de entrada, pra pelo menos criar algum gráfico, deixando um
     * aviso"). É o último pregão em que o preço passou pelo preço médio: o fechamento cruzou o PM entre a véspera
     * e o dia, ou fechou nele. O PM é o da corretora agora, na escala de hoje, e a série também. Sem cruzamento
     * desde o começo do histórico, o pregão de fechamento mais perto do PM (`cruzou: false`). `ate`: a posição
     * inicial vem antes das compras e vendas do papel.
     */
    function estimarData(t, pm, ate) {
      const s = serieDoPacote(t);
      if (!s || !s.d.length || !(pm > 0)) return null;
      let fim = s.d.length - 1;
      while (fim >= 0 && ate && s.d[fim] > ate) fim--;
      if (fim < 0) return null;
      for (let k = fim; k >= 0; k--) {
        const b = s.c[k] - pm;
        if (b === 0) return { dt: s.d[k], preco: s.c[k], cruzou: true };
        if (k > 0) { const a = s.c[k - 1] - pm; if (a !== 0 && (a < 0) !== (b < 0)) return { dt: s.d[k], preco: s.c[k], cruzou: true }; }
      }
      let melhor = 0;
      for (let k = 1; k <= fim; k++) if (Math.abs(s.c[k] - pm) < Math.abs(s.c[melhor] - pm)) melhor = k;
      return { dt: s.d[melhor], preco: s.c[melhor], cruzou: false };
    }
    /** Fator para levar um lançamento da data `dt` à escala de hoje (produto dos eventos com data-limite >= dt). */
    const fatorAte = (t, dt) => (info(t)?.ev || []).filter(([ate]) => dt <= ate).reduce((f, [, x]) => f * x, 1);
    /** O fator de um lançamento: a posição com data estimada já vem na escala de hoje (os números da corretora agora). */
    const fatorDo = (l) => (l.est ? 1 : fatorAte(l.t, l.dt));
    const ordenar = (lista) => [...lista].sort((a, b) => a.dt.localeCompare(b.dt) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo] || a.n - b.n);

    function calcular() {
      const { E, M } = motor;
      const hoje = hojeIso();
      const lan = ordenar(cart.lancamentos);
      const tickers = [...new Set(lan.map((l) => l.t))];
      const series = {};
      for (const t of tickers) { const s = serieDoPacote(t); if (s) series[t] = s; }
      const custo = []; const serie = [];
      for (const l of lan) {
        const base = { dt: l.dt, ticker: l.t, taxas: l.taxas || 0, ref: l.n };
        const f = fatorDo(l);
        if (l.tipo === 'inicial') {
          // O que a pessoa tinha na data, na escala daquele dia: pelo preço médio para custo e resultado,
          // pelo fechamento do dia para a rentabilidade.
          custo.push({ ...base, tipo: 'compra', qtd: l.qtd / f, preco: l.preco * f });
          serie.push({ ...base, tipo: 'compra', qtd: l.qtd / f, preco: fechamentoEm(series[l.t], l.dt) ?? l.preco * f });
        } else {
          const tx = { ...base, tipo: l.tipo, qtd: l.qtd / f, preco: l.preco * f };
          custo.push(tx); serie.push(tx);
        }
      }
      const prov = [];
      for (const t of tickers) {
        const mov = custo.filter((x) => x.ticker === t);
        for (const [dc, v, pag, nat] of info(t)?.pv || []) {
          if (!ultimoDia || dc > ultimoDia) continue;
          const q = mov.filter((x) => x.dt <= dc).reduce((s, x) => s + (x.tipo === 'venda' ? -x.qtd : x.qtd), 0);
          if (q <= 1e-6) continue;
          // Líquido do IR do JCP: o que cai na conta, e o que entra na rentabilidade.
          const ir = nat === 'jcp' ? aliquotaJcp(dc) : 0;
          prov.push({ dt: dc, tipo: 'provento', ticker: t, qtd: q, preco: v * (1 - ir), bruto: v, ir, provTipo: nat || 'dividendo', pagamento: pag || null, aReceber: !pag || pag > hoje });
        }
      }
      const cotacoes = {}; const precosAtuais = {};
      for (const t of tickers) {
        const i = info(t);
        if (i && fin(i.preco) && i.preco > 0) { cotacoes[t] = { preco: i.preco, variacaoDia: i.d1, nome: i.n }; precosAtuais[t] = i.preco; }
      }
      // Renda fixa: cada aplicação entra como um papel, com a série de valor por unidade (research/carteira-rf.js).
      const rf = {}; const rfErros = {};
      if (rfMod) {
        for (const it of cart.rf || []) {
          const r = rfMod.motorDaAplicacao(it, { cdi: rfFontes.cdi, ipca: rfFontes.ipca, tesouro: rfFontes.tesouro, ate: hoje });
          if (r.erro) { rfErros[it.id] = r.erro; continue; }
          rf[it.id] = r;
          series[it.id] = { d: r.serie.d, c: r.serie.u };
          custo.push(...r.custo); serie.push(...r.serieTx);
          for (const x of r.proventos) prov.push({ ...x, bruto: x.preco, ir: 0, aReceber: false });
          const u = r.serie.u; const ult = u[u.length - 1];
          if (fin(ult) && ult > 0) { cotacoes[it.id] = { preco: ult, variacaoDia: u.length > 1 && u[u.length - 2] > 0 ? ult / u[u.length - 2] - 1 : null, nome: rfNome(it) }; precosAtuais[it.id] = ult; }
        }
      }
      const cons = E.consolidar([...custo, ...prov], cotacoes);
      const txSerie = [...serie, ...prov];
      // Lançamento com a data de hoje antes da primeira rodada (ou no fim de semana) fica depois do último
      // pregão do pacote: a série vai até ele, senão o motor põe as datas fora de ordem ou deixa a compra de fora.
      // A renda fixa também: a posição da B3 baixada no fim de semana traz a data do download, e a aplicação
      // pelo valor de hoje, o ajuste e o resgate da importação ficam nela.
      const ultimoLanc = lan.length ? lan[lan.length - 1].dt : null;
      const ultimoRf = Object.values(rf).flatMap((r) => [...r.serieTx.map((x) => x.dt), r.serie.d[r.serie.d.length - 1]]).filter(Boolean).sort().pop() || null;
      const ultimoMov = [ultimoLanc, ultimoRf].filter(Boolean).sort().pop() || null;
      const ate = ultimoMov && ultimoDia && ultimoMov > ultimoDia ? ultimoMov : ultimoDia;
      const pontos = (lan.length || Object.keys(rf).length) && ate ? E.serieDiaria(txSerie, series, { ate, precosAtuais }).pontos : [];
      let tir = null;
      try { tir = pontos.length > 20 ? M.xirr(M.fluxosParaXirr(txSerie, cons.patrimonio, ate)) : null; } catch (e) { tir = null; }
      return {
        hoje, lan, tickers, series, custo, serie, prov, cons, pontos, tir, rf, rfErros,
        proventos: E.proventosDetalhados(prov),
        operacoes: E.operacoesDeTrading(custo),
      };
    }

    /** Recorta os pontos no período e refaz o acumulado a partir do novo começo (a regra do recortar interno). */
    function recorte(pontos) {
      if (periodo === 'completo' || pontos.length < 3) return pontos;
      const fim = pontos[pontos.length - 1].dt;
      const de = periodo === 'ano' ? `${fim.slice(0, 4)}-01-01` : menosMeses(fim, { '3M': 3, '6M': 6, '1A': 12 }[periodo]);
      let i0 = pontos.findIndex((p) => p.dt >= de);
      if (i0 < 0) return pontos;
      i0 = Math.max(0, i0 - 1);
      let comp = 1;
      return pontos.slice(i0).map((p, i) => { if (i > 0) comp *= 1 + p.retorno; return { ...p, retorno: i === 0 ? 0 : p.retorno, acumulado: comp - 1 }; });
    }
    function serieBench(k) {
      const c = P.benchmarks?.[k]?.c;
      const d = []; const v = [];
      (c || []).forEach((x, i) => { if (fin(x)) { d.push(datasPacote[i]); v.push(x); } });
      return { d, c: v };
    }
    /** Acumulado do índice nas datas dos pontos, a partir do primeiro. */
    function benchNosPontos(k, pts) {
      const s = serieBench(k);
      const base = fechamentoEm(s, pts[0].dt);
      if (!fin(base) || base <= 0) return null;
      return pts.map((p) => { const v = fechamentoEm(s, p.dt); return fin(v) ? v / base - 1 : null; });
    }
    const ultimoFin = (arr) => { for (let i = arr.length - 1; i >= 0; i--) if (fin(arr[i])) return arr[i]; return null; };

    /* ------------------------------------------------------------ peças */
    const parar = () => { paradas.forEach((f) => { try { f(); } catch (e) { /* nada */ } }); paradas = []; };
    const graficoEm = (id, fn) => { const el = raiz && $(`#${id}`, raiz); if (el) { const p = fn(el); if (typeof p === 'function') paradas.push(p); } };
    const card = (titulo, sub, corpo, extra = '', cls2 = '') => `<section class="card mp-card ${cls2}"><div class="card-cab"><div><h3 class="card-titulo">${titulo}</h3>${sub ? `<p class="card-sub">${sub}</p>` : ''}</div>${extra}</div><div class="card-corpo">${corpo}</div></section>`;
    const kpi = (rot, valor, sub, classe = '') => `<div class="mp-kpi"><span class="mp-rot">${rot}</span><b class="${classe}">${valor}</b>${sub ? `<span class="mp-sub">${sub}</span>` : ''}</div>`;
    const ativoCel = (t) => {
      if (ehRf(t)) { const it = rfItem(t); return `<span class="emp mp-rf-cel"><span class="mp-rf-ico mp-rf-${it ? rfClasseCss(it) : 'rf'}">${it ? esc(rfSigla(it)) : 'RF'}</span><span class="emp-txt"><span class="emp-t">${esc(it ? rfNome(it) : t)}</span><span class="emp-n">${esc(it ? rfDetalhe(it) : '')}</span></span></span>`; }
      if (EMP[t]) return `<a class="mp-emp" href="${linkAcao(t)}">${empCel(EMP[t])}</a>`;
      const i = info(t);
      return `<span class="emp">${logo(t, 's')}<span class="emp-txt"><span class="emp-t">${esc(t)}${i?.rotulo ? ` <span class="mp-tipo-tag">${esc(i.rotulo)}</span>` : ''}</span><span class="emp-n">${esc(i?.n || 'fora da cobertura do Prisma')}</span></span></span>`;
    };
    const vazioTxt = (txt) => `<p class="mp-vazio-txt">${txt}</p>`;

    // Pacote sem os campos do Meu Prisma (`pv` e `ev` entraram em 16/11/2026): os números saem sem proventos e
    // sem o ajuste de desdobramento das compras antigas, e a tela diz isso em vez de mostrar conta incompleta calada.
    const pacoteCompleto = () => Object.values(EMP).some((e) => Array.isArray(e.pv) && Array.isArray(e.ev));
    const avisoHtml = () => (problema === 'versao-nova' ? '<div class="mp-aviso">A carteira guardada aqui foi salva por uma versão mais nova do site. Recarregue a página para ver e editar.</div>' : '') + (!pacoteCompleto() ?'<div class="mp-aviso">Os proventos e os ajustes de desdobramento chegam com o pacote de dados da noite; até lá, os números estão sem eles.</div>' : '') + (problema === 'sem-armazenamento'
      ? '<div class="mp-aviso">Este navegador não deixou guardar a carteira (modo privado ou sem espaço). O que você lançar some ao fechar a aba: baixe uma cópia antes de sair.</div>'
      : problema === 'ilegivel'
        ? '<div class="mp-aviso">A carteira guardada neste navegador não pôde ser lida e foi posta de lado, sem apagar. Se você tem uma cópia em arquivo, restaure por ela.</div>'
        : '');

    function barraHtml() {
      const desde = ctx?.lan?.[0]?.dt;
      return `<div class="mp-barra">
        <nav class="mp-abas" aria-label="Seções da carteira">${ABAS.map(([k, r]) => `<button type="button" data-aba="${k}" class="${k === aba ? 'on' : ''}" aria-current="${k === aba ? 'page' : 'false'}">${r}</button>`).join('')}</nav>
        <div class="mp-barra-dir">
          ${aba === 'rentabilidade' || aba === 'resumo' ? `<div class="seg" role="group" aria-label="Período">${PERIODOS.map(([k, r]) => `<button type="button" data-periodo="${k}" class="${k === periodo ? 'on' : ''}">${r}</button>`).join('')}</div>` : ''}
          <button type="button" class="btn mp-novo" data-importar>Importar</button>
          <button type="button" class="btn mp-novo" data-rf-novo>+ Renda fixa</button>
          <button type="button" class="btn btn-cobalto mp-novo" data-novo>+ Lançamento</button>
        </div>
      </div>
      <p class="mp-linha-meta">${desde ? `Desde ${dataBr(desde)} · ` : ''}${ctx?.cons?.abertas?.length || 0} ${ctx?.cons?.abertas?.length === 1 ? 'ativo' : 'ativos'} · ${cart.lancamentos.length} ${cart.lancamentos.length === 1 ? 'lançamento' : 'lançamentos'} · <span data-vq>${esc(rotuloPreco())}</span></p>`;
    }

    /* ------------------------------------------------------------ carteira vazia */
    function vaziaHtml() {
      return `<div class="card mp-boas-vindas">
        <span class="mp-rot">Comece por aqui</span>
        <h3>Monte a sua carteira</h3>
        <p>Lance o que você tem hoje (quantidade e preço médio, como na corretora) ou, se quiser o histórico, as compras e vendas com a data de cada nota. A partir daí o Prisma calcula a rentabilidade contra CDI e Ibovespa, os proventos que você recebeu e vai receber, o resultado de cada operação e o research da The Link em cada papel.</p>
        <div class="mp-boas-bts">
          <button type="button" class="btn btn-cobalto btn-g" data-novo="inicial">Lançar o que eu já tenho</button>
          <button type="button" class="btn btn-g" data-novo="compra">Lançar uma compra</button>
          <button type="button" class="btn btn-g" data-importar>Importar da B3 ou da corretora</button>
          <button type="button" class="btn btn-g" data-rf-novo>Lançar renda fixa</button>
        </div>
        <ul class="mp-boas-lista">
          <li><b>Posição inicial:</b> a quantidade e o preço médio da corretora. A data é opcional: sem ela, o Prisma usa o último pregão em que o papel negociou no seu preço médio, para o gráfico ter história, e avisa que é estimada; com a data real (a partir de ${dataBr(primeiroDia)}), o histórico fica exato.</li>
          <li><b>Compra e venda:</b> data, quantidade e preço da nota. Desdobramento, grupamento e bonificação são ajustados sozinhos.</li>
          <li><b>Proventos:</b> entram sozinhos, pela quantidade que você tinha na data-com.</li>
          <li><b>Renda fixa:</b> Tesouro Direto pelo preço oficial do Tesouro; CDB, LCI, LCA, CRI, CRA, debênture e outros pela taxa contratada (% do CDI, CDI +, IPCA + ou prefixado); fundos, previdência e cripto pelo valor que você informar.</li>
          <li><b>Importar:</b> o extrato da Área do Investidor da B3 (todas as corretoras de uma vez), a posição consolidada da XP ou a planilha de outro consolidador. Você confere papel por papel antes de entrar.</li>
        </ul>
        <p class="mp-nota">Entram as ${Object.keys(EMP).length} ações, units e BDRs que o Prisma cobre${Object.keys(OUTROS).length ? ` e mais ${Object.keys(OUTROS).length} FIIs, Fiagros, ETFs e ações com histórico de preço` : ''}. FI-Infra e os BDRs fora da cobertura ainda não.</p>
      </div>${copiaHtml()}`;
    }

    /* ------------------------------------------------------------ resumo */
    function diaDaCarteira(abertas) {
      let dia = 0; let base = 0;
      for (const p of abertas) {
        if (!p.temPreco || !fin(p.variacaoDia)) continue;
        const v = p.valorMercado; const ontem = v / (1 + p.variacaoDia);
        dia += v - ontem; base += ontem;
      }
      return { dia, pct: base > 0 ? dia / base : null };
    }
    function proventos12m(prov) {
      if (!ultimoDia) return 0;
      const de = menosMeses(ultimoDia, 12);
      return prov.filter((x) => x.dt > de).reduce((s, x) => s + x.qtd * x.preco, 0);
    }
    function kpisResumo(pts) {
      const c = ctx.cons;
      const fim = pts[pts.length - 1];
      const d = diaDaCarteira(c.abertas);
      const p12 = proventos12m(ctx.prov);
      const aReceber = ctx.prov.filter((x) => x.aReceber).reduce((s, x) => s + x.qtd * x.preco, 0);
      const resPct = c.custoDasAbertas > 0 ? c.naoRealizado / c.custoDasAbertas : null;
      return `<div class="mp-kpis">
        ${kpi('Patrimônio', brl(c.patrimonio), `custo de ${brl(c.custoDasAbertas)} pelo preço médio`)}
        ${kpi('No período', fim ? pct(fim.acumulado, 2, true) : '—', pts.length > 1 ? `desde ${dataBr(pts[0].dt)}, com proventos` : 'a partir do próximo pregão', fim ? cls(fim.acumulado) : '')}
        ${kpi('TIR anualizada', fin(ctx.tir) ? pct(ctx.tir, 2, true) : '—', fin(ctx.tir) ? 'com aportes e proventos' : 'aparece com um mês de histórico', fin(ctx.tir) ? cls(ctx.tir) : '')}
        ${kpi('Proventos em 12 meses', brl(p12), `${c.custoDasAbertas > 0 ? `${pct(p12 / c.custoDasAbertas, 1)} do custo` : ''}${aReceber > 0 ? `${c.custoDasAbertas > 0 ? ' · ' : ''}${brl(aReceber)} a receber` : ''}`)}
        ${kpi('Resultado', brlS(c.naoRealizado), `${fin(resPct) ? `${pct(resPct, 1, true)} sobre o preço médio` : 'sobre o preço médio'}${Math.abs(c.realizado) > 0.5 ? ` · ${brlS(c.realizado)} em vendas` : ''}`, cls(c.naoRealizado))}
        ${kpi('Variação no dia', brlS(d.dia), `${fin(d.pct) ? `${pct(d.pct, 2, true)} no último pregão` : 'no último pregão'}${c.abertas.some((p) => !EMP[p.ticker]) ? '; FIIs, ETFs e ações de fora do pacote ficam no fechamento anterior' : ''}`, cls(d.dia))}
      </div>`;
    }
    /** As posições na ordem da pessoa (`cart.ordem`); as que não estão nela vêm depois, por valor. */
    function posicoesEmOrdem() {
      const ab = ctx.cons.abertas;
      const ordem = new Map((cart.ordem || []).map((t, i) => [t, i]));
      if (!ordem.size) return ab;
      const lugar = (p) => (ordem.has(p.ticker) ? ordem.get(p.ticker) : 1e6);
      return [...ab].sort((a, b) => lugar(a) - lugar(b) || b.valorMercado - a.valorMercado);
    }
    const estimadaDe = (t) => cart.lancamentos.find((l) => l.t === t && l.tipo === 'inicial' && l.est) || null;
    function posicoesHtml() {
      const ab = posicoesEmOrdem().filter((p) => !ehRf(p.ticker));
      if (!ab.length && (cart.rf || []).length && !cart.lancamentos.length) return '';
      if (!ab.length) return card('Posições', 'Nenhum ativo em carteira hoje', vazioTxt('Todas as posições foram vendidas. O histórico continua nas abas de Rentabilidade e Operações.'));
      const maxPeso = Math.max(...ab.map((p) => p.peso || 0)) || 1;
      const linhas = ab.map((p, i) => {
        const e = EMP[p.ticker];
        const g = e?.guia;
        const equipe = g?.rec ? `${recChip(g.rec)}${fin(g.alvo) ? `<small class="mp-alvo">alvo ${brl(g.alvo)}${fin(g.potencial) ? ` (${pct(g.potencial, 0, true)})` : ''}</small>` : ''}` : e?.guiaV ? '<span class="rec rec-oculta">Recomendação</span>' : '<span class="mudo">—</span>';
        const sistema = e?.tipo !== 'bdr' && e?.v?.veredito ? chipV(e.v.veredito) : e?.tipo !== 'bdr' && e?.v?.vV ? '<span class="chip-v chip-oculto">Leitura</span>' : '<span class="mudo">—</span>';
        const est = estimadaDe(p.ticker);
        // Editando: subir, descer, editar e excluir o papel; fora disso, lançar compra e venda.
        const acoes = editandoPos
          ? `<button class="mp-mini-bt" type="button" data-mover="${p.ticker}" data-dir="-1"${i === 0 ? ' disabled' : ''} title="Subir ${p.ticker}" aria-label="Subir ${p.ticker}">↑</button><button class="mp-mini-bt" type="button" data-mover="${p.ticker}" data-dir="1"${i === ab.length - 1 ? ' disabled' : ''} title="Descer ${p.ticker}" aria-label="Descer ${p.ticker}">↓</button><button class="mp-mini-bt" type="button" data-pos-editar="${p.ticker}" title="Editar ${p.ticker}" aria-label="Editar ${p.ticker}">✎</button><button class="mp-mini-bt mp-bt-perigo" type="button" data-pos-excluir="${p.ticker}" title="Excluir ${p.ticker} da carteira" aria-label="Excluir ${p.ticker} da carteira">×</button>`
          : `<button class="mp-mini-bt" type="button" data-novo="compra" data-t="${p.ticker}" title="Lançar compra de ${p.ticker}" aria-label="Lançar compra de ${p.ticker}">+</button><button class="mp-mini-bt" type="button" data-novo="venda" data-t="${p.ticker}" title="Lançar venda de ${p.ticker}" aria-label="Lançar venda de ${p.ticker}">−</button>`;
        return `<tr data-linha="${p.ticker}">
          <td class="mp-c-ativo">${ativoCel(p.ticker)}${est ? `<small class="mp-est" title="Sem a data da compra: o último pregão em que ${p.ticker} negociou no seu preço médio">desde ${dataBr(est.dt)} · data estimada</small>` : ''}</td>
          <td class="mp-c-peso"><span class="mp-peso"><i style="width:${((p.peso || 0) / maxPeso * 100).toFixed(1)}%"></i></span><span class="mp-peso-n">${pct(p.peso, 1)}</span></td>
          <td class="num mp-c-qtd"><span class="mp-duas">${qtdTxt(p.qtd)}<small><span class="mp-so-cel">&nbsp;${p.qtd === 1 ? 'ação' : 'ações'} · </span>PM ${brl(p.pm)}</small></span></td>
          <td class="num mp-c-cot">${!p.temPreco ? '<span class="mudo">sem cotação</span>' : e ? `<span class="mp-duas"><span data-vp="${p.ticker}">${brl(p.preco)}</span><small data-vds="${p.ticker}">${deltaS(p.variacaoDia, 2)}</small></span>` : `<span class="mp-duas">${brl(p.preco)}<small>fechamento ${info(p.ticker)?.dataPreco ? dataBr(info(p.ticker).dataPreco).slice(0, 5) : ''}</small></span>`}</td>
          <td class="num mp-c-valor"><b>${brl(p.valorMercado)}</b></td>
          <td class="num mp-c-res"><span class="mp-res">${deltaS(p.naoRealizadoPct, 1)}<small>${brlS(p.naoRealizado)}</small></span></td>
          ${MOSTRAR_EQUIPE ? `<td class="mp-c-eq mp-so-pago">${equipe}</td>` : ''}
          <td class="mp-c-sis mp-so-pago">${sistema}</td>
          <td class="mp-acoes">${acoes}</td>
        </tr>`;
      }).join('');
      const botoes = `${editandoPos && cart.ordem?.length ? '<button type="button" class="btn mp-btn-p" data-ordem-valor>Ordem por valor</button>' : ''}<button type="button" class="btn mp-btn-p${editandoPos ? ' btn-cobalto' : ''}" data-editar-pos aria-pressed="${editandoPos}">${editandoPos ? 'Concluir' : 'Editar posições'}</button>`;
      const sub = editandoPos ? 'Mude a ordem com as setas, edite a posição (quantidade, preço médio e data) ou exclua o papel da carteira.'
        : `${ab.length} ${ab.length === 1 ? 'papel' : 'papéis'}, a mercado${cart.ordem?.length ? ', na sua ordem' : ''}.${MOSTRAR_EQUIPE ? ' A recomendação e o alvo são da equipe da The Link Research;' : ''} o Sistema de valor lê só os números.`;
      return `<section class="card mp-card mp-pos-card${editandoPos ? ' mp-editando' : ''}"><div class="card-cab"><div><h3 class="card-titulo">Posições</h3><p class="card-sub">${sub}</p></div><div class="mp-pos-bts">${botoes}</div></div>
        <div class="tabela-envolve"><table class="tabela mp-tabela mp-pos"><thead><tr><th>Ativo</th><th>Peso</th><th class="num">Quantidade</th><th class="num">Cotação</th><th class="num">Valor</th><th class="num">Resultado</th>${MOSTRAR_EQUIPE ? `<th>Equipe${CADEADO_PAGO}</th>` : ''}<th>Sistema de valor${CADEADO_PAGO}</th><th></th></tr></thead><tbody id="mp-linhas">${linhas}</tbody></table></div>
        <p class="mp-aviso-legal">${MOSTRAR_EQUIPE ? 'A recomendação e o alvo são os que a equipe publica para todos no Guia de Ações, não uma recomendação para a sua carteira. ' : ''}Conteúdo informativo, preparado pela equipe de análise. Não constitui oferta nem recomendação individual de investimento; rentabilidade passada não garante resultado futuro.</p></section>`;
    }
    function alocacaoHtml() {
      const ab = ctx.cons.abertas.filter((p) => p.valorMercado > 0);
      const total = ab.reduce((s, p) => s + p.valorMercado, 0);
      if (!total) return '';
      const grupos = new Map();
      for (const p of ab) { const s = info(p.ticker)?.setor || 'Outros'; grupos.set(s, (grupos.get(s) || 0) + p.valorMercado); }
      const lista = [...grupos.entries()].sort((a, b) => b[1] - a[1]);
      const dolar = ab.filter((p) => EMP[p.ticker]?.tipo === 'bdr').reduce((s, p) => s + p.valorMercado, 0);
      const cores = ['--e1', '--e2', '--e3', '--e4', '--e5', '--e6'];
      const rosca = G.rosca(lista.map(([nome, v], i) => ({ valor: v, cor: css(cores[i % cores.length]), nome })), { tam: 148, esp: 16, centro: `<span class="mp-rosca-centro"><b>${lista.length}</b><small>${lista.length === 1 ? 'setor' : 'setores'}</small></span>` });
      return card('Alocação por setor', `a mercado${dolar > 0 ? ` · ${pct(dolar / total, 0)} em BDRs, em dólar` : ''}`, `<div class="mp-aloc"><div class="mp-aloc-rosca">${rosca}</div><div class="mp-aloc-lista">${lista.map(([nome, v], i) => `<div class="mp-aloc-item"><i style="background:var(${cores[i % cores.length]})"></i><span>${esc(nome)}</span><b>${pct(v / total, 1)}</b></div>`).join('')}</div></div>`);
    }
    function prismaHtml() {
      const ab = ctx.cons.abertas.filter((p) => p.valorMercado > 0 && EMP[p.ticker]?.fat);
      const total = ab.reduce((s, p) => s + p.valorMercado, 0);
      if (!total) return '';
      const media = (k) => { let s = 0; let w = 0; for (const p of ab) { const v = EMP[p.ticker].fat[k]; if (fin(v)) { s += v * p.valorMercado; w += p.valorMercado; } } return w ? s / w : null; };
      const E = G.ESPECTRO || [];
      const leque = G.leque([
        { nome: 'Valor', valor: media('valor'), cor: E[0] }, { nome: 'Qualidade', valor: media('qualidade'), cor: E[1] }, { nome: 'Crescimento', valor: media('crescimento'), cor: E[2] },
        { nome: 'Dividendos', valor: media('dividendos'), cor: E[3] }, { nome: 'Momento', valor: media('momento'), cor: E[4] }, { nome: 'Risco baixo', valor: media('risco'), cor: E[5] },
      ], { w: 380, h: 270 });
      const temBdr = ab.some((p) => EMP[p.ticker]?.tipo === 'bdr');
      const semNota = ctx.cons.abertas.some((p) => p.valorMercado > 0 && !EMP[p.ticker]?.fat);
      return `<section class="card painel prisma-card mp-prisma"><div class="painel-rot"><span>Prisma da carteira</span><span style="color:var(--escuro-tinta-3)">média ponderada pelo peso</span></div><div class="leque">${leque}</div><p>As notas de cada ação, de 0 a 100, pesadas pelo valor na carteira. É uma média de notas, não um percentil${temBdr ? ': nos BDRs, valor, qualidade, crescimento e dividendos comparam com os outros BDRs' : ''}.${semNota ? ' FIIs, ETFs e ações fora da cobertura não têm nota e ficam fora da média.' : ''}</p></section>`;
    }
    function agendaHtml() {
      const itens = [];
      for (const x of ctx.prov.filter((p) => p.aReceber)) itens.push({ data: x.pagamento || x.dt, html: `<b>${esc(x.ticker)}</b> paga ${brl(x.qtd * x.preco)} de ${NATUREZA[x.provTipo] || 'provento'}${x.pagamento ? ` em ${dataBr(x.pagamento)}` : ', data de pagamento a definir'}`, tipo: 'prov' });
      for (const it of cart.rf || []) { if (it.venc && it.venc >= ctx.hoje && it.venc <= menosMeses(ctx.hoje, -12) && ctx.cons.abertas.some((p) => p.ticker === it.id)) itens.push({ data: it.venc, html: `<b>${esc(rfNome(it))}</b> vence em ${dataBr(it.venc)}`, tipo: 'venc' }); }
      for (const p of ctx.cons.abertas) { const b = EMP[p.ticker]?.proximoBalanco; if (b?.data && b.data >= ctx.hoje) itens.push({ data: b.data, html: `<b>${esc(p.ticker)}</b> divulga o balanço${b.periodo ? ` do ${esc(b.periodo)}` : ''} em ${dataBr(b.data)}${b.hora ? `, ${esc(b.hora)}` : ''}`, tipo: 'bal' }); }
      itens.sort((a, b) => String(a.data).localeCompare(String(b.data)));
      if (!itens.length) return '';
      return card('Na agenda da carteira', 'proventos a receber e balanços dos seus papéis', `<ul class="mp-agenda">${itens.slice(0, 10).map((x) => `<li class="mp-ag-${x.tipo}"><span class="mp-ag-data">${x.data ? `${x.data.slice(8, 10)}/${x.data.slice(5, 7)}` : '—'}</span><span>${x.html}</span></li>`).join('')}</ul>`);
    }
    function encerradasHtml() {
      const f = ctx.cons.fechadas;
      if (!f.length) return '';
      return card('Posições encerradas', 'resultado já realizado', `<div class="tabela-envolve"><table class="tabela mp-tabela-simples"><thead><tr><th>Ativo</th><th class="num">Comprado</th><th class="num">Vendido</th><th class="num">Resultado</th><th class="num">Proventos</th><th class="num">Total</th><th class="num">Último evento</th></tr></thead><tbody>${f.map((p) => `<tr><td>${ativoCel(p.ticker)}</td><td class="num">${brl(p.comprado)}</td><td class="num">${brl(p.vendido)}</td><td class="num">${brlS(p.realizado)}</td><td class="num">${brl(p.proventos)}</td><td class="num"><b>${brlS(p.realizado + p.proventos)}</b></td><td class="num">${dataBr(p.ultimoEvento)}</td></tr>`).join('')}</tbody></table></div>`);
    }
    /*
     * Carteira nova: o gráfico começa no dia da primeira posição e cresce a cada pregão. Nada antes disso
     * (16/11/2026, pedido do dono: a "carteira de hoje no passado" mostrava rentabilidade de antes da
     * carteira existir e foi retirada).
     */
    const comecoTxt = () => { const d = ctx.lan[0]?.dt; return d ? `A carteira começa em ${dataBr(d)}. ` : ''; };
    /** O aviso de que a data de entrada foi estimada pelo preço médio, enquanto a pessoa não puser a real. */
    function avisoEstimadas() {
      const est = ctx.lan.filter((l) => l.est && ctx.cons.abertas.some((p) => p.ticker === l.t));
      if (!est.length) return '';
      const lista = est.map((l) => `<b>${esc(l.t)}</b> desde ${dataBr(l.dt)}`);
      const juntar = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);
      return `<div class="mp-aviso mp-aviso-est"><b>Data de entrada estimada</b> em ${est.length === 1 ? 'uma posição' : `${est.length} posições`}: ${juntar(lista)}. Sem a data da compra, o Prisma usou o último pregão em que cada papel negociou no seu preço médio, para o gráfico ter história; a rentabilidade e os proventos contam a partir daí. <button type="button" class="mp-link" data-ir-lanc="${est.length === 1 ? esc(est[0].t) : ''}">Pôr a data real</button></div>`;
    }

    /*
     * Raio-X da equipe (funil de assinatura, 24/11/2026): "A equipe tem recomendação para X dos seus Y papéis:
     * A compras, B neutros, C vendas". A contagem aparece para todos; QUAIS são fica com os assinantes, e para o
     * visitante entra o botão de assinar (origem raio-x). Com a cobrança ligada e sem o plano, o navegador não
     * tem a recomendação de papel nenhum: X sai do `guiaV` do pacote e A, B e C vêm da rota, que só devolve
     * números (/api/assinatura?acao=raiox; com menos de 3 papéis cobertos nem a divisão vem). MOSTRAR_EQUIPE
     * desligado tira o bloco inteiro.
     */
    const rxDaRota = { chave: '', r: null };
    function raioX() {
      const papeis = ctx.cons.abertas.filter((p) => p.valorMercado > 0 && !ehRf(p.ticker)).map((p) => p.ticker);
      const com = papeis.filter((t) => EMP[t]?.guia?.rec || EMP[t]?.guiaV);
      const local = papeis.filter((t) => EMP[t]?.guia?.rec);
      // Sem o lado pago no navegador (vitrine): a divisão por tipo é a da rota.
      const semLado = local.length < com.length || (!local.length && !!P.vitrine);
      const por = { compra: [], neutro: [], venda: [] };
      for (const t of local) por[EMP[t].guia.rec]?.push(t);
      return { papeis, com: com.length, semLado, por, chave: papeis.join(',') };
    }
    const plural = (n, um, varios) => `<b>${n}</b> ${n === 1 ? um : varios}`;
    const contaTxt = (c) => (c ? `: ${plural(c.compra, 'compra', 'compras')}, ${plural(c.neutro, 'neutro', 'neutros')} e ${plural(c.venda, 'venda', 'vendas')}` : '');
    function raioXHtml() {
      if (!MOSTRAR_EQUIPE) return '';
      const rx = raioX();
      if (!rx.papeis.length) return '';
      if (!rx.com) return `<section class="card mp-raiox"><div class="mp-rx-txt"><span class="mp-rx-rot">Raio-X da equipe</span><p>A equipe da The Link Research ainda não tem recomendação para os papéis da sua carteira.</p></div></section>`;
      const conta = rx.semLado ? (rxDaRota.chave === rx.chave && rxDaRota.r && !rxDaRota.r.poucos ? rxDaRota.r : null) : { compra: rx.por.compra.length, neutro: rx.por.neutro.length, venda: rx.por.venda.length };
      const grupo = (rot, lista) => (lista.length ? `<span class="mp-rx-grupo"><b>${rot}</b> ${lista.map((t) => `<a href="${linkAcao(t)}">${esc(t)}</a>`).join(', ')}</span>` : '');
      const detalhe = rx.semLado ? '' : `<div class="mp-rx-det">${grupo('Compra', rx.por.compra)}${grupo('Neutro', rx.por.neutro)}${grupo('Venda', rx.por.venda)}</div>`;
      return `<section class="card mp-raiox"><div class="mp-rx-txt"><span class="mp-rx-rot">Raio-X da equipe</span>
          <p>A equipe da The Link Research tem recomendação para <b>${rx.com}</b> ${rx.papeis.length === 1 ? 'do seu <b>1</b> papel' : `dos seus <b>${rx.papeis.length}</b> papéis`}<span id="mp-rx-conta">${contaTxt(conta)}</span>.</p>
          ${detalhe}
          <small>É a recomendação que a equipe publica para todos no Guia, não uma recomendação para a sua carteira.</small></div>
        <div class="mp-rx-trava"><span>Quais são compra, neutro e venda, com o preço-alvo de cada uma, ficam com os planos Investidor, Pro e Black.</span><a class="btn btn-cobalto" href="#/planos" data-origem="raio-x" data-anual>Assinar</a></div>
      </section>`;
    }
    /** A divisão por tipo que vem da rota, para quem não tem o lado pago: pede uma vez por carteira e preenche. */
    function montarRaioX() {
      if (!MOSTRAR_EQUIPE) return;
      const rx = raioX();
      if (!rx.semLado || !rx.com || rxDaRota.chave === rx.chave || !window.PrismaPlano?.raioX) return;
      rxDaRota.chave = rx.chave; rxDaRota.r = null;
      window.PrismaPlano.raioX(rx.papeis).then((r) => {
        if (rxDaRota.chave !== rx.chave) return;
        rxDaRota.r = r;
        const el = raiz && $('#mp-rx-conta', raiz);
        if (el && r && !r.poucos) el.innerHTML = contaTxt(r);
      });
    }

    function resumoHtml() {
      const pts = recorte(ctx.pontos);
      return `${raioXHtml()}${kpisResumo(pts)}
        ${avisoEstimadas()}
        ${card('Evolução do patrimônio', `${pts.length > 1 ? `${dataBr(pts[0].dt)} a ${dataBr(pts[pts.length - 1].dt)} · ` : ''}o tracejado é o dinheiro aplicado (a posição inicial entra pelo valor de mercado do dia dela)`, '<div class="grafico" id="mp-g-evo"></div>')}
        ${posicoesHtml()}
        ${rfHtml()}
        <div class="mp-grade-2">${alocacaoHtml()}${prismaHtml()}</div>
        ${classeECorretoraHtml()}
        ${agendaHtml()}
        ${encerradasHtml()}`;
    }
    function montarResumo() {
      montarRaioX();
      const pts = recorte(ctx.pontos);
      if (pts.length < 2) { const el = raiz && $('#mp-g-evo', raiz); if (el) el.innerHTML = vazioTxt(ctx.pontos.length < 2 ? `${comecoTxt()}O gráfico aparece a partir do segundo pregão.` : 'Período curto demais para desenhar. Escolha um período maior.'); return; }
      graficoEm('mp-g-evo', (el) => G.linha(el, {
        datas: pts.map((p) => p.dt),
        series: [{ nome: 'Patrimônio', cor: css('--cobalto'), valores: pts.map((p) => p.patrimonio), area: true }, { nome: 'Aplicado', cor: css('--tinta-4'), valores: pts.map((p) => p.fluxo), tracejada: true }],
        altura: 280, fmtY: (x) => (Math.abs(x) >= 1e6 ? `R$ ${num(x / 1e6, 1)} mi` : `R$ ${num(x / 1e3, 0)} mil`), fmtDica: (x) => brl(x),
      }));
    }

    /* ------------------------------------------------------------ rentabilidade */
    function rentabilidadeHtml() {
      const pts = recorte(ctx.pontos);
      if (pts.length < 3) return card('Rentabilidade', '', vazioTxt(`${comecoTxt()}A rentabilidade, os indicadores e o mês a mês precisam de alguns pregões de histórico e começam a aparecer sozinhos. Para ter o passado, lance a posição inicial numa data antiga, ou as compras com a data de cada nota.`));
      const fim = pts[pts.length - 1].acumulado;
      const chips = [`<span class="mp-bench-bt on mp-bench-carteira"><i style="background:var(--cobalto)"></i>${esc(nomeDaCarteira())} <b class="${cls(fim)}">${pct(fim, 2, true)}</b></span>`]
        .concat(BENCH.map(([k, cor]) => { const v = benchNosPontos(k, pts); const u = v ? ultimoFin(v) : null; return `<button type="button" class="mp-bench-bt${benchLigado.has(k) ? ' on' : ''}" data-bench="${k}" aria-pressed="${benchLigado.has(k)}"><i style="background:var(${cor})"></i>${esc(nomeBench(k))} <b>${pct(u, 2, true)}</b></button>`; }));
      const ind = motor.M.indicadores(pts, serieBench(principal), serieBench('CDI'));
      const linhaInd = (rot, val, sub = '') => `<div class="mp-ind"><span>${rot}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
      const indicadores = ind ? `<div class="mp-inds">
          ${linhaInd('Retorno', pct(ind.retornoTotal, 2, true), 'no período')}
          ${linhaInd('Retorno anualizado', pct(ind.retornoAnualizado, 2, true))}
          ${linhaInd('Volatilidade', pct(ind.volatilidade, 1), 'anualizada')}
          ${linhaInd('% do CDI', fin(ind.percentualDoCdi) ? pct(ind.percentualDoCdi, 0) : '—')}
          ${linhaInd('Sharpe', fin(ind.sharpe) ? num(ind.sharpe, 2) : '—', 'contra o CDI')}
          ${linhaInd('Sortino', fin(ind.sortino) ? num(ind.sortino, 2) : '—')}
          ${linhaInd('Beta', fin(ind.beta) ? num(ind.beta, 2) : '—', esc(nomeBench(principal)))}
          ${linhaInd('Alfa de Jensen', fin(ind.alfa) ? pct(ind.alfa, 2, true) : '—', 'ao ano')}
          ${linhaInd('Correlação', fin(ind.correlacao) ? num(ind.correlacao, 2) : '—', esc(nomeBench(principal)))}
          ${linhaInd('Tracking error', fin(ind.trackingError) ? pct(ind.trackingError, 1) : '—')}
          ${linhaInd('Information ratio', fin(ind.informationRatio) ? num(ind.informationRatio, 2) : '—')}
          ${linhaInd('Drawdown máximo', pct(ind.drawdownMaximo, 2))}
        </div>` : vazioTxt('Poucos pregões para os indicadores.');
      const baseSel = `<div class="seg mp-base" role="group" aria-label="Índice de referência">${BENCH.filter(([k]) => k !== 'CDI').map(([k]) => `<button type="button" data-principal="${k}" class="${k === principal ? 'on' : ''}">${esc(nomeBench(k))}</button>`).join('')}</div>`;
      return `${card('Rentabilidade acumulada', `${dataBr(pts[0].dt)} a ${dataBr(pts[pts.length - 1].dt)} · time-weighted, com proventos`, `<div class="mp-bench">${chips.join('')}</div><div class="grafico" id="mp-g-rent"></div>`)}
        ${card('Indicadores', `${ind ? `${ind.dias} pregões · ` : ''}base: ${esc(nomeBench(principal))} e CDI`, indicadores, baseSel)}
        ${mensaisHtml(pts)}
        <div class="mp-grade-2">${card('Drawdown', 'queda desde o topo anterior', `<div class="grafico" id="mp-g-dd"></div><p class="mp-graf-nota">${ddTxt(ind)}</p>`)}${porAtivoHtml(pts)}</div>
        ${riscoHtml()}`;
    }
    function ddTxt(ind) {
      const dd = ind?.drawdown;
      if (!dd || !(dd.maximo < 0)) return 'Sem queda no período.';
      return `Pior queda de ${pct(dd.maximo, 2)}, de ${dataBr(dd.inicio)} a ${dataBr(dd.fundo)}; ${dd.recuperacao ? `recuperada em ${dataBr(dd.recuperacao)}` : 'ainda não recuperada'}.`;
    }
    function mensaisHtml(pts) {
      const M = motor.M;
      const mens = M.retornosMensais(pts.slice(1).length ? pts : []);
      if (!mens.length) return '';
      const bench = benchNosPontos(principal, pts);
      const bMes = new Map();
      if (bench) {
        const porMes = new Map();
        pts.forEach((p, i) => { if (fin(bench[i])) porMes.set(p.dt.slice(0, 7), bench[i]); });
        let ant = 0;
        for (const [m, v] of [...porMes.entries()].sort()) { bMes.set(m, (1 + v) / (1 + ant) - 1); ant = v; }
      }
      const porAno = {};
      for (const m of mens) { const [a, mm] = m.mes.split('-'); (porAno[a] ||= {})[Number(mm)] = m.retorno; }
      const corM = (r) => (!fin(r) ? 'var(--papel-2)' : `color-mix(in srgb, ${r >= 0 ? 'var(--alta-viva)' : 'var(--baixa-viva)'} ${Math.round(12 + Math.min(1, Math.abs(r) / 0.06) * 55)}%, var(--papel))`);
      const linhas = Object.keys(porAno).sort().reverse().map((a) => {
        const ms = porAno[a];
        const tot = Object.values(ms).reduce((x, r) => x * (1 + r), 1) - 1;
        const bAno = [...bMes.entries()].filter(([m]) => m.startsWith(a)).reduce((x, [, r]) => x * (1 + r), 1) - 1;
        return `<span class="ano">${a}</span>${Array.from({ length: 12 }, (_, i) => { const r = ms[i + 1]; const b = bMes.get(`${a}-${String(i + 1).padStart(2, '0')}`); return `<span class="cel mp-cel${fin(r) ? '' : ' vazia'}${i >= 6 ? ' c2' : ''}" style="background:${corM(r)}">${fin(r) ? `${pct(r, 1)}${fin(b) ? `<small>${pct(b, 1)}</small>` : ''}` : ''}</span>`; }).join('')}<span class="tot ${cls(tot)}">${pct(tot, 1, true)}${bMes.size ? `<small>${pct(bAno, 1, true)}</small>` : ''}</span>`;
      }).join('');
      const est = M.estatisticasMensais(mens);
      const estat = `<div class="mp-inds mp-inds-6">
        <div class="mp-ind"><span>Meses positivos</span><b>${est.positivos}</b></div>
        <div class="mp-ind"><span>Meses negativos</span><b>${est.negativos}</b></div>
        <div class="mp-ind"><span>Melhor mês</span><b class="${cls(est.maior)}">${pct(est.maior, 2, true)}</b></div>
        <div class="mp-ind"><span>Pior mês</span><b class="${cls(est.menor)}">${pct(est.menor, 2, true)}</b></div>
        <div class="mp-ind"><span>Média mensal</span><b class="${cls(est.mediaMensal)}">${pct(est.mediaMensal, 2, true)}</b></div>
        <div class="mp-ind"><span>Meses acima de zero</span><b>${pct(est.acerto, 0)}</b></div>
      </div>`;
      return card('Retornos mensais', `número menor: ${esc(nomeBench(principal))}`, `<div class="mp-mensais-envolve"><div class="mensais mp-mensais"><span></span>${MES_C.map((m, i) => `<span class="cab${i >= 6 ? ' c2' : ''}">${m}</span>`).join('')}<span class="cab totc">Ano</span>${linhas}</div></div>${estat}`);
    }
    function porAtivoHtml(pts) {
      const ra = motor.E.retornoPorAtivo([...ctx.custo, ...ctx.prov], ctx.series, { de: pts[0].dt, ate: pts[pts.length - 1].dt });
      if (!ra.length) return '';
      const max = Math.max(...ra.map((x) => Math.abs(x.retorno))) || 1;
      return card('Retorno por ativo', 'só os dias em que o papel esteve na carteira, com proventos', `<div class="mp-barras-h">${ra.map((x) => `<div class="mp-bh"><span class="mp-bh-t" title="${esc(ehRf(x.ticker) ? rfNome(rfItem(x.ticker) || {}) : x.ticker)}">${esc(ehRf(x.ticker) ? rfSigla(rfItem(x.ticker) || {}) : x.ticker)}</span><span class="mp-bh-trilho"><i class="${x.retorno >= 0 ? 'pos' : 'neg'}" style="width:${(Math.abs(x.retorno) / max * 100).toFixed(1)}%"></i></span><b class="${cls(x.retorno)}">${pct(x.retorno, 1, true)}</b></div>`).join('')}</div>`);
    }
    /** Risco de cada posição (research/risco.js): quanto cada uma contribui para a volatilidade e o beta da carteira de hoje. */
    function riscoHtml() {
      const R = window.PrismaRisco; const ab = ctx.cons.abertas.filter((p) => p.valorMercado > 0);
      if (!R || !ab.length) return '';
      const r = R.decompor({ posicoes: ab.map((p) => ({ id: p.ticker, valor: p.valorMercado })), series: ctx.series, ref: serieBench(principal), M: motor.M });
      const rot = (t) => (ehRf(t) ? rfNome(rfItem(t) || {}) || t : t);
      return card('Risco de cada posição', `volatilidade e beta da carteira de hoje, no último ano`, R.html(r, { num, dataBr, refNome: esc(nomeBench(principal)), nome: (t, curto) => (curto ? esc(rot(t)) : EMP[t] ? `<a href="${linkAcao(t)}"><b>${esc(t)}</b></a>` : `<b>${esc(rot(t))}</b>`) }));
    }
    function montarRentabilidade() {
      const pts = recorte(ctx.pontos);
      if (pts.length < 3) return;
      const series = [{ nome: nomeDaCarteira(), cor: css('--cobalto'), valores: pts.map((p) => p.acumulado), area: true }];
      for (const [k, cor] of BENCH) { if (!benchLigado.has(k)) continue; const v = benchNosPontos(k, pts); if (v) series.push({ nome: nomeBench(k), cor: css(cor), valores: v, tracejada: k === 'CDI' }); }
      graficoEm('mp-g-rent', (el) => G.linha(el, { datas: pts.map((p) => p.dt), series, altura: 300, fmtY: (x) => pct(x, 0, true), fmtDica: (x) => pct(x, 2, true) }));
      const dd = motor.M.drawdown(pts);
      graficoEm('mp-g-dd', (el) => G.linha(el, { datas: dd.serie.map((x) => x.dt), series: [{ nome: 'Queda', cor: css('--baixa-viva'), valores: dd.serie.map((x) => x.valor), area: true }], altura: 200, fmtY: (x) => pct(x, 0), fmtDica: (x) => pct(x, 2) }));
    }

    /* ------------------------------------------------------------ proventos */
    /** "57% JCP · 43% dividendos": as naturezas que pesam, da maior para a menor (rendimento de FII entra junto). */
    function composicaoProventos(pd) {
      const tot = pd.total || 0;
      if (!tot) return '—';
      const nomes = { dividendo: 'dividendos', jcp: 'JCP', rendimento: 'rendimentos', restituicao: 'restituição', cupom: 'cupons' };
      return Object.entries(pd.porTipo).filter(([, v]) => v / tot >= 0.005).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([k, v]) => `<span class="mp-comp">${pct(v / tot, 0)} ${nomes[k] || k}</span>`).join(' · ');
    }
    function proventosHtml() {
      const pd = ctx.proventos;
      if (!ctx.prov.length) return card('Proventos', '', vazioTxt('Nenhum provento no período da carteira. Eles entram sozinhos, pela quantidade que você tinha em cada data-com.'));
      const c = ctx.cons;
      const p12 = proventos12m(ctx.prov);
      const aRec = ctx.prov.filter((x) => x.aReceber);
      const totRec = aRec.reduce((s, x) => s + x.qtd * x.preco, 0);
      const kpis = `<div class="mp-kpis mp-kpis-5">
        ${kpi('Recebido desde o início', brl(pd.total - totRec), `${pd.lista.length - aRec.length} pagamentos, pela data-com`)}
        ${kpi('Últimos 12 meses', brl(p12), c.custoDasAbertas > 0 ? `${pct(p12 / c.custoDasAbertas, 2)} do custo` : '')}
        ${kpi('Média mensal', brl(pd.mediaMensal), 'nos meses com provento, até 24')}
        ${kpi('A receber', brl(totRec), aRec.length ? `${aRec.length} ${aRec.length === 1 ? 'pagamento' : 'pagamentos'} já declarados` : 'nada declarado')}
        ${kpi('Composição', composicaoProventos(pd), 'do total, por natureza')}
      </div>`;
      const porAtivo = `<div class="tabela-envolve"><table class="tabela mp-tabela-simples"><thead><tr><th>Ativo</th><th class="num">Proventos</th><th class="num">% do total</th><th class="num">Sobre o custo</th></tr></thead><tbody>${pd.ativos.map((a) => { const pos = c.abertas.find((p) => p.ticker === a.ticker); return `<tr><td>${ativoCel(a.ticker)}</td><td class="num"><b>${brl(a.valor)}</b></td><td class="num">${pct(a.valor / (pd.total || 1), 1)}</td><td class="num">${pos && pos.custoTotal > 0 ? pct(pos.proventos / pos.custoTotal, 1) : '<span class="mudo">encerrada</span>'}</td></tr>`; }).join('')}</tbody></table></div>`;
      const linhaCred = (x) => `<tr><td class="num">${dataBr(x.dt)}</td><td class="num">${x.pagamento ? dataBr(x.pagamento) : '<span class="mudo">a definir</span>'}</td><td>${NATUREZA[x.provTipo] || 'Provento'}</td><td>${ativoCel(x.ticker)}</td><td class="num">${qtdTxt(x.qtd)}</td><td class="num"><span class="mp-duas">${num(x.preco, 4)}${x.ir ? `<small>bruto ${num(x.bruto, 4)}, IR de ${pct(x.ir, 1)}</small>` : ''}</span></td><td class="num"><b>${brl(x.qtd * x.preco)}</b></td></tr>`;
      const cabCred = '<thead><tr><th class="num">Data-com</th><th class="num">Pagamento</th><th>Natureza</th><th>Ativo</th><th class="num">Quantidade</th><th class="num">Por ação, líquido</th><th class="num">Total</th></tr></thead>';
      const pagos = pd.lista.filter((x) => !x.aReceber);
      const mostrar = creditosTodos ? pagos : pagos.slice(0, 15);
      return `${kpis}
        ${card('Proventos por mês', 'pela data-com, últimos 36 meses', '<div class="grafico" id="mp-g-prov"></div>')}
        ${aRec.length ? card('A receber', 'já declarados, na quantidade que você tinha na data-com', `<div class="tabela-envolve"><table class="tabela mp-tabela-simples">${cabCred}<tbody>${aRec.sort((a, b) => String(a.pagamento || '9').localeCompare(String(b.pagamento || '9'))).map(linhaCred).join('')}</tbody></table></div>`) : ''}
        <div class="mp-grade-2">${card('Por ativo', 'declarados desde o início, pagos ou a receber', porAtivo)}${card('Créditos', `${pagos.length} recebidos`, `<div class="tabela-envolve"><table class="tabela mp-tabela-simples">${cabCred}<tbody>${mostrar.map(linhaCred).join('')}</tbody></table></div>${pagos.length > 15 ? `<button type="button" class="btn mp-ver-todos" data-creditos>${creditosTodos ? 'Mostrar menos' : `Ver os ${pagos.length}`}</button>` : ''}`)}</div>
        <p class="mp-nota">Valores por ação na escala de hoje. O JCP aparece líquido do IR retido na fonte (15% até 2025 e 17,5% desde 2026, pela Lei Complementar 224/2025), em estimativa pela data-com; a retenção de 10% sobre dividendos acima de R$ 50 mil por mês de uma mesma empresa depende de cada pessoa e não entra, e no BDR o imposto de lá já vem descontado. A quantidade é a do fim da data-com: quem compra nela recebe, quem vende nela não.</p>`;
    }
    function montarProventos() {
      const pd = ctx.proventos;
      if (!pd.meses.length || !ultimoDia) return;
      const fim = ultimoDia.slice(0, 7);
      const meses = [];
      for (let i = 35; i >= 0; i--) { const d = menosMeses(`${fim}-15`, i).slice(0, 7); meses.push(d); }
      const mapa = new Map(pd.meses.map((m) => [m.mes, m.valor]));
      const primeiro = meses.findIndex((m) => mapa.has(m));
      const usar = meses.slice(Math.max(0, primeiro));
      graficoEm('mp-g-prov', (el) => G.barras(el, { categorias: usar.map((m) => mesAno(`${m}-01`)), valores: usar.map((m) => mapa.get(m) || 0), cor: css('--cobalto'), altura: 220, larguraRotulo: 44, destaque: -1, fmt: (x) => (x >= 1000 ? `${num(x / 1000, 1)} mil` : num(x, 0)) }));
    }

    /* ------------------------------------------------------------ operações */
    function operacoesHtml() {
      const c = ctx.cons;
      const op = ctx.operacoes;
      const abertas = c.abertas.length ? `<div class="tabela-envolve"><table class="tabela mp-tabela-simples"><thead><tr><th>Ativo</th><th class="num">Quantidade</th><th class="num">Preço médio</th><th class="num">Cotação</th><th class="num">Valor</th><th class="num">Resultado</th><th class="num">%</th></tr></thead><tbody>${c.abertas.map((p) => `<tr><td>${ativoCel(p.ticker)}</td><td class="num">${qtdTxt(p.qtd)}</td><td class="num">${brl(p.pm)}</td><td class="num">${p.temPreco ? brl(p.preco) : '—'}</td><td class="num"><b>${brl(p.valorMercado)}</b></td><td class="num">${brlS(p.naoRealizado)}</td><td class="num">${deltaS(p.naoRealizadoPct, 1)}</td></tr>`).join('')}</tbody></table></div>` : vazioTxt('Nenhuma posição aberta.');
      const placar = `<div class="mp-kpis mp-kpis-5">
        ${kpi('Resultado realizado', brlS(op.realizado), `${op.encerradas.length} ${op.encerradas.length === 1 ? 'venda' : 'vendas'}`, cls(op.realizado))}
        ${kpi('Acertos', `${op.acertos} de ${op.encerradas.length}`, fin(op.taxaAcerto) ? `${pct(op.taxaAcerto, 0)} das vendas com lucro` : 'sem vendas ainda')}
        ${kpi('Ganho médio', fin(op.ganhoMedio) ? brl(op.ganhoMedio) : '—', 'por venda com lucro', 'alta')}
        ${kpi('Perda média', fin(op.perdaMedia) ? brl(Math.abs(op.perdaMedia)) : '—', 'por venda com prejuízo', 'baixa')}
        ${kpi('Resultado aberto', brlS(c.naoRealizado), 'das posições de hoje, sobre o preço médio', cls(c.naoRealizado))}
      </div>`;
      const encerradas = op.encerradas.length ? `<div class="tabela-envolve"><table class="tabela mp-tabela-simples"><thead><tr><th>Ativo</th><th class="num">Abertura</th><th class="num">Venda</th><th class="num">Dias</th><th class="num">Quantidade</th><th class="num">PM compra</th><th class="num">PM venda</th><th class="num">Resultado</th><th class="num">%</th></tr></thead><tbody>${op.encerradas.map((o) => `<tr><td>${ativoCel(o.ticker)}</td><td class="num">${dataBr(o.abertura)}</td><td class="num">${dataBr(o.encerramento)}</td><td class="num">${num(o.dias, 0)}</td><td class="num">${qtdTxt(o.qtd)}</td><td class="num">${brl(o.pmCompra)}</td><td class="num">${brl(o.pmVenda)}</td><td class="num"><b>${brlS(o.resultado)}</b></td><td class="num">${deltaS(o.retorno, 1)}</td></tr>`).join('')}</tbody></table></div>` : vazioTxt('Nenhuma venda lançada. Cada venda vira uma operação, contra o preço médio da posição.');
      return `${placar}
        ${card('Posições abertas', 'preço médio ponderado, marcado pela cotação do dia', abertas)}
        ${card('Operações encerradas', 'cada venda, contra o preço médio da posição (escala de hoje, depois de desdobramento e bonificação)', encerradas)}`;
    }

    /* ------------------------------------------------------------ lançamentos */
    function lancamentosHtml() {
      const todos = ordenar(cart.lancamentos).reverse();
      const lan = filtroLanc ? todos.filter((l) => l.t === filtroLanc) : todos;
      const linhas = lan.map((l) => {
        const f = fatorDo(l);
        const ajuste = Math.abs(f - 1) > 1e-9 ? `<small class="mp-ajuste" title="Na escala de hoje: ${qtdTxt(l.qtd / f)} a ${brl(l.preco * f)}">ajustado por evento</small>` : '';
        const total = l.qtd * l.preco + (l.tipo === 'venda' ? -(l.taxas || 0) : (l.taxas || 0));
        const data = l.est ? `<span class="mp-data-est" title="Data estimada: o último pregão em que ${l.t} negociou no preço médio. Edite para pôr a data real.">≈ ${dataBr(l.dt)}<small>estimada</small></span>` : dataBr(l.dt);
        const origem = l.orig ? `<small class="mp-orig" title="${esc(`Importado (${ORIGENS[l.orig]})${l.inst ? ` · ${l.inst}` : ''}`)}">${ORIGENS[l.orig]}</small>` : '';
        return `<tr><td class="num">${data}</td><td><span class="mp-tipo mp-tipo-${l.tipo}">${TIPOS_LANC[l.tipo]}</span>${origem}</td><td>${ativoCel(l.t)}</td><td class="num">${qtdTxt(l.qtd)}${ajuste}</td><td class="num">${brl(l.preco)}</td><td class="num">${l.taxas ? brl(l.taxas) : '—'}</td><td class="num"><b>${brl(total)}</b></td><td class="mp-acoes"><button class="mp-icone" type="button" data-editar="${l.n}" aria-label="Editar lançamento" title="Editar">✎</button><button class="mp-icone" type="button" data-excluir="${l.n}" aria-label="Excluir lançamento" title="Excluir">×</button></td></tr>`;
      }).join('');
      const antes = lerAntes();
      const desfazer = antes?.em ? `<div class="mp-aviso mp-aviso-imp">Última importação em ${new Date(antes.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. <button type="button" class="mp-link" data-desfazer-imp>Desfazer a importação</button></div>` : '';
      const filtro = filtroLanc ? `<p class="mp-filtro">Só os lançamentos de <b>${esc(filtroLanc)}</b> · <button type="button" class="mp-link" data-filtro-limpar>mostrar todos</button></p>` : '';
      return `${card('Lançamentos', `${lan.length} ${lan.length === 1 ? 'lançamento' : 'lançamentos'}${filtroLanc ? ` de ${esc(filtroLanc)}` : ''}; os proventos entram sozinhos e não aparecem aqui`, `${desfazer}${filtro}<div class="tabela-envolve"><table class="tabela mp-tabela-simples mp-lanc"><thead><tr><th class="num">Data</th><th>Tipo</th><th>Ativo</th><th class="num">Quantidade</th><th class="num">Preço</th><th class="num">Taxas</th><th class="num">Total</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`, '<span class="mp-pos-bts"><button type="button" class="btn" data-importar>Importar</button><button type="button" class="btn btn-cobalto" data-novo>+ Lançamento</button></span>')}
        <div class="mp-regras card"><h4>Como lançar</h4><ul>
          <li><b>Posição inicial:</b> a quantidade e o preço médio da corretora. A data é opcional: sem ela, o Prisma usa o último pregão em que o papel negociou no seu preço médio e marca a data como estimada; com uma data, é o que você tinha nela, com a quantidade e o preço médio daquele dia. Uma por papel, antes das compras e vendas dele; depois dela, lance só o que mudou.</li>
          <li><b>Compra e venda:</b> data, quantidade e preço da nota de corretagem, como estavam naquele dia. Desdobramento, grupamento e bonificação depois da data são ajustados sozinhos.</li>
          <li><b>Proventos:</b> não precisa lançar. Entram pela quantidade que você tinha no fim de cada data-com.</li>
          <li><b>Até onde volta:</b> o histórico do site começa em ${dataBr(primeiroDia)}; para antes disso, lance a posição inicial nessa data. Na importação, os negócios de antes viram essa posição inicial sozinhos, com o custo médio deles.</li>
          <li><b>Importar:</b> o extrato da Área do Investidor da B3, a posição consolidada da XP ou uma planilha. Importar de novo não duplica nada: entra só o que ainda não está aqui.</li>
        </ul></div>
        ${copiaHtml()}`;
    }
    const copiaHtml = () => `<div id="mp-conta-caixa">${contaHtml()}</div><div class="mp-copia">
        <p>${conta.sessao ? 'A carteira fica neste navegador e na sua conta. A cópia em arquivo continua valendo como reserva.' : conta.cfg ? 'Sem entrar na conta, a carteira fica só neste navegador: guarde uma cópia.' : 'A carteira fica guardada neste navegador. O login, para ver no celular e no computador, vem com as assinaturas; até lá, guarde uma cópia.'}</p>
        <div class="mp-copia-bts"><button class="btn" type="button" data-baixar-copia>Baixar cópia</button><button class="btn" type="button" data-restaurar-copia>Restaurar cópia</button><input type="file" id="mp-arquivo" accept="application/json,.json" hidden></div>
      </div>`;

    /* ------------------------------------------------------------ conta: login pelo Google e a carteira na nuvem */
    const conta = { cfg: undefined, sessao: null, sinc: null, erro: null };
    const lerSessao = () => { try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null'); } catch (e) { return null; } };
    // Com o módulo de conta (research/conta.js) o login também é por e-mail, e o botão leva à tela de entrada.
    const rotEntrar = () => (window.PrismaConta?.entrar ? 'Entrar ou criar conta' : 'Entrar com Google');
    const fraseEntrar = () => (window.PrismaConta?.entrar ? 'Entre na sua conta' : 'Entre com o Google');
    // A conta entrou ou saiu por outra tela (research/conta.js): a sessão em memória acompanha a guardada.
    window.addEventListener('prisma:conta', () => { conta.sessao = lerSessao(); if (!conta.sessao) { conta.sinc = null; aoGravar = null; } });
    const gravarSessao = (s) => { try { if (s) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s)); else localStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* fica só na memória */ } conta.sessao = s; };
    /*
     * Login em teste: enquanto o app do Google não for publicado (só os usuários de teste entram), o botão só
     * aparece para quem abriu a página uma vez com `?login=1` (fica no navegador; `?login=0` desliga). Os
     * outros veriam o "acesso bloqueado" do Google. Publicado o app, MEUPRISMA_LOGIN_ABERTO=1 na Vercel abre.
     */
    const LOGIN_TESTE = `${CHAVE}.login-teste`;
    const loginTeste = () => { try { const q = /[?&]login=([01])\b/.exec(location.search); if (q) { if (q[1] === '1') localStorage.setItem(LOGIN_TESTE, '1'); else localStorage.removeItem(LOGIN_TESTE); } return localStorage.getItem(LOGIN_TESTE) === '1'; } catch (e) { return false; } };
    async function configConta() {
      if (conta.cfg !== undefined) return conta.cfg;
      try { const r = await fetch(`/api/meu-prisma-config${loginTeste() ? '?teste=1' : ''}`); const j = r.ok ? await r.json() : {}; conta.cfg = j.url && j.anon ? j : null; } catch (e) { conta.cfg = null; }
      return conta.cfg;
    }
    const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    async function entrar() {
      const cfg = await configConta();
      if (!cfg) return;
      const verificador = b64url(crypto.getRandomValues(new Uint8Array(32)));
      const desafio = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador)));
      sessionStorage.setItem(CHAVE_PKCE, verificador);
      const volta = `${location.origin}${location.pathname}`;
      location.href = `${cfg.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(volta)}&code_challenge=${encodeURIComponent(desafio)}&code_challenge_method=s256`;
    }
    const sessaoDe = (j) => (j?.access_token ? { access_token: j.access_token, refresh_token: j.refresh_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000, usuario: { id: j.user?.id, email: j.user?.email } } : null);
    async function trocarCodigo() {
      const erroLogin = sessionStorage.getItem(CHAVE_ERRO_LOGIN);
      if (erroLogin) { conta.erro = `O login não foi concluído: ${erroLogin}.`; sessionStorage.removeItem(CHAVE_ERRO_LOGIN); sessionStorage.removeItem(CHAVE_PKCE); }
      const codigo = sessionStorage.getItem(CHAVE_CODIGO);
      const verificador = sessionStorage.getItem(CHAVE_PKCE);
      if (!codigo || !verificador) return;
      sessionStorage.removeItem(CHAVE_CODIGO); sessionStorage.removeItem(CHAVE_PKCE);
      const cfg = conta.cfg;
      try {
        const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=pkce`, { method: 'POST', headers: { apikey: cfg.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ auth_code: codigo, code_verifier: verificador }) });
        const s = r.ok ? sessaoDe(await r.json().catch(() => null)) : null;
        if (s?.usuario?.id) gravarSessao(s); else conta.erro = 'O login não foi concluído. Tente de novo.';
      } catch (e) { conta.erro = 'O login não foi concluído (sem resposta). Tente de novo.'; }
    }
    async function sessaoValida() {
      // Outra página do site (o modo Trader) pode ter renovado a sessão: vale a mais nova das duas.
      const guardada = lerSessao();
      if (guardada?.access_token && (guardada.expira || 0) > (conta.sessao?.expira || 0)) conta.sessao = guardada;
      const s = conta.sessao; const cfg = conta.cfg;
      if (!s || !cfg) return null;
      if (Date.now() < s.expira - 60000) return s;
      try {
        const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: cfg.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
        const nova = r.ok ? sessaoDe(await r.json().catch(() => null)) : null;
        if (nova) { if (!nova.usuario?.id) nova.usuario = s.usuario; gravarSessao(nova); return nova; }
      } catch (e) { return s; }
      gravarSessao(null);
      aoGravar = null;
      conta.erro = 'A sessão expirou. Entre de novo para sincronizar.';
      return null;
    }
    // O plano de quem está logado (research/plano.js) pede o token por aqui: um renovador de sessão só na página.
    window.MeuPrisma.token = async () => {
      await configConta();
      if (!conta.sessao) conta.sessao = lerSessao();
      const s = await sessaoValida();
      return s?.access_token ? { token: s.access_token, id: s.usuario?.id || null, email: s.usuario?.email || null } : null;
    };
    const cabecalhos = (cfg, s, extra = {}) => ({ apikey: cfg.anon, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json', ...extra });
    /** A linha da pessoa na tabela (o RLS só deixa ver a própria); undefined sem sessão, null sem linha. */
    async function baixarDaConta() {
      const s = await sessaoValida();
      if (!s) return undefined;
      const cfg = conta.cfg;
      const r = await fetch(`${cfg.url}/rest/v1/meu_prisma_carteiras?select=dados,atualizado_em&user_id=eq.${encodeURIComponent(s.usuario.id)}`, { headers: cabecalhos(cfg, s) });
      if (!r.ok) throw new Error(`conta ${r.status}`);
      return (await r.json())[0] || null;
    }
    async function subirParaConta(c) {
      const s = await sessaoValida();
      if (!s) return false;
      const cfg = conta.cfg;
      try {
        const r = await fetch(`${cfg.url}/rest/v1/meu_prisma_carteiras?on_conflict=user_id`, { method: 'POST', headers: cabecalhos(cfg, s, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify([{ user_id: s.usuario.id, dados: c, atualizado_em: new Date().toISOString() }]) });
        if (!r.ok) throw new Error(`conta ${r.status}`);
        conta.sinc = new Date(); conta.erro = null;
        return true;
      } catch (e) { conta.erro = 'Não deu para guardar na sua conta agora; a carteira segue neste navegador.'; return false; }
    }
    let subida = null;
    const agendarSubida = (c) => { clearTimeout(subida); subida = setTimeout(() => { subirParaConta(c).then(pintarConta); }, 800); };
    function gravarSemSubir(c) { const f = aoGravar; aoGravar = null; gravar(c); aoGravar = f; }
    /** Ao entrar: conta vazia recebe a deste navegador; navegador vazio recebe a da conta; as duas diferentes, a pessoa escolhe. */
    async function sincronizar() {
      try {
        const nuvem = await baixarDaConta();
        if (nuvem === undefined) { pintarConta(); return; }
        if (daVersaoNova(nuvem?.dados)) { conta.erro = 'A carteira da sua conta foi salva por uma versão mais nova do site. Recarregue a página.'; aoGravar = null; pintarConta(); return; }
        const naConta = nuvem?.dados ? carteiraValida(nuvem.dados, hojeIso()) : null;
        const doc = (c) => JSON.stringify([c.lancamentos, c.nome || '', c.rf || null, c.metas || null]);
        const igual = naConta && doc(naConta) === doc(cart);
        if (!naConta) { if (cart.lancamentos.length) await subirParaConta(cart); else conta.sinc = new Date(); }
        else if (igual) conta.sinc = new Date();
        else if (!cart.lancamentos.length || window.confirm(`A carteira da sua conta (${naConta.lancamentos.length} lançamentos, guardada em ${new Date(nuvem.atualizado_em).toLocaleString('pt-BR')}) é diferente da deste navegador (${cart.lancamentos.length} lançamentos).\n\nOK: usar a da conta neste navegador.\nCancelar: guardar a deste navegador na conta.`)) {
          gravarSemSubir(naConta); cart = naConta; conta.sinc = new Date(); atualizar();
        } else await subirParaConta(cart);
      } catch (e) { conta.erro = 'A sua conta não respondeu; a carteira segue neste navegador.'; }
      pintarConta();
    }
    function sair() { gravarSessao(null); try { window.dispatchEvent(new CustomEvent('prisma:conta', { detail: { entrou: false } })); } catch (e) { /* segue */ } conta.sinc = null; conta.erro = null; aoGravar = null; pintarConta(); avisar('Você saiu da conta. A carteira continua neste navegador.'); }
    function contaHtml() {
      if (!conta.cfg) return '';
      const s = conta.sessao;
      return `<div class="mp-conta">${s ? `<span>Conectado como <b>${esc(s.usuario?.email || 'sua conta')}</b>${conta.sinc ? ` · sincronizado às ${conta.sinc.toTimeString().slice(0, 5)}` : ''}</span><button type="button" class="btn" data-sair>Sair</button>` : `<span>${fraseEntrar()} para guardar a carteira e ver no celular e no computador.</span><button type="button" class="btn btn-cobalto" data-entrar>${rotEntrar()}</button>`}${conta.erro ? `<span class="mp-conta-erro">${esc(conta.erro)}</span>` : ''}</div>`;
    }
    /*
     * Conta grátis (funil de assinatura, 24/11/2026). Dois comportamentos:
     *   - convite: para quem não entrou e tem o login disponível, uma faixa discreta no topo chamando para criar a
     *     conta e guardar a carteira. Fecha com "Agora não" e não volta neste navegador.
     *   - conta obrigatória (padrão desde 25/11/2026, decisão do dono: "o login deve ser necessário";
     *     MEUPRISMA_EXIGIR_CONTA=0 na Vercel desliga): a Minha Carteira só abre para quem entrou. Só vale com o login disponível: sem a configuração
     *     da conta (login em teste, variáveis faltando) ninguém conseguiria entrar, e a página segue aberta.
     */
    const CHAVE_CONVITE = `${CHAVE}.convite-fechado`;
    const conviteFechado = () => { try { return localStorage.getItem(CHAVE_CONVITE) === '1'; } catch (e) { return false; } };
    const conviteDentro = () => (!conta.cfg || conta.sessao || conviteFechado() ? ''
      : `<div class="mp-convite"><span><b>Crie a sua conta grátis</b> para guardar a carteira e ver no celular e no computador.</span><span class="mp-convite-bts"><button type="button" class="btn btn-cobalto mp-btn-p" data-entrar>${rotEntrar()}</button><button type="button" class="mp-link" data-convite-fechar>Agora não</button></span></div>`);
    const conviteHtml = () => `<div id="mp-convite-caixa">${conviteDentro()}</div>`;
    const portaHtml = () => `<div class="card mp-boas-vindas"><h3>${window.PrismaPlano?.compraPendente?.() ? 'Entre para continuar a assinatura' : 'Entre para usar a Minha Carteira'}</h3><p>A conta é grátis: com ela a sua carteira fica guardada e aparece no celular e no computador.${cart.lancamentos.length || (cart.rf || []).length ? ' A carteira que já está neste navegador continua aqui e entra na sua conta quando você entrar.' : ''}</p><p><button type="button" class="btn btn-cobalto" data-entrar>${rotEntrar()}</button></p>${conta.erro ? `<p class="mp-conta-erro">${esc(conta.erro)}</p>` : ''}</div>`;
    function pintarConta() {
      const cv = raiz && $('#mp-convite-caixa', raiz);
      if (cv) cv.innerHTML = conviteDentro();
      const el = raiz && $('#mp-conta-caixa', raiz);
      if (el) el.innerHTML = contaHtml();
      const p = raiz && $('.mp-copia p', raiz);
      if (p) p.textContent = conta.sessao ? 'A carteira fica neste navegador e na sua conta. A cópia em arquivo continua valendo como reserva.' : conta.cfg ? 'Sem entrar na conta, a carteira fica só neste navegador: guarde uma cópia.' : p.textContent;
    }

    /* ------------------------------------------------------------ desenho */
    function corpoHtml() {
      if (erroMotor) return `${avisoHtml()}<div class="card mp-boas-vindas"><h3>Não deu para carregar o cálculo da carteira</h3><p>O motor de cálculo não respondeu. Recarregue a página; se continuar, a carteira está guardada e volta quando ele voltar.</p></div>`;
      if (!motor || !ctx) return `${avisoHtml()}<div class="card mp-carregando"><span class="mp-rot">Calculando a carteira…</span></div>`;
      // Conta obrigatória (MEUPRISMA_EXIGIR_CONTA=1 na Vercel, desligada por padrão): sem sessão, só a porta.
      if (conta.cfg?.exigirConta && !conta.sessao) return `${avisoHtml()}${portaHtml()}`;
      if (!cart.lancamentos.length && !(cart.rf || []).length) return `${avisoHtml()}${conviteHtml()}${vaziaHtml()}`;
      const conteudo = aba === 'rentabilidade' ? rentabilidadeHtml() : aba === 'proventos' ? proventosHtml() : aba === 'operacoes' ? operacoesHtml() : aba === 'metas' ? metasHtml() : aba === 'ir' ? irHtml() : aba === 'lancamentos' ? lancamentosHtml() : resumoHtml();
      return `${avisoHtml()}${conviteHtml()}${barraHtml()}<div class="mp-conteudo">${conteudo}</div>${aba === 'lancamentos' ? '' : copiaHtml()}`;
    }
    function desenhar() {
      if (!raiz) return;
      parar();
      raiz.innerHTML = corpoHtml() + modalHtml() + importarHtml() + rfModalHtml();
      pintarNome();
      if (motor && ctx && (cart.lancamentos.length || (cart.rf || []).length)) {
        if (aba === 'resumo') montarResumo();
        else if (aba === 'rentabilidade') montarRentabilidade();
        else if (aba === 'proventos') montarProventos();
      }
      if (modal) prepararModal();
    }
    let rodada = 0;
    /** Conta e desenho. Papel de fora do pacote precisa da série longa antes: baixa e só então conta. */
    async function atualizar() {
      if (!motor) return;
      const minha = ++rodada;
      const tickers = [...cart.lancamentos.map((l) => l.t), ...Object.keys(cart.metas || {})];
      if (tickers.some((t) => !EMP[t])) { await carregarOutros(); await garantirSeries(tickers); }
      if ((cart.rf || []).length) await garantirRf();
      if (minha !== rodada) return;
      try { ctx = calcular(); erroMotor = null; } catch (e) { console.error('Meu Prisma:', e); erroMotor = e; ctx = null; }
      desenhar();
    }

    /* ------------------------------------------------------------ nome da carteira */
    function pintarNome() {
      const t = document.getElementById('mp-titulo');
      if (!t || t.querySelector('#mp-nome-campo')) return;
      t.innerHTML = `<span class="mp-nome">${esc(nomeDaCarteira())}</span><button class="mp-icone mp-renomear" type="button" data-renomear aria-label="Trocar o nome da carteira" title="Trocar o nome">✎</button>`;
    }
    function abrirNome() {
      const t = document.getElementById('mp-titulo');
      if (!t) return;
      t.innerHTML = `<input class="mp-entrada mp-nome-campo" id="mp-nome-campo" maxlength="40" value="${esc(cart.nome || '')}" placeholder="${esc(NOME_PADRAO)}" aria-label="Nome da carteira" autocomplete="off"><span class="mp-nome-bts"><button class="btn btn-cobalto mp-btn-p" type="button" data-nome-salvar>Salvar</button><button class="btn mp-btn-p" type="button" data-nome-cancelar>Cancelar</button></span>`;
      const c = document.getElementById('mp-nome-campo');
      c?.focus(); c?.select();
    }
    function fecharNome() { const t = document.getElementById('mp-titulo'); if (t) t.innerHTML = ''; pintarNome(); }
    function salvarNome() {
      const v = limparNome(document.getElementById('mp-nome-campo')?.value);
      const novo = { ...cart };
      if (v && v !== NOME_PADRAO) novo.nome = v; else delete novo.nome;
      const ok = gravar(novo);
      cart = novo;
      fecharNome();
      desenhar();
      avisar(!ok ? 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.' : novo.nome ? `A carteira agora se chama ${novo.nome}.` : 'A carteira voltou ao nome padrão.');
    }

    /* ------------------------------------------------------------ lançamento (janela) */
    function modalHtml() {
      if (!modal) return '';
      const l = modal.n ? cart.lancamentos.find((x) => x.n === modal.n) : null;
      const tipo = modal.tipo;
      const ini = tipo === 'inicial';
      const v = (x, c = 2) => (fin(x) ? num(x, c) : '');
      // Posição inicial: a data é opcional (em branco, o Prisma estima pelo preço médio); a estimada volta em branco.
      const dtPadrao = ini ? (l && !l.est ? l.dt : '') : (l?.dt || hojeIso());
      return `<div class="mp-veu" data-fechar></div>
        <div class="mp-modal" role="dialog" aria-modal="true" aria-labelledby="mp-modal-tit">
          <div class="mp-modal-cab"><h3 id="mp-modal-tit">${l ? 'Editar lançamento' : 'Novo lançamento'}</h3><button type="button" class="mp-icone" data-fechar aria-label="Fechar">×</button></div>
          <div class="seg mp-tipos" role="group" aria-label="Tipo">${Object.entries(TIPOS_LANC).map(([k, r]) => `<button type="button" data-tipo="${k}" class="${k === tipo ? 'on' : ''}">${r}</button>`).join('')}</div>
          <form id="mp-form-lanc" autocomplete="off" novalidate>
            <div class="mp-campo mp-campo-ativo"><label for="mp-ativo">Ativo</label><input class="mp-entrada" id="mp-ativo" value="${esc(l?.t || modal.t || '')}" placeholder="ITUB4 ou Itaú" autocapitalize="characters" spellcheck="false" aria-autocomplete="list" aria-controls="mp-sug"><div class="mp-sug" id="mp-sug" role="listbox" hidden></div></div>
            <div class="mp-campo"><label for="mp-data">${ini ? 'Na data <span class="mudo">(opcional)</span>' : 'Data da nota'}</label><input class="mp-entrada" id="mp-data" type="date" value="${esc(dtPadrao)}" min="${esc(primeiroDia || '')}" max="${esc(hojeIso())}">${ini && l?.est ? `<small class="mp-campo-nota">Hoje está estimada em ${dataBr(l.dt)}. Em branco, o Prisma estima de novo pelo preço médio.</small>` : ''}</div>
            <div class="mp-campo"><label for="mp-qtd">Quantidade</label><input class="mp-entrada" id="mp-qtd" inputmode="decimal" value="${esc(l ? v(l.qtd, Math.abs(l.qtd - Math.round(l.qtd)) > 1e-6 ? 2 : 0) : '')}" placeholder="100"></div>
            <div class="mp-campo"><label for="mp-preco">${ini ? 'Preço médio' : 'Preço'}</label><input class="mp-entrada" id="mp-preco" inputmode="decimal" value="${esc(l ? v(l.preco, 2) : '')}" placeholder="R$ 32,50"></div>
            ${ini ? '' : `<div class="mp-campo"><label for="mp-taxas">Taxas <span class="mudo">(opcional)</span></label><input class="mp-entrada" id="mp-taxas" inputmode="decimal" value="${esc(l?.taxas ? v(l.taxas, 2) : '')}" placeholder="R$ 0,00"></div>`}
            <p class="mp-dica" id="mp-dica">${ini ? `A quantidade e o preço médio da corretora. Sem data, o Prisma põe a posição no último pregão em que o papel negociou no seu preço médio, para o gráfico ter história, e avisa que a data é estimada. Com uma data (a partir de ${dataBr(primeiroDia)}), é o que você tinha nela, com a quantidade e o preço médio daquele dia; com a de hoje, a rentabilidade conta daqui em diante. Depois, lance só o que mudou.` : 'Data, quantidade e preço da nota de corretagem, como eram naquele dia. Se houve desdobramento, grupamento ou bonificação depois, o Prisma ajusta sozinho.'}</p>
            <p class="mp-erro" id="mp-erro" role="alert"></p>
            <div class="mp-modal-bts"><button type="button" class="btn" data-fechar>Cancelar</button><button type="submit" class="btn btn-cobalto">${l ? 'Salvar' : 'Lançar'}</button></div>
          </form>
        </div>`;
    }
    function abrirModal(tipo, extra = {}) {
      modal = { tipo: TIPOS_LANC[tipo] ? tipo : 'compra', ...extra };
      desenhar();
    }
    function fecharModal() { modal = null; sugestoes = []; desenhar(); }
    function prepararModal() {
      const foco = $('#mp-ativo', raiz);
      if (foco && !foco.value) foco.focus(); else $('#mp-qtd', raiz)?.focus();
      sugerirPreco();
    }
    /** Preço de referência: o fechamento do dia na escala daquele dia (para a dica e a conferência). */
    function fechamentoNaEscalaDoDia(t, dt) {
      const s = serieDoPacote(t);
      const v = fechamentoEm(s, dt);
      return fin(v) ? v / fatorAte(t, dt) : null;
    }
    async function sugerirPreco() {
      const t = tickerDe($('#mp-ativo', raiz)?.value);
      if (t && !EMP[t]) await garantirSeries([t]);
      const campo = raiz && $('#mp-preco', raiz);
      const dt = lerData($('#mp-data', raiz)?.value);
      if (!campo || !t || !dt || modal?.tipo === 'inicial') return;
      const ref = fechamentoNaEscalaDoDia(t, dt);
      if (fin(ref)) campo.placeholder = `fechamento: ${num(ref, 2)}`;
    }
    /** O ticker digitado: o da lista, o código exato ou o fracionário (ITUB4F é ITUB4). */
    function tickerDe(txt) {
      const t = String(txt || '').trim().toUpperCase().replace(/\s+/g, '');
      if (conhecido(t)) return t;
      if (/F$/.test(t) && conhecido(t.slice(0, -1))) return t.slice(0, -1);
      return null;
    }
    function erroDoTicker(txt) {
      const t = String(txt || '').trim().toUpperCase();
      if (!t) return 'Escolha o ativo.';
      if (FORA[t]) return `${t} ainda não entra na Minha Carteira: ${FORA[t]}.`;
      return `${t} não está entre os papéis que o Prisma acompanha. Escolha na lista.`;
    }
    /** Quantidade do papel no fim do dia `dt`, na escala de hoje, sem o lançamento `exceto`. */
    function quantidadeEm(t, dt, exceto) {
      return cart.lancamentos.filter((l) => l.t === t && l.n !== exceto && l.dt <= dt).reduce((q, l) => {
        const f = fatorDo(l);
        return q + (l.tipo === 'venda' ? -l.qtd / f : l.qtd / f);
      }, 0);
    }
    /**
     * O livro inteiro, papel por papel, em ordem: posição inicial antes de tudo e nenhuma venda além do que a
     * carteira tinha. Vale para lançar, editar, excluir e restaurar: lançamento a lançamento tudo passa e o
     * conjunto não (excluir a compra e deixar a venda; uma cópia editada à mão).
     */
    function conferirLivro(lista) {
      const porTicker = new Map();
      for (const l of lista) { if (!porTicker.has(l.t)) porTicker.set(l.t, []); porTicker.get(l.t).push(l); }
      for (const [t, ls] of porTicker) {
        const ord = ordenar(ls);
        const ini = ord.filter((l) => l.tipo === 'inicial');
        if (ini.length > 1) return `${t} tem mais de uma posição inicial.`;
        if (ini.length && ord[0] !== ini[0]) return `A posição inicial de ${t} tem de vir antes das compras e vendas dele.`;
        let q = 0;
        for (const l of ord) {
          q += (l.tipo === 'venda' ? -1 : 1) * l.qtd / fatorDo(l);
          if (q < -1e-6) return `A venda de ${t} de ${dataBr(l.dt)} fica maior que a quantidade que a carteira tinha.`;
        }
      }
      return null;
    }
    async function salvarLancamento() {
      const erro = (txt) => { const el = raiz && $('#mp-erro', raiz); if (el) el.textContent = txt; };
      if (!modal) return;
      const tipo = modal.tipo;
      const txtAtivo = $('#mp-ativo', raiz)?.value;
      const t = tickerDe(txtAtivo);
      if (!t) return erro(erroDoTicker(txtAtivo));
      if (!EMP[t]) { await garantirSeries([t]); if (!modal || !raiz) return; }
      const campoData = $('#mp-data', raiz)?.value;
      let dt = lerData(campoData);
      let est = null;
      if (!dt) {
        if (tipo !== 'inicial') return erro('Data: escolha o dia.');
        if (String(campoData || '').trim()) return erro('Data: use o calendário, ou deixe em branco para o Prisma estimar.');
        const pm = lerNumero($('#mp-preco', raiz)?.value);
        if (!fin(pm) || pm <= 0) return erro('Preço médio: o valor em reais, como 32,50.');
        // Antes das compras e vendas que o papel já tem: a posição inicial vem primeiro.
        const primeiraOutra = cart.lancamentos.filter((l) => l.t === t && l.n !== modal.n && l.tipo !== 'inicial').map((l) => l.dt).sort()[0] || null;
        est = estimarData(t, pm, primeiraOutra);
        if (!est) return erro(`${t} não tem cotação no site para estimar a data${primeiraOutra ? ` antes de ${dataBr(primeiraOutra)}` : ''}. Escolha o dia.`);
        dt = est.dt;
      }
      if (primeiroDia && dt < primeiroDia) return erro(`O histórico do site começa em ${dataBr(primeiroDia)}. Para antes disso, lance a posição inicial nessa data, com o que você tinha nela.`);
      if (dt > hojeIso()) return erro('Data no futuro.');
      if (!fechamentoEm(serieDoPacote(t), dt)) return erro(`${t} não tem cotação no site até ${dataBr(dt)}. Escolha uma data a partir da estreia dele na bolsa.`);
      const qtd = lerNumero($('#mp-qtd', raiz)?.value);
      if (!fin(qtd) || qtd <= 0) return erro('Quantidade: um número maior que zero.');
      const preco = lerNumero($('#mp-preco', raiz)?.value);
      if (!fin(preco) || preco <= 0) return erro(`${tipo === 'inicial' ? 'Preço médio' : 'Preço'}: o valor em reais, como 32,50.`);
      const taxas = tipo === 'inicial' ? 0 : lerNumero($('#mp-taxas', raiz)?.value || '0');
      if (!fin(taxas) || taxas < 0) return erro('Taxas: o valor em reais, ou deixe em branco.');
      const n = modal.n || cart.n + 1;
      const outros = cart.lancamentos.filter((l) => l.n !== modal.n);
      if (tipo === 'inicial') {
        const depois = outros.filter((l) => l.t === t && l.tipo !== 'inicial' && l.dt < dt).map((l) => l.dt).sort()[0];
        if (depois) return erro(`A posição inicial de ${t} tem de vir antes das compras e vendas dele (a primeira é de ${dataBr(depois)}).`);
      } else {
        const ini = outros.find((l) => l.t === t && l.tipo === 'inicial');
        if (ini && dt < ini.dt) return erro(ini.est ? `A posição inicial de ${t} está com a data estimada em ${dataBr(ini.dt)}, e este lançamento é de antes. Edite a posição inicial com a data real (ou uma data antes deste lançamento) e lance de novo.` : `${t} tem posição inicial desde ${dataBr(ini.dt)}; este lançamento é de antes. Mude a data da posição inicial, ou lance este a partir dela.`);
      }
      if (tipo === 'venda') {
        const tinha = quantidadeEm(t, dt, modal.n);
        const vende = qtd / fatorAte(t, dt);
        if (vende > tinha + 1e-6) return erro(`Em ${dataBr(dt)} a carteira tinha ${qtdTxt(tinha * fatorAte(t, dt))} ${t} (na escala daquele dia). A venda não pode passar disso.`);
      }
      // A posição estimada está na escala de hoje, como a série; as outras, na escala do dia.
      const ref = est ? fechamentoEm(serieDoPacote(t), dt) : fechamentoNaEscalaDoDia(t, dt);
      const form = $('#mp-form-lanc', raiz);
      if (fin(ref) && (preco > ref * 4 || preco < ref / 4) && !form?.dataset.confirmado && !est?.cruzou) {
        form.dataset.confirmado = '1';
        return erro(`${tipo === 'inicial' ? 'Preço médio' : 'Preço'} de ${brl(preco)} contra fechamento de ${brl(ref)} em ${dataBr(dt)}. Se está certo, clique de novo.`);
      }
      let lista = outros;
      // Uma posição inicial por papel: a nova substitui a que havia.
      if (tipo === 'inicial') lista = lista.filter((l) => !(l.t === t && l.tipo === 'inicial'));
      lista = [...lista, { n, dt, tipo, t, qtd, preco, ...(taxas > 0 ? { taxas } : {}), ...(est ? { est: 1 } : {}) }];
      const erroLivro = conferirLivro(lista);
      if (erroLivro) return erro(erroLivro);
      const novo = { ...cart, n: Math.max(cart.n, n), lancamentos: lista };
      const ok = gravar(novo);
      cart = novo;
      modal = null;
      atualizar();
      const msg = !est ? `${TIPOS_LANC[tipo]} de ${t} lançada.`
        : est.cruzou ? `Posição de ${t} lançada desde ${dataBr(dt)}, o último pregão em que ele negociou a ${brl(preco)}. A data é estimada: troque pela da compra quando souber.`
          : `Posição de ${t} lançada desde ${dataBr(dt)}: ele não negociou a ${brl(preco)} desde ${dataBr(primeiroDia)}, e esse é o fechamento mais perto (${brl(est.preco)}). A data é estimada: troque pela da compra quando souber.`;
      avisar(ok ? msg : 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.');
    }
    /* ------------------------------------------------------------ posições: ordem, edição e exclusão */
    // Pedido do dono, 17/11/2026: "dê a opção de editar as posições, como excluir, mudar a ordem delas".
    function moverPosicao(t, dir) {
      const atual = posicoesEmOrdem().map((p) => p.ticker);
      const i = atual.indexOf(t); const j = i + dir;
      if (i < 0 || j < 0 || j >= atual.length) return;
      [atual[i], atual[j]] = [atual[j], atual[i]];
      const novo = { ...cart, ordem: atual };
      const ok = gravar(novo);
      cart = novo;
      desenhar();
      raiz?.querySelector(`[data-mover="${t}"][data-dir="${dir}"]:not([disabled])`)?.focus();
      if (!ok) avisar('Não deu para guardar neste navegador: baixe uma cópia antes de sair.');
    }
    function ordemPorValor() {
      const novo = { ...cart };
      delete novo.ordem;
      const ok = gravar(novo);
      cart = novo;
      desenhar();
      avisar(ok ? 'As posições voltaram à ordem por valor.' : 'Não deu para guardar neste navegador.');
    }
    /** Só a posição inicial: abre ela. Com compras e vendas: a aba Lançamentos, só com as do papel. */
    function editarPosicao(t) {
      const ini = cart.lancamentos.find((l) => l.t === t && l.tipo === 'inicial');
      const outros = cart.lancamentos.filter((l) => l.t === t && l.tipo !== 'inicial');
      if (ini && !outros.length) { abrirModal('inicial', { n: ini.n }); return; }
      aba = 'lancamentos'; filtroLanc = t; editandoPos = false;
      desenhar();
    }
    function excluirPosicao(t) {
      const sai = cart.lancamentos.filter((l) => l.t === t);
      if (!sai.length) return;
      if (!window.confirm(`Excluir ${t} da carteira? Saem ${sai.length === 1 ? 'o lançamento dele' : `os ${sai.length} lançamentos dele (posição inicial, compras e vendas)`}, e com eles os proventos e o histórico desse papel. Não dá para desfazer: baixe uma cópia antes, se quiser guardar.`)) return;
      const novo = { ...cart, lancamentos: cart.lancamentos.filter((l) => l.t !== t) };
      if (novo.ordem) { novo.ordem = novo.ordem.filter((x) => x !== t); if (!novo.ordem.length) delete novo.ordem; }
      const ok = gravar(novo);
      cart = novo;
      atualizar();
      avisar(ok ? `${t} saiu da carteira.` : 'Não deu para guardar neste navegador.');
    }
    const precoDeHoje = (t) => (EMP[t] && fin(EMP[t].preco) ? EMP[t].preco : null);
    function excluir(n) {
      const l = cart.lancamentos.find((x) => x.n === n);
      if (!l) return;
      const restantes = cart.lancamentos.filter((x) => x.n !== n);
      const erroLivro = conferirLivro(restantes);
      if (erroLivro) { avisar(`Não dá para excluir: ${erroLivro.charAt(0).toLowerCase()}${erroLivro.slice(1)} Exclua a venda antes.`); return; }
      if (!window.confirm(`Excluir ${TIPOS_LANC[l.tipo].toLowerCase()} de ${l.t} de ${dataBr(l.dt)}?`)) return;
      const novo = { ...cart, lancamentos: restantes };
      const ok = gravar(novo);
      cart = novo;
      atualizar();
      avisar(ok ? 'Lançamento excluído.' : 'Não deu para guardar neste navegador.');
    }

    let sugestoes = [];
    let sel = -1;
    function mostrarSugestoes(q) {
      const caixa = raiz && $('#mp-sug', raiz);
      if (!caixa) return;
      const txt = String(q || '').trim();
      const site = txt ? acharEmpresas(txt, 6).map((e) => ({ t: e.t, e })) : [];
      // FIIs, Fiagros, ETFs e ações de fora do pacote: o código começando pelo que foi digitado, depois o nome.
      const alvo = txt.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const deFora = !txt ? [] : Object.entries(OUTROS)
        .map(([t, o]) => ({ t, o, nota: t === alvo ? 0 : t.startsWith(alvo) ? 1 : String(o.n || '').toUpperCase().includes(alvo) ? 2 : 9 }))
        .filter((x) => x.nota < 9).sort((a, b) => a.nota - b.nota || a.t.localeCompare(b.t)).slice(0, 8 - Math.min(site.length, 5));
      sugestoes = [...site.slice(0, 5), ...deFora, ...site.slice(5)].slice(0, 8);
      sel = sugestoes.length ? 0 : -1;
      if (!sugestoes.length) { caixa.hidden = true; caixa.innerHTML = ''; return; }
      caixa.innerHTML = sugestoes.map((x, i) => `<button type="button" role="option" class="mp-sug-item${i === sel ? ' on' : ''}" data-escolher="${x.t}">${x.e ? `${empCel(x.e)}<span class="tn">${brl(x.e.preco)}</span>` : `${ativoCel(x.t)}<span class="tn mudo">${esc(TIPO_OUTRO[x.o.tipo] || '')}</span>`}</button>`).join('');
      caixa.hidden = false;
    }
    const fecharSugestoes = () => { const c = raiz && $('#mp-sug', raiz); if (c) { c.hidden = true; c.innerHTML = ''; } sugestoes = []; sel = -1; };
    function escolher(t) {
      const campo = $('#mp-ativo', raiz);
      if (campo) campo.value = t;
      fecharSugestoes();
      sugerirPreco();
      $('#mp-qtd', raiz)?.focus();
    }

    /* ------------------------------------------------------------ cópia */
    function baixarCopia() {
      const txt = JSON.stringify({ app: 'Prisma by The Link Research', tipo: 'meu-prisma', v: VERSAO, exportadoEm: new Date().toISOString(), ...(cart.nome ? { nome: cart.nome } : {}), ...(cart.ordem ? { ordem: cart.ordem } : {}), lancamentos: cart.lancamentos }, null, 1);
      const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `minha-carteira-${hojeIso()}.json` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
    async function restaurarCopia(arquivo) {
      let c = null;
      try { const j = JSON.parse(await arquivo.text()); c = j?.tipo === 'meu-prisma' ? carteiraValida(j, hojeIso()) : null; } catch (e) { c = null; }
      if (!c) { avisar('Esse arquivo não é uma cópia da Minha Carteira.'); return; }
      const erroLivro = conferirLivro(c.lancamentos);
      if (erroLivro) { avisar(`A cópia não fecha: ${erroLivro}`); return; }
      const n = c.lancamentos.length;
      if (cart.lancamentos.length && !window.confirm(`Trocar a carteira deste navegador pela do arquivo (${n} ${n === 1 ? 'lançamento' : 'lançamentos'})?`)) return;
      if (problema === 'ilegivel') problema = null;
      const ok = gravar(c);
      cart = c;
      atualizar();
      avisar(ok ? `Cópia restaurada: ${n} ${n === 1 ? 'lançamento' : 'lançamentos'}.` : 'Não deu para guardar neste navegador.');
    }

    /* ------------------------------------------------------------ classe e corretora */
    const CLASSE_OUTRO = { fii: 'FIIs', fiagro: 'Fiagros', etf: 'ETFs', acao: 'Ações', unit: 'Ações' };
    const classeDe = (t) => (ehRf(t) ? rfClasse(rfItem(t) || {}) : EMP[t] ? (EMP[t].tipo === 'bdr' ? 'BDRs' : 'Ações') : CLASSE_OUTRO[OUTROS[t]?.tipo] || 'Outros');
    const PEQUENAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
    /** "XP INVESTIMENTOS CCTVM S/A" → "XP Investimentos". */
    function nomeInst(s) {
      const limpo = String(s || '')
        .replace(/CORRETORA DE (C[AÂ]MBIO,? )?T[IÍ]TULOS E VALORES MOBILI[AÁ]RIOS|DISTRIBUIDORA DE T[IÍ]TULOS E VALORES MOBILI[AÁ]RIOS/gi, ' ')
        .replace(/(^|\s)(S\.?\/?A\.?|LTDA\.?|CCTVM|DTVM|CTVM)(?=\s|$)/gi, ' ').replace(/[\s,.\-/]+$/, '').replace(/\s{2,}/g, ' ').trim();
      return limpo.split(' ').map((w, i) => { const l = w.toLowerCase(); if (i > 0 && PEQUENAS.has(l)) return l; if (w.length <= 3 && /^[A-ZÀ-Ú0-9&]+$/.test(w)) return w; return l.charAt(0).toUpperCase() + l.slice(1); }).join(' ') || 'Sem nome';
    }
    const barrasLista = (lista, total) => `<div class="mp-barras-h">${lista.map(([nome, v]) => `<div class="mp-bh mp-bh-larga"><span class="mp-bh-t" title="${esc(nome)}">${esc(nome)}</span><span class="mp-bh-trilho"><i class="pos" style="width:${(v / lista[0][1] * 100).toFixed(1)}%"></i></span><b>${pct(v / total, 1)}</b><small class="mudo mp-bh-v">${brl(v)}</small></div>`).join('')}</div>`;
    function classeECorretoraHtml() {
      const ab = ctx.cons.abertas.filter((p) => p.valorMercado > 0);
      const total = ab.reduce((s, p) => s + p.valorMercado, 0);
      if (!total) return '';
      const classes = new Map();
      for (const p of ab) { const k = classeDe(p.ticker); classes.set(k, (classes.get(k) || 0) + p.valorMercado); }
      // Corretora: a fração de cada uma na última posição da B3 importada; sem ela, a do lançamento mais recente.
      const porInst = new Map(); let semInfo = 0;
      for (const p of ab) {
        const itens = (cart.custodia?.itens || []).filter((x) => x.t === p.ticker);
        const tot = itens.reduce((s, x) => s + x.qtd, 0);
        if (tot > 0) { for (const x of itens) { const k = nomeInst(x.inst); porInst.set(k, (porInst.get(k) || 0) + p.valorMercado * x.qtd / tot); } continue; }
        const ult = ehRf(p.ticker) ? (rfItem(p.ticker)?.inst ? { inst: rfItem(p.ticker).inst } : null) : cart.lancamentos.filter((l) => l.t === p.ticker && l.inst).sort((a, b) => b.dt.localeCompare(a.dt))[0];
        if (ult) { const k = nomeInst(ult.inst); porInst.set(k, (porInst.get(k) || 0) + p.valorMercado); } else semInfo += p.valorMercado;
      }
      const cards = [];
      if (classes.size > 1) cards.push(card('Por classe', 'a mercado', barrasLista([...classes.entries()].sort((a, b) => b[1] - a[1]), total)));
      if (porInst.size) {
        if (semInfo > 0) porInst.set('Sem corretora informada', semInfo);
        cards.push(card('Por corretora', cart.custodia ? `pela posição da B3 de ${dataBr(cart.custodia.em)}, a mercado hoje` : 'pela corretora dos lançamentos importados', barrasLista([...porInst.entries()].sort((a, b) => b[1] - a[1]), total)));
      }
      if (!cards.length) return '';
      return cards.length === 2 ? `<div class="mp-grade-2">${cards.join('')}</div>` : cards[0];
    }

    /* ------------------------------------------------------------ metas e aporte (research/carteira-metas.js) */
    // Pedido do dono, 17/11/2026 ("veja como são os melhores consolidadores"): a meta de cada papel em % do
    // total, a distância de hoje até ela e quanto comprar de cada um com o próximo aporte. A conta é pura e
    // testada à parte (tests/carteira-metas.test.mjs).
    let metasMod = null; let metasProm = null;
    const carregarMetas = () => (metasProm ||= import('/research/carteira-metas.js').then((m) => { metasMod = m; return m; }).catch((e) => { metasProm = null; throw e; }));
    const aporteEstado = { valor: '', vender: false, resultado: null, erro: '' };
    function itensDasMetas() {
      const metas = cart.metas || {};
      const lista = ctx.cons.abertas.filter((p) => p.qtd > 1e-9 && !ehRf(p.ticker)).map((p) => ({ t: p.ticker, valor: p.valorMercado || 0, preco: p.temPreco ? p.preco : info(p.ticker)?.preco ?? null, qtd: p.qtd, meta: metas[p.ticker] ?? null }));
      for (const t of Object.keys(metas)) if (!lista.some((x) => x.t === t)) lista.push({ t, valor: 0, preco: info(t)?.preco ?? null, qtd: 0, meta: metas[t] });
      return lista;
    }
    function gravarMetas(metas) {
      const m = metasValidas(metas);
      const novo = { ...cart };
      if (m) novo.metas = m; else delete novo.metas;
      const ok = gravar(novo);
      cart = novo;
      aporteEstado.resultado = null;
      if (!ok) avisar('Não deu para guardar neste navegador: baixe uma cópia antes de sair.');
    }
    /** Metas que somam 100: arredondadas em uma casa, com o resto no maior. */
    function metasQueSomam100(pares) {
      const soma = pares.reduce((s, [, v]) => s + v, 0);
      if (!(soma > 0)) return {};
      const out = Object.fromEntries(pares.map(([t, v]) => [t, Math.round((v / soma) * 1000) / 10]));
      const dif = Math.round((100 - Object.values(out).reduce((s, v) => s + v, 0)) * 10) / 10;
      if (dif) { const maior = Object.entries(out).sort((a, b) => b[1] - a[1])[0][0]; out[maior] = Math.round((out[maior] + dif) * 10) / 10; }
      return out;
    }
    function metasHtml() {
      const itens = itensDasMetas();
      const total = itens.reduce((s, x) => s + x.valor, 0);
      const metas = cart.metas || {};
      const soma = Object.values(metas).reduce((s, v) => s + v, 0);
      const tem = soma > 0;
      const ordemClasse = ['Ações', 'BDRs', 'FIIs', 'Fiagros', 'ETFs', 'Outros'];
      itens.sort((a, b) => ordemClasse.indexOf(classeDe(a.t)) - ordemClasse.indexOf(classeDe(b.t)) || b.valor - a.valor || a.t.localeCompare(b.t));
      const fmtPp = (d) => `${d > 0.00005 ? '+' : d < -0.00005 ? '−' : ''}${num(Math.abs(d) * 100, 1)} pp`;
      const linhas = itens.map((x) => {
        const hoje = total > 0 ? x.valor / total : 0;
        const meta = metas[x.t];
        const alvo = tem && meta ? meta / soma : 0;
        const dist = tem ? alvo - hoje : null;
        const falta = tem ? alvo * total - x.valor : null;
        return `<tr><td>${ativoCel(x.t)}</td><td class="mudo mp-c-classe">${esc(classeDe(x.t))}</td><td class="num"><span class="mp-duas">${brl(x.valor)}<small>${pct(hoje, 1)}</small></span></td><td class="num"><span class="mp-meta-campo"><input class="mp-entrada mp-meta-in" data-meta="${x.t}" inputmode="decimal" value="${meta != null ? esc(num(meta, meta % 1 ? 1 : 0)) : ''}" placeholder="—" aria-label="Meta de ${x.t}, em % da carteira"><span>%</span></span></td><td class="num ${dist == null ? '' : Math.abs(dist) < 0.0005 ? '' : cls(dist)}">${dist == null ? '<span class="mudo">—</span>' : fmtPp(dist)}</td><td class="num">${falta == null ? '<span class="mudo">—</span>' : Math.abs(falta) < 1 ? '<span class="mudo">na meta</span>' : `<span class="mp-duas">${brl(Math.abs(falta))}<small>${falta > 0 ? 'comprar' : 'acima da meta'}</small></span>`}</td></tr>`;
      }).join('');
      // Por classe: hoje contra a soma das metas dos papéis dela.
      const classes = new Map();
      for (const x of itens) { const k = classeDe(x.t); const c = classes.get(k) || { hoje: 0, meta: 0 }; c.hoje += x.valor; c.meta += metas[x.t] || 0; classes.set(k, c); }
      const porClasse = classes.size > 1 ? `<div class="mp-metas-classes">${[...classes.entries()].map(([k, c]) => `<div class="mp-ind"><span>${esc(k)}</span><b>${pct(total > 0 ? c.hoje / total : 0, 1)}</b><small>${tem ? `meta ${pct(c.meta / soma, 1)}` : 'sem meta'}</small></div>`).join('')}</div>` : '';
      const aviso = tem && Math.abs(soma - 100) > 0.05 ? `<div class="mp-aviso">As metas somam ${num(soma, 1)}%: a conta lê cada uma na proporção. <button type="button" class="mp-link" data-metas-100>Ajustar para 100%</button></div>` : '';
      const botoes = `<div class="mp-metas-bts"><button type="button" class="btn mp-btn-p" data-metas-hoje>Começar pelos pesos de hoje</button><button type="button" class="btn mp-btn-p" data-metas-iguais>Pesos iguais</button>${tem ? '<button type="button" class="btn mp-btn-p" data-metas-limpar>Limpar as metas</button>' : ''}</div>`;
      const novo = `<form class="mp-metas-novo" id="mp-metas-novo" autocomplete="off"><input class="mp-entrada" id="mp-meta-papel" placeholder="Papel que ainda não tem (ex.: BBAS3)" autocapitalize="characters" spellcheck="false" aria-label="Papel para pôr na meta"><span class="mp-meta-campo"><input class="mp-entrada" id="mp-meta-pct" inputmode="decimal" placeholder="Meta" aria-label="Meta em %"><span>%</span></span><button type="submit" class="btn mp-btn-p">Pôr na meta</button></form>`;
      const tabela = `<div class="tabela-envolve"><table class="tabela mp-tabela-simples mp-metas"><thead><tr><th>Ativo</th><th>Classe</th><th class="num">Hoje</th><th class="num">Meta</th><th class="num">Distância</th><th class="num">Para chegar na meta</th></tr></thead><tbody>${linhas}</tbody><tfoot><tr><td colspan="2"><b>Total</b></td><td class="num"><b>${brl(total)}</b></td><td class="num"><b>${tem ? `${num(soma, 1)}%` : '—'}</b></td><td colspan="2"></td></tr></tfoot></table></div>`;
      return `${card('Metas de alocação', 'quanto você quer de cada papel, em % da carteira; a distância é de hoje até a meta', `${aviso}${tabela}${botoes}${novo}${porClasse}`)}
        ${aporteHtml(tem)}
        <p class="mp-nota">As metas são suas e ficam só na sua carteira. A recomendação da equipe está na coluna Equipe das posições; a conta do aporte não é recomendação de compra.</p>`;
    }
    function aporteHtml(tem) {
      const r = aporteEstado.resultado;
      let corpo = '';
      if (!tem) corpo = vazioTxt('Defina as metas acima e a conta diz quanto comprar de cada papel com o próximo aporte.');
      else {
        const form = `<form class="mp-aporte" id="mp-aporte-form" autocomplete="off"><label class="mp-campo"><span>Valor do aporte</span><input class="mp-entrada" id="mp-aporte" inputmode="decimal" placeholder="R$ 1.000,00" value="${esc(aporteEstado.valor)}"></label><label class="mp-check"><input type="checkbox" id="mp-aporte-vender"${aporteEstado.vender ? ' checked' : ''}> Rebalancear também vendendo o que passou da meta</label><button type="submit" class="btn btn-cobalto">Calcular</button></form>`;
        let res = '';
        if (aporteEstado.erro) res = `<p class="mp-erro" role="alert">${esc(aporteEstado.erro)}</p>`;
        else if (r) {
          const ops = r.linhas.filter((l) => l.qtd !== 0).sort((a, b) => b.valor - a.valor);
          res = ops.length ? `<div class="tabela-envolve"><table class="tabela mp-tabela-simples"><thead><tr><th>Ativo</th><th class="num">Cotação</th><th class="num">${r.vendido > 0 ? 'Comprar / vender' : 'Comprar'}</th><th class="num">Valor</th><th class="num">Peso depois</th><th class="num">Meta</th></tr></thead><tbody>${ops.map((l) => `<tr><td>${ativoCel(l.t)}</td><td class="num">${brl(l.preco)}</td><td class="num"><b class="${l.qtd > 0 ? 'alta' : 'baixa'}">${l.qtd > 0 ? '+' : '−'}${qtdTxt(Math.abs(l.qtd))}</b></td><td class="num">${brl(Math.abs(l.valor))}</td><td class="num">${pct(l.depois, 1)}</td><td class="num">${pct(l.meta, 1)}</td></tr>`).join('')}</tbody></table></div>
            <p class="mp-aporte-res">${r.vendido > 0 ? `Vende ${brl(r.vendido)} e compra ${brl(r.investido)}` : `Investe ${brl(r.investido)}`}${r.sobra > 0.005 ? `; sobram ${brl(r.sobra)} em caixa, menos que uma ação a mais` : ''}.${r.vendido > 0 ? ' Vender pode gerar imposto sobre o lucro.' : ''}${r.semPreco.length ? ` Sem cotação para ${r.semPreco.join(', ')}: ficaram de fora.` : ''}</p>`
            : vazioTxt('Com esse valor, nenhuma compra chega a uma ação inteira. Aumente o aporte.');
        }
        corpo = `${form}${res}`;
      }
      return card('Quanto aportar', 'quantas ações ou cotas comprar de cada papel para chegar mais perto das metas, pela cotação de agora', corpo);
    }
    async function calcularAporte() {
      const v = lerNumero($('#mp-aporte', raiz)?.value || '');
      aporteEstado.valor = $('#mp-aporte', raiz)?.value || '';
      aporteEstado.vender = !!$('#mp-aporte-vender', raiz)?.checked;
      aporteEstado.erro = '';
      if (!aporteEstado.vender && !(fin(v) && v > 0)) { aporteEstado.erro = 'Aporte: o valor em reais, como 1.000,00.'; aporteEstado.resultado = null; desenhar(); return; }
      try {
        const m = await carregarMetas();
        aporteEstado.resultado = m.planoDeAporte(itensDasMetas(), fin(v) && v > 0 ? v : 0, aporteEstado.vender);
      } catch (e) { aporteEstado.erro = 'Não deu para carregar a conta do aporte. Recarregue a página.'; aporteEstado.resultado = null; }
      desenhar();
    }

    /* ------------------------------------------------------------ renda fixa e outros (research/carteira-rf.js) */
    // Pedido do dono, 17/11/2026: "faz a renda fixa agora". A conta é pura e testada à parte
    // (tests/carteira-rf.test.mjs); os preços do Tesouro e o IPCA vêm de historico/ (scripts/tesouro-precos.mjs,
    // na tarefa da noite) e o CDI da série longa do site (historico/precos/CDI.json).
    const RF_INFO = {
      TD: ['Tesouro Direto', 'Tesouro Direto', 'TD'], CDB: ['CDB', 'Renda fixa', 'CDB'], LCI: ['LCI', 'Renda fixa', 'LCI'], LCA: ['LCA', 'Renda fixa', 'LCA'], LC: ['LC', 'Renda fixa', 'LC'],
      RDB: ['RDB', 'Renda fixa', 'RDB'], LF: ['Letra Financeira', 'Renda fixa', 'LF'], LIG: ['LIG', 'Renda fixa', 'LIG'], LCD: ['LCD', 'Renda fixa', 'LCD'], CRI: ['CRI', 'Renda fixa', 'CRI'], CRA: ['CRA', 'Renda fixa', 'CRA'], DEB: ['Debênture', 'Renda fixa', 'DEB'],
      DEBINC: ['Debênture incentivada', 'Renda fixa', 'DEB'], CONTA: ['Conta remunerada', 'Renda fixa', 'CC'], FUNDO: ['Fundo', 'Fundos', 'FD'], PREV: ['Previdência', 'Previdência', 'PV'],
      CRIPTO: ['Cripto', 'Cripto', '₿'], OUTRO: ['Outro investimento', 'Outros', '··'],
    };
    const ehRf = (t) => /^rf\d+$/.test(String(t));
    /** Pelo valor informado (cota): fundos e afins, e o título sem indexador (importado da B3 sem a taxa). */
    const rfCota = (it) => it.tipo !== 'TD' && !it.ix;
    const rfItem = (id) => (cart.rf || []).find((x) => x.id === id) || null;
    const rfTipoNome = (it) => RF_INFO[it.tipo]?.[0] || 'Renda fixa';
    const rfClasse = (it) => RF_INFO[it.tipo]?.[1] || 'Renda fixa';
    const rfSigla = (it) => RF_INFO[it.tipo]?.[2] || 'RF';
    const rfClasseCss = (it) => ({ 'Tesouro Direto': 'td', 'Renda fixa': 'rf', Fundos: 'fd', Previdência: 'pv', Cripto: 'cr', Outros: 'ot' }[rfClasse(it)] || 'rf');
    function rfNome(it) {
      if (it.tipo === 'TD') { if (it.nome) return it.nome; const t = rfFontes.tesouro?.titulos?.[it.td]; return t?.nome || String(it.td || '').replace(/\|(\d{4}).*$/, ' $1'); }
      return it.nome || [rfTipoNome(it), it.emissor].filter(Boolean).join(' ');
    }
    const fmtTaxa = (x, c) => num(x, c);
    function rfDetalhe(it) {
      const partes = [];
      if (it.tipo === 'TD') { const q = ctx?.cons?.abertas?.find((p) => p.ticker === it.id)?.qtd ?? it.qtd; partes.push(`${qtdTxtRf(q)} ${q === 1 ? 'título' : 'títulos'}`); }
      else if (rfMod && it.ix) partes.push(rfMod.rotuloTaxa(it, fmtTaxa));
      else if (it.ix) partes.push(it.ix);
      if (it.tipo !== 'TD' && RF_INFO[it.tipo] && !RF_MANUAL.has(it.tipo)) partes.push(rfTipoNome(it));
      if (it.venc) partes.push(`vence ${dataBr(it.venc)}`);
      else if (it.liq === 'diaria') partes.push('liquidez diária');
      if (rfCota(it)) partes.push(it.orig === 'b3' ? 'pelo valor da B3' : it.orig === 'xp' ? 'pelo valor da XP' : 'valor informado');
      if (it.est) partes.push('data da compra estimada');
      return partes.join(' · ');
    }
    const qtdTxtRf = (q) => num(q, Math.abs(q - Math.round(q)) > 1e-6 ? 2 : 0);

    let rfMod = null; let rfProm = null;
    const rfFontes = { cdi: null, ipca: null, tesouro: null };
    const carregarRfMod = () => (rfProm ||= import('/research/carteira-rf.js').then((m) => { rfMod = m; return m; }).catch((e) => { rfProm = null; throw e; }));
    const pegarJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    /** Carrega o que as aplicações da carteira pedem: o módulo, o CDI (curva), o IPCA (IPCA +) e os preços do Tesouro. */
    async function garantirRf(forcarTesouro = false, forcarIndices = false) {
      await carregarRfMod();
      const lista = cart.rf || [];
      const precisaCdi = forcarIndices || lista.some((x) => x.ix);
      const precisaIpca = forcarIndices || lista.some((x) => x.ix === 'ipca+');
      const precisaTd = forcarTesouro || lista.some((x) => x.tipo === 'TD');
      const tarefas = [];
      if (precisaCdi && !rfFontes.cdi) tarefas.push((async () => {
        if (!datasLongas) { const r = await pegarJson('/historico/precos/datas.json'); datasLongas = r?.datas || null; }
        const c = await pegarJson('/historico/precos/CDI.json');
        if (datasLongas && c?.c) { const datas = []; const idx = []; c.c.forEach((v, k) => { const d = datasLongas[c.i + k]; if (fin(v) && v > 0 && d) { datas.push(d); idx.push(v); } }); rfFontes.cdi = { datas, idx }; }
      })());
      if (precisaIpca && !rfFontes.ipca) tarefas.push(pegarJson('/historico/indices.json').then((j) => { rfFontes.ipca = j?.ipca || null; }));
      if (precisaTd && !rfFontes.tesouro) tarefas.push(pegarJson('/historico/tesouro.json').then((j) => { rfFontes.tesouro = j || null; }));
      await Promise.all(tarefas);
    }
    function rfHtml() {
      const lista = cart.rf || [];
      if (!lista.length) return '';
      const abertas = new Map(ctx.cons.abertas.filter((p) => ehRf(p.ticker)).map((p) => [p.ticker, p]));
      let totBruto = 0; let totLiq = 0; let totApl = 0;
      const linhas = lista.map((it) => {
        const p = abertas.get(it.id);
        const erro = ctx.rfErros?.[it.id];
        const aplicado = p ? p.qtd * p.pm : 0;
        const bruto = p ? p.valorMercado : 0;
        const ir = p && rfMod ? rfMod.irEstimado(it, { bruto, aplicado, ate: ctx.hoje }) : 0;
        if (p) { totBruto += bruto; totLiq += bruto - ir; totApl += aplicado; }
        const rend = bruto - aplicado;
        const acoes = `${rfCota(it) ? `<button class="mp-mini-bt" type="button" data-rf-mov="valor" data-rf="${it.id}" title="Atualizar o valor" aria-label="Atualizar o valor de ${esc(rfNome(it))}">↻</button><button class="mp-mini-bt" type="button" data-rf-mov="aporte" data-rf="${it.id}" title="Aportar" aria-label="Aportar em ${esc(rfNome(it))}">+</button>` : ''}${p ? `<button class="mp-mini-bt" type="button" data-rf-mov="resgate" data-rf="${it.id}" title="Resgatar" aria-label="Resgatar ${esc(rfNome(it))}">−</button>` : ''}<button class="mp-mini-bt" type="button" data-rf-editar="${it.id}" title="Editar" aria-label="Editar ${esc(rfNome(it))}">✎</button><button class="mp-mini-bt mp-bt-perigo" type="button" data-rf-excluir="${it.id}" title="Excluir" aria-label="Excluir ${esc(rfNome(it))}">×</button>`;
        if (erro) return `<tr><td>${ativoCel(it.id)}</td><td colspan="6" class="mudo">${esc(erro === 'título sem preço no Tesouro' ? 'Sem o preço desse título no Tesouro.' : erro === 'sem a série do CDI' ? 'Carregando o CDI…' : 'Não deu para calcular esta aplicação.')}</td><td class="mp-acoes">${acoes}</td></tr>`;
        if (!p) return `<tr class="mp-rf-encerrada"><td>${ativoCel(it.id)}</td><td class="num mudo" colspan="5">${it.venc && it.venc <= ctx.hoje ? `venceu em ${dataBr(it.venc)}` : 'resgatada'}</td><td class="num mudo">—</td><td class="mp-acoes">${acoes}</td></tr>`;
        return `<tr><td>${ativoCel(it.id)}</td><td class="num"><span class="mp-duas">${brl(aplicado)}<small>desde ${dataBr(it.dt)}</small></span></td><td class="num"><b>${brl(bruto)}</b></td><td class="num"><span class="mp-res">${deltaS(aplicado > 0 ? rend / aplicado : null, 1)}<small>${brlS(rend)}</small></span></td><td class="num">${RF_INFO[it.tipo] && rfMod?.TIPOS_RF?.[it.tipo]?.isento ? '<span class="mudo">isento</span>' : rfCota(it) ? '<span class="mudo">—</span>' : brl(ir)}</td><td class="num">${brl(bruto - ir)}</td><td class="num">${it.venc ? dataBr(it.venc) : it.liq === 'diaria' ? '<span class="mudo">diária</span>' : '<span class="mudo">—</span>'}</td><td class="mp-acoes">${acoes}</td></tr>`;
      }).join('');
      const fgc = rfMod ? rfMod.exposicaoFgc(lista.map((it) => ({ ...it, bruto: abertas.get(it.id)?.valorMercado || 0 }))) : [];
      const fgcHtml = fgc.length ? `<div class="mp-rf-fgc"><b>FGC por emissor</b> <span class="mudo">(CDB, LCI, LCA, LC, RDB e conta: até R$ 250 mil por CPF e instituição)</span><ul>${fgc.map((x) => `<li class="${x.acima ? 'mp-rf-acima' : ''}"><span>${esc(x.emissor)}</span><b>${brl(x.valor)}</b>${x.acima ? '<small>acima do limite</small>' : ''}</li>`).join('')}</ul></div>` : '';
      const cab = '<thead><tr><th>Aplicação</th><th class="num">Aplicado</th><th class="num">Valor bruto</th><th class="num">Rendimento</th><th class="num">IR estimado</th><th class="num">Líquido</th><th class="num">Vencimento</th><th></th></tr></thead>';
      return `<section class="card mp-card mp-rf-card"><div class="card-cab"><div><h3 class="card-titulo">Renda fixa e outros</h3><p class="card-sub">${brl(totBruto)} bruto, ${brl(totLiq)} líquido do IR estimado; aplicado ${brl(totApl)}</p></div><div class="mp-pos-bts"><button type="button" class="btn mp-btn-p btn-cobalto" data-rf-novo>+ Renda fixa</button></div></div>
        <div class="tabela-envolve"><table class="tabela mp-tabela-simples mp-rf">${cab}<tbody>${linhas}</tbody></table></div>
        ${fgcHtml}
        <p class="mp-aviso-legal">Tesouro Direto pelo preço de resgate do Tesouro (PU de venda da manhã). Os outros títulos pela taxa contratada, sem marcação a mercado: o valor é o da curva, não o de uma venda antes do vencimento. IR pela tabela regressiva (22,5% a 15%), sem o IOF dos primeiros 30 dias e sem o come-cotas dos fundos; LCI, LCA, LIG, LCD, CRI, CRA e debênture incentivada são isentos para pessoa física. IPCA do mês ainda não publicado pelo último IPCA divulgado. Importado da B3 sem a taxa, o título fica pelo último valor da B3 (sem IR estimado) até a próxima importação ou até você informar a taxa no ✎; no Tesouro importado, a data da compra é estimada pelo preço médio.</p></section>`;
    }

    // Janela de lançamento da renda fixa: { id (edição), tipo, mov: { tipo, id } (resgate, aporte, valor) }
    let rfModal = null;
    function abrirRf(extra = {}) { modal = null; imp = null; rfModal = { tipo: 'CDB', ...extra }; desenhar(); garantirRf(rfModal.tipo === 'TD').then(() => { if (rfModal) { const y = raiz?.querySelector('.mp-modal-rf')?.scrollTop; desenhar(); if (y) raiz.querySelector('.mp-modal-rf').scrollTop = y; } }).catch(() => {}); }
    function fecharRf() { rfModal = null; desenhar(); }
    const opcoesTipo = (sel) => [['TD', 'Tesouro Direto'], ['CDB', 'CDB'], ['LCI', 'LCI'], ['LCA', 'LCA'], ['LC', 'LC'], ['RDB', 'RDB'], ['LF', 'Letra Financeira'], ['LIG', 'LIG (Letra Imobiliária Garantida)'], ['LCD', 'LCD (Letra de Crédito do Desenvolvimento)'], ['CRI', 'CRI'], ['CRA', 'CRA'], ['DEB', 'Debênture'], ['DEBINC', 'Debênture incentivada'], ['CONTA', 'Conta remunerada (caixinha)'], ['FUNDO', 'Fundo de investimento'], ['PREV', 'Previdência'], ['CRIPTO', 'Cripto'], ['OUTRO', 'Outro investimento']]
      .map(([k, r]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${r}</option>`).join('');
    function titulosTd(atual) {
      const t = rfFontes.tesouro;
      if (!t) return '<option value="">Carregando os títulos…</option>';
      const ult = t.datas[t.datas.length - 1];
      const lista = Object.entries(t.titulos).filter(([k, x]) => k === atual || (x.venc >= ult && t.datas[x.i + x.v.length - 1] === ult)).sort((a, b) => a[1].tipo.localeCompare(b[1].tipo) || a[1].venc.localeCompare(b[1].venc));
      return `<option value="">Escolha o título</option>${lista.map(([k, x]) => `<option value="${esc(k)}"${k === atual ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}`;
    }
    function rfModalHtml() {
      if (!rfModal) return '';
      if (rfModal.mov) return rfMovHtml();
      const it = rfModal.id ? rfItem(rfModal.id) : null;
      const tipo = rfModal.tipo;
      const v = (x, c = 2) => (fin(x) ? num(x, c) : '');
      const campo = (id, rot, html) => `<div class="mp-campo"><label for="${id}">${rot}</label>${html}</div>`;
      let corpo;
      if (tipo === 'TD') {
        corpo = `${campo('rf-td', 'Título', `<select class="mp-entrada" id="rf-td">${titulosTd(it?.td || rfModal.td)}</select>`)}
          ${campo('rf-dt', 'Data da compra', `<input class="mp-entrada" id="rf-dt" type="date" value="${esc(it?.dt || hojeIso())}" max="${esc(hojeIso())}">`)}
          ${campo('rf-qtd', 'Quantidade de títulos', `<input class="mp-entrada" id="rf-qtd" inputmode="decimal" value="${esc(it ? v(it.qtd, 2) : '')}" placeholder="0,50">`)}
          ${campo('rf-preco', 'Preço pago por título', `<input class="mp-entrada" id="rf-preco" inputmode="decimal" value="${esc(it ? v(it.preco, 2) : '')}" placeholder="${esc(rfModal.pu ? `preço do dia: ${num(rfModal.pu, 2)}` : 'R$ 0,00')}">`)}`;
      } else if (RF_MANUAL.has(tipo)) {
        corpo = `${campo('rf-nome', 'Nome', `<input class="mp-entrada" id="rf-nome" value="${esc(it?.nome || '')}" placeholder="${tipo === 'CRIPTO' ? 'Bitcoin' : tipo === 'PREV' ? 'PGBL da corretora' : 'Fundo XP Macro'}" maxlength="60">`)}
          ${campo('rf-dt', 'Data da aplicação', `<input class="mp-entrada" id="rf-dt" type="date" value="${esc(it?.dt || hojeIso())}" max="${esc(hojeIso())}">`)}
          ${campo('rf-valor', 'Valor aplicado', `<input class="mp-entrada" id="rf-valor" inputmode="decimal" value="${esc(it ? v(it.valor) : '')}" placeholder="R$ 10.000,00">`)}
          ${it ? '' : campo('rf-hoje', 'Valor hoje <span class="mudo">(opcional)</span>', '<input class="mp-entrada" id="rf-hoje" inputmode="decimal" placeholder="R$ 10.350,00">')}`;
      } else {
        corpo = `${campo('rf-emissor', 'Emissor', `<input class="mp-entrada" id="rf-emissor" value="${esc(it?.emissor || '')}" placeholder="${tipo === 'DEB' || tipo === 'DEBINC' || tipo === 'CRI' || tipo === 'CRA' ? 'Empresa ou securitizadora' : 'Banco que emitiu'}" maxlength="60">`)}
          ${campo('rf-ix', 'Rendimento', `<select class="mp-entrada" id="rf-ix">${[['cdi', '% do CDI'], ['cdi+', 'CDI + taxa'], ['ipca+', 'IPCA + taxa'], ['pre', 'Prefixado'], ['', 'Sem a taxa (valor informado)']].map(([k, r]) => `<option value="${k}"${k === (it ? (it.ix || '') : 'cdi') ? ' selected' : ''}>${r}</option>`).join('')}</select>`)}
          ${campo('rf-taxa', 'Taxa <span class="mudo">(110 para 110% do CDI; 6,5 para IPCA + 6,5%)</span>', `<input class="mp-entrada" id="rf-taxa" inputmode="decimal" value="${esc(it ? v(it.taxa, 2) : '')}" placeholder="110">`)}
          ${campo('rf-dt', 'Data da aplicação', `<input class="mp-entrada" id="rf-dt" type="date" value="${esc(it?.dt || hojeIso())}" max="${esc(hojeIso())}">`)}
          ${campo('rf-valor', 'Valor aplicado', `<input class="mp-entrada" id="rf-valor" inputmode="decimal" value="${esc(it ? v(it.valor) : '')}" placeholder="R$ 10.000,00">`)}
          ${campo('rf-venc', `Vencimento${tipo === 'CONTA' ? ' <span class="mudo">(opcional)</span>' : ''}`, `<input class="mp-entrada" id="rf-venc" type="date" value="${esc(it?.venc || '')}">`)}
          <label class="mp-check mp-campo-largo"><input type="checkbox" id="rf-liq"${it?.liq === 'diaria' || (!it && tipo === 'CONTA') ? ' checked' : ''}> Liquidez diária</label>`;
      }
      return `<div class="mp-veu" data-rf-fechar></div>
        <div class="mp-modal mp-modal-rf" role="dialog" aria-modal="true" aria-labelledby="mp-rf-tit">
          <div class="mp-modal-cab"><h3 id="mp-rf-tit">${it ? 'Editar aplicação' : 'Renda fixa e outros'}</h3><button type="button" class="mp-icone" data-rf-fechar aria-label="Fechar">×</button></div>
          <form id="mp-form-rf" class="mp-form-rf" autocomplete="off" novalidate>
            ${campo('rf-tipo', 'Tipo', `<select class="mp-entrada" id="rf-tipo"${it ? ' disabled' : ''}>${opcoesTipo(tipo)}</select>`)}
            ${corpo}
            ${campo('rf-inst', 'Corretora ou banco <span class="mudo">(opcional)</span>', `<input class="mp-entrada" id="rf-inst" value="${esc(it?.inst || '')}" maxlength="80" placeholder="Onde está custodiado">`)}
            <p class="mp-dica mp-campo-largo">${tipo === 'TD' ? 'O valor sai do preço de resgate publicado pelo Tesouro, todo dia. O preço pago é o da nota (com a quantidade fracionada, se for o caso).' : RF_MANUAL.has(tipo) ? 'Sem cotação pública: o valor é o que você informar. Atualize de tempos em tempos (botão ↻ no cartão) para a rentabilidade acompanhar.' : 'O valor corre pela taxa contratada, pregão a pregão, até o vencimento: é o valor na curva, sem marcação a mercado. Sem a taxa, vale o valor informado (o "valor aplicado" é o da data) e você atualiza pelo ↻ do cartão. LCI, LCA, LIG, LCD, CRI, CRA e debênture incentivada são isentos de IR para pessoa física.'}</p>
            <p class="mp-erro mp-campo-largo" id="mp-rf-erro" role="alert">${esc(rfModal.erro || '')}</p>
            <div class="mp-modal-bts"><button type="button" class="btn" data-rf-fechar>Cancelar</button><button type="submit" class="btn btn-cobalto">${it ? 'Salvar' : 'Lançar'}</button></div>
          </form>
        </div>`;
    }
    function rfMovHtml() {
      const it = rfItem(rfModal.mov.id);
      if (!it) return '';
      const tipo = rfModal.mov.tipo;
      const rot = { resgate: 'Resgate', aporte: 'Aporte', valor: 'Atualizar o valor' }[tipo];
      const atual = ctx?.cons?.abertas?.find((p) => p.ticker === it.id);
      return `<div class="mp-veu" data-rf-fechar></div>
        <div class="mp-modal mp-modal-rf" role="dialog" aria-modal="true" aria-labelledby="mp-rf-tit">
          <div class="mp-modal-cab"><h3 id="mp-rf-tit">${rot}: ${esc(rfNome(it))}</h3><button type="button" class="mp-icone" data-rf-fechar aria-label="Fechar">×</button></div>
          <form id="mp-form-rfmov" class="mp-form-rf" autocomplete="off" novalidate>
            <div class="mp-campo"><label for="rf-mdt">Data</label><input class="mp-entrada" id="rf-mdt" type="date" value="${esc(hojeIso())}" min="${esc(it.dt)}" max="${esc(hojeIso())}"></div>
            <div class="mp-campo"><label for="rf-mvalor">${tipo === 'valor' ? 'Valor total hoje' : tipo === 'resgate' && it.tipo === 'TD' ? 'Quantidade de títulos' : 'Valor'}</label><input class="mp-entrada" id="rf-mvalor" inputmode="decimal" placeholder="${tipo === 'resgate' && it.tipo === 'TD' ? num(atual?.qtd || 0, 2) : 'R$ 0,00'}"></div>
            <p class="mp-dica mp-campo-largo">${tipo === 'valor' ? 'O saldo que aparece no extrato do fundo, da previdência ou da corretora, na data.' : tipo === 'resgate' ? `Hoje: ${atual ? brl(atual.valorMercado) : '—'}${it.tipo === 'TD' ? ` em ${qtdTxtRf(atual?.qtd || 0)} títulos` : ''}. O resgate sai pelo valor do dia.` : 'Dinheiro novo na mesma aplicação, na data.'}</p>
            <p class="mp-erro mp-campo-largo" id="mp-rf-erro" role="alert">${esc(rfModal.erro || '')}</p>
            <div class="mp-modal-bts"><button type="button" class="btn" data-rf-fechar>Cancelar</button><button type="submit" class="btn btn-cobalto">Lançar</button></div>
          </form>
        </div>`;
    }
    const proximoIdRf = () => `rf${Math.max(0, ...(cart.rf || []).map((x) => Number(String(x.id).slice(2)) || 0)) + 1}`;
    function gravarRf(lista, msg) {
      const novo = { ...cart };
      if (lista.length) novo.rf = lista; else delete novo.rf;
      const ok = gravar(novo);
      cart = novo; rfModal = null;
      atualizar();
      avisar(ok ? msg : 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.');
    }
    function erroRf(txt) { if (!rfModal) return; rfModal.erro = txt; const el = raiz && $('#mp-rf-erro', raiz); if (el) el.textContent = txt; }
    async function salvarRf() {
      const it0 = rfModal.id ? rfItem(rfModal.id) : null;
      const tipo = it0 ? it0.tipo : $('#rf-tipo', raiz)?.value;
      const dt = lerData($('#rf-dt', raiz)?.value);
      if (!dt) return erroRf('Data: escolha o dia.');
      if (dt > hojeIso()) return erroRf('Data no futuro.');
      const inst = $('#rf-inst', raiz)?.value || '';
      // O que veio da importação continua (código, origem e quantidade da B3, valor aplicado na XP), para a próxima não duplicar.
      const it = { id: it0?.id || proximoIdRf(), tipo, dt, ...(inst.trim() ? { inst } : {}), ...(it0?.mov ? { mov: it0.mov } : {}), ...(it0?.cod ? { cod: it0.cod } : {}), ...(it0?.orig ? { orig: it0.orig } : {}), ...(it0?.qb3 ? { qb3: it0.qb3 } : {}), ...(it0?.qxp ? { qxp: it0.qxp } : {}) };
      if (tipo === 'TD') {
        await garantirRf(true);
        const td = $('#rf-td', raiz)?.value;
        const t = rfFontes.tesouro?.titulos?.[td];
        if (!t) return erroRf('Escolha o título.');
        const qtd = lerNumero($('#rf-qtd', raiz)?.value);
        if (!fin(qtd) || qtd <= 0) return erroRf('Quantidade: um número maior que zero, como 0,50.');
        let preco = lerNumero($('#rf-preco', raiz)?.value);
        if (!fin(preco) || preco <= 0) return erroRf('Preço pago: o valor por título, como na nota.');
        Object.assign(it, { td, qtd, preco, venc: t.venc });
        if (it0?.nome && it0.td === td) it.nome = it0.nome;
        if (it0?.est && it0.td === td && it0.dt === dt) it.est = 1;
      } else {
        const valor = lerNumero($('#rf-valor', raiz)?.value);
        if (!fin(valor) || valor <= 0) return erroRf('Valor aplicado: o valor em reais, como 10.000,00.');
        it.valor = valor;
        if (RF_MANUAL.has(tipo)) {
          const nome = ($('#rf-nome', raiz)?.value || '').trim();
          if (!nome) return erroRf('Nome: como você quer ver a aplicação na carteira.');
          it.nome = nome;
          const hoje = $('#rf-hoje', raiz)?.value ? lerNumero($('#rf-hoje', raiz).value) : null;
          if (hoje != null) { if (!fin(hoje) || hoje <= 0) return erroRf('Valor hoje: o saldo em reais, ou deixe em branco.'); if (hojeIso() > dt) it.mov = [...(it.mov || []), { dt: hojeIso(), tipo: 'valor', valor: hoje }]; }
        } else {
          const emissor = ($('#rf-emissor', raiz)?.value || '').trim();
          if (!emissor) return erroRf('Emissor: o banco ou a empresa que emitiu o título.');
          it.emissor = emissor;
          const ix = $('#rf-ix', raiz)?.value || '';
          if (ix) {
            it.ix = ix;
            const taxa = lerNumero($('#rf-taxa', raiz)?.value);
            if (!fin(taxa) || taxa < 0 || taxa > 1000) return erroRf(it.ix === 'cdi' ? 'Taxa: o percentual do CDI, como 110.' : 'Taxa: ao ano, como 6,5.');
            if (it.ix === 'cdi' && taxa < 10) return erroRf('Taxa: o percentual do CDI (110 para 110% do CDI). Para CDI + taxa, escolha "CDI + taxa".');
            it.taxa = taxa;
          }
          const venc = lerData($('#rf-venc', raiz)?.value);
          if (venc && venc <= dt) return erroRf('Vencimento: depois da data da aplicação.');
          if (!venc && tipo !== 'CONTA') return erroRf('Vencimento: a data do título.');
          if (venc) it.venc = venc;
          if ($('#rf-liq', raiz)?.checked) it.liq = 'diaria';
          if (it.ix === 'ipca+') await garantirRf();
        }
      }
      const lista = (cart.rf || []).filter((x) => x.id !== it.id).concat([it]);
      if (!rfValida([it])) return erroRf('A aplicação não passou na conferência. Revise os campos.');
      gravarRf(lista, it0 ? 'Aplicação atualizada.' : `${rfNome(it)} lançada.`);
    }
    function salvarRfMov() {
      const it = rfItem(rfModal.mov.id);
      if (!it) return;
      const tipo = rfModal.mov.tipo;
      const dt = lerData($('#rf-mdt', raiz)?.value);
      if (!dt || dt < it.dt || dt > hojeIso()) return erroRf(`Data: entre ${dataBr(it.dt)} e hoje.`);
      const x = lerNumero($('#rf-mvalor', raiz)?.value);
      if (!fin(x) || x <= 0) return erroRf('Valor: um número maior que zero.');
      const atual = ctx?.cons?.abertas?.find((p) => p.ticker === it.id);
      let mov;
      if (tipo === 'resgate' && it.tipo === 'TD') { if (atual && x > atual.qtd + 1e-9) return erroRf(`Quantidade: até ${qtdTxtRf(atual.qtd)} títulos.`); mov = { dt, tipo, valor: x * (atual?.preco || 1), qtd: x }; }
      else { if (tipo === 'resgate' && atual && x > atual.valorMercado * 1.0001) return erroRf(`Valor: até ${brl(atual.valorMercado)}, o valor de hoje.`); mov = { dt, tipo, valor: x }; }
      const lista = (cart.rf || []).map((y) => (y.id === it.id ? { ...y, mov: [...(y.mov || []), mov] } : y));
      gravarRf(lista, tipo === 'resgate' ? 'Resgate lançado.' : tipo === 'aporte' ? 'Aporte lançado.' : 'Valor atualizado.');
    }
    function excluirRf(id) {
      const it = rfItem(id);
      if (!it || !window.confirm(`Excluir ${rfNome(it)} da carteira? Saem a aplicação, os resgates e as atualizações dela.`)) return;
      gravarRf((cart.rf || []).filter((x) => x.id !== id), `${rfNome(it)} saiu da carteira.`);
    }
    async function sugerirPuTd() {
      if (!rfModal || rfModal.mov || rfModal.tipo !== 'TD') return;
      const td = $('#rf-td', raiz)?.value; const dt = lerData($('#rf-dt', raiz)?.value);
      const t = rfFontes.tesouro?.titulos?.[td];
      const campo = $('#rf-preco', raiz);
      if (!t || !dt || !campo) return;
      let pu = null;
      for (let k = t.c.length - 1; k >= 0; k--) { const d = rfFontes.tesouro.datas[t.i + k]; if (d <= dt && t.c[k] > 0) { pu = t.c[k]; break; } if (d <= dt && t.v[k] > 0 && pu == null) pu = t.v[k]; }
      if (pu) { rfModal.pu = pu; campo.placeholder = `preço do dia: ${num(pu, 2)}`; }
    }

    /* ------------------------------------------------------------ imposto de renda (research/carteira-ir.js) */
    // Apuração mês a mês e o que vai para a declaração anual. Estimativa: as regras e os limites estão no
    // módulo (testado em tests/carteira-ir.test.mjs) e na própria tela.
    let irMod = null; let irProm = null;
    const carregarIR = () => (irProm ||= import('/research/carteira-ir.js').then((m) => { irMod = m; return m; }).catch((e) => { irProm = null; throw e; }));
    let anoIR = null;
    const classeIR = (t) => (EMP[t] ? (EMP[t].tipo === 'bdr' ? 'bdr' : EMP[t].tipo === 'unit' ? 'unit' : 'acao') : OUTROS[t]?.tipo || 'acao');
    function apuracao() {
      if (!irMod) return null;
      // A posição com data estimada está na escala de hoje: volta à do dia para a conta dividir pelo fator.
      const lan = cart.lancamentos.map((l) => (l.est ? { ...l, qtd: l.qtd * fatorAte(l.t, l.dt), preco: l.preco / fatorAte(l.t, l.dt) } : l));
      return irMod.apurarIR(lan, { classe: classeIR, fatorAte });
    }
    const cnpjFmt = (c) => { const d = String(c || '').replace(/\D/g, '').padStart(14, '0'); return d.length === 14 && /[1-9]/.test(d) ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : ''; };
    const UNIDADE = { acao: ['ação', 'ações'], unit: ['unit', 'units'], bdr: ['BDR', 'BDRs'], etf: ['cota', 'cotas'], fii: ['cota', 'cotas'], fiagro: ['cota', 'cotas'] };
    function irHtml() {
      if (!irMod) { carregarIR().then(() => { if (aba === 'ir') desenhar(); }).catch(() => {}); return card('Imposto de renda', '', vazioTxt('Carregando a apuração…')); }
      const ap = apuracao();
      const M = irMod;
      const aviso = `<div class="mp-aviso mp-aviso-ir"><b>Estimativa, para conferir com o seu contador.</b> Ações à vista pagam 15% sobre o lucro, com isenção no mês em que o total vendido de ações não passa de R$ 20 mil (units entram como ações; a soma inclui o day trade). ETF e BDR pagam 15% sem isenção; FII e Fiagro, 20%; day trade, 20%. O prejuízo compensa o lucro dos meses seguintes do mesmo grupo. Ficam de fora: o custo atribuído das bonificações (o preço médio fiscal fica um pouco abaixo), taxas que não foram lançadas, opções, termo e futuro, e os feriados no vencimento do DARF. A renda fixa não entra: o IR dela é retido na fonte pelo banco ou pela corretora.</div>`;
      const meses = [...ap.meses].filter((m) => m.vendasSwing || m.vendasDT || m.vendasFII || m.darf || m.acumulado).reverse();
      const anoHoje = hojeIso().slice(0, 4);
      const doAno = ap.meses.filter((m) => m.mes.startsWith(anoHoje));
      const proximo = ap.meses.filter((m) => m.darf > 0 && m.vencimento >= hojeIso()).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
      const kpis = `<div class="mp-kpis mp-kpis-5">
        ${kpi('DARF a pagar', proximo ? brl(proximo.darf) : brl(0), proximo ? `vence em ${dataBr(proximo.vencimento)} (${mesAno(`${proximo.mes}-01`)})` : 'nenhum em aberto')}
        ${kpi(`Imposto em ${anoHoje}`, brl(doAno.reduce((s, m) => s + m.imposto, 0)), `${doAno.filter((m) => m.darf > 0).length} DARFs no ano`)}
        ${kpi('Ganhos isentos no ano', brl(doAno.reduce((s, m) => s + m.ganhoIsento, 0)), 'ações, meses até R$ 20 mil')}
        ${kpi('Prejuízo a compensar', brl(ap.prejuizo.comum + ap.prejuizo.daytrade + ap.prejuizo.fii), `comum ${brl(ap.prejuizo.comum)} · day trade ${brl(ap.prejuizo.daytrade)} · FII ${brl(ap.prejuizo.fii)}`)}
        ${kpi('Vendas no ano', brl(doAno.reduce((s, m) => s + m.vendasSwing + m.vendasDT, 0)), 'ações, ETF, BDR e FII, com o day trade')}
      </div>`;
      const res = (v) => (Math.abs(v) < 0.005 ? '<span class="mudo">—</span>' : brlS(v));
      const tabMeses = meses.length ? `<div class="tabela-envolve"><table class="tabela mp-tabela-simples mp-ir-meses"><thead><tr><th>Mês</th><th class="num">Vendas de ações</th><th class="num">Ações</th><th class="num">ETF e BDR</th><th class="num">Day trade</th><th class="num">FII e Fiagro</th><th class="num">Prejuízo usado</th><th class="num">Imposto</th><th class="num">DARF</th></tr></thead><tbody>${meses.map((m) => `<tr><td>${mesAno(`${m.mes}-01`)}</td><td class="num">${m.vendasAcoes ? brl(m.vendasAcoes) : '<span class="mudo">—</span>'}${m.isento ? '<small class="mp-ir-isento">isento</small>' : ''}</td><td class="num">${res(m.lucroAcoes)}</td><td class="num">${res(m.lucroOutros)}</td><td class="num">${res(m.lucroDT)}</td><td class="num">${res(m.lucroFII)}</td><td class="num">${m.compensado ? brl(m.compensado) : '<span class="mudo">—</span>'}</td><td class="num">${m.imposto ? brl(m.imposto) : '<span class="mudo">—</span>'}</td><td class="num">${m.darf ? `<span class="mp-duas"><b>${brl(m.darf)}</b><small>até ${dataBr(m.vencimento)}</small></span>` : m.acumulado > 0 ? `<span class="mp-duas"><span class="mudo">acumula</span><small>${brl(m.acumulado)}</small></span>` : '<span class="mudo">—</span>'}</td></tr>`).join('')}</tbody></table></div><p class="mp-nota">DARF com o código 6015, em nome do titular, até o último dia útil do mês seguinte ao da venda; abaixo de R$ 10, o valor passa para o mês seguinte. O imposto já desconta o IRRF retido na nota (0,005% das vendas comuns e 1% do lucro do day trade), em estimativa.</p>` : vazioTxt('Nenhuma venda lançada. O imposto da renda variável só aparece quando há venda.');
      return `${aviso}${kpis}${card('Mês a mês', 'resultado das vendas, isenção, compensação de prejuízo e o DARF de cada mês', tabMeses)}${declaracaoHtml(ap)}`;
    }
    function declaracaoHtml(ap) {
      const M = irMod;
      const anosPos = Object.keys(ap.anos);
      const anosProv = ctx.prov.map((x) => (x.pagamento || x.dt).slice(0, 4));
      const anos = [...new Set([...anosPos, ...anosProv])].filter((a) => a < hojeIso().slice(0, 4) || a === hojeIso().slice(0, 4)).sort().reverse();
      if (!anos.length) return '';
      if (!anoIR || !anos.includes(anoIR)) anoIR = anos.find((a) => a < hojeIso().slice(0, 4)) || anos[0];
      const ano = anoIR; const anterior = String(Number(ano) - 1);
      const fim = `${ano}-12-31`; const fimAnt = `${anterior}-12-31`;
      const posAno = ap.anos[ano] || {}; const posAnt = ap.anos[anterior] || {};
      const tickers = [...new Set([...Object.keys(posAno), ...Object.keys(posAnt)])].sort();
      const corretoraDe = (t) => { const c = (cart.custodia?.itens || []).find((x) => x.t === t); const l = cart.lancamentos.filter((x) => x.t === t && x.inst).sort((a, b) => b.dt.localeCompare(a.dt))[0]; return c ? nomeInst(c.inst) : l ? nomeInst(l.inst) : ''; };
      const bens = tickers.map((t) => {
        const cl = classeIR(t); const b = M.BENS[cl] || M.BENS.acao;
        const p = posAno[t]; const pa = posAnt[t];
        const q = p ? p.q * fatorAte(t, fim) : 0;
        const [um, varios] = UNIDADE[cl] || UNIDADE.acao;
        const nome = EMP[t]?.razao || EMP[t]?.n || OUTROS[t]?.n || t;
        const cnpj = cnpjFmt(EMP[t]?.cnpj);
        const corr = corretoraDe(t);
        const disc = p ? `${qtdTxt(q)} ${q === 1 ? um : varios} de ${nome} (${t})${cnpj ? `, CNPJ ${cnpj}` : ''}. Custo médio de ${brl(p.custo / q)}.${corr ? ` Custodiadas na ${corr}.` : ''}` : `${nome} (${t}): vendidas em ${ano}.`;
        return `<tr><td class="mp-ir-cod">${b.grupo}-${b.codigo}${b.confira ? '<small class="mudo">confira</small>' : ''}<small class="mudo">${esc(b.nome)}</small></td><td class="mp-ir-disc">${esc(disc)}<button type="button" class="mp-link mp-ir-copiar" data-copiar="${esc(disc)}">copiar</button></td><td class="num">${pa ? brl(pa.custo) : brl(0)}</td><td class="num"><b>${p ? brl(p.custo) : brl(0)}</b></td></tr>`;
      }).join('');
      // Rendimentos do ano, pela data de pagamento (o regime de caixa da declaração).
      const doAno = ctx.prov.filter((x) => (x.pagamento || x.dt).slice(0, 4) === ano && !x.aReceber);
      const somaPor = (filtro, valor) => { const m = new Map(); for (const x of doAno.filter(filtro)) m.set(x.ticker, (m.get(x.ticker) || 0) + valor(x)); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
      const ehBdr = (t) => EMP[t]?.tipo === 'bdr';
      const div = somaPor((x) => x.provTipo === 'dividendo' && !ehBdr(x.ticker), (x) => x.qtd * x.bruto);
      const rend = somaPor((x) => x.provTipo === 'rendimento', (x) => x.qtd * x.bruto);
      const jcp = somaPor((x) => x.provTipo === 'jcp' && !ehBdr(x.ticker), (x) => x.qtd * x.preco);
      const bdr = somaPor((x) => ehBdr(x.ticker) && x.provTipo !== 'restituicao', (x) => x.qtd * x.preco);
      const isento = ap.meses.filter((m) => m.mes.startsWith(ano)).reduce((s, m) => s + m.ganhoIsento, 0);
      const fonte = (t) => { const c = cnpjFmt(EMP[t]?.cnpj); return `${esc(EMP[t]?.razao || EMP[t]?.n || OUTROS[t]?.n || t)} (${t})${c ? ` · CNPJ ${c}` : ''}`; };
      const bloco = (r, linhas, rodape = '') => (linhas.length ? `<div class="mp-ir-bloco"><h4>${esc(r.ficha)} · código ${r.codigo}${r.confira ? ' <small class="mudo">(confira no programa)</small>' : ''}</h4><p class="mudo">${esc(r.nome)}</p><ul>${linhas.map(([t, v]) => `<li><span>${fonte(t)}</span><b>${brl(v)}</b></li>`).join('')}</ul>${rodape}</div>` : '');
      const rend1 = [
        bloco(M.RENDIMENTOS.dividendo, div),
        bloco(M.RENDIMENTOS.rendimento, rend),
        isento > 0.005 ? `<div class="mp-ir-bloco"><h4>${esc(M.RENDIMENTOS.isento.ficha)} · código ${M.RENDIMENTOS.isento.codigo}</h4><p class="mudo">${esc(M.RENDIMENTOS.isento.nome)}</p><ul><li><span>Soma dos meses isentos de ${ano}</span><b>${brl(isento)}</b></li></ul></div>` : '',
        bloco(M.RENDIMENTOS.jcp, jcp, '<p class="mp-nota">Valor líquido do IR retido na fonte, como no informe de rendimentos da empresa.</p>'),
        bdr.length ? `<div class="mp-ir-bloco"><h4>Rendimentos tributáveis recebidos de pessoa física e do exterior</h4><p class="mudo">Dividendos de BDR: a Receita os trata como rendimento do exterior, pela tabela progressiva (carnê-leão, DARF 0190, mês a mês), descontado o imposto retido lá fora. A conta depende da sua renda e não é feita aqui.</p><ul>${bdr.map(([t, v]) => `<li><span>${fonte(t)}</span><b>${brl(v)}</b></li>`).join('')}</ul></div>` : '',
      ].join('');
      const seletor = `<div class="seg" role="group" aria-label="Ano da declaração">${anos.slice(0, 6).map((a) => `<button type="button" data-ano-ir="${a}" class="${a === ano ? 'on' : ''}">${a}</button>`).join('')}</div>`;
      return card(`Declaração do ano-calendário ${ano}`, `o que vai para a declaração de ${Number(ano) + 1}, pelos seus lançamentos e proventos`, `
        <h4 class="mp-ir-h">Bens e direitos <small class="mudo">situação em 31/12/${anterior} e em 31/12/${ano}, pelo custo de aquisição</small></h4>
        ${tickers.length ? `<div class="tabela-envolve"><table class="tabela mp-tabela-simples mp-ir-bens"><thead><tr><th>Grupo-código</th><th>Discriminação</th><th class="num">31/12/${anterior}</th><th class="num">31/12/${ano}</th></tr></thead><tbody>${bens}</tbody></table></div>` : vazioTxt(`Nenhuma posição em 31/12/${ano}.`)}
        <h4 class="mp-ir-h">Rendimentos</h4>
        ${rend1 || vazioTxt(`Nenhum provento pago em ${ano}.`)}
        <h4 class="mp-ir-h">Renda variável</h4>
        <p class="mp-ir-txt">A ficha Renda Variável recebe, mês a mês, o resultado das operações comuns e do day trade (ações, ETF e BDR) e, na parte de fundos, o de FII e Fiagro: é a tabela Mês a mês acima, com o imposto pago em cada mês. O prejuízo que sobra no fim do ano também vai nela.</p>`, seletor);
    }

    /* ------------------------------------------------------------ importação (research/importar.js) */
    // Extratos da B3, posição da corretora e planilhas, lidos no navegador: nada é enviado. O módulo é puro e
    // testado à parte (tests/importar-carteira.test.mjs); aqui fica a tela: escolher, conferir, aplicar, desfazer.
    const CHAVE_ANTES = `${CHAVE}.antes-importacao`;
    let imp = null; // { passo: 'fonte' | 'lendo' | 'revisar', extraidos, erros, plano, escolhas, pms, erro }
    let impMod = null; let impProm = null;
    const carregarImp = () => (impProm ||= import('/research/importar.js').then((m) => { impMod = m; return m; }).catch((e) => { impProm = null; throw e; }));
    // Tesouro e renda fixa da posição (research/importar-rf.js): plano e aplicação, puros e testados à parte.
    let impRfMod = null; let impRfProm = null;
    const carregarImpRf = () => (impRfProm ||= import('/research/importar-rf.js').then((m) => { impRfMod = m; return m; }).catch((e) => { impRfProm = null; throw e; }));
    const ACAO_TXT = { importar: 'Importar', substituir: 'Trocar pelos do arquivo', acrescentar: 'Acrescentar os novos', manter: 'Manter como está', pular: 'Não importar', posicao: 'Entrar com a posição' };
    const RF_ACAO_TXT = { importar: 'Importar', pelovalor: 'Importar pelo valor de hoje', pular: 'Não importar', manter: 'Manter como está', substituir: 'Trocar pelo do arquivo', acrescentar: 'Importar como outra aplicação', ajustar: 'Ajustar a quantidade', atualizar: 'Atualizar o valor', resgatar: 'Resgatar na data da posição' };
    const entraRf = (a) => a === 'importar' || a === 'pelovalor' || a === 'substituir' || a === 'acrescentar';
    const lerAntes = () => { try { return JSON.parse(localStorage.getItem(CHAVE_ANTES) || 'null'); } catch (e) { return null; } };
    function abrirImportar() { imp = { passo: 'fonte', extraidos: [], erros: [], plano: null, escolhas: {}, pms: {}, erro: '', planoRf: null, rfEscolhas: {}, rfEntradas: {}, rfData: null }; modal = null; desenhar(); carregarImp().catch(() => {}); }
    function fecharImportar() { imp = null; desenhar(); }
    /** Redesenha mantendo a rolagem da janela (a tabela de conferência pode ser longa). */
    function redesenharImp() {
      const y = raiz?.querySelector('.mp-modal-imp')?.scrollTop || 0;
      desenhar();
      const m = raiz?.querySelector('.mp-modal-imp');
      if (m) m.scrollTop = y;
    }
    async function lerArquivosImp(lista) {
      if (!imp) return;
      const arquivos = [...lista];
      if (!arquivos.length) return;
      imp.passo = 'lendo'; imp.erro = '';
      redesenharImp();
      let mod;
      try { mod = await carregarImp(); await carregarOutros(); } catch (e) {
        if (imp) { imp.passo = imp.plano ? 'revisar' : 'fonte'; imp.erro = 'Não deu para carregar o leitor de arquivos. Recarregue a página e tente de novo.'; redesenharImp(); }
        return;
      }
      for (const f of arquivos) {
        const nome = f.name || 'Texto colado';
        try {
          const abas = f.texto != null ? mod.lerCsv(f.texto, nome) : await mod.lerArquivo(nome, new Uint8Array(await f.arrayBuffer()));
          const x = mod.extrair(nome, abas);
          if (!x.fontes.length) imp?.erros.push(`${nome}: não reconheci o formato. Use os extratos em Excel da Área do Investidor (negociação, posição ou movimentação), a posição consolidada da XP ou uma planilha com data, ativo, compra ou venda, quantidade e preço.`);
          else imp?.extraidos.push(x);
        } catch (e) { imp?.erros.push(`${nome}: ${e.message}`); }
      }
      if (imp) await planejarImp();
    }
    async function planejarImp() {
      const mod = await carregarImp();
      if (!imp) return;
      if (!imp.extraidos.length) { imp.passo = 'fonte'; redesenharImp(); return; }
      // Tesouro e renda fixa: os preços do Tesouro, o CDI e o IPCA vêm antes do plano (a conferência e a curva usam).
      const temRf = imp.extraidos.some((x) => x.rf?.length);
      if (temRf) {
        try { await Promise.all([carregarImpRf(), garantirRf(true, true)]); } catch (e) { if (!imp.erros.includes(ERRO_RF)) imp.erros.push(ERRO_RF); }
        if (!imp) return;
      }
      // Séries dos papéis de fora do pacote, para conferir a cotação nas datas dos negócios.
      const codigos = imp.extraidos.flatMap((x) => [...x.negocios, ...x.posicoes].map((n) => n.codigo));
      const tickers = [...new Set(codigos.map((c) => mod.resolverCodigo(c, { conhecido, fora: FORA }).t).filter(Boolean))];
      await garantirSeries(tickers);
      if (!imp) return;
      const plano = mod.planejar({ carteira: cart, extraidos: imp.extraidos, conhecido, fora: FORA, primeiroDia, fatorAte, temPreco: (t, dt) => fin(fechamentoEm(serieDoPacote(t), dt)), hoje: hojeIso() });
      const antes = imp.escolhas;
      imp.escolhas = Object.fromEntries(plano.papeis.filter((p) => antes[p.t] && p.acoes.includes(antes[p.t])).map((p) => [p.t, antes[p.t]]));
      for (const p of plano.papeis) if (p.pmCorretora && imp.pms[p.t] == null) imp.pms[p.t] = num(p.pmCorretora, 2);
      imp.plano = plano;
      imp.planoRf = temRf && impRfMod ? impRfMod.planejarRf({
        carteira: cart, extraidos: imp.extraidos, fontes: rfFontes, hoje: hojeIso(), dataPadrao: imp.rfData || hojeIso(),
        posicaoDe: (id) => { const p = ctx?.cons?.abertas?.find((x) => x.ticker === id); return p ? { qtd: p.qtd, custo: p.qtd * p.pm } : null; },
        brl, dataBr, qtdTxt: qtdTxtRf,
      }) : null;
      if (imp.planoRf) { const antesRf = imp.rfEscolhas; imp.rfEscolhas = Object.fromEntries(imp.planoRf.linhas.filter((L) => antesRf[L.k] && L.acoes.includes(antesRf[L.k])).map((L) => [L.k, antesRf[L.k]])); }
      imp.passo = 'revisar';
      redesenharImp();
    }
    const ERRO_RF = 'Não deu para carregar a conta do Tesouro e da renda fixa: recarregue a página e importe de novo.';
    function contagemImp() {
      let papeis = 0; let lancamentos = 0; let rf = 0;
      for (const p of imp?.plano?.papeis || []) {
        const a = imp.escolhas[p.t] || p.acao;
        const n = a === 'importar' || a === 'substituir' ? p.novos.length : a === 'acrescentar' ? p.ineditos.length : a === 'posicao' ? 1 : 0;
        if (n) { papeis++; lancamentos += n; }
      }
      let fundos = 0;
      for (const L of imp?.planoRf?.linhas || []) { const a = imp.rfEscolhas[L.k] || L.acao; if (L.acoes.includes(a) && a !== 'manter' && a !== 'pular') { rf++; if (L.tipo === 'FUNDO') fundos++; } }
      return { papeis, lancamentos, rf, fundos };
    }
    /** A parte do Tesouro e da renda fixa na conferência: uma linha por aplicação da posição da B3 ou da XP. */
    function rfImpHtml() {
      const pr = imp.planoRf;
      if (!pr?.linhas.length) return '';
      const linhas = pr.linhas.map((L) => {
        const a = imp.rfEscolhas[L.k] || L.acao;
        const ent = imp.rfEntradas[L.k] || {};
        const k = esc(L.k);
        const xp = L.fonte === 'xp';
        const fonte = xp ? 'XP' : 'B3';
        const txtAcao = (x) => (x === 'substituir' ? `Trocar pelo da ${fonte}` : L.comeCotas && x === 'atualizar' ? 'Atualizar o valor (come-cotas)' : L.comeCotas && x === 'ajustar' ? 'Lançar como resgate' : RF_ACAO_TXT[x]);
        const sel = L.acoes.length > 1 ? `<select class="mp-entrada mp-imp-sel" data-imp-rf-acao="${k}" aria-label="O que fazer com ${esc(L.nome)}">${L.acoes.map((x) => `<option value="${x}"${x === a ? ' selected' : ''}>${txtAcao(x)}</option>`).join('')}</select>` : `<span class="mudo">${txtAcao(L.acoes[0])}</span>`;
        const inf = RF_INFO[L.tipo] || RF_INFO.OUTRO;
        const css = rfClasseCss({ tipo: L.tipo });
        const det = [L.classe === 'TD' ? null : inf[0], L.venc ? `vence ${dataBr(L.venc)}` : null, L.inst ? nomeInst(L.inst) : null].filter(Boolean).join(' · ');
        const cel = `<span class="emp mp-rf-cel"><span class="mp-rf-ico mp-rf-${css}">${esc(inf[2])}</span><span class="emp-txt"><span class="emp-t">${esc(L.nome)}</span><span class="emp-n">${esc(det)}</span></span></span>`;
        const aplic = L.aplicado ? ` · aplicado ${brl(L.aplicado)}` : '';
        const qTd = L.qtd > 0 ? `${qtdTxtRf(L.qtd)} ${L.qtd === 1 ? 'título' : 'títulos'}` : 'sem a quantidade';
        const noArq = L.fora ? '<span class="mudo">fora da posição</span>'
          : L.classe === 'TD' ? `<span class="mp-duas">${brl(L.valorArq)}<small>${fonte} · ${qTd}${aplic}</small></span>`
            : L.tipo === 'FUNDO' ? `<span class="mp-duas">${brl(L.valorArq)}<small>XP${L.cotas ? ` · ${num(L.cotas, L.cotas % 1 ? 2 : 0)} cotas` : ''}${L.dataCota ? ` · cota de ${dataBr(L.dataCota)}` : ''}</small></span>`
              : `<span class="mp-duas">${brl(L.valorArq)}<small>${xp ? `XP, em ${dataBr(L.D)}` : `B3, na curva, em ${dataBr(L.D)}`}</small></span>`;
        let dados = '';
        if (entraRf(a) && L.classe === 'TD') {
          dados = L.precisaPm ? `<label class="mp-imp-pm"><span>Preço médio por título</span><input class="mp-entrada" data-imp-rf-pm="${k}" inputmode="decimal" value="${esc(ent.pm ?? '')}" placeholder="R$ 0,00"></label>`
            : L.dtCompra ? `<small class="mudo mp-imp-rf-nota">Compra em ${dataBr(L.dtCompra)}, a ${brl(L.pm)} por título, como na XP.</small>`
              : L.estimada ? `<small class="mudo mp-imp-rf-nota">Compra em ${dataBr(L.estimada.dt)}, estimada pelo preço médio de ${brl(L.pm)}${L.estimada.cruzou ? '' : ' (antes do começo da série do Tesouro)'}.</small>` : '';
        } else if (entraRf(a) && a !== 'pelovalor' && L.podeTaxa && xp && L.porCurva && !L.alerta) {
          // A XP trouxe tudo e a curva bate: não há o que digitar (o ✎ do cartão corrige depois, se for preciso).
          const tx = rfMod ? rfMod.rotuloTaxa({ ix: L.ix, taxa: L.taxa }, fmtTaxa) : '';
          dados = `<small class="mudo mp-imp-rf-nota">Aplicação em ${dataBr(L.dtAplicacao)}${tx ? `, a ${esc(tx)}` : ''}, com ${brl(L.aplicado)} aplicados, como na XP.</small>`;
        } else if (entraRf(a) && a !== 'pelovalor' && L.podeTaxa) {
          const ix = ent.ix || L.ix;
          const nota = xp ? 'Com a taxa, entra com a data e o valor aplicado da XP. Sem ela, entra pelo valor de hoje.'
            : `Com a taxa contratada, o valor aplicado sai da curva${L.emissao ? '; a data é a de emissão na B3, confira' : ''}. Sem ela, entra pelo valor de hoje.`;
          dados = `<div class="mp-imp-rf-campos">
              <select class="mp-entrada" data-imp-rf-ix="${k}" aria-label="Rendimento de ${esc(L.nome)}">${[['cdi', '% do CDI'], ['cdi+', 'CDI +'], ['ipca+', 'IPCA +'], ['pre', 'Prefixado']].map(([v, r]) => `<option value="${v}"${v === ix ? ' selected' : ''}>${r}</option>`).join('')}</select>
              <input class="mp-entrada" data-imp-rf-taxa="${k}" inputmode="decimal" value="${esc(ent.taxa ?? (L.taxa != null ? num(L.taxa, 2) : ''))}" placeholder="taxa" aria-label="Taxa contratada de ${esc(L.nome)}">
              <input class="mp-entrada" type="date" data-imp-rf-dt="${k}" value="${esc(ent.dt ?? L.dtAplicacao ?? '')}" max="${esc(L.D)}" aria-label="Data da aplicação de ${esc(L.nome)}">
            </div><small class="mudo mp-imp-rf-nota">${nota}</small>`;
        } else if (entraRf(a)) dados = `<small class="mudo mp-imp-rf-nota">Entra pelo valor de hoje da ${fonte}.</small>`;
        const movs = L.movs?.length ? `<details class="mp-imp-expl"><summary>O que a movimentação da B3 mostra</summary><ul>${L.movs.map((m) => `<li>${dataBr(m.dt)} · ${esc(m.mov)} · ${m.sentido === 'credito' ? '+' : '−'}${fin(m.qtd) ? qtdTxtRf(m.qtd) : '—'}${fin(m.preco) && m.preco > 0 ? ` a ${brl(m.preco)}` : ''}${fin(m.valor) && m.valor > 0 ? ` (${brl(m.valor)})` : ''}</li>`).join('')}</ul></details>` : '';
        return `<tr class="${L.alerta ? 'mp-imp-alerta' : ''}"><td>${cel}</td><td class="mp-imp-arq-col">${noArq}</td><td>${sel}${dados}</td><td class="mp-imp-obs">${esc(L.motivo || '')}${movs}</td></tr>`;
      }).join('');
      const data = pr.semData ? `<label class="mp-imp-pm mp-imp-rf-data"><span>Data da posição <span class="mudo">(o arquivo não traz)</span></span><input class="mp-entrada" type="date" data-imp-rf-data value="${esc(imp.rfData || hojeIso())}" max="${esc(hojeIso())}"></label>` : '';
      const deB3 = pr.linhas.some((L) => L.fonte !== 'xp'); const daXp = pr.linhas.some((L) => L.fonte === 'xp');
      const temFundo = pr.linhas.some((L) => L.tipo === 'FUNDO'); const soFundo = pr.linhas.every((L) => L.tipo === 'FUNDO');
      const notas = [
        deB3 ? 'A posição da B3 é uma fotografia: não traz a data da compra nem a taxa contratada. No Tesouro, o preço médio é o valor aplicado dividido pela quantidade, e a data é estimada pelo último dia em que o preço do título passou por ele. Nos bancários, com a taxa o valor aplicado sai da curva, a partir do valor da B3; sem ela, e em debêntures, CRI e CRA, a aplicação entra pelo valor de hoje e é atualizada a cada importação da posição.' : '',
        daXp && !soFundo ? 'A posição da XP traz a data, a taxa e o valor aplicado de cada aplicação: ela entra com os três, e a curva daqui é conferida contra o valor da XP. Debêntures, CRI e CRA entram pelo valor de hoje e são atualizados a cada importação.' : '',
        temFundo ? 'Os fundos entram pelo valor de hoje da XP, que não mostra a data da aplicação nem o valor aplicado, e são atualizados a cada importação: a quantidade de cotas separa aplicação e resgate do rendimento.' : '',
        deB3 && daXp ? 'O que a B3 mostra custodiado na XP é reconhecido pelo título e pelo valor, e não conta duas vezes.' : '',
      ].filter(Boolean).join(' ');
      return `<h4 class="mp-imp-sub">${soFundo ? 'Fundos' : temFundo ? 'Tesouro Direto, renda fixa e fundos' : 'Tesouro Direto e renda fixa'}</h4>${data}
        <div class="tabela-envolve mp-imp-tab"><table class="tabela mp-tabela-simples"><thead><tr><th>Aplicação</th><th>No arquivo</th><th>O que fazer</th><th>Observação</th></tr></thead><tbody>${linhas}</tbody></table></div>
        <p class="mp-nota mp-imp-nota">${notas} Tudo se corrige depois, no ✎ do cartão de renda fixa.</p>`;
    }
    const entradaArquivo = () => '<input type="file" class="mp-imp-arq" accept=".xlsx,.csv,.txt,.tsv" multiple hidden>';
    function fonteImpHtml() {
      return `<p class="mp-imp-intro">O arquivo é lido aqui, no seu navegador: nada é enviado. Antes de entrar na carteira, você confere papel por papel, e dá para desfazer depois.</p>
        <div class="mp-imp-fontes">
          <div class="mp-imp-fonte"><span class="mp-rot">Recomendado</span><h4>Área do Investidor da B3</h4><p>Todas as corretoras de uma vez. Entre com o seu CPF na Área do Investidor, vá em <b>Extratos</b> e baixe em Excel:</p><ol><li><b>Negociação</b>, com o período desde a sua primeira compra;</li><li><b>Posição</b>, a de hoje, que confere a conta e traz o Tesouro Direto e a renda fixa.</li></ol><p class="mudo">A <b>Movimentação</b> é opcional: explica diferenças (subscrição, bonificação, transferência).</p><a class="btn mp-btn-p" href="https://www.investidor.b3.com.br" target="_blank" rel="noopener">Abrir a Área do Investidor ↗</a></div>
          <div class="mp-imp-fonte"><h4>Corretora</h4><p><b>XP:</b> a <b>Posição Consolidada</b> em Excel. Entram a quantidade e o preço médio de ações, FIIs e ETFs, a renda fixa com a data da aplicação, a taxa e o valor aplicado, e os fundos pelo valor de hoje.</p><p class="mudo">Das outras corretoras, use o extrato da B3: ele já traz o que está custodiado na bolsa, de qualquer corretora.</p></div>
          <div class="mp-imp-fonte"><h4>Planilha</h4><p>A exportação do Status Invest, do Investidor10, do Kinvo ou a sua: <b>data, ativo, compra ou venda, quantidade e preço</b>, e taxas e corretora se houver.</p><details class="mp-colar"><summary>Colar da planilha</summary><textarea class="mp-entrada" id="mp-colar" rows="5" placeholder="Data;Ativo;Tipo;Quantidade;Preço;Taxas&#10;05/02/2024;WEGE3;C;100;36,50;4,90"></textarea><button type="button" class="btn mp-btn-p" data-imp-colar>Ler o texto</button></details></div>
        </div>
        <label class="mp-drop" data-drop>${entradaArquivo()}<b>Escolher os arquivos</b><span>ou arraste para cá. Vários de uma vez, em .xlsx ou .csv.</span></label>
        ${imp.erros.length ? `<ul class="mp-imp-erros">${imp.erros.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
        ${imp.erro ? `<p class="mp-erro" role="alert">${esc(imp.erro)}</p>` : ''}
        <p class="mp-nota mp-imp-nota">A conexão automática com a B3 e com o Open Finance depende de contrato com essas instituições. Por enquanto, a importação é pelo arquivo que você baixa; pode repetir quando quiser, que nada se duplica.</p>`;
    }
    function revisarImpHtml() {
      const pl = imp.plano;
      const rot = (f) => (impMod ? impMod.rotuloDaFonte(f) : f);
      const lidos = imp.extraidos.map((x) => `<li><b>${esc(x.arquivo)}</b>: ${x.fontes.map((f) => esc(rot(f))).join(', ')}${x.negocios.length ? ` · ${x.negocios.length} ${x.negocios.length === 1 ? 'negócio' : 'negócios'}` : ''}${x.posicoes.length ? ` · ${x.posicoes.length} ${x.posicoes.length === 1 ? 'posição' : 'posições'}` : ''}${x.movimentos.length ? ` · ${x.movimentos.length} movimentações` : ''}${(() => { const nF = (x.rf || []).filter((r) => r.tipo === 'FUNDO').length; const nT = (x.rf || []).length - nF; return `${nT ? ` · ${nT} ${nT === 1 ? 'título' : 'títulos'} de Tesouro e renda fixa` : ''}${nF ? ` · ${nF} ${nF === 1 ? 'fundo' : 'fundos'}` : ''}`; })()}</li>`).join('');
      const linhas = pl.papeis.map((p) => {
        const a = imp.escolhas[p.t] || p.acao;
        const juntou = p.novos[0]?.juntou;
        const noArquivo = p.soPosicao ? `posição de ${qtdTxt(p.qtdPosicao)}${p.pmCorretora ? `, PM ${brl(p.pmCorretora)}` : ''}`
          : `${p.novos.length} ${p.novos.length === 1 ? 'lançamento' : 'lançamentos'}${juntou ? `<small class="mudo">${juntou} ${juntou === 1 ? 'negócio' : 'negócios'} de antes de ${dataBr(primeiroDia)} ${juntou === 1 ? 'vira' : 'viram'} a posição inicial</small>` : ''}`;
        const sel = p.acoes.length > 1 ? `<select class="mp-entrada mp-imp-sel" data-imp-acao="${p.t}" aria-label="O que fazer com ${p.t}">${p.acoes.map((k) => `<option value="${k}"${k === a ? ' selected' : ''}>${ACAO_TXT[k]}</option>`).join('')}</select>` : `<span class="mudo">${ACAO_TXT[p.acoes[0]]}</span>`;
        const pm = a === 'posicao' ? `<label class="mp-imp-pm"><span>Preço médio de ${qtdTxt(p.qtdPosicao)}</span><input class="mp-entrada" data-imp-pm="${p.t}" inputmode="decimal" value="${esc(imp.pms[p.t] ?? '')}" placeholder="R$ 0,00"></label>` : '';
        const obs = [p.de.length ? `era ${p.de.join(', ')}` : '', p.motivo || ''].filter(Boolean).join(' · ');
        const expl = p.explicacao.length ? `<details class="mp-imp-expl"><summary>O que a movimentação da B3 mostra</summary><ul>${p.explicacao.map((m) => `<li>${dataBr(m.dt)} · ${esc(m.mov)} · ${m.sentido === 'credito' ? '+' : '−'}${fin(m.qtd) ? qtdTxt(m.qtd) : '—'}${fin(m.preco) && m.preco > 0 ? ` a ${brl(m.preco)}` : ''}</li>`).join('')}</ul></details>` : '';
        return `<tr class="${p.quarentena || p.divergencia ? 'mp-imp-alerta' : ''}"><td>${ativoCel(p.t)}</td><td class="mp-imp-arq-col">${noArquivo}${p.existentes ? `<small class="mudo">na carteira: ${p.existentes} ${p.existentes === 1 ? 'lançamento' : 'lançamentos'}</small>` : ''}</td><td>${sel}${pm}</td><td class="mp-imp-obs">${esc(obs)}${expl}</td></tr>`;
      }).join('');
      const nFora = pl.ignorados.reduce((s, g) => s + g.linhas, 0);
      const fora = pl.ignorados.length ? `<details class="mp-imp-fora"><summary>Não entram: ${nFora} ${nFora === 1 ? 'linha' : 'linhas'}</summary><ul>${pl.ignorados.map((g) => `<li><b>${esc(g.motivo)}</b>: ${g.codigos.map(esc).join(', ')}${g.mais ? ` e mais ${g.mais}` : ''}${g.motivo === 'Tesouro Direto e renda fixa' ? ' <span class="mudo">(o Tesouro e a renda fixa entram pela posição da B3 ou da XP)</span>' : ''}</li>`).join('')}</ul></details>` : '';
      const c = contagemImp();
      const soCustodia = !c.lancamentos && !c.rf && pl.custodia?.itens?.length > 0;
      const partes = [];
      if (c.lancamentos) partes.push(`${c.lancamentos} ${c.lancamentos === 1 ? 'lançamento' : 'lançamentos'} em ${c.papeis} ${c.papeis === 1 ? 'papel' : 'papéis'}`);
      if (c.rf) partes.push(`${c.rf} ${c.rf === 1 ? 'aplicação' : 'aplicações'} de ${c.fundos === c.rf ? (c.rf === 1 ? 'fundo' : 'fundos') : c.fundos ? 'renda fixa e fundos' : 'renda fixa'}`);
      const botao = partes.length ? `Importar ${partes.join(' e ')}` : soCustodia ? 'Guardar a posição por corretora' : 'Nada novo para importar';
      const temRfImp = !!imp.planoRf?.linhas.length;
      return `<div class="mp-imp-resumo"><ul>${lidos}</ul><p>${pl.periodo ? `Negócios de ${dataBr(pl.periodo.de)} a ${dataBr(pl.periodo.ate)}. ` : ''}${pl.temPosicaoB3 ? `Conta conferida com a posição da B3${pl.dataPosicao ? ` de ${dataBr(pl.dataPosicao)}` : ''}.` : pl.negocios ? 'Sem a posição da B3, a conta não é conferida: inclua o extrato de posição para conferir.' : ''}</p></div>
        ${imp.erros.length ? `<ul class="mp-imp-erros">${imp.erros.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
        ${pl.papeis.length ? `${temRfImp ? '<h4 class="mp-imp-sub">Ações, FIIs, ETFs e BDRs</h4>' : ''}<div class="tabela-envolve mp-imp-tab"><table class="tabela mp-tabela-simples"><thead><tr><th>Papel</th><th>No arquivo</th><th>O que fazer</th><th>Observação</th></tr></thead><tbody>${linhas}</tbody></table></div>` : temRfImp ? '' : vazioTxt('Nenhum papel que o Prisma acompanha nesses arquivos.')}
        ${rfImpHtml()}
        ${fora}
        ${imp.erro ? `<p class="mp-erro" role="alert">${esc(imp.erro)}</p>` : ''}
        <div class="mp-modal-bts mp-imp-bts"><label class="btn mp-btn-p" data-drop>${entradaArquivo()}+ Outro arquivo</label><span class="mp-imp-esp"></span><button type="button" class="btn" data-imp-fechar>Cancelar</button><button type="button" class="btn btn-cobalto" data-imp-aplicar${partes.length || soCustodia ? '' : ' disabled'}>${botao}</button></div>`;
    }
    function importarHtml() {
      if (!imp) return '';
      const corpo = imp.passo === 'lendo' ? '<p class="mp-imp-lendo">Lendo os arquivos…</p>' : imp.passo === 'revisar' ? revisarImpHtml() : fonteImpHtml();
      return `<div class="mp-veu" data-imp-fechar></div>
        <div class="mp-modal mp-modal-imp" role="dialog" aria-modal="true" aria-labelledby="mp-imp-tit">
          <div class="mp-modal-cab"><h3 id="mp-imp-tit">${imp.passo === 'revisar' ? 'Conferir a importação' : 'Importar para a carteira'}</h3><button type="button" class="mp-icone" data-imp-fechar aria-label="Fechar">×</button></div>
          ${corpo}
        </div>`;
    }
    function aplicarImportacao() {
      if (!imp?.plano || !impMod) return;
      const erro = (txt) => { imp.erro = txt; redesenharImp(); };
      const pos = {};
      for (const p of imp.plano.papeis) {
        if ((imp.escolhas[p.t] || p.acao) !== 'posicao') continue;
        const pm = lerNumero(imp.pms[p.t] ?? '');
        if (!fin(pm) || pm <= 0) return erro(`${p.t}: informe o preço médio, ou escolha não importar.`);
        // Quantidade e preço médio de agora, na escala de hoje: data estimada pelo preço médio, como na posição inicial sem data.
        const est = estimarData(p.t, pm, null);
        if (!est) return erro(`${p.t}: o site não tem cotação para estimar a data da posição.`);
        pos[p.t] = { dt: est.dt, preco: pm, est: 1, orig: p.pmCorretora ? 'xp' : 'b3' };
      }
      const { lancamentos, resumo } = impMod.aplicarPlano(cart, imp.plano, imp.escolhas, pos);
      let n = cart.n;
      const lista = lancamentos.map((l) => lancamento(Number.isInteger(l.n) ? l : { ...l, n: ++n }, 0));
      if (!lista.every(Boolean)) return erro('Algum lançamento do arquivo não passou na conferência (data, quantidade ou preço). Nada foi importado.');
      const erroLivro = conferirLivro(lista);
      if (erroLivro) return erro(`A importação não fecha: ${erroLivro} Mude o que fazer com esse papel e tente de novo.`);
      // Tesouro e renda fixa: cada aplicação montada passa pela mesma conferência da gravação; uma que não passe
      // trava a importação inteira (a gravação a jogaria fora sem dizer).
      let rfNova = cart.rf || []; let nRf = 0;
      if (imp.planoRf?.linhas.length) {
        if (!impRfMod) return erro(ERRO_RF);
        const r = impRfMod.aplicarRf(cart, imp.planoRf, imp.rfEscolhas, imp.rfEntradas, { fontes: rfFontes });
        if (r.erros.length) return erro(`${r.erros.join(' ')} Nada foi importado.`);
        const validas = rfValida(r.rf) || [];
        if (validas.length !== r.rf.length) { const ruim = r.rf.find((x) => !rfValida([x])); return erro(`${ruim ? rfNome(ruim) : 'Uma aplicação'}: não passou na conferência da carteira. Nada foi importado.`); }
        rfNova = validas;
        nRf = r.resumo.novas + r.resumo.substituidas + r.resumo.atualizadas + r.resumo.resgatadas;
      }
      try { localStorage.setItem(CHAVE_ANTES, JSON.stringify({ em: new Date().toISOString(), carteira: cart })); } catch (e) { /* sem desfazer */ }
      const novo = { ...cart, n: Math.max(cart.n, n), lancamentos: lista };
      if (rfNova.length) novo.rf = rfNova; else delete novo.rf;
      if (imp.plano.custodia) {
        const c = custodiaValida({ em: imp.plano.custodia.em, itens: imp.plano.custodia.itens.filter((x) => lista.some((l) => l.t === x.t)) });
        if (c) novo.custodia = c;
      }
      const ok = gravar(novo);
      const nFundos = Math.min(nRf, contagemImp().fundos);
      cart = novo;
      imp = null;
      aba = 'resumo';
      atualizar();
      const feito = [];
      if (resumo.lancamentos) feito.push(`${resumo.lancamentos} ${resumo.lancamentos === 1 ? 'lançamento' : 'lançamentos'} em ${resumo.papeis} ${resumo.papeis === 1 ? 'papel' : 'papéis'}`);
      if (nRf) feito.push(`${nRf} ${nRf === 1 ? 'aplicação' : 'aplicações'} de ${nFundos === nRf ? (nRf === 1 ? 'fundo' : 'fundos') : nFundos ? 'renda fixa e fundos' : 'renda fixa'}`);
      avisar(!ok ? 'Não deu para guardar neste navegador: baixe uma cópia antes de sair.'
        : feito.length ? `Importado: ${feito.join(' e ')}. Para voltar atrás, use "Desfazer a importação" na aba Lançamentos.`
          : 'A posição por corretora foi guardada.');
    }
    function desfazerImportacao() {
      const a = lerAntes();
      const c = a?.carteira ? carteiraValida(a.carteira, hojeIso()) || (Array.isArray(a.carteira.lancamentos) && !a.carteira.lancamentos.length ? vazia() : null) : null;
      if (!c) { avisar('Não há importação para desfazer.'); return; }
      if (!window.confirm(`Voltar a carteira para como estava antes da importação de ${new Date(a.em).toLocaleString('pt-BR')}? O que foi lançado depois dela também sai.`)) return;
      const ok = gravar(c);
      try { localStorage.removeItem(CHAVE_ANTES); } catch (e) { /* fica */ }
      cart = c;
      atualizar();
      avisar(ok ? 'A importação foi desfeita.' : 'Não deu para guardar neste navegador.');
    }

    /* ------------------------------------------------------------ montagem */
    const html = () => `<div class="wrap mp">
      <div class="pag-cab mp-cab"><div><p class="sobre">Minha Carteira <span class="mp-beta">beta</span></p><h1 class="pag-titulo mp-titulo" id="mp-titulo">${esc(NOME_PADRAO)}</h1></div></div>
      <div id="mp-raiz"></div>
    </div>`;

    /** Cotação nova do pregão: refaz a conta e o desenho, a não ser com a janela de lançamento aberta. */
    function aoPreco() {
      if (!raiz || !motor || modal || imp || rfModal || document.getElementById('mp-nome-campo')) return;
      const y = window.scrollY;
      atualizar();
      window.scrollTo(0, y);
    }

    function montar() {
      raiz = document.getElementById('mp-raiz');
      if (!raiz) return;
      problema = null;
      cart = ler(hojeIso());
      if (cart.lancamentos.length && problema !== 'ilegivel') {
        // v1 lida e convertida: grava já na v2 (a cópia antiga continua lendo, pelo mesmo crivo).
        try { const bruto = JSON.parse(localStorage.getItem(CHAVE) || 'null'); if (bruto && !Array.isArray(bruto.lancamentos)) gravar(cart); } catch (e) { /* fica */ }
      }
      modal = null;
      imp = null;
      rfModal = null;
      desenhar();
      // A lista dos papéis de fora do pacote vem junto: a busca da janela de lançamento usa.
      carregarOutros();
      // Conta: só existe com a configuração do projeto Supabase na Vercel; sem ela, nada muda na tela.
      conta.sessao = lerSessao();
      configConta().then(async (cfg) => {
        if (!cfg) { if (conta.sessao) gravarSessao(null); return; }
        const jaEstava = !!conta.sessao;
        await trocarCodigo();
        // A sessão nasceu agora: o plano é lido de novo e a compra que esperava o login continua (research/plano.js).
        if (!jaEstava && conta.sessao && await window.PrismaPlano?.aposLogin?.()) return;
        // Conta obrigatória: a tela desenhada antes de a configuração chegar dá lugar à porta (ou sai dela).
        if (cfg.exigirConta) desenhar();
        if (conta.sessao) { aoGravar = agendarSubida; await sincronizar(); } else pintarConta();
      });
      carregarMotor().then((m) => { motor = m; atualizar(); }).catch((e) => { console.error('Meu Prisma: motor', e); erroMotor = e; desenhar(); });

      const cab = raiz.closest('.mp')?.querySelector('.pag-cab');
      cab?.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-renomear]')) abrirNome();
        else if (ev.target.closest('[data-nome-salvar]')) salvarNome();
        else if (ev.target.closest('[data-nome-cancelar]')) fecharNome();
      });
      cab?.addEventListener('keydown', (ev) => {
        if (ev.target.id !== 'mp-nome-campo') return;
        if (ev.key === 'Enter') { ev.preventDefault(); salvarNome(); } else if (ev.key === 'Escape') fecharNome();
      });

      raiz.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-aba],[data-periodo],[data-bench],[data-principal],[data-novo],[data-fechar],[data-tipo],[data-escolher],[data-editar],[data-excluir],[data-baixar-copia],[data-restaurar-copia],[data-creditos],[data-entrar],[data-sair],[data-convite-fechar],[data-editar-pos],[data-ordem-valor],[data-mover],[data-pos-editar],[data-pos-excluir],[data-filtro-limpar],[data-ir-lanc],[data-importar],[data-imp-fechar],[data-imp-aplicar],[data-imp-colar],[data-desfazer-imp],[data-metas-hoje],[data-metas-iguais],[data-metas-limpar],[data-metas-100],[data-ano-ir],[data-copiar],[data-rf-novo],[data-rf-fechar],[data-rf-editar],[data-rf-excluir],[data-rf-mov]');
        if (!b) return;
        const d = b.dataset;
        if ('rfNovo' in d) { abrirRf(); return; }
        if ('rfFechar' in d) { fecharRf(); return; }
        if (d.rfEditar) { const it = rfItem(d.rfEditar); if (it) abrirRf({ id: it.id, tipo: it.tipo }); return; }
        if (d.rfExcluir) { excluirRf(d.rfExcluir); return; }
        if (d.rfMov) { modal = null; rfModal = { mov: { tipo: d.rfMov, id: d.rf } }; desenhar(); $('#rf-mvalor', raiz)?.focus(); return; }
        if (d.anoIr) { anoIR = d.anoIr; desenhar(); return; }
        if (d.copiar != null) { navigator.clipboard?.writeText(d.copiar).then(() => avisar('Discriminação copiada.'), () => avisar('Não deu para copiar: selecione o texto.')); return; }
        if ('metasHoje' in d) { const ab = ctx.cons.abertas.filter((p) => p.valorMercado > 0); gravarMetas({ ...metasQueSomam100(ab.map((p) => [p.ticker, p.valorMercado])) }); desenhar(); return; }
        if ('metasIguais' in d) { const ts = itensDasMetas().map((x) => x.t); gravarMetas(metasQueSomam100(ts.map((t) => [t, 1]))); desenhar(); return; }
        if ('metasLimpar' in d) { if (window.confirm('Limpar todas as metas da carteira?')) { gravarMetas({}); desenhar(); } return; }
        if ('metas-100' in d || 'metas100' in d) { gravarMetas(metasQueSomam100(Object.entries(cart.metas || {}))); desenhar(); return; }
        if ('importar' in d) { abrirImportar(); return; }
        if ('impFechar' in d) { fecharImportar(); return; }
        if ('impAplicar' in d) { aplicarImportacao(); return; }
        if ('impColar' in d) { const texto = $('#mp-colar', raiz)?.value || ''; if (texto.trim()) lerArquivosImp([{ name: 'Texto colado', texto }]); return; }
        if ('desfazerImp' in d) { desfazerImportacao(); return; }
        if ('entrar' in d) { if (window.PrismaConta?.entrar) window.PrismaConta.entrar(); else entrar(); return; }
        if ('sair' in d) { sair(); if (conta.cfg?.exigirConta) desenhar(); window.PrismaPlano?.aposSair?.(); return; }
        if ('conviteFechar' in d) { try { localStorage.setItem(CHAVE_CONVITE, '1'); } catch (e) { /* vale só nesta visita */ } pintarConta(); return; }
        if ('editarPos' in d) { editandoPos = !editandoPos; desenhar(); raiz.querySelector('[data-editar-pos]')?.focus(); return; }
        if ('ordemValor' in d) { ordemPorValor(); return; }
        if (d.mover) { moverPosicao(d.mover, Number(d.dir)); return; }
        if (d.posEditar) { editarPosicao(d.posEditar); return; }
        if (d.posExcluir) { excluirPosicao(d.posExcluir); return; }
        if ('filtroLimpar' in d) { filtroLanc = null; desenhar(); return; }
        if ('irLanc' in d) { aba = 'lancamentos'; filtroLanc = d.irLanc || null; desenhar(); return; }
        if (d.aba) { aba = d.aba; filtroLanc = null; desenhar(); window.scrollTo({ top: Math.min(window.scrollY, (raiz.getBoundingClientRect().top + window.scrollY) - 90), behavior: 'auto' }); }
        else if (d.periodo) { periodo = d.periodo; desenhar(); }
        else if (d.bench) { if (benchLigado.has(d.bench)) benchLigado.delete(d.bench); else benchLigado.add(d.bench); desenhar(); }
        else if (d.principal) { principal = d.principal; desenhar(); }
        else if ('novo' in d) abrirModal(d.novo || (cart.lancamentos.length ? 'compra' : 'inicial'), d.t ? { t: d.t } : {});
        else if ('fechar' in d) fecharModal();
        else if (d.tipo && modal) { const val = { t: $('#mp-ativo', raiz)?.value, qtd: $('#mp-qtd', raiz)?.value }; modal = { ...modal, tipo: d.tipo, t: val.t }; desenhar(); if (val.qtd) { const q = $('#mp-qtd', raiz); if (q) q.value = val.qtd; } }
        else if (d.escolher) escolher(d.escolher);
        else if (d.editar) { const l = cart.lancamentos.find((x) => x.n === Number(d.editar)); if (l) abrirModal(l.tipo, { n: l.n }); }
        else if (d.excluir) excluir(Number(d.excluir));
        else if ('baixarCopia' in d) baixarCopia();
        else if ('restaurarCopia' in d) $('#mp-arquivo', raiz)?.click();
        else if ('creditos' in d) { creditosTodos = !creditosTodos; desenhar(); }
      });
      raiz.addEventListener('submit', (ev) => {
        if (ev.target.id === 'mp-form-lanc') { ev.preventDefault(); salvarLancamento(); }
        else if (ev.target.id === 'mp-aporte-form') { ev.preventDefault(); calcularAporte(); }
        else if (ev.target.id === 'mp-form-rf') { ev.preventDefault(); salvarRf(); }
        else if (ev.target.id === 'mp-form-rfmov') { ev.preventDefault(); salvarRfMov(); }
        else if (ev.target.id === 'mp-metas-novo') {
          ev.preventDefault();
          const t = tickerDe($('#mp-meta-papel', raiz)?.value);
          const v = lerNumero($('#mp-meta-pct', raiz)?.value || '');
          if (!t) { avisar(erroDoTicker($('#mp-meta-papel', raiz)?.value)); return; }
          if (!(fin(v) && v > 0 && v <= 100)) { avisar('Meta: um número de 0 a 100, como 10.'); return; }
          gravarMetas({ ...(cart.metas || {}), [t]: v });
          atualizar();
        }
      });
      raiz.addEventListener('input', (ev) => {
        const dsI = ev.target.dataset || {};
        if (imp && (dsI.impRfTaxa || dsI.impRfDt || dsI.impRfPm)) {
          const k = dsI.impRfTaxa || dsI.impRfDt || dsI.impRfPm;
          const ent = (imp.rfEntradas[k] ||= {});
          if (dsI.impRfTaxa) ent.taxa = ev.target.value; else if (dsI.impRfDt) ent.dt = ev.target.value; else ent.pm = ev.target.value;
          imp.erro = '';
          return;
        }
        if (ev.target.dataset?.impPm && imp) { imp.pms[ev.target.dataset.impPm] = ev.target.value; return; }
        if (ev.target.id === 'mp-ativo') mostrarSugestoes(ev.target.value);
        if (ev.target.closest('#mp-form-lanc')) { const f = $('#mp-form-lanc', raiz); if (f) delete f.dataset.confirmado; const er = $('#mp-erro', raiz); if (er) er.textContent = ''; }
      });
      raiz.addEventListener('change', (ev) => {
        if (ev.target.classList?.contains('mp-imp-arq') && ev.target.files?.length) { lerArquivosImp(ev.target.files); return; }
        if (ev.target.id === 'rf-tipo' && rfModal) { rfModal = { ...rfModal, tipo: ev.target.value, erro: '' }; desenhar(); if (rfModal.tipo === 'TD') garantirRf(true).then(() => { if (rfModal) desenhar(); }); return; }
        if ((ev.target.id === 'rf-td' || ev.target.id === 'rf-dt') && rfModal) { rfModal.td = $('#rf-td', raiz)?.value || rfModal.td; sugerirPuTd(); return; }
        if (ev.target.dataset?.impAcao && imp) { imp.escolhas[ev.target.dataset.impAcao] = ev.target.value; imp.erro = ''; redesenharImp(); return; }
        if (ev.target.dataset?.impRfAcao && imp) { imp.rfEscolhas[ev.target.dataset.impRfAcao] = ev.target.value; imp.erro = ''; redesenharImp(); return; }
        if (ev.target.dataset?.impRfIx && imp) { (imp.rfEntradas[ev.target.dataset.impRfIx] ||= {}).ix = ev.target.value; return; }
        if (ev.target.dataset?.impRfDt && imp) { (imp.rfEntradas[ev.target.dataset.impRfDt] ||= {}).dt = ev.target.value; return; }
        if (ev.target.dataset && 'impRfData' in ev.target.dataset && imp) { if (ev.target.value) { imp.rfData = ev.target.value; planejarImp(); } return; }
        if (ev.target.dataset?.meta) {
          // Meta de um papel: grava e redesenha depois de o foco ir para o próximo campo, e volta para ele.
          const t = ev.target.dataset.meta; const txt = ev.target.value.trim();
          const v = txt ? lerNumero(txt) : 0;
          if (txt && !(fin(v) && v >= 0 && v <= 100)) { avisar('Meta: um número de 0 a 100, como 12,5.'); return; }
          const m = { ...(cart.metas || {}) };
          if (v > 0) m[t] = v; else delete m[t];
          gravarMetas(m);
          setTimeout(() => { const prox = document.activeElement?.dataset?.meta; desenhar(); if (prox) raiz?.querySelector(`[data-meta="${prox}"]`)?.focus(); }, 0);
          return;
        }
        if (ev.target.id === 'mp-data' || ev.target.id === 'mp-ativo') sugerirPreco();
        if (ev.target.id === 'mp-arquivo' && ev.target.files?.[0]) { restaurarCopia(ev.target.files[0]); ev.target.value = ''; }
      });
      raiz.addEventListener('keydown', (ev) => {
        if (ev.target.id === 'mp-ativo' && sugestoes.length) {
          if (ev.key === 'ArrowDown') { sel = Math.min(sugestoes.length - 1, sel + 1); raiz.querySelectorAll('.mp-sug-item').forEach((x, i) => x.classList.toggle('on', i === sel)); ev.preventDefault(); }
          else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); raiz.querySelectorAll('.mp-sug-item').forEach((x, i) => x.classList.toggle('on', i === sel)); ev.preventDefault(); }
          else if (ev.key === 'Enter' && sel >= 0) { escolher(sugestoes[sel].t); ev.preventDefault(); }
          else if (ev.key === 'Escape') { fecharSugestoes(); ev.stopPropagation(); }
        } else if (ev.key === 'Escape' && rfModal) fecharRf();
        else if (ev.key === 'Escape' && imp) fecharImportar();
        else if (ev.key === 'Escape' && modal) fecharModal();
      });
      // Arrastar arquivos para a janela de importação.
      raiz.addEventListener('dragover', (ev) => { const z = ev.target.closest?.('[data-drop]'); if (z && imp) { ev.preventDefault(); z.classList.add('on'); } });
      raiz.addEventListener('dragleave', (ev) => { ev.target.closest?.('[data-drop]')?.classList.remove('on'); });
      raiz.addEventListener('drop', (ev) => { const z = ev.target.closest?.('[data-drop]'); if (z && imp) { ev.preventDefault(); lerArquivosImp(ev.dataTransfer?.files || []); } });
      const fora = (ev) => { if (raiz && !ev.target.closest?.('.mp-campo-ativo')) { const c = $('#mp-sug', raiz); if (c && !c.hidden) fecharSugestoes(); } };
      document.addEventListener('click', fora);
      document.addEventListener('prisma:precos', aoPreco);
      aoSair(() => { document.removeEventListener('click', fora); document.removeEventListener('prisma:precos', aoPreco); parar(); raiz = null; modal = null; imp = null; rfModal = null; });
    }

    return { titulo: () => 'Minha Carteira', html, montar };
  };
})();
