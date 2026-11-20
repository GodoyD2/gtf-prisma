// Chamada à API do Claude (Messages) sem SDK: o Prisma não tem dependência npm,
// e as Notícias já falam com a OpenAI do mesmo jeito, por fetch.
//
// Sempre em streaming: uma seção da Carta passa de um minuto de geração, e
// requisição sem stream estoura o tempo do HTTP antes de terminar. A chave fica
// só no servidor (ANTHROPIC_API_KEY, por `vercel env add`), nunca no navegador.

import { conferirLimite, registrarUso } from './_ia-limite.js';

// Sonnet 5.5 por decisão do dono (04/11/2026): com Opus em esforço alto, testes e uma pesquisa
// passaram de US$ 16 sem uma carta pronta. O Sonnet custa metade por token, e a precisão dos
// números não depende do modelo: o verificador confere cada um.
export const MODELO = process.env.PRISMA_CLAUDE_MODELO || 'claude-sonnet-5-5';
// Proposta e redação são onde está o juízo de valor: Opus em esforço baixo, dentro do orçamento de
// até US$ 4 por carta (dono, 04/11/2026). A pesquisa, que lê muito e escreve pouco, fica no Sonnet.
export const MODELO_REDACAO = process.env.PRISMA_CLAUDE_MODELO_REDACAO || 'claude-opus-5-5';

// US$ por milhão de tokens (preço de lista, 10/2026). Gravar 5 min de cache = 1,25 × entrada.
const PRECOS = {
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cacheLido: 0.2 },
  'claude-opus-5-5': { entrada: 4, saida: 20, cacheLido: 0.2 },
  'claude-opus-5': { entrada: 5, saida: 25, cacheLido: 0.5 },
};
const PRECO_BUSCA = 0.01;

/** Custo de uma chamada em dólares, pelo uso que a própria API devolve. */
export function custoEmDolar(uso = {}, modelo = MODELO) {
  const p = PRECOS[modelo] || PRECOS[MODELO] || PRECOS['claude-sonnet-5-5'];
  const m = 1e6;
  return ((uso.input_tokens || 0) * p.entrada + (uso.cache_creation_input_tokens || 0) * p.entrada * 1.25
    + (uso.cache_read_input_tokens || 0) * p.cacheLido + (uso.output_tokens || 0) * p.saida) / m + (uso.buscas || 0) * PRECO_BUSCA;
}
const VERSAO_API = '2026-10-21';
// Recusa de classificador vira nova tentativa em outro modelo, do lado da Anthropic.
const BETA_FALLBACK = 'server-side-fallback-2026-07-01';
const URL_API = 'https://api.anthropic.com/v1/messages';

export const erroIa = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

export function temChave() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Lê o corpo SSE e remonta a mensagem. Exportado para o teste. */
export async function lerStream(corpo) {
  const decoder = new TextDecoder();
  const blocos = [];
  const msg = { modelo: null, stopReason: null, stopDetails: null, uso: {}, fallbacks: [] };
  let resto = '';
  const tratar = (bruto) => {
    const linha = bruto.split('\n').find((l) => l.startsWith('data:'));
    if (!linha) return;
    let ev;
    try { ev = JSON.parse(linha.slice(5).trim()); } catch { return; }
    if (ev.type === 'error') throw erroIa(502, `A API do Claude interrompeu a geração: ${ev.error?.message || ev.error?.type || 'erro'}`);
    if (ev.type === 'message_start') {
      msg.modelo = ev.message?.model || null;
      Object.assign(msg.uso, ev.message?.usage || {});
    } else if (ev.type === 'content_block_start') {
      blocos[ev.index] = { ...ev.content_block, text: ev.content_block?.text || '' };
      if (ev.content_block?.type === 'fallback') msg.fallbacks.push(ev.content_block);
    } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      if (!blocos[ev.index]) blocos[ev.index] = { type: 'text', text: '' };
      blocos[ev.index].text += ev.delta.text;
    } else if (ev.type === 'message_delta') {
      msg.stopReason = ev.delta?.stop_reason ?? msg.stopReason;
      msg.stopDetails = ev.delta?.stop_details ?? msg.stopDetails;
      Object.assign(msg.uso, ev.usage || {});
    }
  };
  for await (const pedaco of corpo) {
    resto += typeof pedaco === 'string' ? pedaco : decoder.decode(pedaco, { stream: true });
    let corte;
    while ((corte = resto.indexOf('\n\n')) !== -1) {
      tratar(resto.slice(0, corte));
      resto = resto.slice(corte + 2);
    }
  }
  if (resto.trim()) tratar(resto);
  msg.texto = blocos.filter((b) => b?.type === 'text').map((b) => b.text).join('');
  return msg;
}

/**
 * Uma chamada. `insumos` é o bloco grande e estável (transcrição, painel, carta
 * anterior): vai com cache_control para as seções da mesma rodada reaproveitarem.
 * `esquema` liga a saída estruturada: o texto devolvido é JSON válido nesse formato.
 */
