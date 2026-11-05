// Biblioteca de relatórios. O catálogo contém somente metadados; o original
// continua no Drive e sua abertura passa pela autenticação do Prisma.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIPOS = [
  { id: 'empresa', nome: 'Empresas' },
  { id: 'setorial', nome: 'Setoriais' },
  { id: 'macro', nome: 'Macroeconomia' },
];
const texto = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
const ordem = (a, b) => a.localeCompare(b, 'pt-BR');
const dataValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Formatos produzidos pelo indexador, incluindo o subdiretório Macro. */
export function chaveDeRelatorioValida(chave) {
  if (typeof chave !== 'string' || chave.length > 400 || /[\\\x00-\x1f\x7f]/.test(chave)) return false;
  const partes = chave.split('/');
  if (partes.length !== 3 && partes.length !== 4) return false;
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(partes[0])) return false;
  if (!partes[1] || partes[1].length > 60 || partes.some((p) => p === '.' || p === '..')) return false;
  if (partes.length === 4 && partes[2] !== 'Macro') return false;
  return /^.{1,200}\.txt$/u.test(partes.at(-1));
}

function casaCanonica(v) {
  const casa = String(v || '').normalize('NFC').replace(/^\s*-\s*/, '').trim();
  const mapa = { 'itau bba': 'Itaú BBA', 'morgan stanley': 'Morgan Stanley', btg: 'BTG', bbi: 'BBI', xp: 'XP', ubs: 'UBS', safra: 'Safra', santander: 'Santander' };
  return mapa[texto(casa)] || casa;
}

/** Compartilhado pela sincronização e pelo bundle: não lê nem copia PDFs. */
export function compactarCatalogo(base) {
  const vistos = new Set();
  const itens = [];
  for (const item of base?.itens || []) {
    if (!chaveDeRelatorioValida(item?.chave) || vistos.has(item.chave)) continue;
    vistos.add(item.chave);
    itens.push({
      chave: item.chave,
      alvo: String(item.alvo || path.posix.basename(item.chave, '.txt')).normalize('NFC'),
      dt: dataValida(item.dt || '') ? item.dt : null,
      casa: casaCanonica(item.casa || item.chave.split('/')[1]),
      tipo: TIPOS.some((t) => t.id === item.tipo) ? item.tipo : 'empresa',
      ticker: typeof item.ticker === 'string' && /^[A-Z0-9]{4,8}$/.test(item.ticker.toUpperCase()) ? item.ticker.toUpperCase() : null,
      nomeConfere: typeof item.nomeConfere === 'boolean' ? item.nomeConfere : null,
    });
  }
  const datas = itens.map((i) => i.dt).filter(Boolean).sort();
  return {
    geradoEm: base?.geradoEm || null,
    total: itens.length,
    ultimaData: datas.at(-1) || null,
    itens,
    ...(base?.sincronizacao ? { sincronizacao: base.sincronizacao } : {}),
  };
}

let remoto = null, conferidoEm = 0, emConsulta = null;
async function catalogoNuvem() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (Date.now() - conferidoEm < 60000) return remoto;
  if (emConsulta) return emConsulta;
  emConsulta = (async () => {
    try {
      const resposta = await fetch(`${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.research:catalogo&select=payload`, {
        headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!resposta.ok) throw new Error('Catálogo indisponível.');
      const recebido = (await resposta.json())[0]?.payload;
      if (Array.isArray(recebido?.itens) && recebido.itens.length) remoto = compactarCatalogo(recebido);
    } catch { /* Uma falha transitória preserva a última leitura válida. */ }
    finally { conferidoEm = Date.now(); emConsulta = null; }
    return remoto;
  })();
  return emConsulta;
}

