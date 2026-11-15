// Histórico longo de balanços (etapa 2 do histórico longo): resultados e balanço desde 2010 (DFP) e
// 2011 (ITR), um arquivo por empresa, para as telas.
//
//   npm run historico:balancos                refaz historico/balancos/ a partir do bruto já lido
//   npm run historico:balancos -- --coletar   antes, relê a CVM de 2010 até hoje (~1 minuto com os zips em cache/)
//
// O bruto é o do próprio coletor do app (scripts/fundamentos.mjs com --saida=cache/historico-balancos.json):
// mesmas contas, mesmo plano de banco e de seguradora, mesma escala conferida. Ele fica separado do
// cache/fundamentos.json, que tem só os anos que o app usa e alimenta o app inteiro.
//
// Daqui, cada empresa passa pelo mesmo consultarFundamentos (trimestre isolado, 4T derivado do anual) e
// pelo mesmo historicoDeIndicadores (margens, ROE, dívida líquida/EBITDA) que montam a ficha. Emenda: do
// primeiro período da ficha em diante vale a própria ficha (cache/fichas.json), igual ao que o app e o
// site mostram hoje; o histórico longo só completa o passado. Na sobreposição os dois concordam em
// 99,85% dos números (conferido em 15/11/2026); o que difere é o lucro do controlador preenchido pela DRE
// individual em 40 empresas de 2020 em diante, que a regra do coletor só aceita quando o histórico
// inteiro prova a igualdade, e com dezesseis anos uma prova velha falha. Por isso a emenda.
//
// Saída: historico/balancos/<PREFIXO>.json e historico/balancos/indice.json (gitignored, no deploy pela
// lista GERADOS_PASTAS do cotacoes-diarias.sh). O `geradoEm` de cada empresa só muda quando os números
// dela mudam: o arquivo fica igual de uma noite para a outra e o deploy não sobe 470 arquivos à toa.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { consultarFundamentos } from '../api/_fundamentos.js';
import { historicoDeIndicadores, multiplosNoTempo } from '../api/_indicadores.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRUTO = path.join(RAIZ, 'cache', 'historico-balancos.json');
const PUBLICO = path.join(RAIZ, 'historico', 'balancos');
const ANO = new Date().getFullYear();
const DESDE = 2010;
const CACHE = path.join(RAIZ, 'cache');
const fin = Number.isFinite;
const somaDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function coletar() {
  console.log(`  lendo a CVM de ${DESDE} a ${ANO} (DFP e ITR) em ${path.relative(RAIZ, BRUTO)}...`);
  execFileSync(process.execPath, ['--max-old-space-size=8192', path.join(RAIZ, 'scripts', 'fundamentos.mjs'), String(DESDE), String(ANO), `--saida=${path.relative(RAIZ, BRUTO)}`], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Seis algarismos significativos em número quebrado (margem, ROE); real inteiro fica como está. */
function enxugar(p) {
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'number') out[k] = Number.isInteger(v) ? v : Number(v.toPrecision(6));
    else if (v !== undefined) out[k] = v;
  }
  return out;
}

/*
 * Quantidade de ações no tempo, para o AVISO da série de múltiplos: a conta continua a do app
 * (`multiplosNoTempo`: valor de mercado de hoje vezes a razão do preço ajustado, isto é, a quantidade
 * de ações de hoje no passado inteiro). Desdobramento e bonificação já entram certos pelo preço
 * ajustado; emissão, recompra e fusão não. Medido em 15/11/2026: das 186 empresas líquidas, 80
 * mudaram a quantidade em mais de 10% só de 2020 para cá (Localiza antes da Unidas, Cosan, Azzas).
 *
 * Fontes: a composição do capital da DFP e do ITR (2020 em diante, total menos tesouraria) e, antes,
 * o capital integralizado do formulário de referência por data de aprovação. A aprovação pode vir
 * antes do efeito: o BB aprovou o desdobramento em abril de 2023 e ele entrou no preço em abril de
 * 2024, e por um ano a contagem sairia o dobro. Mudança de contagem que bate com um fator de evento
 * do preço até 400 dias depois passa a valer na data ex. A escala (a CVM mistura unidade e milhar)
 * é a mais perto da quantidade de hoje da B3 trazida para a época pelo fator do preço ajustado.
 */
