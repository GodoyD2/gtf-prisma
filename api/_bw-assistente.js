// Assistente da Brazil Wealth: o consultor escreve um pedido ("muda a categoria do CDB do C6 para
// RF Pré", "troca a manchete do cenário internacional", "como é calculado o spread de renda fixa
// deste título?") e recebe a resposta e, quando é mudança, uma lista de ALTERAÇÕES PROPOSTAS.
//
// O modelo não grava nada. Ele devolve ações de um cardápio fechado; o servidor confere cada uma
// contra o dado (a posição existe, a classe é uma das dez, o trecho a trocar está mesmo na seção)
// e a tela só aplica com o clique de alguém, pelas mesmas rotas e validações da edição manual.
// Pergunta técnica é respondida a partir do MANUAL abaixo e dos números da própria análise, que
// saem do código: o assistente explica a conta que o Prisma faz, não uma conta que ele imagina.

import { chamarClaude, MODELO } from './_claude.js';
import { CLASSES, PREMISSAS_CUSTO, TAXA_BW, RESERVA_MINIMA } from './_bwp-analise.js';
import { POLITICAS, POLITICA_VIGENTE, classesDa } from './_bw-motor.js';
import { scoreMaximo } from '../app/js/bw-classes.js';
import { FGC } from './_bwp-cartoes.js';
import { taxaEmTexto } from '../app/js/taxa.js';
import { nomeDoAchado } from '../app/js/bwp-linguagem.js';

export const PREVISAO_ASSISTENTE_USD = 0.08;
const fin = Number.isFinite;
const br = (v, c = 2) => (fin(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) : 'n.d.');

// Campos que o assistente pode mudar. O resto (valor, aplicado, câmbio) vem do extrato e só muda
// pela tabela ou por nova leitura: número de custódia não se edita conversando.
export const CAMPOS_POSICAO = {
  descricao: 'nome da posição', classe: 'classe BW', subclasse: 'tipo do ativo', emissor: 'emissor ou gestora', emissorTipo: 'tipo de emissor',
  custodia: 'custódia', taxaTexto: 'taxa contratada ("110% CDI", "IPCA+7,5", "13,5% a.a.")', vencimento: 'vencimento (AAAA-MM ou AAAA-MM-DD)', liquidez: 'liquidez (D+0, D+30)',
  quantidade: 'quantidade', precoMedio: 'preço médio', ticker: 'ticker', gestora: 'gestora', setor: 'setor',
};
export const CAMPOS_CLIENTE = { perfil: 'perfil de risco', objetivoPrimario: 'objetivo', horizonteAnos: 'horizonte em anos', titularidade: 'titularidade', residenciaFiscal: 'residência fiscal (código do país)', qualificado: 'investidor qualificado (sim ou não)' };

