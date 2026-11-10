// Catálogo de indicadores: o único lugar onde um indicador ganha nome.
//
// Página da empresa, busca avançada, setores e comparador mostram os mesmos
// números, e rótulo escrito à mão em cada tela é como "Dív. líq./EBITDA" vira
// "Dívida/EBITDA" numa e "Alavancagem" na outra, e o usuário passa a achar que
// são três contas. Aqui está o rótulo, o formato, a direção (menor é melhor) e
// a fórmula em uma linha de cada chave que o servidor devolve; nenhuma tela
// escreve rótulo de indicador fora daqui.
//
// A interface NÃO recalcula indicador: os números chegam prontos de
// /api/ativo (`api/_indicadores.js`). Este módulo só lê, formata e compara.
//
// Cada entrada:
//   chave                  identificador único (= chave de linha.indicadores quando é indicador)
//   rotulo                 curto, para cabeçalho de tabela e cartão
//   grupo                  um dos GRUPOS
//   origem, campo          onde mora na linha do universo: linha[origem][campo]
//                          ('linha' = no próprio objeto: preco, liquidez, valorDeMercado)
//   universo               coluna em /api/ativo?universo=1 (`campos`), ou null
//   formato                'x' múltiplo, '%' fração, 'R$', 'R$ curto', 'n' número,
//                          'int' inteiro, 'nota' 0 a 100, 'pontos' (6/8), 'bool', 'texto'
//   casas, sinal           casas decimais; sinal = '+' no positivo (retornos)
//   menorEhMelhor          true, false, ou null quando comparar não faz sentido
//                          (tamanho, valor por ação): aí nenhuma tela elege "o melhor"
//   explicacao             fórmula em uma linha, para o hover
//   naoSeAplicaAFinanceira banco, seguradora e intermediário financeiro não têm
//   percentil              chave em percentisSetor/percentisMercado (100 = melhor), ou null
//   mediana                chave em setor.medianas, ou null
//   historico              campo em ficha.historico.anual/trimestral, ou null
//   noTempo                série mensal em ficha.multiplosNoTempo, ou null
//   auxiliar               base de cálculo que não vai para a grade principal

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { traco, rotuloPeriodo } from './comum.js';

const fin = Number.isFinite;

// ===========================================================================
// Grupos
// ===========================================================================

/*
 * Os seis primeiros são a grade da aba Indicadores, na ordem em que a mesa lê
 * uma empresa: quanto custa, quanto deve, quanto sobra da receita, quanto
 * rende o capital, se cresce e quanto distribui. Os outros são de mercado e
 * de score, e servem à busca avançada e ao comparador.
 */
export const GRUPOS = [
  { id: 'valuation', rotulo: 'Valuation', fundamentos: true },
  { id: 'endividamento', rotulo: 'Endividamento', fundamentos: true },
  { id: 'eficiencia', rotulo: 'Eficiência', fundamentos: true },
  { id: 'rentabilidade', rotulo: 'Rentabilidade', fundamentos: true },
  { id: 'crescimento', rotulo: 'Crescimento', fundamentos: true },
  { id: 'proventos', rotulo: 'Proventos', fundamentos: true },
  { id: 'bases', rotulo: 'Bases do cálculo' },
  { id: 'mercado', rotulo: 'Mercado' },
  { id: 'retornos', rotulo: 'Retorno' },
  { id: 'risco', rotulo: 'Risco' },
  { id: 'scores', rotulo: 'Scores' },
  { id: 'fatores', rotulo: 'Fatores' },
  { id: 'research', rotulo: 'Research' },
];

// ===========================================================================
// Motivos padrão
// ===========================================================================

const FINANCEIRA_SEM_EV = 'não se aplica a financeira: o plano de contas não tem dívida, circulante nem custo de produção, e as aplicações são a carteira, não caixa sobrando';
const FINANCEIRA_SEM_EBIT = 'não se aplica a financeira: o resultado financeiro é a operação, e não existe EBIT';
const FINANCEIRA_RECEITA = 'não se aplica a financeira: a receita é margem financeira ou prêmio, não venda';
const FINANCEIRA_ATIVO = 'não se aplica a financeira: o ativo é a carteira, e receita sobre ativo não mede giro';
const FINANCEIRA_SCORE = 'não se aplica a financeira: o score foi desenhado para empresa não financeira';
const FINANCEIRA_MAGICA = 'não se aplica a financeira: a Fórmula Mágica exclui bancos e seguradoras';

// ===========================================================================
// Catálogo
// ===========================================================================

function def(chave, rotulo, grupo, formato, extra = {}) {
  const origem = extra.origem || 'indicadores';
  return {
    chave,
    rotulo,
    grupo,
    origem,
    campo: extra.campo || chave,
    universo: extra.universo === undefined ? (origem === 'indicadores' ? chave : null) : extra.universo,
    formato,
    casas: extra.casas ?? (formato === 'x' ? 1 : formato === '%' ? 1 : 2),
    sinal: extra.sinal || false,
    menorEhMelhor: extra.menorEhMelhor === undefined ? null : extra.menorEhMelhor,
    explicacao: extra.explicacao || '',
    explicacaoFinanceira: extra.explicacaoFinanceira || null,
    naoSeAplicaAFinanceira: !!extra.financeira,
    motivoFinanceira: extra.financeira || null,
    percentil: extra.percentil || null,
    mediana: extra.mediana || null,
    historico: extra.historico || null,
    noTempo: extra.noTempo || null,
    depende: extra.depende || null,
    // Chave em ficha.motivos quando difere da chave do catálogo.
    chaveMotivo: extra.chaveMotivo || extra.campo || chave,
    precisaCvm: extra.precisaCvm ?? (origem === 'indicadores' || origem === 'scores'),
    auxiliar: !!extra.auxiliar,
  };
}

