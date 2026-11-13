// Sinais de cada empresa para o sistema de valor (#/valor): o que as casas mudaram, o que o último
// trimestre mostrou e quanto a ação reage a juros e dólar.
//
// PURO: recebe os dados prontos e devolve números. O universo (scripts/universo.mjs) chama uma vez
// por dia e guarda em `linha.valor` ({ casas, trimestre, sensibilidade }); as regras que transformam
// sinal em veredito ficam em app/js/valor-regras.js, compartilhadas com a tela e os testes.
//
// O estudo de 12/11/2026 resumiu o método em duas frases, e é delas que saem os sinais:
// "armadilha é lucro" (o desconto está certo porque o lucro vai cair: revisão das casas, trimestre,
// rebaixamento) e "cenário A é juro" (o desconto some se a curva devolver: sensibilidade a juros).

import { lucroDoAcionista } from './_indicadores.js';

export const JANELA_DAS_REVISOES = 90;   // dias
export const MESES_DO_CONSENSO = 12;
// Palavra anterior mais velha que isso não é "antes" de nada: é outra cobertura.
const MESES_DA_PALAVRA_ANTERIOR = 15;
// Revisão de lucro acima disso em 90 dias é troca de base (por ação, por unit, ajustado) ou
// extração ruim, não opinião: fica fora da mediana e é contada.
const REVISAO_MAXIMA = 0.8;
// Mesma trava de base do `projecoesDoAtivo`: LPA vezes o P/E da própria casa tem de dar o preço.
const BASE_TOLERADA = 0.3;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const arred = (v, casas = 4) => (fin(v) ? Number(v.toFixed(casas)) : null);

export function mediana(valores) {
  const v = valores.filter(fin).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function menosDias(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

function menosMeses(iso, meses) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - meses);
  return d.toISOString().slice(0, 10);
}

const ORDEM_DO_RATING = { venda: 0, neutro: 1, compra: 2 };

const alvoValido = (i) => fin(i.precoAlvo) && i.precoAlvo > 0 && (i.moeda || 'BRL') === 'BRL' && !i.foraDeEscala;

/** Projeção do ano na base certa, ou null (moeda, base de LPA, ano já fechado no relatório). */
function projecaoDoAno(item, ano) {
  const v = item.projecoes?.[ano];
  if (!v || (v.moedaEps && v.moedaEps !== 'BRL')) return null;
  const temEps = fin(v.eps);
  const temLucro = fin(v.lucro);
  if (!temEps && !temLucro) return null;
  if (temEps && fin(v.pe) && v.pe > 0) {
    const ref = item.precoNaData ?? item.preco;
    if (fin(ref) && ref > 0 && Math.abs((v.eps * v.pe) / ref - 1) > BASE_TOLERADA) return null;
  }
  return { eps: temEps ? v.eps : null, lucro: temLucro ? v.lucro : null };
}

/** Variação entre duas palavras da mesma casa: lucro quando as duas têm, senão LPA. */
function variacaoDoLucro(antes, depois) {
  if (fin(antes.lucro) && fin(depois.lucro) && antes.lucro > 0) return { v: depois.lucro / antes.lucro - 1, base: 'lucro' };
  if (fin(antes.eps) && fin(depois.eps) && antes.eps > 0) return { v: depois.eps / antes.eps - 1, base: 'lpa' };
  return null;
}

function resumoDasRevisoes(porCasa) {
  const validas = porCasa.filter((c) => !c.descartada);
  return {
    variacao: arred(mediana(validas.map((c) => c.variacao))),
    casas: validas.length,
    sobe: validas.filter((c) => c.variacao > 0.005).length,
    desce: validas.filter((c) => c.variacao < -0.005).length,
    descartadas: porCasa.length - validas.length,
    porCasa,
  };
}

/**
 * O que as casas dizem HOJE e o que mudaram nos últimos 90 dias.
 *
 * @param lista registros de empresa do acervo, o mais recente primeiro (`listaDaEmpresa`)
 * @param hoje  data do último pregão (ISO)
 * @param preco fechamento de hoje, para o potencial do alvo mediano
 *
 * Revisão é por CASA: a palavra de hoje contra a palavra que a mesma casa sustentava no começo da
 * janela. Comparar a mediana de hoje com a de 90 dias atrás mistura revisão com entrada e saída de
 * cobertura (uma casa nova com alvo alto "revisaria" o consenso sem ninguém ter mudado de ideia).
 * Só conta quem falou dentro da janela e tinha falado antes dela.
 */
