// Um .xlsx mínimo, montado em memória para os testes da importação (research/importar.js): extrato de
// cliente não entra no repositório, então os arquivos dos testes são fictícios e feitos aqui.

const enc = new TextEncoder();
async function deflate(bytes) {
  const fluxo = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}
async function zip(arquivos) {
  const partes = []; const central = []; let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const cru = enc.encode(texto); const comp = await deflate(cru); const nb = enc.encode(nome);
    const local = new Uint8Array(30 + nb.length); const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(8, 8, true); dv.setUint32(18, comp.length, true); dv.setUint32(22, cru.length, true); dv.setUint16(26, nb.length, true); local.set(nb, 30);
    const cd = new Uint8Array(46 + nb.length); const dc = new DataView(cd.buffer);
    dc.setUint32(0, 0x02014b50, true); dc.setUint16(10, 8, true); dc.setUint32(20, comp.length, true); dc.setUint32(24, cru.length, true); dc.setUint16(28, nb.length, true); dc.setUint32(42, pos, true); cd.set(nb, 46);
    partes.push(local, comp); central.push(cd); pos += local.length + comp.length;
  }
  const tamCd = central.reduce((s, x) => s + x.length, 0);
  const fim = new Uint8Array(22); const df = new DataView(fim.buffer);
  df.setUint32(0, 0x06054b50, true); df.setUint16(8, central.length, true); df.setUint16(10, central.length, true); df.setUint32(12, tamCd, true); df.setUint32(16, pos, true);
  const tudo = new Uint8Array(pos + tamCd + 22); let o = 0;
  for (const x of [...partes, ...central, fim]) { tudo.set(x, o); o += x.length; }
  return tudo;
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };

/** abas: { nome: [[célula]] }; número vira célula numérica, texto vira string compartilhada. */
export async function xlsx(abas) {
  const comum = []; const idx = new Map();
  const si = (t) => { if (!idx.has(t)) { idx.set(t, comum.length); comum.push(t); } return idx.get(t); };
  const arquivos = {};
  const nomes = Object.keys(abas);
  nomes.forEach((nome, k) => {
    const linhas = abas[nome].map((l, r) => `<row r="${r + 1}">${l.map((c, i) => (c === '' || c == null ? '' : typeof c === 'number' ? `<c r="${col(i)}${r + 1}"><v>${c}</v></c>` : `<c r="${col(i)}${r + 1}" t="s"><v>${si(String(c))}</v></c>`)).join('')}</row>`).join('');
    arquivos[`xl/worksheets/sheet${k + 1}.xml`] = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${linhas}</sheetData></worksheet>`;
  });
  arquivos['xl/workbook.xml'] = `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, k) => `<sheet name="${esc(n)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>`;
  arquivos['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0"?><Relationships>${nomes.map((n, k) => `<Relationship Id="rId${k + 1}" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}</Relationships>`;
  arquivos['xl/sharedStrings.xml'] = `<?xml version="1.0"?><sst>${comum.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`;
  return zip(arquivos);
}
