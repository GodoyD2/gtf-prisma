// Importa a série histórica oficial da B3 (COTAHIST) para o simulador.
//
// Irmão do scripts/cotahist.mjs, com duas diferenças: aqui o universo é amplo
// (qualquer papel líquido, não só os que já estão em carteira da GTF) e o
// formato é denso, com calendário global mais índice. Aquele guarda a data em
// cada ponto, o que é ótimo para 127 papéis e insustentável para novecentos.
//
// Por que arquivo e não banco: preço passado é imutável. Guardar em arquivo tira
// uma dependência de rede do caminho da simulação, e o backtest fica instantâneo.
//
//   node scripts/simulador-cotahist.mjs                 -> últimos 7 anos
//   node scripts/simulador-cotahist.mjs 2020 2026       -> intervalo
//   node scripts/simulador-cotahist.mjs --min-pregoes=300
//
// Depois de rodar, rode também scripts/simulador-eventos.mjs: a lista de
// desdobramentos é consultada por papel e precisa acompanhar a base.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { SUCESSOES } from "./_sucessoes.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(RAIZ, "cache");
const SAIDA = process.env.SIMULADOR_SAIDA ? path.resolve(process.env.SIMULADOR_SAIDA) : path.join(CACHE, "simulador-precos.json");

/** ETFs que servem de proxy para os índices. Entram sempre, mesmo se ilíquidos. */
const BENCHMARKS = [
  "BOVA11", // Ibovespa
  "DIVO11", // IDIV — dividendos
  "SMAL11", // Small caps
  "IVVB11", // S&P 500 em reais
  "PIBB11", // IBrX-50
  "NASD11", // Nasdaq
  "GOLD11", // Ouro
  "XFIX11", // IFIX
];

// Ticker que herda o histórico de outro: a tabela e o critério estão em scripts/_sucessoes.mjs.

const argumentos = process.argv.slice(2);
const anos = argumentos.filter((a) => /^\d{4}$/.test(a)).map(Number).sort();

/**
 * Liquidez medida na janela recente, não no total de pregões.
 *
 * Contar o total pune quem trocou de ticker: o BHIA3 existe desde dezembro de
 * 2023, negocia todo dia e tinha 750 pregões contra o mínimo de 900 que valia
 * aqui antes. Ficava fora da base, e a tela dizia "não identifiquei BHIA3"
 * sobre uma das ações mais negociadas do varejo.
 *
 * O que interessa para simular carteira é conseguir montá-la e desmontá-la
 * hoje, e isso é presença recente. Este teste também cobre o papel que parou de
 * negociar, que antes precisava de uma checagem separada.
 */
const JANELA_RECENTE = 250;
const PRESENCA_MINIMA = 0.7;

/** Mínimo absoluto: série curta demais só serviria para truncar a simulação. */
const MIN_PREGOES = Number(
  (argumentos.find((a) => a.startsWith("--min-pregoes=")) ?? "").split("=")[1] || 120,
);

/**
 * Piso de volume financeiro mediano no último ano.
 *
 * Presença não é liquidez: BDR não patrocinada tem cotação todo pregão e gira
 * R$ 23 mil por dia, FII pequeno gira R$ 2 mil. Sem este corte a base entrega
 * 1.176 papéis, e simular alocação em papel que não dá para comprar é pior do
 * que não ter o papel. Medido em R$ e por mediana, que não se deixa levar por
 * um leilão isolado.
 */
/**
 * Papéis que entram na base mesmo sem passar no corte de volume.
 *
 * O filtro existe para não oferecer alocação em papel que a mesa não consegue
 * comprar, e está certo: o VERZ34 gira R$ 67 mil por dia na mediana, dois
 * terços abaixo do piso. Mas "não cabe 10% da carteira" é diferente de "não
 * existe": barrado, o papel some do simulador e nem dá para medir quanto ele
 * diversifica antes de decidir o peso, que foi exatamente o que travou o estudo
 * da carteira de BDR.
 *
 * A lista é escrita à mão de propósito, como a de sucessões. Entrar aqui é uma
 * decisão de quem opera, não um afrouxamento do critério para todo mundo: o
 * corte geral continua em R$ 100 mil e segue descartando as centenas de papéis
 * que ele foi criado para descartar. Quem entra aqui carrega o aviso de
 * liquidez junto.
 */
