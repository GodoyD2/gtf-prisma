// Renda fixa pela ANBIMA (Brazil Wealth · Renda fixa, #/bw-rf): leitura dos arquivos diários que
// scripts/bw-anbima-arquivo.mjs guarda em dados/bw-anbima/ e as contas do termômetro, do radar e da tabela
// de emissoras. Pedido do dono em 23/11/2026, a partir dos runs de crédito que o Corleta passou a guardar.
//
// PURO: recebe o TEXTO dos arquivos (já decodificado de latin1) e devolve objetos. Quem lê o disco e publica é o
// scripts/bw-rf.mjs. Nada aqui lê run de distribuidor: este módulo só conhece dado público da ANBIMA.
//
// Convenções (as da ANBIMA, sem conversão):
// - taxa em pontos percentuais: "IPCA + 7,33%" é 7.33, "DI + 1,30%" é 1.30, "105% do DI" é 105, prefixado 14,38 é 14.38;
// - duration em DIAS ÚTEIS (1876,33 du são 7,45 anos);
// - prêmio (spread) de debênture IPCA: taxa indicativa menos a taxa indicativa da NTN-B de referência que a própria
//   ANBIMA indica na linha do papel, lida no arquivo de títulos públicos do MESMO dia. Sem referência, a ETTJ IPCA no
//   vértice da duration, marcado em `referenciaPor`;
// - DI+: a própria taxa já é o prêmio sobre o DI. % do DI: a taxa menos 100, em pontos do DI. Prefixado: contra a
//   ETTJ prefixada no vértice da duration;
// - variação de preço estimada pela duration modificada: ΔP/P ≈ -Dmod·Δy, Dmod = (du/252)/(1+y). É estimativa de
//   primeira ordem, boa para dezenas de pontos-base; não é o PU que a ANBIMA calcula.

const fin = Number.isFinite;

/** "1.032,2967" -> 1032.2967; "--", "N/D" e vazio -> null. */
export function numeroBr(s) {
  const t = String(s ?? '').trim();
  if (!t || t === '--' || /^n\/?d$/i.test(t)) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return fin(n) ? n : null;
}

/** "15/09/2039" ou "20390915" -> "2039-09-15". */
export function dataIso(s) {
  const t = String(s ?? '').trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Nome da emissora sem as marcas da ANBIMA ("(*)", "(**)") e com espaço simples. */
export const nomeLimpo = (s) => String(s || '').replace(/\s*\(\*+\)/g, '').replace(/\s+/g, ' ').trim();

/** Chave de comparação de nome: sem acento, maiúsculas, só letra, número, barra e hífen. */
export const chaveDeNome = (s) => nomeLimpo(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9/&-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "IPCA + 7,4224%" -> { indice: 'IPCA', cupom: 7.4224 }; idem DI+, % do DI e prefixado. */
export function lerIndice(s) {
  const t = String(s || '').trim();
  let m = /^IPCA\s*\+\s*([\d.,]+)\s*%/i.exec(t);
  if (m) return { indice: 'IPCA', cupom: numeroBr(m[1]) };
  m = /^DI\s*\+\s*([\d.,]+)\s*%/i.exec(t);
  if (m) return { indice: 'DI', cupom: numeroBr(m[1]) };
  m = /^([\d.,]+)\s*%\s*do\s*DI/i.exec(t);
  if (m) return { indice: '%DI', cupom: numeroBr(m[1]) };
  m = /^PREFIXADO\s*([\d.,]+)\s*%/i.exec(t);
  if (m) return { indice: 'PRE', cupom: numeroBr(m[1]) };
  return { indice: null, cupom: null };
}

/**
 * Arquivo de debêntures (`db-AAAA-MM-DD.txt`), separado por @. Colunas: Código, Nome, Repac./Venc., Índice/Correção,
 * Taxa de Compra, Taxa de Venda, Taxa Indicativa, Desvio Padrão, Intervalo Mínimo, Intervalo Máximo, PU, % PU Par,
 * Duration, % Reune, Referência NTN-B. Linha sem código de papel (cabeçalho, título) fica de fora.
 */
export function lerDebentures(texto) {
  const out = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const p = linha.split('@');
    if (p.length < 13 || !/^[A-Z0-9]{4,8}$/.test(p[0].trim())) continue;
    const { indice, cupom } = lerIndice(p[3]);
    out.push({
      codigo: p[0].trim(),
      emissor: nomeLimpo(p[1]),
      marcas: (p[1].match(/\(\*+\)/g) || []).join(' ') || null,
      vencimento: dataIso(p[2]),
      indice, cupom, indiceTexto: p[3].trim(),
      compra: numeroBr(p[4]), venda: numeroBr(p[5]), indicativa: numeroBr(p[6]),
      desvio: numeroBr(p[7]), minimo: numeroBr(p[8]), maximo: numeroBr(p[9]),
      pu: numeroBr(p[10]), puPar: numeroBr(p[11]), duracaoDu: numeroBr(p[12]),
      reune: numeroBr(p[13]), refNtnb: dataIso(p[14]),
    });
  }
  return out;
}

/** Títulos públicos (`ms-AAAA-MM-DD.txt`): só o que este módulo usa, a taxa indicativa por título e vencimento. */
export function lerTitulosPublicos(texto) {
  const out = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const p = linha.split('@');
    if (p.length < 9 || !/^(LTN|NTN-B|NTN-F|NTN-C|LFT)$/.test(p[0].trim())) continue;
    out.push({ titulo: p[0].trim(), data: dataIso(p[1]), vencimento: dataIso(p[4]), indicativa: numeroBr(p[7]) });
  }
  return out;
}