export const CATALOGO = [
  // ---- Valuation
  def('dy', 'DY', 'valuation', '%', {
    casas: 2, menorEhMelhor: false, percentil: 'dy', mediana: 'dy', noTempo: 'dy', precisaCvm: false,
    explicacao: 'Dividend yield: dividendos, JCP e rendimentos com data-com nos últimos 12 meses sobre o preço. Restituição de capital fica fora.',
  }),
  def('pl', 'P/L', 'valuation', 'x', {
    menorEhMelhor: true, percentil: 'pl', mediana: 'pl', noTempo: 'pl', depende: 'lucro12m',
    explicacao: 'Valor de mercado sobre o lucro dos controladores dos últimos 12 meses (= preço sobre o LPA do papel cotado, que pode diferir do LPA por ação em circulação). Só com lucro positivo.',
  }),
  def('pvp', 'P/VP', 'valuation', 'x', {
    casas: 2, menorEhMelhor: true, percentil: 'pvp', mediana: 'pvp', noTempo: 'pvp', depende: 'patrimonio',
    explicacao: 'Preço sobre o valor patrimonial por ação (patrimônio dos controladores). Só com patrimônio positivo.',
  }),
  def('evEbitda', 'EV/EBITDA', 'valuation', 'x', {
    menorEhMelhor: true, percentil: 'evEbitda', mediana: 'evEbitda', noTempo: 'evEbitda', depende: 'ebitda12m', financeira: FINANCEIRA_SEM_EV,
    explicacao: 'Valor da firma (valor de mercado + dívida bruta - caixa e aplicações) sobre o EBITDA de 12 meses.',
  }),
  def('evEbit', 'EV/EBIT', 'valuation', 'x', {
    menorEhMelhor: true, depende: 'ebit12m', financeira: FINANCEIRA_SEM_EBIT,
    explicacao: 'Valor da firma sobre o EBIT de 12 meses (conta 3.05 da CVM, com outras receitas e despesas operacionais).',
  }),
  def('pEbitda', 'P/EBITDA', 'valuation', 'x', {
    menorEhMelhor: true, depende: 'ebitda12m', financeira: FINANCEIRA_SEM_EV,
    explicacao: 'Valor de mercado sobre o EBITDA de 12 meses.',
  }),
  def('pEbit', 'P/EBIT', 'valuation', 'x', {
    menorEhMelhor: true, depende: 'ebit12m', financeira: FINANCEIRA_SEM_EBIT,
    explicacao: 'Valor de mercado sobre o EBIT de 12 meses.',
  }),
  def('psr', 'PSR', 'valuation', 'x', {
    casas: 2, menorEhMelhor: true, percentil: 'psr', depende: 'receita12m', financeira: FINANCEIRA_RECEITA,
    explicacao: 'Price to sales: valor de mercado sobre a receita líquida de 12 meses.',
  }),
  def('pAtivo', 'P/Ativo', 'valuation', 'x', {
    casas: 2, menorEhMelhor: true, depende: 'ativoTotal',
    explicacao: 'Valor de mercado sobre o ativo total do balanço mais recente.',
  }),
  def('pCapGiro', 'P/Cap. giro', 'valuation', 'x', {
    menorEhMelhor: true, financeira: FINANCEIRA_SEM_EV,
    explicacao: 'Valor de mercado sobre o capital de giro (ativo circulante - passivo circulante). Só com capital de giro positivo.',
  }),
  def('pAtivoCircLiq', 'P/Ativo circ. líq.', 'valuation', 'x', {
    menorEhMelhor: true, financeira: FINANCEIRA_SEM_EV,
    explicacao: 'Valor de mercado sobre ativo circulante menos passivo circulante e não circulante. Só com o denominador positivo.',
  }),
  def('peg', 'PEG', 'valuation', 'n', {
    casas: 2, menorEhMelhor: true, depende: 'lucro12m',
    explicacao: 'P/L dividido pelo crescimento anual do lucro em 5 anos, em pontos percentuais. Só com os dois positivos.',
  }),
  def('lpa', 'LPA', 'valuation', 'R$', {
    explicacao: 'Lucro dos controladores de 12 meses por ação em circulação.',
  }),
  def('vpa', 'VPA', 'valuation', 'R$', {
    explicacao: 'Patrimônio dos controladores por ação em circulação.',
  }),
  def('lpaPapel', 'LPA do papel', 'valuation', 'R$', {
    universo: null, auxiliar: true,
    explicacao: 'Lucro por papel cotado (ações equivalentes = valor de mercado / preço): a base do preço justo. Difere do LPA em unit e em empresa com duas classes.',
  }),
  def('vpaPapel', 'VPA do papel', 'valuation', 'R$', {
    universo: null, auxiliar: true,
    explicacao: 'Patrimônio por papel cotado: a base do preço justo. Difere do VPA em unit e em empresa com duas classes.',
  }),
  def('ev', 'Valor da firma', 'valuation', 'R$ curto', {
    financeira: FINANCEIRA_SEM_EV,
    explicacao: 'EV: valor de mercado + dívida bruta (curto e longo prazo) - caixa - aplicações de curto prazo.',
  }),

  // ---- Endividamento
  def('dividaLiquida', 'Dívida líquida', 'endividamento', 'R$ curto', {
    financeira: FINANCEIRA_SEM_EV, historico: 'dividaLiquida',
    explicacao: 'Dívida bruta (curto e longo prazo) menos caixa e aplicações de curto prazo. Negativa é caixa líquido.',
  }),
  def('divLiqPl', 'Dív. líq./PL', 'endividamento', 'x', {
    casas: 2, menorEhMelhor: true, depende: 'patrimonio', financeira: FINANCEIRA_SEM_EV, historico: 'divLiqPl',
    explicacao: 'Dívida líquida sobre o patrimônio líquido.',
  }),
  def('divLiqEbitda', 'Dív. líq./EBITDA', 'endividamento', 'x', {
    casas: 2, menorEhMelhor: true, depende: 'ebitda12m', financeira: FINANCEIRA_SEM_EV,
    percentil: 'divLiqEbitda', mediana: 'divLiqEbitda', historico: 'divLiqEbitda',
    explicacao: 'Dívida líquida sobre o EBITDA de 12 meses: quantos anos de geração operacional pagam a dívida.',
  }),
  def('divLiqEbit', 'Dív. líq./EBIT', 'endividamento', 'x', {
    casas: 2, menorEhMelhor: true, depende: 'ebit12m', financeira: FINANCEIRA_SEM_EBIT,
    explicacao: 'Dívida líquida sobre o EBIT de 12 meses.',
  }),
  def('plAtivos', 'PL/Ativos', 'endividamento', 'n', {
    casas: 2, menorEhMelhor: false,
    explicacao: 'Patrimônio líquido sobre o ativo total: a fatia do ativo financiada pelo acionista.',
  }),
  def('passivosAtivos', 'Passivos/Ativos', 'endividamento', 'n', {
    casas: 2, menorEhMelhor: true,
    explicacao: 'Passivo total (circulante e não circulante) sobre o ativo total.',
  }),
  def('liquidezCorrente', 'Liquidez corrente', 'endividamento', 'n', {
    casas: 2, menorEhMelhor: false, financeira: FINANCEIRA_SEM_EV, historico: 'liquidezCorrente',
    explicacao: 'Ativo circulante sobre passivo circulante.',
  }),

  // ---- Eficiência
  def('margemBruta', 'Margem bruta', 'eficiencia', '%', {
    menorEhMelhor: false, depende: 'receita12m', financeira: FINANCEIRA_SEM_EV, historico: 'margemBruta',
    explicacao: 'Lucro bruto sobre a receita líquida de 12 meses.',
  }),
  def('margemEbitda', 'Margem EBITDA', 'eficiencia', '%', {
    menorEhMelhor: false, depende: 'receita12m', financeira: FINANCEIRA_SEM_EV, historico: 'margemEbitda',
    explicacao: 'EBITDA sobre a receita líquida de 12 meses.',
  }),
  def('margemEbit', 'Margem EBIT', 'eficiencia', '%', {
    menorEhMelhor: false, depende: 'receita12m', financeira: FINANCEIRA_SEM_EBIT, historico: 'margemEbit',
    explicacao: 'EBIT (conta 3.05 da CVM) sobre a receita líquida de 12 meses.',
  }),
  def('margemLiquida', 'Margem líquida', 'eficiencia', '%', {
    menorEhMelhor: false, depende: 'receita12m', percentil: 'margemLiquida', mediana: 'margemLiquida', historico: 'margemLiquida',
    explicacao: 'Lucro líquido sobre a receita de 12 meses. Em banco, a base é a margem financeira e só se compara com outra financeira.',
  }),

  // ---- Rentabilidade
  def('roe', 'ROE', 'rentabilidade', '%', {
    menorEhMelhor: false, depende: 'patrimonio', percentil: 'roe', mediana: 'roe', historico: 'roe',
    explicacao: 'Lucro dos controladores de 12 meses sobre o patrimônio dos controladores.',
  }),
  def('roa', 'ROA', 'rentabilidade', '%', {
    menorEhMelhor: false, depende: 'ativoTotal', historico: 'roa',
    explicacao: 'Lucro de 12 meses sobre o ativo total.',
  }),
  def('roic', 'ROIC', 'rentabilidade', '%', {
    menorEhMelhor: false, financeira: FINANCEIRA_SEM_EV, percentil: 'roic', historico: 'roic',
    explicacao: 'EBIT de 12 meses × (1 - 34%) sobre patrimônio líquido mais dívida líquida. Alíquota nominal.',
  }),
  def('giroAtivos', 'Giro do ativo', 'rentabilidade', 'n', {
    casas: 2, menorEhMelhor: false, depende: 'ativoTotal', financeira: FINANCEIRA_ATIVO,
    explicacao: 'Receita líquida de 12 meses sobre o ativo total.',
  }),

  // ---- Crescimento
  def('cagrReceita5', 'CAGR receita 5a', 'crescimento', '%', {
    sinal: true, menorEhMelhor: false, percentil: 'cagrReceita5',
    explicacao: 'Crescimento anual composto da receita entre o primeiro e o último exercício, em até 5 anos (mínimo 3). Só com os dois positivos.',
  }),
  def('cagrLucro5', 'CAGR lucro 5a', 'crescimento', '%', {
    sinal: true, menorEhMelhor: false, percentil: 'cagrLucro5',
    explicacao: 'Crescimento anual composto do lucro entre o primeiro e o último exercício, em até 5 anos (mínimo 3). Só com os dois positivos.',
  }),

  // ---- Proventos
  def('payout', 'Payout', 'proventos', '%', {
    casas: 0, historico: 'payout',
    explicacao: 'Dividendos e JCP distribuídos (DVA) do último exercício sobre o lucro do exercício.',
  }),
  def('proventos12m', 'Proventos 12m', 'proventos', 'R$', {
    precisaCvm: false,
    explicacao: 'Soma dos proventos por ação com data-com nos últimos 12 meses.',
  }),
  def('dyComRestituicao', 'DY com restituição', 'proventos', '%', {
    casas: 2, menorEhMelhor: false, universo: null, precisaCvm: false,
    explicacao: 'Dividend yield de 12 meses somando a restituição de capital, que o DY principal deixa fora.',
  }),

  // ---- Bases do cálculo (números absolutos, sem direção)
  def('receita12m', 'Receita 12m', 'bases', 'R$ curto', {
    historico: 'receita',
    explicacao: 'Receita líquida dos últimos 12 meses publicados. Em banco, a margem financeira; em seguradora, os prêmios.',
  }),
  def('ebitda12m', 'EBITDA 12m', 'bases', 'R$ curto', {
    financeira: FINANCEIRA_SEM_EV, historico: 'ebitda',
    explicacao: 'EBIT (conta 3.05) mais depreciação, amortização e exaustão da DVA, nos últimos 12 meses.',
  }),
  def('ebit12m', 'EBIT 12m', 'bases', 'R$ curto', {
    financeira: FINANCEIRA_SEM_EBIT, historico: 'ebit',
    explicacao: 'Resultado antes do resultado financeiro e dos tributos (conta 3.05 da CVM), nos últimos 12 meses.',
  }),
  def('ebitOperacional12m', 'EBIT operacional 12m', 'bases', 'R$ curto', {
    universo: null, financeira: FINANCEIRA_SEM_EV, historico: 'ebitOperacional',
    explicacao: 'Lucro bruto menos despesas com vendas e gerais e administrativas: a definição de EBIT do Fundamentus e do Status Invest.',
  }),
  def('lucro12m', 'Lucro 12m', 'bases', 'R$ curto', {
    explicacao: 'Lucro líquido dos controladores nos últimos 12 meses (o consolidado quando a DRE não separa).',
  }),
  def('patrimonio', 'Patrimônio', 'bases', 'R$ curto', {
    explicacao: 'Patrimônio líquido dos controladores no balanço mais recente.',
  }),
  def('ativoTotal', 'Ativo total', 'bases', 'R$ curto', {
    historico: 'ativoTotal',
    explicacao: 'Ativo total no balanço mais recente.',
  }),

  // ---- Mercado
  def('preco', 'Preço', 'mercado', 'R$', {
    origem: 'linha', universo: 'preco', precisaCvm: false,
    explicacao: 'Último fechamento do papel principal na B3.',
  }),
  def('valorDeMercado', 'Valor de mercado', 'mercado', 'R$ curto', {
    origem: 'linha', universo: 'vm', precisaCvm: false,
    explicacao: 'Preço de cada classe vezes a quantidade de ações da B3; aproximado quando uma classe não tem cotação.',
  }),
  def('liquidez', 'Liquidez média', 'mercado', 'R$ curto', {
    origem: 'linha', universo: 'liquidez', menorEhMelhor: false, precisaCvm: false,
    explicacao: 'Volume financeiro médio por dia do papel principal nos últimos 42 pregões; dia sem negócio conta zero.',
  }),

  // ---- Retorno (preço ajustado por evento, sem proventos)
  ...[
    ['d1', 'Dia', 2, 'Variação no último pregão.'],
    ['m1', '1 mês', 1, 'Retorno do preço em 1 mês.'],
    ['m3', '3 meses', 1, 'Retorno do preço em 3 meses.'],
    ['m6', '6 meses', 1, 'Retorno do preço em 6 meses.'],
    ['ytd', 'No ano', 1, 'Retorno do preço desde o último fechamento do ano anterior.'],
    ['a1', '12 meses', 1, 'Retorno do preço em 12 meses.'],
    ['a2', '2 anos', 1, 'Retorno do preço em 2 anos.'],
    ['a5', '5 anos', 1, 'Retorno do preço em 5 anos.'],
  ].map(([chave, rotulo, casas, texto]) => def(chave, rotulo, 'retornos', '%', {
    origem: 'retornos', universo: chave, casas, sinal: true, menorEhMelhor: false, precisaCvm: false,
    percentil: ['m6', 'a1'].includes(chave) ? chave : null,
    explicacao: `${texto} Preço ajustado por desdobramento e grupamento, sem proventos.`,
  })),
  // Retorno total: mesma janela com os proventos reinvestidos na data-com.
  ...[
    ['m1', '1 mês'], ['m3', '3 meses'], ['m6', '6 meses'], ['ytd', 'No ano'],
    ['a1', '12 meses'], ['a2', '2 anos'], ['a5', '5 anos'],
  ].map(([campo, rotulo]) => def(`${campo}Total`, `Total ${rotulo.toLowerCase()}`, 'retornos', '%', {
    origem: 'retornosTotais', campo, universo: campo === 'a1' ? 'a1Total' : null, casas: 1, sinal: true, menorEhMelhor: false, precisaCvm: false,
    explicacao: `Retorno total ${campo === 'ytd' ? 'no ano' : `em ${rotulo}`}: preço ajustado com os proventos reinvestidos na data-com.`,
  })),

  // ---- Risco
  def('vol1a', 'Volatilidade 12m', 'risco', '%', {
    origem: 'risco', universo: 'vol1a', menorEhMelhor: true, percentil: 'vol1a', precisaCvm: false,
    explicacao: 'Desvio padrão dos retornos diários de 12 meses, anualizado.',
  }),
  def('beta1a', 'Beta 12m', 'risco', 'n', {
    origem: 'risco', universo: 'beta1a', casas: 2, menorEhMelhor: true, percentil: 'beta1a', precisaCvm: false,
    explicacao: 'Sensibilidade do papel ao Ibovespa em 12 meses: 1,2 anda 1,2% para cada 1% do índice.',
  }),
  def('drawdownMax5a', 'Queda máxima 5a', 'risco', '%', {
    origem: 'risco', universo: 'drawdownMax5a', menorEhMelhor: false, percentil: 'drawdownMax5a', precisaCvm: false,
    explicacao: 'Maior queda de um pico ao vale seguinte em 5 anos, no preço ajustado.',
  }),
  def('drawdownAtual', 'Distância do pico', 'risco', '%', {
    origem: 'risco', universo: 'drawdownAtual', menorEhMelhor: false, precisaCvm: false,
    explicacao: 'Queda do preço atual em relação ao maior preço ajustado da janela de 5 anos.',
  }),
  def('distMax52', 'Distância da máx. 52s', 'risco', '%', {
    origem: 'risco', universo: 'distMax52', menorEhMelhor: false, percentil: 'distMax52', precisaCvm: false,
    explicacao: 'Preço atual sobre a máxima de 52 semanas, menos 1.',
  }),
  def('min52', 'Mínima 52s', 'risco', 'R$', {
    origem: 'risco', universo: null, precisaCvm: false,
    explicacao: 'Menor fechamento ajustado das últimas 52 semanas.',
  }),
  def('max52', 'Máxima 52s', 'risco', 'R$', {
    origem: 'risco', universo: null, precisaCvm: false,
    explicacao: 'Maior fechamento ajustado das últimas 52 semanas.',
  }),
  def('mm50', 'Média 50', 'risco', 'R$', {
    origem: 'risco', universo: null, precisaCvm: false,
    explicacao: 'Média móvel simples dos últimos 50 fechamentos ajustados.',
  }),
  def('mm200', 'Média 200', 'risco', 'R$', {
    origem: 'risco', universo: null, precisaCvm: false,
    explicacao: 'Média móvel simples dos últimos 200 fechamentos ajustados.',
  }),
  def('acimaMm200', 'Acima da MM200', 'risco', 'bool', {
    origem: 'risco', universo: 'acimaMm200', precisaCvm: false,
    explicacao: 'Se o último fechamento está acima da média móvel de 200 pregões.',
  }),

  // ---- Scores
  def('piotroski', 'Piotroski', 'scores', 'pontos', {
    origem: 'scores', universo: 'piotroski', menorEhMelhor: false, percentil: 'piotroski', financeira: FINANCEIRA_SCORE,
    explicacao: 'F-Score de Piotroski: critérios de rentabilidade, alavancagem e eficiência cumpridos no último exercício, sobre os aplicáveis.',
  }),
  def('piotroskiMax', 'Piotroski máximo', 'scores', 'int', {
    origem: 'scores', universo: 'piotroskiMax', auxiliar: true, financeira: FINANCEIRA_SCORE,
    explicacao: 'Critérios do Piotroski que deu para avaliar com as demonstrações publicadas.',
  }),
  def('altman', "Altman Z''", 'scores', 'n', {
    origem: 'scores', universo: 'altman', casas: 2, menorEhMelhor: false, financeira: FINANCEIRA_SCORE,
    explicacao: "Z'' de Altman (não manufatureira): 6,56 X1 + 3,26 X2 + 6,72 X3 + 1,05 X4. Acima de 2,6 zona segura, abaixo de 1,1 zona de risco.",
  }),
  def('altmanZona', 'Zona Altman', 'scores', 'texto', {
    origem: 'scores', universo: 'altmanZona', financeira: FINANCEIRA_SCORE,
    explicacao: "Zona do Z'' de Altman: segura (acima de 2,6), cinzenta (1,1 a 2,6) ou risco (abaixo de 1,1).",
  }),
  def('ey', 'Earnings yield', 'scores', '%', {
    origem: 'scores', universo: 'ey', menorEhMelhor: false, financeira: FINANCEIRA_MAGICA,
    explicacao: 'EBIT de 12 meses sobre o valor da firma: o lado "barato" da Fórmula Mágica.',
  }),
  def('roicG', 'ROIC Greenblatt', 'scores', '%', {
    origem: 'scores', universo: 'roicG', menorEhMelhor: false, financeira: FINANCEIRA_MAGICA, chaveMotivo: 'roicGreenblatt',
    explicacao: 'EBIT de 12 meses sobre capital de giro mais imobilizado: o lado "bom" da Fórmula Mágica.',
  }),
  def('magicRank', 'Fórmula Mágica', 'scores', 'int', {
    origem: 'scores', universo: 'magicRank', menorEhMelhor: true, financeira: FINANCEIRA_MAGICA,
    explicacao: 'Posição no ranking da Fórmula Mágica entre as ações líquidas (1 = melhor soma de earnings yield e ROIC).',
  }),

  // ---- Fatores (percentil médio de mercado, 100 = melhor)
  ...[
    ['valor', 'Valor', 'Lucro sobre preço, patrimônio sobre preço, EV/EBITDA e PSR contra o mercado (100 = mais barato).',
      'Lucro sobre preço e patrimônio sobre preço contra o mercado (100 = mais barato).'],
    ['qualidade', 'Qualidade', 'ROE, ROIC, margem líquida, dív. líq./EBITDA e Piotroski contra o mercado.',
      'ROE e margem líquida contra o mercado.'],
    ['crescimento', 'Crescimento', 'CAGR de receita e de lucro em 5 anos contra o mercado.'],
    ['dividendos', 'Dividendos', 'Dividend yield de 12 meses contra o mercado.'],
    ['momento', 'Momento', 'Retornos de 6 e 12 meses e distância da máxima de 52 semanas contra o mercado.'],
    ['risco', 'Risco', 'Volatilidade, beta e queda máxima contra o mercado (100 = menos arriscado).'],
  ].map(([campo, rotulo, texto, textoFinanceira]) => def(`fator${campo[0].toUpperCase()}${campo.slice(1)}`, rotulo, 'fatores', 'nota', {
    origem: 'fatores', campo, universo: `fator${campo[0].toUpperCase()}${campo.slice(1)}`, casas: 0, menorEhMelhor: false,
    precisaCvm: !['dividendos', 'momento', 'risco'].includes(campo),
    explicacao: `Percentil médio: ${texto}`,
    // Banco e seguradora não têm EV, ROIC, dívida líquida nem Piotroski: a média é só do que existe.
    explicacaoFinanceira: textoFinanceira ? `Percentil médio: ${textoFinanceira}` : null,
  })),

  // ---- Research
  def('casas', 'Casas', 'research', 'int', {
    origem: 'research', universo: 'casas', precisaCvm: false,
    explicacao: 'Casas do acervo com a palavra mais recente dentro de um ano.',
  }),
  def('comPrecoAlvo', 'Casas com alvo', 'research', 'int', {
    origem: 'research', universo: 'comPrecoAlvo', precisaCvm: false,
    explicacao: 'Casas cujo preço-alvo mais recente é em real: só elas entram no preço-alvo mediano e no potencial.',
  }),
  def('alvoMediano', 'Preço-alvo mediano', 'research', 'R$', {
    origem: 'research', universo: 'alvoMediano', precisaCvm: false,
    explicacao: 'Mediana do preço-alvo mais recente de cada casa, só alvos em real.',
  }),
  def('upside', 'Potencial', 'research', '%', {
    origem: 'research', universo: 'upside', sinal: true, menorEhMelhor: false, precisaCvm: false,
    explicacao: 'Preço-alvo mediano sobre o último fechamento, menos 1.',
  }),
];

