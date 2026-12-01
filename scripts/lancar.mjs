// Lança transações numa carteira direto no Supabase, sem passar pela tela.
//
//   node scripts/lancar.mjs privada-c1 --listar            # últimas 15 operações
//   node scripts/lancar.mjs privada-c1 --listar=40
//   node scripts/lancar.mjs privada-c1 --posicao           # posição pelas transações
//   node scripts/lancar.mjs privada-c1 --trava             # confere a trava de gravação, sem gravar
//   node scripts/lancar.mjs privada-c1 ordens.csv          # CONFERE: mostra o que entraria, não grava
//   node scripts/lancar.mjs privada-c1 ordens.csv --confirmar
//   pbpaste | node scripts/lancar.mjs privada-c1 -         # lê o CSV da entrada padrão
//
// O CSV é o mesmo do botão Importar da tela Transações:
//
//   data;tipo;ativo;quantidade;preco;taxas;obs
//   05/10/2026;venda;MGLUK610;65000;3,552923;;tela de ordens, médio executado
//
// Por que existe: a C1 e qualquer carteira criada pela tela só existem na linha
// `default` do sx_base, não no data/db.json, então nenhum dos scripts de
// publicação as alcança. Até 05/10/2026 o caminho era o Importar da tela, pelo
// navegador de quem estava logado.
//
// Três cuidados, e nenhum é enfeite:
//
// 1. A linha `default` é UMA só para todas as carteiras e é regravada inteira.
//    Quem grava por cima sem olhar apaga o que a mesa lançou no intervalo. Por
//    isso a gravação é condicional ao carimbo lido (`atualizado_em`): se a linha
//    mudou entre a leitura e a escrita, nada é gravado e o script manda rodar de
//    novo. E o carimbo novo é o que faz uma aba aberta com a versão velha levar
//    409 em vez de sobrescrever (ver `gravarBase` em api/_core.js).
// 2. Antes de gravar, o payload atual vai para dados/backups/, que não entra no
//    git nem no deploy. O sx_base é a única cópia do que produção tem.
// 3. Carteira com `caixaAutomatico` ganha a contrapartida em CAIXA de cada
//    operação, com a mesma conta e o mesmo id (`<id>-caixa`) que a tela gera em
//    `contrapartida()` de app/js/store.js. Mudou lá, muda aqui.
//
// A chave de serviço vem do .env.local e nunca é impressa.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { razao } from '../app/js/engine.js';
import { lerData, lerNumero, normalizarTicker } from '../app/js/fmt.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKUPS = path.join(RAIZ, 'dados', 'backups');
const LINHA = 'default';

const COLUNAS = {
  data: 'dt', dt: 'dt', dia: 'dt',
  tipo: 'tipo', operacao: 'tipo', 'operação': 'tipo', lado: 'tipo', 'c/v': 'tipo',
  ativo: 'ticker', ticker: 'ticker', papel: 'ticker', codigo: 'ticker', 'código': 'ticker',
  quantidade: 'qtd', qtd: 'qtd', qtde: 'qtd',
  preco: 'preco', 'preço': 'preco', cotacao: 'preco',
  taxas: 'taxas', corretagem: 'taxas', custos: 'taxas',
  obs: 'obs', observacao: 'obs', 'observação': 'obs',
};
const TIPOS = { c: 'compra', compra: 'compra', buy: 'compra', v: 'venda', venda: 'venda', sell: 'venda' };
// Venda a descoberto (entrada vendida): marcada para o motor não travar a venda na posição.
const DESCOBERTO = new Set(['vd', 'venda descoberto', 'venda a descoberto', 'vendido']);

const novoId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const brl = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------------------------------------------------------- parte pura

/** Lê o CSV no formato do Importar da tela. Só compra e venda: provento e evento societário têm
 *  regra própria na tela e errar aqui desloca posição de todo mundo. */
