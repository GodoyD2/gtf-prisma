// Bancos lá fora na página do BDR (pedido do dono, 24/11/2026: "Oq eu queria era pros papéis lá fora, aparecer sla,
// goldman tem alvo tal, ubs tem alvo tal, under ou overweight? neutro?"). As regras, sem rede nem disco, para o
// coletor (scripts/bancos-fora.mjs) e os testes (tests/bancos-fora.test.mjs).
//
// Fonte: o histórico de recomendações do Yahoo Finance (quoteSummary, módulo upgradeDowngradeHistory), uma linha por
// ação de banco: a hora, o banco, a nota de antes e a de agora, o tipo (init, up, down, main, reit) e o preço-alvo de
// antes e o de agora, com o que foi feito com ele (priceTargetAction: Raises, Lowers, Maintains, Announces, Adjusts,
// Removes). Os desdobramentos e os fechamentos vêm do gráfico diário do Yahoo (events=split), da mesma rodada.
//
// Regras, medidas em 24/11/2026 na MU e na NVDA:
// - Vale a linha MAIS NOVA de cada banco, e só se tiver até 12 meses. O histórico do Yahoo tem buracos: a última linha
//   do BNP Paribas na MU era de 2024 (Underperform, US$ 67) e o banco a tinha em Outperform até 24/11/2026.
// - O alvo é o da linha mais nova. Sem alvo nela (0), o banco fica sem alvo, nunca com o de uma linha anterior: na NVDA a
//   KeyBanc foi a Sector Weight e a Oppenheimer a Perform sem alvo, e o alvo do Overweight de antes já não vale.
// - O Yahoo NÃO ajusta o alvo antigo por desdobramento: na NVDA (10 por 1 em 10/06/2024) os alvos de maio de 2024 vão de
//   1.000 a 1.400, e os de depois, de 120 a 180. Alvo de antes de um desdobramento é dividido pelo fator, e o alvo tem de
//   caber na escala do fechamento do dia dele (0,25 a 6 vezes, a faixa medida no acervo de research daqui): fora disso,
//   o banco fica sem alvo e o caso vai para o relatório.
// - A nota mostrada é a palavra do banco (Overweight, Equal-Weight, Neutral...). Compra, neutro e venda servem só para
//   contar, por tabela exata (`CLASSES`), nunca por pedaço da palavra: "Perform" está dentro de "Outperform" e de
//   "Underperform". Palavra fora da tabela fica sem classe e vai para o relatório.
// - Contagem, mediana e faixa saem só das linhas mostradas. O resumo do próprio Yahoo (financialData: 45 analistas na
//   MU, alvo mínimo de 361) e o da Nasdaq (mínimo de 775) juntam outras fontes e não batem com a lista banco a banco.

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const DIA = 864e5;
export const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const DATA_NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
/** A data em Nova York de um instante do Yahoo (segundos): é o dia do pregão de lá. */
export const dataNY = (s) => DATA_NY.format(new Date(s * 1000));
export const ESCALA = [0.25, 6];
export const JANELA_DIAS = 365;
export const MUDANCAS_DIAS = 30;
const arred = (v) => (fin(v) ? Math.round(v * 100) / 100 : null);
const alvoValido = (v) => (fin(v) && v > 0 ? v : null);
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const normal = (s) => limpa(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A nota do banco na chave da tabela: sem acento, minúscula, hífen e sublinhado viram espaço. */
export const chaveDaNota = (s) => normal(s).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
const lista = (classe, notas) => notas.map((n) => [n, classe]);
/** Palavra exata de cada banco -> compra, neutro ou venda. */
export const CLASSES = new Map([
  ...lista('compra', ['buy', 'strong buy', 'outperform', 'overweight', 'positive', 'accumulate', 'add', 'market outperform',
    'sector outperform', 'outperformer', 'top pick', 'conviction buy', 'long term buy', 'speculative buy', 'moderate buy',
    'above average', 'peer outperform', 'industry outperform', 'strong outperform', 'trading buy']),
  ...lista('neutro', ['neutral', 'hold', 'equal weight', 'equalweight', 'market perform', 'sector perform', 'peer perform',
    'perform', 'in line', 'inline', 'sector weight', 'market weight', 'peer weight', 'industry perform', 'sector neutral',
    'mixed', 'fair value', 'average']),
  ...lista('venda', ['sell', 'strong sell', 'underperform', 'underweight', 'negative', 'reduce', 'sector underperform',
    'market underperform', 'underperformer', 'below average', 'peer underperform', 'industry underperform', 'moderate sell']),
]);
export const classeDaNota = (s) => CLASSES.get(chaveDaNota(s)) || null;

/** O banco na chave: sem acento, minúscula, sem pontuação ("Cowen & Co." é "cowen co"). */
export const chaveDoBanco = (s) => normal(s).replace(/&/g, ' ').replace(/[.,']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Grafias do mesmo banco no Yahoo -> o nome mostrado. Banco fora da lista sai com o nome da linha mais nova. */
export const APELIDOS = new Map(Object.entries({
  'b of a securities': 'BofA Securities', 'bofa securities': 'BofA Securities', 'bofa': 'BofA Securities',
  'bank of america': 'BofA Securities', 'bank of america securities': 'BofA Securities', 'merrill lynch': 'BofA Securities',
  'jp morgan': 'JPMorgan', 'jpmorgan': 'JPMorgan', 'j p morgan': 'JPMorgan', 'jpmorgan chase': 'JPMorgan',
  citigroup: 'Citi', citi: 'Citi',
  keybanc: 'KeyBanc', 'keybanc capital markets': 'KeyBanc',
  'exane bnp paribas': 'BNP Paribas Exane', 'bnp paribas exane': 'BNP Paribas Exane', 'bnp paribas': 'BNP Paribas Exane',
  'evercore isi group': 'Evercore ISI', 'evercore isi': 'Evercore ISI', evercore: 'Evercore ISI',
  'rbc capital': 'RBC Capital', 'rbc capital markets': 'RBC Capital',
  'bmo capital': 'BMO Capital', 'bmo capital markets': 'BMO Capital',
  'td cowen': 'TD Cowen', 'cowen co': 'TD Cowen', cowen: 'TD Cowen',
  'sanford c bernstein': 'Bernstein', bernstein: 'Bernstein',
  'itau bba': 'Itaú BBA', 'btg pactual': 'BTG Pactual', 'bradesco bbi': 'Bradesco BBI',
}));
const chaveCanonica = (s) => { const k = chaveDoBanco(s); const a = APELIDOS.get(k); return a ? chaveDoBanco(a) : k; };
export const nomeDoBanco = (s) => APELIDOS.get(chaveDoBanco(s)) || limpa(s);

/** Os desdobramentos e grupamentos do gráfico do Yahoo, em ordem: { d, fator } (10 por 1 é 10; 1 por 5 é 0,2). */
export function desdobramentosDoGrafico(json) {
  const ev = json?.chart?.result?.[0]?.events?.splits || {};
  return Object.values(ev)
    .map((s) => ({ d: fin(s?.date) ? dataNY(s.date) : null, fator: fin(s?.numerator) && fin(s?.denominator) && s.denominator > 0 ? s.numerator / s.denominator : null }))
    .filter((s) => s.d && fin(s.fator) && s.fator > 0 && s.fator !== 1)
    .sort((a, b) => a.d.localeCompare(b.d));
}

/** Fechamentos diários do gráfico (já na escala de hoje, como as velas do site), em ordem e sem repetir data. */
export function fechamentosDoGrafico(json) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const c = r?.indicators?.quote?.[0]?.close || [];
  const porDia = new Map();
  ts.forEach((t, i) => { if (fin(t) && fin(c[i]) && c[i] > 0) porDia.set(dataNY(t), c[i]); });
  const datas = [...porDia.keys()].sort();
  return { datas, c: datas.map((d) => porDia.get(d)) };
}

/** O preço de agora da ação no gráfico: { preco, em, moeda }, ou null. */
export function precoDoGrafico(json) {
  const m = json?.chart?.result?.[0]?.meta;
  if (!fin(m?.regularMarketPrice) || m.regularMarketPrice <= 0) return null;
  return { preco: arred(m.regularMarketPrice), em: fin(m.regularMarketTime) ? dataNY(m.regularMarketTime) : null, moeda: m.currency || null };
}

/** O fechamento do dia, ou o último antes dele; antes do primeiro dia da série, null. */
export function fechamentoAte(f, d) {
  const ds = f?.datas || [];
  let lo = 0; let hi = ds.length - 1; let r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ds[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; }
  return r >= 0 ? f.c[r] : null;
}

/**
 * Um alvo do dia `d` na escala de hoje: dividido pelo fator de cada desdobramento DEPOIS de `d` (no próprio dia o Yahoo
 * já dá o alvo novo: "Adjusts 120 -> 145" na NVDA em 10/06/2024) e conferido contra o fechamento do dia.
 * Devolve { alvo, aj } ou { alvo: null, fora: {...} }.
 */
export function alvoNaEscala(valor, d, { desdobramentos = [], fechamentos = null } = {}) {
  const v = alvoValido(valor);
  if (!v) return { alvo: null };
  let fator = 1;
  for (const s of desdobramentos) if (s.d > d) fator *= s.fator;
  const alvo = v / fator;
  const c = fechamentos ? fechamentoAte(fechamentos, d) : null;
  if (fin(c) && c > 0) {
    const razao = alvo / c;
    if (razao < ESCALA[0] || razao > ESCALA[1]) return { alvo: null, fora: { valor: v, alvo: arred(alvo), fechamento: arred(c), razao: Math.round(razao * 1000) / 1000 } };
  }
  return { alvo: arred(alvo), aj: fator !== 1 };
}

const mediana = (xs) => {
  const s = xs.filter(fin).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return arred(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};

/**
 * A lista banco a banco de uma ação, o que mudou em 30 dias e o resumo.
 * historico: as linhas do upgradeDowngradeHistory; desdobramentos e fechamentos: do gráfico; hoje: 'AAAA-MM-DD'.
 * Devolve { bancos, mudancas, resumo, foraDeEscala, semClasse, notas }:
 * - bancos: [{ c (banco), r (a palavra dele), k (compra|neutro|venda|null), d, a (alvo em dólar ou null), aj (1 se veio
 *   de antes de um desdobramento), t (tipo da linha) }], do mais recente ao mais antigo;
 * - mudancas: [{ d, c, tipo (elevou|rebaixou|iniciou|alvo), de, para, alvoDe, alvoPara }];
 * - resumo: { n, compra, neutro, venda, semClasse, comAlvo, alvoMed, alvoMin, alvoMax, ate }.
 */
export function bancosDaAcao({ historico = [], desdobramentos = [], fechamentos = null, hoje, janelaDias = JANELA_DIAS, mudancasDias = MUDANCAS_DIAS } = {}) {
  const ctx = { desdobramentos, fechamentos };
  const linhas = (Array.isArray(historico) ? historico : [])
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x && fin(x.epochGradeDate) && limpa(x.firm))
    .map(({ x, i }) => ({
      i, d: dataNY(x.epochGradeDate), banco: nomeDoBanco(x.firm), chave: chaveCanonica(x.firm),
      nota: limpa(x.toGrade) || null, antes: limpa(x.fromGrade) || null, acao: limpa(x.action).toLowerCase() || null,
      acaoAlvo: limpa(x.priceTargetAction) || null, alvo: x.currentPriceTarget, alvoAntes: x.priorPriceTarget,
    }))
    // Do mais novo ao mais antigo; no mesmo dia, a hora e depois a ordem do Yahoo.
    .sort((a, b) => b.d.localeCompare(a.d) || (historico[b.i].epochGradeDate - historico[a.i].epochGradeDate) || a.i - b.i);

  const limite = somaDias(hoje, -janelaDias);
  const vistos = new Set();
  const bancos = []; const foraDeEscala = []; const semClasse = new Map(); const notas = new Map();
  for (const l of linhas) {
    if (vistos.has(l.chave)) continue;
    vistos.add(l.chave);
    if (l.d < limite) continue;
    const k = l.nota ? classeDaNota(l.nota) : null;
    if (l.nota) notas.set(l.nota, k);
    if (l.nota && !k) semClasse.set(l.nota, (semClasse.get(l.nota) || 0) + 1);
    const esc = l.acaoAlvo === 'Removes' ? { alvo: null } : alvoNaEscala(l.alvo, l.d, ctx);
    if (esc.fora) foraDeEscala.push({ banco: l.banco, d: l.d, ...esc.fora });
    bancos.push({ c: l.banco, r: l.nota, k, d: l.d, a: esc.alvo, ...(esc.aj && esc.alvo != null ? { aj: 1 } : {}), t: l.acao });
  }

  const desde = somaDias(hoje, -mudancasDias);
  const mudancas = [];
  for (const l of linhas) {
    if (l.d < desde) break;
    if (l.d > hoje) continue;
    const tipo = { up: 'elevou', down: 'rebaixou', init: 'iniciou' }[l.acao] || null;
    // "Adjusts" é o Yahoo pondo o alvo na escala de um desdobramento, não opinião nova.
    if (!tipo && l.acaoAlvo === 'Adjusts') continue;
    const novo = l.acaoAlvo === 'Removes' ? null : alvoNaEscala(l.alvo, l.d, ctx).alvo;
    const velho = alvoNaEscala(l.alvoAntes, l.d, ctx).alvo;
    const mudouAlvo = (l.acaoAlvo === 'Raises' || l.acaoAlvo === 'Lowers') && fin(novo) && fin(velho) && novo !== velho;
    if (!tipo && !mudouAlvo) continue;
    const m = { d: l.d, c: l.banco, tipo: tipo || 'alvo' };
    if (tipo === 'elevou' || tipo === 'rebaixou') { m.de = l.antes; m.para = l.nota; }
    if (tipo === 'iniciou') m.para = l.nota;
    if (mudouAlvo) { m.alvoDe = velho; m.alvoPara = novo; } else if (tipo && fin(novo)) m.alvoPara = novo;
    mudancas.push(m);
  }

  const alvos = bancos.map((b) => b.a).filter(fin).sort((a, b) => a - b);
  const conta = (k) => bancos.filter((b) => b.k === k).length;
  const resumo = {
    n: bancos.length, compra: conta('compra'), neutro: conta('neutro'), venda: conta('venda'),
    semClasse: bancos.filter((b) => !b.k).length, comAlvo: alvos.length,
    alvoMed: mediana(alvos), alvoMin: alvos.length ? alvos[0] : null, alvoMax: alvos.length ? alvos[alvos.length - 1] : null,
    ate: bancos[0]?.d || null,
  };
  return { bancos, mudancas, resumo, foraDeEscala, semClasse: Object.fromEntries(semClasse), notas: Object.fromEntries(notas) };
}
