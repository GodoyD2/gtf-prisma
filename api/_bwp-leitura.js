// Agente 1 · Consolidação: lê o extrato do cliente (PDF de corretora, print, Excel, CSV) e devolve
// as posições nas classes BW (11 desde a Revisão 2). É a única parte da proposta que chama o modelo antes da redação:
// ler um extrato bagunçado exige linguagem. Classificar e conferir NÃO: as regras de classe vêm do
// código (SKILL.md §Agente 1) e a conferência roda depois, aqui, sem o modelo.
//
// Sonnet em esforço baixo, uma chamada por arquivo. Medido na carta: ~US$ 2 por milhão de tokens
// de entrada; um PDF de 10 páginas fica na casa de US$ 0,10 a 0,20. Planilha vai como TEXTO, que
// custa uma fração do PDF e deixa conferir cada número contra a fonte.

import { TIPOS_PADRAO, PELA_TAXA, PELO_MANDATO, tiposEmTexto } from './_bw-regras.js';
import { chamarClaude, MODELO } from './_claude.js';
import { textoDoXlsx, abasDoXlsx } from './_planilha.js';
import { lerPlanilhaXp, indexador as indexadorDe } from './_bwp-xp.js';
import { CLASSES } from './_bwp-analise.js';
import { SUBCLASSES_FII, SUBCLASSE_A_CONFIRMAR, TIPOS_FII, classeNaVersao } from '../app/js/bw-classes.js';

const erro = (status, message) => Object.assign(new Error(message), { status });
const fin = Number.isFinite;

// Tipos de ativo: os da tabela das regras (api/_bw-regras.js). A lista estática é a do padrão;
// tipo novo criado na tela entra pelas regras vigentes na hora da leitura.
export const SUBCLASSES = TIPOS_PADRAO.map((t) => t.tipo);
export const TIPOS_EMISSOR = ['banco', 'financeira', 'securitizadora', 'FIDC', 'gestora', 'empresa', 'soberano', 'n_a'];
const FLAGS = ['[P/L CEGO]', '[A CONFIRMAR]', '[NÃO IDENTIFICADO]'];

export const TETO_LEITURA_USD = () => Number(process.env.PRISMA_BWP_TETO_USD || 1);
export const PREVISAO_LEITURA_USD = 0.3;
export const LIMITE_BYTES = 3.2 * 1024 * 1024; // a Function da Vercel recusa corpo acima de 4,5 MB, e base64 cresce 33%