export function sinaisDasCasas(lista, { hoje, preco = null, anoCorrente = Number(String(hoje).slice(0, 4)), janelaDias = JANELA_DAS_REVISOES } = {}) {
  const itens = (lista || []).filter((i) => i && i.dt && i.casa && i.dt <= hoje);
  if (!itens.length) return null;
  const inicio = menosDias(hoje, janelaDias);
  const limite = menosMeses(hoje, MESES_DO_CONSENSO);
  const limiteAnterior = menosMeses(hoje, MESES_DA_PALAVRA_ANTERIOR);

  const porCasa = new Map();
  for (const i of itens) {
    if (!porCasa.has(i.casa)) porCasa.set(i.casa, []);
    porCasa.get(i.casa).push(i);
  }

  // ---- Consenso: a última RECOMENDAÇÃO e o último ALVO de cada casa, em 12 meses. Uma nota sem
  // recomendação (comentário de evento, prévia) não apaga a recomendação de três semanas antes.
  const ratings = [];
  const alvos = [];
  for (const [casa, l] of porCasa) {
    const r = l.find((i) => ORDEM_DO_RATING[i.rating] != null && i.dt >= limite);
    if (r) ratings.push({ casa, rating: r.rating, dt: r.dt });
    const a = l.find((i) => alvoValido(i) && i.dt >= limite);
    if (a) alvos.push({ casa, alvo: a.precoAlvo, dt: a.dt });
  }
  const alvoMediano = mediana(alvos.map((a) => a.alvo));
  const consenso = {
    casas: ratings.length,
    compra: ratings.filter((r) => r.rating === 'compra').length,
    neutro: ratings.filter((r) => r.rating === 'neutro').length,
    venda: ratings.filter((r) => r.rating === 'venda').length,
    alvoMediano: arred(alvoMediano, 2),
    alvoCasas: alvos.length,
    upside: fin(alvoMediano) && fin(preco) && preco > 0 ? arred(alvoMediano / preco - 1) : null,
    porCasa: ratings.map((r) => ({ ...r, alvo: alvos.find((a) => a.casa === r.casa)?.alvo ?? null })),
  };

  // ---- Revisão do preço-alvo.
  const revAlvo = [];
  for (const [casa, l] of porCasa) {
    const comAlvo = l.filter(alvoValido);
    const depois = comAlvo[0];
    if (!depois || depois.dt < inicio) continue;
    const antes = comAlvo.find((i) => i.dt < inicio && i.dt >= limiteAnterior);
    if (!antes) continue;
    revAlvo.push({ casa, de: antes.precoAlvo, deDt: antes.dt, para: depois.precoAlvo, paraDt: depois.dt, variacao: arred(depois.precoAlvo / antes.precoAlvo - 1) });
  }

  // ---- Revisão do lucro, ano corrente e seguinte.
  const revisaoDoAno = (ano) => {
    const saida = [];
    for (const [casa, l] of porCasa) {
      const comProj = l.map((i) => ({ i, p: projecaoDoAno(i, ano) })).filter((x) => x.p);
      const depois = comProj[0];
      if (!depois || depois.i.dt < inicio) continue;
      const antes = comProj.find((x) => x.i.dt < inicio && x.i.dt >= limiteAnterior);
      if (!antes) continue;
      const v = variacaoDoLucro(antes.p, depois.p);
      if (!v) continue;
      saida.push({
        casa, base: v.base, de: v.base === 'lucro' ? antes.p.lucro : antes.p.eps, deDt: antes.i.dt,
        para: v.base === 'lucro' ? depois.p.lucro : depois.p.eps, paraDt: depois.i.dt, variacao: arred(v.v),
        ...(Math.abs(v.v) > REVISAO_MAXIMA ? { descartada: 'variação grande demais para ser revisão: troca de base ou extração' } : {}),
      });
    }
    return { ano, ...resumoDasRevisoes(saida) };
  };

  // ---- Mudanças de recomendação dentro da janela.
  const mudancas = [];
  for (const [casa, l] of porCasa) {
    const comRating = l.filter((i) => ORDEM_DO_RATING[i.rating] != null).slice().reverse();
    for (let k = 1; k < comRating.length; k++) {
      const a = comRating[k - 1];
      const b = comRating[k];
      if (b.dt < inicio || a.dt < limiteAnterior || a.rating === b.rating) continue;
      mudancas.push({ casa, dt: b.dt, de: a.rating, para: b.rating, sentido: ORDEM_DO_RATING[b.rating] > ORDEM_DO_RATING[a.rating] ? 'sobe' : 'desce' });
    }
  }
  mudancas.sort((x, y) => (x.dt < y.dt ? 1 : -1));

  return {
    ate: hoje,
    janelaDias,
    consenso,
    alvo: { ...resumoDasRevisoes(revAlvo) },
    lucroAno: revisaoDoAno(anoCorrente),
    lucroSeguinte: revisaoDoAno(anoCorrente + 1),
    mudancas,
    documentos: itens.slice(0, 10).map((i) => ({
      dt: i.dt, casa: i.casa, titulo: i.alvo || '', chave: i.chave, rating: ORDEM_DO_RATING[i.rating] != null ? i.rating : null,
      alvo: alvoValido(i) ? i.precoAlvo : null,
    })),
    ultimaPalavra: itens[0].dt,
  };
}

