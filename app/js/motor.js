// Motor de alocação da Brazil Wealth. Módulo PURO (sem I/O, sem API, sem dependência).
//
// Substitui, no Prisma: `api/_bw-motor.js` (carta) e `app/js/bwp-alvo.js` (proposta).
// As bandas vêm do `saa.json` do Passo 1, passado como argumento; nada de banda no código.
// Especificação: 2-motor/ESPECIFICACAO-MOTOR.md. Conferência: 2-motor/motor.test.mjs.

const LIQUIDEZ = 'RF Pós-fixada';
const TOLERADAS = ['Multimercados', 'Previdência']; // AV-11 e AV-12: alvo zero, tolerado até o teto
const EPS = 1e-9;

function erro(msg) { const e = new Error(msg); e.motor = true; return e; }
const soma = (xs) => xs.reduce((a, b) => a + b, 0);

/** Versão da SAA: { id, classes, bandas, perfis }. */
export function versaoSaa(saa, id = saa.vigente) {
  const v = saa.versoes[id];
  if (!v) throw erro(`Versão SAA desconhecida: ${id}.`);
  return { id, classes: v.classes, bandas: v.bandas, perfis: saa.perfis };
}

/** Banda depois do modificador de governança. O alvo nunca muda. */
export function bandaEfetiva([min, alvo, max], disc) {
  if (disc === 'HIBRIDO') return [min, max];
  if (disc === 'DELEGADOR') return [alvo - (alvo - min) * 0.5, alvo + (max - alvo) * 0.5];
  if (disc === 'PARTICIPATIVO') return [Math.max(0, alvo - (alvo - min) * 1.5), alvo + (max - alvo) * 1.5];
  throw erro(`Discricionariedade inválida: ${disc}.`);
}

/** Classes com banda 0 · 0 · 0 no perfil: fora da carteira-alvo. */
export function foraDaSaa(V, perfil) {
  const i = V.perfis.indexOf(perfil);
  return V.classes.filter((c) => V.bandas[c][i].every((x) => x === 0));
}

/**
 * Passos 0 a 6. Entrada:
 *   { patrimonio, perfil, scores: {classe: 0-100}, necessidadeLiquidez = 0,
 *     discricionariedade = 'HIBRIDO', multiplicadores = {}, fixas = {classe: R$} }
 * Saída: { classes: [{ classe, tatico, final, valor }] (em %, % e R$), capitalRisco, avisos }.
 */
export function rodar(V, e) {
  const { patrimonio: total, perfil } = e;
  const liq = e.necessidadeLiquidez ?? 0;
  const disc = (e.discricionariedade || 'HIBRIDO').toUpperCase();
  const i = V.perfis.indexOf(perfil);
  if (i < 0) throw erro(`Perfil inválido: ${perfil}.`);
  if (!(total > 0) || !(liq >= 0)) throw erro('Patrimônio maior que zero e liquidez não negativa.');
  if (liq > total) throw erro('Necessidade de liquidez maior que o patrimônio.');
  const sc = { Multimercados: 0, Previdência: 0, ...e.scores };
  const extras = Object.keys(sc).filter((c) => !V.classes.includes(c));
  const faltam = V.classes.filter((c) => !(c in sc));
  if (extras.length || faltam.length) throw erro(`Scores não batem com a versão ${V.id}: ${[...faltam.map((c) => `falta ${c}`), ...extras.map((c) => `sobra ${c}`)].join(', ')}.`);
  for (const c of V.classes) if (!(sc[c] >= 0 && sc[c] <= 100)) throw erro(`Score de ${c} fora de 0 a 100: ${sc[c]}.`);

  const cr = total - liq; // passo 1
  const bruto = Object.fromEntries(V.classes.map((c) => { // passos 2 e 3
    const [mn, mx] = bandaEfetiva(V.bandas[c][i], disc);
    return [c, mn + (mx - mn) * sc[c] / 100];
  }));
  const s = soma(Object.values(bruto));
  const tatico = Object.fromEntries(V.classes.map((c) => [c, bruto[c] / s])); // passo 4

  const mult = e.multiplicadores || {}; const fixas = e.fixas || {}; // passo 4b
  for (const c of [...Object.keys(mult), ...Object.keys(fixas)]) if (!V.classes.includes(c)) throw erro(`Classe desconhecida no ajuste: ${c}.`);
  for (const [c, m] of Object.entries(mult)) if (!(m >= 0 && m <= 1)) throw erro(`Multiplicador de ${c} fora de 0 a 1: ${m}.`);
  let valor;
  if (Object.keys(mult).length || Object.keys(fixas).length) {
    const aj = Object.fromEntries(V.classes.map((c) => [c, tatico[c] * (mult[c] ?? 1)]));
    const livre = cr - soma(Object.values(fixas));
    if (livre < -EPS) throw erro('Classes fixadas somam mais que o capital de risco.');
    const base = soma(V.classes.filter((c) => !(c in fixas)).map((c) => aj[c]));
    if (base <= EPS && livre > EPS) throw erro('Ajustes zeraram todas as classes livres e sobrou capital sem destino.');
    valor = Object.fromEntries(V.classes.map((c) => [c, c in fixas ? fixas[c] : (base > EPS ? aj[c] / base * livre : 0)]));
  } else valor = Object.fromEntries(V.classes.map((c) => [c, cr * tatico[c]]));
  valor[LIQUIDEZ] += liq; // passo 5

  const avisos = [];
  for (const [c, v] of Object.entries(fixas)) {
    const max = V.bandas[c][i][2];
    if (v / total * 100 > max + EPS) avisos.push({ id: 'fixada-acima-do-teto', classe: c, pct: v / total * 100, max });
  }
  return { // passo 6
    versao: V.id, perfil, discricionariedade: disc, capitalRisco: cr, liquidez: liq, avisos,
    classes: V.classes.map((c) => ({ classe: c, tatico: tatico[c] * 100, final: valor[c] / total * 100, valor: valor[c] })),
  };
}

