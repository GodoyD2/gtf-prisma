// Cota diária de fundos de ações, da CVM, para comparar com carteira simulada.
//
// A cota já é retorno total: vem líquida de taxa de administração e performance,
// e fundo não distribui dividendo, acumula. Então a série da cota é diretamente
// comparável com uma carteira simulada com proventos reinvestidos, sem ajuste.
//
// Uso: node scripts/simulador-fundos.mjs [--pl=300] [--de=2020]
// Saída: cache/simulador-fundos.json
//
// Depende do `unzip` do sistema: os arquivos históricos da CVM trazem doze CSVs
// por ZIP, e ler ZIP de várias entradas na mão custaria mais código do que vale.
// Este script não vai para o deploy (está no .vercelignore).

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(RAIZ, 'cache');
const PRECOS = path.join(CACHE, 'simulador-precos.json');
const SAIDA = path.join(CACHE, 'simulador-fundos.json');

const BASE = 'https://dados.cvm.gov.br/dados/FI';
const UA = 'Mozilla/5.0 (Macintosh) prisma/0.1';

const argumentos = process.argv.slice(2);
const opcao = (nome, padrao) => {
  const achou = argumentos.find((a) => a.startsWith(`--${nome}=`));
  return achou ? achou.split('=')[1] : padrao;
};

/**
 * Corte de patrimônio, em milhões.
 *
 * Não é elitismo: são 4.207 classes de ações ativas, e guardar todas daria uma
 * base de dezenas de MB para carregar a cada partida a frio da Function. Em
 * R$ 300 milhões sobram ~400 fundos, que cobre qualquer nome que uma casa de
 * assessoria usaria de referência.
 */
const CORTE_PL = Number(opcao('pl', 300)) * 1e6;
const ANO_INICIAL = Number(opcao('de', 2020));

const anoAtual = new Date().getFullYear();

/**
 * Baixa uma vez e reusa, MENOS o que a CVM ainda está mudando.
 *
 * Até 10/11/2026 todo arquivo baixado valia para sempre, e o do mês corrente congelava no dia do
 * download: o `cvm_inf_202608.zip` de 11/08 tinha dez dias de agosto e nenhuma rodada o renovava,
 * então a base parou ali mesmo rodando de novo. Agora o arquivo com `renovarSe` verdadeiro é
 * baixado outra vez, e se o download falha fica o que havia (cota velha é melhor que nenhuma).
 */
async function baixar(url, destino, rotulo, renovarSe = () => false) {
  const existe = fs.existsSync(destino) && fs.statSync(destino).size > 1000;
  if (existe && !renovarSe(fs.statSync(destino).mtime)) return destino;

  process.stdout.write(`  baixando ${rotulo}... `);
  try {
    const resposta = await fetch(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(30 * 60 * 1000),
    });
    if (!resposta.ok) {
      console.log(`HTTP ${resposta.status}${existe ? ' (fica o arquivo anterior)' : ''}`);
      return existe ? destino : null;
    }
    const parcial = `${destino}.parcial`;
    await pipeline(Readable.fromWeb(resposta.body), fs.createWriteStream(parcial));
    fs.renameSync(parcial, destino);
  } catch (e) {
    console.log(`falhou: ${e.message}${existe ? ' (fica o arquivo anterior)' : ''}`);
    return existe ? destino : null;
  }
  console.log(`${(fs.statSync(destino).size / 1024 / 1024).toFixed(0)} MB`);
  return destino;
}

const HORA = 3600 * 1000;
/** Mais velho que `horas`. */
const velho = (horas) => (mtime) => Date.now() - mtime.getTime() > horas * HORA;
/**
 * Informe mensal: a CVM o regrava todo dia enquanto o mês corre e ainda recebe retificação nas
 * semanas seguintes. Renova se foi baixado antes de o mês fechar há 15 dias, com no máximo uma
 * descarga a cada 20 horas.
 */
const mensalAberto = (ano, mes) => (mtime) => {
  const assenta = Date.UTC(ano, mes, 1) + 15 * 24 * HORA; // mes é 1-12: Date.UTC(ano, mes) é o mês seguinte
  return mtime.getTime() < assenta && velho(20)(mtime);
};

/** Nomes das entradas de um ZIP, pelo unzip do sistema. */
function listarZip(arquivo) {
  const saida = spawn('unzip', ['-Z1', arquivo]);
  return new Promise((resolver, rejeitar) => {
    let texto = '';
    saida.stdout.on('data', (d) => (texto += d));
    saida.on('error', rejeitar);
    saida.on('close', () => resolver(texto.split('\n').map((s) => s.trim()).filter(Boolean)));
  });
}

