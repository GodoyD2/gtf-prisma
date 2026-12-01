// Conferência da Carta Macro dos clientes contra a carta técnica do mesmo mês.
//
// A versão dos clientes é curta, sem score e sem peso por perfil. Todo número dela tem de existir no texto da
// técnica, com a mesma unidade; peso do motor, score solto e data que a técnica não diz bloqueiam a gravação;
// jargão de mesa e parágrafo longo pedem revisão. A voz é a mesma da técnica (verificarVoz). O sigilo (nomes,
// termos da casa) é conferido sobre o documento inteiro pelo script, com a mesma varredura da técnica.

import { createHash } from 'node:crypto';
import { extrairNumeros, verificarVoz, RE_ANTITESE } from './_bw-verificar.js';
import { ESTRUTURA, frasesDoTexto } from '../app/js/bw-resumida-regras.js';

const fin = Number.isFinite;
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');

/** Todo texto da técnica que pode sustentar um número da versão dos clientes. A alocação por perfil fica de fora. */
export function textosDaTecnica(grupos, ordem, carta) {
  const out = [];
  if (carta?.tese) out.push(String(carta.tese));
  for (const g of ordem || Object.keys(grupos || {})) {
    for (const s of grupos?.[g]?.secoes || []) {
      if (s.id === 'alocacao') continue;
      for (const t of [s.titulo, s.manchete, ...(s.blocos || []).flatMap((b) => [b.titulo, b.texto])]) if (t) out.push(String(t));
    }
  }
  return out;
}

/**
 * Impressão digital do que a versão dos clientes leva da técnica: o texto, a grade (classe, score de hoje e o
 * anterior) e as datas do comitê e dos dados. Gravada junto do texto dos clientes; se a técnica mudar depois, a
 * tela avisa que o texto dos clientes saiu de outra versão e precisa ser conferido ou refeito.
 */
export function hashDaTecnica({ carta, grupos, ordem }) {
  const grade = (carta?.grade?.classes || []).map((l) => [l.classe, l.score ?? null, l.anterior ?? null]);
  const base = JSON.stringify({ textos: textosDaTecnica(grupos, ordem, carta), grade, comite: carta?.comite || null, dados: carta?.painel?.referencia || null });
  return createHash('sha256').update(base).digest('hex').slice(0, 16);
}

/** Pesos e variações do motor, com duas casas e sem sinal: nenhum deles pode sair na versão dos clientes. */
export function pesosProibidos(carta) {
  const set = new Set();
  const anda = (v) => {
    if (fin(v)) { set.add(Math.abs(v).toFixed(2).replace('.', ',')); return; }
    if (Array.isArray(v)) { v.forEach(anda); return; }
    if (v && typeof v === 'object') Object.values(v).forEach(anda);
  };
  const a = carta?.alocacao || {};
  for (const k of ['pesos', 'agregados', 'variacoes', 'anteriores', 'agregadosAntes']) anda(a[k]);
  anda(carta?.anterior?.pesos);
  set.delete('0,00');
  return set;
}

/** Scores da grade (de hoje e da carta anterior): um inteiro solto igual a eles é score vazando. */
function scoresDaGrade(carta) {
  const s = new Set();
  for (const l of carta?.grade?.classes || []) for (const v of [l.score, l.anterior]) if (fin(v)) s.add(v);
  return s;
}

