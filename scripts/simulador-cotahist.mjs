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

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(RAIZ, "cache");
const SAIDA = path.join(CACHE, "simulador-precos.json");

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

/**
 * Ticker que herda o histórico de outro.
 *
 * Empresa que troca de nome ganha ticker novo e a série recomeça do zero: a
 * AXIA3 tinha 184 pregões porque a Eletrobras virou Axia em novembro de 2025.
 * Sem emendar, qualquer estudo de prazo longo perde a empresa inteira.
 *
 * A tabela é escrita à mão de propósito. Detectar automaticamente (ticker some
 * num dia, outro estreia no seguinte) foi testado e devolveu mais de cem pares,
 * quase todos FII coincidindo por acaso: BCFF11 casou com quatro sucessores
 * diferentes. Não existe chave para isso no COTAHIST — o ISIN muda junto
 * (BRELETACNOR6 vira BRAXIAACNOR0) e a B3 apaga o ticker velho do cadastro.
 *
 * Critério para entrar aqui: negociação emendada no pregão seguinte, preço
 * contínuo na junção e sucessão de uma empresa só. Em incorporação, o histórico
 * é o da incorporadora, não o da soma: MBRF3 herda a Marfrig, que incorporou a
 * BRF, e não a BRF.
 *
 * Para conferir uma candidata nova, a razão na emenda tem que ficar perto de 1:
 *   VIIA3 -> BHIA3  1,000    ELET3 -> AXIA3  1,014    EMBR3 -> EMBJ3  1,003
 *   ALSO3 -> ALOS3  0,992    TRPL4 -> ISAE4  0,995    CCRO3 -> MOTV3  1,039
 *   ODPV3 -> SAUD3  1,061
 *
 * Coincidência de data não basta: a NEOE3 também parou de negociar em
 * 04/05/2026, no mesmo dia da ODPV3, e casaria com a SAUD3 pela adjacência. A
 * razão de 0,471 denuncia que não é a mesma ação.
 */
const SUCESSOES = {
  AXIA3: 'ELET3',   // Eletrobras -> Axia Energia, nov/2025
  AXIA6: 'ELET6',
  EMBJ3: 'EMBR3',   // Embraer, nov/2025
  NATU3: 'NTCO3',   // Natura &Co -> Natura, jul/2025
  MOTV3: 'CCRO3',   // CCR -> Motiva, mai/2025
  ISAE4: 'TRPL4',   // ISA CTEEP -> ISA Energia, nov/2024
  ISAE3: 'TRPL3',
  MBRF3: 'MRFG3',   // Marfrig incorporou a BRF, set/2025
  AZZA3: 'ARZZ3',   // Arezzo incorporou o Grupo Soma, ago/2024
  BRAV3: 'RRRP3',   // 3R Petroleum incorporou a Enauta, set/2024
  AUAU3: 'PETZ3',   // Petz e Cobasi, jan/2026
  BHIA3: 'VIIA3',   // Via -> Casas Bahia, set/2023
  ALOS3: 'ALSO3',   // Aliansce Sonae -> Allos, out/2023
  SAUD3: 'ODPV3',   // Odontoprev -> Bradesco Saúde, mai/2026
  INBR34: 'INBR32', // BDR do Inter trocou de código, 19/10/2026
  RIAA3: 'GUAR3',   // Guararapes -> Riachuelo, 05/02/2026 (GUAR3 negociou até 04/02)
};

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

const anoAtual = new Date().getFullYear();
const anoInicio = anos[0] ?? anoAtual - 6;
const anoFim = anos[anos.length - 1] ?? anoAtual;

/** Ação (PETR4), unit e ETF (BOVA11), BDR (AAPL34). Exclui opção e termo. */
const TICKER_VALIDO = /^[A-Z0-9]{4}(3|4|5|6|11|31|32|33|34|35|39)$/;

async function baixarAno(ano) {
  const destino = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  const ehAnoCorrente = ano === anoAtual;

  if (fs.existsSync(destino)) {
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

  const janela = new Set(datas.slice(-JANELA_RECENTE));
  const compactada = {};
  const liquidez = {};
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

    if (!ehBenchmark && ordenadas.length < MIN_PREGOES) {
      descartadosPorHistorico++;
      continue;
    }

    const recentes = ordenadas.filter((d) => janela.has(d)).length;
    if (!ehBenchmark && recentes < janela.size * PRESENCA_MINIMA) {
      descartadosPorPresenca++;
      continue;
    }

    if (!ehBenchmark && mediana(volumes[ticker]) < VOLUME_MINIMO) {
      descartadosPorVolume++;
      continue;
    }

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
    liquidez[ticker] = liquidezDoPapel(volumesPorData[ticker], datas, ordenadas[0]);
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
    }),
  );

  const mb = (fs.statSync(SAIDA).size / 1024 / 1024).toFixed(1);
  console.log("");
  console.log(`  ${Object.keys(compactada).length} papéis · ${datas.length} pregões · ${mb} MB`);
  console.log(`  descartados: ${descartadosPorPresenca} por presença, ${descartadosPorVolume} por volume, ${descartadosPorHistorico} por histórico curto`);
  const semGiro = Object.values(liquidez).filter((l) => !l.media2m).length;
  console.log(`  liquidez de ${Object.keys(liquidez).length} papéis (${semGiro} sem negócio nos últimos ${PREGOES_MEDIA} pregões)`);
  console.log(`  gravado em cache/simulador-precos.json`);
  console.log("");
}

principal().catch((erro) => {
  console.error("\n  Falhou:", erro.message, "\n");
  process.exit(1);
});
