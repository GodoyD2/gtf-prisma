#!/usr/bin/env node
/*
 * Bancos emissores e fundos de ações do site público (historico/rendafixa/bancos.json e historico/fundos/), páginas
 * #/bancos e #/fundos, desde 25/11/2026. Pedido do dono (bloco 5 das melhorias): o guia de emissores bancários e as
 * páginas de fundos com a base da CVM do simulador.
 *
 * - BANCOS: o guia mais novo de dados/research/emissores/<AAAA-MM>/guia.json (scripts/research-emissores.mjs, IF.data do
 *   Banco Central). SÓ OS NÚMEROS: o nível (Tier 1, 2, 3) é a classificação do Research, ainda em rascunho, e não sai
 *   daqui. Ativo, carteira de crédito, captações, patrimônio, lucro do período, Basileia, imobilização e ROE.
 * - FUNDOS: cache/simulador-fundos.json (scripts/simulador-fundos.mjs, informe diário da CVM): os fundos de ações com
 *   patrimônio acima do corte do simulador, cota diária já líquida de taxas, no calendário de cache/simulador-precos.json.
 *   Lista com retornos por janela e volatilidade; um arquivo por fundo com a cota (formato d0 + dd do resto do site).
 *
 * Ensaio: SITE_RENDAFIXA_SAIDA=<pasta> grava lá (bancos.json e fundos/). PRISMA_RAIZ_DADOS=<pasta> lê de outra cópia.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_RENDAFIXA_SAIDA ? path.resolve(process.env.SITE_RENDAFIXA_SAIDA) : path.join(RAIZ, 'historico');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
const gravar = (arq, obj) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(`${arq}.parcial`, JSON.stringify(obj)); fs.renameSync(`${arq}.parcial`, arq); };

/** As linhas públicas do guia de emissores: números, sem o nível nem os sinais da classificação. */
export function bancosPublicos(guia) {
  return (guia?.instituicoes || []).map((x) => ({
    nome: x.nome, controle: x.controle || null, sr: x.sr || null, uf: x.uf || null, tcb: x.tcb || null,
    ativo: x.ativo ?? null, credito: x.carteiraCredito ?? null, captacoes: x.captacoes ?? null, pl: x.pl ?? null,
    lucro: x.lucro ?? null, basileia: x.basileia ?? null, imobilizacao: x.imobilizacao ?? null, roe: x.roe ?? null,
  })).filter((x) => x.nome).sort((a, b) => (b.ativo || 0) - (a.ativo || 0));
}

const mesesAntes = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); };
/** Retornos por janela, volatilidade de 12 meses e maior queda, da cota em `d`/`c`. */
export function resumoDaCota(d, c) {
  const n = c.length; if (n < 2) return null;
  const fim = d[n - 1];
  const desde = (iso) => { let k = -1; for (let j = 0; j < n && d[j] <= iso; j++) k = j; return k >= 0 && k < n - 1 ? c[n - 1] / c[k] - 1 : null; };
  const kAno = d.findIndex((x) => x >= `${fim.slice(0, 4)}-01-01`);
  const corte = mesesAntes(fim, 12);
  const rets = []; for (let k = 1; k < n; k++) if (d[k] > corte && c[k - 1] > 0) rets.push(Math.log(c[k] / c[k - 1]));
  const m = rets.reduce((s, x) => s + x, 0) / (rets.length || 1);
  const vol = rets.length > 20 ? Math.sqrt(rets.reduce((s, x) => s + (x - m) ** 2, 0) / (rets.length - 1)) * Math.sqrt(252) : null;
  let pico = c[0]; let queda = 0; for (const x of c) { if (x > pico) pico = x; queda = Math.min(queda, x / pico - 1); }
  return { ate: fim, m1: desde(mesesAntes(fim, 1)), m6: desde(mesesAntes(fim, 6)), ano: kAno > 0 ? c[n - 1] / c[kAno - 1] - 1 : null, a1: desde(mesesAntes(fim, 12)), a3: desde(mesesAntes(fim, 36)), vol1a: vol, quedaMax: queda };
}
/** Nome legível: sem o "FUNDO DE INVESTIMENTO..." e o "RESPONSABILIDADE LIMITADA" do nome oficial. */
export function nomeDoFundo(oficial) {
  let s = String(oficial || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*[-–]?\s*RESPONSABILIDADE LIMITADA.*$/i, '').replace(/\s+(FUNDO DE INVESTIMENTO|FIC DE FIF|FIF|FIC|FIA|FI)\b.*$/i, '').trim();
  return s.split(' ').map((p) => (/^[A-Z0-9&]{2,4}$/.test(p) && !/^(DE|DA|DO|EM|E|NO|NA)$/.test(p) ? p : p.charAt(0) + p.slice(1).toLowerCase())).join(' ').replace(/\b(De|Da|Do|Em|E|No|Na)\b/g, (x) => x.toLowerCase()) || oficial;
}

