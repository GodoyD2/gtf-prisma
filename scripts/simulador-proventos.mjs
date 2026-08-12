// Coleta o histórico de proventos no Fundamentus.
//
// Adaptado do gtf-prisma/scripts/proventos.py. A brapi só libera dividendo em
// plano pago; o Fundamentus dá de graça e é a fonte que o Prisma usa.
//
// Sem isto, uma carteira de dividendos aparece com retorno muito menor do que
// teve: o preço cai no dia ex e o provento nunca entra de volta.
//
//   node scripts/proventos.mjs                -> tickers do cotacoes.json
//   node scripts/proventos.mjs PETR4 VALE3    -> só esses

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COTACOES = path.join(RAIZ, "cache", "simulador-precos.json");
const SAIDA = path.join(RAIZ, "cache", "simulador-proventos.json");

/** Quantos papéis buscar quando não vem lista. Ordenados por liquidez. */
const LIMITE_PADRAO = 925;
const PAUSA_MS = 350;

const pedidos = process.argv.slice(2).filter((a) => !a.startsWith("--"));

function tickersAlvo() {
  if (pedidos.length) return pedidos.map((t) => t.toUpperCase());

  const base = JSON.parse(fs.readFileSync(COTACOES, "utf8"));
  const ultimoIndice = base.datas.length - 1;
  const janela = 250; // ~1 ano de pregões

  return Object.entries(base.series)
    .map(([ticker, s]) => {
      // Contar só o ano recente evita punir quem abriu capital depois: a CXSE3
      // estreou em 2021 e ficava de fora quando o critério era o total.
      let recentes = 0;
      for (let k = 0; k < s.c.length; k++) {
        if (s.c[k] != null && s.i + k > ultimoIndice - janela) recentes++;
      }
      return { ticker, recentes };
    })
    .sort((a, b) => b.recentes - a.recentes)
    .slice(0, LIMITE_PADRAO)
    .map((x) => x.ticker);
}

/**
 * A página vem em ISO-8859-1. Decodificar como UTF-8 quebra os acentos dos
 * rótulos e nenhum regex casa.
 */
async function baixar(ticker) {
  const resposta = await fetch(
    `https://www.fundamentus.com.br/proventos.php?papel=${ticker}&tipo=2`,
    { headers: { "User-Agent": "Mozilla/5.0 (Macintosh) trading-floor/0.1" }, signal: AbortSignal.timeout(30_000) },
  );
  if (!resposta.ok) return null;
  const bytes = await resposta.arrayBuffer();
  return new TextDecoder("iso-8859-1").decode(bytes);
}

const paraNumero = (texto) => {
  const n = Number(String(texto).trim().replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

const paraData = (texto) => {
  const m = String(texto).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

function extrair(html) {
  const corpo = html.split(/<tbody>/i)[1] ?? html;
  const linhas = corpo.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];

  const proventos = [];
  for (const linha of linhas) {
    const celulas = (linha.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) ?? []).map((c) =>
      c.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim(),
    );
    // Data com | Valor | Tipo | Data de pagamento | Por quantas ações
    if (celulas.length < 5) continue;

    const dataCom = paraData(celulas[0]);
    const valor = paraNumero(celulas[1]);
    // "Por quantas ações" é essencial: muito provento é cotado por lote de 100
    // ou 1000, e sem o denominador o retorno do papel sai 100x maior.
    const porAcoes = paraNumero(celulas[4]) || 1;

    if (!dataCom || valor == null || valor <= 0) continue;
    proventos.push({
      data: dataCom,
      valor: Number((valor / porAcoes).toFixed(8)),
      tipo: celulas[2] || "PROVENTO",
    });
  }
  return proventos;
}

async function principal() {
  const alvo = tickersAlvo();
  console.log(`\n  Proventos · Fundamentus · ${alvo.length} papéis\n`);

  const resultado = {};
  let comProvento = 0;
  let semNada = 0;
  const falhas = [];

  // Ticker que herdou histórico precisa também dos proventos do antecessor: a
  // série da AXIA3 começa em 2020 como Eletrobras, e o Fundamentus guarda esses
  // dividendos sob ELET3. Sem isso a carteira perde seis anos de provento.
  const herdados = JSON.parse(fs.readFileSync(COTACOES, "utf8")).herdados || {};

  for (let i = 0; i < alvo.length; i++) {
    const ticker = alvo[i];
    try {
      const porData = {};
      let achouAlgo = false;
      let falhou = false;

      for (const nome of [ticker, ...(herdados[ticker] || [])]) {
        const html = await baixar(nome);
        if (!html) {
          if (nome === ticker) falhou = true;
          continue;
        }
        achouAlgo = true;
        // Agrega o que caiu no mesmo dia: o que importa para o backtest é
        // quanto entrou por ação naquela data, não quantas linhas foram.
        for (const p of extrair(html)) porData[p.data] = (porData[p.data] ?? 0) + p.valor;
        if (herdados[ticker]?.length) await new Promise((r) => setTimeout(r, PAUSA_MS));
      }

      const datas = Object.keys(porData).sort();
      if (falhou && !achouAlgo) {
        falhas.push(ticker);
      } else if (datas.length) {
        resultado[ticker] = { d: datas, v: datas.map((d) => Number(porData[d].toFixed(8))) };
        comProvento++;
      } else {
        semNada++;
      }
    } catch {
      falhas.push(ticker);
    }

    if ((i + 1) % 40 === 0) {
      process.stdout.write(`  ${i + 1}/${alvo.length}...\n`);
    }
    await new Promise((r) => setTimeout(r, PAUSA_MS));
  }

  fs.writeFileSync(
    SAIDA,
    JSON.stringify({
      geradoEm: new Date().toISOString(),
      fonte: "Fundamentus",
      aviso: "Valor por ação, já dividido pelo lote informado na coluna 'Por quantas ações'.",
      series: resultado,
    }),
  );

  const mb = (fs.statSync(SAIDA).size / 1024).toFixed(0);
  console.log(`\n  ${comProvento} papéis com provento · ${semNada} sem nenhum · ${falhas.length} falharam`);
  if (falhas.length) console.log(`  falhas: ${falhas.slice(0, 20).join(", ")}${falhas.length > 20 ? "…" : ""}`);
  console.log(`  gravado em cache/simulador-proventos.json (${mb} KB)\n`);
}

principal().catch((erro) => {
  console.error("\n  Falhou:", erro.message, "\n");
  process.exit(1);
});