/** Curva zero (`ettj-AAAA-MM-DD.csv`): a data do cabeçalho e os vértices em dias úteis (IPCA, prefixada, implícita). */
export function lerEttj(texto) {
  const linhas = String(texto || '').split(/\r?\n/);
  const data = dataIso((linhas[0] || '').split(';')[0]);
  const vertices = [];
  const i = linhas.findIndex((l) => /^V[eé]rtices;/i.test(l.trim()));
  if (i >= 0) {
    for (const l of linhas.slice(i + 1)) {
      const p = l.split(';');
      const du = numeroBr(p[0]);
      if (!fin(du)) break;
      vertices.push({ du, ipca: numeroBr(p[1]), pre: numeroBr(p[2]), implicita: numeroBr(p[3]) });
    }
  }
  return { data, vertices };
}

/** Taxa da curva no vértice `du`, interpolada em linha reta; fora dos vértices, a ponta mais próxima. */
export function naEttj(vertices, du, campo) {
  const vs = (vertices || []).filter((v) => fin(v[campo])).sort((a, b) => a.du - b.du);
  if (!vs.length || !fin(du)) return null;
  if (du <= vs[0].du) return vs[0][campo];
  for (let k = 1; k < vs.length; k++) {
    if (du <= vs[k].du) {
      const a = vs[k - 1], b = vs[k];
      return a[campo] + ((b[campo] - a[campo]) * (du - a.du)) / (b.du - a.du);
    }
  }
  return vs[vs.length - 1][campo];
}

/** Anos de duration modificada a partir dos dias úteis e da taxa (em %). */
export const durationModificada = (du, taxa) => (fin(du) && fin(taxa) ? du / 252 / (1 + taxa / 100) : null);

/** Variação de preço estimada (em %) para uma variação de taxa de `deltaPp` pontos percentuais. */
export const variacaoDePreco = (du, taxa, deltaPp) => {
  const d = durationModificada(du, taxa);
  return fin(d) && fin(deltaPp) ? -d * deltaPp : null;
};

/**
 * Prêmio do papel sobre a referência do mesmo dia.
 * @returns {{ referencia: number|null, spread: number|null, unidade: string, referenciaPor: string|null }}
 */