async function chamarClaudeBruto({ sistema, insumos, tarefa, esquema = null, esforco = 'high', maxTokens = 32000, documentos = [], modelo = MODELO, fetchFn = fetch, tempoMs = null }) {
  if (!temChave()) throw erroIa(503, 'Falta a chave da Anthropic. Cadastre ANTHROPIC_API_KEY na Vercel (vercel env add) e no .env.local para uso local.');
  const conteudo = [
    ...documentos,
    ...(insumos ? [{ type: 'text', text: insumos, cache_control: { type: 'ephemeral' } }] : []),
    { type: 'text', text: tarefa },
  ];
  const corpo = {
    model: modelo,
    max_tokens: maxTokens,
    stream: true,
    system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
    thinking: { type: 'adaptive' },
    output_config: { effort: esforco, ...(esquema ? { format: { type: 'json_schema', schema: esquema } } : {}) },
    fallbacks: 'default',
    messages: [{ role: 'user', content: conteudo }],
  };

  let resposta = null;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    resposta = await fetchFn(URL_API, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': VERSAO_API,
        'anthropic-beta': BETA_FALLBACK,
      },
      body: JSON.stringify(corpo),
      // `tempoMs`: prazo da própria chamada, para a que não pode segurar as outras (a escolha das fotos do site, 30 s).
      signal: AbortSignal.timeout(Number(tempoMs || process.env.PRISMA_CLAUDE_TEMPO_MS || 290000)),
    });
    // 429 e 5xx (529 é sobrecarga) antes de o stream abrir: espera e tenta de novo.
    if (resposta.ok || !(resposta.status === 429 || resposta.status >= 500) || tentativa === 2) break;
    const espera = Number(resposta.headers.get('retry-after')) || 2 + tentativa * 4;
    await new Promise((ok) => setTimeout(ok, Math.min(espera, 20) * 1000));
  }
  if (!resposta.ok) {
    let detalhe = '';
    try { detalhe = (await resposta.json())?.error?.message || ''; } catch { /* corpo sem JSON */ }
    if (resposta.status === 401) throw erroIa(502, 'A chave da Anthropic foi recusada. Confira ANTHROPIC_API_KEY.');
    throw erroIa(502, `A API do Claude respondeu HTTP ${resposta.status}${detalhe ? `: ${detalhe}` : ''}.`);
  }

  const msg = await lerStream(resposta.body);
  msg.custo = custoEmDolar(msg.uso, msg.modelo || modelo);
  if (msg.stopReason === 'refusal') {
    throw erroIa(422, `O modelo recusou o conteúdo${msg.stopDetails?.explanation ? `: ${msg.stopDetails.explanation}` : '.'}`);
  }
  if (msg.stopReason === 'max_tokens') throw erroIa(502, 'A resposta passou do limite de tamanho e veio cortada. Nada foi gravado.');
  if (!esquema) return msg;
  try {
    return { ...msg, json: JSON.parse(msg.texto) };
  } catch {
    throw erroIa(502, 'A resposta do modelo não veio em JSON válido. Nada foi gravado.');
  }
}

/**
 * Pesquisa na web pela ferramenta de busca da própria Anthropic (roda do lado
 * deles). Sem streaming: a resposta inteira volta com os blocos de busca e as
 * CITAÇÕES de cada trecho (url, título e o texto exato da fonte), que é o que
 * torna o fato conferível depois. Quando o laço de busca chega ao limite, a API
 * devolve `pause_turn` e a conversa é reenviada para continuar.
 */
async function pesquisarNaWebBruto({ sistema, tarefa, maxBuscas = 6, esforco = 'medium', maxTokens = 16000, fetchFn = fetch }) {
  if (!temChave()) throw erroIa(503, 'Falta a chave da Anthropic. Cadastre ANTHROPIC_API_KEY na Vercel (vercel env add) e no .env.local para uso local.');
  const mensagens = [{ role: 'user', content: tarefa }];
  const blocos = [];
  const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, buscas: 0 };
  let modelo = null;
  for (let rodada = 0; rodada < 4; rodada++) {
    const r = await fetchFn(URL_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': VERSAO_API, 'anthropic-beta': BETA_FALLBACK },
      body: JSON.stringify({
        model: MODELO, max_tokens: maxTokens, system: sistema, thinking: { type: 'adaptive' }, output_config: { effort: esforco },
        fallbacks: 'default', tools: [{ type: process.env.PRISMA_BUSCA_TIPO || 'web_search_20250305', name: 'web_search', max_uses: maxBuscas }], messages: mensagens,
      }),
      signal: AbortSignal.timeout(280000),
    });
    let corpo = {};
    try { corpo = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) throw erroIa(502, `A API do Claude respondeu HTTP ${r.status}${corpo?.error?.message ? `: ${corpo.error.message}` : ''}.`);
    if (corpo.stop_reason === 'refusal') throw erroIa(422, 'O modelo recusou a pesquisa.');
    modelo = corpo.model;
    for (const k of ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']) uso[k] += corpo.usage?.[k] || 0;
    uso.buscas += corpo.usage?.server_tool_use?.web_search_requests || 0;
    blocos.push(...(corpo.content || []));
    if (corpo.stop_reason !== 'pause_turn') break;
    // Retoma do ponto em que o laço de busca parou: reenvia a conversa com a resposta parcial.
    mensagens.push({ role: 'assistant', content: corpo.content });
  }
  return { blocos, uso, modelo, custo: custoEmDolar(uso, modelo) };
}

