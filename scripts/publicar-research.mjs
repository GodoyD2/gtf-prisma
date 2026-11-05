// Gera somente o catálogo privado da biblioteca. Não copia originais do Drive,
// não publica no banco e não altera os cinco módulos da tela Ações.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compactarCatalogo } from '../api/_research.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function publicarResearch(raiz = RAIZ) {
  const origem = path.join(raiz, 'cache', 'sellside.json');
  const base = JSON.parse(fs.readFileSync(origem, 'utf8'));
  const catalogo = compactarCatalogo(base);
  if (!catalogo.itens.length) throw new Error('O acervo está vazio; o catálogo anterior foi preservado.');
  const destino = path.join(raiz, 'api', '_research-dados.js');
  const literal = JSON.stringify(JSON.stringify(catalogo));
  const fonte = '// GERADO por scripts/publicar-research.mjs. Não edite à mão.\n'
    + '// Metadados privados; o PDF original permanece no Drive.\n'
    + `export const catalogo = JSON.parse(${literal});\n`;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(`${destino}.parcial`, fonte);
  fs.renameSync(`${destino}.parcial`, destino);
  return { documentos: catalogo.total, ultimaData: catalogo.ultimaData, arquivo: destino, bytes: fs.statSync(destino).size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(publicarResearch())); }
  catch (e) { console.error(`Catálogo não gerado: ${e.message}`); process.exitCode = 1; }
}