/** Leitura renovável: a base local nova também vence um fallback remoto antigo. */
export function criarCarregadorCatalogo({
  arquivo = path.join(RAIZ, 'cache', 'sellside.json'),
  consultarRemoto = catalogoNuvem,
  importarBundle = async () => (await import('./_research-dados.js')).catalogo,
} = {}) {
  let carimbo = null, local = null, bundle = null, ultimoValido = null;
  return async () => {
    let nuvem = null;
    try { nuvem = await consultarRemoto(); } catch { /* fallback abaixo */ }
    try {
      const st = fs.statSync(arquivo);
      const atual = `${st.mtimeMs}|${st.size}`;
      if (atual !== carimbo) {
        const recebido = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
        if (Array.isArray(recebido?.itens) && recebido.itens.length) { local = compactarCatalogo(recebido); carimbo = atual; }
      }
    } catch { /* O último catálogo válido permanece consultável. */ }
    const candidatos = [nuvem, local, ultimoValido].filter((b) => b?.itens?.length);
    if (!candidatos.length) {
      try { bundle ||= compactarCatalogo(await importarBundle()); } catch { /* implantação sem bundle */ }
      if (bundle?.itens?.length) candidatos.push(bundle);
    }
    if (!candidatos.length) return { itens: [], total: 0, geradoEm: null, ultimaData: null };
    candidatos.sort((a, b) => (Date.parse(b.geradoEm) || 0) - (Date.parse(a.geradoEm) || 0));
    ultimoValido = candidatos[0];
    return ultimoValido;
  };
}

export const carregarCatalogo = criarCarregadorCatalogo();

let universoEmMemoria = null, carimboUniverso = null;
async function carregarUniverso() {
  try {
    const arquivo = path.join(RAIZ, 'cache', 'universo.json');
    const st = fs.statSync(arquivo);
    const atual = `${st.mtimeMs}|${st.size}`;
    if (atual !== carimboUniverso) {
      universoEmMemoria = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      carimboUniverso = atual;
    }
    return universoEmMemoria;
  } catch {
    if (universoEmMemoria) return universoEmMemoria;
    try { universoEmMemoria = (await import('./_ativo-universo.js')).universo; } catch { /* sem classificação */ }
    return universoEmMemoria || { empresas: {} };
  }
}

// As equivalências são por tema, para educação não encontrar todo o varejo
// apenas porque ambos pertencem a Consumo Cíclico. Ticker incidental de um
// relatório setorial nunca determina seu setor ou a empresa do documento.
const TEMAS = [
  ['Petróleo. Gás e Biocombustíveis', ['oil gas', 'oil and gas', 'petroleo e gas', 'petroleo', 'oilfield services', 'servicos petroliferos']],
  ['Petróleo. Gás e Biocombustíveis', ['fuel distribution', 'distribuicao de combustiveis', 'combustiveis', 'biofuels', 'biocombustiveis']],
  ['Materiais Básicos', ['metals mining', 'metals and mining', 'mineracao', 'mining', 'steel', 'siderurgia', 'siderurgico']],
  ['Materiais Básicos', ['pulp paper', 'pulp and paper', 'papel e celulose', 'celulose', 'pulp']],
  ['Materiais Básicos', ['chemicals', 'quimicos', 'quimica', 'petrochemicals', 'petroquimica']],
  ['Utilidade Pública', ['electric utilities', 'power utilities', 'power sector', 'energia eletrica', 'setor eletrico', 'electricity']],
  ['Utilidade Pública', ['utilities', 'utilidade publica']],
  ['Utilidade Pública', ['water sanitation', 'water and sanitation', 'saneamento', 'water utilities']],
  ['Financeiro', ['banks', 'banking', 'bancos', 'bancario', 'bank']],
  ['Financeiro', ['financials', 'financial services', 'servicos financeiros', 'fintech', 'fintechs']],
  ['Financeiro', ['insurance', 'seguradoras', 'seguros']],
  ['Financeiro', ['capital markets', 'mercado de capitais', 'stock exchange', 'bolsa de valores']],
  ['Financeiro', ['shopping malls', 'shopping centers', 'shoppings', 'commercial properties', 'exploracao de imoveis']],
  ['Consumo Cíclico', ['retail', 'varejo'], ['food retail', 'varejo alimentar', 'grocery', 'supermarket', 'supermercado']],
  ['Consumo Cíclico', ['apparel', 'vestuario', 'fashion', 'moda']],
  ['Consumo Cíclico', ['homebuilders', 'home builders', 'construcao civil', 'incorporadoras', 'real estate development']],
  ['Consumo Cíclico', ['education', 'educacao', 'ensino']],
  ['Consumo Cíclico', ['travel leisure', 'travel and leisure', 'turismo', 'lazer']],
  ['Consumo não Cíclico', ['food beverage', 'food and beverage', 'food beverages', 'food and beverages', 'alimentos e bebidas', 'alimentos', 'bebidas']],
  ['Consumo não Cíclico', ['protein', 'proteins', 'proteinas', 'frigorificos']],
  ['Consumo não Cíclico', ['agribusiness', 'agronegocio', 'agriculture', 'agricultura', 'agro']],
  ['Consumo não Cíclico', ['food retail', 'varejo alimentar', 'grocery', 'supermarket', 'supermercado']],
  ['Saúde', ['healthcare', 'health care', 'saude']],
  ['Saúde', ['hospitals', 'hospitais', 'hospital']],
  ['Saúde', ['pharma', 'pharmaceuticals', 'farmaceutico', 'farmaceutica', 'drugstores', 'farmacias']],
  ['Tecnologia da Informação', ['technology', 'tecnologia', 'software', 'hardware', 'it services', 'servicos de ti']],
  ['Comunicações', ['telecom', 'telecommunications', 'telecomunicacoes', 'telecomunicacao']],
  ['Comunicações', ['media', 'midia', 'broadcasting']],
  ['Bens Industriais', ['capital goods', 'bens de capital', 'machinery', 'maquinas']],
  ['Bens Industriais', ['transportation', 'transportes', 'logistics', 'logistica']],
  ['Bens Industriais', ['toll roads', 'road concessions', 'concessoes rodoviarias', 'rodovias']],
  ['Bens Industriais', ['infrastructure', 'infraestrutura']],
  ['Bens Industriais', ['airlines', 'aviation', 'aviacao', 'companhias aereas']],
];
const fraseEm = (normalizado, frase) => ` ${normalizado} `.includes(` ${texto(frase)} `);
function temasDe(v) {
  const normalizado = texto(v);
  return TEMAS.filter(([, termos, exceto = []]) => termos.some((t) => fraseEm(normalizado, t)) && !exceto.some((t) => fraseEm(normalizado, t)));
}

