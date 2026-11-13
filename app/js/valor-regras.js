// Regras do sistema de valor (tela #/valor): desconto contra a própria história, sinais de lucro,
// cenários de juros e dólar e o veredito de cada ação.
//
// PURO e compartilhado: a tela aplica, o servidor valida e guarda (api/_valor-regras.js) e os
// testes conferem a mesma conta. Os números de cada empresa vêm prontos do universo
// (`linha.valor`: api/_valor.js e api/_valor-sinais.js; a leitura dos relatórios vem de
// scripts/valor-analises.mjs); aqui só se decide a régua, os pesos, o corte, os limiares dos sinais,
// os cenários, quem fica de fora e o veredito. Mudar uma regra não refaz o universo.
//
// O ponto de partida é o estudo "As 34 ações e BDRs mais baratas contra a própria história"
// (GTF Research, 12/11/2026), e o método dele em duas frases:
//   "armadilha é lucro"  o desconto está certo porque o lucro cai (revisões das casas, trimestre,
//                        rebaixamento, a leitura dos relatórios);
//   "cenário A é juro"   o lucro se sustenta, mas a reprecificação depende de a curva devolver
//                        (a ação cai muito quando o juro sobe).
// Compra é o que está barato, não tem sinal de armadilha e não depende do cenário A.
//
// A régua não é só P/L, porque nem toda empresa se compara assim: banco pelo P/VP, commodity pelo
// EV/EBITDA, e todas também pelo alvo das casas. O desconto da ação é a média ponderada dos
// descontos das réguas do grupo dela (`pesos`), e a régua principal precisa existir.

export const VEREDITOS = {
  compra: 'Compra',
  cenarioA: 'Cenário A',
  armadilha: 'Armadilha',
  semDesconto: 'Sem desconto',
};

/** Leitura dos relatórios (scripts/valor-analises.mjs): o modelo usa "neutro" onde a régua diz "sem desconto". */
export const LEITURAS = { compra: 'Compra', cenarioA: 'Cenário A', armadilha: 'Armadilha', neutro: 'Neutro' };

/** Régua de cada grupo. `campo` é o da história de fim de exercício (api/_valor.js). */
export const REGUAS = {
  pl: { nome: 'P/L', campo: 'pl' },
  pvp: { nome: 'P/VP', campo: 'pvp' },
  evEbitda: { nome: 'EV/EBITDA', campo: 'evEbitda' },
};

/** Medidas que entram no desconto composto: as três réguas e o alvo mediano das casas. */
export const MEDIDAS = {
  pl: 'P/L contra a história',
  pvp: 'P/VP contra a história',
  evEbitda: 'EV/EBITDA contra a história',
  alvo: 'Alvo mediano das casas',
};

/** Pesos padrão por régua principal: a régua do grupo pesa mais, o alvo das casas entra sempre. */
const PESOS_POR_REGUA = {
  pl: { pl: 0.6, pvp: 0, evEbitda: 0.15, alvo: 0.25 },
  pvp: { pl: 0.25, pvp: 0.5, evEbitda: 0, alvo: 0.25 },
  evEbitda: { pl: 0.15, pvp: 0, evEbitda: 0.6, alvo: 0.25 },
};

export const PARAMETROS_PADRAO = {
  // P/L de fim de exercício acima disso é lucro mínimo, não preço: fica fora da mediana (estudo).
  tetoPl: 80,
  tetoEvEbitda: 40,
  // Exercícios válidos (múltiplo positivo abaixo do teto) para haver mediana.
  anosMinimos: 3,
  /*
   * Lucro de 12 meses acima de N vezes a mediana do lucro dos exercícios usados: a mediana do
   * múltiplo pode ter sido feita com lucro baixo (o "Mediana de 54x feita com lucro mínimo" da
   * RAIL3 no estudo). É AVISO, não exclusão: medido contra o estudo, o mesmo sinal pegava quem
   * cresceu o lucro de verdade (DIRR3, MDNE3, RIAA3, MOTV3, que o estudo manteve) e deixava
   * passar RAIL3, YDUQ3, ALPA4 e BEEF3, que ele tirou. Quem decide é o analista (`fora`).
   */
  lucroContraHistoria: 2.5,
  /*
   * Quando o lucro mudou de patamar (acima), a mediana do P/L passa a usar só os exercícios com
   * lucro de pelo menos esta fração do lucro de hoje. Sem isso a SAUD3 (Odontoprev até a fusão com a
   * Bradesco Saúde) aparecia em primeiro lugar com P/L de 10x contra uma "história" de 59x, que é o
   * valor de mercado de hoje sobre o lucro da empresa antiga. Quem cresceu de verdade (DIRR3, MDNE3)
   * continua na régua, comparado aos anos recentes; quem não tem anos comparáveis sai com o motivo.
   */
  lucroComparavel: 0.4,
  liquidezMinima: 1_000_000,
  // Desconto composto menor que isso: "sem desconto" (não é barata contra a própria história).
  descontoMinimo: 0.15,
  // Sinais de lucro (em módulo). Revisão = mediana, por casa, da mudança do lucro do ano seguinte em 90 dias.
  revisaoQueda: 0.05,
  revisaoForte: 0.10,
  revisaoAlta: 0.03,
  // Lucro do último trimestre contra o mesmo trimestre do ano anterior (CVM).
  trimestreQueda: 0.20,
  trimestreForte: 0.35,
  trimestreAlta: 0.10,
  // Revisão do alvo mediano em 90 dias.
  alvoQueda: 0.10,
  /*
   * Reação a +1 ponto percentual de juros (prefixado de 5 anos) que torna a ação dependente do
   * cenário A. Medido em 13/11/2026 nas 185 ações líquidas: mediana de -5,8% por ponto, 138 com
   * t abaixo de -2. Quase toda ação brasileira cai com juros; 6% separa quem cai MAIS que a típica.
   */
  jurosSensivel: 0.06,
  // Lucro do trimestre que mais que dobrou sobre o do ano anterior é base fraca, não confirmação.
  trimestreBaseFraca: 1,
  // Queda estimada no cenário C acima disso: a compra leva o alerta (o estudo cortava SMFT3 no C).
  // A ação típica cai cerca de 15% no C de 17% e R$ 6; 20% marca quem cai bem mais que ela.
  quedaNoC: 0.20,
};

/*
 * Cenários de 6 a 12 meses, os do estudo de 12/11 (gatilhos do estudo "Lula 4" de 26/10). O DI de
 * referência é o janeiro/2031 da B3 (painel macro da BW, último negócio do dia). `di` e `dolar` são
 * o nível do cenário; vazio = como está hoje. O cenário vigente é escolhido pelos gatilhos
 * (`atual: 'auto'`) ou fixado pela equipe.
 */
