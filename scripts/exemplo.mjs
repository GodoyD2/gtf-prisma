// Cria uma carteira de exemplo pra testar o Sextante sem digitar nada.
//   node scripts/exemplo.mjs
// Apaga só se você mandar:
//   node scripts/exemplo.mjs --limpar

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVO = path.join(RAIZ, 'data', 'db.json');

const ID_CARTEIRA = 'exemplo-dividendos';

const COMPRAS = [
  ['2024-01-15', 'ITUB4', 600, 31.40],
  ['2024-01-15', 'PETR4', 400, 37.80],
  ['2024-02-06', 'VALE3', 200, 68.20],
  ['2024-02-20', 'BBSE3', 350, 33.10],
  ['2024-03-12', 'KLBN11', 500, 22.45],
  ['2024-04-09', 'VIVT3', 300, 47.60],
  ['2024-05-14', 'CSMG3', 450, 21.90],
  ['2024-06-11', 'FLRY3', 700, 15.30],
  ['2024-08-13', 'JHSF3', 900, 4.85],
  ['2024-09-10', 'UNIP6', 180, 74.20],
  ['2025-01-14', 'ITUB4', 400, 32.90],
  ['2025-03-11', 'PETR4', 300, 36.15],
  ['2025-06-10', 'BBSE3', 200, 38.40],
  ['2025-09-09', 'VALE3', 150, 55.30],
  ['2026-02-10', 'ITUB4', 300, 37.20],
];

const VENDAS = [
  ['2025-04-08', 'JHSF3', 400, 5.40],
  ['2025-11-11', 'FLRY3', 300, 17.80],
];

// Dividendos e JCP aproximados, só para a carteira de exemplo ter proventos.
const PROVENTOS = [
  ['2024-03-01', 'ITUB4', 600, 0.1520, 'jcp'],
  ['2024-05-22', 'PETR4', 400, 1.2100, 'dividendo'],
  ['2024-06-03', 'ITUB4', 600, 0.1480, 'jcp'],
  ['2024-08-20', 'VALE3', 200, 2.1400, 'dividendo'],
  ['2024-09-02', 'ITUB4', 600, 0.1510, 'jcp'],
  ['2024-09-20', 'PETR4', 400, 1.1800, 'dividendo'],
  ['2024-11-29', 'BBSE3', 350, 1.4700, 'dividendo'],
  ['2024-12-02', 'ITUB4', 600, 0.1490, 'jcp'],
  ['2025-01-31', 'VIVT3', 300, 0.8900, 'jcp'],
  ['2025-03-03', 'ITUB4', 1000, 0.1530, 'jcp'],
  ['2025-04-15', 'KLBN11', 500, 0.3100, 'dividendo'],
  ['2025-05-21', 'PETR4', 700, 0.9700, 'dividendo'],
  ['2025-06-02', 'ITUB4', 1000, 0.1550, 'jcp'],
  ['2025-08-19', 'VALE3', 200, 1.8600, 'dividendo'],
  ['2025-09-01', 'ITUB4', 1000, 0.1520, 'jcp'],
  ['2025-09-19', 'PETR4', 700, 1.0400, 'dividendo'],
  ['2025-11-28', 'BBSE3', 550, 1.6100, 'dividendo'],
  ['2025-12-01', 'ITUB4', 1000, 0.1560, 'jcp'],
  ['2026-03-02', 'ITUB4', 1300, 0.1580, 'jcp'],
  ['2026-05-20', 'PETR4', 700, 1.1200, 'dividendo'],
  ['2026-06-01', 'ITUB4', 1300, 0.1600, 'jcp'],
];

function id(prefixo, i) { return `${prefixo}${String(i).padStart(3, '0')}`; }

if (process.argv.includes('--limpar')) {
  try {
    const base = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
    base.carteiras = base.carteiras.filter((c) => c.id !== ID_CARTEIRA);
    base.transacoes = base.transacoes.filter((t) => t.carteiraId !== ID_CARTEIRA);
    fs.writeFileSync(ARQUIVO, JSON.stringify(base, null, 2));
    console.log('Carteira de exemplo removida.');
  } catch { console.log('Nada para remover.'); }
  process.exit(0);
}

let base = { versao: 1, carteiras: [], transacoes: [], preferencias: {} };
try { base = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')); } catch { /* primeira vez */ }

base.carteiras = base.carteiras.filter((c) => c.id !== ID_CARTEIRA);
base.transacoes = base.transacoes.filter((t) => t.carteiraId !== ID_CARTEIRA);

base.carteiras.push({
  id: ID_CARTEIRA,
  nome: 'Dividendos (exemplo)',
  descricao: 'Carteira de teste gerada por scripts/exemplo.mjs',
  cor: '#35d6a4',
  benchmarks: ['ibov', 'idiv', 'cdi', 'ipca'],
  criadaEm: '2024-01-15',
  ordem: base.carteiras.length,
});

let contador = 0;
const transacoes = [];

for (const [dt, ticker, qtd, preco] of COMPRAS) {
  transacoes.push({ id: id('cmp', contador++), carteiraId: ID_CARTEIRA, dt, tipo: 'compra', ticker, qtd, preco, taxas: 4.9, valor: null, provTipo: null, fator: null, obs: '' });
}
for (const [dt, ticker, qtd, preco] of VENDAS) {
  transacoes.push({ id: id('vnd', contador++), carteiraId: ID_CARTEIRA, dt, tipo: 'venda', ticker, qtd, preco, taxas: 4.9, valor: null, provTipo: null, fator: null, obs: '' });
}
for (const [dt, ticker, qtd, preco, provTipo] of PROVENTOS) {
  transacoes.push({ id: id('prv', contador++), carteiraId: ID_CARTEIRA, dt, tipo: 'provento', ticker, qtd, preco, taxas: 0, valor: null, provTipo, fator: null, obs: '' });
}

base.transacoes.push(...transacoes);
base.preferencias = { ...base.preferencias, carteiraAtual: ID_CARTEIRA };

fs.mkdirSync(path.dirname(ARQUIVO), { recursive: true });
fs.writeFileSync(ARQUIVO, JSON.stringify(base, null, 2));

console.log(`Carteira "Dividendos (exemplo)" criada com ${transacoes.length} transações.`);
console.log('Para o histórico completo: npm run cotahist');