/**
 * Uma entrada do ZIP, em streaming e já em latin-1.
 *
 * A CVM publica em ISO-8859-1. Lido como UTF-8, "Ações" vira byte inválido e o
 * filtro de classificação não casa com nada: o script rodou uma vez inteira,
 * baixou 200 MB e selecionou zero fundos por causa disso.
 */
function abrirDoZip(arquivo, entrada) {
  const saida = spawn('unzip', ['-p', arquivo, entrada]).stdout;
  saida.setEncoding('latin1');
  return saida;
}

/**
 * Cabeçalho manda, não a posição.
 *
 * A CVM trocou o layout com a lei 175: o histórico traz `CNPJ_FUNDO` e os
 * arquivos recentes `CNPJ_FUNDO_CLASSE`, com duas colunas a mais antes da data.
 * Ler por índice fixo daria cota trocada com patrimônio, em silêncio.
 */
function mapaDeColunas(cabecalho) {
  const cols = cabecalho.split(';').map((c) => c.trim().toUpperCase());
  const achar = (...nomes) => {
    for (const n of nomes) {
      const i = cols.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  return {
    cnpj: achar('CNPJ_FUNDO_CLASSE', 'CNPJ_FUNDO'),
    data: achar('DT_COMPTC'),
    cota: achar('VL_QUOTA'),
    subclasse: achar('ID_SUBCLASSE'),
  };
}

const soDigitos = (s) => String(s).replace(/\D/g, '');

async function lerInforme(arquivo, entrada, alvos, cotas) {
  const linhas = readline.createInterface({ input: abrirDoZip(arquivo, entrada), crlfDelay: Infinity });

  let mapa = null;
  let aproveitadas = 0;

  for await (const linha of linhas) {
    if (!mapa) {
      mapa = mapaDeColunas(linha);
      if (mapa.cnpj < 0 || mapa.data < 0 || mapa.cota < 0) {
        throw new Error(`Layout inesperado em ${entrada}: ${linha.slice(0, 120)}`);
      }
      continue;
    }

    const campos = linha.split(';');
    const cnpj = soDigitos(campos[mapa.cnpj]);
    if (!alvos.has(cnpj)) continue;

    // Subclasse é recorte da mesma classe e repetiria a série. Fica só a linha
    // consolidada, que é a que vem sem identificador de subclasse.
    if (mapa.subclasse >= 0 && campos[mapa.subclasse]?.trim()) continue;

    const cota = Number(campos[mapa.cota]);
    if (!Number.isFinite(cota) || cota <= 0) continue;

    (cotas[cnpj] ||= {})[campos[mapa.data]] = cota;
    aproveitadas++;
  }

  return aproveitadas;
}

async function cadastro() {
  const zip = await baixar(
    `${BASE}/CAD/DADOS/registro_fundo_classe.zip`,
    path.join(CACHE, 'cvm_registro.zip'),
    'cadastro de fundos',
    velho(7 * 24), // fundo novo, encerrado ou mudança de patrimônio: semanal basta
  );
  if (!zip) throw new Error('Não consegui baixar o cadastro da CVM.');

  const ler = async (entrada) => {
    const linhas = readline.createInterface({ input: abrirDoZip(zip, entrada), crlfDelay: Infinity });
    const saida = [];
    let cols = null;
    for await (const linha of linhas) {
      if (!cols) { cols = linha.split(';').map((c) => c.trim()); continue; }
      const campos = linha.split(';');
      const obj = {};
      cols.forEach((c, i) => (obj[c] = campos[i]));
      saida.push(obj);
    }
    return saida;
  };

  const [classes, fundos] = await Promise.all([ler('registro_classe.csv'), ler('registro_fundo.csv')]);

  const plDoFundo = new Map();
  const cnpjDoFundo = new Map();
  for (const f of fundos) {
    plDoFundo.set(f.ID_Registro_Fundo, Number(f.Patrimonio_Liquido) || 0);
    cnpjDoFundo.set(f.ID_Registro_Fundo, soDigitos(f.CNPJ_Fundo));
  }

  const alvos = new Map();
  for (const c of classes) {
    if (c.Situacao !== 'Em Funcionamento Normal') continue;
    if (!/ações/i.test(c.Classificacao || '')) continue;

    const pl = plDoFundo.get(c.ID_Registro_Fundo) || 0;
    if (pl < CORTE_PL) continue;

    const ficha = {
      nome: (c.Denominacao_Social || '').trim(),
      pl,
      anbima: (c.Classificacao_Anbima || '').trim(),
      inicio: c.Data_Inicio || null,
    };

    // A cota vem pelo CNPJ da classe nos arquivos novos e pelo CNPJ do fundo nos
    // antigos. Os dois apontam para a mesma ficha.
    for (const cnpj of [soDigitos(c.CNPJ_Classe), cnpjDoFundo.get(c.ID_Registro_Fundo)]) {
      if (cnpj && cnpj.length === 14) alvos.set(cnpj, ficha);
    }
  }

  return alvos;
}

async function principal() {
  fs.mkdirSync(CACHE, { recursive: true });

  console.log('');
  console.log('  CVM · cota diária de fundos de ações');
  console.log(`  patrimônio mínimo R$ ${(CORTE_PL / 1e6).toFixed(0)} milhões · desde ${ANO_INICIAL}`);
  console.log('');

  const alvos = await cadastro();
  const fichas = new Set(alvos.values());
  console.log(`  ${fichas.size} fundos selecionados (${alvos.size} CNPJs)\n`);

  const cotas = {};
  for (let ano = ANO_INICIAL; ano <= anoAtual; ano++) {
    // Ano fechado sai inteiro no histórico; o corrente vem mês a mês.
    const anual = await baixar(
      `${BASE}/DOC/INF_DIARIO/DADOS/HIST/inf_diario_fi_${ano}.zip`,
      path.join(CACHE, `cvm_inf_${ano}.zip`),
      `informe ${ano}`,
    );

    if (anual) {
      process.stdout.write(`  lendo ${ano}... `);
      let total = 0;
      for (const entrada of await listarZip(anual)) total += await lerInforme(anual, entrada, alvos, cotas);
      console.log(`${total.toLocaleString('pt-BR')} cotas`);
      continue;
    }

    let total = 0;
    for (let mes = 1; mes <= 12; mes++) {
      const aamm = `${ano}${String(mes).padStart(2, '0')}`;
      const mensal = await baixar(
        `${BASE}/DOC/INF_DIARIO/DADOS/inf_diario_fi_${aamm}.zip`,
        path.join(CACHE, `cvm_inf_${aamm}.zip`),
        `informe ${aamm}`,
        mensalAberto(ano, mes),
      );
      if (!mensal) continue;
      for (const entrada of await listarZip(mensal)) total += await lerInforme(mensal, entrada, alvos, cotas);
    }
    console.log(`  lendo ${ano}... ${total.toLocaleString('pt-BR')} cotas`);
  }

  // Calendário da bolsa, para o fundo cair no mesmo eixo da carteira.
  const datas = JSON.parse(fs.readFileSync(PRECOS, 'utf8')).datas;
  const indiceDaData = new Map(datas.map((d, i) => [d, i]));

  const series = {};
  const meta = {};
  let curtos = 0;

  for (const [cnpj, porData] of Object.entries(cotas)) {
    const ordenadas = Object.keys(porData).filter((d) => indiceDaData.has(d)).sort();
    if (ordenadas.length < 120) { curtos++; continue; }

    const inicio = indiceDaData.get(ordenadas[0]);
    const fim = indiceDaData.get(ordenadas[ordenadas.length - 1]);
    const primeira = porData[ordenadas[0]];

    // Base 100 na primeira cota: o valor absoluto não diz nada (fundo novo abre
    // em 1, fundo velho está em 900) e o índice ocupa muito menos espaço.
    const valores = new Array(fim - inicio + 1).fill(null);
    for (const d of ordenadas) {
      valores[indiceDaData.get(d) - inicio] = Number(((porData[d] / primeira) * 100).toFixed(3));
    }

    series[cnpj] = { i: inicio, c: valores };
    meta[cnpj] = alvos.get(cnpj);
  }

  // Roda toda noite desde 10/11/2026: CVM fora do ar no meio da leitura não pode encolher a base em
  // silêncio. Perda de mais de 10% dos fundos sai com erro e o arquivo anterior fica.
  let antes = 0;
  try { antes = Object.keys(JSON.parse(fs.readFileSync(SAIDA, 'utf8')).series || {}).length; } catch { /* primeira rodada */ }
  if (antes && Object.keys(series).length < antes * 0.9) {
    console.error(`  ${Object.keys(series).length} fundos contra ${antes} da base anterior: não gravei.`);
    process.exit(1);
  }

  fs.writeFileSync(
    SAIDA,
    JSON.stringify({
      geradoEm: new Date().toISOString(),
      fonte: 'CVM · Informe Diário e Registro de Fundos',
      aviso: 'Cota líquida de taxas, em base 100 no primeiro pregão de cada fundo.',
      cortePatrimonio: CORTE_PL,
      series,
      fundos: meta,
    }),
  );

  const mb = (fs.statSync(SAIDA).size / 1024 / 1024).toFixed(1);
  console.log('');
  console.log(`  ${Object.keys(series).length} fundos com série · ${mb} MB`);
  if (curtos) console.log(`  ${curtos} descartados por histórico menor que 120 pregões`);
  console.log(`  gravado em cache/simulador-fundos.json`);
  console.log('');
}

principal();
