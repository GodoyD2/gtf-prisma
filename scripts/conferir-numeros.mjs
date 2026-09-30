// Auditoria dos números das carteiras, com a série montada como o app monta.
//
// Reproduz a cadeia inteira: COTAHIST emendado com a brapi, ajuste por evento
// societário, e então cada número que aparece na tela. Procura o que não pode
// existir, em vez de conferir um papel de cada vez:
//
//   salto de preço sem evento lançado   evento societário que ninguém lançou
//   fonte em escala diferente           brapi ajustada contra B3 crua
//   volatilidade absurda                resíduo de escala no cálculo
//   posição sem preço                   papel que sumiu da fonte
//   identidade da carteira              patrimônio - fluxo = rendimento
//
//   node scripts/conferir-numeros.mjs [pasta-com-brapi]
//
// Sem a pasta, roda só com o COTAHIST e avisa que o rabo recente não foi visto.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { razao, consolidar, serieDiaria, retornoPorAtivo, ajustarSeriesPorEvento, ordenarPorData } from '../app/js/engine.js';
import { desvio, indicadores } from '../app/js/metrics.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOMES = { 'gtf-dividendos': 'Dividendos', 'gtf-bdrs': "BDR's", 'gtf-agressiva': 'Agressiva' };
const pastaBrapi = process.argv[2] || null;

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const cotahist = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;

/** Mesma emenda do app/js/api.js: o COTAHIST manda, a brapi só estende. */
function juntar(local, extra) {
  if (!local?.d?.length) return extra || { d: [], c: [] };
  if (!extra?.d?.length) return local;
  const fim = local.d[local.d.length - 1];
  const doExtra = new Map(extra.d.map((dt, i) => [dt, extra.c[i]]));
  let escala = 1;
  for (let i = local.d.length - 1; i >= 0; i--) {
    const b = doExtra.get(local.d[i]);
    if (b > 0 && local.c[i] > 0) { escala = local.c[i] / b; break; }
  }
  const d = [...local.d]; const c = [...local.c];
  for (let i = 0; i < extra.d.length; i++) {
    if (extra.d[i] <= fim) continue;
    d.push(extra.d[i]); c.push(extra.c[i] * escala);
  }
  return { d, c };
}

function serieDaBrapi(ticker) {
  if (!pastaBrapi) return null;
  const arq = path.join(pastaBrapi, `${ticker}.json`);
  if (!fs.existsSync(arq)) return null;
  const h = JSON.parse(fs.readFileSync(arq, 'utf8'))?.results?.[0]?.historicalDataPrice || [];
  const pts = h.filter((x) => x.close > 0);
  return { d: pts.map((x) => new Date(x.date * 1000).toISOString().slice(0, 10)), c: pts.map((x) => x.close) };
}

/**
 * Saltos grandes que já foram conferidos na lista oficial da B3 e não são
 * evento societário: são movimento real de mercado, quase sempre resultado
 * trimestral. Ficam registrados para o alarme não gritar sempre a mesma coisa.
 */
const CONFERIDOS = new Set([
  'D1EL34|2026-05-29',   // Dell, resultado trimestral
  'HAPV3|2025-11-13',    // Hapvida, resultado trimestral
  'ANIM3|2026-07-15',    // Anima, small cap sem evento na B3
]);

const achados = [];
const anota = (carteira, gravidade, texto) => achados.push({ carteira, gravidade, texto });

