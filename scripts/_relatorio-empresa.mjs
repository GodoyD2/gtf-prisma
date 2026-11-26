/*
 * Relatório automático por empresa (site público, seção "Relatório" da página da ação), desde 26/11/2026.
 * Pedido do dono depois do estudo da Parla Research: um texto sobre cada empresa, refeito quando sai balanço ou
 * fato relevante. PURO: monta o pacote de fatos, a chave que decide quando reescrever e a conferência do texto.
 * Quem chama a API e grava é o scripts/site-relatorios.mjs.
 *
 * - O pacote é FECHADO: só número da CVM (historico/balancos, historico/empresas, historico/eventos) e da B3 (o
 *   pacote do site, research/dados.js), já escrito como o texto deve escrever. Variação vem calculada: conta própria
 *   do modelo não passa na conferência.
 * - Fato, nunca opinião: a recomendação é só a do Guia (uma voz só), e o pacote não leva Guia, Sistema de valor,
 *   raio-X nem imprensa (a marcação de empresa da imprensa é larga: "Black Friday das TVs" vinha com PETR4).
 * - A conferência é a dos textos do site (errosDeConteudo): número, ticker e nome próprio do pacote, mais as palavras
 *   de juízo de valor deste texto (barata, atrativa, oportunidade...).
 */
import { errosDeConteudo } from './site-textos.mjs';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const NF = {};
const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesAno = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(0, 4)}`;

/** "R$ 10,86 bi", "R$ 352,4 mi": duas casas em bilhão, para o texto poder arredondar para uma. */
export function reais(v) {
  if (!fin(v)) return 's/d';
  const a = Math.abs(v); const s = v < 0 ? '−' : '';
  if (a >= 1e9) return `${s}R$ ${nf(2).format(a / 1e9)} bi`;
  if (a >= 1e6) return `${s}R$ ${nf(1).format(a / 1e6)} mi`;
  return `${s}R$ ${nf(0).format(a / 1e3)} mil`;
}
const pct = (v, c = 1) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(c).format(Math.abs(v * 100))}%` : 's/d');
const pctSem = (v, c = 1) => (fin(v) ? `${nf(c).format(v * 100)}%` : 's/d');
const vezes = (v) => (fin(v) ? `${nf(1).format(v)}x` : 's/d');
const brl = (v) => (fin(v) ? `R$ ${nf(2).format(v)}` : 's/d');
/** Rótulo do trimestre: "2026-09-30" -> "3T26". */
export const rotuloTri = (fim) => { const m = /^(\d{4})-(\d{2})/.exec(fim || ''); return m ? `${Math.ceil(Number(m[2]) / 3)}T${m[1].slice(2)}` : ''; };
const lucroDe = (q) => (fin(q?.lucroControladores) ? q.lucroControladores : fin(q?.lucroLiquido) ? q.lucroLiquido : null);
/** Variação só quando as duas pontas são positivas: de prejuízo para lucro não vira %. */
const variacao = (a, b) => (fin(a) && fin(b) && a > 0 && b > 0 ? a / b - 1 : null);
const menosAno = (fim) => `${Number(fim.slice(0, 4)) - 1}${fim.slice(4)}`;

/** Os quatro trimestres seguidos que terminam em `fim`, ou null. */
function quatro(tri, fim) {
  const i = tri.findIndex((q) => q.fim === fim);
  if (i < 3) return null;
  const q4 = tri.slice(i - 3, i + 1);
  if (q4.some((q) => q.mesesDoFluxo && q.mesesDoFluxo !== 3)) return null;
  // Seguidos: cada um até ~3 meses depois do anterior.
  for (let k = 1; k < 4; k++) { const d = (new Date(q4[k].fim) - new Date(q4[k - 1].fim)) / 864e5; if (d < 80 || d > 100) return null; }
  return q4;
}
const soma = (qs, f) => (qs && qs.every((q) => fin(f(q))) ? qs.reduce((s, q) => s + f(q), 0) : null);

