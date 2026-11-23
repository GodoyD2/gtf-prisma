// Brazil Wealth · Renda fixa (#/bw-rf): monta a base da tela a partir do arquivo diário da ANBIMA
// (dados/bw-anbima/, guardado por scripts/bw-anbima-arquivo.mjs) e, quando a pasta do Drive estiver sincronizada,
// dos runs dos distribuidores (scripts/rf-runs.mjs).
//
//   node scripts/bw-rf.mjs              -> grava cache/rf/bw-rf.json
//   node scripts/bw-rf.mjs --publicar   -> grava também a linha `bw:rf` do sx_base (é o que a produção lê)
//
// Roda na tarefa noturna, depois do arquivo da ANBIMA. cache/rf/ fica fora do git e do deploy: o run é material de
// uso interno dos distribuidores, e nem o derivado dele entra no repositório.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { montarDia, termometro, radar, emissoras } from '../api/_rf-anbima.js';
import { GRUPOS } from '../api/_rf-grupos.js';
import { DEVEDORES, nomeDoBanco, bancoTraduzido } from '../api/_rf-nomes.js';
import { montarPrateleira, grupoDaOferta } from '../api/_rf-prateleira.js';
import { tierDoEmissor } from '../api/_bwp-cartoes.js';
import { tierPeloGuia } from '../api/_emissores.js';
import { regrasVigentes, TIPOS_PADRAO } from '../api/_bw-regras.js';
import { lerRunsDaPasta } from './rf-runs.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_ANBIMA = process.env.RF_ANBIMA || path.join(RAIZ, 'dados', 'bw-anbima');
const SAIDA = process.env.RF_SAIDA || path.join(RAIZ, 'cache', 'rf', 'bw-rf.json');
const UNIVERSO = path.join(RAIZ, 'cache', 'universo.json');
const publicar = process.argv.includes('--publicar');
const fin = Number.isFinite;
const r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);

function diasDaAnbima() {
  const ler = (n) => { const f = path.join(PASTA_ANBIMA, n); return fs.existsSync(f) ? fs.readFileSync(f, 'latin1') : ''; };
  const datas = fs.readdirSync(PASTA_ANBIMA).filter((n) => /^db-\d{4}-\d{2}-\d{2}\.txt$/.test(n)).map((n) => n.slice(3, 13)).sort();
  // Sem o arquivo de títulos públicos do dia, o prêmio das IPCA não tem a NTN-B de referência: o dia fica de fora.
  return datas.filter((d) => fs.existsSync(path.join(PASTA_ANBIMA, `ms-${d}.txt`)))
    .map((d) => montarDia({ data: d, db: ler(`db-${d}.txt`), ms: ler(`ms-${d}.txt`), ettj: ler(`ettj-${d}.csv`) }));
}

/** O balanço do grupo, do universo das ações: só o que a tela de crédito mostra, com a data. */
function fundamentosDosGrupos() {
  if (!fs.existsSync(UNIVERSO)) return new Map();
  const u = JSON.parse(fs.readFileSync(UNIVERSO, 'utf8'));
  const linhas = Array.isArray(u.empresas) ? u.empresas : Object.values(u.empresas || {});
  const tickers = new Set([...GRUPOS.values(), ...DEVEDORES.values()].map((g) => g.ticker));
  const out = new Map();
  for (const l of linhas) {
    if (!tickers.has(l.ticker)) continue;
    const i = l.indicadores || {};
    out.set(l.ticker, {
      ticker: l.ticker, nome: l.nome || l.razao, setor: l.setor || null, financeira: !!l.financeira,
      divLiqEbitda: r4(i.divLiqEbitda), dividaLiquida: fin(i.dividaLiquida) ? i.dividaLiquida : null,
      margemEbitda: r4(i.margemEbitda), liquidezCorrente: r4(i.liquidezCorrente),
      balanco: l.baseIndicadores?.fim || null, baseBalanco: l.baseIndicadores?.tipo || null,
    });
  }
  return out;
}

/** O guia de emissores bancários mais recente (rascunho do Research, IF.data), para a segunda opinião sobre o banco. */
function guiaMaisRecente() {
  const base = path.join(RAIZ, 'dados', 'research', 'emissores');
  if (!fs.existsSync(base)) return null;
  const mes = fs.readdirSync(base).filter((n) => /^\d{4}-\d{2}$/.test(n) && fs.existsSync(path.join(base, n, 'guia.json'))).sort().pop();
  return mes ? { dataBase: mes, guia: JSON.parse(fs.readFileSync(path.join(base, mes, 'guia.json'), 'utf8')) } : null;
}

/**
 * A prateleira dos runs. Sem a pasta (ou com o Drive fechado), fica a da rodada anterior, com a data dela e o aviso:
 * a tela mostra de quando é cada loja, e apagar a prateleira por um dia de Drive fechado seria pior.
 */
