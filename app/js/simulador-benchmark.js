// Carteira simulada contra o índice de referência: por empresa agrupada e por setor.
//
// Módulo PURO (sem DOM), usado pela tela do simulador e pelos testes. A pergunta que ele responde é
// a de quem monta a carteira do mês: onde ela está acima e abaixo do benchmark, e quanto dela é
// aposta própria.
//
// O agrupamento é o centro da conta. ITUB4 na carteira e ITUB4 + ITSA4 no Ibovespa são a mesma
// exposição; comparar papel a papel diria que a carteira está "sem Itaúsa" e "acima em Itaú" quando
// na verdade só pode estar acima ou abaixo de UMA coisa, o Itaú.

/*
 * Holding que é basicamente a mesma exposição de outra empresa listada, escrita à mão.
 *
 * Não existe campo na B3 que diga que a ITSA é o Itaú: é decisão de quem compara, como na tabela
 * `SUCESSOES`. O critério para entrar é o valor da holding ser, em sua maior parte, a participação
 * na outra empresa. Ficam de fora, de propósito, holdings diversificadas (Cosan: Rumo, Raízen,
 * Moove; Simpar: JSL, Movida, Vamos) e controladora com negócio próprio grande (CSN e CSN
 * Mineração, BB e BB Seguridade): juntar essas esconderia uma aposta em vez de revelar uma.
 * ELET e TRPL são os nomes antigos de AXIA e ISAE, para carteira montada com o ticker velho.
 */
export const MESMA_EXPOSICAO = {
  ITSA: 'ITUB', // Itaúsa: a maior parte do valor é a participação no Itaú
  GOAU: 'GGBR', // Metalúrgica Gerdau: controladora da Gerdau
  BRAP: 'VALE', // Bradespar: participação na Vale
  ELET: 'AXIA', // Eletrobras virou Axia em nov/2025
  TRPL: 'ISAE', // Transmissão Paulista virou ISA Energia
};

// Nome de exibição do grupo. O pregão da B3 escreve "BRASIL", "BTGP BANCO", "ITAUUNIBANCO".
export const NOMES_DE_GRUPO = {
  ITUB: 'Itaú', GGBR: 'Gerdau', VALE: 'Vale', AXIA: 'Axia (Eletrobras)', ISAE: 'ISA Energia',
  BBAS: 'Banco do Brasil', BPAC: 'BTG Pactual', BBDC: 'Bradesco', SANB: 'Santander', BBSE: 'BB Seguridade',
  B3SA: 'B3', RDOR: "Rede D'Or", ABEV: 'Ambev', PETR: 'Petrobras', SBSP: 'Sabesp', EMBJ: 'Embraer',
  EMBR: 'Embraer', WEGE: 'WEG', SUZB: 'Suzano', CPLE: 'Copel', CMIG: 'Cemig', KLBN: 'Klabin',
  TAEE: 'Taesa', ENGI: 'Energisa', ALUP: 'Alupar', SAPR: 'Sanepar', USIM: 'Usiminas', BRKM: 'Braskem',
  VIVT: 'Telefônica Brasil', TIMS: 'TIM', CSNA: 'CSN', CMIN: 'CSN Mineração', RENT: 'Localiza',
  HAPV: 'Hapvida', ITSA: 'Itaúsa', RENDAFIXA: 'Renda fixa pós (CDI)',
  CXSE: 'Caixa Seguridade', CYRE: 'Cyrela', MGLU: 'Magazine Luiza', AUAU: 'Petz Cobasi', JHSF: 'JHSF',
  YDUQ: 'Yduqs', COGN: 'Cogna', CPFE: 'CPFL Energia', CVCB: 'CVC', CEAB: 'C&A', MDIA: 'M. Dias Branco',
  LOGG: 'LOG', RAPT: 'Randon', SAUD: 'Bradsaúde', SMTO: 'São Martinho', SLCE: 'SLC Agrícola', IRBR: 'IRB Re',
  ABCB: 'ABC Brasil', BMGB: 'Banco BMG', BRBI: 'BR Partners', GGPS: 'GPS', CBAV: 'CBA', MYPK: 'Iochpe-Maxion',
  POSI: 'Positivo', RECV: 'PetroReconcavo', TFCO: 'Track & Field', PLPL: 'Plano & Plano', VTRU: 'Vitru',
  SEER: 'Ser Educacional', MBRF: 'MBRF', LWSA: 'Locaweb', TTEN: '3tentos', SBFG: 'Grupo SBF', ANIM: 'Ânima',
  ASAI: 'Assaí', BMOB: 'Bemobi', PNVL: 'Dimed (Panvel)', CASH: 'Méliuz', EGIE: 'Engie Brasil',
  RADL: 'Raia Drogasil', INTB: 'Intelbras', JSLG: 'JSL', LEVE: 'Mahle Metal Leve', CSMG: 'Copasa',
  OPCT: 'OceanPact', DASA: 'Dasa', CURY: 'Cury', MRVE: 'MRV', SIMH: 'Simpar', RIAA: 'Riachuelo',
  SOJA: 'Boa Safra', SMFT: 'Smart Fit', MOTV: 'Motiva', AURE: 'Auren', BRAV: 'Brava', PRIO: 'PRIO',
  INBR: 'Inter', ROXO: 'Nubank',
};

