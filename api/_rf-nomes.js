// Nomes dos runs -> o que o Prisma conhece. Duas tabelas escritas à mão, conferidas em 23/11/2026, sem casamento por
// semelhança: nome que não está aqui fica sem nível de banco ou sem balanço, e a tela mostra o traço.
//
// BANCOS: a Safra escreve o emissor no código da Cetip (PARANABM, PINEBM, PACTUALBM), e nem o lookup de bancos da casa
// (regras da BW) nem o guia do IF.data entendem isso: nenhum dos dez testados casava. Aqui vira o nome que os dois
// entendem. O NÍVEL continua vindo deles; esta tabela só traduz o nome.
//
// DEVEDORES: o devedor de CRI e CRA, como o run escreve ("CRA BRF 2029" -> "BRF"), -> papel do grupo na bolsa. Debênture
// com código na ANBIMA usa a tabela de api/_rf-grupos.js pelo nome da ANBIMA; esta é para o que a ANBIMA não marca.
// Nome composto ambíguo ("Cyrela - Plano e Plano": de quem é o risco?) fica de fora de propósito.

import { chaveDeNome } from './_rf-anbima.js';

const BANCOS_BASE = [
  ['PARANABM', 'Paraná Banco'], ['PINEBM', 'Banco Pine'], ['BS2BM', 'Banco BS2'], ['RENDIMENTOBC', 'Banco Rendimento'],
  ['TOPAZIOBM', 'Banco Topázio'], ['AGIBANKBC', 'Agibank'], ['PACTUALBM', 'BTG Pactual'], ['HAITONGBI', 'Haitong'],
  ['BANCO BBM S.A', 'Bocom BBM'], ['SAFRA', 'Safra'], ['MIDWAYCFI', 'Midway Financeira'],
  ['CEF', 'Caixa Econômica Federal'], ['BNDES', 'BNDES'],
];
export const BANCOS = new Map(BANCOS_BASE.map(([k, v]) => [chaveDeNome(k), v]));

/** Nome do banco no run -> nome legível para o lookup da casa e para o guia; sem tradução, o próprio nome. */
export const nomeDoBanco = (nome) => BANCOS.get(chaveDeNome(nome)) || String(nome || '').trim();
export const bancoTraduzido = (nome) => BANCOS.has(chaveDeNome(nome));

const DEVEDORES_BASE = [
  // emissora: a própria companhia listada é a devedora.
  ['BRF', 'MBRF3', 'grupo'], ['Marfrig', 'MBRF3', 'emissora'], ['Minerva', 'BEEF3', 'emissora'], ['MRV', 'MRVE3', 'emissora'],
  ['Cyrela', 'CYRE3', 'emissora'], ['Direcional', 'DIRR3', 'emissora'], ['Construtora Tenda', 'TEND3', 'emissora'], ['Tenda', 'TEND3', 'emissora'],
  ['Melnick', 'MELK3', 'emissora'], ['Moura Dubeux', 'MDNE3', 'emissora'], ['Allos', 'ALOS3', 'emissora'], ["Rede D'or", 'RDOR3', 'emissora'],
  ['Hypera', 'HYPE3', 'emissora'], ['Natura', 'NATU3', 'emissora'], ['Raiadrogasil', 'RADL3', 'emissora'], ['Sendas Assai', 'ASAI3', 'emissora'],
  ['Mateus', 'GMAT3', 'emissora'], ['Dasa', 'DASA3', 'emissora'], ['Armac', 'ARML3', 'emissora'], ['SLC Agricola', 'SLCE3', 'emissora'],
  ['SLC Agrícola', 'SLCE3', 'emissora'], ['Sao Martinho', 'SMTO3', 'emissora'], ['Klabin', 'KLBN11', 'emissora'], ['Suzano', 'SUZB3', 'emissora'],
  ['Eucatex', 'EUCA4', 'emissora'], ['Log CP', 'LOGG3', 'emissora'], ['Jalles Machado', 'JALL3', 'emissora'], ['Vera Cruz - Jalles Machado', 'JALL3', 'grupo'],
  ['Petrobras', 'PETR4', 'emissora'], ['Petro Reconcavo', 'RECV3', 'emissora'], ['PetroRio', 'PRIO3', 'grupo'], ['Localiza', 'RENT3', 'emissora'],
  ['Tim', 'TIMS3', 'emissora'], ['Sabesp', 'SBSP3', 'emissora'], ['Taesa', 'TAEE11', 'emissora'], ['Cemig', 'CMIG4', 'emissora'],
  ['Eneva', 'ENEV3', 'emissora'], ['Eneva - Celse', 'ENEV3', 'grupo'], ['Rumo', 'RAIL3', 'emissora'], ['Ecorodovias', 'ECOR3', 'emissora'],
  ['CCR', 'MOTV3', 'emissora'], ['Isa Cteep', 'ISAE4', 'emissora'], ['Aegea - Corsan', 'AEGP', 'grupo'], ['Equatorial - Cemar', 'EQTL3', 'grupo'],
  ['Equatorial - CEEE D', 'EQTL3', 'grupo'], ['Equatorial - Trans', 'EQTL3', 'grupo'], ['Equatorial Pará', 'EQTL3', 'grupo'], ['Equatorial Goiás', 'EQTL3', 'grupo'],
  ['Energisa - Dist PB', 'ENGI11', 'grupo'], ['Energisa - Dist SE', 'ENGI11', 'grupo'], ['CPFL CEEE T', 'CPFE3', 'grupo'], ['State Grid - CPFL CEEE T', 'CPFE3', 'grupo'],
  ['Engie - Miranda', 'EGIE3', 'grupo'], ['Engie - Jaguara', 'EGIE3', 'grupo'], ['Eletrobras - Chesf', 'AXIA3', 'grupo'], ['TRSP - Comgas', 'PASS3', 'grupo'],
  ['Gasmig', 'CMIG4', 'grupo'], ['Hidrovias do Brasil', 'HBSA3', 'emissora'], ['Enauta', 'BRAV3', 'grupo'], ['Neoenergia', 'NEOE3', 'emissora'],
  ['JBS', 'JBSS32', 'emissora'], ['JBS - Seara', 'JBSS32', 'grupo'], ['JBS - Mantiqueira', 'JBSS32', 'grupo'], ['Mercado Livre (Meli)', 'MELI34', 'emissora'],
];
export const DEVEDORES = new Map(DEVEDORES_BASE.map(([nome, ticker, relacao]) => [chaveDeNome(nome), { ticker, relacao }]));
