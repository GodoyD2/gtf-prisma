// Guia de Ações: regras e formatos, sem DOM.
//
// Mora em app/js porque a tela usa, e o servidor (api/_guia.js) importa o mesmo
// arquivo: a fila de revisão e a comparação com a edição anterior são calculadas
// dos dois lados (na tela a cada tecla, no servidor ao congelar a edição) e não
// podem divergir.
//
// Uma linha do guia (o que /api/guia devolve em `linhas`):
//   t, nome, n (nome B3), s/ss/seg (classificação B3), faixa (setor de leitura),
//   p (preço), dp (data do preço), a (alvo de consenso, mediana), nc (casas com
//   alvo), ult (último relatório), vm, liq, l, roe, pvp, lpa, pl, ev, dy, ytd, a1
//   e a parte MANUAL, que vem do rascunho: rec ('COMPRA' | 'NEUTRO' | 'VENDA' |
//   null), alvoProprio ({ v, em, por, fonte } | null), nota, conf, manual ({ campo: valor }).
//   `fonte` diz de onde saiu o alvo escolhido: { tipo: 'casa' | 'mediana' | 'media' |
//   'recente' | 'proprio', casa, dt, n }. Alvo gravado sem `fonte` é 'proprio' (digitado).

export const REC = {
  COMPRA: { r: 'Compra', c: 'compra', k: 'C', nivel: 2 },
  NEUTRO: { r: 'Neutro', c: 'neutro', k: 'N', nivel: 1 },
  VENDA: { r: 'Venda', c: 'venda', k: 'V', nivel: 0 },
};
export const RECS = ['COMPRA', 'NEUTRO', 'VENDA'];
export const REC_DA_TECLA = { C: 'COMPRA', N: 'NEUTRO', V: 'VENDA' };

/** Limiares da fila de revisão. */
export const LIMITES = { diasAlvoAntigo: 90, potencialAlto: 0.8 };

export const MOTIVO = {
  rec: { r: 'Sem recomendação', c: 'gui-m-rec' },
  alto: { r: 'Potencial acima de 80%', c: 'gui-m-alto' },
  antigo: { r: 'Alvo com mais de 90 dias', c: 'gui-m-antigo' },
  acima: { r: 'Preço acima do alvo', c: 'gui-m-acima' },
};

/** Indicadores que aceitam valor digitado por cima do automático. */
export const CAMPOS_MANUAIS = ['vm', 'liq', 'l', 'roe', 'lpa', 'pl', 'pvp', 'ev', 'dle', 'dbp', 'dy', 'ytd', 'a1'];
/**
 * No Guia de BDRs nada se sobrepõe: as colunas são preço, volume e desempenho da B3, que não têm o
 * que corrigir à mão, e múltiplo da empresa lá fora digitado sem fonte envelheceria calado.
 */
export const CAMPOS_MANUAIS_BDRS = [];

// `Number(null)` é 0 e passa em isFinite: só número de verdade conta.
export const ok = (v) => typeof v === 'number' && Number.isFinite(v);

export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Valor de um indicador: o digitado, se houver; senão o automático. */
export const valorDe = (r, c) => (r.manual && c in r.manual ? r.manual[c] : r[c]);
export const temProprio = (r) => ok(r.alvoProprio?.v);
export const alvoDe = (r) => (temProprio(r) ? r.alvoProprio.v : r.a);
export function potencialDe(r) {
  const a = alvoDe(r);
  return ok(a) && ok(r.p) && r.p > 0 ? a / r.p - 1 : null;
}
export const diasDoAlvo = (r, hoje) => (r.ult ? diasEntre(r.ult, hoje) : null);

// ------------------------------------------------------- de onde veio o alvo

/*
 * O alvo que substitui o consenso leva a origem junto: digitado pela equipe
 * ('proprio'), o de uma casa específica ('casa'), a média das casas ('media'),
 * a revisão mais recente ('recente') ou a mediana fixada no dia ('mediana').
 * Sem alvo próprio vale o consenso, que é a mediana viva das casas.
 */
export const FONTES = ['casa', 'mediana', 'media', 'recente', 'proprio'];
const diaMes = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