/** Entrada do catálogo por chave. */
export const INDICADOR = Object.fromEntries(CATALOGO.map((e) => [e.chave, e]));

export function indicador(chave) { return INDICADOR[chave] || null; }

/** Entradas de um grupo, na ordem do catálogo. */
export function doGrupo(grupo, { auxiliares = false } = {}) {
  return CATALOGO.filter((e) => e.grupo === grupo && (auxiliares || !e.auxiliar));
}

/** Os 8 da Visão geral, com a mediana do setor ao lado de cada um. */
export const DESTAQUES = ['dy', 'pl', 'pvp', 'evEbitda', 'roe', 'margemLiquida', 'divLiqEbitda', 'cagrLucro5'];

/*
 * Banco não tem EV/EBITDA nem dívida líquida, e dois cartões de traço entre
 * oito não informam nada. Na financeira entram ROA e payout, que são as
 * leituras que o banco tem no lugar dessas.
 */
export const DESTAQUES_FINANCEIRA = ['dy', 'pl', 'pvp', 'roe', 'roa', 'margemLiquida', 'payout', 'cagrLucro5'];

export function destaquesPara(linha) {
  return linha?.financeira ? DESTAQUES_FINANCEIRA : DESTAQUES;
}

/** Os seis fatores, na ordem do radar. `chave` é a de linha.fatores. */
export const FATORES = CATALOGO.filter((e) => e.grupo === 'fatores').map((e) => ({
  chave: e.campo, indicador: e.chave, rotulo: e.rotulo, explicacao: e.explicacao,
  explicacaoFinanceira: e.explicacaoFinanceira || e.explicacao,
}));

