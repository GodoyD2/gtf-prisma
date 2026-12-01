#!/usr/bin/env node
// Carta Macro da BW de ponta a ponta, sem apertar botão: lê a reunião do Comitê que o Apps Script copiou para o Drive,
// escolhe o painel com o fechamento do mês, gera a carta pelo mesmo caminho do botão "Gerar carta" da tela e imprime o
// PDF para a equipe conferir. NUNCA publica: publicar continua sendo um clique na tela, depois da conferência.
//
//   node scripts/bw-auto.mjs                       mostra o que faria e quanto custa, sem chamar a API (o padrão)
//   node scripts/bw-auto.mjs --autorizar           gera a carta (pago, cerca de US$ 2) e imprime o PDF
//   node scripts/bw-auto.mjs --pdf --mes=2026-12   só refaz o documento de uma edição que já existe (sem custo)
//
// Opções: --mes=AAAA-MM, --comite=AAAA-MM-DD, --pasta=<pasta das capturas>, --arquivo=<captura ou .docx> (repetível),
// --painel=<json>, --painel-velho, --sem-transcricao, --confirmar-fii=modelo|N --por="quem confirmou e como",
// --saida=<pasta>. Arquivos em cache/bw-auto/<mês>/: painel.json, carta.html, carta.md, carta.pdf, conferencia.json e
// sigilo.json. Regras puras em scripts/_bw-auto.mjs (testes em tests/bw-auto.test.mjs).
//
// Saída: 0 pronto; 2 parou esperando confirmação de score (D11); 3 pronto, mas há o que olhar antes de mandar (bloqueio
// na conferência, grupo faltando, nome ou assunto interno no texto, [VERIFICAR], PDF que não saiu); 1 erro.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  RE_MES, RE_DIA, nomeDoMes, diaBr, lerNomeDaCaptura, lerCaptura, escolherReuniao, insumosDaReuniao,
  participantesDaTranscricao, termosDeSigilo, lerListaPrivada, textoVisivel, varrerSigilo, contarVerificar,
  dataDosDados, dataAlvoDosDados, painelMaisNovo, htmlDaCarta,
} from './_bw-auto.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_DO_COMITE = 'Prisma · Comitê BW';
const LISTA_PRIVADA = path.join('dados', 'bw-privado', 'termos-sigilo.txt');

const AJUDA = `Carta Macro da BW de ponta a ponta.

  node scripts/bw-auto.mjs                       o que faria e quanto custa, sem chamar a API
  node scripts/bw-auto.mjs --autorizar           gera a carta (cerca de US$ 2) e imprime o PDF
  node scripts/bw-auto.mjs --pdf --mes=AAAA-MM   refaz só o documento de uma edição que já existe

  --mes=AAAA-MM            edição (padrão: a da reunião; comitê a partir do dia 15 faz a do mês seguinte)
  --comite=AAAA-MM-DD      reunião (padrão: a mais recente do Comitê da BW na pasta)
  --pasta=<pasta>          onde estão as capturas (padrão: "${PASTA_DO_COMITE}" no Google Drive do Mac)
  --arquivo=<arquivo>      captura ou .docx passado à mão (repetível); dispensa a pasta
  --painel=<json>          painel macro a usar (padrão: o de dado mais novo entre o do Mac e o publicado)
  --painel-velho           aceita painel anterior ao fechamento do mês
  --sem-transcricao        aceita só o resumo do Gemini quando a reunião não teve transcrição
  --confirmar-fii=modelo|N confirma o score de Fundos Imobiliários (precisa de --por)
  --por="quem e como"      quem confirmou, para o registro da edição
  --saida=<pasta>          onde gravar (padrão: cache/bw-auto/<mês>/)

Nunca publica: a publicação é na tela, depois da conferência.`;

class ErroDeUso extends Error {}
const erro = (msg) => Object.assign(new ErroDeUso(msg), { status: 400 });

