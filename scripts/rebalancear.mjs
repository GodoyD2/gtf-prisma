// Lança UM rebalanceamento por cima da base que existe.
//
//   node scripts/rebalancear.mjs 2026-09-01                       -> as três carteiras
//   node scripts/rebalancear.mjs 2026-09-01 --carteira=dividendos
//   node scripts/rebalancear.mjs 2026-09-01 --conferir            -> mostra as ordens, não grava
//   node scripts/rebalancear.mjs 2026-09-01 --previa              -> idem, com o último fechamento
//                                                                    disponível quando o do dia
//                                                                    ainda não foi publicado
//   node scripts/rebalancear.mjs 2026-09-01 --agora              -> último negócio do dia, pela
//                                                                    cotação ao vivo da B3, antes
//                                                                    de o COTAHIST sair
//
// Por que não usar o importar-gtf.mjs: ele regenera o histórico inteiro a
// partir do arquivo de composições, e a base tem lançamentos corrigidos à mão
// depois da importação (data e preço conferidos com o extrato). Regenerar
// apagaria essas correções sem aviso. Este script parte da posição que está em
// data/db.json e lança só o que o mês novo pede, com a mesma conta do
// importador: quantidade alvo = peso × patrimônio ÷ fechamento do dia, e a
// diferença contra a posição vira compra ou venda.
//
// A composição do mês vem de dados/gtf-composicoes.json, na mesma chave que o
// importador lê. Registrar lá primeiro é o que mantém um único lugar dizendo o
// que a carteira é em cada mês.
//
// O preço é o fechamento do próprio dia. Lançar com preço de outro pregão é
// exatamente o que produz o "não explicado" na decomposição do mês; se a B3
// ainda não publicou o dia, o script para e diz isso. `--agora` é a saída para
// não esperar o arquivo: usa o último negócio da cotação ao vivo da própria B3
// (cotacao.b3.com.br, sem token), confere que é do próprio dia e anota isso na
// observação da transação, porque o after-market pode deixar esse preço alguns
// centavos longe do fechamento oficial. A brapi foi descartada para isso: o
// token local estourou a cota mensal justamente no dia do rebalanceamento.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { consolidar, ordenarPorData } from '../app/js/engine.js';
import { publicarBase } from './publicar-base.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVO_DB = path.join(RAIZ, 'data', 'db.json');
const ARQUIVO_COMP = path.join(RAIZ, 'dados', 'gtf-composicoes.json');
const ARQUIVO_HIST = path.join(RAIZ, 'cache', 'cotahist.json');
const ARQUIVO_PROV = path.join(RAIZ, 'dados', 'proventos.json');

// Mesmos ids do importar-gtf.mjs. Ele não exporta a tabela porque roda ao ser
// importado; a duplicação é de três linhas e fica declarada aqui.
const CARTEIRAS = { dividendos: 'gtf-dividendos', agressiva: 'gtf-agressiva', bdrs: 'gtf-bdrs' };
const CENTAVO = 0.01;

// Razões de evento societário que o importador reconhece. Aqui servem só para
// AVISAR: um salto assim entre dois rebalanceamentos sem transação de evento
// na base significa quantidade errada e patrimônio errado.
const RAZOES_LIMPAS = [1 / 10, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 2, 3, 4, 5, 10, 20, 25];
const TOLERANCIA = 0.05;

const args = process.argv.slice(2);
const competencia = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const previa = args.includes('--previa');
const aoVivo = args.includes('--agora');
const conferir = args.includes('--conferir') || previa;
const soCarteira = (args.find((a) => a.startsWith('--carteira=')) || '').replace('--carteira=', '');

if (!competencia) {
  console.error('\n  Uso: node scripts/rebalancear.mjs AAAA-MM-DD [--carteira=slug] [--conferir|--previa]\n');
  process.exit(1);
}

function carregar(caminho, nome) {
  try { return JSON.parse(fs.readFileSync(caminho, 'utf8')); } catch {
    console.error(`\n  Falta ${nome} (${path.relative(RAIZ, caminho)}).\n`);
    process.exit(1);
  }
}

const moeda = (v) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const somaDias = (iso, dias) => { const b = new Date(`${iso}T00:00:00Z`); b.setUTCDate(b.getUTCDate() + dias); return b.toISOString().slice(0, 10); };

/**
 * Último negócio de cada papel na cotação ao vivo da B3.
 *
 * O payload não traz a data do negócio, só a hora do servidor. A garantia de
 * que o preço é do próprio dia vem de duas conferências: a hora do servidor
 * é do dia pedido, e o preço difere do último fechamento que a base conhece
 * (um papel sem negócio hoje devolveria exatamente o fechamento de ontem).
 */
