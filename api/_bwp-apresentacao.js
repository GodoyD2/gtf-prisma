// Agente 7 · Orquestrador: redige a apresentação da proposta a partir dos números prontos
// (especificação, §7.8 e §8). O modelo NÃO calcula: recebe o catálogo de fatos da análise e
// escreve títulos-achado e pontos curtos. Tabela, KPI e gráfico saem do código. Todo número do
// texto é conferido contra o catálogo; ponto com número sem origem ou com termo vetado sai.
//
// Travas da especificação: sem Carta Macro publicada o Agente 7 não roda; sem Bloco 1 selado não
// há análise. O Bloco 8 (divergência do modelo com a casa) nunca entra na peça.

import { chamarClaude, MODELO } from './_claude.js';
import { extrairNumeros, TERMOS_VETADOS } from './_bw-verificar.js';
import { taxaEmTexto, equivalenteBruto } from '../app/js/taxa.js';
import { alvoDaProposta } from '../app/js/bwp-alvo.js';
import { nomeDoAchado, temaDoAchado, PRIORIDADE, nomesDasPosicoes, RE_CODIGO, SO_PARA_A_MESA } from '../app/js/bwp-linguagem.js';

const fin = Number.isFinite;
const erro = (status, message) => Object.assign(new Error(message), { status });
export const PREVISAO_SLIDES_USD = 0.3;
export const CHAVES = ['visao', 'diagnostico', 'cenario', 'alocacao', 'implementacao', 'tributacao', 'liquidez', 'produtos', 'custos', 'plano_fase1', 'plano_fase2', 'plano_fase3', 'proximos'];
const CLASSES = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'Multimercados', 'RV Conservadora', 'RV Agressiva', 'RV Exterior', 'Alternativos', 'Previdência'];

const br = (v, c = 2) => (fin(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) : 'n.d.');
const reais = (v) => `R$ ${br(v, 0)}`;

/**
 * Movimentos propostos por classe: alvo da carta (motor, perfil do cliente) contra o atual, em R$.
 * Determinístico. Classe coberta por cartão vencido há mais de 45 dias não recebe compra.
 */