/** Janelas do quadro de retornos: `preco` em linha.retornos, `total` em linha.retornosTotais. */
export const PERIODOS_RETORNO = [
  { chave: 'm1', rotulo: '1M' },
  { chave: 'm3', rotulo: '3M' },
  { chave: 'm6', rotulo: '6M' },
  { chave: 'ytd', rotulo: 'No ano' },
  { chave: 'a1', rotulo: '12M' },
  { chave: 'a2', rotulo: '2A' },
  { chave: 'a5', rotulo: '5A' },
];

// ===========================================================================
// Leitura
// ===========================================================================

/** Valor de uma chave do catálogo numa linha do universo (a `linha` do ticker, do comparador). */
export function valorDaLinha(linha, chave) {
  const e = INDICADOR[chave];
  if (!e || !linha) return null;
  const fonte = e.origem === 'linha' ? linha : linha[e.origem];
  const v = fonte?.[e.campo];
  return v === undefined ? null : v;
}

/**
 * Leitor das linhas compactas de /api/ativo?universo=1 (arrays na ordem de
 * `campos`). Aceita chave do catálogo ou nome de coluna cru ('setor', 't').
 *
 *   const ler = leitorDoUniverso(resposta.campos);
 *   ler(resposta.linhas[0], 'valorDeMercado');
 */
