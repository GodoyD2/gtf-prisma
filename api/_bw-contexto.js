// Versão Máquina (Context Pack) da Carta Macro: o `cards/macro-vigente.md` que os agentes de
// análise de carteira consomem (skill bw-analise-carteira, "Padrão das duas versões", ago/2026).
//
// Sai da mesma edição que o PDF, sem chamada ao modelo: scores, pesos do motor e números do painel
// viram regra testável. A versão Máquina deriva da Cliente e as duas saem juntas na publicação;
// é isso que impede a casa de dizer uma coisa na carta e a IA aplicar outra.
//
// Também mora aqui a leitura do motor que a carta precisa declarar todo mês (Motor de Alocação ·
// revisão de 03/11/2026): o efeito cruzado da normalização e o peso final fora da banda.

import { catalogoDoPainel } from './_bw-fatos.js';
import { bandasDa, POLITICA_ANTERIOR, politicaDaEdicao } from './_bw-motor.js';
import { CLASSES as CLASSES_11 } from '../app/js/bw-classes.js';
import { DEFINICOES_CLASSES } from './_bw-prompts.js';

const fin = Number.isFinite;
const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
// As classes de cada carta são as da versão dela (10 até novembro/2026, 11 desde a Revisão 2), na ordem canônica.
const classesDaCarta = (carta) => { const tem = new Set((carta?.grade?.classes || []).map((l) => l.classe)); return CLASSES_11.filter((cl) => tem.has(cl)); };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const assimetrica = (cl) => cl === 'Multimercados' || cl === 'Previdência';
const br = (v, c = 2) => (fin(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) : 'n.d.');
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : 'n.d.');
const sem = (t) => String(t || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** Posição pela régua da carta. Em MM e Previdência o 0 é o neutro (sem alocação), não Strong UW. */
export function posicaoDoScore(score, classe) {
  if (assimetrica(classe)) return score > 0 ? 'Banda assimétrica (posição ativa)' : 'Sem alocação (neutro da banda 0-10%)';
  if (score >= 90) return 'Strong OW';
  if (score >= 60) return 'Overweight';
  if (score >= 40) return 'Neutro';
  if (score >= 11) return 'Underweight';
  return 'Strong UW';
}

/**
 * Classes com score PARADO cujo peso mudou: é a normalização dividindo tudo pela soma dos brutos.
 * A revisão do motor pede que a carta diga isso todo mês, senão o consultor lê como mudança de visão.
 */
export function efeitoCruzado(carta, limiar = 0.05) {
  const grade = new Map((carta?.grade?.classes || []).map((l) => [l.classe, l]));
  const v = carta?.alocacao?.variacoes;
  if (!v) return [];
  return classesDaCarta(carta).flatMap((cl) => {
    const l = grade.get(cl);
    if (!l || !fin(l.anterior) || l.score !== l.anterior) return [];
    const mov = PERFIS.map((p) => v[p]?.[cl]).filter(fin);
    if (!mov.length || Math.max(...mov.map(Math.abs)) < limiar) return [];
    return [{ classe: cl, score: l.score, de: Math.min(...mov), ate: Math.max(...mov) }];
  });
}

export function fraseDoEfeitoCruzado(itens, carta = null) {
  const pp = (v) => (Math.abs(v) < 0.005 ? '0,00' : `${v > 0 ? '+' : '−'}${br(Math.abs(v))}`);
  const parte = (x) => `${x.classe} (score ${x.score} mantido) variou de ${pp(x.de)} a ${pp(x.ate)} pp entre os perfis`;
  // Primeira edição com Fundos Imobiliários (dezembro/2026): a classe nova e as que cederam banda a ela vêm na
  // frase da transição (api/_bw-carta.js), com a conta; as demais com score mantido mudaram pela normalização.
  // Nenhuma das frases cita a versão da política: elas vão para a carta.
  const tr = carta?.alocacao?.transicao;
  const fora = new Set(tr?.frase ? [tr.classe, ...(tr.afetadas || [])] : []);
  const demais = itens.filter((x) => !fora.has(x.classe)).map(parte);
  const antes = carta?.anterior?.politica;
  const agora = carta?.alocacao?.politica;
  let leitura = '';
  if (demais.length) {
    if (tr?.frase && tr.afetadas?.length) leitura = `Nas demais classes com score mantido, a variação é efeito da normalização: ${demais.join('; ')}.`;
    else if (antes && agora && antes !== agora) leitura = `Mudança de política, não de visão: as bandas da política de alocação mudaram nesta edição, então os pesos das classes com score mantido também mudaram: ${demais.join('; ')}. Ler a visão pelo score, não pela variação do peso.`;
    else leitura = `Efeito da normalização, não mudança de visão: ${demais.join('; ')}. O motor divide os pesos pela soma das posições na banda, então mexer no score de uma classe move as demais.`;
  }
  return [tr?.frase || '', leitura].filter(Boolean).join(' ');
}

/** Peso final fora da banda [mín, máx] da política (a normalização pode empurrar para fora). */
export function foraDaBanda(carta) {
  const pesos = carta?.alocacao?.pesos;
  const bandas = carta?.alocacao?.bandas || bandasDa(politicaDaEdicao(carta));
  if (!pesos || !bandas) return [];
  return PERFIS.flatMap((p, i) => classesDaCarta(carta).filter((cl) => bandas[cl]?.[i]).flatMap((cl) => {
    const [mn, , mx] = bandas[cl][i];
    const w = pesos[p]?.[cl];
    return fin(w) && (w < mn - 0.005 || w > mx + 0.005) ? [{ perfil: p, classe: cl, peso: w, min: mn, max: mx }] : [];
  }));
}

function ultimoDoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}
/** A Carta vale da publicação até o fim do mês SEGUINTE ao dela (Regras da casa §7): a de dezembro, até 31/01. */
function fimDaVigencia(mes) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10);
}

