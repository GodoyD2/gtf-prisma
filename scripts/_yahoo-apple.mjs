// O Yahoo Finance pela pilha de rede do macOS, para os scripts em Node (bancos lá fora, velas lá fora, criptos).
//
// Por que existe: em 24/11/2026 o Yahoo passou a responder 429 "Too Many Requests" ao Node (fetch) e ao curl deste
// Mac, com qualquer User-Agent: primeiro no getcrumb, depois também no gráfico (v8/finance/chart), que as velas lá fora
// e as criptos usam. Pelo URLSession do macOS, com o mesmo cabeçalho, 200: a diferença é a pilha TLS/HTTP. O buscador
// é o scripts/yahoo-apple.swift, compilado em cache/bin/yahoo-apple (fora do git e do deploy) e recompilado quando o
// .swift muda; testado rodando pelo launchd, com a compilação.
//
// pedirPeloMacOS: um lote de pedidos numa chamada só (o crumb, quando a url tem {crumb}, é aberto uma vez).
// jsonDoYahoo: um pedido, com novas tentativas; sem o buscador (não compilou, outra máquina), cai no fetch do Node.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONTE = path.join(RAIZ, 'scripts', 'yahoo-apple.swift');
const BINARIO = path.join(RAIZ, 'cache', 'bin', 'yahoo-apple');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/** O buscador compilado; refeito quando o .swift é mais novo. Lança se não compilar. */
export function binarioYahoo() {
  const fonte = fs.statSync(FONTE).mtimeMs;
  if (fs.existsSync(BINARIO) && fs.statSync(BINARIO).mtimeMs >= fonte) return BINARIO;
  fs.mkdirSync(path.dirname(BINARIO), { recursive: true });
  const swiftc = fs.existsSync('/usr/bin/swiftc') ? '/usr/bin/swiftc' : 'swiftc';
  execFileSync(swiftc, ['-O', FONTE, '-o', BINARIO], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 300e3 });
  return BINARIO;
}

/**
 * Os pedidos [{ nome, url }] pelo buscador, em ordem, numa chamada só. Devolve Map(nome -> { status, corpo }), com o
 * corpo em texto só na resposta 200 (status 0 é falha de rede). `nome` vira nome de arquivo: sem "/" e sem ponto no
 * começo. Lança se o buscador não rodar ou se a url pedir {crumb} e a sessão não abrir.
 */
export function pedirPeloMacOS(pedidos, { pausaMs = 300, timeoutMs = 20 * 60e3 } = {}) {
  const bin = binarioYahoo();
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'yahoo-apple-'));
  try {
    const linhas = pedidos.map((p) => `${p.nome}\t${p.url}`).join('\n');
    const r = spawnSync(bin, [pasta], { input: `${linhas}\n`, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, YAHOO_PAUSA_MS: String(pausaMs) } });
    if (r.error) throw new Error(`buscador do Yahoo: ${r.error.message}`);
    if (r.status === 2) throw new Error('o Yahoo não abriu a sessão (cookie e crumb)');
    if (r.status !== 0) throw new Error(`buscador do Yahoo saiu com ${r.status}: ${String(r.stderr || '').trim().slice(0, 300)}`);
    const status = new Map(String(r.stdout || '').trim().split('\n').filter(Boolean).map((l) => { const [n, st] = l.split('\t'); return [n, Number(st)]; }));
    const saida = new Map();
    for (const { nome } of pedidos) {
      const st = status.get(nome) ?? 0;
      const arq = path.join(pasta, nome);
      saida.set(nome, { status: st, corpo: st === 200 && fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : null });
    }
    return saida;
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}

let semBuscador = null; // o motivo, quando o buscador não compila nem roda nesta máquina: o resto da rodada vai pelo Node

/**
 * Um JSON do Yahoo. Pelo macOS; sem o buscador, pelo fetch do Node. 404 lança com `definitivo` (o Yahoo não conhece o
 * código); outro erro, tenta de novo até `tentativas`, esperando `espera` vezes a tentativa. `urls` alterna entre
 * várias (query1 e query2: o limite é por host).
 */
export async function jsonDoYahoo(urls, { tentativas = 3, espera = 3000 } = {}) {
  const lista = Array.isArray(urls) ? urls : [urls];
  let ultimo = 'sem resposta';
  for (let k = 0; k < tentativas; k++) {
    const url = lista[k % lista.length];
    try {
      let status; let corpo;
      if (!semBuscador) {
        try {
          ({ status, corpo } = pedirPeloMacOS([{ nome: 'resposta.json', url }], { timeoutMs: 120e3 }).get('resposta.json'));
        } catch (e) { semBuscador = e.message; }
      }
      if (semBuscador) {
        const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(45000) });
        status = r.status; corpo = r.ok ? await r.text() : null;
      }
      if (status === 404) throw Object.assign(new Error('HTTP 404 (o Yahoo não conhece o código)'), { definitivo: true });
      if (status === 200 && corpo) return JSON.parse(corpo);
      ultimo = status ? `HTTP ${status}` : 'sem resposta';
    } catch (e) {
      if (e.definitivo) throw e;
      ultimo = e.message;
    }
    if (k < tentativas - 1) await pausa(espera * (k + 1)); // 429 pede espera, não desistência
  }
  throw new Error(ultimo);
}

/** Por onde a rodada foi ao Yahoo (para o relatório): o buscador do macOS ou, sem ele, o Node, com o motivo. */
export const caminhoDoYahoo = () => (semBuscador ? `Node (sem o buscador do macOS: ${semBuscador})` : 'buscador do macOS (URLSession)');