export function leitorDoUniverso(campos) {
  const indice = new Map((campos || []).map((c, i) => [c, i]));
  return (arr, chave) => {
    const coluna = INDICADOR[chave]?.universo ?? chave;
    const i = indice.get(coluna);
    if (i == null || !arr) return null;
    return arr[i] === undefined ? null : arr[i];
  };
}

/** Percentil orientado (100 = melhor) no grupo setorial ou no mercado. */
export function percentilDe(linha, chave, escopo = 'setor') {
  const e = INDICADOR[chave];
  if (!e?.percentil) return null;
  const mapa = escopo === 'mercado' ? linha?.percentisMercado : linha?.percentisSetor;
  const v = mapa?.[e.percentil];
  return fin(v) ? v : null;
}

/** Mediana do nó setorial (`d.setor`, ou um nó de /api/ativo?setores=1). */
export const MINIMO_PARA_MEDIANA = 3;

export function medianaDe(setor, chave) {
  const e = INDICADOR[chave];
  if (!e?.mediana) return null;
  const v = setor?.medianas?.[e.mediana];
  /*
   * Mediana de uma ou duas empresas é o número delas, não do grupo: na BBSE3 a
   * "mediana" da margem das Seguradoras era a da PSSA3 sozinha. Quando o
   * servidor manda a contagem por indicador (setor.contagens), vale ela; sem
   * ela, ao menos o grupo inteiro precisa ter três empresas.
   */
  const n = setor?.contagens?.[e.mediana] ?? setor?.empresas;
  if (fin(n) && n < MINIMO_PARA_MEDIANA) return null;
  return fin(v) ? v : null;
}

