// Trimestres de quem só entrega o balanço ANUAL à SEC (emissor estrangeiro: 20-F), pelo Yahoo Finance.
//
// Por que existe: a SEC só estrutura (XBRL, companyfacts) o 20-F. O trimestre do emissor estrangeiro sai em 6-K,
// um comunicado sem dado estruturado, e a tabela trimestral da Nasdaq volta vazia para eles. A TSMC, a ASML, a Nu e
// outras 16 companhias ficavam sem trimestre nenhum (pergunta do dono em 25/11/2026: "por que não tem balanços
// trimestrais da TSM?"). O Yahoo (fundamentals-timeseries) traz os cinco últimos trimestres na moeda da companhia.
//
// Nada entra sem conferir: os EXERCÍCIOS do Yahoo têm de bater com os da SEC (1,5%) nos anos em comum, na mesma
// moeda. O lucro pode estar em duas linhas do Yahoo (do acionista comum ou o líquido); vale a que bate com a SEC,
// e nenhuma batendo, a companhia fica sem trimestre, com o motivo. A receita é conferida à parte e sai vazia se
// não bater (banco e corretora, em que o Yahoo chama outra coisa de receita). PURO: sem rede e sem arquivo.

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export const TIPOS_YAHOO = ['TotalRevenue', 'NetIncomeCommonStockholders', 'NetIncome'];
export const CAMPOS_DE_LUCRO = ['NetIncomeCommonStockholders', 'NetIncome'];
export const TOLERANCIA = 0.015;

/** As duas urls (query1 e query2) do pedido de um ticker, de `desde` (ISO) até `ate` (ISO). */
export function urlsDoYahoo(ticker, { desde, ate }) {
  const tipos = [...TIPOS_YAHOO.map((t) => `quarterly${t}`), ...TIPOS_YAHOO.map((t) => `annual${t}`)].join(',');
  const s = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000);
  return ['query1', 'query2'].map((h) => `https://${h}.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(ticker)}?type=${tipos}&period1=${s(desde)}&period2=${s(ate) + 86400}`);
}

/**
 * A resposta do Yahoo em duas listas por data: { trimestres, anos }, cada item { fim, moedas: Set, <tipo>: valor }.
 * Trimestre só com período de 3 meses ('3M'); exercício só de 12 ('12M'). Valor que não é número fica de fora.
 */
export function lerSeriesDoYahoo(json) {
  const res = json?.timeseries?.result;
  if (!Array.isArray(res)) return { trimestres: [], anos: [] };
  const juntar = (prefixo, periodo) => {
    const por = new Map();
    for (const tipo of TIPOS_YAHOO) {
      const nome = `${prefixo}${tipo}`;
      const serie = res.find((r) => r?.meta?.type?.[0] === nome)?.[nome];
      for (const x of Array.isArray(serie) ? serie : []) {
        const v = x?.reportedValue?.raw;
        if (!x || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.asOfDate)) || x.periodType !== periodo || !fin(v)) continue;
        if (!por.has(x.asOfDate)) por.set(x.asOfDate, { fim: x.asOfDate, moedas: new Set() });
        const p = por.get(x.asOfDate);
        p[tipo] = v;
        if (x.currencyCode) p.moedas.add(x.currencyCode);
      }
    }
    return [...por.values()].sort((a, b) => a.fim.localeCompare(b.fim));
  };
  return { trimestres: juntar('quarterly', '3M'), anos: juntar('annual', '12M') };
}

/**
 * Confere os exercícios do Yahoo contra os da SEC e escolhe a linha de lucro.
 * `anualSec`: [{ fim, receita, lucro }] na moeda da companhia; `fora`: datas de exercício que NÃO são da SEC (o
 * exercício que entrou pela Nasdaq, convertido pelo câmbio) e por isso não servem de gabarito.
 * Devolve { campoLucro, receitaOk, conferido: { anos, lucro, receita } } ou { erro }.
 */
export function conferirComSec({ anos, anualSec, moeda, fora = [] }) {
  const pares = (anos || []).filter((a) => !fora.includes(a.fim)).map((a) => ({ y: a, s: (anualSec || []).find((x) => x.fim === a.fim) })).filter((p) => p.s).slice(-3);
  if (!pares.length) return { erro: 'sem exercício em comum com a SEC para conferir' };
  if (pares.some((p) => p.y.moedas.size !== 1 || !p.y.moedas.has(moeda))) return { erro: `o Yahoo está em ${[...new Set(pares.flatMap((p) => [...p.y.moedas]))].join('/') || 'moeda não informada'}, a SEC em ${moeda}` };
  const desvio = (campoY, campoS) => {
    const ds = pares.map((p) => (fin(p.y[campoY]) && fin(p.s[campoS]) && p.s[campoS] !== 0 ? Math.abs(p.y[campoY] / p.s[campoS] - 1) : null));
    return ds.every(fin) ? Math.max(...ds) : null;
  };
  const candidatos = CAMPOS_DE_LUCRO.map((c) => ({ campo: c, d: desvio(c, 'lucro') })).filter((c) => fin(c.d));
  const melhor = candidatos.sort((a, b) => a.d - b.d)[0];
  const pc = (x) => `${(x * 100).toFixed(1)}%`;
  if (!melhor) return { erro: 'o Yahoo não tem o lucro dos exercícios em comum' };
  if (melhor.d > TOLERANCIA) return { erro: `o lucro do Yahoo não bate com o da SEC (${pc(melhor.d)} em ${pares.map((p) => p.s.fim.slice(0, 4)).join(', ')})` };
  const dr = desvio('TotalRevenue', 'receita');
  return { campoLucro: melhor.campo, receitaOk: fin(dr) && dr <= TOLERANCIA, conferido: { anos: pares.map((p) => p.s.fim), lucro: melhor.d, receita: dr } };
}

/** Os trimestres no formato da base ({ fim, receita, lucro }), na moeda certa e com a linha de lucro conferida. */
export function trimestresConferidos({ trimestres, moeda, campoLucro, receitaOk }) {
  return (trimestres || []).filter((t) => t.moedas.size === 1 && t.moedas.has(moeda) && fin(t[campoLucro]))
    .map((t) => ({ fim: t.fim, receita: receitaOk && fin(t.TotalRevenue) ? t.TotalRevenue : null, lucro: t[campoLucro] }));
}

/**
 * Une os trimestres guardados com os novos: o Yahoo só devolve cinco, e é a união que faz o histórico crescer e
 * que mantém os de ontem numa noite sem resposta. O novo vence o guardado da mesma data (a companhia reapresenta).
 */
export function unirTrimestres(guardados, novos) {
  const por = new Map((guardados || []).filter((t) => t?.fim).map((t) => [t.fim, t]));
  for (const t of novos || []) por.set(t.fim, t);
  return [...por.values()].sort((a, b) => a.fim.localeCompare(b.fim));
}
