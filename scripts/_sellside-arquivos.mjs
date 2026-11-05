import {promises as fs} from 'node:fs';
import path from 'node:path';

// Limita apenas a operação de I/O; aguardar os filhos dentro do limite causaria
// deadlock quando todos os leitores estivessem em diretórios com subpastas.
function limitarIo(concorrencia) {
  if (!Number.isInteger(concorrencia) || concorrencia < 1) throw new Error('Concorrência de leitura inválida.');
  let ativos = 0;
  const espera = [];
  return async operacao => {
    if (ativos >= concorrencia) await new Promise(resolve => espera.push(resolve));
    else ativos++;
    try { return await operacao(); }
    finally { const proximo = espera.shift(); if (proximo) proximo(); else ativos--; }
  };
}

function erroLeitura(acao, arquivo, causa) {
  return new Error(`Não foi possível ${acao} ${arquivo}: ${causa.code || causa.message}`, {cause: causa});
}

// Mantém a ordem de readdir e das subpastas, mesmo quando o Drive entrega
// seus metadados em tempos diferentes. Nenhum arquivo é aberto ou modificado.
export async function listarArquivos(dir, ext, {concorrencia = 12, io = fs} = {}) {
  const ler = limitarIo(concorrencia);
  async function visitar(pasta, prefix = '') {
    let entries;
    try { entries = await ler(() => io.readdir(pasta, {withFileTypes: true})); }
    catch (e) { throw erroLeitura('listar a pasta', pasta, e); }
    const grupos = await Promise.all(entries.map(async e => {
      const rel = path.join(prefix, e.name);
      if (e.isDirectory()) {
        if (e.name === '.Encrypted') return [];
        return visitar(path.join(pasta, e.name), rel);
      }
      return e.name.toLowerCase().endsWith(ext) && /^\d{4}-\d{2}\//.test(rel) ? [rel] : [];
    }));
    return grupos.flat();
  }
  return visitar(dir);
}

/*
 * Nome com acento estragado (mojibake): texto UTF-8 lido como Windows-1252 e gravado de novo.
 * Quem alimenta o Drive produziu "ItaÃº BBA" (uma segunda pasta do Itaú, em outubro de 2026) e
 * arquivos como "AssaÃ­ - BTG". O PDF de cada um tem o nome CERTO, então sem desfazer isto o
 * texto não casava com o PDF: o "Abrir no Drive" buscava um título que não existe e o PDF era
 * extraído de novo, entrando em duplicata. O acervo é somente leitura: conserta-se o NOME aqui,
 * nunca o arquivo. Só troca quando a volta para bytes e a leitura em UTF-8 fecham sem erro.
 */
const CP1252 = new Map(Object.entries({
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a,
  '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}));
const DECODIFICADOR = new TextDecoder('utf-8', { fatal: true });

export function consertarMojibake(texto) {
  const nfc = String(texto ?? '').normalize('NFC');
  if (!/[ÃÂâ][\u0080-\u00ff\u0152-\u2122]/.test(nfc)) return nfc;
  const bytes = [];
  for (const ch of nfc) {
    const c = ch.codePointAt(0);
    if (c <= 0xff) bytes.push(c);
    else if (CP1252.has(ch)) bytes.push(CP1252.get(ch));
    else return nfc;
  }
  try { return DECODIFICADOR.decode(Uint8Array.from(bytes)).normalize('NFC'); } catch { return nfc; }
}

export function pdfsSemTexto(pdfs, textos) {
  const originais = new Set(textos.map(x => consertarMojibake(x)));
  return pdfs.filter(p => !originais.has(consertarMojibake(p.replace(/\.pdf$/i, '.txt')))).sort().reverse();
}

// Resultados são guardados pelo índice de entrada; a latência de um PDF não
// muda quais relatórios mais recentes compõem o lote de extração.
export async function prepararFilaPdf(missing, sourcePdf, texts, registry, {concorrencia = 12, io = fs} = {}) {
  if (!Number.isInteger(concorrencia) || concorrencia < 1) throw new Error('Concorrência de leitura inválida.');
  const resultados = new Array(missing.length);
  let proximo = 0;
  await Promise.all(Array.from({length: Math.min(concorrencia, missing.length)}, async () => {
    for (;;) {
      const i = proximo++;
      if (i >= missing.length) return;
      const rel = missing[i], source = path.join(sourcePdf, rel), target = path.join(texts, rel.replace(/\.pdf$/i, '.txt'));
      let st;
      try { st = await io.stat(source); }
      catch (e) { throw erroLeitura('consultar o PDF', source, e); }
      const signature = `${st.size}:${st.mtimeMs}`;
      if (registry[rel] === signature) {
        try { await io.access(target); resultados[i] = {ignorado: true}; continue; }
        catch {} // Texto ausente: extrair novamente, como no verificador anterior.
      }
      // PDFs ilegíveis só voltam à fila se mudarem, para não ocupar todo lote.
      if (registry[rel] === 'falha:' + signature) { resultados[i] = {invalido: true}; continue; }
      resultados[i] = {job: {rel, source, target, signature}};
    }
  }));
  return {queue: resultados.filter(x => x.job).map(x => x.job), invalid: resultados.filter(x => x.invalido).length};
}
