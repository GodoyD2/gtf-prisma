/* Importação da Minha Carteira: extratos da B3, posição da corretora e planilhas (pedido do dono,
 * 17/11/2026: "com conexões com open finance talvez, corretoras, b3... deixe completo").
 *
 * Conexão automática pede contrato. A B3 licencia as APIs da Área Logada do Investidor a empresas, com
 * certificado e a autorização de cada investidor; o Open Finance de investimentos chega por um agregador
 * autorizado (Pluggy, Belvo), pago por conexão. Sem contrato, a ligação é pelo arquivo que o próprio
 * investidor baixa: o extrato da Área do Investidor (negociação, posição e movimentação, todas as
 * corretoras de uma vez), a posição consolidada da corretora e a planilha de outro consolidador. Nunca
 * pela senha da B3 do investidor. O caminho é o mesmo que um feed de API seguiria depois:
 *
 *   arquivo → linhas normalizadas (negócios, posições, movimentações) → plano por papel, conferido
 *   contra a posição da B3 → prévia na tela → aplicar, com desfazer.
 *
 * Regras do plano (cada uma evita um número errado):
 * - Negócio vira lançamento; provento, desdobramento, grupamento e bonificação NÃO: a carteira já aplica
 *   os do pacote (`pv` e `ev`), e lançar de novo contaria duas vezes. Na movimentação, "Transferência -
 *   Liquidação" é o mesmo negócio da negociação na data da liquidação: também não entra.
 * - O histórico do site começa no primeiro pregão do pacote. Negócio de antes vira uma posição inicial
 *   nessa data, com a quantidade e o custo médio acumulados até ali (taxas no custo), na escala do dia.
 * - Conferência por papel: venda além do que havia, ou a soma dos negócios diferente da posição da B3,
 *   põe o papel em quarentena com o motivo; os outros entram. Um papel não derruba a importação.
 * - Custo nunca é inventado: papel só na posição, sem negócio e sem preço médio, pede o preço médio.
 * - Importar de novo não duplica: cada negócio conta pelo número de vezes que já está na carteira
 *   (dois negócios iguais no mesmo dia são legítimos), a mesma regra do scripts/lancar.mjs.
 * - Tesouro Direto e renda fixa saem das abas deles na posição (`rf`, em `rfDaAba`) e o plano é o do
 *   research/importar-rf.js, que vira aplicação da carteira (cart.rf), não lançamento.
 *
 * Módulo puro (sem DOM), lido por import dinâmico na tela e testado em node
 * (tests/importar-carteira.test.mjs, com arquivos fictícios).
 */

const fin = Number.isFinite;
export const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------ números e datas */

/**
 * Número de célula: o do Excel chega como número; o texto vem no formato brasileiro ("R$ 1.234,56",
 * "26,09", "1.000" é mil, "(12,30)" é negativo) ou cru ("26.09").
 */
export function lerNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/R\$|US\$|\s| /g, '');
  if (!s || s === '-' || s === '--') return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const x = Number(s);
  return fin(x) ? (neg ? -x : x) : NaN;
}

/** Data de célula: "dd/mm/aaaa", "dd/mm/aa", ISO (com ou sem hora) ou o número de série do Excel. */
export function lerDataCelula(v) {
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10);
    return null;
  }
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(s);
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    const d = `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const real = new Date(`${d}T12:00:00Z`);
    return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === d ? d : null;
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return lerDataCelula(Number(s));
  return null;
}

/* ------------------------------------------------------------ .xlsx sem biblioteca */
// O .xlsx é um zip: lido pelo diretório central (o índice confiável), cada parte inflada com o
// DecompressionStream do navegador (e do node 18+). A mesma leitura do api/_planilha.js, no navegador.

const u16 = (b, p) => b[p] | (b[p + 1] << 8);
const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16)) + b[p + 3] * 0x1000000;

async function inflar(bytes) {
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Índice do zip: nome → { metodo, bruto }. Sem inflar nada ainda. */
export function indiceDoZip(bytes) {
  let fim = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (bytes[p] === 0x50 && bytes[p + 1] === 0x4b && bytes[p + 2] === 0x05 && bytes[p + 3] === 0x06) { fim = p; break; }
  }
  if (fim < 0) throw new Error('O arquivo não é um .xlsx válido (zip sem índice).');
  const total = u16(bytes, fim + 10);
  let p = u32(bytes, fim + 16);
  const dec = new TextDecoder('utf-8');
  const out = {};
  for (let i = 0; i < total; i++) {
    if (u32(bytes, p) !== 0x02014b50) break;
    const metodo = u16(bytes, p + 10);
    const tamanho = u32(bytes, p + 20);
    const nTam = u16(bytes, p + 28); const eTam = u16(bytes, p + 30); const cTam = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const nome = dec.decode(bytes.subarray(p + 46, p + 46 + nTam));
    const ini = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    out[nome] = { metodo, bruto: bytes.subarray(ini, ini + tamanho) };
    p += 46 + nTam + eTam + cTam;
  }
  return out;
}

async function parteDoZip(indice, nome) {
  const x = indice[nome];
  if (!x) return '';
  const bytes = x.metodo === 8 ? await inflar(x.bruto) : x.metodo === 0 ? x.bruto : null;
  if (!bytes) throw new Error('Compressão do .xlsx que o leitor não conhece.');
  // O Excel exportado pela XP prefixa toda tag com o namespace (<x:row>); o do Office não.
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '').replace(/<(\/?)[A-Za-z][\w.-]*:(?=[A-Za-z])/g, '<$1');
}
const desfazer = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const textoDosRuns = (xml) => desfazer([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const colunaDe = (ref) => [...ref.replace(/\d+/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Cada aba do .xlsx como linhas de células: texto, ou número quando a célula é numérica. */
export async function abasDoXlsx(bytes) {
  const z = indiceDoZip(bytes);
  const comum = z['xl/sharedStrings.xml'] ? [...(await parteDoZip(z, 'xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDosRuns(m[1])) : [];
  const wb = await parteDoZip(z, 'xl/workbook.xml');
  const rels = await parteDoZip(z, 'xl/_rels/workbook.xml.rels');
  const alvo = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const declaradas = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ nome: desfazer(/name="([^"]*)"/.exec(m[0])?.[1] || ''), rel: /r:id="([^"]+)"/.exec(m[0])?.[1] }));
  const lista = declaradas.length ? declaradas : Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).map((n, i) => ({ nome: `Aba ${i + 1}`, caminho: n }));
  const abas = [];
  for (const a of lista) {
    const caminho = a.caminho || `xl/${String(alvo[a.rel] || '').replace(/^\/?xl\//, '')}`;
    const xml = await parteDoZip(z, caminho);
    const linhas = [];
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const celulas = [];
      for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const tipo = /t="([^"]+)"/.exec(attrs)?.[1];
        const corpo = c[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
        let valor = '';
        if (tipo === 's') valor = comum[Number(v)] ?? '';
        else if (tipo === 'inlineStr') valor = textoDosRuns(corpo);
        else if (tipo === 'str' || tipo === 'e') valor = v !== undefined ? desfazer(v) : '';
        else if (tipo === 'b') valor = v === '1' ? 'VERDADEIRO' : 'FALSO';
        else if (v !== undefined) { const x = Number(v); valor = fin(x) ? x : desfazer(v); }
        const i = ref ? colunaDe(ref) : celulas.length;
        celulas[i] = typeof valor === 'string' ? valor.replace(/[\t\r\n]+/g, ' ').trim() : valor;
      }
      if (celulas.some((x) => x !== '' && x !== undefined)) linhas.push(Array.from(celulas, (x) => x ?? ''));
    }
    if (linhas.length) abas.push({ nome: a.nome, linhas });
  }
  return abas;
}

