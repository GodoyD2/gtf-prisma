// Guia de Ações: qual analista cuida de cada setor (tabela da equipe, 11/11/2026).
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
  // Arthur: utilities, concessões, logística, aluguel de veículos e autopeças
  'Saneamento': 'Arthur',
  'Telecomunicações': 'Arthur',
  'Energia elétrica': 'Arthur',
  'Concessões': 'Arthur',
  'Logística e transportes': 'Arthur',
  'Aluguel de veículos': 'Arthur',
  'Autopeças': 'Arthur',
  // Augusto: açúcar e álcool, mineração, siderurgia, petroquímico, óleo e gás, papel e celulose, petróleo
  'Mineração e siderurgia': 'Augusto',
  'Química': 'Augusto',
  'Petróleo, gás e combustíveis': 'Augusto',
  'Papel, celulose e madeira': 'Augusto',
  // Pedro: bancos, seguradoras, serviços financeiros, material de construção e construção civil
  'Bancos': 'Pedro',
  'Seguradoras': 'Pedro',
  'Serviços financeiros': 'Pedro',
  'Material de construção': 'Pedro',
  'Construção civil': 'Pedro',
};

/** Açúcar e álcool é do Augusto, mesmo dentro de Agronegócio. */
const POR_PAPEL = { SMTO3: 'Augusto', JALL3: 'Augusto' };

export function analistaDe(linha) {
  return POR_PAPEL[linha?.t] || POR_FAIXA[linha?.faixa] || SEM_ANALISTA;
}