const VETADAS_NO_PACK = /\b(acreditamos|entendemos|sugerimos|pode-se considerar|o cenário sugere)\b/i;

/** O que cada lado da régua manda o agente fazer. */
function acaoDoScore(score, classe) {
  if (assimetrica(classe)) return score > 0 ? 'Posição ativa autorizada até o peso da tabela §2; não exceder' : 'Não propor entrada em rebalanceamento';
  const fii = classe === 'Fundos Imobiliários' ? '; no Conservador, só Papel High Grade' : '';
  if (score >= 60) return `Posicionar o alvo na faixa ALTA da banda do perfil (peso da tabela §2)${fii}`;
  if (score >= 40) return `Alvo na meta neutra da banda${fii}`;
  return `Posicionar o alvo na faixa BAIXA da banda; não propor aumento${fii}`;
}

/** Grades condicionadas aprovadas pelo Comitê (as propostas pelo modelo e não confirmadas não valem). */
export const gradesAprovadas = (carta) => (carta?.grades || []).filter((g) => g.confirmada);

/** Diretriz de implementação de cada classe: o bloco "diretriz" da seção de classes, sem edição. */
export function diretrizesDaCarta(grupos = {}) {
  const out = {};
  for (const s of Object.values(grupos).flatMap((g) => g?.secoes || [])) {
    for (const b of s.blocos || []) if (b.tipo === 'diretriz' && b.titulo && sem(b.texto) && !out[sem(b.titulo)]) out[sem(b.titulo)] = sem(b.texto);
  }
  return out;
}

const SEM_DIRETRIZ = '(a carta não trouxe diretriz para esta classe)';
const AGREGADOS_DO_PACK = [['RV Brasil (Cons. + Agr.)', 'RV Brasil (Cons. + Agr.)'], ['Renda variável total', 'Renda variável total (RV Brasil + FII + RV Exterior)'], ['Exterior (RF + RV)', 'Exterior (RF + RV)']];