/**
 * A chave que decide quando reescrever: o trimestre e o exercício mais novos da CVM e o fato relevante mais novo.
 * Mudou a chave, o texto é refeito; o texto também envelhece (ver site-relatorios.mjs).
 */
export function chaveDe({ balancos, eventos }) {
  const tri = (balancos?.trimestral || []).filter((q) => (q.mesesDoFluxo || 3) === 3).map((q) => q.fim).sort().pop() || '';
  const anual = (balancos?.anual || []).map((q) => q.fim).sort().pop() || '';
  const fr = (eventos?.f || []).map((x) => x[0]).sort().pop() || '';
  return `${tri}|${anual}|${fr}`;
}

/**
 * O pacote de fatos de uma empresa, em texto, e as fontes (comunicados da CVM) que o texto pode citar.
 * `e` é a linha do pacote do site; `hoje` e `dataPreco` em ISO.
 */
export function montarPacote({ e, balancos, perfil, eventos, dataPreco, hoje, contexto = '', carimbo = null }) {
  // Nas rodadas do pregão o preço do pacote é o do momento, e os múltiplos ficam no último fechamento.
  const precoEm = carimbo?.texto || `fechamento de ${dataBr(dataPreco)}`;
  const multEm = `fechamento de ${dataBr(carimbo?.indicadores || dataPreco)}`;
  const L = [];
  const fontes = new Map();
  const fin_ = !!(balancos?.financeira || e.fin);
  const tri = (balancos?.trimestral || []).filter((q) => (q.mesesDoFluxo || 3) === 3);
  const anual = balancos?.anual || [];
  L.push('## A empresa');
  L.push(`- Nome: ${e.n}. Papel: ${e.t}${e.outras?.length ? ` (também negocia como ${e.outras.join(', ')})` : ''}. Razão social: ${e.razao || perfil?.razao || 's/d'}.`);
  L.push(`- Classificação da B3: setor ${e.s || 's/d'}, subsetor ${e.ss || 's/d'}, segmento ${e.sg || 's/d'}.${fin_ ? ' Empresa financeira (banco, seguradora ou similar): não tem EBITDA nem dívida líquida comparáveis às de uma indústria.' : ''}`);
  if (e.indices?.length) L.push(`- Nos índices da B3: ${e.indices.map((x) => `${x.nome} com peso de ${nf(2).format(x.peso)}%`).join('; ')}.`);
  if (perfil?.atividade) L.push(`- Atividade declarada à CVM: ${String(perfil.atividade).replace(/\s+/g, ' ').trim()}`);
  if (perfil?.fundacao) {
    const anos = Number(hoje.slice(0, 4)) - Number(perfil.fundacao.slice(0, 4));
    L.push(`- Fundação: ${dataBr(perfil.fundacao)} (${anos} anos em ${hoje.slice(0, 4)}).`);
  }
  if (perfil?.controle) L.push(`- Controle acionário (CVM): ${perfil.controle}.`);
  const acion = (perfil?.acionistas || []).filter((a) => fin(a.total) && a.total >= 1).slice(0, 6);
  if (acion.length) L.push(`- Maiores acionistas (formulário de referência): ${acion.map((a) => `${a.nome} com ${nf(2).format(a.total)}% do capital${a.controlador ? ' (grupo de controle)' : ''}`).join('; ')}.`);
  if (fin(perfil?.freeFloat)) L.push(`- Ações em circulação (free float): ${nf(2).format(perfil.freeFloat)}% do capital.`);
  if (fin(perfil?.empregados)) L.push(`- Empregados: ${nf(0).format(perfil.empregados)}.`);
  L.push('');

  const q = tri[tri.length - 1];
  if (q) {
    const ano = tri.find((x) => x.fim === menosAno(q.fim));
    const ant = tri[tri.length - 2];
    const r = rotuloTri(q.fim); const ra = ano ? rotuloTri(ano.fim) : null; const rp = ant ? rotuloTri(ant.fim) : null;
    const entrega = (eventos?.r || []).find((x) => new RegExp(`\\b${r}\\b`).test(x[1]));
    L.push(`## Último trimestre: ${r} (trimestre encerrado em ${dataBr(q.fim)}${entrega ? `, divulgado em ${dataBr(entrega[0])}` : ''})`);
    const linha = (nome, f, extra = '') => {
      const v = f(q); if (!fin(v)) return;
      const va = ano ? f(ano) : null; const vp = ant ? f(ant) : null;
      const partes = [`${nome}: ${reais(v)} no ${r}`];
      if (fin(va)) partes.push(`${reais(va)} no ${ra}${fin(variacao(v, va)) ? ` (variação em um ano de ${pct(variacao(v, va))})` : ''}`);
      if (fin(vp)) partes.push(`${reais(vp)} no ${rp}${fin(variacao(v, vp)) ? ` (variação no trimestre de ${pct(variacao(v, vp))})` : ''}`);
      L.push(`- ${partes.join('; ')}${extra}.`);
    };
    linha(fin_ ? 'Receitas (plano de contas financeiro)' : 'Receita líquida', (x) => x.receita);
    if (!fin_) linha('EBITDA', (x) => x.ebitda);
    if (!fin_) linha('Lucro operacional (EBIT)', (x) => x.ebit);
    linha('Lucro líquido dos controladores', lucroDe);
    const marg = (nome, f) => { const v = f(q); if (!fin(v)) return; L.push(`- ${nome}: ${pctSem(v)} no ${r}${ano && fin(f(ano)) ? `; ${pctSem(f(ano))} no ${ra}` : ''}${ant && fin(f(ant)) ? `; ${pctSem(f(ant))} no ${rp}` : ''}.`); };
    if (!fin_) { marg('Margem bruta', (x) => x.margemBruta); marg('Margem EBITDA', (x) => x.margemEbitda); }
    marg('Margem líquida', (x) => x.margemLiquida);
    if (!fin_ && fin(q.caixaOperacional)) L.push(`- Caixa gerado pelas operações no ${r}: ${reais(q.caixaOperacional)}${fin(q.capex) ? `; investimento (capex): ${reais(Math.abs(q.capex))}` : ''}${fin(q.fcf) ? `; caixa livre: ${reais(q.fcf)}` : ''}.`);
    if (fin(q.dividendosPagos) && q.dividendosPagos !== 0) L.push(`- Proventos pagos no ${r}: ${reais(Math.abs(q.dividendosPagos))}.`);
    L.push('');

    const q4 = quatro(tri, q.fim); const q4a = ano ? quatro(tri, ano.fim) : null;
    if (q4) {
      L.push(`## Doze meses até ${dataBr(q.fim)} (soma dos quatro últimos trimestres)`);
      const rec = soma(q4, (x) => x.receita); const reca = soma(q4a, (x) => x.receita);
      const luc = soma(q4, lucroDe); const luca = soma(q4a, lucroDe);
      if (fin(rec)) L.push(`- ${fin_ ? 'Receitas' : 'Receita líquida'} em 12 meses: ${reais(rec)}${fin(reca) ? `; ${reais(reca)} nos 12 meses anteriores${fin(variacao(rec, reca)) ? ` (variação de ${pct(variacao(rec, reca))})` : ''}` : ''}.`);
      if (!fin_) { const eb = soma(q4, (x) => x.ebitda); const eba = soma(q4a, (x) => x.ebitda); if (fin(eb)) L.push(`- EBITDA em 12 meses: ${reais(eb)}${fin(eba) ? `; ${reais(eba)} nos 12 meses anteriores${fin(variacao(eb, eba)) ? ` (variação de ${pct(variacao(eb, eba))})` : ''}` : ''}.`); }
      if (fin(luc)) L.push(`- Lucro dos controladores em 12 meses: ${reais(luc)}${fin(luca) ? `; ${reais(luca)} nos 12 meses anteriores${fin(variacao(luc, luca)) ? ` (variação de ${pct(variacao(luc, luca))})` : ''}` : ''}.`);
      L.push('');
    }

    L.push(`## Balanço em ${dataBr(q.fim)}`);
    if (fin(q.patrimonioLiquido)) L.push(`- Patrimônio líquido: ${reais(q.patrimonioLiquido)}.`);
    if (fin(q.ativoTotal)) L.push(`- Ativo total: ${reais(q.ativoTotal)}.`);
    if (!fin_) {
      if (fin(q.caixa)) L.push(`- Caixa e aplicações de curto prazo: ${reais((q.caixa || 0) + (q.aplicacoesCurto || 0))}.`);
      if (fin(q.dividaBruta)) L.push(`- Dívida bruta: ${reais(q.dividaBruta)}.`);
      if (fin(q.dividaLiquida)) L.push(`- ${q.dividaLiquida < 0 ? `Caixa líquido (mais caixa que dívida): ${reais(-q.dividaLiquida)}` : `Dívida líquida: ${reais(q.dividaLiquida)}`}.`);
      if (fin(e.ind?.dle)) L.push(`- Dívida líquida sobre EBITDA de 12 meses: ${vezes(e.ind.dle)}.`);
    }
    L.push('');
  }

  const anos = anual.slice(-5);
  if (anos.length) {
    L.push('## Exercícios (demonstrações anuais da CVM)');
    for (const a of anos) L.push(`- ${a.fim.slice(0, 4)}: ${fin_ ? 'receitas' : 'receita líquida'} de ${reais(a.receita)}; lucro dos controladores de ${reais(lucroDe(a))}${fin(a.margemLiquida) ? `; margem líquida de ${pctSem(a.margemLiquida)}` : ''}${fin(a.roe) ? `; ROE de ${pctSem(a.roe)}` : ''}.`);
    const p = anos[0]; const u = anos[anos.length - 1];
    if (anos.length >= 3) {
      const vr = variacao(u.receita, p.receita); const vl = variacao(lucroDe(u), lucroDe(p));
      if (fin(vr)) L.push(`- De ${p.fim.slice(0, 4)} a ${u.fim.slice(0, 4)}, a receita variou ${pct(vr)} no total.`);
      if (fin(vl)) L.push(`- De ${p.fim.slice(0, 4)} a ${u.fim.slice(0, 4)}, o lucro dos controladores variou ${pct(vl)} no total.`);
    }
    L.push('');
  }

  const ind = e.ind || {};
  L.push(`## Indicadores de 12 meses${e.base?.fim ? ` (balanços até ${dataBr(e.base.fim)})` : ''}`);
  const par = [['ROE', ind.roe, pctSem], ['ROIC', fin_ ? null : ind.roic, pctSem], ['Margem líquida', ind.mLiq, pctSem], ['Margem EBITDA', fin_ ? null : ind.mEbitda, pctSem], ['Payout (proventos sobre o lucro)', ind.payout, pctSem]];
  for (const [k, v, f] of par) if (fin(v)) L.push(`- ${k}: ${f(v)}.`);
  L.push('');

  L.push(`## Na bolsa (preço e variações: ${precoEm}; múltiplos e dividend yield: ${multEm})`);
  L.push(`- Preço de ${e.t}: ${brl(e.preco)}. Valor de mercado: ${reais(e.vm)}. Giro médio diário: ${reais(e.liq)}.`);
  const ret = e.ret || {};
  const rets = [['em 1 mês', ret.m1], ['em 6 meses', ret.m6], ['no ano', ret.ytd], ['em 12 meses', ret.a1], ['em 5 anos', ret.a5]].filter(([, v]) => fin(v));
  if (rets.length) L.push(`- Variação do preço (sem proventos): ${rets.map(([k, v]) => `${pct(v)} ${k}`).join('; ')}.`);
  if (fin(e.retT?.a1)) L.push(`- Retorno com proventos em 12 meses: ${pct(e.retT.a1)}.`);
  if (fin(e.risco?.min52) && fin(e.risco?.max52)) L.push(`- Mínima de 52 semanas: ${brl(e.risco.min52)}; máxima de 52 semanas: ${brl(e.risco.max52)}.`);
  if (fin(e.risco?.vol1a)) L.push(`- Volatilidade anualizada de 12 meses: ${pctSem(e.risco.vol1a, 0)}.`);
  const est = balancos?.multiplos?.estatisticas || {};
  const desde = balancos?.multiplos?.d?.[0];
  const mult = [['P/L', ind.pl, est.pl], ['P/VP', ind.pvp, est.pvp], ['EV/EBITDA', fin_ ? null : ind.evEbitda, est.evEbitda]];
  for (const [k, v, s] of mult) {
    if (!fin(v)) continue;
    L.push(`- ${k} de 12 meses: ${vezes(v)}${fin(s?.mediana) && desde ? `; mediana mês a mês desde ${mesAno(desde)}: ${vezes(s.mediana)}${fin(s.percentil) ? ` (o de hoje está no percentil ${nf(0).format(s.percentil)} da própria série)` : ''}` : ''}.`);
  }
  if (fin(ind.dy)) L.push(`- Dividend yield de 12 meses: ${pctSem(ind.dy)}${fin(ind.proventos12m) ? ` (${brl(ind.proventos12m)} por ação)` : ''}.`);
  L.push('');

  // Comunicados à CVM: fatos relevantes dos últimos 180 dias (historico/eventos) e os comunicados do pacote do dia.
  const limite = new Date(new Date(`${hoje}T12:00:00Z`).getTime() - 180 * 864e5).toISOString().slice(0, 10);
  const docs = [];
  for (const [dt, assunto, link] of eventos?.f || []) if (dt >= limite) docs.push({ dt, cat: 'Fato relevante', assunto, link });
  for (const x of e.cvm || []) if (x.dt >= limite && !docs.some((d) => d.link === x.link)) docs.push({ dt: x.dt, cat: x.cat, assunto: x.assunto, link: x.link });
  docs.sort((a, b) => b.dt.localeCompare(a.dt));
  // Aviso sem assunto (o plantão da B3 às vezes não traz) não diz nada e convidaria o modelo a adivinhar.
  const semAssunto = docs.filter((d) => !String(d.assunto || '').trim()).length;
  docs.splice(0, docs.length, ...docs.filter((d) => String(d.assunto || '').trim()));
  if (docs.length || semAssunto) {
    L.push('## Comunicados à CVM nos últimos 180 dias (só o assunto; o documento não está no pacote)');
    for (const d of docs.slice(0, 12)) {
      const id = `C${fontes.size + 1}`;
      fontes.set(id, { titulo: `${d.cat}: ${d.assunto}`, url: d.link, dt: d.dt });
      L.push(`- [${id}] ${dataBr(d.dt)}, ${d.cat}: ${d.assunto}`);
    }
    if (semAssunto) L.push(`- Mais ${semAssunto} ${semAssunto > 1 ? 'comunicados' : 'comunicado'} no período sem assunto no aviso da B3 (não descrever).`);
    L.push('');
  }
  if (e.proximoBalanco?.data) L.push(`## Próximo balanço\n- Data prevista: ${dataBr(e.proximoBalanco.data)}.\n`);
  // Setor, pares e cenário econômico (_relatorio-dados.mjs, textoDoContexto), desde a versão em PDF.
  if (contexto) L.push(contexto);
  return { texto: L.join('\n'), fontes, trimestre: q ? rotuloTri(q.fim) : null, contexto: !!contexto };
}

