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

export function fraseDoEfeitoCruzado(itens) {
  if (!itens.length) return '';
  const pp = (v) => (Math.abs(v) < 0.005 ? '0,00' : `${v > 0 ? '+' : '−'}${br(Math.abs(v))}`);
  const partes = itens.map((x) => `${x.classe} (score ${x.score} mantido) variou de ${pp(x.de)} a ${pp(x.ate)} pp entre os perfis`);
  return `Efeito da normalização, não mudança de visão: ${partes.join('; ')}. O motor divide os pesos pela soma das posições na banda, então mexer no score de uma classe move as demais.`;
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

const VETADAS_NO_PACK = /\b(acreditamos|entendemos|sugerimos|pode-se considerar|o cenário sugere)\b/i;

/** O que cada lado da régua manda o agente fazer. */
function acaoDoScore(score, classe) {
  if (assimetrica(classe)) return score > 0 ? 'Posição ativa autorizada até o peso da tabela §2; não exceder' : 'Não propor entrada em rebalanceamento';
  if (score >= 60) return 'Posicionar o alvo na faixa ALTA da banda do perfil (peso da tabela §2)';
  if (score >= 40) return 'Alvo na meta neutra da banda';
  return 'Posicionar o alvo na faixa BAIXA da banda; não propor aumento';
}

/** Markdown do Context Pack. `publicada` decide o status; rascunho não vale para os agentes. */
export function contextPackDaCarta(carta, grupos = {}) {
  const mes = carta.mes;
  const nome = `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
  const cat = catalogoDoPainel(carta.painel);
  const ultimo = (pref) => cat.filter((x) => x.id === pref || x.id.startsWith(`${pref}@`)).sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')))[0];
  const grade = classesDaCarta(carta).map((cl) => (carta.grade?.classes || []).find((l) => l.classe === cl)).filter(Boolean);
  const pesos = carta.alocacao?.pesos || {};
  const variacoes = carta.alocacao?.variacoes || {};
  const politica = carta.alocacao?.politica || POLITICA_ANTERIOR;
  const corte = carta.painel?.referencia || carta.comite || '';
  const status = carta.status === 'publicada' ? 'VIGENTE' : 'RASCUNHO, não usar em análise de cliente';
  const secoes = Object.values(grupos).flatMap((g) => g?.secoes || []);
  const pre = grade.find((l) => l.classe === 'RF Pré');
  const mm = grade.find((l) => l.classe === 'Multimercados');
  const L = [];

  L.push('---', 'card_id: macro-vigente', `versao: ${mes}`, `data_corte: ${corte}`, `vigencia_ate: ${ultimoDoMes(mes)}`, 'cadencia: mensal',
    'consumido_por: [Agente 4, Agente 7]', 'prevalece_sobre: consenso de mercado sobre ciclo de juros e posicionamento tático',
    'cede_para: nada (é a própria Carta Macro do mês, nível N2)', `derivado_de: "Carta Macro ${nome[0].toUpperCase()}${nome.slice(1)}" (técnica, Comitê de ${dataBr(carta.comite)})`,
    `politica_saa: ${politica}`, `status: ${status}`, '---', '');
  L.push('# Cartão — Posicionamento Macro Vigente', '');
  L.push(`> Gerado pelo Prisma a partir da edição de ${nome}: scores do Comitê, pesos do motor de alocação BW (Híbrido, liquidez zero) e painel macro de ${dataBr(corte)}. Não editar à mão; refazer pela carta.`, '');
  if (carta.tese) L.push(`**Tese do mês:** ${sem(carta.tese)}`, '');

  L.push('## 1. REGRAS DURAS', '', '| Classe | Score | Era | Posição | Ação do agente |', '|---|---|---|---|---|');
  for (const l of grade) L.push(`| ${l.classe} | ${l.score} | ${fin(l.anterior) ? l.anterior : 'n.d.'} | ${posicaoDoScore(l.score, l.classe)} | ${acaoDoScore(l.score, l.classe)} |`);
  L.push('', '| # | Regra | Parâmetro | Ação quando violada |', '|---|---|---|---|');
  L.push(`| R1 | RF Pré-fixada: posição alongada ativa desaconselhada, exceto diversificação estrita | teto 10% do PL (mandato); score do mês ${pre ? pre.score : 'n.d.'} | RF Pré > 10% do PL → T-ALO-04 (Alto) |`);
  const preAcima = PERFIS.filter((p) => pesos[p]?.['RF Pré'] > 10.005);
  if (preAcima.length) L.push(`| R1a | Pendência do Comitê: o peso do motor em RF Pré passa do teto do mandato | ${preAcima.map((p) => `${p} ${br(pesos[p]['RF Pré'])}%`).join(', ')} | T-ALO-04 continua disparando acima de 10%, inclusive em cliente que segue a carteira-modelo; registrar D-nn no Bloco 8 até o Comitê decidir |`);
  L.push(`| R2 | Multimercados: alvo 0% em todos os perfis | teto 10%; score do mês ${mm ? mm.score : 'n.d.'} | MM > 10% → T-ALO-05; nunca propor entrada |`);
  L.push('| R3 | Exposição internacional é redutora de risco (AV-01) | RV Exterior = 0% em Moderado ou acima | → T-ALO-03; corrigir com veículo UCITS Acc |');
  L.push('| R4 | Destino do rebalanceamento de RF: carrego em CDI e IPCA+ de qualidade, nos pesos da §2 | — | Ver `offshore.md` e `emissores-bancarios.md` para o veículo |', '');

  L.push('## 2. ALVO POR PERFIL (peso do motor, % do PL)', '', `| Classe | ${PERFIS.join(' | ')} |`, `|---|${PERFIS.map(() => '---:').join('|')}|`);
  for (const cl of classesDaCarta(carta)) L.push(`| ${cl} | ${PERFIS.map((p) => `${br(pesos[p]?.[cl])}${fin(variacoes[p]?.[cl]) && Math.abs(variacoes[p][cl]) >= 0.005 ? ` (${variacoes[p][cl] > 0 ? '+' : '−'}${br(Math.abs(variacoes[p][cl]))})` : ''}`).join(' | ')} |`);
  L.push('', 'Entre parênteses, a variação em pp contra a edição anterior. Para cliente com liquidez de 12 meses, a liquidez entra inteira em RF Pós e as demais classes encolhem na proporção: RF Pós acima da banda é desenho, não erro.');
  const cruz = fraseDoEfeitoCruzado(efeitoCruzado(carta));
  if (cruz) L.push('', cruz);
  const fora = foraDaBanda(carta);
  if (fora.length) L.push('', `Peso final fora da banda da política (efeito da normalização): ${fora.map((f) => `${f.classe} no ${f.perfil} em ${br(f.peso)}% contra [${br(f.min, 1)}-${br(f.max, 1)}]`).join('; ')}.`);
  L.push('');

  const leituras = [
    ['Meta Selic', ultimo('selic')], ['CDI real (Selic menos IPCA 12m)', ultimo('casa.cdireal')], ['IPCA 12 meses', ultimo('ipca.12m')],
    ['Juro real ETTJ, pico da curva', ultimo('casa.juroreal.pico')], ['Implícita 5 anos menos o teto', ultimo('casa.implicita.5a.menosteto')],
    ['DI jan/27', ultimo('di.F27')], ['DI jan/31', ultimo('di.F31')], ['Inclinação da pré', ultimo('casa.pre.inclinacao')],
    ['Dólar (PTAX)', ultimo('ptax')], ['Ibovespa', ultimo('ibov')], ['Treasury 10 anos', ultimo('ust10')], ['Brent', ultimo('brent')],
  ].filter(([, f]) => f);
  L.push(`## 3. LEITURAS DE MERCADO (data de corte: ${dataBr(corte)})`, '', '| Indicador | Valor | Data | Fonte |', '|---|---|---|---|');
  for (const [rot, f] of leituras) L.push(`| ${rot} | ${f.unidade === 'R$' || f.unidade === 'US$' ? `${f.unidade} ${br(f.valor, f.casas ?? 2)}` : `${br(f.valor, f.casas ?? 2)}${f.unidade === '%' ? '%' : f.unidade ? ` ${f.unidade}` : ''}`} | ${dataBr(f.data)} | ${f.fonte || 'painel BW'} |`);
  L.push('', 'Número desta tabela só vai ao cliente com a data ao lado. Depois do fim da vigência, atualizar via N5 com fonte e data (`cards/00` §2).', '');

  L.push('## 4. GATILHOS QUE ESTE CARD ALIMENTA', '', '| ID | Parâmetro fornecido |', '|---|---|',
    '| T-ALO-01 / T-ALO-02 | direção do alvo dentro da banda, pela tabela §1 e pelos pesos da §2 |',
    '| T-ALO-03 | exterior como redutor de risco (R3) |', '| T-ALO-04 | teto de 10% em RF Pré e o score do mês (R1) |', '| T-ALO-05 | alvo 0% em Multimercados (R2) |',
    '| T-ALO (impacto) | retornos esperados: usar só as projeções BW abaixo; sem elas, reportar o gap em pp e R$ |', '');
  const proj = (carta.projecoes || []).filter((p) => fin(p.valor));
  if (proj.length) {
    L.push('Projeções BW da edição:', '', '| Indicador | Ano | Valor |', '|---|---|---|');
    for (const p of proj) L.push(`| ${p.indicador} | ${p.ano} | ${br(p.valor)} |`);
    L.push('');
  }

  L.push('## 5. ANTI-VIESES DESTE TEMA', '', '| # | Viés genérico | Posição BW | Consequência operacional |', '|---|---|---|---|',
    '| AV-05 | "A Selic vai cair, travar pré longo é a jogada." | O ciclo é capturado por IPCA+ de qualidade e carrego CDI, não por duration pré. | RF Pré > 10% dispara T-ALO-04 mesmo que a tese de queda esteja correta. |',
    '| AV-11 | "Todo cliente precisa de multimercado para descorrelacionar." | Alvo 0% em todos os perfis; teto 10%. | Nunca propor entrada em MM. |',
    '| AV-01 | "Exterior é agressivo; conservador fica fora." | Exterior é redutor de risco: jurisdição, moeda forte, sucessão. | O perfil decide a composição interna do offshore, não se ele existe. |',
    '| — | "Com CDI alto, renda variável não faz sentido." | A tese de RV Brasil é renda recorrente e defesa. | Não zerar RV por nível de Selic; seguir os pesos da §2. |',
    '| — | "Mudou o peso, mudou a visão." | Pelo efeito da normalização, classe com score parado também muda de peso. | Ler a visão pelo score (§1), não pela variação do peso. |', '');

  const narrativa = [sem(carta.tese), ...secoes.filter((s) => ['posicionamento', 'alocacao', 'classes'].includes(s.id)).map((s) => sem(s.manchete))]
    .filter((t) => t && !VETADAS_NO_PACK.test(t)).slice(0, 5);
  L.push('## 6. NARRATIVA PRONTA (Agente 7)', '', ...narrativa.map((t) => `- "${t}"`), '');

  L.push('## 7. LIMITES', '',
    '- **Não define bandas.** Os pesos da §2 saem das bandas SAA do motor da carta; as bandas do mandato de análise de carteira estão na SKILL.md §Agente 4 e não coincidem com estas (pendência do Comitê). Aqui só se lê a DIREÇÃO do alvo.',
    '- **Não cobre:** seleção de ativo (cards de universo), emissor bancário, veículo offshore, cenário eleitoral, curto prazo intramês.',
    `- **Vencimento:** depois de ${dataBr(ultimoDoMes(mes))}, a proposta usa esta versão e mostra um alerta ao consultor (alto depois de 45 dias); nunca bloqueia compra (decisão de 17/11/2026).`,
    '- **Fora do mandato:** necessidade que a tabela §1 não cobre → `FORA DO MANDATO BW — encaminhar à mesa`.');
  return `${L.join('\n')}\n`;
}

/** Checklist de aceite do Context Pack (Padrão das duas versões, §4), na parte testável por código. */
export function conferirContextPack(md) {
  const falhas = [];
  for (const campo of ['card_id', 'versao', 'data_corte', 'vigencia_ate', 'cadencia', 'consumido_por']) {
    if (!new RegExp(`^${campo}: \\S`, 'm').test(md)) falhas.push(`front-matter sem ${campo}`);
  }
  if (VETADAS_NO_PACK.test(md)) falhas.push('frase com "acreditamos", "entendemos", "sugerimos" ou "pode-se considerar"');
  if (!/## 5\. ANTI-VIESES/.test(md)) falhas.push('sem seção de anti-vieses');
  if (!/## 7\. LIMITES/.test(md)) falhas.push('sem seção de limites');
  if (/n\.d\. \| n\.d\./.test(md)) falhas.push('linha de alvo sem peso');
  return falhas;
}
