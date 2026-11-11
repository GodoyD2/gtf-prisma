// Setor econômico de cada papel, da classificação oficial da B3.
//
//   npm run setores:simulador
//
// Por que existe: nem o COTAHIST nem a brapi (no plano em uso) trazem setor, e
// sem ele não dá para mostrar a divisão setorial de uma carteira. A B3 publica a
// taxonomia dela em `listedCompaniesProxy`, de graça, no mesmo proxy que o
// coletor de eventos já usa.
//
// A classificação vem como "Setor / Subsetor / Segmento". O primeiro nível é o
// que interessa para um gráfico de composição; os outros dois ficam guardados
// para quem quiser descer.
//
// Três coisas que custaram a descobrir:
//
//   1. `GetInitialCompanies` com `pageSize` acima de 100 devolve **HTTP 200 com
//      results vazio**, sem erro nenhum. Uma coleta com pageSize 200 termina
//      "com sucesso" e zero empresas.
//   2. `GetDetail` só aceita `codeCVM`. O prefixo do ticker não serve, então é
//      preciso montar o catálogo antes para traduzir PETR -> 9512.
//   3. A B3 corta o IP depois de algumas centenas de consultas e devolve erro de
//      rede, não 429. Como "falhou" e "não tem setor" produzem o mesmo silêncio,
//      este script **guarda a união com a rodada anterior** e sai com código de
//      erro se ninguém respondeu, igual ao simulador-eventos.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'simulador-setores.json');
const PROXY = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall';

/**
 * Setor dos BDR, escrito à mão.
 *
 * A B3 classifica quem ela lista, e o emissor de um BDR é uma empresa
 * estrangeira: dos 105 BDR da base, o proxy devolve setor para exatamente um
 * (AURA33, cuja emissora é brasileira). Sem esta tabela a carteira de BDR
 * aparece inteira como "não classificado", que é pior do que não ter o gráfico.
 *
 * Os nomes seguem a taxonomia da própria B3, e não a GICS, para que uma carteira
 * misturando ação e BDR some no mesmo balde em vez de mostrar "Tecnologia" e
 * "Tecnologia da Informação" como setores diferentes.
 */