// Unidade de cada número, em famílias: "1,50%" e "1,50 pp" não são o mesmo dado.
const FAMILIA = { '%': '%', pp: 'pp', 'p.p.': 'pp', bps: 'bps', bp: 'bps', pb: 'bps', 'R$': 'R$', 'US$': 'US$', pontos: 'pontos', pts: 'pontos', mil: 'mil', mi: 'mi', bi: 'bi', tri: 'tri', x: 'x', '': '' };
const familia = (n, depois) => {
  // "1,5 ponto percentual" é pp por extenso ("ponto" não é unidade do extrator); em "1,5 pontos percentuais" o
  // extrator já leva "pontos" como unidade e o "percentuais" fica depois.
  if (!n.unidade && /^\s*pontos?\s+percentua/i.test(depois)) return 'pp';
  if (/^pontos$/i.test(n.unidade) && /^\s*percentua/i.test(depois)) return 'pp';
  return FAMILIA[n.unidade] ?? n.unidade;
};
const depoisDe = (texto, n) => { const i = String(texto).indexOf(n.bruto, n.inicio); return String(texto).slice((i < 0 ? n.inicio : i) + n.bruto.length); };
// O texto vem com acento ("março"); a lista é sem acento para o indexOf.
const MESES_RE = MESES.map((m) => (m === 'marco' ? 'mar[cç]o' : m)).join('|');
const RE_DIA_DO_MES = new RegExp(`^\\s+de\\s+(${MESES_RE})\\b`, 'i');
// "9 e 10 de dezembro": o primeiro dia é data do mesmo mês.
const RE_PAR_DO_MES = new RegExp(`^\\s*(?:e|a|-)\\s*(\\d{1,2})\\s+de\\s+(${MESES_RE})\\b`, 'i');
// Datas por extenso na técnica ("10 de dezembro", "9 e 10 de dezembro") também sustentam um "10/12" no texto dos clientes.
const RE_DATA_EXTENSO = new RegExp(`(?<!\\d)(\\d{1,2})(?:\\s*(?:e|a|-)\\s*(\\d{1,2}))?\\s+de\\s+(${MESES_RE})\\b`, 'gi');
const numMes = (nome) => String(MESES.indexOf(semAcento(nome)) + 1).padStart(2, '0');
const contexto = (t, i, tam = 60) => String(t).slice(Math.max(0, i - tam), i + tam);

