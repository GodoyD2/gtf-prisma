// Série do CDI diário no Banco Central (SGS 12).
//
// Serve de duas formas no simulador: como benchmark ("bateu o CDI?") e como
// taxa livre de risco no índice de Sharpe.
//
//   node scripts/cdi.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAIDA = path.join(RAIZ, "cache", "simulador-cdi.json");

const inicio = process.argv[2] ?? "01/01/2020";
const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${inicio}`;

const resposta = await fetch(url, { signal: AbortSignal.timeout(60_000) });
if (!resposta.ok) throw new Error(`Banco Central devolveu HTTP ${resposta.status}`);

const bruto = await resposta.json();
const porData = {};
for (const linha of bruto) {
  const [dia, mes, ano] = linha.data.split("/");
  // O SGS devolve o CDI do dia já em percentual (0,051660 = 0,05166% no dia).
  porData[`${ano}-${mes}-${dia}`] = Number(linha.valor) / 100;
}

const datas = Object.keys(porData).sort();
fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
fs.writeFileSync(
  SAIDA,
  JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: "Banco Central · SGS 12",
    d: datas,
    // Taxa diária em decimal: 0,0005166 = 0,05166% no dia.
    t: datas.map((data) => porData[data]),
  }),
);

const acumulado = datas.reduce((a, d) => a * (1 + porData[d]), 1) - 1;
console.log(`\n  CDI · ${datas.length} dias · ${datas[0]} a ${datas.at(-1)}`);
console.log(`  acumulado no período: ${(acumulado * 100).toFixed(1)}%`);
console.log(`  gravado em cache/simulador-cdi.json\n`);
