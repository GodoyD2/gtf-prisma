// Carrega os textos de histórico e racional das carteiras na base do Prisma.
//
// Os textos ficam em `preferencias.relatorioTextos`, indexados por carteira e
// ticker. Ficam na base, e não num arquivo do repositório, porque mudam todo
// mês junto com a carteira: quem edita é a mesa, pela tela, não quem faz deploy.
//
//   node scripts/relatorio-textos.mjs arquivo.json
//   node scripts/relatorio-textos.mjs --listar
//
// O arquivo de entrada é { "<carteiraId>": { "<TICKER>": { nome, historico, tese } } }.
// A carga é uma mesclagem: ticker que não vem no arquivo continua com o texto
// que já estava lá, para que uma carga parcial não apague o resto.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicarBase } from './publicar-base.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(RAIZ, 'data', 'db.json');

const NOMES = { 'gtf-dividendos': 'Dividendos', 'gtf-bdrs': "BDR's", 'gtf-agressiva': 'Agressiva' };

const base = JSON.parse(fs.readFileSync(DB, 'utf8'));
base.preferencias ||= {};
base.preferencias.relatorioTextos ||= {};

const argumento = process.argv[2];

if (!argumento || argumento === '--listar') {
  console.log('');
  for (const [id, textos] of Object.entries(base.preferencias.relatorioTextos)) {
    const n = Object.keys(textos).length;
    const completos = Object.values(textos).filter((t) => t.historico && t.tese).length;
    console.log(`  ${(NOMES[id] || id).padEnd(12)} ${String(n).padStart(3)} papéis, ${completos} com histórico e racional`);
  }
  if (!Object.keys(base.preferencias.relatorioTextos).length) console.log('  Nenhum texto cadastrado.');
  console.log('');
  process.exit(0);
}

const entrada = JSON.parse(fs.readFileSync(path.resolve(argumento), 'utf8'));

let novos = 0;
let atualizados = 0;
for (const [carteiraId, porTicker] of Object.entries(entrada)) {
  const destino = (base.preferencias.relatorioTextos[carteiraId] ||= {});
  for (const [ticker, texto] of Object.entries(porTicker)) {
    if (!texto?.historico && !texto?.tese) continue;
    if (destino[ticker]) atualizados++; else novos++;
    destino[ticker] = {
      nome: texto.nome || destino[ticker]?.nome || '',
      historico: (texto.historico || '').trim(),
      tese: (texto.tese || '').trim(),
    };
  }
}

fs.writeFileSync(DB, JSON.stringify(base, null, 2));
publicarBase({ silencioso: true });

/*
 * Os textos também saem num módulo dentro de api/.
 *
 * Em produção a base vem do Supabase, e gravar só no db.json deixava os textos
 * de fora: o relatório subia com "sem texto cadastrado" em toda página de
 * ativo. O `lerBase` junta este arquivo ao payload, e o que estiver guardado na
 * base vence. Fica em api/ e não na raiz porque arquivo na raiz do projeto vira
 * estático público na Vercel, e a carteira do mês seguinte não pode vazar antes
 * da publicação do relatório.
 */
const SAIDA_TEXTOS = path.join(RAIZ, 'api', '_textos.js');
fs.writeFileSync(SAIDA_TEXTOS, `// GERADO por scripts/relatorio-textos.mjs. Não edite à mão.
//
// Textos de histórico e racional por carteira e papel. Vão no bundle da função
// porque a base de produção mora no Supabase e não os conhece.

export default ${JSON.stringify(base.preferencias.relatorioTextos)};
`);

console.log('');
console.log(`  ${novos} textos novos, ${atualizados} atualizados`);
for (const [id, textos] of Object.entries(base.preferencias.relatorioTextos)) {
  console.log(`  ${(NOMES[id] || id).padEnd(12)} ${Object.keys(textos).length} papéis`);
}
console.log(`  api/_base.js e api/_textos.js republicados (${(fs.statSync(SAIDA_TEXTOS).size / 1024).toFixed(0)} KB de texto).`);
console.log('');
