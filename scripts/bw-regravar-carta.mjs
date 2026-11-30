#!/usr/bin/env node
// Regrava uma Carta Macro PUBLICADA com a edição que de fato circulou (o markdown do PDF impresso).
//
// Em novembro/2026 o registro do Prisma ficou com o rascunho: outros scores, a régua 2026 e o texto do rascunho.
// A carta que foi aos clientes saiu com outros scores e a Revisão 1 da SAA (2026-11-04). A carta seguinte parte
// do registro da anterior (score de partida de cada classe, pesos impressos para a variação, projeções, data dos
// dados e o texto que a verificação usa), então o registro tem de ser o impresso.
//
//   node scripts/bw-regravar-carta.mjs --mes=2026-11 --texto=dados/bw-privado/novembro-real.md              confere, NÃO grava
//   node scripts/bw-regravar-carta.mjs --mes=2026-11 --texto=dados/bw-privado/novembro-real.md --confirmar  grava
//
// Só grava se TODOS os números da impressa baterem com o motor (conferirImpressa, scripts/_bw-carta-impressa.mjs):
// pesos e variações de cada classe em cada perfil, agregados, totais, composição, scores de partida contra a
// edição anterior e projeções. Antes de gravar, guarda a carta e os grupos redigidos em dados/bw-privado/backups/
// (fora do git). A gravação é condicionada ao carimbo lido: se alguém mexeu no meio, nada é gravado.
// Sem --confirmar o script só mostra o que mudaria e termina SEM ERRO: não confunda com gravado.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { lerRegistro, lerRegistros, gravarRegistro } from '../api/_bw-registros.js';
import { classesDa } from '../api/_bw-motor.js';
import { politicaDoMes, PERFIS } from '../api/_saa.js';
import { alocacaoDosScores } from '../api/_bw-carta.js';
import { contextPackDaCarta, conferirContextPack } from '../api/_bw-contexto.js';
import { INDICADORES_PROJECAO } from '../api/_bw-prompts.js';
import { lerCartaImpressa, conferirImpressa } from './_bw-carta-impressa.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const sair = (msg, codigo = 1) => { console.error(msg); process.exit(codigo); };
const fin = (x) => Number.isFinite(x);
const br = (x) => (fin(x) ? x.toFixed(2).replace('.', ',') : 'n.d.');

const mes = String(args.mes || '');
if (!/^\d{4}-\d{2}$/.test(mes)) sair('Informe --mes=AAAA-MM.');
if (!args.texto || args.texto === true) sair('Informe --texto=<markdown da carta impressa>.');
const arquivo = path.resolve(String(args.texto));
if (!fs.existsSync(arquivo)) sair(`Arquivo não encontrado: ${arquivo}`);
const confirmar = args.confirmar === true;
const motivo = typeof args.motivo === 'string' ? args.motivo : 'O registro era o rascunho; regravado com a edição que circulou (scores impressos e a versão SAA da edição).';

carregarEnv();
const md = fs.readFileSync(arquivo, 'utf8');
const politica = politicaDoMes(mes);
const lista = classesDa(politica);
const impressa = lerCartaImpressa(md, { classes: lista });
if (impressa.mes && impressa.mes !== mes) sair(`A carta impressa é de ${impressa.mes}, não de ${mes}.`);

const id = `bw:carta:${mes}`;
const reg = await lerRegistro(id);
if (!reg) sair(`Não existe registro ${id}.`);
const antigo = reg.payload;
if (antigo.status !== 'publicada') sair(`${id} não está publicada (status ${antigo.status}). Este script só regrava edição publicada.`);

// Edição anterior: a mesma conta do criar() (api/_bw-carta.js) para a base da variação e o score de partida.
const deMes = typeof args.de === 'string' ? args.de : antigo.anterior?.mes;
if (!/^\d{4}-\d{2}$/.test(deMes || '')) sair('Não sei qual é a edição anterior: informe --de=AAAA-MM.');
const ant = (await lerRegistro(`bw:carta:${deMes}`))?.payload;
if (!ant || ant.status !== 'publicada') sair(`A edição anterior (${deMes}) não está publicada no Prisma.`);
const pesosAntes = (ant.importada && ant.alocacao?.lidaDoPdf) || ant.alocacao?.pesos || null;
const scoresAnteriores = Object.fromEntries((ant.grade?.classes || []).filter((c) => fin(c.score)).map((c) => [c.classe, c.score]));

const porClasse = Object.fromEntries(impressa.scores.map((s) => [s.classe, s]));
const classes = lista.map((c) => ({
  classe: c, score: porClasse[c]?.score ?? null, anterior: porClasse[c]?.anterior ?? null,
  justificativa: impressa.leituras[c] || '', citacoes: [],
  ...(c in scoresAnteriores ? {} : { nova: true }),
}));
const aloc = alocacaoDosScores(classes, politica, pesosAntes);
const erros = conferirImpressa(impressa, aloc, { scoresAnteriores, indicadores: INDICADORES_PROJECAO });
if (aloc && aloc.anteriores !== pesosAntes) erros.push(`a base da variação não é a impressa de ${deMes}: os pesos gravados dela estão incompletos`);

