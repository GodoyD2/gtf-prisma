// Leitura da Carta Macro como saiu impressa e conferência contra o motor (scripts/_bw-carta-impressa.mjs) e o
// script que regrava a edição publicada (scripts/bw-regravar-carta.mjs).
// A carta deste teste é FICTÍCIA, montada a partir do próprio motor: nenhum texto ou número de carta real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lerCartaImpressa, conferirImpressa, numeroImpresso, tabelas } from '../scripts/_bw-carta-impressa.mjs';
import { alocacaoDosScores } from '../api/_bw-carta.js';
import { classesDa } from '../api/_bw-motor.js';
import { INDICADORES_PROJECAO } from '../api/_bw-prompts.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
const POL = '2026-11-04';
const lista = classesDa(POL);
// Scores inventados para o teste (não são os de nenhuma edição).
const sc = (arr) => Object.fromEntries(lista.map((c, i) => [c, arr[i]]));
const antes = sc([85, 75, 45, 55, 0, 65, 40, 50, 30, 0]);
const agora = sc([95, 65, 35, 70, 0, 55, 35, 60, 25, 0]);
// A edição anterior saiu na régua 2026: os pesos impressos dela são a base da variação, como em novembro.
const impressosAntes = alocacaoDosScores(lista.map((c) => ({ classe: c, score: antes[c], anterior: antes[c] })), '2026').pesos;
const classes = lista.map((c) => ({ classe: c, score: agora[c], anterior: antes[c] }));
const aloc = alocacaoDosScores(classes, POL, impressosAntes);
const r2 = (x) => Math.round(x * 100) / 100;

const num = (x, casas = 2) => x.toFixed(casas).replace('.', ',');
const varia = (v, pp = '') => (v == null || Math.abs(v) < 0.005 ? '' : ` (${v > 0 ? '+' : '−'}${num(Math.abs(v))}${pp})`);
const COLUNAS = { RF: (c) => c.startsWith('RF '), RV: (c) => c.startsWith('RV '), 'Alt.': (c) => c === 'Alternativos', Exterior: (c) => c === 'RF Exterior' || c === 'RV Exterior' };

