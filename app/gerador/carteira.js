/* =============================================================================
   CARTEIRA VIVI · THE LINK — motor de cálculo + tela
   -----------------------------------------------------------------------------
   Fluxo: busca /api/carteira (blotter) → busca /api/cotacoes (preços) →
   calcula preço médio, posições, encerradas e estatísticas → desenha.
   Nada é guardado no navegador além da senha de acesso.
   ========================================================================== */
export async function montarCliente(root, client, params, voltar) {
let disposed = false;
const lifecycle = new AbortController();
const listen = (target,event,fn) => target.addEventListener(event,fn,{signal:lifecycle.signal});
'use strict';

/* ============================ 1. FORMATAÇÃO ============================== */
const fMoeda  = new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' });
const fMoeda0 = new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL', maximumFractionDigits:0 });
const fQtd    = new Intl.NumberFormat('pt-BR');
const fPreco  = new Intl.NumberFormat('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });

const money    = (v) => fMoeda.format(v || 0);
const money0   = (v) => fMoeda0.format(v || 0);
const moneySig = (v) => (v > 0 ? '+' : '') + fMoeda0.format(v || 0);
const preco    = (v) => (v == null ? '—' : fPreco.format(v));
const qtd      = (v) => fQtd.format(v || 0);

/** -0,1349 → "-13,49%" · sempre com sinal explícito. */
function pct(v) {
  if (v == null || !isFinite(v)) return '—';
  return (v > 0 ? '+' : v < 0 ? '-' : '') + fPreco.format(Math.abs(v) * 100) + '%';
}
const pctSemSinal = (v) => (v == null || !isFinite(v) ? '—' : fPreco.format(v * 100) + '%');

/** R$ 6.290.000 → "R$ 6,29 mi" — para eixos e legendas curtas. */
function compacto(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return (v < 0 ? '-' : '') + 'R$ ' + fPreco.format(a / 1e6) + ' mi';
  if (a >= 1e3) return (v < 0 ? '-' : '') + 'R$ ' + fQtd.format(Math.round(a / 1e3)) + ' mil';
  return money0(v);
}

/** '2026-06-11' → Date local (new Date('2026-06-11') vira UTC e volta um dia). */
function dia(s) { const [a, m, d] = String(s).split('-').map(Number); return new Date(a, m - 1, d); }
const dataCurta = (s) => dia(s).toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' });
const dataLonga = (s) => dia(s).toLocaleDateString('pt-BR');
const diasEntre = (a, b) => Math.round((dia(b) - dia(a)) / 864e5);

const cls  = (v) => (v > 0 ? 'bom' : v < 0 ? 'ruim' : 'neutro');
const chip = (v) => (v > 0 ? 'chip--bom' : v < 0 ? 'chip--ruim' : 'chip--neutro');
const esc  = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const $  = (s) => root.querySelector(s);
const $$ = (s) => Array.from(root.querySelectorAll(s));

/* ============================== 2. ESTADO ================================ */
const S = {
  config: null,
  operacoes: [],
  nomes: {},
  precosApi: {},     // { TICKER: { preco, fechAnt, nome, velho } } — da cotação
  precosManuais: {}, // { TICKER: preco } — rede de segurança do o arquivo do cliente
  historico: {},     // { TICKER: { data: fechamento } } — para a curva de patrimônio
  calc: null,
  filtro: 'TODOS',
  slug: params.get('c') || '',
  carteiraId: params.get('p') || '',
  modo: 'completo',        // 'completo' = tem histórico · 'posicoes' = só a foto
  papel: 'aberto',          // 'assessor' | 'cliente' | 'aberto'
  clientes: null,           // lista — só chega para o assessor
  posicaoInicial: [],
  senha: '',
  ultimaBusca: 0,
  timerBusca: null,
};

/** Preço valendo para um papel, com a origem, na ordem de prioridade:
    manual forçado → cotação automática → manual (rede de segurança). */
function cotacaoDe(ticker) {
  const manual = S.precosManuais[ticker];
  const auto = S.precosApi[ticker];
  const comoManual = () => ({ preco: manual, fechAnt: null, nome: null, origem: 'manual' });

  if (S.config.precosManuaisMandam && typeof manual === 'number') return comoManual();
  if (auto && typeof auto.preco === 'number') return { ...auto, origem: auto.velho ? 'defasado' : 'auto' };
  if (typeof manual === 'number') return comoManual();
  return { preco: null, fechAnt: null, nome: null, origem: 'nenhuma' };
}

// a lista curada ganha do nome que vem da fonte ("CPFL Energia" > "CPFL ENERGIA S.A. ON")
const nomeDe = (t) => S.nomes[t] || (S.precosApi[t] && S.precosApi[t].nome) || '';

/* =============================== 3. MOTOR ================================
   Custo médio ponderado — o mesmo critério da Receita e o mesmo que a Vivi
   usa pra conferir.
   Compra:  custo += qtd × preço          → PM = custo ÷ quantidade
   Venda:   resultado = qtd × (venda − PM) → custo baixa proporcionalmente
   Zerou a posição, zera o custo e o ciclo recomeça.
========================================================================== */
function calcular() {
  /* Cliente que veio do The Link Portfolio tem só a FOTO da carteira, sem
     histórico. Cada linha dessa foto entra como uma compra na data de início,
     pelo preço médio — que é exatamente o que ela significa. Com isso o motor
     roda igual para todo mundo, e as operações encerradas vão surgindo à medida
     que as vendas forem lançadas. */
  const abertura = (S.posicaoInicial || []).map((p, i) => ({
    data: S.config.inicio,
    tipo: 'C',
    ticker: String(p.ticker).toUpperCase(),
    qtd: Number(p.qtd),
    preco: Number(p.pm),
    _i: -1e6 + i,                    // antes de qualquer trade do mesmo dia
    _abertura: true,
  }));

  const ops = abertura
    .concat(S.operacoes.map((o, i) => ({
      ...o, _i:i, ticker:String(o.ticker).toUpperCase(), tipo:String(o.tipo).toUpperCase(),
    })))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a._i - b._i));

  const livro = {};       // posição viva por papel
  const encerradas = [];  // cada venda vira uma linha de resultado
  const extrato = [];     // toda operação, já com o PM do momento
  let taxas = 0, compras = 0, vendas = 0;

  for (const o of ops) {
    const p = (livro[o.ticker] = livro[o.ticker] || { qtd:0, custo:0, aberturaEm:null });
    taxas += Number(o.taxas || 0);
    const linha = { ...o, pm:null, resultado:null, pctResultado:null };

    if (o.tipo === 'C') {
      if (p.qtd === 0) p.aberturaEm = o.data;
      p.qtd += o.qtd;
      p.custo += o.qtd * o.preco;
      compras += o.qtd * o.preco;
      linha.pm = p.custo / p.qtd;
    } else {
      vendas += o.qtd * o.preco;
      const pm = p.qtd > 0 ? p.custo / p.qtd : 0;
      const q = Math.min(o.qtd, p.qtd);            // trava venda maior que a posição
      linha.pm = pm;
      linha.resultado = q * (o.preco - pm);
      linha.pctResultado = pm > 0 ? o.preco / pm - 1 : null;

      if (q > 0) {
        encerradas.push({
          ticker:o.ticker, qtd:q, pm, saidaPreco:o.preco,
          resultado:q * (o.preco - pm), pctResultado: pm > 0 ? o.preco / pm - 1 : 0,
          entrada:p.aberturaEm, saida:o.data,
          dias: p.aberturaEm ? diasEntre(p.aberturaEm, o.data) : null,
        });
        p.custo -= q * pm;
        p.qtd -= q;
        if (p.qtd <= 1e-9) { p.qtd = 0; p.custo = 0; p.aberturaEm = null; }
      }
    }
    extrato.push(linha);
  }

  /* ---- posições que sobraram em aberto, marcadas a mercado ---- */
  const posicoes = Object.entries(livro)
    .filter(([, p]) => p.qtd > 0)
    .map(([ticker, p]) => {
      const cot = cotacaoDe(ticker);
      const pm = p.custo / p.qtd;
      const precoAtual = typeof cot.preco === 'number' ? cot.preco : null;
      const valor = precoAtual != null ? p.qtd * precoAtual : null;
      return {
        ticker, qtd:p.qtd, pm, custo:p.custo, aberturaEm:p.aberturaEm,
        preco:precoAtual, valor,
        resultado: valor != null ? valor - p.custo : null,
        pctResultado: precoAtual != null ? precoAtual / pm - 1 : null,
        varDia: precoAtual != null && cot.fechAnt ? precoAtual / cot.fechAnt - 1 : null,
        resultadoDia: precoAtual != null && cot.fechAnt ? p.qtd * (precoAtual - cot.fechAnt) : null,
        dias: p.aberturaEm ? diasEntre(p.aberturaEm, hojeISO()) : null,
        origem: cot.origem,
        fechamentoDe: cot.fechamentoDe || null,
      };
    })
    .sort((a, b) => (b.valor || b.custo) - (a.valor || a.custo));

  const custoAberto = posicoes.reduce((s, p) => s + p.custo, 0);
  const valorAcoes  = posicoes.reduce((s, p) => s + (p.valor != null ? p.valor : p.custo), 0);
  const semCotacao  = posicoes.filter((p) => p.preco == null).length;
  const manuais     = posicoes.filter((p) => p.origem === 'manual').length;
  const defasados   = posicoes.filter((p) => p.origem === 'defasado').length;

  const abertoRes    = valorAcoes - custoAberto;
  const realizado    = encerradas.reduce((s, e) => s + e.resultado, 0);
  const resultadoDia = posicoes.reduce((s, p) => s + (p.resultadoDia || 0), 0);
  const temDia       = posicoes.some((p) => p.resultadoDia != null);

  /* Caixa: usa o saldo do extrato se houver; senão deduz do blotter e faz render
     à taxa configurada (o dinheiro parado fica em LFTS11, que acompanha o CDI). */
  const plIni = Number(S.config.patrimonioInicial || 0);
  const caixaFixo = S.config.caixa && S.config.caixa.valor;
  const caixaDerivado = typeof caixaFixo !== 'number';
  const caixa = caixaDerivado
    ? caixaEm(ops, plIni, caixaRendimento(), hojeISO())
    : Number(caixaFixo);
  const pl = valorAcoes + caixa;

  posicoes.forEach((p) => { p.peso = pl > 0 ? (p.valor != null ? p.valor : p.custo) / pl : 0; });

  /* ---- placar: o que deu certo x o que deu errado ---- */
  const ganhos = encerradas.filter((e) => e.resultado > 0);
  const perdas = encerradas.filter((e) => e.resultado < 0);
  const somaG  = ganhos.reduce((s, e) => s + e.resultado, 0);
  const somaP  = perdas.reduce((s, e) => s + e.resultado, 0);
  const ordenadas = [...encerradas].sort((a, b) => b.resultado - a.resultado);

  const stats = {
    total: encerradas.length,
    ganhos: ganhos.length,
    perdas: perdas.length,
    taxaAcerto: encerradas.length ? ganhos.length / encerradas.length : null,
    somaGanhos: somaG,
    somaPerdas: somaP,
    ganhoMedio: ganhos.length ? somaG / ganhos.length : 0,
    perdaMedia: perdas.length ? somaP / perdas.length : 0,
    payoff: (ganhos.length && perdas.length) ? (somaG / ganhos.length) / Math.abs(somaP / perdas.length) : null,
    melhor: ordenadas[0] || null,
    pior: ordenadas[ordenadas.length - 1] || null,
    diasMedio: encerradas.length ? encerradas.reduce((s, e) => s + (e.dias || 0), 0) / encerradas.length : null,
  };

  /* ---- curva de lucro realizado acumulado (usada no resumo, não no gráfico) ---- */
  const porData = {};
  encerradas.forEach((e) => { porData[e.saida] = (porData[e.saida] || 0) + e.resultado; });
  let acc = 0;
  const curva = Object.keys(porData).sort().map((d) => ({ data:d, valor:(acc += porData[d]) }));

  /* ---- patrimônio dia a dia, reconstruído desde o marco zero ---- */
  const patrimonio = seriePatrimonio(ops, plIni);

  return {
    posicoes, encerradas, extrato, stats, curva, patrimonio,
    semCotacao, manuais, defasados,
    custoAberto, valorAcoes, abertoRes, realizado, resultadoDia, temDia, taxas,
    compras, vendas, caixa, caixaDerivado, pl, plIni,
    total: pl - plIni,
    pctTotal: plIni > 0 ? pl / plIni - 1 : null,
    pctAberto: custoAberto > 0 ? abertoRes / custoAberto : null,
    pctDia: (pl - resultadoDia) > 0 ? resultadoDia / (pl - resultadoDia) : null,
  };
}

