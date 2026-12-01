// Brazil Wealth · gerador da Carta Macro (`/api/bw`).
//
// O caminho de uma edição:
//   1. criar     fotografa o painel macro (os números ficam congelados na edição)
//                e traz da edição anterior o texto, os scores e a alocação
//   2. insumos   transcrição do comitê (.docx ou .txt) e notas da rodada
//   3. propor    o modelo lê a transcrição e PROPÕE scores e projeções BW
//   4. decisoes  gente confirma scores, projeções e cola a tabela do motor
//   5. redigir   o modelo escreve cada grupo de seções (chamadas em paralelo)
//   6. revisar   cada número é conferido (api/_bw-verificar.js); texto editável
//   7. publicar  só com zero bloqueio e todo item "revisar" confirmado
//
// Gravação: linhas `bw:carta:<AAAA-MM>` (a edição) e `bw:carta:<AAAA-MM>:<grupo>`
// (o texto de cada grupo, numa linha própria para as redações paralelas não
// disputarem a mesma versão). Local: data/bw.json. A área `bw` nasce fechada.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { lerRegistros, lerRegistro, gravarRegistro } from './_bw-registros.js';
import { barrarArea } from './_permissoes.js';
import { lerPainel } from './_bw.js';
import { chamarClaude, pesquisarNaWeb, temChave, MODELO, MODELO_REDACAO } from './_claude.js';
import { catalogoDoPainel, catalogoEmTexto } from './_bw-fatos.js';
import { verificarCarta, normalizar, extrairNumeros, verificarVoz, checarScores, distribuicaoDeScores } from './_bw-verificar.js';
import { pesosPublicaveis, variacoes, agregados, agregadosAnteriores, RENDA_VARIAVEL_TOTAL, POLITICA_VIGENTE, classesDa, bandasDa, politicaDaEdicao } from './_bw-motor.js';
import { politicaDoMes } from './_saa.js';
import { scoreMaximo } from '../app/js/bw-classes.js';
import { contextPackDaCarta, conferirContextPack, efeitoCruzado, fraseDoEfeitoCruzado } from './_bw-contexto.js';
import {
  REGRAS, CLASSES, CLASSES_10, PERFIS, GRUPOS, faixaDoScore,
  ESQUEMA_PROPOSTA, ESQUEMA_SECOES, ESQUEMA_IMPORTACAO, promptProposta, promptSecoes, promptImportacao, DEFINICOES_CLASSES,
  SISTEMA_LEVANTAMENTO, promptLevantamento, promptCorrecao, cardapioEmTexto, SECOES_FLEXIVEIS,
} from './_bw-prompts.js';
import { cardapioDeSeries, conferirGrafico } from '../app/js/bw-series.js';
import { regrasVigentes } from './_bw-regras.js';
import { perguntar, contextoDaCarta, validarAcaoCarta, trocarTrecho, PREVISAO_ASSISTENTE_USD } from './_bw-assistente.js';

// Esforço médio por decisão do dono (04/11/2026): no alto, ~70% da saída era raciocínio e uma
// rodada de teste custou ~US$ 2,50. A conferência de números não depende do esforço: erro a mais
// aparece em vermelho, não passa. PRISMA_BW_ESFORCO troca sem deploy de código.
const ESFORCO = process.env.PRISMA_BW_ESFORCO || 'low';
// Teto de gasto por edição: passou disso, nenhuma chamada paga sai (dono, 04/11/2026: até US$ 4).
const tetoUsd = () => Number(process.env.PRISMA_BW_TETO_USD || 5);
// Previsão conservadora do custo de cada chamada (medida em 04/11/2026), somada ao gasto antes de
// chamar: a trava recusa o que PASSARIA do teto, não só o que já passou.
export const PREVISAO_USD = { pesquisa: 0.6, proposta: 1.0, redacao: 0.9, correcao: 0.1 };
const erro = (status, message) => Object.assign(new Error(message), { status });
const fin = Number.isFinite;
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeDoMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;

// ------------------------------------------------------------------ pauta da edição

const texto = (t, max = 400) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max);
/**
 * Pauta saneada: só as quatro seções flexíveis, de uma a quatro subseções cada, e gráfico só com
 * série que o painel desta edição TEM (o resto sai, com o motivo em `recusados`). A especial
 * tem de ter título e ao menos uma subseção, senão vira null. Vale para a pauta do modelo e para
 * a editada na tela.
 */
export function sanearPauta(pauta, painel) {
  if (!pauta || typeof pauta !== 'object') return null;
  const recusados = [];
  const subsecoes = (lista, max, onde) => (Array.isArray(lista) ? lista : []).map((x) => ({
    titulo: texto(x?.titulo, 90), foco: texto(x?.foco, 400),
    graficos: (Array.isArray(x?.graficos) ? x.graficos : []).map((g) => { const r = conferirGrafico(g, painel); if (r.recusa) recusados.push(`${onde} · ${texto(x?.titulo, 60)}: ${r.recusa}`); return r.recusa ? null : r; }).filter(Boolean).slice(0, max),
  })).filter((x) => x.titulo).slice(0, 4);
  const secoes = SECOES_FLEXIVEIS.map((secao) => ({ secao, subsecoes: subsecoes((pauta.secoes || []).find((x) => x?.secao === secao)?.subsecoes, 2, secao) })).filter((x) => x.subsecoes.length);
  const e = pauta.especial;
  const especial = e && texto(e.titulo) && Array.isArray(e.subsecoes) && e.subsecoes.length
    ? { titulo: texto(e.titulo, 120), sobretitulo: texto(e.sobretitulo || e.titulo, 40), porque: texto(e.porque, 600), subsecoes: subsecoes(e.subsecoes, 3, 'especial') }
    : null;
  return { leitura: texto(pauta.leitura, 800), secoes, especial: especial?.subsecoes.length ? especial : null, recusados, em: new Date().toISOString() };
}

/** Instrução da casa para a carta (tela Regras): vai no fim da tarefa, fora do bloco em cache. */
async function instrucaoDaCarta() {
  const t = String((await regrasVigentes()).instrucoes?.carta || '').trim();
  return t ? `\n\nINSTRUÇÕES DA CASA (editáveis em Regras)\n${t}` : '';
}

/** Grupo opcional (a especial) só conta quando a pauta da edição o pede. */
const grupoAtivo = (g, carta) => !GRUPOS[g].opcional || Boolean(carta?.pauta?.especial);

// ------------------------------------------------------------------ gravação (api/_bw-registros.js)

const idDaCarta = (mes) => `bw:carta:${mes}`;
// Cada chamada paga fica registrada na edição, para a tela mostrar quanto a carta custou.
async function gastoDaEdicao(mes, carta) {
  let total = (carta.custos || []).reduce((a, x) => a + (x.usd || 0), 0);
  for (const g of Object.keys(GRUPOS)) total += (await lerRegistro(idDoGrupo(mes, g)))?.payload?.custo || 0;
  return total;
}
async function exigirOrcamento(mes, carta, previsto = 0) {
  const gasto = await gastoDaEdicao(mes, carta);
  const teto = tetoUsd();
  if (gasto + previsto > teto) throw erro(402, `Esta edição já custou US$ ${gasto.toFixed(2).replace('.', ',')} e esta etapa pode custar até US$ ${previsto.toFixed(2).replace('.', ',')}, passando do teto de US$ ${teto.toFixed(2).replace('.', ',')}. Nada foi chamado. Ajuste o texto à mão ou peça para subir o teto (PRISMA_BW_TETO_USD).`);
}
const registrarCusto = (c, etapa, r) => { (c.custos ||= []).push({ etapa, modelo: r.modelo || MODELO, usd: Math.round((r.custo || 0) * 10000) / 10000, em: new Date().toISOString() }); };
const idDoGrupo = (mes, grupo) => `bw:carta:${mes}:${grupo}`;

// ------------------------------------------------------------------ transcrição

/**
 * Texto de um .docx sem biblioteca: o arquivo é um zip, o corpo está em
 * word/document.xml, e cada <w:p> é um parágrafo. Exportado para o teste.
 */
export function textoDoDocx(buf) {
  const fimCentral = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fimCentral < 0) throw erro(400, 'O arquivo não é um .docx válido.');
  const total = buf.readUInt16LE(fimCentral + 10);
  let p = buf.readUInt32LE(fimCentral + 16);
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10);
    const tamanho = buf.readUInt32LE(p + 20);
    const nomeTam = buf.readUInt16LE(p + 28);
    const extraTam = buf.readUInt16LE(p + 30);
    const comentTam = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + nomeTam);
    if (nome === 'word/document.xml') {
      const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const bruto = buf.subarray(inicio, inicio + tamanho);
      const xml = (metodo === 8 ? zlib.inflateRawSync(bruto) : bruto).toString('utf8');
      return xml
        .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/\n{3,}/g, '\n\n').trim();
    }
    p += 46 + nomeTam + extraTam + comentTam;
  }
  throw erro(400, 'O .docx não tem o corpo do documento (word/document.xml).');
}

// ------------------------------------------------------------------ alocação do motor

/**
 * Pesos por perfil CALCULADOS pelo motor a partir dos scores (api/_bw-motor.js).
 * Nunca digitados: especificação BW Plataforma, 5.1 e 5.7.
 *
 * A variação é contra os pesos PUBLICADOS na edição anterior, como impressos
 * (`publicadosAntes`), e só na falta deles contra o motor rodado nos scores
 * anteriores. A diferença existe: a carta de setembro/2026 arredondou o perfil
 * Agressivo tirando o centavo de RV Exterior (30,28%) e não de RF Pós (7,21%), e a
 * de outubro imprimiu −0,59 e −1,44 contra esses números impressos. Exportado para o teste.
 *
 * `politicaAntes` é a versão SAA da edição anterior. Quando esta edição estreia uma classe (Fundos
 * Imobiliários em dezembro/2026), a alocação leva `transicao`: que bandas cederam espaço à classe nova, em
 * que perfis, e a frase que a tela, o PDF e o modelo usam para explicar a variação.
 */
