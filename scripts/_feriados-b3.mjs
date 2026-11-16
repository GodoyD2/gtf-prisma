// Dias sem pregão na B3 (16/11/2026, pedido do dono: a abertura das 8h15 não pode sair em feriado).
// Calendário de negociação da B3, calculado por ano, sem rede:
//   fixos nacionais  01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11 (Consciência Negra, nacional
//                    desde 2024), 25/12
//   sem negócio      24/12 e 31/12 (a B3 fecha nas vésperas de Natal e Ano Novo)
//   móveis           Carnaval (segunda e terça, 48 e 47 dias antes da Páscoa), Sexta-feira Santa (2 dias
//                    antes) e Corpus Christi (60 dias depois)
// Feriado municipal de São Paulo (25/01, 09/07) não fecha a B3. Quarta de Cinzas tem pregão (abre às 13h).
// Mudou o calendário (feriado novo, ponte decretada)? Acrescente em EXTRAS, com a fonte.
//
//   node scripts/_feriados-b3.mjs 2026-11-20   sai com 0 se houver pregão na data, 1 se não houver

const EXTRAS = {}; // 'AAAA-MM-DD': 'motivo'

const iso = (d) => d.toISOString().slice(0, 10);
const somaDias = (dataIso, n) => { const d = new Date(`${dataIso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
function pascoa(ano) {
  const a = ano % 19; const b = Math.floor(ano / 100); const c = ano % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31); const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

const cache = new Map();
/** Mapa data -> nome dos dias sem pregão do ano (só os que caem em dia útil importam, mas vão todos). */
export function feriadosB3(ano) {
  if (cache.has(ano)) return cache.get(ano);
  const p = pascoa(ano);
  const f = new Map([
    [`${ano}-01-01`, 'Confraternização Universal'], [`${ano}-04-21`, 'Tiradentes'], [`${ano}-05-01`, 'Dia do Trabalho'],
    [`${ano}-09-07`, 'Independência'], [`${ano}-10-12`, 'Nossa Senhora Aparecida'], [`${ano}-11-02`, 'Finados'],
    [`${ano}-11-15`, 'Proclamação da República'], [`${ano}-12-25`, 'Natal'], [`${ano}-12-24`, 'Véspera de Natal (sem pregão)'],
    [`${ano}-12-31`, 'Véspera de Ano Novo (sem pregão)'],
    [somaDias(p, -48), 'Carnaval'], [somaDias(p, -47), 'Carnaval'], [somaDias(p, -2), 'Sexta-feira Santa'], [somaDias(p, 60), 'Corpus Christi'],
  ]);
  if (ano >= 2024) f.set(`${ano}-11-20`, 'Consciência Negra');
  for (const [d, m] of Object.entries(EXTRAS)) if (d.startsWith(String(ano))) f.set(d, m);
  cache.set(ano, f);
  return f;
}

/** Há pregão na data? Fim de semana e os dias de `feriadosB3` não têm. */
export function temPregao(dataIso) {
  const dia = new Date(`${dataIso}T12:00:00Z`).getUTCDay();
  if (dia === 0 || dia === 6) return false;
  return !feriadosB3(Number(dataIso.slice(0, 4))).has(dataIso);
}

/** O próximo dia com pregão depois de `dataIso`. */
export function proximoPregao(dataIso) {
  let d = somaDias(dataIso, 1);
  while (!temPregao(d)) d = somaDias(d, 1);
  return d;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const d = process.argv[2] || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const sim = temPregao(d);
  console.log(sim ? `${d}: tem pregão` : `${d}: sem pregão (${feriadosB3(Number(d.slice(0, 4))).get(d) || 'fim de semana'})`);
  process.exit(sim ? 0 : 1);
}
