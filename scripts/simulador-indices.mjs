// Carteira teórica do dia dos índices da B3 que servem de benchmark às carteiras da casa.
//
//   npm run indices:simulador
//
// Por que existe: o simulador monta as carteiras recomendadas, e montar é comparar com o índice.
// A pergunta da mesa não é "quanto rendeu o Ibovespa", é "onde estou acima e abaixo dele", por
// setor e por empresa. Para isso é preciso a COMPOSIÇÃO do índice, papel a papel, com o peso.
//
// Fonte: `indexProxy/indexCall/GetPortfolioDay` da B3, a mesma que o P/L do Ibovespa da área BW usa
// (`scripts/bw-macro.mjs`). Sem token, e é a carteira teórica oficial do dia, com `part` em
// percentual escrito com vírgula ("2,664").
//
// Cuidados:
//   - A carteira é a de HOJE. A B3 não serve carteira de data passada por este caminho, então o
//     arquivo guarda a data que a própria B3 carimba no cabeçalho, e a tela mostra essa data.
//   - Índice que falha mantém a carteira anterior dele (com a data antiga, que a tela carimba).
//     "Falhou" e "o índice ficou vazio" não podem virar a mesma coisa: um arquivo sem o Ibovespa
//     tiraria a comparação da tela sem erro nenhum.
//   - A soma dos pesos precisa fechar perto de 100. Carteira que não fecha é recusada em vez de
//     gravada, porque peso errado vira sobrepeso inventado.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'simulador-indices.json');
const PROXY = 'https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay';

// O mínimo de papéis é uma trava contra resposta pela metade: o menor deles (IDIV) tem ~50.
export const INDICES = {
  IBOV: { nome: 'Ibovespa', minimo: 50 },
  IDIV: { nome: 'Índice Dividendos (IDIV)', minimo: 25 },
  SMLL: { nome: 'Small Caps (SMLL)', minimo: 50 },
  IBXX: { nome: 'IBrX 100', minimo: 80 },
  BDRX: { nome: 'Índice de BDRs (BDRX)', minimo: 50 },
};

const num = (s) => Number(String(s ?? '').replace(/\./g, '').replace(',', '.'));

/** "12/11/26" vira "2026-11-12". */
export function dataDaB3(texto) {
  const m = String(texto || '').match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  if (!m) return null;
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

/** Resposta crua da B3 vira a carteira do índice, ou erro com o motivo. */
export function lerCarteira(resposta, { minimo = 1 } = {}) {
  const papeis = (resposta?.results || [])
    .map((x) => ({
      ticker: String(x.cod || '').trim().toUpperCase(),
      nome: String(x.asset || '').trim(),
      tipo: String(x.type || '').replace(/\s+/g, ' ').trim(),
      peso: num(x.part),
    }))
    .filter((p) => p.ticker && Number.isFinite(p.peso) && p.peso > 0)
    .sort((a, b) => b.peso - a.peso);
  if (papeis.length < minimo) throw new Error(`${papeis.length} papéis, esperava pelo menos ${minimo}`);
  const soma = papeis.reduce((t, p) => t + p.peso, 0);
  if (Math.abs(soma - 100) > 1) throw new Error(`pesos somam ${soma.toFixed(3)}%, não 100%`);
  return { data: dataDaB3(resposta?.header?.date), papeis };
}

async function buscar(codigo, tentativas = 3) {
  const pedido = Buffer.from(JSON.stringify({
    language: 'pt-br', pageNumber: 1, pageSize: 200, index: codigo, segment: '1',
  })).toString('base64');
  let ultimoErro;
  for (let k = 0; k < tentativas; k++) {
    try {
      const r = await fetch(`${PROXY}/${pedido}`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (erro) {
      ultimoErro = erro;
      await new Promise((ok) => setTimeout(ok, 1500 * (k + 1)));
    }
  }
  throw ultimoErro;
}

async function principal() {
  let anterior = { indices: {} };
  try { anterior = JSON.parse(fs.readFileSync(SAIDA, 'utf8')); } catch { /* primeira rodada */ }

  const indices = {};
  const falhas = [];
  for (const [codigo, { nome, minimo }] of Object.entries(INDICES)) {
    try {
      const { data, papeis } = lerCarteira(await buscar(codigo), { minimo });
      indices[codigo] = { nome, data, papeis };
      console.log(`  ${codigo.padEnd(5)} ${data}  ${String(papeis.length).padStart(3)} papéis`);
    } catch (erro) {
      falhas.push(codigo);
      if (anterior.indices?.[codigo]) {
        indices[codigo] = anterior.indices[codigo];
        console.log(`  ${codigo.padEnd(5)} falhou (${erro.message}); mantém a carteira de ${anterior.indices[codigo].data}`);
      } else {
        console.log(`  ${codigo.padEnd(5)} falhou (${erro.message}); sem carteira anterior`);
      }
    }
  }

  if (!Object.keys(indices).length) {
    console.error('\n  Nenhum índice respondeu. Nada gravado.\n');
    process.exit(1);
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · indexProxy/indexCall/GetPortfolioDay (carteira teórica do dia)',
    indices,
  }));
  console.log(`\n  ${path.relative(RAIZ, SAIDA)}${falhas.length ? `  (falharam: ${falhas.join(', ')})` : ''}\n`);
  // Falha parcial termina com erro para a tarefa noturna avisar, mas o arquivo já foi gravado com
  // a carteira anterior do índice que falhou.
  if (falhas.length) process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
