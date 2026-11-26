#!/usr/bin/env node
/*
 * Agenda corporativa do site público (historico/agenda/corporativa.json, página #/agenda-corporativa), desde 24/11/2026.
 * Pedido do dono: data com, pagamento, assembleias e ofertas num calendário só.
 *
 * Aqui saem só as assembleias e as ofertas, da base IPE da CVM (cache/cvm_ipe_<ano>.zip, a mesma das marcas de evento e
 * dos comunicados, baixada pela rodada do site): data com, pagamento e balanço já estão no pacote do dia
 * (research/dados.js: `proventos` e `agenda`), e a página junta tudo.
 * - Assembleia: o EDITAL DE CONVOCAÇÃO, com a data da assembleia em Data_Referencia, de hoje a 120 dias. A CVM aceita
 *   data digitada errada ("3026-04-30"): fica de fora o que passa de um ano.
 * - Oferta: anúncio de início, aviso ao mercado e anúncio de encerramento de oferta pública e edital de OPA, entregues nos
 *   últimos 45 dias.
 * - Só as companhias com página no site (CNPJ do pacote do dia), para a lista ser de quem a pessoa acompanha.
 * - A base IPE é SEMANAL (remontada aos domingos): edital entregue depois dela entra na semana seguinte, e a página diz
 *   até quando a base vai.
 *
 * Ensaio: SITE_AGENDA_CORP_SAIDA=<arquivo>; PRISMA_RAIZ_DADOS=<pasta> lê cache/ e research/dados.js de outra cópia.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_AGENDA_CORP_SAIDA ? path.resolve(process.env.SITE_AGENDA_CORP_SAIDA) : path.join(RAIZ, 'historico', 'agenda', 'corporativa.json');
const soDigitos = (s) => String(s || '').replace(/\D/g, '').padStart(14, '0');
const somarDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Linhas do CSV da IPE (latin1, ";"), por nome de coluna. */
export function lerCsvIpe(texto) {
  const linhas = texto.split(/\r?\n/).filter(Boolean);
  const cab = linhas.shift().split(';');
  return linhas.map((l) => { const c = l.split(';'); return Object.fromEntries(cab.map((k, i) => [k, c[i] ?? ''])); });
}
/** Assembleias convocadas e ofertas recentes das companhias do site. */
export function eventosDaIpe(linhas, { hoje, cnpjs }) {
  const ate = somarDias(hoje, 120); const desde = somarDias(hoje, -45);
  const assembleias = new Map(); const ofertas = new Map();
  for (const x of linhas) {
    const t = cnpjs.get(soDigitos(x.CNPJ_Companhia));
    if (!t) continue;
    if (x.Categoria === 'Assembleia' && /Edital de Convoca/.test(x.Especie) && x.Data_Referencia >= hoje && x.Data_Referencia <= ate) {
      const k = `${t}|${x.Data_Referencia}|${x.Tipo}`;
      const atual = assembleias.get(k);
      // Edital reapresentado: vale a versão mais nova.
      if (!atual || Number(x.Versao) > atual.versao || x.Data_Entrega > atual.entrega) assembleias.set(k, { t, data: x.Data_Referencia, tipo: x.Tipo, assunto: x.Assunto.split('||').filter(Boolean).slice(0, 4), entrega: x.Data_Entrega, versao: Number(x.Versao) || 1, link: x.Link_Download });
    }
    const oferta = x.Categoria === 'Documentos de Oferta de Distribuição Pública' && /Início|Aviso ao Mercado|Encerramento/.test(x.Tipo);
    const opa = /^OPA/.test(x.Categoria);
    if ((oferta || opa) && x.Data_Entrega >= desde && x.Data_Entrega <= hoje) {
      const k = `${t}|${x.Data_Entrega}|${x.Tipo}|${x.Assunto}`;
      if (!ofertas.has(k)) ofertas.set(k, { t, data: x.Data_Entrega, tipo: opa ? 'Edital de OPA' : x.Tipo, assunto: x.Assunto, link: x.Link_Download });
    }
  }
  return {
    assembleias: [...assembleias.values()].map(({ versao, ...r }) => r).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.t.localeCompare(b.t))),
    ofertas: [...ofertas.values()].sort((a, b) => (a.data > b.data ? -1 : 1)),
  };
}

function main() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(DADOS, 'research', 'dados.js'), 'utf8'), sandbox);
  const P = sandbox.window.PRISMA;
  if (!P?.empresas) throw new Error('sem research/dados.js');
  const cnpjs = new Map();
  for (const e of Object.values(P.empresas)) if (e.cnpj && e.tipo !== 'bdr') cnpjs.set(soDigitos(e.cnpj), e.t);
  const hoje = P.hoje || new Date().toISOString().slice(0, 10);
  const ano = Number(hoje.slice(0, 4));
  const linhas = []; let baseAte = null;
  for (const a of [ano - 1, ano]) {
    const zip = path.join(DADOS, 'cache', `cvm_ipe_${a}.zip`);
    if (!fs.existsSync(zip)) continue;
    const membro = execFileSync('unzip', ['-Z1', zip]).toString().split('\n').find((m) => /^ipe_cia_aberta_\d{4}\.csv$/.test(m));
    if (!membro) continue;
    const ls = lerCsvIpe(execFileSync('unzip', ['-p', zip, membro], { maxBuffer: 1024 * 1024 * 1024 }).toString('latin1'));
    for (const x of ls) if (!baseAte || x.Data_Entrega > baseAte) baseAte = x.Data_Entrega <= hoje ? x.Data_Entrega : baseAte;
    linhas.push(...ls);
  }
  if (!linhas.length) throw new Error('sem a base IPE da CVM em cache/');
  const r = eventosDaIpe(linhas, { hoje, cnpjs });
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify({ geradoEm: new Date().toISOString(), hoje, baseIpeAte: baseAte, fonte: 'CVM, dados abertos: documentos periódicos e eventuais (IPE) das companhias abertas', ...r }));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  console.log(`agenda corporativa: ${r.assembleias.length} assembleias e ${r.ofertas.length} ofertas (base IPE até ${baseAte})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(`site-agenda-corporativa: ${e.message}`); process.exit(1); }
}
