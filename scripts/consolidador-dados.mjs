// Meu Prisma (research/meu-prisma.js): o que a carteira de quem visita precisa para os papéis FORA das 254
// ações, units e BDRs do pacote do site, que o dados.js não traz: FIIs, Fiagros, ETFs e as ações menos
// líquidas que têm histórico de preço em historico/precos/.
//
//   node scripts/consolidador-dados.mjs            grava historico/consolidador.json
//   node scripts/consolidador-dados.mjs --relatorio só a cobertura, sem gravar
//
// Pedido do dono, 16/11/2026: "corrija essas coisas pra ficar completo" (FIIs e ETFs no Meu Prisma).
//
// Fontes, uma por pedaço, e nenhuma conta da B3 em massa (ela corta o IP depois de algumas centenas):
// - Preço: historico/precos/<TICKER>.json, já publicado e ajustado por evento (historico-precos.mjs).
// - Evento (desdobramento, grupamento, bonificação): o MESMO que ajustou essa série, lido do próprio
//   cache dela (cache/historico-precos.json: `b` bruto e `c` ajustado; o fator é a razão c/b). Assim a
//   compra antiga e o provento nominal vão para a escala exata da série publicada.
// - Tipo e nome: o COTAHIST do ano (código BDI 12 é FII; no 14, o nome separa Fiagro, FI-Infra e ETF).
// - Proventos: FII e Fiagro pela página de rendimentos do Fundamentus (histórico inteiro, valor nominal da
//   época, levado à escala de hoje pelo fator da série); ação pela ficha (`valorAjustado`), como no site.
//   O Fundamentus arredonda em duas casas (MXRF11 de out/2026: 0,10 onde a B3 diz 0,095), então os 12
//   meses que a B3 publica (`GetListedSupplementFunds`, só a cota: ISIN `BR<código>CTF`, sem os recibos de
//   subscrição) trocam o valor dele e acrescentam o anúncio que ele ainda não tem. Poucos por rodada
//   (CONSOLIDADOR_B3_MAX, 40), dois segundos entre um e outro, guardados 7 dias, e a primeira falha para as
//   consultas da rodada: B3 que não respondeu deixa o valor do Fundamentus, nunca apaga rendimento.
//   O Fundamentus parou de atualizar os Fiagros em meados de 2025; o que fica entre o último dele e o
//   primeiro da B3 vem do aviso oficial de rendimento na FundosNet (fnet.bmfbovespa.com.br, "Rendimentos
//   e Amortizações", XML com data-base, valor e pagamento), uma busca por fundo e um documento por mês do
//   buraco, guardados para sempre (documento entregue não muda; reenvio tem id novo). Buraco que nem ela
//   cobre fica declarado no papel (`lacuna`), nunca preenchido no chute.
// O que fica de fora, e por quê, vai no arquivo (`fora`) para a tela dizer: FI-Infra (o Fundamentus não
// tem os rendimentos e a B3 só dá 12 meses), BDR fora dos 67 do site (sem proventos com histórico) e
// ação sem ficha. Preço sem provento ao lado de índice com provento é a conta errada que o site já corrigiu.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// CONSOLIDADOR_SAIDA grava em outro arquivo, para ensaiar sem tocar no que o deploy da noite leva.
const SAIDA = process.env.CONSOLIDADOR_SAIDA ? path.resolve(process.env.CONSOLIDADOR_SAIDA) : path.join(RAIZ, 'historico', 'consolidador.json');
const CACHE_TIPOS = path.join(RAIZ, 'cache', 'consolidador-tipos.json');
const CACHE_FII = path.join(RAIZ, 'cache', 'consolidador-fundamentus.json');
const CACHE_B3 = path.join(RAIZ, 'cache', 'consolidador-b3.json');
const CACHE_FNET = path.join(RAIZ, 'cache', 'consolidador-fundosnet.json');
const MAX_FNET = Number(process.env.CONSOLIDADOR_FNET_MAX ?? 150);
const SO_RELATORIO = process.argv.includes('--relatorio');
const DIAS_CACHE = 6;
const DIAS_CACHE_B3 = 7;
const MAX_CONSULTAS = Number(process.env.CONSOLIDADOR_MAX || 400);
const MAX_B3 = Number(process.env.CONSOLIDADOR_B3_MAX ?? 40);
const UA = 'Mozilla/5.0 (Macintosh) trading-floor/0.1';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c) => (fin(x) ? Number(x.toFixed(c)) : null);
const lerJson = (f, padrao) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } };
const hojeIso = new Date().toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** fetch com prazo e UMA nova tentativa, 5 s depois, quando o prazo estoura (a FundosNet às vezes leva 30 s). */
async function buscar(url, headers, prazo) {
  try { return await fetch(url, { headers, signal: AbortSignal.timeout(prazo) }); } catch (e) {
    if (e?.name !== 'TimeoutError' && e?.name !== 'AbortError') throw e;
    await espera(5000);
    return fetch(url, { headers, signal: AbortSignal.timeout(prazo) });
  }
}