const MANUAL = () => `MANUAL TÉCNICO DO PRISMA · BRAZIL WEALTH (como cada número é calculado; responda a partir daqui)

PROPOSTA (análise de carteira)
- Classes BW: ${CLASSES.join(', ')}. A classe é da BW, nunca a categoria da corretora. FII é Alternativos.
- Patrimônio: soma do valor atual das posições. Posição em dólar: valor em US$ × câmbio USD/BRL informado.
- Conferência da carteira: a soma das posições tem de ficar a até 0,5% do patrimônio declarado (total do extrato).
- Taxa contratada: lida do extrato, do campo Taxa ou do nome ("CDB C6 105% CDI"). Indexadores: % do CDI, CDI +, IPCA +, prefixado.
- Equivalente bruto de isento (LCI, LCA, CRI, CRA, debênture incentivada) para pessoa física: taxa ÷ (1 − 15%), só em % do CDI e prefixado. Ex.: 95% do CDI isento equivale a 111,76% do CDI tributado.
- Spread de balcão em renda fixa bancária (custo estimado): ${br(PREMISSAS_CUSTO.spreadBalcao, 1)}% ao ano sobre o saldo de CDB de banco. É PREMISSA, não dado do extrato: o spread real depende da taxa que o banco pagou contra a curva no dia da compra.
- Corretagem e custódia de ação, FII e ETF: ${br(PREMISSAS_CUSTO.corretagemRV, 1)}% ao ano sobre o saldo. Taxa de administração: a informada × saldo.
- COE: spread de emissão de ${br(PREMISSAS_CUSTO.spreadCoe[0], 0)}% a ${br(PREMISSAS_CUSTO.spreadCoe[1], 0)}% no ato (central ${br(PREMISSAS_CUSTO.spreadCoeCentral, 0)}%), amortizado pelo prazo. Come-cotas: ${br(PREMISSAS_CUSTO.comeCotas[0], 1)}% a ${br(PREMISSAS_CUSTO.comeCotas[1], 1)}% ao ano.
- Taxa de consultoria BW: ${br(TAXA_BW.aliquotaAnual, 2)}% ao ano sobre o patrimônio, mínimo de R$ ${br(TAXA_BW.pisoMensal, 0)} por mês. Fee-only, sem rebate.
- FGC: R$ ${br(FGC.tetoPorInstituicao, 0)} por instituição e por CPF, só para CDB, LCI, LCA, LF e RDB de banco. Financeira, securitizadora e FIDC não têm FGC.
- Solidez do emissor bancário: primeira linha, segunda linha, fora do filtro de solvência ou sem dados públicos, pelo cartão de emissores da casa (IF.data do BC: Basileia, imobilização, segmento). Solidez precede taxa.
- Liquidez: imediata é D+0 e D+1 sem marcação a mercado (fundo, FII, ETF e ação não contam). Prazos: até 90 dias, 91 dias a 2 anos, 2 a 5 anos, acima de 5. Reserva mínima por perfil: ${Object.entries(RESERVA_MINIMA).map(([k, v]) => `${k} ${v}%`).join(', ')}.
- Retirada mensal: cronograma de 36 meses com a liquidez imediata mais o que vence, contra a necessidade acumulada; mês em que não cobre é "descoberto".
- Régua única de alocação (decisão de 12/11/2026): as bandas SAA da versão da carta usada valem para a carta e para a proposta; as bandas de mandato da skill v2 deixaram de existir. A carta de novembro/2026 tem 10 classes (versão 2026-11-04); de dezembro/2026 em diante são 11, com Fundos Imobiliários. Vigente (${POLITICA_VIGENTE}), mínimo-alvo-máximo em % do patrimônio: ${['Conservador', 'Moderado', 'Arrojado', 'Agressivo'].map((p, k) => `${p}: ${classesDa(POLITICA_VIGENTE).map((c) => `${c} ${POLITICAS[POLITICA_VIGENTE][c][k].map((x) => br(x, x % 1 ? 1 : 0)).join('-')}`).join('; ')}`).join(' | ')}.
- Fundo imobiliário: na carta de 11 classes, classe Fundos Imobiliários, com sub-classe (Tijolo, Papel High Grade, Papel High Yield, Híbrido, FoF, Fiagro); na de 10, Tijolo em RV Conservadora, papel, híbrido e FoF em RV Agressiva, Fiagro em Alternativos.
- Alocação proposta: pesos da Carta Macro publicada para o perfil. Multimercado e previdência têm alvo zero na carta, mas a posição existente é tolerada até o teto da banda; o que fica tolerado sai das outras classes na proporção da carta, para fechar 100%.
- Ponto principal: risco de principal vence tudo (emissor fora do filtro, acima do FGC); depois o maior impacto em reais.

CARTA MACRO
- Score de 0 a 100 por classe (múltiplos de 5): 0-10 subpeso forte, 11-39 subpeso, 40-59 neutro, 60-89 sobrepeso, 90-100 sobrepeso forte. Multimercados e Previdência vão de 0 a 10.
- Peso por perfil = mínimo + (máximo − mínimo) × score/100 dentro da banda SAA do perfil, normalizado para 100%, duas casas, o centésimo que sobra vai para RF Pós-fixada. O peso nunca é digitado.
- Todo número do texto tem origem declarada (painel, conta sobre o painel, decisão do Comitê, trecho literal da transcrição, das notas, da pesquisa ou da carta anterior) e é conferido; sem origem, a publicação trava.
- Estrutura: partes fixas (capa, resumo, posicionamento, alocação, classes, riscos) e partes decididas pela pauta do mês (subseções dos cenários, seção especial, gráficos extras do painel).`;

