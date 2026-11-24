// Bancos lá fora: a recomendação e o preço-alvo de cada banco para a ação lá fora de cada BDR, para a seção "Bancos lá
// fora" da página do BDR no site (research/bancos-fora.js). Pedido do dono em 24/11/2026: "Oq eu queria era pros papéis
// lá fora, aparecer sla, goldman tem alvo tal, ubs tem alvo tal, under ou overweight? neutro?".
//
//   node scripts/bancos-fora.mjs              (npm run bancos:fora; tarefa da noite, depois das velas lá fora)
//   BANCOS_FORA_SAIDA=<pasta> node scripts/bancos-fora.mjs     ensaio: grava lá, com o relatório, e não toca no site
//   BANCOS_FORA_SO=MU,NVDA node scripts/bancos-fora.mjs        só essas ações (ensaio)
//
// Lista: os BDRs de cache/bdrs-sec.json com o ticker lá fora (`tickerEua`, o `us` da página), como as velas lá fora.
// Um arquivo por ação em historico/bancos-fora/<TICKER>.json (pasta pública do deploy), baixado pela página do BDR só
// quando alguém a abre: não pesa no research/dados.js de quem nunca abre um BDR.
//
// Fonte: Yahoo Finance, o histórico de recomendações (quoteSummary, upgradeDowngradeHistory, com crumb) e o gráfico
// diário de 400 dias com os desdobramentos (events=split), os dois pela pilha de rede do macOS (scripts/yahoo-apple.swift):
// o Yahoo recusa o crumb ao Node e ao curl com 429. As regras estão em scripts/_bancos-fora.mjs.
//
// Ação que falhou (resposta, gráfico, lista vazia) fica com o arquivo anterior. Menos da metade das ações respondendo,
// nada é tocado e o script sai com erro. Relatório em cache/bancos-fora-relatorio.json: as palavras de nota que não estão
// na tabela, os alvos fora de escala e os desdobramentos da janela, para conferir.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bancosDaAcao, desdobramentosDoGrafico, fechamentosDoGrafico, precoDoGrafico, JANELA_DIAS, MUDANCAS_DIAS } from './_bancos-fora.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const ENSAIO = process.env.BANCOS_FORA_SAIDA ? path.resolve(process.env.BANCOS_FORA_SAIDA) : null;
const SAIDA = ENSAIO || path.join(RAIZ, 'historico', 'bancos-fora');
const RELATORIO = ENSAIO ? path.join(ENSAIO, 'relatorio.json') : path.join(CACHE, 'bancos-fora-relatorio.json');
const SO = (process.env.BANCOS_FORA_SO || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const FONTE_SWIFT = path.join(RAIZ, 'scripts', 'yahoo-apple.swift');
const BINARIO = path.join(CACHE, 'bin', 'yahoo-apple');
const DIAS_DO_GRAFICO = 400;

const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function gravarJson(destino, dados) {
  const tmp = `${destino}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(dados));
  fs.renameSync(tmp, destino);
}

/** O buscador do Yahoo compilado (cache/bin, fora do git e do deploy); refeito quando o .swift é mais novo. */
function binario() {
  const fonte = fs.statSync(FONTE_SWIFT).mtimeMs;
  if (fs.existsSync(BINARIO) && fs.statSync(BINARIO).mtimeMs >= fonte) return BINARIO;
  fs.mkdirSync(path.dirname(BINARIO), { recursive: true });
  const swiftc = ['/usr/bin/swiftc', 'swiftc'].find((c) => !c.startsWith('/') || fs.existsSync(c));
  execFileSync(swiftc, ['-O', FONTE_SWIFT, '-o', BINARIO], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 300e3 });
  return BINARIO;
}

/** Ticker lá fora -> os BDRs que o usam (o mesmo filtro das velas lá fora). */
function lista() {
  const sec = lerJson(path.join(CACHE, 'bdrs-sec.json'));
  const acoes = new Map();
  for (const b of Object.values(sec?.bdrs || {})) {
    const us = String(b.tickerEua || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(us)) continue;
    if (SO.length && !SO.includes(us)) continue;
    if (!acoes.has(us)) acoes.set(us, []);
    acoes.get(us).push(b.t);
  }
  if (!SO.length && acoes.size < 50) throw new Error(`só ${acoes.size} ações lá fora em cache/bdrs-sec.json: lista com cara de quebrada, nada é tocado`);
  return acoes;
}

async function principal() {
  const t0 = Date.now();
  const hoje = new Date().toISOString().slice(0, 10);
  const acoes = lista();
  const bin = binario();
  const bruto = fs.mkdtempSync(path.join(os.tmpdir(), 'bancos-fora-'));
  try {
    const p2 = Math.floor(Date.now() / 1000); const p1 = p2 - DIAS_DO_GRAFICO * 86400;
    const pedidos = [];
    for (const us of acoes.keys()) {
      const u = encodeURIComponent(us);
      pedidos.push(`${us}.resumo.json\thttps://query2.finance.yahoo.com/v10/finance/quoteSummary/${u}?modules=upgradeDowngradeHistory&crumb={crumb}`);
      pedidos.push(`${us}.grafico.json\thttps://query1.finance.yahoo.com/v8/finance/chart/${u}?interval=1d&period1=${p1}&period2=${p2}&events=split&includePrePost=false`);
    }
    const r = spawnSync(bin, [bruto], { input: `${pedidos.join('\n')}\n`, encoding: 'utf8', timeout: 20 * 60e3, maxBuffer: 16 * 1024 * 1024 });
    if (r.error) throw new Error(`buscador do Yahoo: ${r.error.message}`);
    if (r.status === 2) throw new Error('o Yahoo não abriu a sessão (cookie e crumb): nada é tocado');
    if (r.status !== 0) throw new Error(`buscador do Yahoo saiu com ${r.status}: ${String(r.stderr || '').trim().slice(0, 300)}`);
    const status = new Map(String(r.stdout || '').trim().split('\n').filter(Boolean).map((l) => { const [n, st] = l.split('\t'); return [n, Number(st)]; }));

    const rel = {
      geradoEm: new Date().toISOString(), fonte: 'Yahoo Finance (quoteSummary upgradeDowngradeHistory e v8/finance/chart, pelo URLSession do macOS)',
      janelaDias: JANELA_DIAS, mudancasDias: MUDANCAS_DIAS, total: acoes.size, gravados: 0, semBancos: [], falhas: [], mantidos: [],
      notas: {}, semClasse: {}, foraDeEscala: [], desdobramentos: [], moedaNaoDolar: [],
    };
    const prontos = [];
    for (const [us, bdrs] of acoes) {
      const stR = status.get(`${us}.resumo.json`); const stG = status.get(`${us}.grafico.json`);
      const resumo = stR === 200 ? lerJson(path.join(bruto, `${us}.resumo.json`)) : null;
      const grafico = stG === 200 ? lerJson(path.join(bruto, `${us}.grafico.json`)) : null;
      const historico = resumo?.quoteSummary?.result?.[0]?.upgradeDowngradeHistory?.history;
      if (!Array.isArray(historico)) { rel.falhas.push({ us, motivo: `resumo ${stR ?? 'sem resposta'}` }); continue; }
      if (!grafico?.chart?.result?.[0]) { rel.falhas.push({ us, motivo: `gráfico ${stG ?? 'sem resposta'}` }); continue; }
      const desdobramentos = desdobramentosDoGrafico(grafico);
      const fechamentos = fechamentosDoGrafico(grafico);
      const preco = precoDoGrafico(grafico);
      const b = bancosDaAcao({ historico, desdobramentos, fechamentos, hoje });
      for (const [n, k] of Object.entries(b.notas)) rel.notas[n] = k;
      for (const [n, q] of Object.entries(b.semClasse)) rel.semClasse[n] = (rel.semClasse[n] || 0) + q;
      for (const x of b.foraDeEscala) rel.foraDeEscala.push({ us, ...x });
      if (desdobramentos.length) rel.desdobramentos.push({ us, desdobramentos });
      if (!b.bancos.length) { rel.semBancos.push(us); continue; }
      const dolar = preco && (!preco.moeda || preco.moeda === 'USD');
      if (preco && !dolar) rel.moedaNaoDolar.push({ us, moeda: preco.moeda });
      prontos.push([us, {
        t: us, bdrs, fonte: 'Yahoo Finance', em: hoje, janelaDias: JANELA_DIAS, mudancasDias: MUDANCAS_DIAS,
        // O preço de agora de lá, da mesma rodada: é contra ele que o site mede o potencial de cada alvo.
        preco: dolar ? preco.preco : null, precoEm: dolar ? preco.em : null,
        resumo: b.resumo, bancos: b.bancos, mudancas: b.mudancas,
      }]);
    }
    const responderam = acoes.size - rel.falhas.length;
    if (acoes.size >= 10 && responderam < acoes.size / 2) {
      throw new Error(`só ${responderam} de ${acoes.size} ações responderam: nada é tocado (${rel.falhas.slice(0, 5).map((f) => `${f.us} ${f.motivo}`).join('; ')})`);
    }
    fs.mkdirSync(SAIDA, { recursive: true });
    for (const [us, dados] of prontos) { gravarJson(path.join(SAIDA, `${us}.json`), dados); rel.gravados += 1; }
    // Quem falhou ou veio sem banco fica com o arquivo da rodada anterior, se houver.
    for (const us of [...rel.falhas.map((f) => f.us), ...rel.semBancos]) if (fs.existsSync(path.join(SAIDA, `${us}.json`))) rel.mantidos.push(us);
    rel.segundos = Math.round((Date.now() - t0) / 1000);
    fs.mkdirSync(path.dirname(RELATORIO), { recursive: true });
    gravarJson(RELATORIO, rel);
    const semClasse = Object.keys(rel.semClasse);
    console.log(`bancos lá fora: ${rel.gravados} de ${acoes.size} ações gravadas em ${path.relative(RAIZ, SAIDA) || SAIDA} (${rel.segundos} s)`
      + `${rel.falhas.length ? ` · ${rel.falhas.length} falharam (${rel.falhas.slice(0, 6).map((f) => f.us).join(', ')})` : ''}`
      + `${rel.semBancos.length ? ` · ${rel.semBancos.length} sem banco em 12 meses` : ''}`
      + `${rel.foraDeEscala.length ? ` · ${rel.foraDeEscala.length} alvos fora de escala` : ''}`
      + `${semClasse.length ? ` · notas sem classe: ${semClasse.join(', ')}` : ''}`);
  } finally {
    fs.rmSync(bruto, { recursive: true, force: true });
  }
}

principal().catch((e) => { console.error(`bancos lá fora: ${e.message}`); process.exit(1); });