const SETOR_DOS_BDR = {
  // Tecnologia da Informação
  AAPL34: 'Tecnologia da Informação', MSFT34: 'Tecnologia da Informação', NVDC34: 'Tecnologia da Informação',
  ORCL34: 'Tecnologia da Informação', ADBE34: 'Tecnologia da Informação', CSCO34: 'Tecnologia da Informação',
  IBMB34: 'Tecnologia da Informação', ITLC34: 'Tecnologia da Informação', A1MD34: 'Tecnologia da Informação',
  ASML34: 'Tecnologia da Informação', TSMC34: 'Tecnologia da Informação', MUTC34: 'Tecnologia da Informação',
  QCOM34: 'Tecnologia da Informação', AVGO34: 'Tecnologia da Informação', A1NE34: 'Tecnologia da Informação',
  C2RW34: 'Tecnologia da Informação', P2LT34: 'Tecnologia da Informação', D1EL34: 'Tecnologia da Informação',
  S1NP34: 'Tecnologia da Informação', W1DC34: 'Tecnologia da Informação', RGTI34: 'Tecnologia da Informação',
  A1PP34: 'Tecnologia da Informação', S2NW34: 'Tecnologia da Informação', C1DN34: 'Tecnologia da Informação',
  M2ST34: 'Tecnologia da Informação', S1TX34: 'Tecnologia da Informação',
  // Comunicações
  GOGL34: 'Comunicações', GOGL35: 'Comunicações', M1TA34: 'Comunicações', NFLX34: 'Comunicações',
  DISB34: 'Comunicações', VERZ34: 'Comunicações', T1TW34: 'Comunicações', C2OI34: 'Comunicações',
  // Consumo Cíclico
  AMZO34: 'Consumo Cíclico', TSLA34: 'Consumo Cíclico', MCDC34: 'Consumo Cíclico', NIKE34: 'Consumo Cíclico',
  BKNG34: 'Consumo Cíclico', AIRB34: 'Consumo Cíclico', S2HO34: 'Consumo Cíclico', MELI34: 'Consumo Cíclico',
  BABA34: 'Consumo Cíclico', BIDU34: 'Consumo Cíclico', L1RC34: 'Consumo Cíclico', S2GM34: 'Consumo Cíclico',
  U1BE34: 'Consumo Cíclico', D1DG34: 'Consumo Cíclico',
  // Consumo não Cíclico
  COCA34: 'Consumo não Cíclico', PEPB34: 'Consumo não Cíclico', PGCO34: 'Consumo não Cíclico',
  WALM34: 'Consumo não Cíclico', COPH34: 'Consumo não Cíclico', P1DD34: 'Consumo não Cíclico',
  M2RV34: 'Consumo não Cíclico', S1BS34: 'Consumo não Cíclico', K1LA34: 'Consumo não Cíclico',
  // Saúde
  JNJB34: 'Saúde', LILY34: 'Saúde', PFIZ34: 'Saúde', MRCK34: 'Saúde', UNHH34: 'Saúde',
  N1VO34: 'Saúde', A1MT34: 'Saúde', M2PM34: 'Saúde', S2EA34: 'Saúde', V1RT34: 'Saúde',
  // Financeiro
  JPMC34: 'Financeiro', BOAC34: 'Financeiro', WFCO34: 'Financeiro', GSGI34: 'Financeiro',
  MSBR34: 'Financeiro', BERK34: 'Financeiro', BLAK34: 'Financeiro', VISA34: 'Financeiro',
  MSCD34: 'Financeiro', PYPL34: 'Financeiro', PAGS34: 'Financeiro', STOC34: 'Financeiro',
  ROXO34: 'Financeiro', XPBR31: 'Financeiro', INBR32: 'Financeiro', INBR34: 'Financeiro', C2OI34: 'Financeiro',
  N1TA34: 'Financeiro', S1PO34: 'Financeiro',
  // Petróleo, Gás e Biocombustíveis
  CHVX34: 'Petróleo. Gás e Biocombustíveis', EXXO34: 'Petróleo. Gás e Biocombustíveis',
  OXYP34: 'Petróleo. Gás e Biocombustíveis', COWC34: 'Petróleo. Gás e Biocombustíveis',
  // Materiais Básicos
  RIOT34: 'Materiais Básicos', FCXO34: 'Materiais Básicos', N2ET34: 'Materiais Básicos',
  DEEC34: 'Materiais Básicos', S1BS34: 'Consumo não Cíclico',
  // Bens Industriais
  CATP34: 'Bens Industriais', G1LW34: 'Bens Industriais', N1EM34: 'Bens Industriais',
  R2BL34: 'Bens Industriais', CTGP34: 'Financeiro', Q2SC34: 'Bens Industriais',
  // Consumo / alimentos brasileiros com BDR
  JBSS32: 'Consumo não Cíclico',
  // Utilidade Pública
  N1OW34: 'Utilidade Pública', A1PL34: 'Utilidade Pública',
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamar(rota, params, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${PROXY}/${rota}/${b64(params)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let j = await r.json();
      if (typeof j === 'string') j = JSON.parse(j);   // a B3 às vezes embrulha em string
      return j;
    } catch (erro) {
      if (i === tentativas - 1) return null;
      await dormir(1200 * (i + 1));
    }
  }
  return null;
}

/** Catálogo de todas as empresas listadas: prefixo do ticker -> codeCVM. */
async function catalogo() {
  const mapa = new Map();
  // 100 é o teto real: acima disso a resposta volta vazia sem dizer nada.
  const TAMANHO = 100;
  const primeira = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: 1, pageSize: TAMANHO });
  if (!primeira?.results?.length) throw new Error('A B3 não devolveu o catálogo de empresas.');
  const paginas = primeira.page.totalPages;
  const junta = (lista) => { for (const c of lista) if (c.issuingCompany) mapa.set(c.issuingCompany.trim().toUpperCase(), c.codeCVM); };
  junta(primeira.results);

  for (let p = 2; p <= paginas; p++) {
    const j = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: p, pageSize: TAMANHO });
    if (j?.results?.length) junta(j.results);
    process.stdout.write(`\r  catálogo: página ${p}/${paginas}, ${mapa.size} empresas`);
    await dormir(150);
  }
  process.stdout.write('\n');
  return mapa;
}