const SISTEMA = `Você é o assistente interno da Brazil Wealth dentro do Prisma. Fala com consultores e com o
Comitê, não com cliente. Responde em português do Brasil, direto, sem rodeio, sem emoji.

Você NUNCA grava nada. Quando o pedido é uma mudança, você devolve a mudança em "acoes", do
cardápio fechado abaixo, e a pessoa confirma na tela. Quando é pergunta, responde em "resposta" e
deixa "acoes" vazia.

Regras:
1. Pergunta técnica ("como é calculado...") se responde pelo MANUAL TÉCNICO e pelos números do
   CONTEXTO. Se o manual não cobre, diga que não está documentado no Prisma; não invente método.
2. Número que você citar vem do CONTEXTO ou do MANUAL, escrito como lá. Sem conta de cabeça.
3. Identifique a posição pelo AID do contexto ("A03") e o trecho da carta pela seção e pelo texto
   EXATO a trocar, copiado do contexto, em "de". Se o pedido é ambíguo (duas posições servem),
   pergunte em "resposta" e não proponha ação.
4. Ação só do cardápio. Pedido fora dele (apagar proposta, publicar carta, mudar valor de extrato)
   se responde dizendo onde fazer na tela.
5. Na carta, texto novo segue a voz BW: frio, factual, sem "acreditamos", sem adjetivo emocional,
   número com vírgula decimal. Número novo que você escrever será conferido como qualquer outro.`;

const ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['resposta', 'acoes'],
  properties: {
    resposta: { type: 'string', description: 'Resposta curta à pessoa. Em mudança, uma frase dizendo o que será alterado.' },
    acoes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['tipo', 'aid', 'campo', 'valor', 'secao', 'de', 'para', 'classe', 'score'],
        properties: {
          tipo: { type: 'string', enum: ['posicao', 'cliente', 'trecho', 'score'] },
          aid: { type: 'string', description: 'posicao: AID da posição. Vazio nos outros tipos.' },
          campo: { type: 'string', description: 'posicao e cliente: o campo a mudar. Vazio nos outros.' },
          valor: { type: 'string', description: 'posicao e cliente: o valor novo, como texto. Vazio nos outros.' },
          secao: { type: 'string', description: 'trecho: id da seção da carta. Vazio nos outros.' },
          de: { type: 'string', description: 'trecho: texto EXATO a trocar, copiado da seção. Vazio nos outros.' },
          para: { type: 'string', description: 'trecho: texto novo. Vazio nos outros.' },
          classe: { type: 'string', description: 'score: nome exato da classe. Vazio nos outros.' },
          score: { type: 'string', description: 'score: o score novo, inteiro. Vazio nos outros.' },
        },
      },
    },
  },
};

/** Contexto da proposta: posições com AID, achados e custos, só o que a pergunta pode usar. */
export function contextoDaProposta(p, analise) {
  const b = p.bloco0 || {};
  const L = [`PROPOSTA DE ${b.cliente || 'cliente'} · perfil ${b.perfil || 'não declarado'} · objetivo ${b.objetivoPrimario || 'não declarado'} · horizonte ${b.horizonteAnos ?? 'n.d.'} · titularidade ${b.titularidade || 'não declarada'} · residência ${b.residenciaFiscal || 'BR'} · qualificado ${b.qualificado ? 'sim' : 'não'}`,
    `Custódias: ${(b.custodias || []).map((c) => `${c.nome}${c.moeda === 'USD' ? ' (em dólar)' : ''}`).join(', ') || 'nenhuma'} · câmbio ${b.premissas?.usdBrl ?? 'n.d.'}`,
    '', 'POSIÇÕES (AID | nome | classe | tipo | emissor | tipo de emissor | custódia | valor R$ | taxa | vencimento | liquidez):'];
  for (const x of p.posicoes || []) L.push(`${x.aid} | ${x.descricao || ''} | ${x.classe} | ${x.subclasse || ''} | ${x.emissor || ''} | ${x.emissorTipo || ''} | ${x.custodia || ''} | ${br(x.valor)} | ${taxaEmTexto(x) || ''} | ${x.vencimento || ''} | ${x.liquidez || ''}`);
  if (analise) {
    L.push('', `ANÁLISE: patrimônio R$ ${br(analise.pl)} · isento ${br(analise.tributacao.pctIsento, 1)}% · liquidez imediata ${br(analise.liquidez.pctImediata, 1)}% · custo estimado ${br(analise.custos.pctTotal, 2)}% ao ano (R$ ${br(analise.custos.total)})`);
    L.push('CUSTOS (item | premissa | R$ por ano):', ...analise.custos.itens.map((c) => `${c.item} | ${c.premissa} | ${br(c.anual)}${c.estimativa ? ' (estimado)' : ''}`));
    if (analise.rendaFixa?.length) L.push('SPREAD DE RENDA FIXA CONTRA A REFERÊNCIA DE MESMO PRAZO (AID | indexador | taxa | equivalente bruto | prazo em anos | referência | spread | unidade | curva de):', ...analise.rendaFixa.map((x) => `${x.aid} | ${x.indexador} | ${br(x.taxa)} | ${x.equivalenteBruto ?? '–'} | ${x.prazoAnos ?? '–'} | ${x.referencia ?? 'sem curva'} | ${x.spread ?? '–'} | ${x.unidade} | ${x.curvaDe || '–'}`));
    L.push(`COMISSÃO EMBUTIDA (rebate) estimada ou informada: R$ ${br(analise.custos.comissaoEmbutida || 0)} por ano${analise.custos.premissaRebateDefinida ? '' : ' (premissa de rebate por tipo não definida em Regras: só entra rebate informado no extrato)'}; taxa BW: R$ ${br(analise.custos.taxaBwAnual)} por ano.`);
    L.push('EXPOSIÇÃO POR BANCO (instituição | solidez | total | acima do FGC):', ...analise.tributacao.fgc.map((f) => `${f.instituicao} | ${f.tier} | ${br(f.total)} | ${br(f.excedente)}`));
    L.push('ACHADOS (código | nome | prioridade | posições | evidência):', ...analise.gatilhos.map((g) => `${g.id} | ${nomeDoAchado(g.id)} | ${g.sev} | ${(g.aids || []).join(', ')} | ${g.formula || ''}`));
  }
  return L.join('\n');
}

