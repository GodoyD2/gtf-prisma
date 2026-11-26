// Lado pago de historico/ e a vitrine da cópia de deploy (ver scripts/_historico-pago.mjs).
//
//   node scripts/historico-pago.mjs                  gera api/_historico/ a partir de historico/ (sempre, com a
//                                                    cobrança ligada ou não)
//   node scripts/historico-pago.mjs --aparar=<dir>   apara a pasta historico/ de uma CÓPIA DE DEPLOY para a versão
//                                                    de vitrine, só se a cobrança estiver ligada; desligada, não
//                                                    toca em nada
//   --forcar-vitrine                                 apara mesmo com a cobrança desligada (ensaio)
//
// A pasta de trabalho (historico/) nunca é aparada: o script recusa `--aparar` apontando para ela.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { PASTAS_PAGAS, NOME_DE_ARQUIVO, VITRINE_DA_PASTA, moduloDoArquivo, moduloDoIndice } from './_historico-pago.mjs';
import { cobrancaLigada } from './_site-separar.mjs';

carregarEnv();
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (nome) => (process.argv.find((a) => a.startsWith(`--${nome}=`)) || '').slice(nome.length + 3) || null;

/** Os arquivos pagos de uma pasta de historico/: [{ pasta, nome, caminho }]. */
function arquivosPagos(base) {
  const out = [];
  for (const [pasta, regra] of Object.entries(PASTAS_PAGAS)) {
    const dir = path.join(base, pasta);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json') || regra.abertos.includes(f)) continue;
      const nome = f.slice(0, -5);
      if (!NOME_DE_ARQUIVO.test(nome)) { console.log(`aviso: nome fora do padrão, fica de fora: ${pasta}/${f}`); continue; }
      out.push({ pasta, nome, caminho: path.join(dir, f) });
    }
  }
  return out;
}

const aparar = arg('aparar');
if (aparar) {
  const alvo = path.resolve(aparar);
  if (alvo === path.join(RAIZ, 'historico')) { console.error('recuso aparar a pasta de trabalho: ela é a fonte do lado pago'); process.exit(2); }
  const forcar = process.argv.includes('--forcar-vitrine');
  const cobranca = forcar ? { ligada: true, de: '--forcar-vitrine' } : await cobrancaLigada({ guardado: (() => { try { return JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache/site-cobranca.json'), 'utf8')); } catch { return null; } })() });
  if (!cobranca.ligada) { console.log(`cobrança desligada (${cobranca.de}): historico/ sobe inteiro, como sempre`); process.exit(0); }
  let n = 0; let antes = 0; let depois = 0;
  for (const a of arquivosPagos(alvo)) {
    const texto = fs.readFileSync(a.caminho, 'utf8');
    let j;
    try { j = JSON.parse(texto); } catch { console.error(`não li ${a.pasta}/${a.nome}.json; paro sem publicar pela metade`); process.exit(1); }
    if (j && j.vitrine) continue;
    const novo = JSON.stringify(VITRINE_DA_PASTA[a.pasta](j));
    fs.writeFileSync(a.caminho, novo);
    n++; antes += texto.length; depois += novo.length;
  }
  console.log(`cobrança LIGADA (${cobranca.de}): ${n} arquivos de historico/ aparados para a vitrine (${(antes / 1e6).toFixed(1)} MB -> ${(depois / 1e6).toFixed(1)} MB)`);
  process.exit(0);
}

// Gerar api/_historico/: numa pasta ao lado, e troca no fim (carga que cai no meio não deixa o bundle pela metade).
const origem = path.join(RAIZ, 'historico');
const lista = arquivosPagos(origem);
const porPasta = {};
for (const a of lista) porPasta[a.pasta] = (porPasta[a.pasta] || 0) + 1;
// Sem uma das pastas (coletor que nunca rodou nesta máquina), não troca o que existe por menos.
const faltando = Object.keys(PASTAS_PAGAS).filter((p) => !porPasta[p]);
const destino = path.join(RAIZ, 'api/_historico');
if (faltando.length && fs.existsSync(path.join(destino, '_indice.js'))) {
  console.error(`faltam arquivos em historico/${faltando.join(', historico/')}: mantenho o api/_historico/ anterior`);
  process.exit(1);
}
const novo = path.join(RAIZ, 'api/_historico.novo');
fs.rmSync(novo, { recursive: true, force: true });
let bytes = 0;
for (const pasta of Object.keys(PASTAS_PAGAS)) fs.mkdirSync(path.join(novo, pasta), { recursive: true });
for (const a of lista) {
  const texto = fs.readFileSync(a.caminho, 'utf8');
  JSON.parse(texto); // arquivo quebrado derruba a geração inteira, antes da troca
  const modulo = moduloDoArquivo(texto);
  fs.writeFileSync(path.join(novo, a.pasta, `${a.nome}.js`), modulo);
  bytes += modulo.length;
}
fs.writeFileSync(path.join(novo, '_indice.js'), moduloDoIndice(lista.map((a) => `${a.pasta}/${a.nome}`)));
const velho = path.join(RAIZ, 'api/_historico.velho');
fs.rmSync(velho, { recursive: true, force: true });
if (fs.existsSync(destino)) fs.renameSync(destino, velho);
fs.renameSync(novo, destino);
fs.rmSync(velho, { recursive: true, force: true });
console.log(`api/_historico: ${lista.length} arquivos (${Object.entries(porPasta).map(([p, n]) => `${p} ${n}`).join(', ')}), ${(bytes / 1e6).toFixed(1)} MB`);