/** Palavras de mesa que o cliente não precisa ler: pedem revisão, não bloqueiam. */
export const JARGAO = [
  'bps', 'bp', 'duration', 'overweight', 'underweight', 'score', 'scores', 'carrego', 'ettj', 'implicita', 'hedge', 'ucits',
  'high grade', 'high yield', 'spread', 'spreads', 'vertice', 'vertices', 'fedwatch', 'capex', 'guidance', 'hyperscaler',
  'hyperscalers', 'stock picking', 'equal weight', 'tranche', 'tranches', 'strong ow', 'strong uw', 'pp', 'dot plot',
  'payroll', 'yield', 'yields', 'treasury', 'treasuries', 'fomc', 'dominancia fiscal', 'ex-post', 'ex-ante', 'transcricao',
];
// Siglas que só são jargão em caixa alta ("ow" pode ser parte de nome próprio).
export const JARGAO_SIGLAS = ['OW', 'UW', 'SEP', 'HY', 'IG', 'DI', 'NTN-B', 'LTN', 'p.p.'];
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RE_JARGAO = new RegExp(`(?<![\\p{L}\\p{N}])(${JARGAO.map(escRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
const RE_SIGLAS = new RegExp(`(?<![\\p{L}\\p{N}])(${JARGAO_SIGLAS.map(escRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu');

const vazio = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)
  || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

/** A forma do texto: parte que falta vira erro aqui, nunca uma página em branco no PDF. */
export function conferirEstrutura(texto, carta) {
  const itens = [];
  const erro = (caminho, motivo, status = 'bloqueado') => itens.push({ caminho, trecho: '', contexto: '', status, origem: 'estrutura', motivo });
  for (const [parte, campos] of Object.entries(ESTRUTURA)) {
    const p = texto?.[parte];
    if (!p || typeof p !== 'object') { erro(parte, `Falta a parte "${parte}".`); continue; }
    for (const c of campos) if (vazio(p[c])) erro(`${parte}.${c}`, `Falta "${c}" em "${parte}".`);
  }
  const lista = (caminho, v, min, max, campos) => {
    if (!Array.isArray(v)) return;
    if (v.length < min || v.length > max) erro(caminho, min === max ? `Precisa de ${min} itens; vieram ${v.length}.` : `Precisa de ${min} a ${max} itens; vieram ${v.length}.`);
    v.forEach((x, i) => {
      if (!campos) { if (typeof x !== 'string' || !x.trim()) erro(`${caminho}[${i}]`, 'Item vazio.'); return; }
      for (const c of campos) if (typeof x?.[c] !== 'string' || !x[c].trim()) erro(`${caminho}[${i}].${c}`, `Item sem "${c}".`);
    });
  };
  lista('capa.kpis', texto?.capa?.kpis, 2, 4, ['rotulo', 'valor', 'nota']);
  lista('resumo.destaques', texto?.resumo?.destaques, 3, 3, ['titulo', 'texto']);
  lista('exterior.blocos', texto?.exterior?.blocos, 2, 5, ['titulo', 'texto']);
  lista('brasil.blocos', texto?.brasil?.blocos, 2, 5, ['titulo', 'texto']);
  lista('riscos.itens', texto?.riscos?.itens, 3, 6, ['titulo', 'texto']);
  lista('praticas.itens', texto?.praticas?.itens, 3, 8, null);
  lista('fechamento.calendario', texto?.fechamento?.calendario, 1, 6, ['quando', 'o']);
  const cl = texto?.posicionamento?.classes;
  if (cl && typeof cl === 'object' && !Array.isArray(cl)) {
    const grade = (carta?.grade?.classes || []).map((l) => l.classe);
    for (const c of grade) if (typeof cl[c] !== 'string' || !cl[c].trim()) erro(`posicionamento.classes.${c}`, `Falta o texto de ${c}.`);
    for (const c of Object.keys(cl)) if (!grade.includes(c)) erro(`posicionamento.classes.${c}`, `"${c}" não está na grade da técnica.`, 'revisar');
  }
  return itens;
}

/**
 * Confere o texto dos clientes contra a técnica.
 * Devolve `itens` (cada achado com caminho, trecho, status e motivo), `resumo` e a contagem de números.
 */
export function conferirResumida({ texto, carta, grupos, ordem, fontesExtras = [] }) {
  const itens = [];
  const fontes = [...textosDaTecnica(grupos, ordem, carta), ...fontesExtras.map(String)];
  const porChave = new Map();
  for (const f of fontes) {
    for (const n of extrairNumeros(f)) {
      const fam = familia(n, depoisDe(f, n));
      if (!porChave.has(n.chave)) porChave.set(n.chave, []);
      porChave.get(n.chave).push({ fam, sinal: n.sinal });
    }
  }
  const datasDaFonte = new Set();
  for (const f of fontes) for (const m of f.matchAll(/(?<!\d)(\d{1,2})\/(\d{2})(?![\d])/g)) datasDaFonte.add(`${m[1].padStart(2, '0')}/${m[2]}`);
  for (const f of fontes) {
    for (const m of f.matchAll(RE_DATA_EXTENSO)) {
      for (const dia of [m[1], m[2]]) if (dia && Number(dia) >= 1 && Number(dia) <= 31) datasDaFonte.add(`${dia.padStart(2, '0')}/${numMes(m[3])}`);
    }
  }
  for (const iso of [carta?.comite, carta?.painel?.referencia]) if (iso) datasDaFonte.add(ddmm(iso));
  const proibidos = pesosProibidos(carta);
  const scores = scoresDaGrade(carta);
  let total = 0;
  let conferidos = 0;
  const achado = (caminho, t, i, trecho, status, origem, motivo) => itens.push({ caminho, trecho, contexto: contexto(t, i), status, origem, motivo });

  let antiteses = 0;
  for (const { caminho, texto: t } of frasesDoTexto(texto)) {
    // "Não é X, é Y" no máximo uma vez na carta inteira. A segunda dentro do mesmo campo o verificarVoz já marca;
    // aqui fica a primeira de cada campo depois da primeira da carta.
    const reenquadra = [...t.matchAll(RE_ANTITESE)];
    if (reenquadra.length && antiteses) achado(caminho, t, reenquadra[0].index, reenquadra[0][0], 'revisar', 'voz', 'Reenquadramento "não é X, é Y" de novo: na carta dos clientes, no máximo um. Diga direto o que é.');
    antiteses += reenquadra.length;
    for (const m of t.matchAll(/\[VERIFICAR/gi)) achado(caminho, t, m.index, m[0], 'bloqueado', 'verificar', 'Marca [VERIFICAR] ainda no texto.');

    // Datas no formato dd/mm: a técnica tem de dizer a mesma data.
    for (const m of t.matchAll(/(?<!\d)(\d{1,2})\/(\d{2})(?![\d])/g)) {
      const d = `${m[1].padStart(2, '0')}/${m[2]}`;
      if (!datasDaFonte.has(d)) achado(caminho, t, m.index, m[0], 'bloqueado', 'data', `A data ${d} não aparece na carta técnica.`);
    }

    for (const n of extrairNumeros(t)) {
      const depois = depoisDe(t, n);
      // "27 de novembro" é data: confere como dd/mm.
      const mes = depois.match(RE_DIA_DO_MES);
      const par = mes ? null : depois.match(RE_PAR_DO_MES);
      const nomeMes = mes?.[1] || par?.[2];
      if (nomeMes && !n.unidade && !n.casas && n.absoluto >= 1 && n.absoluto <= 31) {
        const d = `${String(n.absoluto).padStart(2, '0')}/${numMes(nomeMes)}`;
        if (!datasDaFonte.has(d)) achado(caminho, t, n.inicio, `${n.bruto}${(mes || par)[0]}`, 'bloqueado', 'data', `A data ${d} não aparece na carta técnica.`);
        continue;
      }
      total += 1;
      const fam = familia(n, depois);
      if ((fam === '%' || fam === 'pp') && proibidos.has(n.chave)) {
        achado(caminho, t, n.inicio, n.bruto, 'bloqueado', 'peso', `${n.bruto} é um peso ou variação do motor de alocação, que não sai na versão dos clientes.`);
        continue;
      }
      if (!fam && !n.casas && !n.sinal && scores.has(n.absoluto)) {
        achado(caminho, t, n.inicio, n.bruto, 'bloqueado', 'score', `${n.bruto} solto é um score da grade. Escreva por extenso ou com a unidade.`);
        continue;
      }
      const naFonte = porChave.get(n.chave);
      if (!naFonte) {
        achado(caminho, t, n.inicio, n.bruto, 'bloqueado', 'numero', `${n.bruto} não aparece na carta técnica.`);
        continue;
      }
      if (fam && !naFonte.some((x) => x.fam === fam || x.fam === '')) {
        achado(caminho, t, n.inicio, n.bruto, 'revisar', 'unidade', `${n.bruto} aparece na técnica com outra unidade (${[...new Set(naFonte.map((x) => x.fam || 'sem unidade'))].join(', ')}).`);
        continue;
      }
      if (n.sinal && naFonte.every((x) => x.sinal && x.sinal !== n.sinal)) {
        achado(caminho, t, n.inicio, n.bruto, 'revisar', 'sinal', `${n.bruto} aparece na técnica com o sinal trocado.`);
        continue;
      }
      conferidos += 1;
    }

    for (const m of semAcento(t).matchAll(RE_JARGAO)) achado(caminho, t, m.index, t.slice(m.index, m.index + m[0].length), 'revisar', 'jargao', `"${t.slice(m.index, m.index + m[0].length)}" é termo de mesa: diga em palavras do cliente.`);
    for (const m of t.matchAll(RE_SIGLAS)) achado(caminho, t, m.index, m[0], 'revisar', 'jargao', `"${m[0]}" é sigla de mesa: diga em palavras do cliente.`);

    for (const v of verificarVoz([{ id: caminho, blocos: [{ texto: t }] }])) itens.push({ caminho, trecho: v.trecho, contexto: v.contexto, status: v.status, origem: 'voz', motivo: v.motivo });
    for (const m of t.matchAll(/[—–]/g)) achado(caminho, t, m.index, m[0], 'revisar', 'voz', 'Travessão no texto dos clientes: use ponto ou vírgula.');
  }

  itens.push(...conferirEstrutura(texto, carta));
  const conta = (s) => itens.filter((i) => i.status === s).length;
  return { itens, resumo: { ok: conferidos, revisar: conta('revisar'), bloqueado: conta('bloqueado') }, numeros: { total, conferidos } };
}