/** Aparece para esta empresa? Banco não tem EV, EBIT, dívida líquida... */
export function aplicavel(chave, linha) {
  const e = INDICADOR[chave];
  if (!e) return false;
  return !(linha?.financeira && e.naoSeAplicaAFinanceira);
}

const ROTULO_DA_BASE = {
  lucro12m: 'lucro de 12 meses',
  patrimonio: 'patrimônio',
  ebitda12m: 'EBITDA de 12 meses',
  ebit12m: 'EBIT de 12 meses',
  receita12m: 'receita de 12 meses',
  ativoTotal: 'ativo total',
};

/**
 * Por que o número é nulo, para o `title` do traço.
 *
 * Na ordem: o motivo que o servidor escreveu (`d.ficha.motivos`, só no modo
 * ticker), a regra da financeira, a falta de CVM ou de cotação, e o sinal da
 * base (P/L de prejuízo não existe). O genérico é o último recurso.
 */
export function motivoNulo(chave, { linha = null, motivos = null } = {}) {
  const e = INDICADOR[chave];
  if (!e) return 'sem dado';
  const doServidor = motivos?.[e.chaveMotivo];
  if (doServidor) return doServidor;
  if (linha?.financeira && e.naoSeAplicaAFinanceira) return e.motivoFinanceira;
  if (linha?.semCotacao && ['linha', 'retornos', 'retornosTotais', 'risco', 'fatores'].includes(e.origem)) {
    return 'sem cotação na base da B3';
  }
  if (linha?.temFundamentos === false && e.precisaCvm) return 'sem demonstrações na CVM (BDR, ETF ou emissor de fora)';
  if (e.depende) {
    const base = linha?.indicadores?.[e.depende];
    if (fin(base) && base <= 0) return `${ROTULO_DA_BASE[e.depende] || e.depende} negativo ou zero: o múltiplo não tem significado`;
    if (linha?.indicadores && base == null) return `sem ${ROTULO_DA_BASE[e.depende] || e.depende}`;
  }
  if (e.origem === 'research' && !linha?.research) return 'sem cobertura de research no acervo';
  if (chave === 'magicRank') return 'fora do ranking: liquidez abaixo de R$ 1 milhão por dia, setor excluído ou EBIT distorcido por um trimestre';
  if (e.origem === 'fatores') return 'dados insuficientes para o fator';
  return 'sem dado suficiente para o cálculo';
}

// ===========================================================================
// Formatação
// ===========================================================================

/**
 * Texto do valor, seguro para HTML. Nulo vira "–": quem precisa do motivo
 * usa `indicadorHtml`, que põe o traço com o porquê no hover.
 *
 * @param opcoes.max   o máximo do formato 'pontos' (Piotroski 6/8)
 * @param opcoes.sinal força o '+' (ou tira, com false)
 * @param opcoes.casas troca as casas do catálogo (cartão grande da Visão geral)
 */
export function formatarIndicador(chave, v, { max = null, sinal = null, casas: casasPedidas = null } = {}) {
  const e = INDICADOR[chave];
  const formato = e?.formato || 'n';
  const casas = casasPedidas ?? e?.casas ?? 2;
  if (formato === 'bool') return typeof v === 'boolean' ? (v ? 'sim' : 'não') : '–';
  if (formato === 'texto') return v == null || v === '' ? '–' : esc(v);
  if (!fin(v)) return '–';
  switch (formato) {
    case 'x': return `${fmt.numero(v, casas)}x`;
    case '%': return fmt.pct(v, casas, sinal ?? e?.sinal ?? false);
    case 'R$': return fmt.moeda(v);
    case 'R$ curto': return fmt.moedaCurta(v);
    // Posição de ranking é ordinal ("31º"), e placar é "6 de 8": o mesmo texto da aba Qualidade.
    case 'int': return e?.chave === 'magicRank' ? `${fmt.numero(v, 0)}º` : fmt.numero(v, 0);
    case 'nota': return fmt.numero(v, 0);
    case 'pontos': return fin(max) ? `${fmt.numero(v, 0)} de ${fmt.numero(max, 0)}` : fmt.numero(v, 0);
    default: return fmt.numero(v, casas);
  }
}

