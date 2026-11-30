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
import { contagensDaCvm, acoesNoTempo, ANTECESSOR_COM_OUTRO_CNPJ, chaveCnpj } from './_acoes-no-tempo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRUTO = path.join(RAIZ, 'cache', 'historico-balancos.json');
const PUBLICO = path.join(RAIZ, 'historico', 'balancos');
const ANO = new Date().getFullYear();
const DESDE = 2010;
const CACHE = path.join(RAIZ, 'cache');

/*
 * BDR cuja companhia entrega demonstração à CVM (Inter, Aura, JBS N.V.): a ficha não tem o histórico deles, e o arquivo sai
 * inteiro do bruto. Prefixo de BDR cruza com o de companhia daqui, então vale só com o CNPJ desta tabela, conferido à mão
 * em 30/11/2026. `desde`: antes disso a companhia era a casca sem operação (JBS N.V.). `semPlanoIndustrial`: banco que
 * preencheu o plano de indústria (Inter até 2023): a "receita" de lá é a de tarifas, e só lucro e balanço servem.
 * `semResultado`: trimestre da troca de plano do Inter em 2024 (o 2T24 saiu com 1/3 da receita, e o 4T24, derivado, com o dobro).
 * Sem múltiplos: o do BDR passa pela paridade e mora em historico/bdrs/.
 */
export const BDRS_DA_CVM = {
  INBR: { bdr: 'INBR34', cnpj: '42737954000121', financeira: true, semPlanoIndustrial: true, semResultado: ['2024-06-30', '2024-12-31'] },
  AURA: { bdr: 'AURA33', cnpj: '07857093000114', financeira: false },
  JBSS: { bdr: 'JBSS32', cnpj: '49115815000105', financeira: false, desde: '2025-06-01' },
};
const DO_RESULTADO = ['receita', 'receitaBruta', 'custo', 'lucroBruto', 'despesasVendas', 'despesasGerais', 'ebit', 'resultadoFinanceiro', 'depreciacaoAmortizacao', 'margemBruta', 'margemEbit', 'margemLiquida'];
export async function balancoDoBdr(prefixo, bruto) {
  const c = BDRS_DA_CVM[prefixo]; const cru = bruto.empresas?.[prefixo];
  if (!c || !cru || String(cru.cnpj).padStart(14, '0') !== c.cnpj) return null;
  const periodos = cru.periodos.filter((p) => p.inicio < p.fim && (!c.desde || p.fim >= c.desde));
  const f = await consultarFundamentos(prefixo, { base: { ...bruto, empresas: { [prefixo]: { ...cru, periodos } } } });
  if (!f?.encontrado) return null;
  const h = historicoDeIndicadores(f, { financeira: c.financeira });
  const limpar = (p) => {
    const trocou = p.mesesDoFluxo !== 12 && c.semResultado?.includes(p.fim);
    if (!trocou && (!c.semPlanoIndustrial || (p.plano && p.plano !== 'industrial'))) return p;
    const x = { ...p, motivosDescarte: { ...(p.motivosDescarte || {}) } };
    for (const k of DO_RESULTADO) if (x[k] != null) { x[k] = null; x.motivosDescarte[k] = trocou ? 'a companhia trocou de plano de contas no ano, e o trimestre não fecha com os vizinhos' : 'a companhia preencheu o plano de contas de indústria, e a linha não é comparável'; }
    return x;
  };
  return { anual: h.anual.map(limpar).map(enxugar), trimestral: h.trimestral.map(limpar).map(enxugar), financeira: c.financeira };
}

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
 * Os múltiplos do mês como o app calcula, desde 2011, com o trimestre que sequestra o lucro de 12 meses
 * e a quantidade de ações da época (`acoes`, scripts/_acoes-no-tempo.mjs, a mesma série do universo).
 */
function multiplosLongos(fundamentos, linha, dataPreco, preco, acoes) {
  if (!fundamentos?.encontrado || !preco || !(linha?.valorDeMercado > 0)) return null;
  const mt = multiplosNoTempo({
    fundamentos,
    mercadoHoje: { valorDeMercado: linha.valorDeMercado, precoEm: dataPreco, financeira: !!linha.financeira },
    precoAjustado: { d: preco.d, c: preco.c },
    proventos: null,
    anos: ANO - DESDE + 1,
    comDistorcao: true,
    acoes,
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
  const cvm = contagensDaCvm({ cache: CACHE, desde: DESDE, ate: ANO });
  let comMultiplos = 0; let comAcoes = 0;

  // Pastas de troca em cache/, fora de historico/: carga que cai no meio não pode ir no deploy.
  const nova = path.join(RAIZ, 'cache', '.historico-balancos-nova');
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  const agora = new Date().toISOString();
  const indice = {};
  let bytes = 0; let iguais = 0; let semLongo = 0;
  const gravar = async (prefixo, corpo, doLongo) => {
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
    indice[prefixo] = { geradoEm, ...corpo.periodo, emenda: corpo.emenda, doLongo };
  };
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
    // Quantidade de ações no tempo, a MESMA conta do universo (lá com o preço de 2020 em diante).
    const acoes = preco ? acoesNoTempo({
      cnpj: cnpjDe[prefixo], preco, acoesHoje: linha?.acoes, cvm, ref: linha?.dataPreco || universo.dataPreco,
      antecessor: ANTECESSOR_COM_OUTRO_CNPJ[linha?.ticker] || null,
    }) : null;
    const multiplos = multiplosLongos(fundamentos, linha, universo.dataPreco, preco, acoes);
    if (multiplos) {
      // A série que fez o valor de mercado de cada mês, para a tela dizer onde a quantidade mudou.
      multiplos.acoes = acoes;
      comMultiplos += 1;
      if (multiplos.acoes) comAcoes += 1;
    }
    await gravar(prefixo, {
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
      // Mês a mês desde 2011, com a quantidade de ações da época (ver multiplosLongos); null sem preço ou sem valor de mercado.
      multiplos,
    }, { anual: anual.doLongo, trimestral: trimestral.doLongo });
  }
  for (const prefixo of Object.keys(BDRS_DA_CVM)) {
    if (indice[prefixo]) continue;
    const b = await balancoDoBdr(prefixo, bruto);
    if (!b) { console.error(`  aviso: ${BDRS_DA_CVM[prefixo].bdr} sem balanço na CVM (CNPJ não confere ou sem períodos)`); continue; }
    const faixa = (l) => (l.length ? { de: l[0].fim, ate: l[l.length - 1].fim } : null);
    await gravar(prefixo, {
      prefixo, periodo: { anual: faixa(b.anual), trimestral: faixa(b.trimestral) }, emenda: { anual: null, trimestral: null },
      financeira: b.financeira, bdr: BDRS_DA_CVM[prefixo].bdr, anual: b.anual, trimestral: b.trimestral, multiplos: null,
    }, { anual: b.anual.length, trimestral: b.trimestral.length });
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
