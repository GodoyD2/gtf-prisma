#!/usr/bin/env node
/*
 * Movimentação de administradores e controladores do site público (historico/insiders/), página #/insiders e seção da
 * página da ação, desde 25/11/2026. Pedido do dono (bloco 5 das melhorias): o que diretores, conselheiros e controladores
 * compraram e venderam das ações da própria companhia.
 *
 * - FONTE: dados abertos da CVM, "Valores Mobiliários negociados e detidos" (art. 11 da Resolução CVM 44, antiga ICVM
 *   358), arquivo consolidado `vlmo_cia_aberta_con_<ano>.csv` dentro de cache/vlmo_cia_aberta_<ano>.zip. A companhia
 *   entrega até o 10º dia do mês seguinte, uma posição por grupo (controlador, conselho, diretoria, conselho fiscal,
 *   órgão estatutário), SEM o nome das pessoas: o site também não tem.
 * - SÓ NEGÓCIO EM BOLSA: "Compra à vista" e "Venda à vista" de ações da própria companhia (Tipo_Empresa "Companhia").
 *   Plano de remuneração, posse, desligamento, empréstimo, subscrição e incorporação mudam a posição sem ninguém decidir
 *   comprar ou vender, e ficam de fora.
 * - VERSÃO: vale a maior de cada companhia e mês (a reapresentação substitui a anterior inteira).
 * - Só companhias do site (pelo CNPJ). Volume em reais como a companhia declarou (Volume, ou quantidade x preço).
 *
 * Os zips são baixados de novo com mais de 20 horas (a CVM refaz o arquivo do ano toda semana). Sem rede, fica o que
 * havia no disco. Ensaio: SITE_INSIDERS_SAIDA=<pasta>; PRISMA_RAIZ_DADOS=<pasta> lê cache/ e research/ de outra cópia.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_INSIDERS_SAIDA ? path.resolve(process.env.SITE_INSIDERS_SAIDA) : path.join(RAIZ, 'historico', 'insiders');
const URL_CVM = 'https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/VLMO/DADOS/';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const soDigitos = (s) => String(s || '').replace(/\D/g, '').padStart(14, '0');

/** Grupo do cargo, em palavras curtas. */
export function grupoDoCargo(c) {
  const s = String(c || '');
  if (/^Controlador/.test(s)) return 'controlador';
  if (/^Conselho de Administra/.test(s)) return 'conselho';
  if (/^Diretor/.test(s)) return 'diretoria';
  if (/^Conselho Fiscal/.test(s)) return 'fiscal';
  if (/^Órgão Estatutário/.test(s)) return 'estatutario';
  return null;
}
const num = (s) => { const x = Number(String(s || '').replace(',', '.')); return Number.isFinite(x) ? x : null; };

/** Linhas do CSV consolidado (texto já em UTF-8) -> objetos com os nomes do cabeçalho. */
export function lerCsv(texto) {
  const ls = texto.split(/\r?\n/).filter(Boolean);
  const cab = ls.shift().split(';');
  return ls.map((l) => { const c = l.split(';'); const o = {}; cab.forEach((k, j) => { o[k] = c[j]; }); return o; });
}

/**
 * Negócios à vista agregados por companhia, mês e grupo: { cnpj: { 'AAAA-MM': { grupo: { compra, venda, qCompra, qVenda,
 * n } } } }. Só a maior versão de cada companhia e mês; só a própria companhia; só ações.
 */
export function agregar(linhas) {
  const versao = new Map();
  for (const l of linhas) { const k = `${l.CNPJ_Companhia}|${l.Data_Referencia}`; const v = Number(l.Versao) || 0; if (!versao.has(k) || v > versao.get(k)) versao.set(k, v); }
  const out = {};
  for (const l of linhas) {
    if (Number(l.Versao) !== versao.get(`${l.CNPJ_Companhia}|${l.Data_Referencia}`)) continue;
    if (l.Tipo_Empresa !== 'Companhia' || l.Tipo_Ativo !== 'Ações') continue;
    const lado = l.Tipo_Movimentacao === 'Compra à vista' ? 'compra' : l.Tipo_Movimentacao === 'Venda à vista' ? 'venda' : null;
    const g = grupoDoCargo(l.Tipo_Cargo);
    if (!lado || !g) continue;
    const q = num(l.Quantidade); const p = num(l.Preco_Unitario);
    let v = num(l.Volume); if (!fin(v) || v <= 0) v = fin(q) && fin(p) ? q * p : null;
    if (!fin(q) || q <= 0) continue;
    const mes = String(l.Data_Referencia).slice(0, 7);
    const cnpj = soDigitos(l.CNPJ_Companhia);
    const reg = (((out[cnpj] ||= {})[mes] ||= {})[g] ||= { compra: 0, venda: 0, qCompra: 0, qVenda: 0, n: 0 });
    reg[lado] += fin(v) ? v : 0; reg[lado === 'compra' ? 'qCompra' : 'qVenda'] += q; reg.n += 1;
  }
  return out;
}

/** Link do documento entregue (a versão que vale), por companhia e mês. */
export function linksDosDocumentos(linhas) {
  const m = new Map();
  for (const l of linhas) { const k = `${soDigitos(l.CNPJ_Companhia)}|${String(l.Data_Referencia).slice(0, 7)}`; const v = Number(l.Versao) || 0; if (!m.has(k) || v >= m.get(k).v) m.set(k, { v, link: l.Link_Download || null, entrega: l.Data_Entrega || null }); }
  return m;
}

