// Coleta o histórico de proventos no Fundamentus.
//
// Adaptado do gtf-prisma/scripts/proventos.py. A brapi só libera dividendo em
// plano pago; o Fundamentus dá de graça e é a fonte que o Prisma usa.
//
// Sem isto, uma carteira de dividendos aparece com retorno muito menor do que
// teve: o preço cai no dia ex e o provento nunca entra de volta.
//
//   node scripts/simulador-proventos.mjs               -> todos os papéis da base de preços
//   node scripts/simulador-proventos.mjs PETR4 VALE3   -> só esses, mantendo os outros do arquivo
//
// Formato de `series[TICKER]`, tudo alinhado por índice:
//
//   d  data com (ISO), uma entrada por data
//   v  provento por ação somado na data (o simulador só lê `d` e `v`)
//   t  tipo: 'DIVIDENDO' | 'JCP' | 'RENDIMENTO' | outro texto do Fundamentus,
//      em maiúsculas e sem acento. Data com mais de um tipo junta os tipos com
//      '+' em ordem alfabética ('DIVIDENDO+JCP').
//   p  data de pagamento (ISO), ou null quando não foi definida ou quando as
//      linhas da data pagam em dias diferentes. Antes de 2018 o Fundamentus
//      escreve "-" em todas as linhas, então o histórico antigo é todo null
//      (em 28/09/2026: de 2018 em diante, 415 de 4.426 datas sem pagamento)
//   x  (esparso, só existe se houver data com mais de uma linha) índice ->
//      [{ v, t, p }], as linhas originais daquela data. Soma de `x[i][].v` é
//      `v[i]`. Serve para a tela listar JCP e dividendo separados, com o
//      pagamento de cada um, sem mexer no `v` agregado que o simulador usa.
//
// A agregação por data é antiga e fica: o backtest quer quanto entrou por ação
// naquele dia, e o Fundamentus tem MUITA data repetida. Numa amostra de 30
// papéis, 341 datas com mais de uma linha, 230 misturando tipos (a PETR4 declara
// JCP e dividendo na mesma data com) e 66 com pagamento em dias diferentes (a
// PETR4 paga o mesmo JCP em duas parcelas, 20/08 e 21/09 de 2026). Por isso `p`
// vira null nesses casos em vez de escolher uma das datas: qualquer uma delas
// sozinha diria que o valor inteiro cai num dia em que só metade cai.
//
// A soma por data não distingue parcela de duplicata. A QUAL3 tem a restituição
// de 19/10/2015 duas vezes, R$ 1,469 escrito de dois jeitos, e o `v` sai 2,938.
// Está fora da janela do simulador (2020 em diante) e fica como a fonte publica;
// `x` mostra as duas linhas para quem quiser julgar.
//
// O VALOR NÃO É AJUSTADO POR DESDOBRAMENTO NEM BONIFICAÇÃO. Conferido em
// 28/09/2026 contra o que as empresas anunciaram:
//
//   VIVT3, desdobramento 80:1 com grupamento 40:1 (2:1 líquido), último pregão
//   na escala antiga em 14/04/2025 (COTAHIST: R$ 51,00 em 14/04, R$ 25,46 em
//   15/04):
//     24/02/2025  JCP de R$ 180 mi         Fundamentus 0,1109  anunciado líquido 0,094293
//                                                              = bruto 0,110932
//     27/02/2025  restituição de capital   Fundamentus 1,2265  anunciado R$ 1,2265 por ação
//     11/04/2025  JCP de R$ 240 mi         Fundamentus 0,1481  anunciado R$ 0,1480, depois
//                                          ajustado pela recompra (líquido 0,12592 = bruto 0,14814)
//   Ajustado pelo 2:1, esses três sairiam 0,055, 0,613 e 0,074.
//
//   EGIE3, bonificação de 40% com último pregão antigo em 26/11/2025
//   (R$ 44,37 para R$ 31,72): dividendo com data 21/08/2025 anunciado a
//   R$ 0,8814 por ação e o Fundamentus mostra 0,8814. Ajustado seria 0,6296.
//
//   BBAS3, desdobramento 2:1 em 15/04/2024: 0,8344 em 21/02/2024 sobre preço
//   de R$ 59,44, e 0,4580 em 11/06/2024 sobre R$ 27,51. As duas razões ficam
//   na mesma ordem (1,4% e 1,7%), o que só acontece com valor e preço brutos.
//
// Consequência: `v` está na escala de ações da DATA COM, a mesma do preço bruto
// do COTAHIST naquele dia. Provento sobre preço bruto do mesmo dia é yield
// correto. Somar proventos atravessando um evento (DY por ano, média de três
// anos do Bazin, DY de 12 meses com o evento dentro da janela) ou dividir por
// preço de outra escala exige multiplicar o provento pelas razões dos eventos
// de `cache/simulador-eventos.json` cuja data-limite (`dt`, último pregão na
// escala antiga) seja igual ou posterior à data com, a mesma conta que
// `ajustarEventos` faz com o preço.
//
// O `proventosAlinhados` do api/_simulador.js faz essa conta desde 14/11/2026.
// Antes a quantidade saía do preço ajustado e o provento entrava bruto: VIVT3 de
// 2021 a set/2026 creditava R$ 15,90 por ação onde o certo é R$ 9,41 (+69%); a
// BBAS3, +62%. Com a base de eventos completa, a CMIG4 de 2020 a 2026 passaria a
// creditar R$ 160 mil de dividendos onde o certo é R$ 111 mil.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COTACOES = path.join(RAIZ, "cache", "simulador-precos.json");
const SAIDA = path.join(RAIZ, "cache", "simulador-proventos.json");