const SISTEMA_BASE = `Você é o Agente 1 (Consolidação) da Brazil Wealth. Lê o extrato de UMA custódia de um
cliente e devolve as posições, uma por ativo, como a fonte mostra. Você não recomenda nada, não
classifica risco e não completa lacuna com suposição.

REGRAS DE LEITURA
1. Uma linha por POSIÇÃO individual. Extrato de corretora (XP, BTG, Itaú, Safra) traz um resumo por
   categoria E o detalhe por ativo: use só o detalhe, senão a carteira conta duas vezes. O total
   geral do resumo vai em "totalFonte".
2. "descricao" é o texto LITERAL da fonte, sem normalizar ("CDB BANCO C6 S.A. - JUN/2027").
3. "valor" é o saldo bruto atual (valor de mercado ou na curva) em reais na data do extrato. Número
   puro, ponto decimal, sem milhar: 180000.5. "aplicado" só se a fonte trouxer o valor aplicado ou o
   custo; "quantidade" e "precoMedio" só se a fonte trouxer. Campo ausente = null, nunca 0.
4. Valores na MOEDA DA FONTE, sem converter. Extrato em dólar (Avenue, Interactive Brokers, conta
   no exterior): "moeda" = "USD" e quantidade, preço médio, valor e aplicado em US$. Extrato
   brasileiro: "moeda" = "BRL". Quem converte é o Prisma, pelo câmbio que o consultor informa.
5. "vencimento" como AAAA-MM; sem vencimento, "n_a". "liquidez": "D+0", "D+1", "D+30" (cotização
   de fundo), ou "no_venc" (só no vencimento). Cotização de fundo SÓ se a fonte disser; sem isso,
   "" (vazio). Não deduza por coluna zerada nem pelo nome do fundo.
6. Marcas: [P/L CEGO] quando a fonte não mostra aplicado nem custo; [A CONFIRMAR] SÓ quando o
   valor da posição ou a identidade do ativo é duvidosa (data incoerente da corretora vai em aviso,
   não vira marca); [NÃO IDENTIFICADO] quando não dá para saber o que é o ativo.
   "indexador": "CDI%", "CDI+", "IPCA+", "Pré" ou null, e "taxa" o número naquele indexador
   (85 para 85% do CDI, 3 para CDI + 3%, 7.5 para IPCA + 7,5%, 13.5 para 13,5% a.a.).
   "domicilio": código do país (BR, US, IE, LU).
7. "evidencia": o trecho da fonte de onde saiu o valor (a linha ou a célula), curto e literal.
8. Datas de Excel podem vir como número serial (dias desde 30/12/1899): converta.
9. Exterior: símbolo com sufixo .XLON/.LN ou ISIN IE = UCITS irlandês, domicílio "IE"; ISIN LU =
   "LU"; ticker americano sem sufixo (VOO, AAPL) = "US". Fundo money market em dólar é RF Exterior.
   O nome curto da corretora ("B UCITS ETF ACC") não basta: use o símbolo para dizer o que é.
10. Fundo imobiliário e Fiagro: além do tipo, preencha "subclasseFii" com Tijolo, Papel High
    Grade, Papel High Yield, Híbrido, FoF ou Fiagro SÓ se a fonte disser (relatório do fundo,
    nome da estratégia na corretora). Sem isso, "[A CONFIRMAR]". Não deduza pelo ticker nem pelo
    nome do fundo. Para quem não é FII nem Fiagro, null.

TIPO DO ATIVO E CLASSE BW
Escolha o "subclasse" EXATO na tabela de tipos abaixo, pelo que o ativo É, nunca pela categoria da
corretora ("Renda Fixa > Inflação") nem pela meta do fundo ("IPCA + 5%"). A classe BW de cada tipo
está na tabela e o Prisma a aplica por código: "pela taxa" segue o indexador (CDI% ou CDI+ = RF
Pós-fixada; IPCA+ = RF Inflação; prefixado = RF Pré; título no exterior = RF Exterior); "pelo
mandato" é o seu juízo dentro do que a observação permite. Ativo que não encaixa em tipo nenhum:
"Outro" com [NÃO IDENTIFICADO]. NUNCA force por semelhança de nome.
{{TABELA_DE_TIPOS}}

TIPO DE EMISSOR: banco (CDB, LCI, LCA, LF), financeira (LC de financeira), securitizadora (CRI,
CRA), FIDC, gestora (fundo, FII, ETF), empresa (ação, debênture), soberano (Tesouro), n_a.

"avisos": problemas da fonte, em uma frase cada (página cortada, total que não fecha, posição sem
valor, visão consolidada sem detalhe). Só problema: o que bate não é aviso. "perguntas": o que
o consultor precisa responder.`;

function sistemaDaLeitura(regras) {
  const tipos = regras?.tipos || TIPOS_PADRAO;
  const extra = String(regras?.instrucoes?.leitura || '').trim();
  return `${SISTEMA_BASE.replace('{{TABELA_DE_TIPOS}}', tiposEmTexto(tipos))}${extra ? `\n\nINSTRUÇÕES DA CASA (editáveis em Regras)\n${extra}` : ''}`;
}

/**
 * Classe pela tabela de tipos, depois da leitura: o tipo decide, não o modelo. Classe fixa é
 * aplicada; "pela taxa" segue o indexador; "pelo mandato" aceita só as classes que o tipo permite.
 * Toda troca vira aviso, para o consultor ver o que o Prisma mudou.
 */
const MANDATO_PERMITE = {
  Ação: ['RV Conservadora', 'RV Agressiva', 'RV Exterior'], 'Fundo de ações': ['RV Conservadora', 'RV Agressiva'],
  ETF: ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'RV Conservadora', 'RV Agressiva', 'RV Exterior'],
  'Fundo no exterior': ['RV Exterior', 'RF Exterior'],
};
/**
 * Classe BW de uma posição pela tabela de tipos. `classes` é a régua da carta da proposta: com a de 10
 * classes (até novembro/2026), fundo imobiliário entra pela sub-classe (Regras da casa §2.1, D5); com a de
 * 11, em Fundos Imobiliários. A análise refaz isso com a carta em uso, então a troca de carta não pede
 * nova leitura.
 */
