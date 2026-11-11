// Agenda da semana: lê o PDF que o Research produz (Agenda_Semanal_GTF_<dd-dd><Mmm>_<aaaa>.pdf) e
// grava os eventos em dados/agenda/<segunda>.json, mais o pacote api/_agenda-dados.js que a Vercel lê
// (dados/ não sobe no deploy).
//
//   node scripts/agenda.mjs                  o PDF mais recente de ~/Downloads
//   node scripts/agenda.mjs caminho.pdf      um arquivo específico
//   node scripts/agenda.mjs --conferir       mostra o que leu e não grava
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

function linhasDoPdf(arquivo) {
  const pasta = path.join(os.tmpdir(), 'prisma-agenda');
  fs.mkdirSync(pasta, { recursive: true });
  const binario = path.join(pasta, 'agenda-pdf');
  const fonte = path.join(RAIZ, 'scripts/agenda-pdf.swift');
  if (!fs.existsSync(binario) || fs.statSync(binario).mtimeMs < fs.statSync(fonte).mtimeMs) {
    execFileSync('/usr/bin/swiftc', [fonte, '-o', binario], { stdio: 'inherit' });
  }
  return JSON.parse(execFileSync(binario, [arquivo], { maxBuffer: 32 * 1024 * 1024 }).toString('utf8'));
}

function maisRecente(pasta) {
  const candidatos = fs.readdirSync(pasta).filter((n) => /^Agenda_Semanal_GTF_.*\.pdf$/i.test(n))
    .map((n) => ({ n, segunda: semanaDoArquivo(n) })).filter((x) => x.segunda)
    .sort((a, b) => b.segunda.localeCompare(a.segunda) || a.n.length - b.n.length);
  return candidatos[0] ? path.join(pasta, candidatos[0].n) : null;
}

/** Reescreve o pacote da Vercel com as últimas semanas gravadas em dados/agenda/. */
export function publicarPacote({ semanas = 6 } = {}) {
  const pasta = path.join(RAIZ, 'dados/agenda');
  const arquivos = fs.readdirSync(pasta).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(-semanas);
  const dados = Object.fromEntries(arquivos.map((n) => [n.slice(0, 10), JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8'))]));
  const corpo = `// Gerado por scripts/agenda.mjs a partir de dados/agenda/ (que não sobe no deploy). Não editar à mão.\nexport const AGENDA = JSON.parse(${JSON.stringify(JSON.stringify(dados))});\n`;
  fs.writeFileSync(path.join(RAIZ, 'api/_agenda-dados.js'), corpo);
  return arquivos.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const conferir = args.includes('--conferir');
  const arquivo = args.find((a) => !a.startsWith('--')) || maisRecente(path.join(os.homedir(), 'Downloads'));
  if (!arquivo) { console.error('Nenhum Agenda_Semanal_GTF_*.pdf em ~/Downloads.'); process.exit(1); }
  const segunda = semanaDoArquivo(path.basename(arquivo));
  if (!segunda) { console.error(`Não reconheci a semana no nome: ${path.basename(arquivo)}`); process.exit(1); }
  const eventos = lerAgenda(linhasDoPdf(arquivo), segunda);
  if (!eventos.length) { console.error('Nenhum evento lido: o desenho do PDF mudou?'); process.exit(1); }
  console.log(`${path.basename(arquivo)}: semana de ${segunda}, ${eventos.length} eventos`);
  for (const e of eventos) console.log(`  ${e.data} ${(e.hora || '-').padEnd(18)} ${e.pais} ${e.tipo.padEnd(13)} ${e.titulo}`);
  if (conferir) process.exit(0);
  const destino = path.join(RAIZ, 'dados/agenda', `${segunda}.json`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, `${JSON.stringify(eventos, null, 1)}\n`);
  const n = publicarPacote();
  console.log(`Gravado ${path.relative(RAIZ, destino)} e api/_agenda-dados.js (${n} semanas).`);
}