/* ----------------------------------------------------------- caixa -------
   Saldo em caixa numa data: parte do patrimônio inicial, tira o que saiu em
   compras, soma o que entrou em vendas, e rende no intervalo entre um trade e
   outro. O dinheiro parado fica em LFTS11, que acompanha o CDI — tratá-lo como
   parado subestimava o patrimônio em quase 1% ao longo de dois meses. */
const caixaRendimento = () =>
  Number((S.config.caixa && S.config.caixa.rendimentoAnual) || 0);

function caixaEm(ops, plIni, taxaAnual, ate) {
  let caixa = plIni, desde = S.config.inicio;
  const render = (para) => {
    const n = diasEntre(desde, para);
    if (n > 0 && taxaAnual > 0) caixa *= Math.pow(1 + taxaAnual, n / 365);
    desde = para;
  };
  for (const o of ops) {
    if (o.data > ate) break;
    render(o.data);
    caixa -= (o.tipo === 'C' ? 1 : -1) * o.qtd * o.preco + Number(o.taxas || 0);
  }
  render(ate);
  return caixa;
}

/* ------------------------------------------------- patrimônio dia a dia ----
   Refaz a carteira pregão a pregão desde o marco zero: em cada dia aplica as
   operações daquela data, marca as posições vivas pelo fechamento do dia e soma
   o caixa (que é o patrimônio inicial menos as compras mais as vendas até ali).

   O fechamento histórico vem de `api/_historico.js`. Preço passado não muda, por
   isso fica em arquivo e não depende de nenhuma fonte estar no ar. Papel sem
   negócio no dia carrega o último fechamento conhecido, que é o padrão.

   Sem histórico carregado, devolve null e o gráfico simplesmente não aparece —
   não vale inventar uma curva. */
function seriePatrimonio(ops, plIni) {
  const H = S.historico;
  if (!H || !Object.keys(H).length || !plIni) return null;

  const hoje = hojeISO();
  const dias = Array.from(new Set(Object.values(H).flatMap((s) => Object.keys(s))))
    .filter((d) => d >= S.config.inicio && d <= hoje)
    .sort();
  if (!dias.length) return null;

  /* O arquivo de fechamentos só tem até o último pregão FECHADO. Sem acrescentar
     hoje, um trade feito hoje não apareceria na curva e a ponta não bateria com
     o patrimônio do topo. O ponto de hoje é marcado pelo preço corrente. */
  if (dias[dias.length - 1] < hoje) dias.push(hoje);

  const pos = {}, ultimo = {};
  const taxa = caixaRendimento();
  const fixo = S.config.caixa && S.config.caixa.valor;
  let i = 0;
  const out = [];

  for (const d of dias) {
    for (const t of Object.keys(H)) if (H[t][d] != null) ultimo[t] = H[t][d];

    while (i < ops.length && ops[i].data <= d) {
      const o = ops[i++];
      pos[o.ticker] = (pos[o.ticker] || 0) + (o.tipo === 'C' ? 1 : -1) * o.qtd;
    }
    // saldo fixado pelo extrato não tem histórico: nesse caso a curva usa o
    // saldo derivado, que é o único que sabe como o caixa era em cada data
    const caixa = caixaEm(ops, plIni, taxa, d);

    let acoes = 0, completo = true;
    for (const t of Object.keys(pos)) {
      if (!(pos[t] > 0)) continue;
      if (ultimo[t] == null) { completo = false; continue; }   // papel fora do histórico
      acoes += pos[t] * ultimo[t];
    }
    out.push({ data: d, valor: acoes + caixa, acoes, caixa, completo });
  }

  // o último ponto usa o preço de agora, pra bater exatamente com o número do topo
  const fim = out[out.length - 1];
  if (fim) {
    let acoes = 0;
    for (const t of Object.keys(pos)) {
      if (!(pos[t] > 0)) continue;
      const cot = cotacaoDe(t);
      const p = typeof cot.preco === 'number' ? cot.preco : ultimo[t];
      if (p != null) acoes += pos[t] * p;
    }
    fim.acoes = acoes;
    fim.valor = acoes + fim.caixa;
  }
  return out;
}

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

/* ========================= 4. RECADOS DO GESTOR ==========================
   Ficam num filete discreto: são avisos operacionais pro Arthur, e a cliente
   abre a página pra ver a carteira, não para ser recebida por dois alertas.
========================================================================== */
function renderNotas(c) {
  const itens = [];
  // só reclama se o banco foi configurado e não respondeu; rodar pelo arquivo
  // é o modo normal e não precisa de aviso nenhum
  if (S.config.fonte === 'arquivo' && S.config.aviso) itens.push({
    risco: true, txt: '<b>Banco fora do ar.</b> ' + esc(S.config.aviso) + ' Usando o último arquivo publicado.',
  });
  if (S.config.protegido === false) itens.push({
    risco: true,
    txt: '<b>Link sem senha.</b> Defina <code>CARTEIRA_SENHA</code> na Vercel antes de compartilhar.',
  });

  const el = $('#notas');
  el.hidden = !itens.length;
  el.innerHTML = itens.map((i) =>
    `<span class="notas__item${i.risco ? ' notas__item--risco' : ''}">${i.txt}</span>`).join('');
}