const EXCECOES_DE_LIQUIDEZ = new Set([
  'VERZ34',   // Verizon · mediana de R$ 67 mil/dia em agosto de 2026
]);

const VOLUME_MINIMO = Number(
  (argumentos.find((a) => a.startsWith("--min-volume=")) ?? "").split("=")[1] || 100_000,
);

/*
 * Estreia e liquidez de agora (23/11/2026, pedido do dono: "pq não temos space x?").
 *
 * As três barreiras acima foram pensadas para o simulador e deixavam de fora papel recém-listado, por
 * mais que negociasse: o SPCX34 (SpaceX) estreou em 12/06/2026 e girava R$ 72 milhões por dia na
 * mediana, mas tinha 113 pregões contra os 120 do mínimo e presença de 113 nos 250 últimos; o ANTH34
 * (Anthropic), 2 pregões e R$ 460 milhões; a PASS3 (Compass) e a AZUL3 caíam pela presença contada sobre
 * 250 pregões, mais do que elas têm de vida. E BDR que ficou líquido agora (Okta, Akamai, Zscaler, S&P
 * Global, R$ 1 a 2 milhões por dia nos dois últimos meses) caía pela mediana do ano.
 * Agora a presença conta desde a estreia, o mínimo de pregões só vale para quem estreou antes da janela,
 * e a média dos dois últimos meses (`media2m`, de `liquidezDoPapel`) de R$ 200 mil por dia também passa
 * no corte de volume. Quem só entra por essas regras vai em `soPlataforma`: tem página e preço na
 * plataforma, e o catálogo do simulador continua sem ele (série curta trunca a simulação).
 */
const VOLUME_RECENTE = 2 * VOLUME_MINIMO;

const anoAtual = new Date().getFullYear();
const anoInicio = anos[0] ?? anoAtual - 6;
const anoFim = anos[anos.length - 1] ?? anoAtual;

/** Ação (PETR4), unit e ETF (BOVA11), BDR (AAPL34). Exclui opção e termo. */
const TICKER_VALIDO = /^[A-Z0-9]{4}(3|4|5|6|11|31|32|33|34|35|39)$/;

async function baixarAno(ano) {
  const destino = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  const ehAnoCorrente = ano === anoAtual;

  if (fs.existsSync(destino)) {
    // Ensaio: usa o zip que está no disco, sem conferir a idade (SIMULADOR_SEM_BAIXAR=1).
    if (process.env.SIMULADOR_SEM_BAIXAR === "1") return destino;
    const idade = Date.now() - fs.statSync(destino).mtimeMs;
    // A automação pode consultar o ano corrente antes e depois do pregão no
    // mesmo dia. Um cache de 12h manteria no horário noturno o arquivo baixado
    // à tarde, sem o último fechamento oficial da B3.
    if (!ehAnoCorrente || idade < 3 * 60 * 60 * 1000) return destino;
  }

  const url = `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${ano}.ZIP`;
  process.stdout.write(`  baixando ${ano}... `);

  const resposta = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh) prisma/0.1", Accept: "*/*" },
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  if (!resposta.ok) {
    console.log(`HTTP ${resposta.status} (pulando)`);
    return null;
  }

  const temporario = `${destino}.parcial`;
  await pipeline(Readable.fromWeb(resposta.body), fs.createWriteStream(temporario));
  fs.renameSync(temporario, destino);
  console.log(`${(fs.statSync(destino).size / 1024 / 1024).toFixed(0)} MB`);
  return destino;
}

/**
 * O ZIP tem uma entrada só. Em vez de trazer uma biblioteca, lemos o cabeçalho
 * local e jogamos o resto no inflateRaw, em streaming — o arquivo descompactado
 * passa de 700 MB e não caberia em memória.
 */