export function classePelaTabela(x, tipos = TIPOS_PADRAO, { classes = CLASSES } = {}) {
  const r = classePelaTabelaBruta(x, tipos);
  if (!TIPOS_FII.includes(x.subclasse)) return r;
  const naCarta = classeNaVersao({ ...x, classe: r.classe }, classes);
  if (naCarta === r.classe) return r;
  return { ...r, classe: naCarta, aviso: naCarta !== x.classe ? `${x.descricao}: classe trocada de ${x.classe} para ${naCarta} (fundo imobiliário na carta de ${classes.length} classes, sub-classe ${x.subclasseFii || SUBCLASSE_A_CONFIRMAR}).` : null };
}
function classePelaTabelaBruta(x, tipos) {
  const t = tipos.find((y) => y.tipo === x.subclasse);
  if (!t) return { classe: x.classe, aviso: null };
  if (t.classe === PELA_TAXA) {
    const porTaxa = x.domicilio && x.domicilio !== 'BR' ? 'RF Exterior' : { 'CDI%': 'RF Pós-fixada', 'CDI+': 'RF Pós-fixada', 'IPCA+': 'RF Inflação', 'Pré': 'RF Pré' }[x.indexador];
    if (!porTaxa) return { classe: x.classe, aviso: null };
    return { classe: porTaxa, aviso: porTaxa !== x.classe ? `${x.descricao}: classe trocada de ${x.classe} para ${porTaxa} pelo indexador (${x.subclasse}).` : null };
  }
  if (t.classe === PELO_MANDATO) {
    const permite = MANDATO_PERMITE[t.tipo];
    if (t.tipo === 'Fundo') return { classe: x.classe, aviso: `${x.descricao}: fundo sem classe CVM identificada; a classe ${x.classe} precisa de confirmação.`, confirmar: true };
    if (permite && !permite.includes(x.classe)) return { classe: permite[0], aviso: `${x.descricao}: ${x.subclasse} não pode ser ${x.classe}; ficou ${permite[0]} para confirmação.`, confirmar: true };
    return { classe: x.classe, aviso: null };
  }
  return { classe: t.classe, aviso: t.classe !== x.classe ? `${x.descricao}: classe trocada de ${x.classe} para ${t.classe} pela tabela de tipos (${x.subclasse}).` : null };
}

