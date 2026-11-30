// Economia global do site: leitores sem rede do scripts/site-global.mjs (tests/site-global.test.mjs). As fontes e os
// códigos são os dos provedores oecd, imf e cboe do OpenBB (github.com/OpenBB-finance/OpenBB, Apache License 2.0), sem
// código copiado.
const n = (x) => { const v = x === null || x === undefined || String(x).trim() === '' ? NaN : Number(x); return Number.isFinite(v) ? v : null; };
export const PAISES_CLI = [['BRA', 'Brasil'], ['USA', 'Estados Unidos'], ['CHN', 'China'], ['G20', 'G20'], ['G7', 'G7'], ['G4E', 'Quatro grandes da Europa'], ['DEU', 'Alemanha'], ['FRA', 'França'], ['GBR', 'Reino Unido'], ['JPN', 'Japão'], ['KOR', 'Coreia do Sul'], ['IND', 'Índia'], ['MEX', 'México'], ['ZAF', 'África do Sul']];
export const PAISES_FMI = [['G001', 'Mundo'], ['G110', 'Economias avançadas'], ['G200', 'Emergentes'], ['BRA', 'Brasil'], ['USA', 'Estados Unidos'], ['CHN', 'China'], ['G163', 'Zona do euro'], ['DEU', 'Alemanha'], ['GBR', 'Reino Unido'], ['JPN', 'Japão'], ['IND', 'Índia'], ['MEX', 'México'], ['ARG', 'Argentina'], ['CHL', 'Chile'], ['COL', 'Colômbia'], ['ZAF', 'África do Sul']];
export const ROTAS = [['chokepoint6', 'Estreito de Ormuz', 'petróleo do Golfo Pérsico'], ['chokepoint1', 'Canal de Suez', 'Ásia e Europa'], ['chokepoint4', 'Bab el-Mandeb', 'entrada do Mar Vermelho'], ['chokepoint7', 'Cabo da Boa Esperança', 'desvio do Mar Vermelho'], ['chokepoint2', 'Canal do Panamá', 'Atlântico e Pacífico'], ['chokepoint5', 'Estreito de Málaca', 'petróleo e contêineres para a Ásia'], ['chokepoint3', 'Bósforo', 'grãos e petróleo do Mar Negro'], ['chokepoint8', 'Gibraltar', 'Atlântico e Mediterrâneo'], ['chokepoint11', 'Estreito de Taiwan', 'leste da Ásia']];

/** CSV da OCDE (sem vírgula dentro dos campos) -> { BRA: [['2026-09', 102.31], ...] } em ordem. */
export function lerCli(csv) {
  const [cab, ...ls] = String(csv).trim().split(/\r?\n/); const c = cab.split(',');
  const [a, t, v] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map((x) => c.indexOf(x));
  if (a < 0 || t < 0 || v < 0) throw new Error('OCDE: cabeçalho diferente');
  const out = {};
  for (const l of ls) { const p = l.split(','); const x = n(p[v]); if (x !== null && /^\d{4}-\d{2}$/.test(p[t])) (out[p[a]] ||= []).push([p[t], x]); }
  for (const k of Object.keys(out)) out[k].sort((x, y) => x[0].localeCompare(y[0]));
  return out;
}
/** SDMX-JSON 3.0 do FMI -> { BRA: { NGDP_RPCH: { 2026: 2.18 } } }. */
export function lerFmi(j) {
  const d = j?.data; const dim = d?.structures?.[0]?.dimensions; if (!dim) throw new Error('FMI: resposta sem estrutura');
  const [pais, ind] = dim.series; const t = dim.observation[0].values.map((x) => x.value ?? x.id); const out = {};
  for (const [k, s] of Object.entries(d.dataSets[0].series)) {
    const [a, b] = k.split(':').map(Number); const alvo = ((out[pais.values[a].id] ||= {})[ind.values[b].id] ||= {});
    for (const [i, o] of Object.entries(s.observations)) { const v = n(o[0]); if (v !== null) alvo[t[Number(i)]] = v; }
  }
  return out;
}
/** Ajuste dos futuros do VIX (CSV da Cboe): só os MENSAIS (VX/Z6). As semanais (VX48/Z6) repetem o preço do mensal. */
export function lerVix(csv) {
  return String(csv).trim().split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((p) => p[0] === 'VX' && /^VX\/[A-Z]\d$/.test(p[1])).map((p) => [p[2], n(p[3])])
    .filter((x) => x[1] > 0 && /^\d{4}-\d{2}-\d{2}$/.test(x[0])).sort((a, b) => a[0].localeCompare(b[0]));
}
/** Resumo de uma rota: média de 7 dias agora, um ano antes (mesmos dias) e a média de 2023, antes da crise do Mar Vermelho. */
export function resumoRota(dias) {
  const m = new Map(dias.map((x) => [x[0], x[1]])); const soma = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
  const media = (fim) => { const v = Array.from({ length: 7 }, (_, i) => m.get(soma(fim, -i))).filter((x) => Number.isFinite(x)); return v.length >= 5 ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const ate = dias.at(-1)[0]; const v23 = dias.filter((x) => x[0].startsWith('2023')).map((x) => x[1]);
  return { ate, m7: media(ate), m7ano: media(soma(ate, -364)), m2023: v23.length > 300 ? v23.reduce((a, b) => a + b, 0) / v23.length : null };
}
/** Média móvel de 7 dias, uma por dia, com 5 dias ou mais. */
export const media7 = (dias) => dias.map((x, i) => { const j = dias.slice(Math.max(0, i - 6), i + 1); return [x[0], j.length >= 5 ? Number((j.reduce((s, y) => s + y[1], 0) / j.length).toFixed(1)) : null]; }).filter((x) => x[1] !== null);