/* ------------------------------------------------------------ CSV e texto colado */

/** CSV, TSV (o que se cola do Excel) ou ponto e vírgula, com aspas. Uma aba só. */
export function lerCsv(texto, nome = 'Planilha') {
  const t = String(texto || '').replace(/^﻿/, '');
  const primeira = t.split(/\r?\n/).find((l) => l.trim()) || '';
  const conta = (d) => primeira.split(d).length - 1;
  const delim = [['\t', conta('\t')], [';', conta(';')], [',', conta(',')]].sort((a, b) => b[1] - a[1])[0][0];
  const linhas = [];
  let linha = []; let campo = ''; let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch;
    } else if (ch === '"' && !campo) aspas = true;
    else if (ch === delim) { linha.push(campo.trim()); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      linha.push(campo.trim()); campo = '';
      if (linha.some((x) => x)) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo.trim());
  if (linha.some((x) => x)) linhas.push(linha);
  return [{ nome, linhas }];
}

/** Arquivo do usuário (bytes) → abas. .xlsx pelo zip; o resto como texto (UTF-8, ou Windows-1252 do Excel antigo). */
export async function lerArquivo(nome, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return abasDoXlsx(b);
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) throw new Error('Arquivo .xls antigo: abra no Excel e salve como .xlsx (ou exporte em CSV).');
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) throw new Error('PDF ainda não é lido: baixe o extrato em Excel na Área do Investidor.');
  let texto = new TextDecoder('utf-8').decode(b);
  if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(b);
  return lerCsv(texto, String(nome || 'Planilha').replace(/\.[^.]+$/, ''));
}

/* ------------------------------------------------------------ cabeçalhos */

// Nomes de coluna aceitos, normalizados (sem acento, minúsculos), na ordem de preferência.
const ALIAS = {
  data: ['data do negocio', 'data do pregao', 'data da operacao', 'data operacao', 'data de negociacao', 'data da compra', 'data'],
  tipo: ['tipo de movimentacao', 'compra/venda', 'c/v', 'operacao c/v', 'tipo de operacao', 'operacao', 'natureza da operacao', 'tipo', 'lado'],
  mercado: ['mercado'],
  inst: ['instituicao', 'corretora', 'instituicao financeira', 'custodiante'],
  codigo: ['codigo de negociacao', 'codigo do ativo', 'codigo ativo', 'codigo', 'ticker', 'ativo', 'papel', 'acao', 'simbolo'],
  qtd: ['quantidade', 'qtd', 'qtde', 'quantidade negociada', 'qtd.'],
  preco: ['preco', 'preco unitario', 'preco por acao', 'preco de compra', 'preco/ajuste', 'cotacao', 'valor unitario'],
  valor: ['valor', 'valor da operacao', 'valor total', 'valor operacao', 'total', 'valor bruto'],
  taxas: ['taxas', 'corretagem', 'custos', 'emolumentos', 'impostos', 'outras taxas', 'taxa de liquidacao', 'iss', 'custo'],
};
const temAlias = (cab, campo) => cab.some((h) => ALIAS[campo].includes(h));
/** Índice da coluna de um campo (a primeira na ordem de preferência), ou -1. */
function indice(cab, campo) {
  for (const a of ALIAS[campo]) { const i = cab.indexOf(a); if (i >= 0) return i; }
  return -1;
}

/** Linha de cabeçalho: a primeira, entre as 20 primeiras, com pelo menos 3 nomes de coluna conhecidos. */
function acharCabecalho(linhas) {
  const conhecidos = new Set([...Object.values(ALIAS).flat(), 'entrada/saida', 'movimentacao', 'produto', 'preco unitario', 'valor da operacao', 'preco de fechamento', 'valor atualizado', 'conta']);
  for (let i = 0; i < Math.min(20, linhas.length); i++) {
    const cab = linhas[i].map((x) => norm(x));
    if (cab.filter((h) => conhecidos.has(h)).length >= 3) return i;
  }
  return -1;
}

/** O que é a aba, pelo cabeçalho. */
export function tipoDaAba(cab) {
  const tem = (h) => cab.includes(h);
  if (tem('entrada/saida') && tem('movimentacao') && tem('produto')) return 'b3-movimentacao';
  if (tem('data do negocio') && tem('codigo de negociacao')) return 'b3-negociacao';
  if (tem('produto') && tem('quantidade') && !temAlias(cab, 'data')) return 'b3-posicao';
  if (temAlias(cab, 'data') && temAlias(cab, 'codigo') && temAlias(cab, 'qtd') && (temAlias(cab, 'preco') || temAlias(cab, 'valor'))) return 'planilha';
  return null;
}

const ROTULO_FONTE = {
  'b3-negociacao': 'B3 · negociação', 'b3-movimentacao': 'B3 · movimentação', 'b3-posicao': 'B3 · posição',
  'xp-posicao': 'XP · posição consolidada', planilha: 'Planilha',
};
export const rotuloDaFonte = (f) => ROTULO_FONTE[f] || 'Arquivo';

/* ------------------------------------------------------------ extração */

function tipoDoNegocio(v, qtd) {
  const t = norm(v);
  if (/^(c|compra|buy|b|comprar|aplicacao)$/.test(t) || /^compra/.test(t)) return 'compra';
  if (/^(v|venda|sell|s|vender|resgate)$/.test(t) || /^venda/.test(t)) return 'venda';
  if (!t && fin(qtd)) return qtd < 0 ? 'venda' : 'compra';
  return null;
}
/** Mercado da B3: só o à vista e o fracionário (e o exercício, que é compra e venda da ação) viram lançamento. */
function motivoDoMercado(m) {
  const t = norm(m);
  if (!t || /vista|fracion|exercicio/.test(t)) return null;
  if (/opc/.test(t)) return 'opção';
  if (/termo/.test(t)) return 'mercado a termo';
  if (/futuro/.test(t)) return 'mercado futuro';
  return `mercado ${String(m).trim()}`;
}
const codigoDoProduto = (p) => String(p || '').split(' - ')[0].trim().toUpperCase().replace(/\s+/g, '');
const MESES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
/**
 * Data da posição pelo nome do arquivo: "posicao-2026-11-16-...", e os relatórios consolidados da Área do
 * Investidor, "relatorio-consolidado-mensal-2026-janeiro" (o fim do mês) e "...-anual-2025" (31/12).
 */
export function dataDoNome(nome) {
  const s = norm(nome);
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /mensal[-_ ](\d{4})[-_ ]([a-z]+)/.exec(s);
  if (m && MESES[m[2]]) return new Date(Date.UTC(Number(m[1]), MESES[m[2]], 0)).toISOString().slice(0, 10);
  m = /anual[-_ ](\d{4})/.exec(s);
  return m ? `${m[1]}-12-31` : null;
}