function prepararUniverso(universo) {
  const porTicker = new Map(), porNome = new Map(), setores = new Map();
  for (const [prefixo, empresa] of Object.entries(universo?.empresas || {})) {
    porTicker.set(prefixo, empresa);
    for (const ticker of [...(empresa.tickers || []), empresa.ticker].filter(Boolean)) porTicker.set(ticker, empresa);
    for (const nome of [empresa.nome, empresa.razao].filter(Boolean)) {
      const n = texto(nome).replace(/\b(?:s a|sa)$/, '').trim();
      if (n.length >= 4) porNome.set(n, empresa);
    }
    if (empresa.setor) setores.set(texto(empresa.setor), empresa.setor);
  }
  return { porTicker, porNome, setores };
}

function enriquecer(item, mapa) {
  const titulo = item.alvo.replace(/^(?:setorial|macro)\s*[-–:]\s*/i, '').trim() || item.alvo;
  let empresa = null;
  if (item.tipo === 'empresa' && item.nomeConfere !== false) {
    empresa = mapa.porTicker.get(item.ticker) || mapa.porTicker.get(String(item.ticker || '').replace(/\d+$/, ''));
    if (!empresa) empresa = mapa.porNome.get(texto(titulo).replace(/\b(?:s a|sa)$/, '').trim());
  }
  const tema = item.tipo === 'macro' ? [] : temasDe(item.tipo === 'setorial' ? titulo : [empresa?.setor, empresa?.subsetor, empresa?.segmento].join(' '));
  const setores = item.tipo === 'setorial'
    ? [...new Set(tema.map(([setor]) => mapa.setores.get(texto(setor)) || setor))]
    : empresa?.setor ? [empresa.setor] : [];
  const ticker = item.tipo === 'empresa' ? (item.ticker || empresa?.ticker || null) : null;
  return {
    chave: item.chave, titulo, casa: item.casa, tipo: item.tipo, data: item.dt,
    ticker, empresa: empresa?.nome || null, setor: setores[0] || null,
    _setores: setores,
    _busca: texto([item.alvo, item.casa, ticker, empresa?.nome, empresa?.razao, empresa?.ticker, ...(empresa?.tickers || []), ...setores, empresa?.subsetor, empresa?.segmento, ...tema.flatMap(([, termos]) => termos)].filter(Boolean).join(' ')),
  };
}

