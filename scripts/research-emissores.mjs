// Guia de Renda Fixa · Emissores bancários (The Link Research), a cada data-base nova do IF.data.
//
//   node scripts/research-emissores.mjs                     # a data-base mais recente que a API tem
//   node scripts/research-emissores.mjs --data-base 2026-06 # uma data-base exata
//   node scripts/research-emissores.mjs --se-houver-nova    # agendado: gera a data-base nova; a mais recente, até 60 dias
//                                                           # depois de gerada, é conferida de novo (o Bacen pode revisar)
//   node scripts/research-emissores.mjs --refazer           # gera de novo a que já existe
//   node scripts/research-emissores.mjs --final             # PDF sem a marca de prévia (depois do jurídico e da revisão)
//   EMISSORES_ARQUIVO=<json {anoMes, valores, cadastro}>     # sem a API (ensaio, ou a API fora do ar)
//
// Sai em dados/research/emissores/<AAAA-MM>/:
//   guia.json                 todas as instituições, com indicadores, nível, sinais e chaves de nome
//   cartao-emissores-bancarios.md   o cartão no formato do contrato da The Link Research (status rascunho:
//                             publicar é do Research, na área de publicações do Prisma)
//   mudancas.json             mudanças de nível contra a data-base anterior gerada aqui
//   comparacao-cartao-em-uso.json   contra o cartão que a proposta da BW usa hoje (api/_bwp-cartoes.js)
//   Guia de Renda Fixa - Emissores Bancários - MM-AAAA.pdf (+ .html)
//
// A metodologia e os textos são os da skill do Felipe Corleta (17/11/2026). O dado vem da API do
// IF.data, sem o CSV do portal: ver api/_emissores.js.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { buscarIfData, ultimaDataBase, guiaDoIfData, cartaoDoGuia, mudancasDeTier, conferirGuia, normalizar, NIVEIS, ORDEM_DOS_TIERS, CORTES } from '../api/_emissores.js';
import { TIERS, tierDoEmissor } from '../api/_bwp-cartoes.js';
import { tiersSemFalsos } from '../api/_rf-nomes.js';

const executar = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = process.env.EMISSORES_SAIDA || path.join(RAIZ, 'dados', 'research', 'emissores');
const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find((c) => fs.existsSync(c));

const args = process.argv.slice(2);
const temArg = (a) => args.includes(a);
const valorDe = (a) => { const i = args.indexOf(a); return i >= 0 ? args[i + 1] : null; };

