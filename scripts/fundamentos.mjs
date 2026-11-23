// Demonstrações financeiras oficiais das companhias abertas, da CVM.
// Grava cache/fundamentos.json.
//
//   npm run fundamentos                  -> DFP e ITR dos últimos 6 exercícios + o corrente
//   node scripts/fundamentos.mjs 2022 2026   -> DFP e ITR de 2022 a 2026
//   node scripts/fundamentos.mjs 2010 2026 --saida=cache/historico-balancos.json
//                                        -> o histórico longo (`npm run historico:balancos`), em outro arquivo:
//                                           o cache/fundamentos.json do app fica como está
//   node scripts/fundamentos.mjs 2010 2026 --so-anterior --saida=cache/historico-balancos-anterior.json
//                                        -> só o exercício ANTERIOR à primeira DFP (o de 2009, que a DFP de 2010
//                                           traz como comparativo), para o P/L do Ibovespa (scripts/ibov-historico.mjs)
//
// Por que a CVM e não uma API pronta: é a fonte primária, auditada, gratuita e
// sem token, e é a mesma que a corretora usa. Traz DFP (anual) e ITR
// (trimestral) com DRE, balanço e fluxo de caixa de toda companhia aberta.
//
// Depende de `cache/empresas-b3.json` para ligar ticker a CNPJ: os arquivos da
// CVM são chaveados por CNPJ e código CVM, nunca por papel.
//
// Duas armadilhas herdadas do coletor de fundos, que valem aqui igual:
// a CVM publica em ISO-8859-1 (lido como UTF-8 o acento vira byte inválido e o
// filtro de conta seleciona zero linhas), e o layout muda de ano para ano, por
// isso as colunas são mapeadas por NOME de cabeçalho e nunca por posição.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
// `--saida=` grava em outro arquivo, com as mesmas regras: é o que o histórico longo usa.
const SAIDA = (() => {
  const a = process.argv.find((x) => x.startsWith('--saida='));
  return a ? path.resolve(RAIZ, a.slice('--saida='.length)) : path.join(CACHE, 'fundamentos.json');
})();
const CATALOGO = path.join(CACHE, 'empresas-b3.json');
/*
 * `--so-anterior` (pedido do dono em 23/11/2026: "leve o P/L até abr/2010"). A base estruturada da CVM
 * começa na DFP de 2010, e o exercício de 2009 só existe como o comparativo (PENÚLTIMO) dela, refeito em IFRS para a
 * transição. Com a opção, esse comparativo da PRIMEIRA DFP lida entra como período comum, todas as regras valem igual
 * (escala conferida contra os documentos vizinhos, identidade do controlador sobre a lista inteira da empresa) e só os
 * períodos de antes dela vão para a saída. Fica num arquivo à parte de propósito: com 2009 dentro do histórico longo,
 * `controladorPelaIndividual` e `unificarFonteDoDividendo`, que olham a lista inteira, poderiam mudar números de 2010
 * em diante nas telas, e o "Desde 2010" está escrito no app, no site e no texto dos planos.
 */
const SO_ANTERIOR = process.argv.includes('--so-anterior');

const anos = process.argv.slice(2).filter((a) => /^\d{4}$/.test(a)).map(Number).sort();
const ANO_CORRENTE = new Date().getFullYear();
const ANO_FIM = anos[1] || anos[0] || ANO_CORRENTE;
/*
 * Janelas diferentes para o anual e o trimestral, e cada uma tem um motivo.
 *
 * O crescimento de cinco anos precisa de CINCO EXERCÍCIOS CHEIOS entre o
 * primeiro e o último: em setembro de 2026 o último fechado é 2025, e o
 * primeiro tem de ser 2020. Por isso a DFP começa em ANO_FIM - 6 (o arquivo
 * do ano corrente só traz quem fecha o exercício fora de dezembro).
 *
 * O trimestral começa no mesmo ano. Ele serve aos doze meses e à série de
 * trimestres da tela, mas também aos múltiplos no tempo (`multiplosNoTempo`),
 * que olham cinco anos para trás e precisam do lucro de doze meses de cada
 * mês: com ITR só de três anos, os meses de antes ficavam sem base fresca e o
 * P/L de 5 anos saía com 21 dos 60 meses nulos (ALLD3, PETR4, ITUB4, WEGE3,
 * VALE3 em novembro de 2026). Cada ano de ITR são 30 MB de zip e um milhão de
 * linhas lidas, que o histórico longo (scripts/historico-balancos.mjs) já lê.
 *
 * Anos passados na linha de comando valem para os dois.
 */
const DFP_DESDE = anos.length >= 2 ? anos[0] : ANO_FIM - 6;
const ITR_DESDE = anos.length >= 2 ? anos[0] : ANO_FIM - 6;

/*
 * As contas são casadas pela DESCRIÇÃO, não pelo código.
 *
 * A CVM usa planos de contas diferentes para indústria, banco e seguradora, e
 * o código muda em cada um: o patrimônio líquido é 2.03 na Petrobras, 2.08 no
 * Itaú; o lucro é 3.11 na Petrobras, 3.09 no Itaú, 3.13 na BB Seguridade. Com
 * o mapa por código o Itaú saía com "patrimônio líquido" de R$ 2.350 bilhões,
 * que na verdade é a conta de passivos financeiros ao custo amortizado.
 * Número errado com cara de certo, que é o pior tipo.
 *
 * A DESCRIÇÃO, essa sim, é idêntica nos três planos, conferido nos quatro
 * casos acima: "Patrimônio Líquido Consolidado" e "Lucro/Prejuízo Consolidado
 * do Período" aparecem escritos igual em todos.
 *
 * Receita é o único campo que NÃO se traduz entre planos. "Receita de Venda de
 * Bens e/ou Serviços" e "Receitas da Intermediação Financeira" não são a mesma
 * coisa e não devem cair na mesma linha do gráfico. Cada uma tem seu campo, e
 * o registro sai carimbado com o plano para a tela saber o que está mostrando.
 *
 * Formato: [campo, descrição, prefixo do código, { pai }].
 *
 * `pai` exige que a linha esteja DENTRO da conta já achada para outro campo no
 * mesmo demonstrativo. É o que separa "Receitas Financeiras" do resultado
 * financeiro (3.06.01 na Petrobras, 3.08.01 na BB Seguridade, então prefixo
 * fixo não serve) de uma linha de texto livre com o mesmo nome em outro bloco,
 * e o "Capital Social Realizado" do patrimônio (2.03.01 na indústria,
 * 2.07.01.01 no Bradesco, que abre o PL em controlador e não controlador).
 */