/**
 * Markdown do Context Pack no formato do pacote BW-motores-v3 (docs/bw-v3/macro-vigente-EXEMPLO.md): bloco
 * JSON com scores e grades para a proposta rodar o motor sem ler tabela, regras duras pela SAA da versão da
 * carta (teto de RF Pré por perfil, R5 e R6), grades com status, definições das classes e diretrizes da carta.
 * `publicada` decide o status; rascunho não vale para os agentes.
 */
export function contextPackDaCarta(carta, grupos = {}) {
  const mes = carta.mes;
  const nome = `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
  const cat = catalogoDoPainel(carta.painel);
  // Carta importada da edição que circulou leva a data dos dados dela (`dataDados`): leitura depois disso não entra.
  const ate = carta.dataDados || null;
  const ultimo = (pref) => cat.filter((x) => (x.id === pref || x.id.startsWith(`${pref}@`)) && (!ate || !x.data || String(x.data) <= ate)).sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')))[0];
  const lista = classesDaCarta(carta);
  const grade = lista.map((cl) => (carta.grade?.classes || []).find((l) => l.classe === cl)).filter(Boolean);
  const pesos = carta.alocacao?.pesos || {};
  const politica = carta.alocacao?.politica || POLITICA_ANTERIOR;
  const bandas = carta.alocacao?.bandas || bandasDa(politicaDaEdicao(carta)) || {};
  const maximo = (cl, k) => bandas[cl]?.[k]?.[2];
  const corte = carta.dataDados || carta.painel?.referencia || carta.comite || '';
  const vigencia = fimDaVigencia(mes);
  const status = carta.status === 'publicada' ? 'VIGENTE' : 'RASCUNHO, não usar em análise de cliente';
  const secoes = Object.values(grupos).flatMap((g) => g?.secoes || []);
  const grades = gradesAprovadas(carta);
  const temFii = lista.includes('Fundos Imobiliários');
  const L = [];

  L.push('---', 'card_id: macro-vigente', `versao: ${mes}`, `data_corte: ${corte}`, `vigencia_ate: ${vigencia}`, 'cadencia: mensal',
    'consumido_por: [Agente 4, Agente 6, Agente 7]', 'prevalece_sobre: consenso de mercado sobre ciclo de juros e posicionamento tático',
    'cede_para: nada (é a própria Carta Macro do mês, nível N2)', `derivado_de: "Carta Macro ${nome[0].toUpperCase()}${nome.slice(1)}" (técnica, Comitê de ${dataBr(carta.comite)})`,
    `politica_saa: ${politica}`, `classes: ${lista.length}`, `status: ${status}`, '---', '');

  // O que a proposta usa para rodar o motor sem ler tabela (formato do pacote, §5 da especificação da carta).
  const json = {
    versao: mes, politica_saa: politica,
    scores: Object.fromEntries(grade.map((l) => [l.classe, l.score])),
    grades: grades.map((g) => ({ nome: g.nome, evento: g.evento, data: g.data, status: g.status || 'pendente', scores: g.scores })),
  };
  L.push('```json', JSON.stringify(json, null, 2), '```', '');

  L.push('# Cartão: Posicionamento Macro Vigente', '');
  L.push(`> Gerado pelo Prisma a partir da edição de ${nome}: scores do Comitê, pesos do motor de alocação BW (Híbrido, liquidez zero, política ${politica}) e painel macro de ${dataBr(corte)}. Não editar à mão; refazer pela carta.`, '');
  if (carta.tese) L.push(`**Tese do mês:** ${sem(carta.tese)}`, '');

  L.push('## 1. REGRAS DURAS', '', '| Classe | Score | Era | Posição | Ação do agente |', '|---|---|---|---|---|');
  for (const l of grade) L.push(`| ${l.classe} | ${l.score} | ${fin(l.anterior) ? l.anterior : l.nova ? 'nova' : 'n.d.'} | ${posicaoDoScore(l.score, l.classe)} | ${acaoDoScore(l.score, l.classe)} |`);
  const tetoPre = PERFIS.map((p, k) => `${p} ${br(maximo('RF Pré', k), maximo('RF Pré', k) % 1 ? 1 : 0)}%`).join(', ');
  const tetoMm = maximo('Multimercados', 0);
  // Classe fora da carteira-alvo do perfil: banda 0 · 0 · 0 (Regras da casa §4.2, regra 2).
  const zeradas = PERFIS.map((p, k) => [p, lista.filter((cl) => (bandas[cl]?.[k] || []).length === 3 && bandas[cl][k].every((x) => x === 0))]).filter(([, cls]) => cls.length);
  L.push('', '| # | Regra | Parâmetro | Ação quando violada |', '|---|---|---|---|');
  L.push(`| R1 | RF Pré-fixada: posição alongada ativa só por diversificação | teto = máximo da banda do perfil: ${tetoPre} | RF Pré acima do teto do perfil → T-ALO-04 (Alto) |`);
  L.push(`| R2 | Multimercados: alvo 0% em todos os perfis | teto ${br(tetoMm ?? 10, 0)}% | MM > ${br(tetoMm ?? 10, 0)}% → T-ALO-05; nunca propor entrada |`);
  L.push('| R3 | Exposição internacional é redutora de risco (AV-01) | RV Exterior = 0% em Moderado ou acima | → T-ALO-03; corrigir com veículo UCITS Acc |');
  L.push('| R4 | Destino do rebalanceamento de RF: carrego em CDI e IPCA+ de qualidade | diretrizes da §2d | Ver `offshore.md` e `emissores-bancarios.md` para o veículo |');
  if (zeradas.length) L.push(`| R5 | Classe com banda 0 · 0 · 0 no perfil (hoje: ${zeradas.map(([p, cls]) => `${juntar(cls)} no ${p}`).join('; ')}) | peso-alvo 0% | Posição existente → T-ALO-09 e plano de transição; nunca "vender tudo já" |`);
  if (temFii) L.push(`| R6 | Fundos Imobiliários no Conservador | só Papel High Grade, até ${br(maximo('Fundos Imobiliários', 0), 0)}% | FII de outra sub-classe → T-ALO-10 |`);
  L.push('');

  L.push('## 2. ALVO POR PERFIL (peso do motor, % do PL)', '', `| Classe | ${PERFIS.join(' | ')} |`, `|---|${PERFIS.map(() => '---:').join('|')}|`);
  for (const cl of lista) L.push(`| ${cl} | ${PERFIS.map((p) => br(pesos[p]?.[cl])).join(' | ')} |`);
  for (const [chave, rotulo] of AGREGADOS_DO_PACK) {
    if (!PERFIS.every((p) => fin(carta.alocacao?.agregados?.[p]?.[chave]))) continue;
    L.push(`| **${rotulo}** | ${PERFIS.map((p) => br(carta.alocacao.agregados[p][chave])).join(' | ')} |`);
  }
  L.push('', 'Para o cliente, o alvo **não** é esta tabela: é o motor rodado com a liquidez de 12 meses, a discricionariedade, as restrições e as posições mantidas dele. Esta tabela é o caso Híbrido com liquidez zero, que a carta publica.');
  const cruz = fraseDoEfeitoCruzado(efeitoCruzado(carta), carta);
  if (cruz) L.push('', cruz);
  const fora = foraDaBanda(carta);
  if (fora.length) L.push('', `Peso final fora da banda da política (efeito da normalização): ${fora.map((f) => `${f.classe} no ${f.perfil} em ${br(f.peso)}% contra [${br(f.min, 1)}-${br(f.max, 1)}]`).join('; ')}.`);
  L.push('');

  L.push('## 2b. GRADES CONDICIONADAS', '');
  if (!grades.length) L.push('Nenhuma grade condicionada aprovada nesta edição.', '');
  for (const g of grades) {
    L.push(`**Grade "${g.nome}"** · evento: ${sem(g.evento) || 'n.d.'} · data: ${dataBr(g.data)} · **status: ${g.status || 'pendente'}**${g.statusFonte ? ` (fonte: ${sem(g.statusFonte)})` : ''}`, '');
    const principal = Object.fromEntries(grade.map((l) => [l.classe, l.score]));
    // Linhas: as classes que a grade muda e as que mudam de peso por causa delas (normalização).
    const linhas = lista.filter((cl) => cl in (g.scores || {}) || PERFIS.some((p) => fin(g.pesos?.[p]?.[cl]) && Math.abs(g.pesos[p][cl] - (pesos[p]?.[cl] ?? 0)) >= 0.005));
    L.push(`| Classe | Score | ${PERFIS.join(' | ')} |`, `|---|---:|${PERFIS.map(() => '---:').join('|')}|`);
    for (const cl of linhas) L.push(`| ${cl} | ${g.scores?.[cl] ?? principal[cl]} | ${PERFIS.map((p) => br(g.pesos?.[p]?.[cl])).join(' | ')} |`);
    L.push('');
  }
  if (grades.length) L.push('Enquanto `pendente`: executar a parte da proposta que não depende da grade; classes que a grade muda entram por último.', 'Depois da data: o status passa a `materializada` (a proposta roda com estes scores) ou `descartada`.', '');

  L.push('## 2c. O QUE ENTRA EM CADA CLASSE', '', '| Classe | Definição |', '|---|---|');
  for (const cl of lista) L.push(`| ${cl} | ${DEFINICOES_CLASSES[cl] || 'n.d.'} |`);
  if (!temFii) L.push('', 'Carta de 10 classes: fundo imobiliário entra pela sub-classe (Tijolo em RV Conservadora; papel, híbrido e FoF em RV Agressiva; Fiagro em Alternativos), e a sub-classe fica registrada na posição.');
  L.push('');

  // Carta importada não tem grupos: a diretriz de cada classe vem gravada na edição (`diretrizes`), tirada do texto dela.
  const diretrizes = { ...(carta.diretrizes || {}), ...diretrizesDaCarta(grupos) };
  L.push('## 2d. DIRETRIZES DE IMPLEMENTAÇÃO (texto da carta, sem edição)', '', '| Classe | Diretriz |', '|---|---|');
  for (const cl of lista) L.push(`| ${cl} | ${diretrizes[cl] ? diretrizes[cl].replace(/\|/g, '/') : SEM_DIRETRIZ} |`);
  L.push('');

  const leituras = [
    ['Meta Selic', ultimo('selic')], ['CDI real (Selic menos IPCA 12m)', ultimo('casa.cdireal')], ['IPCA 12 meses', ultimo('ipca.12m')],
    ['Juro real ETTJ, pico da curva', ultimo('casa.juroreal.pico')], ['Implícita 5 anos menos o teto', ultimo('casa.implicita.5a.menosteto')],
    ['DI jan/27', ultimo('di.F27')], ['DI jan/31', ultimo('di.F31')], ['Inclinação da pré', ultimo('casa.pre.inclinacao')],
    ['Dólar (PTAX)', ultimo('ptax')], ['Ibovespa', ultimo('ibov')], ['IFIX', ultimo('ifix')], ['Treasury 10 anos', ultimo('ust10')], ['Brent', ultimo('brent')],
  ].filter(([, f]) => f);
  L.push(`## 3. LEITURAS DE MERCADO (data de corte: ${dataBr(corte)})`, '', '| Indicador | Valor | Data | Fonte |', '|---|---|---|---|');
  for (const [rot, f] of leituras) L.push(`| ${rot} | ${f.unidade === 'R$' || f.unidade === 'US$' ? `${f.unidade} ${br(f.valor, f.casas ?? 2)}` : `${br(f.valor, f.casas ?? 2)}${f.unidade === '%' ? '%' : f.unidade ? ` ${f.unidade}` : ''}`} | ${dataBr(f.data)} | ${f.fonte || 'painel BW'} |`);
  L.push('', 'Número desta tabela só vai ao cliente com a data ao lado. Depois do fim da vigência, atualizar via N5 com fonte e data (`cards/00` §2).', '');

  L.push('## 4. GATILHOS QUE ESTE CARD ALIMENTA', '', '| ID | Parâmetro fornecido |', '|---|---|',
    '| T-ALO-01 / T-ALO-02 | bandas da `politica_saa` e direção do alvo pelo score |',
    '| T-ALO-03 | exterior como redutor de risco (R3) |', '| T-ALO-04 | teto de RF Pré por perfil (R1) |', '| T-ALO-05 | alvo 0% em Multimercados (R2) |',
    ...(zeradas.length ? ['| T-ALO-09 | classes fora da SAA do perfil (R5) |'] : []),
    ...(temFii ? ['| T-ALO-10 | sub-classe de FII no Conservador (R6) |'] : []),
    '| T-ALO (impacto) | retornos esperados: usar só as projeções BW abaixo; sem elas, reportar o gap em pp e R$ |', '');
  const proj = (carta.projecoes || []).filter((p) => fin(p.valor));
  if (proj.length) {
    L.push('Projeções BW da edição:', '', '| Indicador | Ano | Valor |', '|---|---|---|');
    for (const p of proj) L.push(`| ${p.indicador} | ${p.ano} | ${br(p.valor)} |`);
    L.push('');
  }

  const consSemRv = ['RV Conservadora', 'RV Agressiva', 'RV Exterior'].every((cl) => (bandas[cl]?.[0] || []).every((x) => x === 0));
  L.push('## 5. ANTI-VIESES DESTE TEMA', '', '| # | Viés genérico | Posição BW | Consequência operacional |', '|---|---|---|---|',
    '| AV-05 | "A Selic vai cair, travar pré longo é a jogada." | O ciclo é capturado por IPCA+ de qualidade e carrego CDI, não por duration pré. | RF Pré acima do teto do perfil dispara T-ALO-04 mesmo que a tese de queda esteja correta. |',
    '| AV-11 | "Todo cliente precisa de multimercado para descorrelacionar." | Alvo 0% em todos os perfis; teto 10%. | Nunca propor entrada em MM. |',
    `| AV-01 | "Exterior é agressivo; conservador fica fora." | Exterior é redutor de risco.${consSemRv ? ' No Conservador, entra por RF Exterior.' : ''} | O perfil decide a composição do offshore, não se ele existe. |`,
    ...(consSemRv ? ['| AV-13 | "Conservador precisa de um pouco de bolsa." | Revisão 1 (04/11/2026): Conservador sem RV e sem Alternativos. | Posição existente vai para a transição (R5), não para o alvo. |'] : []),
    ...(temFii ? ['| novo | "FII é renda variável" ou "FII de papel é renda fixa." | Classe própria; o risco é lido pela sub-classe. | Classificar pela sub-classe; no Conservador, só Papel High Grade. |'] : []),
    '| novo | "Mudou o peso, mudou a visão." | Pela normalização, classe com score parado também muda de peso. | Ler a visão pelo score (§1), não pela variação do peso. |', '');

  const narrativa = [sem(carta.tese), ...secoes.filter((s) => ['posicionamento', 'alocacao', 'classes'].includes(s.id)).map((s) => sem(s.manchete))]
    .filter((t) => t && !VETADAS_NO_PACK.test(t)).slice(0, 5);
  L.push('## 6. NARRATIVA PRONTA (Agente 7)', '', ...narrativa.map((t) => `- "${t}"`), '');

  L.push('## 7. LIMITES', '',
    `- **Bandas:** \`saa.json\`, versão \`${politica}\`. O alvo do cliente sai do motor com os dados dele (liquidez, restrições, posições mantidas).`,
    '- **Não cobre:** seleção de ativo (cartões de universo), emissor bancário, veículo offshore, curto prazo intramês.',
    `- **Vencimento:** depois de ${dataBr(vigencia)}, a proposta continua usando este pack com alerta ao consultor; a regra de Carta Macro do mês para gerar a apresentação continua valendo.`,
    '- **Fora do mandato:** necessidade que a §1 não cobre → `FORA DO MANDATO BW, encaminhar à mesa`.');
  return `${L.join('\n')}\n`;
}

