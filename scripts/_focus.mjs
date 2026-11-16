// Boletim Focus (BCB, Sistema de Expectativas) na forma do painel da BW e do site: a mediana de cada
// indicador para o ano corrente e os dois seguintes, hoje, uma semana e quatro semanas antes.
// Saiu do bw-macro.mjs em 16/11/2026: o site também busca o boletim de segunda, que sai às 8h30,
// sem esperar a rodada da noite (pedido do dono, "Focus atrasado").

export const FOCUS = ['IPCA', 'Selic', 'Câmbio', 'PIB Total', 'Dívida líquida do setor público', 'Dívida bruta do governo geral', 'Resultado primário'];

const menosDias = (dataIso, n) => { const d = new Date(`${dataIso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

async function pegarJson(url, { tentativas = 3, tempo = 60000 } = {}) {
  let ultimo = null;
  for (let t = 0; t < tentativas; t++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(tempo) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { ultimo = e; await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))); }
  }
  throw ultimo;
}

/** A tabela do Focus com o boletim mais novo até `ref` (AAAA-MM-DD). */
export async function focusDoBcb(ref, opcoes = {}) {
  const ano = Number(ref.slice(0, 4));
  const anos = [ano, ano + 1, ano + 2].map(String);
  const de = menosDias(ref, 40);
  const filtro = encodeURIComponent(`Data ge '${de}' and Data le '${ref}' and (${FOCUS.map((i) => `Indicador eq '${i}'`).join(' or ')})`);
  const url = `https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$filter=${filtro}&$select=Indicador,Data,DataReferencia,Mediana,baseCalculo,numeroRespondentes&$format=json&$top=10000`;
  const linhas = (await pegarJson(url, opcoes)).value;
  const datas = [...new Set(linhas.map((l) => l.Data))].sort();
  const dataHoje = datas.filter((d) => d <= ref).at(-1);
  // "1 semana" e "4 semanas" antes, como no Relatório Focus: a data de 7 e 28 dias antes, ou a anterior mais próxima.
  const antes = (dias) => datas.filter((d) => d <= menosDias(dataHoje, dias)).at(-1) || null;
  const marcos = { hoje: dataHoje, sem1: antes(7), sem4: antes(28) };
  const valor = (ind, refAno, data, base) => linhas.find((l) => l.Indicador === ind && l.DataReferencia === refAno && l.Data === data && l.baseCalculo === base)?.Mediana ?? null;
  const tabela = [];
  for (const ind of FOCUS) for (const a of anos) {
    tabela.push({
      indicador: ind, ano: a,
      sem4: valor(ind, a, marcos.sem4, 0), sem1: valor(ind, a, marcos.sem1, 0),
      hoje: valor(ind, a, marcos.hoje, 0), cincoDias: valor(ind, a, marcos.hoje, 1),
    });
  }
  return { datas: marcos, tabela, fonte: 'BCB · Sistema de Expectativas (Focus)', url: 'https://olinda.bcb.gov.br/olinda/servico/Expectativas' };
}