console.log('');
for (const [id, nome] of Object.entries(NOMES)) {
  const tx = base.transacoes.filter((t) => t.carteiraId === id).sort(ordenarPorData);
  if (!tx.length) continue;

  const posicoes = [...razao(tx).values()].filter((p) => p.qtd > 1e-4);
  const series = {};
  for (const p of posicoes) series[p.ticker] = juntar(cotahist[p.ticker], serieDaBrapi(p.ticker));
  // papéis já encerrados também entram no retorno por ativo
  for (const t of new Set(tx.map((x) => x.ticker).filter(Boolean))) {
    if (!series[t]) series[t] = juntar(cotahist[t], serieDaBrapi(t));
  }

  const ajustadas = ajustarSeriesPorEvento(tx, series);
  const eventos = new Set(tx.filter((t) => t.tipo === 'desdobramento' || t.tipo === 'grupamento').map((t) => `${t.ticker}|${t.dt}`));
  const inicio = tx[0].dt;

  /*
   * Janelas em que cada papel esteve de fato na carteira.
   *
   * Salto de preço em papel que a carteira não tinha naquele dia não afeta
   * número nenhum, e alertar sobre ele é ruído: numa rodada saíram três alertas
   * graves, todos de posições encerradas havia mais de um ano, sendo que o do
   * MUTC34 era de 2022 e a posição nasceu em 2026. Auditor que grita à toa
   * deixa de ser lido, e aí o alerta que importa passa junto.
   */
  const janelas = new Map();
  {
    const saldo = new Map();
    const abertura = new Map();
    for (const t of tx) {
      if (!t.ticker) continue;
      const antesQtd = saldo.get(t.ticker) || 0;
      const q = Math.abs(Number(t.qtd) || 0);
      let depois = antesQtd;
      if (t.tipo === 'compra' || t.tipo === 'bonificacao' || t.tipo === 'subscricao') depois = antesQtd + q;
      else if (t.tipo === 'venda') depois = Math.max(0, antesQtd - q);
      else if (t.tipo === 'desdobramento' || t.tipo === 'grupamento') depois = antesQtd * (Number(t.fator) || 1);
      saldo.set(t.ticker, depois);
      if (antesQtd <= 1e-4 && depois > 1e-4) abertura.set(t.ticker, t.dt);
      if (antesQtd > 1e-4 && depois <= 1e-4) {
        if (!janelas.has(t.ticker)) janelas.set(t.ticker, []);
        janelas.get(t.ticker).push([abertura.get(t.ticker), t.dt]);
        abertura.delete(t.ticker);
      }
    }
    for (const [ticker, de] of abertura) {
      if (!janelas.has(ticker)) janelas.set(ticker, []);
      janelas.get(ticker).push([de, '9999-12-31']);
    }
  }
  const estavaNaCarteira = (ticker, dt) => (janelas.get(ticker) || []).some(([de, ate]) => dt >= de && dt <= ate);

  // --- salto sem evento e escala inconsistente
  for (const [ticker, s] of Object.entries(ajustadas)) {
    if (!s?.d?.length) { anota(nome, 'alta', `${ticker}: sem série de preço`); continue; }
    for (let i = 1; i < s.d.length; i++) {
      if (s.d[i] < inicio) continue;
      const v = s.c[i] / s.c[i - 1] - 1;
      if (Math.abs(v) < 0.3) continue;
      if (eventos.has(`${ticker}|${s.d[i]}`)) continue;
      if (CONFERIDOS.has(`${ticker}|${s.d[i]}`)) continue;
      // Papel fora da carteira naquele dia não move número nenhum.
      if (!estavaNaCarteira(ticker, s.d[i])) continue;
      anota(nome, 'alta', `${ticker}: salto de ${(v * 100).toFixed(0)}% em ${s.d[i]} sem evento lançado (R$ ${s.c[i - 1].toFixed(2)} para R$ ${s.c[i].toFixed(2)})`);
    }
  }

  // --- volatilidade e retorno por papel
  for (const p of posicoes) {
    const s = ajustadas[p.ticker];
    if (!s?.d?.length) continue;
    const dentro = s.d.map((d, i) => [d, s.c[i]]).filter(([d]) => d >= inicio).map(([, v]) => v);
    if (dentro.length < 30) continue;
    const r = [];
    for (let i = 1; i < dentro.length; i++) r.push(dentro[i] / dentro[i - 1] - 1);
    const vol = desvio(r) * Math.sqrt(252);
    if (vol > 1.2) anota(nome, 'alta', `${p.ticker}: volatilidade de ${(vol * 100).toFixed(0)}% ao ano, alta demais para ser real`);
    const ret = dentro[dentro.length - 1] / dentro[0] - 1;
    if (Math.abs(ret) > 8) anota(nome, 'media', `${p.ticker}: retorno de ${(ret * 100).toFixed(0)}% na janela, conferir`);
  }

  // --- posição sem preço na data de hoje
  const ultimoDia = Object.values(ajustadas).map((s) => s.d?.[s.d.length - 1]).filter(Boolean).sort().pop();
  for (const p of posicoes) {
    const s = ajustadas[p.ticker];
    const fim = s?.d?.[s.d.length - 1];
    if (!fim) continue;
    const atraso = Math.round((new Date(ultimoDia) - new Date(fim)) / 86400000);
    if (atraso > 5) anota(nome, 'media', `${p.ticker}: série parada em ${fim}, ${atraso} dias atrás do resto`);
  }

  // --- identidades do motor
  /*
   * Marcação usa a série CRUA, não a ajustada.
   *
   * A quantidade registrada está na unidade de antes do evento até o dia em que
   * a transação de desdobramento a multiplica. Casar essa quantidade com preço
   * ajustado para trás derruba o patrimônio do período em que o papel esteve na
   * carteira: no ajuste, o preço anterior ao evento é dividido pelo fator. Preço
   * bruto com quantidade bruta é o par correto, e é o que o motor faz.
   */
  const cot = {};
  for (const p of posicoes) { const s = series[p.ticker]; if (s?.c?.length) cot[p.ticker] = { preco: s.c[s.c.length - 1] }; }
  const cons = consolidar(tx, cot);
  const soma = cons.patrimonio - cons.fluxoCaixa - cons.rendimento;
  if (Math.abs(soma) > 0.5) anota(nome, 'alta', `identidade quebrada: patrimônio - fluxo - rendimento = ${soma.toFixed(2)}`);

  const { pontos } = serieDiaria(tx, series);
  const ind = pontos.length > 2 ? indicadores(pontos, { d: [], c: [] }, { d: [], c: [] }) : null;
  for (const p of pontos) {
    if (Math.abs(p.retorno) > 0.25) anota(nome, 'alta', `retorno diário da carteira de ${(p.retorno * 100).toFixed(1)}% em ${p.dt}`);
  }

  const porAtivo = retornoPorAtivo(tx, series, {});
  const extremos = porAtivo.filter((x) => Math.abs(x.retorno) > 5);
  for (const x of extremos) anota(nome, 'media', `${x.ticker}: retorno por ativo de ${(x.retorno * 100).toFixed(0)}% em ${x.dias} pregões`);

  console.log(`  ${nome.padEnd(11)} ${posicoes.length} posições · acumulado ${(pontos[pontos.length - 1].acumulado * 100).toFixed(2)}% · vol ${ind ? (ind.volatilidade * 100).toFixed(1) + '%' : '–'} · último dia ${pontos[pontos.length - 1].dt}`);
}

console.log('');
const graves = achados.filter((a) => a.gravidade === 'alta');
const medios = achados.filter((a) => a.gravidade === 'media');
if (!achados.length) console.log('  Nenhum problema encontrado.');
for (const a of graves) console.log(`  GRAVE  ${a.carteira}: ${a.texto}`);
for (const a of medios) console.log(`  olhar  ${a.carteira}: ${a.texto}`);
console.log('');
console.log(`  ${graves.length} graves, ${medios.length} para olhar.`);
if (!pastaBrapi) console.log('  (sem a pasta da brapi: o rabo recente da série não foi conferido)');
console.log('');
process.exit(graves.length ? 1 : 0);
