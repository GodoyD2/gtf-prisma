// Arquiva os arquivos diários da ANBIMA antes que saiam do ar.
//
//   node scripts/bw-anbima-arquivo.mjs          -> tenta os últimos 12 dias corridos
//
// A ANBIMA só serve a curva zero (ETTJ) e os arquivos de mercado secundário dos
// ÚLTIMOS SEIS DIAS ÚTEIS (medido em 04/11/2026: 26/10 em diante; 23/10 e 29/09 já
// vinham vazios ou 404). Sem guardar todo dia, o histórico se perde para sempre, e
// a comparação "curva de hoje contra a do fim do mês anterior" da Carta Macro fica
// impossível. O arquivo é bruto, como veio, em dados/bw-anbima/ (fora do deploy):
//
//   ettj-AAAA-MM-DD.csv    curva zero: pré, IPCA e inflação implícita por vértice
//   ms-AAAA-MM-DD.txt      títulos públicos: taxas indicativas e PU
//   db-AAAA-MM-DD.txt      debêntures: taxa indicativa, duration, % PU par
//
// Arquivo que já existe não é baixado de novo: o que foi guardado é a foto do dia.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = path.join(RAIZ, 'dados', 'bw-anbima');
fs.mkdirSync(PASTA, { recursive: true });

const iso = (d) => d.toISOString().slice(0, 10);
const curto = (isoData) => isoData.slice(2).replace(/-/g, '');
const br = (isoData) => isoData.split('-').reverse().join('/');

async function baixar(url, opcoes = {}) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(60000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.length > 200 ? buf : null;
    } catch { await new Promise((res) => setTimeout(res, 1500 * (t + 1))); }
  }
  return null;
}

const novos = [];
for (let k = 0; k <= 12; k++) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() - k);
  if ([0, 6].includes(d.getUTCDay())) continue;
  const dia = iso(d);
  const alvos = [
    [`ettj-${dia}.csv`, () => baixar('https://www.anbima.com.br/informacoes/est-termo/CZ-down.asp', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `Idioma=PT&Dt_Ref=${br(dia)}&saida=csv`,
    })],
    [`ms-${dia}.txt`, () => baixar(`https://www.anbima.com.br/informacoes/merc-sec/arqs/ms${curto(dia)}.txt`)],
    [`db-${dia}.txt`, () => baixar(`https://www.anbima.com.br/informacoes/merc-sec-debentures/arqs/db${curto(dia)}.txt`)],
  ];
  for (const [nome, pegar] of alvos) {
    const destino = path.join(PASTA, nome);
    if (fs.existsSync(destino)) continue;
    const conteudo = await pegar();
    if (!conteudo) continue;
    // Curva com data de cabeçalho diferente da pedida é a ANBIMA devolvendo outro dia: não guarda com nome errado.
    if (nome.startsWith('ettj-') && !conteudo.toString('latin1').startsWith(br(dia))) continue;
    fs.writeFileSync(destino, conteudo);
    novos.push(nome);
  }
}
console.log(`  ${novos.length} arquivo(s) novo(s) em dados/bw-anbima${novos.length ? `: ${novos.join(', ')}` : ''}`);
console.log(`  acervo: ${fs.readdirSync(PASTA).length} arquivos`);
