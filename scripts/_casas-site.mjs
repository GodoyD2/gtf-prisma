// O bloco das casas de análise no pacote do site público (scripts/site-dados.mjs): a recomendação e o alvo de cada
// casa por empresa e as mudanças de 30 dias. Decisão do dono em 24/11/2026: "O consenso de cada casa acredito que
// podemos publicar, o que não podemos publicar é o PDF." As regras moram em api/_casas.js; aqui só se junta o acervo
// (api/_sellside.js, com a série de preço para a trava de escala) e a confirmação de cada recomendação no texto.
//
// A confirmação lê o começo do texto sincronizado de cada relatório (cache/sellside-sync/SellSide-Texto) e fica guardada
// em cache/casas-confirmacao.json: o texto não muda, então cada relatório é lido uma vez só. Numa rodada do site, no
// máximo `limiteMs` de leitura; o que ficar para depois sai SEM recomendação (nunca com a leitura não conferida).
//
//   node scripts/_casas-site.mjs      -> confirma todos os relatórios de 15 meses, sem limite de tempo, e mostra o resumo

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listaDaEmpresa } from '../api/_sellside.js';
import { serieDoAtivo } from '../api/_precos-ativo.js';
import { casasDaEmpresa, mudancasDoMercado, confirmaNoTexto, chaveDaConfirmacao, VOCABULARIO, ORDEM, menosDias } from '../api/_casas.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXTOS = path.join(RAIZ, 'cache', 'sellside-sync', 'SellSide-Texto');
const CACHE = path.join(RAIZ, 'cache', 'casas-confirmacao.json');
const MESES_OLHADOS = 15;

const menosMeses = (iso, meses) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - meses); return d.toISOString().slice(0, 10); };

function comecoDoTexto(chave) {
  const f = path.join(TEXTOS, chave);
  if (!chave || !f.startsWith(TEXTOS + path.sep) || !fs.existsSync(f)) return null;
  // Erro de leitura (arquivo que ainda não desceu do Drive, por exemplo) deixa o relatório pendente, nunca derruba o bloco.
  let fd;
  try { fd = fs.openSync(f, 'r'); } catch { return null; }
  try {
    const b = Buffer.alloc(8000);
    const n = fs.readSync(fd, b, 0, 8000, 0);
    return b.subarray(0, n).toString('utf8');
  } catch { return null; } finally { fs.closeSync(fd); }
}

/** Confirma no texto as recomendações ainda não conferidas, até `limiteMs`. Devolve o mapa chave -> true|false. */
export function confirmar(itens, { limiteMs = 60_000 } = {}) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { cache = {}; }
  const t0 = Date.now();
  let lidos = 0;
  let pendentes = 0;
  for (const i of itens) {
    const k = chaveDaConfirmacao(i);
    if (!i?.chave || k in cache) continue;
    if (Date.now() - t0 > limiteMs) { pendentes++; continue; }
    const texto = comecoDoTexto(i.chave);
    // Sem o texto na pasta sincronizada não há como conferir: fica de fora até ele aparecer (não grava "false").
    if (texto === null) { pendentes++; continue; }
    cache[k] = confirmaNoTexto(i, texto);
    lidos++;
  }
  if (lidos) fs.writeFileSync(CACHE, JSON.stringify(cache));
  return { confirmadas: cache, lidos, pendentes };
}

/**
 * Preenche `cs` em cada empresa principal do pacote (segunda classe aponta para a principal) e devolve o bloco do
 * mercado: { ate (último relatório do acervo), de, mudancas, pendentes }. Só campos públicos: casa, recomendação, alvo
 * e as datas; nada de chave de arquivo, título, trecho, projeção ou leitura.
 */
export async function casasDoSite(empresas, { hoje, dias = 30, limiteMs = 60_000 } = {}) {
  const porEmpresa = [];
  for (const e of Object.values(empresas)) {
    if (!e?.t || e.principal) continue;
    const lista = await listaDaEmpresa(e.t, { serie: await serieDoAtivo(e.t) });
    if (lista.length) porEmpresa.push({ e, lista });
  }
  const desde = menosMeses(hoje, MESES_OLHADOS);
  const candidatos = porEmpresa.flatMap(({ lista }) => lista.filter((i) => i.dt >= desde && ORDEM[i.rating] != null && (VOCABULARIO[i.casa] || []).includes(i.ratingBruto)));
  const { confirmadas, pendentes } = confirmar(candidatos, { limiteMs });
  let ate = null;
  for (const { e, lista } of porEmpresa) {
    const c = casasDaEmpresa(lista, { hoje, confirmadas });
    if (c) e.cs = c;
    if (lista[0]?.dt && (!ate || lista[0].dt > ate)) ate = lista[0].dt;
  }
  const de = menosDias(hoje, dias);
  const mudancas = mudancasDoMercado(
    porEmpresa.map(({ e, lista }) => ({ t: e.t, n: e.n, lista, ajustes: (e.ev || []).map(([x]) => ({ ate: x })) })),
    { de, ate: hoje, confirmadas },
  );
  return { ate, de, mudancas, pendentes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { carregarEnv } = await import('../api/_core.js');
  carregarEnv();
  const uni = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'universo.json'), 'utf8'));
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const empresas = Object.fromEntries(Object.values(uni.empresas).map((l) => [l.ticker, { t: l.ticker, n: l.nome }]));
  const r = await casasDoSite(empresas, { hoje, limiteMs: Infinity });
  const com = Object.values(empresas).filter((e) => e.cs);
  console.log(`  casas: ${com.length} empresas com bloco · acervo até ${r.ate} · ${r.mudancas.length} mudanças desde ${r.de} · ${r.pendentes} sem texto para conferir`);
}
