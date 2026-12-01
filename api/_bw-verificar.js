// Verificação dos números da Carta Macro. Módulo PURO (sem rede, sem disco), para
// rodar igual no servidor, no teste e, se preciso, no navegador.
//
// A regra do produto: todo número do texto precisa ter origem. O modelo declara,
// para cada número que escreveu, de onde ele veio; aqui essa declaração é
// CONFERIDA, nunca aceita de olhos fechados:
//
//   painel         id do catálogo (api/_bw-fatos.js); o valor tem de bater na casa decimal escrita
//   conta          expressão sobre ids do catálogo, ex. ({td.ipca2032@2026-10-30} - {td.ipca2032@2026-10-23}) * 100
//   comite         decisão confirmada na tela (score, alocação do motor, projeção BW)
//   transcricao    trecho literal da transcrição que contém o número
//   notas          trecho literal das notas e notícias coladas pela equipe na rodada
//   pesquisa       trecho literal de fonte da pesquisa na web CONFIRMADA pelo Comitê
//   carta_anterior trecho literal da carta anterior (vale, mas pode ter envelhecido: revisar)
//   estrutural     contagem ou rótulo do próprio documento ("dez classes", "Treasury de 10 anos")
//
// Não existe origem "conhecimento do modelo": dado sem fonte entre os insumos vira
// [VERIFICAR: ...] no texto. Número sem declaração, declaração que não confere e
// [VERIFICAR] pendente BLOQUEIAM a publicação.

const fin = Number.isFinite;

/** "1.234,56" -> 1234.56 ; casas = dígitos depois da vírgula. */
function lerNumeroBr(digitos, decimais) {
  const inteiro = digitos.replace(/\./g, '');
  return { valor: Number(`${inteiro}${decimais ? `.${decimais}` : ''}`), casas: decimais ? decimais.length : 0 };
}

// O sinal só conta colado no número: em "IPCA + 7,89%" o + é da fórmula, não do número.
const RE_NUMERO = /(?<![\w/.,ºª])(?:([+−-])(?=\d|R\$|US\$))?(R\$|US\$)?\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(?:\s?(%|pp|p\.p\.|bps|bp|pb|bi|tri|mi|mil|x|pontos|pts))?(?![\w/ºª]|,\d|\.\d)/g;

/**
 * Os números de um texto, sem datas, horários, anos soltos e ordinais.
 * `chave` é o número como se escreve, sem sinal nem unidade ("9,88"): é por ela
 * que o texto casa com a declaração.
 */
// Nomes próprios com número dentro: não são dado. Trocados por espaço do mesmo
// tamanho para as posições do resto do texto não mudarem.
const NOMES_COM_NUMERO = /\b[A-Za-z]{2,}-\d+\b|S&P\s?500|Nasdaq[\s-]?100|Russell\s?2000|Euro\s?Stoxx\s?50|FTSE\s?100|DAX\s?40|CAC\s?40|Nikkei\s?225|IBrX[\s-]?\d+|Emenda Constitucional n[ºo°.]*\s?\d+/gi;