/** Mesma coisa lendo da linha, com o máximo do Piotroski resolvido. */
export function formatarDaLinha(linha, chave, opcoes = {}) {
  const max = chave === 'piotroski' ? linha?.scores?.piotroskiMax : null;
  return formatarIndicador(chave, valorDaLinha(linha, chave), { max, ...opcoes });
}

/** Classe de cor: só para o que tem sinal (retorno, crescimento, potencial). */
export function classeDoValor(chave, v) {
  const e = INDICADOR[chave];
  return e?.sinal && fin(v) ? fmt.classeSinal(v) : '';
}

/**
 * Valor pronto para a célula: número em mono, ou traço com o motivo.
 *
 *   indicadorHtml('pl', linha.indicadores.pl, { linha, motivos: d.ficha.motivos })
 */
export function indicadorHtml(chave, v, { linha = null, motivos = null, max = null, classe = '', casas = null } = {}) {
  const e = INDICADOR[chave];
  const vazio = e?.formato === 'bool' ? typeof v !== 'boolean' : e?.formato === 'texto' ? v == null || v === '' : !fin(v);
  if (vazio) return traco(motivoNulo(chave, { linha, motivos }));
  const maximo = max ?? (chave === 'piotroski' ? linha?.scores?.piotroskiMax : null);
  const cor = classeDoValor(chave, v);
  return `<span class="num${cor ? ` ${cor}` : ''}${classe ? ` ${classe}` : ''}">${formatarIndicador(chave, v, { max: maximo, casas })}</span>`;
}

/** Rótulo com a fórmula no hover. */
export function rotuloHtml(chave, linha = null) {
  const e = INDICADOR[chave];
  if (!e) return esc(chave);
  return `<span class="ac-rotulo-ind" title="${esc(e.explicacao)}">${esc(rotuloDoIndicador(chave, linha))}</span>`;
}

/*
 * Rótulo curto que depende do plano de contas: a "receita" de banco é a
 * margem financeira e a de seguradora, as receitas de seguros. Com a linha
 * em mãos, a grade diz o mesmo nome que a aba Resultados.
 */
export function rotuloDoIndicador(chave, linha = null) {
  const e = INDICADOR[chave];
  if (!e) return chave;
  if (chave === 'receita12m' && linha?.plano && linha.plano !== 'industrial') return `${rotuloDaReceita(linha.plano)} 12m`;
  return e.rotulo;
}

// ===========================================================================
// Comparação
// ===========================================================================

/*
 * Contra a mediana, a faixa de ±20% é "em linha": abaixo disso a diferença
 * cabe no ruído de um trimestre, e chamar de "acima" seria opinião. É o mesmo
 * corte do raio-X do servidor (`contraMediana` em api/_indicadores.js), para a
 * tela e a frase nunca discordarem.
 */
export function contraMediana(chave, valor, mediana) {
  const e = INDICADOR[chave];
  if (!e || !fin(valor) || !fin(mediana) || mediana <= 0) return null;
  const r = valor / mediana;
  const rel = r > 1.2 ? 'acima' : r < 0.8 ? 'abaixo' : 'em linha';
  if (rel === 'em linha' || e.menorEhMelhor == null) return { rel, tom: 'neutro' };
  const bom = (rel === 'abaixo') === e.menorEhMelhor;
  return { rel, tom: bom ? 'melhor' : 'pior' };
}

/*
 * Uma convenção só para "empresa contra a mediana" em todas as telas (Visão,
 * Indicadores, Pares): o tom vai no número da EMPRESA, e só fora de ±20% da
 * mediana. Pintar a mediana fazia a nota do grupo parecer a notícia.
 */
export function classeContraMediana(chave, valor, mediana) {
  const comp = contraMediana(chave, valor, mediana);
  return comp && comp.tom !== 'neutro' ? `ac-tom-${comp.tom}` : '';
}

/**
 * Índice do melhor valor de uma linha de comparação, respeitando a direção.
 * -1 quando comparar não faz sentido (tamanho, valor por ação) ou quando há
 * menos de dois números para comparar: destacar o único não destaca nada.
 */
export function melhorIndice(chave, valores) {
  const e = INDICADOR[chave];
  if (!e || e.menorEhMelhor == null || !Array.isArray(valores)) return -1;
  let melhor = -1;
  let contagem = 0;
  valores.forEach((v, i) => {
    if (!fin(v)) return;
    contagem += 1;
    if (melhor < 0 || (e.menorEhMelhor ? v < valores[melhor] : v > valores[melhor])) melhor = i;
  });
  return contagem >= 2 ? melhor : -1;
}

// ===========================================================================
// Histórico de um indicador (mini gráfico da aba Indicadores)
// ===========================================================================

/**
 * Série de um indicador para o mini gráfico: mensal para os múltiplos que o
 * servidor calcula no tempo (P/L, P/VP, EV/EBITDA, DY), por exercício para o
 * resto. `null` quando o indicador não tem série.
 *
 * @param d       corpo de /api/ativo?ticker=X
 * @param opcoes.modo 'anual' | 'trimestral' (nos que vêm da demonstração)
 * @param opcoes.preferir 'mensal' | 'anual' (quem tem os dois)
 * @returns { tipo: 'mensal'|'anual'|'trimestral', rotulos, datas, valores, estimados } | null
 */
export function serieHistorica(d, chave, { modo = 'anual', preferir = 'mensal' } = {}) {
  const e = INDICADOR[chave];
  const ficha = d?.ficha;
  if (!e || !ficha) return null;

  const noTempo = ficha.multiplosNoTempo;
  const usarMensal = e.noTempo && noTempo?.datas?.length && (preferir === 'mensal' || !e.historico);
  if (usarMensal) {
    const valores = (noTempo[e.noTempo] || []).map((v) => (fin(v) ? v : null));
    if (valores.some(fin)) {
      return { tipo: 'mensal', rotulos: noTempo.datas.map(fmt.mesAno), datas: noTempo.datas, valores, estimados: valores.map(() => false) };
    }
  }

  if (!e.historico) return null;
  const tipo = modo === 'trimestral' ? 'trimestral' : 'anual';
  const lista = ficha.historico?.[tipo] || [];
  if (!lista.length) return null;
  const valores = lista.map((p) => (fin(p?.[e.historico]) ? p[e.historico] : null));
  if (!valores.some(fin)) return null;
  return {
    tipo,
    rotulos: lista.map((p) => rotuloPeriodo(p.fim, tipo)),
    datas: lista.map((p) => p.fim),
    valores,
    // Capex e FCF saem de linhas de texto livre da DFC: marcados, nunca apresentados como exatos.
    estimados: lista.map((p) => Array.isArray(p.estimados) && p.estimados.includes(e.historico)),
  };
}