export function alocacaoDosScores(classes, politica, publicadosAntes = null, politicaAntes = null) {
  // As classes são as da VERSÃO (10 até novembro/2026, 11 desde a Revisão 2), na ordem dela. Sem versão,
  // erro (classesDa): o padrão antigo virou outra régua quando a vigente passou a ter 11 classes.
  const lista = classesDa(politica);
  const atual = Object.fromEntries((classes || []).map((c) => [c.classe, c.score]));
  const antes = Object.fromEntries((classes || []).map((c) => [c.classe, c.anterior]));
  if (!lista.every((c) => Number.isInteger(atual[c]))) return null;
  const pesos = pesosPublicaveis(atual, politica);
  // Pesos impressos da edição anterior: valem completos nas classes que ELA tinha. A primeira carta de 11
  // classes compara com a de 10, que não tem Fundos Imobiliários: a variação dessa classe sai "nova".
  const tinha = (t, c) => PERFIS.every((p) => fin(t?.[p]?.[c]));
  const completos = (t) => t && lista.filter((c) => c !== 'Fundos Imobiliários').every((c) => tinha(t, c));
  const anteriores = completos(publicadosAntes) ? publicadosAntes
    : lista.every((c) => Number.isInteger(antes[c])) ? pesosPublicaveis(antes, politica) : null;
  const tot = agregados(pesos);
  const totAntes = agregadosAnteriores(anteriores, pesos);
  const transicao = transicaoDaClasseNova({ lista, classes, anteriores, pesos, politica, politicaAntes, tot, totAntes });
  // A política vai gravada com as bandas e as classes: regra editada depois não muda a conta de uma carta já feita.
  return { pesos, anteriores, politica: idDaPolitica(politica), bandas: bandasDa(politica), classes: lista, motor: 'BW Híbrido, liquidez zero', variacoes: anteriores ? variacoes(pesos, anteriores) : null, agregados: tot, agregadosAntes: totAntes, ...(transicao ? { transicao } : {}) };
}

const idDaPolitica = (politica) => (politica && typeof politica === 'object' ? politica.id : politica);

// ------------------------------------------------------------------ classe nova na alocação

const NOVA = 'Fundos Imobiliários';
const juntarLista = (l) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);
const ppBr = (v) => `${v > 0.004 ? '+' : v < -0.004 ? '−' : ''}${Math.abs(v).toFixed(2).replace('.', ',')}`;

/**
 * A Revisão 2 da política de alocação (dezembro/2026) deu aos Fundos Imobiliários bandas tiradas das de
 * RV Conservadora e RV Agressiva no Moderado, no Arrojado e no Agressivo, com a soma dos alvos das três igual à
 * das duas na política anterior; no Conservador a classe entra sem tirar banda de ninguém. Sem explicar, a
 * tabela mostra RV Brasil caindo mais de 5 pp como se fosse decisão do Comitê. Devolve null fora dessa estreia.
 * A frase não cita versão nem nome de política: ela vai para a carta.
 */
function transicaoDaClasseNova({ lista, classes, anteriores, pesos, politica, politicaAntes, tot, totAntes }) {
  if (!lista.includes(NOVA) || !anteriores || !pesos) return null;
  if (PERFIS.some((p) => fin(anteriores[p]?.[NOVA]))) return null;
  const bAgora = bandasDa(politica) || {};
  const bAntes = politicaAntes ? bandasDa(politicaAntes) : null;
  const mudou = (cl, k) => JSON.stringify(bAntes?.[cl]?.[k]) !== JSON.stringify(bAgora?.[cl]?.[k]);
  const porBanda = bAntes ? lista.filter((cl) => cl !== NOVA && PERFIS.some((_, k) => mudou(cl, k))) : [];
  const conhecidas = Boolean(bAntes) && porBanda.length > 0;
  const afetadas = conhecidas ? porBanda : [];
  const perfis = conhecidas ? PERFIS.filter((_, k) => afetadas.some((cl) => mudou(cl, k))) : [];
  const alvo = (b, cl, k) => (fin(b?.[cl]?.[k]?.[1]) ? b[cl][k][1] : 0);
  const mesmaSoma = conhecidas && perfis.length > 0 && perfis.every((p) => {
    const k = PERFIS.indexOf(p);
    const antes = afetadas.reduce((s, cl) => s + alvo(bAntes, cl, k), 0);
    const agora = afetadas.reduce((s, cl) => s + alvo(bAgora, cl, k), 0) + alvo(bAgora, NOVA, k);
    return Math.abs(antes - agora) < 1e-9;
  });
  const aditivos = conhecidas ? PERFIS.filter((p) => !perfis.includes(p) && (pesos[p]?.[NOVA] || 0) > 0) : [];
  const caem = afetadas.filter((cl) => perfis.every((p) => (pesos[p]?.[cl] ?? 0) < (anteriores[p]?.[cl] ?? 0)));
  const semComparacao = Object.keys(tot?.[PERFIS[0]] || {}).filter((n) => !fin(totAntes?.[PERFIS[0]]?.[n]));
  const rvTotal = {};
  for (const p of PERFIS) {
    const v = tot?.[p]?.['Renda variável total'];
    const a = totAntes?.[p]?.['Renda variável total'];
    if (fin(v) && fin(a)) rvTotal[p] = Math.round((v - a) * 100) / 100;
  }
  const linha = new Map((classes || []).map((l) => [l.classe, l]));
  const scoreTxt = (cl) => {
    const l = linha.get(cl);
    if (!l || !fin(l.score)) return cl;
    if (fin(l.anterior) && l.anterior !== l.score) return `${cl} (score de ${l.anterior} para ${l.score})`;
    return fin(l.anterior) ? `${cl} (score ${l.score} mantido)` : `${cl} (score ${l.score})`;
  };
  const semPiora = caem.every((cl) => { const l = linha.get(cl); return !l || !fin(l.anterior) || l.score >= l.anterior; });
  const nosPerfis = (l) => (l.length === 1 ? `no perfil ${l[0]}` : `nos perfis ${juntarLista(l)}`);
  const linhasSem = semComparacao.length === 1 ? `a linha ${semComparacao[0]} não tem comparação` : `as linhas ${juntarLista(semComparacao)} não têm comparação`;
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const frases = [];
  if (conhecidas) {
    frases.push(mesmaSoma
      ? `Entrada dos ${NOVA}: a política de alocação passou a ter a classe com bandas próprias, tiradas das de ${juntarLista(afetadas)} ${nosPerfis(perfis)} (${perfis.length === 1 ? 'nele' : 'em cada um deles'}, a soma dos alvos de ${juntarLista([...afetadas, NOVA])} é a mesma da política anterior).`
      : `Entrada dos ${NOVA}: a política de alocação passou a ter a classe com bandas próprias, e as bandas de ${juntarLista(afetadas)} mudaram ${nosPerfis(perfis)}.`);
    const cauda = semComparacao.length ? `, e ${linhasSem} com a edição anterior.` : '.';
    if (caem.length && semPiora) frases.push(`Por isso ${juntarLista(caem.map(scoreTxt))} ${caem.length === 1 ? 'perde' : 'perdem'} peso nesses perfis sem que a visão sobre ${caem.length === 1 ? 'ela' : 'elas'} tenha piorado${cauda}`);
    else if (caem.length) frases.push(`Por isso parte da queda de peso de ${juntarLista(caem.map(scoreTxt))} nesses perfis vem da troca de bandas, não do score${cauda}`);
    else if (semComparacao.length) frases.push(`${maiuscula(linhasSem)} com a edição anterior.`);
    if (aditivos.length) frases.push(`${aditivos.length === 1 ? `No ${aditivos[0]}` : `Nos perfis ${juntarLista(aditivos)}`}, a classe entra sem tirar banda de outra classe, e o peso dela sai das demais pela normalização.`);
  } else {
    frases.push(`Entrada dos ${NOVA}: a classe estreia nesta edição.`);
    if (semComparacao.length) frases.push(`${maiuscula(linhasSem)} com a edição anterior.`);
  }
  const comRv = PERFIS.filter((p) => p in rvTotal);
  if (comRv.length) frases.push(`Somando as classes de renda variável (${juntarLista(RENDA_VARIAVEL_TOTAL['Renda variável total'])}), a variação contra a edição anterior foi de ${juntarLista(comRv.map((p, i) => `${ppBr(rvTotal[p])}${i === 0 ? ' pp' : ''} no ${p}`))}.`);
  return { classe: NOVA, afetadas, perfis, aditivos, caem, semComparacao, mesmaSoma, rvTotal, frase: frases.join(' ') };
}

export { politicaDaEdicao };
/** Classes de uma edição, na ordem da versão dela. */
export function classesDaCarta(carta) {
  try { return classesDa(politicaDaEdicao(carta)); } catch { return CLASSES_10; }
}
/**
 * Versão de uma edição NOVA, escolhida pelo mês (ESPECIFICACAO-CARTA §2.1): até outubro/2026 a 2026, novembro a
 * 2026-11-04 (a republicada), de dezembro/2026 em diante a vigente das regras (a 2026-12, ou a versão nova que a
 * tela #/bw-regras gravou a partir dela).
 */
export function politicaNova(mes, regras = null) {
  const p = politicaDoMes(mes);
  const editada = regras?.politicaSaa;
  if (p === POLITICA_VIGENTE && editada?.id && editada.id !== POLITICA_VIGENTE && Array.isArray(editada.classes) && editada.classes.length === CLASSES.length) return editada;
  return p;
}

/*
 * Primeira edição com Fundos Imobiliários (dezembro/2026): o score dessa classe não tem anterior e só vale com
 * toque humano na tela (decisão D11): `confirmadoPor` na linha. Proposta do modelo sozinha não basta.
 */
export function fiiConfirmado(carta) {
  const l = (carta?.grade?.classes || []).find((x) => x.classe === 'Fundos Imobiliários');
  // `nova` vem do criar (classe que a carta anterior não tinha) e não se edita pela tela; o `anterior`
  // se edita, então não serve de prova.
  return !l || !l.nova || Boolean(l.confirmadoPor);
}

