// Ativos fora da B3 que a carteira precisa marcar a mercado: caixinha CDI e bitcoin.
//
// Viram SÉRIE DE PREÇO no mesmo formato do COTAHIST ({ d, c }), e não caso especial:
// assim o motor, os gráficos e a rentabilidade tratam os dois como qualquer papel.
// É a mesma ideia do RENDAFIXA do simulador.
//
//   CDI  cota base 1,00 em 02/01/2020 que rende o CDI diário do Banco Central (SGS 12).
//        Compra de R$ X vira X / cota ações. Dias que o BC ainda não publicou (ele
//        atrasa um ou dois dias úteis) repetem a última taxa até a data do último
//        pregão, e isso é declarado.
//   BTC  fechamento diário em reais do Mercado Bitcoin (scripts/cripto.mjs), dias úteis.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exigir = createRequire(import.meta.url);

export const SINTETICOS = {
  CDI: 'Caixinha CDI (100% do CDI, cota base 1,00 em 2020)',
  BTC: 'Bitcoin em reais (Mercado Bitcoin)',
  CAIXA: 'Saldo em conta na corretora (não rende, cota fixa de R$ 1,00)',
};

/*
 * Papel da B3 que não sai no COTAHIST. ETF de renda fixa (LFTS11) é publicado
 * fora da série de ações; a série vem de cache/series-externas.json, coletada
 * do Yahoo toda noite por `npm run externas`. A C1 ainda carrega cotas do fundo
 * (a venda de 22/09/2026 foi de 2.200 das 2.420), então a série precisa andar:
 * enquanto era uma cópia feita à mão do site antigo, ficou parada em 22/09.
 */
function serieExterna(ticker) {
  const base = lerCache('series-externas.json') || doBundle('externas');
  return base?.series?.[ticker] || null;
}

function lerCache(nome) {
  try { return JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', nome), 'utf8')); } catch { return null; }
}
function doBundle(chave) {
  try { return exigir('./_dados-carteira.cjs')[chave] || null; } catch { return null; }
}

/** Síncrona de propósito: `lerHistoricoLocal` é síncrona e está no caminho das telas. */
export function serieSintetica(ticker, ateData = null) {
  if (ticker === 'CAIXA') {
    // O calendário é o do CDI (dias úteis), e o preço é sempre 1: saldo parado não rende.
    const cdi = serieSintetica('CDI', ateData);
    return cdi ? { d: cdi.d, c: cdi.d.map(() => 1) } : null;
  }
  if (!SINTETICOS[ticker]) return serieExterna(ticker);
  if (ticker === 'BTC') {
    const base = lerCache('cripto.json') || doBundle('cripto');
    return base?.series?.BTC || null;
  }
  if (ticker === 'CDI') {
    const cdi = lerCache('simulador-cdi.json') || doBundle('cdi');
    if (!cdi?.d?.length) return null;
    const d = [...cdi.d];
    const c = [1];
    // A taxa de um dia rende até o dia útil seguinte.
    for (let i = 1; i < d.length; i++) c.push(c[i - 1] * (1 + cdi.t[i - 1]));
    if (ateData && ateData > d[d.length - 1]) {
      const taxa = cdi.t[cdi.t.length - 1];
      for (let dia = new Date(`${d[d.length - 1]}T12:00:00Z`); ;) {
        dia.setUTCDate(dia.getUTCDate() + 1);
        const iso = dia.toISOString().slice(0, 10);
        if (iso > ateData) break;
        if (dia.getUTCDay() === 0 || dia.getUTCDay() === 6) continue;
        c.push(c[c.length - 1] * (1 + taxa));
        d.push(iso);
      }
    }
    return { d, c: c.map((x) => Number(x.toFixed(8))), projetadoDesde: cdi.d[cdi.d.length - 1] };
  }
  return null;
}