/** Negócios de uma aba da negociação da B3 ou de uma planilha. */
function negociosDaAba(linhas, iCab, fonte, arquivo, ignorados) {
  const cab = linhas[iCab].map((x) => norm(x));
  const I = Object.fromEntries(Object.keys(ALIAS).map((k) => [k, indice(cab, k)]));
  const iTaxas = cab.map((h, i) => (ALIAS.taxas.includes(h) ? i : -1)).filter((i) => i >= 0);
  const faltam = ['data', 'codigo', 'qtd'].filter((k) => I[k] < 0).concat(I.preco < 0 && I.valor < 0 ? ['preço'] : []);
  if (faltam.length) throw new Error(`${arquivo}: faltam as colunas ${faltam.join(', ')}.`);
  const out = [];
  for (let k = iCab + 1; k < linhas.length; k++) {
    const l = linhas[k];
    const cod = String(l[I.codigo] ?? '').trim().toUpperCase().replace(/\s+/g, '');
    if (!cod || /^total/i.test(cod)) continue;
    const dt = lerDataCelula(l[I.data]);
    let qtd = lerNum(l[I.qtd]);
    const tipo = tipoDoNegocio(I.tipo >= 0 ? l[I.tipo] : '', qtd);
    const linha = k + 1;
    if (!dt || !fin(qtd) || qtd === 0) { ignorados.push({ motivo: 'linha sem data ou sem quantidade', codigo: cod, arquivo, linha }); continue; }
    if (!tipo) { ignorados.push({ motivo: 'operação que não é compra nem venda', codigo: cod, arquivo, linha }); continue; }
    qtd = Math.abs(qtd);
    let preco = I.preco >= 0 ? Math.abs(lerNum(l[I.preco])) : NaN;
    const valor = I.valor >= 0 ? Math.abs(lerNum(l[I.valor])) : NaN;
    if (!(preco > 0) && valor > 0) preco = valor / qtd;
    if (!(preco > 0)) { ignorados.push({ motivo: 'negócio sem preço', codigo: cod, arquivo, linha }); continue; }
    const mercado = I.mercado >= 0 ? l[I.mercado] : '';
    const motivo = motivoDoMercado(mercado);
    if (motivo) { ignorados.push({ motivo, codigo: cod, arquivo, linha }); continue; }
    const taxas = Math.round(iTaxas.reduce((s, i) => { const x = Math.abs(lerNum(l[i])); return s + (fin(x) ? x : 0); }, 0) * 100) / 100;
    const inst = I.inst >= 0 ? String(l[I.inst] ?? '').trim() : '';
    out.push({ dt, tipo, codigo: cod, qtd, preco, ...(taxas > 0 ? { taxas } : {}), ...(inst ? { inst } : {}), fonte, arquivo, linha });
  }
  return out;
}

/** Posição da B3, aba por aba (ações, BDR, ETF, fundos). Tesouro e renda fixa vão para `rfDaAba`. */
function posicoesDaAba(aba, iCab, arquivo, ignorados) {
  const cab = aba.linhas[iCab].map((x) => norm(x));
  const iProd = cab.indexOf('produto');
  const iCod = cab.indexOf('codigo de negociacao');
  const iQtd = cab.indexOf('quantidade');
  const iInst = cab.indexOf('instituicao');
  const iVal = cab.findIndex((h) => /^valor atualizado/.test(h));
  const iPreco = cab.indexOf('preco de fechamento');
  const out = [];
  for (let k = iCab + 1; k < aba.linhas.length; k++) {
    const l = aba.linhas[k];
    const produto = String(l[iProd] ?? '').trim();
    if (!produto || /^total/i.test(produto) || produto === '-') continue;
    const qtd = lerNum(l[iQtd]);
    if (!fin(qtd) || qtd <= 0) continue;
    const inst = iInst >= 0 ? String(l[iInst] ?? '').trim() : '';
    if (iCod < 0) { ignorados.push({ motivo: 'posição sem código de negociação', codigo: produto, arquivo, linha: k + 1 }); continue; }
    const cod = String(l[iCod] ?? '').trim().toUpperCase();
    if (!cod) { ignorados.push({ motivo: 'posição sem código de negociação', codigo: produto, arquivo, linha: k + 1 }); continue; }
    out.push({ codigo: cod, qtd, ...(inst ? { inst } : {}), produto, valor: iVal >= 0 ? lerNum(l[iVal]) : NaN, preco: iPreco >= 0 ? lerNum(l[iPreco]) : NaN, aba: aba.nome, fonte: 'b3-posicao', arquivo, linha: k + 1 });
  }
  return out;
}

/*
 * Tesouro Direto e renda fixa da posição. Abas "Tesouro Direto" e "Renda Fixa" do extrato de posição, ou
 * "Posição - Tesouro Direto" e "Posição - Renda Fixa" do relatório consolidado mensal e anual. Cabeçalhos
 * vistos (17/11/2026, em leitores abertos desses arquivos; o do Tesouro numa planilha real, sem linhas):
 *   Tesouro: Produto, Instituição, Código ISIN, Indexador, Vencimento, Quantidade, Quantidade Disponível,
 *            Quantidade Indisponível, Motivo, Valor Aplicado, Valor bruto, Valor líquido, Valor Atualizado
 *   Renda fixa: Produto ("CDB - ..."), Instituição, Emissor, Código, Indexador, Data de Emissão, Vencimento,
 *            Quantidade, Valor Atualizado CURVA, Valor Atualizado MTM (e outras)
 * Nenhuma linha de dado dessas abas foi vista: por isso só produto, quantidade e uma coluna de valor são
 * exigidas, o resto é opcional e casado por nome tolerante. A posição não traz a taxa contratada nem a data
 * da compra; se um dia trouxer (ou se a planilha for de outra fonte), as colunas abaixo preenchem.
 */
