/* Risco de cada papel da carteira, desde 30/11/2026: quanto cada posição contribui para a volatilidade e para o beta.
 * Usado na Minha Carteira (aba Rentabilidade) e na página das carteiras da casa. Tudo calculado no navegador, com a
 * composição que a pessoa já pode ver: a das carteiras da casa é conteúdo pago, e um arquivo com o risco por papel a
 * entregaria. As contas de covariância e desvio são as do app/js/metrics.js, passadas em `M`.
 *
 * Decomposição de Euler: contribuição = peso × covariância do papel com a carteira ÷ variância da carteira; as partes
 * somam 100%. É a versão por posição da identidade aditiva de openbb_quantitative/risk_decomposition.py (OpenBB, Copyright
 * (c) 2021-2026 OpenBB Inc., Apache License 2.0), que decompõe por fator; reescrita aqui.
 *
 * Pesos de HOJE sobre os retornos do último ano: é o risco da carteira de agora, não o que ela teve. Sem export: deixa
 * tudo em PrismaRisco. Testes em tests/risco-carteira.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const JANELA = 252; const MINIMO = 60;
  /** Valores de { d, c } levados às datas: o último preço até cada uma (feriado de um lado não vira retorno zero do outro). */
  function nasDatas(serie, datas) {
    const out = []; let k = -1;
    for (const d of datas) { while (k + 1 < serie.d.length && serie.d[k + 1] <= d) k += 1; out.push(k >= 0 ? serie.c[k] : null); }
    return out;
  }
  /**
   * posicoes: [{ id, valor }]; series: id -> { d, c }; ref: { d, c } do índice. Papel com menos de `minimo` pregões de
   * preço sai da conta (e volta em `fora`), os outros são reescalados para 100%; a janela é a maior em que todos têm preço.
   */
  function decompor({ posicoes, series, ref, M, janela = JANELA, minimo = MINIMO }) {
    const datas = (ref?.d || []).slice(-(janela + 1));
    if (datas.length <= minimo) return null;
    const fora = []; const dentro = [];
    for (const p of posicoes) {
      if (!(p.valor > 0)) continue;
      const v = series[p.id] ? nasDatas(series[p.id], datas) : null;
      const n = v ? v.filter((x) => fin(x) && x > 0).length : 0;
      // Série parada há mais de dez pregões não é preço de hoje.
      if (n <= minimo || series[p.id].d.at(-1) < datas.at(-11)) fora.push(p); else dentro.push({ ...p, v, n });
    }
    if (!dentro.length) return null;
    const n = Math.min(...dentro.map((p) => p.n)); const i0 = datas.length - n;
    const ret = (v) => { const r = []; for (let i = i0 + 1; i < datas.length; i++) r.push(v[i] / v[i - 1] - 1); return r; };
    const total = dentro.reduce((s, p) => s + p.valor, 0); const todos = total + fora.reduce((s, p) => s + p.valor, 0);
    const xs = dentro.map((p) => ({ id: p.id, peso: p.valor / total, r: ret(p.v) }));
    const rc = xs[0].r.map((_, i) => xs.reduce((s, x) => s + x.peso * x.r[i], 0));
    const rb = ret(nasDatas(ref, datas));
    const varc = M.covariancia(rc, rc); const varb = M.covariancia(rb, rb);
    if (!(varc > 0) || !xs.every((x) => x.r.every(fin))) return null;
    const ano = Math.sqrt(252);
    const itens = xs.map((x) => {
      const beta = varb > 0 ? M.covariancia(x.r, rb) / varb : null;
      return { id: x.id, peso: x.peso, vol: M.desvio(x.r) * ano, beta, contrib: (x.peso * M.covariancia(x.r, rc)) / varc, pesoBeta: fin(beta) ? x.peso * beta : null };
    }).sort((a, b) => b.contrib - a.contrib);
    const vol = Math.sqrt(varc) * ano; const media = itens.reduce((s, x) => s + x.peso * x.vol, 0);
    return { de: datas[i0], ate: datas.at(-1), pregoes: n - 1, vol, beta: itens.every((x) => fin(x.pesoBeta)) ? itens.reduce((s, x) => s + x.pesoBeta, 0) : null, reducao: media > 0 ? 1 - vol / media : null, itens, fora: fora.map((p) => p.id), pesoFora: todos > 0 ? 1 - total / todos : 0 };
  }
  /** O corpo do cartão. `nome(id)` é o HTML do papel, já escapado. */
  function html(r, { num, dataBr, nome, refNome, dono = 'da carteira' }) {
    if (!r) return '<p class="mudo" style="margin:0">Faltam pregões de preço para medir o risco de cada posição (são necessários 60).</p>';
    const p = (v, c = 1) => `${num(v * 100, c)}%`;
    const mx = Math.max(...r.itens.map((x) => Math.max(Math.abs(x.contrib), x.peso)), 0.01);
    const b = (v, k) => `<i class="ri-${k}${v < 0 ? ' ri-neg' : ''}" style="width:${((Math.abs(v) / mx) * 100).toFixed(1)}%"></i>`;
    const topo = r.itens[0];
    return `<div class="cp-mini ri-mini"><span>Volatilidade <b>${p(r.vol)}</b> ao ano</span>${fin(r.beta) ? `<span>Beta <b>${num(r.beta, 2)}</b></span>` : ''}${fin(r.reducao) && r.itens.length > 1 ? `<span>A combinação corta <b>${p(r.reducao, 0)}</b> da volatilidade média dos papéis</span>` : ''}<span>Maior fonte de risco <b>${nome(topo.id, true)}</b>, ${p(topo.contrib, 0)}</span></div>
      <div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab ri-tab"><thead><tr><th>Papel</th><th>Peso e risco</th><th class="num">Peso</th><th class="num">Do risco</th><th class="num mq-esconde">Volatilidade</th><th class="num mq-esconde">Beta</th></tr></thead><tbody>${r.itens.map((x) => `<tr><td>${nome(x.id)}</td><td class="ri-cel"><span class="ri-b">${b(x.peso, 'peso')}${b(x.contrib, 'risco')}</span></td><td class="num">${p(x.peso)}</td><td class="num"><b>${p(x.contrib)}</b></td><td class="num mq-esconde">${p(x.vol)}</td><td class="num mq-esconde">${fin(x.beta) ? num(x.beta, 2) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="mq-leg"><span><i style="background:var(--tinta-4)"></i>Peso</span><span><i style="background:var(--cobalto)"></i>Parte do risco</span></p>
      <p class="mq-fonte">Pesos de hoje com os retornos diários de ${dataBr(r.de)} a ${dataBr(r.ate)} (${r.pregoes} pregões): mede a carteira como está, não como foi. "Do risco" é a parte da volatilidade ${dono} que vem de cada posição; as partes somam 100%, e uma negativa quer dizer que o papel reduziu o sobe e desce. Beta contra ${refNome}. Só preço, ajustado por desdobramento.${r.fora.length ? ` Fora da conta, por falta de preço no período: ${r.fora.map((x) => nome(x, true)).join(', ')} (${p(r.pesoFora)} ${dono}).` : ''} Risco passado não é previsão.</p>`;
  }
  raiz.PrismaRisco = { nasDatas, decompor, html };
})(typeof window !== 'undefined' ? window : globalThis);