// ------------------------------------------------------------------ o que o site já cobre
function lerPacote() {
  const s = fs.readFileSync(path.join(RAIZ, 'research', 'dados.js'), 'utf8');
  return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
}
const pacote = lerPacote();
const doSite = new Set(Object.keys(pacote.empresas));
const desde = pacote.datas[0];
const DESDE_EVENTOS = '2018-01-01';

// ------------------------------------------------------------------ preço e fator de evento
const hist = lerJson(path.join(RAIZ, 'cache', 'historico-precos.json'), null);
if (!hist?.series || !hist?.datas) { console.error('  falta cache/historico-precos.json (rode historico:precos)'); process.exit(1); }
const publicos = fs.readdirSync(path.join(RAIZ, 'historico', 'precos')).map((f) => f.replace(/\.json$/, '')).filter((t) => /^[A-Z0-9]{4,6}$/.test(t));
const fora = publicos.filter((t) => !doSite.has(t));

/** Razão ajustado/bruto por data (o fator acumulado de evento) do papel, na janela do site (ou desde `de`). */
function razoes(t, de = desde) {
  const s = hist.series[t];
  if (!s?.b || !s?.c) return null;
  const out = [];
  for (let k = 0; k < s.c.length; k++) {
    const d = hist.datas[s.i + k];
    if (!d || d < de) continue;
    const b = s.b[k]; const c = s.c[k];
    if (fin(b) && b > 0 && fin(c) && c > 0) out.push([d, c / b]);
  }
  return out.length ? out : null;
}
/** Eventos da janela no formato do site ([data-limite, fator]): onde a razão muda mais que 0,5%. */
function eventos(rz) {
  const ev = [];
  for (let k = 0; k + 1 < rz.length; k++) {
    const f = rz[k][1] / rz[k + 1][1];
    if (Math.abs(f - 1) > 0.005) ev.push([rz[k][0], rd(f, 8)]);
  }
  return ev;
}
/** Fator para levar um valor nominal da data `d` à escala de hoje: razão em d sobre a razão de hoje. */
function escalaEm(rz, d) {
  if (!rz) return 1;
  const ult = rz[rz.length - 1][1];
  let r = rz[0][1];
  for (const [dd, x] of rz) { if (dd <= d) r = x; else break; }
  return r / ult;
}

