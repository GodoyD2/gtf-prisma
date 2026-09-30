import { consolidar } from '../app/js/engine.js';
import catalogo from './_noticias-catalogo.js';
import { BDR_US, NOMES_BDR } from './_noticias-bdrs.js';

export const BLUECHIPS = ['PETR4','VALE3','ITUB4','BBDC4','BBAS3','WEGE3','ABEV3','B3SA3','SUZB3','RENT3','PRIO3','SBSP3'];
// Nomes usados pela imprensa, além do cadastro da B3.
const ALIASES = {P2LT34:['Palantir'],SSFO34:['Salesforce'],N1OW34:['ServiceNow'],ITUB4:['Itaú','Itaú Unibanco'],BBAS3:['Banco do Brasil'],BBDC4:['Bradesco'],CXSE3:['Caixa Seguridade'],BBSE3:['BB Seguridade'],WEGE3:['WEG'],B3SA3:['B3'],VIVT3:['Telefônica','Vivo'],EQTL3:['Equatorial'],SBSP3:['Sabesp'],PRIO3:['PetroRio','Prio'],RAIL3:['Rumo Logística'],ASML34:['ASML'],A1MD34:['Advanced Micro Devices','AMD'],TSMC34:['Taiwan Semiconductor','TSMC'],ITLC34:['Intel'],C2RW34:['CrowdStrike'],A1NE34:['Arista Networks'],A1MT34:['Applied Materials'],MUTC34:['Micron'],UNHH34:['UnitedHealth'],LILY34:['Eli Lilly'],D1EL34:['Dell'],RIOT34:['Rio Tinto'],CHVX34:['Chevron'],GSGI34:['Goldman Sachs'],CTGP34:['Citigroup']};
// Posição aberta não é sinônimo de papel com notícia: caixa e renda fixa entram
// como ativo sintético, e opção é série de derivativo (BEEFJ449, B3SAK188), sobre
// a qual ninguém escreve. A notícia do subjacente já vem pelo papel à vista.
const SEM_NOTICIA = new Set(['CAIXA','CDI','RENDAFIXA','SELIC','IPCA']);
const OPCAO = /^[A-Z0-9]{4}[A-X]\d{2,3}$/;
export const temNoticia = ticker => !SEM_NOTICIA.has(ticker) && !OPCAO.test(ticker);
export function gruposDaBase(base, config = {}, shared = {}) {
  const nomes = new Map([...(shared.classification||[]),...(shared.recommended||[])].map(a=>[a.ticker,a.name]));
  const ativo = ticker => {
    const nome=nomes.get(ticker)||catalogo[ticker]||ticker;
    return {ticker,nome,aliases:[...new Set([...(NOMES_BDR[ticker]||[]),...(ALIASES[ticker]||[]),nome])],us:BDR_US[ticker]||null};
  };
  const bluechips=config.bluechips || BLUECHIPS;
  const grupoBluechips={id:'bluechips',nome:'Blue chips',tipo:'bluechips',ativos:bluechips.map(ativo)};
  const carteiras=(base.carteiras||[]).slice().sort((a,b)=>(a.ordem||0)-(b.ordem||0)).map(c=>({
      id:c.id,nome:c.nome,tipo:'carteira',
      ativos:consolidar((base.transacoes||[]).filter(t=>t.carteiraId===c.id)).abertas.filter(p=>temNoticia(p.ticker)).map(p=>ativo(p.ticker)),
    }));
  // A mensagem principal acompanha tudo o que a GTF recomenda. Um papel que
  // aparece em Blue chips e em mais de uma carteira entra uma única vez.
  const vistos=new Set();
  const ativos=[grupoBluechips,...carteiras].flatMap(g=>g.ativos).filter(a=>{
    if(vistos.has(a.ticker))return false;
    vistos.add(a.ticker);return true;
  });
  return [{id:'geral',nome:'Resumo geral',tipo:'geral',ativos},grupoBluechips,...carteiras];
}