function abrirZip(arquivo) {
  const fd = fs.openSync(arquivo, "r");
  const cabecalho = Buffer.alloc(30);
  fs.readSync(fd, cabecalho, 0, 30, 0);
  if (cabecalho.readUInt32LE(0) !== 0x04034b50) {
    fs.closeSync(fd);
    throw new Error("Não parece um ZIP válido.");
  }
  const metodo = cabecalho.readUInt16LE(8);
  const inicio = 30 + cabecalho.readUInt16LE(26) + cabecalho.readUInt16LE(28);
  fs.closeSync(fd);

  const bruto = fs.createReadStream(arquivo, { start: inicio });
  return metodo === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
}

async function processarAno(ano, series, volumes, volumesPorData) {
  const arquivo = await baixarAno(ano);
  if (!arquivo) return 0;

  process.stdout.write(`  lendo ${ano}... `);
  const linhas = readline.createInterface({ input: abrirZip(arquivo), crlfDelay: Infinity });

  let aproveitadas = 0;
  for await (const linha of linhas) {
    // Layout de largura fixa, posições 1-indexadas no manual da B3.
    // TIPREG 1-2 = "01" (cotação).
    if (linha.charCodeAt(0) !== 48 || linha.charCodeAt(1) !== 49) continue;
    // TPMERC 25-27 = "010" (mercado à vista). Descarta opção, termo e fracionário.
    if (linha.charCodeAt(24) !== 48 || linha.charCodeAt(25) !== 49 || linha.charCodeAt(26) !== 48)
      continue;

    const ticker = linha.slice(12, 24).trim();
    if (!TICKER_VALIDO.test(ticker)) continue;

    const bruta = linha.slice(2, 10);
    const data = `${bruta.slice(0, 4)}-${bruta.slice(4, 6)}-${bruta.slice(6, 8)}`;
    // PREULT 109-121, duas casas decimais implícitas.
    const fechamento = Number(linha.slice(108, 121)) / 100;
    if (!Number.isFinite(fechamento) || fechamento <= 0) continue;

    (series[ticker] ||= {})[data] = fechamento;

    // VOLTOT 171-188, duas casas implícitas. Só do último ano: é o que o corte
    // de liquidez olha, e guardar de todos multiplicaria a memória por sete.
    const volume = Number(linha.slice(170, 188)) / 100;
    if (volumes) (volumes[ticker] ||= []).push(volume);
    // O mapa `liquidez` precisa de janela móvel de pregões, não do ano civil:
    // em janeiro o ano corrente teria dez pregões. Por isso o penúltimo ano
    // também entra aqui, com a data, e a janela é cortada no calendário global.
    if (volumesPorData) {
      const doPapel = (volumesPorData[ticker] ||= {});
      doPapel[data] = (doPapel[data] ?? 0) + volume;
    }

    aproveitadas++;
  }

  console.log(`${aproveitadas.toLocaleString("pt-BR")} negócios`);
  return aproveitadas;
}

/** 42 pregões são os "dois meses" da média; 252, o ano da mediana. */
const PREGOES_MEDIA = 42;
const PREGOES_MEDIANA = 252;

/**
 * Liquidez de um papel mantido na base, em R$ por dia.
 *
 * `media2m` é a média dos últimos 42 pregões do calendário global e
 * `mediana12m` a mediana dos últimos 252. As duas contam como ZERO o pregão em
 * que o papel não negociou: "quanto gira por dia" inclui o dia em que não
 * girou nada, e a média só dos dias com negócio faria um papel que negocia um
 * dia sim, um dia não, parecer duas vezes mais líquido do que é. Papel que
 * parou de negociar sai com média zero, e é isso mesmo que ele vale hoje.
 *
 * A janela começa na estreia do papel (com o histórico herdado já emendado):
 * contar como zero os dias anteriores ao IPO derrubaria a mediana de quem
 * estreou há seis meses para perto de zero, o que não é iliquidez, é idade.
 *
 * Não é o mesmo número do corte de `VOLUME_MINIMO`: aquele é a mediana dos
 * dias com negócio do ano civil corrente, e continua como estava para não
 * mudar quem entra na base. Esta é a medida para mostrar e comparar.
 */