const posicaoSchema = {
  type: 'object', additionalProperties: false,
  required: ['descricao', 'moeda', 'classe', 'subclasse', 'emissor', 'emissorTipo', 'ticker', 'gestora', 'quantidade', 'precoMedio', 'valor', 'aplicado', 'vencimento', 'liquidez', 'indexador', 'taxa', 'domicilio', 'taxaAdm', 'flags', 'evidencia', 'subclasseFii'],
  properties: {
    descricao: { type: 'string' }, moeda: { type: 'string', enum: ['BRL', 'USD'] }, classe: { type: 'string', enum: CLASSES }, subclasse: { type: 'string', enum: SUBCLASSES },
    emissor: { anyOf: [{ type: 'string' }, { type: 'null' }] }, emissorTipo: { type: 'string', enum: TIPOS_EMISSOR }, ticker: { anyOf: [{ type: 'string' }, { type: 'null' }] }, gestora: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    quantidade: { anyOf: [{ type: 'number' }, { type: 'null' }] }, precoMedio: { anyOf: [{ type: 'number' }, { type: 'null' }] }, valor: { anyOf: [{ type: 'number' }, { type: 'null' }] }, aplicado: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    vencimento: { type: 'string' }, liquidez: { type: 'string' }, indexador: { anyOf: [{ type: 'string', enum: ['CDI%', 'CDI+', 'IPCA+', 'Pré'] }, { type: 'null' }] }, taxa: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Taxa contratada no indexador: 85 para 85% do CDI, 3 para CDI + 3%, 7.5 para IPCA + 7,5%, 13.5 para 13,5% a.a.' }, domicilio: { anyOf: [{ type: 'string' }, { type: 'null' }] }, taxaAdm: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    flags: { type: 'array', items: { type: 'string', enum: FLAGS } }, evidencia: { type: 'string' },
    subclasseFii: { anyOf: [{ type: 'string', enum: [...SUBCLASSES_FII, SUBCLASSE_A_CONFIRMAR] }, { type: 'null' }], description: 'Só FII e Fiagro: a sub-classe que a fonte informa; sem ela, [A CONFIRMAR].' },
  },
};
/** Esquema com a lista de tipos das regras vigentes. */
function esquemaDaLeitura(tipos) {
  const e = JSON.parse(JSON.stringify(ESQUEMA_LEITURA));
  e.properties.posicoes.items.properties.subclasse.enum = tipos.map((t) => t.tipo);
  return e;
}
export const ESQUEMA_LEITURA = {
  type: 'object', additionalProperties: false,
  required: ['custodia', 'cliente', 'perfilSuitability', 'dataExtrato', 'totalFonte', 'posicoes', 'avisos', 'perguntas'],
  properties: {
    custodia: { type: 'string', description: 'Nome da instituição do extrato.' },
    cliente: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Nome do titular, se o extrato trouxer.' },
    perfilSuitability: { anyOf: [{ type: 'string', enum: ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'] }, { type: 'null' }], description: 'Perfil de suitability impresso no extrato, se houver. Mapeie: Conservador; Moderado; Arrojado ou Sofisticado; Agressivo.' },
    dataExtrato: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'AAAA-MM-DD da posição.' },
    totalFonte: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Patrimônio total que a própria fonte informa, na moeda da fonte.' },
    posicoes: { type: 'array', items: posicaoSchema },
    avisos: { type: 'array', items: { type: 'string' } },
    perguntas: { type: 'array', items: { type: 'string' } },
  },
};

/** Arquivo do consultor → blocos da mensagem. Planilha e CSV viram texto; PDF e imagem vão como estão. */
export function conteudoDoArquivo({ nome = '', base64 = '' }) {
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length) throw erro(400, `${nome || 'Arquivo'} veio vazio.`);
  if (buf.length > LIMITE_BYTES) throw erro(413, `${nome} tem ${(buf.length / 1048576).toFixed(1).replace('.', ',')} MB; o limite é 3,2 MB por arquivo. Divida o PDF ou envie a planilha.`);
  const ext = (/\.([a-z0-9]+)$/i.exec(nome)?.[1] || '').toLowerCase();
  if (ext === 'pdf' || buf.subarray(0, 4).toString() === '%PDF') return { tipo: 'pdf', blocos: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }], texto: null };
  const imagem = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext];
  if (imagem) return { tipo: 'imagem', blocos: [{ type: 'image', source: { type: 'base64', media_type: imagem, data: base64 } }], texto: null };
  if (ext === 'xlsx' || ext === 'xlsm') { const texto = textoDoXlsx(buf); return { tipo: 'planilha', blocos: [{ type: 'text', text: `PLANILHA ${nome}\n${texto}` }], texto, xp: lerPlanilhaXp(abasDoXlsx(buf)) }; }
  if (ext === 'xls') throw erro(415, `${nome} está no formato antigo do Excel (.xls). Salve como .xlsx ou CSV e envie de novo.`);
  if (['csv', 'txt', 'tsv'].includes(ext)) { const texto = buf.toString('utf8'); return { tipo: 'texto', blocos: [{ type: 'text', text: `ARQUIVO ${nome}\n${texto}` }], texto }; }
  throw erro(415, `Formato de ${nome} não suportado. Envie PDF, imagem, .xlsx ou CSV.`);
}

/** O número aparece no texto da fonte? Aceita 180000,5 · 180.000,50 · 180000.5 · 180,000.50. */
export function numeroNaFonte(valor, texto) {
  if (!fin(valor) || !texto) return false;
  const limpo = texto.replace(/R\$\s?/g, '');
  const candidatos = [];
  for (const m of limpo.matchAll(/-?\d[\d.,]*/g)) {
    const s = m[0];
    const br = Number(s.replace(/\./g, '').replace(',', '.'));
    const us = Number(s.replace(/,/g, ''));
    for (const v of [br, us]) if (fin(v)) candidatos.push(v);
  }
  return candidatos.some((v) => Math.abs(v - valor) < 0.011 || Math.abs(v - valor) / Math.max(1, Math.abs(valor)) < 1e-6);
}

/**
 * Confere a leitura sem o modelo: valor que não está no texto da fonte, posição sem valor e soma que
 * não fecha com o total que a própria fonte informa viram aviso e [A CONFIRMAR], nunca correção.
 */
