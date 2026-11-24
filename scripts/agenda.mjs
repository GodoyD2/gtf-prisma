// Agenda da semana (cartão "Agenda de hoje" da Início e a tela #/agenda).
//
// Desde 11/11/2026 a fonte são os calendários OFICIAIS (scripts/agenda-fontes.mjs: IBGE, BCB, Fed,
// BLS pelo FRED, BEA e o Calendário de Eventos Corporativos da CVM para balanços), buscados uma vez
// por semana pela tarefa noturna. O PDF do Research (Agenda_Semanal_GTF_<dd-dd><Mmm>_<aaaa>.pdf em
// ~/Downloads) virou complemento: quando existe, entra junto, sem repetir evento, e traz o que as
// fontes oficiais não têm (horário do balanço, indicador menor, destaque da semana).
//
//   node scripts/agenda.mjs                  busca as fontes se a última busca tem mais de 6 dias
//                                            (ou é segunda e ainda não buscou hoje); lê o PDF novo
//   node scripts/agenda.mjs --forcar         busca as fontes agora
//   node scripts/agenda.mjs --pdf=arq.pdf    um PDF específico
//   node scripts/agenda.mjs --sem-pdf        não procura PDF
//   node scripts/agenda.mjs --conferir       mostra o que montou e não grava
//
// Grava:
//   dados/agenda/fontes/oficial.json   eventos de cada fonte, com quando foi buscada e se falhou.
//                                      Fonte que falha mantém os eventos da busca anterior.
//   dados/agenda/fontes/cvm.json       datas já lidas de cada Calendário da CVM (por protocolo e
//                                      versão): só documento novo é baixado.
//   dados/agenda/pdf/<segunda>.json    o que foi lido de cada PDF do Research
//   dados/agenda/<segunda>.json        a semana montada (oficial + PDF), que a tela lê localmente
//   api/_agenda-dados.js               pacote da Vercel (dados/ não sobe no deploy): 6 semanas até a
//                                      corrente e 4 à frente
//
// A última linha impressa começa com "resumo:" e vai para o batimento saude:agenda.
//
// O texto do PDF é lido pelo PDFKit (scripts/agenda-pdf.swift) COM a posição de cada linha: a
// agenda é desenhada em colunas por dia, e o texto corrido embaralha a coluna (a quinta-feira do
// IPCA e a sexta do varejo saem em sequência, sem dizer onde uma termina). Página que não for
// macro do Brasil, macro dos EUA ou balanços é ignorada (visão geral, radar, eleições).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as F from './agenda-fontes.mjs';
import { nomeDaEmpresa } from '../app/js/nomes.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const DIAS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];

/** Banco central em destaque na tela: decisão, ata, discurso do presidente, simpósio. */
const RE_BANCO_CENTRAL = /copom|fomc|\bfed\b|federal reserve|jackson hole|powell|gal[ií]polo|\bbce\b|banco central europeu|livro bege|beige book|decis[aã]o de juros|ata do/i;

