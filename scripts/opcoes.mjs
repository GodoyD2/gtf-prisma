// Opções sobre ações da B3: a grade de cada papel (séries, strike, vencimento, preço do pregão e
// posição em aberto), refeita toda noite.
//
//   npm run opcoes                  refaz cache/opcoes.json com o último pregão do COTAHIST
//   OPCOES_SAIDA=arquivo.json       grava em outro lugar e não toca no arquivo diário (ensaio)
//
// Três fontes, cada uma dona de um pedaço, juntas pelo código da série (PETRK403):
//   - Cadastro de instrumentos do BDI (InstrumentsEquities, scripts/_bdi.mjs): toda série listada,
//     com o papel-objeto (Asst = PETR4, não só PETR), o tipo, o vencimento, o estilo e o strike EM
//     VIGOR. A B3 ajusta o strike pelos proventos, e a série que não negocia desde o ajuste ficaria com
//     o strike velho em qualquer outra fonte. São ~83 páginas de 1000 linhas (~100 MB), publicadas
//     durante o próprio pregão.
//   - COTAHIST do ano (cache/COTAHIST_A<ano>.ZIP, o mesmo zip que o `npm run cotahist` da noite já
//     baixou): abertura, mínima, máxima, último, melhores ofertas do fechamento, negócios, quantidade e
//     volume de quem negociou (TPMERC 070 compra e 080 venda), e o fechamento do papel-objeto no mesmo
//     pregão (TPMERC 010). Série que não negociou no dia fica sem preço, e não com o último antigo.
//   - Posições em aberto do BDI (OpenPositionsEquities): por série, o total e a parte coberta, travada
//     e descoberta, e quantos titulares e lançadores. Sai por volta da 1h do dia seguinte, então a
//     rodada das 21h30 de D lê a de D-1; a data vai junto, separada da do preço.
// A B3 só serve cerca de um mês de posições em aberto. O arquivo diário dados/opcoes/<data>.json guarda
// o total em aberto por papel, de compra e de venda, que é o que não volta; preço e volume ficam no
// COTAHIST, que tem a história inteira.
//
// É fato de mercado, não sinal: a tela mostra a grade e de quando ela é.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { tabelaDoDia } from './_bdi.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA_DIAS = path.join(RAIZ, 'dados', 'opcoes');
const ENSAIO = !!process.env.OPCOES_SAIDA;
const SAIDA = ENSAIO ? path.resolve(process.env.OPCOES_SAIDA) : path.join(CACHE, 'opcoes.json');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

/** Colunas de cada série no arquivo, na ordem. */
export const COLUNAS = ['serie', 'tipo', 'strike', 'estilo', 'ultimo', 'anterior', 'abertura', 'minimo', 'maximo', 'ofCompra', 'ofVenda',
  'negocios', 'quantidade', 'volume', 'emAberto', 'coberto', 'travado', 'descoberto', 'titulares', 'lancadores'];

const preco = (linha, a, b, fator) => { const v = Number(linha.slice(a, b)) / 100 / fator; return v > 0 ? Math.round(v * 1e4) / 1e4 : null; };
const dataIso = (s) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

/**
 * Uma linha do COTAHIST (registro 01) no que interessa aqui. Posições do layout da B3, contadas de 1:
 * DATA 3-10, CODNEG 13-24, TPMERC 25-27, PREABE 57-69, PREMAX 70-82, PREMIN 83-95, PREULT 109-121,
 * PREOFC 122-134, PREOFV 135-147, TOTNEG 148-152, QUATOT 153-170, VOLTOT 171-188, PREEXE 189-201,
 * DATVEN 203-210, FATCOT 211-217. Preço e volume em centavos; o preço vale por FATCOT unidades.
 */
export function lerLinhaCotahist(linha) {
  if (linha.length < 217 || linha.slice(0, 2) !== '01') return null;
  const tpmerc = linha.slice(24, 27);
  if (tpmerc !== '010' && tpmerc !== '070' && tpmerc !== '080') return null;
  const fator = Number(linha.slice(210, 217)) || 1;
  const base = { data: dataIso(linha.slice(2, 10)), codigo: linha.slice(12, 24).trim(), mercado: tpmerc, ultimo: preco(linha, 108, 121, fator) };
  if (tpmerc === '010') return base;
  return {
    ...base,
    abertura: preco(linha, 56, 69, fator), maximo: preco(linha, 69, 82, fator), minimo: preco(linha, 82, 95, fator),
    ofCompra: preco(linha, 121, 134, fator), ofVenda: preco(linha, 134, 147, fator),
    negocios: Number(linha.slice(147, 152)) || 0, quantidade: Number(linha.slice(152, 170)) || 0,
    volume: Math.round(Number(linha.slice(170, 188))) / 100, strike: preco(linha, 188, 201, 1), vencimento: dataIso(linha.slice(202, 210)),
  };
}