async function principal() {
  console.log('\n  Setores da B3 para a base do simulador\n');

  const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'simulador-precos.json'), 'utf8'));
  const tickers = Object.keys(base.papeis || base.series || {});
  const prefixos = [...new Set(tickers.map((t) => t.replace(/\d+$/, '').toUpperCase()))].sort();

  const mapa = await catalogo();
  const comFicha = prefixos.filter((p) => mapa.has(p));
  console.log(`  ${tickers.length} papéis · ${prefixos.length} prefixos · ${comFicha.length} com ficha na B3\n`);

  let anterior = {};
  try { anterior = JSON.parse(fs.readFileSync(SAIDA, 'utf8')).setores || {}; } catch { /* primeira rodada */ }

  const setores = { ...anterior };
  let novos = 0; let falhas = 0; let respondeu = 0;

  for (let i = 0; i < comFicha.length; i++) {
    const prefixo = comFicha[i];
    // Já coletado numa rodada anterior: não gasta consulta com o que não muda.
    if (setores[prefixo]) continue;

    const j = await chamar('GetDetail', { codeCVM: mapa.get(prefixo), language: 'pt-br' });
    const o = Array.isArray(j) ? j[0] : j;
    if (o) respondeu++;
    const bruto = o?.industryClassification;
    if (bruto) {
      const partes = String(bruto).split('/').map((x) => x.trim()).filter(Boolean);
      setores[prefixo] = { setor: partes[0] || 'Não classificado', subsetor: partes[1] || '', segmento: partes[2] || '', empresa: o.companyName || '' };
      novos++;
    } else {
      falhas++;
    }
    if (i % 25 === 0) process.stdout.write(`\r  fichas: ${i + 1}/${comFicha.length} · ${novos} novas · ${falhas} sem setor`);
    await dormir(220);
  }
  process.stdout.write('\n');

  /*
   * Falha fechada: se nenhuma consulta respondeu, o IP foi cortado e gravar
   * agora congelaria uma base pela metade como se fosse completa.
   */
  if (respondeu === 0 && novos === 0 && comFicha.some((p) => !anterior[p])) {
    console.error('\n  Nenhuma ficha respondeu. A B3 provavelmente cortou o IP; rode de novo mais tarde.\n');
    process.exit(1);
  }

  // Expande de prefixo para ticker, que é como o app consulta.
  const porTicker = {};
  for (const t of tickers) {
    const f = setores[t.replace(/\d+$/, '').toUpperCase()];
    // A tabela dos BDR complementa; a B3 tem prioridade onde ela responde.
    porTicker[t] = f?.setor || SETOR_DOS_BDR[t] || undefined;
    if (!porTicker[t]) delete porTicker[t];
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · listedCompaniesProxy/CompanyCall/GetDetail (industryClassification)',
    aviso: 'Primeiro nível da classificação setorial da B3. Papel sem ficha no proxy fica de fora e a tela mostra como não classificado.',
    setores,
    porTicker,
  }, null, 0));

  const cobertura = Object.keys(porTicker).length;
  console.log(`\n  ${Object.keys(setores).length} empresas classificadas · ${cobertura} dos ${tickers.length} papéis cobertos (${(cobertura / tickers.length * 100).toFixed(0)}%)`);
  const contagem = {};
  for (const s of Object.values(porTicker)) contagem[s] = (contagem[s] || 0) + 1;
  console.log('\n  setores encontrados:');
  for (const [s, n] of Object.entries(contagem).sort((a, b) => b[1] - a[1])) console.log(`   ${String(n).padStart(4)}  ${s}`);
  console.log(`\n  gravado em ${path.relative(RAIZ, SAIDA)}\n`);
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
