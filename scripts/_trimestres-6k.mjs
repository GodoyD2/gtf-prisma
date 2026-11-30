// Trimestre de emissor estrangeiro lido do balanço trimestral que a companhia entrega à SEC em 6-K (HTML, sem dado
// estruturado). PURO: sem rede e sem arquivo. Só a Nu por ora: o Yahoo chama de receita os juros líquidos mais as tarifas
// (5.632 milhões de dólares em 2023, contra 8.029 da receita total do 20-F), e nenhuma linha dele bate com a SEC.
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

/** Quem tem o balanço lido do 6-K, pelo nome do documento. `fonte` é o que a tela diz. */
export const BALANCOS_6K = { NU: { doc: /^nu(fs|itr)\dq\d\d_6k\.htm$/i } };
export const TOLERANCIA_ANUAL = 0.015;

const limpo = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;/g, ' ').replace(/&#\d+;|&\w+;/g, ' ').replace(/\s+/g, ' ').trim();
const numeros = (z) => (z.match(/\(?\d{1,3}(?:,\d{3})+\)?/g) || []).map((x) => (x.startsWith('(') ? -1 : 1) * Number(x.replace(/[(),]/g, '')) * 1000);
const iso = (d) => { const [m, dia, a] = d.split('/'); return `${a}-${m}-${dia}`; };

/**
 * A demonstração do resultado do documento: [{ fim, meses, receita, lucro }], ou null se não for o balanço que se conhece
 * (linha "Total revenue" em milhares, com o cabeçalho de datas ou de anos contando o mesmo número de colunas).
 */
export function lerBalanco6k(html) {
  if (!/in thousands/i.test(html)) return null;
  const rows = [...String(html).matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => limpo(m[0]));
  const k = rows.findIndex((z) => /^total revenue\b/i.test(z) && numeros(z).length >= 2);
  if (k < 0) return null;
  const receita = numeros(rows[k]);
  const cab = rows.slice(Math.max(0, k - 11), k);
  const datas = cab.map((z) => z.match(/\d{2}\/\d{2}\/20\d{2}/g)).filter(Boolean).pop()?.map(iso);
  let colunas = null;
  if (datas) {
    const texto = cab.join(' ');
    const ac = /six-month/i.test(texto) ? 6 : /nine-month/i.test(texto) ? 9 : null;
    if (datas.length === 2 && datas.every((d) => d.slice(5) === '03-31')) colunas = datas.map((fim) => ({ fim, meses: 3 }));
    else if (datas.length === 4 && ac && /three-month/i.test(texto) && datas.every((d) => Number(d.slice(5, 7)) === ac)) colunas = datas.map((fim, i) => ({ fim, meses: i < 2 ? 3 : ac }));
  } else {
    const anos = cab.map((z) => z.match(/^(?:Notes? )?(20\d{2}) (20\d{2})$/)).filter(Boolean).pop();
    if (anos) colunas = [anos[1], anos[2]].map((a) => ({ fim: `${a}-12-31`, meses: 12 }));
  }
  if (!colunas || colunas.length !== receita.length) return null;
  const depois = rows.slice(k + 1, k + 40);
  const linha = depois.find((z) => /attributable to shareholders of the parent/i.test(z) && !/comprehensive/i.test(z) && numeros(z).length === colunas.length)
    || depois.find((z) => /^(net income|profit|loss|profit \(loss\)) for the/i.test(z) && numeros(z).length === colunas.length);
  const lucro = linha ? numeros(linha) : [];
  return colunas.map((c, i) => ({ ...c, receita: receita[i], lucro: fin(lucro[i]) ? lucro[i] : null }));
}

const perto = (a, b, t) => fin(a) && fin(b) && b !== 0 && Math.abs(a / b - 1) <= t;
/**
 * Os trimestres isolados, conferidos. `docs`: lidos por lerBalanco6k, do mais velho ao mais novo (o mais novo vence: a
 * companhia reapresenta o ano anterior). O 4T é o exercício menos os nove meses. Cada campo do ano só vale se:
 * os trimestres fecham com o acumulado do próprio balanço e, com o exercício na SEC, a soma dos quatro bate com ele a 1,5%.
 */
export function trimestresDos6k(docs, anualSec) {
  const por = new Map();
  for (const d of docs) for (const c of d || []) por.set(`${c.fim}|${c.meses}`, c);
  const anos = [...new Set([...por.values()].map((c) => c.fim.slice(0, 4)))].sort();
  const trimestres = []; const conferencia = [];
  for (const ano of anos) {
    const q = ['03-31', '06-30', '09-30'].map((m) => por.get(`${ano}-${m}|3`)); const nove = por.get(`${ano}-09-30|9`); const seis = por.get(`${ano}-06-30|6`); const doze = por.get(`${ano}-12-31|12`);
    const sec = (anualSec || []).find((a) => a.fim === `${ano}-12-31`);
    const saida = ['03-31', '06-30', '09-30', '12-31'].map((m) => ({ fim: `${ano}-${m}`, receita: null, lucro: null }));
    const nota = { ano };
    for (const k of ['receita', 'lucro']) {
      const v = q.map((x) => x?.[k] ?? null);
      const quarto = fin(doze?.[k]) && fin(nove?.[k]) ? doze[k] - nove[k] : null;
      const ok6 = !seis || !fin(seis[k]) || !fin(v[0]) || !fin(v[1]) || perto(v[0] + v[1], seis[k], 0.005);
      const ok9 = !nove || !fin(nove[k]) || !v.every(fin) || perto(v[0] + v[1] + v[2], nove[k], 0.005);
      const soma = v.every(fin) && fin(quarto) ? v[0] + v[1] + v[2] + quarto : null;
      const fechado = fin(doze?.[k]) || sec;
      // Exercício encerrado: sem o da SEC, ou sem os quatro trimestres, não há conferência e nada entra.
      const ok = ok6 && ok9 && (!fechado || (fin(sec?.[k]) && perto(soma, sec[k], TOLERANCIA_ANUAL)));
      nota[k] = { soma, sec: sec?.[k] ?? null, ok, emCurso: !fechado };
      if (ok) [...v, quarto].forEach((x, i) => { saida[i][k] = fin(x) ? x : null; });
    }
    conferencia.push(nota);
    trimestres.push(...saida.filter((t) => fin(t.receita) || fin(t.lucro)));
  }
  // O ano em curso só vale com pelo menos dois exercícios encerrados conferidos.
  for (const k of ['receita', 'lucro']) if (conferencia.filter((c) => c[k].ok && !c[k].emCurso).length < 2) for (const t of trimestres) t[k] = null;
  return { trimestres: trimestres.filter((t) => fin(t.receita) || fin(t.lucro)), conferencia };
}

/** Os 6-K que podem ser o balanço e ainda não foram lidos: pelo nome, ou recentes com tamanho de balanço (se o nome mudar). */
export function candidatos6k(recent, regra, lidos, hoje) {
  const corte = new Date(Date.parse(hoje) - 120 * 864e5).toISOString().slice(0, 10);
  return (recent?.form || []).map((f, i) => ({ f, em: recent.filingDate[i], acc: recent.accessionNumber[i], doc: recent.primaryDocument[i], tam: recent.size?.[i] || 0 }))
    .filter((x) => x.f === '6-K' && x.em >= '2022-01-01' && !(x.acc in lidos) && (regra.doc.test(x.doc) || (x.em >= corte && x.tam > 1e6 && x.tam < 5e6)));
}