/* ============================ 5. TOPO (HERO) ============================= */
function renderHero(c) {
  const fatias = [
    { rot:'Ações', valor:c.valorAcoes, cor:'var(--accent)' },
    { rot:(S.config.caixa && S.config.caixa.ticker) || 'Caixa', valor:c.caixa, cor:'#3d5a6c' },
  ].filter((f) => f.valor > 0);
  const somaComp = fatias.reduce((s, f) => s + f.valor, 0) || 1;

  $('#hero').innerHTML = `
    <div class="hero__rot">Patrimônio</div>
    <div class="hero__val">${money0(c.pl)}</div>
    <div class="hero__delta">
      ${S.modo === 'completo' ? `
        <span class="chip ${chip(c.total)}">${pct(c.pctTotal)}</span>
        <span class="${cls(c.total)}">${moneySig(c.total)}</span>
        <span class="desde">desde ${dataLonga(S.config.inicio)}</span>`
      : `<span class="chip ${chip(c.abertoRes)}">${pct(c.pctAberto)}</span>
         <span class="${cls(c.abertoRes)}">${moneySig(c.abertoRes)}</span>
         <span class="desde">sobre o preço médio</span>`}
      ${c.temDia ? `<span class="desde">·</span>
        <span class="${cls(c.resultadoDia)}">${moneySig(c.resultadoDia)} hoje</span>` : ''}
    </div>

    <div class="comp">
      <div class="comp__barra">
        ${fatias.map((f) => `<span class="comp__seg" style="width:${(f.valor/somaComp*100).toFixed(2)}%;background:${f.cor}"
            title="${esc(f.rot)}: ${money0(f.valor)}"></span>`).join('')}
      </div>
      <div class="comp__leg">
        ${fatias.map((f) => `<span><i class="comp__ponto" style="background:${f.cor}"></i>
            ${esc(f.rot)} ${pctSemSinal(f.valor/somaComp)} <span class="desde">${money0(f.valor)}</span></span>`).join('')}
      </div>
    </div>`;

  // sem operação encerrada, o cartão de realizado só mostraria zero — sai
  const temEncerradas = c.encerradas.length > 0;
  $('#tiles').innerHTML = `
    <div class="tile">
      <div class="tile__rot">Resultado aberto</div>
      <div class="tile__val ${cls(c.abertoRes)}">${moneySig(c.abertoRes)}</div>
      <div class="tile__sub">${pct(c.pctAberto)} sobre ${money0(c.custoAberto)} investidos</div>
    </div>
    ${temEncerradas ? `
    <div class="tile">
      <div class="tile__rot">Resultado realizado</div>
      <div class="tile__val ${cls(c.realizado)}">${moneySig(c.realizado)}</div>
      <div class="tile__sub">${c.stats.ganhos} deram certo · ${c.stats.perdas} deram errado</div>
    </div>` : ''}`;
  $('#tiles').classList.toggle('tiles--um', !temEncerradas);
}

/* ======================= 6. LISTAS (posições / ops) ======================
   Um dado = um valor com o rótulo colado. Sem cabeçalho de tabela, funciona
   igual no computador e no celular.
========================================================================== */
/* `rot` fixo é rótulo de coluna: some no desktop (o cabeçalho já diz) e volta no
   celular, onde a linha fica sozinha e precisa se explicar. `rot` variável é
   dado — aparece sempre. */
const dado = (rot, val, mod = '', rotFixo = true) =>
  `<div class="dado ${mod}"><span class="dado__val">${val}</span>` +
  `<span class="dado__rot${rotFixo ? ' dado__rot--fixo' : ''}">${rot}</span></div>`;

const cabecalho = (tipo, cols) =>
  `<div class="linha linha--${tipo} linha--cab">
     <span class="dado__rot">${cols[0]}</span>
     <div class="linha__detalhes">
       ${cols.slice(1, 4).map((c) => `<div class="dado"><span class="dado__rot">${c}</span></div>`).join('')}
     </div>
     <div class="dado dado--res"><span class="dado__rot">${cols[4]}</span></div>
   </div>`;

function renderPosicoes(c) {
  const el = $('#listaPosicoes');
  if (!c.posicoes.length) { el.innerHTML = '<p class="vazio">Nenhuma posição aberta.</p>'; return; }

  // fundo proporcional à MAIOR posição — mostra o ranking sem gastar uma coluna
  const maiorPeso = Math.max(...c.posicoes.map((p) => p.peso), 0.0001);

  // A marquinha só serve pra apontar exceção. Se TODOS os preços vieram da mesma
  // origem, ela vira ruído — a nota do cabeçalho do cartão já conta a história.
  const todosManuais = c.manuais === c.posicoes.length;
  const marca = (p) =>
    p.origem === 'manual' && !todosManuais
      ? '<span class="marca" title="preço informado à mão em api/_clientes/<cliente>.js">m</span>'
      : p.origem === 'defasado'
      ? '<span class="marca" title="última cotação conhecida — a fonte não respondeu agora">•</span>' : '';

  el.innerHTML = cabecalho('pos', ['Ativo','ações','preço médio → atual','valor','resultado']) +
    c.posicoes.map((p) => {
    /* O peso é uma barrinha embaixo do valor, e não mais um degradê atrás da
       linha inteira: no celular a linha tem altura dupla e aquele fundo virava
       um retângulo torto, que lia como falha de renderização e não como dado. */
    const larg = (p.peso / maiorPeso * 100).toFixed(1);
    const barra = `<span class="peso"><i style="width:${larg}%"></i></span>`;
    return `
    <div class="linha linha--pos">
      <div class="linha__id">
        <span class="linha__tic">${esc(p.ticker)}</span>
        <span class="linha__nome">${esc(nomeDe(p.ticker))}</span>
      </div>
      <div class="linha__detalhes">
        ${dado('ações', qtd(p.qtd))}
        ${dado('médio → atual',
          `${preco(p.pm)}<span class="seta">→</span>${preco(p.preco)}${marca(p)}`)}
        ${dado(`${barra} peso ${pctSemSinal(p.peso)}`,
          p.valor == null ? '—' : money0(p.valor), '', false)}
      </div>
      ${dado(`<span class="chip ${chip(p.pctResultado)}">${pct(p.pctResultado)}</span>`,
        `<span class="${cls(p.resultado)}">${p.resultado == null ? '—' : moneySig(p.resultado)}</span>`,
        'dado--res dado--forte', false)}
    </div>`;
  }).join('') + `
    <div class="total">
      <span class="total__rot">Total em ações</span>
      <div class="linha__detalhes">
        ${dado('papéis', c.posicoes.length, '', false)}
        ${dado('custo', money0(c.custoAberto), '', false)}
        ${dado(`peso ${pctSemSinal(c.pl > 0 ? c.valorAcoes / c.pl : 0)}`, money0(c.valorAcoes), '', false)}
      </div>
      ${dado(`<span class="chip ${chip(c.abertoRes)}">${pct(c.pctAberto)}</span>`,
        `<span class="${cls(c.abertoRes)}">${moneySig(c.abertoRes)}</span>`, 'dado--res dado--forte', false)}
    </div>`;

  const notas = [];
  if (c.manuais)    notas.push(`${c.manuais} com preço informado à mão (${dataLonga(S.config.precosManuaisEm)})`);
  if (c.defasados)  notas.push(`${c.defasados} com a última cotação conhecida`);
  if (c.semCotacao) notas.push(`${c.semCotacao} sem cotação — avaliado pelo custo`);
  $('#notaPosicoes').textContent = notas.join(' · ');
}