/** Quantos papéis buscar quando não vem lista. Ordenados por liquidez. */
const LIMITE_PADRAO = 925;
const PAUSA_MS = 350;

/**
 * Acima disto a rodada é descartada inteira. Fundamentus fora do ar ou
 * bloqueando responde erro em série, e gravar o resultado apagaria da base
 * todo papel que falhou: o simulador passaria a mostrar carteira de dividendos
 * sem dividendo, sem erro nenhum na tela.
 */
const FALHAS_TOLERADAS = 0.2;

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

function lerAnterior() {
  try {
    return JSON.parse(fs.readFileSync(SAIDA, "utf8")).series || {};
  } catch {
    return {};
  }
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

/**
 * O Fundamentus escreve o mesmo tipo de vários jeitos, às vezes no mesmo
 * papel: a VIVT3 tem "JRS CAP PROPRIO", "JRS CAP PRÓPRIO", "JUROS" e "Juros".
 * Todos são juros sobre capital próprio, que tem imposto retido na fonte e por
 * isso precisa ser separável de dividendo. "MENSAL" é frequência, não tipo.
 * "REST CAP DIN" e "Restituição de Capital" são a mesma restituição de capital
 * em dinheiro, que não é lucro distribuído. O que não é sinônimo conhecido fica
 * como veio, só em caixa alta e sem acento. "SUBSCRICAO" aparece em duas linhas
 * antigas (CEBR3 em 2014, AMER3 em 2016) com o preço da subscrição no lugar de
 * provento: quem calcula yield tem de deixar esse tipo de fora.
 *
 * Algumas linhas vêm em UTF-8 dentro da página ISO-8859-1 (a QUAL3 tem
 * "RestituiÃ§Ã£o"), e sem desfazer isso o tipo vira "RESTITUIA§A£O".
 */
function normalizarTipo(texto) {
  let bruto = String(texto || "");
  if (/Ã[\u0080-¿]/.test(bruto)) bruto = Buffer.from(bruto, "latin1").toString("utf8");
  const t = bruto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "PROVENTO";
  if (/^(JRS CAP PROPRIO|JUROS|JCP)( MENSAL)?$/.test(t)) return "JCP";
  if (/^DIVIDENDOS?( MENSAL)?$/.test(t)) return "DIVIDENDO";
  if (/^RENDIMENTOS?$/.test(t)) return "RENDIMENTO";
  if (/^REST(ITUICAO)?( DE)? CAP(ITAL)?( (EM )?DIN(HEIRO)?)?$/.test(t)) return "REST CAP DIN";
  return t;
}

/**
 * Devolve a lista de linhas, ou null se a página não tem cara de página de
 * proventos. Papel sem provento traz o aviso "Nenhum provento encontrado"; sem
 * tabela E sem esse aviso é página de erro com HTTP 200, e tratar isso como
 * "não tem provento" apagaria o histórico do papel.
 */
function extrair(html) {
  const partes = html.split(/<tbody>/i);
  if (partes.length < 2) return /Nenhum provento encontrado/i.test(html) ? [] : null;

  const linhas = partes[1].match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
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
      tipo: normalizarTipo(celulas[2]),
      // Pagamento ainda não definido vem como "-" ou vazio.
      pagamento: paraData(celulas[3]),
    });
  }
  return proventos;
}

/** Monta `{ d, v, t, p, x? }` a partir das linhas, agregando por data com. */
function montarSerie(linhas) {
  const porData = {};
  for (const l of linhas) (porData[l.data] ||= []).push(l);

  const d = Object.keys(porData).sort();
  const serie = { d, v: [], t: [], p: [] };
  const x = {};

  d.forEach((data, i) => {
    const doDia = porData[data];
    // Mesma soma, na mesma ordem, que a versão que só gravava `v`: o simulador
    // não pode ver número diferente por causa dos campos novos.
    let soma = 0;
    for (const l of doDia) soma += l.valor;
    serie.v.push(Number(soma.toFixed(8)));

    serie.t.push([...new Set(doDia.map((l) => l.tipo))].sort().join("+"));
    const pagamentos = new Set(doDia.map((l) => l.pagamento));
    serie.p.push(pagamentos.size === 1 ? [...pagamentos][0] : null);

    if (doDia.length > 1) x[i] = doDia.map((l) => ({ v: l.valor, t: l.tipo, p: l.pagamento }));
  });

  if (Object.keys(x).length) serie.x = x;
  return serie;
}