function csvDoZip(zip, nome) {
  try { return execFileSync('unzip', ['-p', zip, nome], { maxBuffer: 1 << 27, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1'); } catch { return null; }
}
function tabela(texto) {
  const [cab, ...linhas] = texto.split(/\r?\n/);
  const i = Object.fromEntries(cab.split(';').map((n, k) => [n, k]));
  return { i, linhas: linhas.map((l) => l.split(';')).filter((c) => c.length > 4) };
}
const chaveCnpj = (v) => String(v || '').replace(/\D/g, '').padStart(14, '0');
function contagensDaCvm() {
  const composicao = new Map();
  for (const doc of ['dfp', 'itr']) for (let a = 2020; a <= ANO; a++) {
    const t = csvDoZip(path.join(CACHE, `cvm_${doc}_${a}.zip`), `${doc}_cia_aberta_composicao_capital_${a}.csv`);
    if (!t) continue;
    const { i, linhas } = tabela(t);
    for (const c of linhas) {
      const total = Number(c[i.QT_ACAO_TOTAL_CAP_INTEGR]);
      if (!(total > 0)) continue;
      const m = composicao.get(chaveCnpj(c[i.CNPJ_CIA])) || composicao.set(chaveCnpj(c[i.CNPJ_CIA]), new Map()).get(chaveCnpj(c[i.CNPJ_CIA]));
      const v = Number(c[i.VERSAO]) || 1;
      const atual = m.get(c[i.DT_REFER]);
      if (!atual || v >= atual.v) m.set(c[i.DT_REFER], { v, total, tesouro: Number(c[i.QT_ACAO_TOTAL_TESOURO]) || 0 });
    }
  }
  const formulario = new Map();
  for (let a = DESDE; a <= ANO; a++) {
    const t = csvDoZip(path.join(CACHE, `cvm_fre_${a}.zip`), `fre_cia_aberta_capital_social_${a}.csv`);
    if (!t) continue;
    const { i, linhas } = tabela(t);
    for (const c of linhas) {
      if (c[i.Tipo_Capital] !== 'Capital Integralizado') continue;
      const data = c[i.Data_Autorizacao_Aprovacao];
      const total = Number(c[i.Quantidade_Total_Acoes]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !(total > 0)) continue;
      const cnpj = chaveCnpj(c[i.CNPJ_Companhia]);
      const m = formulario.get(cnpj) || formulario.set(cnpj, new Map()).get(cnpj);
      const ref = c[i.Data_Referencia]; const v = Number(c[i.Versao]) || 1;
      const atual = m.get(data);
      if (!atual || ref > atual.ref || (ref === atual.ref && v >= atual.v)) m.set(data, { total, ref, v });
    }
  }
  return { composicao, formulario };
}

/** [[data, ações na data / ações de hoje], ...] na escala de ações de hoje; null sem contagem. */
function acoesNoTempo(cnpj, preco, acoesHoje, cvm) {
  if (!cnpj || !preco || !(acoesHoje > 0)) return null;
  const { d, b, c } = preco;
  const fatorEm = (data) => {
    let lo = 0; let hi = d.length - 1; let k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] >= data) { k = m; hi = m - 1; } else lo = m + 1; }
    for (; k >= 0 && k < d.length && d[k] <= somaDias(data, 20); k++) if (b[k] > 0 && c[k] > 0) return c[k] / b[k];
    return null;
  };
  // Eventos do preço: onde a razão ajustado/bruto muda de patamar (data ex e fator de quantidade).
  const eventos = [];
  let anterior = null;
  for (let k = 0; k < d.length; k++) {
    if (!(b[k] > 0 && c[k] > 0)) continue;
    const f = c[k] / b[k];
    if (anterior && Math.abs(Math.log(f / anterior.f)) > 0.01) eventos.push({ ex: d[k], q: f / anterior.f });
    anterior = { f };
  }
  const escala = (n, data) => {
    const f = fatorEm(data);
    if (!f) return null;
    const esperado = acoesHoje * f;
    const s = [1, 1000, 1 / 1000].sort((x, y) => Math.abs(Math.log((n * x) / esperado)) - Math.abs(Math.log((n * y) / esperado)))[0];
    return { s, f };
  };
  const pontos = [];
  const comp = [...(cvm.composicao.get(cnpj) || new Map()).entries()].sort();
  const primeiraComp = comp[0]?.[0] || '9999';
  // Formulário só antes da composição; mudança que é desdobramento passa a valer na data ex.
  let previo = null;
  for (const [aprovacao, x] of [...(cvm.formulario.get(cnpj) || new Map()).entries()].sort()) {
    let data = aprovacao;
    if (previo) {
      const q = x.total / previo;
      const ev = eventos.find((e) => e.ex >= somaDias(aprovacao, -30) && e.ex <= somaDias(aprovacao, 400) && Math.abs(Math.log(e.q / q)) < 0.03);
      if (ev) data = ev.ex;
    }
    previo = x.total;
    if (data >= primeiraComp) continue;
    const e = escala(x.total, data);
    if (e) pontos.push({ data, ajustada: (x.total * e.s) / e.f, total: true });
  }
  for (const [data, x] of comp) {
    const e = escala(x.total, data);
    if (e) pontos.push({ data, ajustada: ((x.total - x.tesouro) * e.s) / e.f, totalAjustado: (x.total * e.s) / e.f });
  }
  pontos.sort((p, q) => (p.data < q.data ? -1 : 1));
  const ultimo = pontos[pontos.length - 1];
  if (!ultimo || ultimo.total) return null;
  // O formulário não tem tesouraria: a razão dele é contra o TOTAL de hoje.
  for (const p of pontos) p.r = p.total ? p.ajustada / ultimo.totalAjustado : p.ajustada / ultimo.ajustada;
  /*
   * Dois ruídos medidos, que saem antes de virar aviso: o ponto isolado que foge dos dois vizinhos
   * (o BB de 2015 dez vezes abaixo, erro de digitação no formulário) e o salto que é o fator de um
   * evento do preço até 400 dias dali (a Magalu no ITR de set/2020, já com o desdobramento de out/2020
   * na contagem e ainda não no preço).
   */
  const fora = new Set();
  const lnr = (a, b) => Math.log(a / b);
  for (let k = 0; k < pontos.length - 1; k++) {
    const p = pontos[k]; const prox = pontos[k + 1];
    const salto = lnr(prox.r, p.r);
    if (Math.abs(salto) < 0.1) continue;
    const ant = pontos[k - 1];
    // Emissão que se desfaz no trimestre seguinte não existe: 15% fora com os vizinhos concordando é ruído.
    if (ant && Math.abs(lnr(p.r, ant.r)) > Math.log(1.15) && Math.abs(lnr(prox.r, ant.r)) < 0.05) { fora.add(p); continue; }
    const perto = eventos.some((e) => Math.abs((Date.parse(e.ex) - Date.parse(p.data)) / 864e5) <= 400
      && (Math.abs(Math.log(e.q) - salto) < 0.05 || Math.abs(Math.log(e.q) + salto) < 0.05));
    if (perto) fora.add(p);
  }
  const saida = [];
  for (const p of pontos) {
    if (fora.has(p)) continue;
    const r = p.r;
    if (!(r > 0.05 && r < 20)) continue;
    const anteriorR = saida[saida.length - 1]?.[1];
    if (anteriorR == null || Math.abs(Math.log(r / anteriorR)) > 0.01) saida.push([p.data, Number(r.toFixed(3))]);
  }
  return saida.length ? saida : null;
}