const iso = (d) => d.toISOString().slice(0, 10);
const somar = (dataIso, n) => { const d = new Date(`${dataIso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** Segunda-feira da semana pelo nome do arquivo: 09-13Nov_2026, 28Set-02Out_2026. */
export function semanaDoArquivo(nome) {
  const m = /Agenda_Semanal_GTF_(\d{1,2})([A-Za-zç]{3})?-(\d{1,2})([A-Za-zç]{3})_(\d{4})/i.exec(nome.normalize('NFC'));
  if (!m) return null;
  const mes = MESES[(m[2] || m[4]).toLowerCase()];
  if (!mes) return null;
  return `${m[5]}-${String(mes).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** "8H25" → "08:25"; "10H" → "10:00"; "após as 18h" → "18:00". */
function horaDe(texto) {
  const m = /(\d{1,2})\s*[hH]\s*(\d{2})?/.exec(texto || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : null;
}

function tipoDe(titulo, base) {
  if (base === 'balanco') return 'balanco';
  return RE_BANCO_CENTRAL.test(titulo) ? 'banco-central' : 'macro';
}

/** Tira o "dado mais importante da semana" do título e devolve como marca. */
function limparTitulo(t) {
  let titulo = t.replace(/\s+/g, ' ').trim();
  const destaque = /[:,]?\s*o dado mais importante da semana\.?$/i.test(titulo);
  titulo = titulo.replace(/[:,]?\s*o dado mais importante da semana\.?$/i, '').trim();
  const estimado = /\*$/.test(titulo);
  titulo = titulo.replace(/\*+$/, '').trim();
  return { titulo, destaque, estimado };
}

function tipoDaPagina(linhas) {
  const cabeca = linhas.filter((l) => l.y < 100 && l.x > 30).sort((a, b) => a.y - b.y);
  const topo = cabeca.map((l) => l.t).join(' | ').toUpperCase();
  // O sobretítulo (a primeira linha) diz o tipo; o título pode citar eleição numa página de macro.
  if (/RADAR|HIGHLIGHT|VIS[ÃA]O GERAL|ESPECIAL|ELEI[ÇC]/.test((cabeca[0]?.t || '').toUpperCase())) return null;
  if (/BALAN[ÇC]O|RESULTADOS|EMPRESAS/.test(topo)) return { base: 'balanco', pais: 'BR' };
  if (/EUA|ESTADOS UNIDOS/.test(topo)) return { base: 'macro', pais: 'US' };
  if (/BRASIL/.test(topo)) return { base: 'macro', pais: 'BR' };
  return null;
}

const RE_INICIO_MACRO = /^(\d{1,2}H\d{0,2}|FERIADO|HOR[ÁA]RIO A CONFIRMAR)(\s*·\s*(.+))?$/;
const RE_QUANDO_BALANCO = /^(AP[ÓO]S O FECHAMENTO|ANTES DA ABERTURA|HOR[ÁA]RIO A CONFIRMAR|DURANTE O PREG[ÃA]O)$/;

/** Layout de colunas (desde a semana de 09/11/2026): um dia por coluna, eventos empilhados. */
function lerColunas(linhas, { base, pais }, segunda) {
  const seg = linhas.find((l) => /^SEG\b/.test(l.t));
  const fim = Math.min(...linhas.filter((l) => /^CONTEXTO\b|^\*|^Hor[áa]rios de Bras[íi]lia/.test(l.t)).map((l) => l.y), 1e9);
  // O começo de cada coluna é o x das linhas do cabeçalho dos dias (dia, data, "DESTAQUE").
  const xs = [...new Set(linhas.filter((l) => l.y >= seg.y - 10 && l.y <= seg.y + 40).map((l) => l.x))].sort((a, b) => a - b);
  const colunas = xs.filter((x, i) => i === 0 || x - xs[i - 1] > 40);
  if (colunas.length !== 5) throw new Error(`esperava 5 colunas de dia, achei ${colunas.length} (${colunas.join(', ')})`);
  const colunaDe = (x) => { let c = 0; colunas.forEach((cx, i) => { if (x >= cx - 12) c = i; }); return c; };
  const corpo = linhas.filter((l) => l.y > seg.y + 40 && l.y < fim);
  const eventos = [];
  for (let c = 0; c < 5; c++) {
    const data = somar(segunda, c);
    const daColuna = corpo.filter((l) => colunaDe(l.x) === c).sort((a, b) => a.y - b.y);
    if (base === 'macro') {
      let atual = null;
      for (const l of daColuna) {
        const m = RE_INICIO_MACRO.exec(l.t);
        if (m) {
          if (atual) eventos.push(atual);
          const feriado = /^FERIADO/.test(m[1]);
          atual = { data, hora: feriado ? null : horaDe(m[1]), pais, tipo: 'macro', titulo: '', fonte: m[3] || null, feriado };
        } else if (atual) atual.titulo += ` ${l.t}`;
      }
      if (atual) eventos.push(atual);
    } else {
      let quando = null; let paisDaVez = pais;
      for (const l of daColuna) {
        if (RE_QUANDO_BALANCO.test(l.t)) { quando = l.t.toLowerCase(); continue; }
        if (/^EUA$/.test(l.t)) { paisDaVez = 'US'; continue; }
        if (/^BRASIL$/.test(l.t)) { paisDaVez = 'BR'; continue; }
        eventos.push({ data, hora: quando, pais: paisDaVez, tipo: 'balanco', titulo: l.t });
      }
    }
  }
  return eventos;
}

/** Layout de linhas (até a semana de 02/11/2026): "SEG 02" à esquerda e os eventos separados por •. */
function lerLinhas(linhas, { base, pais }, segunda) {
  const rotulos = linhas.filter((l) => l.x < 130 && /^(SEG|TER|QUA|QUI|SEX) \d{1,2}$/.test(l.t)).sort((a, b) => a.y - b.y);
  const fim = Math.min(...linhas.filter((l) => /^Contexto:|^\*/.test(l.t)).map((l) => l.y), 1e9);
  const eventos = [];
  rotulos.forEach((r, i) => {
    const data = somar(segunda, DIAS.indexOf(r.t.slice(0, 3)));
    const ate = Math.min(rotulos[i + 1]?.y ?? fim, fim);
    const texto = linhas.filter((l) => l.x >= 140 && l.y >= r.y - 4 && l.y < ate - 4).sort((a, b) => a.y - b.y).map((l) => l.t).join(' ');
    for (let parte of texto.split(/\s+•\s+/)) {
      let paisDaVez = pais;
      const pre = /^EUA:\s*/.exec(parte);
      if (pre) { paisDaVez = 'US'; parte = parte.slice(pre[0].length); }
      const parenteses = /\(([^)]*)\)\*?\s*$/.exec(parte);
      const nota = parenteses?.[1] || '';
      const corpo = parenteses ? parte.slice(0, parenteses.index).trim() : parte.trim();
      if (base === 'macro') {
        const fonte = nota.split(',')[0].trim();
        eventos.push({ data, hora: horaDe(nota), pais: paisDaVez, tipo: 'macro', titulo: corpo + (/\*$/.test(parte) ? '*' : ''), fonte: fonte && !/\d/.test(fonte) ? fonte : null });
      } else {
        if (/fechad[ao]/i.test(corpo)) continue;
        const quando = /fechamento|abertura|manh[ãa]|tarde/i.test(nota) ? nota.toLowerCase() : null;
        for (const empresa of corpo.split(/,\s*|\s+e\s+/)) if (empresa.trim()) eventos.push({ data, hora: quando, pais: paisDaVez, tipo: 'balanco', titulo: empresa.trim() });
      }
    }
  });
  return eventos;
}

/** Linhas do PDF (de agenda-pdf.swift) → eventos da semana, em ordem de dia, país e hora. */
export function lerAgenda(linhas, segunda) {
  const eventos = [];
  for (const p of [...new Set(linhas.map((l) => l.p))]) {
    const daPagina = linhas.filter((l) => l.p === p);
    const tipo = tipoDaPagina(daPagina);
    if (!tipo) continue;
    const colunas = daPagina.some((l) => /^SEG$/.test(l.t));
    eventos.push(...(colunas ? lerColunas : lerLinhas)(daPagina, tipo, segunda));
  }
  return eventos.map((e) => {
    const { titulo, destaque, estimado } = limparTitulo(e.feriado ? `Feriado: ${e.titulo}` : e.titulo);
    const saida = { data: e.data, hora: e.hora, pais: e.pais, tipo: tipoDe(titulo, e.tipo), titulo };
    if (e.fonte) saida.fonte = e.fonte;
    if (destaque) saida.destaque = true;
    if (estimado) saida.estimado = true;
    return saida;
  }).filter((e) => e.titulo).sort((a, b) => (a.data + (a.hora || '99')).localeCompare(b.data + (b.hora || '99')));
}

export function linhasDoPdf(arquivo) {
  const pasta = path.join(os.tmpdir(), 'prisma-agenda');
  fs.mkdirSync(pasta, { recursive: true });
  const binario = path.join(pasta, 'agenda-pdf');
  const fonte = path.join(RAIZ, 'scripts/agenda-pdf.swift');
  if (!fs.existsSync(binario) || fs.statSync(binario).mtimeMs < fs.statSync(fonte).mtimeMs) {
    execFileSync('/usr/bin/swiftc', [fonte, '-o', binario], { stdio: 'inherit' });
  }
  return JSON.parse(execFileSync(binario, [arquivo], { maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8'));
}

function maisRecente(pasta) {
  const candidatos = fs.readdirSync(pasta).filter((n) => /^Agenda_Semanal_GTF_.*\.pdf$/i.test(n))
    .map((n) => ({ n, segunda: semanaDoArquivo(n) })).filter((x) => x.segunda)
    .sort((a, b) => b.segunda.localeCompare(a.segunda) || a.n.length - b.n.length);
  return candidatos[0] ? path.join(pasta, candidatos[0].n) : null;
}


// ------------------------------------------------------------------ janela e semanas

const PASTA = path.join(RAIZ, 'dados/agenda');
const PASTA_FONTES = path.join(PASTA, 'fontes');
const PASTA_PDF = path.join(PASTA, 'pdf');
export const SEMANAS_ANTES = 5;   // + a corrente = 6 semanas de histórico
export const SEMANAS_DEPOIS = 4;

/** Segunda-feira da semana de uma data ISO. */
export function segundaDe(dataIso) {
  const d = new Date(`${dataIso}T12:00:00Z`);
  return somar(dataIso, -((d.getUTCDay() + 6) % 7));
}

/** Segundas da janela publicada: 5 antes da corrente, a corrente e 4 depois. */
export function semanasDaJanela(hoje) {
  const seg = segundaDe(hoje);
  return Array.from({ length: SEMANAS_ANTES + 1 + SEMANAS_DEPOIS }, (_, i) => somar(seg, 7 * (i - SEMANAS_ANTES)));
}

/** Agrupa eventos por segunda-feira, só as semanas pedidas. */
export function porSemana(eventos, segundas) {
  const saida = Object.fromEntries(segundas.map((s) => [s, []]));
  for (const e of eventos) { const s = segundaDe(e.data); if (saida[s]) saida[s].push(e); }
  return saida;
}

/** Busca semanal: mais de 6 dias desde a última, ou segunda-feira sem busca no próprio dia. */
export function precisaBuscar(ultimaIso, hoje) {
  if (!ultimaIso) return true;
  const ultimoDia = ultimaIso.slice(0, 10);
  const dias = (Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${ultimoDia}T00:00:00Z`)) / 86400000;
  if (dias > 6) return true;
  return new Date(`${hoje}T12:00:00Z`).getUTCDay() === 1 && ultimoDia !== hoje;
}

const lerJson = (arq, padrao) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return padrao; } };
const gravarJson = (arq, obj) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, `${JSON.stringify(obj, null, 1)}\n`); };

// ------------------------------------------------------------------ busca

async function pegar(url, { tipo = 'texto', tempo = 60000, tentativas = 3 } = {}) {
  let ultimo;
  for (let t = 0; t < tentativas; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': F.UA }, signal: AbortSignal.timeout(tempo) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (tipo === 'json') return await r.json();
      if (tipo === 'bytes') return Buffer.from(await r.arrayBuffer());
      return await r.text();
    } catch (e) {
      ultimo = e;
      if (/HTTP 4\d\d/.test(e.message)) break;
      await new Promise((res) => setTimeout(res, 2000 * (t + 1)));
    }
  }
  throw ultimo;
}

const ddmmaaaa = (iso) => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
const ICS_BCB = (lista) => `https://www.bcb.gov.br/api/exportarics/sitebcb/agendaics?lista=${encodeURIComponent(lista)}`;

/**
 * Cada fonte devolve eventos ou lança. `reserva` (quando existe) entra no lugar da busca que falhou
 * E sem busca anterior para manter; com busca anterior, vale a anterior.
 */
function fontesOficiais({ de, ate }) {
  return {
    ibge: { nome: 'IBGE', buscar: async () => F.lerIbge(await pegar(`https://servicodados.ibge.gov.br/api/v3/calendario/?de=${ddmmaaaa(de)}&ate=${ddmmaaaa(ate)}&qtd=1000`, { tipo: 'json' })) },
    copom: { nome: 'BCB Copom', buscar: async () => F.lerCopomReunioes(await pegar(ICS_BCB('Reuniões do Copom'))), reserva: () => F.copomPelaReserva().filter((e) => e.titulo === 'Decisão do Copom') },
    'copom-atas': { nome: 'BCB atas do Copom', buscar: async () => F.lerCopomAtas(await pegar(ICS_BCB('Atas e Comunicados do Copom'))), reserva: () => F.copomPelaReserva().filter((e) => e.titulo === 'Ata do Copom') },
    focus: { nome: 'BCB Focus', buscar: async () => F.lerFocus(await pegar(ICS_BCB('Focus'))), reserva: () => F.focusPelaRegra(de, ate) },
    ibcbr: { nome: 'BCB IBC-Br', buscar: async () => F.lerIbcBr(await pegar(ICS_BCB('Índice de atividade econômica (IBC-Br)'))) },
    fomc: { nome: 'Fed FOMC', buscar: async () => F.lerFomc(await pegar('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')), reserva: () => F.fomcPelaReserva() },
    'jackson-hole': { nome: 'KC Fed Jackson Hole', buscar: async () => F.jacksonHole() },
    bls: {
      nome: 'BLS (calendário do FRED)',
      buscar: async () => {
        const saida = [];
        for (const rid of Object.keys(F.FRED_RELEASES)) saida.push(...F.lerFredCalendario(await pegar(`https://fred.stlouisfed.org/releases/calendar?rid=${rid}&vs=${de}&ve=${ate}`)));
        if (!saida.length) throw new Error('calendário do FRED sem CPI, PPI nem payroll: o desenho da página mudou?');
        return saida;
      },
    },
    bea: { nome: 'BEA', buscar: async () => F.lerBea(await pegar('https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics')) },
    cvm: { nome: 'CVM calendários de eventos', buscar: () => balancosDaCvm({ de, ate }) },
    nasdaq: { nome: 'Nasdaq balanços lá fora', buscar: () => balancosLaFora({ de, ate }) },
  };
}

// ------------------------------------------------------------------ balanços lá fora (Nasdaq)

/**
 * As companhias lá fora da agenda: as dos BDRs com liquidez média de 2 meses de R$ 1 mi/dia (o corte das daqui), pelo
 * código lá fora de cache/bdrs-sec.json (`tickerEua`). Código de lá com dois BDRs fica com o mais negociado. Map do
 * código lá fora para { ticker: o BDR, nome, prefixo, liquidez } (nome do site: app/js/nomes.js).
 */
export function coberturaLaFora() {
  const universo = lerJson(path.join(RAIZ, 'cache/universo.json'), { empresas: {} });
  const sec = lerJson(path.join(RAIZ, 'cache/bdrs-sec.json'), { bdrs: {} });
  const mapa = new Map();
  for (const l of Object.values(universo.empresas || {})) {
    if (l.tipo !== 'bdr' || !(l.liquidez >= 1_000_000)) continue;
    const us = sec.bdrs?.[l.ticker]?.tickerEua;
    if (!us) continue;
    const antes = mapa.get(us);
    if (antes && antes.liquidez >= l.liquidez) continue;
    mapa.set(us, { ticker: l.ticker, prefixo: l.prefixo, nome: nomeDaEmpresa(l.ticker, l.nome), liquidez: l.liquidez });
  }
  return mapa;
}

async function balancosLaFora({ de, ate }) {
  const cobertura = coberturaLaFora();
  if (!cobertura.size) throw new Error('nenhum BDR na cobertura (cache/universo.json e cache/bdrs-sec.json)');
  const saida = [];
  let dias = 0; let falhas = 0;
  for (let d = de; d <= ate; d = somar(d, 1)) {
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (semana === 0 || semana === 6) continue;
    dias++;
    try { saida.push(...F.lerNasdaqBalancos(await pegar(`https://api.nasdaq.com/api/calendar/earnings?date=${d}`, { tipo: 'json', tempo: 30000, tentativas: 2 }), d, cobertura)); }
    catch { falhas++; }
    await new Promise((r) => setTimeout(r, 250));
  }
  // Metade dos dias sem resposta é a Nasdaq fora do ar, não semana sem balanço: fica a busca anterior.
  if (falhas > dias / 2) throw new Error(`${falhas} de ${dias} dias sem resposta da Nasdaq`);
  return saida;
}

// ------------------------------------------------------------------ CVM

/**
 * Cobertura do Prisma para balanços: ações e units do universo com liquidez média de 2 meses de
 * R$ 1 mi/dia (o mesmo corte dos rankings e do Guia) e todo papel das carteiras da casa na
 * composição mais recente. CNPJ pelo catálogo da B3 (cache/empresas-b3.json), com o zero à
 * esquerda completado (a B3 devolve 13 dígitos).
 */
export function coberturaDeBalancos() {
  const universo = lerJson(path.join(RAIZ, 'cache/universo.json'), { empresas: {} });
  const catalogo = lerJson(path.join(RAIZ, 'cache/empresas-b3.json'), { empresas: {} });
  const comp = lerJson(path.join(RAIZ, 'dados/gtf-composicoes.json'), { carteiras: {} });
  const daCasa = new Set();
  for (const datas of Object.values(comp.carteiras || {})) {
    const ultima = Object.keys(datas).sort().at(-1);
    for (const t of Object.keys(datas[ultima]?.pesos || {})) daCasa.add(t);
  }
  const cnpjDe = (x) => (x ? String(x).replace(/\D/g, '').padStart(14, '0') : null);
  const porPrefixo = new Map();
  for (const e of Object.values(universo.empresas || {})) {
    const casa = (e.tickers || [e.ticker]).some((t) => daCasa.has(t));
    const liquida = ['acao', 'unit'].includes(e.tipo) && e.liquidez >= 1_000_000;
    if (!casa && !liquida) continue;
    if (!['acao', 'unit'].includes(e.tipo)) continue;
    const cat = (catalogo.empresas || {})[e.prefixo] || {};
    const cnpj = cnpjDe(e.cnpj || cat.cnpj);
    if (!cnpj) continue;
    porPrefixo.set(e.prefixo, { prefixo: e.prefixo, ticker: e.ticker, nome: F.nomeDaEmpresa({ prefixo: e.prefixo, nome: e.nome, pregao: cat.pregao }), razao: e.razao || cat.razao, pregao: cat.pregao, cnpj, daCasa: casa });
  }
  return [...porPrefixo.values()];
}

function csvDoIpe(ano) {
  const pasta = path.join(os.tmpdir(), 'prisma-agenda', 'ipe');
  fs.mkdirSync(pasta, { recursive: true });
  return { pasta, zip: path.join(pasta, `ipe_cia_aberta_${ano}.zip`), csv: `ipe_cia_aberta_${ano}.csv` };
}

async function balancosDaCvm({ de, ate }) {
  const empresas = coberturaDeBalancos();
  if (!empresas.length) throw new Error('sem cobertura: cache/universo.json ou cache/empresas-b3.json ausente');
  const porCnpj = new Map(empresas.map((e) => [e.cnpj, e]));
  const lidos = lerJson(path.join(PASTA_FONTES, 'cvm.json'), {});
  const alvo = new Set([de.slice(0, 4), ate.slice(0, 4)]);
  const anoAtual = Number(hojeBrasilia().slice(0, 4));
  const zips = [];
  for (let a = Number(de.slice(0, 4)) - 1; a <= Math.min(Number(ate.slice(0, 4)), anoAtual); a++) zips.push(a);
  const escolhidos = new Map();
  for (const ano of zips) {
    const { zip, csv } = csvDoIpe(ano);
    let bytes;
    try { bytes = await pegar(`https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_${ano}.zip`, { tipo: 'bytes', tempo: 180000 }); }
    catch (e) { if (ano === anoAtual) throw e; console.log(`  CVM: zip do IPE ${ano} não veio (${e.message})`); continue; }
    fs.writeFileSync(zip, bytes);
    const texto = execFileSync('/usr/bin/unzip', ['-p', zip, csv], { maxBuffer: 256 * 1024 * 1024 }).toString('latin1');
    for (const doc of F.calendariosDoIpe(texto, new Set(porCnpj.keys()))) {
      if (!alvo.has(doc.ano)) continue;
      const k = `${doc.cnpj}|${doc.ano}`;
      const ant = escolhidos.get(k);
      if (!ant || doc.entrega > ant.entrega || (doc.entrega === ant.entrega && doc.versao > ant.versao)) escolhidos.set(k, doc);
    }
  }
  const eventos = [];
  let baixados = 0; let falhas = 0;
  for (const doc of escolhidos.values()) {
    const chave = `${doc.protocolo}-v${doc.versao}`;
    if (!lidos[chave]) {
      try {
        const arq = path.join(os.tmpdir(), 'prisma-agenda', 'cvm', `${chave}.pdf`);
        fs.mkdirSync(path.dirname(arq), { recursive: true });
        fs.writeFileSync(arq, await pegar(doc.link, { tipo: 'bytes', tempo: 60000, tentativas: 2 }));
        lidos[chave] = { cnpj: doc.cnpj, ano: doc.ano, entrega: doc.entrega, datas: F.lerCalendarioCvm(linhasDoPdf(arq)) };
        baixados++;
      } catch (e) {
        lidos[chave] = { cnpj: doc.cnpj, ano: doc.ano, entrega: doc.entrega, erro: String(e.message || e).slice(0, 200) };
        falhas++;
      }
    }
    const l = lidos[chave];
    if (l.datas) eventos.push(...F.eventosDoCalendario(l.datas, { ano: doc.ano, ...porCnpj.get(doc.cnpj) }));
  }
  const docs = escolhidos.size;
  const comCalendario = new Set([...escolhidos.values()].map((d) => d.cnpj)).size;
  // Só ficam as versões em uso: a versão substituída não volta a ser lida.
  const usados = new Set([...escolhidos.values()].map((d) => `${d.protocolo}-v${d.versao}`));
  gravarJson(path.join(PASTA_FONTES, 'cvm.json'), Object.fromEntries(Object.entries(lidos).filter(([k]) => usados.has(k))));
  console.log(`  CVM: ${empresas.length} empresas na cobertura, ${comCalendario} com calendário (${docs} documentos), ${baixados} baixados agora, ${falhas} ilegíveis`);
  return eventos;
}

// ------------------------------------------------------------------ montagem

/**
 * `so`: só estas fontes (as outras ficam como na busca anterior, e o carimbo `buscadoEm` da busca semanal não muda, senão
 * a semanal seria pulada). É o caminho diário dos balanços lá fora, cujas datas a Nasdaq vai confirmando ao longo da semana.
 */
async function buscarTudo({ de, ate, anterior, so = null }) {
  const fontes = fontesOficiais({ de, ate });
  const parcial = !!(so && anterior);
  const saida = parcial
    ? { ...anterior, parcialEm: new Date().toISOString(), fontes: { ...(anterior.fontes || {}) } }
    : { buscadoEm: new Date().toISOString(), janela: { de, ate }, fontes: {} };
  const falhas = [];
  for (const [id, f] of Object.entries(fontes)) {
    if (parcial && !so.includes(id)) continue;
    const antes = anterior?.fontes?.[id];
    try {
      const eventos = (await f.buscar()).filter((e) => e.data >= de && e.data <= ate);
      saida.fontes[id] = { nome: f.nome, ok: true, buscadoEm: new Date().toISOString(), eventos };
      console.log(`  ${f.nome}: ${eventos.length} eventos`);
    } catch (e) {
      const erro = String(e.message || e).slice(0, 300);
      falhas.push(f.nome);
      if (antes?.eventos?.length) saida.fontes[id] = { ...antes, ok: false, erro, falhouEm: new Date().toISOString() };
      else saida.fontes[id] = { nome: f.nome, ok: false, erro, eventos: f.reserva ? f.reserva().filter((e) => e.data >= de && e.data <= ate) : [], reserva: Boolean(f.reserva) };
      console.log(`  ${f.nome}: FALHOU (${erro})${antes?.eventos?.length ? ', mantidos os eventos da busca anterior' : f.reserva ? ', usada a tabela de reserva' : ''}`);
    }
  }
  return { oficial: saida, falhas };
}

/** Semanas montadas: oficial da janela + PDF de cada semana, sem repetir. */
export function montarSemanas({ oficial, pdfs, segundas, empresas }) {
  // O nome do balanço é refeito aqui, e não na busca: corrigir a tabela de nomes vale na hora.
  const porTicker = new Map(empresas.map((e) => [e.ticker, e]));
  const todos = Object.values(oficial?.fontes || {}).flatMap((f) => f.eventos || [])
    .map((e) => (e.tipo === 'balanco' && porTicker.has(e.ticker) ? { ...e, titulo: porTicker.get(e.ticker).nome } : e));
  const semanas = porSemana(todos, segundas);
  for (const s of segundas) semanas[s] = F.juntarSemana(semanas[s], pdfs[s] || [], empresas);
  return semanas;
}

/** Reescreve o pacote da Vercel com as semanas da janela gravadas em dados/agenda/. */
export function publicarPacote({ hoje = hojeBrasilia() } = {}) {
  const segundas = new Set(semanasDaJanela(hoje));
  const arquivos = fs.readdirSync(PASTA).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n) && segundas.has(n.slice(0, 10))).sort();
  const dados = Object.fromEntries(arquivos.map((n) => [n.slice(0, 10), JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8'))]));
  const corpo = `// Gerado por scripts/agenda.mjs a partir de dados/agenda/ (que não sobe no deploy). Não editar à mão.\nexport const AGENDA = JSON.parse(${JSON.stringify(JSON.stringify(dados))});\n`;
  fs.writeFileSync(path.join(RAIZ, 'api/_agenda-dados.js'), corpo);
  return arquivos.length;
}

function hojeBrasilia() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** PDF do Research: o mais novo de ~/Downloads, lido só se mudou desde a última leitura. */
function lerPdfNovo(arquivo, { conferir }) {
  const segunda = semanaDoArquivo(path.basename(arquivo));
  if (!segunda) { console.log(`  PDF: não reconheci a semana no nome ${path.basename(arquivo)}`); return null; }
  const destino = path.join(PASTA_PDF, `${segunda}.json`);
  const marca = `${path.basename(arquivo)}|${Math.round(fs.statSync(arquivo).mtimeMs)}`;
  const atual = lerJson(destino, null);
  if (atual && atual.origem === marca) return null;
  const eventos = lerAgenda(linhasDoPdf(arquivo), segunda);
  if (!eventos.length) { console.log(`  PDF ${path.basename(arquivo)}: nenhum evento lido (o desenho mudou?)`); return null; }
  console.log(`  PDF ${path.basename(arquivo)}: semana de ${segunda}, ${eventos.length} eventos`);
  if (!conferir) gravarJson(destino, { origem: marca, eventos });
  return { segunda, eventos };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const conferir = args.includes('--conferir');
  const forcar = args.includes('--forcar');
  const hoje = (args.find((a) => a.startsWith('--hoje=')) || '').slice(7) || hojeBrasilia();
  const segundas = semanasDaJanela(hoje);
  const de = segundas[0]; const ate = somar(segundas.at(-1), 6);
  const resumo = [];

  const arqOficial = path.join(PASTA_FONTES, 'oficial.json');
  let oficial = lerJson(arqOficial, null);
  // `--fonte=nasdaq` (lista separada por vírgula) busca só essas fontes agora.
  const so = (args.find((a) => a.startsWith('--fonte=')) || '').slice(8).split(',').map((x) => x.trim()).filter(Boolean);
  if (!so.length && (forcar || precisaBuscar(oficial?.buscadoEm, hoje))) {
    console.log(`${new Date().toISOString()} busca das fontes oficiais, ${de} a ${ate}`);
    const r = await buscarTudo({ de, ate, anterior: oficial });
    oficial = r.oficial;
    if (!conferir) gravarJson(arqOficial, oficial);
    resumo.push(r.falhas.length ? `fontes buscadas, falharam: ${r.falhas.join(', ')}` : 'fontes oficiais buscadas');
  } else if (oficial) {
    // Fora da busca semanal, os balanços lá fora são buscados todo dia (a Nasdaq vai marcando as datas na semana).
    const fontesDoDia = so.length ? so : ['nasdaq'];
    console.log(`${new Date().toISOString()} busca de ${fontesDoDia.join(', ')}, ${de} a ${ate}`);
    const r = await buscarTudo({ de, ate, anterior: oficial, so: fontesDoDia });
    oficial = r.oficial;
    if (!conferir) gravarJson(arqOficial, oficial);
    resumo.push(`sem busca semanal (última em ${oficial.buscadoEm.slice(0, 10)}); ${fontesDoDia.join(', ')} ${r.falhas.length ? 'falhou' : 'buscada'}`);
  } else {
    resumo.push('sem busca anterior: rode com --forcar');
  }

  if (!args.includes('--sem-pdf')) {
    const escolhido = (args.find((a) => a.startsWith('--pdf=')) || '').slice(6) || maisRecente(path.join(os.homedir(), 'Downloads'));
    if (escolhido) {
      try { const p = lerPdfNovo(escolhido, { conferir }); if (p) resumo.push(`PDF da semana de ${p.segunda} lido`); }
      catch (e) { console.log(`  PDF: leitura falhou (${e.message})`); resumo.push('PDF não lido'); }
    }
  }

  const pdfs = {};
  for (const s of segundas) { const p = lerJson(path.join(PASTA_PDF, `${s}.json`), null); if (p?.eventos) pdfs[s] = p.eventos; }
  // As companhias lá fora entram na lista de empresas: o balanço delas no PDF do Research junta com o da Nasdaq.
  const laFora = [...coberturaLaFora().values()].map((x) => ({ ticker: x.ticker, prefixo: x.prefixo, nome: x.nome }));
  const semanas = montarSemanas({ oficial, pdfs, segundas, empresas: [...coberturaDeBalancos(), ...laFora] });
  for (const [s, eventos] of Object.entries(semanas)) {
    console.log(`  semana de ${s}: ${eventos.length} eventos${pdfs[s] ? ' (com PDF)' : ''}`);
    if (conferir) for (const e of eventos) console.log(`    ${e.data} ${(e.hora || '-').padEnd(18)} ${e.pais} ${e.tipo.padEnd(13)} ${e.titulo}${e.fonte ? ` [${e.fonte}]` : ''}`);
    else gravarJson(path.join(PASTA, `${s}.json`), eventos);
  }
  if (!conferir) resumo.push(`pacote com ${publicarPacote({ hoje })} semanas`);
  console.log(`resumo: ${resumo.join('; ')}`);
}