export function extrairNumeros(texto) {
  const saida = [];
  if (!texto) return saida;
  const limpo = String(texto).replace(NOMES_COM_NUMERO, (s) => ' '.repeat(s.length));
  for (const m of limpo.matchAll(RE_NUMERO)) {
    const [bruto, sinal, moeda, digitos, decimais, unidade] = m;
    const { valor, casas } = lerNumeroBr(digitos, decimais);
    if (!fin(valor)) continue;
    // Ano solto (2026, 2032) é rótulo, não dado: a não ser que venha com unidade ou moeda.
    if (!moeda && !unidade && !decimais && /^(19|20)\d{2}$/.test(digitos)) continue;
    // Prazo como rótulo ("juro real de 5 anos", "Treasury de 10 anos"): inteiro pequeno colado a
    // unidade de tempo é o nome do vértice, não dado. Dado com prazo vem com valor ao lado.
    if (!moeda && !unidade && !decimais && !sinal && Number(digitos) <= 50 && /^\s+(anos?|meses|m[eê]s|semanas?|dias?)\b/i.test(limpo.slice(m.index + bruto.length))) continue;
    // Numeração de item com zero à esquerda ("01 A virada no 2º turno."): rótulo.
    if (!moeda && !unidade && !decimais && !sinal && /^0\d$/.test(digitos)) continue;
    // "26/10", "3T26" e "10h" já são barrados pelo contorno da expressão.
    const negativo = sinal === '−' || sinal === '-';
    saida.push({
      bruto: bruto.trim(), chave: `${digitos}${decimais ? `,${decimais}` : ''}`, valor: negativo ? -valor : valor,
      absoluto: valor, casas, sinal: sinal ? (negativo ? -1 : 1) : 0, unidade: unidade || moeda || '', inicio: m.index,
    });
  }
  return saida;
}

const arred = (v, casas) => Math.round(v * 10 ** casas) / 10 ** casas;
const bate = (fato, numero) => fin(fato) && Math.abs(arred(Math.abs(fato), numero.casas) - numero.absoluto) < 10 ** -(numero.casas + 3);

/** Avalia `conta` trocando {id} pelo valor do catálogo. Só aritmética passa. */
export function avaliarConta(expr, porId, { comoExibido = false } = {}) {
  const faltando = [];
  const trocada = String(expr || '').replace(/\{([^}]+)\}/g, (_, id) => {
    const f = porId.get(id.trim());
    if (!f) { faltando.push(id.trim()); return 'NaN'; }
    // comoExibido: cada parcela arredondada como a carta a escreve, que é a conta que o leitor refaz.
    return `(${comoExibido ? arred(f.valor, f.casas) : f.valor})`;
  });
  if (faltando.length) return { erro: `id fora do catálogo: ${faltando.join(', ')}` };
  if (!/\{/.test(expr)) return { erro: 'conta sem nenhum id do catálogo' };
  if (!/^[\d\s.+\-*/()eE]+$/.test(trocada.replace(/NaN/g, ''))) return { erro: 'conta com caractere não aritmético' };
  try {
    // eslint-disable-next-line no-new-func
    const v = Function(`"use strict"; return (${trocada});`)();
    return fin(v) ? { valor: v } : { erro: 'conta não deu número' };
  } catch {
    return { erro: 'conta mal formada' };
  }
}