/** A carta fictícia no formato do markdown do PDF. `mexer` altera o texto pronto (para os casos de erro). */
function cartaFicticia(mexer = (s) => s) {
  const L = ['# Carta Macro Brazil Wealth Novembro 2026.', '', 'EDIÇÃO 07 · NOVEMBRO DE 2026 · COMITÊ DE 28/10', ''];
  L.push('## Sumário e tese central', '', '### Título fictício da tese do mês.', '', '**Tese central · novembro/2026.** Texto fictício da tese, só para o teste.', '');
  L.push('Comitê de Investimentos · Confidencial · Comitê de 28/10/2026 · Dados de mercado até 30/10/2026', '');
  L.push('| # | Classe | Referência | Score | Posição | Movimento |', '|---|---|---|---|---|---|');
  lista.forEach((c, i) => {
    const d = agora[c] - antes[c];
    const mov = d === 0 ? '= mantido' : `${d > 0 ? '▲' : '▼'} ${antes[c]} → ${agora[c]} (${d > 0 ? '+' : '−'}${Math.abs(d)})`;
    L.push(`| ${String(i + 1).padStart(2, '0')} | ${c} | índice | ${agora[c]} | posição | ${mov} |`);
  });
  L.push('', '| Perfil | RF | RV | Alt. | Exterior |', '|---|---|---|---|---|');
  for (const p of PERFIS) {
    const soma = (f, t) => r2(lista.filter(f).reduce((a, c) => a + (t[p][c] || 0), 0));
    L.push(`| ${p} | ${Object.entries(COLUNAS).map(([col, f]) => `${num(soma(f, aloc.pesos))}%${col === 'Exterior' ? varia(r2(soma(f, aloc.pesos) - soma(f, impressosAntes)), ' pp') : ''}`).join(' | ')} |`);
  }
  L.push('', '| Classe | Conservador | Moderado | Arrojado | Agressivo |', '|---|---|---|---|---|');
  for (const c of lista) L.push(`| ${c} | ${PERFIS.map((p) => `${num(aloc.pesos[p][c])}%${varia(aloc.variacoes[p][c])}`).join(' | ')} |`);
  L.push(`| Total | ${PERFIS.map(() => '100,00%').join(' | ')} |`);
  for (const nome of Object.keys(aloc.agregados.Conservador)) {
    L.push(`| ${nome} | ${PERFIS.map((p) => `${num(aloc.agregados[p][nome])}%${varia(r2(aloc.agregados[p][nome] - aloc.agregadosAntes[p][nome]))}`).join(' | ')} |`);
  }
  L.push('', '| Projeção | BW 2026 | Focus 2026 | BW 2027 | Focus 2027 |', '|---|---|---|---|---|');
  L.push('| PIB real | 2,1% | 2,00% | 1,5% | 1,80% |', '| IPCA | 4,1% | 4,20% | 3,9% | 4,00% |', '| Selic (fim) | 14,25% | 14,00% | 12,00% | 12,25% |');
  L.push('| Dólar (fim) | R$ 5,10 | R$ 5,20 | R$ 5,30 | R$ 5,40 |', '| Fed Funds (teto, fim) | 3,75% | n.d. | 3,50% | n.d. |', '');
  L.push('| Classe | Score | Leitura de novembro | Diretriz de implementação |', '|---|---|---|---|');
  for (const c of lista) L.push(`| ${c} | X · ${agora[c]} | Leitura fictícia de ${c}. | Diretriz fictícia de ${c}. |`);
  return mexer(L.join('\n'));
}
const ler = (md) => lerCartaImpressa(md, { classes: lista });
const conferir = (md, scoresAnteriores = antes) => conferirImpressa(ler(md), aloc, { scoresAnteriores, indicadores: INDICADORES_PROJECAO });

test('número como a carta imprime: vírgula, milhar, sinal tipográfico, espaço fixo e ausência', () => {
  assert.equal(numeroImpresso('63,61%'), 63.61);
  assert.equal(numeroImpresso('(−4,46)'), -4.46);
  assert.equal(numeroImpresso('R$ 5,45'), 5.45);
  assert.equal(numeroImpresso('167.922'), 167922);
  assert.equal(numeroImpresso('+22,59'), 22.59);
  assert.equal(numeroImpresso('4,04 pp'), 4.04);
  assert.equal(numeroImpresso('1 234,50 %'), 1234.5);
  assert.equal(numeroImpresso('n.d.'), null);
  assert.equal(numeroImpresso('—'), null);
  assert.equal(numeroImpresso('UW'), null);
  assert.equal(tabelas('texto\n| a | b |\n|---|---|\n| 1 | 2 |\nfim').length, 1);
});

test('a carta fictícia é lida inteira e bate com o motor: pesos, variações, agregados, composição e partida', () => {
  const md = cartaFicticia();
  const imp = ler(md);
  assert.deepEqual(imp.avisos, []);
  assert.equal(imp.mes, '2026-11');
  assert.equal(imp.edicao, 'Novembro 2026');
  assert.equal(imp.numero, 7);
  assert.equal(imp.comite, '2026-10-28');
  assert.equal(imp.dataDados, '2026-10-30');
  assert.equal(imp.teseTitulo, 'Título fictício da tese do mês');
  assert.equal(imp.scores.length, lista.length);
  assert.equal(imp.scores.find((s) => s.classe === 'RF Pré').anterior, 45);
  assert.equal(imp.projecoes.length, 10);
  assert.equal(Object.keys(imp.diretrizes).length, lista.length);
  assert.deepEqual(conferir(md), []);
});

test('negrito no nome da classe e espaço fixo no número não atrapalham a leitura', () => {
  const md = cartaFicticia((s) => s.replace('| RF Pré | ', '| **RF Pré** | ').replace(/\| Total \| 100,00%/, '| **Total** | 100,00 %'));
  assert.deepEqual(conferir(md), []);
});

