// Série de preço para a tela Ativo.
//
// A base do simulador (`cache/simulador-precos.json`) cobre 646 papéis desde
// 2020; o `cache/cotahist.json` cobre só os 163 das carteiras e por isso a
// maioria das empresas com research abria sem cotação. Aqui é a base larga que
// manda, com o mesmo formato de calendário global mais índice.
//
// Em produção `cache/` não existe: os dados vêm do bundle, como no _sellside.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let base = null;

async function carregar() {
  if (base) return base;
  const arquivo = path.join(RAIZ, 'cache', 'simulador-precos.json');
  if (fs.existsSync(arquivo)) {
    try { base = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { base = null; }
  } else {
    try { base = (await import('./_ativo-precos.js')).precos; } catch { base = null; }
  }
  if (!base) base = { datas: [], series: {} };
  return base;
}

/*
 * O acervo às vezes só sabe o emissor, e emissor não tem preço.
 *
 * Quando o ticker foi deduzido do nome do arquivo sobra "PETR", "B3SA",
 * "EMBJ". Aqui se procura o papel de verdade testando as terminações
 * negociadas, e entre PETR3 e PETR4 ganha o de série mais longa, que na
 * prática é o mais negociado.
 */
const TERMINACOES = ['3', '4', '11', '5', '6', '31', '32', '33', '34', '35'];

/*
 * Ticker da B3 não é "quatro letras mais dígito".
 *
 * B3SA3 tem um algarismo no meio do prefixo, e o padrão ingênuo o rejeitava:
 * a B3, que é uma das empresas mais cobertas do acervo, abria sem gráfico.
 * O que vale é: começa com letra, quatro posições alfanuméricas, e o número
 * do tipo do papel no fim.
 */
const COMPLETO = /^[A-Z][A-Z0-9]{3}\d{1,2}$/;
const PREFIXO = /^[A-Z][A-Z0-9]{3}$/;

/*
 * O acervo resolve o nome contra o catálogo da B3, e às vezes acerta a empresa
 * errada.
 *
 * "Nubank" casa exatamente com o pregão `NUBANK` do catálogo, que é a NU
 * FINANCEIRA, a subsidiária de crédito no Brasil. Os 26 relatórios são sobre a
 * Nu Holdings, cujo papel aqui é o BDR ROXO34, e a Nu Holdings não está no
 * catálogo porque a B3 não cataloga emissor estrangeiro de BDR. O sintoma é
 * mudo: a empresa abre sem preço, sem gráfico e sem múltiplo, como se não
 * negociasse. Mesma história com a holding do BTG, a C&A e mais sete.
 *
 * A tabela é escrita à mão pelo mesmo motivo da `SUCESSOES`: não existe chave
 * que ligue "BTGHOLDING" a `BPAC11` sem alguém decidir que são a mesma coisa.
 * Cada linha foi conferida contra a base de preço antes de entrar; empresa que
 * de fato não negocia mais (Guararapes, Neoenergia, Azul, e as estrangeiras sem
 * BDR ativo) fica de fora de propósito, porque para essas a ausência é a
 * resposta certa.
 */
export const PAPEL_DA_EMPRESA = {
  NUFN: 'ROXO34',   // Nubank: os relatórios são da Nu Holdings, não da Nu Financeira
  INTR: 'INBR34',   // Banco Inter (era INBR32 até 16/10/2026)
  BTGH: 'BPAC11',   // BTG Pactual, o acervo usa a holding
  MTPN: 'MULT3',    // Multiplan
  BRFS: 'MBRF3',    // BRF, incorporada pela Marfrig
  MTSM: 'GMAT3',    // Grupo Mateus
  CAWP: 'CEAB3',    // C&A
  CPFS: 'CPFE3',    // CPFL
  AUGO: 'AURA33',   // Aura Minerals
  // Adecoagro NÃO entra: o palpite óbvio, AGRO3, é a BrasilAgro, outra empresa.
  // O BDR da Adecoagro não negocia, então a ausência é a resposta certa.
};

/** Prefixo do emissor que de fato negocia, para preço, ações e setor. */
export function emissorNegociado(prefixo) {
  const papel = PAPEL_DA_EMPRESA[String(prefixo || '').toUpperCase()];
  return papel ? papel.replace(/\d+$/, '') : prefixo;
}

/*
 * Papel renomeado precisa apontar para o sucessor.
 *
 * O acervo fala de ODPV3, PETZ3, MRFG3 e NTCO3 porque escreveu na época; a
 * série existe sob SAUD3, AUAU3, MBRF3 e NATU3. Sem seguir a sucessão a
 * empresa aparece sem cotação nenhuma, como se tivesse deixado de existir.
 * A tabela é a mesma que o coletor do simulador usa, lida do próprio arquivo.
 */
let sucessor = null;
function seguirSucessao(b, t) {
  if (!sucessor) {
    sucessor = new Map();
    for (const [novo, antigos] of Object.entries(b.herdados || {})) {
      for (const velho of antigos) sucessor.set(velho, novo);
    }
  }
  return sucessor.get(t) || null;
}

function candidatos(alvo, b) {
  const t = String(alvo || '').toUpperCase().trim();
  const lista = [];
  const juntar = (x) => { if (x && !lista.includes(x)) lista.push(x); };

  // Empresa que o acervo resolveu para o emissor errado entra pelo papel certo.
  juntar(PAPEL_DA_EMPRESA[t] || PAPEL_DA_EMPRESA[t.replace(/\d+$/, '')]);

  if (COMPLETO.test(t)) {
    juntar(t);
    juntar(seguirSucessao(b, t));
    const prefixo = t.replace(/\d+$/, '');
    for (const n of TERMINACOES) juntar(prefixo + n);
    // O sucessor pode ter prefixo diferente: NTCO3 vira NATU3.
    const novo = seguirSucessao(b, t);
    if (novo) for (const n of TERMINACOES) juntar(novo.replace(/\d+$/, '') + n);
  } else if (PREFIXO.test(t)) {
    for (const n of TERMINACOES) juntar(t + n);
    for (const n of TERMINACOES) { const novo = seguirSucessao(b, t + n); if (novo) juntar(novo); }
  } else if (t) {
    juntar(t);
  }
  return lista;
}

/*
 * O último preço nunca é de hoje.
 *
 * O COTAHIST só sai depois do fechamento, e relatório de research é sempre
 * mais antigo que o pregão corrente. Cortar em D-1 evita comparar preço-alvo
 * com um preço parcial do dia, e a data volta junto para a tela poder dizer
 * de quando é o número em vez de deixar parecer que é de agora.
 */
function ontem() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

/*
 * `estrito` existe porque tolerância e teste de existência são coisas opostas.
 *
 * A busca da tela pede "PETR" e quer o papel mais negociado da empresa: aí a
 * tolerância é o recurso. O cálculo de valor de mercado pergunta outra coisa,
 * "a classe PETR5 tem preço próprio?", e a mesma tolerância responde SIM com o
 * preço da PETR3. Foi assim que a Energisa saiu valendo R$ 119 bilhões: só a
 * unit ENGI11 negocia, e cada uma das 2,5 bilhões de ações da empresa foi
 * multiplicada pelo preço da unit inteira.
 */
/** Série diária do papel, ou do irmão mais negociado quando só há o emissor. */
export async function serieDoAtivo(alvo, { desde = null, ate = null, estrito = false } = {}) {
  const limite = ate || ontem();
  const b = await carregar();
  let melhor = null;

  const lista = estrito ? [String(alvo || '').toUpperCase().trim()] : candidatos(alvo, b);
  for (const t of lista) {
    const s = b.series?.[t];
    if (!s?.c?.length) continue;
    if (!melhor || s.c.length > melhor.serie.c.length) melhor = { ticker: t, serie: s };
    // O papel exatamente pedido vence sem disputa.
    if (t === String(alvo).toUpperCase()) { melhor = { ticker: t, serie: s }; break; }
  }
  if (!melhor) return { ticker: null, d: [], c: [] };

  const d = [];
  const c = [];
  for (let k = 0; k < melhor.serie.c.length; k++) {
    const dt = b.datas[melhor.serie.i + k];
    const v = melhor.serie.c[k];
    if (!dt || v == null) continue;
    if (desde && dt < desde) continue;
    if (dt > limite) continue;
    d.push(dt);
    c.push(v);
  }
  return { ticker: melhor.ticker, d, c, ultimaData: d[d.length - 1] || null };
}

/*
 * Último preço da PRÓPRIA classe, para o cálculo de valor de mercado.
 *
 * Vive aqui, e não no chamador, porque server.js e api/ativo.js montavam a
 * mesma função e uma delas podia esquecer o modo estrito, que é justamente o
 * que separa "esta classe negocia" de "alguma classe da empresa negocia".
 */
export async function precoDaClasse(ticker) {
  const s = await serieDoAtivo(ticker, { estrito: true });
  return s.c.length ? s.c[s.c.length - 1] : null;
}

/** Recorte enxuto da base, para publicar no bundle da função. */
export function recortar(baseCompleta, tickers, desde) {
  const inicio = Math.max(0, baseCompleta.datas.findIndex((d) => d >= desde));
  const datas = baseCompleta.datas.slice(inicio);
  const series = {};
  for (const t of tickers) {
    const s = baseCompleta.series[t];
    if (!s?.c?.length) continue;
    const corte = Math.max(0, inicio - s.i);
    const c = s.c.slice(corte);
    if (!c.length) continue;
    series[t] = { i: Math.max(0, s.i - inicio), c };
  }
  return { datas, series };
}
