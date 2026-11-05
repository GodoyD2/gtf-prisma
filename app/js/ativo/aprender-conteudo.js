// Conteúdo da área Aprender: o que é cada indicador, como se calcula, como se lê
// e onde engana. Só texto e contas de exemplo; o desenho mora em views/aprender.js.
//
// Regra da casa para este arquivo: a conta de exemplo usa os números OFICIAIS da
// empresa escolhida (DFP da CVM, `ficha.historico.anual`) e mostra, ao lado, o
// número que o Prisma publica, que é de 12 meses. Os dois podem diferir, e a
// diferença é ensinada, não escondida (tópico "12 meses ou exercício").
//
// Faixas de leitura são referência geral e o texto diz isso: setor muda tudo.
// Nenhuma faixa vira recomendação.

import * as fmt from '../fmt.js';

const fin = Number.isFinite;
const pos = (v) => fin(v) && v > 0;

// ---------------------------------------------------------------- formatos

export const F = {
  rs: (v) => (fin(v) ? fmt.moedaCurta(v) : '–'),
  preco: (v) => (fin(v) ? fmt.moeda(v) : '–'),
  x: (v, c = 2) => (fin(v) ? `${fmt.numero(v, c)}x` : '–'),
  pct: (v, c = 1) => (fin(v) ? fmt.pct(v, c, false) : '–'),
  n: (v, c = 2) => (fin(v) ? fmt.numero(v, c) : '–'),
  int: (v) => (fin(v) ? fmt.numero(v, 0) : '–'),
};
const div = (a, b) => (fin(a) && fin(b) && b !== 0 ? a / b : null);

/**
 * Tudo o que as contas de exemplo precisam, tirado de uma resposta de
 * /api/ativo?ticker=. `a` é o último exercício fechado (DFP).
 */
export function contexto(resposta) {
  const ficha = resposta?.ficha || {};
  const anual = (ficha.historico?.anual || []).filter((x) => x && x.tipo !== 'ITR');
  const a = anual.at(-1) || null;
  const linha = resposta?.linha || {};
  const ind = linha.indicadores || {};
  const financeira = !!(linha.financeira || a?.plano === 'financeiro' || a?.plano === 'seguros');
  const ano = a?.fim ? a.fim.slice(0, 4) : '';
  const caixaTotal = a ? (a.caixa || 0) + (a.aplicacoesCurto || 0) : null;
  const plControladores = a && fin(a.patrimonioLiquido) ? a.patrimonioLiquido - (a.naoControladores || 0) : null;
  const ebitda = a ? (fin(a.ebitda) ? a.ebitda : fin(a.ebit) && fin(a.depreciacaoAmortizacao) ? a.ebit - a.depreciacaoAmortizacao : null) : null;
  return {
    resposta, ficha, anual, a, linha, ind, financeira, ano,
    ticker: linha.ticker || resposta?.ativo?.principal || '',
    // Nome de pregão vem em caixa alta e colado (ITAUUNIBANCO); nos exemplos sugeridos vale o nome de gente.
    nome: EXEMPLOS.find((e) => e.ticker === linha.ticker)?.nome || linha.nome || resposta?.ativo?.nome || '',
    preco: linha.preco, acoes: linha.acoes, vm: linha.valorDeMercado,
    base12m: linha.baseIndicadores?.fim || null,
    medianas: resposta?.setor?.medianas || {},
    nomeSetor: resposta?.setor?.nome || linha.segmento || '',
    caixaTotal, plControladores, ebitda,
    dividaBruta: a ? (fin(a.dividaBruta) ? a.dividaBruta : (a.dividaCurto || 0) + (a.dividaLongo || 0)) : null,
  };
}

/** Linha "no Prisma hoje", com a data-base dos 12 meses. */
const hoje = (d, valor, base = '12m') => ({
  rot: base === 'balanco'
    ? 'No Prisma hoje (último balanço publicado)'
    : `No Prisma hoje${d.base12m ? ` (12 meses até ${fmt.data(d.base12m)})` : ''}`,
  val: valor, oficial: true,
});

// ============================================================== trilha

/*
 * Ordem de estudo: primeiro os demonstrativos (sem eles nenhum indicador faz
 * sentido), depois os indicadores na ordem em que a mesa lê uma empresa, e por
 * fim os modelos e os casos especiais.
 */
export const MODULOS = [
  { id: 'base', titulo: 'Os demonstrativos', resumo: 'De onde saem todos os números.' },
  { id: 'eficiencia', titulo: 'Resultado e margens', resumo: 'Quanto sobra de cada real vendido.' },
  { id: 'rentabilidade', titulo: 'Rentabilidade', resumo: 'Quanto o capital rende.' },
  { id: 'endividamento', titulo: 'Endividamento e liquidez', resumo: 'Quanto deve e se consegue pagar.' },
  { id: 'valuation', titulo: 'Valuation', resumo: 'Quanto custa a empresa.' },
  { id: 'proventos', titulo: 'Proventos', resumo: 'Quanto volta para o acionista.' },
  { id: 'crescimento', titulo: 'Crescimento', resumo: 'Se a empresa está ficando maior.' },
  { id: 'scores', titulo: 'Scores e modelos', resumo: 'Notas que juntam vários indicadores.' },
  { id: 'mercado', titulo: 'Risco e mercado', resumo: 'Como o preço se comporta.' },
  { id: 'casos', titulo: 'Casos especiais', resumo: 'Onde as regras gerais não valem.' },
];

// ============================================================== tópicos
//
// Campos de cada tópico:
//   id, modulo, nome, resumo           identificação
//   tipo                               'indicador' (padrão) ou um desenho próprio
//                                      ('dre', 'balanco', 'fluxo', 'doze', 'ev', 'dupont', 'bancos', 'precojusto')
//   chave                              indicador do Prisma (linha.indicadores[chave]) para o "hoje"
//   origem                             'indicadores' (padrão), 'scores' ou 'risco'
//   formato                            'x', '%', 'rs', 'n', 'int'
//   oQueE, comoLer                     parágrafos
//   formula                            { titulo, termos: [texto], resultado } ou texto
//   exemplo(d)                         passos [{ rot, val, nota, destaque, oficial }]
//   regua                              { min, max, zonas: [{ ate, tom, rotulo }] } (tom: bom, neutro, atencao, ruim)
//   historico                          campo de ficha.historico.anual para o gráfico no tempo
//   formatoHistorico, rotuloHistorico  quando a série do gráfico não tem a unidade do tópico
//   armadilhas                         lista
//   setor                              como o setor muda a leitura
//   financeira                         texto quando não se aplica a banco e seguradora
//   relacionados                       ids
//   perguntas                          [{ p, r }] para fixar