export const CENARIOS_PADRAO = {
  atual: 'auto',
  A: { nome: 'A curva devolve', descricao: 'Fazenda bem recebida e Orçamento 2027 com âncora crível: o DI longo devolve. Abrir a lista do cenário A.', di: 14.44, dolar: null },
  B: { nome: 'Base', descricao: 'O regime fica, com a curva cedendo devagar: Selic em 13,75%, DI longo perto de 15%, dólar perto de R$ 5,60. Só as compras.', di: null, dolar: null },
  C: { nome: 'Estresse', descricao: 'Dólar acima de R$ 6 e DI acima de 17%: o mercado precifica dominância fiscal. Cortar quem mais cai; manter quem ganha com dólar.', di: 17, dolar: 6 },
};

/*
 * Grupos: o primeiro que casar vence, então o mais específico vem antes. `casa` compara com a
 * classificação da B3 da linha (setor, subsetor, segmento) ou com o papel. O corte é no lucro do
 * ano SEGUINTE (o "27E com corte" do estudo, que em 2027 passa a ser o de 2028).
 */
export const GRUPOS_PADRAO = [
  { id: 'bancos', nome: 'Bancos', regua: 'pvp', corte: 0, casa: { subsetor: ['Intermediários Financeiros'] } },
  {
    id: 'commodities', nome: 'Commodities', regua: 'evEbitda', corte: 0,
    casa: { segmento: ['Exploração. Refino e Distribuição', 'Minerais Metálicos', 'Siderurgia', 'Artefatos de Cobre', 'Papel e Celulose', 'Madeira', 'Petroquímicos'] },
  },
  {
    id: 'exportadoras', nome: 'Exportadoras e bens de capital', regua: 'pl', corte: 0,
    casa: { segmento: ['Material Aeronáutico e de Defesa', 'Material Rodoviário', 'Motores . Compressores e Outros', 'Máq. e Equip. Industriais', 'Armas e Munições', 'Carnes e Derivados', 'Açucar e Alcool', 'Agricultura', 'Fertilizantes e Defensivos'] },
  },
  { id: 'incorporacao', nome: 'Incorporação', regua: 'pl', corte: 0.15, casa: { segmento: ['Incorporações'] } },
  { id: 'locadoras', nome: 'Locadoras', regua: 'pl', corte: 0.35, casa: { segmento: ['Aluguel de carros'] } },
  { id: 'saude', nome: 'Saúde', regua: 'pl', corte: 0.05, casa: { setor: ['Saúde'] } },
  { id: 'consumo', nome: 'Consumo', regua: 'pl', corte: 0.15, casa: { setor: ['Consumo Cíclico'] } },
  { id: 'consumoBasico', nome: 'Consumo básico', regua: 'pl', corte: 0.10, casa: { setor: ['Consumo não Cíclico'] } },
  { id: 'transporte', nome: 'Concessões e transporte', regua: 'pl', corte: 0.10, casa: { subsetor: ['Transporte'] } },
  { id: 'servicos', nome: 'Serviços', regua: 'pl', corte: 0.10, casa: { segmento: ['Serviços Diversos'] } },
  { id: 'tecnologia', nome: 'Tecnologia', regua: 'pl', corte: 0.05, casa: { setor: ['Tecnologia da Informação'] } },
  // Concessão regulada: o EV/EBITDA pesa mais que num P/L comum (alavancagem é do modelo de negócio).
  { id: 'utilidades', nome: 'Utilidade pública', regua: 'pl', corte: 0, pesos: { pl: 0.45, pvp: 0, evEbitda: 0.3, alvo: 0.25 }, casa: { setor: ['Utilidade Pública'] } },
  { id: 'financeiro', nome: 'Outros financeiros', regua: 'pl', corte: 0, casa: { setor: ['Financeiro'] } },
  { id: 'demais', nome: 'Demais', regua: 'pl', corte: 0, casa: null },
];

const DO_ESTUDO = { em: '2026-11-12', origem: 'estudo de 12/11/2026' };
const p = (corte, veredito, extra = {}) => ({ corte, veredito, ...DO_ESTUDO, ...extra });

/*
 * Os 30 papéis do estudo, com o corte e o veredito dele. Corte arredondado ao múltiplo de 5% mais
 * próximo do que a tabela do estudo implica (P/L 27E contra 27E com corte), salvo onde a página
 * da empresa diz o número (CURY3 e DIRR3 3%, TEND3 15%, RENT3 20%, SMFT3 10%).
 */
export const PAPEIS_DO_ESTUDO = {
  CURY3: p(0.03, 'compra'), DIRR3: p(0.03, 'compra'), SMFT3: p(0.10, 'compra'),
  RENT3: p(0.20, 'cenarioA'), RADL3: p(0.05, 'cenarioA'), CEAB3: p(0.10, 'cenarioA'),
  TEND3: p(0.15, 'cenarioA', { mediana: 9.5, medianaOrigem: 'P/L de fim de 2024 e 2025 (BTG), como no estudo' }),
  CYRE3: p(0.15, 'cenarioA'), PGMN3: p(0.20, 'cenarioA'), GGPS3: p(0.10, 'cenarioA'), PNVL3: p(0.10, 'cenarioA'),
  MOTV3: p(0.10, 'cenarioA'), RDOR3: p(0.05, 'cenarioA'), HYPE3: p(0.20, 'cenarioA'), TOTS3: p(0.05, 'cenarioA'),
  VIVA3: p(0.10, 'armadilha'), LREN3: p(0.10, 'armadilha'), POMO4: p(0, 'armadilha'), PLPL3: p(0.25, 'armadilha'),
  SBFG3: p(0.20, 'armadilha'), EZTC3: p(0.15, 'armadilha'), VAMO3: p(0.35, 'armadilha'), MDNE3: p(0.05, 'armadilha'),
  MOVI3: p(0.40, 'armadilha'), GMAT3: p(0.10, 'armadilha'), MDIA3: p(0.10, 'armadilha'), RIAA3: p(0.10, 'armadilha'),
  LAVV3: p(0.20, 'armadilha'), MYPK3: p(0, 'armadilha'), EVEN3: p(0.20, 'armadilha'),
};