export function lerCsv(texto) {
  const linhas = String(texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return { linhas: [], erros: ['Precisa de cabeçalho e pelo menos uma linha.'] };
  const sep = [';', '\t', ','].reduce((m, s) => (linhas[0].split(s).length > linhas[0].split(m).length ? s : m), ';');
  const cab = linhas[0].split(sep).map((c) => COLUNAS[c.trim().toLowerCase().replace(/^"|"$/g, '')] || null);
  for (const obrigatoria of ['dt', 'tipo', 'ticker', 'qtd', 'preco']) {
    if (!cab.includes(obrigatoria)) return { linhas: [], erros: [`Falta a coluna "${obrigatoria}" no cabeçalho.`] };
  }
  const out = [];
  const erros = [];
  linhas.slice(1).forEach((linha, i) => {
    const n = i + 2;
    const cel = linha.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const b = {};
    cab.forEach((k, j) => { if (k) b[k] = cel[j]; });
    const dt = lerData(b.dt);
    const ticker = normalizarTicker(b.ticker);
    const tipoBruto = String(b.tipo || '').toLowerCase().trim();
    const descoberto = DESCOBERTO.has(tipoBruto);
    const tipo = descoberto ? 'venda' : TIPOS[tipoBruto];
    const qtd = lerNumero(b.qtd);
    const preco = lerNumero(b.preco);
    if (!dt) return erros.push(`Linha ${n}: data inválida ("${b.dt}").`);
    if (!ticker) return erros.push(`Linha ${n}: ativo vazio.`);
    // CAIXA só entra à mão como CUSTO: venda a preço zero, que o motor trata como perda (corretagem,
    // emolumentos), não como retirada. É assim que o saldo fecha com o extrato.
    // ...ou como acerto contra o extrato, a preço 1 (entrada ou saída de dinheiro de verdade).
    if (ticker === 'CAIXA' && !(tipo === 'venda' && lerNumero(b.preco) === 0) && lerNumero(b.preco) !== 1) return erros.push(`Linha ${n}: CAIXA só entra como custo (venda a 0) ou acerto (preço 1).`);
    if (!tipo) return erros.push(`Linha ${n}: tipo "${b.tipo}" não é compra nem venda.`);
    if (!(qtd > 0)) return erros.push(`Linha ${n}: quantidade inválida ("${b.qtd}").`);
    // Venda a ZERO é opção que virou pó no vencimento: a perda é o custo inteiro, e sem esse
    // lançamento a série vencida continua na carteira para sempre (BEEFJ449, 16/10/2026).
    if (!(preco > 0) && !(tipo === 'venda' && preco === 0)) return erros.push(`Linha ${n}: preço inválido ("${b.preco}").`);
    out.push({ dt, tipo, ticker, qtd, preco, taxas: Math.abs(lerNumero(b.taxas) || 0), obs: b.obs || '', ...(descoberto ? { descoberto: true } : {}) });
  });
  return { linhas: out, erros };
}

/** A mesma conta de `contrapartida()` em app/js/store.js. */
export function contrapartida(tx) {
  const bruto = tx.qtd * tx.preco;
  const valor = tx.tipo === 'compra' ? bruto + tx.taxas : bruto - tx.taxas;
  if (!(valor > 0)) return null;
  return {
    id: `${tx.id}-caixa`, carteiraId: tx.carteiraId, dt: tx.dt,
    tipo: tx.tipo === 'compra' ? 'venda' : 'compra',
    ticker: 'CAIXA', qtd: valor, preco: 1, taxas: 0, valor: null, provTipo: null, fator: null,
    obs: `saldo: ${tx.tipo} de ${tx.ticker}`, par: tx.id,
  };
}

/** Quantidade em carteira por papel, só por compra e venda. Papel com evento societário
 *  (desdobramento, grupamento, bonificação) sai marcado, porque essa conta não vale para ele. */
export function posicoes(transacoes, carteiraId) {
  const pos = {};
  for (const t of transacoes) {
    if (t.carteiraId !== carteiraId || t.ticker === 'CAIXA') continue;
    const p = (pos[t.ticker] ||= { qtd: 0, evento: false });
    if (t.tipo === 'compra' || t.tipo === 'subscricao') p.qtd += Number(t.qtd) || 0;
    else if (t.tipo === 'venda') p.qtd -= Number(t.qtd) || 0;
    else if (['desdobramento', 'grupamento', 'bonificacao'].includes(t.tipo)) p.evento = true;
  }
  return pos;
}

// Quantidade e preço arredondados a 6 casas: é a precisão com que a tela grava, e sem isso
// 3.552923 lido do CSV e o mesmo número relido do JSON podiam não casar.
const chave = (t) => [t.dt, t.tipo, t.ticker, Number(t.qtd).toFixed(6), Number(t.preco).toFixed(6)].join('|');

/**
 * Monta o que seria gravado, sem gravar. Recusa em vez de adivinhar:
 * - operação que já está na base (mesma data, tipo, papel, quantidade e preço) é pulada, porque
 *   a mesa também lança e duplicar dobra a posição em silêncio. A conta é por QUANTAS existem:
 *   duas ordens idênticas no mesmo dia são legítimas (em 29/09/2026 saíram duas de 25.000
 *   MOTVK168 a 1,03), então duas linhas iguais no CSV contra uma na base lançam uma. Rodar o
 *   mesmo CSV de novo não lança nada;
 * - venda maior que a posição é erro, a não ser com `forcar`.
 */
export function planejar(payload, carteiraId, linhas, { forcar = false, gerarId = novoId } = {}) {
  const carteira = (payload.carteiras || []).find((c) => c.id === carteiraId);
  if (!carteira) return { erros: [`Carteira "${carteiraId}" não existe na base.`], novas: [], puladas: [] };
  const existentes = (payload.transacoes || []).filter((t) => t.carteiraId === carteiraId);
  const pos = posicoes(payload.transacoes || [], carteiraId);
  const novas = [];
  const puladas = [];
  const erros = [];

  const jaNaBase = new Map();
  for (const t of existentes) if (!t.par && t.ticker !== 'CAIXA') jaNaBase.set(chave(t), (jaNaBase.get(chave(t)) || 0) + 1);

  const ordenadas = [...linhas].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
  for (const l of ordenadas) {
    const k = chave(l);
    if (jaNaBase.get(k) > 0) { jaNaBase.set(k, jaNaBase.get(k) - 1); puladas.push(l); continue; }

    const p = (pos[l.ticker] ||= { qtd: 0, evento: false });
    if (l.ticker !== 'CAIXA' && l.tipo === 'venda' && !l.descoberto && !p.evento && l.qtd > p.qtd + 1e-6 && !forcar) {
      erros.push(`${l.dt} venda de ${l.qtd} ${l.ticker}: a carteira só tem ${p.qtd}. Confira a quantidade (ou use --forcar).`);
      continue;
    }
    // Compra sobre posição vendida COBRE o vendido: devolve a garantia e credita no saldo só o resultado,
    // como a contrapartida() do store.js. Passar do zero na mesma ordem é recusado (parte cobre, parte abre comprado).
    let vendido = null;
    if (l.tipo === 'compra' && l.ticker !== 'CAIXA' && !p.evento && p.qtd < -1e-6) {
      if (l.qtd > -p.qtd + 1e-6) { erros.push(`${l.dt} compra de ${l.qtd} ${l.ticker}: o vendido é de ${-p.qtd}. Divida a ordem em cobertura e compra.`); continue; }
      vendido = razao([...existentes, ...novas].filter((t) => t.ticker === l.ticker && t.dt <= l.dt)).get(l.ticker);
      if (!(vendido?.qtd < 0)) { erros.push(`${l.dt} compra de ${l.ticker}: posição negativa sem venda a descoberto marcada.`); continue; }
    }
    p.qtd += l.tipo === 'compra' ? l.qtd : -l.qtd;

    const tx = { id: gerarId(), carteiraId, dt: l.dt, tipo: l.tipo, ticker: l.ticker, qtd: l.qtd, preco: l.preco,
      taxas: l.taxas, valor: null, provTipo: null, fator: null, obs: l.obs, ...(l.descoberto ? { descoberto: true } : {}) };
    novas.push(tx);
    // CAIXA lançado à mão já É o dinheiro: contrapartida dele anularia o próprio lançamento.
    // Venda a descoberto não mexe no saldo (o recebido é garantia), igual ao store.js.
    if (vendido) {
      tx.cobre = true;
      const resultado = vendido.pm * tx.qtd - (tx.qtd * tx.preco + tx.taxas);
      if (carteira.caixaAutomatico && Math.abs(resultado) >= 0.005) novas.push({ ...contrapartida({ ...tx, taxas: 0 }), tipo: resultado > 0 ? 'compra' : 'venda', qtd: Math.abs(resultado), obs: `resultado do vendido em ${tx.ticker}`, semFluxo: true });
    } else if (carteira.caixaAutomatico && tx.ticker !== 'CAIXA' && !tx.descoberto) { const c = contrapartida(tx); if (c) novas.push(c); }
  }
  return { carteira, novas, puladas, erros, posicaoDepois: pos };
}

// ------------------------------------------------------------- Supabase e tela

function carregarEnv() {
  const arq = path.join(RAIZ, '.env.local');
  if (!fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, 'utf8').split('\n')) {
    const l = linha.trim();
    const i = l.indexOf('=');
    if (!l || l.startsWith('#') || i < 1) continue;
    const k = l.slice(0, i).trim();
    if (process.env[k] === undefined) process.env[k] = l.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
}

function cabecalhos(extra = {}) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: k, Authorization: `Bearer ${k}`, ...extra };
}

