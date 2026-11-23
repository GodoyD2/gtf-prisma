// Guia de Renda Fixa · Emissores bancários (The Link Research): de quem comprar CDB, LCI, LCA e LF.
//
// Triagem de solvência e porte de cada banco, direto do IF.data do Banco Central, em quatro ações de
// crédito: comprar (Tier 1), comprar até o limite do FGC (Tier 2), não comprar (Tier 3) e sem dados.
// A metodologia é a do Felipe Corleta (skill `guia-emissores-bancarios`, 17/11/2026,
// scripts/guia_emissores_build.py), passada para cá sem mudar uma regra, para rodar sozinha a cada
// data-base nova em vez de depender de alguém baixar o CSV do portal.
//
// FONTE: API pública do IF.data (Olinda), relatório Resumo dos Conglomerados Prudenciais e
// Instituições Independentes (TipoInstituicao 1, Relatorio '1'), mais o cadastro da mesma data-base.
// Três armadilhas, todas conferidas em 17/11/2026:
// - Na API os valores vêm em REAIS e os índices em FRAÇÃO (0,1535 é Basileia de 15,35%). O CSV do
//   portal traz R$ mil e percentual: os cortes do script do Corleta (50.000.000 de ativo, Basileia 11)
//   viram aqui 50e9 e 0,11.
// - O lucro é o ACUMULADO NO SEMESTRE (contabilidade COSIF): em março e setembro são três meses, em
//   junho e dezembro seis. Itaú: R$ 12,15 bi em 03/2026 e R$ 24,67 bi em 06/2026. O PDF de 06/2026
//   chamava de "lucro tri." o resultado do semestre. O lucro não entra na classificação, só no rótulo
//   e no sinal de prejuízo, que dizem o período certo (`periodoDoLucro`).
// - A API responde erro com o corpo `/*{ "codigo" : 500, "mensagem" : "Erro desconhecido" }*/`, às
//   vezes com HTTP 200. Isso é ERRO, nunca "data-base sem dado": tratar como vazio publicaria um guia
//   sem nenhum banco. E ela cai de vez em quando (o cadastro voltou 500 no curl em 17/11/2026 à noite):
//   novas tentativas, e a rodada agendada tenta de novo no dia seguinte.
// - O `fetch` do Node codifica a aspa do parâmetro (`@Relatorio='1'` vira `%271%27`) e a Olinda
//   responde 500, sempre; o curl manda a aspa crua e funciona. Por isso o pedido sai por `node:https`
//   com o caminho como está (`obterCru`). Conferido em 17/11/2026, três rodadas: curl 200, fetch 500.
// - Desde 19/11/2026 o cadastro (IfDataCadastro) não traz mais a linha dos conglomerados prudenciais
//   (código C...), em nenhuma data-base, e os valores continuam chaveados por eles: sem a linha nenhum
//   banco tinha tipo, e de 19 a 23/11 a rodada agendada caiu em "nenhuma instituição b1 ou b2". A linha
//   agora é montada pelos membros (`conglomeradoPelosMembros`), e reproduz as 129 de 06/2026.
//
// Reproduz o PDF de 06/2026 do Corleta exatamente: 129 instituições b1 e b2, 23 no Tier 1, 97 no
// Tier 2, 5 no Tier 3 e 4 sem dados (tests/emissores.test.mjs).

const fin = Number.isFinite;

/**
 * Cortes da metodologia (ponto de partida, calibrável pela mesa: mudar aqui muda o guia inteiro, e o
 * teste do guia de 06/2026 mostra o efeito). Em fração e em reais, as unidades da API.
 */