/*
 * Grades condicionadas (ESPECIFICACAO-CARTA §2.4 e §2.5): scores que mudam SE um evento datado ocorrer. Cada
 * grade guarda só as classes que mudam; o motor calcula os pesos da grade inteira (a principal com as trocas).
 * O Comitê confirma cada uma; passada a data, a tela pede o resultado (materializada ou descartada, com fonte),
 * que vive no Context Pack. A carta publicada não muda.
 */
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const nomeDeGrade = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 60);
export function sanearGrades(grades, carta, { doModelo = false } = {}) {
  const lista = classesDaCarta(carta);
  const antes = new Map((carta?.grades || []).map((g) => [g.nome, g]));
  const vistos = new Set();
  const out = [];
  for (const g of Array.isArray(grades) ? grades : []) {
    const nome = nomeDeGrade(g?.nome);
    if (!nome || vistos.has(nome)) continue;
    vistos.add(nome);
    const pares = Array.isArray(g.scores) ? g.scores.map((x) => [x.classe, x.score]) : Object.entries(g.scores || {});
    const scores = Object.fromEntries(pares.filter(([c, v]) => lista.includes(c) && Number.isFinite(Number(v)))
      .map(([c, v]) => [c, Math.max(0, Math.min(scoreMaximo(c), Math.round(Number(v))))]));
    if (!Object.keys(scores).length) continue;
    const anterior = antes.get(nome) || {};
    out.push({
      nome, evento: String(g.evento || '').trim().slice(0, 300), data: RE_DATA.test(g.data || '') ? g.data : null, scores,
      citacoes: Array.isArray(g.citacoes) ? g.citacoes.map(String).slice(0, 8) : (anterior.citacoes || []),
      // Do modelo, a grade nasce sem confirmação; a da tela traz a do Comitê.
      confirmada: doModelo ? false : Boolean(g.confirmada),
      // O status NÃO vem de quem grava a grade: só a ação grade-status o muda, depois da data e com fonte.
      status: anterior.status || 'pendente',
      ...(anterior.statusFonte ? { statusFonte: anterior.statusFonte } : {}),
      ...(anterior.statusEm ? { statusEm: anterior.statusEm, statusPor: anterior.statusPor || null } : {}),
    });
  }
  return out;
}
/** Pesos por perfil de uma grade: a grade principal com os scores que a grade troca, pelo mesmo motor. */
export function pesosDaGrade(carta, grade) {
  const principal = Object.fromEntries((carta?.grade?.classes || []).map((c) => [c.classe, c.score]));
  const scores = { ...principal, ...(grade?.scores || {}) };
  const lista = classesDaCarta(carta);
  if (!lista.every((c) => Number.isInteger(scores[c]))) return null;
  return pesosPublicaveis(scores, politicaDaEdicao(carta));
}
function recalcularGrades(c) {
  for (const g of c.grades || []) {
    const pesos = g.confirmada ? pesosDaGrade(c, g) : null;
    if (pesos) g.pesos = pesos; else delete g.pesos;
  }
}

// ------------------------------------------------------------------ insumos para o modelo

export function decisoesEmTexto(carta) {
  const num = (v) => (Math.round(v * 100) / 100).toString().replace('.', ',');
  const comSinal = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v))}`;
  const linhas = [`TESE APROVADA PELO COMITÊ: ${carta.tese || '(não definida)'}`, '', 'SCORES CONFIRMADOS. Cada linha traz os ids exatos para a origem "comite".'];
  for (const c of carta.grade?.classes || []) {
    const ids = [`score.${c.classe} = ${c.score}`];
    if (fin(c.anterior)) ids.unshift(`score_anterior.${c.classe} = ${c.anterior}`), ids.push(`score_delta.${c.classe} = ${comSinal(c.score - c.anterior)}`);
    linhas.push(`- ${c.classe}: ${fin(c.anterior) ? `${c.anterior} -> ` : ''}${c.score} (${faixaDoScore(c.score, c.classe)})${c.justificativa ? `. Por quê: ${c.justificativa}` : ''}`, `  ids: ${ids.join(' | ')}`);
  }
  if (carta.alocacao?.confirmada) {
    linhas.push('', 'ALOCAÇÃO POR PERFIL calculada pelo motor BW (cliente Híbrido, liquidez zero, R$ 1 MM), em % do patrimônio. A variação é em pp contra a alocação da edição anterior: os pesos que ela publicou (a conta que o leitor refaz na tabela) ou, sem eles, o motor rodado nos scores anteriores. Ids exatos:');
    for (const p of PERFIS) {
      for (const c of classesDaCarta(carta)) {
        const v = carta.alocacao.pesos[p][c];
        const a = carta.alocacao.anteriores?.[p]?.[c];
        linhas.push(`- alocacao.${p}.${c} = ${num(v)}${fin(a) ? ` | alocacao_delta.${p}.${c} = ${comSinal(v - a)}` : ''}`);
      }
    }
    for (const p of PERFIS) {
      for (const [nome, v] of Object.entries(carta.alocacao.agregados?.[p] || {})) {
        const a = carta.alocacao.agregadosAntes?.[p]?.[nome];
        linhas.push(`- alocacao.${p}.${nome} = ${num(v)}${fin(a) ? ` | alocacao_delta.${p}.${nome} = ${comSinal(v - a)}` : ''}`);
      }
    }
    if (!carta.alocacao.anteriores) linhas.push('(sem alocação anterior: não há variação contra o mês passado)');
    const novas = classesDaCarta(carta).filter((c) => carta.alocacao.anteriores && !fin(carta.alocacao.anteriores?.[PERFIS[0]]?.[c]));
    if (novas.length) linhas.push(`(classe nova nesta edição, sem variação contra o mês passado: ${novas.join(', ')})`);
    const tr = carta.alocacao.transicao;
    if (tr?.frase) {
      const partes = [`PRIMEIRA EDIÇÃO COM ${tr.classe.toUpperCase()}: o fato está em efeitoCruzado, abaixo. Na seção de alocação, diga em uma ou duas frases, antes de comentar as variações, ${tr.afetadas?.length ? (tr.mesmaSoma ? `que a classe ganhou bandas próprias, tiradas das de ${juntarLista(tr.afetadas)}` : `que a classe ganhou bandas próprias e que as bandas de ${juntarLista(tr.afetadas)} mudaram`) : 'que a classe estreia nesta edição'}.`];
      if (tr.caem?.length) partes.push(`Nunca apresente a queda de peso de ${juntarLista(tr.caem)} como decisão do Comitê.`);
      if (tr.semComparacao?.length) partes.push(tr.semComparacao.length === 1 ? `A linha ${tr.semComparacao[0]} não tem variação nesta edição: não calcule uma.` : `As linhas ${juntarLista(tr.semComparacao)} não têm variação nesta edição: não calcule nenhuma.`);
      if (Object.keys(tr.rvTotal || {}).length) partes.push('Para o efeito em renda variável, use os ids alocacao_delta.<perfil>.Renda variável total.');
      partes.push('Não cite o nome nem o id da política de alocação.');
      linhas.push(`(${partes.join(' ')})`);
    }
    const grades = (carta.grades || []).filter((g) => g.confirmada && g.pesos);
    if (grades.length) {
      linhas.push('', 'GRADES CONDICIONADAS APROVADAS PELO COMITÊ (scores que mudam SE o evento ocorrer; a grade principal acima vale até lá). Ids exatos:');
      for (const g of grades) {
        linhas.push(`- grade.${g.nome}.evento: ${g.evento || '(sem descrição)'}`, `- grade.${g.nome}.data: ${g.data || '(sem data)'}${g.status && g.status !== 'pendente' ? ` · status: ${g.status}` : ''}`);
        for (const [c, v] of Object.entries(g.scores)) linhas.push(`- grade.${g.nome}.score.${c} = ${v}`);
        for (const p of PERFIS) for (const c of classesDaCarta(carta)) if (fin(g.pesos?.[p]?.[c]) && g.pesos[p][c] !== carta.alocacao.pesos[p][c]) linhas.push(`- grade.${g.nome}.alocacao.${p}.${c} = ${num(g.pesos[p][c])}`);
      }
    }
    const cruz = fraseDoEfeitoCruzado(efeitoCruzado(carta), carta);
    if (cruz) linhas.push('', `efeitoCruzado: ${cruz}`);
  } else {
    linhas.push('', 'ALOCAÇÃO DO MOTOR: ainda não confirmada.');
  }
  if (carta.projecoes?.length) {
    linhas.push('', 'PROJEÇÕES BW CONFIRMADAS. Ids exatos:');
    for (const p of carta.projecoes) linhas.push(`- projecao.${p.indicador}.${p.ano} = ${num(p.valor)}`);
  }
  return linhas.join('\n');
}

/** Os fatos da pesquisa na web que alguém confirmou, com o trecho exato de cada fonte. */
function pesquisaConfirmada(carta) {
  return (carta.levantamento?.fatos || []).filter((f) => f.confirmado);
}
function pesquisaEmTexto(carta) {
  return pesquisaConfirmada(carta).map((f) => `[P${f.id}] (${f.secao}) ${f.texto}\n${f.fontes.map((x) => `  Fonte: ${x.titulo} · ${x.url}\n  "${x.trecho}"`).join('\n')}`).join('\n');
}
/** Texto contra o qual a origem "pesquisa" é conferida: só os trechos das fontes, nunca o resumo do modelo. */
function textoDaPesquisa(carta) {
  return pesquisaConfirmada(carta).flatMap((f) => f.fontes.map((x) => x.trecho)).join('\n');
}

/**
 * Transforma a resposta da busca em fatos conferíveis. A API devolve o texto em
 * fragmentos: os trechos sustentados por fonte vêm com `citations` (url, título e
 * o texto exato da página) e as ligações entre eles vêm sem. O fato é o PARÁGRAFO
 * inteiro, com todas as fontes citadas nele; parágrafo sem nenhuma citação não
 * vira fato. Exportado para o teste.
 *
 * Usa a busca básica (web_search_20250305): a variante com filtragem dinâmica
 * processa os resultados em código e devolve o texto final SEM citações
 * (conferido em 04/11/2026), o que tornaria o fato inconferível.
 */
export function fatosDaPesquisa(blocos) {
  const fatos = [];
  let secao = 'GLOBAL';
  let atual = { texto: '', fontes: [] };
  const fechar = () => {
    let texto = atual.texto.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    const cab = texto.match(/^(GLOBAL|BRASIL|PRÓXIMOS EVENTOS)[^:]*:\s*/i);
    if (cab) { secao = cab[1].toUpperCase(); texto = texto.slice(cab[0].length); }
    texto = texto.replace(/^[-•]\s*/, '');
    if (atual.fontes.length && texto.length >= 15) fatos.push({ id: fatos.length + 1, secao, texto, fontes: atual.fontes, confirmado: false });
    atual = { texto: '', fontes: [] };
  };
  for (const b of blocos || []) {
    if (b.type !== 'text') continue;
    const pedacos = String(b.text).split(/\n+/);
    pedacos.forEach((p, k) => {
      if (k > 0) fechar();
      atual.texto += p;
    });
    // A citação vale para o pedaço em que o bloco termina.
    for (const c of b.citations || []) {
      if (c.url && c.cited_text && !atual.fontes.some((f) => f.url === c.url && f.trecho === c.cited_text)) atual.fontes.push({ url: c.url, titulo: c.title || c.url, trecho: c.cited_text });
    }
  }
  fechar();
  return fatos;
}

/**
 * O bloco grande que vai para o cache da Anthropic. Tem de ser IDÊNTICO na proposta e nas seis
 * partes da redação: a proposta grava o cache e a redação só lê (1/20 do preço). Por isso as
 * decisões, que mudam entre uma e outra, NÃO entram aqui; vão no fim de cada pedido
 * (`decisoesParaTarefa`). Na carta de teste de 04/11/2026 quatro partes regravaram o cache e a
 * carta saiu por US$ 4,29; sem a regravação, a conta é de uns US$ 2.
 */
function montarInsumos(carta) {
  const fatos = catalogoDoPainel(carta.painel);
  return [
    `EDIÇÃO: Carta Macro de ${nomeDoMes(carta.mes)} · Comitê de ${carta.comite ? carta.comite.split('-').reverse().join('/') : 'n.d.'} · dados do painel até ${carta.painel?.referencia?.split('-').reverse().join('/') || 'n.d.'}`,
    '',
    '═══════════ CATÁLOGO DO PAINEL (id | valor | o que é | data | fonte) ═══════════',
    catalogoEmTexto(fatos),
    '',
    '═══════════ TRANSCRIÇÃO DO COMITÊ ═══════════',
    carta.transcricao?.texto || '(sem transcrição)',
    '',
    '═══════════ NOTAS E NOTÍCIAS DA RODADA ═══════════',
    carta.notas?.trim() || '(nenhuma)',
    '',
    '═══════════ PESQUISA CONFIRMADA PELO COMITÊ (fato · fonte · trecho literal da fonte) ═══════════',
    pesquisaEmTexto(carta) || '(nenhuma)',
    '',
    `═══════════ CARTA ANTERIOR (${carta.anterior?.mes ? nomeDoMes(carta.anterior.mes) : 'nenhuma'}) ═══════════`,
    carta.anterior?.texto || '(sem carta anterior)',
  ].join('\n');
}

/** O que muda entre proposta e redação, fora do cache: scores de partida ou decisões confirmadas. */
function decisoesParaTarefa(carta, { proposta = false } = {}) {
  if (proposta) {
    return `═══════════ SCORES DA CARTA ANTERIOR ═══════════\n${(carta.grade?.classes || []).map((c) => `- ${c.classe}: ${c.anterior ?? 'n.d.'}`).join('\n')}\n${carta.anterior?.scoresAntesDela ? `Scores da edição anterior a ela: ${carta.anterior.scoresAntesDela}\n` : ''}`;
  }
  return `═══════════ DECISÕES CONFIRMADAS PELO COMITÊ ═══════════\n${decisoesEmTexto(carta)}\n`;
}

// ------------------------------------------------------------------ montagem e verificação

async function lerCartaCompleta(mes) {
  const reg = await lerRegistro(idDaCarta(mes));
  if (!reg) throw erro(404, `Não existe carta de ${nomeDoMes(mes)}.`);
  const carta = reg.payload;
  const grupos = {};
  // Carta importada (a edição que circulou, regravada do PDF) é o texto dela: grupo redigido que ficou de um
  // rascunho anterior não pode se misturar a ela no documento nem no Context Pack.
  if (carta.importada) return { carta, versao: reg.atualizado_em, grupos };
  for (const g of Object.keys(GRUPOS)) {
    // Especial de uma pauta antiga não entra na carta depois que a pauta deixou de pedi-la.
    if (!grupoAtivo(g, carta)) continue;
    const r = await lerRegistro(idDoGrupo(mes, g));
    if (r) grupos[g] = { ...r.payload, versao: r.atualizado_em };
  }
  return { carta, versao: reg.atualizado_em, grupos };
}

function secoesNaOrdem(grupos) {
  return Object.keys(GRUPOS).flatMap((g) => (grupos[g]?.secoes || []).map((s) => ({ ...s, grupo: g })));
}

export function verificar(carta, grupos) {
  const secoes = secoesNaOrdem(grupos);
  const numeros = Object.values(grupos).flatMap((g) => g.numeros || []);
  const v = verificarCarta({
    secoes, numeros, catalogo: catalogoDoPainel(carta.painel), carta,
    transcricao: carta.transcricao?.texto || '', anterior: carta.anterior?.texto || '', notas: carta.notas || '', pesquisa: textoDaPesquisa(carta),
  });
  // Voz BW: termo vetado e número fora do padrão bloqueiam como número sem origem.
  const voz = verificarVoz(secoes);
  v.itens.push(...voz);
  for (const i of voz) v.resumo[i.status]++;
  // O item "revisar" já confirmado por alguém não pesa mais.
  const confirmados = carta.revisados || {};
  for (const i of v.itens) i.chave = `${i.secao}|${i.trecho}|${i.ref || ''}`;
  const pendentesRevisar = v.itens.filter((i) => i.status === 'revisar' && !confirmados[i.chave]).length;
  const faltando = Object.keys(GRUPOS).filter((g) => grupoAtivo(g, carta) && !grupos[g]?.secoes?.length);
  const somaOk = carta.alocacao?.pesos && PERFIS.every((p) => Math.abs(Object.values(carta.alocacao.pesos[p]).reduce((a, b) => a + b, 0) - 100) <= 0.02);
  return { ...v, pendentesRevisar, gruposFaltando: faltando, podePublicar: Boolean(!faltando.length && !v.resumo.bloqueado && carta.grade?.confirmada && carta.teseConfirmada && carta.alocacao?.confirmada && somaOk) };
}

/** A carta publicada vira texto corrido: é o que a edição seguinte recebe como "carta anterior". */
export function cartaEmMarkdown(carta, grupos) {
  const linhas = [`# Carta Macro · ${nomeDoMes(carta.mes)}`, ''];
  for (const s of secoesNaOrdem(grupos)) {
    linhas.push(`## ${s.titulo}`, '', s.manchete ? `**${s.manchete}**` : '', '');
    if (s.id === 'posicionamento') {
      linhas.push('| Classe | Anterior | Score | Posição |', '| --- | --- | --- | --- |');
      for (const c of carta.grade?.classes || []) linhas.push(`| ${c.classe} | ${c.anterior ?? 'n.d.'} | ${c.score} | ${faixaDoScore(c.score, c.classe)} |`);
      linhas.push('');
    }
    if (s.id === 'alocacao' && carta.alocacao?.confirmada) {
      linhas.push(`| Classe | ${PERFIS.join(' | ')} |`, `| --- |${PERFIS.map(() => ' --- |').join('')}`);
      for (const c of classesDaCarta(carta)) linhas.push(`| ${c} | ${PERFIS.map((p) => `${carta.alocacao.pesos[p][c].toFixed(2).replace('.', ',')}%`).join(' | ')} |`);
      for (const nome of Object.keys(carta.alocacao.agregados?.[PERFIS[0]] || {})) linhas.push(`| ${nome} | ${PERFIS.map((p) => `${carta.alocacao.agregados[p][nome].toFixed(2).replace('.', ',')}%`).join(' | ')} |`);
      linhas.push('');
    }
    for (const b of s.blocos || []) linhas.push(b.titulo ? `**${b.titulo}** ${b.texto}` : b.texto, '');
  }
  return linhas.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}