/** Contexto da carta: decisões e o texto de cada seção, com o índice dos blocos. */
export function contextoDaCarta(carta, grupos) {
  const L = [`CARTA MACRO ${carta.mes} · status ${carta.status} · tese: ${carta.tese || 'n.d.'}`,
    `SCORES: ${(carta.grade?.classes || []).map((c) => `${c.classe} ${c.score}${fin(c.anterior) ? ` (era ${c.anterior})` : ''}`).join('; ')}`];
  if (carta.pauta) L.push(`PAUTA: ${carta.pauta.leitura || ''}${carta.pauta.especial ? ` Seção especial: ${carta.pauta.especial.titulo}.` : ''}`);
  L.push('', 'SEÇÕES (id · título; manchete; blocos):');
  for (const g of Object.values(grupos || {})) {
    for (const s of g.secoes || []) {
      L.push(`[${s.id}] ${s.titulo}`, `  manchete: ${s.manchete}`);
      (s.blocos || []).forEach((bl, i) => L.push(`  bloco ${i + 1} (${bl.tipo}${bl.titulo ? `, "${bl.titulo}"` : ''}): ${bl.texto}`));
    }
  }
  return L.join('\n');
}

const limpo = (t) => String(t ?? '').trim();

/** Confere uma ação da proposta contra a proposta e os domínios. Devolve a ação legível ou a recusa. */
export function validarAcaoProposta(a, p, dominios) {
  if (a.tipo === 'posicao') {
    const x = (p.posicoes || []).find((y) => y.aid === limpo(a.aid));
    if (!x) return { ...a, recusa: `posição ${a.aid} não existe` };
    if (!CAMPOS_POSICAO[a.campo]) return { ...a, recusa: `o campo "${a.campo}" não se muda por aqui` };
    const v = limpo(a.valor);
    if (a.campo === 'classe' && !dominios.classes.includes(v)) return { ...a, recusa: `"${v}" não é uma das 11 classes BW` };
    if (a.campo === 'subclasse' && !dominios.subclasses.includes(v)) return { ...a, recusa: `tipo "${v}" desconhecido` };
    if (a.campo === 'emissorTipo' && !dominios.tiposEmissor.includes(v)) return { ...a, recusa: `tipo de emissor "${v}" desconhecido` };
    const antes = a.campo === 'taxaTexto' ? taxaEmTexto(x) : x[a.campo];
    return { tipo: 'posicao', aid: x.aid, campo: a.campo, valor: v, descricao: `${x.descricao || x.aid}: ${CAMPOS_POSICAO[a.campo]} de "${antes ?? '–'}" para "${v}"` };
  }
  if (a.tipo === 'cliente') {
    if (!CAMPOS_CLIENTE[a.campo]) return { ...a, recusa: `o campo "${a.campo}" não se muda por aqui` };
    const v = limpo(a.valor);
    if (a.campo === 'perfil' && !dominios.perfis.includes(v)) return { ...a, recusa: `perfil "${v}" inválido` };
    if (a.campo === 'objetivoPrimario' && !dominios.objetivos.includes(v)) return { ...a, recusa: `objetivo "${v}" inválido` };
    if (a.campo === 'titularidade' && !['PF', 'PJ', 'PF+PJ'].includes(v)) return { ...a, recusa: 'titularidade é PF, PJ ou PF+PJ' };
    if (a.campo === 'horizonteAnos' && !fin(Number(v.replace(',', '.')))) return { ...a, recusa: 'horizonte tem de ser número' };
    return { tipo: 'cliente', campo: a.campo, valor: v, descricao: `Cliente: ${CAMPOS_CLIENTE[a.campo]} de "${p.bloco0?.[a.campo] ?? '–'}" para "${v}"` };
  }
  return { ...a, recusa: 'ação de carta numa proposta' };
}