function baixar(ano) {
  const arq = path.join(DADOS, 'cache', `vlmo_cia_aberta_${ano}.zip`);
  let velho = true; try { velho = Date.now() - fs.statSync(arq).mtimeMs > 20 * 3600e3; } catch { /* não tem */ }
  if (velho) {
    try {
      execFileSync('curl', ['-sfL', '--max-time', '120', '-o', `${arq}.parcial`, `${URL_CVM}vlmo_cia_aberta_${ano}.zip`]);
      execFileSync('unzip', ['-tq', `${arq}.parcial`]);
      fs.renameSync(`${arq}.parcial`, arq);
    } catch (e) { try { fs.unlinkSync(`${arq}.parcial`); } catch { /* nada */ } console.error(`  ${ano}: download falhou, fica o do disco`); }
  }
  return fs.existsSync(arq) ? arq : null;
}

function main() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(DADOS, 'research', 'dados.js'), 'utf8'), sandbox);
  const P = sandbox.window.PRISMA;
  if (!P?.empresas) throw new Error('sem research/dados.js');
  // CNPJ -> o papel mais negociado da companhia no site.
  const papel = new Map();
  for (const e of Object.values(P.empresas)) {
    if (!e.cnpj || e.tipo === 'bdr') continue;
    const c = soDigitos(e.cnpj); const atual = papel.get(c);
    if (!atual || (e.liq || 0) > (atual.liq || 0)) papel.set(c, e);
  }
  const hoje = P.hoje || new Date().toISOString().slice(0, 10);
  const ano = Number(hoje.slice(0, 4));
  const linhas = []; const docs = [];
  for (const a of [ano - 1, ano]) {
    const zip = baixar(a); if (!zip) continue;
    const membros = execFileSync('unzip', ['-Z1', zip]).toString().split('\n');
    const con = membros.find((m) => /_con_\d{4}\.csv$/.test(m)); const doc = membros.find((m) => /^vlmo_cia_aberta_\d{4}\.csv$/.test(m));
    if (con) linhas.push(...lerCsv(execFileSync('unzip', ['-p', zip, con], { maxBuffer: 1 << 30 }).toString('latin1')));
    if (doc) docs.push(...lerCsv(execFileSync('unzip', ['-p', zip, doc], { maxBuffer: 1 << 30 }).toString('latin1')));
  }
  if (!linhas.length) throw new Error('sem a base da CVM (cache/vlmo_cia_aberta_<ano>.zip)');
  const ag = agregar(linhas); const links = linksDosDocumentos(docs);
  const meses = [...new Set(Object.values(ag).flatMap((x) => Object.keys(x)))].sort();
  const ultimos = meses.slice(-12);
  const porPapel = {}; const lista = [];
  for (const [cnpj, porMes] of Object.entries(ag)) {
    const e = papel.get(cnpj); if (!e) continue;
    const ms = Object.keys(porMes).filter((m) => ultimos.includes(m)).sort().reverse();
    if (!ms.length) continue;
    const mesesDoPapel = ms.map((m) => {
      const grupos = Object.fromEntries(Object.entries(porMes[m]).map(([g, r]) => [g, { compra: Math.round(r.compra), venda: Math.round(r.venda), qCompra: r.qCompra, qVenda: r.qVenda, n: r.n }]));
      const compra = Object.values(grupos).reduce((s, r) => s + r.compra, 0); const venda = Object.values(grupos).reduce((s, r) => s + r.venda, 0);
      const d = links.get(`${cnpj}|${m}`);
      return { mes: m, compra, venda, saldo: compra - venda, grupos, link: d?.link || null, entrega: d?.entrega || null };
    });
    // Mês com negócio declarado sem preço nem volume (a quantidade sem valor) não diz nada em reais: fica de fora.
    const comValor = mesesDoPapel.filter((x) => x.compra + x.venda > 0);
    if (!comValor.length) continue;
    mesesDoPapel.splice(0, mesesDoPapel.length, ...comValor);
    porPapel[e.t] = { t: e.t, n: e.n, meses: mesesDoPapel };
    for (const x of mesesDoPapel) lista.push({ t: e.t, n: e.n, mes: x.mes, compra: x.compra, venda: x.venda, saldo: x.saldo, grupos: Object.fromEntries(Object.entries(x.grupos).map(([g, r]) => [g, r.compra - r.venda])), link: x.link });
  }
  fs.mkdirSync(path.join(SAIDA, 'papel'), { recursive: true });
  const fonte = 'CVM, dados abertos: valores mobiliários negociados e detidos pelos administradores e controladores (art. 11 da Resolução CVM 44), posição consolidada por grupo';
  for (const [t, x] of Object.entries(porPapel)) fs.writeFileSync(path.join(SAIDA, 'papel', `${t}.json`), JSON.stringify({ ...x, fonte }));
  const arq = path.join(SAIDA, 'lista.json');
  fs.writeFileSync(`${arq}.parcial`, JSON.stringify({ geradoEm: new Date().toISOString(), meses: ultimos, fonte, linhas: lista }));
  fs.renameSync(`${arq}.parcial`, arq);
  console.log(`insiders: ${Object.keys(porPapel).length} companhias, ${lista.length} meses com negócio (${ultimos[0]} a ${ultimos.at(-1)})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(`site-insiders: ${e.message}`); process.exit(1); }
}