async function lerLinha() {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${LINHA}&select=payload,atualizado_em`, { headers: cabecalhos() });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status} ao ler a base.`);
  const [linha] = await r.json();
  if (!linha?.payload) throw new Error('A linha default não existe ou está vazia.');
  return { payload: linha.payload, carimbo: linha.atualizado_em };
}

/** Grava SÓ se a linha ainda tem o carimbo lido. Linha que mudou devolve zero registros. */
async function gravarSeIntacta(payload, carimbo) {
  const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${LINHA}&atualizado_em=eq.${encodeURIComponent(carimbo)}&select=atualizado_em`;
  const r = await fetch(url, {
    method: 'PATCH',
    headers: cabecalhos({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
    body: JSON.stringify({ payload, atualizado_em: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status} ao gravar: ${(await r.text()).slice(0, 200)}`);
  const linhas = await r.json();
  return linhas.length ? linhas[0].atualizado_em : null;
}

function mostrar(tx) {
  const t = tx.tipo === 'compra' ? 'compra' : 'venda ';
  return `  ${tx.dt}  ${t}  ${tx.ticker.padEnd(9)} ${String(tx.qtd).padStart(10)}  @ ${String(tx.preco).padStart(11)}  R$ ${brl(tx.qtd * tx.preco).padStart(14)}${tx.obs ? `   ${tx.obs}` : ''}`;
}

