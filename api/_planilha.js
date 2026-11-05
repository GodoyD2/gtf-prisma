// Excel (.xlsx) em texto, sem biblioteca: o projeto não tem dependência npm. O .xlsx é um zip;
// as células estão em xl/worksheets/sheetN.xml e o texto delas em xl/sharedStrings.xml.
// Sai uma tabela por aba, separada por tabulação, que é o que a leitura do extrato manda ao modelo
// (texto custa muito menos que PDF) e o que a conferência de números usa.

import zlib from 'node:zlib';

const erro = (status, message) => Object.assign(new Error(message), { status });

/** Todos os arquivos de um zip, nome → Buffer. Lê o diretório central, que é o índice confiável. */
export function arquivosDoZip(buf) {
  const fim = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fim < 0) throw erro(400, 'O arquivo não é um .xlsx válido (zip sem diretório central).');
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const out = {};
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10);
    const tamanho = buf.readUInt32LE(p + 20);
    const nomeTam = buf.readUInt16LE(p + 28);
    const extraTam = buf.readUInt16LE(p + 30);
    const comentTam = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + nomeTam);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const bruto = buf.subarray(inicio, inicio + tamanho);
    out[nome] = metodo === 8 ? zlib.inflateRawSync(bruto) : bruto;
    p += 46 + nomeTam + extraTam + comentTam;
  }
  return out;
}

// O Excel exportado pela XP prefixa toda tag com o namespace (<x:row>, <x:c>), o do Office não.
// Sem tirar o prefixo, a leitura voltava "nenhuma célula preenchida" de um arquivo cheio.
const semPrefixo = (buf) => (buf ? buf.toString('utf8').replace(/^\uFEFF/, '').replace(/<(\/?)[A-Za-z][\w.-]*:(?=[A-Za-z])/g, '<$1') : '');
const desfazer = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const textoDosRuns = (xml) => desfazer([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const coluna = (ref) => [...ref.replace(/\d+/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Cada aba do .xlsx como linhas de células (texto cru, número como está no arquivo). */
export function abasDoXlsx(buf) {
  const z = arquivosDoZip(buf);
  const comum = z['xl/sharedStrings.xml'] ? [...semPrefixo(z['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDosRuns(m[1])) : [];
  const wb = semPrefixo(z['xl/workbook.xml']);
  const rels = semPrefixo(z['xl/_rels/workbook.xml.rels']);
  const alvoDoRel = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const abas = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ nome: desfazer(/name="([^"]*)"/.exec(m[0])?.[1] || ''), rel: /r:id="([^"]+)"/.exec(m[0])?.[1] }));
  const lista = abas.length ? abas : Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).map((n, i) => ({ nome: `Aba ${i + 1}`, caminho: n }));
  return lista.map((a) => {
    const caminho = a.caminho || `xl/${String(alvoDoRel[a.rel] || '').replace(/^\/?xl\//, '')}`;
    const xml = semPrefixo(z[caminho]);
    const linhas = [];
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const celulas = [];
      for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const tipo = /t="([^"]+)"/.exec(attrs)?.[1];
        const corpo = c[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
        let texto = '';
        if (tipo === 's') texto = comum[Number(v)] ?? '';
        else if (tipo === 'inlineStr') texto = textoDosRuns(corpo);
        else if (v !== undefined) texto = desfazer(v);
        const i = ref ? coluna(ref) : celulas.length;
        celulas[i] = texto.replace(/[\t\r\n]+/g, ' ').trim();
      }
      if (celulas.some((x) => x)) linhas.push(Array.from(celulas, (x) => x ?? ''));
    }
    return { nome: a.nome, linhas };
  }).filter((a) => a.linhas.length);
}

/** Texto de todas as abas, uma tabela por aba, separada por tabulação. */
export function textoDoXlsx(buf) {
  const abas = abasDoXlsx(buf);
  if (!abas.length) throw erro(400, 'A planilha não tem nenhuma célula preenchida.');
  return abas.map((a) => `### Aba: ${a.nome}\n${a.linhas.map((l) => l.join('\t')).join('\n')}`).join('\n\n');
}