function renderEncerradas(c) {
  const el = $('#listaEncerradas');
  if (!c.encerradas.length) { el.innerHTML = '<p class="vazio">Nenhuma operação encerrada ainda.</p>'; return; }

  el.innerHTML = cabecalho('enc', ['Ativo','ações','entrada → saída','período','resultado']) +
    [...c.encerradas].reverse().map((e) => {
    const cor = e.resultado >= 0 ? 'var(--good-mark)' : 'var(--bad-mark)';
    return `
    <div class="linha linha--enc">
      <div class="linha__id">
        <span class="linha__tic">
          <i class="comp__ponto" style="background:${cor};display:inline-block;margin-right:7px"></i>${esc(e.ticker)}
        </span>
        <span class="linha__nome">${esc(nomeDe(e.ticker))} · ${e.resultado >= 0 ? 'deu certo' : 'deu errado'}</span>
      </div>
      <div class="linha__detalhes">
        ${dado('ações', qtd(e.qtd))}
        ${dado('entrada → saída', `${preco(e.pm)}<span class="seta">→</span>${preco(e.saidaPreco)}`)}
        ${dado(`${e.dias == null ? '—' : e.dias + ' dias'}`,
          `${e.entrada ? dataCurta(e.entrada) : '—'}<span class="seta">→</span>${dataCurta(e.saida)}`, '', false)}
      </div>
      ${dado(`<span class="chip ${chip(e.resultado)}">${pct(e.pctResultado)}</span>`,
        `<span class="${cls(e.resultado)}">${moneySig(e.resultado)}</span>`, 'dado--res dado--forte', false)}
    </div>`;
  }).join('') + `
    <div class="total">
      <span class="total__rot">Lucro realizado</span>
      <div class="linha__detalhes">
        ${dado('operações', c.stats.total, '', false)}
        ${dado('ganhos', `<span class="bom">${moneySig(c.stats.somaGanhos)}</span>`, '', false)}
        ${dado('perdas', `<span class="ruim">${moneySig(c.stats.somaPerdas)}</span>`, '', false)}
      </div>
      ${dado('resultado líquido',
        `<span class="${cls(c.realizado)}">${moneySig(c.realizado)}</span>`, 'dado--res dado--forte', false)}
    </div>`;

  $('#notaEncerradas').textContent =
    `${c.stats.ganhos} acerto${c.stats.ganhos === 1 ? '' : 's'} · ${c.stats.perdas} erro${c.stats.perdas === 1 ? '' : 's'}`;
}

function renderExtrato(c) {
  const tickers = ['TODOS', ...Array.from(new Set(c.extrato.map((o) => o.ticker))).sort()];
  $('#filtros').innerHTML = tickers.map((t) =>
    `<button class="filtro ${S.filtro === t ? 'is-active' : ''}" data-f="${esc(t)}">${esc(t)}</button>`).join('');

  const lista = [...c.extrato].reverse().filter((o) => S.filtro === 'TODOS' || o.ticker === S.filtro);
  const cols = ['Data','Operação','Ativo','Qtd','Preço','Financeiro','Preço médio depois'];

  $('#tblExtrato').innerHTML = `
    <thead><tr>${cols.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${lista.map((o) => `
      <tr>
        <td>${dataLonga(o.data)}</td>
        <td><span class="tag tag--${o.tipo.toLowerCase()}">${o.tipo === 'C' ? 'COMPRA' : 'VENDA'}</span></td>
        <td><b>${esc(o.ticker)}</b></td>
        <td>${qtd(o.qtd)}</td>
        <td>${preco(o.preco)}</td>
        <td>${money0(o.qtd * o.preco)}</td>
        <td>${preco(o.pm)}</td>
      </tr>`).join('') ||
      `<tr><td class="vazio" colspan="${cols.length}">Nada por aqui.</td></tr>`}</tbody>`;
}

/* ============================== 7. PLACAR ================================ */
function renderPlacar(c) {
  const s = c.stats;
  if (!s.total) { $('#placar').innerHTML = '<p class="vazio">Nenhuma operação encerrada ainda.</p>'; return; }

  const itens = [
    { rot:'Taxa de acerto', val:pctSemSinal(s.taxaAcerto), sub:`${s.ganhos} de ${s.total} operações` },
    { rot:'Resultado líquido', val:moneySig(c.realizado), sub:'tudo que já foi encerrado', cor:cls(c.realizado) },
    { rot:'Ganho médio', val:moneySig(s.ganhoMedio), sub:`somam ${moneySig(s.somaGanhos)}`, cor:'bom' },
    { rot:'Perda média', val:moneySig(s.perdaMedia), sub:`somam ${moneySig(s.somaPerdas)}`, cor:'ruim' },
    { rot:'Payoff', val:s.payoff ? fPreco.format(s.payoff) + 'x' : '—',
      sub:'ganho médio ÷ perda média', cor:s.payoff >= 1 ? 'bom' : 'ruim' },
    { rot:'Melhor operação', val:esc(s.melhor.ticker),
      sub:`${moneySig(s.melhor.resultado)} · ${pct(s.melhor.pctResultado)}`, cor:'bom' },
    { rot:'Pior operação', val:esc(s.pior.ticker),
      sub:`${moneySig(s.pior.resultado)} · ${pct(s.pior.pctResultado)}`, cor:'ruim' },
    { rot:'Tempo médio', val:Math.round(s.diasMedio) + ' dias', sub:'da compra até a venda' },
  ];

  $('#placar').innerHTML = itens.map((i) => `
    <div class="placar__item">
      <div class="placar__rot">${i.rot}</div>
      <div class="placar__val ${i.cor || ''}">${i.val}</div>
      <div class="placar__sub">${i.sub}</div>
    </div>`).join('');
}

/* ============================== 8. GRÁFICOS ==============================
   SVG na mão, desenhado no tamanho real do container (sem escalar), pra que o
   texto continue legível no celular. Redesenha no resize.

   Specs fixas: barra fina com só a ponta arredondada e base reta no zero;
   linha de 2px; ponto ≥8px com anel da cor da superfície; grade em fio de
   cabelo sólido; rótulo direto na ponta, nunca em cima de tudo.
========================================================================== */
const SUP = '#0a0a0c';                       // superfície do cartão
const VERDE = '#17a172', VERMELHO = '#ef5350';

/* Paleta de identidade da rosca de alocação. Verde e vermelho ficam de fora de
   propósito: nesta tela eles significam ganho e perda, e um papel pintado de
   verde leria como "está no lucro". Ordem validada para o fundo escuro —
   pior par vizinho ΔE 26 (alvo ≥ 8). O caixa não entra aqui: usa cinza neutro,
   porque não é uma "escolha de investimento" como as outras fatias. */
const CORES_ATIVO = ['#3987e5', '#d95926', '#9085e9', '#c98500', '#d55181', '#4bb8e8'];
const COR_CAIXA = '#5a5a66';
const larguraDe = (el) => Math.max(280, el.clientWidth || 600);
const svg = (w, h, corpo) =>
  `<svg class="svg-chart" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">${corpo}</svg>`;

/** Barra com a ponta arredondada e a base reta, crescendo do zero. */
function barraPath(x0, larg, y, alt, r, paraDireita) {
  if (larg < r + 0.5) {                       // curta demais pra arredondar
    const x = paraDireita ? x0 : x0 - larg;
    return `M${x} ${y}h${Math.max(1.5, larg)}v${alt}h${-Math.max(1.5, larg)}Z`;
  }
  const s = paraDireita ? 1 : -1, varre = paraDireita ? 1 : 0;
  const xf = x0 + s * larg;
  return `M${x0} ${y}` +
    `H${xf - s * r}A${r} ${r} 0 0 ${varre} ${xf} ${y + r}` +
    `V${y + alt - r}A${r} ${r} 0 0 ${varre} ${xf - s * r} ${y + alt}` +
    `H${x0}Z`;
}

/** Escala em números redondos que SEMPRE envolve os dados — arredonda para fora,
    senão o último ponto encosta na borda e fica cortado pelo cartão. */
function marcasBonitas(min, max, alvo = 4) {
  const span = (max - min) || 1;
  const mag = Math.pow(10, Math.floor(Math.log10(span / alvo)));
  const n = span / alvo / mag;
  const passo = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  const ini = Math.floor(min / passo) * passo;
  const fim = Math.ceil(max / passo) * passo;
  const out = [];
  for (let v = ini; v <= fim + 1e-6; v += passo) out.push(Math.round(v));
  return out;
}

/** Barras divergentes a partir do zero. items: [{rot, sub, valor, valorTxt, dica}] */
function barrasDivergentes(el, items) {
  if (!items.length) { el.innerHTML = '<p class="vazio">Sem dados.</p>'; return; }

  const W = larguraDe(el);
  const rotW = Math.min(112, Math.max(70, W * 0.26));
  const valW = Math.min(146, Math.max(88, W * 0.30));
  const linha = 30, ALT = 14, R = 4, pad = 10;
  const H = items.length * linha + pad * 2;
  const plotX = rotW, plotW = Math.max(40, W - rotW - valW - 12);

  const max = Math.max(0, ...items.map((i) => i.valor));
  const min = Math.min(0, ...items.map((i) => i.valor));
  const span = (max - min) || 1;
  const zero = plotX + ((0 - min) / span) * plotW;

  const barras = items.map((it, i) => {
    const y = pad + i * linha + (linha - ALT) / 2;
    const cy = pad + i * linha + linha / 2;
    const larg = Math.abs(it.valor / span) * plotW;
    const cor = it.valor >= 0 ? VERDE : VERMELHO;
    // em tela estreita o rótulo secundário encostaria no ticker: melhor sumir
    const cabeSub = it.sub && rotW >= 96;
    return `
      <text x="0" y="${cy + 4}" fill="#f4f4f5" font-size="12.5" font-weight="700">${esc(it.rot)}</text>
      ${cabeSub ? `<text x="${rotW - 12}" y="${cy + 4}" fill="#6c6c75" font-size="10.5" text-anchor="end">${esc(it.sub)}</text>` : ''}
      <path d="${barraPath(zero, larg, y, ALT, R, it.valor >= 0)}" fill="${cor}">
        <title>${esc(it.dica || it.rot + ': ' + it.valorTxt)}</title>
      </path>
      <text x="${W}" y="${cy + 4}" fill="#f4f4f5" font-size="11.5" font-weight="700"
            text-anchor="end">${esc(it.valorTxt)}</text>`;
  }).join('');

  // eixo do zero por cima das barras, na cor da superfície: é o vão que separa
  el.innerHTML = svg(W, H,
    `${barras}<line x1="${zero}" y1="${pad - 3}" x2="${zero}" y2="${H - pad + 3}"
        stroke="${SUP}" stroke-width="2"/>
     <line x1="${zero}" y1="${pad - 3}" x2="${zero}" y2="${H - pad + 3}"
        stroke="#3a3a44" stroke-width="1"/>`);
}