const COL_RF = {
  produto: ['produto'],
  inst: ['instituicao', 'corretora', 'custodiante', 'instituicao financeira'],
  isin: ['codigo isin', 'codigo isin / distribuicao', 'isin'],
  codigo: ['codigo', 'codigo do titulo', 'codigo do ativo', 'codigo cetip'],
  emissor: ['emissor', 'emitente'],
  indexador: ['indexador', 'indice'],
  venc: ['vencimento', 'data de vencimento', 'data do vencimento'],
  emissao: ['data de emissao', 'emissao', 'data da emissao'],
  qtd: ['quantidade'],
  aplicado: ['valor aplicado', 'valor investido', 'total aplicado'],
  bruto: ['valor bruto'],
  atualizado: ['valor atualizado'],
  curva: ['valor atualizado curva', 'valor na curva', 'valor curva'],
  mtm: ['valor atualizado mtm', 'valor a mercado', 'valor mtm'],
  taxa: ['taxa', 'taxa contratada', 'taxa de compra', 'taxa da aplicacao', 'taxa de aplicacao', 'rentabilidade contratada'],
  aplicacao: ['data de aplicacao', 'data da aplicacao', 'data de compra', 'data da compra', 'data de inicio'],
};
/** A aba é de Tesouro ou renda fixa? Pelo nome ou pelas colunas que só elas têm. */
export function ehAbaRf(nomeAba, cab) {
  if (/tesouro|renda fixa/.test(norm(nomeAba))) return true;
  return cab.includes('indexador') || cab.some((h) => /^valor atualizado (curva|mtm)/.test(h)) || (cab.includes('vencimento') && !cab.includes('codigo de negociacao'));
}
const ehTesouro = (produto) => /^(tesouro|ltn|lft|ntn)\b/.test(norm(produto));
function rfDaAba(aba, iCab, arquivo, ignorados) {
  const cab = aba.linhas[iCab].map((x) => norm(x));
  const I = Object.fromEntries(Object.entries(COL_RF).map(([k, nomes]) => [k, cab.findIndex((h) => nomes.includes(h))]));
  const temValor = ['aplicado', 'bruto', 'atualizado', 'curva', 'mtm'].some((k) => I[k] >= 0);
  const falta = I.qtd < 0 ? 'Quantidade' : !temValor ? 'de valor (Valor Atualizado)' : null;
  const out = [];
  for (let k = iCab + 1; k < aba.linhas.length; k++) {
    const l = aba.linhas[k];
    const cel = (i) => (i >= 0 ? String(l[i] ?? '').trim() : '');
    const num = (i) => (i >= 0 ? lerNum(l[i]) : NaN);
    const produto = cel(I.produto);
    if (!produto || /^total/i.test(produto) || produto === '-') continue;
    if (falta) { ignorados.push({ motivo: `Tesouro e renda fixa: a aba ${aba.nome} veio sem a coluna ${falta}`, codigo: produto, arquivo, linha: k + 1 }); continue; }
    const qtd = num(I.qtd);
    if (!fin(qtd) || qtd <= 0) continue;
    const td = ehTesouro(produto) || (/tesouro/.test(norm(aba.nome)) && !/ - /.test(produto));
    const pos = (...v) => v.find((x) => fin(x) && x > 0) ?? null;
    const valor = td ? pos(num(I.atualizado), num(I.bruto), num(I.curva), num(I.mtm)) : pos(num(I.curva), num(I.mtm), num(I.atualizado), num(I.bruto));
    if (!valor) { ignorados.push({ motivo: 'Tesouro e renda fixa sem valor na posição', codigo: produto, arquivo, linha: k + 1 }); continue; }
    const codigo = (td ? cel(I.isin) || cel(I.codigo) : cel(I.codigo) || cel(I.isin)).toUpperCase().replace(/\s+/g, '');
    out.push({
      classe: td ? 'TD' : 'RF', produto, ...(td ? {} : { prefixo: produto.split(' - ')[0].trim().toUpperCase() }),
      inst: cel(I.inst), cod: codigo && codigo !== '-' ? codigo.slice(0, 40) : null, emissor: cel(I.emissor) || null, indexador: cel(I.indexador) || null,
      venc: I.venc >= 0 ? lerDataCelula(l[I.venc]) : null, emissao: I.emissao >= 0 ? lerDataCelula(l[I.emissao]) : null,
      qtd, valor, valorMtm: pos(num(I.mtm)), aplicado: pos(num(I.aplicado)),
      taxaTxt: cel(I.taxa) || null, aplicacao: I.aplicacao >= 0 ? lerDataCelula(l[I.aplicacao]) : null,
      aba: aba.nome, arquivo, linha: k + 1,
    });
  }
  return out;
}

/** Movimentação da B3: guardada para explicar diferenças na conferência; não vira lançamento. */
function movimentosDaAba(linhas, iCab, arquivo) {
  const cab = linhas[iCab].map((x) => norm(x));
  const I = { es: cab.indexOf('entrada/saida'), dt: cab.indexOf('data'), mov: cab.indexOf('movimentacao'), prod: cab.indexOf('produto'), inst: cab.indexOf('instituicao'), qtd: cab.indexOf('quantidade'), preco: cab.indexOf('preco unitario'), valor: cab.indexOf('valor da operacao') };
  const out = [];
  for (let k = iCab + 1; k < linhas.length; k++) {
    const l = linhas[k];
    const mov = String(l[I.mov] ?? '').trim();
    const dt = lerDataCelula(l[I.dt]);
    if (!mov || !dt) continue;
    out.push({ dt, sentido: /cred|entrada/.test(norm(l[I.es])) ? 'credito' : 'debito', mov, codigo: codigoDoProduto(l[I.prod]), produto: String(l[I.prod] ?? '').trim(), inst: I.inst >= 0 ? String(l[I.inst] ?? '').trim() : '', qtd: lerNum(l[I.qtd]), preco: I.preco >= 0 ? lerNum(l[I.preco]) : NaN, valor: I.valor >= 0 ? lerNum(l[I.valor]) : NaN, arquivo, linha: k + 1 });
  }
  return out;
}

/*
 * Posição Consolidada da XP (Excel). Formato conferido em 05/11/2026 (api/_bwp-xp.js): "XP" na primeira
 * célula, "Este é o seu patrimônio" com o total embaixo, blocos "98,4%|Ações" seguidos de "x%|Sub<TAB>
 * colunas" e as linhas. Daqui sai a renda variável com quantidade e preço médio e, desde 18/11/2026, a renda
 * fixa (`rfDaLinhaXp`) e os fundos (`fundoDaLinhaXp`); previdência, COE, cripto e o resto vão para a lista do
 * que não entrou.
 */
const RE_SECAO_XP = /^\s*[\d.,]+\s*%\s*\|\s*(.+)$/;
/*
 * Renda fixa da XP: cada linha é uma aplicação, com a data, a taxa contratada, o vencimento, o valor aplicado e
 * a posição. Cabeçalho visto num arquivo real (05/11/2026, só a subseção Pós-Fixada, com uma LCI e um CDB):
 *   Aplicação, Carência, Vencimento, Taxa ("85,00% CDI"), Disponível, Garantia, Valor aplicado, Posição, Valor líquido
 * "Disponível" não é a quantidade (no CDB vinha igual ao valor aplicado; na LCI, 1,00) e não é usado. As
 * subseções Inflação e Prefixada e as linhas de título público (NTN-B, LTN, LFT, Tesouro...) não foram vistas:
 * as colunas são casadas por nome, e o indexador sai da taxa ou, sem ele no texto ("12,50%"), da subseção.
 */
