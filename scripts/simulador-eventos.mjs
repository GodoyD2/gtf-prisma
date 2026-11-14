// Eventos societários oficiais da B3, para o simulador.
//
// O COTAHIST publica preço bruto: desdobramento e grupamento aparecem como salto
// e viram lucro ou prejuízo fantasma no backtest. Até aqui isso era resolvido
// adivinhando — procurando razão redonda no salto. A adivinhação erra nos dois
// sentidos: inventou 18 eventos no PDGR3 e deixou passar o 10:1 da CPLE3.
//
// A B3 publica a lista de verdade, de graça, no mesmo proxy que serve a página
// de empresas listadas. Cada evento vem com data-limite, rótulo e fator exato.
//
// A lista da B3 não é completa: para a maioria das empresas ela só traz os eventos de 2025 em
// diante e alguns antigos soltos. O que falta (e o que ela traz errado) está conferido um a um em
// scripts/_eventos-conferidos.mjs, que entra na base no fim de toda rodada, marcado com
// `fonte: 'conferido'`.
//
// Uso: node scripts/simulador-eventos.mjs
//      node scripts/simulador-eventos.mjs --so-conferidos   (refunde a tabela, sem consultar a B3)
// Saída: cache/simulador-eventos.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarConferidos, manterDaRodadaAnterior } from './_eventos-conferidos.mjs';

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(RAIZ, 'cache');
const ENTRADA = path.join(CACHE, 'simulador-precos.json');
const SAIDA = path.join(CACHE, 'simulador-eventos.json');

const PROXY = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36';

/**
 * A B3 corta a conexão depois de algumas centenas de consultas seguidas: passa
 * a devolver erro de rede, não HTTP 429. Oito em paralelo derrubou o IP na
 * segunda rodada e o BBDC4 ficou sem a bonificação de 10%, o que sozinho movia
 * o retorno do papel em oito pontos percentuais.
 */
const SIMULTANEOS = 4;
const PAUSA_ENTRE_CONSULTAS = 120;

/**
 * O que cada rótulo faz com o preço.
 *
 * Conferido contra o salto real da base, evento a evento: MGLU3 grupamento 0,1
 * (esperado 10x, observado 9,96), CPLE3 desdobramento 900 (0,10 contra 0,1034),
 * PRIO3 400 (0,20 contra 0,1979), CSMG3 200 (0,3333 contra 0,3316).
 *
 * Os dois fatores têm unidades diferentes e isso não está escrito em lugar
 * nenhum da B3: no grupamento o fator já é o multiplicador de quantidade
 * (0,05 = 20 ações viram 1), no desdobramento e na bonificação é o percentual
 * de ações NOVAS (900 = 9 novas por 1 antiga, ou seja 10:1).
 */
const RAZAO_DE = {
  GRUPAMENTO: (f) => 1 / f,
  DESDOBRAMENTO: (f) => 1 / (1 + f / 100),
  BONIFICACAO: (f) => 1 / (1 + f / 100),
};

/**
 * Rótulos que devolvem valor ao acionista em vez de mudar a escala do preço.
 *
 * Não entram no ajuste: o "RESG TOTAL RV" da CPLE3 tem fator 100 e o preço no
 * dia seguinte andou 0,9876, então tratar como desdobramento dividiria a série
 * por cem.
 *
 * Mas também não podem ser esquecidos. A restituição de capital da Bradespar em
 * 16/12/2021 distribuiu ações da Vale e derrubou a BRAP4 de R$ 55,78 para
 * R$ 23,14 num dia. O acionista recebeu esse valor; o backtest não credita nada
 * e vê prejuízo de 58%. Por isso ficam guardados à parte, para a simulação
 * conseguir dizer o que aconteceu em vez de chamar de salto inexplicado.
 */
const DISTRIBUICOES = new Set(['RESG TOTAL RV', 'REST CAP ACOES', 'CISAO', 'INCORPORACAO', 'CIS RED CAP']);

const paraIso = (br) => {
  const [d, m, a] = String(br).split('/');
  return a && m && d ? `${a}-${m}-${d}` : null;
};

const semAcento = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

/**
 * Descanso coletivo quando a B3 fecha a porta.
 *
 * O bloqueio é por IP, então não adianta cada worker insistir por conta
 * própria: isso só renova o castigo. Ao emendar algumas falhas seguidas, todo
 * mundo para junto e volta depois.
 */