const hora = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
const log = (m) => console.log(`[${hora()}] ${m}`);
const usd = (n) => `US$ ${Number(n || 0).toFixed(2).replace('.', ',')}`;
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ argumentos e ambiente

export function lerArgs(argv) {
  const o = { arquivos: [] };
  for (const a of argv) {
    if (a === '-h' || a === '--ajuda') o.ajuda = true;
    else if (a === '--autorizar') o.autorizar = true;
    else if (a === '--pdf') o.pdf = true;
    else if (a === '--painel-velho') o.painelVelho = true;
    else if (a === '--sem-transcricao') o.semTranscricao = true;
    else {
      const m = a.match(/^--([a-z-]+)=([\s\S]*)$/);
      if (!m) throw erro(`Opção desconhecida: ${a} (veja --ajuda).`);
      const [, k, v] = m;
      if (k === 'mes') o.mes = v;
      else if (k === 'comite') o.comite = v;
      else if (k === 'pasta') o.pasta = v;
      else if (k === 'arquivo') o.arquivos.push(v);
      else if (k === 'painel') o.painel = v;
      else if (k === 'confirmar-fii') o.confirmarFii = v;
      else if (k === 'por') o.por = v.trim();
      else if (k === 'saida') o.saida = v;
      else throw erro(`Opção desconhecida: --${k} (veja --ajuda).`);
    }
  }
  if (o.mes && !RE_MES.test(o.mes)) throw erro('--mes precisa ser AAAA-MM.');
  if (o.comite && !RE_DIA.test(o.comite)) throw erro('--comite precisa ser AAAA-MM-DD.');
  if (o.pdf && !o.mes) throw erro('--pdf precisa de --mes=AAAA-MM.');
  if (o.pdf && o.autorizar) throw erro('--pdf só refaz o documento: não junte com --autorizar.');
  if (o.confirmarFii !== undefined) {
    if (!/^(modelo|\d{1,3})$/.test(o.confirmarFii) || (o.confirmarFii !== 'modelo' && Number(o.confirmarFii) > 100)) throw erro('--confirmar-fii aceita "modelo" ou um score de 0 a 100.');
    if (!o.por) throw erro('--confirmar-fii precisa de --por="quem confirmou e como".');
  }
  return o;
}