// ------------------------------------------------------------------ ações

function resumoDaCarta(r) {
  const c = r.payload;
  return { mes: c.mes, status: c.status, comite: c.comite, referencia: c.painel?.referencia || null, atualizadoEm: r.atualizado_em, importada: Boolean(c.importada) };
}

async function criar({ mes, comite, anteriorMes }) {
  if (!RE_MES.test(mes || '')) throw erro(400, 'Informe o mês da edição (AAAA-MM).');
  if (await lerRegistro(idDaCarta(mes))) throw erro(409, `Já existe carta de ${nomeDoMes(mes)}.`);
  const painel = await lerPainel();
  if (!painel) throw erro(409, 'O painel macro ainda não foi publicado.');
  // A versão SAA da edição é escolhida agora, pelo mês, e fica gravada (REGRAS-DA-CASA §4.2, regra 4).
  const politica = politicaNova(mes, await regrasVigentes());
  const lista = classesDa(politica);
  let anterior = null;
  // Sem carta anterior, Fundos Imobiliários não tem referência nenhuma: conta como classe nova (D11).
  let classes = lista.map((c) => ({ classe: c, anterior: null, score: null, justificativa: '', citacoes: [], ...(c === 'Fundos Imobiliários' ? { nova: true } : {}) }));
  let projecoes = [];
  if (anteriorMes) {
    const a = (await lerRegistro(idDaCarta(anteriorMes)))?.payload;
    if (!a) throw erro(404, `Não existe carta de ${nomeDoMes(anteriorMes)} para servir de anterior.`);
    if (a.status !== 'publicada') throw erro(409, `A carta de ${nomeDoMes(anteriorMes)} ainda não foi publicada.`);
    const antes = Object.fromEntries((a.grade?.classes || []).map((c) => [c.classe, c.anterior]));
    anterior = {
      mes: a.mes, texto: a.texto || '', dataDados: a.dataDados || a.painel?.referencia || null,
      scoresAntesDela: lista.filter((c) => fin(antes[c])).map((c) => `${c} ${antes[c]}`).join('; ') || null,
      // Base das variações do mês: os pesos como saíram impressos na edição anterior.
      pesos: (a.importada && a.alocacao?.lidaDoPdf) || a.alocacao?.pesos || null,
      // Versão SAA da anterior: quando muda (novembro 2026-11-04, dezembro 2026-12), a variação de peso mistura
      // a troca de bandas com a normalização, e a leitura do motor precisa dizer isso.
      politica: idDaPolitica(politicaDaEdicao(a)),
    };
    const sc = Object.fromEntries((a.grade?.classes || []).map((c) => [c.classe, c.score]));
    // Classe que a carta anterior não tinha (Fundos Imobiliários na primeira de 11) nasce sem score, sem
    // anterior e marcada `nova`: o score dela só vale com toque humano (D11).
    const tinha = new Set((a.grade?.classes || []).map((c) => c.classe));
    classes = lista.map((c) => ({ classe: c, anterior: fin(sc[c]) ? sc[c] : null, score: fin(sc[c]) ? sc[c] : null, justificativa: '', citacoes: [], ...(tinha.has(c) ? {} : { nova: true }) }));
    projecoes = (a.projecoes || []).map((p) => ({ ...p, citacao: '' }));
  }
  const carta = {
    mes, status: 'rascunho', comite: comite || null, painel, anterior,
    grade: { classes, confirmada: false, proposta: null },
    alocacao: { pesos: null, anteriores: null, confirmada: false, politica: idDaPolitica(politica), ...(typeof politica === 'object' ? { bandas: politica.bandas, classes: politica.classes } : {}) },
    grades: [],
    projecoes, transcricao: null, notas: '', revisados: {}, criadaEm: new Date().toISOString(),
  };
  const r = await gravarRegistro(idDaCarta(mes), carta, null);
  return { status: 201, body: { mes, versao: r.atualizado_em } };
}