const COL_XP = {
  aplicacao: ['aplicacao', 'data aplicacao', 'data da aplicacao', 'data de aplicacao', 'data de compra', 'data da compra'],
  venc: ['vencimento', 'data de vencimento', 'data do vencimento'],
  taxa: ['taxa', 'taxa contratada', 'taxa de compra', 'taxa da aplicacao'],
  aplicado: ['valor aplicado', 'total aplicado', 'valor investido'],
  posicao: ['posicao', 'posicao a mercado', 'valor bruto', 'saldo bruto', 'valor atual'],
  liquido: ['valor liquido', 'saldo liquido'],
  qtd: ['quantidade', 'qtd', 'qtd.', 'qtd. total', 'quantidade total'],
};
const ehTituloPublico = (nome) => /^(tesouro|ltn|lft|ntn-?[bcf]?)\b/.test(norm(nome));
/** Indexador da linha, em texto que o `ixDoIndexador` do importar-rf.js lê: o da taxa, senão o da subseção. */
function indexadorXp(taxa, sub) {
  const t = norm(taxa);
  if (/igp/.test(t)) return 'IGP-M';
  if (/ipca|ipc-a/.test(t)) return 'IPCA';
  if (/selic/.test(t)) return 'SELIC';
  if (/cdi|\bdi\b/.test(t)) return 'DI';
  if (/\bpre\b|pre-?fix/.test(t)) return 'PREFIXADO';
  const s = norm(sub);
  if (/infla|ipca/.test(s)) return 'IPCA';
  if (/pos/.test(s)) return 'DI';
  if (/pre/.test(s)) return 'PREFIXADO';
  return null;
}
function rfDaLinhaXp(l, cab, { categoria, sub, nome, aba, arquivo, linha }, ignorados) {
  const I = Object.fromEntries(Object.entries(COL_XP).map(([k, nomes]) => [k, cab.findIndex((h, i) => i > 0 && nomes.includes(h))]));
  const num = (i) => (i >= 0 ? lerNum(l[i]) : NaN);
  const pos = (x) => (fin(x) && x > 0 ? x : null);
  const valor = pos(num(I.posicao));
  if (!valor) { ignorados.push({ motivo: 'renda fixa da XP sem a posição', codigo: nome, arquivo, linha }); return null; }
  const td = ehTituloPublico(nome) || /^tesouro/.test(categoria) || /^tesouro/.test(sub);
  const aplicado = pos(num(I.aplicado));
  const taxaTxt = I.taxa >= 0 ? String(l[I.taxa] ?? '').trim() : '';
  // "CDB BANCO XP S.A. - MAI/2028": o tipo é a primeira palavra; o emissor, o resto até o " - " do vencimento.
  const semVenc = nome.split(/\s+-\s+/)[0].trim();
  const prefixo = (norm(nome).match(/^[a-z]+/) || [''])[0].toUpperCase();
  const emissor = semVenc.replace(/^\S+\s*/, '').replace(/\s+S\.?\/?A\.?$/i, '').trim();
  return {
    classe: td ? 'TD' : 'RF', fonte: 'xp', produto: nome, ...(td ? { titulo: semVenc } : { prefixo }),
    inst: 'XP Investimentos', cod: null, emissor: td ? null : emissor || null, indexador: indexadorXp(taxaTxt, sub),
    venc: I.venc >= 0 ? lerDataCelula(l[I.venc]) : null, emissao: null, aplicacao: I.aplicacao >= 0 ? lerDataCelula(l[I.aplicacao]) : null,
    // Tesouro: a quantidade, só se a XP trouxer a coluna (senão o importar-rf.js calcula pelo valor aplicado). Renda
    // fixa: o valor aplicado faz o papel de quantidade (cai na mesma proporção num resgate parcial); sem ele, nenhuma
    // (o valor de hoje não serve: a valorização viraria aplicação na importação seguinte).
    qtd: td ? pos(num(I.qtd)) : aplicado, valor, valorMtm: null, aplicado, valorLiq: pos(num(I.liquido)),
    taxaTxt: taxaTxt || null, sub, aba, arquivo, linha,
  };
}
/*
 * Fundos de investimento da XP (pedido do dono, 18/11/2026: "faz os fundos da XP também"): cada linha é um fundo.
 * Cabeçalho visto no arquivo real (05/11/2026, subseção "Fundos de Renda Fixa Pós-Fixado", dois fundos):
 *   Data cota, Valor cota, Qtd. cotas, Em cotização, Posição, Valor líquido
 * Sem a data da aplicação, sem o valor aplicado e sem o CNPJ: o fundo entra pelo valor de hoje, e a quantidade de
 * cotas separa, na importação seguinte, aplicação e resgate da variação da cota (research/importar-rf.js).
 */
