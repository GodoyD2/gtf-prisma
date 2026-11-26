#!/usr/bin/env node
/*
 * Juros e Economia do site público (historico/macro/juros.json e economia.json, páginas #/juros e #/economia),
 * desde 24/11/2026. Pedido do dono: página de juros e de economia "com os dados do painel macro (só os números de
 * fonte oficial)".
 *
 * Nada é buscado aqui: tudo sai de arquivos que a rodada da noite já produz.
 * - cache/bw-macro.json (scripts/bw-macro.mjs, o painel da Brazil Wealth). A área BW é fechada, mas o painel é dado
 *   público de órgão oficial (BCB, IBGE, Tesouro, FRED, ANBIMA, B3). Só passa o que está na lista de campos abaixo
 *   (LISTA_*), campo a campo: a Carta Macro (texto, scores, pesos, decisões do comitê) mora em outro arquivo e nunca
 *   é lida, e as contas da casa (juro real ex-ante, prêmio da bolsa, P/L do Ibovespa) ficam de fora. A única conta
 *   que passa é "juros nominais = nominal menos primário", subtração de duas séries do BCB, com o rótulo dela.
 * - dados/bw-di/<data>.json (o DI futuro de cada dia, guardado desde 04/11/2026) para a curva de uma semana e de um
 *   mês atrás e a série do DI jan/31.
 * - cache/tesouro-precos.csv (scripts/tesouro-precos.mjs) para a taxa de cada título do Tesouro Direto no tempo.
 *
 * O número que o site já mostra (Selic, DI jan/31, dólar, IPCA, Focus) continua vindo do research/dados.js: a página
 * usa o do pacote quando ele existe, para não haver dois números para a mesma coisa.
 *
 * Ensaio: SITE_MACRO_SAIDA=<pasta> grava lá; PRISMA_RAIZ_DADOS=<pasta> lê cache/ e dados/ de outra cópia do projeto.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_MACRO_SAIDA ? path.resolve(process.env.SITE_MACRO_SAIDA) : path.join(RAIZ, 'historico', 'macro');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

/* Campos que passam, por caminho no bw-macro.json. Campo novo no painel não aparece no site até entrar aqui. */
export const LISTA_JUROS = [
  'juros.selic', 'juros.curvaAtual', 'juros.curvaMesAntes', 'juros.fonteCurva',
  'internacional.treasuries', 'internacional.fedFunds', 'internacional.ust30', 'internacional.spread10x2',
  'internacional.juroReal10', 'internacional.implicita5', 'internacional.implicita10', 'internacional.premioPrazo10',
  'internacional.hipoteca30', 'internacional.highYield', 'internacional.grauInvestimento', 'internacional.creditoEmergente',
  'internacional.bce', 'internacional.bund10', 'internacional.dotPlot',
];
export const LISTA_ECONOMIA = [
  'juros.selic',
  'inflacao.ipcaMes', 'inflacao.ipca12', 'inflacao.ipca15', 'inflacao.nucleos', 'inflacao.servicos12', 'inflacao.livres12',
  'inflacao.monitorados12', 'inflacao.difusao', 'inflacao.igpm12', 'inflacao.expectativa12m',
  'atividade.pib', 'atividade.ibcbr', 'atividade.desocupacao', 'atividade.credito',
  'fiscal.dividaBruta', 'fiscal.dividaLiquida', 'fiscal.primario12m', 'fiscal.primarioHistorico', 'fiscal.nominal12m', 'fiscal.juros12m',
  'externo.transacoes12m', 'externo.reservas', 'externo.balanca12m',
  'cambio.ptax', 'focus',
  'internacional.cpi12', 'internacional.cpiNucleo12', 'internacional.pce12', 'internacional.pceNucleo12', 'internacional.payroll',
  'internacional.desemprego', 'internacional.pib', 'internacional.pedidosSeguro', 'internacional.vagas', 'internacional.michigan',
  'internacional.fedFunds', 'internacional.bce', 'internacional.balancoFed',
];

/** Só os campos da lista, no mesmo lugar em que estavam; o que falta no painel fica de fora. */
export function filtrar(macro, lista) {
  const out = {};
  for (const caminho of lista) {
    const partes = caminho.split('.');
    let v = macro;
    for (const p of partes) v = v == null ? undefined : v[p];
    if (v === undefined || v === null) continue;
    let alvo = out;
    for (const p of partes.slice(0, -1)) alvo = alvo[p] = alvo[p] || {};
    alvo[partes.at(-1)] = JSON.parse(JSON.stringify(v));
  }
  return out;
}

/** O DI de cada dia guardado em dados/bw-di/, em ordem de data. */
export function lerArquivoDi(pasta) {
  let nomes = [];
  try { nomes = fs.readdirSync(pasta).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort(); } catch { return []; }
  const dias = [];
  for (const n of nomes) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8'));
      if (j?.data && j.contratos && Object.keys(j.contratos).length) dias.push({ data: j.data, contratos: j.contratos });
    } catch { /* arquivo quebrado: o dia fica de fora */ }
  }
  return dias;
}

