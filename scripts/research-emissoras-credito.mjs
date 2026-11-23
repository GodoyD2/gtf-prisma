// Rascunho do guia de emissoras de crédito privado (debêntures) para a The Link Research, no formato do cartão de
// emissores bancários (scripts/research-emissores.mjs). Pedido do dono em 23/11/2026, como o passo seguinte do guia de
// bancos: o mesmo para as empresas que emitem dívida.
//
//   node scripts/research-emissoras-credito.mjs     -> dados/research/emissoras-credito/<AAAA-MM>/ (guia.json e cartão)
//
// SÓ FATOS, SEM NÍVEL DE RISCO: quantas séries a ANBIMA marca, o prêmio mediano sobre a NTN-B (IPCA+) e sobre o DI
// (DI+), quanto mudou nas mesmas séries desde o início do arquivo e a alavancagem do grupo listado. Os cortes de
// Tier 1/2/3 são do Research (Corleta), como foram os do guia de bancos; aqui nada os inventa.
//
// Só dado que qualquer um consulta (ANBIMA, e a CVM pelo universo do Prisma). NÃO importa nada dos runs dos
// distribuidores, que são de uso interno e não podem chegar a um produto do Research. `status: rascunho`: publicar é do
// Research, e os termos de uso da ANBIMA precisam ser conferidos antes de distribuir.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { montarDia, emissoras } from '../api/_rf-anbima.js';
import { GRUPOS, fundamentosDe } from '../api/_rf-grupos.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANBIMA = path.join(RAIZ, 'dados', 'bw-anbima');
const ler = (n) => { const f = path.join(ANBIMA, n); return fs.existsSync(f) ? fs.readFileSync(f, 'latin1') : ''; };
const datas = fs.readdirSync(ANBIMA).filter((n) => /^db-\d{4}-\d{2}-\d{2}\.txt$/.test(n)).map((n) => n.slice(3, 13)).sort()
  .filter((d) => fs.existsSync(path.join(ANBIMA, `ms-${d}.txt`)));
if (!datas.length) { console.error('  sem arquivo da ANBIMA em dados/bw-anbima'); process.exit(1); }
const dias = datas.map((d) => montarDia({ data: d, db: ler(`db-${d}.txt`), ms: ler(`ms-${d}.txt`), ettj: ler(`ettj-${d}.csv`) }));
const ult = dias[dias.length - 1].data;
const universo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'universo.json'), 'utf8'));
const fund = fundamentosDe(universo, new Set([...GRUPOS.values()].map((g) => g.ticker)));

const lista = emissoras(dias, { grupos: GRUPOS }).map((e) => {
  const f = e.grupo ? fund.get(e.grupo.ticker) : null;
  return {
    emissora: e.emissor, series: e.series,
    grupo: e.grupo ? { ticker: e.grupo.ticker, relacao: e.grupo.relacao } : null,
    premio: Object.fromEntries(Object.entries(e.porIndice).map(([k, v]) => [k, { mediana: v.premio, series: v.series, desdeInicio: v.desdeInicio, duracaoAnos: v.duracaoAnos }])),
    alavancagem: f ? { divLiqEbitda: f.financeira ? null : f.divLiqEbitda, financeira: f.financeira, balanco: f.balanco } : null,
  };
});

const guia = {
  card_id: 'emissoras-credito', status: 'rascunho', dataCorte: ult, periodo: { de: datas[0], ate: ult }, diasNoArquivo: datas.length,
  total: lista.length, series: lista.reduce((s, e) => s + e.series, 0), comGrupoListado: lista.filter((e) => e.grupo).length,
  metodologia: {
    premio: 'IPCA+: taxa indicativa da ANBIMA menos a da NTN-B de referência que a própria ANBIMA indica para o papel, no mesmo dia. DI+: a taxa indicativa, que já é o prêmio sobre o DI. Mediana das séries da emissora.',
    desdeInicio: 'Mediana da mudança do prêmio das MESMAS séries entre o primeiro e o último dia do arquivo, em pontos percentuais.',
    alavancagem: 'Dívida líquida sobre EBITDA de 12 meses do grupo listado, pela CVM (universo do Prisma). Subsidiária ("grupo") leva o balanço do grupo, não o dela. Financeira não tem essa conta.',
    grupo: 'Tabela conferida à mão (api/_rf-grupos.js), sem casamento por semelhança de nome; emissora fora dela fica sem grupo.',
    nivel: 'Este rascunho NÃO classifica: os cortes (o que é Tier 1, 2 ou 3) são decisão do Research.',
  },
  emissoras: lista,
};

const mes = ult.slice(0, 7);
const pasta = path.join(RAIZ, 'dados', 'research', 'emissoras-credito', mes);
fs.mkdirSync(pasta, { recursive: true });
fs.writeFileSync(path.join(pasta, 'guia.json'), `${JSON.stringify(guia, null, 2)}\n`);

const n = (v, c = 2) => (Number.isFinite(v) ? v.toFixed(c).replace('.', ',') : '–');
const bps = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${Math.round(v * 100)} bps` : '–');
const top = lista.slice(0, 60).map((e) => `| ${e.emissora} | ${e.grupo ? `${e.grupo.ticker}${e.grupo.relacao === 'grupo' ? ' (grupo)' : ''}` : '–'} | ${e.series} | ${n(e.premio.IPCA?.mediana)} | ${bps(e.premio.IPCA?.desdeInicio)} | ${n(e.premio.DI?.mediana)} | ${bps(e.premio.DI?.desdeInicio)} | ${e.alavancagem?.financeira ? 'financeira' : n(e.alavancagem?.divLiqEbitda, 1)} |`).join('\n');
const md = `---
card_id: emissoras-credito
versao: 0.1-anbima-${ult}
data_corte: ${ult}
cadencia: mensal (proposta)
autor: The Link Research
responsavel: a definir pela The Link Research
status: rascunho
fonte: ANBIMA (debêntures, taxa indicativa; títulos públicos), de ${datas[0]} a ${ult}; CVM pelo universo do Prisma (balanço do grupo)
---
# Cartão: emissoras-credito (rascunho, só fatos)

> ${guia.total} emissoras e ${guia.series} séries de debêntures marcadas pela ANBIMA em ${ult.split('-').reverse().join('/')}; ${guia.comGrupoListado} ligadas a um grupo listado. Sem nível de risco: os cortes são do Research.

${Object.values(guia.metodologia).map((t) => `- ${t}`).join('\n')}

## As 60 emissoras com mais séries

| Emissora | Grupo na bolsa | Séries | Prêmio IPCA+ (pp) | Desde ${datas[0].split('-').reverse().join('/')} | Prêmio DI+ (pp) | Desde ${datas[0].split('-').reverse().join('/')} | Dív. líq./EBITDA |
| --- | --- | --- | --- | --- | --- | --- | --- |
${top}

A lista inteira está em \`guia.json\`, na mesma pasta.
`;
fs.writeFileSync(path.join(pasta, 'cartao-emissoras-credito.md'), md);
console.log(`  guia de emissoras de crédito (rascunho): ${guia.total} emissoras, ${guia.series} séries, ${guia.comGrupoListado} com grupo · ${path.relative(RAIZ, pasta)}`);