test('um peso trocado ao centésimo não passa', () => {
  const certo = `${num(aloc.pesos.Moderado['RV Exterior'])}%`;
  const errado = `${num(aloc.pesos.Moderado['RV Exterior'] + 0.01)}%`;
  const md = cartaFicticia((s) => s.split('\n').map((l) => (l.startsWith('| RV Exterior |') ? l.replace(certo, errado) : l)).join('\n'));
  const erros = conferir(md);
  assert.equal(erros.length, 1);
  assert.match(erros[0], /^peso Moderado · RV Exterior: impresso/);
});

test('uma variação trocada, um score de partida trocado e um total errado são apontados', () => {
  const v = aloc.variacoes.Agressivo['RF Pós-fixada'];
  const mdVar = cartaFicticia((s) => s.split('\n').map((l) => (l.startsWith('| RF Pós-fixada |') ? l.replace(varia(v), varia(v + 0.02)) : l)).join('\n'));
  assert.match(conferir(mdVar).join('\n'), /variação Agressivo · RF Pós-fixada/);
  assert.match(conferir(cartaFicticia(), { ...antes, 'RF Pré': 50 }).join('\n'), /score de partida de RF Pré: impresso 45, edição anterior 50/);
  const mdTot = cartaFicticia((s) => s.replace(/\| Total \| 100,00%/, '| Total | 99,90%'));
  assert.match(conferir(mdTot).join('\n'), /total impresso no Conservador: 99,90/);
});

test('projeção fora do vocabulário, agregado que o motor não tem e classe faltando viram divergência', () => {
  const mdProj = cartaFicticia((s) => s.replace('| IPCA | 4,1%', '| IPCA (cheio) | 4,1%'));
  assert.match(conferir(mdProj).join('\n'), /projeção fora do vocabulário da carta: "IPCA \(cheio\)"/);
  const mdAgr = cartaFicticia((s) => s.replace('| Total |', '| Brasil sem nada | 1,00% | 1,00% | 1,00% | 1,00% |\n| Total |'));
  assert.match(conferir(mdAgr).join('\n'), /agregado impresso que o motor não tem: "Brasil sem nada"/);
  const mdFalta = cartaFicticia((s) => s.split('\n').filter((l) => !(l.startsWith('| Alternativos |') && l.includes('%'))).join('\n'));
  assert.match(conferir(mdFalta).join('\n'), /leitura: tabela de pesos sem Alternativos/);
});

// O script: ensaio não grava nada, --confirmar grava a impressa (régua da edição, pesos, texto, backup fora do
// projeto) e mantém o que é da publicação; divergência não grava. Tudo em arquivo temporário, nunca no Supabase.
function ambiente() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-regravar-'));
  const painel = JSON.parse(fs.readFileSync(path.join(RAIZ, 'tests/fixtures/bw-macro-2026-10-30.json'), 'utf8'));
  const grade = (s, a) => ({ confirmada: true, classes: lista.map((c) => ({ classe: c, score: s[c], anterior: a[c] })) });
  const rascunho = sc([100, 90, 50, 75, 0, 75, 30, 65, 20, 0]);
  const linhas = {
    'bw:carta:2026-10': { id: 'bw:carta:2026-10', atualizado_em: '2026-11-04T18:52:14.851Z', payload: { mes: '2026-10', status: 'publicada', importada: true, texto: 'outubro fictício', grade: grade(antes, antes), alocacao: { politica: '2026', pesos: impressosAntes, lidaDoPdf: impressosAntes } } },
    'bw:carta:2026-11': { id: 'bw:carta:2026-11', atualizado_em: '2026-11-05T15:54:08.768Z', payload: { mes: '2026-11', status: 'publicada', texto: 'rascunho fictício', painel, publicadaEm: '2026-11-05T15:54:08.768Z', publicadaPor: 'teste', decisoesPeloModelo: true, anterior: { mes: '2026-10' }, grade: grade(rascunho, antes), alocacao: { politica: '2026', pesos: {} } } },
    'bw:carta:2026-11:abertura': { id: 'bw:carta:2026-11:abertura', atualizado_em: '2026-11-05T15:00:00.000Z', payload: { secoes: [] } },
  };
  const arquivo = path.join(dir, 'bw.json');
  fs.writeFileSync(arquivo, JSON.stringify(linhas));
  return { dir, arquivo, backups: path.join(dir, 'backups') };
}
function rodar(amb, md, ...extra) {
  const texto = path.join(amb.dir, 'carta.md');
  fs.writeFileSync(texto, md);
  return spawnSync(process.execPath, [path.join(RAIZ, 'scripts/bw-regravar-carta.mjs'), '--mes=2026-11', `--texto=${texto}`, ...extra], {
    cwd: RAIZ, encoding: 'utf8', env: { ...process.env, PRISMA_BW_ARQUIVO: amb.arquivo, PRISMA_BW_BACKUPS: amb.backups },
  });
}
const registro = (amb, id) => JSON.parse(fs.readFileSync(amb.arquivo, 'utf8'))[id];