/** A pasta principal do repositório (a que tem o .env.local), também quando o comando roda numa worktree. */
export function raizPrincipal() {
  try {
    const comum = execFileSync('git', ['-C', RAIZ, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return comum ? path.dirname(comum) : RAIZ;
  } catch { return RAIZ; }
}

/** O .env.local, sem passar por cima do que já está no ambiente e sem imprimir valor nenhum. */
export function carregarAmbiente(raizes) {
  const lidos = [];
  for (const r of [...new Set(raizes)]) {
    const arq = path.join(r, '.env.local');
    if (!fs.existsSync(arq)) continue;
    for (const linha of fs.readFileSync(arq, 'utf8').split(/\r?\n/)) {
      if (/^\s*#/.test(linha)) continue;
      const m = linha.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      let v = m[2];
      if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
    lidos.push(arq);
  }
  return lidos;
}

// ------------------------------------------------------------------ a reunião

function pastasDoComite(o) {
  if (o.pasta) return { pastas: [path.resolve(o.pasta)], descoberta: false };
  if (process.env.PRISMA_BW_CAPTURAS) return { pastas: process.env.PRISMA_BW_CAPTURAS.split(path.delimiter).filter(Boolean), descoberta: false };
  const base = path.join(os.homedir(), 'Library', 'CloudStorage');
  const pastas = [];
  let contas = [];
  try { contas = fs.readdirSync(base).filter((n) => n.startsWith('GoogleDrive-')); } catch { /* Mac sem Google Drive */ }
  const procurar = (dir) => {
    let nomes = [];
    try { nomes = fs.readdirSync(dir); } catch { return; }
    for (const n of nomes) if (n.normalize('NFC') === PASTA_DO_COMITE) pastas.push(path.join(dir, n));
  };
  for (const conta of contas) {
    for (const raiz of ['Meu Drive', 'My Drive']) procurar(path.join(base, conta, raiz));
    // Pasta compartilhada que entrou por atalho: o alvo mora em .shortcut-targets-by-id (nunca na .Encrypted).
    if (!pastas.length) {
      const alvos = path.join(base, conta, '.shortcut-targets-by-id');
      let ids = [];
      try { ids = fs.readdirSync(alvos); } catch { /* sem atalhos */ }
      for (const id of ids) procurar(path.join(alvos, id));
    }
  }
  return { pastas: [...new Set(pastas)], descoberta: true };
}

function driveAberto() {
  try { execFileSync('pgrep', ['-x', 'Google Drive'], { stdio: 'ignore' }); return true; } catch (e) { return e.status === 1 ? false : null; }
}

const motivoDeLeitura = (e) => (e?.code === 'EDEADLK' || e?.errno === -11 || /EDEADLK|error -11/.test(String(e?.message))
  ? 'o arquivo ainda não desceu do Drive (abra a pasta no Finder e rode de novo)'
  : e?.message || String(e));

function lerCapturasDaPasta(pastas) {
  const porNome = new Map();
  const falhas = [];
  for (const dir of pastas) {
    let nomes = [];
    try { nomes = fs.readdirSync(dir); } catch (e) { falhas.push({ nome: dir, motivo: motivoDeLeitura(e) }); continue; }
    for (const n of nomes) {
      const nome = n.normalize('NFC');
      if (!/\.txt$/i.test(nome)) continue;
      const arq = path.join(dir, n);
      let st;
      try { st = fs.statSync(arq); } catch (e) { falhas.push({ nome, motivo: motivoDeLeitura(e) }); continue; }
      if (!st.isFile()) continue;
      const ja = porNome.get(nome);
      if (ja && ja.mtime >= st.mtimeMs) continue;
      porNome.set(nome, { arq, nome, mtime: st.mtimeMs });
    }
  }
  const capturas = [];
  for (const x of porNome.values()) {
    try { capturas.push({ ...lerCaptura(fs.readFileSync(x.arq, 'utf8'), x.nome), arquivo: x.arq }); } catch (e) { falhas.push({ nome: x.nome, motivo: motivoDeLeitura(e) }); }
  }
  return { capturas, falhas };
}

async function lerArquivosPassados(arquivos, comite, textoDoDocx) {
  const capturas = [];
  for (const a of arquivos) {
    const arq = path.resolve(a);
    const nome = path.basename(arq).normalize('NFC');
    let buf;
    try { buf = fs.readFileSync(arq); } catch (e) { throw erro(`Não deu para ler ${nome}: ${motivoDeLeitura(e)}.`); }
    let texto = /\.docx$/i.test(nome) ? await textoDoDocx(buf) : buf.toString('utf8');
    const ehCaptura = Boolean(lerNomeDaCaptura(nome));
    // Arquivo com outro nome: o nome vira o título do documento original, de onde saem a data e o tipo.
    if (!ehCaptura) texto = `${nome}\n\n${texto}`;
    const c = lerCaptura(texto, ehCaptura ? nome : '');
    capturas.push({ ...c, nome, data: c.data || comite || null, arquivo: arq });
  }
  return capturas;
}

async function acharReuniao(o, textoDoDocx) {
  if (o.arquivos.length) {
    const capturas = await lerArquivosPassados(o.arquivos, o.comite, textoDoDocx);
    const datas = [...new Set(capturas.map((c) => c.data).filter(Boolean))].sort();
    const data = o.comite || datas[datas.length - 1] || null;
    if (!data) throw erro('Não deu para ler a data da reunião nos arquivos: passe --comite=AAAA-MM-DD.');
    const daReuniao = capturas.filter((c) => c.data === data);
    const ignoradas = capturas.filter((c) => c.data !== data).map((c) => ({ nome: c.nome, motivo: `reunião de outra data (${diaBr(c.data)})` }));
    return { data, capturas: daReuniao, ignoradas, origem: 'arquivos passados à mão', falhas: [] };
  }
  const { pastas, descoberta } = pastasDoComite(o);
  if (!pastas.length) throw erro(`Não achei a pasta "${PASTA_DO_COMITE}" no Google Drive deste Mac. Confira se o Google Drive para Desktop está aberto e se a pasta está no Meu Drive, ou passe --pasta ou --arquivo.`);
  if (descoberta && driveAberto() === false) throw erro('O Google Drive para Desktop está fechado: a pasta mostraria a lista velha. Abra o app, espere sincronizar e rode de novo.');
  const { capturas, falhas } = lerCapturasDaPasta(pastas);
  const r = escolherReuniao(capturas, o.comite || null);
  if (!r.data) {
    const quais = r.datas.length ? ` Reuniões da BW na pasta: ${r.datas.map(diaBr).join(', ')}.` : '';
    throw erro(o.comite ? `Não há reunião do Comitê da BW em ${diaBr(o.comite)} na pasta.${quais}` : `Não há reunião do Comitê da BW na pasta.${quais}`);
  }
  // Arquivo que não desceu do Drive e pode ser desta reunião (ou de uma mais nova): melhor parar do que gerar sem ele.
  const arriscadas = falhas.filter((f) => { const d = lerNomeDaCaptura(f.nome)?.data; return !d || d >= r.data; });
  if (arriscadas.length) throw erro(`Não deu para ler ${arriscadas.map((f) => `"${f.nome}" (${f.motivo})`).join('; ')}.`);
  return { data: r.data, capturas: r.capturas, ignoradas: r.ignoradas, origem: pastas.join(' e '), falhas };
}

// ------------------------------------------------------------------ painel

// O painel diz "Cálculo Prisma" nas fontes das contas da casa: na carta da BW, a conta é da BW.
const ROTULOS_DA_CASA = [[/Cálculo Prisma/g, 'Cálculo Brazil Wealth'], [/arquivo do Prisma/g, 'arquivo da Brazil Wealth'], [/universo do Prisma/g, 'universo da Brazil Wealth']];
function rotulosDaCasa(x) {
  if (typeof x === 'string') return ROTULOS_DA_CASA.reduce((s, [re, novo]) => s.replace(re, novo), x);
  if (Array.isArray(x)) return x.map(rotulosDaCasa);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rotulosDaCasa(v)]));
  return x;
}

const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };

async function escolherPainel(o, mes, principal, lerRegistro) {
  const alvo = dataAlvoDosDados(mes);
  let candidatos = [];
  if (o.painel) candidatos.push({ painel: lerJson(path.resolve(o.painel)), origem: path.resolve(o.painel) });
  else {
    for (const r of [...new Set([principal, RAIZ])]) {
      const arq = path.join(r, 'cache', 'bw-macro.json');
      if (fs.existsSync(arq)) candidatos.push({ painel: lerJson(arq), origem: arq });
    }
    try {
      const pub = await lerRegistro('bw:macro');
      if (pub?.payload) candidatos.push({ painel: { ...pub.payload, publicadoEm: pub.atualizado_em }, origem: 'painel publicado (Supabase)' });
    } catch (e) { log(`painel publicado sem leitura (${e.message}); seguem os do Mac`); }
  }
  candidatos = candidatos.filter((c) => c.painel);
  if (!candidatos.length) throw erro(o.painel ? `Não deu para ler o painel ${o.painel}.` : 'Nenhum painel macro à mão: rode node scripts/bw-macro.mjs --publicar.');
  const doAlvo = candidatos.filter((c) => dataDosDados(c.painel) === alvo);
  const escolhido = painelMaisNovo(doAlvo.length ? doAlvo : candidatos);
  if (!escolhido) throw erro('O painel macro não diz de que data são os números.');
  const dd = dataDosDados(escolhido.painel);
  if (dd < alvo && !o.painelVelho) {
    throw erro(`O painel mais novo é de ${diaBr(dd)} e a carta de ${nomeDoMes(mes)} sai com o fechamento de ${diaBr(alvo)}. `
      + `Atualize com: node scripts/bw-anbima-arquivo.mjs && node scripts/bw-macro.mjs --publicar (ou rode com --painel-velho).`);
  }
  const painel = rotulosDaCasa(structuredClone(escolhido.painel));
  // Rodado depois das 21h, o coletor carimbava o dia seguinte (relógio em UTC): a referência não passa da data dos dados.
  if (painel.referencia && painel.referencia > dd) painel.referencia = dd;
  return { painel, origem: escolhido.origem, dataDados: dd, alvo, todos: candidatos.map((c) => ({ origem: c.origem, data: dataDosDados(c.painel) })) };
}

