// A última vela de cada papel daqui, para o painel "Quem mais se mexe" do modo Trader fora do pregão.
//
// A volatilidade, o IFR, as médias e as 52 semanas saem das séries que o pacote do site já traz; só a abertura, a máxima
// e a mínima do último pregão não estão nele, e buscá-las em historico/velas custaria 16 MB (200 KB por papel). Aqui
// vão numa lista só: historico/trader/varredura.json, { t: [data, abertura, máxima, mínima, fechamento, anterior] }.
// Entra quem tem vela no último pregão do calendário: papel parado não vira amplitude de outro dia.
//
// Ensaio: TRADER_SAIDA=<arquivo> node scripts/trader-varredura.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = process.env.PRISMA_RAIZ_DADOS || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fin = Number.isFinite;

/** A última vela do arquivo de historico/velas, no calendário de historico/precos/datas.json. */
export function ultimaVela(arq, datas) {
  if (!Array.isArray(arq?.c) || !fin(arq.i)) return null;
  let k = arq.c.length - 1;
  while (k >= 0 && !fin(arq.c[k])) k--;
  let a = k - 1;
  while (a >= 0 && !fin(arq.c[a])) a--;
  const x = [datas[arq.i + k], arq.o?.[k], arq.h?.[k], arq.l?.[k], arq.c[k], arq.c[a]];
  return a >= 0 && x[0] && x.slice(1).every((y) => fin(y) && y > 0) ? x : null;
}

function principal() {
  const pasta = path.join(RAIZ, 'historico');
  const saida = process.env.TRADER_SAIDA || path.join(pasta, 'trader', 'varredura.json');
  const datas = JSON.parse(fs.readFileSync(path.join(pasta, 'precos', 'datas.json'), 'utf8')).datas;
  const ate = datas.at(-1);
  const papeis = {};
  for (const f of fs.readdirSync(path.join(pasta, 'velas')).sort()) {
    if (!f.endsWith('.json')) continue;
    const x = ultimaVela(JSON.parse(fs.readFileSync(path.join(pasta, 'velas', f), 'utf8')), datas);
    if (x && x[0] === ate) papeis[f.slice(0, -5)] = x;
  }
  const n = Object.keys(papeis).length;
  if (n < 100) throw new Error(`só ${n} papéis com vela em ${ate}: nada gravado (fica o arquivo anterior)`);
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(`${saida}.parcial`, JSON.stringify({ d: ate, papeis }));
  fs.renameSync(`${saida}.parcial`, saida);
  console.log(`trader: última vela de ${n} papéis, ${ate}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
