// Guia de Ações: qual analista cuida de cada setor (tabela da equipe, com a troca entre Arthur e Pedro
// do texto de 10/11/2026).
//
// Vale pela faixa da linha, então serve também para as edições já publicadas.
// Exceções por papel ficam em POR_PAPEL (açúcar e álcool está dentro de Agronegócio).

export const ANALISTAS = ['Augusto', 'Sandra', 'Arthur', 'Pedro'];
export const SEM_ANALISTA = 'Sem analista';

const POR_FAIXA = {
  // Sandra: consumo (varejo, supermercado, proteína animal, farmacêuticas, agrícola) e serviços (saúde, educação)
  'Alimentos e bebidas': 'Sandra',
  'Moda e calçados': 'Sandra',
  'Varejo e consumo': 'Sandra',
  'Supermercados': 'Sandra',
  'Farmácias e medicamentos': 'Sandra',
  'Agronegócio': 'Sandra',
  'Saúde': 'Sandra',
  'Educação': 'Sandra',
  // Arthur (texto de 10/11/2026, trocado com o Pedro em relação à tabela): utilities e construção
  'Saneamento': 'Arthur',
  'Telecomunicações': 'Arthur',
  'Energia elétrica': 'Arthur',
  'Construção civil': 'Arthur',
  'Material de construção': 'Arthur',
  // Augusto: açúcar e álcool, mineração, siderurgia, petroquímico, óleo e gás, papel e celulose, petróleo
  'Mineração e siderurgia': 'Augusto',
  'Química': 'Augusto',
  'Petróleo, gás e combustíveis': 'Augusto',
  'Papel, celulose e madeira': 'Augusto',
  // Setores sem dono na tabela, passados ao Augusto (11/11/2026)
  'Shoppings e propriedades': 'Augusto',
  'Tecnologia': 'Augusto',
  'Serviços industriais': 'Augusto',
  'Viagens e lazer': 'Augusto',
  // Pedro: financeiro, concessões, logística, aluguel de veículos e autopeças
  'Bancos': 'Pedro',
  'Seguradoras': 'Pedro',
  'Serviços financeiros': 'Pedro',
  'Concessões': 'Pedro',
  'Logística e transportes': 'Pedro',
  'Aluguel de veículos': 'Pedro',
  'Autopeças': 'Pedro',
  'Bens de capital': 'Pedro',
};

/** Açúcar e álcool é do Augusto, mesmo dentro de Agronegócio. */
const POR_PAPEL = { SMTO3: 'Augusto', JALL3: 'Augusto' };

export function analistaDe(linha) {
  return POR_PAPEL[linha?.t] || POR_FAIXA[linha?.faixa] || SEM_ANALISTA;
}