/** Patrimônio pregão a pregão, com a linha do marco zero como referência.
    Acima dela ela está ganhando; abaixo, perdendo. É a âncora que justifica o
    eixo não começar no zero — numa carteira, começar em zero achata a curva e
    esconde exatamente o que se quer ver. */
function curvaPatrimonio(el, serie, plIni) {
  if (!serie || serie.length < 2) {
    // cliente que começou hoje ainda não tem dois pregões para ligar em linha
    el.innerHTML = `<p class="vazio">A curva começa a ser desenhada a partir do
      primeiro pregão fechado depois de ${dataLonga(S.config.inicio)}.</p>`;
    return;
  }

  const W = larguraDe(el), H = 260;
  const padL = 74, padR = 104, padT = 20, padB = 32;
  const plotW = Math.max(60, W - padL - padR), plotH = H - padT - padB;

  const vals = serie.map((p) => p.valor).concat(plIni);
  const folga = (Math.max(...vals) - Math.min(...vals) || 1000) * 0.12;
  const marcas = marcasBonitas(Math.min(...vals) - folga, Math.max(...vals) + folga, 4);
  const vMin = marcas[0], vMax = marcas[marcas.length - 1];

  const t0 = dia(serie[0].data).getTime();
  const t1 = Math.max(dia(serie[serie.length - 1].data).getTime(), t0 + 864e5);
  const X = (d) => padL + ((dia(d).getTime() - t0) / (t1 - t0)) * plotW;
  const Y = (v) => padT + (1 - (v - vMin) / ((vMax - vMin) || 1)) * plotH;

  const fim = serie[serie.length - 1];
  const cor = fim.valor >= plIni ? VERDE : VERMELHO;

  const linha = serie.map((p, i) => `${i ? 'L' : 'M'}${X(p.data).toFixed(1)} ${Y(p.valor).toFixed(1)}`).join('');
  const area = `${linha}L${X(fim.data)} ${Y(plIni)}L${X(serie[0].data)} ${Y(plIni)}Z`;

  const grade = marcas.map((v) => `
    <line x1="${padL}" y1="${Y(v)}" x2="${W - padR}" y2="${Y(v)}" stroke="#1b1b21" stroke-width="1"/>
    <text x="${padL - 10}" y="${Y(v) + 4}" text-anchor="end" fill="#6c6c75"
          font-size="10.5">${compacto(v)}</text>`).join('');

  /* Rótulo da referência: encostado na ponta direita da linha (à esquerda bateria
     no rótulo do eixo) e com um retângulo da cor da superfície atrás, senão ele
     cai por cima da curva justamente onde ela cruza a referência. */
  // no estreito só "início": o texto completo ocuparia 70% da área do gráfico,
  // e o valor já está no eixo à esquerda
  const txtRef = W < 460 ? 'início' : `patrimônio inicial · ${compacto(plIni)}`;
  const larguraRef = txtRef.length * 5.9 + 12;
  const linhaRef = `<line x1="${padL}" y1="${Y(plIni)}" x2="${W - padR}" y2="${Y(plIni)}"
                          stroke="#5a5a66" stroke-width="1"/>`;
  /* O rótulo é desenhado por ÚLTIMO, com um retângulo da superfície atrás. Antes
     ele saía antes da curva e a linha passava por cima justamente no ponto em que
     ela cruza a referência — que é onde o rótulo fica. */
  const rotuloRef = `
    <rect x="${W - padR - larguraRef}" y="${Y(plIni) - 19}" width="${larguraRef}" height="16"
          rx="3" fill="${SUP}"/>
    <text x="${W - padR - 6}" y="${Y(plIni) - 7}" text-anchor="end" fill="#8a8a95"
          font-size="10.5" font-weight="700">${txtRef}</text>`;

  // um ponto por pregão vira ruído; marca só os dias em que houve operação
  const diasOps = new Set(S.operacoes.map((o) => o.data));
  // sem <title> aqui: o tooltip nativo do SVG competiria com a caixinha de
  // leitura, aparecendo com atraso e sem funcionar no toque
  const marcadores = serie.filter((p) => diasOps.has(p.data)).map((p) =>
    `<circle cx="${X(p.data)}" cy="${Y(p.valor)}" r="4" fill="${cor}"
             stroke="${SUP}" stroke-width="2"/>`).join('');

  const rotuloFim = `
    <line x1="${X(fim.data)}" y1="${Y(fim.valor)}" x2="${X(fim.data) + 8}" y2="${Y(fim.valor)}"
          stroke="#3a3a44" stroke-width="1"/>
    <text x="${X(fim.data) + 12}" y="${Y(fim.valor) - 3}" fill="#f4f4f5" font-size="13"
          font-weight="800">${compacto(fim.valor)}</text>
    <text x="${X(fim.data) + 12}" y="${Y(fim.valor) + 12}" fill="${cor}" font-size="11"
          font-weight="700">${pct(fim.valor / plIni - 1)}</text>`;

  const datas = [serie[0], fim].map((p, i) =>
    `<text x="${i === 0 ? padL : X(fim.data)}" y="${H - 9}" fill="#6c6c75" font-size="10.5"
           text-anchor="${i === 0 ? 'start' : 'end'}">${dataLonga(p.data)}</text>`).join('');

  /* Cursor de leitura: linha vertical + bolinha destacada, movidos pelo ponteiro.
     Fica escondido até alguém encostar no gráfico. */
  const cursor = `
    <g class="cursor" opacity="0">
      <line y1="${padT}" y2="${padT + plotH}" stroke="#6c6c75" stroke-width="1"/>
      <circle r="6.5" fill="${cor}" stroke="${SUP}" stroke-width="2.5"/>
    </g>
    <rect class="captura" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"
          fill="transparent" style="cursor:crosshair"/>`;

  el.innerHTML = svg(W, H, `
    <defs><linearGradient id="gradPat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cor}" stop-opacity=".14"/>
      <stop offset="100%" stop-color="${cor}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grade}
    <path d="${area}" fill="url(#gradPat)"/>
    ${linhaRef}
    <path d="${linha}" fill="none" stroke="${cor}" stroke-width="2"
          stroke-linejoin="round" stroke-linecap="round"/>
    ${marcadores}${cursor}${rotuloRef}${rotuloFim}${datas}`) +
    '<div class="dica" hidden></div>';

  ligarLeitura(el, serie, { X, Y, plIni });
}

/* ------------------------------------------------------ leitura do gráfico --
   Arrastar o dedo (ou o mouse) pelo gráfico mostra o dia e o patrimônio daquele
   pregão. O <title> nativo do SVG não serve: exige parar o mouse em cima e no
   celular não responde a toque nenhum. */