// Juízo de valor e previsão: o texto descreve, quem avalia é a equipe (Guia) e o leitor.
export const VETADO_RELATORIO = /\b(recomend\w*|compre|comprar a ação|vend[ae] a ação|vale a pena|aproveit\w*|oportunidade\w*|barat[oa]s?|car[oa]s? demais|atrativ[oa]s?|descontad[oa]s?|subavaliad[oa]s?|sobrevalorizad[oa]s?|deve(?:rá|m)? (?:subir|cair|crescer|melhorar|piorar)|tende(?:m)? a|esperamos|acreditamos|projetamos|nossa visão|preço-alvo|potencial de valorização|The Link)\b/i;

export const SECOES = [
  ['empresa', 'A empresa'],
  ['resultado', 'O último resultado'],
  ['balanco', 'Balanço e caixa'],
  ['bolsa', 'Na bolsa'],
  ['setor', 'Setor e pares'],
  ['cenario', 'Cenário econômico'],
  ['comunicados', 'Comunicados recentes'],
];
/** Versão do texto: a 2 tem setor, pares e cenário e vai em PDF. A 1 (26/11/2026, só a empresa) é reescrita. */
export const VERSAO_TEXTO = 2;

export const ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['titulo', 'linhaFina', 'destaques', 'secoes', 'fontes'],
  properties: {
    titulo: { type: 'string' },
    linhaFina: { type: 'string' },
    destaques: { type: 'array', items: { type: 'string' } },
    secoes: {
      type: 'object', additionalProperties: false, required: SECOES.map(([k]) => k),
      properties: Object.fromEntries(SECOES.map(([k]) => [k, { type: 'array', items: { type: 'string' } }])),
    },
    fontes: { type: 'array', items: { type: 'string' } },
  },
};