function validarQuery(query) {
  const q = query instanceof URLSearchParams ? Object.fromEntries([...query.keys()].map((k) => [k, query.getAll(k).length === 1 ? query.get(k) : query.getAll(k)])) : query;
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw new Error('Parâmetros de pesquisa inválidos.');
  const ler = (nome, limite) => {
    const v = q[nome];
    if (v === undefined || v === null || v === '') return '';
    if (typeof v !== 'string' || v.length > limite || /[\x00-\x1f\x7f]/.test(v)) throw new Error(`O campo ${nome} é inválido.`);
    return v.trim();
  };
  const inteiro = (nome, padrao, maximo) => {
    const v = q[nome];
    if (v === undefined || v === null || v === '') return padrao;
    if (!['string', 'number'].includes(typeof v) || !/^\d+$/.test(String(v)) || Number(v) < 1 || Number(v) > maximo) throw new Error(`O campo ${nome} deve ser um número inteiro de 1 a ${maximo}.`);
    return Number(v);
  };
  const r = { busca: ler('busca', 200), setor: ler('setor', 120), casa: ler('casa', 80), tipo: ler('tipo', 20), de: ler('de', 10), ate: ler('ate', 10), pagina: inteiro('pagina', 1, 100000), porPagina: inteiro('porPagina', 20, 50) };
  if (r.tipo && !TIPOS.some((t) => t.id === r.tipo)) throw new Error('Tipo de relatório inválido.');
  if ((r.de && !dataValida(r.de)) || (r.ate && !dataValida(r.ate))) throw new Error('Informe as datas no formato AAAA-MM-DD.');
  if (r.de && r.ate && r.de > r.ate) throw new Error('A data inicial deve ser anterior ou igual à data final.');
  return r;
}

let indicePesquisa = null;
function prepararPesquisa(base, universo) {
  if (indicePesquisa?.base === base && indicePesquisa.universo === universo) return indicePesquisa;
  const catalogo = compactarCatalogo(base);
  const mapa = prepararUniverso(universo);
  const todos = catalogo.itens.map((item) => enriquecer(item, mapa));
  const filtros = {
    casas: [...new Set(todos.map((i) => i.casa).filter(Boolean))].sort(ordem),
    setores: [...new Set(todos.flatMap((i) => i._setores))].sort(ordem),
    tipos: TIPOS.map((t) => ({ ...t })),
  };
  indicePesquisa = { base, universo, catalogo, mapa, todos, filtros };
  return indicePesquisa;
}

function termosDaBusca(busca, mapa) {
  return texto(busca).split(' ').filter(Boolean).map((termo) => {
    const empresa = mapa.porTicker.get(termo.toUpperCase());
    // Um título "Setorial - Cosan" também é encontrado por CSAN3, sem
    // atribuir ao documento o setor do primeiro ticker extraído do texto.
    const nome = texto(empresa?.nome);
    const generico = ['brasil', 'banco', 'energia', 'logistica', 'investimentos', 'petroleo'].includes(nome);
    return empresa && nome.length >= 5 && !generico ? [termo, nome] : [termo];
  });
}

/** Serviço compartilhado pela Function e pelo servidor de desenvolvimento. */
export async function buscarRelatorios(query = {}, { obterCatalogo = carregarCatalogo, obterUniverso = carregarUniverso } = {}) {
  let q;
  try { q = validarQuery(query); } catch (e) { return { status: 400, body: { erro: e.message } }; }
  try {
    const [base, universo] = await Promise.all([obterCatalogo(), obterUniverso()]);
    const { catalogo, mapa, todos, filtros } = prepararPesquisa(base, universo);
    const termos = termosDaBusca(q.busca, mapa);
    const setor = texto(q.setor), casa = texto(q.casa);
    const lista = todos.filter((i) => (!q.tipo || i.tipo === q.tipo)
      && (!casa || texto(i.casa) === casa)
      && (!setor || i._setores.some((s) => texto(s) === setor))
      && (!q.de || (i.data && i.data >= q.de))
      && (!q.ate || (i.data && i.data <= q.ate))
      && termos.every((alternativas) => alternativas.some((t) => i._busca.includes(t))));
    lista.sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')) || ordem(a.chave, b.chave));
    const inicio = (q.pagina - 1) * q.porPagina;
    return { status: 200, body: {
      itens: lista.slice(inicio, inicio + q.porPagina).map(({ _setores, _busca, ...i }) => i),
      total: lista.length, pagina: q.pagina, porPagina: q.porPagina, paginas: Math.ceil(lista.length / q.porPagina), filtros,
      acervo: { total: catalogo.total, atualizadoEm: catalogo.sincronizacao?.verificadoEm || catalogo.geradoEm, ultimaData: catalogo.ultimaData },
    } };
  } catch {
    return { status: 503, body: { erro: 'Não foi possível consultar os relatórios. Tente novamente em instantes.' } };
  }
}