// ------------------------------------------------------------------ tipo e nome pelo COTAHIST do ano
async function tiposDoCotahist(faltam) {
  const ano = new Date().getFullYear();
  const achados = {};
  for (const a of [ano, ano - 1]) {
    const zip = path.join(RAIZ, 'cache', `COTAHIST_A${a}.ZIP`);
    if (!fs.existsSync(zip) || !faltam.size) continue;
    const proc = spawn('unzip', ['-p', zip]);
    const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
    for await (const linha of rl) {
      if (!linha.startsWith('01') || linha.slice(24, 27) !== '010') continue;
      const t = linha.slice(12, 24).trim();
      if (!faltam.has(t)) continue;
      achados[t] = { bdi: linha.slice(10, 12), nome: linha.slice(27, 39).trim(), especi: linha.slice(39, 49).trim(), ano: a, isin: linha.slice(230, 242).trim() || null };
    }
    for (const t of Object.keys(achados)) faltam.delete(t);
  }
  return achados;
}
function tipoDe(t, x) {
  if (/3[1-9]$/.test(t)) return 'bdr';
  if (!x) return null;
  if (x.bdi === '12') return 'fii';
  if (x.bdi === '14') {
    if (/FIAGRO/.test(x.nome)) return 'fiagro';
    if (/INFR|FIC IE|FI IE/.test(x.nome)) return 'fiinfra';
    return 'etf';
  }
  if (/^UNT/.test(x.especi)) return 'unit';
  return 'acao';
}