export const CORTES = {
  basileiaMinima: 0.11, // abaixo: Tier 3 (capital perto do piso regulatório)
  imobilizacaoMaxima: 0.5, // acima: Tier 3 (o limite regulatório é 50%)
  ativoTier1: 50e9, // R$ 50 bi
  basileiaTier1: 0.13, // com o ativo acima, Tier 1
  capitalFino: [0.11, 0.13], // sinal de atenção, não muda o tier
};
/** Tipos de instituição cobertos: banco comercial ou múltiplo com carteira comercial (b1) e de investimento ou múltiplo sem ela (b2). */
export const TIPOS_COBERTOS = ['b1', 'b2'];
export const ORDEM_DOS_TIERS = [1, 2, 3, 'sem dados'];
export const NIVEIS = {
  1: { titulo: 'Tier 1 — Sólidas', curto: 'Comprar', acao: 'Comprar ou manter conforme a taxa.', cor: '#2F7D32' },
  2: { titulo: 'Tier 2 — Médias', curto: 'Comprar até o limite do FGC', acao: 'Comprar ou manter conforme a taxa, dentro do limite do FGC (R$ 250 mil por CPF por instituição).', cor: '#E0A80B' },
  3: { titulo: 'Tier 3 — Risco', curto: 'Não comprar', acao: 'Vender ou não comprar, independente da taxa.', cor: '#C0392B' },
  'sem dados': { titulo: 'Sem dados', curto: 'Não recomendar', acao: 'Basileia não informada no IF.data; não recomendar até obter transparência.', cor: '#9AA0A6' },
};
export const TETO_FGC = 250000;
const CONTROLE = { 1: 'Público', 2: 'Priv. Nac.', 3: 'Estrang.' };

/** Período do lucro de uma data-base (AAAAMM): COSIF acumula no semestre. */
export function periodoDoLucro(anoMes) {
  return ['06', '12'].includes(String(anoMes).slice(4, 6)) ? 'semestre' : 'trimestre';
}

/** Nível de ação de crédito, nesta ordem (o primeiro critério que o emissor atende define o nível). */
export function classificar(i, c = CORTES) {
  const { basileia: bas, imobilizacao: imob, ativo, sr } = i;
  if (!fin(bas)) return 'sem dados';
  if (bas < c.basileiaMinima || (fin(imob) && imob > c.imobilizacaoMaxima)) return 3;
  if (sr === 'S1' || (fin(ativo) && ativo >= c.ativoTier1 && bas >= c.basileiaTier1 && (!fin(imob) || imob <= c.imobilizacaoMaxima))) return 1;
  return 2;
}

/** Sinais de atenção: não mudam o nível, ficam marcados para a mesa. */
export function sinaisDeAtencao(i, periodo, c = CORTES) {
  const s = [];
  if (fin(i.lucro) && i.lucro < 0) s.push(periodo === 'semestre' ? 'PREJUÍZO NO SEMESTRE' : 'PREJUÍZO NO TRIMESTRE');
  if (fin(i.basileia) && i.basileia >= c.capitalFino[0] && i.basileia < c.capitalFino[1]) s.push('CAPITAL FINO');
  return s;
}