const juntar = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);

/**
 * Checklist de aceite do Context Pack (Padrão das duas versões, §4, e o formato do pacote BW-motores-v3), na
 * parte testável por código: front-matter, bloco JSON legível, uma linha por classe da versão na §2 (11 na
 * 2026-12), §2d com a diretriz de cada classe, e o resto que já se conferia.
 */
export function conferirContextPack(md) {
  const falhas = [];
  for (const campo of ['card_id', 'versao', 'data_corte', 'vigencia_ate', 'cadencia', 'consumido_por', 'politica_saa', 'classes']) {
    if (!new RegExp(`^${campo}: \\S`, 'm').test(md)) falhas.push(`front-matter sem ${campo}`);
  }
  const bloco = md.match(/```json\n([\s\S]*?)\n```/);
  let json = null;
  try { json = bloco ? JSON.parse(bloco[1]) : null; } catch { json = null; }
  if (!json) falhas.push('sem o bloco JSON (versao, politica_saa, scores, grades)');
  else if (!json.versao || !json.politica_saa || typeof json.scores !== 'object' || !Array.isArray(json.grades)) falhas.push('bloco JSON incompleto');
  const nClasses = Number((md.match(/^classes: (\d+)$/m) || [])[1]);
  const politica = (md.match(/^politica_saa: (\S+)$/m) || [])[1];
  if (politica === '2026-12' && nClasses !== 11) falhas.push(`política 2026-12 com ${nClasses} classes`);
  const secao = (titulo) => { const i = md.indexOf(titulo); if (i < 0) return null; const resto = md.slice(i + titulo.length); const fim = resto.search(/\n## /); return fim < 0 ? resto : resto.slice(0, fim); };
  const linhas = (t) => (t || '').split('\n').filter((l) => /^\| [^-*|]/.test(l) && !/^\| Classe \|/.test(l));
  const alvo = secao('## 2. ALVO POR PERFIL');
  if (!alvo) falhas.push('sem a §2 (alvo por perfil)');
  else if (fin(nClasses) && linhas(alvo).length !== nClasses) falhas.push(`§2 com ${linhas(alvo).length} linhas de classe, e a versão tem ${nClasses}`);
  const dir = secao('## 2d. DIRETRIZES');
  if (!dir) falhas.push('sem a §2d (diretrizes de implementação)');
  else {
    if (fin(nClasses) && linhas(dir).length !== nClasses) falhas.push(`§2d com ${linhas(dir).length} classes, e a versão tem ${nClasses}`);
    const faltam = linhas(dir).filter((l) => l.includes(SEM_DIRETRIZ)).map((l) => l.split('|')[1].trim());
    if (faltam.length) falhas.push(`§2d sem diretriz para ${juntar(faltam)}`);
  }
  if (!/## 2b\. GRADES CONDICIONADAS/.test(md)) falhas.push('sem a §2b (grades condicionadas)');
  if (!/## 2c\. O QUE ENTRA EM CADA CLASSE/.test(md)) falhas.push('sem a §2c (definição das classes)');
  if (/\| R1a \|/.test(md)) falhas.push('linha R1a (conflito de bandas, resolvido pela régua única)');
  if (VETADAS_NO_PACK.test(md)) falhas.push('frase com "acreditamos", "entendemos", "sugerimos" ou "pode-se considerar"');
  if (!/## 5\. ANTI-VIESES/.test(md)) falhas.push('sem seção de anti-vieses');
  if (!/## 7\. LIMITES/.test(md)) falhas.push('sem seção de limites');
  if (/n\.d\. \| n\.d\./.test(md)) falhas.push('linha de alvo sem peso');
  return falhas;
}