function ligarLeitura(el, serie, geo) {
  const svgEl = el.querySelector('svg');
  const cursor = el.querySelector('.cursor');
  const captura = el.querySelector('.captura');
  const dica = el.querySelector('.dica');
  const linhaV = cursor.querySelector('line');
  const bola = cursor.querySelector('circle');

  const mostrar = (ev) => {
    const cx = svgEl.getBoundingClientRect();
    const escala = cx.width / svgEl.viewBox.baseVal.width || 1;
    const x = (ev.clientX - cx.left) / escala;

    // ponto mais próximo no eixo do tempo
    let melhor = serie[0], dist = Infinity;
    for (const p of serie) {
      const d = Math.abs(geo.X(p.data) - x);
      if (d < dist) { dist = d; melhor = p; }
    }
    const px = geo.X(melhor.data), py = geo.Y(melhor.valor);

    linhaV.setAttribute('x1', px); linhaV.setAttribute('x2', px);
    bola.setAttribute('cx', px);   bola.setAttribute('cy', py);
    cursor.setAttribute('opacity', '1');

    const varia = melhor.valor / geo.plIni - 1;
    dica.innerHTML =
      `<span class="dica__data">${dataLonga(melhor.data)}</span>` +
      `<span class="dica__val">${money0(melhor.valor)}</span>` +
      `<span class="dica__pct ${cls(varia)}">${pct(varia)} desde o início</span>` +
      `<span class="dica__det">ações ${money0(melhor.acoes)} · caixa ${money0(melhor.caixa)}</span>`;
    dica.hidden = false;

    // mantém a dica dentro do cartão em vez de deixá-la sair pela borda
    const larg = dica.offsetWidth, alt = dica.offsetHeight;
    let left = px * escala - larg / 2;
    left = Math.max(4, Math.min(left, cx.width - larg - 4));
    dica.style.left = left + 'px';
    // ponto na metade de cima → caixinha embaixo, e vice-versa: assim ela nunca
    // tapa o trecho da curva que a pessoa está tentando ler
    const emCima = py * escala < cx.height / 2;
    dica.style.top = (emCima ? py * escala + 16 : Math.max(2, py * escala - alt - 16)) + 'px';
  };

  const esconder = () => { cursor.setAttribute('opacity', '0'); dica.hidden = true; };

  captura.addEventListener('pointermove', mostrar);
  captura.addEventListener('pointerdown', (ev) => { captura.setPointerCapture(ev.pointerId); mostrar(ev); });
  captura.addEventListener('pointerup', esconder);
  captura.addEventListener('pointerleave', esconder);
  captura.addEventListener('pointercancel', esconder);
}

/** Curva de lucro realizado acumulado (degraus por data de saída). */
function curvaArea(el, pontos) {
  if (!pontos.length) { el.innerHTML = '<p class="vazio">Sem operações encerradas ainda.</p>'; return; }

  const W = larguraDe(el), H = 230;
  const padL = 68, padR = 96, padT = 18, padB = 30;
  const plotW = Math.max(60, W - padL - padR), plotH = H - padT - padB;

  const serie = [{ data:S.config.inicio, valor:0 }, ...pontos];
  const t0 = dia(serie[0].data).getTime();
  const t1 = Math.max(dia(serie[serie.length - 1].data).getTime(), t0 + 864e5);
  const vals = serie.map((p) => p.valor);
  const bruto = { min:Math.min(0, ...vals), max:Math.max(0, ...vals) };
  const folga = ((bruto.max - bruto.min) || 1000) * 0.06;
  const marcas = marcasBonitas(bruto.min - folga, bruto.max + folga, 4);
  const vMin = marcas[0], vMax = marcas[marcas.length - 1];

  const X = (d) => padL + ((dia(d).getTime() - t0) / (t1 - t0)) * plotW;
  const Y = (v) => padT + (1 - (v - vMin) / ((vMax - vMin) || 1)) * plotH;

  // degraus: o resultado só muda no dia em que a venda acontece
  let d = `M${X(serie[0].data)} ${Y(serie[0].valor)}`;
  for (let i = 1; i < serie.length; i++) {
    d += ` L${X(serie[i].data)} ${Y(serie[i-1].valor)} L${X(serie[i].data)} ${Y(serie[i].valor)}`;
  }
  const fim = serie[serie.length - 1];
  const xFim = padL + plotW;
  d += ` L${xFim} ${Y(fim.valor)}`;

  const cor = fim.valor >= 0 ? VERDE : VERMELHO;
  const area = `${d} L${xFim} ${Y(0)} L${X(serie[0].data)} ${Y(0)} Z`;

  const grade = marcas.map((v) => `
    <line x1="${padL}" y1="${Y(v)}" x2="${W - padR}" y2="${Y(v)}"
          stroke="${v === 0 ? '#3a3a44' : '#1b1b21'}" stroke-width="1"/>
    <text x="${padL - 10}" y="${Y(v) + 4}" text-anchor="end" fill="#6c6c75"
          font-size="10.5">${compacto(v)}</text>`).join('');

  // marcador só nos pontos de virada, com anel da superfície pra não sumir na linha
  const marcadores = pontos.map((p) => `
    <circle cx="${X(p.data)}" cy="${Y(p.valor)}" r="4.5" fill="${cor}"
            stroke="${SUP}" stroke-width="2">
      <title>${dataLonga(p.data)} · acumulado ${moneySig(p.valor)}</title>
    </circle>`).join('');

  // rótulo direto só na ponta — o resto o eixo e a dica carregam
  const rotuloFim = `
    <line x1="${xFim}" y1="${Y(fim.valor)}" x2="${xFim + 8}" y2="${Y(fim.valor)}"
          stroke="#3a3a44" stroke-width="1"/>
    <text x="${xFim + 12}" y="${Y(fim.valor) - 2}" fill="#f4f4f5" font-size="12.5"
          font-weight="800">${moneySig(fim.valor)}</text>
    <text x="${xFim + 12}" y="${Y(fim.valor) + 12}" fill="#6c6c75" font-size="10.5">acumulado</text>`;

  const datas = [serie[0].data, fim.data].map((dd, i) =>
    `<text x="${i === 0 ? padL : xFim}" y="${H - 8}" fill="#6c6c75" font-size="10.5"
           text-anchor="${i === 0 ? 'start' : 'end'}">${dataLonga(dd)}</text>`).join('');

  el.innerHTML = svg(W, H, `
    <defs><linearGradient id="gradCurva" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cor}" stop-opacity=".16"/>
      <stop offset="100%" stop-color="${cor}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grade}
    <path d="${area}" fill="url(#gradCurva)"/>
    <path d="${d}" fill="none" stroke="${cor}" stroke-width="2"
          stroke-linejoin="round" stroke-linecap="round"/>
    ${marcadores}${rotuloFim}${datas}`);
}

/** Rosca de alocação. fatias: [{rot, nome, valor, cor}] — já na ordem de desenho.
    O vão entre fatias é feito com traço da cor da superfície, não com borda. */
function rosca(el, fatias) {
  const total = fatias.reduce((s, f) => s + f.valor, 0);
  if (!(total > 0)) { el.innerHTML = '<p class="vazio">Sem dados.</p>'; return; }

  const D = 208, cx = D / 2, cy = D / 2, R = 92, r = 58;
  let ang = -Math.PI / 2;

  const arcos = fatias.map((f) => {
    const frac = f.valor / total;
    const fim = ang + frac * Math.PI * 2;
    const p = (raio, a) => [cx + raio * Math.cos(a), cy + raio * Math.sin(a)];
    const [x1, y1] = p(R, ang), [x2, y2] = p(R, fim);
    const [x3, y3] = p(r, fim), [x4, y4] = p(r, ang);
    const grande = frac > 0.5 ? 1 : 0;
    const dica = `<title>${esc(f.rot)}: ${money0(f.valor)} (${pctSemSinal(frac)})</title>`;
    ang = fim;

    // uma fatia sozinha ocupando o círculo inteiro degenera o arco: vira anel
    return frac > 0.999
      ? `<circle cx="${cx}" cy="${cy}" r="${(R+r)/2}" fill="none" stroke="${f.cor}"
                 stroke-width="${R-r}">${dica}</circle>`
      : `<path d="M${x1} ${y1}A${R} ${R} 0 ${grande} 1 ${x2} ${y2}L${x3} ${y3}
                  A${r} ${r} 0 ${grande} 0 ${x4} ${y4}Z"
               fill="${f.cor}" stroke="${SUP}" stroke-width="2">${dica}</path>`;
  }).join('');

  const centro = `
    <text x="${cx}" y="${cy - 6}" text-anchor="middle" fill="#6c6c75" font-size="10"
          font-weight="800" letter-spacing="1.2">PATRIMÔNIO</text>
    <text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="#f4f4f5" font-size="17"
          font-weight="800">${compacto(total)}</text>`;

  const legenda = fatias.map((f) => `
    <div class="leg__item">
      <span class="leg__cor" style="background:${f.cor}"></span>
      <span class="leg__id">
        <span class="leg__tic">${esc(f.rot)}</span>
        ${f.nome ? `<span class="leg__nome">${esc(f.nome)}</span>` : ''}
      </span>
      <span class="leg__pct num">${pctSemSinal(f.valor / total)}</span>
      <span class="leg__val num">${money0(f.valor)}</span>
    </div>`).join('');

  el.innerHTML = svg(D, D, arcos + centro) + `<div class="leg">${legenda}</div>`;
}

function renderRosca(c) {
  // ações primeiro, da maior para a menor, e o caixa por último: assim as ações
  // formam um arco contínuo e dá pra ler "quanto está investido" de relance
  const fatias = c.posicoes.map((p, i) => ({
    rot: p.ticker,
    nome: nomeDe(p.ticker),
    valor: p.valor != null ? p.valor : p.custo,
    cor: CORES_ATIVO[i % CORES_ATIVO.length],
  }));
  if (c.caixa > 0) fatias.push({
    rot: (S.config.caixa && S.config.caixa.ticker) || 'Caixa',
    nome: 'caixa e renda fixa',
    valor: c.caixa,
    cor: COR_CAIXA,
  });
  rosca($('#rosca'), fatias);
}