const CONTAS = {
  DRE: [
    ['receita', /^receita de venda de bens/i],
    /*
     * Banco tem duas linhas de "receita" e só uma serve de denominador.
     *
     * "Receitas da Intermediação Financeira" é BRUTA (R$ 387,1 bi no Itaú em
     * 2025); menos as despesas de captação sobra o "Resultado Bruto da
     * Intermediação" (R$ 138,9 bi), que é o análogo da receita líquida de uma
     * indústria. Calcular margem sobre a bruta dava 11,8% para o Itaú quando a
     * leitura correta é 33%. As duas são guardadas; a tela usa a líquida.
     */
    // Nove bancos escrevem "Resultado Bruto DE Intermediação" e quatro sem o "de".
    ['resultadoIntermediacao', /^resultado bruto d?e? ?intermedia/i],
    // "da Intermediação" no Itaú, "de Intermediação" no Bradesco.
    ['receitaIntermediacao', /^receitas? d[ae] intermedia/i],
    ['receitaSeguros', /^receitas? das (atividades segurad|opera[çc][õo]es de seguro)/i],
    ['lucroBruto', /^resultado bruto$/i],
    /*
     * Custo e despesa vêm NEGATIVOS, como a CVM publica, e ficam assim.
     *
     * O prefixo 3.02 é o que impede "Despesas da Intermediação Financeira" (a
     * 3.02 do banco) de virar custo, e 3.04 prende as duas despesas ao bloco
     * operacional. Seis companhias repetem "Custo dos Bens e/ou Serviços
     * Vendidos" como filha de texto livre dentro do próprio 3.02: a mais rasa,
     * que é o bloco, vence.
     */
    ['custo', /^custo dos bens e\/ou servi[çc]os vendidos$/i, '3.02'],
    ['despesasVendas', /^despesas com vendas$/i, '3.04'],
    ['despesasGerais', /^despesas gerais e administrativas$/i, '3.04'],
    ['ebit', /^resultado antes do resultado financeiro/i],
    // Não existe no plano de banco, onde o resultado financeiro É a operação.
    ['resultadoFinanceiro', /^resultado financeiro$/i],
    // A Petrobras tem "Receitas financeiras" de novo em 3.06.01.01, filha de
    // texto livre: o `pai` prende ao bloco e a mais rasa vence dentro dele.
    ['receitasFinanceiras', /^receitas financeiras$/i, null, { pai: 'resultadoFinanceiro' }],
    ['despesasFinanceiras', /^despesas financeiras$/i, null, { pai: 'resultadoFinanceiro' }],
    // "Resultado antes dos Tributos" com "a" minúsculo nos nove bancos do plano do Bradesco.
    ['lucroAntesIr', /^resultado antes dos tributos sobre o lucro$/i],
    ['irCsll', /^imposto de renda e contribui[çc][ãa]o social sobre o lucro$/i],
    /*
     * A operação descontinuada é o sinal de que a DFP mudou de perímetro.
     *
     * Quando a companhia vende ou separa um negócio no quarto trimestre, a DFP
     * reapresenta o ano inteiro sem ele na receita e no EBIT, e os três ITRs já
     * publicados continuam com ele dentro. A Motiva de 2025 tem R$ 357 mi nesta
     * linha na DFP e zero no 9M (os aeroportos ainda estavam dentro), e o 4T
     * derivado saía com receita de R$ 3,2 bi contra R$ 6,3 bi no 3T. Guardada, a
     * linha deixa `completarQuartoTrimestre` dizer quando o 4T mistura perímetros.
     * "Resultado Líquido DE" em 858 companhias e "DAS" em 26; a mais rasa é o bloco.
     */
    ['resultadoDescontinuado', /^resultado l[ií]quido d[ae]s? opera[çc][õo]es descontinuadas$/i],
    /*
     * Nem a descrição é uniforme, e por isso o padrão é tolerante.
     *
     * "Lucro/Prejuízo Consolidado do Período" no Itaú e na Petrobras,
     * "Lucro ou Prejuízo Líquido Consolidado do Período" no Bradesco. Sem
     * aceitar as duas formas, o maior banco privado do país saía sem lucro.
     */
    ['lucroLiquido', /^lucro\s*(\/|ou)\s*preju[ií]zo\s*(l[ií]quido\s*)?(consolidado\s*)?do per[ií]odo$/i],
    /*
     * O lucro do acionista da companhia é o do CONTROLADOR.
     *
     * Na Petrobras de 2025 são R$ 110,1 bi de R$ 110,6 bi; na Localiza e em
     * holdings com sócio relevante nas controladas a diferença é o múltiplo
     * inteiro. Os nove bancos do plano do Bradesco escrevem "AOS Sócios" e
     * "não" minúsculo. Demonstração individual não tem essa abertura (o lucro
     * individual já é o do controlador), e o campo fica ausente em vez de
     * copiado: quem consome cai no lucro líquido sabendo por quê.
     */
    ['lucroControladores', /^atribu[ií]do a(os)? s[óo]cios da empresa controladora$/i, null, { pai: 'lucroLiquido' }],
    ['lucroNaoControladores', /^atribu[ií]do a(os)? s[óo]cios n[ãa]o controladores$/i, null, { pai: 'lucroLiquido' }],
  ],
  BPA: [
    ['ativoTotal', /^ativo total$/i],
    ['ativoCirculante', /^ativo circulante$/i],
    // Exigir o prefixo 1.01 evita pegar o caixa inteiro de um banco, onde a
    // mesma descrição aparece no grupo de topo 1.01 em vez de no filho.
    ['caixa', /^caixa e equivalentes de caixa$/i, '1.01.01'],
    ['aplicacoesCurto', /^aplica[çc][õo]es financeiras$/i, '1.01.02'],
    // "Contas a Receber" e "Estoques" existem de novo no realizável a longo
    // prazo (1.02.01.04 e 1.02.01.05, nas 423 industriais): o prefixo 1.01
    // fica com o circulante, que é o que entra em capital de giro.
    ['contasReceber', /^contas a receber$/i, '1.01'],
    ['estoques', /^estoques$/i, '1.01'],
    ['ativoNaoCirculante', /^ativo n[ãa]o circulante$/i],
    /*
     * Investimentos, imobilizado e intangível SEM prefixo, pela conta mais rasa.
     *
     * Na indústria e na seguradora são 1.02.02 a 1.02.04; no banco, que não
     * separa circulante, são 1.05 a 1.07. As filhas de texto livre com o mesmo
     * nome (45 companhias repetem "Intangível" em 1.02.04.01.02) ficam mais
     * fundas e perdem para o bloco.
     */
    ['investimentos', /^investimentos$/i],
    ['imobilizado', /^imobilizado$/i],
    ['intangivel', /^intang[ií]vel$/i],
    /*
     * Propriedade para investimento é o ativo operacional de shopping e de galpão.
     *
     * Ela mora DENTRO de investimentos (1.02.02.02 em 429 industriais), não no
     * imobilizado. Sem ela, a Allos tinha R$ 111 mi de imobilizado contra R$ 20,0
     * bi de shoppings, e o retorno sobre capital de Greenblatt saía 1.358% (o
     * ROIC da mesma empresa é 10%). A linha mais rasa com essa descrição é a fixa.
     */
    ['propriedadesInvestimento', /^propriedades? para investimentos?$/i],
  ],
  BPP: [
    // Na individual a conta é só "Patrimônio Líquido", sem "Consolidado".
    ['patrimonioLiquido', /^patrim[oô]nio l[ií]quido( consolidado)?$/i],
    ['passivoCirculante', /^passivo circulante$/i],
    ['passivoNaoCirculante', /^passivo n[ãa]o circulante$/i],
    /*
     * Dívida: a conta certa é a MAIS RASA com essa descrição.
     *
     * "Empréstimos e Financiamentos" aparece em 2.01.04 (o bloco, que já soma
     * empréstimos, debêntures e arrendamento) e de novo em 2.01.04.01 (só a
     * primeira parcela). Somar os dois duplica; pegar o filho subestima. O
     * prefixo do código é o que separa curto de longo prazo, e a descrição é
     * a mesma nos dois.
     */
    ['dividaCurto', /^empr[ée]stimos e financiamentos$/i, '2.01'],
    ['dividaLongo', /^empr[ée]stimos e financiamentos$/i, '2.02'],
    // "Fornecedores" aparece em mais de 150 filhas de texto livre, inclusive
    // no longo prazo; o circulante 2.01.02 é o do ciclo de caixa.
    ['fornecedores', /^fornecedores$/i, '2.01'],
    /*
     * O patrimônio do minoritário tem dois nomes.
     *
     * "Participação dos Acionistas Não Controladores" (2.03.09) na indústria e
     * no Itaú; "Patrimônio Líquido Atribuído aos Não Controladores" (2.07.02)
     * nos bancos do plano do Bradesco. Sem ele, o P/VP de quem tem sócio nas
     * controladas compara valor de mercado do controlador com patrimônio de
     * todo mundo.
     */
    ['naoControladores', /^(participa[çc][ãa]o dos acionistas n[ãa]o controladores|patrim[oô]nio l[ií]quido atribu[ií]do aos n[ãa]o controladores)$/i, null, { pai: 'patrimonioLiquido' }],
    ['reservasLucro', /^reservas de lucros?$/i, null, { pai: 'patrimonioLiquido' }],
    ['capitalSocial', /^capital social realizado$/i, null, { pai: 'patrimonioLiquido' }],
    /*
     * Prejuízo acumulado tem linha própria (2.03.05), e é ela que o Z de Altman pede.
     *
     * Sem ela, "patrimônio abaixo do capital" era lido como prejuízo acumulado,
     * mas com reserva de lucro positiva o que põe o PL abaixo do capital é ação
     * em tesouraria ou ajuste de avaliação patrimonial: pela lei o prejuízo
     * consome a reserva primeiro. A Leve, com R$ 650 mi de reserva, saía com X2
     * negativo e caía da zona segura para a cinzenta.
     * "Lucros/Prejuízos Acumulados" (fixa, 427 industriais) ou "Lucros acumulados".
     */
    ['lucrosAcumulados', /^lucros?(\s*\/\s*preju[ií]zos?)?\s+acumulados$/i, null, { pai: 'patrimonioLiquido' }],
  ],
  /*
   * A depreciação vem da DVA, não do fluxo de caixa.
   *
   * No DFC a linha é texto livre: 379 descrições distintas só em 2025, e
   * "amortização" ali quase sempre é PAGAMENTO de dívida, não amortização
   * contábil. Na DVA existe a linha do plano padrão "Depreciação, Amortização
   * e Exaustão", com ST_CONTA_FIXA = S. Conferido: Petrobras 2025 dá EBIT de
   * R$ 145,6 bi mais D&A de R$ 84,4 bi, ou seja EBITDA de R$ 230,0 bi, que é
   * o EBITDA ajustado que a companhia publica.
   *
   * `valorAdicionado` é a âncora anti-vazio: nove companhias entregam a DVA
   * inteira zerada, e sem ela "não deprecia nada" fica indistinguível de
   * "arquivo em branco". A TIM apareceria com EBITDA zero.
   *
   * JCP, dividendos e lucros retidos são a distribuição aos capitais próprios
   * (7.08.04.01 a .03 na indústria, 7.09.04 e 7.11.04 nos outros planos, com a
   * descrição idêntica). São o DECLARADO sobre o resultado do exercício, que é
   * o que o payout mede; o PAGO no ano sai do DFC e é outro número.
   */
  DVA: [
    ['depreciacaoAmortizacao', /^deprecia[çc][ãa]o,?\s*amortiza[çc][ãa]o\s*e\s*exaust[ãa]o$/i],
    ['valorAdicionado', /^valor adicionado total a distribuir$/i],
    ['jcp', /^juros sobre o capital pr[óo]prio$/i],
    ['dividendos', /^dividendos$/i],
    ['lucrosRetidos', /^lucros? retidos\s*\/\s*preju[ií]zo do per[ií]odo$/i],
  ],
  /*
   * "Caixa Líquido DAS Atividades Operacionais" em 18 demonstrações individuais
   * de 2025: sem o "das" opcional, essas companhias saíam sem caixa operacional
   * (o Banco do Brasil entre elas). No plano de seguradora a 6.01 se chama
   * "Atividades Seguradora/Resseguradora" e é o mesmo caixa das operações: a
   * BB Seguridade ficava sem ele.
   */
  DFC_MI: [
    ['caixaOperacional', /^caixa l[ií]quido (das )?atividades (operacionais|seguradora\/resseguradora)$/i],
    ['caixaInvestimento', /^caixa l[ií]quido (das )?atividades de investimento$/i],
    ['caixaFinanciamento', /^caixa l[ií]quido (das )?atividades de financiamento$/i],
  ],
};
/*
 * O método direto tem o mesmo plano de contas no DFC.
 *
 * Treze companhias publicam o fluxo pelo método direto, e entre elas está o
 * Santander Brasil: lendo só o indireto, o terceiro maior banco privado não
 * tinha caixa operacional. Quem publica um não publica o outro.
 */
CONTAS.DFC_MD = CONTAS.DFC_MI;

/** Minúsculas e sem acento, para casar texto livre escrito de mil jeitos. */
const normalizar = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/*
 * Capex é texto livre, e por isso é ESTIMADO e declarado como tal.
 *
 * Dentro de 6.02 cada empresa escreve do seu jeito: "Aquisições de ativos
 * imobilizados e intangíveis" (Petrobras, uma linha), "Imobilizado" e
 * "Intangível" soltos (WEG, duas), "(Aquisição) / Alienação e Distrato de
 * Contratos do Intangível" (Itaú, líquida). Em 2025 foram mais de 150
 * redações distintas mencionando imobilizado ou intangível.
 *
 * A regra, na ordem: tem de falar de imobilizado ou intangível; compra de
 * controlada, juros capitalizados e transferência entre contas nunca são
 * capex; linha que COMEÇA por venda, alienação, baixa ou recebimento é a
 * entrada de caixa, mesmo que cite "infraestrutura em construção" no meio;
 * verbo de aquisição (adquirir, adicionar, comprar, aplicar) entra mesmo que
 * a linha também diga "alienação" ou "baixa", porque é a linha líquida da
 * empresa ("Aquisições/baixas de bens do imobilizado"); sem ele, palavra de
 * venda, recebimento ou indenização tira; "investimentos no imobilizado"
 * entra; e a linha nua ("Imobilizado", "Ativo imobilizado e intangível")
 * entra. Conferido contra as redações distintas das DFPs de 2025, consolidada
 * e individual, que citam imobilizado ou intangível dentro do 6.02.
 */
/*
 * Ativo de contrato (CPC 47) também é capex, e é o capex inteiro de quem tem concessão.
 *
 * Distribuidora, transmissora, saneamento e rodovia contabilizam a obra como
 * "ativo de contrato" ou "infraestrutura em construção", não como imobilizado.
 * Só com imobilizado e intangível, a Cemig de 2025 saía com capex de R$ 1,1 bi
 * e FCF de +R$ 3,0 bi quando investiu mais R$ 5,4 bi em "ativos de contrato -
 * infraestrutura de distribuição" (o FCF certo é negativo); a Copel, a Copasa e
 * a Casan igual, 21 empresas na DFP de 2025. E a mistura mordia o trimestre: a
 * Equatorial escreve a linha única no 1T ("Aquisições no ativo intangível,
 * ativos de contrato...") e a parte contratual em linha própria no 6M, então o
 * 2T isolado saía com capex POSITIVO de R$ 1,9 bi.
 *
 * O ativo de contrato só cresce com obra, então a linha que o cita sem palavra
 * de saída (venda, baixa, recebimento) é o investimento, mesmo sem verbo:
 * "Infraestrutura da transmissão - ativo contratual" (Axia). "Participação
 * financeira do consumidor" e "aporte público" são ENTRADA de caixa que cita o
 * ativo de contrato, e mútuo e empréstimo "concedidos" não são obra.
 */