/** O que o estudo tirou da lista por julgamento ("Fora da lista", slide 46). */
export const FORA_DO_ESTUDO = {
  AZZA3: { motivo: 'A fusão de 2024 mudou a empresa: a história não compara.', ...DO_ESTUDO },
  BEEF3: { motivo: 'Mediana de anos de lucro baixo; o lucro de 2027 cai 23%.', ...DO_ESTUDO },
  RAIL3: { motivo: 'Mediana feita com lucro mínimo; a 9,6x o lucro de 2027.', ...DO_ESTUDO },
  YDUQ3: { motivo: 'Prejuízo em 2024 e lucro mínimo em 2022 inflam a mediana; educação perde 11% do EBITDA com a jornada nova.', ...DO_ESTUDO },
  ALPA4: { motivo: 'Mediana de 30x com prejuízo em 2023; a 9,3x o lucro de 2027.', ...DO_ESTUDO },
  VBBR3: { motivo: 'Não recorrentes em 2026: em 2027 negocia a 8,4x, na mediana.', ...DO_ESTUDO },
};

export function regrasPadrao() {
  return {
    versao: 2,
    parametros: { ...PARAMETROS_PADRAO },
    cenarios: JSON.parse(JSON.stringify(CENARIOS_PADRAO)),
    grupos: GRUPOS_PADRAO.map((g) => ({ ...g, pesos: { ...(g.pesos || PESOS_POR_REGUA[g.regua]) }, casa: g.casa ? JSON.parse(JSON.stringify(g.casa)) : null })),
    papeis: JSON.parse(JSON.stringify(PAPEIS_DO_ESTUDO)),
    fora: JSON.parse(JSON.stringify(FORA_DO_ESTUDO)),
  };
}

// ------------------------------------------------------------------ validação

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : v);
const TICKER = /^[A-Z]{4}\d{1,2}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function corteValido(v) {
  const n = num(v);
  return fin(n) && n >= 0 && n < 0.9 ? Math.round(n * 1000) / 1000 : null;
}

function pesosValidos(bruto, regua) {
  const padrao = PESOS_POR_REGUA[regua] || PESOS_POR_REGUA.pl;
  if (!bruto || typeof bruto !== 'object') return { ...padrao };
  const saida = {};
  for (const k of Object.keys(MEDIDAS)) {
    const v = num(bruto[k]);
    saida[k] = fin(v) && v >= 0 && v <= 1 ? Math.round(v * 100) / 100 : 0;
  }
  // A régua principal sempre pesa: sem ela o grupo não tem com o que se comparar.
  if (!(saida[regua] > 0)) saida[regua] = padrao[regua];
  return saida;
}

const nivel = (v, min, max) => { const n = num(v); return fin(n) && n >= min && n <= max ? Math.round(n * 10000) / 10000 : null; };
const LIMITES = { di: [5, 40], dolar: [2, 15] };

function cenariosValidos(bruto) {
  const base = JSON.parse(JSON.stringify(CENARIOS_PADRAO));
  if (!bruto || typeof bruto !== 'object') return base;
  const saida = { atual: ['auto', 'A', 'B', 'C'].includes(bruto.atual) ? bruto.atual : 'auto' };
  for (const k of ['A', 'B', 'C']) {
    const b = bruto[k] && typeof bruto[k] === 'object' ? bruto[k] : {};
    const campo = (c) => (b[c] === null || b[c] === '' ? null : b[c] === undefined ? base[k][c] : nivel(b[c], ...LIMITES[c]) ?? base[k][c]);
    saida[k] = { nome: texto(b.nome, 60) || base[k].nome, descricao: texto(b.descricao, 400) || base[k].descricao, di: campo('di'), dolar: campo('dolar') };
  }
  return saida;
}

/**
 * Regras como vieram do banco ou do pedido, limpas. Campo inválido volta ao padrão em vez de
 * derrubar a tela; quem grava recebe o erro antes (`errosDasRegras`). Regras gravadas na versão 1
 * (sem cenários nem pesos) ganham os padrões.
 */
export function normalizarRegras(bruta) {
  const base = regrasPadrao();
  if (!bruta || typeof bruta !== 'object') return base;
  const par = { ...base.parametros };
  for (const [k, padrao] of Object.entries(base.parametros)) {
    const v = num(bruta.parametros?.[k]);
    if (fin(v) && v > 0) par[k] = v;
    else par[k] = padrao;
  }
  par.anosMinimos = Math.max(1, Math.min(5, Math.round(par.anosMinimos)));

  const gruposBrutos = Array.isArray(bruta.grupos) && bruta.grupos.length ? bruta.grupos : base.grupos;
  const grupos = gruposBrutos
    .filter((g) => g && typeof g.id === 'string' && g.id)
    .map((g) => {
      const regua = REGUAS[g.regua] ? g.regua : 'pl';
      const padrao = base.grupos.find((x) => x.id === g.id);
      return {
        id: texto(g.id, 40),
        nome: texto(g.nome, 60) || g.id,
        regua,
        corte: corteValido(g.corte) ?? 0,
        pesos: pesosValidos(g.pesos || (padrao && padrao.regua === regua ? padrao.pesos : null), regua),
        casa: g.casa && typeof g.casa === 'object'
          ? Object.fromEntries(['setor', 'subsetor', 'segmento', 'tickers'].filter((k) => Array.isArray(g.casa[k])).map((k) => [k, g.casa[k].map((x) => texto(x, 80)).filter(Boolean)]))
          : null,
      };
    });
  if (!grupos.some((g) => !g.casa)) grupos.push({ ...base.grupos[base.grupos.length - 1] });

  const papeis = {};
  for (const [t, e] of Object.entries(bruta.papeis && typeof bruta.papeis === 'object' ? bruta.papeis : {})) {
    if (!TICKER.test(t) || !e || typeof e !== 'object') continue;
    const item = {};
    const c = corteValido(e.corte);
    if (c != null) item.corte = c;
    if (VEREDITOS[e.veredito]) item.veredito = e.veredito;
    const m = num(e.mediana);
    if (fin(m) && m > 0 && m < 1000) { item.mediana = Math.round(m * 100) / 100; item.medianaOrigem = texto(e.medianaOrigem, 160); }
    if (texto(e.nota)) item.nota = texto(e.nota);
    if (DATA.test(e.em || '')) item.em = e.em;
    if (texto(e.origem, 80)) item.origem = texto(e.origem, 80);
    if (texto(e.por, 120)) item.por = texto(e.por, 120);
    if (Object.keys(item).some((k) => ['corte', 'veredito', 'mediana', 'nota'].includes(k))) papeis[t] = item;
  }

  const fora = {};
  for (const [t, e] of Object.entries(bruta.fora && typeof bruta.fora === 'object' ? bruta.fora : {})) {
    const motivo = texto(e?.motivo);
    if (!TICKER.test(t) || !motivo) continue;
    fora[t] = { motivo, ...(DATA.test(e.em || '') ? { em: e.em } : {}), ...(texto(e.origem, 80) ? { origem: texto(e.origem, 80) } : {}), ...(texto(e.por, 120) ? { por: texto(e.por, 120) } : {}) };
  }
  return { versao: 2, parametros: par, cenarios: cenariosValidos(bruta.cenarios), grupos, papeis, fora };
}

