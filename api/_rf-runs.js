// Leitura dos runs de renda fixa que o Corleta guarda na pasta "Runs de Crédito" do Drive (Originais/AAAA-MM/):
// Safra Wealth (bancários de terceiros, emissões do Safra, crédito privado em PDF), Ágora Wealth (bancários e
// prateleira de crédito privado) e o semanal do BTG transcrito à mão. Porte do `_sistema/parse_runs.py` dele, com o
// MESMO esquema de colunas (snake_case, como o CSV que ele gera), para os dois se conferirem um contra o outro.
//
// PURO: recebe as abas já lidas (`abasDoXlsx`), o texto do PDF ou do CSV, e devolve linhas. Quem lê o disco é o
// scripts/rf-runs.mjs. O run é material de USO INTERNO dos distribuidores: nada daqui vai para o site público, para
// documento de cliente ou para o repositório.
//
// Convenção da coluna `taxa` (a do Corleta): sempre em pontos percentuais, lida pelo `indexador`.
//   %CDI 107.5 = 107,5% do CDI · CDI+ 1.30 = CDI + 1,30% · IPCA+ 7.33 = IPCA + 7,33% · Pré 14.38 = 14,38% a.a.
// No BTG, `taxa` é a MÁXIMA do material (a cheia ao cliente, comparável às outras); a sugerida, com o ROA do canal
// embutido, vai em `taxa_sugerida`, e (máxima - sugerida) x duration dá o ROA.

export const COLUNAS = ['data_run', 'distribuidor', 'categoria', 'produto', 'emissor', 'ativo', 'codigo', 'setor', 'indexador',
  'taxa', 'taxa_eq_cdb', 'taxa_sugerida', 'roa', 'isento_ir', 'rating', 'vencimento', 'prazo_dias', 'prazo_texto', 'duration',
  'aplicacao_minima', 'estoque', 'publico', 'finalidade', 'fluxo', 'arquivo'];

export const ISENTOS = new Set(['LCA', 'LCI', 'LIG', 'CRI', 'CRA', 'LCD']);
const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const fin = Number.isFinite;

const linha = (campos) => Object.fromEntries(COLUNAS.map((c) => [c, campos[c] ?? null]));
const num = (v) => { const t = String(v ?? '').trim(); if (!t) return null; const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return fin(n) ? n : null; };
const r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);
const texto = (v) => { const t = String(v ?? '').trim(); return t || null; };

/** Indexador da fonte -> %CDI, CDI+, IPCA+, Pré (a regra `norm_idx` do Corleta). */
export function normIdx(bruto) {
  const r = String(bruto ?? '').trim().toUpperCase().replace('PÓS', 'POS');
  if (['CDI', 'POS', '%CDI', 'DI'].includes(r)) return '%CDI';
  if (['CDI+', 'DI+'].includes(r)) return 'CDI+';
  if (r.startsWith('IPCA')) return 'IPCA+';
  if (['PRE', 'PRÉ', 'PREFIXADO'].includes(r)) return 'Pré';
  return texto(bruto);
}

/** Prazo escrito ("2 anos", "18 meses", "Liquidez diária") -> dias, com mês de 30 e ano de 365, como na fonte. */
export function prazoDias(t) {
  const s = String(t ?? '').toLowerCase();
  if (s.includes('liquidez')) return 1;
  const m = /^(\d+(?:[.,]\d+)?)\s*(dia|mes|mês|meses|ano|anos)/.exec(s);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return redondoPar(m[2].startsWith('dia') ? n : m[2].startsWith('m') ? n * 30 : n * 365);
}

