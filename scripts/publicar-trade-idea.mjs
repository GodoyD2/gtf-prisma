// Acrescenta trade ideas em produção usando o SEU login, e corrige registro
// publicado quando há prova de que ele está errado.
//
//   node scripts/publicar-trade-idea.mjs --arquivo=data/trade-idea-beef3-20260814.json --conferir
//   node scripts/publicar-trade-idea.mjs --arquivo=data/trade-idea-beef3-20260814.json
//   node scripts/publicar-trade-idea.mjs --arquivo=data/lote.json --corrigir --conferir
//   node scripts/publicar-trade-idea.mjs --arquivo=data/lote.json --corrigir --base=data/trade-ideas-producao-X.json
//
// Existe pelo mesmo motivo do `publicar-producao.mjs`: a chave de serviço do
// Supabase não sai da Vercel, e a única porta de escrita é o /api/trade-ideas,
// que exige login de um dos e-mails da `DONOS_TRADE_IDEAS`. A senha é digitada
// aqui, sem eco, e não é guardada em lugar nenhum.
//
// Quatro regras, e nenhuma é enfeite:
//
// 1. ACRESCENTA POR PADRÃO. `gravarTradeIdeas` grava a linha inteira, então o
//    script parte do que está em produção e soma a ideia nova. Id que já existe
//    lá não é tocado.
// 2. CORREÇÃO É EXPLÍCITA, TEM FONTE E DEIXA RASTRO. Ideia com `substitui` troca
//    registros publicados e só roda com `--corrigir`. Exige `fonte` (a mensagem
//    ou a decisão, com data, que sustenta a troca) e os mesmos papéis do
//    registro trocado; a fonte e o registro antigo, inteiro, vão para
//    `correcoes` dentro do que fica.
//    Parte do histórico foi lançada sem preço, só com o percentual, e alguns
//    desses percentuais não cabem nos preços da B3. A fonte escolhida vale para
//    todas as operações do lote, suba ou desça o resultado: escolher registro
//    pelo número que ele mostra é montar histórico, não corrigir.
// 3. NÍVEIS COERENTES COM O LADO. Compra exige stop abaixo da entrada e alvo
//    acima; venda, o contrário. Um stop do lado errado passa despercebido até
//    alguém executar, e aí já é tarde.
// 4. CÓPIA ANTES DE GRAVAR. O que havia em produção vai para data/, que o git
//    ignora: é conteúdo da área restrita e não pode parar no repositório.
//
// `--base=arquivo` roda o plano contra uma cópia salva em vez de produção: não
// pede senha e não grava nada.
//
// A gravação não tem trava de concorrência no servidor. A janela entre ler e
// gravar é de segundos, mas não rode isto com a tela de Trade Ideas aberta
// editando outra operação ao mesmo tempo.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://gtf-prisma.vercel.app';

const args = process.argv.slice(2);
const opcao = (nome, padrao = '') => (args.find((a) => a.startsWith(`--${nome}=`)) || `--${nome}=${padrao}`).slice(nome.length + 3);
const arquivo = opcao('arquivo');
const email = opcao('email', 'asouza@brazilwealth.com.br');
const baseLocal = opcao('base');
const corrigir = args.includes('--corrigir');
const conferir = args.includes('--conferir') || !!baseLocal;

function perguntarSenha(rotulo) {
  return new Promise((resolver) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    if (process.stdin.isTTY) {
      process.stdout.write(rotulo);
      const escrever = rl._writeToOutput;
      rl._writeToOutput = () => {};
      rl.question('', (resposta) => { rl._writeToOutput = escrever; process.stdout.write('\n'); rl.close(); resolver(resposta); });
    } else {
      rl.question('', (resposta) => { rl.close(); resolver(resposta); });
    }
  });
}