/** Cadastro das opções sobre ações: série -> papel-objeto, tipo, strike em vigor, vencimento, estilo. */
export function cadastroDasOpcoes(linhas) {
  const cad = {};
  for (const l of linhas) {
    if (l.SctyCtgyNm !== 'OPTION ON EQUITIES') continue;
    const serie = String(l.TckrSymb || '').trim().toUpperCase();
    const objeto = String(l.Asst || '').trim().toUpperCase();
    const tipo = l.OptnTp === 'Call' ? 'C' : l.OptnTp === 'Put' ? 'P' : null;
    const venc = String(l.XprtnDt || '').slice(0, 10);
    if (!serie || !objeto || !tipo || !fin(l.ExrcPric) || !/^\d{4}-\d{2}-\d{2}$/.test(venc)) continue;
    cad[serie] = { objeto, tipo, strike: l.ExrcPric, venc, estilo: l.OptnStyle === 'AMER' ? 'A' : 'E', fator: fin(l.PricFctr) && l.PricFctr > 0 ? l.PricFctr : 1 };
  }
  return cad;
}

/** Posição em aberto por série: total = coberto + travado + descoberto (conferido na tabela). */
export function posicoesDasOpcoes(linhas) {
  const pos = {};
  for (const l of linhas) {
    if (!/^EQUITY (CALL|PUT)$/.test(String(l.SgmtNm || ''))) continue;
    const serie = String(l.TckrSymb || '').trim().toUpperCase();
    if (!serie || !fin(l.TtlPos)) continue;
    pos[serie] = { total: l.TtlPos, coberto: l.CvrdQty ?? null, travado: l.TtlBlckdPos ?? null, descoberto: l.UcvrdQty ?? null, titulares: l.BrrwrQty ?? null, lancadores: l.LndrQty ?? null };
  }
  return pos;
}

/**
 * A grade de cada papel-objeto. Entra a série que vence DEPOIS do pregão do preço e que negociou nele
 * ou tem posição em aberto: o cadastro lista dezenas de milhares de strikes sem negócio nem posição.
 */
export function montarGrades({ cadastro, pregao, anterior = {}, posicoes = {}, d }) {
  const papeis = {};
  const conferencia = { semCadastro: [], strikeDiferente: [], semPrecoDoObjeto: new Set() };
  for (const [serie, n] of Object.entries(pregao.opcoes)) if (!cadastro[serie] && n.negocios > 0) conferencia.semCadastro.push(serie);
  for (const [serie, c] of Object.entries(cadastro)) {
    if (c.venc <= d) continue;
    const neg = pregao.opcoes[serie];
    const pos = posicoes[serie];
    if (!(neg?.negocios > 0) && !(pos?.total > 0)) continue;
    if (neg && fin(neg.strike) && Math.abs(neg.strike - c.strike) > 0.005) conferencia.strikeDiferente.push(`${serie} ${neg.strike}/${c.strike}`);
    const objeto = c.objeto;
    if (!papeis[objeto]) {
      const p = pregao.vista[objeto];
      if (!fin(p)) conferencia.semPrecoDoObjeto.add(objeto);
      papeis[objeto] = { preco: fin(p) ? p : null, venc: {} };
    }
    const ant = anterior[serie];
    const linha = [serie, c.tipo, c.strike, c.estilo,
      neg?.negocios > 0 ? neg.ultimo : null, ant?.negocios > 0 ? ant.ultimo : null,
      neg?.negocios > 0 ? neg.abertura : null, neg?.negocios > 0 ? neg.minimo : null, neg?.negocios > 0 ? neg.maximo : null,
      neg?.ofCompra ?? null, neg?.ofVenda ?? null,
      neg?.negocios || 0, neg?.quantidade || 0, neg?.volume || 0,
      pos?.total ?? null, pos?.coberto ?? null, pos?.travado ?? null, pos?.descoberto ?? null, pos?.titulares ?? null, pos?.lancadores ?? null];
    (papeis[objeto].venc[c.venc] ||= []).push(linha);
  }
  const I = Object.fromEntries(COLUNAS.map((k, i) => [k, i]));
  for (const p of Object.values(papeis)) {
    const resumo = { C: { series: 0, negocios: 0, volume: 0, emAberto: 0 }, P: { series: 0, negocios: 0, volume: 0, emAberto: 0 } };
    p.venc = Object.entries(p.venc).sort(([a], [b]) => a.localeCompare(b)).map(([venc, series]) => {
      series.sort((a, b) => a[I.strike] - b[I.strike] || a[I.tipo].localeCompare(b[I.tipo]) || a[I.serie].localeCompare(b[I.serie]));
      for (const s of series) {
        const r = resumo[s[I.tipo]];
        r.series++; r.negocios += s[I.negocios]; r.volume += s[I.volume]; r.emAberto += s[I.emAberto] || 0;
      }
      return { d: venc, series };
    });
    for (const r of Object.values(resumo)) r.volume = Math.round(r.volume * 100) / 100;
    p.resumo = resumo;
  }
  return { papeis, conferencia: { semCadastro: conferencia.semCadastro, strikeDiferente: conferencia.strikeDiferente, semPrecoDoObjeto: [...conferencia.semPrecoDoObjeto] } };
}