/** Erros que impedem gravar: o pedido é recusado com a lista, nada é corrigido em silêncio. */
export function errosDasRegras(bruta) {
  const erros = [];
  if (!bruta || typeof bruta !== 'object') return ['Regras vazias.'];
  for (const g of bruta.grupos || []) {
    if (corteValido(g?.corte) == null) erros.push(`Corte do grupo ${g?.nome || g?.id}: use um número de 0% a 89%.`);
    if (g?.regua && !REGUAS[g.regua]) erros.push(`Régua do grupo ${g?.nome || g?.id} não existe.`);
    for (const [k, v] of Object.entries(g?.pesos || {})) {
      const n = num(v);
      if (!MEDIDAS[k] || !(fin(n) && n >= 0 && n <= 1)) erros.push(`Peso ${k} do grupo ${g?.nome || g?.id}: use um número de 0 a 100%.`);
    }
  }
  for (const [t, e] of Object.entries(bruta.papeis || {})) {
    if (!TICKER.test(t)) erros.push(`Papel ${t} não parece um código da B3.`);
    if (e?.corte != null && e.corte !== '' && corteValido(e.corte) == null) erros.push(`Corte de ${t}: use um número de 0% a 89%.`);
    if (e?.veredito && !VEREDITOS[e.veredito]) erros.push(`Veredito de ${t} não existe.`);
    const m = num(e?.mediana);
    if (e?.mediana != null && e.mediana !== '' && !(fin(m) && m > 0 && m < 1000)) erros.push(`Mediana manual de ${t}: use um múltiplo positivo.`);
  }
  for (const [t, e] of Object.entries(bruta.fora || {})) {
    if (!TICKER.test(t)) erros.push(`Papel ${t} não parece um código da B3.`);
    if (!texto(e?.motivo)) erros.push(`${t} fora da régua precisa do motivo.`);
  }
  const c = bruta.cenarios;
  if (c && typeof c === 'object') {
    if (c.atual != null && !['auto', 'A', 'B', 'C'].includes(c.atual)) erros.push('Cenário vigente: use automático, A, B ou C.');
    for (const k of ['A', 'B', 'C']) {
      for (const campo of ['di', 'dolar']) {
        const v = c[k]?.[campo];
        if (v == null || v === '') continue;
        if (nivel(v, ...LIMITES[campo]) == null) erros.push(`Cenário ${k}: ${campo === 'di' ? 'DI de 5% a 40%' : 'dólar de R$ 2 a R$ 15'}.`);
      }
    }
    const a = num(c.A?.di);
    const cc = num(c.C?.di);
    if (fin(a) && fin(cc) && a >= cc) erros.push('O gatilho de juros do cenário A tem de ficar abaixo do DI do cenário C.');
  }
  return erros;
}

// ------------------------------------------------------------------ conta

const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();

/** Grupo da linha: o primeiro que casar com setor, subsetor, segmento ou papel. */
export function grupoDe(linha, regras) {
  for (const g of regras.grupos) {
    if (!g.casa) return g;
    const c = g.casa;
    if (c.tickers?.includes(linha.ticker)) return g;
    if (c.segmento?.some((x) => sem(x) === sem(linha.segmento))) return g;
    if (c.subsetor?.some((x) => sem(x) === sem(linha.subsetor))) return g;
    if (c.setor?.some((x) => sem(x) === sem(linha.setor))) return g;
  }
  return regras.grupos[regras.grupos.length - 1];
}