const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Devolve a lista de problemas da ideia; vazia quando está pronta para publicar. */
function validar(ideia) {
  const erros = [];
  if (!ideia?.id) erros.push('sem id');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ideia?.data || '')) erros.push('data fora do formato AAAA-MM-DD');
  if (!['long', 'short', 'longshort'].includes(ideia?.tipo)) erros.push(`tipo "${ideia?.tipo}" desconhecido`);
  if (!Array.isArray(ideia?.pernas) || !ideia.pernas.length) erros.push('sem pernas');

  const correcao = !!ideia && typeof ideia === 'object' && 'substitui' in ideia;
  if (correcao) {
    if (!Array.isArray(ideia.substitui) || !ideia.substitui.length || ideia.substitui.some((id) => typeof id !== 'string' || !id)) {
      erros.push('substitui precisa ser uma lista de ids');
    }
    if (!String(ideia.fonte || '').trim()) erros.push('correção sem fonte: diga o que sustenta a troca (mensagem ou decisão, com data)');
  }

  for (const p of ideia?.pernas || []) {
    const rotulo = p.ticker || '(sem ticker)';
    if (!p.ticker) erros.push('perna sem ticker');
    if (!['compra', 'venda'].includes(p.lado)) erros.push(`${rotulo}: lado "${p.lado}" desconhecido`);
    const entrada = numero(p.entrada);
    const stop = numero(p.stop);
    /*
     * Registro fechado com resultado anotado pode não ter preço.
     *
     * Parte do histórico foi lançada assim, só com o percentual, e uma correção
     * que MANTÉM esse registro precisa repeti-lo como está: inventar entrada e
     * stop para passar na validação mudaria justamente o que se quer manter.
     * Ideia nova continua obrigada a ter os dois.
     */
    const semPrecoAceito = correcao && (Number.isFinite(p.fechamento?.retorno) || Number.isFinite(ideia.resultado?.retorno));
    if (entrada === null && !semPrecoAceito) erros.push(`${rotulo}: sem preço de entrada`);
    if (stop === null && !semPrecoAceito) erros.push(`${rotulo}: sem stop`);
    if (entrada === null || stop === null) continue;

    const compra = p.lado === 'compra';
    if (compra ? stop >= entrada : stop <= entrada) {
      erros.push(`${rotulo}: stop ${stop} do lado errado da entrada ${entrada} numa ${p.lado}`);
    }
    for (const campo of ['alvo1', 'alvo2']) {
      const alvo = numero(p[campo]);
      if (alvo !== null && (compra ? alvo <= entrada : alvo >= entrada)) {
        erros.push(`${rotulo}: ${campo} ${alvo} do lado errado da entrada ${entrada} numa ${p.lado}`);
      }
    }
    const a1 = numero(p.alvo1);
    const a2 = numero(p.alvo2);
    if (a1 !== null && a2 !== null && (compra ? a2 < a1 : a2 > a1)) {
      erros.push(`${rotulo}: alvo 2 antes do alvo 1`);
    }
  }
  return erros;
}

/** JSON com as chaves em ordem: o jsonb do Supabase devolve os campos reordenados. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

const semTrilha = ({ substitui, correcoes, ...resto }) => resto;
const mesmoConteudo = (a, b) => canonico(semTrilha(a)) === canonico(semTrilha(b));
const papeis = (ideia) => (ideia.pernas || []).map((p) => p.ticker).sort().join('+');

const pct = (r) => (Number.isFinite(r) ? `${r >= 0 ? '+' : ''}${(r * 100).toFixed(2).replace('.', ',')}%` : 'sem resultado');
const br = (dt) => (dt ? dt.split('-').reverse().join('/') : '?');

function descrever(ideia) {
  const pernas = (ideia.pernas || []).map((p) => {
    const f = p.fechamento;
    const alvos = [p.alvo1, p.alvo2].filter((a) => a != null).map((a) => ` alvo ${a}`).join('');
    const saida = f ? `saída ${br(f.dt)} ${f.motivo}${f.preco != null ? ` a ${f.preco}` : ''} ${pct(f.retorno)}` : 'aberta';
    return `${p.lado} ${p.ticker} entrada ${p.entrada ?? '?'} stop ${p.stop ?? '?'}${alvos} · ${saida}`;
  }).join(' | ');
  const total = ideia.resultado ? ` · total ${pct(ideia.resultado.retorno)}` : '';
  return `${br(ideia.data)} · ${pernas}${total}`;
}

/**
 * O que muda em produção, sem gravar nada.
 *
 * A correção entra no lugar do primeiro registro que ela substitui, para a
 * lista não mudar de ordem à toa. Rodar o mesmo lote duas vezes não empilha
 * rastro: registro igual ao do arquivo fica como está.
 */
function planejar(existentes, candidatas, hoje) {
  let lista = existentes.slice();
  const novas = [];
  const semAlvo = [];
  const repetidas = [];
  const corrigidas = [];

  for (const ideia of candidatas) {
    if (!ideia.substitui) {
      if (lista.some((i) => i.id === ideia.id)) repetidas.push(ideia);
      else { lista.push(ideia); novas.push(ideia); }
      continue;
    }

    const alvos = new Set([...ideia.substitui, ideia.id]);
    const achados = lista.filter((i) => alvos.has(i.id));
    const deOutroPapel = achados.find((i) => papeis(i) !== papeis(ideia));
    if (deOutroPapel) {
      throw new Error(`${ideia.id} substituiria ${deOutroPapel.id}, que é de outro papel (${papeis(deOutroPapel)}, não ${papeis(ideia)}).`);
    }

    // A fonte descreve a troca, não a operação: vai para o rastro, e o registro
    // mantido continua idêntico ao que estava publicado.
    const { substitui, fonte, ...limpa } = ideia;
    const trocados = achados.filter((i) => !mesmoConteudo(i, limpa));
    if (!trocados.length) {
      if (achados.length) repetidas.push(ideia);
      else { lista.push(limpa); novas.push(limpa); semAlvo.push(limpa.id); }
      continue;
    }

    const anterior = achados.find((i) => i.id === ideia.id);
    const corrigida = {
      ...limpa,
      correcoes: [
        ...(anterior?.correcoes || []),
        { em: hoje, fonte, substituiu: trocados.map((r) => (r.id === ideia.id ? semTrilha(r) : r)) },
      ],
    };
    const posicao = lista.slice(0, lista.findIndex((i) => alvos.has(i.id))).filter((i) => !alvos.has(i.id)).length;
    lista = lista.filter((i) => !alvos.has(i.id));
    lista.splice(posicao, 0, corrigida);
    corrigidas.push({ ideia: corrigida, antes: trocados, fonte, mantida: achados.some((i) => i.id === ideia.id && mesmoConteudo(i, limpa)) });
  }
  return { lista, novas, semAlvo, repetidas, corrigidas };
}

