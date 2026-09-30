// Quantidade de ações de cada emissor, para valor de mercado. Grava
// cache/acoes.json.
//
//   npm run acoes
//
// Duas fontes, e a escolha entre elas não é gosto:
//
// A B3 tem uma rota de suplemento que devolve `numberCommonShares` e
// `numberPreferredShares` SEMPRE EM UNIDADES, sem ambiguidade. O arquivo de
// composição de capital da CVM tem a mesma informação, mas **sem coluna de
// escala**: metade das companhias digita em milhares e a outra metade em
// unidades, e a MESMA companhia troca de uma para a outra entre trimestres
// (o Bradesco muda em 2024, a Petrobras mudou entre o 1T e o 2T de 2021).
// Errar a escala não gera erro visível: gera um P/L de 0,02 ou de 20.000.
//
// A CVM entra só para a AÇÃO EM TESOURARIA, que a B3 não publica, e a escala
// dela é resolvida contra o número da B3, que é a única âncora confiável.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = path.join(CACHE, 'acoes.json');
const PROXY = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const numeroBr = (s) => {
  const t = String(s ?? '').replace(/\./g, '').replace(',', '.').trim();
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : null;
};

async function suplemento(prefixo, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${PROXY}/GetListedSupplementCompany/${b64({ issuingCompany: prefixo, language: 'pt-br' })}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let j = await r.json();
      // A B3 embrulha o JSON numa string; às vezes duas vezes.
      for (let k = 0; k < 2 && typeof j === 'string'; k++) j = JSON.parse(j);
      return Array.isArray(j) ? j[0] : j;
    } catch {
      if (i === tentativas - 1) return null;
      await dormir(700 * (i + 1));
    }
  }
  return null;
}

/*
 * Composição da unit e razão entre as classes, tiradas do DIVIDENDO.
 *
 * Não existe campo na B3 dizendo que a ENGI11 é uma ON mais quatro PN. Mas o
 * provento é publicado por ISIN, e o da unit é a soma do que as ações dentro
 * dela recebem: ENGI paga 0,10 na ON, 0,10 na PN e 0,50 na unit, logo a unit
 * carrega uma ON e quatro PN. Conferido contra os casos em que as três pontas
 * negociam: com essa composição, o valor de mercado calculado pela unit bate
 * com o calculado classe a classe em 0,4% na Santander e exatamente na Klabin.
 *
 * A mesma tabela responde a segunda pergunta, que é quanto uma classe vale em
 * relação à outra quando só uma delas negocia. A Track&Field paga dez vezes
 * mais na PN do que na ON; tratar as duas como equivalentes multiplicava por
 * oito o valor de mercado da companhia.
 */
const TIPO_DO_ISIN = (isin) => {
  const t = String(isin || '').slice(6);
  if (/^ACNOR/.test(t)) return 'on';
  if (/^ACNP/.test(t)) return 'pn';
  if (/^(UNT|CDAM)/.test(t)) return 'unit';
  return null;
};

const mediana = (v) => {
  const o = [...v].sort((a, b) => a - b);
  return o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2;
};

function composicaoPorProvento(lista) {
  const eventos = new Map();
  for (const d of lista || []) {
    const tipo = TIPO_DO_ISIN(d.assetIssued || d.isinCode);
    const taxa = Number(String(d.rate || '').replace(',', '.'));
    if (!tipo || !Number.isFinite(taxa) || taxa <= 0) continue;
    // Só compara pontas do MESMO evento: mesma aprovação, pagamento e rubrica.
    const chave = `${d.approvedOn}|${d.paymentDate}|${d.label}|${d.relatedTo}`;
    const e = eventos.get(chave) || {};
    // Um mesmo ISIN pode repetir em parcelas; a primeira basta.
    if (e[tipo] === undefined) e[tipo] = taxa;
    eventos.set(chave, e);
  }

  const porUnit = [];
  const razoes = [];
  for (const e of eventos.values()) {
    if (e.on > 0 && e.pn > 0) razoes.push(e.pn / e.on);
    if (e.unit > 0 && e.on > 0 && e.pn > 0) porUnit.push(1 + (e.unit - e.on) / e.pn);
    else if (e.unit > 0 && e.on > 0 && !e.pn) porUnit.push(e.unit / e.on);
  }

  return {
    // Unit inteira e pelo menos duas casas decimais de folga: 4,02 é 4.
    acoesPorUnit: porUnit.length ? Math.round(mediana(porUnit) * 100) / 100 : null,
    razaoPnSobreOn: razoes.length ? Math.round(mediana(razoes) * 1000) / 1000 : null,
    eventosLidos: eventos.size,
  };
}