// ------------------------------------------------------------------ rendimentos de FII e Fiagro
const paraData = (s) => { const m = String(s).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const paraNumero = (s) => { const n = Number(String(s).trim().replace(/\./g, '').replace(',', '.')); return fin(n) ? n : null; };
async function rendimentosFundamentus(t) {
  const r = await fetch(`https://www.fundamentus.com.br/fii_proventos.php?papel=${t}&tipo=2`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const html = new TextDecoder('iso-8859-1').decode(await r.arrayBuffer());
  const linhas = [...html.matchAll(/<tr[^>]*>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g)]
    .map((m) => [paraData(m[1]), String(m[2]).trim(), paraData(m[3]), paraNumero(m[4])])
    .filter(([dc, , , v]) => dc && fin(v) && v > 0);
  return linhas;
}
/**
 * Os 12 meses de rendimento que a B3 publica para o fundo, no mesmo formato das linhas do Fundamentus.
 * Só a cota negociada (o ISIN do ticker no COTAHIST; sem ele, BR<código>CTF): a resposta traz junto o que foi
 * pago aos recibos de subscrição e a outras séries de cota, com outro ISIN e outro valor (MXRF11 em jul/2026:
 * 0,10 na cota, 0,06 e 0,02 em dois recibos). Fundo que a B3 não
 * conhece volta null; falha de rede ou resposta que não é JSON (o corte de IP) sobe como erro.
 */
async function rendimentosB3(t, isin) {
  const codigo = t.slice(0, 4);
  const pedido = Buffer.from(JSON.stringify({ cnpj: '0', identifierFund: codigo, typeFund: 7 })).toString('base64');
  const r = await buscar(`https://sistemaswebb3-listados.b3.com.br/fundsProxy/fundsCall/GetListedSupplementFunds/${pedido}`, { 'User-Agent': UA }, 30000);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  if (!d || typeof d !== 'object') throw new Error('resposta vazia');
  if (!d.code) return null;
  // Pelo ISIN do ticker no COTAHIST: o GZIT11 tem duas séries de cota CTF na mesma lista (jan/2026: 0,78 na
  // negociada e 0,2569 na outra), e somar as duas inflava o mês. Sem o ISIN, o padrão da cota.
  const cota = new RegExp(`^BR${codigo}CTF`);
  const daCota = (x) => (isin ? (x.isinCode || x.assetIssued) === isin : cota.test(x.isinCode || x.assetIssued || ''));
  return (Array.isArray(d.cashDividends) ? d.cashDividends : [])
    .filter(daCota)
    .map((x) => [paraData(x.lastDatePrior), /AMORT/i.test(x.label || '') ? 'Amortização' : 'Rendimento', paraData(x.paymentDate), paraNumero(x.rate)])
    .filter(([dc, , , v]) => dc && fin(v) && v > 0);
}
/** Avisos de "Rendimentos e Amortizações" do fundo na FundosNet: [{ id, ref (AAAA-MM-DD) }], do mais novo. */
async function avisosFundosNet(t) {
  const q = new URLSearchParams({ d: '1', s: '0', l: '100', 'o[0][dataEntrega]': 'desc', idCategoriaDocumento: '14', idTipoDocumento: '41', idEspecieDocumento: '0', palavraChave: t });
  const r = await buscar(`https://fnet.bmfbovespa.com.br/fnet/publico/pesquisarGerenciadorDocumentosDados?${q}`, { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' }, 60000);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  if (!Array.isArray(d?.data)) throw new Error('resposta sem lista');
  return d.data.filter((x) => x.situacaoDocumento === 'A' && /Rendimentos e Amortiza/i.test(x.tipoDocumento || '')).map((x) => ({ id: x.id, ref: paraData(x.dataReferencia) })).filter((x) => x.id && x.ref);
}
/** As linhas do aviso estruturado (XML) que são da cota `t`, no formato das do Fundamentus. */
async function linhasDoAviso(id, t) {
  const r = await buscar(`https://fnet.bmfbovespa.com.br/fnet/publico/downloadDocumento?id=${id}`, { 'User-Agent': UA }, 60000);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const xml = await r.text();
  if (!/<DadosEconomicoFinanceiros/.test(xml)) throw new Error('documento sem o XML estruturado');
  const campo = (s, nome) => (s.match(new RegExp(`<${nome}>([^<]*)</${nome}>`)) || [])[1]?.trim() || '';
  const cota = new RegExp(`^BR${t.slice(0, 4)}CTF`);
  const out = [];
  for (const [, p] of xml.matchAll(/<Provento>([\s\S]*?)<\/Provento>/g)) {
    if (campo(p, 'CodNegociacao') !== t && !cota.test(campo(p, 'CodISIN'))) continue;
    // A amortização vem com atributo (<Amortizacao tipo="Parcial">, KOPA11 em out/2026: 2,2 de rendimento e 9,5).
    for (const [, tipo, corpo] of p.matchAll(/<(Rendimento|Amortizacao)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
      const bruto = campo(corpo, 'ValorProvento');
      const v = Number(/,/.test(bruto) && !/\./.test(bruto) ? bruto.replace(',', '.') : bruto);
      const dc = campo(corpo, 'DataBase');
      if (/^\d{4}-\d{2}-\d{2}$/.test(dc) && fin(v) && v > 0) out.push([dc, tipo === 'Amortizacao' ? 'Amortização' : 'Rendimento', campo(corpo, 'DataPagamento') || null, v]);
    }
  }
  return out;
}
/**
 * Rendimentos do fundo com data-com DEPOIS de `de` e ANTES de `ate`, pelos avisos da FundosNet. `completo`
 * só quando há busca que cubra o buraco, todos os documentos dela vieram e um pagador mensal (pela B3) tem
 * um aviso por mês do buraco. Busca nova que falha usa a anterior, se ela cobrir o mesmo buraco.
 */
async function tapaBuraco(t, de, ate, mensal, cache, cont) {
  const f = (cache[t] ||= { docs: {} });
  const pode = () => !cont.parou && cont.consultas < MAX_FNET && !SO_RELATORIO;
  const cobre = (b) => b && b.de <= de && b.ate >= ate;
  if (!(f.busca && f.busca.de === de && f.busca.ate === ate) && pode()) {
    if (cont.consultas) await espera(1000);
    cont.consultas++;
    try {
      const avisos = await avisosFundosNet(t);
      const limite = new Date(Date.parse(ate) + 15 * 86400000).toISOString().slice(0, 10);
      f.busca = { em: hojeIso, de, ate, ids: avisos.filter((x) => x.ref > de && x.ref <= limite).map((x) => x.id) };
    } catch (err) { cont.parou = `${t}: ${err.message}`; }
  }
  if (!cobre(f.busca)) return { linhas: [], completo: false };
  let completo = true;
  for (const id of f.busca.ids) {
    if (f.docs[id]) continue;
    if (!pode()) { completo = false; break; }
    await espera(1000);
    cont.consultas++;
    try { f.docs[id] = { linhas: await linhasDoAviso(id, t) }; } catch (err) { cont.parou = `${t} aviso ${id}: ${err.message}`; completo = false; break; }
  }
  // Reenvio do mesmo mês: vale o documento mais novo (id maior), com todas as linhas dele para aquela data.
  const porChave = new Map();
  for (const id of [...f.busca.ids].sort((a, b) => a - b)) {
    const doDoc = new Map();
    for (const l of f.docs[id]?.linhas || []) {
      if (!(l[0] > de && l[0] < ate)) continue;
      const k = `${l[0]}|${/amort/i.test(l[1]) ? 'a' : 'r'}`;
      if (!doDoc.has(k)) doDoc.set(k, []);
      doDoc.get(k).push(l);
    }
    for (const [k, ls] of doDoc) porChave.set(k, ls);
  }
  const linhas = [...porChave.values()].flat();
  const meses = new Set(linhas.filter((l) => !/amort/i.test(l[1])).map((l) => l[0].slice(0, 7))).size;
  if (mensal && meses < Math.floor(diasEntre(de, ate) / 31)) completo = false;
  return { linhas, completo };
}
/**
 * Junta as duas fontes: data-com e tipo (rendimento ou amortização) que a B3 publica valem pela B3, com o
 * valor dela, e o resto fica como o Fundamentus deu. Devolve também o que mudou, para o log.
 */
function combinarComB3(linhasF, linhasB3) {
  const chave = ([dc, tp]) => `${dc}|${/amort/i.test(tp) ? 'a' : 'r'}`;
  const soma = (ls) => ls.reduce((s, l) => s + l[3], 0);
  const agrupar = (ls) => { const m = new Map(); for (const l of ls) { const k = chave(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); } return m; };
  const daB3 = agrupar(linhasB3);
  const doF = agrupar(linhasF);
  const out = linhasF.filter((l) => !daB3.has(chave(l)));
  let trocadas = 0; let novas = 0; const divergentes = [];
  for (const [k, ls] of daB3) {
    out.push(...ls);
    const f = doF.get(k);
    if (!f) { novas++; continue; }
    const dif = soma(ls) - soma(f);
    if (Math.abs(dif) > 1e-9) trocadas++;
    // Mais que o arredondamento de duas casas não é o mesmo número: vale a B3, e o caso vai para o log.
    if (Math.abs(dif) > 0.0051) divergentes.push(`${k.slice(0, 10)} ${rd(soma(f), 4)}→${rd(soma(ls), 6)}`);
  }
  return { linhas: out.sort((a, b) => a[0].localeCompare(b[0])), trocadas, novas, divergentes };
}
/**
 * O Fundamentus guarda o aviso reenviado junto do cancelado: mesma data-com, tipo e valor, com o pagamento
 * de 1 a 7 dias depois (FIIB11 em fev/2025: 3,75 pago em 10/03 e em 11/03; a FundosNet mostra o primeiro
 * como cancelado no BCIA11) ou com o ano trocado (FGAA11: 13/06/2025 e 13/06/2026). Fica um, o de pagamento
 * mais cedo a partir da data-com. Parcela de verdade (mesmo valor, um mês ou mais depois) fica.
 */
function semReenvio(linhas) {
  const grupos = new Map();
  for (const l of linhas) {
    const k = `${l[0]}|${/amort/i.test(l[1]) ? 'a' : 'r'}|${l[3]}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const out = [];
  for (const ls of grupos.values()) {
    const ord = [...ls].sort((a, b) => String(a[2] || '').localeCompare(String(b[2] || '')));
    const ficam = [];
    for (const l of ord) {
      const igual = ficam.find((f) => f[2] && l[2] && (Math.abs(diasEntre(f[2], l[2])) <= 7 || (f[2].slice(5) === l[2].slice(5) && f[2] >= l[0])));
      if (!igual) ficam.push(l);
    }
    out.push(...ficam);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
/**
 * O que a B3 já mostrou fica: ela só publica 12 meses, e o mês que sai da janela dela continua valendo
 * pelo número exato que ela deu. Dentro da janela nova vale só o que ela lista agora (o que sumiu foi
 * cancelado ou corrigido).
 */
function unirB3(velhas, novas) {
  if (!novas.length) return velhas || [];
  const ini = novas.reduce((m, [dc]) => (dc < m ? dc : m), '9999-12-31');
  return [...(velhas || []).filter(([dc]) => dc < ini), ...novas].sort((a, b) => a[0].localeCompare(b[0]));
}

// ------------------------------------------------------------------ proventos de ação pela ficha
const fichas = lerJson(path.join(RAIZ, 'cache', 'fichas.json'), {});
const fichasPorTicker = new Map();
for (const f of Object.values(fichas.fichas || fichas)) for (const p of f?.proventos || []) { if (!fichasPorTicker.has(p.ticker)) fichasPorTicker.set(p.ticker, []); fichasPorTicker.get(p.ticker).push(p); }
const NATUREZA_FICHA = { DIVIDENDO: 'dividendo', JCP: 'jcp', 'REST CAP DIN': 'restituicao' };

// ------------------------------------------------------------------ montagem
async function principal() {
  const tipos = lerJson(CACHE_TIPOS, {});
  // O ISIN entrou depois (16/11/2026): quem está no cache sem ele é relido uma vez; não achado fica null.
  const faltam = new Set(fora.filter((t) => (!tipos[t] || !('isin' in tipos[t])) && !/3[1-9]$/.test(t)));
  const semIsin = [...faltam].filter((t) => tipos[t]);
  if (faltam.size) Object.assign(tipos, await tiposDoCotahist(faltam));
  for (const t of semIsin) if (!('isin' in tipos[t])) tipos[t].isin = null;
  if (!SO_RELATORIO) fs.writeFileSync(CACHE_TIPOS, JSON.stringify(tipos));

  const cacheFii = lerJson(CACHE_FII, {});
  const cacheB3 = lerJson(CACHE_B3, {});
  const cacheFnet = lerJson(CACHE_FNET, {});
  let consultas = 0;
  const b3 = { consultas: 0, parou: null, fundos: 0, trocadas: 0, novas: 0, divergentes: [] };
  const fnet = { consultas: 0, parou: null, fundos: 0, linhas: 0, lacunas: [] };
  const papeis = {};
  const motivo = {};
  const relatorio = { porTipo: {}, saltos: [] };
  // Fiagro primeiro: as consultas à B3 da rodada são poucas, e é ele que está sem dado recente no
  // Fundamentus; FII só tem o arredondamento.
  const fila = [...fora].sort((a, b) => (tipoDe(a, tipos[a]) === 'fiagro' ? 0 : 1) - (tipoDe(b, tipos[b]) === 'fiagro' ? 0 : 1));
  for (const t of fila) {
    const x = tipos[t];
    const tipo = tipoDe(t, x);
    relatorio.porTipo[tipo || 'desconhecido'] = (relatorio.porTipo[tipo || 'desconhecido'] || 0) + 1;
    if (!tipo) { motivo[t] = 'sem negócio no COTAHIST dos dois últimos anos'; continue; }
    if (tipo === 'bdr') { motivo[t] = 'BDR fora dos cobertos pelo site, sem proventos com histórico'; continue; }
    if (tipo === 'fiinfra') { motivo[t] = 'FI-Infra: sem o histórico de rendimentos (a B3 só dá 12 meses)'; continue; }
    const rz = razoes(t);
    if (!rz) { motivo[t] = 'sem preço na janela do site'; continue; }
    // Salto de preço de mais de 40% num pregão, na série já ajustada, é evento que faltou: a série não serve.
    const s = hist.series[t];
    let salto = null;
    for (let k = 1; k < s.c.length; k++) {
      const d = hist.datas[s.i + k];
      if (!d || d < desde) continue;
      const a = s.c[k - 1]; const b = s.c[k];
      if (fin(a) && a > 0 && fin(b) && Math.abs(b / a - 1) > 0.4) { salto = `${d} ${rd((b / a - 1) * 100, 0)}%`; break; }
    }
    if (salto) { relatorio.saltos.push(`${t} ${salto}`); motivo[t] = 'salto de preço sem evento conhecido'; continue; }

    let pv = [];
    let lacuna = null;
    if (tipo === 'fii' || tipo === 'fiagro') {
      let c = cacheFii[t];
      if ((!c || diasEntre(c.em, hojeIso) >= DIAS_CACHE) && consultas < MAX_CONSULTAS && !SO_RELATORIO) {
        consultas++;
        try { const l = await rendimentosFundamentus(t); if (l) c = cacheFii[t] = { em: hojeIso, linhas: l }; } catch { /* fica o anterior */ }
        await espera(300);
      }
      if (!c) { motivo[t] = 'rendimentos ainda não buscados'; continue; }
      let e = cacheB3[t];
      if ((!e || diasEntre(e.em, hojeIso) >= DIAS_CACHE_B3) && !b3.parou && b3.consultas < MAX_B3 && !SO_RELATORIO) {
        if (b3.consultas) await espera(2000);
        b3.consultas++;
        try { const novas = await rendimentosB3(t, x?.isin); e = cacheB3[t] = { em: hojeIso, linhas: novas ? unirB3(e?.linhas, novas) : (e?.linhas ?? null) }; } catch (err) { b3.parou = `${t}: ${err.message}`; }
      }
      const doF = semReenvio(c.linhas);
      let linhas = doF;
      if (e?.linhas?.length) {
        const j = combinarComB3(doF, e.linhas);
        linhas = j.linhas;
        b3.fundos++; b3.trocadas += j.trocadas; b3.novas += j.novas;
        for (const d of j.divergentes) b3.divergentes.push(`${t} ${d}`);
      }
      // O buraco entre o último rendimento do Fundamentus (ou, sem nenhum, o primeiro pregão da janela) e
      // o primeiro da B3: os Fiagros desde 2025, e o BTAG11, que o Fundamentus nunca teve.
      if (e?.linhas?.length) {
        const fimF = doF.length ? doF.reduce((m, [dc]) => (dc > m ? dc : m), '') : new Date(Date.parse(rz[0][0]) - 86400000).toISOString().slice(0, 10);
        const iniB3 = e.linhas.reduce((m, [dc]) => (dc < m ? dc : m), '9999-12-31');
        if (diasEntre(fimF, iniB3) > 40) {
          const g = await tapaBuraco(t, fimF, iniB3, e.linhas.length >= 10, cacheFnet, fnet);
          if (g.linhas.length) { linhas = [...linhas, ...g.linhas].sort((a, b) => a[0].localeCompare(b[0])); fnet.fundos++; fnet.linhas += g.linhas.length; }
          if (!g.completo) lacuna = [fimF, iniB3];
        }
      }
      // Provento faltando por meses inteiros é rentabilidade errada sem aviso: o fundo fica de fora, com o
      // motivo, até a FundosNet fechar o buraco numa rodada seguinte.
      if (lacuna) { motivo[t] = `rendimentos sem fonte entre ${lacuna[0]} e ${lacuna[1]}`; fnet.lacunas.push(`${t} ${lacuna[0]}→${lacuna[1]}`); continue; }
      pv = linhas.filter(([dc]) => dc >= desde).map(([dc, tp, pag, v]) => [dc, rd(v * escalaEm(rz, dc), 6), pag || null, /amort/i.test(tp) ? 'restituicao' : 'rendimento']);
      // FII que não pagou nada em três anos é fonte que falhou, não fundo sem rendimento: fica de fora.
      if (!pv.length) { motivo[t] = 'sem rendimentos na fonte'; continue; }
    } else if (tipo === 'acao' || tipo === 'unit') {
      const l = fichasPorTicker.get(t);
      if (!l) { motivo[t] = 'ação sem ficha de proventos'; continue; }
      pv = l.filter((p) => p.dataCom >= desde && NATUREZA_FICHA[p.tipo]).map((p) => [p.dataCom, rd(p.valorAjustado ?? p.valor, 6), p.pagamento || null, NATUREZA_FICHA[p.tipo]]).filter((p) => fin(p[1]) && p[1] > 0);
    }
    // ETF: o preço já leva o que o fundo reinveste; os poucos que distribuem ficam marcados para a tela.
    // Eventos desde 2018, não só os da janela (17/11/2026): a importação da Minha Carteira junta os negócios
    // de antes da janela numa posição inicial, e a quantidade e o preço médio dependem dos eventos do meio.
    papeis[t] = { n: x?.nome || t, tipo, pv: pv.sort((a, b) => a[0].localeCompare(b[0])), ev: eventos(razoes(t, DESDE_EVENTOS) || rz) };
  }
  if (!SO_RELATORIO) { fs.writeFileSync(CACHE_FII, JSON.stringify(cacheFii)); fs.writeFileSync(CACHE_B3, JSON.stringify(cacheB3)); fs.writeFileSync(CACHE_FNET, JSON.stringify(cacheFnet)); }

  const tipoConta = {};
  for (const p of Object.values(papeis)) tipoConta[p.tipo] = (tipoConta[p.tipo] || 0) + 1;
  console.log(`\n  fora do site com preço: ${fora.length} · entram ${Object.keys(papeis).length} (${Object.entries(tipoConta).map(([k, v]) => `${v} ${k}`).join(', ')}) · ficam de fora ${Object.keys(motivo).length}`);
  const porMotivo = {};
  for (const [t, m] of Object.entries(motivo)) (porMotivo[m] ||= []).push(t);
  for (const [m, ts] of Object.entries(porMotivo)) console.log(`  de fora, ${m}: ${ts.length} (${ts.slice(0, 12).join(' ')}${ts.length > 12 ? '…' : ''})`);
  console.log(`  consultas ao Fundamentus nesta rodada: ${consultas}`);
  console.log(`  B3: ${b3.consultas} consultas nesta rodada${b3.parou ? ` (parou em ${b3.parou})` : ''}; valor exato em ${b3.fundos} fundos: ${b3.trocadas} rendimentos corrigidos, ${b3.novas} acrescentados`);
  if (fnet.consultas || fnet.fundos || fnet.lacunas.length) console.log(`  FundosNet: ${fnet.consultas} consultas${fnet.parou ? ` (parou em ${fnet.parou})` : ''}; buraco Fundamentus→B3 tapado em ${fnet.fundos} fundos (${fnet.linhas} rendimentos)${fnet.lacunas.length ? `; ainda aberto em ${fnet.lacunas.length}: ${fnet.lacunas.slice(0, 10).join('; ')}` : ''}`);
  if (b3.divergentes.length) console.log(`  B3 x Fundamentus além do arredondamento (vale a B3): ${b3.divergentes.slice(0, 15).join('; ')}${b3.divergentes.length > 15 ? ` e mais ${b3.divergentes.length - 15}` : ''}`);
  const semRend = Object.entries(papeis).filter(([, p]) => (p.tipo === 'fii' || p.tipo === 'fiagro') && !p.pv.length).map(([t]) => t);
  if (semRend.length) console.log(`  FII/Fiagro sem rendimento na janela (conferir): ${semRend.join(' ')}`);
  if (SO_RELATORIO) return;
  const saida = { geradoEm: new Date().toISOString(), desde, papeis, fora: motivo };
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify(saida));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  console.log(`  gravado ${path.relative(RAIZ, SAIDA)} (${(fs.statSync(SAIDA).size / 1024).toFixed(0)} KB)\n`);
}

principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
