// Transforma as carteiras recomendadas da GTF em transações do Prisma.
//
// As carteiras da GTF são definidas por PESO, com rebalanceamento mensal, e não
// por compra e venda. Este script faz a ponte: em cada rebalanceamento, calcula
// a quantidade alvo de cada papel (peso × patrimônio ÷ fechamento do dia) e
// lança a diferença contra a posição anterior como compra ou venda.
//
// Com isso o Prisma calcula rentabilidade, preço médio e comparação com
// benchmark a partir do razão, sem importar nenhum número pronto.
//
//   python3 scripts/gtf_composicoes.py ~/Downloads   # extrai as composições
//   node scripts/cotahist.mjs 2025 2026 --tickers=...  # garante os preços
//   node scripts/importar-gtf.mjs                    # gera as transações
//   node scripts/importar-gtf.mjs --limpar           # desfaz

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicarBase } from './publicar-base.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVO_DB = path.join(RAIZ, 'data', 'db.json');
const ARQUIVO_COMP = path.join(RAIZ, 'dados', 'gtf-composicoes.json');
const ARQUIVO_HIST = path.join(RAIZ, 'cache', 'cotahist.json');
const ARQUIVO_PROV = path.join(RAIZ, 'dados', 'proventos.json');

// Configuração de cada carteira. Nome, data de criação e benchmark saem das
// planilhas GTF_Dashboard_*.xlsx (aba Configurações).
const CARTEIRAS = {
  dividendos: {
    id: 'gtf-dividendos',
    nome: 'Dividendos',
    descricao: 'Carteira recomendada GTF · retorno total, com proventos',
    cor: '#35d6a4',
    criacao: '2025-06-02',
    benchmarks: ['idiv', 'ibov', 'cdi', 'ipca'],
    patrimonio: 100000,
  },
  agressiva: {
    id: 'gtf-agressiva',
    nome: 'Agressiva',
    descricao: 'Carteira recomendada GTF · retorno total, com proventos',
    cor: '#f2724b',
    criacao: '2025-07-21',
    benchmarks: ['ibov', 'smll', 'cdi', 'ipca'],
    patrimonio: 100000,
  },
  bdrs: {
    id: 'gtf-bdrs',
    nome: "BDR's",
    descricao: 'Carteira recomendada GTF · retorno total, com proventos',
    cor: '#4ea8f5',
    criacao: '2025-04-01',
    benchmarks: ['sp500', 'nasdaq', 'dolar', 'cdi'],
    patrimonio: 100000,
  },
};

const CENTAVO = 0.01;

// ETF de renda fixa não entra na série de ações da B3 e a brapi quase não tem
// histórico deles. Como esses papéis são só acúmulo de taxa, a série é
// reconstruída a partir do indicador do Banco Central. O erro contra o ETF real
// é de alguns pontos-base, e sem isso o peso deles sumiria da carteira.
const CODIGO_BCB = { selic: 11, cdi: 12 };

const SINTETICOS = {
  LFTS11: { serie: 'selic', nome: 'Selic', ancora: 100 },
  IRFM11: { serie: 'selic', nome: 'IRF-M (aprox. Selic)', ancora: 100 },
};