export function conferirLeitura(j, texto, { tipos = TIPOS_PADRAO } = {}) {
  const avisos = [...(j.avisos || [])];
  const posicoes = (j.posicoes || []).map((p) => {
    const x = { ...p, flags: [...new Set(p.flags || [])] };
    for (const k of Object.keys(x)) if (x[k] === null || x[k] === '') delete x[k];
    if (x.indexador && !['CDI%', 'CDI+', 'IPCA+', 'Pré'].includes(x.indexador)) x.indexador = indexadorDe(x.indexador) || undefined;
    if (x.domicilio) x.domicilio = { brasil: 'BR', 'estados unidos': 'US', eua: 'US', irlanda: 'IE', luxemburgo: 'LU' }[x.domicilio.toLowerCase()] || x.domicilio.toUpperCase().slice(0, 2);
    if (!fin(x.valor)) { x.flags.push('[A CONFIRMAR]'); avisos.push(`${x.descricao}: sem valor atual na leitura.`); x.valor = 0; }
    if (texto && x.valor && !numeroNaFonte(x.valor, texto)) { x.flags.push('[A CONFIRMAR]'); avisos.push(`${x.descricao}: o valor ${x.valor.toLocaleString('pt-BR')} não aparece na planilha.`); }
    if (!fin(x.aplicado) && !(fin(x.quantidade) && fin(x.precoMedio)) && !x.flags.includes('[P/L CEGO]')) x.flags.push('[P/L CEGO]');
    // Sub-classe de FII só pela fonte (Regras da casa §3); Fiagro é a própria sub-classe; quem não é FII não tem.
    if (TIPOS_FII.includes(x.subclasse)) x.subclasseFii = x.subclasse === 'Fiagro' ? 'Fiagro' : SUBCLASSES_FII.includes(x.subclasseFii) ? x.subclasseFii : SUBCLASSE_A_CONFIRMAR;
    else delete x.subclasseFii;
    { const c = classePelaTabela(x, tipos); if (c.aviso) avisos.push(c.aviso); x.classe = c.classe; if (c.confirmar) x.flags.push('[A CONFIRMAR]'); }
    if (x.subclasse === 'Fundo' && !x.liquidez) avisos.push(`${x.descricao}: a fonte não informa a cotização do fundo; preencha a liquidez (D+N) para entrar no cronograma.`);
    x.flags = [...new Set(x.flags)];
    return x;
  });
  const soma = posicoes.reduce((a, p) => a + (p.valor || 0), 0);
  const delta = fin(j.totalFonte) && j.totalFonte ? ((soma - j.totalFonte) / j.totalFonte) * 100 : null;
  if (fin(delta) && Math.abs(delta) > 0.5) avisos.push(`A soma lida (${soma.toLocaleString('pt-BR')}) difere do total da fonte (${j.totalFonte.toLocaleString('pt-BR')}) em ${delta.toFixed(2).replace('.', ',')}%. Falta página ou houve dupla contagem.`);
  return { posicoes, soma, delta, avisos };
}

/** Lê UM arquivo. Devolve posições já conferidas, sem AID: quem grava numera. */
export async function lerExtrato({ nome, base64, fetchFn, semChave = false, regras = null }) {
  const tipos = regras?.tipos || TIPOS_PADRAO;
  const arq = conteudoDoArquivo({ nome, base64 });
  // Excel da XP tem formato fixo: lido em código, exato e sem custo. Só vai ao modelo se tiver seção
  // que o leitor não conhece (lerPlanilhaXp devolve null).
  if (arq.xp) {
    const conf = conferirLeitura(arq.xp, arq.texto, { tipos });
    return { ...conf, custodia: arq.xp.custodia, dataExtrato: arq.xp.dataExtrato, totalFonte: arq.xp.totalFonte, perguntas: [], tipo: arq.tipo, custo: 0, modelo: arq.xp.leitor };
  }
  if (semChave) throw erro(503, 'Falta a chave da Anthropic no servidor (ANTHROPIC_API_KEY). O Excel da XP é lido sem ela; os demais arquivos, não.');
  const r = await chamarClaude({ rotulo: { origem: 'bw-proposta' },
    sistema: sistemaDaLeitura(regras), modelo: MODELO, esforco: 'low', maxTokens: 32000, esquema: esquemaDaLeitura(tipos),
    documentos: arq.blocos, tarefa: `Leia o extrato ${nome} (${arq.tipo}) e devolva as posições no esquema.`, fetchFn,
  });
  const conf = conferirLeitura(r.json, arq.texto, { tipos });
  return { ...conf, cliente: r.json.cliente || null, perfilSuitability: r.json.perfilSuitability || null, custodia: r.json.custodia, dataExtrato: r.json.dataExtrato, totalFonte: r.json.totalFonte, perguntas: r.json.perguntas || [], tipo: arq.tipo, custo: r.custo || 0, modelo: r.modelo || MODELO };
}