console.log(`Carta impressa: ${impressa.edicao} (edição ${impressa.numero ?? 'n.d.'}), comitê ${impressa.comite}, dados até ${impressa.dataDados}`);
console.log(`Versão SAA: ${aloc?.politica || politica} (${lista.length} classes); registro hoje: ${antigo.alocacao?.politica || '2026 (sem registro)'}`);
console.log(`Tese: ${impressa.teseTitulo}`);
console.log('\nScores (registro hoje -> impresso, partida):');
const gravados = Object.fromEntries((antigo.grade?.classes || []).map((c) => [c.classe, c.score]));
for (const c of classes) console.log(`  ${c.classe.padEnd(18)} ${String(gravados[c.classe] ?? '-').padStart(3)} -> ${String(c.score).padStart(3)}   (partida ${c.anterior ?? 'nova'})`);
if (aloc) {
  console.log('\nPesos do motor (o que a carta imprimiu, conferido ao centésimo):');
  console.log(`  ${'Classe'.padEnd(18)} ${PERFIS.map((p) => p.padStart(12)).join('')}`);
  for (const c of lista) console.log(`  ${c.padEnd(18)} ${PERFIS.map((p) => `${br(aloc.pesos[p][c])}`.padStart(12)).join('')}`);
}
console.log(`\nProjeções: ${impressa.projecoes.map((p) => `${p.indicador} ${p.ano} ${String(p.valor).replace('.', ',')}`).join('; ')}`);
console.log(`Texto: ${md.length.toLocaleString('pt-BR')} caracteres (registro hoje: ${(antigo.texto || '').length.toLocaleString('pt-BR')}).`);

if (erros.length) {
  console.error(`\n${erros.length} divergência(s) entre a carta impressa e o motor. NADA foi gravado:`);
  for (const e of erros) console.error(`  - ${e}`);
  process.exit(1);
}

const { decisoesPeloModelo, ...resto } = antigo;
const agora = new Date().toISOString();
// PRISMA_BW_BACKUPS troca a pasta (os testes gravam numa pasta temporária, nunca na do projeto).
const pastaBackup = process.env.PRISMA_BW_BACKUPS ? path.resolve(process.env.PRISMA_BW_BACKUPS) : path.join(RAIZ, 'dados', 'bw-privado', 'backups');
const arquivoBackup = path.join(pastaBackup, `bw-carta-${mes}-${agora.replace(/[:.]/g, '-')}.json`);
const nova = {
  ...resto,
  status: 'publicada', importada: true,
  edicao: impressa.edicao, numero: impressa.numero, texto: md,
  tese: impressa.tese, teseTitulo: impressa.teseTitulo, teseConfirmada: true,
  comite: impressa.comite, dataDados: impressa.dataDados,
  grade: { classes, confirmada: true },
  alocacao: { ...aloc, confirmada: true, lidaDoPdf: impressa.pesos, divergencias: [] },
  projecoes: impressa.projecoes,
  diretrizes: impressa.diretrizes,
  importadaDe: path.basename(arquivo),
  republicacao: { em: agora, de: antigo.alocacao?.politica || '2026', para: aloc.politica, motivo, backup: path.relative(RAIZ, arquivoBackup) },
};
nova.contextPack = contextPackDaCarta(nova, {});
const falhasPack = conferirContextPack(nova.contextPack);
if (falhasPack.length) {
  console.error(`\nO Context Pack da carta regravada não passa na conferência. NADA foi gravado:`);
  for (const f of falhasPack) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`\nTudo confere: ${PERFIS.length * lista.length} pesos, ${PERFIS.length * lista.length} variações, agregados, totais, composição, scores de partida e projeções. Context Pack sem falhas.`);

if (!confirmar) {
  console.log('\nNADA FOI GRAVADO (ensaio). Para gravar, rode de novo com --confirmar.');
  process.exit(0);
}

const grupos = await lerRegistros(`${id}:`);
fs.mkdirSync(pastaBackup, { recursive: true, mode: 0o700 });
fs.writeFileSync(arquivoBackup, JSON.stringify({ id, guardadoEm: agora, carta: reg, grupos }, null, 1), { mode: 0o600 });
const g = await gravarRegistro(id, nova, reg.atualizado_em);
const lido = (await lerRegistro(id))?.payload;
const confere = lido && lido.importada === true && lido.alocacao?.politica === aloc.politica && lido.texto === md
  && classes.every((c) => lido.grade?.classes?.find((x) => x.classe === c.classe)?.score === c.score)
  && PERFIS.every((p) => lista.every((c) => lido.alocacao?.pesos?.[p]?.[c] === aloc.pesos[p][c]));
if (!confere) sair(`Gravado em ${g.atualizado_em}, mas a releitura não confere. O backup está em ${path.relative(RAIZ, arquivoBackup)}.`);
console.log(`\nGravado: ${id} em ${g.atualizado_em}. Releitura confere. Backup: ${path.relative(RAIZ, arquivoBackup)}`);