// ------------------------------------------------------------------ documento

export function acharChrome() {
  const fixos = [process.env.CHROME, process.env.PRISMA_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/opt/pw-browsers/chromium'].filter(Boolean);
  for (const c of fixos) { try { if (fs.statSync(c).isFile()) return c; } catch { /* segue */ } }
  for (const n of ['google-chrome', 'chromium', 'chromium-browser']) {
    try { const p = execFileSync('which', [n], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (p) return p; } catch { /* segue */ }
  }
  return null;
}

export function imprimir(chrome, htmlArq, pdfArq) {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-chrome-'));
  const tmp = path.join(perfil, 'carta.pdf');
  try {
    execFileSync(chrome, ['--headless', '--disable-gpu', '--no-pdf-header-footer', '--print-to-pdf-no-header', '--no-sandbox', `--user-data-dir=${perfil}`,
      '--virtual-time-budget=10000', `--print-to-pdf=${tmp}`, pathToFileURL(htmlArq).href], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
    const buf = fs.readFileSync(tmp);
    if (buf.length < 10000 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('o Chrome não devolveu um PDF');
    fs.writeFileSync(pdfArq, buf);
    const txt = buf.toString('latin1');
    const paginas = Math.max(0, ...[...txt.matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1])));
    return { ok: true, paginas, bytes: buf.length, fontes: { Archivo: /Archivo/.test(txt), Fraunces: /Fraunces/.test(txt) } };
  } catch (e) {
    return { ok: false, motivo: e.message.split('\n')[0] };
  } finally {
    fs.rmSync(perfil, { recursive: true, force: true });
  }
}

async function documentar(mes, saida, principal) {
  const { cartaParaDocumento, verificar, cartaEmMarkdown } = await import('../api/_bw-carta.js');
  const doc = await cartaParaDocumento(mes);
  const v = verificar(doc.carta, doc.grupos);
  // O módulo do documento é do navegador: no carregamento ele procura o document, que aqui não existe.
  const tinhaDocument = 'document' in globalThis;
  if (!tinhaDocument) globalThis.document = { addEventListener() {}, getElementById() { return null; } };
  let html;
  try {
    const m = await import('../app/js/bw-documento.js');
    const css = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'bw-documento.css'), 'utf8');
    html = htmlDaCarta(doc, { documentoDaCarta: m.documentoDaCarta, rodapeDaCarta: m.rodapeDaCarta, paginasNomeadas: m.paginasNomeadas, PAGINA_ESCURA: m.PAGINA_ESCURA, css, titulo: `Carta Macro Brazil Wealth - ${maiuscula(nomeDoMes(mes))}` });
  } finally {
    if (!tinhaDocument) delete globalThis.document;
  }
  const arqHtml = path.join(saida, 'carta.html');
  fs.writeFileSync(arqHtml, html);
  fs.writeFileSync(path.join(saida, 'carta.md'), cartaEmMarkdown(doc.carta, doc.grupos));
  fs.writeFileSync(path.join(saida, 'conferencia.json'), JSON.stringify({ mes, resumo: v.resumo, gruposFaltando: v.gruposFaltando, podePublicar: v.podePublicar, pendentesRevisar: v.pendentesRevisar, bloqueados: (v.itens || []).filter((i) => i.estado === 'bloqueado' || i.status === 'bloqueado') }, null, 2));

  // Sigilo: o que o cliente lê não pode ter quem falou na reunião, nem nome de cliente, nem assunto da casa.
  const participantes = participantesDaTranscricao(doc.carta.transcricao?.texto || '');
  const extras = [...new Set([RAIZ, principal])].flatMap((r) => { const arq = path.join(r, LISTA_PRIVADA); return fs.existsSync(arq) ? lerListaPrivada(fs.readFileSync(arq, 'utf8')) : []; });
  const texto = textoVisivel(html);
  const achados = varrerSigilo(texto, termosDeSigilo({ participantes, extras }));
  const verificarMarcas = contarVerificar(texto);
  fs.writeFileSync(path.join(saida, 'sigilo.json'), JSON.stringify({ mes, participantes: participantes.length, listaPrivada: extras.length, achados }, null, 2));

  let pdf = { ok: false, motivo: 'impressão desligada (PRISMA_BW_SEM_PDF=1)' };
  if (process.env.PRISMA_BW_SEM_PDF !== '1') {
    const chrome = acharChrome();
    pdf = chrome ? imprimir(chrome, arqHtml, path.join(saida, 'carta.pdf')) : { ok: false, motivo: 'Chrome não encontrado' };
  }
  return { mes, saida, v, achados, participantes: participantes.length, listaPrivada: extras.length, verificarMarcas, pdf, status: doc.carta.status };
}