/** Os múltiplos do mês como o app calcula, desde 2011, com o trimestre que sequestra o lucro de 12 meses. */
function multiplosLongos(fundamentos, linha, dataPreco, preco) {
  if (!fundamentos?.encontrado || !preco || !(linha?.valorDeMercado > 0)) return null;
  const mt = multiplosNoTempo({
    fundamentos,
    mercadoHoje: { valorDeMercado: linha.valorDeMercado, precoEm: dataPreco, financeira: !!linha.financeira },
    precoAjustado: { d: preco.d, c: preco.c },
    proventos: null,
    anos: ANO - DESDE + 1,
    comDistorcao: true,
  });
  // Os meses antes da primeira demonstração publicável não têm múltiplo nenhum: saem.
  const k0 = mt.datas.findIndex((_, k) => mt.pl[k] != null || mt.pvp[k] != null || mt.evEbitda[k] != null);
  if (k0 < 0) return null;
  const corte = (v) => v.slice(k0);
  // Média harmônica, banda e percentil da série inteira, pela mesma `estatisticas` da ficha (o P/L só
  // com os meses na base de lucro de hoje). Sem proventos antes de 2020, o DY fica de fora.
  const { pl, pvp, evEbitda } = mt.estatisticas;
  return { d: corte(mt.datas), pl: corte(mt.pl), pvp: corte(mt.pvp), evEbitda: corte(mt.evEbitda), basePl: corte(mt.basePl), distorcaoPl: corte(mt.distorcaoPl), estatisticas: { pl, pvp, evEbitda } };
}