/*
 * ETF que replica um índice que a base coleta. Na carteira ele é o próprio índice: BOVA11 com 10%
 * é 10% de Ibovespa, e tratá-lo como uma "empresa fora do índice" diria que a carteira tem 10% de
 * aposta onde tem 10% de neutro. Por isso ele é aberto pela carteira teórica do mesmo dia.
 */
export const ETF_DO_INDICE = {
  BOVA11: 'IBOV', BOVV11: 'IBOV', BOVB11: 'IBOV', BOVX11: 'IBOV',
  DIVO11: 'IDIV', SMAL11: 'SMLL', BRAX11: 'IBXX',
};

/**
 * Troca cada ETF de índice da carteira pela composição desse índice, no peso do ETF. Devolve a
 * carteira aberta e a lista do que foi aberto, para a tela dizer. ETF cujo índice não está na base
 * fica como está.
 */
export function abrirEtfs(carteira, indices = {}) {
  const aberta = [];
  const abertos = [];
  for (const p of carteira || []) {
    const t = String(p.ticker || '').trim().toUpperCase();
    const codigo = ETF_DO_INDICE[t];
    const composicao = codigo ? indices[codigo]?.papeis : null;
    if (!composicao?.length || !(Number(p.peso) > 0)) { aberta.push(p); continue; }
    const soma = composicao.reduce((s, x) => s + x.peso, 0);
    for (const x of composicao) aberta.push({ ticker: x.ticker, peso: (Number(p.peso) * x.peso) / soma, via: t });
    abertos.push({ ticker: t, indice: codigo, peso: Number(p.peso) });
  }
  return { carteira: aberta, abertos };
}

/** Prefixo do emissor: ITUB4 → ITUB, B3SA3 → B3SA, BPAC11 → BPAC, GOGL35 → GOGL. */
export function prefixoDe(ticker) {
  const t = String(ticker || '').trim().toUpperCase();
  const m = t.match(/^([A-Z0-9]{3}[A-Z])\d{1,2}[A-Z]?$/);
  return m ? m[1] : t;
}

/**
 * Chave do grupo econômico de um papel.
 *
 * Mesmo prefixo é a mesma empresa (ON, PN, unit, e os BDR A e C da mesma companhia, GOGL34 e
 * GOGL35); a tabela `MESMA_EXPOSICAO` junta as holdings.
 */
export function grupoDe(ticker) {
  const prefixo = prefixoDe(ticker);
  return MESMA_EXPOSICAO[prefixo] || prefixo;
}