function relatarDocumento(r) {
  const alertas = [];
  console.log('');
  console.log(`Carta de ${nomeDoMes(r.mes)} (${r.status || 'sem status'}), arquivos em ${r.saida}`);
  const res = r.v.resumo || {};
  console.log(`  conferência dos números: ${res.ok ?? 0} conferidos, ${res.revisar ?? 0} para revisar, ${res.bloqueado ?? 0} bloqueados`);
  if (res.bloqueado) alertas.push(`${res.bloqueado} número(s) bloqueado(s) na conferência`);
  if (r.v.gruposFaltando?.length) { console.log(`  partes faltando: ${r.v.gruposFaltando.join(', ')}`); alertas.push('parte da carta não foi redigida'); }
  const altas = r.achados.filter((a) => a.severidade === 'alta');
  const revisar = r.achados.filter((a) => a.severidade !== 'alta');
  console.log(`  sigilo: ${r.participantes} participante(s) da reunião e ${r.listaPrivada} termo(s) da lista privada conferidos; ${altas.length} achado(s) grave(s), ${revisar.length} para olhar`);
  for (const a of r.achados.slice(0, 12)) console.log(`    [${a.severidade}] "${a.termo}" (${a.origem}) ${a.ocorrencias}x: ${a.trechos[0] || ''}`);
  if (altas.length) alertas.push('nome ou assunto interno no texto da carta');
  if (r.verificarMarcas) { console.log(`  [VERIFICAR] no texto: ${r.verificarMarcas}`); alertas.push('marcas [VERIFICAR] no texto'); }
  if (r.pdf.ok) {
    const semFonte = Object.entries(r.pdf.fontes).filter(([, ok]) => !ok).map(([f]) => f);
    console.log(`  PDF: ${path.join(r.saida, 'carta.pdf')} (${r.pdf.paginas} páginas, ${Math.round(r.pdf.bytes / 1024)} KB)${semFonte.length ? `; fontes não confirmadas no arquivo: ${semFonte.join(', ')}` : ''}`);
    if (semFonte.length) alertas.push(`fontes não confirmadas no PDF (${semFonte.join(', ')})`);
  } else {
    console.log(`  PDF não saiu: ${r.pdf.motivo}`);
    if (process.env.PRISMA_BW_SEM_PDF !== '1') alertas.push('o PDF não saiu');
  }
  console.log(alertas.length ? `\nPronta, com o que olhar antes de mandar: ${alertas.join('; ')}.` : '\nPronta para a conferência da equipe. Publicar é na tela.');
  return alertas.length ? 3 : 0;
}