/** Normaliza para procurar trecho: sem acento, sem pontuação, espaço único, minúsculas. */
export function normalizar(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[“”"'’‘«»]/g, '').replace(/[^\p{L}\p{N},.%]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function trechoPresente(trecho, fonteNormalizada) {
  const t = normalizar(trecho);
  return t.length >= 12 && fonteNormalizada.includes(t);
}

/** O número aparece no trecho? Transcrição escreve "14,5" e a carta "14,50%". */
function numeroNoTrecho(numero, trecho) {
  return extrairNumeros(trecho).some((n) => Math.abs(arred(n.absoluto, numero.casas) - numero.absoluto) < 10 ** -(numero.casas + 3)
    || Math.abs(n.absoluto - numero.absoluto) < 10 ** -(Math.max(n.casas, 0) + 3));
}

/** Decisões confirmadas na tela, achatadas para o mesmo formato de id. */
export function fatosDoComite(carta) {
  const mapa = new Map();
  for (const c of carta?.grade?.classes || []) {
    if (fin(c.score)) mapa.set(`score.${c.classe}`, c.score);
    if (fin(c.anterior)) mapa.set(`score_anterior.${c.classe}`, c.anterior);
    if (fin(c.score) && fin(c.anterior)) mapa.set(`score_delta.${c.classe}`, c.score - c.anterior);
  }
  for (const [perfil, classes] of Object.entries(carta?.alocacao?.pesos || {})) {
    for (const [classe, v] of Object.entries(classes)) {
      mapa.set(`alocacao.${perfil}.${classe}`, v);
      const ant = carta?.alocacao?.anteriores?.[perfil]?.[classe];
      if (fin(ant)) mapa.set(`alocacao_delta.${perfil}.${classe}`, v - ant);
    }
  }
  for (const [perfil, tot] of Object.entries(carta?.alocacao?.agregados || {})) {
    for (const [nome, v] of Object.entries(tot)) {
      mapa.set(`alocacao.${perfil}.${nome}`, v);
      const ant = carta?.alocacao?.agregadosAntes?.[perfil]?.[nome];
      if (fin(ant)) mapa.set(`alocacao_delta.${perfil}.${nome}`, v - ant);
    }
  }
  for (const p of carta?.projecoes || []) if (fin(p.valor)) mapa.set(`projecao.${p.indicador}.${p.ano}`, p.valor);
  // Grades condicionadas aprovadas pelo Comitê (ESPECIFICACAO-CARTA §2.4): os mesmos ids que vão nas decisões.
  for (const g of carta?.grades || []) {
    if (!g.confirmada) continue;
    for (const [classe, v] of Object.entries(g.scores || {})) if (fin(v)) mapa.set(`grade.${g.nome}.score.${classe}`, v);
    for (const [perfil, classes] of Object.entries(g.pesos || {})) {
      for (const [classe, v] of Object.entries(classes)) {
        mapa.set(`grade.${g.nome}.alocacao.${perfil}.${classe}`, v);
        const principal = carta?.alocacao?.pesos?.[perfil]?.[classe];
        if (fin(principal)) mapa.set(`grade.${g.nome}.alocacao_delta.${perfil}.${classe}`, v - principal);
      }
    }
  }
  return mapa;
}

/**
 * Verifica as seções. `numeros` é a lista declarada pelo modelo (por seção ou
 * geral); a declaração vale para todo trecho com o mesmo número escrito.
 * Devolve uma linha por ocorrência de número no texto.
 */
const RE_VERIFICAR = /\[VERIFICAR:?[^\]]*\]/gi;

export function verificarCarta({ secoes, numeros, catalogo, carta = {}, transcricao = '', anterior = '', notas = '', pesquisa = '' }) {
  const comite = fatosDoComite(carta);
  // A conta pode usar decisões do Comitê como parcela (projeção BW menos Focus), com duas casas.
  const porId = new Map([...[...comite].map(([id, valor]) => [id, { id, valor, casas: 2 }]), ...(catalogo || []).map((f) => [f.id, f])]);
  const pesquisaN = normalizar(pesquisa);
  const transcricaoN = normalizar(transcricao);
  const anteriorN = normalizar(anterior);
  const notasN = normalizar(notas);
  const declaracoes = new Map();
  for (const d of numeros || []) {
    const n = extrairNumeros(d.trecho)[0];
    if (!n) continue;
    const lista = declaracoes.get(n.chave) || [];
    lista.push({ ...d, numero: n });
    declaracoes.set(n.chave, lista);
  }

  const itens = [];
  for (const s of secoes || []) {
    const textos = [['manchete', s.manchete], ...(s.blocos || []).flatMap((b, i) => [[`bloco ${i + 1} titulo`, b.titulo], [`bloco ${i + 1}`, b.texto]])];
    for (const [onde, original] of textos) {
      // A pendência marcada pelo modelo bloqueia sozinha, e o número dentro dela não é conferido.
      for (const p of String(original || '').matchAll(RE_VERIFICAR)) {
        itens.push({ secao: s.id, onde, trecho: p[0], contexto: p[0], status: 'bloqueado', motivo: 'Pendência deixada pelo modelo: falta dado com fonte.', origem: 'pendencia', ref: '' });
      }
      const texto = String(original || '').replace(RE_VERIFICAR, (x) => ' '.repeat(x.length));
      for (const n of extrairNumeros(texto)) {
        const contexto = String(original).slice(Math.max(0, n.inicio - 70), n.inicio + n.bruto.length + 50);
        const base = { secao: s.id, onde, trecho: n.bruto, contexto };
        const decls = declaracoes.get(n.chave);
        if (!decls?.length) { itens.push({ ...base, status: 'bloqueado', motivo: 'Número sem origem declarada.' }); continue; }
        // Se houver mais de uma declaração para o mesmo número, vale a primeira que confere.
        let resultado = null;
        for (const d of decls) {
          const r = conferir(d, n, { porId, comite, transcricaoN, anteriorN, notasN, pesquisaN });
          if (!resultado || ordem(r.status) < ordem(resultado.status)) resultado = { ...r, origem: d.origem, ref: d.ref || d.conta || d.citacao || d.fonte || '' };
          if (r.status === 'ok') break;
        }
        itens.push({ ...base, ...resultado });
      }
    }
  }
  const resumo = { ok: 0, revisar: 0, bloqueado: 0 };
  for (const i of itens) resumo[i.status]++;
  return { itens, resumo };
}