async function prateleiraDosRuns({ dias, fund }) {
  const runs = await lerRunsDaPasta();
  if (!runs.linhas) {
    const antes = fs.existsSync(SAIDA) ? JSON.parse(fs.readFileSync(SAIDA, 'utf8')).prateleira : null;
    console.log(`  runs: ${runs.avisos.join(' ')}${antes ? ` Fica a prateleira anterior (até ${antes.ate}).` : ''}`);
    return antes ? { ...antes, avisos: [...new Set([...(antes.avisos || []), ...runs.avisos])] } : null;
  }
  // O nível do banco vem da MESMA lista que a proposta da BW usa (regras vigentes); o guia do IF.data vai ao lado.
  const regras = await regrasVigentes();
  const tiers = (regras.universo?.emissores || []).map((e) => [e.tier, e.nomes]);
  const g = guiaMaisRecente();
  const nivelDoBanco = (emissor) => {
    const nome = nomeDoBanco(emissor);
    const guia = g ? tierPeloGuia(nome, g.guia) : null;
    return { nome, traduzido: bancoTraduzido(emissor), casa: tierDoEmissor(nome, null, tiers), guia: guia?.tier ?? null, guiaDataBase: g?.dataBase || null };
  };
  const fgc = new Map(TIPOS_PADRAO.map((t) => [t.tipo.toUpperCase(), t.fgc]));
  const fgcDoProduto = (produto) => (fgc.has(String(produto || '').toUpperCase()) ? fgc.get(String(produto).toUpperCase()) : null);
  const grupoDe = grupoDaOferta({ grupos: GRUPOS, devedores: DEVEDORES, fundamentos: fund });
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(SAIDA), 'runs-base.json'), JSON.stringify(runs.linhas));
  const p = montarPrateleira({ linhas: runs.linhas, dias, nivelDoBanco, fgcDoProduto, grupoDe, avisos: runs.avisos });
  console.log(`  runs: ${runs.linhas.length} linhas de ${runs.arquivos.length} arquivos; prateleira com ${p.ofertas.length} ofertas até ${p.ate}${runs.avisos.length ? ` · ${runs.avisos.length} aviso(s)` : ''}`);
  return p;
}

async function principal() {
  carregarEnv();
  const dias = diasDaAnbima();
  if (!dias.length) throw new Error(`Nenhum dia da ANBIMA em ${PASTA_ANBIMA}.`);
  const ult = dias[dias.length - 1];
  const fund = fundamentosDosGrupos();
  const grupoDe = (emissor) => {
    const g = GRUPOS.get(emissor && emissor.chave ? emissor.chave : null);
    return g ? { ...g, ...(fund.get(g.ticker) || {}) } : null;
  };

  // Mudança do prêmio de cada papel em 5 dias úteis do arquivo (a mesma conta do radar, para a tabela inteira).
  const base5 = dias[Math.max(0, dias.length - 6)];
  const antes5 = new Map(base5.papeis.filter((p) => fin(p.spread)).map((p) => [p.codigo, p.spread]));
  const lista = emissoras(dias, { grupos: GRUPOS }).map((e) => ({ ...e, grupo: grupoDe(e) }));
  const grupoPorCodigo = new Map(lista.flatMap((e) => e.codigos.map((c) => [c, e.grupo?.ticker || null])));

  const papeis = ult.papeis.map((p) => ({
    codigo: p.codigo, emissor: p.emissor, indice: p.indice, cupom: p.cupom, vencimento: p.vencimento,
    taxa: p.indicativa, minimo: p.minimo, maximo: p.maximo, desvio: p.desvio,
    referencia: r4(p.referencia), premio: r4(p.spread), referenciaPor: p.referenciaPor,
    duracaoAnos: fin(p.duracaoDu) ? r4(p.duracaoDu / 252) : null, duracaoDu: p.duracaoDu, puPar: p.puPar,
    premio5d: fin(p.spread) && antes5.has(p.codigo) && base5 !== ult ? r4(p.spread - antes5.get(p.codigo)) : null,
    grupo: grupoPorCodigo.get(p.codigo) || null,
  }));

  const saida = {
    versao: 1,
    geradoEm: new Date().toISOString(),
    mercado: {
      fonte: 'ANBIMA: debêntures (taxa indicativa), títulos públicos e curva zero, guardados todo dia desde 26/10/2026',
      datas: dias.map((d) => d.data),
      ultimoDia: ult.data,
      termometro: termometro(dias),
      radar: { semana: radar(dias, { janela: 5 }), dia: radar(dias, { janela: 1 }) },
      emissoras: lista.map(({ codigos, ...e }) => e),
      papeis,
    },
    prateleira: await prateleiraDosRuns({ dias, fund }),
  };

  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(SAIDA, JSON.stringify(saida));
  const kb = Math.round(fs.statSync(SAIDA).size / 1024);
  console.log(`  renda fixa: ${dias.length} dias da ANBIMA (${dias[0].data} a ${ult.data}), ${papeis.length} debêntures, ${lista.length} emissoras · ${kb} KB em ${path.relative(RAIZ, SAIDA)}`);
  return saida;
}

async function publicarNoSupabase(saida) {
  const u = process.env.SUPABASE_URL, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!u || !k) throw new Error('Sem Supabase configurado para publicar.');
  const r = await fetch(`${u}/rest/v1/sx_base?on_conflict=id`, {
    method: 'POST',
    headers: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: 'bw:rf', payload: saida, atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
  console.log('  publicado em sx_base · bw:rf');
}

try {
  const saida = await principal();
  if (publicar) await publicarNoSupabase(saida);
} catch (e) {
  console.error(`\n  ${e.message}\n`);
  process.exit(1);
}
