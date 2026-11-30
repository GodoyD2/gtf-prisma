// Rotação relativa: as contas sem rede do scripts/site-rotacao.mjs (tests/site-rotacao.test.mjs).
//
// Ideia e estrutura de openbb_platform/extensions/technical/openbb_technical/relative_rotation.py (OpenBB, Copyright (c)
// 2021-2026 OpenBB Inc., Apache License 2.0), reescritas em JavaScript e MODIFICADAS: lá o z-score usa a amostra inteira
// (a posição de uma semana passada muda quando entra dado novo) e o momento é o retorno de 12 meses menos o de 1 mês.
// Aqui o z-score é sempre das 52 semanas anteriores a cada ponto, e o momento é a mudança da própria força em 4 semanas,
// também em z-score de 52 semanas. O passado desenhado não se mexe. Não é a fórmula proprietária de nenhum índice, e os
// nomes de marca dela não vão para a tela.
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const PARAMS = { suav: 4, z: 52, mom: 4 };

/** Segunda-feira da semana de uma data ISO. */
export function segunda(iso) {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
}
/** Último fechamento de cada semana: Map(segunda -> [data, valor]). */
export function semanal(datas, valores) {
  const m = new Map();
  datas.forEach((d, i) => { if (fin(valores[i]) && valores[i] > 0) m.set(segunda(d), [d, valores[i]]); });
  return m;
}
/** Desvio da média em unidades de desvio padrão (amostral) nas n observações até cada ponto, ele incluído. */
export function zMovel(v, n) {
  return v.map((x, i) => {
    if (i < n - 1) return null;
    const j = v.slice(i - n + 1, i + 1);
    if (!j.every(fin)) return null;
    const m = j.reduce((s, y) => s + y, 0) / n;
    const dp = Math.sqrt(j.reduce((s, y) => s + (y - m) ** 2, 0) / (n - 1));
    return dp > 1e-12 ? (x - m) / dp : null;
  });
}
const mediaMovel = (v, n) => v.map((_, i) => { if (i < n - 1) return null; const j = v.slice(i - n + 1, i + 1); return j.every(fin) ? j.reduce((s, y) => s + y, 0) / n : null; });

/** Força (100 + z da força relativa suavizada) e impulso (100 + z da mudança da força) de séries semanais alinhadas. */
export function rotacao(ativo, ref, { suav, z, mom } = PARAMS) {
  const rs = mediaMovel(ativo.map((x, i) => (fin(x) && fin(ref[i]) && ref[i] > 0 ? (x / ref[i]) * 100 : null)), suav);
  const f = zMovel(rs, z).map((x) => (fin(x) ? 100 + x : null));
  const m = zMovel(f.map((x, i) => (i >= mom && fin(x) && fin(f[i - mom]) ? x - f[i - mom] : null)), z).map((x) => (fin(x) ? 100 + x : null));
  return f.map((x, i) => (fin(x) && fin(m[i]) ? [Number(x.toFixed(2)), Number(m[i].toFixed(2))] : null));
}
/** O quadrante, em palavras de fato: posição da força e direção dela. */
export function quadrante([f, m]) { return f >= 100 ? (m >= 100 ? 'frente' : 'perdendo') : m >= 100 ? 'ganhando' : 'atras'; }

/**
 * Cesta de pesos iguais, rebalanceada todo dia, com os proventos somados no primeiro pregão depois da data com (o índice da B3 é de
 * retorno total; comparar com preço puro empurraria todo setor para trás). `papeis`: [{ c: valores alinhados a `datas`,
 * prov: Map(data com -> valor) }]. Dia em que menos da metade dos papéis tem preço não anda.
 */
export function cesta(datas, papeis) {
  const out = [100]; let pend = papeis.map(() => 0); const ult = papeis.map((p) => (fin(p.c[0]) ? p.c[0] : null));
  papeis.forEach((p, k) => { pend[k] += p.prov?.get(datas[0]) || 0; });
  for (let i = 1; i < datas.length; i++) {
    let s = 0; let n = 0;
    papeis.forEach((p, k) => {
      const x = p.c[i];
      if (fin(x) && x > 0) {
        if (fin(ult[k]) && ult[k] > 0) { s += (x + pend[k]) / ult[k] - 1; n += 1; }
        ult[k] = x; pend[k] = 0;
      }
      pend[k] += p.prov?.get(datas[i]) || 0;
    });
    out.push(n >= Math.max(1, papeis.length / 2) ? out[i - 1] * (1 + s / n) : out[i - 1]);
  }
  return out;
}