export const TOPICOS = [
  // ------------------------------------------------------------ base
  {
    id: 'dre', modulo: 'base', tipo: 'dre', nome: 'DRE: a demonstração do resultado',
    resumo: 'Da receita ao lucro, linha por linha.',
    oQueE: [
      'A Demonstração do Resultado do Exercício (DRE) conta a história de um período: quanto a empresa vendeu e quanto sobrou depois de pagar cada camada de custo. Ela é lida de cima para baixo, e cada degrau tira alguma coisa do anterior.',
      'Quase todo indicador de margem, de retorno e de preço usa uma linha da DRE. Saber em que degrau cada número está é o que evita a confusão mais comum da análise: comparar uma margem de uma linha com o lucro de outra.',
    ],
    comoLer: [
      'Olhe primeiro a estrutura, não o tamanho: quanto da receita vira lucro bruto, quanto as despesas comem, quanto o resultado financeiro ajuda ou atrapalha. Essa é a análise vertical, cada linha como porcentagem da receita.',
      'Depois compare com os anos anteriores (análise horizontal). Receita crescendo com margem caindo é uma empresa que vende mais e ganha menos por venda; lucro crescendo mais que a receita é ganho de eficiência ou ajuda de uma linha não recorrente.',
    ],
    armadilhas: [
      'Lucro líquido pode subir por um item que não se repete: venda de ativo, reversão de provisão, crédito tributário, ganho de câmbio. Procure "outras receitas operacionais" e o resultado financeiro antes de comemorar.',
      'O lucro que interessa ao acionista é o dos CONTROLADORES. O lucro líquido consolidado inclui a parte dos sócios minoritários das controladas.',
      'Depreciação não aparece numa linha própria da DRE: ela está espalhada no custo e nas despesas. Por isso o EBITDA se calcula a partir do EBIT somando a depreciação que vem de outra demonstração.',
    ],
    relacionados: ['margemBruta', 'ebitda', 'margemLiquida', 'doze'],
    perguntas: [
      { p: 'Uma empresa tem receita de 100, custo de 60, despesas de 25 e resultado financeiro de -5. Qual o EBIT e o lucro antes do IR?', r: 'Lucro bruto 40, EBIT 15 (40 - 25) e lucro antes do IR 10 (15 - 5). O resultado financeiro fica abaixo do EBIT: o EBIT mede a operação, sem a estrutura de capital.' },
      { p: 'Por que o lucro líquido pode ser maior que o lucro dos controladores?', r: 'Porque o consolidado soma 100% das controladas, e parte delas pertence a outros sócios. A diferença é o lucro dos não controladores (minoritários).' },
    ],
  },
  {
    id: 'balanco', modulo: 'base', tipo: 'balanco', nome: 'Balanço patrimonial',
    resumo: 'O que a empresa tem, o que deve e o que sobra para o sócio.',
    oQueE: [
      'O balanço é uma foto numa data: de um lado o ATIVO (tudo o que a empresa tem e controla: caixa, recebíveis, estoques, fábricas, marcas), do outro o PASSIVO (o que ela deve: fornecedores, empréstimos, impostos) e o PATRIMÔNIO LÍQUIDO (o que é do acionista).',
      'A identidade que nunca falha: ATIVO = PASSIVO + PATRIMÔNIO LÍQUIDO. Todo real que a empresa tem foi financiado por alguém, por credor ou por sócio.',
      'Circulante é o que vira dinheiro ou vence em até 12 meses; não circulante é o de prazo mais longo. Essa divisão é a base dos indicadores de liquidez.',
    ],
    comoLer: [
      'Pergunte de onde vem o dinheiro (lado direito) e onde ele está aplicado (lado esquerdo). Uma empresa com muito estoque e recebível financiados por dívida de curto prazo é frágil mesmo com lucro.',
      'Patrimônio líquido grande não quer dizer empresa valiosa: ele é contábil, registrado a custo histórico. Marca, carteira de clientes e capacidade de gerar caixa quase nunca estão nele.',
    ],
    armadilhas: [
      'Patrimônio líquido negativo (passivo maior que o ativo) faz P/VP, ROE e dívida/PL perderem sentido. O Prisma mostra traço nesses casos.',
      'Desde o IFRS 16, aluguel de longo prazo vira dívida (passivo de arrendamento) e ativo de direito de uso. Varejo e aéreas parecem muito mais endividados do que antes de 2019.',
      'Caixa no balanço é uma foto do último dia do trimestre. Empresas sazonais podem fechar o ano com caixa alto e passar o meio do ano sem ele.',
    ],
    relacionados: ['liquidezCorrente', 'dividaLiquida', 'pvp', 'roe'],
    perguntas: [
      { p: 'Ativo de 500 e passivo de 320. Qual o patrimônio líquido?', r: '180. É o que sobra para o acionista se todo ativo fosse vendido pelo valor contábil e toda dívida paga.' },
    ],
  },
  {
    id: 'fluxo', modulo: 'base', tipo: 'fluxo', nome: 'Fluxo de caixa',
    resumo: 'O dinheiro que de fato entrou e saiu.',
    oQueE: [
      'A Demonstração do Fluxo de Caixa (DFC) mostra o dinheiro que efetivamente passou pelo caixa, separado em três blocos: OPERACIONAL (o negócio em si), INVESTIMENTO (compra e venda de fábricas, máquinas, participações) e FINANCIAMENTO (empréstimos tomados e pagos, dividendos, recompras).',
      'Lucro é opinião, caixa é fato: o lucro depende de regras contábeis (quando reconhecer uma venda, quanto depreciar, quanto provisionar), o caixa não. Empresa com lucro e sem caixa operacional por anos seguidos merece desconfiança.',
      'O FLUXO DE CAIXA LIVRE (FCF) é o caixa operacional menos o investimento em ativo fixo (capex): é o que sobra para pagar dívida e remunerar o acionista sem encolher o negócio.',
    ],
    formula: { titulo: 'Fluxo de caixa livre', termos: ['Caixa operacional', '−', 'Capex (investimento em imobilizado e intangível)'], resultado: 'FCF' },
    comoLer: [
      'Compare o caixa operacional com o lucro líquido ao longo de vários anos. Caixa consistentemente abaixo do lucro indica lucro "de papel": vendas a prazo que demoram a entrar, estoque crescendo, receita reconhecida antes do dinheiro.',
      'Empresa em expansão pesada tem FCF negativo por escolha, e isso pode ser bom se o retorno do investimento for alto. Empresa madura com FCF negativo é sinal de alerta.',
    ],
    armadilhas: [
      'Juros pagos podem estar no operacional ou no financiamento, conforme a empresa escolhe. Ao comparar duas empresas, confira onde cada uma põe.',
      'Capex de manutenção e de expansão vêm juntos no relatório. Um FCF baixo por expansão e um FCF baixo por manutenção cara são histórias opostas.',
    ],
    relacionados: ['dre', 'payout', 'roic'],
    perguntas: [
      { p: 'Lucro líquido de 50, caixa operacional de 20 e capex de 30. Qual o fluxo de caixa livre e o que ele sugere?', r: 'FCF de -10. A empresa lucrou 50 no papel, mas consumiu caixa: vale investigar se o capital de giro está crescendo (estoques, recebíveis) ou se o investimento é de expansão.' },
    ],
  },
  {
    id: 'doze', modulo: 'base', tipo: 'doze', nome: '12 meses ou exercício?',
    resumo: 'Por que o número do Prisma muda todo trimestre.',
    oQueE: [
      'O exercício social (o "ano fiscal") quase sempre vai de janeiro a dezembro e é publicado na DFP, auditada, até março do ano seguinte. Usar só ele faz o indicador ficar até 14 meses atrasado.',
      'Por isso o Prisma usa os ÚLTIMOS 12 MESES (LTM, ou TTM em inglês): a soma dos quatro últimos trimestres publicados. Cada novo resultado trimestral substitui o trimestre de um ano antes, e o indicador se atualiza.',
      'Linhas de balanço (dívida, caixa, patrimônio) não se somam: são foto, e vale a do balanço mais recente. Só linhas de resultado e de fluxo (receita, lucro, EBITDA, caixa operacional) se somam em 12 meses.',
    ],
    comoLer: [
      'Nas contas de exemplo desta área, o passo a passo usa o exercício fechado (mais fácil de conferir no relatório anual), e a última linha mostra o número do Prisma, de 12 meses. Os dois diferem quando o ano corrente está sendo melhor ou pior que o anterior.',
    ],
    armadilhas: [
      'Um trimestre extraordinário fica 12 meses dentro do indicador. O Prisma avisa quando um trimestre responde por mais de 60% do lucro do período.',
      'A CVM não publica o quarto trimestre isolado: ele é o ano menos os três primeiros trimestres.',
    ],
    relacionados: ['dre', 'pl'],
    perguntas: [
      { p: 'Os lucros trimestrais foram 10, 12, 8 e 15. Qual o lucro de 12 meses? E se o próximo trimestre for 20, qual passa a ser?', r: '45. Com o novo trimestre, sai o mais antigo (10) e entra 20: 55.' },
    ],
  },

  // ------------------------------------------------------------ eficiência
  {
    id: 'margemBruta', modulo: 'eficiencia', chave: 'margemBruta', formato: '%', nome: 'Margem bruta',
    resumo: 'Quanto sobra da venda depois do custo de produzir.',
    oQueE: ['A margem bruta é o lucro bruto dividido pela receita líquida. Mede quanto sobra de cada real vendido depois de pagar o custo direto do que foi vendido: matéria-prima, mão de obra da fábrica, energia da produção, a mercadoria que o varejista revende.', 'É o primeiro filtro de poder de preço: quem consegue cobrar bem mais do que custa produzir tem margem bruta alta.'],
    formula: { titulo: 'Margem bruta', termos: ['Lucro bruto', '÷', 'Receita líquida'], resultado: 'Margem bruta' },
    exemplo: (d) => {
      const a = d.a;
      return [
        { rot: `Receita líquida ${d.ano}`, val: F.rs(a.receita) },
        { rot: 'Custo dos produtos vendidos', val: F.rs(a.custo) },
        { rot: 'Lucro bruto (receita + custo)', val: F.rs(a.lucroBruto) },
        { rot: 'Margem bruta', val: F.pct(div(a.lucroBruto, a.receita)), destaque: true },
        hoje(d, F.pct(d.ind.margemBruta)),
      ];
    },
    comoLer: ['Margem bruta só se compara dentro do setor. Software e marcas fortes passam de 60%; indústria pesada fica entre 20% e 35%; varejo alimentar e distribuição de combustível operam com 10% a 25% e ganham no volume.', 'Mais importante que o nível é a estabilidade: margem bruta que oscila muito revela um custo que a empresa não controla (commodity) ou um preço que ela não consegue repassar.'],
    regua: { min: 0, max: 0.7, zonas: [{ ate: 0.15, tom: 'atencao', rotulo: 'apertada' }, { ate: 0.3, tom: 'neutro', rotulo: 'comum na indústria' }, { ate: 0.5, tom: 'bom', rotulo: 'boa' }, { ate: 0.7, tom: 'bom', rotulo: 'alto poder de preço' }] },
    historico: 'margemBruta',
    armadilhas: ['Empresas classificam custo e despesa de jeitos diferentes: frete e comissões podem estar no custo numa e na despesa de vendas noutra. Compare a margem EBIT para fugir disso.'],
    setor: 'Varejo e distribuição vivem de margem bruta baixa e giro alto; tecnologia e saúde, de margem alta. Compare sempre com pares do mesmo segmento.',
    financeira: 'Banco e seguradora não têm custo de produção: a margem bruta não existe no plano de contas deles.',
    relacionados: ['margemEbitda', 'margemLiquida', 'dre'],
  },
  {
    id: 'ebitda', modulo: 'eficiencia', chave: 'ebitda12m', formato: 'rs', nome: 'EBITDA',
    resumo: 'O resultado da operação antes de depreciação, juros e impostos.',
    oQueE: [
      'EBITDA é a sigla em inglês para Lucro Antes de Juros, Impostos, Depreciação e Amortização (no Brasil também LAJIDA). É o resultado da operação "limpo" de três coisas: da estrutura de capital (juros), da carga tributária (impostos) e de um custo que não sai do caixa no período (depreciação e amortização).',
      'É usado como aproximação da geração de caixa operacional, e por isso aparece no denominador dos indicadores de endividamento (dívida líquida / EBITDA) e de preço (EV/EBITDA).',
      'A CVM não exige que a empresa publique o EBITDA na DRE: ele é uma medida "não contábil". O Prisma calcula: EBIT da DRE mais a depreciação e amortização da Demonstração do Valor Adicionado.',
    ],
    formula: { titulo: 'EBITDA', termos: ['EBIT (lucro operacional)', '+', 'Depreciação e amortização'], resultado: 'EBITDA' },
    exemplo: (d) => {
      const a = d.a;
      return [
        { rot: `EBIT ${d.ano} (resultado antes do financeiro)`, val: F.rs(a.ebit) },
        { rot: 'Depreciação e amortização (DVA)', val: F.rs(fin(a.depreciacaoAmortizacao) ? -a.depreciacaoAmortizacao : null), nota: 'somada de volta: não saiu do caixa no ano' },
        { rot: 'EBITDA', val: F.rs(d.ebitda), destaque: true },
        { rot: 'Margem EBITDA (EBITDA ÷ receita)', val: F.pct(div(d.ebitda, a.receita)) },
        hoje(d, F.rs(d.ind.ebitda12m)),
      ];
    },
    comoLer: ['Sozinho, o EBITDA diz o tamanho da operação. O que interessa é a relação: com a receita (margem EBITDA), com a dívida (alavancagem) e com o preço (EV/EBITDA).', 'EBITDA crescendo com caixa operacional parado é sinal para olhar o capital de giro: a operação "dá lucro", mas o dinheiro não está entrando.'],
    historico: 'ebitda',
    armadilhas: [
      '"EBITDA não paga conta": a depreciação é o custo de repor máquinas que se desgastam. Em empresa de capital intensivo (siderurgia, telecom, aérea) o capex de manutenção come boa parte do EBITDA.',
      'Muitas empresas divulgam um "EBITDA ajustado", tirando itens que elas consideram não recorrentes. Pode ser legítimo, mas é a empresa escolhendo o que conta. O Prisma usa o EBITDA sem ajuste.',
      'Desde o IFRS 16 o aluguel saiu da despesa e virou depreciação mais juros, e o EBITDA de varejistas e aéreas subiu sem nada mudar no negócio. Compare antes e depois de 2019 com cuidado.',
    ],
    financeira: 'Em banco o resultado financeiro É a operação, e não existe EBIT nem EBITDA. Banco se analisa por lucro, patrimônio e ROE.',
    relacionados: ['margemEbitda', 'divLiqEbitda', 'evEbitda', 'dre'],
    perguntas: [
      { p: 'EBIT de 80 e depreciação de 20. Qual o EBITDA?', r: '100. A depreciação foi descontada para chegar ao EBIT e é somada de volta.' },
      { p: 'Por que comparar o EBITDA de uma siderúrgica com o de uma empresa de software engana?', r: 'Porque a siderúrgica precisa reinvestir boa parte do EBITDA só para manter as fábricas (capex alto), e o software não. O mesmo EBITDA gera caixa livre muito diferente.' },
    ],
  },
  {
    id: 'margemEbitda', modulo: 'eficiencia', chave: 'margemEbitda', formato: '%', nome: 'Margem EBITDA',
    resumo: 'Quanto da receita vira resultado operacional antes de depreciação.',
    oQueE: ['A margem EBITDA é o EBITDA sobre a receita líquida. Mede a eficiência da operação inteira (custo de produção e despesas de vender e administrar), antes da depreciação, dos juros e dos impostos.'],
    formula: { titulo: 'Margem EBITDA', termos: ['EBITDA', '÷', 'Receita líquida'], resultado: 'Margem EBITDA' },
    exemplo: (d) => [
      { rot: `EBITDA ${d.ano}`, val: F.rs(d.ebitda) },
      { rot: 'Receita líquida', val: F.rs(d.a.receita) },
      { rot: 'Margem EBITDA', val: F.pct(div(d.ebitda, d.a.receita)), destaque: true },
      hoje(d, F.pct(d.ind.margemEbitda)),
    ],
    comoLer: ['Boa para comparar empresas do mesmo setor com estruturas de capital diferentes, porque ignora juros e impostos. Transmissão de energia e concessões passam de 60%; indústria fica entre 10% e 25%; varejo, entre 5% e 12%.'],
    regua: { min: 0, max: 0.6, zonas: [{ ate: 0.08, tom: 'atencao', rotulo: 'baixa' }, { ate: 0.18, tom: 'neutro', rotulo: 'comum' }, { ate: 0.35, tom: 'bom', rotulo: 'boa' }, { ate: 0.6, tom: 'bom', rotulo: 'muito alta' }] },
    historico: 'margemEbitda',
    armadilhas: ['Margem EBITDA alta com capex alto pode significar pouco caixa livre: veja sempre junto com o fluxo de caixa.'],
    financeira: 'Não se aplica a banco e seguradora: não há EBITDA.',
    relacionados: ['ebitda', 'margemEbit', 'margemLiquida'],
  },
  {
    id: 'margemEbit', modulo: 'eficiencia', chave: 'margemEbit', formato: '%', nome: 'Margem EBIT (operacional)',
    resumo: 'O lucro da operação, já descontada a depreciação.',
    oQueE: ['O EBIT (Lucro Antes de Juros e Impostos, ou LAJIR) é o resultado operacional: receita menos custo, despesas com vendas, despesas gerais e administrativas, outras receitas e despesas operacionais e a depreciação embutida nelas. A margem EBIT divide esse resultado pela receita.', 'É mais honesta que a margem EBITDA para negócios de capital intensivo, porque reconhece o desgaste dos ativos.'],
    formula: { titulo: 'Margem EBIT', termos: ['EBIT', '÷', 'Receita líquida'], resultado: 'Margem EBIT' },
    exemplo: (d) => [
      { rot: `EBIT ${d.ano}`, val: F.rs(d.a.ebit) },
      { rot: 'Receita líquida', val: F.rs(d.a.receita) },
      { rot: 'Margem EBIT', val: F.pct(div(d.a.ebit, d.a.receita)), destaque: true },
      hoje(d, F.pct(d.ind.margemEbit)),
    ],
    comoLer: ['A distância entre a margem EBITDA e a margem EBIT é o peso da depreciação: grande em quem tem muito ativo fixo, pequena em serviços e software.'],
    regua: { min: -0.05, max: 0.45, zonas: [{ ate: 0, tom: 'ruim', rotulo: 'prejuízo operacional' }, { ate: 0.07, tom: 'atencao', rotulo: 'baixa' }, { ate: 0.15, tom: 'neutro', rotulo: 'comum' }, { ate: 0.45, tom: 'bom', rotulo: 'alta' }] },
    historico: 'margemEbit',
    armadilhas: ['O EBIT da CVM (conta 3.05) inclui "outras receitas e despesas operacionais", onde entram venda de ativo, multas e reversões. O Prisma guarda também o EBIT operacional, sem essa linha, para separar o recorrente.'],
    financeira: 'Não se aplica a banco e seguradora: o resultado financeiro é a operação e não existe EBIT.',
    relacionados: ['margemEbitda', 'roic', 'evEbit'],
  },
  {
    id: 'margemLiquida', modulo: 'eficiencia', chave: 'margemLiquida', formato: '%', nome: 'Margem líquida',
    resumo: 'Quanto de cada real vendido vira lucro do acionista.',
    oQueE: ['A margem líquida é o lucro líquido (dos controladores) sobre a receita líquida. É o fim da DRE: o que sobra depois de tudo, inclusive juros e impostos.'],
    formula: { titulo: 'Margem líquida', termos: ['Lucro dos controladores', '÷', 'Receita líquida'], resultado: 'Margem líquida' },
    exemplo: (d) => [
      { rot: `Lucro dos controladores ${d.ano}`, val: F.rs(d.a.lucroControladores ?? d.a.lucroLiquido) },
      { rot: 'Receita líquida', val: F.rs(d.a.receita) },
      { rot: 'Margem líquida', val: F.pct(div(d.a.lucroControladores ?? d.a.lucroLiquido, d.a.receita)), destaque: true },
      hoje(d, F.pct(d.ind.margemLiquida)),
    ],
    comoLer: ['É afetada pela dívida (juros) e pela tributação, então duas empresas com a mesma operação podem ter margens líquidas muito diferentes. A margem líquida é um dos três motores do ROE (veja DuPont).'],
    regua: { min: -0.1, max: 0.35, zonas: [{ ate: 0, tom: 'ruim', rotulo: 'prejuízo' }, { ate: 0.05, tom: 'atencao', rotulo: 'apertada' }, { ate: 0.12, tom: 'neutro', rotulo: 'comum' }, { ate: 0.35, tom: 'bom', rotulo: 'alta' }] },
    historico: 'margemLiquida',
    armadilhas: ['Um ganho não recorrente infla a margem líquida do período inteiro. Compare com a margem EBIT: se a líquida subiu e a operacional não, o motivo está abaixo da operação.'],
    setor: 'Em banco a "receita" do Prisma é o resultado bruto da intermediação financeira, então a margem líquida de banco não se compara com a de indústria.',
    relacionados: ['roe', 'dupont', 'margemEbit'],
  },

  // ------------------------------------------------------------ rentabilidade
  {
    id: 'roe', modulo: 'rentabilidade', chave: 'roe', formato: '%', nome: 'ROE (retorno sobre o patrimônio)',
    resumo: 'Quanto a empresa lucra com o dinheiro do acionista.',
    oQueE: ['O ROE (Return on Equity) é o lucro líquido dos controladores dividido pelo patrimônio líquido dos controladores. Responde: para cada real que os sócios têm na empresa, quantos centavos de lucro ela gerou no ano?', 'É o indicador de rentabilidade mais olhado, e o principal para bancos.'],
    formula: { titulo: 'ROE', termos: ['Lucro dos controladores', '÷', 'Patrimônio líquido dos controladores'], resultado: 'ROE' },
    exemplo: (d) => [
      { rot: `Lucro dos controladores ${d.ano}`, val: F.rs(d.a.lucroControladores ?? d.a.lucroLiquido) },
      { rot: 'Patrimônio líquido total', val: F.rs(d.a.patrimonioLiquido) },
      { rot: 'Menos a parte dos não controladores', val: F.rs(fin(d.a.naoControladores) ? -d.a.naoControladores : 0) },
      { rot: 'Patrimônio dos controladores', val: F.rs(d.plControladores) },
      { rot: 'ROE', val: F.pct(div(d.a.lucroControladores ?? d.a.lucroLiquido, d.plControladores)), destaque: true },
      hoje(d, F.pct(d.ind.roe)),
    ],
    comoLer: ['A régua mínima é o custo do capital próprio: o que o acionista exigiria para correr o risco da ação. No Brasil, com juro básico alto, isso fica na casa de 12% a 16% ao ano. ROE abaixo disso por muitos anos destrói valor, mesmo com lucro.', 'Um ROE alto e estável por muitos anos é a marca de uma vantagem competitiva. Um ROE alto num ano só costuma ser ciclo ou evento.'],
    regua: { min: -0.1, max: 0.4, zonas: [{ ate: 0, tom: 'ruim', rotulo: 'prejuízo' }, { ate: 0.1, tom: 'atencao', rotulo: 'abaixo do custo de capital' }, { ate: 0.16, tom: 'neutro', rotulo: 'perto do custo de capital' }, { ate: 0.25, tom: 'bom', rotulo: 'cria valor' }, { ate: 0.4, tom: 'bom', rotulo: 'excelente' }] },
    historico: 'roe',
    armadilhas: [
      'Dívida infla o ROE: a empresa troca capital próprio por capital de terceiros e o mesmo lucro passa a ser dividido por um patrimônio menor. Veja o ROE junto com a alavancagem, ou use o ROIC.',
      'Recompra de ações e prejuízos acumulados encolhem o patrimônio e também inflam o ROE. Patrimônio negativo deixa o ROE sem sentido.',
      'O Prisma usa o patrimônio do fim do período. Livros e outros sites às vezes usam a média do início e do fim, e o número muda um pouco.',
    ],
    setor: 'Em banco, ROE é o indicador central: grandes bancos brasileiros historicamente rodam entre 15% e 22%.',
    relacionados: ['dupont', 'roic', 'pvp', 'roa'],
    perguntas: [
      { p: 'Duas empresas lucram 20. Uma tem patrimônio de 100 e nenhuma dívida; a outra, patrimônio de 50 e dívida de 50. Qual o ROE de cada uma, e qual é melhor?', r: 'ROE de 20% e de 40%. A segunda não é necessariamente melhor: o ROE maior vem da dívida, que traz risco e custo de juros. O ROIC das duas é parecido.' },
    ],
  },
  {
    id: 'dupont', modulo: 'rentabilidade', tipo: 'dupont', nome: 'DuPont: os três motores do ROE',
    resumo: 'Margem, giro e alavancagem.',
    oQueE: ['A análise DuPont quebra o ROE em três partes multiplicadas: MARGEM LÍQUIDA (quanto sobra de cada venda), GIRO DO ATIVO (quantas vezes o ativo "gira" em receita) e ALAVANCAGEM (quanto do ativo é financiado com dívida, medido por ativo ÷ patrimônio).', 'Duas empresas com o mesmo ROE de 20% podem chegar lá por caminhos opostos: uma joalheria com margem alta e giro baixo, um supermercado com margem baixa e giro alto, um banco com margem e giro baixos e alavancagem enorme.'],
    formula: { titulo: 'ROE pela DuPont', termos: ['Margem líquida', '×', 'Giro do ativo', '×', 'Alavancagem (ativo ÷ PL)'], resultado: 'ROE' },
    comoLer: ['Quando o ROE muda, a DuPont diz por quê. ROE subindo por margem é melhora do negócio; ROE subindo só por alavancagem é a empresa correndo mais risco para entregar o mesmo.'],
    armadilhas: ['A conta fecha exata quando lucro, receita, ativo e patrimônio usam a mesma base. Com o patrimônio total e o lucro dos controladores, sobra uma pequena diferença, que é a parte dos minoritários.'],
    relacionados: ['roe', 'margemLiquida', 'giroAtivos'],
  },
  {
    id: 'roa', modulo: 'rentabilidade', chave: 'roa', formato: '%', nome: 'ROA (retorno sobre o ativo)',
    resumo: 'Quanto a empresa lucra com tudo o que tem.',
    oQueE: ['O ROA (Return on Assets) é o lucro líquido sobre o ativo total. Mede a rentabilidade de todo o capital da empresa, sem importar se veio do sócio ou do credor.'],
    formula: { titulo: 'ROA', termos: ['Lucro líquido', '÷', 'Ativo total'], resultado: 'ROA' },
    exemplo: (d) => [
      { rot: `Lucro líquido ${d.ano}`, val: F.rs(d.a.lucroLiquido) },
      { rot: 'Ativo total', val: F.rs(d.a.ativoTotal) },
      { rot: 'ROA', val: F.pct(div(d.a.lucroLiquido, d.a.ativoTotal)), destaque: true },
      hoje(d, F.pct(d.ind.roa)),
    ],
    comoLer: ['Como não é inflado por dívida, o ROA é bom para comparar empresas com estruturas de capital diferentes. Em banco é naturalmente baixo (1% a 2%), porque o ativo é enorme frente ao lucro.'],
    regua: { min: -0.05, max: 0.2, zonas: [{ ate: 0, tom: 'ruim', rotulo: 'prejuízo' }, { ate: 0.04, tom: 'atencao', rotulo: 'baixo' }, { ate: 0.08, tom: 'neutro', rotulo: 'comum' }, { ate: 0.2, tom: 'bom', rotulo: 'alto' }] },
    historico: 'roa',
    relacionados: ['roe', 'giroAtivos', 'roic'],
  },
  {
    id: 'roic', modulo: 'rentabilidade', chave: 'roic', formato: '%', nome: 'ROIC (retorno sobre o capital investido)',
    resumo: 'O retorno da operação sobre o capital que ela precisa.',
    oQueE: ['O ROIC (Return on Invested Capital) mede quanto a operação rende sobre o capital efetivamente empregado nela, venha ele de sócio ou de credor. É o melhor indicador isolado de qualidade de um negócio, porque não é inflado por dívida e olha só a operação.', 'No numerador vai o NOPAT, o lucro operacional depois de imposto: EBIT × (1 - 34%). No denominador, o capital investido. O Prisma calcula pelo lado do ativo: ativo total menos caixa e aplicações, menos fornecedores (que financiam a operação de graça).'],
    formula: { titulo: 'ROIC', termos: ['EBIT × (1 - 34%)', '÷', '(Ativo total - caixa - aplicações - fornecedores)'], resultado: 'ROIC' },
    exemplo: (d) => {
      const a = d.a;
      const nopat = fin(a.ebit) ? a.ebit * (1 - 0.34) : null;
      const capital = fin(a.ativoTotal) ? a.ativoTotal - (a.caixa || 0) - (a.aplicacoesCurto || 0) - (a.fornecedores || 0) : null;
      return [
        { rot: `EBIT ${d.ano}`, val: F.rs(a.ebit) },
        { rot: 'NOPAT = EBIT × (1 - 34%)', val: F.rs(nopat), nota: '34% é a alíquota nominal de IR e CSLL' },
        { rot: 'Ativo total', val: F.rs(a.ativoTotal) },
        { rot: 'Menos caixa e aplicações', val: F.rs(-d.caixaTotal) },
        { rot: 'Menos fornecedores', val: F.rs(fin(a.fornecedores) ? -a.fornecedores : null) },
        { rot: 'Capital investido', val: F.rs(capital) },
        { rot: 'ROIC', val: F.pct(div(nopat, capital)), destaque: true },
        hoje(d, F.pct(d.ind.roic)),
      ];
    },
    comoLer: ['A comparação certa é com o custo médio do capital (WACC): quanto custa, em média, o dinheiro de sócios e credores. ROIC acima do WACC cria valor; abaixo, destrói, e crescer só piora. No Brasil o WACC das empresas costuma ficar entre 10% e 14% ao ano.', 'Empresas que sustentam ROIC alto por uma década têm algo que os concorrentes não copiam: marca, escala, rede, patente, custo baixo.'],
    regua: { min: -0.05, max: 0.4, zonas: [{ ate: 0, tom: 'ruim', rotulo: 'negativo' }, { ate: 0.1, tom: 'atencao', rotulo: 'abaixo do custo de capital' }, { ate: 0.15, tom: 'neutro', rotulo: 'perto do custo de capital' }, { ate: 0.25, tom: 'bom', rotulo: 'cria valor' }, { ate: 0.4, tom: 'bom', rotulo: 'excelente' }] },
    historico: 'roic',
    armadilhas: ['Existem várias definições de ROIC no mercado (pelo lado do financiamento: patrimônio + dívida líquida; ou pelo lado do ativo, como aqui). Compare só números calculados do mesmo jeito.', 'Concessionárias e empresas com muito ativo intangível ou de concessão podem ter ROIC distorcido pela forma como o ativo é contabilizado.'],
    financeira: 'Não se aplica a banco e seguradora: o ativo é a carteira de crédito e de investimentos, não capital operacional.',
    relacionados: ['roe', 'margemEbit', 'formulaMagica'],
  },
  {
    id: 'giroAtivos', modulo: 'rentabilidade', chave: 'giroAtivos', formato: 'x', nome: 'Giro do ativo',
    resumo: 'Quantos reais de venda cada real de ativo gera.',
    oQueE: ['O giro do ativo é a receita líquida dividida pelo ativo total. Mede a eficiência no uso dos ativos: um supermercado gira o ativo mais de uma vez por ano; uma hidrelétrica, uma fração disso.'],
    formula: { titulo: 'Giro do ativo', termos: ['Receita líquida', '÷', 'Ativo total'], resultado: 'Giro' },
    exemplo: (d) => [
      { rot: `Receita líquida ${d.ano}`, val: F.rs(d.a.receita) },
      { rot: 'Ativo total', val: F.rs(d.a.ativoTotal) },
      { rot: 'Giro do ativo', val: F.x(div(d.a.receita, d.a.ativoTotal)), destaque: true },
      hoje(d, F.x(d.ind.giroAtivos)),
    ],
    comoLer: ['Giro baixo não é defeito se a margem compensa (é o caso de infraestrutura). O que importa é o produto margem × giro, que dá o ROA.'],
    financeira: 'Não se aplica a banco: o ativo é a carteira, e receita sobre ativo não mede giro.',
    relacionados: ['dupont', 'roa'],
  },

  // ------------------------------------------------------------ endividamento
  {
    id: 'dividaLiquida', modulo: 'endividamento', chave: 'dividaLiquida', formato: 'rs', nome: 'Dívida bruta e dívida líquida',
    resumo: 'O que a empresa deve aos bancos e quanto já tem em caixa para isso.',
    oQueE: ['DÍVIDA BRUTA é a soma dos empréstimos e financiamentos (inclusive debêntures) de curto e de longo prazo. DÍVIDA LÍQUIDA é a dívida bruta menos o caixa e as aplicações financeiras de curto prazo: o quanto a empresa ainda deveria se usasse todo o dinheiro disponível para quitar.', 'Dívida líquida negativa significa CAIXA LÍQUIDO: a empresa tem mais dinheiro do que dívida.'],
    formula: { titulo: 'Dívida líquida', termos: ['Dívida bruta (curto + longo prazo)', '−', 'Caixa e aplicações de curto prazo'], resultado: 'Dívida líquida' },
    exemplo: (d) => {
      const a = d.a;
      return [
        { rot: 'Dívida de curto prazo', val: F.rs(a.dividaCurto) },
        { rot: 'Dívida de longo prazo', val: F.rs(a.dividaLongo) },
        { rot: 'Dívida bruta', val: F.rs(d.dividaBruta) },
        { rot: 'Caixa e equivalentes', val: F.rs(a.caixa) },
        { rot: 'Aplicações de curto prazo', val: F.rs(a.aplicacoesCurto) },
        { rot: `Dívida líquida em ${fmt.data(a.fim)}`, val: F.rs(fin(d.dividaBruta) && fin(d.caixaTotal) ? d.dividaBruta - d.caixaTotal : null), destaque: true },
        hoje(d, F.rs(d.ind.dividaLiquida), 'balanco'),
      ];
    },
    comoLer: ['O valor absoluto diz pouco: R$ 10 bilhões é muito para uma empresa e nada para outra. Por isso a dívida líquida se lê dividida pela geração de caixa (EBITDA) ou pelo patrimônio.', 'Olhe também o PRAZO: dívida concentrada no curto prazo, com pouco caixa, é risco de refinanciamento mesmo que o total seja baixo.'],
    historico: 'dividaLiquida',
    armadilhas: ['Arrendamentos (IFRS 16) podem ou não entrar na conta, conforme quem calcula. O Prisma usa só empréstimos, financiamentos e debêntures.', 'Dívida em dólar sobe quando o real se desvaloriza, mesmo sem a empresa tomar um centavo a mais.'],
    financeira: 'Não se aplica a banco: a "dívida" de um banco (depósitos, captações) é a matéria-prima do negócio, e as aplicações são a carteira, não caixa sobrando.',
    relacionados: ['divLiqEbitda', 'divLiqPl', 'balanco'],
  },
  {
    id: 'divLiqEbitda', modulo: 'endividamento', chave: 'divLiqEbitda', formato: 'x', nome: 'Dívida líquida / EBITDA',
    resumo: 'Quantos anos de geração de caixa pagariam a dívida.',
    oQueE: ['É o principal indicador de alavancagem. Divide a dívida líquida pelo EBITDA de 12 meses e responde, de forma aproximada: em quantos anos a empresa pagaria toda a dívida se destinasse toda a geração operacional de caixa a isso?', 'É o número que bancos e debenturistas põem em contrato (os covenants): passar do limite combinado pode antecipar o vencimento da dívida.'],
    formula: { titulo: 'Alavancagem', termos: ['Dívida líquida', '÷', 'EBITDA de 12 meses'], resultado: 'Dív. líq./EBITDA' },
    exemplo: (d) => {
      const dl = fin(d.dividaBruta) && fin(d.caixaTotal) ? d.dividaBruta - d.caixaTotal : null;
      return [
        { rot: `Dívida líquida em ${fmt.data(d.a.fim)}`, val: F.rs(dl) },
        { rot: `EBITDA ${d.ano}`, val: F.rs(d.ebitda) },
        { rot: 'Dívida líquida / EBITDA', val: F.x(div(dl, d.ebitda)), destaque: true, nota: fin(dl) && dl < 0 ? 'negativo: a empresa tem mais caixa do que dívida' : '' },
        hoje(d, F.x(d.ind.divLiqEbitda)),
      ];
    },
    comoLer: [
      'Referência geral: abaixo de 1x é confortável; de 1x a 2x, moderado; de 2x a 3x pede atenção; acima de 3x é alto; acima de 4x, a empresa costuma estar perto dos limites contratuais e depende de refinanciamento.',
      'O nível aceitável depende da previsibilidade do caixa. Transmissora de energia e concessão de rodovia, com receita contratada e corrigida pela inflação, convivem bem com 3x a 4x. Uma empresa cíclica (siderurgia, mineração, varejo) com 3x vira problema na primeira queda de margem, porque o EBITDA cai e a dívida não.',
      'Negativo é caixa líquido: a empresa tem mais dinheiro que dívida.',
    ],
    regua: { min: -1, max: 5, zonas: [{ ate: 0, tom: 'bom', rotulo: 'caixa líquido' }, { ate: 1, tom: 'bom', rotulo: 'confortável' }, { ate: 2, tom: 'neutro', rotulo: 'moderado' }, { ate: 3, tom: 'atencao', rotulo: 'atenção' }, { ate: 5, tom: 'ruim', rotulo: 'alto' }] },
    historico: 'divLiqEbitda',
    armadilhas: [
      'O indicador mistura uma foto (dívida no fim do trimestre) com um filme (EBITDA de 12 meses). Uma aquisição grande no fim do período traz a dívida inteira e só um pedaço do EBITDA da empresa comprada.',
      'Com EBITDA negativo o índice não tem sentido e o Prisma mostra traço.',
      'Ele não enxerga o custo da dívida: 3x com dívida a 8% ao ano é muito diferente de 3x a 18%. Veja junto quanto o resultado financeiro consome do EBIT.',
    ],
    setor: 'Setores regulados e de receita contratada (energia, saneamento, concessões) toleram alavancagem maior que setores cíclicos.',
    financeira: 'Não se aplica a banco e seguradora: banco é alavancado por natureza, e o risco se mede pelo índice de capital (Basileia), não por dívida/EBITDA.',
    relacionados: ['dividaLiquida', 'ebitda', 'divLiqPl', 'liquidezCorrente'],
    perguntas: [
      { p: 'Dívida bruta de 900, caixa de 300 e EBITDA de 200. Qual a alavancagem? Ela é preocupante?', r: 'Dívida líquida de 600 e alavancagem de 3x. Depende do setor: numa transmissora é normal, numa varejista é alta, porque uma queda de 30% no EBITDA a levaria a mais de 4x.' },
      { p: 'O EBITDA caiu pela metade e a dívida não mudou. O que acontece com o índice?', r: 'Dobra. É por isso que alavancagem "confortável" em empresa cíclica pode virar problema rápido.' },
    ],
  },
  {
    id: 'divLiqEbit', modulo: 'endividamento', chave: 'divLiqEbit', formato: 'x', nome: 'Dívida líquida / EBIT',
    resumo: 'A alavancagem medida contra o lucro operacional.',
    oQueE: ['Igual ao dívida/EBITDA, mas com o EBIT no denominador. Por descontar a depreciação, é mais conservador e mais honesto para negócios que precisam reinvestir muito só para manter os ativos.'],
    formula: { titulo: 'Dív. líq./EBIT', termos: ['Dívida líquida', '÷', 'EBIT de 12 meses'], resultado: 'Dív. líq./EBIT' },
    exemplo: (d) => {
      const dl = fin(d.dividaBruta) && fin(d.caixaTotal) ? d.dividaBruta - d.caixaTotal : null;
      return [
        { rot: 'Dívida líquida', val: F.rs(dl) },
        { rot: `EBIT ${d.ano}`, val: F.rs(d.a.ebit) },
        { rot: 'Dívida líquida / EBIT', val: F.x(div(dl, d.a.ebit)), destaque: true },
        hoje(d, F.x(d.ind.divLiqEbit)),
      ];
    },
    comoLer: ['Sempre fica acima do dívida/EBITDA. Quanto maior a distância entre os dois, mais pesada a depreciação, e mais o dívida/EBITDA subestima o esforço de pagar a dívida.'],
    regua: { min: -1, max: 6, zonas: [{ ate: 0, tom: 'bom', rotulo: 'caixa líquido' }, { ate: 1.5, tom: 'bom', rotulo: 'confortável' }, { ate: 3, tom: 'neutro', rotulo: 'moderado' }, { ate: 4, tom: 'atencao', rotulo: 'atenção' }, { ate: 6, tom: 'ruim', rotulo: 'alto' }] },
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['divLiqEbitda', 'margemEbit'],
  },
  {
    id: 'divLiqPl', modulo: 'endividamento', chave: 'divLiqPl', formato: 'x', nome: 'Dívida líquida / patrimônio',
    resumo: 'Quanto da empresa é financiado por credor frente ao sócio.',
    oQueE: ['Divide a dívida líquida pelo patrimônio líquido. Mede a estrutura de capital: acima de 1x, a empresa deve aos bancos mais do que vale (contabilmente) a parte dos sócios.'],
    formula: { titulo: 'Dív. líq./PL', termos: ['Dívida líquida', '÷', 'Patrimônio líquido'], resultado: 'Dív. líq./PL' },
    exemplo: (d) => {
      const dl = fin(d.dividaBruta) && fin(d.caixaTotal) ? d.dividaBruta - d.caixaTotal : null;
      return [
        { rot: 'Dívida líquida', val: F.rs(dl) },
        { rot: 'Patrimônio líquido', val: F.rs(d.a.patrimonioLiquido) },
        { rot: 'Dívida líquida / PL', val: F.x(div(dl, d.a.patrimonioLiquido)), destaque: true },
        hoje(d, F.x(d.ind.divLiqPl)),
      ];
    },
    comoLer: ['Complementa o dívida/EBITDA: um olha a capacidade de pagar com a operação, o outro o colchão de capital próprio. Patrimônio pequeno ou negativo faz este índice explodir mesmo com dívida modesta.'],
    regua: { min: -0.5, max: 2.5, zonas: [{ ate: 0, tom: 'bom', rotulo: 'caixa líquido' }, { ate: 0.5, tom: 'bom', rotulo: 'baixa' }, { ate: 1, tom: 'neutro', rotulo: 'moderada' }, { ate: 2.5, tom: 'atencao', rotulo: 'alta' }] },
    historico: 'divLiqPl',
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['divLiqEbitda', 'passivosAtivos'],
  },
  {
    id: 'liquidezCorrente', modulo: 'endividamento', chave: 'liquidezCorrente', formato: 'x', nome: 'Liquidez corrente',
    resumo: 'Se o que entra em 12 meses cobre o que vence em 12 meses.',
    oQueE: ['É o ativo circulante dividido pelo passivo circulante. Acima de 1, a empresa tem mais bens e direitos de curto prazo (caixa, recebíveis, estoques) do que obrigações de curto prazo.'],
    formula: { titulo: 'Liquidez corrente', termos: ['Ativo circulante', '÷', 'Passivo circulante'], resultado: 'Liquidez corrente' },
    exemplo: (d) => [
      { rot: `Ativo circulante em ${fmt.data(d.a.fim)}`, val: F.rs(d.a.ativoCirculante) },
      { rot: 'Passivo circulante', val: F.rs(d.a.passivoCirculante) },
      { rot: 'Liquidez corrente', val: F.x(div(d.a.ativoCirculante, d.a.passivoCirculante)), destaque: true },
      hoje(d, F.x(d.ind.liquidezCorrente)),
    ],
    comoLer: ['Abaixo de 1 pede atenção, porque a empresa depende de gerar ou captar caixa para honrar o curto prazo. Mas não é sentença: supermercados e empresas que recebem à vista e pagam a prazo operam assim com segurança.', 'Muito acima de 2 ou 3 pode ser dinheiro parado ou estoque encalhado.'],
    regua: { min: 0, max: 3.5, zonas: [{ ate: 0.8, tom: 'ruim', rotulo: 'apertada' }, { ate: 1, tom: 'atencao', rotulo: 'no limite' }, { ate: 2, tom: 'bom', rotulo: 'confortável' }, { ate: 3.5, tom: 'neutro', rotulo: 'folgada' }] },
    historico: 'liquidezCorrente',
    armadilhas: ['Estoque entra no ativo circulante pelo valor contábil, mas pode demorar ou não vender. Um teste mais rigoroso tira o estoque (liquidez seca).'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['balanco', 'divLiqEbitda'],
  },
  {
    id: 'passivosAtivos', modulo: 'endividamento', chave: 'passivosAtivos', formato: 'pct', nome: 'Passivos / ativos e PL / ativos',
    resumo: 'Que fatia do ativo é financiada por terceiros.',
    oQueE: ['Passivos sobre ativos mostra a fração de tudo o que a empresa tem que foi financiada por terceiros (credores, fornecedores, governo, funcionários). PL sobre ativos é o complemento: a fração financiada pelos sócios. Os dois somam 100%.'],
    formula: { titulo: 'Passivos / ativos', termos: ['(Passivo circulante + não circulante)', '÷', 'Ativo total'], resultado: 'Passivos/ativos' },
    exemplo: (d) => {
      const passivo = fin(d.a.ativoTotal) && fin(d.a.patrimonioLiquido) ? d.a.ativoTotal - d.a.patrimonioLiquido : null;
      return [
        { rot: 'Ativo total', val: F.rs(d.a.ativoTotal) },
        { rot: 'Patrimônio líquido', val: F.rs(d.a.patrimonioLiquido) },
        { rot: 'Passivo total (ativo - PL)', val: F.rs(passivo) },
        { rot: 'Passivos / ativos', val: F.pct(div(passivo, d.a.ativoTotal)), destaque: true },
        { rot: 'PL / ativos', val: F.pct(div(d.a.patrimonioLiquido, d.a.ativoTotal)) },
        hoje(d, F.pct(d.ind.passivosAtivos)),
      ];
    },
    comoLer: ['Diferente da dívida líquida, conta TODO o passivo, inclusive fornecedores e impostos, que não cobram juros. Em indústria, acima de 70% a 80% é estrutura frágil. Em banco, 90% ou mais é o normal do negócio.'],
    regua: { min: 0, max: 1, zonas: [{ ate: 0.4, tom: 'bom', rotulo: 'baixo' }, { ate: 0.6, tom: 'neutro', rotulo: 'moderado' }, { ate: 0.8, tom: 'atencao', rotulo: 'alto' }, { ate: 1, tom: 'ruim', rotulo: 'muito alto' }] },
    relacionados: ['divLiqPl', 'balanco'],
  },

  // ------------------------------------------------------------ valuation
  {
    id: 'pl', modulo: 'valuation', chave: 'pl', formato: 'x', nome: 'P/L (preço sobre lucro)',
    resumo: 'Quantos anos de lucro o mercado paga pela empresa.',
    oQueE: ['O P/L é o valor de mercado dividido pelo lucro líquido dos controladores de 12 meses (ou, por ação, o preço dividido pelo LPA). Em linguagem simples: se o lucro ficasse parado, quantos anos ele levaria para "devolver" o preço pago?', 'É o múltiplo mais conhecido e o mais fácil de comparar entre empresas e com a própria história.'],
    formula: { titulo: 'P/L', termos: ['Valor de mercado (preço × ações)', '÷', 'Lucro dos controladores de 12 meses'], resultado: 'P/L' },
    exemplo: (d) => [
      { rot: 'Preço da ação', val: F.preco(d.preco) },
      { rot: 'Quantidade de ações', val: F.int(d.acoes) },
      { rot: 'Valor de mercado', val: F.rs(d.vm) },
      { rot: `Lucro dos controladores ${d.ano}`, val: F.rs(d.a.lucroControladores ?? d.a.lucroLiquido) },
      { rot: 'P/L com o lucro do exercício', val: F.x(pos(d.a.lucroControladores ?? d.a.lucroLiquido) ? d.vm / (d.a.lucroControladores ?? d.a.lucroLiquido) : null, 1), destaque: true },
      hoje(d, F.x(d.ind.pl, 1)),
    ],
    comoLer: [
      'P/L baixo não é barato por si só, e alto não é caro. O mercado paga mais por lucro que vai crescer e por lucro mais previsível. Um banco maduro a 8x e uma empresa de tecnologia a 30x podem estar ambos com preço justo.',
      'A inversa do P/L é o earnings yield (lucro ÷ preço): P/L de 10 é um "rendimento" de 10% ao ano, que dá para comparar com o juro da renda fixa.',
      'Compare com três réguas: com os pares do setor, com a média histórica da própria empresa e com o crescimento esperado (PEG).',
    ],
    regua: { min: 0, max: 30, zonas: [{ ate: 6, tom: 'neutro', rotulo: 'muito descontado' }, { ate: 12, tom: 'neutro', rotulo: 'faixa comum no Brasil' }, { ate: 20, tom: 'neutro', rotulo: 'embute crescimento' }, { ate: 30, tom: 'atencao', rotulo: 'muito crescimento no preço' }] },
    armadilhas: [
      'Lucro de pico de ciclo faz o P/L parecer baixo justamente no pior momento de comprar (siderurgia, mineração, petróleo no auge do preço da commodity).',
      'Um lucro extraordinário (venda de ativo, crédito tributário) derruba o P/L artificialmente por 12 meses.',
      'Com prejuízo o P/L não existe. O Prisma mostra traço em vez de um número negativo sem significado.',
    ],
    relacionados: ['peg', 'lpa', 'evEbitda', 'ey', 'doze'],
    perguntas: [
      { p: 'Ação a R$ 40, LPA de R$ 4. Qual o P/L e o earnings yield?', r: 'P/L de 10x e earnings yield de 10% ao ano.' },
      { p: 'Por que uma mineradora a 4x lucro pode estar cara?', r: 'Se o minério está em preço de pico, o lucro atual é o melhor do ciclo. Quando o preço normalizar, o lucro cai e o P/L "verdadeiro" é bem maior.' },
    ],
  },
  {
    id: 'lpa', modulo: 'valuation', chave: 'lpa', formato: 'rs', nome: 'LPA e VPA (por ação)',
    resumo: 'O lucro e o patrimônio que cabem em cada ação.',
    oQueE: ['O LPA (lucro por ação) é o lucro dos controladores de 12 meses dividido pelo número de ações. O VPA (valor patrimonial por ação) é o patrimônio dos controladores dividido pelo número de ações.', 'São as bases do P/L (preço ÷ LPA) e do P/VP (preço ÷ VPA), e entram no preço justo de Graham.'],
    formula: { titulo: 'LPA', termos: ['Lucro dos controladores', '÷', 'Número de ações'], resultado: 'LPA' },
    exemplo: (d) => [
      { rot: `Lucro dos controladores ${d.ano}`, val: F.rs(d.a.lucroControladores ?? d.a.lucroLiquido) },
      { rot: 'Patrimônio dos controladores', val: F.rs(d.plControladores) },
      { rot: 'Número de ações', val: F.int(d.acoes) },
      { rot: 'LPA com o lucro do exercício', val: F.preco(div(d.a.lucroControladores ?? d.a.lucroLiquido, d.acoes)), destaque: true },
      { rot: 'VPA', val: F.preco(div(d.plControladores, d.acoes)) },
      hoje(d, `${F.preco(d.ind.lpa)} de LPA · ${F.preco(d.ind.vpa)} de VPA`),
    ],
    comoLer: ['O LPA é útil para acompanhar o crescimento do lucro por ação ao longo dos anos, que é o que importa para o acionista: empresa que cresce o lucro emitindo muitas ações novas pode não aumentar o LPA.', 'O valor absoluto do LPA não compara empresas diferentes: R$ 5 de LPA numa ação de R$ 100 e R$ 0,50 numa de R$ 5 são o mesmo P/L.'],
    armadilhas: ['Em empresa com duas classes (ON e PN) ou com units, o lucro por ação depende de como as ações são contadas. O Prisma mostra também o "LPA do papel" quando a cotação é de unit.'],
    relacionados: ['pl', 'pvp', 'precojusto'],
  },
  {
    id: 'pvp', modulo: 'valuation', chave: 'pvp', formato: 'x', nome: 'P/VP (preço sobre valor patrimonial)',
    resumo: 'Quanto o mercado paga por real de patrimônio contábil.',
    oQueE: ['O P/VP é o valor de mercado dividido pelo patrimônio líquido dos controladores (ou o preço dividido pelo VPA). P/VP de 1 significa que a bolsa avalia a empresa pelo valor contábil; 2 significa que paga o dobro.'],
    formula: { titulo: 'P/VP', termos: ['Valor de mercado', '÷', 'Patrimônio dos controladores'], resultado: 'P/VP' },
    exemplo: (d) => [
      { rot: 'Valor de mercado', val: F.rs(d.vm) },
      { rot: `Patrimônio dos controladores em ${fmt.data(d.a.fim)}`, val: F.rs(d.plControladores) },
      { rot: 'P/VP', val: F.x(pos(d.plControladores) ? d.vm / d.plControladores : null), destaque: true },
      hoje(d, F.x(d.ind.pvp)),
    ],
    comoLer: [
      'O P/VP "justo" está ligado ao ROE: uma empresa que rende 25% sobre o patrimônio merece valer bem mais que o patrimônio; uma que rende 5%, menos. Uma régua prática é comparar P/VP com ROE: P/VP alto com ROE baixo é caro de verdade.',
      'É o múltiplo mais usado para bancos, seguradoras e holdings, cujo patrimônio é próximo do valor dos ativos.',
    ],
    regua: { min: 0, max: 5, zonas: [{ ate: 1, tom: 'neutro', rotulo: 'abaixo do patrimônio' }, { ate: 2, tom: 'neutro', rotulo: 'comum' }, { ate: 3.5, tom: 'neutro', rotulo: 'exige ROE alto' }, { ate: 5, tom: 'atencao', rotulo: 'muito acima do patrimônio' }] },
    armadilhas: ['Patrimônio contábil não captura marca, tecnologia nem carteira de clientes: empresa de serviços e tecnologia vive com P/VP alto. E patrimônio pode estar inflado por ativo que não vale o registrado (ágio de aquisição antiga, crédito difícil de receber).', 'P/VP abaixo de 1 pode ser oportunidade ou o mercado avisando que o ROE ficará abaixo do custo de capital.'],
    relacionados: ['roe', 'lpa', 'bancos'],
  },
  {
    id: 'ev', modulo: 'valuation', tipo: 'ev', chave: 'ev', formato: 'rs', nome: 'EV: o valor da firma',
    resumo: 'O preço da empresa inteira, com a dívida.',
    oQueE: ['O valor de mercado é o preço das AÇÕES. O EV (Enterprise Value, valor da firma) é o preço da EMPRESA: quem comprasse 100% das ações herdaria também a dívida e ficaria com o caixa. Por isso o EV soma a dívida e desconta o caixa.', 'Usar o EV no lugar do valor de mercado põe empresas endividadas e sem dívida na mesma régua.'],
    formula: { titulo: 'EV', termos: ['Valor de mercado', '+', 'Dívida bruta', '−', 'Caixa e aplicações'], resultado: 'EV' },
    exemplo: (d) => [
      { rot: 'Valor de mercado (hoje)', val: F.rs(d.vm) },
      { rot: `Dívida bruta em ${fmt.data(d.a.fim)}`, val: F.rs(d.dividaBruta) },
      { rot: 'Menos caixa e aplicações', val: F.rs(fin(d.caixaTotal) ? -d.caixaTotal : null) },
      { rot: 'EV', val: F.rs(fin(d.vm) && fin(d.dividaBruta) && fin(d.caixaTotal) ? d.vm + d.dividaBruta - d.caixaTotal : null), destaque: true },
      hoje(d, F.rs(d.ind.ev), 'balanco'),
    ],
    comoLer: ['Duas empresas com o mesmo valor de mercado de R$ 10 bilhões, uma com R$ 5 bilhões de dívida líquida e outra com caixa líquido de R$ 2 bilhões, não custam o mesmo: os EVs são R$ 15 e R$ 8 bilhões.'],
    armadilhas: ['Participação de minoritários e ações preferenciais também entram no EV em definições mais completas. O Prisma usa a forma simples: valor de mercado + dívida bruta - caixa.'],
    financeira: 'Não se aplica a banco e seguradora: não existe "dívida" separável da operação.',
    relacionados: ['evEbitda', 'evEbit', 'dividaLiquida'],
  },
  {
    id: 'evEbitda', modulo: 'valuation', chave: 'evEbitda', formato: 'x', nome: 'EV/EBITDA',
    resumo: 'Quantos anos de geração operacional custa a empresa inteira.',
    oQueE: ['Divide o valor da firma pelo EBITDA de 12 meses. É o múltiplo preferido em fusões e aquisições e para comparar empresas com níveis de dívida diferentes, porque o numerador (EV) e o denominador (EBITDA) pertencem a todos os financiadores, sócios e credores.'],
    formula: { titulo: 'EV/EBITDA', termos: ['EV (valor de mercado + dívida - caixa)', '÷', 'EBITDA de 12 meses'], resultado: 'EV/EBITDA' },
    exemplo: (d) => {
      const ev = fin(d.vm) && fin(d.dividaBruta) && fin(d.caixaTotal) ? d.vm + d.dividaBruta - d.caixaTotal : null;
      return [
        { rot: 'EV', val: F.rs(ev) },
        { rot: `EBITDA ${d.ano}`, val: F.rs(d.ebitda) },
        { rot: 'EV/EBITDA', val: F.x(pos(d.ebitda) ? ev / d.ebitda : null, 1), destaque: true },
        hoje(d, F.x(d.ind.evEbitda, 1)),
      ];
    },
    comoLer: ['Referência geral no Brasil: abaixo de 4x costuma ser setor cíclico ou com desconto de risco; entre 5x e 8x é o comum; acima de 10x embute crescimento ou previsibilidade alta. Sempre contra os pares.', 'Não é afetado pela estrutura de capital nem pela tributação de cada empresa, o que o torna melhor que o P/L para comparar empresas de países ou regimes diferentes.'],
    regua: { min: 0, max: 16, zonas: [{ ate: 4, tom: 'neutro', rotulo: 'descontado' }, { ate: 8, tom: 'neutro', rotulo: 'comum' }, { ate: 12, tom: 'neutro', rotulo: 'embute crescimento' }, { ate: 16, tom: 'atencao', rotulo: 'muito exigente' }] },
    armadilhas: ['Herda os problemas do EBITDA: ignora o capex. Para negócios de capital intensivo, prefira EV/EBIT.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['ev', 'ebitda', 'evEbit', 'pl'],
  },
  {
    id: 'evEbit', modulo: 'valuation', chave: 'evEbit', formato: 'x', nome: 'EV/EBIT, P/EBITDA e P/EBIT',
    resumo: 'Variações do mesmo princípio.',
    oQueE: ['EV/EBIT usa o EBIT no lugar do EBITDA e por isso desconta a depreciação: é mais rigoroso. É a base do earnings yield da Fórmula Mágica (EBIT ÷ EV).', 'P/EBITDA e P/EBIT usam o valor de mercado sem a dívida. São menos corretos conceitualmente (misturam o preço só das ações com um resultado que pertence também aos credores) e servem mais para comparação rápida.'],
    formula: { titulo: 'EV/EBIT', termos: ['EV', '÷', 'EBIT de 12 meses'], resultado: 'EV/EBIT' },
    exemplo: (d) => {
      const ev = fin(d.vm) && fin(d.dividaBruta) && fin(d.caixaTotal) ? d.vm + d.dividaBruta - d.caixaTotal : null;
      return [
        { rot: 'EV', val: F.rs(ev) },
        { rot: `EBIT ${d.ano}`, val: F.rs(d.a.ebit) },
        { rot: 'EV/EBIT', val: F.x(pos(d.a.ebit) ? ev / d.a.ebit : null, 1), destaque: true },
        { rot: 'P/EBITDA (valor de mercado ÷ EBITDA)', val: F.x(pos(d.ebitda) ? d.vm / d.ebitda : null, 1) },
        hoje(d, `${F.x(d.ind.evEbit, 1)} de EV/EBIT · ${F.x(d.ind.pEbitda, 1)} de P/EBITDA`),
      ];
    },
    comoLer: ['Quando P/EBITDA e EV/EBITDA são muito diferentes, a dívida (ou o caixa) pesa muito no valor da empresa.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['evEbitda', 'formulaMagica'],
  },
  {
    id: 'psr', modulo: 'valuation', chave: 'psr', formato: 'x', nome: 'PSR (preço sobre receita)',
    resumo: 'Quanto o mercado paga por real vendido.',
    oQueE: ['O PSR (Price to Sales Ratio) é o valor de mercado sobre a receita líquida de 12 meses. Serve para empresas sem lucro ou com lucro deprimido, onde o P/L não funciona, porque a receita quase nunca é negativa.'],
    formula: { titulo: 'PSR', termos: ['Valor de mercado', '÷', 'Receita líquida de 12 meses'], resultado: 'PSR' },
    exemplo: (d) => [
      { rot: 'Valor de mercado', val: F.rs(d.vm) },
      { rot: `Receita líquida ${d.ano}`, val: F.rs(d.a.receita) },
      { rot: 'PSR', val: F.x(div(d.vm, d.a.receita)), destaque: true },
      hoje(d, F.x(d.ind.psr)),
    ],
    comoLer: ['O PSR justo depende da margem: PSR de 2 numa empresa com margem líquida de 20% equivale a um P/L de 10; a mesma régua numa empresa com margem de 4% é um P/L de 50. Use sempre junto com a margem.'],
    regua: { min: 0, max: 5, zonas: [{ ate: 0.5, tom: 'neutro', rotulo: 'baixo' }, { ate: 1.5, tom: 'neutro', rotulo: 'comum' }, { ate: 3, tom: 'neutro', rotulo: 'exige margem alta' }, { ate: 5, tom: 'atencao', rotulo: 'muito alto' }] },
    financeira: 'Não se aplica a banco e seguradora: a receita deles é margem financeira ou prêmio, não venda.',
    relacionados: ['margemLiquida', 'pl'],
  },
  {
    id: 'pAtivo', modulo: 'valuation', chave: 'pAtivo', formato: 'x', nome: 'P/Ativo, P/Capital de giro e P/Ativo circulante líquido',
    resumo: 'O preço contra o que a empresa tem.',
    oQueE: ['P/ATIVO é o valor de mercado sobre o ativo total. P/CAPITAL DE GIRO é o valor de mercado sobre o capital de giro (ativo circulante menos passivo circulante). P/ATIVO CIRCULANTE LÍQUIDO é o valor de mercado sobre o ativo circulante menos TODO o passivo.', 'O último é o critério "net-net" de Benjamin Graham: uma ação que vale menos que o ativo circulante depois de pagar todas as dívidas (P/ACL abaixo de 1) seria comprada abaixo do valor de liquidação.'],
    formula: { titulo: 'P/Ativo circulante líquido', termos: ['Valor de mercado', '÷', '(Ativo circulante - passivo total)'], resultado: 'P/ACL' },
    exemplo: (d) => {
      const a = d.a;
      const giro = fin(a.ativoCirculante) && fin(a.passivoCirculante) ? a.ativoCirculante - a.passivoCirculante : null;
      const acl = fin(a.ativoCirculante) && fin(a.passivoCirculante) && fin(a.passivoNaoCirculante) ? a.ativoCirculante - a.passivoCirculante - a.passivoNaoCirculante : null;
      return [
        { rot: 'Valor de mercado', val: F.rs(d.vm) },
        { rot: 'Ativo total', val: F.rs(a.ativoTotal) },
        { rot: 'P/Ativo', val: F.x(div(d.vm, a.ativoTotal)), destaque: true },
        { rot: 'Capital de giro (AC - PC)', val: F.rs(giro) },
        { rot: 'P/Capital de giro', val: F.x(pos(giro) ? d.vm / giro : null), nota: fin(giro) && giro <= 0 ? 'sem múltiplo: o capital de giro é negativo' : '' },
        { rot: 'Ativo circulante líquido (AC - passivo total)', val: F.rs(acl) },
        { rot: 'P/Ativo circulante líquido', val: F.x(pos(acl) ? d.vm / acl : null), nota: fin(acl) && acl <= 0 ? 'negativo: o passivo total supera o ativo circulante, o mais comum' : '' },
        hoje(d, `${F.x(d.ind.pAtivo)} · ${F.x(d.ind.pCapGiro)} · ${F.x(d.ind.pAtivoCircLiq)}`),
      ];
    },
    comoLer: ['São múltiplos de "valor de liquidação", usados por investidores de valor profundo. Para a maioria das empresas saudáveis o ativo circulante líquido é negativo e o indicador fica sem sentido, o que é normal.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['pvp', 'balanco', 'precojusto'],
  },
  {
    id: 'peg', modulo: 'valuation', chave: 'peg', formato: 'x', nome: 'PEG (P/L sobre crescimento)',
    resumo: 'O P/L ajustado pelo crescimento do lucro.',
    oQueE: ['O PEG divide o P/L pelo crescimento anual do lucro (em pontos percentuais). Um P/L de 20 com lucro crescendo 20% ao ano dá PEG de 1. A ideia, popularizada por Peter Lynch, é que um P/L alto se justifica se o lucro cresce rápido.', 'O Prisma usa como crescimento o CAGR do lucro dos últimos 5 anos.'],
    formula: { titulo: 'PEG', termos: ['P/L', '÷', 'Crescimento anual do lucro (em %)'], resultado: 'PEG' },
    exemplo: (d) => [
      { rot: 'P/L (Prisma, 12 meses)', val: F.x(d.ind.pl, 1) },
      { rot: 'CAGR do lucro em 5 anos', val: F.pct(d.ind.cagrLucro5) },
      { rot: 'PEG = P/L ÷ (CAGR × 100)', val: F.x(pos(d.ind.cagrLucro5) && fin(d.ind.pl) ? d.ind.pl / (d.ind.cagrLucro5 * 100) : null), destaque: true, nota: !pos(d.ind.cagrLucro5) ? 'sem PEG: o lucro não cresceu no período (ou não há base de 5 anos)' : !fin(d.ind.pl) ? 'sem PEG: sem P/L (prejuízo)' : '' },
      hoje(d, F.x(d.ind.peg)),
    ],
    comoLer: ['Regra de bolso: PEG abaixo de 1 sugere crescimento barato; acima de 2, crescimento caro. Mas o crescimento passado não garante o futuro, e é o futuro que o preço paga.'],
    regua: { min: 0, max: 3, zonas: [{ ate: 1, tom: 'bom', rotulo: 'crescimento barato' }, { ate: 2, tom: 'neutro', rotulo: 'razoável' }, { ate: 3, tom: 'atencao', rotulo: 'crescimento caro' }] },
    armadilhas: ['Com lucro em queda o PEG não tem sentido. E um crescimento passado inflado por uma base muito baixa (saída de prejuízo) produz PEG artificialmente baixo.'],
    relacionados: ['pl', 'cagrLucro5'],
  },
  {
    id: 'precojusto', modulo: 'valuation', tipo: 'precojusto', nome: 'Preço justo: Graham, Bazin e Gordon',
    resumo: 'Três fórmulas clássicas e o que cada uma supõe.',
    oQueE: [
      'GRAHAM: Benjamin Graham propôs que uma ação defensiva não deveria custar mais que 15 vezes o lucro e 1,5 vez o patrimônio. Multiplicando os dois limites (15 × 1,5 = 22,5) chega-se ao preço máximo: raiz quadrada de 22,5 × LPA × VPA.',
      'BAZIN: Décio Bazin defendia comprar uma ação apenas se ela pagasse pelo menos 6% ao ano em dividendos. O preço teto é o dividendo médio por ação dividido por 6%. O Prisma usa a média dos últimos 3 anos.',
      'GORDON: o modelo de dividendos descontados com crescimento constante. O valor de uma ação é o próximo dividendo dividido pela diferença entre o retorno exigido (k) e o crescimento perpétuo dos dividendos (g). O Prisma usa k de 12% e g igual ao crescimento do lucro limitado a 5%.',
    ],
    formula: { titulo: 'Graham', termos: ['√ (22,5', '×', 'LPA', '×', 'VPA)'], resultado: 'Preço justo' },
    comoLer: ['Nenhuma fórmula dá "o" preço da ação: cada uma embute premissas fortes, e o resultado muda muito com elas. Use para ter uma ordem de grandeza e para entender o que o preço atual supõe.', 'Graham penaliza empresas com ROE alto e pouco patrimônio (tecnologia, serviços). Bazin só funciona para pagadoras regulares de dividendo. Gordon é muito sensível à diferença k - g: com k de 12% e g de 5%, mudar g para 6% aumenta o preço justo em quase 18%.'],
    armadilhas: ['Gordon explode quando o crescimento se aproxima do retorno exigido. Por isso o Prisma limita g a 5%.', 'Dividendo extraordinário num ano infla Bazin e Gordon. O Prisma avisa quando os proventos de 12 meses passam de 1,5 vez a média de 3 anos.'],
    relacionados: ['lpa', 'pvp', 'dy'],
  },

  // ------------------------------------------------------------ proventos
  {
    id: 'dy', modulo: 'proventos', chave: 'dy', formato: '%', nome: 'Dividend yield (DY)',
    resumo: 'Quanto a ação pagou em proventos sobre o preço.',
    oQueE: ['O dividend yield é a soma dos proventos por ação com data-com nos últimos 12 meses (dividendos, juros sobre capital próprio e rendimentos) dividida pelo preço atual. É o "aluguel" que a ação pagou no último ano, em porcentagem do preço de hoje.', 'A data-com é o último dia em que quem tem a ação garante o direito ao provento; no dia seguinte (data-ex) a ação passa a ser negociada sem ele.'],
    formula: { titulo: 'Dividend yield', termos: ['Proventos por ação de 12 meses', '÷', 'Preço da ação'], resultado: 'DY' },
    exemplo: (d) => [
      { rot: 'Proventos por ação nos últimos 12 meses', val: F.preco(div(d.ind.proventos12m, 1)) },
      { rot: 'Preço da ação', val: F.preco(d.preco) },
      { rot: 'Dividend yield', val: F.pct(div(d.ind.proventos12m, d.preco), 2), destaque: true },
      hoje(d, F.pct(d.ind.dy, 2)),
    ],
    comoLer: ['DY alto só é bom se for sustentável. A pergunta certa é: o lucro e o caixa dos próximos anos sustentam esse pagamento? Veja o payout e o fluxo de caixa livre.', 'Como o preço está no denominador, o DY sobe quando a ação cai. Um DY de 15% muitas vezes é o mercado prevendo um corte de dividendo.'],
    regua: { min: 0, max: 0.15, zonas: [{ ate: 0.02, tom: 'neutro', rotulo: 'baixo' }, { ate: 0.05, tom: 'neutro', rotulo: 'moderado' }, { ate: 0.09, tom: 'bom', rotulo: 'alto' }, { ate: 0.15, tom: 'atencao', rotulo: 'confira a sustentação' }] },
    armadilhas: [
      'Dividendo extraordinário (venda de ativo, reserva acumulada distribuída de uma vez) entra no DY de 12 meses e não se repete.',
      'Restituição de capital NÃO é dividendo: é a empresa devolvendo capital. O Prisma deixa fora do DY e mostra à parte ("DY com restituição").',
      'JCP tem imposto de renda retido na fonte (15%) e dividendo historicamente não tinha. As regras de tributação de proventos mudam, então compare o DY líquido do imposto vigente.',
    ],
    relacionados: ['payout', 'precojusto', 'fluxo'],
    perguntas: [
      { p: 'A ação caiu de R$ 20 para R$ 10 e os proventos dos últimos 12 meses foram R$ 1,50. Qual o DY antes e depois? Ficou mais atraente?', r: 'Passou de 7,5% para 15%. Só ficou mais atraente se o pagamento futuro se mantiver; a queda pode ser justamente o mercado esperando um corte.' },
    ],
  },
  {
    id: 'payout', modulo: 'proventos', chave: 'payout', formato: '%', nome: 'Payout',
    resumo: 'Que fatia do lucro vira provento.',
    oQueE: ['O payout é o total de proventos (dividendos e JCP) declarados sobre o lucro dos controladores. Mostra quanto do lucro a empresa distribui e quanto retém para reinvestir.', 'A Lei das S.A. exige distribuir um mínimo, o dividendo obrigatório, que o estatuto define e que, quando o estatuto é omisso, é de 50% do lucro ajustado; na prática a maioria das empresas tem estatuto com 25%.'],
    formula: { titulo: 'Payout', termos: ['Dividendos + JCP declarados', '÷', 'Lucro dos controladores'], resultado: 'Payout' },
    exemplo: (d) => {
      const prov = (d.a.dividendos || 0) + (d.a.jcp || 0);
      return [
        { rot: `Dividendos declarados ${d.ano}`, val: F.rs(d.a.dividendos) },
        { rot: 'JCP declarados', val: F.rs(d.a.jcp) },
        { rot: `Lucro dos controladores ${d.ano}`, val: F.rs(d.a.lucroControladores ?? d.a.lucroLiquido) },
        { rot: 'Payout', val: F.pct(div(prov, d.a.lucroControladores ?? d.a.lucroLiquido)), destaque: true },
        hoje(d, F.pct(d.ind.payout)),
      ];
    },
    comoLer: ['Payout alto com crescimento baixo é a empresa madura, que não tem onde investir com bom retorno e devolve ao sócio. Payout baixo com ROE alto é a empresa que cresce reinvestindo: o acionista ganha pela valorização.', 'Payout acima de 100% por mais de um ano significa pagar mais que o lucro: vem de reserva acumulada ou de dívida, e não se sustenta.'],
    regua: { min: 0, max: 1.2, zonas: [{ ate: 0.25, tom: 'neutro', rotulo: 'retém quase tudo' }, { ate: 0.5, tom: 'neutro', rotulo: 'equilibrado' }, { ate: 0.8, tom: 'bom', rotulo: 'boa distribuição' }, { ate: 1, tom: 'atencao', rotulo: 'distribui quase tudo' }, { ate: 1.2, tom: 'ruim', rotulo: 'paga mais que o lucro' }] },
    historico: 'payout',
    armadilhas: ['O payout é sobre o lucro contábil. Uma empresa com lucro alto e caixa baixo pode ter payout "baixo" e mesmo assim estar pagando além do que gera de caixa. Compare os proventos com o fluxo de caixa livre.'],
    relacionados: ['dy', 'fluxo', 'roe'],
  },

  // ------------------------------------------------------------ crescimento
  {
    id: 'cagrLucro5', modulo: 'crescimento', chave: 'cagrLucro5', formato: '%', nome: 'CAGR de receita e de lucro',
    resumo: 'O crescimento médio anual, composto.',
    oQueE: ['CAGR (Compound Annual Growth Rate) é a taxa de crescimento anual composta: a taxa constante que, aplicada todo ano, leva do valor inicial ao final. Não é a média simples dos crescimentos de cada ano.', 'O Prisma calcula o CAGR de 5 anos da receita e do lucro dos controladores.'],
    formula: { titulo: 'CAGR', termos: ['(Valor final ÷ valor inicial)', '^ (1 / anos)', '− 1'], resultado: 'CAGR' },
    exemplo: (d) => {
      const an = d.anual.filter((x) => fin(x.receita));
      const ini = an[0];
      const fim = an.at(-1);
      const anos = ini && fim ? Number(fim.fim.slice(0, 4)) - Number(ini.fim.slice(0, 4)) : null;
      const cagr = ini && fim && pos(ini.receita) && pos(fim.receita) && anos > 0 ? (fim.receita / ini.receita) ** (1 / anos) - 1 : null;
      return [
        { rot: `Receita ${ini?.fim?.slice(0, 4) || ''}`, val: F.rs(ini?.receita) },
        { rot: `Receita ${fim?.fim?.slice(0, 4) || ''}`, val: F.rs(fim?.receita) },
        { rot: 'Anos entre os dois', val: F.int(anos) },
        { rot: 'CAGR da receita', val: F.pct(cagr), destaque: true },
        hoje(d, `${F.pct(d.ind.cagrReceita5)} na receita · ${F.pct(d.ind.cagrLucro5)} no lucro`),
      ];
    },
    comoLer: ['Compare o crescimento da receita com a inflação do período: crescer 5% ao ano com inflação de 5% é ficar parado em termos reais.', 'Lucro crescendo mais que a receita indica ganho de margem; o contrário, perda. Nenhum dos dois dura para sempre.'],
    // O gráfico é da receita em reais; o formato do tópico (%) é o da taxa, não o da série.
    historico: 'receita', formatoHistorico: 'rs', rotuloHistorico: 'receita líquida por ano',
    armadilhas: ['O CAGR só olha as duas pontas. Um ano inicial muito ruim (pandemia, por exemplo) ou um final excepcional distorcem a taxa. Olhe o gráfico ano a ano.', 'Com prejuízo em uma das pontas, o CAGR do lucro não existe.'],
    relacionados: ['peg', 'dre'],
  },

  // ------------------------------------------------------------ scores
  {
    id: 'piotroski', modulo: 'scores', chave: 'piotroski', origem: 'scores', formato: 'int', nome: 'Piotroski F-Score',
    resumo: 'Nove testes simples de saúde financeira.',
    oQueE: ['Criado pelo professor Joseph Piotroski (2000) para separar, entre ações baratas, as empresas que estão melhorando das que estão piorando. São nove testes de sim ou não, cada um vale um ponto:', 'RENTABILIDADE: (1) ROA positivo; (2) caixa operacional positivo; (3) ROA maior que no ano anterior; (4) caixa operacional maior que o lucro. ESTRUTURA: (5) alavancagem de longo prazo menor; (6) liquidez corrente maior; (7) não emitiu ações. EFICIÊNCIA: (8) margem bruta maior; (9) giro do ativo maior.'],
    formula: 'F-Score = soma dos testes atendidos (0 a 9)',
    comoLer: ['De 7 a 9, empresa melhorando em várias frentes; de 0 a 3, piorando. É um termômetro de TENDÊNCIA de um ano para o outro, não de qualidade absoluta: uma empresa excelente que teve um ano um pouco pior pode tirar nota média.', 'No Prisma o teste 7 fica de fora, porque a base não tem a quantidade de ações por exercício, e o máximo mostrado é o de testes avaliáveis.'],
    armadilhas: ['Foi desenhado para empresas não financeiras e baratas (P/VP baixo). Em banco não se aplica.'],
    financeira: 'Não se aplica a banco e seguradora: o score foi desenhado para empresa não financeira.',
    relacionados: ['altman', 'roa', 'liquidezCorrente'],
  },
  {
    id: 'altman', modulo: 'scores', chave: 'altman', origem: 'scores', formato: 'n', nome: "Altman Z'' (risco de insolvência)",
    resumo: 'Uma fórmula que estima o risco de quebra.',
    oQueE: ["Edward Altman criou o Z-Score em 1968 para prever falências combinando indicadores de balanço. O Prisma usa a versão Z'' (1995), adaptada para empresas de mercados emergentes e não industriais:", "Z'' = 6,56 × X1 + 3,26 × X2 + 6,72 × X3 + 1,05 × X4, em que X1 = capital de giro ÷ ativo; X2 = lucros retidos ÷ ativo; X3 = EBIT ÷ ativo; X4 = patrimônio ÷ passivo total."],
    formula: { titulo: "Altman Z''", termos: ['6,56·X1', '+', '3,26·X2', '+', '6,72·X3', '+', '1,05·X4'], resultado: "Z''" },
    exemplo: (d) => {
      const c = d.ficha.altman?.componentes || {};
      return [
        { rot: 'X1 capital de giro ÷ ativo', val: F.n(c.x1, 3) },
        { rot: `X2 ${c.baseX2 || 'lucros retidos'} ÷ ativo`, val: F.n(c.x2, 3) },
        { rot: 'X3 EBIT ÷ ativo', val: F.n(c.x3, 3) },
        { rot: 'X4 patrimônio ÷ passivo', val: F.n(c.x4, 3) },
        { rot: "Z''", val: F.n(d.ficha.altman?.z, 2), destaque: true, nota: d.ficha.altman?.zona ? `zona ${d.ficha.altman.zona}` : '' },
      ];
    },
    comoLer: ['Acima de 2,60: zona segura. Entre 1,10 e 2,60: zona cinzenta. Abaixo de 1,10: zona de risco. Serve como triagem, não como previsão individual.'],
    regua: { min: 0, max: 5, zonas: [{ ate: 1.1, tom: 'ruim', rotulo: 'risco' }, { ate: 2.6, tom: 'atencao', rotulo: 'cinzenta' }, { ate: 5, tom: 'bom', rotulo: 'segura' }] },
    armadilhas: ['Empresas com patrimônio pequeno por recompras agressivas ou prejuízos antigos podem cair na zona de risco sem estarem perto de quebrar.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['piotroski', 'liquidezCorrente', 'passivosAtivos'],
  },
  {
    id: 'formulaMagica', modulo: 'scores', chave: 'magicRank', origem: 'scores', formato: 'int', nome: 'Fórmula Mágica de Greenblatt',
    resumo: 'Boas empresas a preços baixos, num ranking.',
    oQueE: ['Joel Greenblatt propôs no livro "The Little Book That Beats the Market" (2005) ordenar as empresas por dois critérios e somar as posições: EARNINGS YIELD (EBIT ÷ EV, quanto mais alto, mais barato) e RETORNO SOBRE O CAPITAL (EBIT ÷ capital investido, quanto mais alto, melhor o negócio).', 'A empresa com a menor soma das duas posições é a primeira do ranking: a que combina melhor qualidade e preço.'],
    formula: { titulo: 'Ranking', termos: ['Posição no earnings yield', '+', 'Posição no ROIC'], resultado: 'Fórmula Mágica' },
    exemplo: (d) => [
      { rot: 'Earnings yield (EBIT ÷ EV)', val: F.pct(d.linha.scores?.ey) },
      { rot: 'ROIC de Greenblatt (EBIT ÷ capital)', val: F.pct(d.linha.scores?.roicG) },
      { rot: 'Posição no ranking do Prisma', val: fin(d.linha.scores?.magicRank) ? `${d.linha.scores.magicRank}º` : '–', destaque: true },
    ],
    comoLer: ['O método foi pensado para uma carteira de 20 a 30 ações compradas do topo do ranking e trocadas uma vez por ano, não para escolher uma ação isolada.', 'O Prisma exclui bancos, seguradoras e concessionárias, e só ranqueia empresas com liquidez média acima de R$ 1 milhão por dia.'],
    armadilhas: ['EBIT de um ano excepcional coloca a empresa no topo por engano. Confira se o EBIT é recorrente.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['roic', 'evEbit'],
  },
  {
    id: 'ey', modulo: 'scores', chave: 'ey', origem: 'scores', formato: '%', nome: 'Earnings yield',
    resumo: 'O "rendimento" do lucro sobre o preço.',
    oQueE: ['É o inverso de um múltiplo de preço. Na versão de Greenblatt, usada no Prisma, é o EBIT dividido pelo EV. Na versão simples, é o lucro dividido pelo valor de mercado (o inverso do P/L).', 'A vantagem é poder comparar diretamente com a taxa de juro: um earnings yield de 12% contra uma Selic de 15% diz que a bolsa precisa crescer o lucro para compensar.'],
    formula: { titulo: 'Earnings yield', termos: ['EBIT de 12 meses', '÷', 'EV'], resultado: 'Earnings yield' },
    exemplo: (d) => [
      { rot: 'Earnings yield (Prisma)', val: F.pct(d.linha.scores?.ey), destaque: true },
      { rot: 'Inverso do P/L', val: F.pct(pos(d.ind.pl) ? 1 / d.ind.pl : null) },
    ],
    comoLer: ['Quanto maior, mais barato. Compare com o juro real e com os pares.'],
    financeira: 'Não se aplica a banco e seguradora.',
    relacionados: ['pl', 'formulaMagica', 'evEbit'],
  },

  // ------------------------------------------------------------ mercado
  {
    id: 'beta', modulo: 'mercado', chave: 'beta1a', origem: 'risco', formato: 'n', nome: 'Beta',
    resumo: 'Quanto a ação se move quando o mercado se move.',
    oQueE: ['O beta mede a sensibilidade da ação ao índice de referência (Ibovespa). Beta de 1 acompanha o mercado; 1,5 tende a subir 15% quando o índice sobe 10% (e cair 15% quando ele cai 10%); 0,5 se move a metade.', 'O Prisma calcula com os retornos diários dos últimos 12 meses.'],
    formula: { titulo: 'Beta', termos: ['Covariância(ação, índice)', '÷', 'Variância(índice)'], resultado: 'Beta' },
    exemplo: (d) => [{ rot: 'Beta de 12 meses', val: F.n(d.linha.risco?.beta1a), destaque: true }],
    comoLer: ['Beta baixo: setores defensivos (energia elétrica, saneamento, consumo básico). Beta alto: construção, varejo, small caps. Beta não é risco total: uma ação pode ter beta baixo e ser muito volátil por motivos próprios.'],
    regua: { min: 0, max: 2, zonas: [{ ate: 0.7, tom: 'neutro', rotulo: 'defensiva' }, { ate: 1.2, tom: 'neutro', rotulo: 'acompanha o mercado' }, { ate: 2, tom: 'atencao', rotulo: 'amplifica o mercado' }] },
    relacionados: ['volatilidade'],
  },
  {
    id: 'volatilidade', modulo: 'mercado', chave: 'vol1a', origem: 'risco', formato: '%', nome: 'Volatilidade e queda máxima',
    resumo: 'Quanto o preço oscila e o pior tombo.',
    oQueE: ['VOLATILIDADE é o desvio-padrão dos retornos diários, anualizado (multiplicado pela raiz de 252 pregões). Diz quanto o preço costuma oscilar em um ano: 30% de volatilidade quer dizer que variações de 30% para cima ou para baixo num ano são normais.', 'QUEDA MÁXIMA (drawdown) é a maior queda de um topo até o fundo seguinte no período. É a dor real que quem comprou no pior momento sentiu.'],
    formula: { titulo: 'Volatilidade anual', termos: ['Desvio-padrão dos retornos diários', '×', '√252'], resultado: 'Volatilidade' },
    exemplo: (d) => [
      { rot: 'Volatilidade de 12 meses', val: F.pct(d.linha.risco?.vol1a), destaque: true },
      { rot: 'Queda máxima em 5 anos', val: F.pct(d.linha.risco?.drawdownMax5a) },
      { rot: 'Distância do pico atual', val: F.pct(d.linha.risco?.drawdownAtual) },
    ],
    comoLer: ['O Ibovespa costuma ter volatilidade entre 18% e 25% ao ano. Ações individuais, de 25% a 50%. A queda máxima mostra se você aguentaria segurar o papel no pior momento.'],
    relacionados: ['beta'],
  },

  // ------------------------------------------------------------ casos
  {
    id: 'bancos', modulo: 'casos', tipo: 'bancos', nome: 'Bancos e seguradoras',
    resumo: 'Por que metade dos indicadores não se aplica.',
    oQueE: [
      'Num banco, o dinheiro É a matéria-prima. Ele capta (depósitos, CDBs, letras) e empresta mais caro; a diferença é a margem financeira. Por isso a "dívida" do banco não é dívida no sentido de uma indústria, o caixa e as aplicações são a própria carteira, e não existe EBIT: o resultado financeiro é a operação.',
      'Consequência: EBITDA, EV, dívida líquida/EBITDA, margem bruta, liquidez corrente, ROIC e Fórmula Mágica não se aplicam. O Prisma mostra traço nesses casos, com o motivo.',
      'O que se usa: P/L, P/VP, ROE (o indicador central), dividend yield, payout e, nos relatórios dos bancos, eficiência (despesas ÷ receitas), inadimplência, custo do crédito e índice de Basileia (capital ÷ ativos ponderados pelo risco).',
    ],
    comoLer: ['A régua clássica para banco é P/VP contra ROE: um banco com ROE sustentável de 20% merece P/VP bem acima de 1; um com ROE de 10%, perto ou abaixo de 1.', 'Seguradoras têm lógica parecida: o lucro vem do resultado das apólices (prêmios menos sinistros e despesas) e do rendimento das reservas aplicadas. Holdings como BB Seguridade e Caixa Seguridade recebem dividendos das operadoras e quase não têm ativo fixo.'],
    relacionados: ['roe', 'pvp', 'pl', 'dy'],
  },
];

export const TOPICO = Object.fromEntries(TOPICOS.map((t) => [t.id, t]));
export const TOPICOS_DO_MODULO = (modulo) => TOPICOS.filter((t) => t.modulo === modulo);

/** Exemplos sugeridos: um de cada tipo de negócio. */
export const EXEMPLOS = [
  { ticker: 'WEGE3', nome: 'WEG', porque: 'indústria sem dívida' },
  { ticker: 'PETR4', nome: 'Petrobras', porque: 'commodity e muito caixa' },
  { ticker: 'TAEE11', nome: 'Taesa', porque: 'receita regulada e alavancada' },
  { ticker: 'MGLU3', nome: 'Magazine Luiza', porque: 'varejo de margem apertada' },
  { ticker: 'ITUB4', nome: 'Itaú', porque: 'banco: outra contabilidade' },
];