/** Pesos como a carta publica: Híbrido, liquidez zero, duas casas, o centésimo que sobra em RF Pós. */
export function pesosDaCarta(V, scores) {
  return Object.fromEntries(V.perfis.map((perfil) => {
    const r = rodar(V, { patrimonio: 1e6, perfil, scores });
    const w = Object.fromEntries(r.classes.map((x) => [x.classe, Math.round(x.final * 100) / 100]));
    w[LIQUIDEZ] = Math.round((w[LIQUIDEZ] + 100 - soma(Object.values(w))) * 100) / 100;
    return [perfil, w];
  }));
}

/**
 * Necessidade de liquidez dos próximos 12 meses, a partir do Bloco 0 do Prisma.
 * necessidadeCaixa: { tipo: 'mensal', valor, inicio: 'MM/AAAA' } | { tipo: 'evento', valor, data: 'AAAA-MM' }
 *   | { tipo: 'nenhuma' } | { tipo: 'não_declarado' }.  dataBase: 'AAAA-MM' (mês da análise).
 * retiradaObservada12m: retirada líquida dos últimos 12 meses lida do extrato (opcional).
 */
export function liquidez12m(necessidadeCaixa, dataBase, retiradaObservada12m = null) {
  const n = necessidadeCaixa || { tipo: 'não_declarado' };
  const mes = (aaaamm) => { const [a, m] = aaaamm.split('-').map(Number); return a * 12 + (m - 1); };
  const base = mes(dataBase);
  if (n.tipo === 'nenhuma') return { valor: 0, origem: 'declarada: nenhuma' };
  if (n.tipo === 'mensal') {
    const [m, a] = n.inicio.split('/').map(Number);
    const ini = Math.max(a * 12 + (m - 1), base);
    const meses = Math.max(0, base + 12 - ini);
    return { valor: n.valor * meses, origem: `declarada: ${meses} retiradas mensais nos próximos 12 meses` };
  }
  if (n.tipo === 'evento') {
    const d = mes(n.data) - base;
    return d >= 0 && d < 12 ? { valor: n.valor, origem: `declarada: evento em ${n.data}` } : { valor: 0, origem: `declarada: evento em ${n.data}, fora dos 12 meses` };
  }
  if (retiradaObservada12m > 0) return { valor: retiradaObservada12m, origem: 'observada no extrato (12 meses)', marca: '[PRELIMINAR]' };
  return { valor: 0, origem: 'não declarada', marca: '[PRELIMINAR]' };
}

/**
 * Pisos por classe que a carteira atual impõe ao alvo (em R$):
 *  - posições que o cliente decidiu manter (AIDs do Bloco 0): piso = soma delas na classe;
 *  - Multimercados e Previdência (AV-11, AV-12): piso = min(atual, teto da banda × patrimônio);
 *  - classe fora da SAA do perfil (banda 0 · 0 · 0) com posição: piso = atual, enquanto durar a transição
 *    (o consultor pode zerar com `transicao: false`).
 * posicoes: [{ aid, classe, valor }]. Devolve { pisos: {classe: R$}, motivos: [{classe, motivo, valor}] }.
 */
export function pisosDaCarteira(V, { perfil, patrimonio, posicoes, manter = [], transicao = true }) {
  const i = V.perfis.indexOf(perfil);
  const atual = {}; const mantida = {};
  const mset = new Set(manter);
  for (const p of posicoes) {
    atual[p.classe] = (atual[p.classe] || 0) + p.valor;
    if (mset.has(p.aid)) mantida[p.classe] = (mantida[p.classe] || 0) + p.valor;
  }
  const pisos = {}; const motivos = [];
  const subir = (c, v, motivo) => { if (v > (pisos[c] || 0)) pisos[c] = v; motivos.push({ classe: c, motivo, valor: v }); };
  for (const [c, v] of Object.entries(mantida)) subir(c, v, 'posições que o cliente decidiu manter');
  for (const c of TOLERADAS) if (atual[c] > 0) subir(c, Math.min(atual[c], V.bandas[c][i][2] / 100 * patrimonio), 'tolerada até o teto da banda (alvo zero)');
  if (transicao) for (const c of foraDaSaa(V, perfil)) if (atual[c] > 0) subir(c, atual[c], 'fora da SAA do perfil: mantida durante a transição');
  return { pisos, motivos };
}

