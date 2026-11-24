// FIIs do site público (research/fii.js: #/fii e #/fii/<TICKER>), refeitos toda noite. Pedido do dono, 24/11/2026:
// "crie também uma sessão completa de FIIs. Com análise. Como tem em ações, como funds explorer."
//
//   npm run fii:dados                     grava historico/fii/ (lista.json e um arquivo por fundo)
//   FII_SAIDA=<pasta> npm run fii:dados   ensaio: grava em outra pasta (as rodadas do site sobem historico/)
//   FII_SEM_REDE=1                        não baixa nada: só os zips da CVM que já estão em cache/
//
// QUEM ENTRA: os FIIs (código BDI 12 do COTAHIST, cache/consolidador-tipos.json) com série de preço no site
// (historico/precos/), que são os que giram pelo menos uns R$ 100 mil por dia na mediana de 2026 (144 em 24/11/2026,
// conferido contra o COTAHIST do ano: nenhum FII acima desse giro fica de fora). Fiagro e FI-Infra ficam para depois.
//
// FONTES, uma por pedaço, e nenhuma consulta à B3 por fundo (ela corta o IP depois de algumas centenas):
// - Preço, giro e retorno: historico/precos e historico/velas (COTAHIST, ajustados por evento), e o preço BRUTO do
//   cache/historico-precos.json para o P/VP de cada mês: o valor patrimonial da CVM está na cota da época.
// - Rendimentos: os do historico/consolidador.json (Fundamentus, B3 e FundosNet, na escala de hoje), os mesmos da
//   Minha Carteira. Restituição de capital fica fora do yield.
// - O fundo: os informes da CVM (dados.cvm.gov.br/dados/FII/DOC), guardados em cache/cvm_fii_mensal_<ano>.zip e
//   cache/cvm_fii_trimestral_<ano>.zip. O MENSAL dá patrimônio, valor patrimonial da cota, cotistas, taxa de
//   administração, composição do ativo e o cadastro; o TRIMESTRAL, a lista de imóveis com área, vacância,
//   inadimplência e a fatia da receita. O ano corrente é rebaixado com mais de 20 horas; os anteriores, uma vez.
//
// O CASAMENTO CÓDIGO -> CNPJ é pelo ISIN do COTAHIST contra o Codigo_ISIN do informe: o exato; sem ele, o prefixo
// BR<código>CTF quando aponta para um CNPJ só (fundo que mudou a série do ISIN numa emissão: RZLC11, BTCI11, SMRE11);
// sem os dois, a tabela CNPJ_A_MAO, escrita e conferida à mão (fundo que trocou de código e a CVM ainda tem o ISIN
// antigo). Nunca por nome parecido.
//
// O TIPO sai da composição do ativo, que é fato do informe, e não do "Segmento de atuação" que o fundo declara: em
// 24/11/2026, 100 dos 134 declaravam "Multicategoria" ou "Outros", e o MXRF11, de recebíveis, declarava "Logística".
// Tijolo, papel ou fundo de fundos com 60% ou mais do investido nisso; senão, híbrido. O segmento do tijolo é o
// declarado quando ele é específico (Logística, Shoppings, Escritórios...); quando é genérico, o dos imóveis do
// trimestral pelo nome, com 70% ou mais da área; senão, "Diversos".
//
// As contas são funções sem rede, testadas em tests/fii-dados.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.FII_SAIDA ? path.resolve(process.env.FII_SAIDA) : path.join(RAIZ, 'historico', 'fii');
const SEM_REDE = process.env.FII_SEM_REDE === '1';
const DESDE_CVM = 2016;
const DIAS_12M = 365;

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c) => (fin(x) ? Number(x.toFixed(c)) : null);
const lerJson = (f, padrao = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } };
const dia = (d) => Date.parse(`${d}T12:00:00Z`);
const menosDias = (d, n) => new Date(dia(d) - n * 864e5).toISOString().slice(0, 10);
const mediana = (arr) => { const a = arr.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/*
 * Fundos que trocaram de código e cujo informe na CVM ainda leva o ISIN do código antigo. Cada linha foi conferida
 * em 24/11/2026: o nome do fundo na B3 (lista de fundos listados) e na CVM, e o valor patrimonial da cota perto do
 * preço do código novo.
 */
export const CNPJ_A_MAO = {
  PMLL11: '26.499.833/0001-32', // Pátria Malls, era MALL11 (ISIN BRMALLCTF007) · VP 118,73, preço 97,18
  PCIP11: '28.729.197/0001-13', // Pátria Crédito Imobiliário Índice de Preços, era CVBI11 · VP 93,46, preço 66,05
  PSEC11: '35.507.457/0001-71', // Pátria Securities, era RVBI11 · VP 69,92, preço 42,44
  TVRI11: '14.410.722/0001-29', // Tivio Renda Imobiliária, era BBPO11 · VP 100,19, preço 78,52
  FIIP11: '08.696.175/0001-97', // RB Capital Renda I (o informe traz o ISIN BRHUSCCTF009) · VP 200,50, preço 139,99
};

// ------------------------------------------------------------------ leitura dos informes da CVM

/** CSV da CVM (latin1, ";"), com os nomes de coluna de antes e de depois da Resolução 175 num só: CNPJ_Fundo_Classe
 * vira CNPJ_Fundo, Nome_Fundo_Classe vira Nome_Fundo. */
export function lerCsvCvm(texto) {
  const linhas = String(texto || '').split(/\r?\n/).filter((l) => l.length);
  if (!linhas.length) return [];
  const cab = linhas[0].split(';').map((c) => c.trim().replace(/_Classe$/, ''));
  return linhas.slice(1).map((l) => {
    const v = l.split(';');
    const o = {};
    for (let i = 0; i < cab.length; i++) o[cab[i]] = (v[i] ?? '').trim();
    return o;
  });
}
const num = (s) => { if (s == null || s === '') return null; const x = Number(String(s).replace(',', '.')); return Number.isFinite(x) ? x : null; };
/** "2026-10-01" (o informe de outubro) -> "2026-10". */
export const mesDe = (dataRef) => String(dataRef || '').slice(0, 7);
/** O último dia de um mês "AAAA-MM". */
export const fimDoMes = (m) => { const [a, mm] = m.split('-').map(Number); return new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10); };