async function principal() {
  const args = process.argv.slice(2);
  const carteiraId = args.find((a) => !a.startsWith('-') && !a.endsWith('.csv') && !a.endsWith('.txt'));
  const arquivo = args.find((a) => a === '-' || a.endsWith('.csv') || a.endsWith('.txt'));
  const listar = args.find((a) => a.startsWith('--listar'));
  const confirmar = args.includes('--confirmar');
  if (!carteiraId) { console.error('Uso: node scripts/lancar.mjs <carteira> [arquivo.csv|-] [--confirmar] [--listar[=n]] [--posicao]'); process.exit(2); }

  carregarEnv();
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.local.'); process.exit(2);
  }

  const { payload, carimbo } = await lerLinha();
  const carteira = (payload.carteiras || []).find((c) => c.id === carteiraId);
  if (!carteira) {
    console.error(`Carteira "${carteiraId}" não existe. Existem: ${(payload.carteiras || []).map((c) => c.id).join(', ')}`);
    process.exit(1);
  }
  const daCarteira = payload.transacoes.filter((t) => t.carteiraId === carteiraId);
  console.log(`${carteira.nome || carteiraId} · ${daCarteira.length} lançamentos · base gravada em ${carimbo}`);

  if (listar) {
    const n = Number(listar.split('=')[1]) || 15;
    const ops = daCarteira.filter((t) => t.ticker !== 'CAIXA').sort((a, b) => (a.dt < b.dt ? 1 : a.dt > b.dt ? -1 : 0)).slice(0, n);
    console.log(`\núltimas ${ops.length} operações:`);
    ops.forEach((t) => console.log(mostrar(t)));
    return;
  }
  if (args.includes('--trava')) {
    // Só leitura: o MESMO filtro que a gravação usa. Se o carimbo lido não casar consigo mesmo
    // (formato de data, fuso, precisão), toda gravação sairia como "a base mudou" sem nunca gravar.
    const filtro = (c) => fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${LINHA}&atualizado_em=eq.${encodeURIComponent(c)}&select=id`, { headers: cabecalhos() }).then((r) => r.json());
    const certo = await filtro(carimbo);
    const errado = await filtro(new Date(Date.parse(carimbo) - 1000).toISOString());
    console.log(`\ncarimbo lido casa com a linha: ${certo.length === 1 ? 'sim' : 'NÃO'}`);
    console.log(`carimbo de um segundo antes é recusado: ${errado.length === 0 ? 'sim' : 'NÃO'}`);
    process.exit(certo.length === 1 && errado.length === 0 ? 0 : 1);
  }
  const apagar = args.find((a) => a.startsWith('--apagar='));
  if (apagar) {
    // Remove UM lançamento pelo id, com a mesma trava de carimbo e cópia da gravação.
    const id = apagar.slice(9);
    const alvo = payload.transacoes.find((t) => t.id === id && t.carteiraId === carteiraId);
    if (!alvo) { console.error(`Não achei ${id} nesta carteira.`); process.exit(1); }
    console.log(`\napagando: ${mostrar(alvo)}`);
    if (!confirmar) { console.log('\nSó conferência. Para apagar, repita com --confirmar.'); return; }
    fs.mkdirSync(BACKUPS, { recursive: true });
    fs.writeFileSync(path.join(BACKUPS, `default-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify({ atualizado_em: carimbo, payload }));
    const ok = await gravarSeIntacta({ ...payload, transacoes: payload.transacoes.filter((t) => t.id !== id) }, carimbo);
    console.log(ok ? `Apagado. Base agora em ${ok}.` : 'A base mudou no meio. Nada foi apagado: rode de novo.');
    return;
  }
  if (args.includes('--caixa')) {
    // Lançamentos de CAIXA que não são contrapartida automática: aportes, retiradas e custos.
    for (const t of daCarteira.filter((x) => x.ticker === 'CAIXA' && (!x.par || x.dt >= '2026-10-28')).sort((x, y) => (x.dt < y.dt ? -1 : 1)))
      console.log(`  ${t.dt}  ${t.tipo.padEnd(6)} R$ ${brl(Number(t.qtd)).padStart(14)}  a ${t.preco}   ${t.id}   ${t.obs || ''}`);
    return;
  }
  if (args.includes('--posicao')) {
    console.log('\nposição pelas transações:');
    for (const [t, p] of Object.entries(posicoes(payload.transacoes, carteiraId)).sort()) {
      if (Math.abs(p.qtd) > 1e-6) console.log(`  ${t.padEnd(9)} ${String(Number(p.qtd.toFixed(6))).padStart(12)}${p.evento ? '   (teve evento societário: conferir na tela)' : ''}`);
    }
    // Saldo em conta: soma das contrapartidas e dos lançamentos manuais em CAIXA. Venda de CAIXA a
    // preço zero é custo (corretagem), e a conta qtd x preço já trata isso.
    const caixa = daCarteira.filter((t) => t.ticker === 'CAIXA')
      .reduce((s, t) => s + (t.tipo === 'compra' ? 1 : t.tipo === 'venda' ? -1 : 0) * Number(t.qtd), 0);
    console.log(`  ${'CAIXA'.padEnd(9)} R$ ${brl(caixa).padStart(14)}   (saldo em conta pelas transações)`);
    return;
  }
  if (!arquivo) { console.error('\nFalta o CSV (ou "-" para ler da entrada padrão).'); process.exit(2); }

  const texto = arquivo === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(arquivo), 'utf8');
  const lido = lerCsv(texto);
  if (lido.erros.length) { console.error('\nCSV com problema:'); lido.erros.forEach((e) => console.error(`  ${e}`)); process.exit(1); }

  const plano = planejar(payload, carteiraId, lido.linhas, { forcar: args.includes('--forcar') });
  const operacoes = plano.novas.filter((t) => !t.par);
  const caixas = plano.novas.length - operacoes.length;

  if (plano.puladas.length) {
    console.log(`\njá estavam na base, não repito (${plano.puladas.length}):`);
    plano.puladas.forEach((l) => console.log(mostrar(l)));
  }
  if (plano.erros.length) {
    console.error('\nrecusado:'); plano.erros.forEach((e) => console.error(`  ${e}`));
    console.error('\nNada foi gravado.'); process.exit(1);
  }
  if (!operacoes.length) { console.log('\nNada novo a lançar.'); return; }

  console.log(`\n${confirmar ? 'lançando' : 'entraria'} (${operacoes.length} operações${caixas ? ` + ${caixas} contrapartidas em CAIXA` : ''}):`);
  operacoes.forEach((t) => console.log(mostrar(t)));
  const mexidos = new Set(operacoes.map((t) => t.ticker));
  console.log('\nposição depois, nos papéis mexidos:');
  for (const t of [...mexidos].sort()) console.log(`  ${t.padEnd(9)} ${String(Number(plano.posicaoDepois[t].qtd.toFixed(6))).padStart(12)}`);

  if (!confirmar) { console.log('\nSó conferência. Para gravar, repita com --confirmar.'); return; }

  fs.mkdirSync(BACKUPS, { recursive: true });
  const copia = path.join(BACKUPS, `default-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(copia, JSON.stringify({ atualizado_em: carimbo, payload }));

  const novo = { ...payload, transacoes: [...payload.transacoes, ...plano.novas] };
  const carimboNovo = await gravarSeIntacta(novo, carimbo);
  if (!carimboNovo) {
    console.error('\nA base mudou entre a leitura e a gravação (alguém lançou pela tela). Nada foi gravado: rode de novo.');
    process.exit(3);
  }
  console.log(`\nGravado. ${plano.novas.length} lançamentos somados, base agora em ${carimboNovo}.`);
  console.log(`Cópia de antes em ${path.relative(RAIZ, copia)}. Quem estiver com a tela aberta precisa recarregar.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error(e.message); process.exit(1); });
}
