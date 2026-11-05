// Leva os PDFs prontos do relatório mensal para o bundle, para o botão "Baixar PDF".
//
//   node scripts/relatorio-pdf.mjs && node scripts/publicar-relatorios.mjs
//
// `dados/` não sobe para a Vercel, e PDF solto na raiz viraria estático PÚBLICO.
// Cada arquivo vira um módulo em `api/_relatorios/` (nome com `_`, então entra no
// bundle e não é servido) e só sai pelo `/api/data?acao=relatorio-pdf`, que confere
// o login e se a pessoa vê a carteira. Ficam os últimos fechamentos de cada
// carteira: o bundle da função cresce com cada mês guardado.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGEM = path.join(RAIZ, 'dados', 'relatorios');
const DESTINO = path.join(RAIZ, 'api', '_relatorios');
const MANTER = 4;

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const idPorNome = new Map(base.carteiras.filter((c) => c.id.startsWith('gtf-')).map((c) => [c.nome, c.id]));

const PADROES = [
  { formato: 'deck', re: /^Carteira (.+) - Relatório (\d{2})\.(\d{2})\.(\d{4})\.pdf$/ },
  { formato: 'nota', re: /^Carteira (.+) - Nota (\d{2})\.(\d{2})\.(\d{4})\.pdf$/ },
  { formato: 'comercial', re: /^Apresentação Carteira (.+) - (\d{2})\.(\d{2})\.(\d{4})\.pdf$/ },
];

const achados = [];
for (const arquivo of fs.readdirSync(ORIGEM)) {
  // O macOS grava o nome decomposto (NFD); o padrão é escrito composto.
  const nome = arquivo.normalize('NFC');
  for (const { formato, re } of PADROES) {
    const m = nome.match(re);
    if (!m) continue;
    const carteiraId = idPorNome.get(m[1]);
    if (!carteiraId) continue;
    achados.push({ carteiraId, corte: `${m[4]}-${m[3]}-${m[2]}`, formato, nome, arquivo });
  }
}

const cortes = {};
for (const a of achados) (cortes[a.carteiraId] ||= new Set()).add(a.corte);
const validos = achados.filter((a) => [...cortes[a.carteiraId]].sort().slice(-MANTER).includes(a.corte))
  .sort((a, b) => b.corte.localeCompare(a.corte) || a.carteiraId.localeCompare(b.carteiraId) || a.formato.localeCompare(b.formato));

fs.rmSync(DESTINO, { recursive: true, force: true });
fs.mkdirSync(DESTINO, { recursive: true });

const indice = [];
for (const a of validos) {
  const chave = `${a.carteiraId}_${a.corte}_${a.formato}`;
  const pdf = fs.readFileSync(path.join(ORIGEM, a.arquivo));
  fs.writeFileSync(path.join(DESTINO, `_${chave}.js`), `export default '${pdf.toString('base64')}';\n`);
  indice.push({ chave, carteiraId: a.carteiraId, corte: a.corte, formato: a.formato, nome: a.nome, bytes: pdf.length });
}

// Import literal, um por arquivo: o empacotador da Vercel só leva o que consegue ler no código.
fs.writeFileSync(path.join(DESTINO, '_indice.js'), `// Gerado por scripts/publicar-relatorios.mjs. Não edite à mão.
export const INDICE = ${JSON.stringify(indice, null, 2)};

export const CARREGAR = {
${indice.map((i) => `  '${i.chave}': () => import('./_${i.chave}.js'),`).join('\n')}
};
`);

const total = indice.reduce((s, i) => s + i.bytes, 0);
console.log(`\n  ${indice.length} PDFs em api/_relatorios (${(total / 1024 / 1024).toFixed(1)} MB), fechamentos: ${[...new Set(indice.map((i) => i.corte))].join(', ')}\n`);
