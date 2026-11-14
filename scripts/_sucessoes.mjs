// Ticker que herda o histórico de outro: a tabela de sucessões, usada pelo coletor da noite
// (scripts/simulador-cotahist.mjs) e pela carga do histórico longo (scripts/historico-precos.mjs).
// Uma tabela só, para as duas séries não emendarem diferente.

/**
 * Sucessões de antes de 2020, só para o histórico longo (scripts/historico-precos.mjs).
 *
 * Aqui a emenda tem data de corte (`ate`: último pregão do antecessor) porque em conversão de
 * classe as duas negociaram juntas por anos: a WEGE4 até a migração da WEG para o Novo Mercado em
 * 2007, ao lado de uma WEGE3 quase sem negócio. Até `ate` vale o antecessor, depois o papel de
 * hoje. `fator` é a relação de troca aplicada ao preço do antecessor: na Ambev, cada AMBV4 virou
 * cinco ABEV3, então o preço antigo entra multiplicado por 0,2.
 *
 * Critério, o mesmo da tabela de cima: sucessão de uma empresa só, negociação emendada no pregão
 * seguinte e razão de preço na emenda perto do fator (o número no comentário, conferido no
 * COTAHIST em 14/11/2026). O relatório da carga lista os candidatos que ainda faltam.
 */
export const SUCESSOES_LONGAS = {
  ITUB4: { velho: 'ITAU4', ate: '2009-05-19', fator: 1 },    // Itaú Holding vira Itaú Unibanco · 1,020
  ITUB3: { velho: 'ITAU3', ate: '2009-05-19', fator: 1 },    // 1,034
  B3SA3: { velho: 'BVMF3', ate: '2018-03-23', fator: 1 },    // BM&FBovespa vira B3 · 1,009
  ABEV3: { velho: 'AMBV4', ate: '2013-11-08', fator: 0.2 },  // 1 AMBV4 = 5 ABEV3 · razão na emenda 0,2005
  SUZB3: { velho: 'SUZB5', ate: '2017-11-09', fator: 1 },    // PNA convertida em ON, Novo Mercado · 0,973
  EQTL3: { velho: 'EQTL11', ate: '2008-04-04', fator: 1 },   // unit convertida em ON · 1,017
  ENEV3: { velho: 'MPXE3', ate: '2013-10-21', fator: 1 },    // MPX vira Eneva · 1,011
  RAIL3: { velho: 'RUMO3', ate: '2017-03-10', fator: 1 },    // Rumo Logística vira Rumo S.A. · 1,039
  TIMS3: { velho: 'TIMP3', ate: '2020-10-09', fator: 1 },    // TIM Participações incorporada, 1:1 · 0,984
  TAEE11: { velho: 'TRNA11', ate: '2012-05-25', fator: 1 },  // Terna vira Taesa · 1,023
  VIVT3: { velho: 'TLPP3', ate: '2011-10-05', fator: 1 },    // Telesp vira Telefônica Brasil · 1,049
  WEGE3: { velho: 'WEGE4', ate: null, fator: 1 },            // PN convertida em ON 1:1, Novo Mercado 2007 (corte no último pregão da WEGE4)
};

/**
 * Ticker que herda o histórico de outro.
 *
 * Empresa que troca de nome ganha ticker novo e a série recomeça do zero: a
 * AXIA3 tinha 184 pregões porque a Eletrobras virou Axia em novembro de 2025.
 * Sem emendar, qualquer estudo de prazo longo perde a empresa inteira.
 *
 * A tabela é escrita à mão de propósito. Detectar automaticamente (ticker some
 * num dia, outro estreia no seguinte) foi testado e devolveu mais de cem pares,
 * quase todos FII coincidindo por acaso: BCFF11 casou com quatro sucessores
 * diferentes. Não existe chave para isso no COTAHIST — o ISIN muda junto
 * (BRELETACNOR6 vira BRAXIAACNOR0) e a B3 apaga o ticker velho do cadastro.
 *
 * Critério para entrar aqui: negociação emendada no pregão seguinte, preço
 * contínuo na junção e sucessão de uma empresa só. Em incorporação, o histórico
 * é o da incorporadora, não o da soma: MBRF3 herda a Marfrig, que incorporou a
 * BRF, e não a BRF.
 *
 * Para conferir uma candidata nova, a razão na emenda tem que ficar perto de 1:
 *   VIIA3 -> BHIA3  1,000    ELET3 -> AXIA3  1,014    EMBR3 -> EMBJ3  1,003
 *   ALSO3 -> ALOS3  0,992    TRPL4 -> ISAE4  0,995    CCRO3 -> MOTV3  1,039
 *   ODPV3 -> SAUD3  1,061
 *
 * Coincidência de data não basta: a NEOE3 também parou de negociar em
 * 04/05/2026, no mesmo dia da ODPV3, e casaria com a SAUD3 pela adjacência. A
 * razão de 0,471 denuncia que não é a mesma ação.
 */
export const SUCESSOES = {
  AXIA3: 'ELET3',   // Eletrobras -> Axia Energia, nov/2025
  AXIA6: 'ELET6',
  EMBJ3: 'EMBR3',   // Embraer, nov/2025
  NATU3: 'NTCO3',   // Natura &Co -> Natura, jul/2025
  MOTV3: 'CCRO3',   // CCR -> Motiva, mai/2025
  ISAE4: 'TRPL4',   // ISA CTEEP -> ISA Energia, nov/2024
  ISAE3: 'TRPL3',
  MBRF3: 'MRFG3',   // Marfrig incorporou a BRF, set/2025
  AZZA3: 'ARZZ3',   // Arezzo incorporou o Grupo Soma, ago/2024
  BRAV3: 'RRRP3',   // 3R Petroleum incorporou a Enauta, set/2024
  AUAU3: 'PETZ3',   // Petz e Cobasi, jan/2026
  BHIA3: 'VIIA3',   // Via -> Casas Bahia, set/2023
  ALOS3: 'ALSO3',   // Aliansce Sonae -> Allos, out/2023
  SAUD3: 'ODPV3',   // Odontoprev -> Bradesco Saúde, mai/2026
  INBR34: 'INBR32', // BDR do Inter trocou de código, 19/10/2026
  RIAA3: 'GUAR3',   // Guararapes -> Riachuelo, 05/02/2026 (GUAR3 negociou até 04/02)
};