/** O que vem antes do primeiro período da ficha sai do histórico longo; dali em diante, a ficha. */
function emendar(longos, daFicha) {
  const ficha = Array.isArray(daFicha) ? daFicha : [];
  const corte = ficha.length ? ficha[0].fim : null;
  const antes = (longos || []).filter((p) => p?.fim && (!corte || p.fim < corte));
  return { lista: [...antes, ...ficha].map(enxugar), emenda: corte, doLongo: antes.length };
}

async function principal() {
  const inicio = Date.now();
  if (process.argv.includes('--coletar') || !fs.existsSync(BRUTO)) {
    // A CVM fora do ar não derruba nada: o coletor grava por cima só no fim, e fica o bruto anterior.
    try { coletar(); } catch (e) {
      if (!fs.existsSync(BRUTO)) throw e;
      console.error(`  aviso: a releitura da CVM falhou (${e.message.split('\n')[0]}); segue o bruto de ${fs.statSync(BRUTO).mtime.toISOString().slice(0, 10)}`);
    }
  }
  const bruto = JSON.parse(fs.readFileSync(BRUTO, 'utf8'));
  const fichas = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'fichas.json'), 'utf8'));
  const universo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'universo.json'), 'utf8'));
  // Preço longo (scripts/historico-precos.mjs), o mesmo ajuste por evento da base do app de 2020 em diante.
  const precos = JSON.parse(fs.readFileSync(path.join(CACHE, 'historico-precos.json'), 'utf8'));
  const precoDe = (ticker) => {
    const s = precos.series?.[ticker];
    return s?.c?.length ? { d: precos.datas.slice(s.i, s.i + s.c.length), b: s.b, c: s.c } : null;
  };
  const catalogo = JSON.parse(fs.readFileSync(path.join(CACHE, 'empresas-b3.json'), 'utf8'));
  const cnpjDe = {};
  for (const e of catalogo.empresas || []) if (e.cnpj && e.prefixo) cnpjDe[e.prefixo] = chaveCnpj(e.cnpj);
  const cvm = contagensDaCvm();
  let comMultiplos = 0; let comAcoes = 0;

  // Pastas de troca em cache/, fora de historico/: carga que cai no meio não pode ir no deploy.
  const nova = path.join(RAIZ, 'cache', '.historico-balancos-nova');
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  const agora = new Date().toISOString();
  const indice = {};
  let bytes = 0; let iguais = 0; let semLongo = 0;
  const prefixos = Object.keys(fichas).filter((p) => fichas[p]?.historico);
  for (const prefixo of prefixos) {
    const ficha = fichas[prefixo].historico;
    const financeira = !!universo.empresas?.[prefixo]?.financeira;
    const fundamentos = bruto.empresas?.[prefixo] ? await consultarFundamentos(prefixo, { base: bruto }) : null;
    // Payout dos exercícios antigos só pela DVA: os proventos da base começam em 2020.
    const longo = fundamentos?.encontrado ? historicoDeIndicadores(fundamentos, { financeira }) : { anual: [], trimestral: [] };
    if (!fundamentos?.encontrado) semLongo += 1;
    const anual = emendar(longo.anual, ficha.anual);
    const trimestral = emendar(longo.trimestral, ficha.trimestral);
    if (!anual.lista.length && !trimestral.lista.length) continue;
    const linha = universo.empresas?.[prefixo];
    const preco = linha?.ticker ? precoDe(linha.ticker) : null;
    const multiplos = multiplosLongos(fundamentos, linha, universo.dataPreco, preco);
    if (multiplos) {
      multiplos.acoes = acoesNoTempo(cnpjDe[prefixo], preco, linha.acoes, cvm);
      comMultiplos += 1;
      if (multiplos.acoes) comAcoes += 1;
    }
    const corpo = {
      prefixo,
      periodo: {
        anual: anual.lista.length ? { de: anual.lista[0].fim, ate: anual.lista[anual.lista.length - 1].fim } : null,
        trimestral: trimestral.lista.length ? { de: trimestral.lista[0].fim, ate: trimestral.lista[trimestral.lista.length - 1].fim } : null,
      },
      // Primeiro período que vem da ficha (o que o app mostra hoje); antes dele, o histórico longo.
      emenda: { anual: anual.emenda, trimestral: trimestral.emenda },
      financeira,
      anual: anual.lista,
      trimestral: trimestral.lista,
      // Mês a mês desde 2011 (ver multiplosLongos e acoesNoTempo); null sem preço ou sem valor de mercado.
      multiplos,
    };
    // Mesmos números da noite anterior: fica o geradoEm (e o arquivo) de antes.
    let geradoEm = agora;
    const anterior = path.join(PUBLICO, `${prefixo}.json`);
    if (fs.existsSync(anterior)) {
      try {
        const { geradoEm: g, ...resto } = JSON.parse(fs.readFileSync(anterior, 'utf8'));
        if (JSON.stringify(resto) === JSON.stringify(corpo)) { geradoEm = g; iguais += 1; }
      } catch { /* arquivo velho ilegível: grava o novo */ }
    }
    const texto = JSON.stringify({ geradoEm, ...corpo });
    fs.writeFileSync(path.join(nova, `${prefixo}.json`), texto);
    bytes += texto.length;
    indice[prefixo] = { geradoEm, ...corpo.periodo, emenda: corpo.emenda, doLongo: { anual: anual.doLongo, trimestral: trimestral.doLongo } };
  }
  fs.writeFileSync(path.join(nova, 'indice.json'), JSON.stringify({ geradoEm: agora, fonte: bruto.fonte, brutoGeradoEm: bruto.geradoEm, empresas: indice }));
  // Troca no fim: carga que cai no meio deixa a pasta da noite anterior inteira.
  const velha = path.join(RAIZ, 'cache', '.historico-balancos-velha');
  fs.rmSync(velha, { recursive: true, force: true });
  if (fs.existsSync(PUBLICO)) fs.renameSync(PUBLICO, velha);
  fs.renameSync(nova, PUBLICO);
  fs.rmSync(velha, { recursive: true, force: true });

  const lista = Object.values(indice);
  const desde = (campo, ano) => lista.filter((x) => x[campo]?.de && x[campo].de <= `${ano}-12-31`).length;
  console.log(`\n  Balanços por empresa: ${lista.length} em ${path.relative(RAIZ, PUBLICO)} (${(bytes / 1e6).toFixed(1)} MB), ${iguais} iguais à noite anterior, ${semLongo} sem histórico longo`);
  console.log(`  anual desde 2010: ${desde('anual', 2010)} · desde 2015: ${desde('anual', 2015)} · trimestral desde 2011: ${desde('trimestral', 2011)}`);
  console.log(`  múltiplos mês a mês: ${comMultiplos} empresas, ${comAcoes} com a quantidade de ações no tempo`);
  console.log(`  bruto de ${bruto.geradoEm?.slice(0, 10)} · ${((Date.now() - inicio) / 1000).toFixed(0)} s\n`);
}

principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