const ordem = (s) => ({ ok: 0, revisar: 1, bloqueado: 2 }[s] ?? 3);

function conferir(d, n, { porId, comite, transcricaoN, anteriorN, notasN, pesquisaN }) {
  const sinalTrocado = (v) => n.sinal !== 0 && v !== 0 && Math.sign(v) !== n.sinal;
  switch (d.origem) {
    case 'painel': {
      const f = porId.get(String(d.ref || '').trim());
      if (!f) return { status: 'bloqueado', motivo: `Id "${d.ref}" não existe no painel.` };
      if (!bate(f.valor, n)) return { status: 'bloqueado', motivo: `Painel diz ${arred(f.valor, n.casas).toLocaleString('pt-BR')} (${f.rotulo}), o texto diz ${n.bruto}.` };
      if (sinalTrocado(f.valor)) return { status: 'bloqueado', motivo: `Sinal trocado: o painel tem ${f.valor < 0 ? 'valor negativo' : 'valor positivo'}.` };
      return { status: 'ok', motivo: `${f.rotulo} · ${f.fonte || ''}` };
    }
    case 'conta': {
      let r = avaliarConta(d.conta, porId);
      if (r.erro) return { status: 'bloqueado', motivo: `Conta inválida: ${r.erro}.` };
      // A diferença dos números como exibidos também vale: 4,62% − 4,20% é 0,42 pp para quem lê,
      // mesmo que os valores cheios deem 0,43.
      if (!bate(r.valor, n)) { const exibido = avaliarConta(d.conta, porId, { comoExibido: true }); if (bate(exibido.valor, n)) r = exibido; }
      if (!bate(r.valor, n)) return { status: 'bloqueado', motivo: `A conta dá ${arred(r.valor, n.casas).toLocaleString('pt-BR')}, o texto diz ${n.bruto}.` };
      if (sinalTrocado(r.valor)) return { status: 'bloqueado', motivo: 'Sinal trocado em relação à conta.' };
      return { status: 'ok', motivo: `Conta conferida: ${d.conta}` };
    }
    case 'comite': {
      const v = comite.get(String(d.ref || '').trim());
      if (!fin(v)) return { status: 'bloqueado', motivo: `"${d.ref}" não está entre as decisões confirmadas na tela.` };
      if (!bate(v, n)) return { status: 'bloqueado', motivo: `A decisão confirmada é ${v.toLocaleString('pt-BR')}, o texto diz ${n.bruto}.` };
      return { status: 'ok', motivo: `Decisão do comitê confirmada (${d.ref}).` };
    }
    case 'transcricao': {
      if (!trechoPresente(d.citacao, transcricaoN)) return { status: 'bloqueado', motivo: 'O trecho citado não está na transcrição.' };
      if (!numeroNoTrecho(n, d.citacao)) return { status: 'bloqueado', motivo: `O trecho citado não contém ${n.bruto}.` };
      return { status: 'ok', motivo: `Transcrição: "${d.citacao}"` };
    }
    case 'carta_anterior': {
      if (!trechoPresente(d.citacao, anteriorN)) return { status: 'bloqueado', motivo: 'O trecho citado não está na carta anterior.' };
      return { status: 'revisar', motivo: `Dado da carta anterior, pode ter envelhecido: "${d.citacao}"` };
    }
    case 'pesquisa': {
      if (!trechoPresente(d.citacao, pesquisaN)) return { status: 'bloqueado', motivo: 'O trecho citado não está nas fontes da pesquisa confirmada.' };
      if (!numeroNoTrecho(n, d.citacao)) return { status: 'bloqueado', motivo: `O trecho citado não contém ${n.bruto}.` };
      return { status: 'ok', motivo: `Pesquisa confirmada: "${d.citacao}"` };
    }
    case 'notas': {
      if (!trechoPresente(d.citacao, notasN)) return { status: 'bloqueado', motivo: 'O trecho citado não está nas notas da rodada.' };
      if (!numeroNoTrecho(n, d.citacao)) return { status: 'bloqueado', motivo: `O trecho citado não contém ${n.bruto}.` };
      return { status: 'ok', motivo: `Notas da rodada: "${d.citacao}"` };
    }
    case 'estrutural':
      // Só contagem ou rótulo ("dez classes", "Treasury de 10 anos"): inteiro pequeno, sem unidade.
      // Qualquer coisa além disso é dado e precisa de outra origem.
      if (n.casas || n.unidade || n.absoluto > 100) return { status: 'bloqueado', motivo: `${n.bruto} é dado, não contagem: precisa de origem.` };
      return { status: 'ok', motivo: 'Contagem ou rótulo do próprio documento.' };
    default:
      return { status: 'bloqueado', motivo: `Origem desconhecida: ${d.origem}.` };
  }
}