/** "AXIA ENERGIA" → "Axia Energia", sem "S.A." e "S/A". */
export function nomeLegivel(texto) {
  const limpo = String(texto || '').replace(/\bS[./]?A\.?$/i, '').replace(/\s{2,}/g, ' ').trim();
  return limpo.toLowerCase().replace(/(^|[\s(-])([a-zà-ú])/g, (_, antes, l) => antes + l.toUpperCase());
}

/**
 * Pesos por grupo. Entrada `[{ ticker, peso }]` em percentual; a saída preserva os papéis de cada
 * grupo, para a tela dizer DO QUE o peso é feito.
 */
export function agrupar(posicoes) {
  const grupos = new Map();
  for (const { ticker, peso } of posicoes || []) {
    const t = String(ticker || '').trim().toUpperCase();
    const p = Number(peso);
    if (!t || !Number.isFinite(p) || p <= 0) continue;
    const chave = grupoDe(t);
    if (!grupos.has(chave)) grupos.set(chave, { chave, peso: 0, papeis: [] });
    const g = grupos.get(chave);
    g.peso += p;
    const ja = g.papeis.find((x) => x.ticker === t);
    if (ja) ja.peso += p;
    else g.papeis.push({ ticker: t, peso: p });
  }
  for (const g of grupos.values()) g.papeis.sort((a, b) => b.peso - a.peso);
  return grupos;
}

const SEM_SETOR = 'Não classificado';

/**
 * Comparação completa da carteira contra o índice.
 *
 * - `carteira`: `[{ ticker, peso }]`, em qualquer soma. É reescalada para 100: com 92% preenchidos,
 *   comparar o peso cru diria "abaixo do índice" em tudo.
 * - `indice`: `{ papeis: [{ ticker, peso, nome?, setor? }] }`, a carteira teórica da B3.
 * - `setorDe(ticker)`: setor dos papéis da carteira que o índice não traz (a tela usa o catálogo).
 *
 * Devolve os grupos e os setores com `carteira`, `indice` e `diferenca` em pontos percentuais, mais
 * as quatro medidas de quanto a carteira se afasta do índice:
 * - `activeShare`: metade da soma das diferenças absolutas por grupo. 0 é o índice, 100 é nada em
 *   comum. É medido no GRUPO: por papel, ITUB4 contra ITSA4 inflaria o número sem aposta nenhuma.
 * - `emComum`: soma do menor dos dois pesos em cada grupo (= 100 - activeShare).
 * - `foraDoIndice`: peso da carteira em grupos que o índice não tem.
 * - `indiceDescoberto`: peso do índice em grupos que a carteira não tem.
 */
export function compararComIndice({ carteira, indice, setorDe = () => null } = {}) {
  const papeisIndice = indice?.papeis || [];
  const somaCarteira = (carteira || []).reduce((t, p) => t + (Number(p.peso) > 0 ? Number(p.peso) : 0), 0);
  const escala = somaCarteira > 0 ? 100 / somaCarteira : 0;

  const daCarteira = agrupar((carteira || []).map((p) => ({ ticker: p.ticker, peso: Number(p.peso) * escala })));
  const doIndice = agrupar(papeisIndice);

  // Informação de cada papel do índice (nome do pregão, setor da B3), pelo ticker.
  const fichaDoIndice = new Map(papeisIndice.map((p) => [String(p.ticker).toUpperCase(), p]));
  const setorDoPapel = (t) => fichaDoIndice.get(t)?.setor || setorDe(t) || null;

  const chaves = new Set([...daCarteira.keys(), ...doIndice.keys()]);
  const grupos = [...chaves].map((chave) => {
    const c = daCarteira.get(chave);
    const i = doIndice.get(chave);
    const membros = [...(i?.papeis || []), ...(c?.papeis || [])].map((x) => x.ticker);
    // O setor do grupo é o da empresa que dá nome a ele (ITUB, não ITSA, que a B3 põe em holdings).
    const ancora = membros.find((t) => prefixoDe(t) === chave) || membros[0];
    const setor = setorDoPapel(ancora) || membros.map(setorDoPapel).find(Boolean) || SEM_SETOR;
    const nomeB3 = fichaDoIndice.get(ancora)?.nome || membros.map((t) => fichaDoIndice.get(t)?.nome).find(Boolean);
    const pc = c?.peso || 0;
    const pi = i?.peso || 0;
    return {
      chave,
      // Sem nome da B3 (ETF, BDR fora do índice) o próprio papel diz mais que o prefixo: IVVB11, não IVVB.
      nome: NOMES_DE_GRUPO[chave] || (nomeB3 ? nomeLegivel(nomeB3) : membros.length === 1 ? membros[0] : chave),
      setor,
      carteira: pc,
      indice: pi,
      diferenca: pc - pi,
      papeisCarteira: c?.papeis || [],
      papeisIndice: i?.papeis || [],
    };
  }).sort((a, b) => b.diferenca - a.diferenca || b.indice - a.indice);

  const porSetor = new Map();
  for (const g of grupos) {
    if (!porSetor.has(g.setor)) porSetor.set(g.setor, { setor: g.setor, carteira: 0, indice: 0, grupos: 0 });
    const s = porSetor.get(g.setor);
    s.carteira += g.carteira;
    s.indice += g.indice;
    s.grupos += 1;
  }
  const setores = [...porSetor.values()]
    .map((s) => ({ ...s, diferenca: s.carteira - s.indice }))
    .sort((a, b) => b.diferenca - a.diferenca || b.indice - a.indice);

  const somaAbs = grupos.reduce((t, g) => t + Math.abs(g.diferenca), 0);
  const emComum = grupos.reduce((t, g) => t + Math.min(g.carteira, g.indice), 0);
  const fora = grupos.filter((g) => g.carteira > 0 && g.indice === 0);
  const descobertos = grupos.filter((g) => g.indice > 0 && g.carteira === 0);

  return {
    grupos,
    setores,
    activeShare: somaCarteira > 0 ? somaAbs / 2 : null,
    emComum: somaCarteira > 0 ? emComum : null,
    foraDoIndice: fora.reduce((t, g) => t + g.carteira, 0),
    gruposForaDoIndice: fora.length,
    indiceDescoberto: descobertos.reduce((t, g) => t + g.indice, 0),
    gruposDescobertos: descobertos.length,
    somaCarteira,
    // Grupo com mais de um papel em qualquer dos lados: é onde o agrupamento mudou a leitura.
    agrupados: grupos.filter((g) => new Set([...g.papeisCarteira, ...g.papeisIndice].map((x) => x.ticker)).size > 1).map((g) => g.chave),
  };
}

/**
 * Índice que serve de referência a uma carteira pelo nome dela. Só o ponto de partida: a escolha
 * da pessoa na tela vale por cima.
 */
export function indicePadrao(nomeDaCarteira) {
  const n = String(nomeDaCarteira || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/divid/.test(n)) return 'IDIV';
  if (/bdr/.test(n)) return 'BDRX';
  if (/small/.test(n)) return 'SMLL';
  return 'IBOV';
}

/** Peso do índice arredondado ao múltiplo de 0,5 que a mesa executa, nunca zero. */
export function pesoExecutavel(peso) {
  return Math.max(0.5, Math.round(Number(peso) * 2) / 2);
}