/**
 * Conversa com ferramentas: o modelo pede dados (tool_use), o servidor executa `executar(nome,
 * entrada)` e devolve o resultado (tool_result), até o modelo chamar a ferramenta `final` ou
 * parar. Sem streaming: cada rodada é curta. Os blocos de raciocínio voltam na mensagem do
 * assistente, como a API exige para continuar. `maxRodadas` limita o custo de uma pergunta.
 */
async function conversarComFerramentasBruto({ sistema, mensagens, ferramentas, executar, final = null, modelo = MODELO, esforco = 'low', maxTokens = 4000, maxRodadas = 6, fetchFn = fetch }) {
  if (!temChave()) throw erroIa(503, 'Falta a chave da Anthropic. Cadastre ANTHROPIC_API_KEY na Vercel (vercel env add) e no .env.local para uso local.');
  const conversa = [...mensagens];
  const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const chamadas = [];
  let usado = modelo;
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    // Na última rodada só a resposta final é permitida, para a pergunta nunca terminar sem resposta.
    const ultima = rodada === maxRodadas - 1 && final;
    const r = await fetchFn(URL_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': VERSAO_API, 'anthropic-beta': BETA_FALLBACK },
      body: JSON.stringify({
        model: modelo, max_tokens: maxTokens, system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
        // Pensamento adaptativo não convive com ferramenta forçada: na última rodada ele sai.
        ...(ultima ? { tool_choice: { type: 'tool', name: final } } : { thinking: { type: 'adaptive' } }),
        output_config: { effort: esforco }, fallbacks: 'default', tools: ferramentas, messages: conversa,
      }),
      signal: AbortSignal.timeout(Number(process.env.PRISMA_CLAUDE_TEMPO_MS || 120000)),
    });
    let corpo = {};
    try { corpo = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) {
      if (r.status === 401) throw erroIa(502, 'A chave da Anthropic foi recusada. Confira ANTHROPIC_API_KEY.');
      throw erroIa(502, `A API do Claude respondeu HTTP ${r.status}${corpo?.error?.message ? `: ${corpo.error.message}` : ''}.`);
    }
    if (corpo.stop_reason === 'refusal') throw erroIa(422, 'O modelo recusou a pergunta.');
    usado = corpo.model || usado;
    for (const k of Object.keys(uso)) uso[k] += corpo.usage?.[k] || 0;
    const blocos = corpo.content || [];
    const pedidos = blocos.filter((b) => b.type === 'tool_use');
    const fim = pedidos.find((b) => b.name === final);
    if (fim) return { final: fim.input, texto: '', chamadas, uso, modelo: usado, custo: custoEmDolar(uso, usado) };
    if (!pedidos.length) {
      const texto = blocos.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return { final: null, texto, chamadas, uso, modelo: usado, custo: custoEmDolar(uso, usado) };
    }
    conversa.push({ role: 'assistant', content: blocos });
    const resultados = [];
    for (const p of pedidos) {
      chamadas.push(p.name);
      resultados.push({ type: 'tool_result', tool_use_id: p.id, content: String(await executar(p.name, p.input || {})) });
    }
    conversa.push({ role: 'user', content: resultados });
  }
  return { final: null, texto: 'A pergunta pediu dados demais de uma vez. Tente dividir em perguntas menores.', chamadas, uso, modelo: usado, custo: custoEmDolar(uso, usado) };
}

// Limitador (api/_ia-limite.js, desde 16/11/2026): toda chamada confere o teto antes e grava o custo
// depois. `rotulo` = { origem, usuario }: quem chama ('carlos', 'bw-carta', 'bw-proposta',
// 'site-textos', 'valor-leitura') e, no Carlos, o e-mail de quem pergunta. Com `fetchFn` simulado
// (testes) não confere nem grava. Chamada que falha no meio não tem custo medido e não é gravada.
async function comLimite({ rotulo = {}, fetchFn = fetch }, executar) {
  // Dentro do `node --test` (NODE_TEST_CONTEXT) também não: os testes da BW chamam com o fetch global trocado.
  const real = fetchFn === fetch && !process.env.NODE_TEST_CONTEXT;
  if (real) await conferirLimite(rotulo);
  const r = await executar();
  if (real) await registrarUso({ ...rotulo, custo: r?.custo || 0, modelo: r?.modelo || null });
  return r;
}
export const chamarClaude = (opcoes) => comLimite(opcoes, () => chamarClaudeBruto(opcoes));
export const pesquisarNaWeb = (opcoes) => comLimite(opcoes, () => pesquisarNaWebBruto(opcoes));
export const conversarComFerramentas = (opcoes) => comLimite(opcoes, () => conversarComFerramentasBruto(opcoes));
