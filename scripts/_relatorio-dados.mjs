/*
 * Os dados do relatório em PDF de cada empresa (historico/relatorios/<PREFIXO>.pdf), desde 26/11/2026. Pedido do dono:
 * "algo minimamente mais elaborado. Como um PDF e não um texto enorme... com micro, macro e nossa marca".
 *
 * PURO. `montarDados` tira uma FOTO dos números que o PDF desenha (tabelas e gráficos) no momento em que o texto é
 * escrito, e ela vai gravada no JSON do relatório: o PDF refeito depois (versão nova do desenho) mostra os mesmos
 * números que o texto cita, com a mesma data. `textoDoContexto` escreve a parte de setor, pares e cenário econômico do
 * pacote de fatos que o modelo recebe, com os números como o texto pode escrevê-los.
 *
 * Micro é a empresa (CVM e B3, já no pacote de _relatorio-empresa.mjs); setor e pares saem do pacote do site
 * (research/dados.js); macro sai do painel da BW (cache/bw-macro.json: BCB, IBGE, Focus, Tesouro dos EUA, Fed e
 * commodities) e do próprio pacote (Selic, IPCA, DI e dólar do dia). Nada é projeção da casa: o Focus é a mediana das
 * expectativas do mercado coletada pelo Banco Central, e o texto diz isso.
 */

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const NF = {};
const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesAno = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(0, 4)}`;
const rd = (x, c = 4) => (fin(x) ? Number(x.toFixed(c)) : null);
const pct = (v, c = 1) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(c).format(Math.abs(v * 100))}%` : 's/d');
const pctSem = (v, c = 1) => (fin(v) ? `${nf(c).format(v * 100)}%` : 's/d');
const pp = (v, c = 2) => (fin(v) ? `${nf(c).format(v)}%` : 's/d'); // número já em pontos percentuais
const vezes = (v) => (fin(v) ? `${nf(1).format(v)}x` : 's/d');
const mediana = (xs) => { const a = xs.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const rotuloTri = (fim) => { const m = /^(\d{4})-(\d{2})/.exec(fim || ''); return m ? `${Math.ceil(Number(m[2]) / 3)}T${m[1].slice(2)}` : ''; };
const lucroDe = (q) => (fin(q?.lucroControladores) ? q.lucroControladores : fin(q?.lucroLiquido) ? q.lucroLiquido : null);
const menosDias = (iso, n) => new Date(new Date(`${iso}T12:00:00Z`).getTime() - n * 864e5).toISOString().slice(0, 10);

/** Valor da série [{data, valor}] (ou [[data, valor]]) no último ponto até `iso`. */
function valorAte(serie, iso) {
  let v = null;
  for (const x of serie || []) { const d = Array.isArray(x) ? x[0] : x.data; const y = Array.isArray(x) ? x[1] : x.valor; if (d > iso) break; if (fin(y)) v = y; }
  return v;
}
const ultimo = (serie) => { const x = (serie || [])[serie.length - 1]; return x ? (Array.isArray(x) ? { data: x[0], valor: x[1] } : x) : null; };

/**
 * Commodity que mexe com o setor, pela classificação da B3. Só as que o painel da BW guarda com série. Papel e
 * celulose, carnes e açúcar ficam sem: o preço que os move (celulose, boi, açúcar) não está no painel, e pôr a soja
 * no lugar seria inventar uma relação.
 */
export function commodityDoSetor(e) {
  const s = `${e.s || ''}|${e.ss || ''}|${e.sg || ''}`.toLowerCase();
  if (/petr[óo]leo|g[áa]s|combust/.test(s)) return { chave: 'brent', nome: 'Petróleo Brent', unidade: 'US$ por barril', fonte: 'NYMEX (contrato de Brent mais próximo)' };
  if (/minera|minerais met|siderurg/.test(s)) return { chave: 'minerio', nome: 'Minério de ferro', unidade: 'US$ por tonelada', fonte: 'contrato futuro de minério de ferro (62%)' };
  if (/metais preciosos|ouro/.test(s)) return { chave: 'ouro', nome: 'Ouro', unidade: 'US$ por onça', fonte: 'COMEX' };
  if (/agricultura|gr[ãa]os/.test(s)) return { chave: 'soja', nome: 'Soja', unidade: 'centavos de US$ por bushel', fonte: 'CBOT' };
  return null;
}

/** Os pares: o mesmo segmento da B3; com menos de três empresas, o subsetor; depois o setor. */
export function paresDe(e, empresas, max = 6) {
  const todas = Object.values(empresas || {}).filter((x) => x.tipo !== 'bdr' && !x.principal && x.p && x.ind);
  for (const [campo, recorte] of [['sg', 'segmento'], ['ss', 'subsetor'], ['s', 'setor']]) {
    if (!e[campo]) continue;
    const grupo = todas.filter((x) => x[campo] === e[campo]);
    if (grupo.length < 3) continue;
    grupo.sort((a, b) => (b.vm || 0) - (a.vm || 0));
    let lista = grupo.slice(0, max);
    if (!lista.some((x) => x.p === e.p)) lista = [...grupo.slice(0, max - 1), grupo.find((x) => x.p === e.p) || e];
    const linhas = lista.map((x) => ({
      t: x.t, n: x.n, eu: x.p === e.p, vm: x.vm ?? null,
      pl: fin(x.ind.pl) && x.ind.pl > 0 ? x.ind.pl : null, pvp: x.ind.pvp ?? null, roe: x.ind.roe ?? null,
      mLiq: x.ind.mLiq ?? null, dy: x.ind.dy ?? null, a1: x.ret?.a1 ?? null,
    }));
    const med = Object.fromEntries(['pl', 'pvp', 'roe', 'mLiq', 'dy', 'a1'].map((k) => [k, rd(mediana(grupo.map((x) => (k === 'a1' ? x.ret?.a1 : k === 'pl' ? (x.ind.pl > 0 ? x.ind.pl : null) : x.ind[k]))), 4)]));
    return { recorte, nome: e[campo], n: grupo.length, linhas, mediana: med };
  }
  return null;
}

/** Série semanal de 12 meses do papel e do Ibovespa, as duas em base 100 no primeiro ponto em comum. */
export function precoContraIbov(t, P) {
  const datas = P.datas || []; const c = P.series?.[t] || [];
  if (datas.length < 30 || c.length !== datas.length) return null;
  const fim = datas.length - 1; const ini = Math.max(0, datas.findIndex((d) => d >= menosDias(datas[fim], 365)));
  const ib = new Map((P.mercado?.ibovSerie || []).map(([d, v]) => [d, v]));
  const bova = P.benchmarks?.BOVA11?.c;
  const pts = [];
  for (let i = ini; i <= fim; i++) {
    if ((i - ini) % 5 && i !== fim) continue;
    const ibv = ib.has(datas[i]) ? ib.get(datas[i]) : null;
    pts.push({ d: datas[i], p: c[i], i: ibv, b: bova?.[i] ?? null });
  }
  // O Ibovespa do painel (índice oficial) quando cobre a janela; senão o BOVA11, que é o índice menos a taxa.
  const usaIbov = pts.filter((x) => fin(x.i)).length >= pts.length * 0.9;
  const k0 = pts.find((x) => fin(x.p) && fin(usaIbov ? x.i : x.b));
  if (!k0) return null;
  const b0 = usaIbov ? k0.i : k0.b;
  return {
    d: pts.map((x) => x.d), p: pts.map((x) => (fin(x.p) ? rd((x.p / k0.p) * 100, 2) : null)),
    ib: pts.map((x) => { const v = usaIbov ? x.i : x.b; return fin(v) ? rd((v / b0) * 100, 2) : null; }),
    fonteIbov: usaIbov ? 'Ibovespa' : 'BOVA11',
  };
}

/** O múltiplo da régua (P/VP em financeira, P/L nas outras) mês a mês, últimos 5 anos, com a mediana desde 2011. */
function multiploNoTempo(balancos, financeira) {
  const m = balancos?.multiplos; if (!m?.d?.length) return null;
  const chave = financeira ? 'pvp' : 'pl';
  const serie = m[chave]; if (!serie?.length) return null;
  const n = m.d.length; const de = Math.max(0, n - 60);
  const v = serie.slice(de).map((x) => (fin(x) && x > 0 && x < 200 ? rd(x, 2) : null));
  if (v.filter(fin).length < 12) return null;
  const est = m.estatisticas?.[chave] || {};
  return { nome: financeira ? 'P/VP' : 'P/L', d: m.d.slice(de), v, mediana: rd(est.mediana, 2), percentil: rd(est.percentil, 0), desde: m.d[0] };
}

/** O cenário econômico do dia, do painel da BW e do pacote do site. */
export function macroDe(P, macro) {
  const M = P.mercado || {};
  const ano = Number(String(P.dataPreco || '').slice(0, 4)) || new Date().getUTCFullYear();
  const focus = macro?.focus || M.focus;
  const tabela = (focus?.tabela || []).filter((x) => ['IPCA', 'Selic', 'PIB Total', 'Câmbio'].includes(x.indicador) && [String(ano), String(ano + 1)].includes(String(x.ano)));
  const curva = macro?.juros?.curvaAtual || M.curva;
  const vert = (anos) => (curva?.vertices || []).find((x) => x.anos === anos) || null;
  const ust = macro?.internacional?.treasuries?.serie; const u = ust?.length ? ust[ust.length - 1] : null;
  const fed = macro?.internacional?.fedFunds;
  const pib = macro?.atividade?.pib || M.pib;
  return {
    selic: fin(M.selic) ? M.selic : macro?.juros?.selic?.valor ?? null, selicDesde: macro?.juros?.selic?.desde || null,
    ipca12: fin(M.ipca12) ? M.ipca12 : macro?.inflacao?.ipca12?.valor ?? null, ipcaRef: M.ipcaMesRef || macro?.inflacao?.ipcaMes?.data || macro?.inflacao?.ipca12?.data || null,
    focus: tabela.map((x) => ({ ind: x.indicador, ano: String(x.ano), hoje: rd(x.hoje, 2), sem4: rd(x.sem4, 2) })), focusData: focus?.datas?.hoje || null, focusSem4: focus?.datas?.sem4 || null,
    pre1: rd(vert(1)?.pre, 2), pre5: rd(vert(5)?.pre, 2), real5: rd(vert(5)?.ipca, 2), curvaData: curva?.data || null,
    di31: rd(M.di31, 2), usd: rd(M.usd ?? macro?.cambio?.spot?.valor, 4), usdData: M.usd ? P.dataPreco : macro?.cambio?.spot?.data || null,
    pib: pib?.periodo ? { periodo: pib.periodo, tri: pib.contraTrimestreAnterior ?? null, ano: pib.contraAnoAnterior ?? null } : null,
    ust10: u ? { data: u.data, y10: u.y10, y2: u.y2 } : null,
    fed: fed ? { de: fed.alvoDe, ate: fed.alvoAte, data: fed.data } : null,
  };
}

function commodityDe(e, macro) {
  const c = commodityDoSetor(e); if (!c) return null;
  const s = macro?.internacional?.[c.chave]; const serie = (s?.serie || []).filter((x) => fin(x.valor));
  if (serie.length < 60) return null;
  const u = serie[serie.length - 1]; const umAno = valorAte(serie, menosDias(u.data, 365));
  const janela = serie.filter((x) => x.data >= menosDias(u.data, 365));
  const pts = janela.filter((_, i) => i % 5 === 0 || i === janela.length - 1);
  return { ...c, data: u.data, valor: rd(u.valor, 2), a1: umAno && serie[0].data <= menosDias(u.data, 360) ? rd(u.valor / umAno - 1, 4) : null, d: pts.map((x) => x.data), v: pts.map((x) => rd(x.valor, 2)) };
}

/** Variação do Ibovespa em 12 meses, do painel, quando a série cobre o ano. */
function ibov12m(P) {
  const s = P.mercado?.ibovSerie || []; if (s.length < 200) return null;
  const u = s[s.length - 1]; const alvo = menosDias(u[0], 365);
  if (s[0][0] > menosDias(u[0], 360)) return null;
  const v0 = valorAte(s, alvo);
  return fin(v0) ? rd(u[1] / v0 - 1, 4) : null;
}

/**
 * A data do preço do pacote do site. Nas rodadas do pregão (`P.aoVivo` de um dia depois do
 * `dataPreco`) o preço e as variações são do momento, e múltiplos e indicadores continuam no
 * último fechamento do COTAHIST: chamar os dois de "fechamento" foi o erro de 26/11/2026.
 */
export function carimboDoPreco(P) {
  const dp = P?.dataPreco || '';
  const v = P?.aoVivo;
  if (v?.dia && v.dia > dp) {
    const hora = /^\d{2}:\d{2}/.test(String(v.em || '')) ? String(v.em).slice(0, 5).replace(':', 'h') : '';
    const fechou = v.modo === 'fechamento';
    return { data: v.dia, vivo: !fechou, hora, indicadores: dp, texto: fechou ? `fechamento de ${dataBr(v.dia)}` : `cotação de ${dataBr(v.dia)}${hora ? ` às ${hora}` : ''}, com o pregão em andamento` };
  }
  return { data: dp, vivo: false, hora: '', indicadores: dp, texto: `fechamento de ${dataBr(dp)}` };
}

/**
 * A foto que vai no JSON do relatório e que o PDF desenha. `e` é a linha do pacote do site, `P` o pacote inteiro,
 * `macro` o painel da BW (pode faltar: o PDF sai sem o bloco).
 */
export function montarDados({ e, P, balancos, perfil, eventos, macro, hoje }) {
  const financeira = !!(balancos?.financeira || e.fin);
  const tri = (balancos?.trimestral || []).filter((q) => (q.mesesDoFluxo || 3) === 3).slice(-8);
  const anual = (balancos?.anual || []).slice(-6);
  const q = tri[tri.length - 1] || null;
  const ind = e.ind || {}; const est = balancos?.multiplos?.estatisticas || {};
  const setor = (P.mercado?.setores || []).find((s) => s.setor === e.s) || null;
  const limite = menosDias(hoje, 180);
  const docs = [];
  for (const [dt, assunto, link] of eventos?.f || []) if (dt >= limite && String(assunto || '').trim()) docs.push({ dt, cat: 'Fato relevante', assunto, link });
  for (const x of e.cvm || []) if (x.dt >= limite && String(x.assunto || '').trim() && !docs.some((d) => d.link === x.link)) docs.push({ dt: x.dt, cat: x.cat, assunto: x.assunto, link: x.link });
  docs.sort((a, b) => b.dt.localeCompare(a.dt));
  return {
    versao: 1,
    empresa: {
      t: e.t, p: e.p, n: e.n, razao: e.razao || perfil?.razao || null, s: e.s || null, ss: e.ss || null, sg: e.sg || null, financeira,
      outras: e.outras || [], indices: (e.indices || []).map((x) => ({ nome: x.nome, peso: x.peso })),
      atividade: perfil?.atividade ? String(perfil.atividade).replace(/\s+/g, ' ').trim().slice(0, 600) : null,
      fundacao: perfil?.fundacao || null, controle: perfil?.controle || null, site: perfil?.site || null,
      acionistas: (perfil?.acionistas || []).filter((a) => fin(a.total) && a.total >= 1).slice(0, 6).map((a) => ({ nome: a.nome, total: rd(a.total, 2), controlador: !!a.controlador })),
      freeFloat: perfil?.freeFloat ?? null, empregados: perfil?.empregados ?? null,
    },
    bolsa: {
      data: carimboDoPreco(P).data, carimbo: carimboDoPreco(P).texto, indicadores: carimboDoPreco(P).indicadores, preco: e.preco ?? null, vm: e.vm ?? null, liq: e.liq ?? null,
      ret: { m1: e.ret?.m1 ?? null, m6: e.ret?.m6 ?? null, ytd: e.ret?.ytd ?? null, a1: e.ret?.a1 ?? null, a5: e.ret?.a5 ?? null }, retT1: e.retT?.a1 ?? null,
      min52: e.risco?.min52 ?? null, max52: e.risco?.max52 ?? null, vol1a: e.risco?.vol1a ?? null, beta: e.risco?.beta1a ?? null,
      pl: fin(ind.pl) && ind.pl > 0 ? ind.pl : null, pvp: ind.pvp ?? null, evEbitda: financeira ? null : ind.evEbitda ?? null, dy: ind.dy ?? null,
      medPl: est.pl?.mediana ?? null, medPvp: est.pvp?.mediana ?? null, medEv: financeira ? null : est.evEbitda?.mediana ?? null,
      roe: ind.roe ?? null, roic: financeira ? null : ind.roic ?? null, mLiq: ind.mLiq ?? null, mEbitda: financeira ? null : ind.mEbitda ?? null, dle: financeira ? null : ind.dle ?? null, payout: ind.payout ?? null,
    },
    preco: precoContraIbov(e.t, P),
    tri: tri.map((x) => ({ fim: x.fim, r: rotuloTri(x.fim), receita: x.receita ?? null, ebitda: financeira ? null : x.ebitda ?? null, lucro: lucroDe(x), mEbitda: financeira ? null : x.margemEbitda ?? null, mLiq: x.margemLiquida ?? null })),
    anual: anual.map((x) => ({ ano: x.fim.slice(0, 4), receita: x.receita ?? null, lucro: lucroDe(x), mLiq: x.margemLiquida ?? null, roe: x.roe ?? null })),
    balanco: q ? {
      fim: q.fim, pl: q.patrimonioLiquido ?? null, ativo: q.ativoTotal ?? null,
      caixa: financeira || !fin(q.caixa) ? null : (q.caixa || 0) + (q.aplicacoesCurto || 0), divBruta: financeira ? null : q.dividaBruta ?? null, divLiq: financeira ? null : q.dividaLiquida ?? null,
      cfo: financeira ? null : q.caixaOperacional ?? null, capex: financeira || !fin(q.capex) ? null : Math.abs(q.capex), fcf: financeira ? null : q.fcf ?? null,
    } : null,
    multiplo: multiploNoTempo(balancos, financeira),
    pares: paresDe(e, P.empresas),
    setor: setor ? { nome: setor.setor, n: setor.n, a1: setor.a1 ?? null, m1: setor.m1 ?? null, ibovA1: ibov12m(P) } : null,
    macro: macroDe(P, macro),
    commodity: commodityDe(e, macro),
    // O dólar fica de fora: medido em 13/11/2026, nenhuma ação reage a ele com significância.
    sens: { juros: e.v?.juros ?? null, beta: e.risco?.beta1a ?? null },
    comunicados: docs.slice(0, 8),
    proximoBalanco: e.proximoBalanco?.data || null,
  };
}

/**
 * A parte de setor, pares e cenário do pacote de fatos, escrita a partir da foto. Os ids dos pares e dos indicadores
 * não são citáveis: só os comunicados têm id (no pacote da empresa).
 */
export function textoDoContexto(d) {
  const L = [];
  const { pares, setor, macro: m, commodity: c, sens, empresa: E } = d;
  if (pares || setor) {
    L.push('## Setor e pares (pacote do site; múltiplos de 12 meses no fechamento de ' + dataBr(d.bolsa.indicadores || d.bolsa.data) + ')');
    if (setor) L.push(`- Setor ${setor.nome} na B3 (as ${setor.n} empresas com página no site, média ponderada pelo valor de mercado): ${pct(setor.a1)} em 12 meses e ${pct(setor.m1)} em 1 mês.${fin(setor.ibovA1) ? ` Ibovespa em 12 meses: ${pct(setor.ibovA1)}.` : ''}`);
    if (pares) {
      L.push(`- Pares no ${pares.recorte} ${pares.nome} (${pares.n} empresas no site; abaixo as maiores pelo valor de mercado):`);
      for (const x of pares.linhas) L.push(`  - ${x.n} (${x.t})${x.eu ? ' [a empresa do relatório]' : ''}: P/L ${x.pl ? vezes(x.pl) : 's/d'}; P/VP ${vezes(x.pvp)}; ROE ${pctSem(x.roe)}; margem líquida ${pctSem(x.mLiq)}; dividend yield ${pctSem(x.dy)}; variação do preço em 12 meses ${pct(x.a1)}.`);
      const md = pares.mediana;
      L.push(`- Mediana das ${pares.n} empresas do ${pares.recorte}: P/L ${vezes(md.pl)}; P/VP ${vezes(md.pvp)}; ROE ${pctSem(md.roe)}; margem líquida ${pctSem(md.mLiq)}; dividend yield ${pctSem(md.dy)}; variação em 12 meses ${pct(md.a1)}.`);
    }
    L.push('');
  }
  L.push('## Cenário econômico (dados públicos; o Focus é a mediana das expectativas do mercado coletada pelo Banco Central, não previsão do Prisma)');
  if (fin(m.selic)) L.push(`- Selic (meta do Copom): ${pp(m.selic)}${m.selicDesde ? ` desde ${dataBr(m.selicDesde)}` : ''}.`);
  if (fin(m.ipca12)) L.push(`- IPCA em 12 meses${m.ipcaRef ? ` até ${mesAno(m.ipcaRef)}` : ''}: ${pp(m.ipca12)}.`);
  if (m.focus.length) {
    const nome = { IPCA: 'IPCA', Selic: 'Selic no fim do ano', 'PIB Total': 'PIB', 'Câmbio': 'Dólar no fim do ano (R$)' };
    L.push(`- Focus de ${dataBr(m.focusData)}${m.focusSem4 ? ` (entre parênteses, o de ${dataBr(m.focusSem4)})` : ''}:`);
    for (const x of m.focus) L.push(`  - ${nome[x.ind]} em ${x.ano}: ${x.ind === 'Câmbio' ? `R$ ${nf(2).format(x.hoje)}` : pp(x.hoje)}${fin(x.sem4) ? ` (${x.ind === 'Câmbio' ? `R$ ${nf(2).format(x.sem4)}` : pp(x.sem4)})` : ''}.`);
  }
  if (fin(m.pre1) || fin(m.pre5)) L.push(`- Juro prefixado na curva da ANBIMA${m.curvaData ? ` de ${dataBr(m.curvaData)}` : ''}: ${pp(m.pre1)} em 1 ano e ${pp(m.pre5)} em 5 anos; juro real (IPCA+) de 5 anos: ${pp(m.real5)}.`);
  if (fin(m.di31)) L.push(`- DI futuro de janeiro de 2031 na B3: ${pp(m.di31)}.`);
  if (fin(m.usd)) L.push(`- Dólar${m.usdData ? ` em ${dataBr(m.usdData)}` : ''}: R$ ${nf(2).format(m.usd)}.`);
  if (m.pib) L.push(`- PIB do Brasil no ${m.pib.periodo.replace(/(\d{4})T(\d)/, '$2º trimestre de $1')} (IBGE): ${fin(m.pib.tri) ? `${m.pib.tri > 0 ? '+' : ''}${nf(1).format(m.pib.tri)}% contra o trimestre anterior` : ''}${fin(m.pib.ano) ? `, ${m.pib.ano > 0 ? '+' : ''}${nf(1).format(m.pib.ano)}% contra o mesmo trimestre do ano anterior` : ''}.`);
  if (m.ust10) L.push(`- Estados Unidos: Treasury de 10 anos a ${pp(m.ust10.y10)} em ${dataBr(m.ust10.data)}${m.fed ? `; juro do Fed entre ${pp(m.fed.de)} e ${pp(m.fed.ate)}` : ''}.`);
  if (c) L.push(`- ${c.nome} (${c.fonte}), preço que mexe com o setor: ${nf(2).format(c.valor)} ${c.unidade} em ${dataBr(c.data)}${fin(c.a1) ? `, ${pct(c.a1)} em 12 meses` : ''}.`);
  if (fin(sens.juros) || fin(sens.beta)) {
    L.push(`- Como a ação de ${E.n} reagiu ao mercado (medidas do Prisma sobre o histórico, não previsão):`);
    if (fin(sens.juros)) L.push(`  - Em 156 semanas, o preço variou em média ${pct(sens.juros)} para cada 1 ponto de alta do juro prefixado de 5 anos.`);
    if (fin(sens.beta)) L.push(`  - Beta de 12 meses contra o Ibovespa: ${nf(2).format(sens.beta)}.`);
  }
  L.push('');
  return L.join('\n');
}