const fin = Number.isFinite;
const br = (v, c) => (fin(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) : '');
const bi = (v) => (fin(v) ? br(v / 1e9, 1) : '');
const mi = (v) => { if (!fin(v)) return ''; const r = Math.round(v / 1e6); return br(r === 0 ? 0 : r, 0); }; // sem "-0"
const pct = (v, c = 2) => (fin(v) ? `${br(v * 100, c)}%` : '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pasta = (anoMes) => path.join(SAIDA, `${anoMes.slice(0, 4)}-${anoMes.slice(4)}`);

/** Guias já gerados aqui, do mais novo para o mais velho (AAAAMM). */
function gerados() {
  if (!fs.existsSync(SAIDA)) return [];
  return fs.readdirSync(SAIDA).filter((d) => /^\d{4}-\d{2}$/.test(d) && fs.existsSync(path.join(SAIDA, d, 'guia.json'))).map((d) => d.replace('-', '')).sort().reverse();
}

/**
 * Nome de cada código nos guias já gerados, o do mais novo valendo. Desde 19/11/2026 a API não traz mais o
 * cadastro dos conglomerados e a linha é montada pelos membros (api/_emissores.js); o nome que a API dava
 * ("ABC-BRASIL - PRUDENCIAL", e não o do banco líder) continua sendo o do guia, porque é dele que saem as
 * chaves e os apelidos com que o extrato é casado.
 */
function nomesDosGuias() {
  const nomes = {};
  for (const am of gerados()) {
    const g = JSON.parse(fs.readFileSync(path.join(pasta(am), 'guia.json'), 'utf8'));
    for (const i of g.instituicoes || []) if (i.cod && i.nomeIfData && !nomes[i.cod]) nomes[i.cod] = i.nomeIfData;
  }
  return nomes;
}

// ------------------------------------------------------------------ documento

function documento(guia, mudancas, { final }) {
  const db = guia.dataBase;
  const per = guia.periodoDoLucro; // 'semestre' em junho e dezembro, 'trimestre' em março e setembro
  const PER = per.toUpperCase();
  const kpis = ORDEM_DOS_TIERS.map((t) => `<td class="kpi" style="border-top:3px solid ${NIVEIS[t].cor}"><div class="kl">${esc(NIVEIS[t].titulo.toUpperCase())}</div><div class="kn" style="color:${NIVEIS[t].cor}">${guia.contagem[t]}</div><div class="kc">${esc({ 1: 'Comprar ou manter conforme a taxa.', 2: 'Comprar dentro do limite do FGC.', 3: 'Vender ou não comprar, seja qual for a taxa.', 'sem dados': 'Não recomendar até haver transparência.' }[t])}</div></td>`).join('');
  const niveis = [
    [1, '<b>Comprar ou manter</b> conforme a taxa. Porte sistêmico com capital robusto.'],
    [2, 'Comprar ou manter conforme a taxa, <b>dentro do limite do FGC</b> (R$ 250 mil por CPF por instituição).'],
    [3, '<b>Vender ou não comprar</b>, independente da taxa.'],
    ['sem dados', 'Não recomendar até obter <b>transparência</b> sobre solvência.'],
  ];
  const lv = [0, 2].map((k) => `<tr>${niveis.slice(k, k + 2).map(([t, d]) => `<td class="lvl" style="border-left:4px solid ${NIVEIS[t].cor}"><div class="lvt"><span class="ldot" style="background:${NIVEIS[t].cor}"></span>${esc(NIVEIS[t].titulo)}</div><div class="lvd">${d}</div></td>`).join('')}</tr>`).join('');
  const indicadores = [
    ['ÍNDICE DE BASILEIA', 'Capital (Patrimônio de Referência) sobre os ativos ponderados pelo risco. O mínimo regulatório é 8%, mas com os adicionais a folga confortável fica de <i>11% a 13% para cima</i>. É a principal medida de quanto o banco aguenta de perda antes de comprometer o depositante.'],
    ['PORTE — ATIVO TOTAL E SEGMENTO (SR)', 'Bancos maiores e classificados como <i>S1</i> (sistemicamente importantes, Resolução 4.553) têm mais acesso a funding, carteira mais diversificada e, na prática, maior probabilidade de suporte em estresse.'],
    ['ÍNDICE DE IMOBILIZAÇÃO', 'Quanto do capital está travado em ativo permanente. O limite regulatório é <i>50%</i>; quanto mais alto, menos capital livre para operar e mais rigidez no balanço.'],
    ['RESULTADO — LUCRO LÍQUIDO E ROE', `Capacidade de gerar capital pelo próprio negócio. No IF.data o resultado é o acumulado do semestre: em março e setembro, três meses; em junho e dezembro, seis. Nesta data-base, <i>o ${per}</i>. Um prejuízo isolado não condena; o que preocupa é o <i>prejuízo recorrente</i>.`],
  ];
  const ind = [0, 2].map((k) => `<tr>${indicadores.slice(k, k + 2).map(([t, d]) => `<td class="ind"><div class="indt">${t}</div><div class="indd">${d}</div></td>`).join('')}</tr>`).join('');
  const c = guia.cortes || CORTES;
  const filtros = [
    ['01', `<b>Tier 3 — Risco</b> se Basileia &lt; ${br(c.basileiaMinima * 100, 0)}% <i>ou</i> Imobilização &gt; ${br(c.imobilizacaoMaxima * 100, 0)}%. Sinais de capital perto do piso regulatório ou de balanço rígido demais.`],
    ['02', `<b>Tier 1 — Sólidas</b> se for Segmento <i>S1</i>, ou tiver Ativo ≥ R$ ${br(c.ativoTier1 / 1e9, 0)} bi com Basileia ≥ ${br(c.basileiaTier1 * 100, 0)}% e Imobilização ≤ ${br(c.imobilizacaoMaxima * 100, 0)}%. Combina porte sistêmico com capital robusto.`],
    ['03', '<b>Tier 2 — Médias</b>: as demais instituições com dados. É onde o limite do FGC deixa de ser detalhe e vira a <i>regra prática</i> de alocação.'],
    ['04', '<b>Sem dados</b>: Basileia não informada no IF.data.'],
  ];
  const fl = filtros.map(([n, t]) => `<div class="frow"><span class="fnum">${n}</span><div class="ftxt">${t}</div></div>`).join('');
  const cab = `<tr><th class="inst">INSTITUIÇÃO</th><th>SR</th><th>CONTROLE</th><th class="n">ATIVO (R$ BI)</th><th class="n">PL (R$ BI)</th><th class="n">BASILEIA</th><th class="n">IMOB.</th><th class="n">LUCRO NO ${PER} (R$ MI)</th><th class="n">ROE NO ${PER}</th><th>ATENÇÃO</th></tr>`;
  const tabela = (t, primeiro) => {
    const lista = guia.instituicoes.filter((i) => i.tier === t);
    if (!lista.length) return '';
    const linhas = lista.map((i) => `<tr><td class="inst">${esc(i.nome)}</td><td class="c">${esc(i.sr || '')}</td><td class="c">${esc(i.controle || '')}</td><td class="n">${bi(i.ativo)}</td><td class="n">${bi(i.pl)}</td><td class="n${t === 3 ? ' risk' : ''}">${pct(i.basileia)}</td><td class="n">${pct(i.imobilizacao)}</td><td class="n">${mi(i.lucro)}</td><td class="n">${fin(i.roe) ? pct(i.roe, 1) : ''}</td><td class="at">${i.sinais.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</td></tr>`).join('');
    return `<div class="tierblock ${primeiro ? 'section' : 'tier'}"><div class="tierhead"><span class="tdot" style="background:${NIVEIS[t].cor}"></span><span class="ttitle">${esc(NIVEIS[t].titulo)}</span><span class="tbadge" style="background:${NIVEIS[t].cor}">${lista.length}</span></div><div class="tsub">${esc(NIVEIS[t].acao)}</div><table class="data"><thead>${cab}</thead><tbody>${linhas}</tbody></table></div>`;
  };
  const nomeT = (t) => (t === null ? 'fora do universo' : NIVEIS[t].titulo);
  const mudou = (mudancas || []).filter((m) => m.de !== null && m.para !== null);
  const blocoMudancas = mudancas ? `<div class="cap">MUDANÇAS DESDE A DATA-BASE ANTERIOR</div>${mudou.length ? `<table class="data"><thead><tr><th class="inst">INSTITUIÇÃO</th><th>ANTES</th><th>AGORA</th><th class="n">BASILEIA ANTES</th><th class="n">BASILEIA AGORA</th></tr></thead><tbody>${mudou.map((m) => `<tr><td class="inst">${esc(m.nome)}</td><td class="c">${esc(nomeT(m.de))}</td><td class="c">${esc(nomeT(m.para))}</td><td class="n">${pct(m.basileiaAntes)}</td><td class="n">${pct(m.basileiaDepois)}</td></tr>`).join('')}</tbody></table>` : '<p class="intro">Nenhuma instituição mudou de nível.</p>'}` : '';
  const previa = final ? '' : 'PRÉVIA · NÃO DISTRIBUIR';
  const fonte = `FONTE: BCB · IF.DATA · ${db}`;

  return `<!doctype html><html lang="pt-br"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;700&family=Fraunces:ital,wght@1,600;1,700&display=swap" rel="stylesheet">
<title>Guia de Renda Fixa · Emissores Bancários · ${esc(db)}</title>
<style>
@page { size: A4; margin: 20mm 15mm 16mm 15mm;
  @top-left { content: "The Link Research"; font-family: Fraunces, Georgia, serif; font-style: italic; font-weight: 700; color: #15294d; font-size: 10pt; }
  @top-right { content: "GUIA DE RENDA FIXA · ANEXO · EMISSORES BANCÁRIOS"; font-family: Archivo, Arial, sans-serif; font-size: 6.7pt; letter-spacing: 1.5px; color: #9aa0a6; }
  @bottom-left { content: "${fonte}"; font-family: Archivo, Arial, sans-serif; font-size: 6.3pt; letter-spacing: 1px; color: #9aa0a6; }
  @bottom-center { content: "${previa}"; font-family: Archivo, Arial, sans-serif; font-size: 6.3pt; letter-spacing: 1px; color: #C0392B; }
  @bottom-right { content: "ANEXO I — EMISSORES BANCÁRIOS · " counter(page); font-family: Archivo, Arial, sans-serif; font-size: 6.3pt; letter-spacing: 1px; color: #15294d; }
}
@page :first { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Archivo, Arial, sans-serif; color: #1b1b1b; font-size: 9pt; line-height: 1.45; margin: 0; }
.serif { font-family: Fraunces, Georgia, serif; }
.cover { position: relative; width: 210mm; height: 297mm; background: radial-gradient(130% 80% at 85% 8%, rgba(242,194,0,.16), rgba(242,194,0,0) 45%), linear-gradient(160deg, #20201a 0%, #111110 55%, #050505 100%); color: #eee; overflow: hidden; break-after: page; }
.cover .dots { position: absolute; inset: 0; background-image: radial-gradient(circle, rgba(255,255,255,.045) 1px, transparent 1.3px); background-size: 22px 22px; }
.cover .rtag { position: absolute; top: 28mm; right: 22mm; text-align: right; font-size: 7.5pt; letter-spacing: 3px; color: #9b9b90; line-height: 2; }
.cover .marca { position: absolute; top: 27mm; left: 22mm; font-family: Fraunces, Georgia, serif; font-style: italic; font-weight: 700; font-size: 13pt; color: #F2C200; }
.cover .block { position: absolute; left: 22mm; right: 22mm; top: 118mm; }
.cover .kicker { color: #F2C200; letter-spacing: 5px; font-size: 9pt; font-weight: 600; }
.cover .title { color: #F2C200; font-family: Fraunces, Georgia, serif; font-style: italic; font-weight: 700; font-size: 56pt; line-height: .98; margin: 10mm 0 0; letter-spacing: -1px; }
.cover .sub { color: #f3f3f0; font-family: Fraunces, Georgia, serif; font-style: italic; font-size: 24pt; margin: 7mm 0 0; }
.cover .lead { color: #b9b9b2; font-size: 10.5pt; max-width: 120mm; margin: 8mm 0 0; line-height: 1.6; }
.cover .lead i { color: #F2C200; }
.cover .foot { position: absolute; left: 22mm; right: 22mm; bottom: 20mm; border-top: 1px solid #3a3a33; padding-top: 5mm; font-size: 7pt; letter-spacing: 1.5px; color: #8a8a80; }
.cover .foot .r { display: block; margin-top: 2mm; text-align: right; color: #F2C200; }
.cover .foot .p { display: block; margin-top: 2mm; color: #e08a80; }
.seclabel { color: #15294d; letter-spacing: 3px; font-size: 8pt; font-weight: 700; }
h2.big { font-size: 22pt; font-weight: 400; margin: 3mm 0; color: #1b1b1b; }
h2.big i { font-family: Fraunces, Georgia, serif; font-style: italic; color: #15294d; }
p.intro { color: #444; font-size: 9.3pt; line-height: 1.6; margin: 0 0 6mm; }
.cards { width: 100%; border-collapse: separate; border-spacing: 8px; }
.kpi { width: 25%; vertical-align: top; border: 1px solid #e6e6e6; border-radius: 3px; padding: 9px 11px 12px; }
.kl { font-size: 6.6pt; letter-spacing: 1.3px; color: #777; font-weight: 700; }
.kn { font-family: Fraunces, Georgia, serif; font-style: italic; font-weight: 700; font-size: 30pt; line-height: 1.1; margin: 2px 0; }
.kc { font-size: 7.6pt; color: #666; line-height: 1.3; }
.cap { color: #15294d; letter-spacing: 3px; font-size: 8pt; font-weight: 700; margin: 7mm 0 2mm; }
.sub-h { font-size: 13pt; margin: 0 0 3mm; } .sub-h i { font-style: italic; color: #15294d; }
.lvl { width: 50%; vertical-align: top; border: 1px solid #ededed; border-radius: 3px; padding: 9px 12px; }
.lvt { font-weight: 700; font-size: 9.5pt; margin-bottom: 2px; }
.ldot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 7px; vertical-align: middle; }
.lvd { font-size: 8.3pt; color: #555; line-height: 1.45; } .lvd b { color: #15294d; }
.ind { width: 50%; vertical-align: top; border-left: 3px solid #15294d; background: #fcfcfd; padding: 8px 13px; }
.indt { color: #15294d; letter-spacing: 1.5px; font-size: 7.6pt; font-weight: 700; margin-bottom: 3px; }
.indd { font-size: 8.4pt; color: #444; line-height: 1.5; } .indd i { font-style: italic; color: #15294d; font-weight: 600; }
.box-univ { border-left: 3px solid #bbb; background: #f6f6f6; padding: 9px 14px; font-size: 8.5pt; color: #444; line-height: 1.5; margin-top: 3mm; }
.frow { display: flex; gap: 9px; margin: 0 0 3mm; }
.fnum { flex: 0 0 17px; height: 17px; background: #15294d; color: #fff; font-size: 7.5pt; font-weight: 700; text-align: center; line-height: 17px; }
.ftxt { font-size: 8.8pt; color: #333; line-height: 1.5; } .ftxt b { color: #15294d; }
.box-sinais { border-left: 4px solid #E0A80B; background: #fdf8e8; padding: 9px 14px; margin: 3mm 0 5mm; }
.box-sinais .lab { color: #C9971A; letter-spacing: 1.5px; font-size: 7.2pt; font-weight: 700; margin-bottom: 3px; }
.box-sinais .st { font-weight: 700; font-size: 8.6pt; margin-top: 4px; }
.box-sinais .sd { font-size: 8.2pt; color: #555; }
.box-limit { background: #1b1b1b; color: #e0d0d0; padding: 12px 16px; }
.box-limit .lab { color: #F2C200; letter-spacing: 2px; font-size: 7.2pt; font-weight: 700; margin-bottom: 4px; }
.box-limit .lt { font-family: Fraunces, Georgia, serif; font-style: italic; font-size: 12pt; line-height: 1.55; color: #eee; }
.box-limit .lt i { color: #F2C200; }
.tierblock.section { break-before: page; }
.tierblock.tier { margin-top: 7mm; }
.tierhead { display: flex; align-items: center; gap: 8px; margin-bottom: 1mm; }
.tdot { width: 11px; height: 11px; border-radius: 50%; }
.ttitle { font-family: Fraunces, Georgia, serif; font-style: italic; font-weight: 700; font-size: 15pt; flex: 1; }
.tbadge { color: #fff; font-weight: 700; font-size: 9pt; padding: 1px 9px; border-radius: 2px; }
.tsub { font-family: Fraunces, Georgia, serif; font-style: italic; color: #555; font-size: 9pt; margin-bottom: 2mm; }
table.data { width: 100%; border-collapse: collapse; font-size: 7.6pt; }
table.data thead { display: table-header-group; }
table.data thead th { background: #1f1f1f; color: #fff; font-size: 6.6pt; letter-spacing: .5px; font-weight: 700; text-align: left; padding: 5px 6px; }
table.data th.n, table.data td.n { text-align: right; }
table.data td { padding: 4px 6px; border-bottom: 1px solid #eee; }
table.data td.inst { font-weight: 600; }
table.data td.c { color: #555; }
table.data td.n { color: #333; font-variant-numeric: tabular-nums; }
table.data td.n.risk { color: #C0392B; font-weight: 700; }
.chip { display: inline-block; background: #F3E1A0; color: #7a5c00; font-size: 6pt; font-weight: 700; letter-spacing: .5px; padding: 1px 5px; margin: 1px 2px 1px 0; border-radius: 2px; white-space: nowrap; }
tr { break-inside: avoid; }
</style></head><body>

<div class="cover"><div class="dots"></div>
  <div class="marca">The Link Research</div>
  <div class="rtag">RESEARCH<br>RENDA FIXA</div>
  <div class="block">
    <div class="kicker">GUIA DE RENDA FIXA · ANEXO I</div>
    <div class="title">EMISSORES<br>BANCÁRIOS</div>
    <div class="sub">de quem comprar.</div>
    <div class="lead">A terceira decisão de renda fixa, depois do indexador e do prazo. Uma triagem de <i>solvência e porte</i> que classifica cada emissor bancário em níveis de ação de crédito.</div>
  </div>
  <div class="foot">BANCO CENTRAL DO BRASIL — IF.DATA · CONGLOMERADO PRUDENCIAL · DATA-BASE ${esc(db)}<span class="r">THE LINK RESEARCH · DISTRIBUIÇÃO EXCLUSIVA BRAZIL WEALTH</span>${previa ? '<span class="p">PRÉVIA PARA REVISÃO DO RESEARCH · NÃO DISTRIBUIR</span>' : ''}</div>
</div>

<div class="seclabel">ANEXO I · PANORAMA</div>
<h2 class="big">${guia.total} instituições, <i>quatro</i> ações de crédito.</h2>
<p class="intro">Este anexo responde a <b>de quem comprar</b> depois que a Carta Macro define o mix de indexadores (pós / pré / IPCA+) e o prazo. O guia principal apresenta as opções dentro de cada indexador; este anexo diz quais emissores as sustentam. Crédito privado, ETFs e títulos públicos seguem em anexos próprios.</p>
<table class="cards"><tr>${kpis}</tr></table>
<div class="cap">COMO LER</div>
<div class="sub-h serif">Os três níveis <i>de ação</i>.</div>
<table class="cards">${lv}</table>
${blocoMudancas}

<div style="break-before:page"></div>
<div class="seclabel">METODOLOGIA · 01</div>
<h2 class="big">Os indicadores <i>usados</i>.</h2>
<p class="intro">Todos vêm do IF.data (Conglomerado Prudencial), o nível em que o Banco Central mede capital e solvência.</p>
<table class="cards">${ind}</table>
<div class="cap">UNIVERSO COBERTO</div>
<div class="box-univ">Instituições dos tipos <i>b1</i> (banco comercial/múltiplo com carteira comercial) e <i>b2</i> (banco de investimento/múltiplo sem carteira comercial) — as que captam via CDB, LCI, LCA e LF. Ficam de fora cooperativas singulares, bancos de desenvolvimento e não-bancários/instituições de pagamento.</div>

<div style="break-before:page"></div>
<div class="seclabel">METODOLOGIA · 02</div>
<h2 class="big">Os filtros, <i>nesta ordem</i>.</h2>
<p class="intro">A classificação é determinística e aplicada de cima para baixo: o primeiro critério que o emissor atende define o nível.</p>
${fl}
<div class="cap">SINAIS DE ATENÇÃO</div>
<div class="box-sinais"><div class="lab">NÃO MUDAM O NÍVEL, MAS FICAM MARCADOS PARA A MESA</div>
<div class="st">Prejuízo no período</div><div class="sd">no ${per} desta data-base: verificar se é pontual ou recorrente antes de agir — comum em bancos de atacado e de montadora.</div>
<div class="st">Capital mais fino</div><div class="sd">Basileia entre ${br(c.capitalFino[0] * 100, 0)}% e ${br(c.capitalFino[1] * 100, 0)}%: acima do mínimo, mas com menos folga.</div></div>
<div class="box-limit"><div class="lab">LIMITE DESTA PEÇA</div>
<div class="lt">É uma triagem de <i>solvência e porte</i> a partir de dados públicos — não incorpora rating de agência, inadimplência, liquidez, concentração de funding nem o rating interno da mesa. É o <i>primeiro filtro</i> de crédito, não a decisão final. Os cortes (${br(c.basileiaMinima * 100, 0)}%, ${br(c.basileiaTier1 * 100, 0)}%, R$ ${br(c.ativoTier1 / 1e9, 0)} bi) são ponto de partida e devem ser calibrados pela mesa.</div></div>

${ORDEM_DOS_TIERS.map((t, k) => tabela(t, k === 0)).join('')}
</body></html>`;
}

async function imprimir(html, destino) {
  const temporario = destino.replace(/\.pdf$/, '.html');
  fs.writeFileSync(temporario, html);
  if (!CHROME) { console.log('  sem Chrome, Brave ou Chromium: fica só o HTML'); return null; }
  await executar(CHROME, ['--headless', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=8000', `--print-to-pdf=${destino}`, `file://${temporario}`], { maxBuffer: 32 * 1024 * 1024 });
  return destino;
}

// ------------------------------------------------------------------ rodada

async function principal() {
  const pedida = valorDe('--data-base');
  if (pedida && !/^\d{4}-\d{2}$/.test(pedida)) throw new Error('--data-base no formato AAAA-MM (ex.: 2026-06)');
  const arquivo = process.env.EMISSORES_ARQUIVO ? JSON.parse(fs.readFileSync(process.env.EMISSORES_ARQUIVO, 'utf8')) : null;
  const anoMes = arquivo ? String(arquivo.anoMes) : pedida ? pedida.replace('-', '') : await ultimaDataBase();
  if (!anoMes) throw new Error('A API do IF.data não tem nenhuma das quatro últimas data-bases. Fora do ar?');
  const ja = gerados();
  if (temArg('--se-houver-nova') && ja.length && ja[0] > anoMes) { console.log('RESULTADO: sem-novidade'); return; }
  // Já gerada: só a mais recente, e só até 60 dias depois de gerada, volta a ser conferida contra a API
  // (o Bacen pode recarregar a data-base). Fora disso, nada a fazer.
  let revisao = null;
  if (ja.includes(anoMes) && !temArg('--refazer')) {
    const salvo = JSON.parse(fs.readFileSync(path.join(pasta(anoMes), 'guia.json'), 'utf8'));
    const dias = (Date.now() - Date.parse(salvo.geradoEm || 0)) / 864e5;
    if (!temArg('--se-houver-nova') || anoMes !== ja[0] || !(dias <= 60)) {
      console.log(`IF.data ${anoMes.slice(4)}/${anoMes.slice(0, 4)} já gerada em ${path.relative(RAIZ, pasta(anoMes))}: nada a fazer.`);
      console.log('RESULTADO: sem-novidade');
      return;
    }
    revisao = salvo;
  }
  console.log(`IF.data ${anoMes.slice(4)}/${anoMes.slice(0, 4)}: ${arquivo ? `lendo ${process.env.EMISSORES_ARQUIVO}` : 'baixando o Resumo e o cadastro pela API do Bacen'}...`);
  const dados = arquivo || await buscarIfData(anoMes);
  if (!dados.valores.length) throw new Error(`A data-base ${anoMes} ainda não está publicada na API.`);
  const guia = guiaDoIfData({ ...dados, nomesConhecidos: nomesDosGuias() });
  if (guia.cadastroPelosMembros) console.log(`  cadastro de ${guia.cadastroPelosMembros} conglomerado(s) montado pelos membros: a API do Bacen não traz a linha deles desde 19/11/2026.`);
  if (revisao && revisao.hashConteudo === guia.hashConteudo) {
    console.log(`IF.data ${guia.dataBase} conferida de novo: igual à gerada em ${String(revisao.geradoEm).slice(0, 10)}.`);
    console.log('RESULTADO: sem-novidade');
    return;
  }
  const anterior = ja.filter((x) => x < anoMes)[0];
  const guiaAntes = anterior ? JSON.parse(fs.readFileSync(path.join(pasta(anterior), 'guia.json'), 'utf8')) : null;
  // Guia com cara de resposta parcial não sai: o Research não publica número quebrado.
  const problemas = conferirGuia(guia, guiaAntes);
  if (problemas.length) throw new Error(`Guia ${guia.dataBase} recusado: ${problemas.join(' ')}`);
  const mudancas = guiaAntes ? mudancasDeTier(guiaAntes, guia) : null;
  const revisadas = revisao ? mudancasDeTier(revisao, guia) : null;
  const cartao = cartaoDoGuia(guia);
  // Contra o cartão que a proposta usa hoje (v2, ago/2026): quem o cartão LISTA (em qualquer nível, inclusive
  // "sem dados", como o Induscred) e muda de nível. Quem o cartão não lista fica de fora da comparação.
  // Usa a mesma exceção da proposta e da prateleira (`tiersSemFalsos`): "Caixa Geral" não casa com a chave da Caixa.
  const listado = (nome) => { const n = ` ${normalizar(nome)} `; for (const [t, nomes] of tiersSemFalsos(nome, TIERS)) if (nomes.some((k) => n.includes(` ${normalizar(k)} `))) return t; return null; };
  const emUso = guia.instituicoes.map((i) => {
    const hoje = [i.nome, ...i.chaves].map(listado).find((t) => t !== null) ?? null;
    return { nome: i.nome, cartaoEmUso: hoje, guia: i.tier };
  }).filter((x) => x.cartaoEmUso !== null && x.cartaoEmUso !== x.guia);

  const dir = pasta(anoMes);
  fs.mkdirSync(dir, { recursive: true });
  if (revisao) fs.copyFileSync(path.join(dir, 'guia.json'), path.join(dir, `guia-antes-da-revisao-${new Date().toISOString().slice(0, 10)}.json`));
  fs.writeFileSync(path.join(dir, 'guia.json'), JSON.stringify({ ...guia, geradoEm: new Date().toISOString(), ...(revisao ? { revisadaEm: new Date().toISOString(), mudancasNaRevisao: revisadas } : {}) }, null, 1));
  fs.writeFileSync(path.join(dir, 'cartao-emissores-bancarios.md'), cartao.markdown);
  fs.writeFileSync(path.join(dir, 'comparacao-cartao-em-uso.json'), JSON.stringify(emUso, null, 1));
  if (mudancas) fs.writeFileSync(path.join(dir, 'mudancas.json'), JSON.stringify(mudancas, null, 1));
  const pdf = await imprimir(documento(guia, mudancas, { final: temArg('--final') }), path.join(dir, `Guia de Renda Fixa - Emissores Bancários - ${anoMes.slice(4)}-${anoMes.slice(0, 4)}.pdf`));

  const nomeT = (t) => (t === null ? 'fora' : t === 'sem dados' ? 'sem dados' : `Tier ${t}`);
  console.log(`  ${guia.total} instituições: Tier 1 ${guia.contagem[1]}, Tier 2 ${guia.contagem[2]}, Tier 3 ${guia.contagem[3]}, sem dados ${guia.contagem['sem dados']}`);
  if (mudancas) console.log(`  mudanças contra ${anterior.slice(4)}/${anterior.slice(0, 4)}: ${mudancas.length ? mudancas.map((m) => `${m.nome} (${nomeT(m.de)} → ${nomeT(m.para)})`).join('; ') : 'nenhuma'}`);
  console.log(`  contra o cartão em uso na proposta: ${emUso.length ? emUso.map((x) => `${x.nome} (${nomeT(x.cartaoEmUso)} → ${nomeT(x.guia)})`).join('; ') : 'nada muda'}`);
  if (cartao.dados.ambiguas.length) console.log(`  chaves de nome ambíguas (fora do cartão): ${cartao.dados.ambiguas.join(', ')}`);
  console.log(`  saída: ${path.relative(RAIZ, dir)}${pdf ? ` (PDF ${Math.round(fs.statSync(pdf).size / 1024)} KB)` : ''}`);
  if (revisao) console.log(`  REVISADA pelo Bacen depois de gerada: ${revisadas.length ? revisadas.map((m) => `${m.nome} (${nomeT(m.de)} → ${nomeT(m.para)})`).join('; ') : 'números mudaram, nenhum nível mudou'}`);
  console.log(`RESULTADO: ${revisao ? 'revisada' : 'nova'} ${anoMes.slice(4)}/${anoMes.slice(0, 4)} · ${guia.contagem[1]}/${guia.contagem[2]}/${guia.contagem[3]}/${guia.contagem['sem dados']} · ${revisao ? `${revisadas.length} mudança(s) de nível na revisão` : mudancas ? `${mudancas.filter((m) => m.de !== null && m.para !== null).length} mudança(s) de nível` : 'primeira gerada aqui'}`);
}

principal().catch((e) => { console.error(`ERRO: ${e.message}`); process.exit(1); });