/** Uma linha por CNPJ e mês, a da maior versão (o fundo reenvia o informe; vale o último envio). */
export function ultimaVersao(linhas, chave = (x) => `${x.CNPJ_Fundo}|${mesDe(x.Data_Referencia)}`) {
  const m = new Map();
  for (const x of linhas) {
    const k = chave(x);
    const a = m.get(k);
    if (!a || (Number(x.Versao) || 0) >= (Number(a.Versao) || 0)) m.set(k, x);
  }
  return [...m.values()];
}

function lerZip(zip, nome) {
  const r = spawnSync('unzip', ['-p', zip, nome], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout?.length) return [];
  return lerCsvCvm(new TextDecoder('latin1').decode(r.stdout));
}
const listaDoZip = (zip) => { const r = spawnSync('unzip', ['-Z1', zip]); return r.status === 0 ? r.stdout.toString().trim().split('\n') : []; };

// ------------------------------------------------------------------ o fundo

const IMOVEIS = ['Direitos_Bens_Imoveis', 'Acoes_Sociedades_Atividades_FII', 'Cotas_Sociedades_Atividades_FII'];
const PAPEL = ['CRI', 'CRI_CRA', 'LCI', 'LCI_LCA', 'LIG', 'Letras_Hipotecarias', 'Debentures', 'Cedulas_Debentures', 'Notas_Promissorias', 'Certificados_Deposito_Valores_Mobiliarios'];
const DESENVOLVIMENTO = ['Terrenos', 'Imoveis_Renda_Construcao', 'Imoveis_Venda_Acabados', 'Imoveis_Venda_Construcao'];
export const ROTULO_TIPO = { tijolo: 'Tijolo', papel: 'Papel', fof: 'Fundo de fundos', hibrido: 'Híbrido', desenv: 'Desenvolvimento' };

/**
 * Tipo e composição pela linha do ativo do informe mensal. As fatias são do investido (sem o caixa e os valores a
 * receber); o caixa vai à parte, sobre o investido mais o caixa. Desenvolvimento: tijolo com metade ou mais dos imóveis
 * em terreno, obra ou imóvel para venda.
 */
export function classificar(a) {
  if (!a) return null;
  const v = (k) => num(a[k]) || 0;
  const soma = (ks) => ks.reduce((s, k) => s + v(k), 0);
  const total = v('Total_Investido');
  if (!(total > 0)) return null;
  const imoveis = soma(IMOVEIS); const papel = soma(PAPEL); const fii = v('FII');
  const caixa = v('Total_Necessidades_Liquidez');
  const outros = Math.max(0, total - imoveis - papel - fii);
  const f = (x) => rd(Math.max(0, x) / total, 4);
  const mix = { imoveis: f(imoveis), papel: f(papel), fii: f(fii), outros: f(outros), caixa: rd(caixa > 0 ? caixa / (total + caixa) : 0, 4) };
  let tipo = 'hibrido';
  if (imoveis / total >= 0.6) tipo = soma(DESENVOLVIMENTO) / Math.max(1, v('Direitos_Bens_Imoveis') + v('Acoes_Sociedades_Atividades_FII') + v('Cotas_Sociedades_Atividades_FII')) >= 0.5 ? 'desenv' : 'tijolo';
  else if (papel / total >= 0.6) tipo = 'papel';
  else if (fii / total >= 0.6) tipo = 'fof';
  return { tipo, mix, total };
}

const SEGMENTO_DECLARADO = {
  'Logística': 'Logística', 'Escritórios': 'Lajes corporativas', 'Lajes Corporativas': 'Lajes corporativas', Shoppings: 'Shoppings',
  Hospital: 'Hospital', Hotel: 'Hotel', Varejo: 'Renda urbana', Residencial: 'Residencial', Educacional: 'Educacional',
  'Agências de Bancos': 'Agências bancárias', 'Agências Bancárias': 'Agências bancárias',
};
const PELO_NOME = [
  ['Logística', /log[ií]st|galp[aã]o|centro de distribui|armaz[eé]m|condom[ií]nio (log|indus)|parque (log|indus)|fulfillment|\bindustrial\b|\blog\b/i],
  ['Shoppings', /shopping|\bmall\b|outlet/i],
  ['Lajes corporativas', /edif[ií]cio|\bed\.|torre|tower|corporate|\boffice|business|centro empresarial|\blajes?\b/i],
  ['Hospital', /hospital/i], ['Educacional', /universidade|faculdade|campus|escola|col[eé]gio/i], ['Hotel', /\bhotel/i],
  ['Agências bancárias', /\bag[eê]ncia|^ag\s/i],
];
/*
 * Segmento dos fundos de tijolo que declaram "Multicategoria" ou "Outros" e cujos imóveis não dizem pelo nome (o
 * nome é de cidade, de inquilino ou de sigla). Escrito à mão em 24/11/2026, cada um pela lista de imóveis do informe
 * trimestral de set/2026 (o exemplo no comentário). Fundo novo que cair no genérico aparece como "Multissegmento" até
 * alguém olhar.
 */
export const SEGMENTO_A_MAO = {
  HGLG11: 'Logística',          // 36 imóveis, 2 mi de m²: DCB, DCC, DCR (centros de distribuição), Betim BTS Meli, Itupeva G200
  BTLG11: 'Logística',          // 33 galpões: Louveira, Mauá, Jundiaí, Cajamar, Campinas, Itapevi
  GGRC11: 'Logística',          // 48 galpões e plantas: Braspark, Volkswagen, Aethra, Ambev, Aptiv
  ALZR11: 'Logística',          // CD Mercado Livre, galpão Femsa, CD Sumaré, CD Ibitinga, Bauducco
  TRXF11: 'Renda urbana',       // 109 imóveis de varejo e atacarejo: Assaí, Atacadão, Iguatemi Ribeirão Preto, Shopee, DHL
  HGRU11: 'Renda urbana',       // 98 imóveis: Sam's Club, Walmart, Ibmec, Estácio, Universidade de Mogi das Cruzes
  TEPP11: 'Lajes corporativas', // Faria Lima 1355, Torre Sul, Edifício Fujitsu, Parque Cultural Paulista
  FATN11: 'Lajes corporativas', // Led Corporate, Trade Tower, Maximum Office Center
  RBRP11: 'Lajes corporativas', // River One, Celebration, Delta Plaza, Mario Garneiro Torre Sul
  VINO11: 'Lajes corporativas', // Sede Globo SP, BMA Corporate, Cardeal Corporate, Brooklyn Business Square
  CXCO11: 'Lajes corporativas', // nove edifícios-sede alugados à Caixa
  BPML11: 'Shoppings',          // Contagem, Ilha Plaza, Capim Dourado, Londrina Norte
  RZTR11: 'Agro',               // 28 fazendas (MT, PI, MA, PR, BA)
  PLAG11: 'Agro',               // silos (Uberlândia, Nova Ponte, Paranaguá, Jataí) e filiais de cooperativa
  VIUR11: 'Educacional',        // o campus da FACAMP
  TGAR11: 'Desenvolvimento',    // loteamentos: Solange, Nova Canaã, Maria Madalena, Portal do Lago
  MFII11: 'Desenvolvimento',    // incorporações residenciais em São Paulo (Corifeu, Paes de Barros)
  KNRI11: 'Multissegmento',     // lajes (Rochaverá, Boulevard Corporate) e centros de distribuição
  RZAT11: 'Multissegmento',     // garagem, galpões, posto, loteamento
  VGRI11: 'Multissegmento',     // Volkswagen, Paulista, Burity, Transatlântico
};