async function importar({ mes, nome, pdfBase64 }) {
  if (!RE_MES.test(mes || '')) throw erro(400, 'Informe o mês da edição importada (AAAA-MM).');
  if (!pdfBase64) throw erro(400, 'Envie o PDF da carta publicada.');
  if (await lerRegistro(idDaCarta(mes))) throw erro(409, `Já existe carta de ${nomeDoMes(mes)}.`);
  const r = await chamarClaude({ rotulo: { origem: 'bw-carta' },
    sistema: REGRAS, tarefa: `${promptImportacao()}\n\nArquivo: ${nome || 'carta.pdf'}.`, esquema: ESQUEMA_IMPORTACAO, esforco: 'low', maxTokens: 64000,
    documentos: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } }],
  });
  const j = r.json;
  const lidos = Object.fromEntries(PERFIS.map((p) => [p, {}]));
  for (const a of j.alocacao || []) if (lidos[a.perfil]) lidos[a.perfil][a.classe] = a.peso;
  // Versão pelo mês da edição (outubro: 2026; novembro republicada: 2026-11-04; dezembro em diante: 11 classes).
  const politica = politicaDoMes(mes);
  const lista = classesDa(politica);
  const classes = lista.map((c) => ({ classe: c, anterior: null, score: j.scores.find((s) => s.classe === c)?.score ?? null }));
  const aloc = alocacaoDosScores(classes, politica);
  // O PDF é conferido contra o motor: peso impresso que o motor não reproduz é aviso, não verdade.
  const divergencias = aloc ? PERFIS.flatMap((p) => lista.filter((c) => fin(lidos[p][c]) && Math.abs(lidos[p][c] - aloc.pesos[p][c]) > 0.011).map((c) => `${p} · ${c}: PDF ${lidos[p][c]}, motor ${aloc.pesos[p][c]}`)) : [];
  const carta = {
    mes, status: 'publicada', importada: true, edicao: j.edicao, texto: j.texto, comite: null, painel: null, anterior: null,
    grade: { classes, confirmada: true },
    alocacao: aloc ? { ...aloc, anteriores: null, variacoes: null, confirmada: true, lidaDoPdf: lidos, divergencias } : { pesos: null, confirmada: false, lidaDoPdf: lidos }, projecoes: j.projecoes || [],
    importadaDe: nome || null, criadaEm: new Date().toISOString(), modelo: r.modelo,
    custos: [{ etapa: 'importação', modelo: r.modelo || MODELO, usd: Math.round((r.custo || 0) * 10000) / 10000, em: new Date().toISOString() }],
  };
  const g = await gravarRegistro(idDaCarta(mes), carta, null);
  return { status: 201, body: { mes, versao: g.atualizado_em, aviso: divergencias.length ? `Importada, mas o motor não reproduz ${divergencias.length} peso(s) do PDF: confira os scores extraídos.` : 'Importada. Os pesos do PDF batem com o motor. Confira os scores extraídos.' } };
}

async function salvarCarta(mes, versao, mudar) {
  const reg = await lerRegistro(idDaCarta(mes));
  if (!reg) throw erro(404, `Não existe carta de ${nomeDoMes(mes)}.`);
  if (versao && reg.atualizado_em !== versao) throw erro(409, 'Esta carta foi alterada em outra sessão. Atualize a página.');
  const carta = reg.payload;
  if (carta.status === 'publicada' && !carta.importada) throw erro(409, 'Carta publicada não se altera.');
  mudar(carta);
  return gravarRegistro(idDaCarta(mes), carta, reg.atualizado_em);
}