// Nome legível: o do IF.data vem em caixa alta com " - PRUDENCIAL". Mesma ideia do `nice()` do script do
// Corleta, com a troca por palavra inteira (lá, "Bb" virava "BB" dentro de "Bbva" e saía "BBva").
const SIGLAS = {
  Itau: 'Itaú', Bb: 'BB', Xp: 'XP', 'Btg Pactual': 'BTG Pactual', 'Jp Morgan Chase': 'JP Morgan Chase', 'Abc-Brasil': 'ABC-Brasil',
  Brb: 'BRB', 'Ubs (Brasil)': 'UBS (Brasil)', 'Icbc Do Brasil Bm': 'ICBC do Brasil BM', 'Bnp Paribas': 'BNP Paribas',
  'Bbva Brasil Bi S.A.': 'BBVA Brasil BI S.A.', Cnh: 'CNH', 'Br Partners': 'BR Partners', Pagseguro: 'PagSeguro', Bmg: 'BMG',
  'Bofa Merrill Lynch': 'BofA Merrill Lynch', C6: 'C6', Gm: 'GM', Vr: 'VR', Hsbc: 'HSBC', Bs2: 'BS2', Mufg: 'MUFG', 'Abn Amro': 'ABN AMRO',
  Kdb: 'KDB', Bbc: 'BBC', Rnx: 'RNX', Csf: 'CSF', Keb: 'KEB', Ibm: 'IBM', Bny: 'BNY', Cfi: 'CFI', Dtvm: 'DTVM', Bm: 'BM', Bi: 'BI', Ip: 'IP', Xcmg: 'XCMG',
};
const titulo = (t) => t.toLowerCase().replace(/(^|[^a-zà-ÿ])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TROCAS = Object.entries(SIGLAS).sort((a, b) => b[0].length - a[0].length).map(([de, para]) => [new RegExp(`(^|[^\\wÀ-ÿ])${escapar(de)}(?=$|[^\\wÀ-ÿ])`, 'g'), para]);
export function nomeLegivel(nome) {
  let t = titulo(String(nome || '').replace(/\s*-\s*PRUDENCIAL\s*$/i, '').trim());
  for (const [re, para] of TROCAS) t = t.replace(re, (m, a) => a + para);
  return t;
}

/** Texto em minúsculas, sem acento nem pontuação: a forma em que o motor da proposta compara nomes. */
export const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Como os extratos e as corretoras escrevem o emissor ("LCI CAIXA", "CDB BANCO C6", "BANCO BV"), por nome
// do IF.data. Fora desta tabela a chave sai do próprio nome, sem "banco", "bco", "S.A." e afins. Chave
// genérica demais ("brasil", "investimento") nunca entra sozinha.
// Pelo nome do IF.data sem o " - PRUDENCIAL", normalizado.
const APELIDOS = Object.fromEntries(Object.entries({
  ITAU: ['itau', 'itau unibanco'],
  BB: ['bb', 'banco do brasil'],
  'CAIXA ECONÔMICA FEDERAL': ['caixa', 'cef', 'caixa economica', 'caixa economica federal'],
  BRADESCO: ['bradesco'],
  SANTANDER: ['santander'],
  'BTG PACTUAL': ['btg', 'btg pactual'],
  XP: ['xp', 'banco xp'],
  SAFRA: ['safra'],
  'BCO COOPERATIVO SICREDI': ['sicredi', 'banco cooperativo sicredi'],
  'BANCO SICOOB': ['sicoob', 'bancoob'],
  BANRISUL: ['banrisul'],
  CITIBANK: ['citibank', 'citi'],
  VOTORANTIM: ['votorantim', 'bv', 'banco bv'],
  'JP MORGAN CHASE': ['jp morgan', 'jpmorgan', 'j p morgan'],
  INTER: ['banco inter', 'inter'],
  'BCO DO NORDESTE DO BRASIL S.A.': ['banco do nordeste', 'banco do nordeste do brasil', 'bnb'],
  PAGSEGURO: ['pagseguro', 'pagbank'],
  'ABC-BRASIL': ['abc brasil', 'abc'],
  'BCO DA AMAZONIA S.A.': ['banco da amazonia', 'basa'],
  'BANCO C6': ['c6', 'c6 bank'],
  'BANCO PAULISTA': ['banco paulista', 'paulista'],
  'BCO DO EST. DO PA S.A.': ['banpara', 'banco do estado do para', 'bco do est do pa'],
  'BCO DO EST. DE SE S.A.': ['banese', 'banco do estado de sergipe', 'bco do est de se'],
  'MERCANTIL DO BRASIL': ['mercantil do brasil', 'mercantil'],
  'INDUSTRIAL DO BRASIL': ['banco industrial do brasil', 'industrial do brasil'],
  'PARANÁ BANCO': ['parana banco'],
  'BANCO B3': ['banco b3'],
  'ABN AMRO': ['abn amro'],
}).map(([k, v]) => [normalizar(k), v]));
// Palavras que não identificam ninguém: saem da chave automática ("BCO RABOBANK INTL BRASIL S.A." vira
// "rabobank"). Chave que sobra com menos de dois caracteres, ou genérica, não entra.
const VAZIAS = new Set(['bco', 'banco', 's', 'a', 'sa', 'bm', 'bi', 'cfi', 'ltda', 'intl', 'brasil', 'do', 'da', 'de', 'dos', 'das', 'e', 'investimento', 'investim', 'invest', 'financi', 'cambio', 'multiplo', 'dtvm', 'ip', 'est', 'pa', 'se']);
const GENERICAS = new Set(['bank', 'financeira', 'credito', 'industrial', 'brasil']);
const semPrudencial = (n) => String(n || '').replace(/\s*-\s*PRUDENCIAL\s*$/i, '').trim();
/** Chaves com que um extrato pode citar este emissor, normalizadas. */
export function chavesDoEmissor(nomeIfData) {
  const base = normalizar(semPrudencial(nomeIfData).replace(/S\/A/gi, 'SA'));
  const curadas = APELIDOS[base] || [];
  const nucleo = base.split(' ').filter((w) => !VAZIAS.has(w)).join(' ');
  const chaves = curadas.map(normalizar);
  if (nucleo.length >= 2 && !GENERICAS.has(nucleo)) chaves.push(nucleo);
  return [...new Set(chaves)];
}

/**
 * A linha de cadastro de um conglomerado prudencial, montada pelos membros dele.
 *
 * Até 18/11/2026 o IfDataCadastro trazia uma linha por conglomerado (código C..., "ITAU - PRUDENCIAL",
 * tipo B1, segmento S1). Desde 19/11/2026 a Olinda devolve só as instituições, em todas as data-bases
 * (conferido em 06/2026, 03/2026 e 12/2025), e os valores do Resumo continuam chaveados pelo
 * conglomerado: os 640 códigos C de 06/2026 ficavam sem tipo e o guia saía vazio. Cada instituição
 * ainda diz a que conglomerado pertence (`CodConglomeradoPrudencial`) e quem o lidera
 * (`CnpjInstituicaoLider`), e é daí que a linha sai:
 * - tipo: B1 se algum membro é B1, senão B2 se algum é B2, senão o do líder. Só pelo líder, 7 das 129
 *   de 06/2026 ficavam de fora (Crefisa, Omni, PagSeguro, PicPay e StoneX entre elas) e 2 trocavam
 *   de tipo: são grupos liderados por financeira, instituição de pagamento ou corretora, com um banco
 *   dentro;
 * - controle, segmento, UF e CNPJ: os do líder, o membro cujo código é o CNPJ líder;
 * - nome: o do último guia gerado aqui para o mesmo código (`nomeConhecido`, o nome que a API dava,
 *   de onde saem as chaves e os apelidos do extrato) ou, para grupo que nunca entrou num guia, o do líder.
 * Contra o cadastro antigo de 06/2026: as mesmas 129 instituições b1 e b2, com tipo, controle,
 * segmento, UF e CNPJ iguais nas 129. Sem membro ou sem líder no cadastro devolve null: o código fica
 * "sem cadastro" e `conferirGuia` recusa o guia, em vez de adivinhar o tipo.
 */
export function conglomeradoPelosMembros(cod, membros, nomeConhecido = null) {
  if (!membros?.length) return null;
  const cnpj = membros.map((m) => m.CnpjInstituicaoLider).find(Boolean) || null;
  const lider = membros.find((m) => m.CodInst === cnpj);
  if (!lider) return null;
  const tipos = new Set(membros.map((m) => String(m.Tcb || '').toUpperCase()));
  const Tcb = tipos.has('B1') ? 'B1' : tipos.has('B2') ? 'B2' : lider.Tcb;
  return {
    CodInst: cod, NomeInstituicao: nomeConhecido || lider.NomeInstituicao, Tcb, Tc: lider.Tc, Sr: lider.Sr, Uf: lider.Uf,
    CnpjInstituicaoLider: cnpj, pelosMembros: true,
  };
}

/**
 * Linhas do universo coberto (b1 e b2), a partir da API: valores do Resumo e o cadastro da data-base.
 * `nomesConhecidos` (código -> nome no último guia) só entra quando o cadastro não traz a linha do
 * conglomerado e ela é montada pelos membros (`conglomeradoPelosMembros`).
 */
export function linhasDoIfData(valores, cadastro, { nomesConhecidos = {} } = {}) {
  const porCod = new Map();
  for (const v of valores || []) {
    if (!porCod.has(v.CodInst)) porCod.set(v.CodInst, {});
    porCod.get(v.CodInst)[String(v.NomeColuna || '').replace(/\s+/g, ' ').trim()] = Number.isFinite(v.Saldo) ? v.Saldo : null;
  }
  const cad = new Map((cadastro || []).map((c) => [c.CodInst, c]));
  const membros = new Map();
  for (const c of cadastro || []) {
    const g = c.CodConglomeradoPrudencial;
    if (!g) continue;
    if (!membros.has(g)) membros.set(g, []);
    membros.get(g).push(c);
  }
  const linhas = [];
  linhas.semCadastro = 0;
  linhas.pelosMembros = 0;
  for (const [cod, x] of porCod) {
    const c = cad.get(cod) || (/^C/.test(cod) ? conglomeradoPelosMembros(cod, membros.get(cod), nomesConhecidos?.[cod]) : null);
    // Instituição com valor e sem cadastro não tem tipo: não dá para saber se é banco. Fica contada.
    if (!c) { linhas.semCadastro++; continue; }
    if (!TIPOS_COBERTOS.includes(String(c.Tcb || '').toLowerCase())) continue;
    if (c.pelosMembros) linhas.pelosMembros++;
    const pl = x['Patrimônio Líquido'];
    const lucro = x['Lucro Líquido'];
    linhas.push({
      cod, nomeIfData: c.NomeInstituicao, nome: nomeLegivel(c.NomeInstituicao), tcb: String(c.Tcb).toLowerCase(), controle: CONTROLE[c.Tc] || null,
      sr: c.Sr || null, uf: c.Uf || null, cnpjLider: c.CnpjInstituicaoLider || null,
      ativo: x['Ativo Total'] ?? null, carteiraCredito: x['Carteira de Crédito'] ?? null, tvm: x['Títulos e Valores Mobiliários'] ?? null,
      captacoes: x['Captações'] ?? null, passivoExigivel: x['Passivo Exigível'] ?? null, pl: pl ?? null, lucro: lucro ?? null,
      patrimonioReferencia: x['Patrimônio de Referência para Comparação com o RWA (e)'] ?? null,
      basileia: x['Índice de Basileia'] ?? null, imobilizacao: x['Índice de Imobilização'] ?? null,
      roe: fin(pl) && pl > 0 && fin(lucro) ? lucro / pl : null,
    });
  }
  return linhas;
}

/** O guia de uma data-base: cada instituição com o nível, os sinais e as chaves para o motor da proposta. */
export function guiaDoIfData({ anoMes, valores, cadastro, cortes = CORTES, nomesConhecidos = {} }) {
  if (!/^\d{6}$/.test(String(anoMes))) throw new Error(`Data-base AAAAMM inválida: ${anoMes}.`);
  const periodo = periodoDoLucro(anoMes);
  const linhas = linhasDoIfData(valores, cadastro, { nomesConhecidos });
  const instituicoes = linhas.map((i) => ({ ...i, tier: classificar(i, cortes), sinais: sinaisDeAtencao(i, periodo, cortes), chaves: chavesDoEmissor(i.nomeIfData) }));
  if (!instituicoes.length) throw new Error(`IF.data ${anoMes}: nenhuma instituição b1 ou b2. Resposta vazia ou com erro; o guia não sai sem dado.`);
  instituicoes.sort((a, b) => ORDEM_DOS_TIERS.indexOf(a.tier) - ORDEM_DOS_TIERS.indexOf(b.tier) || (b.ativo ?? -1) - (a.ativo ?? -1));
  const contagem = Object.fromEntries(ORDEM_DOS_TIERS.map((t) => [t, instituicoes.filter((i) => i.tier === t).length]));
  return {
    anoMes: String(anoMes), dataBase: `${String(anoMes).slice(4, 6)}/${String(anoMes).slice(0, 4)}`, dataCorte: fimDoMes(anoMes),
    periodoDoLucro: periodo, cortes, total: instituicoes.length, contagem, instituicoes, semCadastro: linhas.semCadastro,
    cadastroPelosMembros: linhas.pelosMembros,
    hashConteudo: hashDoGuia(instituicoes),
    fonte: 'Banco Central do Brasil, IF.data: Conglomerados Prudenciais e Instituições Independentes, relatório Resumo',
  };
}

/**
 * Impressão digital do conteúdo (código, nível e indicadores de cada instituição, na ordem do código):
 * é por ela que a rodada agendada percebe que o Bacen revisou uma data-base já gerada.
 */
export function hashDoGuia(instituicoes) {
  const txt = JSON.stringify([...instituicoes].sort((a, b) => a.cod.localeCompare(b.cod)).map((i) => [i.cod, i.tier, i.sr, i.ativo, i.pl, i.lucro, i.basileia, i.imobilizacao]));
  let h = 2166136261; // FNV-1a de 32 bits: basta para "mudou ou não"
  for (let k = 0; k < txt.length; k++) { h ^= txt.charCodeAt(k); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Problemas que impedem o guia de sair (o Research não publica número quebrado). */
export function conferirGuia(guia, anterior = null) {
  const p = [];
  if (guia.total < 50) p.push(`só ${guia.total} instituições b1/b2 (a de 06/2026 tinha 129): resposta parcial da API?`);
  if (anterior && guia.total < anterior.total * 0.9) p.push(`${guia.total} instituições contra ${anterior.total} na data-base ${anterior.dataBase}: queda de mais de 10%.`);
  if (guia.contagem['sem dados'] > guia.total * 0.2) p.push(`${guia.contagem['sem dados']} de ${guia.total} sem Basileia: data-base incompleta na API?`);
  if (guia.semCadastro > 0) p.push(`${guia.semCadastro} código(s) com valores e sem cadastro na data-base: o tipo deles não se sabe.`);
  return p;
}

function fimDoMes(anoMes) {
  const a = Number(String(anoMes).slice(0, 4)); const m = Number(String(anoMes).slice(4, 6));
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

/**
 * Tier de um emissor pelo nome que o extrato traz, pelo guia: vence a chave MAIS LONGA que aparece no nome,
 * por palavra inteira. Com "a primeira que casar", como o `tierDoEmissor` de hoje, "Banco Caixa Geral"
 * casava com "caixa" e saía como a Caixa Econômica (Tier 1).
 */
export function tierPeloGuia(nome, guia) {
  const n = ` ${normalizar(nome)} `;
  let melhor = null;
  for (const i of guia.instituicoes) for (const k of i.chaves) if (n.includes(` ${k} `) && (!melhor || k.length > melhor.chave.length)) melhor = { chave: k, instituicao: i };
  return melhor ? { tier: melhor.instituicao.tier, instituicao: melhor.instituicao.nome, chave: melhor.chave } : { tier: 'sem dados', instituicao: null, chave: null };
}

/** Mudanças de nível entre duas data-bases, pelo código da instituição no IF.data. */
export function mudancasDeTier(antes, depois) {
  const a = new Map((antes?.instituicoes || []).map((i) => [i.cod, i]));
  const out = [];
  for (const i of depois.instituicoes) {
    const x = a.get(i.cod);
    if (!x) { out.push({ cod: i.cod, nome: i.nome, de: null, para: i.tier, motivo: 'entrou no universo' }); continue; }
    if (x.tier !== i.tier) out.push({ cod: i.cod, nome: i.nome, de: x.tier, para: i.tier, basileiaAntes: x.basileia, basileiaDepois: i.basileia, imobilizacaoAntes: x.imobilizacao, imobilizacaoDepois: i.imobilizacao });
  }
  const d = new Set(depois.instituicoes.map((i) => i.cod));
  for (const x of antes?.instituicoes || []) if (!d.has(x.cod)) out.push({ cod: x.cod, nome: x.nome, de: x.tier, para: null, motivo: 'saiu do universo' });
  return out;
}

/**
 * Cartão `emissores-bancarios` no formato do contrato da The Link Research (CONTRATO-CARTOES.md §3):
 * front-matter e um bloco ```json com `tiers[[tier, [nomes]]]` e `fgc`. Vai também a tabela completa,
 * para quem lê o cartão conferir o motivo de cada nível. Uma chave em dois tiers é erro: a chave que casa
 * com dois emissores de níveis diferentes sai do cartão e fica listada em `ambiguas`.
 */
export function cartaoDoGuia(guia, { versao, publicadoEm, vigenciaAte, responsavel = 'a definir pela The Link Research', status = 'rascunho' } = {}) {
  const dono = new Map();
  const ambiguas = new Set();
  for (const i of guia.instituicoes) for (const k of i.chaves) {
    if (dono.has(k) && dono.get(k).tier !== i.tier) ambiguas.add(k);
    else if (!dono.has(k)) dono.set(k, i);
  }
  const tiers = ORDEM_DOS_TIERS.map((t) => [t, [...dono.entries()].filter(([k, i]) => i.tier === t && !ambiguas.has(k)).map(([k]) => k)]);
  const vigencia = vigenciaAte || fimDoMes(somarMeses(guia.anoMes, 7));
  const meta = {
    card_id: 'emissores-bancarios', versao: versao || `3.0-ifdata-${guia.anoMes.slice(0, 4)}-${guia.anoMes.slice(4)}`,
    data_corte: guia.dataCorte, vigencia_ate: vigencia, cadencia: 'trimestral', autor: 'The Link Research', responsavel,
    publicado_em: publicadoEm || new Date().toISOString().slice(0, 10), status, fonte: `BCB IF.data, data-base ${guia.dataBase}`,
  };
  const dados = {
    tiers, fgc: { tetoPorInstituicao: TETO_FGC }, ambiguas: [...ambiguas],
    metodologia: { cortes: guia.cortes, ordem: 'Tier 3 (Basileia abaixo do mínimo ou imobilização acima do máximo), Tier 1 (S1, ou ativo e Basileia acima dos cortes), Tier 2 (demais com dados), sem dados (Basileia não informada)', periodoDoLucro: guia.periodoDoLucro },
    instituicoes: guia.instituicoes.map((i) => ({ cod: i.cod, nome: i.nome, tier: i.tier, sr: i.sr, controle: i.controle, ativoBi: arred(i.ativo / 1e9, 1), plBi: arred(i.pl / 1e9, 1), basileia: arred(i.basileia * 100, 2), imobilizacao: arred(i.imobilizacao * 100, 2), lucroMi: arred(i.lucro / 1e6, 0), sinais: i.sinais, chaves: i.chaves })),
  };
  const linhas = Object.entries(meta).map(([k, v]) => `${k}: ${v}`);
  const md = `---\n${linhas.join('\n')}\n---\n# Cartão: emissores-bancarios\n\n> Guia de Renda Fixa · Emissores bancários, data-base ${guia.dataBase}: ${guia.total} instituições, ${guia.contagem[1]} para comprar, ${guia.contagem[2]} para comprar até o limite do FGC, ${guia.contagem[3]} para não comprar e ${guia.contagem['sem dados']} sem dados. Triagem de solvência e porte a partir do IF.data; não substitui rating, inadimplência, liquidez nem o rating interno da mesa.\n\n\`\`\`json\n${JSON.stringify(dados, null, 2)}\n\`\`\`\n`;
  return { meta, dados, markdown: md };
}

const arred = (v, c) => (fin(v) ? Math.round(v * 10 ** c) / 10 ** c : null);
function somarMeses(anoMes, n) {
  const a = Number(String(anoMes).slice(0, 4)); const m = Number(String(anoMes).slice(4, 6)) - 1 + n;
  return `${a + Math.floor(m / 12)}${String((m % 12) + 1).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ API do IF.data (Olinda)

const BASE = 'https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET sem codificar o caminho (a aspa do parâmetro de texto chega crua), no formato do fetch. */
export function obterCru(url, { headers = {} } = {}) {
  const m = /^https:\/\/([^/]+)(\/.*)$/.exec(url);
  if (!m) return Promise.reject(new Error(`URL inválida: ${url}`));
  return import('node:https').then(({ default: https }) => new Promise((ok, falha) => {
    const req = https.get({ host: m[1], path: m[2].replace(/ /g, '%20'), headers, timeout: 180000 }, (res) => {
      const pedacos = [];
      res.on('data', (c) => pedacos.push(c));
      res.on('end', () => { const corpo = Buffer.concat(pedacos).toString('utf8'); ok({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => corpo }); });
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado (180 s)')));
    req.on('error', falha);
  }));
}

/** GET com o tratamento do erro mascarado da Olinda e novas tentativas. */
async function olinda(url, { fetchFn = obterCru, tentativas = 5, intervaloMs = 30000 } = {}) {
  let ultimo = null;
  for (let t = 1; t <= tentativas; t++) {
    try {
      const r = await fetchFn(url, { headers: { 'User-Agent': 'prisma-research/1.0', Accept: 'application/json' } });
      const texto = await r.text();
      if (/^\s*\/\*/.test(texto)) throw new Error(`Olinda devolveu erro (HTTP ${r.status}): ${texto.replace(/\s+/g, ' ').slice(0, 120)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = JSON.parse(texto);
      if (!Array.isArray(j.value)) throw new Error('resposta sem a lista "value"');
      return j.value;
    } catch (e) {
      ultimo = e;
      if (t < tentativas) await espera(intervaloMs * t);
    }
  }
  throw new Error(`IF.data indisponível depois de ${tentativas} tentativas: ${ultimo?.message}`);
}

/** Valores do Resumo e cadastro de uma data-base (AAAAMM). Lista vazia = data-base ainda não publicada. */
export async function buscarIfData(anoMes, opcoes = {}) {
  const q = `@AnoMes=${anoMes}`;
  // A resposta inteira (3,8 MB de valores, 2,3 MB de cadastro): com `$select` a Olinda devolveu 500 em
  // todas as tentativas de 17/11/2026, e sem ele a mesma consulta passou.
  const valores = await olinda(`${BASE}/IfDataValores(AnoMes=@AnoMes,TipoInstituicao=@TipoInstituicao,Relatorio=@Relatorio)?${q}&@TipoInstituicao=1&@Relatorio='1'&$format=json`, opcoes);
  const cadastro = valores.length ? await olinda(`${BASE}/IfDataCadastro(AnoMes=@AnoMes)?${q}&$format=json`, opcoes) : [];
  return { anoMes: String(anoMes), valores, cadastro };
}

/** Fins de trimestre a partir de uma data, do mais recente para trás (AAAAMM). */
export function trimestresAte(hoje = new Date(), quantos = 4) {
  let a = hoje.getUTCFullYear(); let m = hoje.getUTCMonth() + 1;
  m -= m % 3;
  if (m === 0) { a -= 1; m = 12; }
  const out = [];
  for (let k = 0; k < quantos; k++) {
    out.push(`${a}${String(m).padStart(2, '0')}`);
    m -= 3; if (m <= 0) { m += 12; a -= 1; }
  }
  return out;
}

/** A data-base mais recente que a API já tem: procura do trimestre mais novo para trás. */
export async function ultimaDataBase({ hoje = new Date(), fetchFn = obterCru, ...opcoes } = {}) {
  for (const am of trimestresAte(hoje, 4)) {
    const v = await olinda(`${BASE}/IfDataValores(AnoMes=@AnoMes,TipoInstituicao=@TipoInstituicao,Relatorio=@Relatorio)?@AnoMes=${am}&@TipoInstituicao=1&@Relatorio='1'&$top=1&$format=json`, { fetchFn, ...opcoes });
    if (v.length) return am;
  }
  return null;
}
