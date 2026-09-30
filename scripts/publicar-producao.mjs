// Leva as transações novas de data/db.json para produção usando o SEU login.
//
//   node scripts/publicar-producao.mjs              # pede a senha, grava
//   node scripts/publicar-producao.mjs --conferir   # só mostra o que mudaria
//   node scripts/publicar-producao.mjs --email=outro@brazilwealth.com.br
//
// Por que existe: produção lê o Supabase, e a chave de serviço que o
// `publicar-supabase.mjs` precisa é gravada como sensível na Vercel, ou seja,
// não sai de lá (o `vercel env pull` devolve o valor vazio). O que existe fora
// do servidor é o login de quem usa o Prisma. Este script entra com ele, do
// mesmo jeito que a tela entra, e grava pelo /api/data, que é a única porta
// de escrita. A senha é digitada aqui, sem eco, e não é guardada em lugar
// nenhum.
//
// A gravação é uma SOMA, nunca uma substituição: parte da base que está em
// produção (que pode ter tese de relatório e ajuste feitos pela tela depois
// da última cópia local) e acrescenta só o que falta lá: transações cujo id
// não existe e textos de relatório de papéis que ainda não têm texto. Texto
// que já existe em produção fica como está, porque a mesa edita pela tela.
// O carimbo `atualizadoEm` vai junto, e o servidor recusa se alguma aba
// gravou no meio do caminho.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(RAIZ, 'data', 'db.json');
const BACKUPS = path.join(RAIZ, 'dados', 'backups');
const SITE = 'https://gtf-prisma.vercel.app';

const args = process.argv.slice(2);
const conferir = args.includes('--conferir');
const email = (args.find((a) => a.startsWith('--email=')) || '--email=asouza@brazilwealth.com.br').replace('--email=', '');

function perguntarSenha(rotulo) {
  return new Promise((resolver) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    if (process.stdin.isTTY) {
      // Sem eco: o readline escreve o que recebe, então a saída é silenciada
      // enquanto a senha é digitada.
      process.stdout.write(rotulo);
      const escrever = rl._writeToOutput;
      rl._writeToOutput = () => {};
      rl.question('', (resposta) => { rl._writeToOutput = escrever; process.stdout.write('\n'); rl.close(); resolver(resposta); });
    } else {
      rl.question('', (resposta) => { rl.close(); resolver(resposta); });
    }
  });
}

async function principal() {
  const local = JSON.parse(fs.readFileSync(DB, 'utf8'));

  const estado = await fetch(`${SITE}/api/estado`).then((r) => r.json());
  if (!estado.supabaseUrl || !estado.supabaseAnonKey) throw new Error('Produção não expôs a configuração de login.');

  console.log('');
  console.log(`  Publicar em produção como ${email}${conferir ? ' · conferência, nada é gravado' : ''}`);
  const senha = await perguntarSenha('  Senha: ');
  if (!senha) throw new Error('Sem senha.');

  const login = await fetch(`${estado.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: estado.supabaseAnonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: senha }),
  });
  const sessao = await login.json().catch(() => ({}));
  if (!login.ok || !sessao.access_token) throw new Error(`Login recusado: ${sessao.error_description || sessao.msg || `HTTP ${login.status}`}`);
  const cabecalho = { Authorization: `Bearer ${sessao.access_token}` };

  const resposta = await fetch(`${SITE}/api/data`, { headers: cabecalho });
  const producao = await resposta.json();
  if (!resposta.ok) throw new Error(`Leitura da base em produção: ${producao.erro || `HTTP ${resposta.status}`}`);

  const { abas, ...base } = producao;
  const idsLa = new Set((base.transacoes || []).map((t) => t.id));
  const idsAqui = new Set((local.transacoes || []).map((t) => t.id));
  const novas = (local.transacoes || []).filter((t) => !idsLa.has(t.id));
  const soLa = (base.transacoes || []).filter((t) => !idsAqui.has(t.id));

  console.log(`  produção: ${base.transacoes?.length || 0} transações, carimbo ${base.atualizadoEm || 'sem carimbo'}`);
  console.log(`  local:    ${local.transacoes?.length || 0} transações`);
  console.log(`  a acrescentar: ${novas.length}`);
  for (const [carteira, n] of Object.entries(novas.reduce((m, t) => ({ ...m, [t.carteiraId]: (m[t.carteiraId] || 0) + 1 }), {}))) console.log(`    ${carteira}: ${n}`);
  if (soLa.length) console.log(`  só em produção (ficam como estão): ${soLa.length}`);

  const textosLa = base.preferencias?.relatorioTextos || {};
  const textosNovos = {};
  let nTextos = 0;
  for (const [carteira, porTicker] of Object.entries(local.preferencias?.relatorioTextos || {})) {
    for (const [ticker, texto] of Object.entries(porTicker)) {
      if (textosLa[carteira]?.[ticker]?.tese) continue;
      (textosNovos[carteira] ||= {})[ticker] = texto;
      nTextos++;
    }
  }
  console.log(`  textos de relatório a acrescentar: ${nTextos}${nTextos ? ` (${Object.entries(textosNovos).map(([c, m]) => `${c}: ${Object.keys(m).join(', ')}`).join(' · ')})` : ''}`);

  if (!novas.length && !nTextos) { console.log('  Nada a publicar.\n'); return; }
  if (conferir) { console.log(''); return; }

  fs.mkdirSync(BACKUPS, { recursive: true });
  const copia = path.join(BACKUPS, `sx_base-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(copia, JSON.stringify(base, null, 2));

  const relatorioTextos = { ...textosLa };
  for (const [carteira, m] of Object.entries(textosNovos)) relatorioTextos[carteira] = { ...(textosLa[carteira] || {}), ...m };
  const payload = {
    ...base,
    transacoes: [...(base.transacoes || []), ...novas],
    preferencias: { ...(base.preferencias || {}), relatorioTextos },
  };
  const gravacao = await fetch(`${SITE}/api/data`, {
    method: 'PUT',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const corpo = await gravacao.json().catch(() => ({}));
  if (!gravacao.ok) throw new Error(`Gravação: ${corpo.erro || `HTTP ${gravacao.status}`}${corpo.dica ? ` (${corpo.dica})` : ''}`);

  await fetch(`${estado.supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: estado.supabaseAnonKey, ...cabecalho } }).catch(() => {});
  console.log(`  Gravado em produção. Cópia do que havia antes: ${path.relative(RAIZ, copia)}`);
  console.log('');
}

principal().catch((erro) => { console.error(`\n  Falhou: ${erro.message}\n`); process.exit(1); });