function renderGraficos(c) {
  renderRosca(c);
  curvaPatrimonio($('#curva'), c.patrimonio, c.plIni);

  barrasDivergentes($('#barrasEncerradas'), [...c.encerradas]
    .sort((a, b) => b.resultado - a.resultado)
    .map((e) => ({
      rot:e.ticker, sub:dataCurta(e.saida), valor:e.resultado,
      valorTxt:`${moneySig(e.resultado)}  ${pct(e.pctResultado)}`,
      dica:`${e.ticker} · ${qtd(e.qtd)} ações · ${moneySig(e.resultado)} (${pct(e.pctResultado)}) em ${e.dias} dias`,
    })));

  barrasDivergentes($('#barrasAbertas'), c.posicoes
    .filter((p) => p.resultado != null)
    .sort((a, b) => b.resultado - a.resultado)
    .map((p) => ({
      rot:p.ticker, sub:pct(p.pctResultado), valor:p.resultado,
      valorTxt:moneySig(p.resultado),
      dica:`${p.ticker} · ${qtd(p.qtd)} ações · PM ${preco(p.pm)} · atual ${preco(p.preco)}`,
    })));
}

/* =========================== 9. RESUMO WHATSAPP ========================== */
function textoResumo(c) {
  const L = [];
  const nl = () => L.push('');
  L.push(`*CARTEIRA ${String(S.config.cliente).toUpperCase()}* — ${new Date().toLocaleDateString('pt-BR')}`);
  nl();
  L.push(`*Patrimônio:* ${money0(c.pl)}`);
  L.push(`*Desde ${dataLonga(S.config.inicio)}:* ${pct(c.pctTotal)} (${moneySig(c.total)})`);
  L.push(`*Caixa:* ${money0(c.caixa)} (${pctSemSinal(c.pl > 0 ? c.caixa / c.pl : 0)} do total)`);
  nl();

  if (c.posicoes.length) {
    L.push('*POSIÇÕES ABERTAS*');
    c.posicoes.forEach((p) => L.push(
      `• ${p.ticker} — ${qtd(p.qtd)} @ PM ${preco(p.pm)} | atual ${preco(p.preco)} | ` +
      `${p.resultado == null ? 's/ cotação' : `${moneySig(p.resultado)} (${pct(p.pctResultado)})`}`));
    L.push(`_Resultado aberto: ${moneySig(c.abertoRes)} (${pct(c.pctAberto)})_`);
    nl();
  }

  if (c.encerradas.length) {
    L.push('*OPERAÇÕES ENCERRADAS*');
    c.encerradas.forEach((e) => L.push(
      `• ${e.ticker} (${qtd(e.qtd)} ações): ${moneySig(e.resultado)} (${pct(e.pctResultado)})`));
    L.push(`_Lucro realizado: ${moneySig(c.realizado)} — ${c.stats.ganhos} acertos e ${c.stats.perdas} erros_`);
  }

  nl();
  L.push('_LFTS11 fica de fora do cálculo de lucro/prejuízo — funciona como caixa._');
  return L.join('\n');
}

async function copiarResumo(c) {
  const txt = textoResumo(c);
  try {
    await navigator.clipboard.writeText(txt);
    toast('Resumo copiado — é só colar no WhatsApp.');
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    toast('Resumo copiado.');
  }
}

/* Define a senha que o cliente vai usar para entrar. Fica só o hash no
   servidor — nem o assessor consegue ler depois, só trocar. */