/** O que vai para o arquivo diário: o total em aberto por papel, compra e venda (a parte que não volta). */
// Colunas do arquivo diário. Desde 18/11/2026 (gráfico do em aberto e do descoberto, pedido do dono) o dia
// guarda também a divisão pelo lado de quem vendeu; o arquivo de 16/11/2026 tinha só as duas primeiras.
export const COLUNAS_DIA = ['emAberto', 'series', 'coberto', 'travado', 'descoberto'];
export function totaisEmAberto(cadastro, posicoes) {
  const por = {};
  for (const [serie, p] of Object.entries(posicoes)) {
    const c = cadastro[serie];
    if (!c || !(p.total > 0)) continue;
    const t = (por[c.objeto] ||= { C: [0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0] });
    const linha = t[c.tipo];
    linha[0] += p.total; linha[1]++;
    linha[2] += p.coberto || 0; linha[3] += p.travado || 0; linha[4] += p.descoberto || 0;
  }
  return por;
}

/** O ZIP da B3 tem uma entrada só: cabeçalho local e o resto no inflateRaw, em streaming. */
function abrirZip(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  const cab = Buffer.alloc(30);
  fs.readSync(fd, cab, 0, 30, 0);
  fs.closeSync(fd);
  if (cab.readUInt32LE(0) !== 0x04034b50) throw new Error(`${arquivo} não parece ZIP`);
  const inicio = 30 + cab.readUInt16LE(26) + cab.readUInt16LE(28);
  const bruto = fs.createReadStream(arquivo, { start: inicio });
  return cab.readUInt16LE(8) === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
}

/**
 * Os dois últimos pregões do COTAHIST do ano: o fechamento à vista de cada papel e as opções. Fica com
 * as duas maiores datas vistas, sem depender da ordem das linhas no arquivo.
 */
async function ultimosPregoes(arquivo) {
  const dias = new Map();
  const leitor = readline.createInterface({ input: abrirZip(arquivo), crlfDelay: Infinity });
  for await (const linha of leitor) {
    const data = linha.length > 10 && linha.slice(0, 2) === '01' ? dataIso(linha.slice(2, 10)) : null;
    if (!data) continue;
    if (!dias.has(data)) {
      if (dias.size >= 2 && data < [...dias.keys()].sort()[0]) continue;
      dias.set(data, { vista: {}, opcoes: {} });
      if (dias.size > 2) dias.delete([...dias.keys()].sort()[0]);
    }
    const tp = linha.slice(24, 27);
    if (tp !== '010' && tp !== '070' && tp !== '080') continue;
    const l = lerLinhaCotahist(linha);
    if (!l) continue;
    const dia = dias.get(data);
    if (l.mercado === '010') { if (fin(l.ultimo)) dia.vista[l.codigo] = l.ultimo; } else dia.opcoes[l.codigo] = l;
  }
  const [anterior, ultimo] = [...dias.keys()].sort();
  return { d: ultimo, dAnterior: anterior ?? null, pregao: dias.get(ultimo), anterior: anterior ? dias.get(anterior).opcoes : {} };
}

/**
 * Primeira data, da mais nova para trás, em que a tabela do BDI tem linhas. Erro do servidor num dia
 * passa para o dia anterior: em 17/11/2026 o cadastro do dia respondeu 500 às 22h19, depois de ter
 * respondido às 22h01, e a rodada inteira caía por isso.
 */