const FALHAS_ATE_DESCANSAR = 8;
const DESCANSO = 90_000;

let seguidas = 0;
let descansando = null;

async function respeitarBloqueio() {
  while (descansando) await descansando;
}

function contarFalha() {
  seguidas++;
  if (seguidas < FALHAS_ATE_DESCANSAR || descansando) return;

  console.log(`  a B3 parou de responder, descansando ${DESCANSO / 1000}s...`);
  descansando = new Promise((resolver) => {
    setTimeout(() => {
      seguidas = 0;
      descansando = null;
      resolver();
    }, DESCANSO);
  });
}

async function buscarEmpresa(empresa) {
  const param = Buffer.from(JSON.stringify({ issuingCompany: empresa, language: 'pt-br' })).toString('base64');

  for (let tentativa = 0; tentativa < 3; tentativa++) {
    await respeitarBloqueio();
    try {
      // Timeout obrigatório: quando bloqueia, a B3 descarta o pacote em vez de
      // recusar a conexão. Sem prazo, o fetch fica preso até o TCP do sistema
      // desistir, e uma rodada de dez minutos passa de meia hora sem sair do
      // lugar.
      const resposta = await fetch(`${PROXY}/${param}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15_000),
      });
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);

      // Empresa sem ficha devolve 200 com corpo vazio, não 404.
      const texto = await resposta.text();
      if (!texto.trim()) {
        seguidas = 0;
        return [];
      }

      const json = JSON.parse(texto);
      const ficha = Array.isArray(json) ? json[0] : json;
      seguidas = 0;
      return ficha?.stockDividends || [];
    } catch (erro) {
      contarFalha();
      if (tentativa === 2) throw erro;
      await new Promise((r) => setTimeout(r, 600 * (tentativa + 1)));
    }
  }
  return [];
}

function normalizar(brutos) {
  const vistos = new Set();
  const eventos = [];
  const distribuicoes = [];

  for (const bruto of brutos) {
    const label = semAcento(bruto.label);
    const fatorB3 = Number(String(bruto.factor).replace(/\./g, '').replace(',', '.'));
    const limite = paraIso(bruto.lastDatePrior);

    if (DISTRIBUICOES.has(label)) {
      if (limite && !distribuicoes.some((d) => d.dt === limite && d.label === label)) {
        distribuicoes.push({ dt: limite, label, fator: Number.isFinite(fatorB3) ? fatorB3 : null });
      }
      continue;
    }

    const calcular = RAZAO_DE[label];
    if (!calcular) continue;

    if (!Number.isFinite(fatorB3) || fatorB3 <= 0 || !limite) continue;

    const razao = calcular(fatorB3);
    if (!Number.isFinite(razao) || razao <= 0 || razao === 1) continue;

    // A consulta é por empresa: um desdobramento aparece uma vez por classe de
    // ação. A CPLE devolve o mesmo 10:1 de 11/03/2021 três vezes.
    const chave = `${limite}|${label}|${fatorB3}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);

    eventos.push({
      dt: limite,
      razao: Number(razao.toFixed(8)),
      descricao: descrever(label, fatorB3),
    });
  }

  return {
    eventos: eventos.sort((a, b) => a.dt.localeCompare(b.dt)),
    distribuicoes: distribuicoes.sort((a, b) => a.dt.localeCompare(b.dt)),
  };
}

// A B3 manda o fator com onze casas e a divisão por 100 carrega o resto: a
// bonificação de 30% da CMIG4 sai "30.00000002726%" se for impressa crua.
const enxuto = (n) => Number(n.toFixed(2)).toString().replace('.', ',');

function descrever(label, fator) {
  if (label === 'GRUPAMENTO') return `grupamento ${enxuto(1 / fator)}:1`;
  if (label === 'DESDOBRAMENTO') {
    const total = 1 + fator / 100;
    return Math.abs(total - Math.round(total)) < 0.01
      ? `desdobramento ${Math.round(total)}:1`
      : `desdobramento ${enxuto(fator)}%`;
  }
  return `bonificação ${enxuto(fator)}%`;
}

/** Funde a tabela de eventos conferidos e diz o que fez. */
function fundirConferidos(series) {
  const { series: saida, aplicados, jaNaLista, descartados } = aplicarConferidos(series);
  console.log(`Eventos conferidos: ${aplicados.length} na base${descartados.length ? `, ${descartados.length} da lista da B3 descartados (${descartados.join('; ')})` : ''}.`);
  // A B3 passou a listar evento da tabela: vale o dela, e a linha da tabela pode sair.
  if (jaNaLista.length) console.log(`  a B3 já traz (a linha da tabela pode sair): ${jaNaLista.join('; ')}`);
  return saida;
}

async function principal() {
  if (process.argv.includes('--so-conferidos')) {
    if (!fs.existsSync(SAIDA)) {
      console.error(`${SAIDA} não existe: rode a coleta inteira (npm run eventos:simulador).`);
      process.exit(1);
    }
    // A data do arquivo é o relógio do rodízio dos coletores da B3 em cotacoes-diarias.sh (roda o
    // mais velho, com mais de 6 dias): refundir a tabela não é coletar, então ela fica como estava.
    const { atime, mtime } = fs.statSync(SAIDA);
    const atual = JSON.parse(fs.readFileSync(SAIDA, 'utf8'));
    atual.series = fundirConferidos(atual.series);
    fs.writeFileSync(SAIDA, JSON.stringify(atual));
    fs.utimesSync(SAIDA, atime, mtime);
    console.log(`${SAIDA} (${(fs.statSync(SAIDA).size / 1024).toFixed(0)} KB)`);
    return;
  }
  if (!fs.existsSync(ENTRADA)) {
    console.error(`Base de preços não encontrada em ${ENTRADA}. Rode npm run cotahist:simulador antes.`);
    process.exit(1);
  }

  const precos = JSON.parse(fs.readFileSync(ENTRADA, 'utf8'));
  const tickers = Object.keys(precos.series);

  // A ficha é por empresa emissora, que é o radical do ticker: PETR3, PETR4 e
  // PETR11 dividem a mesma lista de eventos.
  //
  // Ticker que herdou histórico precisa da ficha do antecessor também: a série
  // da AXIA3 começa em 2020 como ELET3, e um desdobramento da Eletrobras de
  // 2022 só existe sob ELET. Sem isso o salto antigo fica sem explicação.
  const porEmpresa = new Map();
  const radical = (t) => t.replace(/\d+$/, '');

  for (const ticker of tickers) {
    for (const nome of [ticker, ...(precos.herdados?.[ticker] || [])]) {
      const empresa = radical(nome);
      if (!porEmpresa.has(empresa)) porEmpresa.set(empresa, []);
      // O evento vai para o ticker que sobreviveu, não para o aposentado.
      if (!porEmpresa.get(empresa).includes(ticker)) porEmpresa.get(empresa).push(ticker);
    }
  }

  const empresas = [...porEmpresa.keys()];
  console.log(`${tickers.length} papéis em ${empresas.length} empresas. Consultando a B3...`);

  // Rodada anterior, para não perder empresa que a B3 recusar desta vez.
  // "Sem evento" e "não consegui perguntar" produzem o mesmo silêncio, e foi
  // exatamente isso que apagou a bonificação do BBDC4 sem nenhum sinal.
  const anterior = fs.existsSync(SAIDA)
    ? JSON.parse(fs.readFileSync(SAIDA, 'utf8'))
    : { series: {}, consultadas: [] };
  const jaConsultadas = new Set(anterior.consultadas || []);

  const series = {};
  const distribuidos = {};
  const consultadas = new Set();
  const falharam = [];
  let comEventos = 0;
  let feitas = 0;

  const fila = [...empresas];
  const trabalhador = async () => {
    while (fila.length) {
      const empresa = fila.shift();
      try {
        const { eventos, distribuicoes } = normalizar(await buscarEmpresa(empresa));
        consultadas.add(empresa);

        for (const ticker of porEmpresa.get(empresa)) {
          if (!distribuicoes.length) continue;
          const juntas = [...(distribuidos[ticker] || []), ...distribuicoes];
          const vistas = new Set();
          distribuidos[ticker] = juntas
            .filter((d) => {
              const chave = `${d.dt}|${d.label}`;
              if (vistas.has(chave)) return false;
              vistas.add(chave);
              return true;
            })
            .sort((a, b) => a.dt.localeCompare(b.dt));
        }

        if (eventos.length) {
          // Mescla em vez de atribuir: um ticker que herdou histórico recebe a
          // ficha da empresa nova e a do antecessor, e atribuir perderia uma.
          for (const ticker of porEmpresa.get(empresa)) {
            const juntos = [...(series[ticker] || []), ...eventos];
            const vistos = new Set();
            series[ticker] = juntos
              .filter((e) => {
                const chave = `${e.dt}|${e.descricao}`;
                if (vistos.has(chave)) return false;
                vistos.add(chave);
                return true;
              })
              .sort((a, b) => a.dt.localeCompare(b.dt));
          }
          comEventos++;
        }
      } catch {
        falharam.push(empresa);
      }
      feitas++;
      if (feitas % 50 === 0) console.log(`  ${feitas}/${empresas.length}`);
      if (PAUSA_ENTRE_CONSULTAS) await new Promise((r) => setTimeout(r, PAUSA_ENTRE_CONSULTAS));
    }
  };

  await Promise.all(Array.from({ length: SIMULTANEOS }, trabalhador));

  let herdadas = 0;
  const semResposta = [];
  for (const empresa of falharam) {
    const tickers = porEmpresa.get(empresa);
    const guardados = tickers.map((t) => anterior.series?.[t]).find(Boolean);
    const guardadasDist = tickers.map((t) => anterior.distribuicoes?.[t]).find(Boolean);
    if (guardadasDist) for (const ticker of tickers) distribuidos[ticker] = guardadasDist;

    if (guardados) {
      for (const ticker of tickers) series[ticker] = guardados;
      consultadas.add(empresa);
      herdadas++;
    } else if (jaConsultadas.has(empresa)) {
      // Já consultada antes e sem evento: o silêncio de agora é conhecido.
      consultadas.add(empresa);
      herdadas++;
    } else {
      semResposta.push(empresa);
    }
  }

  // Evento que a B3 já listou e tirou da resposta (a lista dela é uma janela que anda) fica.
  const { series: comAnteriores, mantidos } = manterDaRodadaAnterior(series, anterior.series, new Set(tickers));
  Object.assign(series, comAnteriores);
  if (mantidos.length) console.log(`${mantidos.length} eventos da rodada anterior que a B3 deixou de listar ficaram: ${mantidos.slice(0, 8).join('; ')}${mantidos.length > 8 ? '...' : ''}`);

  console.log(`\n${comEventos} empresas com evento, ${Object.keys(series).length} papéis cobertos.`);
  if (herdadas) console.log(`${herdadas} empresas falharam agora e foram herdadas da rodada anterior.`);

  // Gravar sempre: o arquivo é a união do que veio agora com o que já se sabia,
  // então nunca piora. Rodar de novo converge em vez de recomeçar. A tabela de
  // conferidos entra por último (o que a rodada herdou de uma anterior com a marca
  // sai antes, então não duplica).
  const comConferidos = fundirConferidos(series);
  fs.writeFileSync(
    SAIDA,
    JSON.stringify({
      geradoEm: new Date().toISOString(),
      fonte: 'B3 · listedCompaniesProxy/GetListedSupplementCompany',
      empresas: empresas.length,
      completa: semResposta.length === 0,
      consultadas: [...consultadas].sort(),
      series: comConferidos,
      // Restituição de capital, cisão e resgate: não mexem na escala do preço,
      // mas devolvem valor e explicam queda que senão viraria salto sem causa.
      distribuicoes: distribuidos,
    }),
  );

  const kb = (fs.statSync(SAIDA).size / 1024).toFixed(0);
  console.log(`${SAIDA} (${kb} KB)`);

  if (semResposta.length) {
    console.error(
      `\n${semResposta.length} empresas nunca responderam: ` +
      `${semResposta.slice(0, 10).join(', ')}${semResposta.length > 10 ? '...' : ''}`,
    );
    console.error(
      'A B3 corta o IP depois de algumas centenas de consultas seguidas. Espere\n' +
      'alguns minutos e rode de novo: o que já veio ficou gravado e só falta o resto.',
    );
    process.exit(1);
  }
}

principal();