/** O último dia até `limite` (inclusive). */
const ateData = (dias, limite) => { let r = null; for (const x of dias) if (x.data <= limite) r = x; return r; };
const menosDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** Curva de hoje, de uma semana e de um mês antes, e a série de cada vencimento no arquivo. */
export function montarDi(dias) {
  if (!dias.length) return null;
  const hoje = dias.at(-1);
  const semana = ateData(dias, menosDias(hoje.data, 7));
  const mes = ateData(dias, menosDias(hoje.data, 30));
  const contratos = Object.keys(hoje.contratos).sort(ordemDoContrato);
  return {
    fonte: 'B3 · DI1 futuro, último negócio do dia (arquivo guardado pelo Prisma desde 04/11/2026)',
    hoje, semana: semana && semana.data !== hoje.data ? semana : null, mes: mes && mes.data !== hoje.data ? mes : null,
    contratos: contratos.map((c) => ({ c, venc: vencimentoDoDi(c) })),
    serie: dias.map((x) => [x.data, ...contratos.map((c) => (fin(x.contratos[c]) ? x.contratos[c] : null))]),
  };
}
const MESES_DI = 'FGHJKMNQUVXZ';
/** DI1F31 vence no primeiro dia útil de janeiro de 2031; aqui basta o mês. */
export function vencimentoDoDi(c) {
  const m = /^DI1([FGHJKMNQUVXZ])(\d{2})$/.exec(c);
  return m ? `20${m[2]}-${String(MESES_DI.indexOf(m[1]) + 1).padStart(2, '0')}` : null;
}
const ordemDoContrato = (a, b) => String(vencimentoDoDi(a)).localeCompare(String(vencimentoDoDi(b)));

/** Taxa de compra (a que o investidor recebe) de cada título ainda vivo, desde `desde`. */
export function taxasDoTesouro(csv, { desde, hoje }) {
  const porTitulo = new Map(); const datas = new Set();
  for (const linha of csv.split(/\r?\n/).slice(1)) {
    const c = linha.split(';');
    if (c.length < 5) continue;
    const venc = isoDe(c[1]); const data = isoDe(c[2]);
    const taxa = Number(String(c[3]).replace(',', '.'));
    if (!venc || !data || data < desde || !(venc > hoje) || !fin(taxa)) continue;
    const id = `${c[0]}|${venc}`;
    if (!porTitulo.has(id)) porTitulo.set(id, { titulo: c[0], venc, taxas: new Map() });
    porTitulo.get(id).taxas.set(data, taxa);
    datas.add(data);
  }
  const ds = [...datas].sort();
  const titulos = [...porTitulo.values()].sort((a, b) => a.titulo.localeCompare(b.titulo) || a.venc.localeCompare(b.venc))
    .map((t) => { const i = ds.findIndex((d) => t.taxas.has(d)); return { titulo: t.titulo, venc: t.venc, i, v: ds.slice(i).map((d) => (t.taxas.has(d) ? t.taxas.get(d) : null)) }; });
  return { datas: ds, titulos };
}
const isoDe = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

function gravar(nome, obj) {
  fs.mkdirSync(SAIDA, { recursive: true });
  const destino = path.join(SAIDA, nome);
  const tmp = `${destino}.parcial`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, destino);
  return destino;
}

async function main() {
  const macro = JSON.parse(fs.readFileSync(path.join(DADOS, 'cache', 'bw-macro.json'), 'utf8'));
  const hoje = macro.referencia || new Date().toISOString().slice(0, 10);
  const juros = filtrar(macro, LISTA_JUROS);
  const di = montarDi(lerArquivoDi(path.join(DADOS, 'dados', 'bw-di')));
  let tesouro = null;
  try {
    const csv = fs.readFileSync(path.join(DADOS, 'cache', 'tesouro-precos.csv'), 'utf8');
    const hist = taxasDoTesouro(csv, { desde: menosDias(hoje, 3 * 366), hoje });
    tesouro = { fonte: 'Tesouro Nacional · Tesouro Transparente (taxas e preços da manhã)', data: macro.tesouroDireto?.data || hist.datas.at(-1) || null, semanaAntes: macro.tesouroDireto?.semanaAntes || null, titulos: macro.tesouroDireto?.titulos || [], titulosSemanaAntes: macro.tesouroDireto?.titulosSemanaAntes || [], historico: hist };
  } catch (e) {
    if (macro.tesouroDireto) tesouro = { fonte: macro.tesouroDireto.fonte, data: macro.tesouroDireto.data, semanaAntes: macro.tesouroDireto.semanaAntes, titulos: macro.tesouroDireto.titulos, titulosSemanaAntes: macro.tesouroDireto.titulosSemanaAntes, historico: null };
  }
  const economia = filtrar(macro, LISTA_ECONOMIA);
  if (economia.fiscal?.juros12m) economia.fiscal.juros12m.fonte = 'Conta: SGS 5727 (resultado nominal) menos SGS 5793 (primário), BCB';
  const cab = { geradoEm: new Date().toISOString(), referencia: hoje, painelEm: macro.geradoEm || null };
  if (!juros.juros?.selic && !di) throw new Error('painel sem Selic e sem DI: nada a publicar');
  const a = gravar('juros.json', { ...cab, ...juros, di, tesouro });
  const b = gravar('economia.json', { ...cab, ...economia });
  console.log(`juros: ${fs.statSync(a).size} bytes; economia: ${fs.statSync(b).size} bytes; DI de ${di?.serie.length || 0} dias; Tesouro com ${tesouro?.historico?.titulos.length || 0} títulos`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`site-macro: ${e.message}`); process.exit(1); });
}