/** A fonte só com os campos que o tipo usa; null quando não é fonte. */
export function fonteLimpa(f) {
  if (!f || typeof f !== 'object' || !FONTES.includes(f.tipo)) return null;
  const limpa = { tipo: f.tipo };
  if (['casa', 'recente'].includes(f.tipo) && typeof f.casa === 'string' && f.casa.trim()) limpa.casa = f.casa.trim().slice(0, 60);
  if (f.tipo !== 'proprio' && /^\d{4}-\d{2}-\d{2}$/.test(String(f.dt || ''))) limpa.dt = f.dt;
  if (['media', 'mediana'].includes(f.tipo) && ok(f.n) && f.n > 0) limpa.n = f.n;
  return limpa;
}
/** A fonte do alvo próprio de uma linha; alvo gravado antes de existir fonte é digitado. */
export const fonteDe = (r) => (temProprio(r) ? fonteLimpa(r.alvoProprio.fonte) || { tipo: 'proprio' } : null);
export function mesmaFonte(a, b) {
  const x = fonteLimpa(a);
  const y = fonteLimpa(b);
  if (!x || !y) return !x && !y;
  return x.tipo === y.tipo && (x.casa || '') === (y.casa || '') && (x.dt || '') === (y.dt || '') && (x.n || 0) === (y.n || 0);
}
const casasTxt = (n) => `${n} ${n === 1 ? 'casa' : 'casas'}`;
/** "BTG · 26/10", "média · 6 casas", "recente · BTG 26/10", "próprio". */
export function rotuloDeFonte(f) {
  const x = fonteLimpa(f);
  if (!x || x.tipo === 'proprio') return 'próprio';
  if (x.tipo === 'casa') return [x.casa || 'casa', diaMes(x.dt)].filter(Boolean).join(' · ');
  if (x.tipo === 'recente') return `recente · ${[x.casa, diaMes(x.dt)].filter(Boolean).join(' ')}`.trim();
  if (x.tipo === 'media') return x.n ? `média · ${casasTxt(x.n)}` : 'média das casas';
  return x.n ? `mediana fixada · ${casasTxt(x.n)}` : 'mediana fixada';
}
/** O que vai ao lado do alvo na tabela: a fonte escolhida ou, sem escolha, a mediana das casas. */
export const rotuloDaFonte = (r) => (temProprio(r) ? rotuloDeFonte(fonteDe(r)) : `mediana · ${casasTxt(r.nc || 0)}`);
/** A mesma informação por extenso, para dica e registro. */
export function fontePorExtenso(f) {
  const x = fonteLimpa(f);
  if (!x || x.tipo === 'proprio') return 'próprio da casa, digitado';
  const em = x.dt ? ` de ${dataBR(x.dt)}` : '';
  if (x.tipo === 'casa') return `${x.casa || 'uma casa'}${x.dt ? `, relatório de ${dataBR(x.dt)}` : ''}`;
  if (x.tipo === 'recente') return `revisão mais recente${x.casa ? `, ${x.casa}` : ''}${em}`;
  if (x.tipo === 'media') return `média de ${casasTxt(x.n || 0)}${x.dt ? `, última revisão em ${dataBR(x.dt)}` : ''}`;
  return `mediana de ${casasTxt(x.n || 0)} fixada${x.dt ? `, última revisão em ${dataBR(x.dt)}` : ''}`;
}
/** Letra que acompanha o losango no PDF: c (uma casa), m (média), r (mais recente), d (mediana fixada). Digitado não leva letra. */
export const letraDaFonte = (r) => ({ casa: 'c', media: 'm', recente: 'r', mediana: 'd' }[fonteDe(r)?.tipo] || '');

/**
 * Por que a empresa está na fila de revisão.
 *
 * Sem recomendação entra sempre. Os outros três motivos falam do alvo de
 * CONSENSO: somem quando alguém marca a empresa como conferida nesta edição ou
 * digita um alvo próprio, porque aí o número já passou por uma pessoa.
 */
export function sinais(r, hoje) {
  const f = [];
  if (!r.rec) f.push('rec');
  if (!r.conf && !temProprio(r)) {
    const up = potencialDe(r);
    if (up != null && up > LIMITES.potencialAlto) f.push('alto');
    if (up != null && up < 0) f.push('acima');
    const dias = diasDoAlvo(r, hoje);
    if (dias != null && dias > LIMITES.diasAlvoAntigo) f.push('antigo');
  }
  return f;
}

function pesoNaFila(r, f) {
  let s = 0;
  const up = potencialDe(r) || 0;
  if (f.includes('alto')) s += 2 + Math.min(up, 8) / 2;
  if (f.includes('acima')) s += 2.5;
  if (f.includes('antigo')) s += 1.5;
  if (f.includes('rec')) s += 1;
  return s;
}

/** A fila, do caso mais suspeito para o menos. */
export function fila(linhas, hoje) {
  return linhas.map((r) => ({ r, f: sinais(r, hoje) })).filter((x) => x.f.length)
    .sort((a, b) => pesoNaFila(b.r, b.f) - pesoNaFila(a.r, a.f) || porTamanho(a.r, b.r));
}

export function contagens(linhas, hoje) {
  const c = { COMPRA: 0, NEUTRO: 0, VENDA: 0, vazio: 0, rec: 0, alto: 0, antigo: 0, acima: 0, fila: 0, proprios: 0 };
  for (const r of linhas) {
    if (r.rec) c[r.rec] += 1; else c.vazio += 1;
    if (temProprio(r)) c.proprios += 1;
    const f = sinais(r, hoje);
    if (f.length) c.fila += 1;
    for (const k of f) c[k] += 1;
  }
  c.def = c.COMPRA + c.NEUTRO + c.VENDA;
  return c;
}