test('regravar: o ensaio confere tudo e não grava nada', () => {
  const amb = ambiente();
  const antesDoEnsaio = fs.readFileSync(amb.arquivo, 'utf8');
  const r = rodar(amb, cartaFicticia());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Tudo confere: 40 pesos, 40 variações/);
  assert.match(r.stdout, /NADA FOI GRAVADO \(ensaio\)/);
  assert.equal(fs.readFileSync(amb.arquivo, 'utf8'), antesDoEnsaio);
  assert.equal(fs.existsSync(amb.backups), false);
});

test('regravar: --confirmar grava a impressa na régua da edição e guarda o backup fora do projeto', () => {
  const amb = ambiente();
  const md = cartaFicticia();
  const r = rodar(amb, md, '--confirmar');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Releitura confere/);
  const p = registro(amb, 'bw:carta:2026-11').payload;
  assert.equal(p.importada, true);
  assert.equal(p.alocacao.politica, POL);
  assert.equal(p.texto, md);
  assert.equal(p.dataDados, '2026-10-30');
  assert.equal('decisoesPeloModelo' in p, false);
  assert.equal(p.publicadaEm, '2026-11-05T15:54:08.768Z');
  assert.equal(p.painel.referencia, '2026-10-30');
  for (const c of lista) assert.equal(p.grade.classes.find((x) => x.classe === c).score, agora[c]);
  for (const pf of PERFIS) for (const c of lista) assert.equal(p.alocacao.pesos[pf][c], aloc.pesos[pf][c]);
  assert.equal(p.republicacao.de, '2026');
  assert.equal(p.republicacao.para, POL);
  assert.match(p.contextPack, /politica_saa: 2026-11-04/);
  const backups = fs.readdirSync(amb.backups);
  assert.equal(backups.length, 1);
  const guardado = JSON.parse(fs.readFileSync(path.join(amb.backups, backups[0]), 'utf8'));
  assert.equal(guardado.carta.payload.texto, 'rascunho fictício');
  assert.equal(guardado.grupos.length, 1);
  assert.deepEqual(registro(amb, 'bw:carta:2026-11:abertura').payload, { secoes: [] });
  assert.equal(registro(amb, 'bw:carta:2026-10').payload.texto, 'outubro fictício');
});

test('regravar: com divergência nada é gravado, nem com --confirmar', () => {
  const amb = ambiente();
  const antesDaTentativa = fs.readFileSync(amb.arquivo, 'utf8');
  const md = cartaFicticia((s) => s.replace(/\| Total \| 100,00%/, '| Total | 99,90%'));
  const r = rodar(amb, md, '--confirmar');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /NADA foi gravado/);
  assert.equal(fs.readFileSync(amb.arquivo, 'utf8'), antesDaTentativa);
  assert.equal(fs.existsSync(amb.backups), false);
});