// ===========================================================================
// Linhas das demonstrações (aba Resultados)
// ===========================================================================

/*
 * Os campos de ficha.historico.anual/trimestral, na ordem de leitura de cada
 * demonstração. `nivel` 0 é total ou subtotal (negrito), 1 é conta que compõe.
 * `foto` é saldo de balanço (não soma entre trimestres); o resto é fluxo.
 * Custo e despesa vêm negativos, como a CVM publica.
 */
export const LINHAS_DEMONSTRACAO = {
  dre: [
    { campo: 'receita', rotulo: 'Receita líquida', nivel: 0 },
    { campo: 'custo', rotulo: 'Custo dos produtos e serviços', nivel: 1 },
    { campo: 'lucroBruto', rotulo: 'Lucro bruto', nivel: 0 },
    { campo: 'despesasVendas', rotulo: 'Despesas com vendas', nivel: 1 },
    { campo: 'despesasGerais', rotulo: 'Despesas gerais e administrativas', nivel: 1 },
    { campo: 'ebit', rotulo: 'EBIT', nivel: 0 },
    { campo: 'depreciacaoAmortizacao', rotulo: 'Depreciação e amortização', nivel: 1 },
    { campo: 'ebitda', rotulo: 'EBITDA', nivel: 0 },
    { campo: 'resultadoFinanceiro', rotulo: 'Resultado financeiro', nivel: 0 },
    { campo: 'receitasFinanceiras', rotulo: 'Receitas financeiras', nivel: 1 },
    { campo: 'despesasFinanceiras', rotulo: 'Despesas financeiras', nivel: 1 },
    { campo: 'lucroAntesIr', rotulo: 'Lucro antes do IR', nivel: 0 },
    { campo: 'irCsll', rotulo: 'IR e CSLL', nivel: 1 },
    { campo: 'lucroLiquido', rotulo: 'Lucro líquido', nivel: 0 },
    { campo: 'lucroControladores', rotulo: 'Dos controladores', nivel: 1 },
    { campo: 'lucroNaoControladores', rotulo: 'Dos não controladores', nivel: 1 },
  ],
  balanco: [
    { campo: 'ativoTotal', rotulo: 'Ativo total', nivel: 0, foto: true },
    { campo: 'ativoCirculante', rotulo: 'Ativo circulante', nivel: 0, foto: true },
    { campo: 'caixa', rotulo: 'Caixa', nivel: 1, foto: true },
    { campo: 'aplicacoesCurto', rotulo: 'Aplicações de curto prazo', nivel: 1, foto: true },
    { campo: 'contasReceber', rotulo: 'Contas a receber', nivel: 1, foto: true },
    { campo: 'estoques', rotulo: 'Estoques', nivel: 1, foto: true },
    { campo: 'ativoNaoCirculante', rotulo: 'Ativo não circulante', nivel: 0, foto: true },
    { campo: 'investimentos', rotulo: 'Investimentos', nivel: 1, foto: true },
    { campo: 'imobilizado', rotulo: 'Imobilizado', nivel: 1, foto: true },
    { campo: 'intangivel', rotulo: 'Intangível', nivel: 1, foto: true },
    { campo: 'passivoCirculante', rotulo: 'Passivo circulante', nivel: 0, foto: true },
    { campo: 'fornecedores', rotulo: 'Fornecedores', nivel: 1, foto: true },
    { campo: 'dividaCurto', rotulo: 'Dívida de curto prazo', nivel: 1, foto: true },
    { campo: 'passivoNaoCirculante', rotulo: 'Passivo não circulante', nivel: 0, foto: true },
    { campo: 'dividaLongo', rotulo: 'Dívida de longo prazo', nivel: 1, foto: true },
    { campo: 'dividaBruta', rotulo: 'Dívida bruta', nivel: 0, foto: true },
    { campo: 'dividaLiquida', rotulo: 'Dívida líquida', nivel: 0, foto: true },
    { campo: 'patrimonioLiquido', rotulo: 'Patrimônio líquido', nivel: 0, foto: true },
    { campo: 'naoControladores', rotulo: 'Dos não controladores', nivel: 1, foto: true },
    { campo: 'capitalSocial', rotulo: 'Capital social', nivel: 1, foto: true },
    { campo: 'reservasLucro', rotulo: 'Reservas de lucros', nivel: 1, foto: true },
    { campo: 'capitalDeGiro', rotulo: 'Capital de giro', nivel: 0, foto: true },
  ],
  fluxo: [
    { campo: 'caixaOperacional', rotulo: 'Caixa das operações', nivel: 0 },
    { campo: 'caixaInvestimento', rotulo: 'Caixa de investimento', nivel: 0 },
    { campo: 'capex', rotulo: 'Capex', nivel: 1 },
    { campo: 'fcf', rotulo: 'Fluxo de caixa livre', nivel: 0 },
    { campo: 'caixaFinanciamento', rotulo: 'Caixa de financiamento', nivel: 0 },
    { campo: 'dividendosPagos', rotulo: 'Dividendos e JCP pagos', nivel: 1 },
  ],
  dva: [
    { campo: 'valorAdicionado', rotulo: 'Valor adicionado a distribuir', nivel: 0 },
    { campo: 'dividendos', rotulo: 'Dividendos', nivel: 1 },
    { campo: 'jcp', rotulo: 'Juros sobre capital próprio', nivel: 1 },
    { campo: 'lucrosRetidos', rotulo: 'Lucros retidos', nivel: 1 },
  ],
};

/*
 * "Receita" é outra grandeza em banco e em seguradora, e o rótulo tem de
 * dizer qual: no banco a linha é o resultado bruto da intermediação (depois
 * da captação), que o mercado chama de margem financeira.
 */
export function rotuloDaReceita(plano) {
  if (plano === 'financeiro') return 'Margem financeira';
  if (plano === 'seguros') return 'Receitas de seguros';
  return 'Receita líquida';
}
