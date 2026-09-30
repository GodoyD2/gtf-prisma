// Pares do setor: os mesmos múltiplos, lado a lado, para quem compete.
//
// Múltiplo sozinho não diz se está caro. O Itaú a 10 vezes lucro só quer dizer
// alguma coisa ao lado do Bradesco a 7 e do BTG a 14, e é essa comparação que
// a mesa faz de cabeça antes de qualquer recomendação.
//
// Nada aqui é calculado de um jeito diferente do resto da tela: cada par passa
// pelo MESMO `multiplosDoAtivo`, com as mesmas recusas. Par que não fecha
// aparece com traço, nunca com número de outra fonte.

import { listarCobertos, consultarAtivo } from './_sellside.js';
import { consultarFundamentos } from './_fundamentos.js';
import { serieDoAtivo, precoDaClasse, emissorNegociado } from './_precos-ativo.js';
import { multiplosDoAtivo } from './_multiplos.js';

let setores = null;

async function carregarSetores() {
  if (setores) return setores;
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const arquivo = path.join(raiz, 'cache', 'simulador-setores.json');
    if (fs.existsSync(arquivo)) setores = JSON.parse(fs.readFileSync(arquivo, 'utf8')).setores || {};
  } catch { /* cai no bundle */ }
  if (!setores) {
    try { setores = (await import('./_ativo-dados.js')).setores || {}; } catch { setores = {}; }
  }
  return setores;
}

/*
 * O grupo começa estreito e só alarga quando fica pequeno demais.
 *
 * O segmento da B3 é o recorte que a mesa usa: "Bancos" não se compara com
 * "Seguradoras" mesmo os dois sendo Financeiro. Mas 19 dos 54 segmentos do
 * acervo têm uma empresa só, e uma tabela de um par não é comparação nenhuma.
 * Nesses casos sobe um nível, e a tela diz qual recorte está vendo.
 */
const NIVEIS = [
  ['segmento', (s) => s.segmento],
  ['subsetor', (s) => s.subsetor],
  ['setor', (s) => s.setor],
];

const MINIMO = 3;

const mediana = (v) => {
  const o = v.filter(Number.isFinite).sort((a, b) => a - b);
  if (!o.length) return null;
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

/** Múltiplos de uma empresa, no formato enxuto da tabela de pares. */
async function medir(coberto) {
  const alvo = coberto.principal || coberto.prefixo;
  const emissor = emissorNegociado(coberto.prefixo);
  const serie = await serieDoAtivo(alvo);
  const preco = serie.c.length ? serie.c[serie.c.length - 1] : null;
  const fundamentos = await consultarFundamentos(emissor);
  const m = await multiplosDoAtivo({
    prefixo: emissor, ticker: serie.ticker, preco, fundamentos, precoDe: precoDaClasse,
  });

  // O P/L projetado sai do mesmo consenso da tela do ativo, sem atalho.
  const a = await consultarAtivo(alvo, { serie });
  const anoCorrente = new Date().getFullYear();
  const proj = (a.projecoes || []).find((p) => p.ano === anoCorrente && p.epsMediano > 0);

  return {
    prefixo: coberto.prefixo,
    ticker: serie.ticker || alvo,
    nome: coberto.nome || '',
    preco,
    valorDeMercado: m.valorDeMercado,
    pl: m.pl,
    pvp: m.pvp,
    evEbitda: m.evEbitda,
    plProjetado: proj && preco ? preco / proj.epsMediano : null,
    anoProjetado: proj ? proj.ano : null,
    financeira: !!m.financeira,
    distorcido: !!(m.lucroDistorcido || m.ebitDistorcido),
    documentos: coberto.documentos || 0,
  };
}

/**
 * Empresas do mesmo recorte setorial, com os múltiplos lado a lado.
 * @returns {{ recorte: string, grupo: string, pares: object[], mediana: object } | null}
 */
export async function paresDoSetor(prefixo, { limite = 14 } = {}) {
  const todos = await carregarSetores();
  const emissor = emissorNegociado(String(prefixo || '').toUpperCase());
  const meu = todos[emissor] || todos[String(prefixo || '').toUpperCase()];
  if (!meu) return null;

  const cobertos = await listarCobertos();
  const setorDe = (c) => todos[emissorNegociado(c.prefixo)] || todos[c.prefixo] || null;

  let escolhido = null;
  for (const [nome, campo] of NIVEIS) {
    const grupo = cobertos.filter((c) => {
      const s = setorDe(c);
      return s && campo(s) && campo(s) === campo(meu);
    });
    if (grupo.length >= MINIMO || nome === 'setor') {
      escolhido = { recorte: nome, grupo: campo(meu), lista: grupo };
      if (grupo.length >= MINIMO) break;
    }
  }
  if (!escolhido || escolhido.lista.length < 2) return null;

  /*
   * Quando o grupo é grande, entram os mais cobertos pelo acervo.
   *
   * "Energia Elétrica" tem catorze empresas e a tabela vira parede. Cortar pelo
   * número de relatórios mantém quem a mesa de fato acompanha, e a empresa
   * aberta na tela entra sempre, mesmo que seja a menos coberta de todas.
   */
  const ordenados = [...escolhido.lista].sort((a, b) => b.documentos - a.documentos);
  const dentro = ordenados.slice(0, limite);
  if (!dentro.some((c) => emissorNegociado(c.prefixo) === emissor)) {
    const eu = ordenados.find((c) => emissorNegociado(c.prefixo) === emissor);
    if (eu) dentro[dentro.length - 1] = eu;
  }

  const pares = [];
  for (const c of dentro) pares.push(await medir(c));
  pares.sort((a, b) => (b.valorDeMercado || 0) - (a.valorDeMercado || 0));

  return {
    recorte: escolhido.recorte,
    grupo: escolhido.grupo,
    total: escolhido.lista.length,
    pares,
    mediana: {
      pl: mediana(pares.map((p) => p.pl)),
      pvp: mediana(pares.map((p) => p.pvp)),
      evEbitda: mediana(pares.map((p) => p.evEbitda)),
      plProjetado: mediana(pares.map((p) => p.plProjetado)),
    },
  };
}
