// Regras do ranking "Mais baratas contra a própria história" (tela #/valor).
//
// PURO e compartilhado: a tela aplica, o servidor valida e guarda (api/_valor-regras.js) e os
// testes conferem a mesma conta. Os números de cada empresa vêm prontos do universo
// (`linha.valor`, api/_valor.js); aqui só se decide a régua, o corte, quem fica de fora e a
// ordem. Mudar um corte não refaz o universo.
//
// O ponto de partida é o estudo "As 34 ações e BDRs mais baratas contra a própria história"
// (GTF Research, 12/11/2026): P/L projetado contra a mediana do P/L de fim de 2021 a 2025, corte
// no lucro do ano seguinte por tipo de empresa, régua própria para bancos (P/VP) e commodities
// (EV/EBITDA) e a lista do que fica de fora porque a comparação engana. Os cortes e vereditos dos
// papéis do estudo entram como regra de papel, com a data e a origem; o resto vem do grupo.

export const VEREDITOS = {
  compra: 'Compra',
  cenarioA: 'Cenário A',
  armadilha: 'Armadilha',
};

/** Régua de cada grupo. `campo` é o da história de fim de exercício (api/_valor.js). */
export const REGUAS = {
  pl: { nome: 'P/L', campo: 'pl' },
  pvp: { nome: 'P/VP', campo: 'pvp' },
  evEbitda: { nome: 'EV/EBITDA', campo: 'evEbitda' },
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
  liquidezMinima: 1_000_000,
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
  { id: 'utilidades', nome: 'Utilidade pública', regua: 'pl', corte: 0, casa: { setor: ['Utilidade Pública'] } },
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
    versao: 1,
    parametros: { ...PARAMETROS_PADRAO },
    grupos: GRUPOS_PADRAO.map((g) => ({ ...g, casa: g.casa ? JSON.parse(JSON.stringify(g.casa)) : null })),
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

/**
 * Regras como vieram do banco ou do pedido, limpas. Campo inválido volta ao padrão em vez de
 * derrubar a tela; quem grava recebe o erro antes (`errosDasRegras`).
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
    .map((g) => ({
      id: texto(g.id, 40),
      nome: texto(g.nome, 60) || g.id,
      regua: REGUAS[g.regua] ? g.regua : 'pl',
      corte: corteValido(g.corte) ?? 0,
      casa: g.casa && typeof g.casa === 'object'
        ? Object.fromEntries(['setor', 'subsetor', 'segmento', 'tickers'].filter((k) => Array.isArray(g.casa[k])).map((k) => [k, g.casa[k].map((x) => texto(x, 80)).filter(Boolean)]))
        : null,
    }));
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
  return { versao: 1, parametros: par, grupos, papeis, fora };
}

/** Erros que impedem gravar: o pedido é recusado com a lista, nada é corrigido em silêncio. */
export function errosDasRegras(bruta) {
  const erros = [];
  if (!bruta || typeof bruta !== 'object') return ['Regras vazias.'];
  for (const g of bruta.grupos || []) {
    if (corteValido(g?.corte) == null) erros.push(`Corte do grupo ${g?.nome || g?.id}: use um número de 0% a 89%.`);
    if (g?.regua && !REGUAS[g.regua]) erros.push(`Régua do grupo ${g?.nome || g?.id} não existe.`);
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

/** P/L do ano com o lucro por ação mediano das casas e o preço do dia. */
function plProjetado(linha, ano) {
  const pj = (linha.proj || []).find((x) => x.ano === ano);
  if (!pj || !fin(pj.eps) || pj.eps <= 0 || !fin(linha.preco) || linha.preco <= 0) return null;
  return { pl: linha.preco / pj.eps, eps: pj.eps, casas: pj.casas, porCasa: pj.porCasa || [] };
}

/**
 * Tudo o que a tela mostra de uma empresa, com as regras aplicadas.
 *
 * `base` escolhe o P/L que mede o desconto na régua de P/L: 'A' (ano corrente, o "P/L 2026E" do
 * estudo, que é o padrão dele), 'Bc' (ano seguinte com corte) ou '12m' (lucro dos últimos 12
 * meses, que cobre também quem as casas não projetam).
 */
export function avaliar(linha, regras, { anoCorrente = new Date().getFullYear(), base = 'A' } = {}) {
  const par = regras.parametros;
  const grupo = grupoDe(linha, regras);
  const papel = regras.papeis?.[linha.ticker] || null;
  const regua = grupo.regua;
  const hist = historiaDaRegua(linha, regua, par);

  const A = plProjetado(linha, anoCorrente);
  const B = plProjetado(linha, anoCorrente + 1);
  const corte = papel?.corte ?? grupo.corte;
  const corteDe = papel?.corte != null ? 'papel' : 'grupo';
  const plBc = B ? B.pl / (1 - corte) : null;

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
    if (base === '12m') { atual = fin(linha.pl) && linha.pl > 0 ? linha.pl : null; rotuloAtual = 'P/L 12 meses'; }
    else if (base === 'Bc') { atual = plBc; rotuloAtual = `P/L ${anoCorrente + 1}E com corte`; }
    else { atual = A?.pl ?? null; rotuloAtual = `P/L ${anoCorrente}E`; }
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

  if (!medianaManual && hist.validos.length < par.anosMinimos) {
    const quantos = hist.validos.length;
    fora.push({ chave: 'semHistoria', texto: `${quantos === 0 ? 'Nenhum exercício' : quantos === 1 ? 'Só 1 exercício' : `Só ${quantos} exercícios`} com ${REGUAS[regua].nome} positivo${regua === 'pl' ? ` abaixo de ${par.tetoPl}x` : ''} de ${hist.primeiro ?? '–'} a ${hist.ultimo ?? '–'}: pouca história para comparar.` });
  }
  if (regua === 'pl' && fin(linha.lucro12m) && linha.lucro12m <= 0 && base !== '12m') {
    fora.push({ chave: 'prejuizo', texto: 'Prejuízo nos últimos 12 meses.' });
  }
  if (regua === 'pl' && !medianaManual && fin(linha.lucro12m) && fin(hist.lucroMediano) && hist.lucroMediano > 0
    && linha.lucro12m / hist.lucroMediano > par.lucroContraHistoria) {
    const x = linha.lucro12m / hist.lucroMediano;
    avisos.push(`Lucro de 12 meses ${x.toFixed(1).replace('.', ',')} vezes a mediana do lucro de ${hist.primeiro}-${hist.ultimo}: confira se a mediana não foi feita com lucro baixo.`);
  }
  const prejuizos = hist.anos.filter((a) => fin(a.lucro) && a.lucro <= 0).map((a) => a.ano);
  if (regua === 'pl' && prejuizos.length) avisos.push(`Prejuízo em ${prejuizos.join(', ')}: a mediana usa só os anos com lucro.`);
  if (linha.distorcaoLucro) avisos.push('Um trimestre responde por boa parte do lucro de 12 meses.');
  if (papel?.nota) avisos.push(papel.nota);

  const desconto = fin(atual) && fin(medianaUsada) && medianaUsada > 0 ? atual / medianaUsada - 1 : null;
  return {
    ticker: linha.ticker, nome: linha.nome, prefixo: linha.prefixo, setor: linha.setor, subsetor: linha.subsetor, segmento: linha.segmento,
    liquidez: linha.liquidez, grupo: { id: grupo.id, nome: grupo.nome }, regua,
    atual, rotuloAtual, mediana: medianaUsada, medianaManual, medianaOrigem: medianaManual ? (papel.medianaOrigem || 'mediana manual') : null,
    historia: hist, desconto,
    plA: A?.pl ?? null, plB: B?.pl ?? null, plBc, corte, corteDe, casas: Math.max(A?.casas || 0, B?.casas || 0),
    projA: A, projB: B, pl12m: fin(linha.pl) && linha.pl > 0 ? linha.pl : null, pvp: linha.pvp ?? null, roe: linha.roe ?? null,
    evEbitda: linha.evEbitda ?? null,
    veredito: papel?.veredito || null, vereditoEm: papel?.veredito ? (papel.em || null) : null, vereditoOrigem: papel?.veredito ? (papel.origem || papel.por || null) : null,
    fora, avisos,
  };
}

/**
 * O ranking inteiro: só papéis líquidos, cada régua em ordem de desconto (o maior primeiro).
 * Quem tem motivo para ficar de fora vai para `fora`, com o motivo; nada some sem explicação.
 */
export function ranking(linhas, regras, opcoes = {}) {
  const par = regras.parametros;
  const liquidas = (linhas || []).filter((l) => (l.liquidez || 0) >= par.liquidezMinima);
  const avaliadas = liquidas.map((l) => avaliar(l, regras, opcoes));
  const porRegua = { pl: [], pvp: [], evEbitda: [] };
  const fora = [];
  for (const a of avaliadas) {
    if (a.fora.length || a.desconto == null) fora.push(a);
    else porRegua[a.regua].push(a);
  }
  for (const k of Object.keys(porRegua)) porRegua[k].sort((x, y) => x.desconto - y.desconto);
  fora.sort((x, y) => (x.fora[0]?.chave || '').localeCompare(y.fora[0]?.chave || '') || x.ticker.localeCompare(y.ticker));
  const pl = porRegua.pl;
  const resumo = {
    naRegua: pl.length,
    descontoMediano: mediana(pl.map((a) => a.desconto)),
    plBcMediano: mediana(pl.map((a) => a.plBc)),
    medianaHistorica: mediana(pl.map((a) => a.mediana)),
    vereditos: Object.fromEntries(Object.keys(VEREDITOS).map((v) => [v, avaliadas.filter((a) => a.veredito === v).length])),
    liquidas: liquidas.length,
  };
  return { porRegua, fora, resumo };
}

// ------------------------------------------------------------------ registro

const pct = (v) => `${Math.round(v * 1000) / 10}%`.replace('.', ',');

/** Frases curtas do que mudou de uma versão para outra, para o histórico da tela. */
export function diferencasDeRegras(antes, depois) {
  const a = normalizarRegras(antes);
  const d = normalizarRegras(depois);
  const saida = [];
  for (const [k, v] of Object.entries(d.parametros)) if (a.parametros[k] !== v) saida.push(`${k}: ${a.parametros[k]} → ${v}`);
  const ga = Object.fromEntries(a.grupos.map((g) => [g.id, g]));
  for (const g of d.grupos) {
    const x = ga[g.id];
    if (!x) { saida.push(`grupo novo: ${g.nome}`); continue; }
    if (x.corte !== g.corte) saida.push(`${g.nome}: corte ${pct(x.corte)} → ${pct(g.corte)}`);
    if (x.regua !== g.regua) saida.push(`${g.nome}: régua ${REGUAS[x.regua].nome} → ${REGUAS[g.regua].nome}`);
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