async function seriesSinteticas(tickers, de, avisos) {
  const saida = {};
  const pedidos = tickers.filter((t) => SINTETICOS[t]);
  if (!pedidos.length) return saida;

  for (const ticker of pedidos) {
    const meta = SINTETICOS[ticker];
    try {
      // Direto no Banco Central. Passar pelo servidor local faria o importador
      // depender de `npm run dev` estar rodando, e a falha era silenciosa: o
      // papel sumia da carteira com o peso dele e a série inteira ficava errada.
      const ate = new Date().toISOString().slice(0, 10);
      const brDe = `${de.slice(8)}/${de.slice(5, 7)}/${de.slice(0, 4)}`;
      const brAte = `${ate.slice(8)}/${ate.slice(5, 7)}/${ate.slice(0, 4)}`;
      const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${CODIGO_BCB[meta.serie]}/dados`
        + `?formato=json&dataInicial=${brDe}&dataFinal=${brAte}`;

      const resposta = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
        signal: AbortSignal.timeout(30000),
      });
      if (!resposta.ok) throw new Error(`Banco Central HTTP ${resposta.status}`);
      const pontos = await resposta.json();
      if (!Array.isArray(pontos) || !pontos.length) throw new Error('Banco Central não devolveu pontos');

      const d = [];
      const c = [];
      let nivel = meta.ancora;
      for (const ponto of pontos) {
        const casa = String(ponto.data).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const taxa = Number(String(ponto.valor).replace(',', '.'));
        if (!casa || !Number.isFinite(taxa)) continue;
        nivel *= 1 + taxa / 100; // taxa diária em %
        d.push(`${casa[3]}-${casa[2]}-${casa[1]}`);
        c.push(Number(nivel.toFixed(6)));
      }
      if (d.length < 30) throw new Error(`só ${d.length} pontos, série curta demais`);
      saida[ticker] = { d, c };
      avisos.push(`${ticker}: série reconstruída a partir da ${meta.nome} do Banco Central (${d.length} pregões). `
        + 'ETF de renda fixa não existe na série de ações da B3.');
    } catch (erro) {
      // Sem série sintética o papel sumiria da carteira levando o peso dele
      // junto. Isso já produziu uma carteira 60 pontos abaixo do real, em
      // silêncio. Melhor parar aqui do que gravar número errado.
      console.error('');
      console.error(`  PAROU: não deu para reconstruir a série de ${ticker} (${erro.message}).`);
      console.error('  Esse papel tem peso nas carteiras e sem ele a rentabilidade sai errada.');
      console.error('');
      process.exit(1);
    }
  }
  return saida;
}

function carregar(caminho, nome) {
  try {
    return JSON.parse(fs.readFileSync(caminho, 'utf8'));
  } catch {
    console.error(`\n  Falta ${nome} (${path.relative(RAIZ, caminho)}).\n`);
    process.exit(1);
  }
}

/** Fechamento do papel na data, ou no pregão anterior mais próximo. */
function precoEm(serie, data) {
  if (!serie?.d?.length) return null;
  let inicio = 0;
  let fim = serie.d.length - 1;
  let achado = -1;
  while (inicio <= fim) {
    const meio = (inicio + fim) >> 1;
    if (serie.d[meio] <= data) { achado = meio; inicio = meio + 1; } else { fim = meio - 1; }
  }
  return achado >= 0 ? serie.c[achado] : null;
}

/** Primeiro pregão em que TODOS os papéis do alvo já negociavam. */
function pregaoDoRebalanceamento(series, tickers, data) {
  const candidatas = new Set();
  for (const ticker of tickers) {
    const serie = series[ticker];
    if (!serie?.d?.length) continue;
    for (const d of serie.d) {
      if (d >= data && d <= somaDias(data, 12)) { candidatas.add(d); break; }
    }
  }
  return [...candidatas].sort()[0] || data;
}

function somaDias(iso, dias) {
  const base = new Date(`${iso}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function moeda(v) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Desdobramento e grupamento no COTAHIST: a série traz preço bruto, sem ajuste.
// Um salto grande cuja razão é redonda (2:1, 4:1, 1:10) é evento societário, e
// precisa virar transação, senão a carteira "perde" dinheiro que não perdeu.
// Razão que não é redonda é movimento de mercado e fica quieta.
const RAZOES_LIMPAS = [1 / 10, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 2, 3, 4, 5, 10];
const SALTO_MINIMO = 0.25;
const TOLERANCIA = 0.05;

function eventosSocietarios(serie, de, ate, ticker, avisos) {
  const eventos = [];
  if (!serie?.d?.length) return eventos;

  for (let i = 1; i < serie.d.length; i++) {
    const dia = serie.d[i];
    if (dia <= de || dia > ate) continue;
    const razao = serie.c[i] / serie.c[i - 1];
    if (!Number.isFinite(razao) || Math.abs(razao - 1) < SALTO_MINIMO) continue;

    const fator = 1 / razao;
    const limpa = RAZOES_LIMPAS.find((x) => Math.abs(fator / x - 1) < TOLERANCIA);
    if (limpa) {
      eventos.push({ dt: dia, fator: limpa, observado: fator });
    } else {
      avisos.push(`${ticker}: salto de ${((razao - 1) * 100).toFixed(1)}% em ${dia} sem razão redonda. `
        + 'Tratado como movimento de mercado; confira se não foi evento societário.');
    }
  }
  return eventos;
}

// ---------------------------------------------------------------------------

function gerarTransacoes(config, competencias, series, proventos, avisos) {
  const posicao = new Map(); // ticker -> quantidade
  const transacoes = [];
  let contador = 0;
  let caixaProventos = 0; // dividendo recebido, reinvestido no próximo rebalanceamento

  const datas = Object.keys(competencias).sort();
  const hoje = new Date().toISOString().slice(0, 10);
  let diaAnterior = null;

  // Tudo que aconteceu com os papéis entre um rebalanceamento e o próximo,
  // em ordem de data: evento societário muda a quantidade, provento gera caixa.
  const aplicarEventos = (ate) => {
    if (!diaAnterior) return;

    const ocorrencias = [];
    for (const ticker of [...posicao.keys()]) {
      for (const evento of eventosSocietarios(series[ticker], diaAnterior, ate, ticker, avisos)) {
        ocorrencias.push({ classe: 'evento', dt: evento.dt, ticker, ...evento });
      }
      for (const p of proventos[ticker] || []) {
        // Data com é o último dia com direito: o preço cai no pregão seguinte,
        // e é aí que o provento tem que entrar para o retorno fechar.
        if (p.dataCom <= diaAnterior || p.dataCom > ate) continue;
        ocorrencias.push({ classe: 'provento', dt: p.dataCom, ticker, ...p });
      }
    }
    // Evento societário antes de provento no mesmo dia: o provento é por ação.
    ocorrencias.sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : a.classe === 'evento' ? -1 : 1));

    for (const o of ocorrencias) {
      const qtd = posicao.get(o.ticker) || 0;
      if (qtd <= 0) continue;

      if (o.classe === 'evento') {
        transacoes.push({
          id: `${config.id}-${String(++contador).padStart(4, '0')}`,
          carteiraId: config.id,
          dt: o.dt,
          tipo: o.fator >= 1 ? 'desdobramento' : 'grupamento',
          ticker: o.ticker,
          qtd: 0,
          preco: 0,
          taxas: 0,
          valor: null,
          provTipo: null,
          fator: o.fator,
          obs: `evento societário detectado pelo salto de preço (razão ${o.observado.toFixed(3)})`,
        });
        posicao.set(o.ticker, qtd * o.fator);
        console.log(`    ${o.dt}  evento societário: ${o.ticker} ${o.fator >= 1 ? `${o.fator}:1` : `1:${Math.round(1 / o.fator)}`}`);
        continue;
      }

      const total = qtd * o.valor;
      if (total < 0.01) continue;
      caixaProventos += total;
      transacoes.push({
        id: `${config.id}-${String(++contador).padStart(4, '0')}`,
        carteiraId: config.id,
        dt: o.dt,
        tipo: 'provento',
        ticker: o.ticker,
        qtd: Number(qtd.toFixed(6)),
        preco: o.valor,
        taxas: 0,
        valor: null,
        provTipo: o.tipo || 'dividendo',
        fator: null,
        obs: `${o.rotulo || 'provento'} · data com ${o.dataCom}${o.pagamento ? ` · pgto ${o.pagamento}` : ''}`,
      });
    }
  };

  for (const [indice, competencia] of datas.entries()) {
    const pesos = competencias[competencia].pesos || {};
    const tickers = Object.keys(pesos);
    const dia = pregaoDoRebalanceamento(series, tickers, competencia);

    // Eventos entre o rebalanceamento anterior e este precisam entrar antes de
    // medir o patrimônio, senão a quantidade não bate com o preço do dia.
    aplicarEventos(dia);

    // Patrimônio a rebalancear: valor de mercado da posição mais o provento
    // recebido no período, que volta pra carteira aqui. No primeiro
    // rebalanceamento é o capital inicial simulado.
    let valor = config.patrimonio;
    if (indice > 0) {
      valor = 0;
      for (const [ticker, qtd] of posicao) {
        const preco = precoEm(series[ticker], dia);
        if (preco) valor += qtd * preco;
        else avisos.push(`${config.nome}: sem preço de ${ticker} em ${dia}, posição ignorada no cálculo do patrimônio`);
      }
      valor += caixaProventos;
    }
    const proventoReinvestido = indice > 0 ? caixaProventos : 0;
    caixaProventos = 0;

    const universo = new Set([...posicao.keys(), ...tickers]);
    const movimentos = [];

    for (const ticker of universo) {
      const preco = precoEm(series[ticker], dia);
      if (!preco) {
        // Papel do alvo sem preço significa peso evaporando: a carteira passa a
        // render menos do que rendeu, e nada denuncia. Só passa batido se for
        // resíduo de posição já zerada.
        if (pesos[ticker]) {
          console.error('');
          console.error(`  PAROU: ${config.nome} tem ${ticker} com ${(pesos[ticker] * 100).toFixed(1)}% em ${competencia},`);
          console.error(`  mas não há preço em ${dia}. Rode o cotahist incluindo esse ticker.`);
          console.error('');
          process.exit(1);
        }
        continue;
      }
      const atual = posicao.get(ticker) || 0;
      const alvo = pesos[ticker] ? (valor * pesos[ticker]) / preco : 0;
      const delta = alvo - atual;
      if (Math.abs(delta * preco) < CENTAVO) continue;
      movimentos.push({ ticker, preco, delta, alvo });
    }

    // Vender antes de comprar: é a ordem real do rebalanceamento e mantém o
    // razão coerente se o preço de algum papel faltar.
    movimentos.sort((a, b) => a.delta - b.delta);

    for (const m of movimentos) {
      transacoes.push({
        id: `${config.id}-${String(++contador).padStart(4, '0')}`,
        carteiraId: config.id,
        dt: dia,
        tipo: m.delta > 0 ? 'compra' : 'venda',
        ticker: m.ticker,
        qtd: Math.abs(Number(m.delta.toFixed(6))),
        preco: Number(m.preco.toFixed(2)),
        taxas: 0,
        valor: null,
        provTipo: null,
        fator: null,
        obs: indice === 0 ? `montagem ${competencia}` : `rebalanceamento ${competencia}`,
      });
      if (m.alvo > 0) posicao.set(m.ticker, m.alvo); else posicao.delete(m.ticker);
    }

    const investido = [...posicao.entries()].reduce((s, [t, q]) => s + q * (precoEm(series[t], dia) || 0), 0);
    console.log(`    ${dia}  ${String(movimentos.length).padStart(2)} ordens  ${String(posicao.size).padStart(2)} papéis  patrimônio ${moeda(investido)}`
      + (proventoReinvestido > 0.005 ? `  (+${moeda(proventoReinvestido)} de provento)` : ''));
    diaAnterior = dia;
  }

  // Eventos depois do último rebalanceamento também contam.
  aplicarEventos(hoje);

  return transacoes;
}

// ---------------------------------------------------------------------------

async function principal() {
  const limpar = process.argv.includes('--limpar');
  const base = fs.existsSync(ARQUIVO_DB)
    ? JSON.parse(fs.readFileSync(ARQUIVO_DB, 'utf8'))
    : { versao: 1, carteiras: [], transacoes: [], preferencias: {} };

  const ids = Object.values(CARTEIRAS).map((c) => c.id);
  base.carteiras = base.carteiras.filter((c) => !ids.includes(c.id));
  base.transacoes = base.transacoes.filter((t) => !ids.includes(t.carteiraId));

  if (limpar) {
    fs.writeFileSync(ARQUIVO_DB, JSON.stringify(base, null, 2));
    console.log('\n  Carteiras da GTF removidas do Prisma.\n');
    return;
  }

  const comp = carregar(ARQUIVO_COMP, 'o arquivo de composições').carteiras || {};
  const series = carregar(ARQUIVO_HIST, 'o histórico da B3').series || {};

  // Provento é opcional: sem ele a reconstrução roda, só fica abaixo da real.
  // A planilha da GTF mede só preço. O Prisma mede retorno total, que inclui
  // o provento e é o número certo. --sem-proventos reproduz o método da
  // planilha, para conferir período a período.
  let proventos = {};
  const semProventos = process.argv.includes('--sem-proventos');
  try {
    if (semProventos) throw new Error('desligado por --sem-proventos');
    proventos = JSON.parse(fs.readFileSync(ARQUIVO_PROV, 'utf8')).papeis || {};
  } catch {
    if (semProventos) { console.log('  Modo --sem-proventos: só variação de preço, como a planilha.'); console.log(''); } else {
    console.log('  Sem dados/proventos.json: a rentabilidade vai sair sem dividendo.');
    console.log('  Rode python3 scripts/proventos.py antes.');
    console.log('');
    }
  }

  const avisosIniciais = [];
  const usados = new Set();
  let maisAntiga = '2030-01-01';
  for (const meses of Object.values(comp)) {
    for (const [competencia, registro] of Object.entries(meses)) {
      if (competencia < maisAntiga) maisAntiga = competencia;
      for (const ticker of Object.keys(registro.pesos || {})) usados.add(ticker);
    }
  }
  Object.assign(series, await seriesSinteticas([...usados], somaDias(maisAntiga, -40), avisosIniciais));

  console.log('');
  console.log('  Carteiras recomendadas GTF · composição por peso -> transações');
  console.log('');

  const avisos = [...avisosIniciais];
  let totalTx = 0;

  for (const [slug, config] of Object.entries(CARTEIRAS)) {
    const competencias = comp[slug];
    if (!competencias || !Object.keys(competencias).length) {
      console.log(`  ${config.nome}: sem composição registrada, pulando`);
      continue;
    }

    // Composição anterior à criação oficial não entra: a série de referência da
    // GTF começa na data de criação, e incluir antes daria um número que não
    // corresponde a nada publicado.
    const descartadas = Object.keys(competencias).filter((d) => d < config.criacao).sort();
    for (const data of descartadas) {
      delete competencias[data];
      avisos.push(`${config.nome}: composição de ${data} é anterior à criação (${config.criacao}) e ficou de fora.`);
    }

    // Peso negativo é posição vendida. O razão do Prisma não modela short,
    // então é melhor recusar do que gerar número errado em silêncio.
    for (const [data, registro] of Object.entries(competencias)) {
      const vendidos = Object.entries(registro.pesos || {}).filter(([, p]) => p < 0);
      if (vendidos.length) {
        delete competencias[data];
        avisos.push(`${config.nome}: composição de ${data} tem posição vendida (${vendidos.map(([t]) => t).join(', ')}). `
          + 'Long/short não é suportado e essa competência ficou de fora.');
      }
    }

    const datas = Object.keys(competencias).sort();
    if (!datas.length) { console.log(`  ${config.nome}: nenhuma composição utilizável, pulando`); console.log(''); continue; }
    const atraso = datas[0] > config.criacao;
    console.log(`  ${config.nome}  (criada em ${config.criacao})`);
    if (atraso) {
      avisos.push(`${config.nome}: a composição mais antiga é de ${datas[0]}, mas a carteira nasceu em ${config.criacao}. `
        + 'O histórico anterior fica de fora até chegarem os PDFs desses meses.');
    }

    const transacoes = gerarTransacoes(config, competencias, series, proventos, avisos);
    totalTx += transacoes.length;

    base.carteiras.push({
      id: config.id,
      nome: config.nome,
      descricao: `${config.descricao} · desde ${datas[0].slice(8)}/${datas[0].slice(5,7)}/${datas[0].slice(0,4)}`,
      cor: config.cor,
      benchmarks: config.benchmarks,
      criadaEm: config.criacao,
      ordem: base.carteiras.length,
    });
    base.transacoes.push(...transacoes);
    console.log(`    ${transacoes.length} transações geradas`);
    console.log('');
  }

  fs.mkdirSync(path.dirname(ARQUIVO_DB), { recursive: true });
  fs.writeFileSync(ARQUIVO_DB, JSON.stringify(base, null, 2));

  if (avisos.length) {
    console.log('  Avisos:');
    for (const aviso of [...new Set(avisos)]) console.log(`    · ${aviso}`);
    console.log('');
  }

  publicarBase();
  console.log(`  ${totalTx} transações gravadas. Recarregue o Prisma.`);
  console.log('');
}

await principal();