export function premioDe(d, { ntnb, ettj }) {
  const vazio = { referencia: null, spread: null, unidade: 'pp', referenciaPor: null };
  if (!fin(d.indicativa)) return vazio;
  if (d.indice === 'DI') return { referencia: 0, spread: d.indicativa, unidade: 'pp sobre o DI', referenciaPor: 'DI' };
  if (d.indice === '%DI') return { referencia: 100, spread: d.indicativa - 100, unidade: 'pp do DI', referenciaPor: 'DI' };
  if (d.indice === 'IPCA') {
    const ref = d.refNtnb ? ntnb?.get(d.refNtnb) : null;
    if (fin(ref)) return { referencia: ref, spread: d.indicativa - ref, unidade: 'pp sobre a NTN-B', referenciaPor: `NTN-B ${d.refNtnb}` };
    const curva = naEttj(ettj?.vertices, d.duracaoDu, 'ipca');
    return fin(curva) ? { referencia: curva, spread: d.indicativa - curva, unidade: 'pp sobre a curva IPCA', referenciaPor: 'ETTJ IPCA' } : vazio;
  }
  if (d.indice === 'PRE') {
    const curva = naEttj(ettj?.vertices, d.duracaoDu, 'pre');
    return fin(curva) ? { referencia: curva, spread: d.indicativa - curva, unidade: 'pp sobre a curva pré', referenciaPor: 'ETTJ pré' } : vazio;
  }
  return vazio;
}

/** Um dia de mercado pronto: cada debênture com o prêmio sobre a referência. */
export function montarDia({ data, db, ms, ettj }) {
  const titulos = lerTitulosPublicos(ms);
  const ntnb = new Map(titulos.filter((t) => t.titulo === 'NTN-B' && fin(t.indicativa)).map((t) => [t.vencimento, t.indicativa]));
  const curva = lerEttj(ettj);
  const papeis = lerDebentures(db).map((d) => ({ ...d, ...premioDe(d, { ntnb, ettj: curva }) }));
  return { data, papeis, ntnb, curva };
}

const quantil = (xs, q) => {
  const v = xs.filter(fin).sort((a, b) => a - b);
  if (!v.length) return null;
  const pos = (v.length - 1) * q;
  const i = Math.floor(pos);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (pos - i);
};
const r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);

/**
 * Termômetro: nível do prêmio por dia (mediana e quartis) nos dois grupos que têm amostra, IPCA (sobre a NTN-B) e DI+.
 * A mediana do dia mistura papel que entra e sai do arquivo; a `variacao` usa a MESMA amostra (mediana da mudança de
 * cada papel presente nos dois dias), que é o que diz se o mercado passou a cobrar mais. Sem julgamento de caro ou barato:
 * o arquivo começa em 26/10/2026 e isso não é história.
 */
export function termometro(dias) {
  const grupos = { IPCA: (p) => p.indice === 'IPCA', DI: (p) => p.indice === 'DI' };
  const serie = dias.map((d) => {
    const linha = { data: d.data };
    for (const [g, filtro] of Object.entries(grupos)) {
      const xs = d.papeis.filter((p) => filtro(p) && fin(p.spread)).map((p) => p.spread);
      linha[g] = { n: xs.length, mediana: r4(quantil(xs, 0.5)), p25: r4(quantil(xs, 0.25)), p75: r4(quantil(xs, 0.75)) };
    }
    return linha;
  });
  const variacao = (a, b, g) => {
    if (!a || !b) return null;
    const antes = new Map(a.papeis.filter((p) => grupos[g](p) && fin(p.spread)).map((p) => [p.codigo, p.spread]));
    const ds = b.papeis.filter((p) => grupos[g](p) && fin(p.spread) && antes.has(p.codigo)).map((p) => p.spread - antes.get(p.codigo));
    return ds.length ? { de: a.data, ate: b.data, n: ds.length, mediana: r4(quantil(ds, 0.5)) } : null;
  };
  const ult = dias[dias.length - 1];
  const mudancas = {};
  for (const g of Object.keys(grupos)) {
    mudancas[g] = {
      dia: variacao(dias[dias.length - 2], ult, g),
      semana: variacao(dias[dias.length - 6], ult, g),
      inicio: variacao(dias[0], ult, g),
    };
  }
  return { serie, mudancas };
}

/**
 * Radar: os papéis cujo prêmio mais mudou em `janela` dias úteis do arquivo. Mudança de PRÊMIO, não de taxa, para separar
 * o que é da empresa do que é do juro: num dia em que a NTN-B sobe 20 bps, toda debênture IPCA sobe junto e isso não diz
 * nada sobre crédito. O impacto no preço sai da duration modificada.
 */