async function tabelaMaisRecente(nome, datas, opcoes) {
  for (const d of datas) {
    try {
      const linhas = await tabelaDoDia(nome, d, opcoes);
      if (linhas.length) return { d, linhas };
      console.log(`  ${nome} de ${d}: ainda sem dados na B3`);
    } catch (erro) {
      console.log(`  aviso: ${nome} de ${d} falhou (${erro.message}); vale o pregão anterior`);
    }
  }
  return { d: null, linhas: [] };
}

async function principal() {
  const ano = new Date().getFullYear();
  let zip = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  if (!fs.existsSync(zip)) zip = path.join(CACHE, `COTAHIST_A${ano - 1}.ZIP`);
  if (!fs.existsSync(zip)) throw new Error(`sem o COTAHIST do ano em cache/ (rode npm run cotahist)`);
  console.log(`\n  Opções (B3): lendo ${path.basename(zip)}`);
  const { d, dAnterior, pregao, anterior } = await ultimosPregoes(zip);
  if (!d) throw new Error('COTAHIST sem pregão');
  console.log(`  pregão de ${d}: ${Object.keys(pregao.opcoes).length} séries negociadas, ${Object.keys(pregao.vista).length} papéis à vista`);

  // Pregões da base de preço, do mais novo para trás, a partir do pregão do COTAHIST.
  const calendario = JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-precos.json'), 'utf8')).datas || [];
  const ate = (x) => [...new Set([d, ...calendario])].filter((y) => y <= x).sort().reverse();
  const cad = await tabelaMaisRecente('InstrumentsEquities', ate(d).slice(0, 3), { filtro: (l) => l.SctyCtgyNm === 'OPTION ON EQUITIES' });
  if (!cad.linhas.length) throw new Error('cadastro de instrumentos do BDI vazio nos últimos pregões');
  const cadastro = cadastroDasOpcoes(cad.linhas);
  console.log(`  cadastro de ${cad.d}: ${Object.keys(cadastro).length} séries listadas`);
  const pos = await tabelaMaisRecente('OpenPositionsEquities', ate(d).slice(0, 4), { filtro: (l) => /^EQUITY (CALL|PUT)$/.test(String(l.SgmtNm || '')) });
  const posicoes = posicoesDasOpcoes(pos.linhas);
  console.log(`  posições em aberto de ${pos.d || 'nenhum pregão'}: ${Object.keys(posicoes).length} séries`);

  const { papeis, conferencia } = montarGrades({ cadastro, pregao, anterior, posicoes, d });
  const nSeries = Object.values(papeis).reduce((s, p) => s + p.venc.reduce((a, v) => a + v.series.length, 0), 0);
  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · COTAHIST (preços do pregão), Boletim Diário (BDI): cadastro de instrumentos e posições em aberto de opções',
    aviso: 'Preço em reais por opção; quantidade, negócios e posição em aberto em opções (uma opção = uma ação). Série sem negócio no pregão fica sem preço.',
    d, dAnterior, dCadastro: cad.d, dPosicoes: pos.d, colunas: COLUNAS, papeis, conferencia,
  }));
  if (!ENSAIO && pos.d) {
    fs.mkdirSync(PASTA_DIAS, { recursive: true });
    fs.writeFileSync(path.join(PASTA_DIAS, `${pos.d}.json`), JSON.stringify({ data: pos.d, colunas: COLUNAS_DIA, papeis: totaisEmAberto(cadastro, posicoes) }));
  }
  console.log(`  ${Object.keys(papeis).length} papéis com opções, ${nSeries} séries na grade (vencem depois de ${d}, com negócio ou posição)`);
  if (conferencia.semCadastro.length) console.log(`  aviso: ${conferencia.semCadastro.length} séries negociadas sem cadastro (${conferencia.semCadastro.slice(0, 6).join(', ')})`);
  if (conferencia.strikeDiferente.length) console.log(`  aviso: ${conferencia.strikeDiferente.length} séries com strike do COTAHIST diferente do cadastro (${conferencia.strikeDiferente.slice(0, 4).join('; ')})`);
  if (conferencia.semPrecoDoObjeto.length) console.log(`  aviso: ${conferencia.semPrecoDoObjeto.length} papéis-objeto sem fechamento no pregão (${conferencia.semPrecoDoObjeto.slice(0, 8).join(', ')})`);
  console.log(`  gravado em ${path.relative(RAIZ, SAIDA)}${ENSAIO ? ' (ensaio: o arquivo diário não foi tocado)' : ''}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