export function movimentosPropostos(p, a, carta) {
  const alvo = alvoDaProposta(a.alocacao.classes, carta?.pesos?.[p.bloco0?.perfil]);
  if (!alvo) return [];
  return CLASSES.map((cl) => {
    const atual = a.alocacao.classes.find((c) => c.classe === cl);
    const alvoPct = alvo[cl] ?? 0;
    const alvoR = (alvoPct / 100) * a.pl;
    const delta = alvoR - atual.valor;
    const compraSuspensa = delta > 0 && a.semCompra.includes(cl);
    // RV Agressiva não tem cartão de universo: comprar nela não tem destino nomeável (T-PROD-09).
    const semUniverso = delta > 0 && cl === 'RV Agressiva';
    return { classe: cl, atualPct: atual.pct, alvoPct, atual: atual.valor, alvo: alvoR, delta, compraSuspensa, semUniverso };
  }).filter((m) => Math.abs(m.delta) >= Math.max(1000, a.pl * 0.002)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
}

// Destino da troca em palavras de cliente: o cartão escreve para a mesa ("escalar à mesa", nome de
// arquivo de cartão), e a apresentação não pode mostrar isso.
function destinoCliente(t) {
  const x = String(t || '');
  if (!x || /nenhum no universo|escalar/i.test(x)) return 'A definir com a equipe BW';
  if (/acoes-conservadoras/.test(x)) return 'Carteira de ações conservadoras da casa';
  if (/FIIs/.test(x)) return 'FII da carteira recomendada, mesma estratégia';
  return `${x}, ETF irlandês de acumulação`;
}

/** Trocas de veículo e vendas que o diagnóstico determina, com o substituto do cartão. */
export function trocasDeterminadas(p, a) {
  const manter = new Set(p.bloco0?.manter || []);
  const out = [];
  for (const [i, x] of a.produtos.porAid.entries()) {
    const pos = p.posicoes[i];
    if (manter.has(pos.aid)) continue;
    const base = { aid: pos.aid, descricao: pos.descricao, valor: pos.valor };
    if (x.tier === 3) out.push({ ...base, acao: 'Vender: emissor fora do filtro de solvência da casa', destino: 'CDB de banco de primeira linha ou título público' });
    else if (x.card === 'offshore' && x.adere === 'não') out.push({ ...base, acao: pos.subclasse === 'COE' ? 'Não renovar no vencimento' : 'Trocar o veículo', destino: destinoCliente(x.substituto) });
    else if (x.card === 'fiis-recomendados' && x.adere === 'não') out.push({ ...base, acao: 'Trocar o FII', destino: destinoCliente(x.substituto) });
    else if (x.card === 'acoes-conservadoras' && x.adere === 'não') out.push({ ...base, acao: 'Migrar para o universo conservador', destino: destinoCliente(x.substituto) });
  }
  return out;
}

/** Catálogo de fatos: tudo que o texto pode citar, já no formato da tela. */
export function fatosDaProposta(p, a, carta) {
  const F = [];
  const add = (id, rotulo, valor, texto) => { if (fin(valor)) F.push({ id, rotulo, valor, texto }); };
  const b = p.bloco0 || {};
  add('pl', 'Patrimônio consolidado', a.pl, reais(a.pl));
  add('posicoes', 'Número de posições', a.selo.posicoes, String(a.selo.posicoes));
  add('isento.pct', '% do patrimônio em ativos isentos', a.tributacao.pctIsento, `${br(a.tributacao.pctIsento, 1)}%`);
  add('rftrib.pct', '% em renda fixa tributada', a.tributacao.pctRfTributada, `${br(a.tributacao.pctRfTributada, 1)}%`);
  add('imediata', 'Liquidez imediata (R$)', a.liquidez.imediata, reais(a.liquidez.imediata));
  add('imediata.pct', 'Liquidez imediata (% do PL)', a.liquidez.pctImediata, `${br(a.liquidez.pctImediata, 1)}%`);
  add('reserva.pct', 'Reserva mínima do perfil (% do PL)', a.liquidez.reservaMinPct, `${br(a.liquidez.reservaMinPct, 0)}%`);
  add('reserva', 'Reserva mínima do perfil (R$)', a.liquidez.reservaMin, reais(a.liquidez.reservaMin));
  if (b.necessidadeCaixa?.tipo === 'mensal') add('retirada', 'Retirada mensal declarada', b.necessidadeCaixa.valor, reais(b.necessidadeCaixa.valor));
  add('horizonte', 'Horizonte (anos)', b.horizonteAnos, String(b.horizonteAnos));
  for (const c of a.alocacao.classes) {
    add(`classe.${c.classe}.pct`, `${c.classe}: % atual`, c.pct, `${br(c.pct, 1)}%`);
    add(`classe.${c.classe}.valor`, `${c.classe}: R$ atual`, c.valor, reais(c.valor));
    if (c.desvio) add(`classe.${c.classe}.desvio`, `${c.classe}: desvio da banda (pp)`, c.desvio, `${br(c.desvio, 1)} pp`);
    if (fin(c.min)) { add(`classe.${c.classe}.min`, `${c.classe}: mínimo da banda`, c.min, `${br(c.min, 0)}%`); add(`classe.${c.classe}.max`, `${c.classe}: máximo da banda`, c.max, `${br(c.max, 0)}%`); }
  }
  for (const m of movimentosPropostos(p, a, carta)) {
    add(`mov.${m.classe}.alvo`, `${m.classe}: alvo da carta (% do PL)`, m.alvoPct, `${br(m.alvoPct, 2)}%`);
    add(`mov.${m.classe}.delta`, `${m.classe}: movimento proposto (R$)`, m.delta, reais(m.delta));
  }
  for (const [k, g] of a.gatilhos.entries()) {
    const id = `g${k + 1}.${g.id}`;
    if (fin(g.principal)) add(`${id}.principal`, `${nomeDoAchado(g.id)} (${nomesDasPosicoes(g.aids, p.posicoes) || 'carteira'}): valor em risco ou a cobrir`, g.principal, reais(g.principal));
    if (fin(g.anual)) add(`${id}.anual`, `${nomeDoAchado(g.id)}: impacto anual`, g.anual, reais(g.anual));
    if (Array.isArray(g.anual)) { add(`${id}.anual.min`, `${nomeDoAchado(g.id)}: impacto anual mínimo`, g.anual[0], reais(g.anual[0])); add(`${id}.anual.max`, `${nomeDoAchado(g.id)}: impacto anual máximo`, g.anual[1], reais(g.anual[1])); }
    if (Array.isArray(g.noAto)) { add(`${id}.ato.min`, `${nomeDoAchado(g.id)}: custo no ato, mínimo`, g.noAto[0], reais(g.noAto[0])); add(`${id}.ato.max`, `${nomeDoAchado(g.id)}: custo no ato, máximo`, g.noAto[1], reais(g.noAto[1])); }
    // Parâmetro que a própria fórmula do gatilho usa (teto do FGC, 40% de estate tax, dias até o
    // vencimento) é número calculado pelo código, citável.
    for (const [j, n] of extrairNumeros(g.formula || '').entries()) add(`${id}.f${j}`, `${nomeDoAchado(g.id)}: parâmetro`, n.valor, n.bruto);
    if (fin(g.principal)) add(`${id}.pctpl`, `${nomeDoAchado(g.id)}: % do patrimônio`, (g.principal / a.pl) * 100, `${br((g.principal / a.pl) * 100, 1)}%`);
  }
  for (const f of a.tributacao.fgc) { add(`fgc.${f.instituicao}.total`, `Exposição em ${f.instituicao}`, f.total, reais(f.total)); if (f.excedente) add(`fgc.${f.instituicao}.exc`, `Acima do FGC em ${f.instituicao}`, f.excedente, reais(f.excedente)); }
  add('custo.total', 'Custo total estimado (R$/ano)', a.custos.total, reais(a.custos.total));
  add('custo.pct', 'Custo total estimado (% a.a.)', a.custos.pctTotal, `${br(a.custos.pctTotal, 2)}%`);
  add('taxabw', 'Taxa BW estimada (R$/ano)', a.custos.taxaBwAnual, reais(a.custos.taxaBwAnual));
  add('taxabw.pct', 'Taxa BW estimada (% a.a.)', a.custos.pctTaxaBw, `${br(a.custos.pctTaxaBw, 2)}%`);
  for (const [k, v] of Object.entries(a.liquidez.buckets)) { add(`bucket.${k}`, `Liquidez ${k} (R$)`, v.valor, reais(v.valor)); add(`bucket.${k}.pct`, `Liquidez ${k} (% do PL)`, (v.valor / a.pl) * 100, `${br((v.valor / a.pl) * 100, 1)}%`); }
  for (const m of a.liquidez.descobertos.slice(0, 6)) add(`desc.${m.mes}`, `Descoberto em ${m.mes.slice(5)}/${m.mes.slice(0, 4)} (gap acumulado)`, m.gap, reais(m.gap));
  for (const x of p.posicoes) add(`pos.${x.aid}`, `${x.descricao}`, x.valor, reais(x.valor));
  // A taxa contratada vem no nome da posição ("CDB BANCO GENIAL 118% CDI"): é dado da fonte, citável.
  for (const x of p.posicoes) for (const [k, n] of extrairNumeros(x.descricao || '').entries()) add(`desc.${x.aid}.${k}`, `${x.aid}: número da descrição`, n.valor, n.bruto);
  for (const l of carta?.grade || []) add(`score.${l.classe}`, `Score da carta para ${l.classe}`, l.score, String(l.score));
  add('mediana', 'Posição mediana (R$)', a.produtos.mediana, reais(a.produtos.mediana));
  // Taxa contratada de cada posição, o equivalente bruto do isento e a referência do Tesouro da carta.
  for (const x of p.posicoes) {
    if (fin(x.taxa)) add(`taxa.${x.aid}`, `${x.descricao}: taxa contratada`, x.taxa, taxaEmTexto(x));
    const e = equivalenteBruto(x);
    if (e) add(`taxa.${x.aid}.bruto`, `${x.descricao}: equivalente bruto a 15% de IR`, e.taxa, taxaEmTexto(e));
  }
  for (const [cl, lista] of Object.entries(carta?.referencias || {})) if (Array.isArray(lista)) for (const t of lista) add(`ref.${t.titulo}`, `Referência ${cl}: ${t.titulo}`, t.taxa, t.indexador === 'CDI+' ? `Selic + ${br(t.taxa, 2)}%` : taxaEmTexto(t));
  if (fin(carta?.referencias?.selic)) add('selic', 'Meta Selic', carta.referencias.selic, `${br(carta.referencias.selic, 2)}%`);
  return F;
}

const SISTEMA = `Você é o Agente 7 (Orquestrador) da Brazil Wealth: redige o texto da apresentação de
diagnóstico patrimonial de um cliente a partir de números JÁ CALCULADOS. Você não calcula, não
classifica e não recomenda nada fora do que o diagnóstico traz.

REGRAS DURAS
1. Todo número que você escrever está no CATÁLOGO DE FATOS, escrito como lá ("R$ 180.000",
   "5,6%"). Número que não está no catálogo não existe. Contagem pequena (3 fases, 2 custódias) e
   ano são permitidos. Sem número, escreva sem número.
2. Título de slide é ACHADO, não tema: "R$ 180.000, ou 5,6% do patrimônio, em emissor fora do filtro
   de solvência", não "Produtos". Até 14 palavras.
3. Pontos: de 2 a 4 por slide, uma frase cada, até 28 palavras. Números antes de adjetivos.
4. Voz BW: fria, factual, impessoal. Sem metáfora, sem adjetivo emocional, sem "nós", sem
   "acreditamos", "vale notar", "importante notar", "robusto", "extremamente", "claramente".
   Português do Brasil, vírgula decimal. Use "taxa de consultoria", "movimentos propostos",
   "posição atual", "estratégia proposta".
5. Visão da casa: exterior é redutor de risco; o veículo é UCITS irlandês de acumulação; tier do
   emissor precede taxa; FII passa no filtro estrutural antes do yield; multimercado tem alvo zero;
   COE não é conservador. Ativo fora do universo dos cartões: "fora do universo recomendado pela
   casa". Nunca sugira ativo que o diagnóstico não nomeia.
6. O ponto principal é o fio: abre o diagnóstico e o plano. Não repita o mesmo alerta em dois slides.
7. Restrição e posição a manter que o cliente declarou são respeitadas: não proponha vender o que
   ele quer manter.
8. Achado que não disparou não é mencionado.
9. O leitor é o CLIENTE. Nunca escreva código interno: nada de A01, T-CRED-03, [P/L CEGO],
    "Bloco", "SELO", "gatilho", "Agente" ou "AV-". Chame a posição pelo nome ("o CDB do Banco
    Genial") e o problema em palavras ("acima da garantia do FGC"). Nada de "Tier": diga
   "banco de primeira linha" ou "fora do filtro de solvência da casa".
10. Data como DD/MM/AAAA, nunca AAAA-MM-DD. Não some nem combine números: cite cada um.
11. Não transcreva a fórmula do gatilho: diga o efeito com o número que importa ("até R$ 27.999 de
    imposto sucessório sobre o SPY", não "40% sobre US$ 72.727 menos US$ 60.000").`;

export const ESQUEMA_SLIDES = {
  type: 'object', additionalProperties: false,
  required: ['fraseTese', 'slides'],
  properties: {
    fraseTese: { type: 'string', description: 'O ponto principal do diagnóstico em uma frase, para a capa.' },
    slides: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['chave', 'titulo', 'pontos'], properties: { chave: { type: 'string', enum: CHAVES }, titulo: { type: 'string' }, pontos: { type: 'array', items: { type: 'string' } } } },
    },
  },
};

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const RE_VETADOS = new RegExp(`(?<![\\p{L}])(${TERMOS_VETADOS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'u');
const arred = (v, c) => Math.round(v * 10 ** c) / 10 ** c;

/**
 * Confere uma frase: todo número tem de bater com um fato (ao arredondamento com que foi escrito),
 * sem termo vetado e sem número fora do padrão pt-BR. Devolve o motivo da recusa ou null.
 */
export function conferirFrase(texto, fatos) {
  if (RE_CODIGO.test(texto) || /\bgatilho|\bagente \d|\btier\b|\bmesa\b|cart[aã]o de universo/i.test(texto)) return 'código interno no texto de cliente';
  if (/\b\d{4}-\d{2}(-\d{2})?\b/.test(texto)) return 'data fora do padrão DD/MM/AAAA';
  if (RE_VETADOS.test(semAcento(texto))) return 'termo vetado pela voz BW';
  if (/\d+\.\d+\s?%|R\$\d/.test(texto)) return 'número fora do padrão pt-BR';
  for (const n of extrairNumeros(texto)) {
    if (!n.unidade && !n.casas && n.absoluto <= 40) continue; // contagem pequena
    const ok = fatos.some((f) => Math.abs(arred(Math.abs(f.valor), n.casas) - n.absoluto) < 10 ** -(n.casas + 3) || (n.casas === 0 && Math.abs(Math.round(Math.abs(f.valor)) - n.absoluto) < 1e-9));
    if (!ok) return `número sem origem: ${n.bruto}`;
  }
  return null;
}

/** Chama o modelo e devolve o texto conferido (sem gravar). */
export async function redigirApresentacao({ proposta, analise, carta, trocas, movimentos, fetchFn, instrucao = '' }) {
  const fatos = fatosDaProposta(proposta, analise, carta);
  const b = proposta.bloco0 || {};
  const dor = analise.dor;
  const nomes = (aids) => nomesDasPosicoes(aids, proposta.posicoes, 6) || 'carteira inteira';
  const gat = analise.gatilhos.filter((g) => !SO_PARA_A_MESA.has(g.id)).map((g) => `${PRIORIDADE[g.sev]} · ${temaDoAchado(g.id)} · ${nomeDoAchado(g.id)} · ${nomes(g.aids)}`).join('\n');
  const contexto = [
    `CLIENTE: perfil ${b.perfil || 'não declarado'}; objetivo ${b.objetivoPrimario || 'não declarado'}; horizonte ${b.horizonteAnos ?? 'n.d.'} anos; revisão ${proposta.revisao || 'R1'} (${proposta.status || 'Preliminar'}).`,
    `RESTRIÇÕES DECLARADAS: ${(b.restricoes || []).join('; ') || 'nenhuma'}. MANTER: ${(b.manter || []).join(', ') || 'nada'}.`,
    `PREMISSAS DA REUNIÃO: ${(b.premissasReuniao || []).map((x) => x.definicao).join(' ') || 'nenhuma'}.`,
    `CARTA MACRO VIGENTE: ${carta?.mes || 'n.d.'}.`,
    `PONTO PRINCIPAL: ${dor.primaria ? `${nomeDoAchado(dor.primaria.id)} · ${nomes(dor.primaria.aids)}` : 'nenhum'}.`,
    `PONTOS SECUNDÁRIOS: ${dor.secundarias.map((x) => `${x.ids.map(nomeDoAchado).join(' e ')} · ${nomes(x.aids)}`).join(' | ') || 'nenhum'}.`,
    `ACHADOS DO DIAGNÓSTICO (prioridade · tema · achado · posições):\n${gat}`,
    `TROCAS E VENDAS DETERMINADAS PELO DIAGNÓSTICO:\n${trocas.map((t) => `${t.descricao}: ${t.acao} → ${t.destino}`).join('\n') || 'nenhuma'}`,
    `TAXAS: cada posição tem a taxa contratada no catálogo (taxa.*); isento tem o equivalente bruto. A referência de cada classe é o Tesouro Direto da carta (ref.*). Ao falar de uma posição de renda fixa, diga quanto ela paga; ao sugerir a classe, compare com a referência.`,
    `MOVIMENTOS POR CLASSE (alvo da carta − atual):\n${movimentos.map((m) => `${m.classe}: ${m.delta > 0 ? 'comprar' : 'reduzir'} ${reais(Math.abs(m.delta))}${m.compraSuspensa ? ' (compra em revisão pela casa: não nomear ativo)' : ''}${m.semUniverso ? ' (fora do universo recomendado pela casa: não nomear ativo)' : ''}`).join('\n') || 'nenhum'}`,
    // Só a classe em que o movimento é de COMPRA: listar todas as cobertas pelo cartão vencido fez o
    // modelo escrever que RF Pré "aguarda compra" quando o movimento ali é de redução.
    `CLASSES EM QUE A COMPRA ESTÁ EM REVISÃO PELA CASA (diga "em revisão pela casa", sem falar em cartão; nas outras o movimento segue normal): ${movimentos.filter((m) => m.compraSuspensa).map((m) => m.classe).join(', ') || 'nenhuma'}.`,
    `CATÁLOGO DE FATOS (cite exatamente o texto entre aspas):\n${fatos.map((f) => `- "${f.texto}" (${f.rotulo})`).join('\n')}`,
  ].join('\n\n');
  const tarefa = `Escreva a frase-tese da capa e um slide para cada chave: ${CHAVES.join(', ')}. "cenario" é a leitura da Carta Macro aplicada ao cliente; "implementacao" diz por qual veículo cada classe é montada; plano_fase1, plano_fase2 e plano_fase3 são as três fases da execução: fase 1 resolve o ponto principal e os alertas de prioridade máxima; fase 2, tributação e rebalanceamento; fase 3, liquidez e custos.`;
  // Instrução da casa (tela Regras) vai no fim das regras; a conferência de número continua igual.
  const sistema = String(instrucao || '').trim() ? `${SISTEMA}\n\nINSTRUÇÕES DA CASA (editáveis em Regras)\n${instrucao.trim()}` : SISTEMA;
  const r = await chamarClaude({ rotulo: { origem: 'bw-proposta' }, sistema, modelo: MODELO, esforco: 'low', maxTokens: 12000, esquema: ESQUEMA_SLIDES, insumos: contexto, tarefa, fetchFn });
  const removidos = [];
  let conferidos = 0;
  const limpar = (t, onde) => { const motivo = conferirFrase(t, fatos); if (motivo) { removidos.push({ onde, texto: t, motivo }); return null; } conferidos += extrairNumeros(t).length; return t; };
  const slides = {};
  for (const s of r.json.slides || []) {
    if (!CHAVES.includes(s.chave) || slides[s.chave]) continue;
    slides[s.chave] = { titulo: limpar(s.titulo, `${s.chave}: título`), pontos: (s.pontos || []).map((x, i) => limpar(x, `${s.chave}: ponto ${i + 1}`)).filter(Boolean) };
  }
  const fraseTese = limpar(r.json.fraseTese, 'capa');
  return { fraseTese, slides, conferencia: { conferidos, removidos }, custo: r.custo || 0, modelo: r.modelo || MODELO };
}

export { erro as erroApresentacao };