/** Tira o travessão (convenção da casa), troca o sinal de menos tipográfico pelo hífen do resto do texto e tira espaços sobrando. */
const limparFrase = (s) => String(s || '').replace(/\s*[—–]\s*/g, ', ').replace(/\u2212/g, '-').replace(/\s+/g, ' ').trim();
export function limpar(t) {
  return {
    titulo: limparFrase(t.titulo), linhaFina: limparFrase(t.linhaFina),
    destaques: (t.destaques || []).map(limparFrase).filter(Boolean),
    secoes: Object.fromEntries(SECOES.map(([k]) => [k, (t.secoes?.[k] || []).map(limparFrase).filter(Boolean)])),
    fontes: [...new Set((t.fontes || []).map((f) => String(f).replace(/[[\]]/g, '').trim()))],
  };
}

/** Erros do texto contra o pacote. Vazio = publica. */
export function conferirRelatorio(t, pac) {
  const todo = [t.titulo, t.linhaFina, ...t.destaques, ...SECOES.flatMap(([k]) => t.secoes[k] || [])].join('\n');
  const erros = errosDeConteudo(todo, pac.texto, VETADO_RELATORIO);
  if (!t.titulo || t.titulo.length > 120) erros.push('título vazio ou com mais de 120 caracteres');
  if (!t.linhaFina || t.linhaFina.length > 320) erros.push('linha fina vazia ou com mais de 320 caracteres');
  if (t.destaques.length < 3 || t.destaques.length > 5) erros.push('os destaques precisam ser de 3 a 5');
  if (t.destaques.some((d) => d.length > 160)) erros.push('destaque com mais de 160 caracteres');
  for (const k of ['empresa', 'resultado', 'bolsa']) if (!t.secoes[k].length) erros.push(`a seção "${k}" está vazia`);
  const pars = SECOES.flatMap(([k]) => t.secoes[k]);
  if (pars.length > 16) erros.push('mais de 16 parágrafos');
  if (pars.some((p) => p.length > 900)) erros.push('parágrafo com mais de 900 caracteres');
  if (pac.contexto) for (const k of ['setor', 'cenario']) if (!t.secoes[k].length) erros.push(`a seção "${k}" está vazia`);
  if (!pac.fontes.size && t.secoes.comunicados.length) erros.push('a seção "comunicados" tem de ficar vazia: o pacote não tem comunicados');
  for (const f of t.fontes) if (!pac.fontes.has(f)) erros.push(`fonte que não existe no pacote: ${f}`);
  return erros;
}