let toastTimer;
function toast(msg) {
  const t = $('#clienteToast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* Mostra só o que existe. Carteira sem histórico de trades não tem operação
   encerrada, taxa de acerto nem curva de patrimônio — então essas partes somem
   inteiras, em vez de ficarem na tela vazias. */
function aplicarModo(c) {
  const temHistorico = S.modo === 'completo' && c.encerradas.length > 0;
  const temCurva = Boolean(c.patrimonio && c.patrimonio.length > 1);
  const temDesempenho = temHistorico || temCurva;

  $$('.tab').forEach((t) => {
    if (t.dataset.tab === 'ops') t.hidden = !temHistorico;
    if (t.dataset.tab === 'perf') t.hidden = !temDesempenho;
  });
  // se a aba aberta sumiu, volta para a carteira
  const ativa = $('.tab.is-active');
  if (!ativa || ativa.hidden) {
    $$('.tab').forEach((x) => x.classList.toggle('is-active', x.dataset.tab === 'carteira'));
    $$('.pane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === 'carteira'));
  }

  const mostrar = (sel, sim) => { const e = $(sel); if (e) e.closest('.card').hidden = !sim; };
  mostrar('#placar', temHistorico);
  mostrar('#curva', temCurva);
  mostrar('#barrasEncerradas', temHistorico);
  const g2 = $('#barrasAbertas');
  if (g2) g2.closest('.grid-2').classList.toggle('grid-2--um', !temHistorico);
}

/* ============================== 10. DESENHO ============================== */
function render() {
  if(disposed) return;
  const c = (S.calc = calcular());
  renderTroca();
  renderNotas(c);
  renderHero(c);
  renderPosicoes(c);
  renderEncerradas(c);
  renderExtrato(c);
  renderPlacar(c);
  renderGraficos(c);

  const daCasa = S.papel === 'admin' || S.papel === 'assessor';
  $('#voltar').hidden = !daCasa;
  $('#btnSenhaCliente').hidden = true; // Acesso e contas são gerenciados no Prisma.
  aplicarModo(c);
  $('#appTitulo').textContent = `CARTEIRA ${String(S.config.cliente).toUpperCase()}`;
  
  $('#rodapeTxt').textContent =
    `${S.config.casa} · gestão ${S.config.gestor} · ${S.config.corretora} · ` +
    `estratégia iniciada em ${dataLonga(S.config.inicio)} · ${S.operacoes.length} operações registradas`;

  const fechamentos = c.posicoes.map((p) => p.fechamentoDe).filter(Boolean);
  $('#rodapeDisc').textContent =
    (fechamentos.length
      ? `Posições marcadas pelo preço de fechamento de ${dataLonga(fechamentos.sort().pop())}. `
      : '') + 'Documento informativo, não é recomendação de investimento.';
}

/* ============================== 11. DADOS ================================ */
/* Carteira salva na ferramenta: só temos a FOTO das posições (quantidade e
   preço médio), sem histórico de trades nem saldo em caixa. O painel então
   mostra o que dá para afirmar — posições, alocação e resultado aberto — e
   esconde o resto em vez de inventar. */
async function buscarCarteiraSalva(id) {
  const DB = client.DB;
  if (!DB || !DB.enabled) throw new Error('Nuvem não configurada.');
  const p = await DB.getPortfolio(id);
  if (!p) throw new Error('Carteira não encontrada.');

  const d = p.data || {};
  /* Mesma leitura que a ferramenta usa: o ponto só é separador de milhar quando
     existe vírgula. Sem isso, "31.08" virava 3108 e o preço médio saía 100x
     maior — foi exatamente o que aconteceu na primeira tentativa. */
  const num = (v) => {
    if (typeof v === 'number') return v;
    if (v == null) return 0;
    let t = String(v).trim().replace(/\s|R\$/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) ? n : 0;
  };
  const posicoes = (d.prev || [])
    .map((r) => ({ ticker: String(r.ticker || '').toUpperCase(), qtd: num(r.qty), pm: num(r.precoMedio) }))
    .filter((r) => /^[A-Z]{4}[0-9]{1,2}$/.test(r.ticker) && r.qtd > 0 && r.pm > 0);

  const nomes = {};
  (d.prev || []).forEach((r) => {
    const t = String(r.ticker || '').toUpperCase();
    if (t && r.name) nomes[t] = r.name;
  });

  S.modo = 'posicoes';
  S.papel = S.papel || 'assessor';
  S.clientes = null;
  S.operacoes = [];
  S.posicaoInicial = posicoes;
  S.nomes = nomes;
  S.precosManuais = {};
  S.historico = {};
  S.config = {
    slug: '', cliente: (p.name || d.client?.name || 'Carteira'),
    gestor: p.analyst || d.client?.analyst || '',
    casa: 'GTF Capital · Prisma',
    corretora: '',
    inicio: p.ref_date || d.client?.refDate || hojeISO(),
    // sem extrato não há patrimônio de partida: o total é o que está investido
    patrimonioInicial: posicoes.reduce((s, r) => s + r.qtd * r.pm, 0),
    caixa: { valor: 0, em: null, rendimentoAnual: 0, ticker: 'Caixa' },
    protegido: true, precosManuaisEm: null, precosManuaisMandam: false,
    fonte: 'carteira salva', aviso: null,
  };
}

async function buscarCarteira() {
  if (S.carteiraId) return buscarCarteiraSalva(S.carteiraId);
  const p = new URLSearchParams();
  if (S.slug) p.set('c', S.slug);
  if (S.senha) p.set('k', S.senha);
  const r = await client.fetch('cliente', { c: S.slug });

  if (r.status === 401) {
    const j = await r.json().catch(() => ({}));
    const e = new Error('senha'); e.senha = true; e.cliente = j.cliente; throw e;
  }
  if (r.status === 403) throw new Error('Esta carteira não é sua.');
  if (r.status === 404) throw new Error('Cliente não encontrado.');
  if (!r.ok) throw new Error('carteira ' + r.status);

  const j = await r.json();
  S.modo = 'completo';
  S.papel = j.papel || 'aberto';
  S.clientes = j.clientes || null;     // só vem preenchido para o assessor
  S.config = j.config;
  S.slug = j.config.slug || S.slug;
  S.operacoes = j.operacoes || [];
  S.posicaoInicial = j.posicaoInicial || [];
  S.nomes = j.nomes || {};
  S.precosManuais = j.precosManuais || {};
  S.historico = j.historico || {};
}

/* -------------------------------------------------- troca de cliente ------
   Só o assessor recebe a lista do servidor, então o seletor simplesmente não
   existe para o cliente — e mesmo que existisse, a senha dele não abriria
   outro. A separação é lá, não aqui. */
function renderTroca() {
  const box = $('#troca'), sel = $('#selCliente');
  if (!S.clientes || S.clientes.length < 1) { box.hidden = true; return; }
  box.hidden = false;
  sel.innerHTML = S.clientes
    .map((c) => `<option value="${esc(c.slug)}"${c.slug === S.slug ? ' selected' : ''}>${esc(c.nome)}</option>`)
    .join('');
}

async function trocarCliente(slug) {
  if (slug === S.slug) return;
  S.slug = slug;
  S.precosApi = {};                     // preços do cliente anterior não valem aqui
  marcarTick('carregando', 'trocando de cliente…');
  try {
    await buscarCarteira();
    const url = new URL(location.href);
    url.hash = '#/gerador/clients?c=' + encodeURIComponent(S.slug);
    history.replaceState(null, '', url);   // link fica compartilhável
    render();
    buscarCotacoes().then(() => { render(); agendarProximaBusca(); });
  } catch (e) {
    toast('Não consegui abrir esse cliente.');
  }
}

/** Só os papéis com posição viva precisam de cotação — o que já foi vendido
    tem resultado travado e não muda mais. */
function tickersAbertos() {
  const saldo = {};
  // a foto de abertura conta: cliente recém-cadastrado ainda não tem operação
  // nenhuma, e sem isso ele ficaria sem cotação em todas as posições
  (S.posicaoInicial || []).forEach((p) => {
    const t = String(p.ticker).toUpperCase();
    saldo[t] = (saldo[t] || 0) + Number(p.qtd);
  });
  S.operacoes.forEach((o) => {
    const t = String(o.ticker).toUpperCase();
    saldo[t] = (saldo[t] || 0) + (String(o.tipo).toUpperCase() === 'C' ? o.qtd : -o.qtd);
  });
  return Object.keys(saldo).filter((t) => saldo[t] > 0);
}

async function buscarCotacoes() {
  if (S.config.precosManuaisMandam) {
    marcarTick('manual', `preços de ${dataLonga(S.config.precosManuaisEm)} (fixados à mão)`);
    return;
  }
  const tickers = tickersAbertos();
  if (!tickers.length) { marcarTick('live', 'nenhuma posição aberta'); return; }

  marcarTick('carregando', 'buscando cotações…');
  S.ultimaBusca = Date.now();
  try {
    const r = await client.fetch('cotacoes', {tickers: tickers.join(',')});
    if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    // mescla em vez de substituir: uma falha parcial não apaga o que já tinha
    S.precosApi = { ...S.precosApi, ...(j.precos || {}) };

    const hora = new Date().toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' });
    const semFonte = tickers.filter((t) => !(t in S.precosApi));
    const cobertos = semFonte.filter((t) => typeof S.precosManuais[t] === 'number');

    // Quando a fonte é o Fundamentus, o preço é o FECHAMENTO do último pregão —
    // dizer "atualizado 12:34" seria mentira. Mostra a data do fechamento.
    const fechamentos = tickers
      .map((t) => S.precosApi[t] && S.precosApi[t].fechamentoDe).filter(Boolean);
    const todosFecham = fechamentos.length && fechamentos.length === tickers.length - semFonte.length;

    if (semFonte.length && semFonte.length === cobertos.length)
      marcarTick('manual', `${semFonte.length} preço(s) da lista manual`);
    else if (semFonte.length)
      marcarTick('erro', `${hora} · sem cotação de ${semFonte.slice(0, 3).join(', ')}`);
    else if (todosFecham)
      marcarTick('live', `fechamento de ${dataLonga(fechamentos.sort().pop())}`);
    else
      marcarTick('live', `atualizado ${hora}`);
  } catch (e) {
    const faltam = tickersAbertos().filter((t) => !(t in S.precosApi));
    marcarTick(faltam.every((t) => typeof S.precosManuais[t] === 'number') ? 'manual' : 'erro',
      'cotação automática fora do ar');
  }
}

function marcarTick(estado, txt) {
  $('#tick').className = 'tick is-' + estado;
  $('#tickTxt').textContent = txt;
}

/* ------------------------------------------------- ritmo de atualização ----
   Buscar de minuto em minuto um preço que muda uma vez por dia é desperdício
   puro: gasta execução de função na Vercel e não muda um número na tela. Então
   o intervalo acompanha o tipo de preço que a fonte está entregando. */
const MIN = 60000;
function intervaloBusca() {
  const abertos = tickersAbertos();
  if (!abertos.length) return 60 * MIN;
  // preço de fechamento só muda depois do pregão; intradiário justifica pressa
  const soFechamento = abertos.every((t) => S.precosApi[t] && S.precosApi[t].fechamentoDe);
  return soFechamento ? 30 * MIN : 2 * MIN;
}

function agendarProximaBusca() {
  if(disposed) return;
  clearTimeout(S.timerBusca);
  S.timerBusca = setTimeout(async () => {
    if (!document.hidden) { await buscarCotacoes(); render(); }
    agendarProximaBusca();
  }, intervaloBusca());
}

/* ============================== 12. EVENTOS ============================== */
function ligarEventos() {
  $$('.tab').forEach((b) => b.addEventListener('click', () => {
    $$('.tab').forEach((x) => x.classList.toggle('is-active', x === b));
    $$('.pane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === b.dataset.tab));
    if (!disposed && S.calc) renderGraficos(S.calc);   // o container só tem largura quando visível
  }));

  $('#filtros').addEventListener('click', (ev) => {
    const b = ev.target.closest('.filtro');
    if (!b) return;
    S.filtro = b.dataset.f;
    renderExtrato(S.calc);
  });

  $('#btnAtualizar').addEventListener('click', async () => {
    await buscarCotacoes(); render(); agendarProximaBusca();   // reinicia o relógio
  });
  $('#selCliente').addEventListener('change', (ev) => trocarCliente(ev.target.value));
  $('#btnResumo').addEventListener('click', () => S.calc && copiarResumo(S.calc));
  $('#btnImprimir').addEventListener('click', () => window.print());


  let rt;
  listen(window, 'resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (!disposed && S.calc) renderGraficos(S.calc); }, 180);
  });
  // impressão precisa dos gráficos no tamanho da folha
  listen(window, 'beforeprint', () => { if (!disposed && S.calc) renderGraficos(S.calc); });
  listen(window, 'afterprint',  () => { if (!disposed && S.calc) renderGraficos(S.calc); });

  // o agendamento começa depois da PRIMEIRA busca (ver iniciar): antes disso não
  // há preço nenhum, e o intervalo sairia calculado sobre estado vazio
  listen(document, 'visibilitychange', () => {
    // ao voltar para a aba, só rebusca se o preço já tiver idade suficiente —
    // alternar de aba não pode virar uma requisição a cada troca
    if (!document.hidden && S.config && Date.now() - S.ultimaBusca > intervaloBusca()) {
      buscarCotacoes().then(render);
    }
  });
}


  ligarEventos();
  $('#voltar').textContent = '← Clientes';
  $('#voltar').addEventListener('click', ev => {ev.preventDefault(); voltar();});
  try {
    await buscarCarteira();
    $('#app').hidden=false;
    render();
    buscarCotacoes().then(() => {render();agendarProximaBusca();});
  } catch (e) {
    root.innerHTML = `<div class="card"><h2>Não foi possível abrir a carteira</h2><p>${esc(e.message)}</p><button class="btn" id="sp-voltar">Voltar aos clientes</button></div>`;
    $('#sp-voltar').addEventListener('click',voltar);
  }
  return () => {disposed=true;lifecycle.abort();clearTimeout(S.timerBusca);clearTimeout(toastTimer);};
}
