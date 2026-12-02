/* Consenso das casas para uma ação brasileira: /api/consenso?t=PETR4 (desde 01/12/2026).
 * Pedidos do dono: "em cada ação, seria legal adicionar o consenso das casas, como tem nas stocks. Sem o relatório das
 * casas" e, no mesmo dia, "Coloque as casas que temos no Prisma Interno.. Qual casa recomendou qual coisa? Compra,
 * venda, neutro? preço alvo".
 *
 * - Papel que as casas do acervo cobrem: a última palavra de cada casa (casa, recomendação, alvo e data), de
 *   api/_casas.mjs (scripts/casas.mjs). Nada do relatório. O arquivo entra na função e não é servido: sai só a empresa
 *   pedida. Isto saiu da regra "sell-side nunca sai" a pedido do dono; o compliance vê antes do site principal.
 * - Sem casa no acervo: o resumo de mercado do Yahoo Finance (o mesmo dos bancos lá fora das stocks), sem nome de casa.
 *
 * - Automático: lê na hora em que a página da ação abre, e a Vercel guarda por 12 horas (e serve o guardado por até 7
 *   dias se o Yahoo não responder). Nada é digitado.
 * - Um alvo ou uma casa só não é consenso: recomendação e alvo pedem 3 casas cada, contadas em separado.
 * - Alvo fora de 0,25 a 6 vezes o preço é erro de escala (desdobramento, outra moeda), não opinião: fica fora.
 * - Licença: é dado de terceiros repassado pelo Yahoo; entra na lista do compliance antes do site principal.
 */
import CASAS from './_casas.mjs';

const MINIMO = 3;
const CAB = { 'user-agent': 'Mozilla/5.0 (compatible; consenso/1.0)' };
const VALIDADE_DA_SESSAO = 30 * 60 * 1000;
const num = (x) => (typeof x?.raw === 'number' && Number.isFinite(x.raw) ? x.raw : null);

/** O agregado de uma resposta do quoteSummary (financialData e recommendationTrend), ou null quando não há consenso. */
export function resumir(json) {
  const r = json?.quoteSummary?.result?.[0];
  if (!r) return null;
  const mes = (r.recommendationTrend?.trend || []).find((x) => x.period === '0m');
  const inteiro = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  const compra = inteiro(mes?.strongBuy) + inteiro(mes?.buy);
  const neutro = inteiro(mes?.hold);
  const venda = inteiro(mes?.sell) + inteiro(mes?.strongSell);
  const casas = compra + neutro + venda;
  const f = r.financialData || {};
  const preco = num(f.currentPrice);
  const [n, mediana, menor, maior] = [num(f.numberOfAnalystOpinions), num(f.targetMedianPrice), num(f.targetLowPrice), num(f.targetHighPrice)];
  const cabe = (a) => a > 0 && preco > 0 && a / preco >= 0.25 && a / preco <= 6;
  const temAlvo = n >= MINIMO && cabe(mediana) && menor > 0 && menor <= mediana && mediana <= maior;
  const saida = {};
  if (casas >= MINIMO) saida.rec = { casas, compra, neutro, venda };
  if (temAlvo) saida.alvo = { casas: n, mediana, menor, maior };
  return saida.rec || saida.alvo ? saida : null;
}

let sessao = null;
async function abrirSessao() {
  const a = await fetch('https://fc.yahoo.com/', { headers: CAB, redirect: 'manual' });
  const cookie = (a.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const b = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { ...CAB, cookie } });
  const crumb = (await b.text()).trim();
  if (!b.ok || !crumb || crumb.length > 40 || /[<\s]/.test(crumb)) throw new Error(`sessão ${b.status}`);
  return { cookie, crumb, em: Date.now() };
}

/** O consenso de um papel da B3. `null` é "não tem"; falha de rede ou recusa da fonte lança. */
export async function consenso(t, denovo = true) {
  if (!sessao || Date.now() - sessao.em > VALIDADE_DA_SESSAO) sessao = await abrirSessao();
  const u = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${t}.SA?modules=financialData%2CrecommendationTrend&crumb=${encodeURIComponent(sessao.crumb)}`;
  const r = await fetch(u, { headers: { ...CAB, cookie: sessao.cookie } });
  if (r.status === 404) return null;
  if (r.status === 401 && denovo) { sessao = null; return consenso(t, false); }
  if (!r.ok) throw new Error(`fonte ${r.status}`);
  return resumir(await r.json());
}

export default async function handler(req, res) {
  const t = (new URL(req.url, 'http://local').searchParams.get('t') || '').toUpperCase();
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if (!/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(t)) { res.statusCode = 400; res.setHeader('cache-control', 'no-store'); res.end('{"erro":"papel inválido"}'); return; }
  const emp = CASAS.empresas?.[t];
  if (emp?.casas?.length) {
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=43200, stale-while-revalidate=604800');
    res.statusCode = 200;
    res.end(JSON.stringify({ t, em: CASAS.acervoEm || CASAS.geradoEm, casas: emp.casas }));
    return;
  }
  const principal = CASAS.papeis?.[t] && CASAS.empresas?.[CASAS.papeis[t]] ? CASAS.papeis[t] : undefined;
  try {
    const c = await consenso(t);
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=43200, stale-while-revalidate=604800');
    res.statusCode = 200;
    res.end(JSON.stringify({ t, em: new Date().toISOString(), principal, ...(c || { vazio: true }) }));
  } catch (e) {
    res.statusCode = 502;
    res.setHeader('cache-control', 'no-store');
    res.end('{"erro":"sem resposta da fonte"}');
  }
}