/** Segmento: papel, fundo de fundos e híbrido são o próprio tipo; tijolo, a tabela à mão, o declarado específico, os
 * imóveis pelo nome (70% da área) ou "Multissegmento". Devolve também de onde saiu. */
export function segmentoDe(tipo, declarado, imoveis = [], t = null) {
  if (tipo === 'papel') return { seg: 'Recebíveis', fonte: 'tipo' };
  if (tipo === 'fof') return { seg: 'Fundo de fundos', fonte: 'tipo' };
  if (tipo === 'hibrido') return { seg: 'Híbrido', fonte: 'tipo' };
  if (tipo === 'desenv') return { seg: 'Desenvolvimento', fonte: 'tipo' };
  if (t && SEGMENTO_A_MAO[t]) return { seg: SEGMENTO_A_MAO[t], fonte: 'mao' };
  if (SEGMENTO_DECLARADO[declarado]) return { seg: SEGMENTO_DECLARADO[declarado], fonte: 'cvm' };
  const area = {}; let total = 0;
  for (const im of imoveis) {
    const a = fin(im.area) && im.area > 0 ? im.area : 1;
    total += a;
    const r = PELO_NOME.find(([, re]) => re.test(im.n || ''));
    if (r) area[r[0]] = (area[r[0]] || 0) + a;
  }
  const top = Object.entries(area).sort((x, y) => y[1] - x[1])[0];
  if (top && total && top[1] / total >= 0.7) return { seg: top[0], fonte: 'imoveis' };
  return { seg: 'Multissegmento', fonte: null };
}

/**
 * A fatia da receita do fundo em cada imóvel vem em fração na maioria e em percentual em alguns (o mesmo fundo usa um
 * jeito só): passando de 1,5 em algum imóvel, o fundo inteiro é dividido por 100. Fundo que informa zero em todos não
 * informou: fica null.
 */
export function normalizarReceitas(imoveis) {
  const recs = imoveis.map((x) => x.rec).filter(fin);
  const pct = recs.some((v) => v > 1.5);
  const informou = recs.some((v) => v > 0);
  return imoveis.map((x) => ({ ...x, rec: informou && fin(x.rec) ? rd(pct ? x.rec / 100 : x.rec, 5) : null }));
}

/** Vacância física: a média da vacância dos imóveis para renda já prontos, pesada pela área (sem área, peso 1). */
export function vacanciaFisica(imoveis) {
  const renda = imoveis.filter((x) => /renda acabados/i.test(x.classe || '') && fin(x.vac));
  if (!renda.length) return null;
  let s = 0; let p = 0;
  for (const x of renda) { const w = fin(x.area) && x.area > 0 ? x.area : 1; s += w * x.vac; p += w; }
  return p ? rd(s / p, 4) : null;
}