/**
 * Dois fundos com o mesmo nome curto (cinco "Bradesco", dois "Occam") ganham o resto do nome oficial: o que vem depois do
 * nome curto, sem as siglas jurídicas. Se ainda assim repetir, o começo do CNPJ.
 */
export function desambiguar(lista) {
  const conta = new Map(); for (const f of lista) conta.set(f.n, (conta.get(f.n) || 0) + 1);
  const SIGLAS = /\b(FUNDO DE INVESTIMENTO|FINANCEIRO|FIF|FIC|FIA|FI|DA|DE|DO|EM|RESP(ONSABILIDADE)? LIMITADA|CLASSE DE INVESTIMENTO|CIC|CIA|INVESTIMENTO)\b/g;
  for (const f of lista) {
    if (conta.get(f.n) < 2) continue;
    const resto = String(f.oficial || '').toUpperCase().replace(f.n.toUpperCase(), ' ').replace(/[-–]/g, ' ').replace(SIGLAS, ' ').replace(/\s+/g, ' ').trim();
    if (resto) f.n = `${f.n} ${nomeDoFundo(resto)}`;
  }
  const visto = new Map(); for (const f of lista) visto.set(f.n, (visto.get(f.n) || 0) + 1);
  for (const f of lista) if (visto.get(f.n) > 1) f.n = `${f.n} (${f.cnpj.slice(0, 8)})`;
  return lista;
}

function main() {
  // Bancos: o guia mais novo.
  const pasta = path.join(DADOS, 'dados', 'research', 'emissores');
  let meses = []; try { meses = fs.readdirSync(pasta).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort(); } catch { /* sem guia */ }
  const guia = meses.length ? lerJson(path.join(pasta, meses.at(-1), 'guia.json')) : null;
  if (guia) {
    const bancos = bancosPublicos(guia);
    gravar(path.join(SAIDA, 'rendafixa', 'bancos.json'), { geradoEm: new Date().toISOString(), dataBase: guia.dataBase || meses.at(-1), periodoDoLucro: guia.periodoDoLucro || null, fonte: 'Banco Central, IF.data (Conglomerados Prudenciais e Instituições Independentes, relatório Resumo)', bancos });
    console.log(`bancos: ${bancos.length} da data-base ${guia.dataBase || meses.at(-1)}`);
  } else console.log('bancos: sem guia de emissores');
  // Fundos.
  const fundos = lerJson(path.join(DADOS, 'cache', 'simulador-fundos.json'));
  const cal = lerJson(path.join(DADOS, 'cache', 'simulador-precos.json'))?.datas;
  if (!fundos?.series || !Array.isArray(cal)) { console.log('fundos: sem a base do simulador'); return; }
  const lista = [];
  for (const [cnpj, s] of Object.entries(fundos.series)) {
    const f = fundos.fundos?.[cnpj] || {};
    const d = []; const c = [];
    s.c.forEach((v, k) => { const dia = cal[s.i + k]; if (dia && fin(v) && v > 0) { d.push(dia); c.push(v); } });
    if (d.length < 60) continue;
    const r = resumoDaCota(d, c);
    let ant = null; const dd = d.map((x) => { const v = ant ? Math.round((Date.parse(x) - Date.parse(ant)) / 86400000) : 0; ant = x; return v; });
    gravar(path.join(SAIDA, 'fundos', `${cnpj}.json`), { cnpj, n: nomeDoFundo(f.nome), d0: d[0], dd, c: c.map((x) => Number(x.toFixed(4))) });
    lista.push({ cnpj, n: nomeDoFundo(f.nome), oficial: f.nome, pl: f.pl ?? null, anbima: f.anbima || null, desde: d[0], ...r });
  }
  lista.sort((a, b) => (b.pl || 0) - (a.pl || 0));
  desambiguar(lista);
  gravar(path.join(SAIDA, 'fundos', 'lista.json'), { geradoEm: new Date().toISOString(), fonte: 'CVM, informe diário dos fundos (cota, já líquida de taxas)', corte: fundos.cortePatrimonio ?? null, fundos: lista });
  console.log(`fundos: ${lista.length}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(`site-rendafixa: ${e.message}`); process.exit(1); }
}
