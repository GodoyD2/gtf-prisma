// Publica data/db.json na tabela sx_base do Supabase, que é o que produção lê.
//
// Por que existe: com Supabase configurado, `lerBase` responde do sx_base e o
// `api/_base.js` do bundle nunca é tocado. Então corrigir data/db.json e dar
// deploy **não muda nada em produção** — a correção fica só na máquina.
//
// Precisa da SUPABASE_SERVICE_ROLE_KEY, que só existe nas variáveis da Vercel.
// Traga para um arquivo local antes de rodar:
//
//   vercel env pull .env.producao --environment production \
//     --cwd ~/gtf-prisma --scope the-link-37ad8d02
//   node scripts/publicar-supabase.mjs --env=.env.producao
//   node scripts/publicar-supabase.mjs --env=.env.producao --confirmar
//   rm .env.producao
//
// Sem `--confirmar` ele só compara e mostra o que mudaria. Com `--confirmar`,
// grava **depois** de salvar o conteúdo atual em dados/backups/, porque o
// sx_base é a única cópia do que produção tem: se alguém cadastrou transação
// pelo navegador e não está no db.json daqui, a gravação apaga.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(RAIZ, 'data', 'db.json');
const BACKUPS = path.join(RAIZ, 'dados', 'backups');

const args = process.argv.slice(2);
const confirmar = args.includes('--confirmar');
const arquivoEnv = (args.find((a) => a.startsWith('--env=')) || '--env=.env.local').slice(6);

// Carrega o env do arquivo indicado sem imprimir valor nenhum.
function carregar(arquivo) {
  const caminho = path.isAbsolute(arquivo) ? arquivo : path.join(RAIZ, arquivo);
  if (!fs.existsSync(caminho)) return false;
  for (const linha of fs.readFileSync(caminho, 'utf8').split('\n')) {
    const limpa = linha.trim();
    if (!limpa || limpa.startsWith('#')) continue;
    const igual = limpa.indexOf('=');
    if (igual < 0) continue;
    const chave = limpa.slice(0, igual).trim();
    let valor = limpa.slice(igual + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    if (valor) process.env[chave] = valor;
  }
  return true;
}

const chaveDe = (t) => `${t.carteiraId}|${t.dt}|${t.tipo}|${t.ticker || ''}`;

/** Compara duas bases por transação, sem despejar o conteúdo na tela. */
export function comparar(atual, novo) {
  const de = (base) => {
    const m = new Map();
    for (const t of base.transacoes || []) {
      const lista = m.get(chaveDe(t)) || [];
      lista.push(t);
      m.set(chaveDe(t), lista);
    }
    return m;
  };
  const a = de(atual);
  const b = de(novo);
  const chaves = new Set([...a.keys(), ...b.keys()]);

  const so_em_producao = [];
  const so_local = [];
  const alteradas = [];

  for (const k of chaves) {
    const la = a.get(k) || [];
    const lb = b.get(k) || [];
    if (!lb.length) { so_em_producao.push(...la); continue; }
    if (!la.length) { so_local.push(...lb); continue; }
    for (let i = 0; i < Math.max(la.length, lb.length); i++) {
      const x = la[i];
      const y = lb[i];
      if (!y) { so_em_producao.push(x); continue; }
      if (!x) { so_local.push(y); continue; }
      const campos = ['qtd', 'preco', 'valor', 'fator', 'obs'].filter((c) => {
        const va = x[c] ?? null;
        const vb = y[c] ?? null;
        return JSON.stringify(va) !== JSON.stringify(vb);
      });
      if (campos.length) alteradas.push({ chave: k, campos, de: x, para: y });
    }
  }
  return { so_em_producao, so_local, alteradas };
}

async function principal() {
  if (!carregar(arquivoEnv)) {
    console.error(`\n  Não achei ${arquivoEnv}. Rode o vercel env pull antes (veja o topo deste arquivo).\n`);
    process.exit(1);
  }
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) {
    console.error(`\n  ${arquivoEnv} não tem SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.\n`);
    process.exit(1);
  }

  const cabecalhos = { apikey: chave, Authorization: `Bearer ${chave}` };
  const local = JSON.parse(fs.readFileSync(DB, 'utf8'));

  console.log('');
  console.log('  Lendo o sx_base de produção...');
  const resposta = await fetch(`${url}/rest/v1/sx_base?id=eq.default&select=payload`, {
    headers: cabecalhos,
    signal: AbortSignal.timeout(30_000),
  });
  if (!resposta.ok) {
    console.error(`  Supabase HTTP ${resposta.status}: ${(await resposta.text()).slice(0, 200)}\n`);
    process.exit(1);
  }
  const linhas = await resposta.json();
  const producao = linhas?.[0]?.payload;
  if (!producao) {
    console.error('  sx_base vazio ou sem a linha "default". Abortando: isso não é o esperado.\n');
    process.exit(1);
  }

  fs.mkdirSync(BACKUPS, { recursive: true });
  const carimbo = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backup = path.join(BACKUPS, `sx_base-${carimbo}.json`);
  fs.writeFileSync(backup, JSON.stringify(producao, null, 1));

  console.log(`  backup: ${path.relative(RAIZ, backup)}`);
  console.log(`  produção: ${producao.carteiras?.length || 0} carteiras, ${producao.transacoes?.length || 0} transações`);
  console.log(`  local:    ${local.carteiras?.length || 0} carteiras, ${local.transacoes?.length || 0} transações`);
  console.log('');

  const d = comparar(producao, local);
  console.log(`  transações só em produção: ${d.so_em_producao.length}`);
  console.log(`  transações só no local:    ${d.so_local.length}`);
  console.log(`  transações alteradas:      ${d.alteradas.length}`);

  for (const t of d.so_em_producao.slice(0, 20)) {
    console.log(`    PERDE  ${t.carteiraId} ${t.dt} ${t.tipo} ${t.ticker || ''} qtd=${t.qtd} preco=${t.preco}`);
  }
  if (d.so_em_producao.length > 20) console.log(`    ... e mais ${d.so_em_producao.length - 20}`);

  const porCampo = {};
  for (const a of d.alteradas) for (const c of a.campos) porCampo[c] = (porCampo[c] || 0) + 1;
  if (d.alteradas.length) console.log(`    campos que mudam: ${Object.entries(porCampo).map(([c, n]) => `${c} (${n})`).join(', ')}`);

  if (!confirmar) {
    console.log('');
    console.log('  Nada foi gravado. Para gravar, repita com --confirmar.');
    if (d.so_em_producao.length) {
      console.log('  ATENÇÃO: existem transações em produção que não existem aqui. Gravar apaga essas.');
    }
    console.log('');
    return;
  }

  console.log('');
  console.log('  Gravando...');
  const gravou = await fetch(`${url}/rest/v1/sx_base?on_conflict=id`, {
    method: 'POST',
    headers: { ...cabecalhos, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: 'default', payload: local, atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!gravou.ok) {
    console.error(`  Supabase HTTP ${gravou.status}: ${(await gravou.text()).slice(0, 200)}`);
    console.error(`  O backup continua em ${path.relative(RAIZ, backup)}\n`);
    process.exit(1);
  }
  console.log(`  sx_base atualizado. Backup do anterior em ${path.relative(RAIZ, backup)}`);
  console.log('');
}

// Só roda quando chamado direto: `comparar` é importável para teste sem
// precisar de credencial nenhuma.
if (import.meta.url === `file://${process.argv[1]}`) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