const OBJETO_IMOBILIZADO = /imobiliz|intang/;
const OBJETO_CONTRATO = /ativos? (de |do |da |no |ao )?contrat|ativos? contratua(l|is)|ativos? financeiros? (da |de )?\(?concess|ativos? da concess|bens (de |da |para )(a )?concess|infra-?\s?estrutura (em |e )(construcao|andamento)/;

function ehCapex(d) {
  const contrato = OBJETO_CONTRATO.test(d);
  if (!contrato && !OBJETO_IMOBILIZADO.test(d)) return false;
  if (/controlad|coligad|combinac|juros|transf|aporte|participacao financeira|consumidor|mutuo|emprestimo/.test(d)) return false;
  if (/^\(?(vendas?|aliena|baixas?|receb|receita|recursos? (provenientes?|recebidos?|obtidos?)|caixa recebido|proventos|ganho|resultado|indeniz)/.test(d)) return false;
  if (/aquisi|adquir|adic|compra|aplica|acresc|aument|desenvolv|constru|variac/.test(d)) return true;
  // "Realização" e "amortização" do ativo de contrato são o recebimento da concessão, não a obra.
  if (/vend|aliena|receb|baixa|distrato|provento|outros de|sinistro|indeniz|residual|decresc|ganho|perda|resultado|arrendad|realiza|amortiza/.test(d)) return false;
  if (contrato) return true;
  if (/(^|\s)(em|no|na|ao|para o) (ativos? )?(imobiliz|intang)/.test(d)) return true;
  return /^\(?(ativos? )?(imobilizados?|intangive(l|is))( ?(e|\/) ?(ativos? )?(imobilizados?|intangive(l|is)))?\)?$/.test(d);
}

/*
 * Dividendo pago aos acionistas DA COMPANHIA, não aos minoritários das controladas.
 *
 * A Petrobras paga R$ 45,2 bi aos seus acionistas e R$ 0,2 bi aos sócios das
 * controladas, em duas linhas; o Itaú, R$ 48,3 bi contra R$ 0,6 bi. O segundo
 * número sai do caixa do grupo mas não chega a quem tem a ação, e somá-lo
 * inflaria o dividendo por ação. Recebido, proposto e declarado também não
 * são pagamento (nem "destinados e não pagos"), e "juros sobre capital de
 * giro" não é JCP. A linha que COMEÇA por imposto ou IRRF é o IR retido do
 * JCP; "dividendos e JCP bruto de imposto de renda" é pagamento e entra.
 *
 * Três redações que ficavam de fora, todas medidas na DFP de 2025: "Pagamento
 * de Proventos" (B3, R$ 1,4 bi), "Pagamento e remuneração aos acionistas"
 * (Axia, R$ 12,2 bi, e Eletronorte, Chesf) e o erro de digitação "Dvidendos
 * pagos" (Grendene, que saía com R$ 215 mi em vez de R$ 557 mi). "Proventos"
 * sozinho não serve: a Ambev escreve "Proventos de Empréstimos" para captação e
 * "Proventos/(recompra) de ações" para recompra. SCP e SPE são sócios de
 * projeto, não acionistas (a Klabin paga "dividendos SCPs e SPEs" à parte).
 */
function ehDividendoPago(d) {
  if (!/di?vidend|juros s(obre|\/) ?(o )?capital|(^|[^a-z])js?cp([^a-z]|$)|lucros distribuid|distribuicao de lucros|pagamentos? de proventos|proventos pagos|remuneracao (paga )?aos acionistas/.test(d)) return false;
  return !/receb|nao controlad|minoritar|propost|declarad|destinad|nao pag|^imposto|^irrf|capital de giro|por controlada|instrumento|recompra|emprestimo|\bscps?\b|\bspes?\b/.test(d);
}

/*
 * Soma de linhas de texto livre, presas ao bloco pelo `pai`.
 *
 * O mecanismo das CONTAS guarda UMA linha por campo; capex e dividendo pago
 * são várias linhas somadas. Só entram saídas de caixa (valor <= 0): uma linha
 * positiva que casou é venda mal redigida ou sinal trocado, e nos dois casos
 * somá-la dá número errado com cara de certo. Ela é contada no diagnóstico.
 */
const SOMAS = {
  DFC_MI: [
    ['capex', 'caixaInvestimento', ehCapex],
    ['dividendosPagos', 'caixaFinanciamento', ehDividendoPago],
  ],
};
SOMAS.DFC_MD = SOMAS.DFC_MI;

const ESCALA = { UNIDADE: 1, MIL: 1e3, MILHAO: 1e6 };

/*
 * Download condicional para o ano corrente e o anterior.
 *
 * O coletor pulava arquivo que já existia, e com isso o ITR do ano corrente
 * nunca era renovado: o zip de 2026 em disco era de 02/09 enquanto a CVM
 * publicava versão nova toda semana (a de 27/09 já tinha 50 KB a mais, de
 * reapresentações e dos ITRs que chegaram depois). A DFP do ano anterior
 * também muda até o meio do ano, com quem entrega atrasado ou reapresenta.
 *
 * O servidor da CVM é nginx, que por padrão só responde 304 quando o
 * If-Modified-Since é IGUAL ao Last-Modified, não anterior a ele. Por isso a
 * data do arquivo local é gravada como o Last-Modified do servidor depois do
 * download: na rodada seguinte a pergunta bate exatamente e a resposta é
 * 304, sem baixar 30 MB. Se ainda assim vier 200 com a mesma data e o mesmo
 * tamanho (arquivo baixado antes desta regra), o corpo é descartado.
 *
 * Grava em `.parcial` e renomeia: falha de rede no meio mantém o arquivo
 * antigo inteiro, em vez de deixar um zip truncado que só estoura na leitura.
 */
async function baixar(url, destino, renovar) {
  const existe = fs.existsSync(destino);
  if (existe && !renovar) return destino;
  const local = existe ? fs.statSync(destino) : null;
  const nome = path.basename(destino);
  const temporario = `${destino}.parcial`;
  const cabecalhos = { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: '*/*' };
  if (local) cabecalhos['If-Modified-Since'] = local.mtime.toUTCString();

  try {
    const r = await fetch(url, { headers: cabecalhos, signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (r.status === 304) { console.log(`  ${nome}: sem mudança na CVM`); return destino; }
    if (!r.ok) {
      console.log(`  ${nome}: HTTP ${r.status}${existe ? ', mantido o de ' + local.mtime.toISOString().slice(0, 10) : ' (pulando)'}`);
      return existe ? destino : null;
    }
    const modificado = Date.parse(r.headers.get('last-modified') || '');
    const tamanho = Number(r.headers.get('content-length'));
    if (local && Number.isFinite(modificado) && modificado <= local.mtimeMs && tamanho === local.size) {
      await r.body?.cancel();
      // Data do servidor no arquivo: da próxima vez a pergunta bate e a resposta é 304.
      fs.utimesSync(destino, new Date(), new Date(modificado));
      console.log(`  ${nome}: sem mudança na CVM`);
      return destino;
    }
    process.stdout.write(`  ${nome}: baixando... `);
    const dados = Buffer.from(await r.arrayBuffer());
    // Corpo menor que o anunciado é conexão cortada, não arquivo novo.
    if (Number.isFinite(tamanho) && tamanho > 0 && dados.length !== tamanho) {
      throw new Error(`recebidos ${dados.length} de ${tamanho} bytes`);
    }
    if (dados.length < 4 || dados.readUInt32LE(0) !== 0x04034b50) throw new Error('resposta não é zip');
    fs.writeFileSync(temporario, dados);
    fs.renameSync(temporario, destino);
    if (Number.isFinite(modificado)) fs.utimesSync(destino, new Date(), new Date(modificado));
    console.log(`${(dados.length / 1048576).toFixed(1)} MB${Number.isFinite(modificado) ? `, publicado em ${new Date(modificado).toISOString().slice(0, 10)}` : ''}`);
    return destino;
  } catch (erro) {
    try { fs.unlinkSync(temporario); } catch { /* não chegou a ser criado */ }
    console.log(`  ${nome}: falhou (${erro.message})${existe ? ', mantido o de ' + local.mtime.toISOString().slice(0, 10) : ''}`);
    return existe ? destino : null;
  }
}

/** Lê um CSV de dentro do zip (caminho ou buffer já lido), convertido de ISO-8859-1. */
function lerDoZip(zip, nomeInterno) {
  const dados = Buffer.isBuffer(zip) ? zip : fs.readFileSync(zip);
  // O zip da CVM é simples: entradas DEFLATE ou STORE, sem cifra e sem zip64.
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
      const conteudo = metodo === 8 ? zlib.inflateRawSync(bruto) : bruto;
      return new TextDecoder('iso-8859-1').decode(conteudo);
    }
    i = inicio + (comprimido || original || 1);
  }
  return null;
}

/** CSV da CVM: separador ";", cabeçalho na primeira linha, sem aspas. */
function* linhas(csv) {
  const partes = csv.split(/\r?\n/);
  const cabecalho = partes[0].split(';').map((c) => c.trim());
  for (let i = 1; i < partes.length; i++) {
    if (!partes[i]) continue;
    const campos = partes[i].split(';');
    const linha = {};
    for (let k = 0; k < cabecalho.length; k++) linha[cabecalho[k]] = (campos[k] ?? '').trim();
    yield linha;
  }
}

/*
 * O CNPJ é comparado com 14 dígitos dos dois lados.
 *
 * A B3 devolve o CNPJ como número, então quem começa com zero perde o zero e
 * chega aqui com 13 dígitos ("7859971000130"); a CVM escreve formatado e sai
 * com 14 ("07859971000130"). Sem completar, toda empresa com CNPJ iniciado em
 * zero era descartada sem aviso: a Taesa sumia da tela inteira, e o
 * casamento parava em 319 das 438 companhias.
 */
const chaveCnpj = (bruto) => String(bruto || '').replace(/\D/g, '').padStart(14, '0');

/*
 * Escala declarada errada pela companhia: UNIDADE com os valores em milhares.
 *
 * `VL_CONTA × ESCALA_MOEDA` confia no que a empresa declarou, e há quem declare
 * errado. A Padtec entregou as DFPs de 2024 e 2025 em UNIDADE com a receita em
 * milhares (291.854, que são R$ 292 mi e viravam R$ 0,29 mi), enquanto os ITRs
 * declaram MIL: o 4T25 derivado saía com receita de -R$ 221,6 mi. O Pine tem a
 * prova num documento só: o MESMO comparativo de 31/12/2023 (ativo total de
 * 20.548.981) vem como MIL no ITR do 1T24 e como UNIDADE no do 2T24, e o ativo
 * do 2T24 caía para R$ 24,8 mi. SEGE (ITRs de 2024 e 2025), DMRJ, NTSD e CGOS
 * têm documento com o mesmo erro.
 *
 * A âncora é o ATIVO TOTAL (conta 1, igual em todos os planos), que todo
 * documento publica para a própria data e para a data do comparativo. Cada
 * documento em UNIDADE é confrontado com os documentos da mesma empresa que
 * publicam a mesma data em outra escala: razão entre 500 e 2.000 é escala
 * trocada, e o documento INTEIRO (DRE, balanço, DFC e DVA) é multiplicado por
 * mil. O erro medido é sempre nesse sentido (esquecer de declarar MIL), e por
 * isso o documento em MIL é a referência; mesmo assim, se outros documentos em
 * UNIDADE confirmam o valor em maior número do que os que o contradizem, nada
 * muda. Sem data em comum, vale o ativo do documento contra o dos documentos de
 * até seis meses antes ou depois. Nada disso decidindo, o documento fica como
 * está: sem âncora não se reescala. O período sai com `escala` em `corrigidos`.
 */
function lerAtivosParaEscala(bruto, doc, ano, porCnpj, documentos) {
  for (const forma of ['con', 'ind']) {
    const csv = lerDoZip(bruto, `${doc.toLowerCase()}_cia_aberta_BPA_${forma}_${ano}.csv`);
    if (!csv) continue;
    for (const l of linhas(csv)) {
      if (l.CD_CONTA !== '1') continue;
      const cnpj = chaveCnpj(l.CNPJ_CIA);
      if (!porCnpj.has(cnpj)) continue;
      const valor = Number(l.VL_CONTA) * (ESCALA[l.ESCALA_MOEDA] ?? 1);
      if (!Number.isFinite(valor) || valor <= 0) continue;
      const chave = `${cnpj}|${doc}|${l.DT_REFER}|${l.VERSAO}`;
      let d = documentos.get(chave);
      if (!d) documentos.set(chave, (d = { chave, cnpj, refer: l.DT_REFER, escala: l.ESCALA_MOEDA, valores: {} }));
      d.valores[`${forma}|${l.DT_FIM_EXERC}`] = valor;
    }
  }
}

function escalasTrocadas(documentos) {
  const porEmpresa = new Map();
  for (const d of documentos.values()) {
    if (!porEmpresa.has(d.cnpj)) porEmpresa.set(d.cnpj, []);
    porEmpresa.get(d.cnpj).push(d);
  }
  const trocada = (r) => r >= 500 && r <= 2000;
  const mesma = (r) => r >= 0.5 && r <= 2;
  const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  const fatores = new Map();
  /*
   * Em rodadas, porque o erro vem em cadeia: a DFP de 2022 da NTSD é
   * desmentida pelos ITRs de 2023, mas a de 2021 só tem por vizinhas a de 2020 e
   * a de 2022, todas em UNIDADE. Depois de a de 2022 ser corrigida ela passa a
   * votar em MIL, e a de 2021 cai na rodada seguinte. Sem isso a série ficava
   * com um ano mil vezes menor no meio.
   */
  const escalaDe = (d) => (fatores.has(d.chave) ? 'MIL' : d.escala);
  const valorDe = (d, k) => (d.valores[k] ? d.valores[k] * (fatores.get(d.chave) || 1) : null);
  for (let rodada = 0; rodada < 10; rodada++) {
    let novos = 0;
    for (const lista of porEmpresa.values()) {
      if (!lista.some((d) => escalaDe(d) !== 'UNIDADE')) continue;
      for (const d of lista) {
        if (escalaDe(d) !== 'UNIDADE') continue;
        let contra = 0;
        let aFavor = 0;
        for (const [k, v] of Object.entries(d.valores)) {
          for (const o of lista) {
            const w = o === d ? null : valorDe(o, k);
            if (!w) continue;
            const r = w / v;
            if (escalaDe(o) !== 'UNIDADE' && trocada(r)) contra++;
            else if (mesma(r)) aFavor++;
          }
        }
        if (!contra && !aFavor) {
          // Sem data em comum: o ativo do próprio documento contra os vizinhos declarados em outra escala.
          for (const forma of ['con', 'ind']) {
            const v = d.valores[`${forma}|${d.refer}`];
            if (!v) continue;
            for (const o of lista) {
              const w = valorDe(o, `${forma}|${o.refer}`);
              if (escalaDe(o) === 'UNIDADE' || !w || dias(o.refer, d.refer) > 200) continue;
              if (trocada(w / v)) contra++; else aFavor++;
            }
            break;
          }
        }
        if (contra && contra >= aFavor) { fatores.set(d.chave, 1000); novos++; }
      }
    }
    if (!novos) break;
  }
  return fatores;
}

/*
 * Resolve os campos de UM demonstrativo: uma empresa, um período, uma janela.
 *
 * Antes cada linha era decidida sozinha, na ordem do arquivo. Isso bastava
 * para "a conta mais rasa vence", mas não para `pai` (a filha precisa saber
 * qual linha o pai escolheu) nem para soma (precisa ver todas as linhas do
 * bloco de uma vez para não somar pai e filho). Então as linhas candidatas de
 * cada demonstrativo são juntadas primeiro e decididas depois, com a mesma
 * regra de antes: a mais rasa vence e, no empate, a última lida.
 */
function resolverDemonstrativo(candidatos, somaveis, contas, somas, diagnostico) {
  const achados = {};
  const escolher = (campo, dentro) => {
    let melhor = null;
    for (const c of candidatos) {
      if (c.campo !== campo || (dentro && !c.codigo.startsWith(`${dentro}.`))) continue;
      if (!melhor || c.prof <= melhor.prof) melhor = c;
    }
    return melhor;
  };
  // Pais primeiro: todo campo com `pai` depende de um campo sem `pai`.
  for (const [campo, , , opcoes] of contas) {
    if (opcoes?.pai) continue;
    const c = escolher(campo);
    if (c) achados[campo] = c;
  }
  for (const [campo, , , opcoes] of contas) {
    if (!opcoes?.pai || !achados[opcoes.pai]) continue;
    const c = escolher(campo, achados[opcoes.pai].codigo);
    if (c) achados[campo] = c;
  }

  for (const [campo, pai, ] of somas || []) {
    const bloco = achados[pai];
    if (!bloco) continue;
    const dentro = somaveis.filter((s) => s.campo === campo && s.codigo.startsWith(`${bloco.codigo}.`));
    if (!dentro.length) continue;
    // Linha que é filha de outra que também casou já está somada no pai.
    const topo = dentro.filter((s) => !dentro.some((o) => o !== s && s.codigo.startsWith(`${o.codigo}.`)));
    const saidas = topo.filter((s) => s.valor <= 0);
    const positivas = topo.length - saidas.length;
    const d = (diagnostico[campo] ||= { demonstrativos: 0, linhas: 0, positivasIgnoradas: 0, exemplos: [] });
    d.positivasIgnoradas += positivas;
    if (positivas && d.exemplos.length < 6) d.exemplos.push(topo.find((s) => s.valor > 0).descricao);
    if (!saidas.length) continue;
    d.demonstrativos++;
    d.linhas += saidas.length;
    achados[campo] = {
      campo,
      codigo: bloco.codigo,
      prof: bloco.prof + 1,
      valor: saidas.reduce((t, s) => t + s.valor, 0),
      estimado: true,
    };
  }
  return achados;
}

/*
 * Linha fixa preenchida com zero não é zero: é a empresa que não abriu a conta.
 *
 * O plano padrão obriga a linha a existir, e muita companhia a entrega zerada.
 * Dos 6.635 períodos com "Atribuído a Sócios da Empresa Controladora" e "a Não
 * Controladores", 1.383 trazem as duas zeradas ao lado de um lucro que não é
 * zero (a Locaweb perdeu R$ 225 milhões em 2025 e atribuiu zero ao
 * controlador) e 197 não somam o lucro (a Americanas atribui +R$ 329 mi ao
 * controlador de um prejuízo de R$ 329 mi no 1T26). A Motiva publica resultado
 * financeiro de -R$ 3,1 bi com receitas e despesas financeiras zeradas, e é
 * um de 232 casos. Guardado assim, o P/L pelo lucro do controlador sairia
 * sobre lucro zero, ou com o sinal trocado.
 *
 * A regra é a identidade contábil, não palpite: as filhas têm de somar o pai
 * (tolerância de R$ 2 mil ou 0,1%, que é arredondamento de quem publica em
 * milhares). Não somando, as duas saem, e o campo vai para `descartados`.
 * Quem consome cai no lucro líquido, que é o que o contrato manda quando não
 * há lucro do controlador. Só se compara dentro da mesma janela: trimestre
 * isolado contra acumulado não fecha por construção.
 *
 * Na DVA a distribuição tem uma quarta linha (a parte dos não controladores
 * nos lucros retidos) que não é guardada, e várias empresas lançam a
 * retenção fora de "Lucros Retidos" (a Energisa, todo ano); a soma não serve
 * de teste ali. Só sai o que é inequívoco: DVA sem valor adicionado (arquivo
 * em branco, a mesma âncora do EBITDA) ou JCP, dividendos e retidos todos
 * zerados ao lado de um lucro que não é zero.
 *
 * Nem todo "não fecha" é linha em branco, e dois casos têm conserto pela
 * própria identidade, sem palpite:
 *
 * - **Sinal do minoritário invertido.** A Cyrela publica a parte dos não
 *   controladores com o sinal trocado: no 1T26, 296.776 ao controlador,
 *   -63.283 ao minoritário e 360.059 de lucro, e 296.776 + 63.283 fecha
 *   exatamente. No ano seguinte ela mesma corrige no comparativo (o 2T25 volta
 *   como +91.196). Descartando as duas, três dos quatro trimestres ficavam sem
 *   controlador, o lucro de doze meses caía no consolidado (R$ 2,40 bi contra
 *   R$ 2,04 bi do controlador, que é o que o Fundamentus mostra) e o P/L saía
 *   4,9 em vez de 5,7. Quando controlador MENOS minoritário fecha o lucro, o
 *   controlador fica e o minoritário é regravado como lucro menos controlador,
 *   e o período sai com o campo em `corrigidos`. Na base de 28/09/2026 são 31
 *   períodos de 15 companhias (Pettenati, Tecnisa, JHSF, ABC Brasil, Mitre...).
 * - **Pai zerado com as filhas abertas.** A CESP de 2022 entregou o lucro
 *   (3.11) zerado com R$ 2,4 bi atribuídos ao controlador e LAIR de R$ 2,8 bi.
 *   Ali o zero é do pai, e descartar as filhas deixava o lucro em zero. Lucro
 *   líquido exatamente zero com as partes abertas não é resultado, é linha
 *   que a companhia não preencheu.
 *
 * Custo entra na mesma régua: receita + custo = resultado bruto é a definição
 * do 3.03. A Vale de 2022 publicou o custo com sinal trocado (+124,2 bi contra
 * receita de 226,5 e bruto de 102,3), e ele é corrigido; custo que não fecha
 * nem assim sai.
 *
 * E receita zerada ao lado de lucro que não é zero é linha não aberta: BB
 * Seguridade, Bradespar e Caixa Seguridade entregam a receita da 3.01 zerada
 * todo período (o resultado delas é equivalência patrimonial), e o giro do
 * ativo saía 0,00 onde o Fundamentus mostra traço.
 *
 * Mais dois casos em que o erro está numa linha só e a identidade diz qual:
 *
 * - **O trimestre não fecha, o acumulado fecha.** O BTG do 2T26 publicou, na
 *   janela de três meses, 4.929,6 ao controlador e 234,4 ao minoritário contra
 *   5.137,1 de lucro (26,9 mi de diferença); no 6M, 9.663,3 + 409,0 = 10.072,3
 *   fecha, e o 1T também. O erro é só da linha de três meses do controlador.
 *   Descartando, o lucro de doze meses caía no consolidado (P/L 13,65 com aviso
 *   de minoritário) em vez do controlador (14,24). Quando o acumulado fecha, as
 *   três linhas passam a ser as acumuladas, com o vão delas, e a isolação de
 *   `_fundamentos.js` subtrai o trimestre anterior como faz com o DFC.
 * - **IR zerado com o lucro igual ao LAIR.** O Santander do 2T26 entregou a
 *   linha de IR zerada (no 3M e no 6M, com IR de -1,43 bi no 1T) e o lucro
 *   consolidado igual ao LAIR, 3.394,0; controlador 2.893,8 mais minoritário
 *   68,9 dão 2.962,7, e a DVA confirma: a remuneração dos capitais próprios do
 *   6M é o 1T mais 2.962,7, ao milhar. A identidade LAIR + IR = lucro fechava à
 *   toa, porque o IR é zero, e o descarte condenava os filhos certos (+3,1% no
 *   lucro de doze meses, IR efetivo de 0%). Aí o pai é que está errado: o lucro
 *   vira a soma das partes e o IR sai, porque zero ele não é.
 *
 * Todo descarte deixa o porquê em `motivosDescarte`, campo a campo.
 */
const DIVISOES = [
  ['lucroLiquido', ['lucroControladores', 'lucroNaoControladores']],
  ['resultadoFinanceiro', ['receitasFinanceiras', 'despesasFinanceiras']],
];
const DISTRIBUICAO = ['jcp', 'dividendos', 'lucrosRetidos'];
const RECEITAS = ['receita', 'resultadoIntermediacao', 'receitaIntermediacao', 'receitaSeguros'];
// R$ 2 mil ou 0,1%: arredondamento de quem publica em milhares.
const tolerancia = (x) => Math.max(2000, Math.abs(x) * 0.001);

const TRIO_DO_LUCRO = ['lucroLiquido', 'lucroControladores', 'lucroNaoControladores'];
// Grupos cujo comparativo PENÚLTIMO do ITR é o trimestre do ano anterior reapresentado (ver o laço principal).
const REAPRESENTAVEIS = new Set(['DRE', 'DVA', 'DFC_MI', 'DFC_MD']);
// O que se lê da individual de quem tem consolidado, por grupo.
const COMPLEMENTO = {
  DRE: ['lucroLiquido'],
  BPP: ['patrimonioLiquido'],
  DFC_MI: ['caixaFinanciamento', 'dividendosPagos'],
  DFC_MD: ['caixaFinanciamento', 'dividendosPagos'],
};

function descartarIncoerentes(p, vaos, diagnostico, { longo = {}, declaraIr = false } = {}) {
  const fora = [];
  const corrigidos = [];
  const motivos = {};
  const d = (diagnostico.descartes ||= {});
  const c = (diagnostico.correcoes ||= {});
  const tirar = (campos, motivo) => {
    for (const k of campos) { delete p[k]; delete vaos[k]; fora.push(k); motivos[k] = motivo; }
    d[motivo] = (d[motivo] || 0) + 1;
  };
  // `motivo` nulo: a correção é parte de outra já contada no diagnóstico (período, não linha).
  const corrigir = (campo, valor, motivo) => {
    p[campo] = valor;
    corrigidos.push(campo);
    if (motivo) c[motivo] = (c[motivo] || 0) + 1;
  };
  // Só se compara dentro da mesma janela: trimestre isolado contra acumulado não fecha.
  const mesmaJanela = (campos) => campos.every((k) => vaos[k] === vaos[campos[0]]);
  const temTodos = (campos) => campos.every((k) => Number.isFinite(p[k]));

  for (const [pai, filhos] of DIVISOES) {
    if (!temTodos([pai, ...filhos]) || !mesmaJanela([pai, ...filhos])) continue;
    const [a, b] = filhos;
    const tol = tolerancia(p[pai]);
    if (Math.abs(p[a] + p[b] - p[pai]) <= tol) continue;
    if (pai === 'lucroLiquido' && p[a] !== 0 && p[b] !== 0 && Math.abs(p[a] - p[b] - p[pai]) <= tol) {
      corrigir(b, p[pai] - p[a], 'sinal do lucro dos não controladores invertido');
      continue;
    }
    if (p[pai] === 0 && filhos.some((k) => p[k] !== 0)) {
      tirar([pai], `${pai} zerado com ${filhos.join(' e ')} abertos`);
      continue;
    }
    if (pai === 'lucroLiquido') {
      // O acumulado do mesmo ITR fecha: as três linhas passam a ser as dele.
      const acumulado = TRIO_DO_LUCRO.map((k) => longo[k]);
      const [l, lc, ln] = acumulado;
      if (acumulado.every((x) => x && Number.isFinite(x.valor) && x.vao === l.vao) && l.vao > vaos.lucroLiquido
        && Math.abs(lc.valor + ln.valor - l.valor) <= tolerancia(l.valor)) {
        TRIO_DO_LUCRO.forEach((k, i) => {
          corrigir(k, acumulado[i].valor, i ? null : 'trimestre de controlador e minoritário não fecha; o acumulado fecha e vale');
          vaos[k] = acumulado[i].vao;
        });
        continue;
      }
      /*
       * IR zerado e lucro igual ao LAIR: o pai é que está errado. Só com as duas
       * partes abertas (linha em branco é o caso comum, e somá-la zeraria o
       * lucro: a primeira versão desta regra pegou 105 períodos, quase todos
       * assim, a Azul e a Refinaria de Manguinhos entre eles), no mesmo sinal do LAIR, com
       * o imposto implícito de no máximo metade do LAIR e em empresa que declara
       * IR na maioria dos períodos: quem de fato não paga IR (prejuízo fiscal,
       * holding) tem lucro igual ao LAIR de verdade.
       */
      const soma = p[a] + p[b];
      const lair = p.lucroAntesIr;
      if (declaraIr && p.irCsll === 0 && Number.isFinite(lair) && p[a] !== 0 && p[b] !== 0
        && mesmaJanela(['lucroLiquido', 'lucroAntesIr', 'irCsll']) && Math.abs(lair - p.lucroLiquido) <= tol
        && Math.sign(soma) === Math.sign(lair) && Math.abs(soma - lair) <= 0.5 * Math.abs(lair)) {
        corrigir('lucroLiquido', p[a] + p[b], 'IR zerado e lucro igual ao LAIR: o lucro é controlador mais minoritário');
        tirar(['irCsll'], 'IR entregue zerado com o lucro igual ao LAIR: o imposto do período não foi preenchido');
        continue;
      }
    }
    tirar(filhos, `${filhos.join('+')} não somam ${pai}`);
  }

  // O lucro de referência sobrevive ao pai zerado: o do controlador fica quando o consolidado sai.
  const lucro = Number.isFinite(p.lucroLiquido) ? p.lucroLiquido : p.lucroControladores;
  const temLucro = Number.isFinite(lucro) && lucro !== 0;

  // Antes do custo: com a receita em branco, a identidade do 3.03 condenaria o custo, que está certo.
  for (const k of RECEITAS) {
    if (p[k] === 0 && temLucro) tirar([k], 'receita zerada ao lado de lucro');
  }

  // Custo: receita + custo = resultado bruto (3.01 + 3.02 = 3.03 no plano industrial).
  if (temTodos(['receita', 'custo', 'lucroBruto']) && mesmaJanela(['receita', 'custo', 'lucroBruto'])) {
    const tol = tolerancia(p.receita);
    if (Math.abs(p.receita + p.custo - p.lucroBruto) > tol) {
      if (p.custo !== 0 && Math.abs(p.receita - p.custo - p.lucroBruto) <= tol) corrigir('custo', p.lucroBruto - p.receita, 'custo com sinal trocado');
      else tirar(['custo'], 'custo não fecha receita menos resultado bruto');
    }
  }

  if (DISTRIBUICAO.some((k) => Number.isFinite(p[k]))) {
    // Aqui a janela pode diferir (no ITR a DVA vem acumulada e o lucro isolado), e não
    // importa: lucro de três meses diferente de zero com o acumulado zerado não acontece.
    const zerada = DISTRIBUICAO.every((k) => p[k] === 0) && temLucro;
    if (!p.valorAdicionado) tirar(DISTRIBUICAO.filter((k) => k in p), 'DVA sem valor adicionado');
    else if (zerada) tirar(DISTRIBUICAO, 'DVA com distribuição zerada');
  }
  return { fora, corrigidos, motivos };
}

/*
 * O trimestre reapresentado entra no ano cuja DFP não fecha com os ITRs originais.
 *
 * A CVM não publica o 4T: ele é a DFP menos os três ITRs (`_fundamentos.js`).
 * Quando a DFP muda de perímetro, essa conta mistura dois perímetros. A Motiva
 * vendeu os aeroportos no 4T25, a DFP tira o negócio do ano inteiro (R$ 357 mi
 * em operação descontinuada) e os ITRs originais o têm dentro: o 4T25 saía com
 * receita de R$ 3,2 bi e EBIT de R$ 0,6 bi, contra 6,3 e 3,1 no 3T. A Vamos de
 * 2024 saía com receita de -R$ 885 mi no 4T, e o BTG de 2024 (que trocou a
 * apresentação da intermediação entre o ITR e a DFP) com -R$ 2,6 bi.
 *
 * O ITR do ano seguinte traz o trimestre do ano anterior REAPRESENTADO no
 * perímetro novo, e é ele que faz a conta fechar. Mas ele não substitui o
 * original sempre, porque às vezes vem pior (a BRF e a FASA, ver o laço
 * principal). Só no ano em que há sinal de perímetro trocado: receita do 4T
 * negativa com a do ano positiva, custo do 4T positivo, ou a DFP com resultado
 * de operação descontinuada material (2% do lucro, 0,5% da receita, ou R$ 1 mi)
 * que os ITRs originais não mostram (menos da metade dele no 9M). Nesse ano,
 * todo trimestre que tem o reapresentado passa a usá-lo, e sai marcado com
 * `reapresentado`. O que ainda não tem (o 3T25 só se reapresenta no ITR do
 * 3T26) fica original, e o 4T avisa (`_fundamentos.js`).
 *
 * O lucro líquido não muda com a reapresentação do IFRS 5 (só a linha em que
 * ele aparece), então a comparação com a individual continua pelo original.
 */
const RECEITAS_DA_TELA = ['receita', 'resultadoIntermediacao', 'receitaIntermediacao', 'receitaSeguros'];

const mesesEntre = (de, ate) => (Number(ate.slice(0, 4)) * 12 + Number(ate.slice(5, 7))) - (Number(de.slice(0, 4)) * 12 + Number(de.slice(5, 7)));

/** Acumulado dos trimestres do ano pelo vão de cada um: 3 meses soma, acumulado desde o início substitui. */
function acumuladoDoAno(trimestres, campo) {
  let total = 0;
  for (let k = 0; k < trimestres.length; k++) {
    const q = trimestres[k];
    const v = q[campo];
    const vao = q.meses?.[campo];
    if (!Number.isFinite(v)) return null;
    if (vao === 3 * (k + 1)) total = v;
    else if (vao === 3) total += v;
    else return null;
  }
  return total;
}

function descontinuadaMaterial(ano) {
  const d = Math.abs(ano.resultadoDescontinuado || 0);
  if (!d) return false;
  const receita = RECEITAS_DA_TELA.map((c) => ano[c]).find(Number.isFinite);
  return d >= Math.max(1e6, 0.02 * Math.abs(ano.lucroLiquido || 0)) || (Number.isFinite(receita) && d >= 0.005 * Math.abs(receita));
}

function sinaisDePerimetro(ano, tri) {
  const sinais = [];
  const receitaDe = RECEITAS_DA_TELA.find((c) => Number.isFinite(ano[c]));
  const nove = (campo) => acumuladoDoAno(tri, campo);
  if (receitaDe && ano[receitaDe] > 0 && ano[receitaDe] - (nove(receitaDe) ?? ano[receitaDe]) < 0) sinais.push('receita do 4T negativa com a do ano positiva');
  if (ano.custo < 0 && ano.custo - (nove('custo') ?? ano.custo) > 0) sinais.push('custo do 4T positivo');
  if (descontinuadaMaterial(ano) && Math.abs(nove('resultadoDescontinuado') ?? 0) < 0.5 * Math.abs(ano.resultadoDescontinuado)) {
    sinais.push('operação descontinuada na DFP que os ITRs originais não mostram');
  }
  return sinais;
}

function aplicarReapresentados(periodos, diagnostico) {
  const lista = [...periodos.values()];
  const itrs = lista.filter((p) => p.tipo === 'ITR').sort((a, b) => (a.fim < b.fim ? -1 : 1));
  const adotados = (diagnostico.reapresentadosAdotados ||= {});
  for (const ano of lista) {
    if (ano.tipo !== 'DFP' || (ano.meses.lucroLiquido ?? ano.meses.receita) !== 12) continue;
    const tri = itrs.filter((q) => q.fim < ano.fim && mesesEntre(q.fim, ano.fim) < 12);
    if (tri.length !== 3 || !tri.some((q) => q.reap)) continue;
    const sinais = sinaisDePerimetro(ano, tri);
    if (!sinais.length) continue;
    for (const q of tri) {
      const r = q.reap;
      if (!r) continue;
      for (const campo of Object.keys(r.meses)) {
        q[campo] = r[campo];
        q.meses[campo] = r.meses[campo];
        q.fundo[campo] = r.fundo[campo];
        if (r.estimados.has(campo)) q.estimados.add(campo); else q.estimados.delete(campo);
      }
      if (r.dividendoDaControladora) q.dividendoDaControladora = r.dividendoDaControladora;
      if (r.longo) q.longo = { ...(q.longo || {}), ...r.longo };
      if (r.escalaCorrigida) q.escalaCorrigida = true;
      q.reapresentado = true;
    }
    for (const s of sinais) adotados[s] = (adotados[s] || 0) + 1;
  }
}

/*
 * Uma fonte de dividendo pago por exercício.
 *
 * O Santander abriu o DFC individual no 1T25 e na DFP e não o abriu no 6M nem
 * no 9M, e aí fica o consolidado. A isolação exige a mesma fonte em todo o
 * exercício (`_fundamentos.js`) e anula o que misturar; sem mais nada, o 2T, o
 * 3T e o 4T de 2025 do Santander ficavam sem dividendo pago. Quando todos os
 * períodos do exercício têm o consolidado, o exercício inteiro passa para ele,
 * com a origem declarada: perde-se a precisão da controladora (o que as
 * controladas pagam aos sócios delas), mas o banco, onde a diferença é pequena,
 * não fica sem a série. Faltando o consolidado em algum, fica como está e a
 * isolação anula com o porquê.
 */
function unificarFonteDoDividendo(registros, internos, diagnostico) {
  const dfps = registros.filter((r) => r.tipo === 'DFP');
  const mesDoExercicio = dfps.length ? Number(dfps[dfps.length - 1].fim.slice(5, 7)) : 12;
  const exercicio = (fim) => {
    const ano = Number(fim.slice(0, 4));
    return Number(fim.slice(5, 7)) <= mesDoExercicio ? ano : ano + 1;
  };
  const grupos = new Map();
  registros.forEach((r, i) => {
    if (!r.fontes?.dividendosPagos) return;
    const k = exercicio(r.fim);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(i);
  });
  for (const indices of grupos.values()) {
    const fontes = new Set(indices.map((i) => registros[i].fontes.dividendosPagos));
    if (fontes.size < 2 || !indices.every((i) => internos[i].dividendoConsolidado)) continue;
    for (const i of indices) {
      const r = registros[i];
      const c = internos[i].dividendoConsolidado;
      r.dividendosPagos = c.valor;
      if (c.vao != null) r.vaos.dividendosPagos = c.vao;
      r.fontes = { ...r.fontes, dividendosPagos: 'consolidado' };
      r.origens = { ...(r.origens || {}), dividendosPagos: 'DFC consolidado: a controladora não abriu o DFC em todo o exercício' };
    }
    diagnostico.dividendoUnificado = (diagnostico.dividendoUnificado || 0) + 1;
  }
}

/*
 * Lucro do controlador pela demonstração INDIVIDUAL, quando o consolidado o entrega em branco.
 *
 * A Klabin entrega "Atribuído a Sócios da Empresa Controladora" zerado no 3T25,
 * na DFP de 2025 e no 2T26, e o descarte está certo; mas a DRE individual traz o
 * mesmo número, porque pelo ICPC 09 o lucro da controladora na individual é o
 * lucro atribuído aos controladores no consolidado (1T25: 401,2 = 401,2; 2T25:
 * 572,1 = 572,1). Sem isso o P/L da Klabin saía a 42 vezes o lucro consolidado,
 * contra 127 no perímetro do acionista.
 *
 * A troca só vale depois de a própria empresa provar a igualdade: nos períodos
 * em que as duas linhas existem e o controlador consolidado fecha a identidade,
 * a individual tem de bater em todos (tolerância de 0,5% ou R$ 10 mil) e em pelo
 * menos dois. Banco não passa, e é de propósito: a individual dele é BRGAAP e a
 * consolidada é IFRS, e os dois lucros divergem (o Banco do Brasil em 18%). O
 * período preenchido sai em `corrigidos`, com a origem em `origens`.
 */
const bateCom = (a, b) => Math.abs(a - b) <= Math.max(1e4, 0.005 * Math.abs(b));

function controladorPelaIndividual(registros, internos, diagnostico) {
  let iguais = 0;
  let diferentes = 0;
  registros.forEach((r, i) => {
    const ind = internos[i].lucroIndividual?.[r.vaos.lucroControladores];
    if (!Number.isFinite(r.lucroControladores) || r.consolidado === false || !ind) return;
    if ((r.corrigidos || []).includes('lucroControladores')) return;
    if (bateCom(ind.valor, r.lucroControladores)) iguais++; else diferentes++;
  });
  if (iguais < 2 || diferentes) return;
  registros.forEach((r, i) => {
    if (Number.isFinite(r.lucroControladores) || !Number.isFinite(r.lucroLiquido) || r.consolidado === false) return;
    const ind = internos[i].lucroIndividual?.[r.vaos.lucroLiquido];
    if (!ind) return;
    r.lucroControladores = ind.valor;
    r.lucroNaoControladores = r.lucroLiquido - ind.valor;
    r.vaos.lucroControladores = r.vaos.lucroLiquido;
    r.vaos.lucroNaoControladores = r.vaos.lucroLiquido;
    r.corrigidos = [...new Set([...(r.corrigidos || []), 'lucroControladores', 'lucroNaoControladores'])];
    r.origens = { ...(r.origens || {}), lucroControladores: 'DRE individual (lucro da controladora)', lucroNaoControladores: 'lucro consolidado menos o da controladora' };
    if (r.descartados) {
      r.descartados = r.descartados.filter((k) => k !== 'lucroControladores' && k !== 'lucroNaoControladores');
      if (!r.descartados.length) delete r.descartados;
    }
    if (r.motivosDescarte) {
      delete r.motivosDescarte.lucroControladores;
      delete r.motivosDescarte.lucroNaoControladores;
      if (!Object.keys(r.motivosDescarte).length) delete r.motivosDescarte;
    }
    diagnostico.controladorIndividual = (diagnostico.controladorIndividual || 0) + 1;
  });
}

async function principal() {
  let catalogo;
  try { catalogo = JSON.parse(fs.readFileSync(CATALOGO, 'utf8')); } catch {
    console.error('\n  Falta cache/empresas-b3.json. Rode `npm run empresas` antes.\n');
    process.exit(1);
  }

  // CNPJ -> lista de prefixos de ticker. Uma empresa pode ter ON e PN.
  const porCnpj = new Map();
  for (const e of catalogo.empresas) {
    if (!e.cnpj) continue;
    const c = chaveCnpj(e.cnpj);
    if (!porCnpj.has(c)) porCnpj.set(c, []);
    porCnpj.get(c).push({ prefixo: e.prefixo, razao: e.razao, codeCVM: e.codeCVM });
  }

  console.log('');
  console.log(`  Demonstrações da CVM: DFP ${DFP_DESDE} a ${ANO_FIM}, ITR ${ITR_DESDE} a ${ANO_FIM}`);
  console.log('');

  fs.mkdirSync(CACHE, { recursive: true });
  const empresas = new Map();   // cnpj -> { prefixos, razao, periodos: Map }
  const diagnostico = {};

  // Baixa tudo antes de ler: a escala de um documento é conferida contra os dos anos vizinhos.
  const arquivos = [];
  for (let ano = Math.min(DFP_DESDE, ITR_DESDE); ano <= ANO_FIM; ano++) {
    for (const doc of ['DFP', 'ITR']) {
      if (ano < (doc === 'DFP' ? DFP_DESDE : ITR_DESDE)) continue;
      const arquivo = path.join(CACHE, `cvm_${doc.toLowerCase()}_${ano}.zip`);
      const url = `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/${doc}/DADOS/${doc.toLowerCase()}_cia_aberta_${ano}.zip`;
      // Ano fechado há mais de um ano não muda mais; só os dois últimos são renovados.
      const zip = await baixar(url, arquivo, ano >= ANO_CORRENTE - 1);
      if (zip) arquivos.push({ ano, doc, zip });
    }
  }

  const ativosPorDocumento = new Map();
  for (const { ano, doc, zip } of arquivos) lerAtivosParaEscala(fs.readFileSync(zip), doc, ano, porCnpj, ativosPorDocumento);
  const reescala = escalasTrocadas(ativosPorDocumento);
  diagnostico.reescalados = [...reescala.keys()].map((k) => {
    const [cnpj, doc, refer] = k.split('|');
    return `${porCnpj.get(cnpj)?.[0]?.prefixo || cnpj} ${doc} ${refer}`;
  });

  for (const { ano, doc, zip } of arquivos) {
    const bruto = fs.readFileSync(zip);

    /*
     * Consolidado primeiro; individual só para quem não tem consolidado.
     *
     * A Taesa não aparece em nenhum arquivo `_con_`: como boa parte das
     * holdings de participação, ela publica apenas a demonstração
     * individual. Sem esta segunda passada a empresa simplesmente não existe
     * na tela, o que é pior do que existir com o número individual
     * carimbado. Quem tem consolidado nunca é sobrescrito pelo individual.
     *
     * A marca vale para ESTE documento, não para sempre. Ela era uma só
     * para a rodada inteira, e quem publicou consolidado uma vez e depois
     * passou a publicar só a individual sumia dali em diante: o Paraná
     * Banco teve consolidado no ITR de 2021 e ficou sem nenhum período de
     * 2022 a 2026, sem aviso. Cada período continua carimbado com a forma.
     *
     * Consolidado ENTREGUE ZERADO não é consolidado. A TIM publicou o
     * consolidado inteiro em zero na DFP de 2024 e de 2025 e nos ITR de
     * 2024 (DRE, balanço, DFC e DVA), com o individual preenchido: receita de
     * R$ 26,6 bi em 2025. Como o consolidado vencia, a base guardava ativo,
     * receita e lucro zero, o 4T25 derivado saía com receita de -R$ 19,7 bi
     * (zero menos nove meses do individual) e o P/L da TIMS3 com 3.255 vezes,
     * que ainda puxava a mediana de Telecomunicações de 14,6 para 21,2. Por
     * isso a marca é por empresa E data final, e só entra quando o
     * demonstrativo consolidado tem algum valor diferente de zero em QUALQUER
     * linha (não só nas que o coletor lê): zerado, ele fica de fora e o
     * individual preenche aquele período, carimbado como individual.
     */
    const comConsolidado = new Set();
    for (const [grupo, contas] of Object.entries(CONTAS)) {
     const somas = SOMAS[grupo] || [];
     for (const forma of ['con', 'ind']) {
      const nomeInterno = `${doc.toLowerCase()}_cia_aberta_${grupo}_${forma}_${ano}.csv`;
      const csv = lerDoZip(bruto, nomeInterno);
      if (!csv) continue;

      // Demonstrativos na ordem em que aparecem: empresa + período + janela + versão.
      const demonstrativos = new Map();
      for (const l of linhas(csv)) {
        /*
         * "ÚLTIMO" é o exercício do documento; "PENÚLTIMO" é o comparativo do
         * ano anterior. Na DFP e no balanço o comparativo fica de fora: o
         * balanço PENÚLTIMO do ITR é o de 31/12, que já veio da DFP, e a DFP
         * anterior reapresentada pela seguinte mudaria o ano sem mudar os
         * trimestres dele.
         *
         * Mas o fluxo PENÚLTIMO do ITR é o mesmo trimestre do ano anterior
         * REAPRESENTADO no perímetro atual, e é isso que faz o 4T fechar. A
         * Motiva vendeu os aeroportos no 4T25: a DFP de 2025 tira o negócio da
         * receita do ano inteiro, os ITRs de 2025 o têm dentro, e o 4T derivado
         * (DFP menos três ITRs) saía com receita de R$ 3,2 bi contra 6,3 no 3T.
         * O ITR do 2T26 traz o 6M25 reapresentado (receita de 7.931 contra 9.258
         * no original), no mesmo perímetro da DFP. A Vamos (DFP de 2024) e a
         * Equatorial e a Totvs (2025) são o mesmo caso, e o BTG de 2024 trocou a
         * apresentação da receita entre o ITR e a DFP. O reapresentado vence o
         * original (ver `rank`), mas só SUBSTITUI: não cria período que a base
         * não tinha, nem troca a forma (consolidado por individual).
         */
        const reapresentado = l.ORDEM_EXERC === 'PENÚLTIMO' && doc === 'ITR' && REAPRESENTAVEIS.has(grupo);
        // `--so-anterior`: o comparativo da primeira DFP é o exercício anterior a ela, que nenhum outro arquivo traz.
        const anterior = SO_ANTERIOR && doc === 'DFP' && ano === DFP_DESDE && l.ORDEM_EXERC === 'PENÚLTIMO';
        if (l.ORDEM_EXERC !== 'ÚLTIMO' && !reapresentado && !anterior) continue;
        // Na DVA só vale a linha do plano padrão; o resto é texto livre da empresa.
        if (grupo === 'DVA' && l.ST_CONTA_FIXA !== 'S') continue;
        const cnpj = chaveCnpj(l.CNPJ_CIA);
        if (!porCnpj.has(cnpj)) continue;   // companhia aberta que não é listada na B3
        /*
         * Com consolidado, o individual só serve de COMPLEMENTO: o DFC da
         * controladora é o que ela pagou aos PRÓPRIOS acionistas (ver
         * `dividendoDaControladora` abaixo), o lucro individual é o do
         * controlador (ver `controladorPelaIndividual`) e o patrimônio
         * individual é o que o banco publica no RI em BRGAAP. O resto do
         * individual é ignorado.
         */
        const soComplemento = forma === 'ind' && comConsolidado.has(`${cnpj}|${l.DT_FIM_EXERC}`);
        if (soComplemento && !COMPLEMENTO[grupo]) continue;

        const fatorEscala = reescala.get(`${cnpj}|${doc}|${l.DT_REFER}|${l.VERSAO}`) || 1;
        const escala = (ESCALA[l.ESCALA_MOEDA] ?? 1) * fatorEscala;
        const valor = Number(l.VL_CONTA) * escala;
        if (!Number.isFinite(valor)) continue;

        const chave = `${cnpj}|${l.DT_REFER}|${l.DT_FIM_EXERC}|${l.DT_INI_EXERC || ''}|${l.VERSAO}|${reapresentado ? 'R' : ''}`;
        let dem = demonstrativos.get(chave);
        if (!dem) {
          const versao = Number(l.VERSAO) || 1;
          dem = {
            cnpj, fim: l.DT_FIM_EXERC, inicio: l.DT_INI_EXERC || null,
            versao, candidatos: [], somaveis: [], somaAbs: 0, soComplemento, reapresentado,
            // Documento posterior vence: o comparativo reapresentado passa na frente de qualquer versão do original.
            rank: (reapresentado ? 1000 : 0) + versao,
            reescalado: fatorEscala !== 1,
          };
          demonstrativos.set(chave, dem);
        }
        dem.somaAbs += Math.abs(valor);

        const descricao = (l.DS_CONTA || '').trim();
        const codigo = String(l.CD_CONTA || '');
        if (soComplemento) (dem.codigos ||= []).push(codigo);
        const achado = contas.find(([, teste, prefixo]) => teste.test(descricao)
          && (!prefixo || codigo.startsWith(prefixo)));
        // A soma olha só texto livre de terceiro nível para baixo (6.02.01...).
        const livre = !achado && somas.length && codigo.split('.').length >= 3 ? normalizar(descricao) : null;
        const somavel = livre ? somas.find(([, , teste]) => teste(livre)) : null;
        if (!achado && !somavel) continue;
        if (soComplemento && !COMPLEMENTO[grupo].includes(achado?.[0] ?? somavel?.[0])) continue;

        const prof = codigo.split('.').length;
        if (achado) dem.candidatos.push({ campo: achado[0], codigo, prof, valor });
        else dem.somaveis.push({ campo: somavel[0], codigo, prof, valor, descricao });
      }

      const consolidadosDaVez = [];
      for (const dem of demonstrativos.values()) {
        if (forma === 'con' && dem.somaAbs === 0) {
          if (!dem.reapresentado) diagnostico.consolidadoZerado = (diagnostico.consolidadoZerado || 0) + 1;
          continue;
        }
        // O individual lido como complemento tem diagnóstico à parte, senão as somas contariam duas vezes.
        const achados = resolverDemonstrativo(dem.candidatos, dem.somaveis, contas, somas,
          dem.soComplemento ? (diagnostico.individual ||= {}) : dem.reapresentado ? (diagnostico.reapresentados ||= {}) : diagnostico);
        if (!Object.keys(achados).length) continue;
        if (forma === 'con') consolidadosDaVez.push(`${dem.cnpj}|${dem.fim}`);
        const alvo = porCnpj.get(dem.cnpj);
        /*
         * A chave do período é a data FINAL do exercício mais o tipo.
         *
         * A DRE é acumulada no ano (DT_INI a DT_FIM), o balanço é uma foto na
         * data. Guardar os dois na mesma chave só funciona porque cada campo
         * vem de um grupo diferente e nenhum sobrescreve o outro.
         */
        const chave = `${dem.fim}|${doc}`;
        // O reapresentado só substitui: trimestre que a base não tinha não nasce do comparativo.
        if (dem.reapresentado && !empresas.get(dem.cnpj)?.periodos.has(chave)) continue;

        if (!empresas.has(dem.cnpj)) {
          empresas.set(dem.cnpj, {
            cnpj: dem.cnpj,
            razao: alvo[0].razao,
            codeCVM: alvo[0].codeCVM,
            prefixos: alvo.map((a) => a.prefixo),
            periodos: new Map(),
          });
        }
        const emp = empresas.get(dem.cnpj);

        if (!emp.periodos.has(chave)) {
          emp.periodos.set(chave, {
            fim: dem.fim,
            inicio: dem.inicio,
            tipo: doc,
            versao: dem.versao,
            rank: dem.rank,
            meses: {},
            fundo: {},
            estimados: new Set(),
          });
        }
        const original = emp.periodos.get(chave);
        // Consolidado reapresentado não entra em período que ficou com a individual (a TIM de 2024), nem o inverso.
        if (dem.reapresentado && !dem.soComplemento && original.consolidado !== undefined && original.consolidado !== (forma === 'con')) continue;
        /*
         * O comparativo reapresentado fica À PARTE, com a mesma estrutura do
         * período, e só substitui o original no ano cuja DFP não fecha com os
         * ITRs originais (ver `aplicarReapresentados`). Usá-lo sempre trocava
         * 4% dos trimestres, e parte deles para pior: a BRF entregou o 3T24
         * reapresentado (no ITR do 3T25) com IR zerado e o lucro igual ao LAIR,
         * e a FASA, com a receita e a depreciação em branco.
         */
        const p = dem.reapresentado ? (original.reap ||= { meses: {}, fundo: {}, estimados: new Set(), rank: 0 }) : original;

        /*
         * O ITR traz o trimestre E o acumulado do ano, na mesma data final.
         *
         * No 2T26 a Petrobras aparece duas vezes: 01/01 a 30/06 com R$ 293,2
         * bi e 01/04 a 30/06 com R$ 169,5 bi. Chaveando só pela data final as
         * duas colidiam e ficava a última lida, por acaso. Aqui vence sempre
         * a janela mais CURTA, que é o trimestre isolado; é o que dá para
         * comparar com o trimestre anterior. Conta de balanço não tem data
         * inicial e não entra nessa disputa.
         */
        const vao = dem.inicio
          ? Math.round((new Date(dem.fim) - new Date(dem.inicio)) / 2629800000)
          : null;
        const rankNovo = dem.rank;

        if (dem.soComplemento) {
          if (grupo === 'DRE') {
            // O lucro da individual guardado por janela: é comparado com o controlador da MESMA janela.
            // Reapresentação (IFRS 5) muda a receita e o EBIT, não o lucro: vale o original.
            const lucro = achados.lucroLiquido;
            if (!lucro || vao === null || dem.reapresentado) continue;
            const atual = (p.lucroIndividual ||= {})[vao];
            if (!atual || rankNovo >= atual.rank) p.lucroIndividual[vao] = { valor: lucro.valor, rank: rankNovo };
            continue;
          }
          if (grupo === 'BPP') {
            const pl = achados.patrimonioLiquido;
            if (pl && (!p.patrimonioIndividual || rankNovo >= p.patrimonioIndividual.rank)) p.patrimonioIndividual = { valor: pl.valor, rank: rankNovo };
            continue;
          }
          /*
           * Sem o bloco de financiamento no individual, ou com ele sem nenhuma
           * linha aberta (a Ourofino de 2025 entrega só o total do 6.03), não
           * há o que dizer, e o consolidado fica como está.
           */
          const bloco = achados.caixaFinanciamento;
          if (!bloco || !dem.codigos.some((k) => k.startsWith(`${bloco.codigo}.`))) continue;
          const atual = p.dividendoDaControladora;
          if (!atual || rankNovo > atual.rank || (rankNovo === atual.rank && vao !== null && vao <= atual.vao)) {
            p.dividendoDaControladora = { valor: achados.dividendosPagos?.valor ?? null, rank: rankNovo, vao };
          }
          continue;
        }

        for (const [campo, a] of Object.entries(achados)) {
          // A janela mais LONGA do trio do lucro fica guardada à parte (ver `descartarIncoerentes`).
          if (TRIO_DO_LUCRO.includes(campo) && vao !== null) {
            const l = (p.longo ||= {})[campo];
            if (!l || rankNovo > l.rank || (rankNovo === l.rank && vao > l.vao)) p.longo[campo] = { valor: a.valor, vao, rank: rankNovo };
          }
          const anterior = p.meses[campo];
          // Entre duas linhas com a mesma descrição, a mais rasa é o bloco.
          const rasoDemais = p.fundo[campo] !== undefined && a.prof > p.fundo[campo];
          const substitui = !rasoDemais && (rankNovo > p.rank
            || anterior === undefined
            || vao === null
            || (anterior !== null && vao <= anterior));

          if (rankNovo >= p.rank && substitui) {
            p.rank = Math.max(p.rank, rankNovo);
            // `versao` sai no registro como antes: a maior versão do documento original.
            if (!dem.reapresentado) p.versao = Math.max(p.versao, dem.versao);
            /*
             * Depreciação sempre negativa, como a DVA a publica (é retenção).
             *
             * A PRIO entregou o 1T23 com +302,9 e o 6M com -845,3: isolado por
             * subtração, o 2T saía -1.148,3 em vez de -542,4. O `Math.abs` do
             * EBITDA escondia isso, somando o número errado como se fosse
             * depreciação. Com o sinal normalizado aqui, o que sair positivo
             * depois de isolar é erro de verdade (a Rumo tem o 9M25 maior em
             * módulo que a DFP, e o 4T derivado sai positivo) e vira nulo em
             * `consultarFundamentos`.
             */
            p[campo] = campo === 'depreciacaoAmortizacao' ? -Math.abs(a.valor) : a.valor;
            p.meses[campo] = vao;
            p.fundo[campo] = a.prof;
            if (a.estimado) p.estimados.add(campo);
            p.consolidado = forma === 'con';
            if (dem.reescalado) p.escalaCorrigida = true;
            // O plano se revela pela linha de receita que a empresa usa.
            if (campo === 'receitaIntermediacao') p.plano = 'financeiro';
            else if (campo === 'receitaSeguros') p.plano = 'seguros';
            else if (campo === 'receita') p.plano = 'industrial';
          }
        }
      }
      // Só depois de resolver: a marca depende de o demonstrativo inteiro não ser zero.
      for (const k of consolidadosDaVez) comConsolidado.add(k);
     }
    }
    process.stdout.write(`\r  ${doc} ${ano}: ${empresas.size} empresas acumuladas          \n`);
  }
  process.stdout.write('\n');

  const saida = {};
  let periodos = 0;
  const listas = [];
  for (const emp of empresas.values()) {
    aplicarReapresentados(emp.periodos, diagnostico);
    const internos = [];
    // Empresa que declara IR diferente de zero na maioria dos períodos: nela, IR zerado é linha não preenchida.
    const comIr = [...emp.periodos.values()].filter((p) => Number.isFinite(p.irCsll));
    const declaraIr = comIr.filter((p) => p.irCsll !== 0).length > comIr.length / 2;
    const lista = [...emp.periodos.values()]
      .sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : 0))
      .map((p) => {
        // Internos do coletor: saem do registro e ficam à mão para as passadas por empresa.
        const { meses, fundo, estimados, rank, longo, lucroIndividual, patrimonioIndividual, escalaCorrigida, reap, ...resto } = p;
        // O dividendo do consolidado, antes de a controladora tomar o lugar dele (ver `unificarFonteDoDividendo`).
        internos.push({
          lucroIndividual,
          dividendoConsolidado: Number.isFinite(resto.dividendosPagos) ? { valor: resto.dividendosPagos, vao: meses.dividendosPagos } : null,
        });
        /*
         * O vão vai por CAMPO, não um só para o período.
         *
         * Na ITR a DRE é publicada com o trimestre isolado e a DVA só com o
         * acumulado do ano: no 2T26 a Petrobras traz EBIT de três meses e
         * depreciação de seis. Um vão único para o período esconderia isso, e
         * o EBITDA de doze meses saía 349,6 bi contra os 230,0 do ano fechado.
         * Conta de balanço tem vão nulo e fica de fora, que é peso sem uso.
         */
        const { dividendoDaControladora: controladora, ...demais } = resto;
        /*
         * Dividendo pago é o da CONTROLADORA, do DFC individual, quando ele existe.
         *
         * Quando a companhia escreve uma linha só, o consolidado soma o que as
         * controladas pagam aos sócios DELAS: a Metalúrgica Gerdau saía com
         * R$ 1,25 bi pagos em 2025 contra R$ 397 mi pagos aos acionistas da
         * Metalúrgica (o resto é a Gerdau pagando aos outros acionistas da
         * Gerdau); a Equatorial com o dobro, a Alupar com o triplo. São 31
         * empresas com diferença acima de 15% e de R$ 50 mi. Por definição, o
         * que a companhia pagou a quem tem a ação dela está no DFC dela. DFC
         * individual com o bloco de financiamento e sem linha de dividendo deixa
         * o campo nulo: "não pagou" e "escreveu de um jeito que o coletor não
         * lê" não se distinguem, e o consolidado já se sabe que não serve. A
         * exceção é o consolidado dizer zero com todas as letras ("Dividendos
         * distribuídos: 0", PRIO): se o grupo não pagou, a controladora também não.
         *
         * A fonte vai no período (`fontes.dividendosPagos`), porque ela pode
         * mudar entre ITRs do mesmo ano: o Santander abriu o 6.03 individual no
         * 1T25 e na DFP e não o abriu no 6M nem no 9M, e o 2T25 isolado era o
         * consolidado do 6M menos o individual do 1T, conta de duas bases. A
         * isolação e o 4T exigem a mesma fonte (`_fundamentos.js`).
         */
        let fonteDoDividendo = null;
        if (controladora) {
          if (Number.isFinite(controladora.valor)) {
            demais.dividendosPagos = controladora.valor;
            meses.dividendosPagos = controladora.vao;
            estimados.add('dividendosPagos');
            fonteDoDividendo = 'controladora';
          } else if (demais.dividendosPagos !== 0) {
            delete demais.dividendosPagos;
            delete meses.dividendosPagos;
            estimados.delete('dividendosPagos');
          } else fonteDoDividendo = 'consolidado';
        } else if (Number.isFinite(demais.dividendosPagos)) {
          // Sem individual lido: é o consolidado, ou a própria individual de quem só publica ela.
          fonteDoDividendo = demais.consolidado === false ? 'controladora' : 'consolidado';
        }
        const vaos = {};
        for (const [campo, v] of Object.entries(meses)) if (v !== null) vaos[campo] = v;
        const registro = { ...demais, mesesDoFluxo: meses.lucroLiquido ?? meses.receita ?? null, vaos };
        if (fonteDoDividendo && Number.isFinite(registro.dividendosPagos)) registro.fontes = { dividendosPagos: fonteDoDividendo };
        // O PL da individual só vale como comparação (banco: BRGAAP contra IFRS); não entra em conta nenhuma.
        if (patrimonioIndividual && Number.isFinite(patrimonioIndividual.valor)) registro.patrimonioIndividual = patrimonioIndividual.valor;
        const { fora: descartados, corrigidos, motivos } = descartarIncoerentes(registro, vaos, diagnostico, { longo, declaraIr });
        for (const campo of descartados) estimados.delete(campo);
        // Campo somado de texto livre sai carimbado, para ninguém tratá-lo como linha publicada.
        if (estimados.size) registro.estimados = [...estimados].sort();
        if (descartados.length) {
          registro.descartados = descartados;
          registro.motivosDescarte = motivos;
        }
        // O documento inteiro reescalado por mil (ver `escalasTrocadas`) sai marcado como corrigido.
        if (escalaCorrigida) corrigidos.push('escala');
        // Corrigido pela identidade (sinal trocado), não estimado: sai marcado para quem quiser conferir.
        if (corrigidos.length) registro.corrigidos = corrigidos;
        return registro;
      });
    controladorPelaIndividual(lista, internos, diagnostico);
    unificarFonteDoDividendo(lista, internos, diagnostico);
    // Com `--so-anterior`, depois das passadas sobre a lista inteira, só o que é de antes da primeira DFP.
    const gravar = SO_ANTERIOR ? lista.filter((p) => p.fim < `${DFP_DESDE}-01-01`) : lista;
    if (SO_ANTERIOR && !gravar.length) continue;
    periodos += gravar.length;
    listas.push(gravar);
    for (const prefixo of emp.prefixos) {
      saida[prefixo] = { cnpj: emp.cnpj, codeCVM: emp.codeCVM, razao: emp.razao, periodos: gravar };
    }
  }

  /*
   * Gravação atômica: a tela e os outros coletores leem este arquivo, e um
   * leitor pegando o JSON pela metade quebraria com erro de sintaxe.
   */
  const temporario = `${SAIDA}.parcial`;
  fs.writeFileSync(temporario, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'CVM, dados abertos de companhias abertas (DFP e ITR), demonstrações consolidadas (individual quando não há consolidado; dividendo pago sempre do DFC da controladora; trimestre do ano anterior pelo comparativo reapresentado no ITR seguinte, quando existe)',
    de: SO_ANTERIOR ? DFP_DESDE - 1 : DFP_DESDE,
    ate: SO_ANTERIOR ? DFP_DESDE - 1 : ANO_FIM,
    ...(SO_ANTERIOR ? { soAnterior: `só o exercício anterior à DFP de ${DFP_DESDE}, lido do comparativo (PENÚLTIMO) dela` } : {}),
    itrDesde: ITR_DESDE,
    empresas: saida,
  }));
  fs.renameSync(temporario, SAIDA);

  /*
   * Cobertura por campo, porque buraco de mapeamento não aparece sozinho.
   *
   * Foi assim que apareceram o Itaú com o passivo no lugar do patrimônio e o
   * Bradesco sem lucro: olhando o percentual, não empresa por empresa.
   */
  // Mede o que foi GRAVADO, depois dos descartes, e não o que foi lido.
  const ultimos = listas.map((l) => l.filter((p) => p.tipo === 'DFP').pop()).filter(Boolean);
  const campos = [
    'receita', 'receitaIntermediacao', 'receitaSeguros', 'lucroLiquido', 'patrimonioLiquido', 'ativoTotal', 'ebit', 'caixaOperacional',
    'custo', 'despesasVendas', 'despesasGerais', 'resultadoFinanceiro', 'receitasFinanceiras', 'despesasFinanceiras',
    'lucroAntesIr', 'irCsll', 'lucroControladores', 'lucroNaoControladores',
    'contasReceber', 'estoques', 'ativoNaoCirculante', 'investimentos', 'imobilizado', 'intangivel',
    'fornecedores', 'naoControladores', 'reservasLucro', 'capitalSocial',
    'caixaFinanciamento', 'capex', 'dividendosPagos', 'jcp', 'dividendos', 'lucrosRetidos',
    'resultadoDescontinuado', 'propriedadesInvestimento', 'lucrosAcumulados', 'patrimonioIndividual',
  ];
  console.log('  cobertura no último exercício anual:');
  for (const c of campos) {
    const n = ultimos.filter((p) => Number.isFinite(p[c])).length;
    console.log(`    ${c.padEnd(22)} ${String(n).padStart(4)}/${ultimos.length}  ${Math.round((n / ultimos.length) * 100)}%`);
  }
  const semReceita = ultimos.filter((p) => !Number.isFinite(p.receita) && !Number.isFinite(p.receitaIntermediacao) && !Number.isFinite(p.receitaSeguros)).length;
  const semLucro = ultimos.filter((p) => !Number.isFinite(p.lucroLiquido)).length;
  const individuais = ultimos.filter((p) => p.consolidado === false).length;
  console.log(`    sem receita de nenhum tipo: ${semReceita} · sem lucro: ${semLucro} · só individual: ${individuais}`);
  console.log('');
  const {
    descartes = {}, correcoes = {}, individual = {}, reapresentados = {}, consolidadoZerado = 0,
    reescalados = [], controladorIndividual = 0, reapresentadosAdotados = {}, dividendoUnificado = 0, ...somadas
  } = diagnostico;
  const somasDe = (titulo, grupo) => {
    console.log(titulo);
    for (const [campo, d] of Object.entries(grupo)) {
      console.log(`    ${campo.padEnd(16)} ${d.demonstrativos} demonstrativos, ${d.linhas} linhas somadas, ${d.positivasIgnoradas} linhas positivas ignoradas`);
      for (const ex of d.exemplos) console.log(`      ignorada: "${ex}"`);
    }
  };
  somasDe('  somas de texto livre (todos os demonstrativos lidos):', somadas);
  somasDe('  dividendo pago lido do DFC individual de quem tem consolidado:', individual);
  somasDe('  somas de texto livre nos comparativos reapresentados dos ITRs:', reapresentados);
  console.log(`  demonstrativos consolidados entregues zerados (ficaram de fora): ${consolidadoZerado}`);
  console.log('  linhas fixas descartadas por não fecharem (períodos):');
  for (const [motivo, n] of Object.entries(descartes)) console.log(`    ${String(n).padStart(5)}  ${motivo}`);
  console.log('  linhas corrigidas pela identidade (períodos):');
  for (const [motivo, n] of Object.entries(correcoes)) console.log(`    ${String(n).padStart(5)}  ${motivo}`);
  console.log(`  lucro do controlador preenchido pela DRE individual (períodos): ${controladorIndividual}`);
  console.log(`  exercícios com o dividendo pago passado inteiro para o consolidado (fonte trocada entre ITRs): ${dividendoUnificado}`);
  const comReapresentado = listas.reduce((t, l) => t + l.filter((p) => p.reapresentado).length, 0);
  console.log(`  trimestres com o comparativo reapresentado do ITR seguinte: ${comReapresentado}, em exercícios com sinal de perímetro trocado:`);
  for (const [sinal, n] of Object.entries(reapresentadosAdotados)) console.log(`    ${String(n).padStart(5)}  ${sinal}`);
  console.log(`  documentos com escala declarada errada, reescalados por mil: ${reescalados.length}${reescalados.length ? ` (${reescalados.join(', ')})` : ''}`);
  console.log('');
  console.log(`  ${empresas.size} empresas · ${periodos} períodos · ${Object.keys(saida).length} prefixos de ticker`);
  console.log(`  Gravado em ${path.relative(RAIZ, SAIDA)} (${(fs.statSync(SAIDA).size / 1048576).toFixed(1)} MB)`);
  console.log('');
}

/*
 * As regras de identidade, escala e reapresentação são funções puras e têm teste
 * próprio (`tests/indicadores.test.mjs`) com os números dos casos que as
 * motivaram. Importar o script para testá-las não pode disparar a coleta, que
 * baixa da CVM e regrava `cache/fundamentos.json`: ela só roda quando o arquivo
 * é o executado (`npm run fundamentos`).
 */
export { descartarIncoerentes, escalasTrocadas, sinaisDePerimetro, controladorPelaIndividual, unificarFonteDoDividendo };

// `realpath` dos dois lados: o Node resolve link simbólico no `import.meta.url`, e o `argv` não.
const executado = (() => { try { return fs.realpathSync(process.argv[1] || ''); } catch { return null; } })();
if (executado && executado === fs.realpathSync(fileURLToPath(import.meta.url))) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