export function radar(dias, { janela = 5, limite = 25 } = {}) {
  const ult = dias[dias.length - 1];
  const base = dias[Math.max(0, dias.length - 1 - janela)];
  if (!ult || !base || base === ult) return { de: null, ate: ult?.data || null, janela, piora: [], melhora: [] };
  const antes = new Map(base.papeis.filter((p) => fin(p.spread)).map((p) => [p.codigo, p]));
  const linhas = [];
  for (const p of ult.papeis) {
    const a = antes.get(p.codigo);
    if (!a || !fin(p.spread) || a.indice !== p.indice) continue;
    const dSpread = p.spread - a.spread;
    linhas.push({
      codigo: p.codigo, emissor: p.emissor, indice: p.indice, vencimento: p.vencimento,
      spreadAntes: r4(a.spread), spread: r4(p.spread), deltaSpread: r4(dSpread),
      taxaAntes: a.indicativa, taxa: p.indicativa, deltaTaxa: r4(p.indicativa - a.indicativa),
      precoPeloPremio: r4(variacaoDePreco(p.duracaoDu, p.indicativa, dSpread)),
      puPar: p.puPar, desvio: p.desvio, duracaoAnos: fin(p.duracaoDu) ? r4(p.duracaoDu / 252) : null,
    });
  }
  const porPreco = (x) => (fin(x.precoPeloPremio) ? x.precoPeloPremio : -x.deltaSpread);
  const piora = linhas.filter((x) => x.deltaSpread > 0).sort((x, y) => porPreco(x) - porPreco(y)).slice(0, limite);
  const melhora = linhas.filter((x) => x.deltaSpread < 0).sort((x, y) => porPreco(y) - porPreco(x)).slice(0, limite);
  return { de: base.data, ate: ult.data, janela, comparados: linhas.length, piora, melhora };
}

/**
 * Emissoras: fatos por emissora no último dia (quantas séries, prêmio mediano por índice, duration) e a mudança do
 * prêmio desde o primeiro dia do arquivo, pela mesma amostra. Sem nível de risco: os cortes ficam com o Research.
 * `grupos` (Map chaveDeNome -> { ticker, relacao }) liga a emissora ao papel do grupo na bolsa, conferido à mão.
 */
export function emissoras(dias, { grupos = new Map() } = {}) {
  const ult = dias[dias.length - 1];
  const pri = dias[0];
  if (!ult) return [];
  const inicio = new Map((pri?.papeis || []).filter((p) => fin(p.spread)).map((p) => [p.codigo, p.spread]));
  const porEmissora = new Map();
  for (const p of ult.papeis) {
    const k = chaveDeNome(p.emissor);
    if (!porEmissora.has(k)) porEmissora.set(k, { chave: k, emissor: p.emissor, papeis: [] });
    porEmissora.get(k).papeis.push(p);
  }
  const out = [];
  for (const e of porEmissora.values()) {
    const porIndice = {};
    for (const ind of ['IPCA', 'DI', '%DI', 'PRE']) {
      const ps = e.papeis.filter((p) => p.indice === ind);
      if (!ps.length) continue;
      const com = ps.filter((p) => fin(p.spread));
      const desde = com.filter((p) => inicio.has(p.codigo)).map((p) => p.spread - inicio.get(p.codigo));
      porIndice[ind] = {
        series: ps.length, comTaxa: com.length,
        premio: r4(quantil(com.map((p) => p.spread), 0.5)),
        duracaoAnos: r4(quantil(com.map((p) => (fin(p.duracaoDu) ? p.duracaoDu / 252 : null)), 0.5)),
        desdeInicio: desde.length ? r4(quantil(desde, 0.5)) : null,
      };
    }
    out.push({ emissor: e.emissor, chave: e.chave, series: e.papeis.length, porIndice, grupo: grupos.get(e.chave) || null, codigos: e.papeis.map((p) => p.codigo) });
  }
  return out.sort((a, b) => b.series - a.series || a.emissor.localeCompare(b.emissor));
}