// ------------------------------------------------------------------ o comando

export async function principal(argv) {
  const o = lerArgs(argv);
  if (o.ajuda) { console.log(AJUDA); return 0; }
  const raizPrinc = raizPrincipal();
  carregarAmbiente([RAIZ, raizPrinc]);
  process.env.PRISMA_CLAUDE_TEMPO_MS ||= '420000';
  const bw = await import('../api/_bw-carta.js');
  const { lerRegistro } = await import('../api/_bw-registros.js');

  if (o.pdf) {
    const saida = path.resolve(o.saida || path.join(RAIZ, 'cache', 'bw-auto', o.mes));
    fs.mkdirSync(saida, { recursive: true });
    return relatarDocumento(await documentar(o.mes, saida, raizPrinc));
  }

  const reuniao = await acharReuniao(o, bw.textoDoDocx);
  const insumos = insumosDaReuniao(reuniao.capturas, { semTranscricao: Boolean(o.semTranscricao) });
  const mes = o.mes || bw.mesDaEdicao(reuniao.data);
  const saida = path.resolve(o.saida || path.join(RAIZ, 'cache', 'bw-auto', mes));
  fs.mkdirSync(saida, { recursive: true });

  const participantes = participantesDaTranscricao(insumos.transcricao.texto);
  console.log(`Reunião do Comitê da BW de ${diaBr(reuniao.data)}, carta de ${nomeDoMes(mes)}`);
  console.log(`  capturas: ${reuniao.capturas.map((c) => c.nome).join('; ')}`);
  console.log(`  transcrição: ${insumos.transcricao.nome} (${insumos.transcricao.texto.length.toLocaleString('pt-BR')} caracteres, ${participantes.length} participante(s))`);
  console.log(`  notas: ${insumos.notas ? `${insumos.notas.length.toLocaleString('pt-BR')} caracteres` : 'nenhuma'}`);
  for (const a of insumos.avisos) console.log(`  aviso: ${a}`);
  for (const i of reuniao.ignoradas) console.log(`  fora: ${i.nome} (${i.motivo})`);

  const existente = await lerRegistro(`bw:carta:${mes}`);
  const estado = existente?.payload?.status || null;
  if (estado === 'publicada') {
    console.log(`\nA carta de ${nomeDoMes(mes)} já está publicada: nada a gerar. Para refazer só o documento, rode com --pdf --mes=${mes}.`);
    return 0;
  }
  const painelDaEdicao = existente?.payload?.painel ? dataDosDados(existente.payload.painel) : null;
  console.log(`  edição: ${existente ? `já existe (${estado || 'rascunho'}, painel de ${diaBr(painelDaEdicao)}); retoma de onde parou` : 'nova'}`);

  const p = await escolherPainel(o, mes, raizPrinc, lerRegistro);
  console.log(`  painel: ${p.origem}, dados de ${diaBr(p.dataDados)} (a carta pede ${diaBr(p.alvo)})`);
  if (existente && painelDaEdicao && painelDaEdicao < p.alvo && !o.painelVelho) {
    throw erro(`A edição de ${nomeDoMes(mes)} foi criada com o painel de ${diaBr(painelDaEdicao)}, antes do fechamento de ${diaBr(p.alvo)}. Apague o rascunho na tela e rode de novo, ou rode com --painel-velho.`);
  }
  const arqPainel = path.join(saida, 'painel.json');
  fs.writeFileSync(arqPainel, JSON.stringify(p.painel));
  process.env.PRISMA_BW_PAINEL = arqPainel;

  if (!o.autorizar) {
    console.log('\nCusto: cerca de US$ 2 (pesquisa, proposta, seis partes e a correção); a trava para em US$ 5 por edição.');
    try {
      const { resumoDoUso } = await import('../api/_ia-limite.js');
      const u = await resumoDoUso();
      if (Number.isFinite(Number(u?.gastoMes))) console.log(`IA de tudo no mês (${u.mes}): ${usd(u.gastoMes)} até agora.`);
    } catch { /* sem leitura do uso: o limitador confere de novo na hora */ }
    console.log(`\nNada foi gasto. Para gerar: node scripts/bw-auto.mjs --autorizar${o.mes ? ` --mes=${o.mes}` : ''}${o.comite ? ` --comite=${o.comite}` : ''}`);
    return 0;
  }

  const { temChave } = await import('../api/_claude.js');
  if (!temChave()) throw erro('Falta a ANTHROPIC_API_KEY no .env.local.');
  if (!process.env.PRISMA_BW_ARQUIVO && !(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)) throw erro('Falta o Supabase no .env.local (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY): a carta mora lá.');

  const gerar = () => bw.gerarCartaAutomatica({ comite: reuniao.data, mes, transcricao: insumos.transcricao, notas: insumos.notas, publicarSePuder: false, log });
  log(`gerando a carta de ${nomeDoMes(mes)}`);
  let r = await gerar();
  if (r.jaEstava) { console.log(`A carta de ${nomeDoMes(mes)} já está publicada.`); return 0; }
  if (r.parou === 'scores') {
    if (!r.fiiPendente || o.confirmarFii === undefined) {
      console.log(`\nParou antes da redação (${usd(r.custo)} gastos): ${r.fiiPendente ? `Fundos Imobiliários precisa de confirmação. Proposta do modelo: ${r.fii?.score ?? 'sem score'}${r.fii?.justificativa ? ` (${r.fii.justificativa})` : ''}.` : 'há scores sem confirmação; confirme na tela.'}`);
      if (r.fiiPendente) console.log(`Para seguir: node scripts/bw-auto.mjs --autorizar --confirmar-fii=modelo --por="nome (como confirmou)"  ou  --confirmar-fii=<score>`);
      return 2;
    }
    const score = o.confirmarFii === 'modelo' ? Number(r.fii?.score) : Number(o.confirmarFii);
    if (!Number.isInteger(score)) throw erro('O modelo não propôs score para Fundos Imobiliários: confirme com --confirmar-fii=<score>.');
    await bw.confirmarScores({ mes, scores: [{ classe: 'Fundos Imobiliários', score }], email: o.por });
    log(`Fundos Imobiliários confirmado em ${score} (${o.por})`);
    r = await gerar();
    if (r.parou) { console.log(`\nParou de novo antes da redação (${usd(r.custo)} gastos): há scores sem confirmação. Confirme na tela.`); return 2; }
  }
  log(`carta gerada: ${usd(r.custo)}; ${r.resumo?.bloqueado ?? 0} bloqueado(s), ${r.resumo?.revisar ?? 0} para revisar${r.gruposFaltando?.length ? `; faltando: ${r.gruposFaltando.join(', ')}` : ''}`);
  return relatarDocumento(await documentar(mes, saida, raizPrinc));
}

const direto = (() => { try { return fs.realpathSync(process.argv[1] || '') === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (direto) {
  principal(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { console.error(e instanceof ErroDeUso || e?.status === 400 ? e.message : (e?.stack || e?.message || String(e))); process.exitCode = 1; },
  ).finally(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref(); });
}