/**
 * Alvo do cliente: motor com multiplicadores e pisos. Um piso só vira classe fixada quando o motor
 * daria MENOS que ele; a fixação redistribui o resto, então repete até nenhuma classe livre ficar
 * abaixo do seu piso (termina: a cada volta uma classe a mais fica fixa).
 */
export function alvoDoCliente(V, e, pisos = {}) {
  const fixas = { ...(e.fixas || {}) };
  for (let volta = 0; volta <= V.classes.length; volta++) {
    const r = rodar(V, { ...e, fixas });
    const abaixo = r.classes.filter((x) => !(x.classe in fixas) && (pisos[x.classe] || 0) > x.valor + 0.005);
    if (!abaixo.length) return { ...r, fixadas: fixas };
    for (const x of abaixo) fixas[x.classe] = pisos[x.classe] - (x.classe === LIQUIDEZ ? r.liquidez : 0);
  }
  throw erro('Pisos não convergiram.');
}

/** Valores em R$ com centavos que somam o patrimônio exato (o centavo que sobra vai para RF Pós). */
export function arredondarReais(classes, patrimonio) {
  const out = classes.map((x) => ({ ...x, valor: Math.round(x.valor * 100) / 100 }));
  const dif = Math.round((patrimonio - soma(out.map((x) => x.valor))) * 100) / 100;
  const k = out.findIndex((x) => x.classe === LIQUIDEZ);
  out[k].valor = Math.round((out[k].valor + dif) * 100) / 100;
  return out.map((x) => ({ ...x, final: x.valor / patrimonio * 100 }));
}

/** Movimentos por classe: alvo contra atual. atual: {classe: R$}. */
export function movimentos(alvo, atual) {
  return alvo.map((x) => ({ classe: x.classe, atual: atual[x.classe] || 0, alvo: x.valor, delta: x.valor - (atual[x.classe] || 0) }));
}

/**
 * Pacote completo da proposta: o que a tela, a apresentação e o catálogo de fatos usam.
 * e: { patrimonio, perfil, scores, necessidadeLiquidez, discricionariedade, multiplicadores,
 *      posicoes, manter, transicao, gradesAlternativas: [{ nome, scores }] }.
 */
export function propostaDoMotor(V, e) {
  const atual = {};
  for (const p of e.posicoes || []) atual[p.classe] = (atual[p.classe] || 0) + p.valor;
  const { pisos, motivos } = pisosDaCarteira(V, e);
  const base = { patrimonio: e.patrimonio, perfil: e.perfil, scores: e.scores, necessidadeLiquidez: e.necessidadeLiquidez, discricionariedade: e.discricionariedade };
  const mult = e.multiplicadores || {};

  const puro = rodar(V, base);
  const proposta = alvoDoCliente(V, { ...base, multiplicadores: mult }, pisos);
  const cenarios = [
    { nome: 'Carta integral', descricao: 'motor sem ajuste nenhum', r: puro },
    { nome: 'Proposta', descricao: 'restrições e posições mantidas aplicadas', r: proposta },
  ];
  const parciais = Object.entries(mult).filter(([, m]) => m > 0 && m < 1);
  if (parciais.length) {
    const total = { ...mult, ...Object.fromEntries(parciais.map(([c]) => [c, 0])) };
    cenarios.unshift({ nome: 'Restrição total', descricao: `zera ${parciais.map(([c]) => c).join(', ')}`, r: alvoDoCliente(V, { ...base, multiplicadores: total }, pisos) });
  }
  for (const g of e.gradesAlternativas || []) cenarios.push({ nome: g.nome, descricao: 'grade condicionada da carta', r: alvoDoCliente(V, { ...base, scores: g.scores, multiplicadores: mult }, pisos) });

  const agregado = (r) => {
    const v = Object.fromEntries(r.classes.map((x) => [x.classe, x.final]));
    const rv = ['RV Conservadora', 'RV Agressiva', 'Fundos Imobiliários', 'RV Exterior'].reduce((a, c) => a + (v[c] || 0), 0);
    const ext = (v['RF Exterior'] || 0) + (v['RV Exterior'] || 0);
    return { rendaVariavel: rv, exterior: ext };
  };
  const alvo = arredondarReais(proposta.classes, e.patrimonio);
  return {
    versao: V.id, perfil: e.perfil, discricionariedade: proposta.discricionariedade,
    liquidez: proposta.liquidez, pisos: motivos, fixadas: proposta.fixadas, avisos: proposta.avisos,
    alvo,
    desvioContraCarta: alvo.map((x, k) => ({ classe: x.classe, pp: x.final - puro.classes[k].final })),
    movimentos: movimentos(alvo, atual),
    cenarios: cenarios.map((c) => ({ nome: c.nome, descricao: c.descricao, classes: c.r.classes.map((x) => ({ classe: x.classe, final: x.final, valor: x.valor })), ...agregado(c.r) })),
  };
}