async function levantar({ mes }) {
  const { carta, versao } = await lerCartaCompleta(mes);
  if (carta.status === 'publicada') throw erro(409, 'Carta publicada não se altera.');
  const ate = carta.painel?.referencia || new Date().toISOString().slice(0, 10);
  // A janela começa no fechamento da carta anterior; sem ela, 35 dias antes dos dados.
  const desde = carta.anterior?.dataDados || new Date(Date.parse(`${ate}T12:00:00Z`) - 35 * 864e5).toISOString().slice(0, 10);
  await exigirOrcamento(mes, carta, PREVISAO_USD.pesquisa);
  const familias = [...new Set(catalogoDoPainel(carta.painel).map((f) => f.rotulo.replace(/\s*\(.*$/, '').replace(/, (máxima|mínima).*$/, '')))].slice(0, 80);
  const r = await pesquisarNaWeb({ rotulo: { origem: 'bw-carta' },
    sistema: SISTEMA_LEVANTAMENTO,
    tarefa: promptLevantamento({ mes: nomeDoMes(mes), desde: desde.split('-').reverse().join('/'), ate: ate.split('-').reverse().join('/'), transcricao: carta.transcricao?.texto, notas: carta.notas, cobertos: familias.map((f) => `- ${f}`).join('\n') }),
    maxBuscas: Number(process.env.PRISMA_BW_BUSCAS || 6), esforco: 'low',
  });
  const fatos = fatosDaPesquisa(r.blocos);
  if (!fatos.length) throw erro(502, 'A pesquisa não trouxe nenhum fato com fonte citada. Nada foi gravado.');
  // Os fatos entram aceitos: a conferência que vale é a do número contra o trecho da fonte, e
  // quem quiser tira um fato depois, na revisão.
  for (const f of fatos) f.confirmado = true;
  const salvo = await salvarCarta(mes, versao, (c) => { c.levantamento = { em: new Date().toISOString(), modelo: r.modelo, uso: r.uso, desde, ate, fatos }; registrarCusto(c, 'pesquisa', r); });
  return { status: 200, body: { versao: salvo.atualizado_em, fatos: fatos.length, buscas: r.uso.buscas } };
}

async function propor({ mes }) {
  const { carta, versao } = await lerCartaCompleta(mes);
  if (!carta.transcricao?.texto) throw erro(409, 'Envie a transcrição do comitê antes.');
  await exigirOrcamento(mes, carta, PREVISAO_USD.proposta);
  const r = await chamarClaude({ rotulo: { origem: 'bw-carta' }, sistema: REGRAS, insumos: montarInsumos(carta), tarefa: `${decisoesParaTarefa(carta, { proposta: true })}\n${cardapioEmTexto(cardapioDeSeries(carta.painel))}\n\n${promptProposta()}${await instrucaoDaCarta()}`, esquema: ESQUEMA_PROPOSTA, esforco: ESFORCO, maxTokens: 16000, modelo: MODELO_REDACAO });
  const j = r.json;
  // A proposta é APLICADA (pedido do dono, 04/11/2026: a equipe confere o produto final, não cada
  // etapa). Fica marcada como decisão do modelo; a tela mostra isso e qualquer ajuste refaz a carta.
  const salvo = await salvarCarta(mes, versao, (c) => {
    c.grade.proposta = { ...j, modelo: r.modelo, em: new Date().toISOString() };
    for (const s of j.scores) {
      const linha = c.grade.classes.find((x) => x.classe === s.classe);
      if (!linha) continue;
      Object.assign(linha, { score: Math.max(0, Math.min(scoreMaximo(s.classe), Math.round(s.score))), justificativa: s.justificativa, citacoes: s.citacoes });
      // Score reescrito pelo modelo: a confirmação humana de antes era de outro número (D11).
      delete linha.confirmadoPor;
    }
    if (j.projecoes?.length) c.projecoes = j.projecoes;
    c.pauta = sanearPauta(j.pauta, c.painel);
    c.tese = j.teses?.[0]?.tese || c.tese || '';
    // Grade condicionada proposta pelo modelo nasce sem confirmação: o Comitê confirma cada uma na tela.
    c.grades = sanearGrades(j.grades, c, { doModelo: true });
    // FII na primeira edição só confirma com toque humano (D11).
    c.grade.confirmada = c.grade.classes.every((l) => Number.isInteger(l.score)) && Boolean(c.tese) && fiiConfirmado(c);
    c.teseConfirmada = Boolean(c.tese);
    c.decisoesPeloModelo = true;
    const aloc = alocacaoDosScores(c.grade.classes, politicaDaEdicao(c), c.anterior?.pesos, c.anterior?.politica);
    c.alocacao = aloc ? { ...aloc, confirmada: c.grade.confirmada } : { pesos: null, anteriores: null, confirmada: false, politica: c.alocacao?.politica, bandas: c.alocacao?.bandas, classes: c.alocacao?.classes };
    recalcularGrades(c);
    registrarCusto(c, 'proposta', r);
  });
  return { status: 200, body: { versao: salvo.atualizado_em, proposta: j } };
}

async function decidir({ mes, versao, classes, projecoes, tese, confirmarGrade, grades, usuario = null }) {
  const salvo = await salvarCarta(mes, versao, (c) => {
    if (Array.isArray(classes)) {
      for (const x of classes) {
        const linha = c.grade.classes.find((l) => l.classe === x.classe);
        if (!linha) continue;
        // Campo vazio é "sem score", não zero (Number('') é 0): a linha fica como estava, sem confirmação.
        if (x.score === '' || x.score === null || x.score === undefined) {
          if ('anterior' in x && !linha.nova) linha.anterior = x.anterior === null || x.anterior === '' ? null : Number(x.anterior);
          continue;
        }
        const s = Number(x.score);
        const maximo = scoreMaximo(linha.classe);
        if (!Number.isInteger(s) || s < 0 || s > maximo) throw erro(400, `${linha.classe}: score ${x.score} fora da banda [0-${maximo}].`);
        // A justificativa veio da proposta para OUTRO número: com o score mudado pela equipe, ela mente.
        if (s !== linha.score && typeof x.justificativa !== 'string') { linha.justificativa = ''; linha.citacoes = []; }
        // FII na primeira edição: mexer no score, ou confirmar a linha explicitamente, é o toque humano (D11).
        if (linha.nova && (x.confirmar === true || s !== linha.score)) linha.confirmadoPor = { email: usuario?.email || 'tela', em: new Date().toISOString() };
        linha.score = s;
        if ('anterior' in x && !linha.nova) linha.anterior = x.anterior === null || x.anterior === '' ? null : Number(x.anterior);
        if (typeof x.justificativa === 'string') linha.justificativa = x.justificativa;
      }
      c.grade.confirmada = Boolean(confirmarGrade) && Boolean((typeof tese === 'string' ? tese : c.tese || '').trim()) && c.grade.classes.every((l) => Number.isInteger(l.score)) && fiiConfirmado(c);
    }
    if (Array.isArray(grades)) c.grades = sanearGrades(grades, c);
    c.decisoesPeloModelo = false;
    if (typeof tese === 'string') c.tese = tese.trim();
    // Tese só vale com clique explícito (especificação, etapa 2): sem tese escolhida, nada se confirma.
    c.teseConfirmada = Boolean(confirmarGrade) && Boolean(c.tese);
    if (Array.isArray(projecoes)) {
      c.projecoes = projecoes.filter((p) => p.indicador && p.ano && fin(Number(p.valor))).map((p) => ({ indicador: p.indicador, ano: String(p.ano), valor: Number(p.valor), citacao: p.citacao || '' }));
    }
    // A alocação acompanha os scores, sempre: recalculada a cada gravação e confirmada junto com eles.
    const aloc = alocacaoDosScores(c.grade.classes, politicaDaEdicao(c), c.anterior?.pesos, c.anterior?.politica);
    c.alocacao = aloc ? { ...aloc, confirmada: c.grade.confirmada } : { pesos: null, anteriores: null, confirmada: false, politica: c.alocacao?.politica, bandas: c.alocacao?.bandas, classes: c.alocacao?.classes };
    recalcularGrades(c);
  });
  return { status: 200, body: { versao: salvo.atualizado_em } };
}

async function redigir({ mes, grupo }) {
  if (!GRUPOS[grupo]) throw erro(400, 'Grupo de seções desconhecido.');
  const { carta } = await lerCartaCompleta(mes);
  if (carta.status === 'publicada') throw erro(409, 'Carta publicada não se altera.');
  if (!carta.transcricao?.texto) throw erro(409, 'Envie a transcrição do comitê antes.');
  if (!carta.grade?.confirmada) throw erro(409, 'Confirme os scores do comitê antes de redigir.');
  // Sem seção especial na pauta, não há o que redigir nem o que cobrar.
  const pedido = promptSecoes(grupo, carta.pauta);
  if (!pedido) return { status: 200, body: { grupo, vazio: true } };
  await exigirOrcamento(mes, carta, PREVISAO_USD.redacao);
  const r = await chamarClaude({ rotulo: { origem: 'bw-carta' }, sistema: REGRAS, insumos: montarInsumos(carta), tarefa: `${decisoesParaTarefa(carta)}\n${pedido}${await instrucaoDaCarta()}`, esquema: ESQUEMA_SECOES, esforco: ESFORCO, maxTokens: 32000, modelo: MODELO_REDACAO });
  const atual = await lerRegistro(idDoGrupo(mes, grupo));
  const salvo = await gravarRegistro(idDoGrupo(mes, grupo), {
    ...r.json, grupo, geradoEm: new Date().toISOString(), modelo: r.modelo, uso: r.uso, custo: Math.round((r.custo || 0) * 10000) / 10000, editado: false,
  }, atual?.atualizado_em ?? null);
  return { status: 200, body: { grupo, versao: salvo.atualizado_em } };
}

/**
 * Quem corrige "6,72%" para "6,76%" na tela está corrigindo o VALOR, não a
 * origem. O número novo herda a declaração do que estava na mesma posição do
 * mesmo trecho, e passa pela mesma conferência: se a origem não sustentar o
 * valor novo, continua bloqueado. Exportado para o teste.
 */
export function herdarDeclaracoes(antigas, novas, numeros) {
  const porChave = new Map();
  for (const d of numeros || []) {
    const n = extrairNumeros(d.trecho)[0];
    if (n && !porChave.has(n.chave)) porChave.set(n.chave, d);
  }
  const herdadas = [];
  const textos = (s) => [s.manchete, ...(s.blocos || []).flatMap((b) => [b.titulo, b.texto])];
  for (const nova of novas || []) {
    const velha = (antigas || []).find((s) => s.id === nova.id);
    if (!velha) continue;
    const [tv, tn] = [textos(velha), textos(nova)];
    tn.forEach((texto, i) => {
      const a = extrairNumeros(tv[i]);
      const b = extrairNumeros(texto);
      if (a.length !== b.length) return;
      b.forEach((n, k) => {
        if (n.chave === a[k].chave || porChave.has(n.chave)) return;
        const d = porChave.get(a[k].chave);
        if (d) { herdadas.push({ ...d, trecho: n.bruto, herdadaDe: a[k].bruto }); porChave.set(n.chave, d); }
      });
    });
  }
  return [...herdadas, ...(numeros || [])];
}

/**
 * Último recurso, sem modelo: tira a frase que contém o trecho barrado. Garante que nada sem
 * fonte fica na carta, mesmo se a correção pelo modelo não resolver. Exportado para o teste.
 */
export function removerFrases(secoes, itens) {
  const frases = (t) => String(t || '').split(/(?<=[.!?])\s+/);
  return secoes.map((s) => {
    const meus = itens.filter((i) => i.secao === s.id);
    if (!meus.length) return s;
    const limpar = (texto, onde) => {
      const alvos = meus.filter((i) => i.onde === onde).map((i) => i.trecho);
      if (!alvos.length || !texto) return texto;
      return frases(texto).filter((f) => !alvos.some((a) => f.includes(a))).join(' ').trim();
    };
    const blocos = (s.blocos || []).map((b, i) => ({ ...b, titulo: limpar(b.titulo, `bloco ${i + 1} titulo`), texto: limpar(b.texto, `bloco ${i + 1}`) }))
      .filter((b) => (b.texto || '').trim().length > 0);
    return { ...s, manchete: limpar(s.manchete, 'manchete'), blocos };
  });
}

/**
 * Corrige sozinho o que a conferência barrou: o modelo (Sonnet, esforço baixo, só as partes com
 * problema) reescreve os trechos; o que ainda ficar vermelho tem a frase removida. A equipe não
 * confere item por item (dono, 04/11/2026). Amarelo não é tocado.
 */
async function corrigir({ mes }) {
  const { carta, grupos } = await lerCartaCompleta(mes);
  if (carta.status === 'publicada') throw erro(409, 'Carta publicada não se altera.');
  const v0 = verificar(carta, grupos);
  const vermelhos = v0.itens.filter((i) => i.status === 'bloqueado');
  if (!vermelhos.length) return { status: 200, body: { corrigidos: 0, removidos: 0 } };
  const grupoDe = (secao) => Object.keys(grupos).find((g) => grupos[g].secoes?.some((s) => s.id === secao));
  let corrigidos = 0;
  let removidos = 0;
  for (const g of [...new Set(vermelhos.map((i) => grupoDe(i.secao)).filter(Boolean))]) {
    const atual = await lerRegistro(idDoGrupo(mes, g));
    const antigas = atual.payload.secoes;
    const problemas = vermelhos.filter((i) => grupoDe(i.secao) === g);
    let novas = antigas;
    let custo = 0;
    try {
      await exigirOrcamento(mes, carta, PREVISAO_USD.correcao);
      const r = await chamarClaude({ rotulo: { origem: 'bw-carta' }, sistema: REGRAS, tarefa: `${promptCorrecao(problemas)}\n\nSEÇÕES:\n${JSON.stringify(antigas)}`, esquema: ESQUEMA_SECOES, esforco: 'low', maxTokens: 16000, modelo: MODELO });
      // Só aceita a resposta se vier com as mesmas seções: correção não reescreve a parte.
      if (r.json?.secoes?.length === antigas.length && r.json.secoes.every((s, i) => s.id === antigas[i].id)) novas = r.json.secoes;
      custo = r.custo || 0;
    } catch { /* sem modelo ou sem orçamento: cai no último recurso */ }
    let numeros = herdarDeclaracoes(antigas, novas, atual.payload.numeros);
    const conferir = () => verificar(carta, { ...grupos, [g]: { ...atual.payload, secoes: novas, numeros } }).itens.filter((i) => i.status === 'bloqueado' && grupoDe(i.secao) === g);
    const resto = conferir();
    corrigidos += problemas.filter((p) => !resto.some((x) => x.secao === p.secao && x.trecho === p.trecho)).length;
    if (resto.length) { novas = removerFrases(novas, resto); removidos += resto.length; numeros = herdarDeclaracoes(antigas, novas, atual.payload.numeros); }
    await gravarRegistro(idDoGrupo(mes, g), {
      ...atual.payload, secoes: novas, numeros, custo: Math.round(((atual.payload.custo || 0) + custo) * 10000) / 10000,
      corrigidoEm: new Date().toISOString(), correcao: { problemas: problemas.length, pelaRemocao: resto.length },
    }, atual.atualizado_em);
  }
  return { status: 200, body: { corrigidos, removidos } };
}

async function editarGrupo({ mes, grupo, versao, secoes, numeros }) {
  if (!GRUPOS[grupo]) throw erro(400, 'Grupo de seções desconhecido.');
  const principal = (await lerRegistro(idDaCarta(mes)))?.payload;
  if (principal?.status === 'publicada') throw erro(409, 'Carta publicada não se altera.');
  const atual = await lerRegistro(idDoGrupo(mes, grupo));
  if (!atual) throw erro(404, 'Este grupo ainda não foi redigido.');
  if (atual.atualizado_em !== versao) throw erro(409, 'Este trecho foi alterado em outra sessão. Atualize a página.');
  const novasSecoes = Array.isArray(secoes) ? secoes : atual.payload.secoes;
  const declaradas = Array.isArray(numeros) ? numeros : atual.payload.numeros;
  const salvo = await gravarRegistro(idDoGrupo(mes, grupo), {
    ...atual.payload, secoes: novasSecoes, numeros: herdarDeclaracoes(atual.payload.secoes, novasSecoes, declaradas), editado: true, editadoEm: new Date().toISOString(),
  }, versao);
  return { status: 200, body: { versao: salvo.atualizado_em } };
}

/**
 * Resultado de uma grade condicionada depois do evento (ESPECIFICACAO-CARTA §2.5): materializada ou descartada,
 * com uma linha de fonte. Vale também com a carta publicada: o texto não muda, muda o status, que vive no
 * Context Pack (republicado aqui) e é o que a análise de carteira lê.
 */
async function statusDaGrade({ mes, versao, nome, status, fonte, usuario }) {
  if (!['materializada', 'descartada', 'pendente'].includes(status)) throw erro(400, 'Status da grade: materializada, descartada ou pendente.');
  // Não passa pelo salvarCarta, que recusa carta publicada: aqui só o status da grade e o pack mudam.
  const { carta: c, versao: v, grupos } = await lerCartaCompleta(mes);
  if (versao && v !== versao) throw erro(409, 'Esta carta foi alterada em outra sessão. Atualize a página.');
  const g = (c.grades || []).find((x) => x.nome === nome);
  if (!g) throw erro(404, `Não existe grade "${nome}" nesta carta.`);
  if (!g.confirmada) throw erro(409, 'A grade não foi aprovada pelo Comitê.');
  const hoje = new Date().toISOString().slice(0, 10);
  if (status !== 'pendente' && g.data && g.data > hoje) throw erro(409, `O evento da grade é em ${g.data.split('-').reverse().join('/')}: o resultado só depois dele.`);
  if (status !== 'pendente' && !String(fonte || '').trim()) throw erro(400, 'Diga a fonte do resultado, em uma linha.');
  g.status = status;
  if (status === 'pendente') delete g.statusFonte; else g.statusFonte = String(fonte).trim().slice(0, 300);
  g.statusEm = new Date().toISOString();
  g.statusPor = usuario?.email || null;
  // O texto publicado não muda; o Context Pack, que é o que a análise de carteira lê, sai de novo.
  if (c.status === 'publicada' && c.contextPack) c.contextPack = contextPackDaCarta(c, grupos);
  const salvo = await gravarRegistro(idDaCarta(mes), c, v);
  return { status: 200, body: { versao: salvo.atualizado_em } };
}

export async function publicar({ mes, versao, usuario }) {
  const { carta, versao: v, grupos } = await lerCartaCompleta(mes);
  if (versao && v !== versao) throw erro(409, 'Esta carta foi alterada em outra sessão. Atualize a página.');
  const ver = verificar(carta, grupos);
  if (!ver.podePublicar) {
    const motivos = [
      ver.gruposFaltando.length && `faltam seções: ${ver.gruposFaltando.map((g) => GRUPOS[g].rotulo).join(', ')}`,
      ver.resumo.bloqueado && `${ver.resumo.bloqueado} número(s) bloqueado(s)`,
      !carta.grade?.confirmada && 'scores não confirmados',
      !carta.teseConfirmada && 'tese não escolhida',
      !carta.alocacao?.confirmada && 'alocação não calculada',
    ].filter(Boolean);
    throw erro(409, `Ainda não dá para publicar: ${motivos.join('; ')}.`);
  }
  const salvo = await salvarCarta(mes, v, (c) => {
    c.status = 'publicada';
    c.texto = cartaEmMarkdown(c, grupos);
    c.publicadaEm = new Date().toISOString();
    c.publicadaPor = usuario?.email || null;
    // Versão Máquina na MESMA gravação da versão Cliente (Padrão das duas versões, §1).
    c.contextPack = contextPackDaCarta(c, grupos);
  });
  return { status: 200, body: { versao: salvo.atualizado_em } };
}

export async function executarBwCarta({ method = 'GET', query = {}, body = {}, token = null } = {}) {
  // As propostas comerciais usam a mesma Function e a mesma área (`bw`), em módulo próprio.
  if (/^propostas?(-|$)/.test(String(query.acao || body.acao || ''))) {
    const { executarBwProposta } = await import('./_bwp.js');
    return executarBwProposta({ method, query, body, token });
  }
  const barrado = await barrarArea({ token, area: 'bw', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return barrado;
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  const acao = query.acao || body.acao || '';
  const mes = String(query.mes || body.mes || '');
  try {
    if (/^regras(-|$)/.test(acao)) {
      const { executarRegras } = await import('./_bw-regras-rotas.js');
      const r = await executarRegras({ method, acao, body, query, usuario });
      if (r) return r;
    }
    if (method === 'GET' && acao === 'lista') {
      const regs = (await lerRegistros('bw:carta:')).filter((r) => /^bw:carta:\d{4}-\d{2}$/.test(r.id));
      return { status: 200, body: { cartas: regs.map(resumoDaCarta).sort((a, b) => b.mes.localeCompare(a.mes)), temChave: temChave(), modelo: MODELO, grupos: Object.fromEntries(Object.entries(GRUPOS).map(([k, g]) => [k, g.rotulo])), classes: CLASSES, perfis: PERFIS } };
    }
    if (method === 'GET' && acao === 'carta') {
      if (!RE_MES.test(mes)) throw erro(400, 'Mês inválido.');
      const { carta, versao, grupos } = await lerCartaCompleta(mes);
      const verificacao = carta.status === 'publicada' && carta.importada ? null : verificar(carta, grupos);
      const { texto: _t, ...transcricao } = carta.transcricao || {};
      return {
        status: 200,
        body: {
          carta: { ...carta, transcricao: carta.transcricao ? { ...transcricao, caracteres: carta.transcricao.texto.length } : null, anterior: carta.anterior ? { mes: carta.anterior.mes, caracteres: carta.anterior.texto.length, politica: carta.anterior.politica || null } : null },
          catalogo: catalogoDoPainel(carta.painel).length, versao, grupos, verificacao, temChave: temChave(),
          alertasScores: checarScores(carta.grade?.classes, carta.painel, { grades: carta.grades, comite: carta.comite, alocacao: carta.alocacao }), distribuicao: distribuicaoDeScores(carta.grade?.classes),
          fiiPendente: !fiiConfirmado(carta),
          // O Context Pack é o contrato com a análise de carteira: falha da conferência aparece na publicação.
          packFalhas: carta.status === 'publicada' && carta.contextPack ? conferirContextPack(carta.contextPack) : conferirContextPack(contextPackDaCarta(carta, grupos)),
          // "O que entra em cada classe" (PDF e tela): texto fixo do sistema, das classes desta edição.
          definicoes: Object.fromEntries(classesDaCarta(carta).map((cl) => [cl, DEFINICOES_CLASSES[cl]]).filter(([, t]) => t)),
          tetoUsd: tetoUsd(), previsaoUsd: PREVISAO_USD,
          custoTotal: Math.round(((carta.custos || []).reduce((a, x) => a + (x.usd || 0), 0) + Object.values(grupos).reduce((a, g) => a + (g.custo || 0), 0)) * 100) / 100,
        },
      };
    }
    if (method === 'POST' && acao === 'criar') return await criar(body);
    if (method === 'POST' && acao === 'importar') return await importar(body);
    if (method === 'PUT' && acao === 'transcricao') {
      let texto = typeof body.texto === 'string' ? body.texto : '';
      if (!texto && body.base64) {
        const buf = Buffer.from(body.base64, 'base64');
        texto = /\.docx$/i.test(body.nome || '') ? textoDoDocx(buf) : buf.toString('utf8');
      }
      if (texto.trim().length < 500) throw erro(400, 'A transcrição veio vazia ou curta demais.');
      const s = await salvarCarta(mes, body.versao, (c) => { c.transcricao = { nome: body.nome || 'transcrição colada', texto, enviadaEm: new Date().toISOString() }; });
      return { status: 200, body: { versao: s.atualizado_em, caracteres: texto.length } };
    }
    if (method === 'PUT' && acao === 'notas') {
      const s = await salvarCarta(mes, body.versao, (c) => { c.notas = String(body.notas || ''); c.comite = /^\d{4}-\d{2}-\d{2}$/.test(body.comite || '') ? body.comite : c.comite; });
      return { status: 200, body: { versao: s.atualizado_em } };
    }
    if (method === 'PUT' && acao === 'painel') {
      const painel = await lerPainel();
      if (!painel) throw erro(409, 'O painel macro ainda não foi publicado.');
      const s = await salvarCarta(mes, body.versao, (c) => { c.painel = painel; });
      return { status: 200, body: { versao: s.atualizado_em, referencia: painel.referencia } };
    }
    if (method === 'POST' && acao === 'levantar') return await levantar({ mes });
    if (method === 'PUT' && acao === 'pesquisa') {
      const ok = new Set((body.confirmados || []).map(Number));
      const s = await salvarCarta(mes, body.versao, (c) => {
        if (!c.levantamento) throw erro(409, 'Ainda não há pesquisa nesta carta.');
        for (const f of c.levantamento.fatos) f.confirmado = ok.has(f.id);
        c.levantamento.confirmadoEm = new Date().toISOString();
      });
      return { status: 200, body: { versao: s.atualizado_em, confirmados: ok.size } };
    }
    if (method === 'POST' && acao === 'propor') return await propor({ mes });
    if (method === 'PUT' && acao === 'decisoes') return await decidir({ ...body, mes, usuario });
    if (method === 'PUT' && acao === 'grade-status') return await statusDaGrade({ ...body, mes, usuario });
    if (method === 'POST' && acao === 'assistente') {
      if (!temChave()) throw erro(503, 'Assistente indisponível: falta a chave da Anthropic no servidor.');
      const aberta = RE_MES.test(mes || '') ? await lerCartaCompleta(mes).catch(() => null) : null;
      if (aberta) await exigirOrcamento(mes, aberta.carta, PREVISAO_ASSISTENTE_USD);
      const x = await perguntar({ pergunta: body.pergunta, historico: body.historico, contexto: aberta ? contextoDaCarta(aberta.carta, aberta.grupos) : null, validar: (a) => (aberta ? validarAcaoCarta(a, aberta.carta, aberta.grupos) : { ...a, recusa: 'nenhuma carta aberta' }) });
      // Carta publicada não se altera: a pergunta vale, mas nenhuma mudança é oferecida nem o custo gravado nela.
      if (aberta?.carta.status === 'publicada' && !aberta.carta.importada) x.acoes = x.acoes.map((a) => ({ ...a, recusa: a.recusa || 'carta publicada não se altera' }));
      else if (aberta) await salvarCarta(mes, null, (c) => registrarCusto(c, 'assistente', x));
      return { status: 200, body: { resposta: x.resposta, acoes: x.acoes, custo: x.custo } };
    }
    if (method === 'POST' && acao === 'assistente-aplicar') {
      const { carta, grupos } = await lerCartaCompleta(mes);
      if (carta.status === 'publicada') throw erro(409, 'Carta publicada não se altera.');
      const acoes = (body.acoes || []).map((a) => validarAcaoCarta(a, carta, grupos));
      const recusadas = acoes.filter((a) => a.recusa);
      if (recusadas.length) throw erro(400, `Alteração recusada: ${recusadas.map((a) => a.recusa).join('; ')}.`);
      for (const a of acoes.filter((x) => x.tipo === 'trecho')) {
        const atual = await lerRegistro(idDoGrupo(mes, a.grupo));
        await editarGrupo({ mes, grupo: a.grupo, versao: atual.atualizado_em, secoes: trocarTrecho(atual.payload.secoes, a) });
      }
      const scores = acoes.filter((x) => x.tipo === 'score');
      if (scores.length) {
        const reg = await lerRegistro(idDaCarta(mes));
        await decidir({ mes, versao: reg.atualizado_em, classes: scores.map((x) => ({ classe: x.classe, score: x.score })), confirmarGrade: Boolean(reg.payload.grade?.confirmada) });
      }
      return { status: 200, body: { aplicadas: acoes.length, refazerRedacao: scores.length > 0 } };
    }
    if (method === 'PUT' && acao === 'pauta') {
      const salvo = await salvarCarta(mes, body.versao, (c) => { c.pauta = sanearPauta(body.pauta, c.painel); c.pautaEditada = true; });
      return { status: 200, body: { versao: salvo.atualizado_em } };
    }
    if (method === 'POST' && acao === 'redigir') return await redigir({ mes, grupo: body.grupo });
    if (method === 'PUT' && acao === 'grupo') return await editarGrupo({ ...body, mes });
    if (method === 'POST' && acao === 'corrigir') return await corrigir({ mes });
    if (method === 'PUT' && acao === 'revisados') {
      const s = await salvarCarta(mes, body.versao, (c) => { c.revisados = { ...(c.revisados || {}), ...(body.revisados || {}) }; });
      return { status: 200, body: { versao: s.atualizado_em } };
    }
    if (method === 'POST' && acao === 'publicar') return await publicar({ mes, versao: body.versao, usuario });
    if (method === 'GET' && acao === 'contexto') {
      const { carta, grupos } = await lerCartaCompleta(mes);
      const md = carta.status === 'publicada' && carta.contextPack ? carta.contextPack : contextPackDaCarta(carta, grupos);
      return { status: 200, body: { markdown: md, falhas: conferirContextPack(md) } };
    }
    if (method === 'GET' && acao === 'markdown') {
      const { carta, grupos } = await lerCartaCompleta(mes);
      return { status: 200, body: { markdown: carta.texto || cartaEmMarkdown(carta, grupos) } };
    }
    return { status: 400, body: { erro: 'Ação desconhecida.' } };
  } catch (e) {
    return { status: e.status || 500, body: { erro: e.message } };
  }
}

// ------------------------------------------------------------------ carta automática

const MES_SEGUINTE = (iso) => { const [a, m] = iso.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; };
/**
 * A edição de uma reunião do Comitê: a reunião do fim do mês faz a carta do mês seguinte (comitê de 28/10/2026 fez a
 * de novembro), e a da primeira quinzena, a do próprio mês. Exportado para o teste.
 */
export function mesDaEdicao(comite) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(comite || '')) throw erro(400, 'Data do comitê inválida.');
  return Number(comite.slice(8, 10)) >= 15 ? MES_SEGUINTE(comite.slice(0, 7)) : comite.slice(0, 7);
}

/**
 * A carta inteira sem ninguém apertar botão (pedido do dono, 30/11/2026): cria a edição, anexa a transcrição e o que
 * veio junto (deck da reunião), pesquisa, propõe, redige os grupos e corrige o que a conferência barrou. Publica só
 * com `publicarSePuder` e nada bloqueado: o padrão é parar no rascunho, para a equipe conferir antes dos clientes. É o mesmo caminho do botão "Gerar carta" da tela, feito aqui no servidor e sem o limite de
 * tempo da Function: roda no Mac (scripts/bw-auto.mjs). Retoma de onde parou: etapa feita não é refeita, então
 * rodar de novo depois de uma falha só gasta o que falta. Transcrição nova (o comitê reenviou) refaz tudo.
 * Scores sem confirmação depois da proposta (Fundos Imobiliários na primeira edição com a classe, decisão D11) param
 * a carta ANTES da redação, como na tela: volta `parou: 'scores'` e nada é redigido até alguém confirmar.
 */
export async function gerarCartaAutomatica({ comite, mes = mesDaEdicao(comite), transcricao, notas = '', publicarSePuder = false, log = () => {} }) {
  if (!RE_MES.test(mes || '')) throw erro(400, 'Mês inválido.');
  if (!transcricao?.texto || transcricao.texto.trim().length < 500) throw erro(400, 'A transcrição veio vazia ou curta demais.');
  const existente = await lerRegistro(idDaCarta(mes));
  if (existente?.payload?.status === 'publicada') return { mes, publicada: true, jaEstava: true };
  if (!existente) {
    const anteriorMes = (await lerRegistros('bw:carta:'))
      .filter((r) => /^bw:carta:\d{4}-\d{2}$/.test(r.id) && r.payload?.status === 'publicada' && r.payload.mes < mes)
      .map((r) => r.payload.mes).sort().pop() || null;
    await criar({ mes, comite, anteriorMes });
    log(`edição ${mes} criada (anterior: ${anteriorMes || 'nenhuma'})`);
  }
  // Insumos: a transcrição que chegou vale; se mudou, as etapas que dependiam dela recomeçam.
  await salvarCarta(mes, null, (c) => {
    const mudou = c.transcricao?.texto !== transcricao.texto;
    if (mudou) {
      c.transcricao = { nome: transcricao.nome || 'transcrição do comitê', texto: transcricao.texto, enviadaEm: new Date().toISOString(), automatica: true };
      delete c.levantamento;
      if (c.grade) c.grade.proposta = null;
    }
    if (notas && c.notas !== notas) { c.notas = notas; if (c.grade) c.grade.proposta = null; }
    c.comite = comite || c.comite;
    c.automatico = { ...(c.automatico || {}), inicio: c.automatico?.inicio || new Date().toISOString() };
  });
  let { carta } = await lerCartaCompleta(mes);
  if (!carta.levantamento) {
    // A pesquisa complementa: sem ela a carta sai com o painel, o comitê e a carta anterior.
    try { const r = await levantar({ mes }); log(`pesquisa: ${r.body.fatos} fatos com fonte`); } catch (e) { log(`pesquisa falhou (segue sem): ${e.message}`); }
  }
  ({ carta } = await lerCartaCompleta(mes));
  if (!carta.grade?.proposta) { await propor({ mes }); log('scores, tese e pauta propostos pelo modelo e aplicados'); }
  let grupos;
  ({ carta, grupos } = await lerCartaCompleta(mes));
  // Sem scores confirmados a redação voltaria 409 em cada parte: para aqui e diz o que falta (D11).
  if (!carta.grade?.confirmada) {
    const fii = carta.grade.classes.find((l) => l.classe === 'Fundos Imobiliários');
    log(fiiConfirmado(carta) ? 'scores sem confirmação: nada foi redigido' : `Fundos Imobiliários sem confirmação (proposta do modelo: ${fii?.score ?? 'sem score'}): nada foi redigido`);
    return { mes, publicada: false, parou: 'scores', fiiPendente: !fiiConfirmado(carta), fii: fii ? { score: fii.score, justificativa: fii.justificativa || '' } : null, custo: custoDaCarta(carta, grupos) };
  }
  const desde = carta.grade.proposta.em;
  const faltam = () => Object.keys(GRUPOS).filter((g) => grupoAtivo(g, carta) && (!grupos[g]?.secoes?.length || (grupos[g].geradoEm || '') < desde));
  // O primeiro grava o cache dos insumos; os outros saem juntos e só leem. Quem falha tenta de novo, um por vez.
  for (let rodada = 0; rodada < 2 && faltam().length; rodada++) {
    const [primeiro, ...resto] = faltam();
    const um = async (g) => { try { await redigir({ mes, grupo: g }); log(`redigido: ${GRUPOS[g].rotulo}`); } catch (e) { log(`redação de ${GRUPOS[g].rotulo} falhou: ${e.message}`); } };
    if (rodada === 0) { await um(primeiro); await Promise.all(resto.map(um)); } else for (const g of [primeiro, ...resto]) await um(g);
    ({ carta, grupos } = await lerCartaCompleta(mes));
  }
  const c = await corrigir({ mes });
  if (c.body.corrigidos || c.body.removidos) log(`conferência: ${c.body.corrigidos} trecho(s) corrigido(s), ${c.body.removidos} frase(s) sem fonte removida(s)`);
  ({ carta, grupos } = await lerCartaCompleta(mes));
  const v = verificar(carta, grupos);
  const custo = custoDaCarta(carta, grupos);
  let publicada = false;
  if (v.podePublicar && publicarSePuder) {
    await publicar({ mes, usuario: { email: 'automatico@prisma' } });
    publicada = true;
    log(`publicada (US$ ${custo})`);
  }
  return { mes, publicada, custo, resumo: v.resumo, gruposFaltando: v.gruposFaltando, podePublicar: v.podePublicar };
}

const custoDaCarta = (carta, grupos = {}) => Math.round(((carta.custos || []).reduce((a, x) => a + (x.usd || 0), 0) + Object.values(grupos).reduce((a, g) => a + (g.custo || 0), 0)) * 100) / 100;

/**
 * Confirmação de scores fora da tela (scripts/bw-auto.mjs --confirmar): o toque humano da D11 quando a pessoa respondeu
 * por mensagem. A linha confirmada guarda quem foi; as outras continuam como o modelo propôs, e a carta continua
 * marcada `decisoesPeloModelo` (só a tela, com "conferidos", tira essa marca). Score mudado perde a justificativa
 * da proposta, como no `decidir`.
 */
export async function confirmarScores({ mes, scores = [], email }) {
  if (!email) throw erro(400, 'Diga quem confirmou os scores.');
  if (!scores.length) throw erro(400, 'Nenhum score para confirmar.');
  const salvo = await salvarCarta(mes, null, (c) => {
    for (const x of scores) {
      const linha = c.grade.classes.find((l) => l.classe === x.classe);
      if (!linha) throw erro(400, `Classe desconhecida nesta edição: ${x.classe}.`);
      const s = Number(x.score);
      if (!Number.isInteger(s) || s < 0 || s > scoreMaximo(linha.classe)) throw erro(400, `${linha.classe}: score ${x.score} fora da banda [0-${scoreMaximo(linha.classe)}].`);
      if (s !== linha.score) { linha.justificativa = ''; linha.citacoes = []; }
      linha.score = s;
      linha.confirmadoPor = { email, em: new Date().toISOString() };
    }
    c.grade.confirmada = Boolean(c.tese) && c.grade.classes.every((l) => Number.isInteger(l.score)) && fiiConfirmado(c);
    const aloc = alocacaoDosScores(c.grade.classes, politicaDaEdicao(c), c.anterior?.pesos, c.anterior?.politica);
    c.alocacao = aloc ? { ...aloc, confirmada: c.grade.confirmada } : { pesos: null, anteriores: null, confirmada: false, politica: c.alocacao?.politica, bandas: c.alocacao?.bandas, classes: c.alocacao?.classes };
    recalcularGrades(c);
  });
  return { versao: salvo.atualizado_em };
}

/** Carta + grupos para quem monta o PDF fora da tela (scripts/bw-auto.mjs), com as definições das classes. */
export async function cartaParaDocumento(mes) {
  const { carta, grupos } = await lerCartaCompleta(mes);
  const definicoes = Object.fromEntries(classesDaCarta(carta).map((cl) => [cl, DEFINICOES_CLASSES[cl]]).filter(([, t]) => t));
  return { carta, grupos, ordem: Object.keys(GRUPOS), definicoes };
}