// ------------------------------------------------------------------ trimestre

const rotuloDoTrimestre = (fim) => `${Math.ceil(Number(fim.slice(5, 7)) / 3)}T${fim.slice(2, 4)}`;
const variacao = (a, b) => (fin(a) && fin(b) && b > 0 ? arred(a / b - 1) : null);

/**
 * O último trimestre publicado na CVM contra o mesmo trimestre do ano anterior.
 * Trimestre contra o anterior imediato engana em quem tem sazonalidade (varejo, açúcar); contra o
 * mesmo do ano anterior, não. O 4T é derivado (anual menos os três ITRs) e vem marcado.
 */
export function trimestreRecente(trimestrais, { hoje = null } = {}) {
  const q = (trimestrais || []).filter((p) => p?.fim && p.mesesDoFluxo === 3).sort((a, b) => (a.fim < b.fim ? -1 : 1));
  if (!q.length) return null;
  const u = q[q.length - 1];
  const fimAnterior = `${Number(u.fim.slice(0, 4)) - 1}${u.fim.slice(4)}`;
  const a = q.find((p) => p.fim === fimAnterior) || null;
  const lucro = lucroDoAcionista(u);
  const lucroAnt = a ? lucroDoAcionista(a) : null;
  let sinal = null;
  if (fin(lucro) && lucro <= 0) sinal = fin(lucroAnt) && lucroAnt <= 0 ? 'prejuizoDeNovo' : 'prejuizo';
  else if (fin(lucro) && fin(lucroAnt) && lucroAnt <= 0) sinal = 'virouLucro';
  return {
    periodo: rotuloDoTrimestre(u.fim),
    fim: u.fim,
    tipo: u.tipo || null,
    derivado: u.tipo && u.tipo !== 'ITR' ? true : undefined,
    diasDesdeOFim: hoje ? Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${u.fim}T12:00:00Z`)) / 864e5) : null,
    lucro: fin(lucro) ? Math.round(lucro) : null,
    lucroAnt: fin(lucroAnt) ? Math.round(lucroAnt) : null,
    lucroVar: variacao(lucro, lucroAnt),
    receita: fin(u.receita) ? Math.round(u.receita) : null,
    receitaVar: a ? variacao(u.receita, a.receita) : null,
    margemEbitda: arred(u.margemEbitda),
    margemEbitdaAnt: arred(a?.margemEbitda),
    margemLiquida: arred(u.margemLiquida),
    margemLiquidaAnt: arred(a?.margemLiquida),
    sinal,
  };
}

// ------------------------------------------------------------------ sensibilidade

/** Segunda-feira da semana da data (chave da semana). */
function semanaDe(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function ultimoDaSemana(datas, valor) {
  const m = new Map();
  for (let i = 0; i < datas.length; i++) {
    const v = valor(i);
    if (fin(v)) m.set(semanaDe(datas[i]), v);
  }
  return m;
}

/** Mínimos quadrados com intercepto: y = a + b1 x1 + b2 x2. Devolve coeficientes, t e R². */
export function regressao(y, x1, x2) {
  const n = y.length;
  if (n < 10) return null;
  // X'X e X'y, com X = [1, x1, x2].
  let s1 = 0, s2 = 0, s11 = 0, s12 = 0, s22 = 0, sy = 0, s1y = 0, s2y = 0;
  for (let i = 0; i < n; i++) {
    s1 += x1[i]; s2 += x2[i]; s11 += x1[i] * x1[i]; s12 += x1[i] * x2[i]; s22 += x2[i] * x2[i];
    sy += y[i]; s1y += x1[i] * y[i]; s2y += x2[i] * y[i];
  }
  const A = [[n, s1, s2], [s1, s11, s12], [s2, s12, s22]];
  const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1])
    - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0])
    + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  if (!fin(det) || Math.abs(det) < 1e-18) return null;
  const inv = [
    [(A[1][1] * A[2][2] - A[1][2] * A[2][1]) / det, (A[0][2] * A[2][1] - A[0][1] * A[2][2]) / det, (A[0][1] * A[1][2] - A[0][2] * A[1][1]) / det],
    [(A[1][2] * A[2][0] - A[1][0] * A[2][2]) / det, (A[0][0] * A[2][2] - A[0][2] * A[2][0]) / det, (A[0][2] * A[1][0] - A[0][0] * A[1][2]) / det],
    [(A[1][0] * A[2][1] - A[1][1] * A[2][0]) / det, (A[0][1] * A[2][0] - A[0][0] * A[2][1]) / det, (A[0][0] * A[1][1] - A[0][1] * A[1][0]) / det],
  ];
  const Xy = [sy, s1y, s2y];
  const b = inv.map((linha) => linha[0] * Xy[0] + linha[1] * Xy[1] + linha[2] * Xy[2]);
  let ssr = 0;
  let sst = 0;
  const media = sy / n;
  for (let i = 0; i < n; i++) {
    const e = y[i] - (b[0] + b[1] * x1[i] + b[2] * x2[i]);
    ssr += e * e;
    sst += (y[i] - media) ** 2;
  }
  const s2e = ssr / (n - 3);
  const t = (k) => (inv[k][k] > 0 && s2e > 0 ? b[k] / Math.sqrt(s2e * inv[k][k]) : null);
  return { b, t: [t(0), t(1), t(2)], r2: sst > 0 ? 1 - ssr / sst : null, n };
}

/**
 * Quanto a ação reage a juros e dólar: regressão do retorno SEMANAL do papel sobre a variação do
 * juro prefixado de 5 anos (em pontos percentuais) e o retorno do dólar, nas últimas 156 semanas.
 *
 * Semanal porque o diário é ruído de horário (o Tesouro marca a taxa de manhã, o fechamento da B3
 * é às 17h) e o mensal deixaria 36 pontos. Os dois fatores juntos, e não um de cada vez, porque no
 * Brasil juro e dólar sobem juntos no estresse fiscal: sozinho, o coeficiente de juros carregaria
 * o efeito do dólar, e vice-versa. O resultado é a sensibilidade TOTAL (inclui o quanto a bolsa
 * inteira reage), que é o que importa para dizer o que acontece com o papel em cada cenário.
 *
 * Semana com retorno acima de 40% em módulo fica fora: é evento societário que a lista da B3 não
 * explicou, não reação a mercado.
 */
export function sensibilidade(ajustada, mercado, { semanas = 156, minimo = 80 } = {}) {
  const d = mercado?.diario;
  if (!ajustada?.d?.length || !d?.datas?.length) return null;
  const papel = ultimoDaSemana(ajustada.d, (i) => (fin(ajustada.c[i]) && ajustada.c[i] > 0 ? ajustada.c[i] : null));
  const juros = ultimoDaSemana(d.datas, (i) => d.pre5[i]);
  const dolar = ultimoDaSemana(d.datas, (i) => (fin(d.usd[i]) && d.usd[i] > 0 ? d.usd[i] : null));
  const chaves = [...juros.keys()].filter((k) => papel.has(k) && dolar.has(k)).sort();
  const y = []; const x1 = []; const x2 = []; const datas = [];
  for (let k = 1; k < chaves.length; k++) {
    const a = chaves[k - 1];
    const b = chaves[k];
    // Semanas consecutivas (até 10 dias entre as segundas): buraco não vira uma "semana" de um mês.
    if (Date.parse(b) - Date.parse(a) > 10 * 864e5) continue;
    const r = Math.log(papel.get(b) / papel.get(a));
    if (!fin(r) || Math.abs(r) > 0.4) continue;
    y.push(r);
    x1.push(juros.get(b) - juros.get(a));
    x2.push(Math.log(dolar.get(b) / dolar.get(a)));
    datas.push(b);
  }
  const corte = Math.max(0, y.length - semanas);
  const ys = y.slice(corte); const j = x1.slice(corte); const u = x2.slice(corte);
  if (ys.length < minimo) return null;
  const r = regressao(ys, j, u);
  if (!r) return null;
  return {
    semanas: r.n,
    de: datas[corte],
    ate: datas[datas.length - 1],
    // Retorno logarítmico por +1 ponto percentual no pre5 e por +100% (log) no dólar.
    juros: { beta: arred(r.b[1], 5), t: arred(r.t[1], 2) },
    dolar: { beta: arred(r.b[2], 5), t: arred(r.t[2], 2) },
    r2: arred(r.r2, 3),
  };
}