/** Meio para o par, como o round() do Python do Corleta: "2,5 anos" = 912,5 dias vira 912 (Math.round daria 913). */
function redondoPar(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

const somaDias = (iso, dias) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Data de célula: número de série do Excel (dias desde 30/12/1899), "15/09/2039" ou ISO. */
export function dataDaCelula(v) {
  const t = String(v ?? '').trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const n = Number(t);
  if (fin(n) && n > 20000 && n < 80000) return somaDias('1899-12-30', Math.floor(n));
  return null;
}

const chave = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Linhas depois do cabeçalho: a primeira linha que tem `primeira` numa célula vira o cabeçalho, e cada linha seguinte
 * vira objeto com as chaves normalizadas (sem acento, minúsculas, espaço simples): "Taxa de \nPrateleira" é
 * "taxa de prateleira".
 */
export function linhasDepoisDoCabecalho(linhas, primeira) {
  const alvo = chave(primeira);
  const i = (linhas || []).findIndex((l) => l.some((c) => chave(c) === alvo));
  if (i < 0) return [];
  const cab = linhas[i].map(chave);
  return linhas.slice(i + 1).map((l) => Object.fromEntries(cab.map((k, j) => [k, l[j] ?? ''])));
}

const abaPorNome = (abas, nome) => abas.find((a) => chave(a.nome) === chave(nome)) || null;

// ---------------------------------------------------------------- Safra

/** safra_*_bancarios_terceiros.xlsx (aba de primários): CDB, LCA, LCI de terceiros. */
export function lerSafraTerceiros(abas, data, arquivo) {
  const out = [];
  for (const x of linhasDepoisDoCabecalho(abas[0]?.linhas, 'Mercadoria')) {
    const taxa = num(x['taxa a.a']);
    if (!texto(x.mercadoria) || !fin(taxa)) continue;
    const prod = x.mercadoria.trim();
    out.push(linha({
      data_run: data, distribuidor: 'Safra', categoria: 'Bancário', produto: prod, emissor: texto(x.emissor), ativo: `${prod} ${x.emissor}`,
      indexador: normIdx(x.indexador), taxa, isento_ir: ISENTOS.has(prod) ? 'Sim' : 'Não', rating: texto(x.rating),
      vencimento: dataDaCelula(x.vencimento), prazo_dias: num(x.dc), estoque: num(x['disponivel (r$)']), finalidade: 'Primário (terceiros)', arquivo,
    }));
  }
  return out;
}

/** safra_*_bancarios_safra.xlsx (prateleira de emissões próprias). Mínimos da fonte: LF 50 mil, LCA 5 mil. */
export function lerSafraProprio(abas, data, arquivo) {
  const out = [];
  for (const x of linhasDepoisDoCabecalho(abas[0]?.linhas, 'Produto')) {
    const taxa = num(x.taxa);
    if (!texto(x.produto) || !fin(taxa)) continue;
    const prod = x.produto.trim();
    out.push(linha({
      data_run: data, distribuidor: 'Safra', categoria: 'Bancário', produto: prod, emissor: 'SAFRA', ativo: `${prod} SAFRA`,
      indexador: normIdx(x.indexador), taxa: r4(taxa), isento_ir: ISENTOS.has(prod) ? 'Sim' : 'Não',
      vencimento: dataDaCelula(x.vencimento), prazo_dias: num(x.dc), prazo_texto: `Carência: ${x['carencia'] || ''}`.trim(),
      aplicacao_minima: { LF: 50000, LCA: 5000 }[prod] ?? null, finalidade: 'Emissão própria', arquivo,
    }));
  }
  return out;
}

const SECAO_IDX = { '%CDI Isento': '%CDI', 'DI+ Isento': 'CDI+', 'PRE Isento': 'Pré', 'IPCA Isento': 'IPCA+' };
const FINALIDADE = '(Performance|Consist[eê]ncia|Diversifica[cç][aã]o|Radar|N/D)';
// Finalidade, ticker, o meio (nome, setor e às vezes o índice), estoque, taxa, vencimento, duration e o fluxo.
// Espaço simples ou múltiplo: o texto vem de api/_pdf-texto.js (dois espaços entre colunas), não do pdftotext -layout do Corleta.
const LINHA_CP = new RegExp(`^${FINALIDADE}\\s+(\\S+)\\s+(.+?)\\s+([\\d.,]+[KM]?)\\s+([+-]{0,2}\\d+,\\d+)%\\s+(\\d{2})\\.(\\w{3})\\.(\\d{4})\\s+(\\d+,\\d+)\\s*(.*)$`, 'i');
const INDICES_NO_MEIO = ['IPCA', 'DI+', '%CDI', 'PRE', 'CDI'];

/** O meio da linha: nome até o ano do vencimento ("CRA BRF 2029"), depois o setor e, em algumas seções, o índice. */
function partirMeio(meio) {
  const m = /^(.*?\b(?:19|20)\d{2})\b\s*(.*)$/.exec(meio.trim());
  let nome = m ? m[1].trim() : meio.trim();
  let resto = m ? m[2].trim() : '';
  let indice = null;
  for (const i of INDICES_NO_MEIO) {
    if (resto === i) { indice = i; resto = ''; break; }
    if (resto.endsWith(` ${i}`)) { indice = i; resto = resto.slice(0, -(i.length + 1)).trim(); break; }
  }
  if (!m) nome = meio.trim();
  return { nome, setor: resto || null, indice };
}

/**
 * safra_*_credito_privado.pdf, já em texto. Cada seção ("◆ IPCA Isento 97 ativos") traz quantos ativos tem, e isso é a
 * conferência: seção que não fecha vai para `avisos`, nunca some em silêncio. CFF cetipado não tem taxa nem
 * finalidade e fica de fora (como no parser do Corleta).
 */
export function lerSafraCreditoPrivado(textoPdf, data, arquivo) {
  const linhas = [];
  const secoes = [];
  let sec = null;
  for (const bruta of String(textoPdf || '').split(/\r?\n/)) {
    const s = bruta.replace(/\s+/g, ' ').trim();
    const cab = /^◆\s*(.+?)\s+(\d+)\s+ativos?$/i.exec(s);
    if (cab) { sec = { nome: cab[1].trim(), esperado: Number(cab[2]), lidos: 0 }; secoes.push(sec); continue; }
    const m = LINHA_CP.exec(s);
    if (!m || !sec) continue;
    const [, finalidade, ticker, meio, estoque, taxaTxt, dd, mes, ano, dur, fluxo] = m;
    const { nome, setor, indice } = partirMeio(meio);
    const prod = nome.split(' ')[0].toUpperCase();
    const idx = SECAO_IDX[sec.nome] || (indice ? normIdx(indice) : null);
    const isento = sec.nome === 'Tributados' ? 'Não' : (/Isento/i.test(sec.nome) || ISENTOS.has(prod)) ? 'Sim' : 'n/d';
    const mesN = MESES[mes.toLowerCase()];
    const venc = mesN ? `${ano}-${String(mesN).padStart(2, '0')}-${dd}` : null;
    sec.lidos += 1;
    linhas.push(linha({
      data_run: data, distribuidor: 'Safra', categoria: 'Crédito Privado', produto: prod,
      emissor: nome.replace(/^(CRI|CRA|DEB|CFF|CPR F)\s+/i, '').replace(/\s+\d{4}$/, '').trim(),
      ativo: nome, codigo: ticker, setor, indexador: idx, taxa: num(taxaTxt.replace(/^\+-?/, (x) => (x.includes('-') ? '-' : ''))),
      isento_ir: isento, vencimento: venc, prazo_dias: venc ? diasEntre(data, venc) : null, duration: num(dur),
      estoque, finalidade, fluxo: texto(fluxo), prazo_texto: `Seção: ${sec.nome}`, arquivo,
    }));
  }
  const avisos = secoes.filter((x) => !/CFF/i.test(x.nome) && x.lidos !== x.esperado)
    .map((x) => `${arquivo}: a seção "${x.nome}" diz ${x.esperado} ativos e foram lidos ${x.lidos}`);
  if (!secoes.length) avisos.push(`${arquivo}: nenhuma seção encontrada no texto do PDF`);
  return { linhas, avisos, secoes };
}

// ---------------------------------------------------------------- Ágora

/** agora_*_bancarios.xlsx, aba "Todos". Taxa em fração na fonte (1,075 = 107,5% do CDI). */
export function lerAgoraBancarios(abas, data, arquivo) {
  const out = [];
  const avisos = [];
  const aba = abaPorNome(abas, 'Todos') || abas[0];
  for (const x of linhasDepoisDoCabecalho(aba?.linhas, 'Emissor')) {
    const t = num(x.taxa);
    if (!texto(x.emissor) || !fin(t)) continue;
    const idx = normIdx(x.indexador);
    // Erro de digitação na origem: -1,08 em vez de 1,08 (LCA do Banco CCB em novembro de 2026).
    if (idx === '%CDI' && t <= 0) { avisos.push(`${arquivo}: taxa inválida (${t}) em ${x.emissor} ${x.ativo} ${x.prazo}, descartada`); continue; }
    const eq = num(x['taxa eq. cdb']);
    const prod = String(x.ativo || '').trim();
    out.push(linha({
      data_run: data, distribuidor: 'Ágora', categoria: 'Bancário', produto: prod, emissor: x.emissor.trim(), ativo: `${prod} ${x.emissor.trim()}`,
      indexador: idx, taxa: r4(t * 100), taxa_eq_cdb: fin(eq) ? r4(eq * 100) : null,
      isento_ir: chave(x.classe).startsWith('isent') ? 'Sim' : 'Não', rating: texto(x.rating),
      prazo_texto: texto(x.prazo), prazo_dias: prazoDias(x.prazo), aplicacao_minima: num(x['investimento minimo']),
      fluxo: texto(x.cupom), finalidade: `FGC: ${x.fgc || ''}`.trim(), arquivo,
    }));
  }
  return { linhas: out, avisos };
}

/** agora_*_credito_privado.xlsx, primeira aba. Taxa e equivalente em fração; o código Cetip vem da fonte. */
export function lerAgoraCreditoPrivado(abas, data, arquivo) {
  const out = [];
  for (const x of linhasDepoisDoCabecalho(abas[0]?.linhas, 'Ativo')) {
    const t = num(x['taxa de prateleira']);
    const nome = texto(x.ativo);
    if (!nome || !fin(t)) continue;
    const eq = num(x['taxa eq. cdb']);
    const venc = dataDaCelula(x.vencimento);
    const prod = nome.split(' ')[0].toUpperCase();
    const minimo = num(x['apl. minima']);
    out.push(linha({
      data_run: data, distribuidor: 'Ágora', categoria: 'Crédito Privado', produto: prod,
      emissor: nome.replace(/^(CRI|CRA|DEB)\s+/i, '').replace(/\s+-\s+\w{3}\/\d{4}$/, '').trim(),
      ativo: nome, codigo: texto(x['cod. cetip']), setor: texto(x.setor), indexador: normIdx(x.indexador), taxa: r4(t * 100),
      taxa_eq_cdb: fin(eq) ? r4(eq * 100) : null, isento_ir: chave(x.ir).startsWith('isent') ? 'Sim' : 'Não', rating: texto(x.rating),
      vencimento: venc, prazo_dias: venc ? diasEntre(data, venc) : null, duration: num(x.duration),
      aplicacao_minima: fin(minimo) ? Math.round(minimo * 100) / 100 : null, estoque: texto(x['estoque de abertura']),
      publico: texto(x.publico), fluxo: `J: ${x['fluxo de juros'] || ''} | A: ${x.amortizacao || ''}`, arquivo,
    }));
  }
  return out;
}

// ---------------------------------------------------------------- BTG

/** btg_*_semanal.csv, separado por ";", transcrito à mão das páginas de renda fixa do PDF semanal. */
export function lerBtgSemanal(csv, data, arquivo) {
  const linhas = String(csv || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return [];
  const cab = linhas[0].split(';').map((c) => c.trim());
  const out = [];
  for (const l of linhas.slice(1)) {
    const v = l.split(';');
    const x = Object.fromEntries(cab.map((k, i) => [k, (v[i] ?? '').trim()]));
    const tmax = num(x.taxa_maxima);
    if (!x.ativo || !fin(tmax)) continue;
    const venc = /^\d{4}-\d{2}-\d{2}$/.test(x.vencimento) ? x.vencimento : null;
    const pd = num(x.prazo_dias);
    out.push(linha({
      data_run: data, distribuidor: 'BTG', categoria: x.categoria, produto: x.produto, emissor: x.emissor, ativo: x.ativo,
      codigo: texto(x.codigo), setor: texto(x.setor), indexador: normIdx(x.indexador), taxa: tmax, taxa_sugerida: num(x.taxa_sugerida),
      roa: num(x.roa), isento_ir: texto(x.isento_ir) || 'n/d', rating: texto(x.rating), vencimento: venc,
      prazo_dias: fin(pd) ? Math.round(pd) : venc ? diasEntre(data, venc) : prazoDias(x.prazo_texto),
      prazo_texto: texto(x.prazo_texto), duration: num(x.duration), aplicacao_minima: num(x.aplicacao_minima),
      fluxo: texto(x.fluxo), finalidade: texto(x.finalidade) || 'Semanal BTG', arquivo,
    }));
  }
  return out;
}

/** Nome do arquivo da pasta -> distribuidor, data e tipo ("safra_2026-11-19_credito_privado.pdf"). */
export function tipoDoArquivo(nome) {
  const m = /^(safra|agora|btg)_(\d{4}-\d{2}-\d{2})_(.+)$/.exec(String(nome || ''));
  if (!m) return null;
  const tipos = ['bancarios_terceiros.xlsx', 'bancarios_safra.xlsx', 'credito_privado.pdf', 'bancarios.xlsx', 'credito_privado.xlsx', 'semanal.csv'];
  return tipos.includes(m[3]) ? { fonte: m[1], data: m[2], tipo: m[3] } : null;
}