// ------------------------------------------------------------------ voz BW e coerência dos scores
//
// Regras da especificação BW Plataforma (seções 5.3 e 8.3), que vêm do `bw-voice-guide`.

// Termos vetados pela voz BW, comparados sem acento e sem caixa.
// Lista do pacote BW-motores-v3 (3-carta-macro/termos-vetados.js). Sem acento e em minúsculas (a conferência
// normaliza o texto antes de comparar). Fonte: guia de voz da Brazil Wealth, embutido em REGRAS §6.
// Fora da trava de propósito (falso positivo): "ancora" ("o BC ancora as expectativas" é técnico),
// "ponte", "trilho", "motor" (nome do motor de alocação). O prompt continua desencorajando.
export const TERMOS_VETADOS = [
  // primeira pessoa e hedge
  'nossa conviccao', 'nossa leitura', 'nossa visao', 'nosso cenario', 'acreditamos', 'entendemos que', 'vemos', 'gostamos',
  'o cenario sugere', 'ha quem argumente',
  // conectivos retóricos
  'traducao:', 'em termos praticos', 'operacionalmente', 'vale notar', 'vale observar', 'importante notar',
  'importante observar', 'a leitura e de que', 'a historia mostra', 'como sabemos', 'em outras palavras',
  'em sintese', 'para resumir',
  // metáfora
  'tabuleiro', 'pulmao', 'abrigo', 'colchao', 'porto seguro', 'calcanhar de aquiles', 'evento estruturante',
  'canal de transmissao', 'alavanca',
  // adjetivo enfático
  'elevadissimo', 'elevadissima', 'extremamente', 'robusto', 'robusta', 'claramente', 'evidentemente', 'obviamente',
  'materialmente', 'historicamente baixo', 'historicamente baixa', 'historicamente alto', 'historicamente alta',
  'estruturalmente forte', 'muito alto', 'muito alta', 'muito baixo', 'muito baixa',
];
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const RE_VETADOS = new RegExp(`(?<![\\p{L}])(${TERMOS_VETADOS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'gu');
// Parágrafo com mais de cinco linhas na página da carta (~110 caracteres por linha).
export const LIMITE_PARAGRAFO = 5 * 110;
// O reenquadramento "não é X, é Y" (e "não é X, mas é Y"): uma vez por seção é ênfase, repetido vira fórmula.
// \b não serve depois de "é": em JavaScript o acento não é letra para \b, e "não é o juro, é o fiscal" passava.
const VERBO_ANTITESE = '(?:é|são|está|estão|foi|foram|era|eram|vem|vêm|seria|seriam)';
export const RE_ANTITESE = new RegExp(`(?<!\\p{L})n[aã]o\\s+${VERBO_ANTITESE}(?!\\p{L})[^.;:!?\\n]{1,140}?[,;:]\\s*(?:e sim\\s+|mas\\s+)?${VERBO_ANTITESE}(?!\\p{L})`, 'giu');

/** Violações da voz BW num conjunto de seções: bloqueiam (termo e formato) ou pedem revisão (tamanho). */
export function verificarVoz(secoes) {
  const itens = [];
  for (const s of secoes || []) {
    const textos = [['manchete', s.manchete], ...(s.blocos || []).flatMap((b, i) => [[`bloco ${i + 1} titulo`, b.titulo], [`bloco ${i + 1}`, b.texto]])];
    const antiteses = textos.flatMap(([onde, texto]) => [...String(texto || '').matchAll(RE_ANTITESE)].map((m) => ({ onde, texto: String(texto), m })));
    for (const { onde, texto, m } of antiteses.slice(1)) {
      itens.push({ secao: s.id, onde, origem: 'voz', ref: '', trecho: m[0], contexto: texto.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60), status: 'revisar', motivo: `Reenquadramento "não é X, é Y" usado ${antiteses.length} vezes na seção: a voz BW pede no máximo um. Nos outros, diga direto o que é.` });
    }
    for (const [onde, texto] of textos) {
      if (!texto) continue;
      const base = { secao: s.id, onde, origem: 'voz', ref: '' };
      for (const m of semAcento(texto).matchAll(RE_VETADOS)) {
        const trecho = String(texto).slice(m.index, m.index + m[0].length);
        itens.push({ ...base, trecho, contexto: String(texto).slice(Math.max(0, m.index - 60), m.index + 60), status: 'bloqueado', motivo: `Termo vetado pela voz BW: "${trecho}". Reescreva sem ele.` });
      }
      for (const m of String(texto).matchAll(/\d+\.\d+\s?%|R\$\d/g)) {
        itens.push({ ...base, trecho: m[0], contexto: String(texto).slice(Math.max(0, m.index - 60), m.index + 60), status: 'bloqueado', motivo: 'Formato fora do padrão pt-BR: vírgula decimal e espaço depois de R$.' });
      }
      if (onde.startsWith('bloco') && !onde.endsWith('titulo') && texto.length > LIMITE_PARAGRAFO) {
        itens.push({ ...base, trecho: `${texto.slice(0, 40)}…`, contexto: '', status: 'revisar', motivo: `Parágrafo com ${texto.length} caracteres, mais de cinco linhas: a voz BW pede parágrafo curto.` });
      }
    }
  }
  return itens;
}

const BANDAS_DE_SCORE = [['0-10', 0, 10], ['11-39', 11, 39], ['40-59', 40, 59], ['60-89', 60, 89], ['90-100', 90, 100]];

/**
 * As checagens automáticas dos scores (especificação, 5.3). Não bloqueiam: o
 * Comitê pode seguir, e a tela mostra o alerta ao lado do grid.
 */
export function checarScores(classes, painel, { grades = [], comite = null, alocacao = null } = {}) {
  const s = Object.fromEntries((classes || []).map((c) => [c.classe, c.score]));
  // Grades condicionadas (ESPECIFICACAO-CARTA §3): alertam, não bloqueiam, mesmo antes de todo score fechar.
  const alertasDeGrade = [];
  for (const g of grades || []) {
    if (g.data && comite && g.data < comite) alertasDeGrade.push(`Grade "${g.nome}": o evento (${g.data.split('-').reverse().join('/')}) é anterior ao comitê (${comite.split('-').reverse().join('/')}). Evento já ocorreu: é grade ou é decisão?`);
    const n = Object.keys(g.scores || {}).length;
    if (n > 5) alertasDeGrade.push(`Grade "${g.nome}" muda ${n} classes: é grade ou é outra carta?`);
  }
  if (!Object.values(s).every(Number.isInteger)) return alertasDeGrade;
  const alertas = [];
  // Fundos Imobiliários com score acima de zero põe peso no Conservador (banda 0 · 0 · 5, só Papel High Grade).
  if (s['Fundos Imobiliários'] > 0) {
    const peso = alocacao?.pesos?.Conservador?.['Fundos Imobiliários'];
    alertas.push(`Fundos Imobiliários com score ${s['Fundos Imobiliários']}: ${fin(peso) ? `${peso.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}% do Conservador` : 'parte do Conservador'} vai para a classe (banda 0 · 0 · 5, só Papel High Grade). Confirme.`);
  }
  const ipca12 = painel?.inflacao?.ipca12?.valor;
  const selic = painel?.juros?.selic?.valor;
  const vs = painel?.juros?.curvaAtual?.vertices || [];
  const pre = (a) => vs.find((v) => Math.abs(v.anos - a) < 1e-9)?.pre;
  if (fin(ipca12) && ipca12 > 4.5 && s['RF Inflação'] < 40) alertas.push(`IPCA em 12 meses de ${ipca12.toLocaleString('pt-BR')}%, acima do teto de 4,50%, com RF Inflação em ${s['RF Inflação']}.`);
  if (fin(selic) && selic >= 13 && s['RF Pós-fixada'] < 40) alertas.push(`Selic em ${selic.toLocaleString('pt-BR')}% com RF Pós-fixada em ${s['RF Pós-fixada']}.`);
  if (fin(pre(1)) && fin(pre(10)) && pre(10) - pre(1) > 0.25 && s['RF Pré'] < 40) {
    alertas.push(`Curva pré inclinada (${pre(1).toFixed(2).replace('.', ',')}% em 1 ano, ${pre(10).toFixed(2).replace('.', ',')}% em 10 anos) com RF Pré em ${s['RF Pré']}.`);
  }
  for (const c of ['Multimercados', 'Previdência']) {
    if (s[c] !== 0) alertas.push(`${c} com score ${s[c]}: a banda é [0-10], então score 50 em ${c} = cerca de 5% estrutural na carteira, não neutro. Confirme.`);
  }
  for (const [rotulo, de, ate] of [BANDAS_DE_SCORE[0], BANDAS_DE_SCORE[4]]) {
    const n = Object.values(s).filter((v) => v >= de && v <= ate).length;
    if (n > 4) alertas.push(`${n} classes na faixa extrema ${rotulo}: convicção concentrada demais para uma faixa extrema.`);
  }
  return [...alertas, ...alertasDeGrade];
}

/** Contagem de classes por faixa de convicção (gráfico 3 da especificação). */
export function distribuicaoDeScores(classes) {
  return BANDAS_DE_SCORE.map(([rotulo, de, ate]) => ({ faixa: rotulo, classes: (classes || []).filter((c) => c.score >= de && c.score <= ate).map((c) => c.classe) }));
}