function liquidezDoPapel(porData, datas, estreia) {
  const janela = (n) => datas.slice(-n).filter((d) => d >= estreia).map((d) => porData?.[d] ?? 0);

  const recentes = janela(PREGOES_MEDIA);
  const ano = janela(PREGOES_MEDIANA).sort((a, b) => a - b);
  const meio = Math.floor(ano.length / 2);
  const mediana = !ano.length ? null
    : ano.length % 2 ? ano[meio]
    : (ano[meio - 1] + ano[meio]) / 2;

  return {
    media2m: recentes.length ? Math.round(recentes.reduce((s, v) => s + v, 0) / recentes.length) : null,
    mediana12m: mediana == null ? null : Math.round(mediana),
  };
}

async function principal() {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });

  console.log("");
  console.log("  COTAHIST · série histórica da B3");
  console.log(`  anos ${anoInicio} a ${anoFim} · presença de ${(PRESENCA_MINIMA * 100).toFixed(0)}% nos últimos ${JANELA_RECENTE} pregões e giro de R$ ${(VOLUME_MINIMO / 1000).toFixed(0)} mil/dia`);
  console.log("");

  const series = {};
  const volumes = {};
  const volumesPorData = {};
  for (let ano = anoInicio; ano <= anoFim; ano++) {
    await processarAno(
      ano,
      series,
      ano === anoFim ? volumes : null,
      ano >= anoFim - 1 ? volumesPorData : null,
    );
  }

  // Emenda antes de filtrar: o ticker antigo parou de negociar e seria
  // descartado por presença, levando o histórico junto.
  const herdados = {};
  for (const [novo, primeiro] of Object.entries(SUCESSOES)) {
    if (!series[novo]) continue;

    // Cadeia: se o antecessor também tiver antecessor, tudo entra.
    const cadeia = [];
    let atual = primeiro;
    while (atual && series[atual] && !cadeia.includes(atual)) {
      cadeia.push(atual);
      atual = SUCESSOES[atual];
    }
    if (!cadeia.length) continue;

    const estreia = Object.keys(series[novo]).sort()[0];
    for (const velho of cadeia) {
      for (const [data, preco] of Object.entries(series[velho])) {
        // O ticker novo manda no dia em que os dois aparecem.
        if (data < estreia) series[novo][data] = preco;
      }
      // Volume segue a mesma regra do preço: a SAUD3 estreou em maio de 2026 e
      // sem o giro da ODPV3 a mediana de doze meses dela sairia de quatro meses.
      for (const [data, volume] of Object.entries(volumesPorData[velho] ?? {})) {
        if (data < estreia) (volumesPorData[novo] ||= {})[data] = volume;
      }
      delete series[velho];
    }
    herdados[novo] = cadeia;
    console.log(`  ${novo} herdou ${cadeia.join(', ')}`);
  }

  // Índice global de datas: guardar "2026-08-04" uma vez e referenciar por
  // número deixa o arquivo ~3x menor do que repetir a string em cada ponto.
  const todasAsDatas = new Set();
  for (const pontos of Object.values(series)) {
    for (const data of Object.keys(pontos)) todasAsDatas.add(data);
  }
  const datas = [...todasAsDatas].sort();
  const indiceDaData = new Map(datas.map((d, i) => [d, i]));

  const datasDaJanela = datas.slice(-JANELA_RECENTE);
  const janela = new Set(datasDaJanela);
  const compactada = {};
  const liquidez = {};
  const soPlataforma = [];
  let descartadosPorPresenca = 0;
  let descartadosPorHistorico = 0;
  let descartadosPorVolume = 0;

  const mediana = (lista) => {
    if (!lista?.length) return 0;
    const ordenada = [...lista].sort((a, b) => a - b);
    return ordenada[Math.floor(ordenada.length / 2)];
  };

  for (const [ticker, pontos] of Object.entries(series)) {
    const ordenadas = Object.keys(pontos).sort();
    const ehBenchmark = BENCHMARKS.includes(ticker) || EXCECOES_DE_LIQUIDEZ.has(ticker);

    // Estreou dentro da janela: o mínimo de pregões não vale, e a presença conta desde a estreia.
    const estreia = ordenadas[0];
    const estreouNaJanela = estreia > datasDaJanela[0];
    if (!ehBenchmark && !estreouNaJanela && ordenadas.length < MIN_PREGOES) {
      descartadosPorHistorico++;
      continue;
    }

    const recentes = ordenadas.filter((d) => janela.has(d)).length;
    const pregoesDesdeAEstreia = estreouNaJanela ? datasDaJanela.filter((d) => d >= estreia).length : janela.size;
    if (!ehBenchmark && recentes < pregoesDesdeAEstreia * PRESENCA_MINIMA) {
      descartadosPorPresenca++;
      continue;
    }

    const liq = liquidezDoPapel(volumesPorData[ticker], datas, estreia);
    const passaPelaMediana = mediana(volumes[ticker]) >= VOLUME_MINIMO;
    if (!ehBenchmark && !passaPelaMediana && !((liq.media2m ?? 0) >= VOLUME_RECENTE)) {
      descartadosPorVolume++;
      continue;
    }
    // As barreiras de antes, para o simulador: quem não passaria nelas fica só na plataforma.
    const passavaAntes = ehBenchmark || (ordenadas.length >= MIN_PREGOES && recentes >= janela.size * PRESENCA_MINIMA && passaPelaMediana);
    if (!passavaAntes) soPlataforma.push(ticker);

    /*
     * Formato dense: índice do primeiro pregão do papel e a partir dali um
     * preço por data do calendário global, com null no dia em que não negociou.
     * Papel líquido negocia quase todo dia, então guardar só os preços sai bem
     * menor do que guardar o par (índice, preço) de cada ponto.
     */
    const inicio = indiceDaData.get(ordenadas[0]);
    const fim = indiceDaData.get(ordenadas[ordenadas.length - 1]);
    const precos = new Array(fim - inicio + 1).fill(null);
    for (const data of ordenadas) {
      precos[indiceDaData.get(data) - inicio] = Number(pontos[data].toFixed(2));
    }

    compactada[ticker] = { i: inicio, c: precos };
    liquidez[ticker] = liq;
  }

  fs.writeFileSync(
    SAIDA,
    JSON.stringify({
      geradoEm: new Date().toISOString(),
      fonte: "B3 COTAHIST",
      aviso: "Preço BRUTO: não ajustado por provento nem por evento societário.",
      anos: [anoInicio, anoFim],
      // Quem emendou histórico de ticker antigo, para a tela poder dizer.
      herdados,
      datas,
      series: compactada,
      // R$/dia de volume financeiro (VOLTOT), para a tela e o filtro de busca.
      // A regra de cada número está em `liquidezDoPapel`.
      liquidez,
      // Entraram só pela estreia ou pela liquidez de agora: plataforma sim, catálogo do simulador não.
      soPlataforma: soPlataforma.sort(),
    }),
  );

  const mb = (fs.statSync(SAIDA).size / 1024 / 1024).toFixed(1);
  console.log("");
  console.log(`  ${Object.keys(compactada).length} papéis · ${datas.length} pregões · ${mb} MB`);
  console.log(`  descartados: ${descartadosPorPresenca} por presença, ${descartadosPorVolume} por volume, ${descartadosPorHistorico} por histórico curto`);
  console.log(`  ${soPlataforma.length} só na plataforma (estreia recente ou liquidez de agora): ${soPlataforma.slice(0, 30).join(", ")}${soPlataforma.length > 30 ? "..." : ""}`);
  const semGiro = Object.values(liquidez).filter((l) => !l.media2m).length;
  console.log(`  liquidez de ${Object.keys(liquidez).length} papéis (${semGiro} sem negócio nos últimos ${PREGOES_MEDIA} pregões)`);
  console.log(`  gravado em cache/simulador-precos.json`);
  console.log("");
}

principal().catch((erro) => {
  console.error("\n  Falhou:", erro.message, "\n");
  process.exit(1);
});
