// Regras puras do PDF dos guias no site (scripts/site-guias-pdf.mjs e a rota em api/_assinaturas.js).

export const LIVROS_DO_SITE = ['acoes', 'bdrs'];

/** O PDF como módulo do bundle: base64 numa string (carrega rápido e não vira estático público). */
export const moduloDoPdf = (buf) => `export default ${JSON.stringify(Buffer.from(buf).toString('base64'))};\n`;

/** O índice com um import() LITERAL por livro: é o que leva cada arquivo para o bundle da Function. */
export function moduloDoIndiceDosGuias(livros, indice) {
  const validos = livros.filter((l) => LIVROS_DO_SITE.includes(l));
  const meta = Object.fromEntries(validos.map((l) => [l, indice[l]]));
  return `// Gerado por scripts/site-guias-pdf.mjs. Não editar.\nexport const META = ${JSON.stringify(meta)};\nexport const CARREGAR = {\n${validos.map((l) => `  ${JSON.stringify(l)}: () => import('./${l}.js'),`).join('\n')}\n};\n`;
}

/** Nome com que o arquivo é baixado: o mesmo que a tela do Guia sugere ao imprimir. */
export function nomeDoArquivo(doc) {
  const base = `${doc.nome} - ${doc.edicao.mes}${doc.rascunho ? ' (rascunho)' : ''}`;
  return `${base.normalize('NFC').replace(/[\\/:*?"<>|]/g, '-')}.pdf`;
}