async function cotacoesAoVivo(tickers, dia, series) {
  const saida = new Map();
  const problemas = [];
  for (const t of tickers) {
    let dado = null;
    try {
      const r = await fetch(`https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${encodeURIComponent(t)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) dado = await r.json();
    } catch { /* tratado abaixo */ }
    const cotacao = dado?.Trad?.[0]?.scty?.SctyQtn;
    const preco = cotacao?.curPrc;
    const quando = dado?.Msg?.dtTm || '';
    const ultimoConhecido = series[t]?.c?.at(-1);
    if (!Number.isFinite(preco)) { problemas.push(`${t}: sem cotação`); continue; }
    if (!quando.startsWith(dia)) { problemas.push(`${t}: servidor da B3 em ${quando || '?'}, não em ${dia}`); continue; }
    if (Number.isFinite(ultimoConhecido) && Math.abs(preco - ultimoConhecido) < 1e-9 && Math.abs(cotacao.prcFlcn || 0) > 0.001) {
      problemas.push(`${t}: preço igual ao fechamento anterior (${preco}), parece sem negócio hoje`);
      continue;
    }
    saida.set(t, { preco, data: dia, hora: quando.slice(11, 16) });
  }
  if (problemas.length) {
    console.error(`\n  Cotação ao vivo da B3 não serviu para:\n    ${problemas.join('\n    ')}\n`);
    process.exit(1);
  }
  return saida;
}

/** Fechamento exato no dia; com --previa, o último disponível até o dia. */
function precoEm(serie, dia) {
  if (!serie?.d?.length) return null;
  const i = serie.d.indexOf(dia);
  if (i >= 0) return { preco: serie.c[i], data: dia };
  if (!previa) return null;
  let ultimo = -1;
  for (let k = 0; k < serie.d.length && serie.d[k] <= dia; k++) ultimo = k;
  return ultimo >= 0 ? { preco: serie.c[ultimo], data: serie.d[ultimo] } : null;
}

/** Primeiro pregão em que TODOS os papéis do alvo negociam, a partir da competência. */
function pregaoDoRebalanceamento(series, tickers, data) {
  const candidatas = new Set();
  for (const ticker of tickers) {
    const serie = series[ticker];
    if (!serie?.d?.length) continue;
    for (const d of serie.d) if (d >= data && d <= somaDias(data, 12)) { candidatas.add(d); break; }
  }
  return [...candidatas].sort()[0] || data;
}

function saltosSemEvento(serie, de, ate, eventosRegistrados) {
  const avisos = [];
  if (!serie?.d?.length) return avisos;
  for (let i = 1; i < serie.d.length; i++) {
    const dt = serie.d[i];
    if (dt <= de || dt > ate) continue;
    const razao = serie.c[i] / serie.c[i - 1];
    const limpa = RAZOES_LIMPAS.find((r) => Math.abs(razao / r - 1) < TOLERANCIA);
    if (limpa && !eventosRegistrados.has(dt)) avisos.push(`${dt} razão ${razao.toFixed(3)} (parece ${limpa >= 1 ? `${limpa}:1` : `1:${Math.round(1 / limpa)}`})`);
  }
  return avisos;
}

async function rebalancear(slug, id, base, comp, series, proventos) {
  const registro = comp.carteiras?.[slug]?.[competencia];
  if (!registro?.pesos) {
    console.error(`\n  ${slug}: não há composição em ${competencia} no ${path.relative(RAIZ, ARQUIVO_COMP)}.\n`);
    process.exit(1);
  }
  const pesos = registro.pesos;
  const soma = Object.values(pesos).reduce((a, b) => a + b, 0);
  if (Math.abs(soma - 1) > 1e-6) {
    console.error(`\n  ${slug}: os pesos de ${competencia} somam ${(soma * 100).toFixed(2)}%, não 100%.\n`);
    process.exit(1);
  }

  const transacoes = base.transacoes.filter((t) => t.carteiraId === id).sort(ordenarPorData);
  const ordens = transacoes.filter((t) => t.tipo === 'compra' || t.tipo === 'venda');
  const diaAnterior = ordens.at(-1)?.dt;
  if (!diaAnterior) { console.error(`\n  ${slug}: carteira sem montagem, use o importar-gtf.mjs.\n`); process.exit(1); }
  if (diaAnterior >= competencia) {
    console.error(`\n  ${slug}: já existe rebalanceamento em ${diaAnterior}, igual ou depois de ${competencia}. Nada a fazer.\n`);
    process.exit(1);
  }

  const tickersAlvo = Object.keys(pesos);
  const dia = pregaoDoRebalanceamento(series, tickersAlvo, competencia);

  // Posição que chega ao dia: a base já carrega desdobramentos e grupamentos
  // como transação, então a quantidade sai pronta do motor.
  const posicao = new Map();
  for (const p of consolidar(transacoes).abertas) if (p.qtd > 1e-9) posicao.set(p.ticker, p.qtd);

  const universo = [...new Set([...posicao.keys(), ...tickersAlvo])];
  const precos = aoVivo ? await cotacoesAoVivo(universo, dia, series) : new Map();
  const semPreco = [];
  if (!aoVivo) for (const t of universo) {
    const p = precoEm(series[t], dia);
    if (p) precos.set(t, p); else semPreco.push(t);
  }
  const horaAoVivo = aoVivo ? [...precos.values()].map((p) => p.hora).sort().at(-1) : null;
  if (semPreco.length) {
    console.error(`\n  ${slug}: sem fechamento de ${dia} para ${semPreco.join(', ')}.`);
    console.error('  A B3 publica o dia por volta das 21h. Rode `npm run cotahist` depois, ou use --previa para só olhar as ordens.\n');
    process.exit(1);
  }

  // Salto de preço com cara de evento societário e sem transação de evento:
  // aviso alto e parada, porque a quantidade estaria errada.
  const avisosEvento = [];
  for (const t of posicao.keys()) {
    const registrados = new Set(transacoes.filter((x) => x.ticker === t && (x.tipo === 'desdobramento' || x.tipo === 'grupamento')).map((x) => x.dt));
    for (const a of saltosSemEvento(series[t], diaAnterior, dia, registrados)) avisosEvento.push(`${t}: ${a}`);
  }
  if (avisosEvento.length) {
    console.error(`\n  ${slug}: salto de preço sem evento societário registrado entre ${diaAnterior} e ${dia}:`);
    for (const a of avisosEvento) console.error(`    ${a}`);
    console.error('  Lance o desdobramento/grupamento na base antes de rebalancear.\n');
    process.exit(1);
  }

  // Proventos com data com entre um rebalanceamento e o outro: viram transação
  // (se ainda não estiverem na base) e o dinheiro volta para a carteira hoje.
  let contador = Math.max(0, ...transacoes.map((t) => Number((t.id.match(/-(\d+)$/) || [])[1] || 0)));
  const novas = [];
  let caixa = 0;
  // JCP e dividendo do mesmo papel costumam ter a mesma data com: o valor
  // entra na chave, senão o segundo seria tomado como repetição do primeiro.
  const jaRegistrado = (t, dt, valor) => transacoes.some((x) => x.tipo === 'provento' && x.ticker === t && x.dt === dt && Math.abs(x.preco - valor) < 1e-9);
  for (const x of transacoes) if (x.tipo === 'provento' && x.dt > diaAnterior && x.dt <= dia) caixa += x.qtd * x.preco;
  for (const [t, qtd] of posicao) {
    for (const p of proventos[t] || []) {
      if (p.dataCom <= diaAnterior || p.dataCom > dia || jaRegistrado(t, p.dataCom, p.valor)) continue;
      const total = qtd * p.valor;
      if (total < CENTAVO) continue;
      caixa += total;
      novas.push({
        id: `${id}-${String(++contador).padStart(4, '0')}`,
        carteiraId: id, dt: p.dataCom, tipo: 'provento', ticker: t,
        qtd: Number(qtd.toFixed(6)), preco: p.valor, taxas: 0, valor: null,
        provTipo: p.tipo || 'dividendo', fator: null,
        obs: `${p.rotulo || 'provento'} · data com ${p.dataCom}${p.pagamento ? ` · pgto ${p.pagamento}` : ''}`,
      });
    }
  }

  let valor = caixa;
  for (const [t, qtd] of posicao) valor += qtd * precos.get(t).preco;

  const movimentos = [];
  for (const t of universo) {
    const preco = precos.get(t).preco;
    const atual = posicao.get(t) || 0;
    const alvo = pesos[t] ? (valor * pesos[t]) / preco : 0;
    const delta = alvo - atual;
    if (Math.abs(delta * preco) < CENTAVO) continue;
    movimentos.push({ ticker: t, preco, delta, alvo, atual });
  }
  movimentos.sort((a, b) => a.delta - b.delta); // vende antes de comprar, como na mesa

  for (const m of movimentos) {
    novas.push({
      id: `${id}-${String(++contador).padStart(4, '0')}`,
      carteiraId: id, dt: dia, tipo: m.delta > 0 ? 'compra' : 'venda', ticker: m.ticker,
      qtd: Math.abs(Number(m.delta.toFixed(6))), preco: Number(m.preco.toFixed(2)), taxas: 0, valor: null,
      provTipo: null, fator: null, obs: `rebalanceamento ${competencia}${aoVivo ? ` · último negócio às ${horaAoVivo} pela cotação ao vivo da B3, antes do COTAHIST` : ''}`,
    });
  }

  // Relato
  const nomeDia = aoVivo ? `${dia} (cotação ao vivo da B3 às ${horaAoVivo})`
    : precos.size && [...precos.values()].some((p) => p.data !== dia) ? `${dia} (prévia com fechamento de ${[...new Set([...precos.values()].map((p) => p.data))].join(', ')})` : dia;
  console.log(`  ${slug.padEnd(11)} ${nomeDia}  patrimônio ${moeda(valor)}${caixa > CENTAVO ? `  (${moeda(caixa)} de provento reinvestido)` : ''}`);
  for (const m of movimentos) {
    const rotulo = !m.atual ? 'entra' : !pesos[m.ticker] ? 'sai  ' : m.delta > 0 ? 'sobe ' : 'reduz';
    console.log(`    ${rotulo} ${m.ticker.padEnd(7)} ${m.delta > 0 ? 'compra' : 'venda '} ${Math.abs(m.delta).toFixed(2).padStart(10)} a ${m.preco.toFixed(2).padStart(8)}  ${moeda(Math.abs(m.delta * m.preco)).padStart(14)}${pesos[m.ticker] ? `  -> ${(pesos[m.ticker] * 100).toFixed(1)}%` : ''}`);
  }
  const semMudanca = tickersAlvo.filter((t) => !movimentos.some((m) => m.ticker === t));
  if (semMudanca.length) console.log(`    igual  ${semMudanca.join(', ')}`);
  const proventosNovos = novas.filter((t) => t.tipo === 'provento');
  if (proventosNovos.length) console.log(`    proventos lançados: ${proventosNovos.map((p) => `${p.ticker} ${p.dt} ${moeda(p.qtd * p.preco)}`).join(' · ')}`);

  // Fecha a conta: a carteira nova, ao preço do dia, tem que valer o patrimônio.
  const depois = new Map(posicao);
  for (const m of movimentos) { if (m.alvo > 0) depois.set(m.ticker, m.alvo); else depois.delete(m.ticker); }
  const total = [...depois].reduce((s, [t, q]) => s + q * precos.get(t).preco, 0);
  if (Math.abs(total - valor) > 0.05) { console.error(`\n  ${slug}: a carteira nova vale ${moeda(total)} e o patrimônio era ${moeda(valor)}. Conta não fecha.\n`); process.exit(1); }
  console.log(`    ${depois.size} papéis, confere: ${moeda(total)}`);
  console.log('');
  return novas;
}

async function principal() {
  const base = carregar(ARQUIVO_DB, 'a base');
  const comp = carregar(ARQUIVO_COMP, 'o arquivo de composições');
  const series = carregar(ARQUIVO_HIST, 'o histórico da B3').series || {};
  let proventos = {};
  try { proventos = JSON.parse(fs.readFileSync(ARQUIVO_PROV, 'utf8')).papeis || {}; } catch {
    console.log('  Sem dados/proventos.json: o rebalanceamento sai sem reinvestir provento.');
  }

  const alvos = Object.entries(CARTEIRAS).filter(([slug]) => !soCarteira || slug === soCarteira);
  if (!alvos.length) { console.error(`\n  Carteira "${soCarteira}" não existe. Use ${Object.keys(CARTEIRAS).join(', ')}.\n`); process.exit(1); }

  console.log('');
  console.log(`  Rebalanceamento de ${competencia}${previa ? ' · PRÉVIA, nada é gravado' : conferir ? ' · conferência, nada é gravado' : ''}`);
  console.log('');

  const novas = [];
  for (const [slug, id] of alvos) novas.push(...await rebalancear(slug, id, base, comp, series, proventos));

  if (conferir) return;

  base.transacoes.push(...novas);
  fs.writeFileSync(ARQUIVO_DB, JSON.stringify(base, null, 2));
  publicarBase({ silencioso: true });
  console.log(`  ${novas.length} transações gravadas em data/db.json e api/_base.js atualizado.`);
  console.log('  Produção lê o Supabase: publique com scripts/publicar-supabase.mjs.');
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