/** Confere uma ação da carta: o trecho a trocar tem de estar, exatamente, na seção. */
export function validarAcaoCarta(a, carta, grupos, { classes = (carta?.grade?.classes || []).map((l) => l.classe) } = {}) {
  if (a.tipo === 'trecho') {
    const de = limpo(a.de);
    const g = Object.entries(grupos || {}).find(([, x]) => (x.secoes || []).some((s) => s.id === limpo(a.secao)));
    if (!g) return { ...a, recusa: `seção "${a.secao}" não existe nesta carta` };
    const s = g[1].secoes.find((y) => y.id === limpo(a.secao));
    const onde = [s.manchete, ...(s.blocos || []).flatMap((b) => [b.titulo, b.texto])].some((t) => String(t || '').includes(de));
    if (!de || !onde) return { ...a, recusa: 'o trecho a trocar não está na seção, letra por letra' };
    if (!limpo(a.para)) return { ...a, recusa: 'texto novo vazio' };
    return { tipo: 'trecho', grupo: g[0], secao: s.id, de, para: limpo(a.para), descricao: `${s.titulo}: trocar "${de.slice(0, 120)}${de.length > 120 ? '…' : ''}" por "${limpo(a.para).slice(0, 160)}"` };
  }
  if (a.tipo === 'score') {
    const cl = limpo(a.classe);
    if (!classes.includes(cl)) return { ...a, recusa: `classe "${cl}" desconhecida` };
    const n = Number(limpo(a.score));
    const max = scoreMaximo(cl);
    if (!Number.isInteger(n) || n < 0 || n > max) return { ...a, recusa: `score de ${cl} vai de 0 a ${max}, inteiro` };
    const atual = (carta.grade?.classes || []).find((l) => l.classe === cl)?.score;
    return { tipo: 'score', classe: cl, score: n, descricao: `Score de ${cl} de ${atual ?? '–'} para ${n} (a alocação é recalculada; refaça a redação depois)` };
  }
  return { ...a, recusa: 'ação de proposta numa carta' };
}

/** Troca o trecho na seção (primeira ocorrência, onde estiver) e devolve as seções do grupo. */
export function trocarTrecho(secoes, { secao, de, para }) {
  let feito = false;
  const troca = (t) => (!feito && typeof t === 'string' && t.includes(de) ? ((feito = true), t.replace(de, para)) : t);
  return secoes.map((s) => (s.id !== secao ? s : { ...s, manchete: troca(s.manchete), blocos: (s.blocos || []).map((b) => ({ ...b, titulo: troca(b.titulo), texto: troca(b.texto) })) }));
}

/** Chama o modelo e devolve resposta e ações já conferidas. */
export async function perguntar({ pergunta, contexto, historico = [], validar, fetchFn }) {
  const q = limpo(pergunta);
  if (q.length < 3) throw Object.assign(new Error('Escreva o pedido.'), { status: 400 });
  if (q.length > 2000) throw Object.assign(new Error('Pedido longo demais: até 2.000 caracteres.'), { status: 400 });
  const conversa = (historico || []).slice(-6).map((h) => `${h.quem === 'eu' ? 'PESSOA' : 'ASSISTENTE'}: ${limpo(h.texto).slice(0, 800)}`).join('\n');
  const r = await chamarClaude({ rotulo: { origem: 'bw-assistente' },
    sistema: SISTEMA, modelo: MODELO, esforco: 'low', maxTokens: 4000, esquema: ESQUEMA, fetchFn,
    insumos: `${MANUAL()}\n\n═══════════ CONTEXTO ═══════════\n${contexto || '(nenhuma proposta ou carta aberta)'}`,
    tarefa: `${conversa ? `CONVERSA ATÉ AQUI:\n${conversa}\n\n` : ''}PEDIDO: ${q}`,
  });
  const acoes = (r.json.acoes || []).slice(0, 12).map(validar);
  return { resposta: limpo(r.json.resposta), acoes, custo: r.custo || 0, modelo: r.modelo || MODELO };
}