/**
 * Série da rodada anterior, mantida quando a de agora falhou. Se ela for de
 * antes dos campos `t` e `p`, eles entram como null: tipo desconhecido é null,
 * não "PROVENTO", para ninguém somar como dividendo o que pode ser JCP.
 */
function completarAnterior(serie) {
  const n = serie.d.length;
  return {
    ...serie,
    t: Array.isArray(serie.t) && serie.t.length === n ? serie.t : new Array(n).fill(null),
    p: Array.isArray(serie.p) && serie.p.length === n ? serie.p : new Array(n).fill(null),
  };
}

async function principal() {
  const alvo = tickersAlvo();
  const anterior = lerAnterior();
  console.log(`\n  Proventos · Fundamentus · ${alvo.length} papéis\n`);

  // Lista explícita atualiza só aqueles papéis. Antes ela regravava o arquivo
  // com os dois ou três pedidos e apagava o resto da base do simulador.
  const resultado = pedidos.length ? { ...anterior } : {};
  let comProvento = 0;
  let semNada = 0;
  const falhas = [];
  const mantidos = [];
  const tipos = {};

  // Ticker que herdou histórico precisa também dos proventos do antecessor: a
  // série da AXIA3 começa em 2020 como Eletrobras. Conferido em 28/09/2026 nos
  // 14 pares de SUCESSOES: o Fundamentus MOVE o histórico para o ticker novo
  // (ELET3 volta vazio, AXIA3 traz tudo) e nenhuma linha aparece nos dois, então
  // somar as duas páginas não conta provento em dobro.
  const herdados = JSON.parse(fs.readFileSync(COTACOES, "utf8")).herdados || {};

  for (let i = 0; i < alvo.length; i++) {
    const ticker = alvo[i];
    try {
      const linhas = [];
      let falhou = false;

      for (const nome of [ticker, ...(herdados[ticker] || [])]) {
        const html = await baixar(nome);
        const extraidas = html == null ? null : extrair(html);
        if (extraidas == null) {
          if (nome === ticker) falhou = true;
          continue;
        }
        linhas.push(...extraidas);
        if (herdados[ticker]?.length) await new Promise((r) => setTimeout(r, PAUSA_MS));
      }

      if (falhou) throw new Error("página sem tabela");

      if (linhas.length) {
        resultado[ticker] = montarSerie(linhas);
        for (const l of linhas) tipos[l.tipo] = (tipos[l.tipo] ?? 0) + 1;
        comProvento++;
      } else if (anterior[ticker]?.d?.length) {
        // Papel que tinha provento e agora volta vazio não perdeu o passado:
        // é a fonte que mudou. Fica o que havia, com aviso.
        resultado[ticker] = completarAnterior(anterior[ticker]);
        mantidos.push(`${ticker} (voltou vazio)`);
      } else {
        delete resultado[ticker];
        semNada++;
      }
    } catch {
      falhas.push(ticker);
      if (anterior[ticker]?.d?.length) {
        resultado[ticker] = completarAnterior(anterior[ticker]);
        mantidos.push(ticker);
      }
    }

    if ((i + 1) % 40 === 0) {
      process.stdout.write(`  ${i + 1}/${alvo.length}...\n`);
    }
    await new Promise((r) => setTimeout(r, PAUSA_MS));
  }

  if (falhas.length > alvo.length * FALHAS_TOLERADAS) {
    console.error(`\n  ${falhas.length} de ${alvo.length} papéis falharam. Nada gravado: a base anterior fica como está.\n`);
    process.exit(1);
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

  const kb = (fs.statSync(SAIDA).size / 1024).toFixed(0);
  console.log(`\n  ${comProvento} papéis com provento · ${semNada} sem nenhum · ${falhas.length} falharam`);
  if (falhas.length) console.log(`  falhas: ${falhas.slice(0, 20).join(", ")}${falhas.length > 20 ? "…" : ""}`);
  if (mantidos.length) console.log(`  mantidos da rodada anterior: ${mantidos.join(", ")}`);
  console.log(`  tipos: ${Object.entries(tipos).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(" · ")}`);
  console.log(`  ${Object.keys(resultado).length} papéis no arquivo · gravado em cache/simulador-proventos.json (${kb} KB)\n`);
}

principal().catch((erro) => {
  console.error("\n  Falhou:", erro.message, "\n");
  process.exit(1);
});