/** Lê um CSV de dentro do zip da CVM, convertendo de ISO-8859-1. */
function lerDoZip(zip, nomeInterno) {
  const dados = fs.readFileSync(zip);
  let i = 0;
  while (i < dados.length - 4) {
    if (dados.readUInt32LE(i) !== 0x04034b50) { i++; continue; }
    const metodo = dados.readUInt16LE(i + 8);
    const comprimido = dados.readUInt32LE(i + 18);
    const original = dados.readUInt32LE(i + 22);
    const tamNome = dados.readUInt16LE(i + 26);
    const tamExtra = dados.readUInt16LE(i + 28);
    const nome = dados.subarray(i + 30, i + 30 + tamNome).toString('latin1');
    const inicio = i + 30 + tamNome + tamExtra;
    if (nome === nomeInterno) {
      const bruto = dados.subarray(inicio, inicio + comprimido);
      return new TextDecoder('iso-8859-1').decode(metodo === 8 ? zlib.inflateRawSync(bruto) : bruto);
    }
    i = inicio + (comprimido || original || 1);
  }
  return null;
}

function* linhas(csv) {
  const partes = csv.split(/\r?\n/);
  const cabecalho = partes[0].split(';').map((c) => c.trim());
  for (let i = 1; i < partes.length; i++) {
    if (!partes[i]) continue;
    const campos = partes[i].split(';');
    const l = {};
    for (let k = 0; k < cabecalho.length; k++) l[cabecalho[k]] = (campos[k] ?? '').trim();
    yield l;
  }
}

const chaveCnpj = (b) => String(b || '').replace(/\D/g, '').padStart(14, '0');

/** Última linha de composição de capital por CNPJ, na maior versão. */
function tesourariaDaCvm() {
  const porCnpj = new Map();
  for (const arquivo of fs.readdirSync(CACHE)) {
    const m = arquivo.match(/^cvm_(dfp|itr)_(\d{4})\.zip$/);
    if (!m) continue;
    const csv = lerDoZip(path.join(CACHE, arquivo), `${m[1]}_cia_aberta_composicao_capital_${m[2]}.csv`);
    if (!csv) continue;
    for (const l of linhas(csv)) {
      const cnpj = chaveCnpj(l.CNPJ_CIA);
      const versao = Number(l.VERSAO) || 1;
      const atual = porCnpj.get(cnpj);
      // Mais recente vence; na mesma data, a versão maior.
      if (atual && (atual.dt > l.DT_REFER || (atual.dt === l.DT_REFER && atual.versao >= versao))) continue;
      porCnpj.set(cnpj, {
        dt: l.DT_REFER,
        versao,
        // Os campos TOTAL mentem em 35 linhas: sempre somar as pernas.
        emitidas: (Number(l.QT_ACAO_ORDIN_CAP_INTEGR) || 0) + (Number(l.QT_ACAO_PREF_CAP_INTEGR) || 0),
        tesouraria: Math.max(0, (Number(l.QT_ACAO_ORDIN_TESOURO) || 0) + (Number(l.QT_ACAO_PREF_TESOURO) || 0)),
      });
    }
  }
  return porCnpj;
}