async function executar(producao, candidatas, cabecalho) {
  const existentes = Array.isArray(producao.ideias) ? producao.ideias : [];
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const plano = planejar(existentes, candidatas, hoje);

  console.log(`  produção: ${existentes.length} ideias`);
  for (const i of plano.novas) {
    const nota = plano.semAlvo.includes(i.id) ? ' (nenhum dos registros a substituir existe)' : '';
    console.log(`  a acrescentar: ${i.id}${nota}\n      ${descrever(i)}`);
  }
  for (const c of plano.corrigidas) {
    console.log(`  a corrigir: ${c.ideia.id}`);
    for (const r of c.antes) console.log(`      sai    ${r.id === c.ideia.id ? '' : `${r.id} · `}${descrever(r)}`);
    console.log(`      ${c.mantida ? 'fica ' : 'entra'}  ${descrever(c.ideia)}`);
    console.log(`      fonte  ${c.fonte}`);
  }
  for (const i of plano.repetidas) console.log(`  já está em produção assim, fica como está: ${i.id}`);

  if (!plano.novas.length && !plano.corrigidas.length) { console.log('  Nada a publicar.\n'); return; }
  console.log(`  depois: ${plano.lista.length} ideias`);
  if (conferir || !cabecalho) { console.log(''); return; }

  const copia = path.join(RAIZ, 'data', `trade-ideas-producao-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(copia, JSON.stringify(producao, null, 2));

  const { atualizadoEm, ...base } = producao;
  const payload = { ...base, versao: base.versao || 1, ideias: plano.lista };
  const gravacao = await fetch(`${SITE}/api/trade-ideas`, {
    method: 'PUT',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const corpo = await gravacao.json().catch(() => ({}));
  if (!gravacao.ok) throw new Error(`Gravação: ${corpo.erro || `HTTP ${gravacao.status}`}`);

  console.log(`  Gravado em produção: ${existentes.length} → ${payload.ideias.length} ideias`
    + ` (${plano.novas.length} acrescentada(s), ${plano.corrigidas.length} corrigida(s)).`);
  console.log(`  Cópia do que havia antes: ${path.relative(RAIZ, copia)}`);
  console.log('');
}

async function principal() {
  if (!arquivo) throw new Error('Informe --arquivo=caminho/da/ideia.json');
  const bruto = JSON.parse(fs.readFileSync(path.resolve(RAIZ, arquivo), 'utf8'));
  const candidatas = Array.isArray(bruto) ? bruto : [bruto];

  for (const ideia of candidatas) {
    const erros = validar(ideia);
    if (erros.length) throw new Error(`Ideia ${ideia?.id || '?'} recusada:\n    - ${erros.join('\n    - ')}`);
  }
  const donos = new Map();
  for (const ideia of candidatas) {
    for (const id of new Set([ideia.id, ...(ideia.substitui || [])])) {
      if (donos.has(id)) throw new Error(`O id ${id} aparece em duas ideias do arquivo (${donos.get(id)} e ${ideia.id}).`);
      donos.set(id, ideia.id);
    }
  }
  const correcoes = candidatas.filter((i) => i.substitui);
  if (correcoes.length && !corrigir) {
    throw new Error(`O arquivo corrige registro publicado (${correcoes.map((i) => i.id).join(', ')}). Rode com --corrigir, conferindo antes com --conferir.`);
  }

  if (baseLocal) {
    const copia = JSON.parse(fs.readFileSync(path.resolve(RAIZ, baseLocal), 'utf8'));
    console.log(`\n  Trade Ideas contra a cópia ${baseLocal} · conferência, nada é gravado`);
    await executar(copia, candidatas, null);
    return;
  }

  const estado = await fetch(`${SITE}/api/estado`).then((r) => r.json());
  if (!estado.supabaseUrl || !estado.supabaseAnonKey) throw new Error('Produção não expôs a configuração de login.');

  console.log('');
  console.log(`  Trade Ideas em produção como ${email}${conferir ? ' · conferência, nada é gravado' : ''}`);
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
  const sair = () => fetch(`${estado.supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: estado.supabaseAnonKey, ...cabecalho } }).catch(() => {});

  try {
    const leitura = await fetch(`${SITE}/api/trade-ideas`, { headers: cabecalho });
    const producao = await leitura.json().catch(() => ({}));
    if (leitura.status === 403) throw new Error(`${email} não tem acesso à área de Trade Ideas.`);
    if (!leitura.ok) throw new Error(`Leitura em produção: ${producao.erro || `HTTP ${leitura.status}`}`);
    await executar(producao, candidatas, cabecalho);
  } finally {
    await sair();
  }
}

principal().catch((erro) => { console.error(`\n  Falhou: ${erro.message}\n`); process.exit(1); });