export function mediana(valores) {
  const v = valores.filter(fin).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Mediana da régua nos exercícios da história, só com múltiplo positivo abaixo do teto. */
export function historiaDaRegua(linha, regua, parametros) {
  const campo = REGUAS[regua].campo;
  const teto = regua === 'pl' ? parametros.tetoPl : regua === 'evEbitda' ? parametros.tetoEvEbitda : Infinity;
  const anos = (linha.historia || []).map((h) => ({ ano: h.ano, v: h[campo], lucro: h.lucro, semPreco: !!h.semPreco }));
  const validos = anos.filter((a) => fin(a.v) && a.v > 0 && a.v < teto);
  const primeiro = anos.length ? anos[0].ano : null;
  const ultimo = anos.length ? anos[anos.length - 1].ano : null;
  return { anos, validos, mediana: mediana(validos.map((a) => a.v)), primeiro, ultimo, lucroMediano: mediana(validos.map((a) => a.lucro)) };
}

/**
 * A história que se compara com hoje. No P/L, quando o lucro de 12 meses passa de
 * `lucroContraHistoria` vezes o lucro mediano dos exercícios, só ficam os exercícios com lucro de
 * pelo menos `lucroComparavel` do de hoje (`patamar` diz quais saíram).
 */
export function historiaComparavel(linha, regua, parametros) {
  const h = historiaDaRegua(linha, regua, parametros);
  const l12 = linha.lucro12m;
  if (regua !== 'pl' || !fin(l12) || l12 <= 0 || !fin(h.lucroMediano) || h.lucroMediano <= 0) return { ...h, patamar: null };
  const vezes = l12 / h.lucroMediano;
  if (vezes <= parametros.lucroContraHistoria) return { ...h, patamar: null };
  const piso = parametros.lucroComparavel * l12;
  const comparaveis = h.validos.filter((a) => fin(a.lucro) && a.lucro >= piso);
  const patamar = { vezes, ficam: comparaveis.map((a) => a.ano), saem: h.validos.filter((a) => !comparaveis.includes(a)).map((a) => a.ano), usada: false };
  /*
   * Três desfechos. Exercícios comparáveis suficientes: a mediana é só deles. Alguns, mas poucos:
   * fica a mediana inteira, com aviso (é o caso de quem cresceu de verdade, como DIRR3 e MDNE3, que
   * o estudo manteve). Nenhum: a empresa de hoje não é a da história, e ela sai da régua.
   */
  if (comparaveis.length >= parametros.anosMinimos) {
    return { ...h, validos: comparaveis, mediana: mediana(comparaveis.map((a) => a.v)), lucroMediano: mediana(comparaveis.map((a) => a.lucro)), patamar: { ...patamar, usada: true } };
  }
  if (comparaveis.length) return { ...h, patamar };
  return { ...h, validos: [], mediana: null, patamar };
}

/** P/L do ano com o lucro por ação mediano das casas e o preço do dia. */
function plProjetado(linha, ano) {
  const pj = (linha.proj || []).find((x) => x.ano === ano);
  if (!pj || !fin(pj.eps) || pj.eps <= 0 || !fin(linha.preco) || linha.preco <= 0) return null;
  return { pl: linha.preco / pj.eps, eps: pj.eps, casas: pj.casas, porCasa: pj.porCasa || [] };
}

const pctTexto = (v, casas = 0) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(casas).replace('.', ',')}%`;
const limitar = (v) => Math.max(-0.9, Math.min(2, v));

// ------------------------------------------------------------------ cenários

/**
 * O cenário vigente e a distância de hoje a cada gatilho. Automático: A quando o DI jan/31 está no
 * gatilho ou abaixo; C quando DI e dólar passaram os dois níveis do estresse; B no resto.
 */
export function cenarioVigente(mercado, cenarios = CENARIOS_PADRAO) {
  const di = fin(mercado?.di?.DI1F31) ? mercado.di.DI1F31 : null;
  const usd = fin(mercado?.usd) ? mercado.usd : null;
  const c = cenarios || CENARIOS_PADRAO;
  let auto = 'B';
  if (fin(di) && fin(c.A?.di) && di <= c.A.di) auto = 'A';
  else if (fin(di) && fin(usd) && fin(c.C?.di) && fin(c.C?.dolar) && di >= c.C.di && usd >= c.C.dolar) auto = 'C';
  const fixado = !!(c.atual && c.atual !== 'auto');
  return {
    atual: fixado ? c.atual : auto,
    auto,
    fixado,
    di, usd,
    diData: mercado?.diData || null,
    usdData: mercado?.usdData || null,
    selic: fin(mercado?.selic) ? mercado.selic : null,
    // Em pontos percentuais e reais: quanto falta para cada gatilho.
    paraA: fin(di) && fin(c.A?.di) ? di - c.A.di : null,
    paraCJuros: fin(di) && fin(c.C?.di) ? c.C.di - di : null,
    paraCDolar: fin(usd) && fin(c.C?.dolar) ? c.C.dolar - usd : null,
  };
}

/** Choque de cada cenário contra hoje: pontos percentuais de juros e retorno (log) do dólar. */
export function choques(mercado, cenarios = CENARIOS_PADRAO) {
  const di = mercado?.di?.DI1F31;
  const usd = mercado?.usd;
  const saida = {};
  for (const k of ['A', 'B', 'C']) {
    const c = cenarios?.[k] || {};
    saida[k] = {
      juros: fin(di) && fin(c.di) ? c.di - di : 0,
      dolar: fin(usd) && usd > 0 && fin(c.dolar) ? Math.log(c.dolar / usd) : 0,
    };
  }
  return saida;
}

/**
 * Variação estimada da ação no cenário: a sensibilidade medida (retorno semanal contra juros de 5
 * anos e dólar, api/_valor-sinais.js) aplicada ao choque. É a reação típica, não preço-alvo: não
 * inclui a reprecificação do lucro, que é o que o veredito discute.
 */
export function impacto(sens, choque) {
  if (!sens || !choque || !fin(sens.juros?.beta) || !fin(sens.dolar?.beta)) return null;
  return Math.exp(sens.juros.beta * choque.juros + sens.dolar.beta * choque.dolar) - 1;
}

// ------------------------------------------------------------------ uma ação

/** Sinais de lucro: o que diz se o desconto é oportunidade ou armadilha. lado -1 contra, +1 a favor. */
export function sinaisDeLucro(linha, par) {
  const sinais = [];
  const s = linha.sinais || null;
  const add = (lado, chave, txt, forte = false) => sinais.push({ lado, chave, texto: txt, forte });

  const revS = s?.lucroSeguinte?.casas ? s.lucroSeguinte : null;
  const revA = s?.lucroAno?.casas ? s.lucroAno : null;
  const rev = revS || revA;
  if (rev && fin(rev.variacao)) {
    const v = rev.variacao;
    const t = `Lucro de ${rev.ano} ${v < 0 ? 'cortado' : 'elevado'} em ${pctTexto(v, 1)} em 90 dias (mediana de ${rev.casas} ${rev.casas === 1 ? 'casa' : 'casas'})`;
    // Uma casa sozinha não faz revisão forte: pode ser troca de base que a trava não pegou.
    if (v <= -par.revisaoForte && revS && rev.casas >= 2) add(-1, 'revisao', t, true);
    else if (v <= -par.revisaoQueda) add(-1, 'revisao', t);
    else if (v >= par.revisaoAlta) add(1, 'revisao', t);
  }

  const tri = linha.trimestre;
  if (tri && (tri.diasDesdeOFim == null || tri.diasDesdeOFim <= 200)) {
    if (tri.sinal === 'prejuizo') add(-1, 'trimestre', `Prejuízo no ${tri.periodo}, com lucro um ano antes`, true);
    else if (tri.sinal === 'prejuizoDeNovo') add(-1, 'trimestre', `Prejuízo no ${tri.periodo}, como um ano antes`);
    else if (tri.sinal === 'virouLucro') add(1, 'trimestre', `Lucro no ${tri.periodo}, contra prejuízo um ano antes`);
    else if (fin(tri.lucroVar)) {
      const t = `Lucro do ${tri.periodo} ${pctTexto(tri.lucroVar)} contra um ano antes (CVM)`;
      if (tri.lucroVar <= -par.trimestreForte) add(-1, 'trimestre', t, true);
      else if (tri.lucroVar <= -par.trimestreQueda) add(-1, 'trimestre', t);
      else if (tri.lucroVar >= par.trimestreAlta && tri.lucroVar <= par.trimestreBaseFraca) add(1, 'trimestre', t);
    }
  }

  if (s?.alvo?.casas && fin(s.alvo.variacao) && s.alvo.variacao <= -par.alvoQueda) {
    add(-1, 'alvo', `Alvo cortado em ${pctTexto(s.alvo.variacao, 1)} em 90 dias (mediana de ${s.alvo.casas} ${s.alvo.casas === 1 ? 'casa' : 'casas'})`);
  }
  const mud = s?.mudancas || [];
  const sobe = mud.filter((m) => m.sentido === 'sobe');
  const desce = mud.filter((m) => m.sentido === 'desce');
  if (desce.length > sobe.length) add(-1, 'rating', `Rebaixada em 90 dias: ${desce.map((m) => m.casa).join(', ')}`);
  else if (sobe.length > desce.length) add(1, 'rating', `Elevada em 90 dias: ${sobe.map((m) => m.casa).join(', ')}`);

  const lida = linha.analise;
  const conf = { alta: 'alta', media: 'média', baixa: 'baixa' }[lida?.confianca] || lida?.confianca;
  if (lida?.veredito === 'armadilha') add(-1, 'leitura', `A leitura dos relatórios aponta armadilha (confiança ${conf})`, lida.confianca === 'alta');
  else if (lida?.veredito === 'compra') add(1, 'leitura', `A leitura dos relatórios aponta compra (confiança ${conf})`);
  return sinais;
}

/**
 * Tudo o que a tela mostra de uma empresa, com as regras aplicadas.
 *
 * `base` escolhe o P/L que mede o desconto na régua de P/L: 'A' (ano corrente, o "P/L 2026E" do
 * estudo, que é o padrão dele), 'Bc' (ano seguinte com corte) ou '12m' (lucro dos últimos 12
 * meses, que cobre também quem as casas não projetam). `mercado` é a foto de hoje (DI, dólar) para
 * os cenários.
 */
export function avaliar(linha, regras, { anoCorrente = new Date().getFullYear(), base = 'A', mercado = null } = {}) {
  const par = regras.parametros;
  const grupo = grupoDe(linha, regras);
  const pesos = grupo.pesos || PESOS_POR_REGUA[grupo.regua];
  const papel = regras.papeis?.[linha.ticker] || null;
  const regua = grupo.regua;
  const hist = historiaComparavel(linha, regua, par);

  const A = plProjetado(linha, anoCorrente);
  const B = plProjetado(linha, anoCorrente + 1);
  const corte = papel?.corte ?? grupo.corte;
  const corteDe = papel?.corte != null ? 'papel' : 'grupo';
  const plBc = B ? B.pl / (1 - corte) : null;
  const plDaBase = base === '12m' ? (fin(linha.pl) && linha.pl > 0 ? linha.pl : null) : base === 'Bc' ? plBc : A?.pl ?? null;
  const rotuloPl = base === '12m' ? 'P/L 12 meses' : base === 'Bc' ? `P/L ${anoCorrente + 1}E com corte` : `P/L ${anoCorrente}E`;

  let medianaUsada = hist.mediana;
  let medianaManual = false;
  if (regua === 'pl' && fin(papel?.mediana)) { medianaUsada = papel.mediana; medianaManual = true; }

  const fora = [];
  const avisos = [];
  const manual = regras.fora?.[linha.ticker];
  if (manual) fora.push({ chave: 'manual', texto: manual.motivo });

  let atual = null;
  let rotuloAtual = '';
  if (regua === 'pl') {
    atual = plDaBase; rotuloAtual = rotuloPl;
    if (atual == null) {
      if (base === '12m') fora.push({ chave: 'prejuizo', texto: 'Prejuízo nos últimos 12 meses: não há P/L para comparar.' });
      else fora.push({ chave: 'semEstimativa', texto: `Sem lucro projetado pelas casas para ${base === 'Bc' ? anoCorrente + 1 : anoCorrente}.` });
    }
  } else if (regua === 'pvp') {
    atual = fin(linha.pvp) && linha.pvp > 0 ? linha.pvp : null; rotuloAtual = 'P/VP';
    if (atual == null) fora.push({ chave: 'semMultiplo', texto: 'Sem P/VP de hoje (patrimônio negativo ou ausente).' });
  } else {
    atual = fin(linha.evEbitda) && linha.evEbitda > 0 ? linha.evEbitda : null; rotuloAtual = 'EV/EBITDA 12 meses';
    if (atual == null) fora.push({ chave: 'semMultiplo', texto: 'Sem EV/EBITDA de hoje (EBITDA negativo ou dívida não publicada).' });
  }

  const vezesTexto = (x) => x.toFixed(1).replace('.', ',');
  if (!medianaManual && hist.validos.length < par.anosMinimos) {
    const quantos = hist.validos.length;
    if (hist.patamar) {
      fora.push({ chave: 'semHistoria', texto: `O lucro de 12 meses é ${vezesTexto(hist.patamar.vezes)} vezes o lucro mediano de ${hist.primeiro}-${hist.ultimo}: a empresa mudou de tamanho (fusão, virada) e ${quantos === 0 ? 'nenhum exercício tem' : quantos === 1 ? 'só 1 exercício tem' : `só ${quantos} exercícios têm`} lucro comparável ao de hoje.` });
    } else {
      fora.push({ chave: 'semHistoria', texto: `${quantos === 0 ? 'Nenhum exercício' : quantos === 1 ? 'Só 1 exercício' : `Só ${quantos} exercícios`} com ${REGUAS[regua].nome} positivo${regua === 'pl' ? ` abaixo de ${par.tetoPl}x` : ''} de ${hist.primeiro ?? '–'} a ${hist.ultimo ?? '–'}: pouca história para comparar.` });
    }
  }
  if (regua === 'pl' && fin(linha.lucro12m) && linha.lucro12m <= 0 && base !== '12m') {
    fora.push({ chave: 'prejuizo', texto: 'Prejuízo nos últimos 12 meses.' });
  }
  if (regua === 'pl' && !medianaManual && hist.patamar && hist.validos.length >= par.anosMinimos) {
    const pt = hist.patamar;
    avisos.push(pt.usada
      ? `Lucro de 12 meses ${vezesTexto(pt.vezes)} vezes o lucro mediano de ${hist.primeiro}-${hist.ultimo}: a mediana usa só ${pt.ficam.join(', ')}, com lucro de pelo menos ${Math.round(par.lucroComparavel * 100)}% do de hoje.`
      : `Lucro de 12 meses ${vezesTexto(pt.vezes)} vezes o lucro mediano de ${hist.primeiro}-${hist.ultimo}, e só ${pt.ficam.join(', ')} ${pt.ficam.length === 1 ? 'tem' : 'têm'} lucro comparável: a mediana inteira pode ter sido feita com lucro baixo. Confira.`);
  }
  const prejuizos = hist.anos.filter((a) => fin(a.lucro) && a.lucro <= 0).map((a) => a.ano);
  if (regua === 'pl' && prejuizos.length) avisos.push(`Prejuízo em ${prejuizos.join(', ')}: a mediana usa só os anos com lucro.`);
  if (linha.distorcaoLucro) avisos.push('Um trimestre responde por boa parte do lucro de 12 meses.');
  if (papel?.nota) avisos.push(papel.nota);

  const desconto = fin(atual) && fin(medianaUsada) && medianaUsada > 0 ? atual / medianaUsada - 1 : null;

  // ---- Desconto composto: a régua principal e as outras do grupo, mais o alvo das casas.
  const medidas = [];
  const medir = (id, at, med, extra = {}) => {
    if (!(pesos[id] > 0) || !fin(at) || !fin(med) || med <= 0 || at <= 0) return;
    medidas.push({ id, nome: MEDIDAS[id], atual: at, mediana: med, desconto: at / med - 1, peso: pesos[id], ...extra });
  };
  for (const r of ['pl', 'pvp', 'evEbitda']) {
    if (r === regua) { medir(r, atual, medianaUsada, { principal: true, rotulo: rotuloAtual }); continue; }
    const h = historiaComparavel(linha, r, par);
    if (h.validos.length < par.anosMinimos) continue;
    const at = r === 'pl' ? plDaBase : r === 'pvp' ? linha.pvp : linha.evEbitda;
    medir(r, at, h.mediana, { rotulo: r === 'pl' ? rotuloPl : r === 'pvp' ? 'P/VP' : 'EV/EBITDA 12 meses' });
  }
  const cons = linha.sinais?.consenso || null;
  const upside = fin(cons?.upside) ? cons.upside : fin(linha.upside) ? linha.upside : null;
  const alvoCasas = cons?.alvoCasas ?? linha.casas ?? 0;
  if (pesos.alvo > 0 && fin(upside) && upside > -0.9 && alvoCasas >= 2) {
    medidas.push({ id: 'alvo', nome: MEDIDAS.alvo, atual: linha.preco, mediana: cons?.alvoMediano ?? null, desconto: 1 / (1 + upside) - 1, upside, peso: pesos.alvo, casas: alvoCasas });
  }
  const temPrincipal = medidas.some((m) => m.principal);
  const somaPesos = medidas.reduce((t, m) => t + m.peso, 0);
  const barateza = temPrincipal && somaPesos > 0 ? medidas.reduce((t, m) => t + m.peso * limitar(m.desconto), 0) / somaPesos : null;

  // ---- Lucro, juros e cenários.
  const sinais = sinaisDeLucro(linha, par);
  const contra = sinais.filter((x) => x.lado < 0);
  const favor = sinais.filter((x) => x.lado > 0);
  // A leitura dos relatórios apontando armadilha, sem nenhum número a favor, basta: é o caso do
  // problema que ainda não chegou ao lucro publicado (crédito mais duro, perda de cliente).
  const leituraContra = linha.analise?.veredito === 'armadilha' && linha.analise?.confianca !== 'baixa';
  const armadilha = contra.some((x) => x.forte) || (contra.length >= 2 && contra.length > favor.length) || (leituraContra && favor.length === 0);
  const lucro = armadilha ? 'cai' : contra.length > favor.length ? 'atencao' : favor.length > contra.length ? 'sobe' : 'estavel';

  const sens = linha.sensibilidade || null;
  const porPp = sens && fin(sens.juros?.beta) ? Math.exp(sens.juros.beta) - 1 : null;
  const por10 = sens && fin(sens.dolar?.beta) ? Math.exp(sens.dolar.beta * Math.log(1.1)) - 1 : null;
  const sensivel = fin(porPp) && porPp <= -par.jurosSensivel && (sens.juros.t ?? 0) <= -2;
  const leitura = linha.analise?.veredito || null;
  const dependeDoA = sensivel || (leitura === 'cenarioA' && fin(porPp) && porPp <= -par.jurosSensivel / 2);
  const ch = choques(mercado, regras.cenarios);
  const cenarios = sens ? { A: impacto(sens, ch.A), C: impacto(sens, ch.C) } : null;
  const caiNoC = !!(cenarios && fin(cenarios.C) && cenarios.C <= -par.quedaNoC);

  // ---- Veredito sugerido pelas regras (a equipe decide por cima, em `papeis`).
  let sugerido = null;
  const motivos = [];
  if (!fora.length && barateza != null) {
    if (barateza > -par.descontoMinimo) {
      sugerido = 'semDesconto';
      motivos.push(`Desconto composto de ${pctTexto(barateza)}: menos de ${pctTexto(-par.descontoMinimo).replace('-', '')} abaixo da própria história.`);
    } else if (armadilha) {
      sugerido = 'armadilha';
      motivos.push(`Barata (${pctTexto(barateza)}), mas o lucro aponta para baixo:`, ...contra.map((x) => x.texto));
    } else if ((dependeDoA && (leitura === 'cenarioA' || favor.length <= contra.length)) || favor.length < contra.length) {
      sugerido = 'cenarioA';
      motivos.push(dependeDoA
        ? `Barata (${pctTexto(barateza)}) e sem sinal de armadilha, mas ${fin(porPp) ? `cai ${(Math.abs(porPp) * 100).toFixed(1).replace('.', ',')}% a cada +1 ponto de juros` : 'depende dos juros'}: a reprecificação depende de a curva devolver.`
        : `Barata (${pctTexto(barateza)}), sem armadilha confirmada, mas o lucro ainda não confirma: fica na fila até o gatilho.`);
      if (contra.length) motivos.push(...contra.map((x) => `Atenção: ${x.texto}`));
    } else {
      sugerido = 'compra';
      const confirmada = favor.length > contra.length;
      motivos.push(`Barata (${pctTexto(barateza)}) e sem sinal de armadilha${confirmada ? (dependeDoA ? '; o lucro confirma, então não precisa do cenário A' : '; o lucro confirma') : '; não depende do cenário A'}.`);
      motivos.push(...favor.map((x) => x.texto));
      if (contra.length) motivos.push(...contra.map((x) => `Atenção: ${x.texto}`));
    }
  }
  const equipe = papel?.veredito || null;
  const veredito = equipe || sugerido;

  return {
    ticker: linha.ticker, nome: linha.nome, prefixo: linha.prefixo, setor: linha.setor, subsetor: linha.subsetor, segmento: linha.segmento,
    liquidez: linha.liquidez, preco: linha.preco, valorDeMercado: linha.valorDeMercado ?? null, grupo: { id: grupo.id, nome: grupo.nome }, regua,
    atual, rotuloAtual, mediana: medianaUsada, medianaManual, medianaOrigem: medianaManual ? (papel.medianaOrigem || 'mediana manual') : null,
    historia: hist, desconto, medidas, barateza, upside,
    plA: A?.pl ?? null, plB: B?.pl ?? null, plBc, corte, corteDe, casas: Math.max(A?.casas || 0, B?.casas || 0, cons?.casas || 0),
    projA: A, projB: B, pl12m: fin(linha.pl) && linha.pl > 0 ? linha.pl : null, pvp: linha.pvp ?? null, roe: linha.roe ?? null,
    evEbitda: linha.evEbitda ?? null, dy: linha.dy ?? null, divLiqEbitda: linha.divLiqEbitda ?? null,
    consenso: cons, revisoes: linha.sinais ? { alvo: linha.sinais.alvo, lucroAno: linha.sinais.lucroAno, lucroSeguinte: linha.sinais.lucroSeguinte, mudancas: linha.sinais.mudancas } : null,
    documentos: linha.sinais?.documentos || [], trimestre: linha.trimestre || null,
    sinais, lucro,
    sensibilidade: sens, juros: porPp, dolar: por10, sensivel, dependeDoA, cenarios, caiNoC,
    sugerido, motivos,
    equipe, equipeEm: equipe ? (papel.em || null) : null, equipeOrigem: equipe ? (papel.origem || papel.por || null) : null,
    veredito, divergente: !!(equipe && sugerido && equipe !== sugerido),
    leitura: linha.analise || null,
    retornos: linha.retornos || null,
    // Compatibilidade com a fase 1: o veredito escrito pela equipe e quando.
    vereditoEm: equipe ? (papel.em || null) : null, vereditoOrigem: equipe ? (papel.origem || papel.por || null) : null,
    fora, avisos,
  };
}

/**
 * O sistema inteiro: só papéis líquidos, separados por veredito (o da equipe vence o sugerido),
 * cada lista do maior desconto composto ao menor. Quem tem motivo para ficar de fora vai para
 * `fora`, com o motivo; nada some sem explicação.
 */
export function ranking(linhas, regras, opcoes = {}) {
  const par = regras.parametros;
  const liquidas = (linhas || []).filter((l) => (l.liquidez || 0) >= par.liquidezMinima);
  const avaliadas = liquidas.map((l) => avaliar(l, regras, opcoes));
  const porVeredito = Object.fromEntries(Object.keys(VEREDITOS).map((k) => [k, []]));
  const porRegua = { pl: [], pvp: [], evEbitda: [] };
  const fora = [];
  for (const a of avaliadas) {
    if (a.fora.length || a.barateza == null) { fora.push(a); continue; }
    porVeredito[a.veredito || 'semDesconto'].push(a);
    porRegua[a.regua].push(a);
  }
  const porDesconto = (x, y) => x.barateza - y.barateza;
  for (const k of Object.keys(porVeredito)) porVeredito[k].sort(porDesconto);
  for (const k of Object.keys(porRegua)) porRegua[k].sort((x, y) => x.desconto - y.desconto);
  fora.sort((x, y) => (x.fora[0]?.chave || '').localeCompare(y.fora[0]?.chave || '') || x.ticker.localeCompare(y.ticker));
  const naRegua = avaliadas.filter((a) => !a.fora.length && a.barateza != null);
  const baratas = naRegua.filter((a) => a.veredito !== 'semDesconto');
  const resumo = {
    naRegua: naRegua.length,
    liquidas: liquidas.length,
    descontoMediano: mediana(baratas.map((a) => a.barateza)),
    descontoMedianoPorVeredito: Object.fromEntries(Object.keys(VEREDITOS).map((k) => [k, mediana(porVeredito[k].map((a) => a.barateza))])),
    plBcMediano: mediana(baratas.map((a) => a.plBc)),
    medianaHistorica: mediana(baratas.filter((a) => a.regua === 'pl').map((a) => a.mediana)),
    vereditos: Object.fromEntries(Object.keys(VEREDITOS).map((k) => [k, porVeredito[k].length])),
    daEquipe: naRegua.filter((a) => a.equipe).length,
    divergentes: naRegua.filter((a) => a.divergente).length,
    comLeitura: avaliadas.filter((a) => a.leitura).length,
    cenario: cenarioVigente(opcoes.mercado, regras.cenarios),
  };
  return { porVeredito, porRegua, fora, todas: avaliadas, resumo };
}

// ------------------------------------------------------------------ registro

const pct = (v) => `${Math.round(v * 1000) / 10}%`.replace('.', ',');
const nivelTexto = (v, unidade) => (v == null ? 'como hoje' : unidade === 'di' ? `${String(v).replace('.', ',')}%` : `R$ ${String(v).replace('.', ',')}`);

/** Frases curtas do que mudou de uma versão para outra, para o histórico da tela. */
export function diferencasDeRegras(antes, depois) {
  const a = normalizarRegras(antes);
  const d = normalizarRegras(depois);
  const saida = [];
  for (const [k, v] of Object.entries(d.parametros)) if (a.parametros[k] !== v) saida.push(`${k}: ${a.parametros[k]} → ${v}`);
  if (a.cenarios.atual !== d.cenarios.atual) saida.push(`cenário vigente: ${a.cenarios.atual === 'auto' ? 'automático' : a.cenarios.atual} → ${d.cenarios.atual === 'auto' ? 'automático' : d.cenarios.atual}`);
  for (const k of ['A', 'B', 'C']) {
    if (a.cenarios[k].di !== d.cenarios[k].di) saida.push(`cenário ${k}: DI ${nivelTexto(a.cenarios[k].di, 'di')} → ${nivelTexto(d.cenarios[k].di, 'di')}`);
    if (a.cenarios[k].dolar !== d.cenarios[k].dolar) saida.push(`cenário ${k}: dólar ${nivelTexto(a.cenarios[k].dolar)} → ${nivelTexto(d.cenarios[k].dolar)}`);
  }
  const ga = Object.fromEntries(a.grupos.map((g) => [g.id, g]));
  for (const g of d.grupos) {
    const x = ga[g.id];
    if (!x) { saida.push(`grupo novo: ${g.nome}`); continue; }
    if (x.corte !== g.corte) saida.push(`${g.nome}: corte ${pct(x.corte)} → ${pct(g.corte)}`);
    if (x.regua !== g.regua) saida.push(`${g.nome}: régua ${REGUAS[x.regua].nome} → ${REGUAS[g.regua].nome}`);
    for (const k of Object.keys(MEDIDAS)) if ((x.pesos?.[k] || 0) !== (g.pesos?.[k] || 0)) saida.push(`${g.nome}: peso de ${MEDIDAS[k]} ${pct(x.pesos?.[k] || 0)} → ${pct(g.pesos?.[k] || 0)}`);
  }
  const tickers = new Set([...Object.keys(a.papeis), ...Object.keys(d.papeis)]);
  for (const t of [...tickers].sort()) {
    const x = a.papeis[t] || {};
    const y = d.papeis[t] || {};
    if (x.corte !== y.corte) saida.push(`${t}: corte ${x.corte == null ? 'do grupo' : pct(x.corte)} → ${y.corte == null ? 'do grupo' : pct(y.corte)}`);
    if (x.veredito !== y.veredito) saida.push(`${t}: ${VEREDITOS[x.veredito] || 'sem veredito'} → ${VEREDITOS[y.veredito] || 'sem veredito'}`);
    if (x.mediana !== y.mediana) saida.push(`${t}: mediana ${x.mediana == null ? 'calculada' : `${x.mediana}x`} → ${y.mediana == null ? 'calculada' : `${y.mediana}x`}`);
  }
  const fa = new Set(Object.keys(a.fora));
  const fd = new Set(Object.keys(d.fora));
  for (const t of fd) if (!fa.has(t)) saida.push(`${t} sai da régua: ${d.fora[t].motivo}`);
  for (const t of fa) if (!fd.has(t)) saida.push(`${t} volta à régua`);
  return saida;
}
