// Gera api/_base.js a partir de data/db.json.
//
// Por que não servir data/db.json direto: na Vercel tudo que está na raiz do
// projeto vira arquivo estático e público. A base precisa sair só pelo
// /api/data, que exige login. Arquivo dentro de api/ começando com "_" é
// tratado como módulo auxiliar: entra no bundle da função e não é servido.
//
//   node scripts/publicar-base.mjs
//
// Rode depois de mexer nas carteiras e antes do push. O importar-gtf.mjs já
// chama isso sozinho.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRADA = path.join(RAIZ, 'data', 'db.json');
const SAIDA = path.join(RAIZ, 'api', '_base.js');

export function publicarBase({ silencioso = false } = {}) {
  let base;
  try {
    base = JSON.parse(fs.readFileSync(ENTRADA, 'utf8'));
  } catch {
    if (!silencioso) console.log('  Sem data/db.json: nada a publicar.');
    return null;
  }

  const cabecalho = `// GERADO por scripts/publicar-base.mjs. Não edite à mão.
//
// Cópia da base para produção. Fica em api/ porque arquivo na raiz do projeto
// vira estático público na Vercel, e a base só pode sair pelo /api/data, que
// exige login.

export default `;

  fs.writeFileSync(SAIDA, `${cabecalho}${JSON.stringify(base)};\n`);

  if (!silencioso) {
    const kb = (fs.statSync(SAIDA).size / 1024).toFixed(0);
    console.log(`  api/_base.js gerado: ${base.carteiras?.length || 0} carteiras, `
      + `${base.transacoes?.length || 0} transações (${kb} KB)`);
  }
  return base;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('');
  publicarBase();
  console.log('');
}