/** Nome curto do informe: sem "Fundo de Investimento Imobiliário", "FII" e "Responsabilidade Limitada", em caixa de título. */
const SIGLAS = new Set(['XP', 'BTG', 'CSHG', 'VBI', 'RBR', 'HSI', 'TRX', 'BB', 'CRI', 'KNRI', 'GGR', 'JPP', 'HGLG', 'BRL', 'VRE', 'TG', 'SP', 'RJ', 'MG', 'PR', 'RS', 'SC', 'BA', 'DF', 'GO', 'CE', 'PE', 'ES', 'II', 'III', 'IV', 'BC', 'FOF', 'UBS', 'IBM', 'JHSF', 'BRZ', 'RB', 'LCI', 'CEF', 'SPE', 'CJ', 'BV', 'BR', 'AAA', 'CVBI', 'XPML', 'HFOF', 'VGIR', 'GTIS', 'TRBL', 'RECR', 'MXRF', 'KNCR', 'BTLG', 'XPLG', 'VILG', 'IRDM', 'CPTS', 'RZTR', 'RZAK', 'ALZR', 'HGRU', 'HGRE', 'HGBS', 'VISC', 'PVBI', 'RCRB', 'LVBI', 'GARE', 'TVRI', 'SNFF', 'KISU', 'DEVA', 'HABT', 'HCTR', 'URPR', 'VSLH', 'NEWL', 'NSLU', 'PATL', 'BCRI']);
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em']);
export function nomeCurto(nome) {
  let s = String(nome || '')
    .replace(/RESPONSABILIDADE\s+LIMITADA|RESPONSABIL\w*|RESP\.?\s*LIM\w*|RESP\.?\s*LTDA\.?|\bLTDA\b\.?|\bR\.?\s?L\.?$/gi, ' ')
    .replace(/FUNDO\s+DE\s+INV(?:ESTIMENTO)?\.?\s+IMOB(?:ILI[AÁ]RIO)?\.?|\bFI\s+IMOBILI[AÁ]RIO/gi, ' ')
    .replace(/\bRL\b\s*$/i, ' ')
    .replace(/\bF\.?I\.?I\b\.?/g, ' ')
    .replace(/CLASSE\s+[ÚU]NICA/gi, ' ')
    .replace(/\s*[-–]\s*(?=[-–\s]*$)/g, ' ')
    .replace(/\s+[-–]\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // Pontuação que sobra nas pontas ("F.I.I. INDUSTRIAL DO BRASIL", "V2 PRIME PROPERTIES. FII").
    .replace(/^[\s.,;:\-–]+|[\s.,;:\-–]+$/g, '')
    .trim();
  if (!s) return String(nome || '').trim();
  s = s.split(' ').map((w, i) => {
    const limpo = w.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const minusc = w.toLowerCase();
    // Sigla: a lista, palavra com número, até quatro letras sem vogal (CSHG, BTGP) e duas letras que não são
    // preposição (AZ Quest, XP, BB, RB).
    if (SIGLAS.has(limpo.replace(/[^A-Z]/g, '')) || /\d/.test(w) || (w.length <= 4 && !/[AEIOUÁÉÍÓÚÂÊÔÃÕ]/i.test(w)) || (w.length === 2 && !MINUSCULAS.has(minusc))) return w.toUpperCase();
    if (i > 0 && MINUSCULAS.has(minusc)) return minusc;
    return minusc.charAt(0).toUpperCase() + minusc.slice(1);
  }).join(' ');
  return s;
}

// ------------------------------------------------------------------ preço e rendimentos

/** A série do historico/precos no calendário: { d: [...], c: [...] } só com os dias com preço. */
export function serieDoArquivo(arq, datas) {
  if (!arq || !Array.isArray(arq.c) || !Array.isArray(datas)) return null;
  const d = []; const c = [];
  for (let k = 0; k < arq.c.length; k++) { const x = arq.c[k]; const dd = datas[arq.i + k]; if (fin(x) && x > 0 && dd) { d.push(dd); c.push(x); } }
  return d.length ? { d, c } : null;
}
/** O último valor da série até a data (inclusive). */
export function ateData(serie, d) {
  if (!serie) return null;
  let lo = 0; let hi = serie.d.length - 1; let r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (serie.d[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; }
  return r >= 0 ? { d: serie.d[r], v: serie.c[r], k: r } : null;
}

/**
 * Os rendimentos de um fundo a partir das linhas do consolidador ([data com, valor na escala de hoje, pagamento,
 * tipo]): 12 meses até `ate`, o último, a regularidade (meses com pagamento em 24) e a tendência (os 12 meses contra os
 * 12 anteriores). Restituição de capital não é rendimento: fica fora das contas e vai na lista com o tipo.
 */
export function rendimentosDe(pv, ate) {
  const linhas = (pv || []).filter((x) => x && x[0] && fin(x[1]) && x[1] > 0).map(([com, v, pag, tipo]) => ({ com, v, pag: pag || null, tipo: tipo || 'rendimento' }))
    .sort((a, b) => a.com.localeCompare(b.com));
  const rend = linhas.filter((x) => x.tipo === 'rendimento');
  const ini12 = menosDias(ate, DIAS_12M); const ini24 = menosDias(ate, 2 * DIAS_12M);
  const em12 = rend.filter((x) => x.com > ini12 && x.com <= ate);
  const ant12 = rend.filter((x) => x.com > ini24 && x.com <= ini12);
  const soma = (l) => l.reduce((s, x) => s + x.v, 0);
  const meses24 = new Set(rend.filter((x) => x.com > ini24 && x.com <= ate).map((x) => x.com.slice(0, 7))).size;
  const vals12 = em12.map((x) => x.v);
  const media12 = vals12.length ? soma(em12) / vals12.length : null;
  const dp12 = vals12.length > 1 ? Math.sqrt(vals12.reduce((s, x) => s + (x - media12) ** 2, 0) / vals12.length) : null;
  const ult = rend.at(-1) || null;
  return {
    soma12: rd(soma(em12), 4), n12: em12.length, somaAnt12: ant12.length ? rd(soma(ant12), 4) : null,
    var12: ant12.length >= 6 && em12.length >= 6 ? rd(soma(em12) / soma(ant12) - 1, 4) : null,
    meses24, cv12: media12 && dp12 != null ? rd(dp12 / media12, 4) : null, media12: rd(media12, 4),
    ult: ult ? { com: ult.com, v: rd(ult.v, 4), pag: ult.pag } : null,
    lista: linhas.map((x) => [x.com, rd(x.v, 6), x.pag, x.tipo]),
  };
}

/**
 * O que o cotista recebeu entre dois pregões: os pagamentos com data com de `de`, inclusive (quem comprou no
 * fechamento desse dia leva), a `ate`, exclusive (no pregão da data com a cota ainda vale com o pagamento dentro).
 * Restituição de capital entra: é dinheiro devolvido ao cotista e sai do preço como o rendimento. É a conta da página
 * (rendimentosAcumulados e retornoTotal em research/fii.js).
 */
export function recebidosEntre(pv, de, ate) {
  let s = 0;
  for (const x of pv || []) if (x && fin(x[1]) && x[1] > 0 && x[0] >= de && x[0] < ate) s += x[1];
  return s;
}

/**
 * ISIN declarado por mais de um CNPJ: fica o fundo cujo valor patrimonial do último informe (dos últimos seis meses)
 * está mais perto do preço de hoje, e só se a razão ficar entre 0,05 e 5. Fundo de balcão ou recém-criado que repetiu
 * o código tem cota de outra ordem de grandeza (o do HSAF11, R$ 786 contra R$ 69 do preço).
 */
export function escolherPeloPreco(candidatos, mensal, preco, hojeMes = null) {
  let melhor = null; let dist = Infinity;
  for (const c of candidatos) {
    const meses = mensal.get(c);
    if (!meses || !meses.size) continue;
    const [mes, x] = [...meses.entries()].sort((a, b) => a[0].localeCompare(b[0])).at(-1);
    if (hojeMes && mes < hojeMes) continue;
    const vp = num(x.Valor_Patrimonial_Cotas);
    if (!(vp > 0) || !(preco > 0)) continue;
    const r = preco / vp;
    if (r < 0.05 || r > 5) continue;
    const d = Math.abs(Math.log(r)) - (Number(x.Total_Numero_Cotistas) > 1000 ? 0.5 : 0);
    if (d < dist) { dist = d; melhor = c; }
  }
  return melhor;
}

/** Percentil (0 a 1) de cada valor dentro do grupo, só entre os que têm o número. */
export function percentis(itens, valor) {
  const vals = itens.map(valor).filter(fin).sort((a, b) => a - b);
  const out = new Map();
  if (vals.length < 3) return out;
  for (const it of itens) {
    const v = valor(it);
    if (!fin(v)) continue;
    let abaixo = 0; while (abaixo < vals.length && vals[abaixo] < v) abaixo++;
    let iguais = 0; while (abaixo + iguais < vals.length && vals[abaixo + iguais] === v) iguais++;
    out.set(it, rd((abaixo + iguais / 2) / vals.length, 3));
  }
  return out;
}

// ------------------------------------------------------------------ rede (zips da CVM)

async function baixar(url, destino) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Prisma research data client' }, signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1000 || buf.slice(0, 2).toString() !== 'PK') throw new Error(`resposta que não é zip em ${url}`);
  fs.writeFileSync(`${destino}.tmp`, buf);
  fs.renameSync(`${destino}.tmp`, destino);
}
async function garantirZips(anoAtual, avisos) {
  const pedidos = [];
  for (let a = DESDE_CVM; a <= anoAtual; a++) pedidos.push(['INF_MENSAL', `inf_mensal_fii_${a}.zip`, path.join(CACHE, `cvm_fii_mensal_${a}.zip`), a]);
  for (const a of [anoAtual - 1, anoAtual]) pedidos.push(['INF_TRIMESTRAL', `inf_trimestral_fii_${a}.zip`, path.join(CACHE, `cvm_fii_trimestral_${a}.zip`), a]);
  for (const [pasta, nome, destino, a] of pedidos) {
    const idadeH = fs.existsSync(destino) ? (Date.now() - fs.statSync(destino).mtimeMs) / 36e5 : Infinity;
    const precisa = !fs.existsSync(destino) || (a === anoAtual && idadeH > 20) || (a === anoAtual - 1 && idadeH > 24 * 31);
    if (!precisa || SEM_REDE) continue;
    try { await baixar(`https://dados.cvm.gov.br/dados/FII/DOC/${pasta}/DADOS/${nome}`, destino); } catch (e) { avisos.push(`CVM: ${nome} não baixou (${e.message}); fica o guardado`); }
  }
}

// ------------------------------------------------------------------ montagem

async function principal() {
  const t0 = Date.now();
  const avisos = [];
  const hoje = new Date().toISOString().slice(0, 10);
  const anoAtual = Number(hoje.slice(0, 4));
  await garantirZips(anoAtual, avisos);

  // Universo: FIIs com série de preço no site.
  const tipos = lerJson(path.join(CACHE, 'consolidador-tipos.json'), {});
  const temSerie = new Set(fs.readdirSync(path.join(RAIZ, 'historico', 'precos')).map((f) => f.replace(/\.json$/, '')));
  const universo = Object.entries(tipos).filter(([t, x]) => x?.bdi === '12' && temSerie.has(t)).map(([t, x]) => ({ t, isin: x.isin || null, nomeB3: x.nome || '' }));
  if (universo.length < 80) throw new Error(`só ${universo.length} FIIs com série no site: o consolidador ou o histórico de preço estão quebrados, nada é tocado`);

  // Informes mensais: o cadastro mais recente de cada CNPJ, a série mês a mês e o ativo do último mês.
  const geral = new Map(); const porIsin = new Map(); const porPrefixo = new Map();
  const mensal = new Map(); const ativo = new Map();
  for (let a = DESDE_CVM; a <= anoAtual; a++) {
    const zip = path.join(CACHE, `cvm_fii_mensal_${a}.zip`);
    if (!fs.existsSync(zip)) { if (a >= anoAtual - 1) avisos.push(`sem o informe mensal de ${a}`); continue; }
    const nomes = listaDoZip(zip);
    const arq = (parte) => nomes.find((n) => n.includes(`_${parte}_`));
    for (const x of ultimaVersao(lerZip(zip, arq('geral')))) {
      const a0 = geral.get(x.CNPJ_Fundo);
      if (!a0 || x.Data_Referencia >= a0.Data_Referencia) geral.set(x.CNPJ_Fundo, x);
    }
    for (const x of ultimaVersao(lerZip(zip, arq('complemento')))) {
      if (!mensal.has(x.CNPJ_Fundo)) mensal.set(x.CNPJ_Fundo, new Map());
      mensal.get(x.CNPJ_Fundo).set(mesDe(x.Data_Referencia), x);
    }
    if (a >= anoAtual - 1) {
      for (const x of ultimaVersao(lerZip(zip, arq('ativo_passivo')))) {
        const a0 = ativo.get(x.CNPJ_Fundo);
        if (!a0 || x.Data_Referencia >= a0.Data_Referencia) ativo.set(x.CNPJ_Fundo, x);
      }
    }
  }
  for (const g of geral.values()) {
    const isin = (g.Codigo_ISIN || '').trim();
    if (!isin) continue;
    // A CVM tem ISIN declarado por dois fundos (o TRXF11 de verdade e um fundo novo que repetiu o código; o HSAF11 e um
    // fundo de balcão): o ISIN guarda todos os CNPJs, e a escolha é feita com o preço, mais abaixo.
    if (!porIsin.has(isin)) porIsin.set(isin, new Set());
    porIsin.get(isin).add(g.CNPJ_Fundo);
    const p = isin.slice(0, 9);
    if (!porPrefixo.has(p)) porPrefixo.set(p, new Set());
    porPrefixo.get(p).add(g.CNPJ_Fundo);
  }

  // Trimestral: os imóveis de cada trimestre, por CNPJ.
  const imoveisPorFundo = new Map();
  for (const a of [anoAtual - 1, anoAtual]) {
    const zip = path.join(CACHE, `cvm_fii_trimestral_${a}.zip`);
    if (!fs.existsSync(zip)) continue;
    // O nome exato: alienacao_imovel e aquisicao_imovel também terminam em _imovel_<ano>.csv.
    const nome = listaDoZip(zip).find((n) => n === `inf_trimestral_fii_imovel_${a}.csv`);
    if (!nome) { avisos.push(`sem a lista de imóveis no trimestral de ${a}`); continue; }
    for (const x of ultimaVersao(lerZip(zip, nome), (y) => `${y.CNPJ_Fundo}|${y.Data_Referencia}|${y.Nome_Imovel}|${y.Endereco}`)) {
      if (!imoveisPorFundo.has(x.CNPJ_Fundo)) imoveisPorFundo.set(x.CNPJ_Fundo, new Map());
      const porTri = imoveisPorFundo.get(x.CNPJ_Fundo);
      if (!porTri.has(x.Data_Referencia)) porTri.set(x.Data_Referencia, []);
      porTri.get(x.Data_Referencia).push({
        n: x.Nome_Imovel, end: x.Endereco, classe: x.Classe, area: num(x.Area), unid: num(x.Numero_Unidades),
        vac: num(x.Percentual_Vacancia), inad: num(x.Percentual_Inadimplencia), rec: num(x.Percentual_Receitas_FII), locado: num(x.Percentual_Locado),
      });
    }
  }

  // Preço: o calendário, a série ajustada (página e retornos), a bruta (P/VP do mês) e as velas (giro).
  const datas = lerJson(path.join(RAIZ, 'historico', 'precos', 'datas.json'))?.datas;
  const longo = lerJson(path.join(CACHE, 'historico-precos.json'));
  if (!datas || !longo?.series) throw new Error('sem historico/precos/datas.json ou cache/historico-precos.json');
  const consolidador = lerJson(path.join(RAIZ, 'historico', 'consolidador.json'), { papeis: {}, fora: {} });
  const vm = lerJson(path.join(CACHE, 'valor-mercado.json'));
  const ntnb = (() => { const d = vm?.diario; if (!d?.datas?.length) return null; for (let k = d.datas.length - 1; k >= 0; k--) if (fin(d.real10?.[k])) return { taxa: d.real10[k], d: d.datas[k] }; return null; })();

  const rel = { geradoEm: new Date().toISOString(), universo: universo.length, gravados: 0, casamento: { isin: 0, prefixo: 0, manual: 0, sem: [] }, avisos, semInforme: [], semRendimentos: [], conferencia: [] };
  const fundos = [];
  const detalhes = new Map();
  for (const u of universo) {
    const arq = lerJson(path.join(RAIZ, 'historico', 'precos', `${u.t}.json`));
    const serie = serieDoArquivo(arq, datas);
    if (!serie) continue;
    const n = serie.c.length;
    const ate = serie.d[n - 1]; const preco = serie.c[n - 1];

    let cnpj = null;
    const candidatos = u.isin && porIsin.get(u.isin) ? [...porIsin.get(u.isin)] : [];
    if (candidatos.length === 1) { cnpj = candidatos[0]; rel.casamento.isin++; } else if (candidatos.length > 1) {
      cnpj = escolherPeloPreco(candidatos, mensal, preco);
      rel.casamento.isin++;
      (rel.casamento.isinRepetido ||= []).push(`${u.t}: ${candidatos.join(', ')} -> ${cnpj || 'nenhum'}`);
    } else {
      const s = u.isin ? porPrefixo.get(u.isin.slice(0, 9)) : null;
      if (s && s.size === 1) { cnpj = [...s][0]; rel.casamento.prefixo++; } else if (CNPJ_A_MAO[u.t]) { cnpj = CNPJ_A_MAO[u.t]; rel.casamento.manual++; }
    }
    if (!cnpj) rel.casamento.sem.push(`${u.t} (${u.isin || 'sem ISIN'})`);
    const bruta = longo.series[u.t] ? { i: longo.series[u.t].i, b: longo.series[u.t].b, c: longo.series[u.t].c } : null;
    // Razão ajustado/bruto numa data (1 depois do último evento): leva um valor da cota da época à escala de hoje.
    const razaoEm = (d) => {
      if (!bruta) return 1;
      let r = 1;
      for (let k = bruta.c.length - 1; k >= 0; k--) { const dd = datas[bruta.i + k]; if (!dd || dd > d) continue; if (fin(bruta.c[k]) && fin(bruta.b[k]) && bruta.b[k] > 0) { r = bruta.c[k] / bruta.b[k]; break; } }
      return r;
    };
    const brutoAte = (d) => {
      if (!bruta) return null;
      let lo = 0; let hi = bruta.b.length - 1; let r = null;
      while (lo <= hi) { const m = (lo + hi) >> 1; const dd = datas[bruta.i + m]; if (dd && dd <= d) { if (fin(bruta.b[m]) && bruta.b[m] > 0) r = { d: dd, v: bruta.b[m] }; lo = m + 1; } else hi = m - 1; }
      return r;
    };
    const k1a = ateData(serie, menosDias(ate, DIAS_12M));
    const ret12 = k1a ? preco / k1a.v - 1 : null;
    const d1 = n > 1 ? preco / serie.c[n - 2] - 1 : null;

    // Giro: a mediana do financeiro dos últimos 42 pregões com negócio (velas: volume em cotas vezes o fechamento).
    const velas = lerJson(path.join(RAIZ, 'historico', 'velas', `${u.t}.json`));
    let giro = null;
    if (velas?.v?.length) {
      const fins = [];
      for (let k = velas.c.length - 1; k >= 0 && fins.length < 42; k--) if (fin(velas.v[k]) && fin(velas.c[k]) && velas.v[k] > 0) fins.push(velas.v[k] * velas.c[k]);
      giro = mediana(fins);
    }

    const p = consolidador.papeis?.[u.t];
    const rend = rendimentosDe(p?.pv || [], ate);
    if (!rend.lista.length) rel.semRendimentos.push(`${u.t}${consolidador.fora?.[u.t] ? ` (${consolidador.fora[u.t]})` : ''}`);
    const dy12 = rend.n12 ? rend.soma12 / preco : null;
    const ultRend = rend.ult ? { ...rend.ult, dy: (() => { const px = ateData(serie, rend.ult.com); return px ? rd(rend.ult.v / px.v, 5) : null; })() } : null;
    // Com os rendimentos só quando o histórico deles cobre a janela inteira (ele começa no consolidador.desde) e o fundo
    // tem algum: sem dado, o retorno da cota sozinho passaria por retorno com rendimentos.
    const cobreRend = rend.lista.length && k1a && (!consolidador.desde || k1a.d >= consolidador.desde);
    const ret12Total = cobreRend ? rd((preco + recebidosEntre(rend.lista, k1a.d, ate)) / k1a.v - 1, 4) : null;

    // O fundo na CVM.
    const g = cnpj ? geral.get(cnpj) : null;
    const meses = cnpj && mensal.get(cnpj) ? [...mensal.get(cnpj).entries()].sort((a, b) => a[0].localeCompare(b[0])) : [];
    // vp: na cota da época (a do informe, que entra no P/VP do mês com o preço bruto); vpAj: na escala da cota de hoje
    // (o gráfico: desdobramento no meio, como o 1 para 10 da HGLG11 em 2018, não vira queda).
    const mensais = { d: [], vp: [], vpAj: [], pl: [], cotistas: [], cotas: [], dyCvm: [], rentEf: [], taxa: [], pvp: [], preco: [] };
    for (const [m, x] of meses) {
      const vp = num(x.Valor_Patrimonial_Cotas); const pl = num(x.Patrimonio_Liquido); const cotas = num(x.Cotas_Emitidas);
      if (!(vp > 0) || !(pl > 0)) continue;
      const px = brutoAte(fimDoMes(m));
      const valePx = px && Math.abs(dia(px.d) - dia(fimDoMes(m))) <= 10 * 864e5;
      mensais.d.push(m); mensais.vp.push(rd(vp, 4)); mensais.vpAj.push(rd(vp * razaoEm(fimDoMes(m)), 4)); mensais.pl.push(Math.round(pl)); mensais.cotistas.push(num(x.Total_Numero_Cotistas));
      mensais.cotas.push(cotas); mensais.dyCvm.push(rd(num(x.Percentual_Dividend_Yield_Mes), 5)); mensais.rentEf.push(rd(num(x.Percentual_Rentabilidade_Efetiva_Mes), 5));
      mensais.taxa.push(rd(num(x.Percentual_Despesas_Taxa_Administracao), 6));
      mensais.preco.push(valePx ? px.v : null);
      mensais.pvp.push(valePx ? rd(px.v / vp, 4) : null);
    }
    const ultimoMes = mensais.d.length - 1;
    const vpMes = ultimoMes >= 0 ? mensais.d[ultimoMes] : null;
    const vp = ultimoMes >= 0 ? mensais.vp[ultimoMes] : null;
    // P/VP de hoje: o preço de hoje sobre o valor patrimonial do último informe, levado à escala de hoje (evento depois
    // do informe muda a cota; o valor patrimonial vai junto).
    const vpHoje = fin(vp) ? vp * razaoEm(fimDoMes(vpMes)) : null;
    const pvp = fin(vpHoje) && vpHoje > 0 ? preco / vpHoje : null;
    const informeVelho = !vpMes || (dia(ate) - dia(fimDoMes(vpMes))) / 864e5 > 120;
    if (cnpj && !vpMes) rel.semInforme.push(u.t);
    const taxa12 = (() => { const l = mensais.taxa.slice(-12).filter(fin); return l.length >= 6 ? rd(l.reduce((s, x) => s + x, 0) * (12 / l.length), 5) : null; })();

    const a = cnpj ? ativo.get(cnpj) : null;
    const cls = classificar(a);
    const ultimoComp = cnpj ? (meses.at(-1)?.[1] || null) : null;
    const passivo = a ? num(a.Total_Passivo) : null; const valorAtivo = ultimoComp ? num(ultimoComp.Valor_Ativo) : null;
    const triMap = cnpj ? imoveisPorFundo.get(cnpj) : null;
    const tris = triMap ? [...triMap.keys()].sort() : [];
    const triAte = tris.at(-1) || null;
    const imoveis = triAte ? normalizarReceitas(triMap.get(triAte)) : [];
    const vacHist = tris.map((d) => [d, vacanciaFisica(triMap.get(d))]).filter(([, v]) => fin(v));
    const vac = vacanciaFisica(imoveis);
    const { seg, fonte: segFonte } = segmentoDe(cls?.tipo, g?.Segmento_Atuacao, imoveis, u.t);
    const renda = imoveis.filter((x) => /renda acabados/i.test(x.classe || ''));
    const maiorRec = renda.map((x) => x.rec).filter(fin).sort((x, y) => y - x)[0] ?? null;

    // Conferência: o rendimento do último informe pela conta daqui (último rendimento sobre o preço e sobre o VP)
    // contra o dividend yield que o fundo declara no mês. Só vai ao relatório.
    if (ultRend && ultimoMes >= 0 && fin(mensais.dyCvm[ultimoMes]) && mensais.dyCvm[ultimoMes] > 0 && ultRend.com.slice(0, 7) === vpMes) {
      const dc = mensais.dyCvm[ultimoMes];
      const sobrePreco = ultRend.dy; const sobreVp = ultRend.v / (vpHoje || vp);
      const gap = Math.min(...[sobrePreco, sobreVp].filter(fin).map((x) => Math.abs(x / dc - 1)));
      if (gap > 0.3) rel.conferencia.push({ t: u.t, mes: vpMes, dyCvm: dc, sobrePreco, sobreVp: rd(sobreVp, 5) });
    }

    const nome = g?.Nome_Fundo ? nomeCurto(g.Nome_Fundo) : u.nomeB3;
    const linha = {
      t: u.t, n: nome, tipo: cls?.tipo || null, seg: cls ? seg : null, segFonte: cls ? segFonte : null,
      preco: rd(preco, 4), ate, d1: rd(d1, 5), ret12: rd(ret12, 4), ret12Total, giro: giro ? Math.round(giro) : null,
      dy12: rd(dy12, 5), rend12: rend.soma12 || null, n12: rend.n12, ultRend, meses24: rend.meses24, var12: rend.var12, cv12: rend.cv12,
      vp: rd(vpHoje, 4), vpMes, pvp: rd(pvp, 4), pl: ultimoMes >= 0 ? mensais.pl[ultimoMes] : null, cotistas: ultimoMes >= 0 ? mensais.cotistas[ultimoMes] : null,
      taxa12, vac, nImoveis: renda.length || null, maiorRec: rd(maiorRec, 4), mix: cls?.mix || null,
      alav: fin(passivo) && fin(valorAtivo) && valorAtivo > 0 ? rd(passivo / valorAtivo, 4) : null,
      gestao: g?.Tipo_Gestao || null, informeVelho, avisoSerie: consolidador.fora?.[u.t] && /salto/.test(consolidador.fora[u.t]) ? 'série de preço com um salto sem evento conhecido' : null,
    };
    fundos.push(linha);
    detalhes.set(u.t, {
      t: u.t, n: nome, cnpj, isin: u.isin, nomeOficial: g?.Nome_Fundo || null,
      cadastro: g ? {
        adm: g.Nome_Administrador || null, cnpjAdm: g.CNPJ_Administrador || null, gestao: g.Tipo_Gestao || null, publico: g.Publico_Alvo || null,
        inicio: g.Data_Funcionamento || null, prazo: g.Prazo_Duracao || null, site: g.Site || null, segDeclarado: g.Segmento_Atuacao || null,
        exercicio: g.Encerramento_Exercicio_Social || null, informeEm: g.Data_Entrega || null,
      } : null,
      mensal: mensais,
      ativo: a ? {
        mes: mesDe(a.Data_Referencia), total: cls?.total ?? null,
        partes: Object.fromEntries(['Imoveis_Renda_Acabados', 'Imoveis_Renda_Construcao', 'Imoveis_Venda_Acabados', 'Imoveis_Venda_Construcao', 'Terrenos', 'Outros_Direitos_Reais', 'Acoes_Sociedades_Atividades_FII', 'Cotas_Sociedades_Atividades_FII', 'CRI', 'CRI_CRA', 'LCI', 'LCI_LCA', 'LIG', 'FII', 'Acoes', 'Debentures', 'Total_Necessidades_Liquidez', 'Valores_Receber', 'Total_Passivo', 'Obrigacoes_Securitizacao_Recebiveis', 'Obrigacoes_Aquisicao_Imoveis', 'Rendimentos_Distribuir']
          .map((k) => [k, num(a[k])]).filter(([, v]) => fin(v) && v !== 0)),
      } : null,
      valorAtivo,
      imoveis: { tri: triAte, lista: imoveis.slice().sort((x, y) => (y.rec ?? -1) - (x.rec ?? -1) || (y.area ?? 0) - (x.area ?? 0)).slice(0, 80), total: imoveis.length },
      vacHist,
      rend: { lista: rend.lista, soma12: rend.soma12, n12: rend.n12, media12: rend.media12, somaAnt12: rend.somaAnt12, var12: rend.var12, meses24: rend.meses24, cv12: rend.cv12 },
    });
  }

  // Percentis dentro do tipo (a régua de cada um) e as medianas de cada tipo.
  const porTipo = {};
  for (const f of fundos) { const k = f.tipo || 'sem'; (porTipo[k] ||= []).push(f); }
  const CAMPOS = ['dy12', 'pvp', 'giro', 'cotistas', 'pl', 'vac', 'cv12', 'taxa12', 'var12'];
  for (const lista of Object.values(porTipo)) {
    for (const c of CAMPOS) {
      const m = percentis(lista, (x) => x[c]);
      for (const f of lista) if (m.has(f)) (f.pct ||= {})[c] = m.get(f);
    }
  }
  const tiposResumo = Object.fromEntries(Object.entries(porTipo).filter(([k]) => k !== 'sem').map(([k, l]) => [k, {
    rot: ROTULO_TIPO[k], n: l.length, dy12: rd(mediana(l.map((x) => x.dy12)), 5), pvp: rd(mediana(l.map((x) => x.pvp)), 4),
    giro: Math.round(mediana(l.map((x) => x.giro)) || 0), pl: l.reduce((s, x) => s + (x.pl || 0), 0), vac: rd(mediana(l.map((x) => x.vac)), 4),
    cv12: rd(mediana(l.map((x) => x.cv12)), 4), taxa12: rd(mediana(l.map((x) => x.taxa12)), 5),
  }]));
  const segmentos = {};
  for (const f of fundos) { if (!f.seg) continue; (segmentos[f.seg] ||= []).push(f); }
  const segResumo = Object.fromEntries(Object.entries(segmentos).map(([k, l]) => [k, { n: l.length, tipo: l[0].tipo, dy12: rd(mediana(l.map((x) => x.dy12)), 5), pvp: rd(mediana(l.map((x) => x.pvp)), 4), vac: rd(mediana(l.map((x) => x.vac)), 4) }]));

  // Gravação: tudo numa pasta nova, trocada no fim (rodada que cai no meio deixa a da noite anterior inteira).
  const nova = `${SAIDA}.nova`;
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  const ates = fundos.map((f) => f.ate).sort();
  const cvmAte = fundos.map((f) => f.vpMes).filter(Boolean).sort().at(-1) || null;
  const lista = {
    geradoEm: rel.geradoEm, ate: ates.at(-1), cvmAte, ntnb,
    // Começo do histórico de rendimentos do site (o do consolidador): antes dele, mês sem pagamento é mês sem dado.
    rendDesde: consolidador.desde || null,
    regra: 'FIIs com série de preço no site: os que giram pelo menos uns R$ 100 mil por dia na mediana do ano',
    tipos: tiposResumo, segmentos: segResumo,
    fiis: fundos.sort((a, b) => (b.giro || 0) - (a.giro || 0)),
  };
  fs.writeFileSync(path.join(nova, 'lista.json'), JSON.stringify(lista));
  for (const [t, d] of detalhes) fs.writeFileSync(path.join(nova, `${t}.json`), JSON.stringify(d));
  rel.gravados = detalhes.size;
  const velha = `${SAIDA}.velha`;
  fs.rmSync(velha, { recursive: true, force: true });
  if (fs.existsSync(SAIDA)) fs.renameSync(SAIDA, velha);
  fs.renameSync(nova, SAIDA);
  fs.rmSync(velha, { recursive: true, force: true });
  fs.writeFileSync(process.env.FII_SAIDA ? path.join(SAIDA, '..', 'fii-relatorio.json') : path.join(CACHE, 'fii-dados-relatorio.json'), JSON.stringify(rel, null, 1));

  const contaTipos = Object.entries(tiposResumo).map(([k, x]) => `${x.rot} ${x.n}`).join(', ');
  console.log(`FIIs: ${rel.gravados} de ${universo.length} (${contaTipos}; sem tipo ${porTipo.sem?.length || 0}); CNPJ pelo ISIN ${rel.casamento.isin}, pelo prefixo ${rel.casamento.prefixo}, à mão ${rel.casamento.manual}, sem ${rel.casamento.sem.length}${rel.casamento.sem.length ? ` (${rel.casamento.sem.join(', ')})` : ''}; informe da CVM até ${cvmAte}; ${rel.semRendimentos.length} sem rendimentos; ${rel.conferencia.length} fora da conferência do yield; ${Math.round((Date.now() - t0) / 1000)} s.`);
  if (avisos.length) console.log(`avisos: ${avisos.join('; ')}`);
  if (rel.gravados < universo.length * 0.8) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error(`ERRO: ${e.message}`); process.exit(1); });
}