export const SISTEMA = `Você escreve o relatório de uma empresa listada na B3 para o site público Prisma, da The Link Research. É um texto de referência, no tom de uma boa reportagem de economia: claro, direto, em português do Brasil, para um investidor pessoa física que quer entender a empresa em cinco minutos.

Regras, todas obrigatórias:
1. Só os fatos do PACOTE. Todo número do texto tem de estar no pacote; pode arredondar (R$ 10,86 bi vira R$ 10,9 bi), mas não pode fazer conta nova (soma, diferença, variação que o pacote não traz). Nome de pessoa, empresa, lugar ou produto, só se estiver no pacote.
2. Descreva, não avalie. Proibido recomendar, prever ou julgar o preço: nada de "barata", "cara", "atrativa", "oportunidade", "vale a pena", "deve subir", "tende a", "esperamos", "acreditamos", nem preço-alvo. Diga o que aconteceu e compare com a história da própria empresa; o leitor tira a conclusão.
3. Lucro é sempre o lucro dos controladores. Quando uma ponta é prejuízo, não há variação percentual: diga em palavras ("voltou ao lucro", "o prejuízo diminuiu").
4. Número de mercado sempre com a data que o título da seção "Na bolsa" dá para ele: preço, valor de mercado e variações com a data do preço ("no fechamento de 25/11/2026" ou, com o pregão em andamento, "na cotação de 26/11/2026 às 15h45"); múltiplos e dividend yield com a data deles. Nunca chame de fechamento uma cotação do pregão em andamento.
5. Setor e cenário: compare a empresa com os pares e o setor só com os números do pacote ("o ROE de 31,4% fica acima da mediana de 18,2% do segmento"), sem dizer se isso é bom ou ruim para a ação. O Focus é a mediana das expectativas do mercado coletada pelo Banco Central: escreva "o mercado espera, segundo o Focus", nunca como previsão sua. Ligue o cenário à empresa só pelo que o pacote mostra (o preço da commodity do setor, a reação histórica da ação ao juro, o beta), sem inventar mecanismo que o pacote não traz.
6. Comunicados: o pacote traz só o assunto, não o conteúdo. Diga que a empresa comunicou à CVM tal assunto, na data; não invente o que o documento diz. Cite a fonte pelo id entre colchetes no fim da frase, como [C1], e liste os ids usados em "fontes". Sem comunicados no pacote, a seção fica vazia.
7. Empresa financeira (banco, seguradora): não fale de EBITDA, margem EBITDA nem dívida líquida.
8. Sem travessão (—), sem emoji, sem exclamação, sem adjetivos de marketing. Não cite casas de análise, bancos de investimento nem a The Link.

Formato:
- titulo: até 100 caracteres, o fato mais importante do último resultado ou da empresa, como manchete ("Lucro da WEG sobe 7,6% no 3T26 e margem EBITDA fica em 22%").
- linhaFina: até 280 caracteres, o que a empresa é e o principal do momento.
- destaques: 3 a 4 frases curtas (até 140 caracteres), cada uma com um número.
- secoes.empresa: 1 a 2 parágrafos (o que faz, tamanho, controle, acionistas).
- secoes.resultado: 1 a 3 parágrafos (último trimestre contra o mesmo trimestre do ano anterior e contra o anterior, 12 meses, trajetória dos exercícios).
- secoes.balanco: 1 parágrafo (patrimônio, caixa e dívida, geração de caixa, proventos pagos).
- secoes.bolsa: 1 a 2 parágrafos (preço, variação, múltiplos contra a própria história, dividend yield).
- secoes.setor: 1 parágrafo (o setor contra o Ibovespa em 12 meses e a empresa contra a mediana dos pares). Vazio se o pacote não tiver a seção.
- secoes.cenario: 1 a 2 parágrafos (juros, inflação e o que o Focus espera, dólar, exterior, a commodity do setor e como a ação costuma reagir ao juro). Vazio se o pacote não tiver a seção.
- secoes.comunicados: 0 a 2 parágrafos.
Cada parágrafo com até 700 caracteres. O texto vai num relatório em PDF, com tabelas e gráficos ao lado: não repita em fila os números que já estão nas tabelas; escolha os que contam a história.`;