const COL_FUNDO_XP = {
  dataCota: ['data cota', 'data da cota'],
  valorCota: ['valor cota', 'valor da cota'],
  cotas: ['qtd. cotas', 'qtd cotas', 'quantidade de cotas', 'cotas'],
  cotizacao: ['em cotizacao'],
  posicao: ['posicao', 'posicao a mercado', 'valor bruto', 'saldo bruto'],
  liquido: ['valor liquido', 'saldo liquido'],
};
function fundoDaLinhaXp(l, cab, { sub, nome, aba, arquivo, linha }, ignorados) {
  const I = Object.fromEntries(Object.entries(COL_FUNDO_XP).map(([k, nomes]) => [k, cab.findIndex((h, i) => i > 0 && nomes.includes(h))]));
  const num = (i) => (i >= 0 ? lerNum(l[i]) : NaN);
  const pos = (x) => (fin(x) && x > 0 ? x : null);
  const valor = pos(num(I.posicao));
  const emCotizacao = pos(num(I.cotizacao));
  if (!valor) { ignorados.push({ motivo: emCotizacao ? 'fundo da XP sem posição, só com valor em cotização' : 'fundo da XP sem a posição', codigo: nome, arquivo, linha }); return null; }
  const cotas = pos(num(I.cotas));
  return {
    classe: 'RF', fonte: 'xp', tipo: 'FUNDO', produto: nome, inst: 'XP Investimentos', cod: null, emissor: null, indexador: null,
    venc: null, emissao: null, aplicacao: null, qtd: cotas, cotas, valorCota: pos(num(I.valorCota)),
    dataCota: I.dataCota >= 0 ? lerDataCelula(l[I.dataCota]) : null, emCotizacao, valor, valorMtm: null, aplicado: null,
    valorLiq: pos(num(I.liquido)), taxaTxt: null, sub, aba, arquivo, linha,
  };
}
function posicoesDaXp(abas, arquivo, ignorados) {
  const aba = abas.find((a) => norm(a.linhas[0]?.[0]) === 'xp' && a.linhas.some((l) => norm(l[0]) === 'este e o seu patrimonio'));
  if (!aba) return null;
  const L = aba.linhas;
  const iTot = L.findIndex((l) => norm(l[0]) === 'este e o seu patrimonio');
  const dataPosicao = (() => { const c = L[0].find((x) => /Conta:/i.test(String(x))); const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(c || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; })();
  const out = []; const rf = [];
  let categoria = ''; let sub = ''; let cab = null;
  for (let k = iTot + 2; k < L.length; k++) {
    const l = L[k];
    if (/^saldo (projetado|disponivel)/.test(norm(l[0]))) { cab = null; continue; }
    const secao = RE_SECAO_XP.exec(String(l[0] || ''));
    if (secao) {
      const titulos = l.slice(1).filter((x) => x && !/^R\$/.test(String(x)));
      if (titulos.length) { cab = l.map((x) => norm(x)); sub = norm(secao[1]); } else { categoria = norm(secao[1]); sub = ''; cab = null; }
      continue;
    }
    if (!cab || !l[0]) continue;
    const nome = String(l[0]).trim();
    // Tesouro pode vir como categoria ou como subseção com as colunas na própria linha, dentro ou fora da Renda Fixa:
    // a subseção vale só para as linhas dela (não muda a categoria das subseções que vêm depois).
    if (/^(renda fixa|tesouro|titulos publicos)/.test(categoria) || /^tesouro/.test(sub)) {
      const r = rfDaLinhaXp(l, cab, { categoria, sub, nome, aba: aba.nome, arquivo, linha: k + 1 }, ignorados);
      if (r) rf.push(r);
      continue;
    }
    if (/^fundos de investimento|^fundos$/.test(categoria)) {
      const r = fundoDaLinhaXp(l, cab, { sub, nome, aba: aba.nome, arquivo, linha: k + 1 }, ignorados);
      if (r) rf.push(r);
      continue;
    }
    const rv = /acoes|renda variavel|fundos imobiliarios|fii|etf|bdr|fiagro/.test(categoria);
    const iQtd = cab.findIndex((h) => /^(qtd|quantidade)/.test(h));
    const iPm = cab.findIndex((h) => /^preco medio/.test(h));
    if (!rv || iQtd < 0) { ignorados.push({ motivo: rv ? 'linha da XP sem quantidade' : `${categoria || 'seção da XP'}: ainda não entra`, codigo: nome, arquivo, linha: k + 1 }); continue; }
    const cod = nome.split(/\s/)[0].toUpperCase();
    const qtd = lerNum(l[iQtd]);
    if (!fin(qtd) || qtd <= 0) continue;
    const pm = iPm >= 0 ? lerNum(l[iPm]) : NaN;
    out.push({ codigo: cod, qtd, inst: 'XP Investimentos', produto: nome, ...(pm > 0 ? { pm } : {}), fonte: 'xp-posicao', arquivo, linha: k + 1 });
  }
  return { posicoes: out, rf, dataPosicao };
}

/**
 * Um arquivo lido (abas) → o que ele traz, normalizado. `nome` vai nas mensagens e dá a data da posição
 * quando o nome tem uma (o arquivo da B3 vem como "posicao-2026-11-16-....xlsx").
 */
export function extrair(nome, abas) {
  const ignorados = [];
  // `abasRf`: as abas de Tesouro ('TD') e de renda fixa ('RF') que o arquivo tem, mesmo vazias (tudo vendido): a
  // aplicação importada antes que não está nelas pode ser resgatada (research/importar-rf.js).
  const r = { arquivo: nome, fontes: new Set(), negocios: [], posicoes: [], movimentos: [], rf: [], abasRf: new Set(), ignorados, dataPosicao: dataDoNome(nome) };
  const xp = posicoesDaXp(abas, nome, ignorados);
  if (xp) {
    r.fontes.add('xp-posicao');
    r.posicoes.push(...xp.posicoes);
    r.rf.push(...xp.rf);
    if (xp.dataPosicao) r.dataPosicao = xp.dataPosicao;
    // `abasRf` é da posição da B3; o arquivo da XP é a conta inteira, e o importar-rf.js o reconhece pela fonte.
    return { ...r, fontes: [...r.fontes], abasRf: [] };
  }
  for (const aba of abas) {
    const iCab = acharCabecalho(aba.linhas);
    // Aba de Tesouro ou renda fixa que não dá para ler aparece em "não entram", com o nome, em vez de sumir.
    const abaRf = /tesouro|renda fixa/.test(norm(aba.nome));
    if (iCab < 0) { if (abaRf && aba.linhas.length > 1) ignorados.push({ motivo: `Tesouro e renda fixa: não reconheci o cabeçalho da aba ${aba.nome}`, codigo: aba.nome, arquivo: nome, linha: 1 }); continue; }
    const cab = aba.linhas[iCab].map((x) => norm(x));
    const tipo = tipoDaAba(cab) || (abaRf && cab.includes('produto') ? 'b3-posicao' : null);
    if (!tipo) continue;
    r.fontes.add(tipo);
    if (tipo === 'b3-negociacao' || tipo === 'planilha') r.negocios.push(...negociosDaAba(aba.linhas, iCab, tipo, nome, ignorados));
    else if (tipo === 'b3-posicao' && ehAbaRf(aba.nome, cab)) {
      const linhas = rfDaAba(aba, iCab, nome, ignorados);
      r.rf.push(...linhas);
      const n = norm(aba.nome);
      if (/tesouro/.test(n)) r.abasRf.add('TD'); else if (/renda fixa/.test(n)) r.abasRf.add('RF');
      for (const l of linhas) r.abasRf.add(l.classe);
    }
    else if (tipo === 'b3-posicao') r.posicoes.push(...posicoesDaAba(aba, iCab, nome, ignorados));
    else if (tipo === 'b3-movimentacao') r.movimentos.push(...movimentosDaAba(aba.linhas, iCab, nome));
  }
  return { ...r, fontes: [...r.fontes], abasRf: [...r.abasRf] };
}

/* ------------------------------------------------------------ códigos */

/*
 * Código antigo → o de hoje, nas trocas de nome de uma empresa só, com preço contínuo na emenda (a tabela
 * SUCESSOES do scripts/_sucessoes.mjs, invertida; o teste confere que as duas não se desencontram).
 * Fusão com relação de troca (a BRFS3 virando MBRF3) não está aqui: a quantidade mudaria.
 */
export const CODIGO_DE_HOJE = {
  ELET3: 'AXIA3', ELET6: 'AXIA6', EMBR3: 'EMBJ3', NTCO3: 'NATU3', CCRO3: 'MOTV3', TRPL4: 'ISAE4', TRPL3: 'ISAE3',
  MRFG3: 'MBRF3', ARZZ3: 'AZZA3', RRRP3: 'BRAV3', PETZ3: 'AUAU3', VIIA3: 'BHIA3', ALSO3: 'ALOS3', ODPV3: 'SAUD3',
  INBR32: 'INBR34', GUAR3: 'RIAA3',
};

/**
 * Código do arquivo → papel da carteira. `conhecido(t)` diz se o site acompanha o papel; `fora[t]` traz o
 * motivo de quem ficou de fora do consolidador. Devolve { t, de } ou { motivo }.
 */
export function resolverCodigo(cod, { conhecido, fora = {} }) {
  let c = String(cod || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!c) return { motivo: 'sem código' };
  if (/^TESOURO|^NTN|^LTN|^LFT/.test(c)) return { motivo: 'Tesouro Direto e renda fixa' };
  if (/F$/.test(c) && !conhecido(c) && c.length > 4) c = c.slice(0, -1); // mercado fracionário: PETR4F é PETR4
  // `de`: o código antigo, quando a empresa trocou de código (o fracionário não é troca).
  if (!conhecido(c) && CODIGO_DE_HOJE[c]) return conhecido(CODIGO_DE_HOJE[c]) ? { t: CODIGO_DE_HOJE[c], de: c } : { motivo: 'código que o Prisma não acompanha' };
  if (conhecido(c)) return { t: c };
  if (fora[c]) return { motivo: fora[c] };
  if (/^[A-Z]{4}[A-X]\d{1,3}[A-Z]?$/.test(c)) return { motivo: 'opção' };
  if (/^[A-Z]{4}(1|2|9|10|12|13|14|15)$/.test(c)) return { motivo: 'direito ou recibo de subscrição' };
  return { motivo: 'código que o Prisma não acompanha' };
}

/* ------------------------------------------------------------ plano */

const chave = (l) => `${l.dt}|${l.tipo}|${l.t}|${+l.qtd.toFixed(6)}|${+l.preco.toFixed(4)}`;
const ORDEM = { inicial: 0, compra: 1, venda: 2 };
const ordenarLanc = (lista) => [...lista].sort((a, b) => a.dt.localeCompare(b.dt) || ORDEM[a.tipo] - ORDEM[b.tipo]);
const EXPLICA = /bonifica|desdobr|grupament|fracao|leilao|subscri|direito|incorpora|cisao|conversao|resgate|amortiza|oferta|emprestimo|vencimento|atualiza|transferencia(?!\s*-\s*liquida)/;

/**
 * Plano da importação, papel por papel.
 *
 * @param o.carteira       a carteira de hoje ({ lancamentos })
 * @param o.extraidos      saídas de `extrair`, uma por arquivo
 * @param o.conhecido      (t) → o site acompanha o papel?
 * @param o.fora           motivos dos papéis fora do consolidador
 * @param o.primeiroDia    primeiro pregão do histórico do site
 * @param o.fatorAte       (t, dt) → fator para levar o lançamento de `dt` à escala de hoje
 * @param o.temPreco       (t, dt) → o site tem fechamento do papel até `dt`?
 * @param o.hoje           data de hoje (ISO)
 */
export function planejar({ carteira, extraidos, conhecido, fora = {}, primeiroDia, fatorAte, temPreco = () => true, hoje }) {
  const ignorados = [];
  for (const x of extraidos) ignorados.push(...x.ignorados);
  // Negócios: o mesmo negócio em dois arquivos (extratos de períodos que se sobrepõem, ou a B3 e a planilha
  // juntas) conta uma vez; dentro de um arquivo, cada linha conta.
  const contagem = new Map(); // chave → maior número de vezes num arquivo
  const exemplo = new Map();
  for (const x of extraidos) {
    const noArquivo = new Map();
    for (const n of x.negocios) {
      const r = resolverCodigo(n.codigo, { conhecido, fora });
      if (!r.t) { ignorados.push({ motivo: r.motivo, codigo: n.codigo, arquivo: n.arquivo, linha: n.linha }); continue; }
      const l = { dt: n.dt, tipo: n.tipo, t: r.t, qtd: n.qtd, preco: n.preco, ...(n.taxas ? { taxas: n.taxas } : {}), ...(n.inst ? { inst: n.inst } : {}), orig: n.fonte === 'planilha' ? 'planilha' : 'b3', ...(r.de ? { de: r.de } : {}) };
      const k = chave(l);
      noArquivo.set(k, (noArquivo.get(k) || 0) + 1);
      if (!exemplo.has(k)) exemplo.set(k, l);
    }
    for (const [k, c] of noArquivo) contagem.set(k, Math.max(contagem.get(k) || 0, c));
  }
  const negocios = [];
  for (const [k, c] of contagem) for (let i = 0; i < c; i++) negocios.push(exemplo.get(k));

  // Posições: a da B3 manda (todas as corretoras); a da XP vale para quem não está nela e dá o preço médio.
  const posB3 = new Map(); const posXp = new Map();
  let dataPosicao = null; let temPosicaoB3 = false;
  for (const x of extraidos) {
    if (x.fontes.includes('b3-posicao')) { temPosicaoB3 = true; if (x.dataPosicao && (!dataPosicao || x.dataPosicao > dataPosicao)) dataPosicao = x.dataPosicao; }
    for (const p of x.posicoes) {
      const r = resolverCodigo(p.codigo, { conhecido, fora });
      if (!r.t) { ignorados.push({ motivo: r.motivo, codigo: p.codigo, arquivo: p.arquivo, linha: p.linha }); continue; }
      const alvo = p.fonte === 'b3-posicao' ? posB3 : posXp;
      const atual = alvo.get(r.t) || { qtd: 0, insts: [], pm: null };
      atual.qtd += p.qtd;
      atual.insts.push({ inst: p.inst || '', qtd: p.qtd });
      if (p.pm > 0) atual.pm = p.pm;
      alvo.set(r.t, atual);
    }
  }
  const movimentos = extraidos.flatMap((x) => x.movimentos);

  const existentes = carteira?.lancamentos || [];
  const porT = new Map();
  const juntar = (t) => { if (!porT.has(t)) porT.set(t, { t, negocios: [], b3: posB3.get(t) || null, xp: posXp.get(t) || null }); return porT.get(t); };
  for (const n of negocios) juntar(n.t).negocios.push(n);
  for (const t of posB3.keys()) juntar(t);
  for (const t of posXp.keys()) juntar(t);

  const papeis = [];
  for (const p of porT.values()) {
    const { t } = p;
    const meus = existentes.filter((l) => l.t === t);
    const ord = ordenarLanc(p.negocios);
    const novos = [];
    let quarentena = null;
    // Antes do histórico do site: uma posição inicial no primeiro pregão, com quantidade e custo acumulados.
    const antes = ord.filter((l) => l.dt < primeiroDia);
    if (antes.length) {
      const fDia = fatorAte(t, primeiroDia);
      let q = 0; let custo = 0;
      for (const l of antes) {
        const f = fatorAte(t, l.dt) / fDia; // leva o negócio à escala do primeiro pregão
        const qs = l.qtd / f;
        if (l.tipo === 'compra') { q += qs; custo += l.qtd * l.preco + (l.taxas || 0); } else {
          if (qs > q + 1e-6) { quarentena = `a venda de ${l.dt.split('-').reverse().join('/')} passa da quantidade que havia (falta histórico de antes do extrato)`; break; }
          custo -= q > 0 ? custo * (qs / q) : 0; q -= qs;
        }
      }
      if (!quarentena && q > 1e-6) novos.push({ dt: primeiroDia, tipo: 'inicial', t, qtd: +q.toFixed(6), preco: +(custo / q).toFixed(6), orig: ord[0].orig, juntou: antes.length });
    }
    for (const l of ord.filter((x) => x.dt >= primeiroDia)) {
      if (!temPreco(t, l.dt)) { quarentena = quarentena || `o site não tem cotação de ${t} em ${l.dt.split('-').reverse().join('/')}`; break; }
      novos.push({ ...l });
    }
    // Quantidade de hoje pela soma dos negócios, conferida a cada passo (na escala de hoje).
    let q = 0;
    if (!quarentena) {
      for (const l of ordenarLanc(novos)) {
        q += (l.tipo === 'venda' ? -1 : 1) * l.qtd / fatorAte(t, l.dt);
        if (q < -1e-6) { quarentena = `a venda de ${l.dt.split('-').reverse().join('/')} passa da quantidade que havia (falta histórico de antes do extrato)`; break; }
      }
    }
    // Conferência com a posição da B3, até a data da posição (negócio depois dela ainda não aparece nela).
    // A sobra de menos de uma ação é a fração de bonificação ou grupamento, que a B3 vende em leilão e paga
    // em dinheiro: a posição mostra o número inteiro. Ela fica (como na posição lançada à mão) e é avisada.
    let divergencia = null; let fracao = null;
    if (!quarentena && temPosicaoB3) {
      const ate = dataPosicao || hoje;
      const qAte = novos.filter((l) => l.dt <= ate).reduce((s, l) => s + (l.tipo === 'venda' ? -1 : 1) * l.qtd / fatorAte(t, l.dt), 0);
      const naB3 = p.b3?.qtd || 0;
      const sobra = qAte - naB3;
      if (Math.abs(sobra) > 1e-4 && (novos.length || naB3)) {
        if (sobra > 0 && sobra < 1) fracao = +sobra.toFixed(4);
        else divergencia = { calculada: +qAte.toFixed(6), b3: naB3 };
      }
    }
    const explicacao = movimentos.filter((m) => m.codigo && resolverCodigo(m.codigo, { conhecido, fora }).t === t && EXPLICA.test(norm(m.mov))).slice(0, 8);

    // Papel só na posição, sem negócio: entra como posição inicial (data estimada pela tela), com o preço
    // médio da XP ou o que a pessoa digitar.
    const soPosicao = !p.negocios.length && (p.b3 || p.xp);
    const qtdPosicao = p.b3?.qtd || p.xp?.qtd || 0;

    // O que fazer com o papel, e o padrão.
    const chavesMeus = new Map();
    for (const l of meus) { const k = chave(l); chavesMeus.set(k, (chavesMeus.get(k) || 0) + 1); }
    const restam = new Map(chavesMeus);
    const ineditos = novos.filter((l) => { const k = chave(l); const c = restam.get(k) || 0; if (c > 0) { restam.set(k, c - 1); return false; } return true; });
    let acoes; let acao; let motivo = null;
    if (soPosicao) {
      acoes = meus.length ? ['manter', 'posicao'] : ['posicao', 'pular'];
      acao = meus.length ? 'manter' : 'posicao';
      motivo = meus.length ? 'já está na carteira; a B3 só traz a posição, sem os negócios' : (p.xp?.pm ? 'só na posição, com o preço médio da corretora' : 'só na posição: informe o preço médio');
    } else if (quarentena || divergencia) {
      // Venda além do que havia não entra de jeito nenhum (o livro não fecharia); com a soma só diferente
      // da posição, a pessoa pode importar assim mesmo. Com a posição da B3, dá para entrar só com ela.
      const podeImportar = !quarentena;
      const podePosicao = qtdPosicao > 0;
      acoes = meus.length ? ['manter', ...(podeImportar ? ['substituir'] : []), ...(podePosicao ? ['posicao'] : [])] : ['pular', ...(podeImportar ? ['importar'] : []), ...(podePosicao ? ['posicao'] : [])];
      acao = meus.length ? 'manter' : 'pular';
      motivo = quarentena || `os negócios somam ${divergencia.calculada} e a posição da B3 tem ${divergencia.b3}`;
    } else if (!meus.length) { acoes = ['importar', 'pular']; acao = 'importar'; if (fracao) motivo = `a conta dá ${String(fracao).replace('.', ',')} a mais que a posição da B3: fração de bonificação ou grupamento, que a B3 vende em leilão`; } else if (!ineditos.length) { acoes = ['manter']; acao = 'manter'; motivo = 'já está todo na carteira'; } else if (ineditos.length === novos.length) {
      // Nada do arquivo está na carteira: os lançamentos de lá são outros (digitados à mão).
      acoes = ['substituir', 'acrescentar', 'manter'];
      acao = temPosicaoB3 && !divergencia ? 'substituir' : 'manter';
      motivo = `já tem ${meus.length} ${meus.length === 1 ? 'lançamento' : 'lançamentos'} na carteira, diferentes dos do arquivo`;
    } else { acoes = ['acrescentar', 'substituir', 'manter']; acao = 'acrescentar'; motivo = `${novos.length - ineditos.length} já estavam na carteira`; }

    papeis.push({
      t, novos, ineditos: ineditos, existentes: meus.length, acao, acoes, motivo, quarentena, divergencia, fracao, explicacao,
      soPosicao: !!soPosicao, qtdPosicao, pmCorretora: p.xp?.pm || null,
      insts: (p.b3?.insts || p.xp?.insts || []).filter((x) => x.inst),
      de: [...new Set(p.negocios.map((n) => n.de).filter(Boolean))],
    });
  }
  papeis.sort((a, b) => Number(!!(a.quarentena || a.divergencia || a.soPosicao)) - Number(!!(b.quarentena || b.divergencia || b.soPosicao)) || a.t.localeCompare(b.t));

  // O que não entrou, agrupado por motivo.
  const grupos = new Map();
  for (const x of ignorados) {
    if (!grupos.has(x.motivo)) grupos.set(x.motivo, { motivo: x.motivo, codigos: new Set(), linhas: 0 });
    const g = grupos.get(x.motivo); g.codigos.add(x.codigo); g.linhas++;
  }
  const datas = negocios.map((n) => n.dt).sort();
  return {
    papeis,
    ignorados: [...grupos.values()].map((g) => ({ motivo: g.motivo, codigos: [...g.codigos].slice(0, 30), mais: Math.max(0, g.codigos.size - 30), linhas: g.linhas })).sort((a, b) => b.linhas - a.linhas),
    periodo: datas.length ? { de: datas[0], ate: datas[datas.length - 1] } : null,
    negocios: negocios.length, temPosicaoB3, dataPosicao,
    custodia: temPosicaoB3 ? { em: dataPosicao || hoje, itens: [...posB3.entries()].flatMap(([t, x]) => x.insts.filter((i) => i.inst).map((i) => ({ t, inst: i.inst, qtd: i.qtd }))) } : null,
  };
}

/**
 * Aplica o plano com as escolhas da tela. `escolhas[t]` = 'importar' | 'substituir' | 'acrescentar' |
 * 'manter' | 'pular' | 'posicao'; `posicoes[t]` = { dt, preco, est } da posição inicial (ação 'posicao'),
 * já com a data estimada pela tela. Devolve a lista nova de lançamentos (sem numerar) e o resumo.
 */
export function aplicarPlano(carteira, plano, escolhas = {}, posicoes = {}) {
  let lista = [...(carteira?.lancamentos || [])];
  const resumo = { papeis: 0, lancamentos: 0, substituidos: 0 };
  const limpo = (l) => { const { juntou, de, ...x } = l; return x; };
  for (const p of plano.papeis) {
    const a = escolhas[p.t] || p.acao;
    if (a === 'manter' || a === 'pular') continue;
    if (a === 'posicao') {
      const pos = posicoes[p.t];
      if (!pos || !(pos.preco > 0) || !(p.qtdPosicao > 0)) continue;
      const tira = lista.filter((l) => l.t === p.t).length;
      lista = lista.filter((l) => l.t !== p.t);
      lista.push({ dt: pos.dt, tipo: 'inicial', t: p.t, qtd: p.qtdPosicao, preco: pos.preco, orig: pos.orig || 'b3', ...(pos.est ? { est: 1 } : {}) });
      resumo.papeis++; resumo.lancamentos++; resumo.substituidos += tira;
      continue;
    }
    if (a === 'substituir' || a === 'importar') {
      const tira = lista.filter((l) => l.t === p.t).length;
      lista = lista.filter((l) => l.t !== p.t);
      lista.push(...p.novos.map(limpo));
      resumo.papeis++; resumo.lancamentos += p.novos.length; resumo.substituidos += tira;
    } else if (a === 'acrescentar') {
      lista.push(...p.ineditos.map(limpo));
      if (p.ineditos.length) { resumo.papeis++; resumo.lancamentos += p.ineditos.length; }
    }
  }
  return { lancamentos: lista, resumo };
}