async function principal() {
  let catalogo;
  try { catalogo = JSON.parse(fs.readFileSync(path.join(CACHE, 'empresas-b3.json'), 'utf8')); } catch {
    console.error('\n  Falta cache/empresas-b3.json. Rode `npm run empresas` antes.\n');
    process.exit(1);
  }

  console.log('');
  console.log('  Quantidade de ações por emissor');

  const cvm = tesourariaDaCvm();
  console.log(`  composição de capital da CVM: ${cvm.size} CNPJ`);

  const prefixos = [...new Set(catalogo.empresas.map((e) => e.prefixo))].filter(Boolean);
  const porCnpj = new Map(catalogo.empresas.map((e) => [e.prefixo, chaveCnpj(e.cnpj)]));

  const saida = {};
  const avisos = [];
  let feitos = 0;
  let cursor = 0;
  const PARALELO = 6;

  async function trabalhar() {
    while (cursor < prefixos.length) {
      const prefixo = prefixos[cursor++];
      const s = await suplemento(prefixo);
      feitos++;
      if (feitos % 100 === 0) process.stdout.write(`\r  ${feitos}/${prefixos.length}   `);
      if (!s) continue;

      const on = numeroBr(s.numberCommonShares);
      const pn = numeroBr(s.numberPreferredShares);
      const total = numeroBr(s.totalNumberShares) || (on || 0) + (pn || 0);
      if (!total) continue;

      /*
       * A escala da CVM é resolvida contra o número da B3.
       *
       * É a única âncora que existe: se o valor cru da CVM vezes mil chega
       * perto do total da B3, aquela linha estava em milhares. Sem fechar em
       * nenhuma das duas escalas, a tesouraria é descartada em vez de entrar
       * com fator adivinhado.
       */
      const c = cvm.get(porCnpj.get(prefixo));
      let tesouraria = null;
      if (c?.emitidas > 0) {
        const fator = [1, 1000].find((f) => Math.abs((c.emitidas * f) / total - 1) <= 0.05);
        if (fator) {
          const t = c.tesouraria * fator;
          // Tesouraria acima de 15% do capital é erro de digitação, não recompra.
          if (t / total <= 0.15) tesouraria = t;
          else avisos.push(`${prefixo}: tesouraria declarada de ${((t / total) * 100).toFixed(1)}% ignorada`);
        }
      }

      const comp = composicaoPorProvento(s.cashDividends);

      saida[prefixo] = {
        on, pn, total,
        acoesPorUnit: comp.acoesPorUnit,
        razaoPnSobreOn: comp.razaoPnSobreOn,
        tesouraria,
        emCirculacao: tesouraria === null ? total : total - tesouraria,
        loteMinimo: Number(s.roundLot) || null,
        dtTesouraria: tesouraria === null ? null : c.dt,
      };
      await dormir(120);
    }
  }
  await Promise.all(Array.from({ length: PARALELO }, trabalhar));
  process.stdout.write('\r' + ' '.repeat(30) + '\r');

  /*
   * A B3 corta o IP depois de algumas centenas de consultas, e devolve erro de
   * rede em vez de 429. Como "falhou" e "não existe" produzem o mesmo silêncio,
   * uma rodada estrangulada gravaria um arquivo menor sem nenhum sinal, e as
   * empresas perdidas simplesmente ficariam sem valor de mercado na tela.
   *
   * A gravação é a UNIÃO com a rodada anterior, como no coletor de eventos: o
   * que respondeu agora manda, o que não respondeu fica com o número de antes.
   * Se a perda for grande, o script sai com erro em vez de deixar passar.
   */
  let anterior = {};
  try { anterior = JSON.parse(fs.readFileSync(SAIDA, 'utf8')).emissores || {}; } catch { /* primeira rodada */ }

  const herdados = Object.keys(anterior).filter((k) => !saida[k]);
  const uniao = { ...anterior, ...saida };

  if (Object.keys(anterior).length && saida.length !== 0
      && Object.keys(saida).length < Object.keys(anterior).length * 0.9) {
    console.error(`\n  Só ${Object.keys(saida).length} emissores responderam contra ${Object.keys(anterior).length} da rodada anterior.`);
    console.error('  Cheira a bloqueio de IP da B3. O arquivo foi mantido com a união; rode de novo mais tarde.\n');
    fs.writeFileSync(SAIDA, JSON.stringify({
      geradoEm: new Date().toISOString(),
      fonte: 'B3, suplemento do emissor (quantidade) e CVM, composição de capital (tesouraria)',
      rodadaIncompleta: true,
      emissores: uniao,
    }));
    process.exit(1);
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3, suplemento do emissor (quantidade) e CVM, composição de capital (tesouraria)',
    emissores: uniao,
  }));
  if (herdados.length) console.log(`  ${herdados.length} emissores mantidos da rodada anterior (não responderam agora)`);

  const comTesouraria = Object.values(saida).filter((x) => x.tesouraria !== null).length;
  const comUnit = Object.values(saida).filter((x) => x.acoesPorUnit).length;
  const comRazao = Object.values(saida).filter((x) => x.razaoPnSobreOn).length;
  console.log(`  ${Object.keys(saida).length} emissores com quantidade · ${comTesouraria} com tesouraria resolvida`);
  console.log(`  ${comUnit} com composição de unit · ${comRazao} com razão entre classes, tiradas do provento`);
  if (avisos.length) console.log(`  ${avisos.length} avisos: ${avisos.slice(0, 3).join(' · ')}`);
  console.log(`  Gravado em ${path.relative(RAIZ, SAIDA)}`);
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