/**
 * O que mudou em relação à edição anterior.
 *
 * `anterior.papeis` é { TICKER: { rec, alvo } } da última edição publicada.
 * Sem edição anterior não há com o que comparar: devolve `primeira: true` e
 * listas vazias, em vez de chamar tudo de "novo".
 */
export function mudancas(linhas, anterior) {
  const m = { primeira: !anterior, sobe: [], desce: [], nova: [], alvo: [], entra: [], sai: [], total: 0 };
  if (!anterior) return m;
  const antes = anterior.papeis || {};
  const item = (r, extra) => ({ t: r.t, nome: r.nome, a: r.a, rec: r.rec || null, ...extra });
  for (const r of linhas) {
    const a = antes[r.t];
    if (!a) { m.entra.push(item(r)); continue; }
    const de = a.rec || null;
    const para = r.rec || null;
    if (de !== para) {
      if (!de) m.nova.push(item(r, { de, para }));
      else if (!para || REC[para].nivel < REC[de].nivel) m.desce.push(item(r, { de, para }));
      else m.sobe.push(item(r, { de, para }));
    }
    const alvoAntes = ok(a.alvo) ? a.alvo : null;
    const alvoAgora = temProprio(r) ? r.alvoProprio.v : null;
    if (alvoAntes !== alvoAgora) m.alvo.push(item(r, { de: alvoAntes, para: alvoAgora, fonte: fonteDe(r) }));
  }
  const cobertas = new Set(linhas.map((r) => r.t));
  for (const [t, a] of Object.entries(antes)) if (!cobertas.has(t)) m.sai.push({ t, nome: a.nome || t, rec: a.rec || null });
  m.total = m.sobe.length + m.desce.length + m.nova.length + m.alvo.length + m.entra.length + m.sai.length;
  return m;
}

/**
 * Da maior empresa para a menor. BDR não tem valor de mercado (a B3 descreve o programa, não a
 * companhia lá fora), e aí quem ordena é o volume negociado.
 */
function porTamanho(a, b) {
  return (b.vm || 0) - (a.vm || 0) || (b.liq || 0) - (a.liq || 0);
}

/** Linhas agrupadas nas faixas de leitura, cada faixa da maior empresa para a menor. */
export function agrupar(linhas) {
  const por = new Map();
  for (const r of linhas) { if (!por.has(r.faixa)) por.set(r.faixa, []); por.get(r.faixa).push(r); }
  return [...por.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((nome) => ({ nome, linhas: por.get(nome).sort(porTamanho) }));
}

// ------------------------------------------------------------------ formatos

const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const n0 = nf(0);
export const n1 = nf(1);
export const n2 = nf(2);
export const casas = nf;
export const T = '–';
export const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : T);
export const fPreco = (v) => (ok(v) ? n2.format(v) : T);
export function fPct(v, sinal = true) {
  if (!ok(v)) return T;
  let x = v * 100;
  if (Math.abs(x) < 0.05) x = 0;
  const s = Math.abs(x) >= 100 ? n0.format(x) : n1.format(x);
  return (sinal && x > 0 ? '+' : '') + s + '%';
}
export const fVm = (v, curto) => (!ok(v) ? T : (curto ? '' : 'R$ ') + (Math.abs(v) >= 1e9 ? `${n1.format(v / 1e9)} bi` : `${n0.format(v / 1e6)} mi`));
export const fLiq = (v, curto) => (!ok(v) ? T : (curto ? '' : 'R$ ') + (Math.abs(v) >= 1e9 ? `${n2.format(v / 1e9)} bi` : `${n1.format(v / 1e6)} mi`));
export const fMi = (v, d) => (!ok(v) ? T : nf(d).format(v / 1e6));
export const fX = (v) => (ok(v) ? `${n1.format(v)}x` : T);
export const fX2 = (v) => (ok(v) ? `${n2.format(v)}x` : T);
export function mediana(lista) {
  const a = lista.filter(ok).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function soma(lista) {
  const a = lista.filter(ok);
  return a.length ? a.reduce((x, y) => x + y, 0) : null;
}
/** "48,00", "R$ 1.234,5", "12%" ou "3,2x" -> número. Vazio ou inválido -> null. */
export function lerNumero(texto) {
  let s = String(texto ?? '').trim().replace(/[R$\s%x]/gi, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
/** '2026-11' -> 'Novembro 2026'; '2026-11-r2' (revisão publicada depois) -> 'Novembro 2026, revisão 2'. */
export const mesDaEdicao = (id) => {
  const m = String(id || '').match(/^(\d{4})-(\d{2})(?:-r(\d+))?$/);
  if (!m) return String(id || '');
  return `${MESES[Number(m[2]) - 1]} ${m[1]}${m[3] ? `, revisão ${m[3]}` : ''}`;
};
export function mesSeguinte(id) {
  const ano = Number(id.slice(0, 4));
  const mes = Number(id.slice(5, 7));
  return mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, '0')}`;
}
