// Textos de abertura e fechamento do site público escritos pelo Claude (pedido do dono, 16/11/2026:
// "conteúdo real e o que realmente vai mover naquele dia"). Antes eram montados por modelo fixo, só
// com os números; continuam existindo e são a reserva: se a redação falhar ou não passar na
// conferência, o site sai com eles.
//
// Como funciona
//   1. `site-dados.mjs` monta os posts automáticos e chama `aplicarTextos` com o que já calculou.
//   2. Aqui se monta um PACOTE FECHADO de fatos, em texto, com os números já escritos como o site os
//      escreve: B3 (Ibovespa, amplitude, setores, maiores empresas, maiores altas e baixas), juros e
//      câmbio, exterior (Yahoo, na hora), agenda, comunicados da CVM e manchetes (o coletor do Prisma
//      por empresa e os RSS gerais do Valor, InfoMoney, Estadão, Bloomberg Línea e Money Times).
//   3. O Claude (MODELO_REDACAO, esforço médio) escreve título, linha fina e parágrafos só com esse
//      pacote e diz quais manchetes usou.
//   4. Conferência: todo número do texto tem de existir no pacote (arredondar vale; conta própria não),
//      todo ticker também, e nada de recomendação. Falhou, uma segunda tentativa com os erros; falhou
//      de novo, fica o automático.
//   5. O resultado vai para cache/site-textos.json pelo id do post: as rodadas seguintes (as de 30 em
//      30 minutos, a da noite) reaproveitam sem chamar de novo. Cada id é redigido no máximo uma vez
//      com sucesso e tentado no máximo duas vezes por rodada e quatro no total.
//
// Quem pede a redação (`--redigir=` do site-dados, posto pelo cotacoes-diarias.sh):
//   abertura    rodada da manhã (SO_SITE=manha, 8h15): exterior da madrugada e notícias da noite.
//   fechamento  rodada do fechamento (18h20) e, se ela não rodou, a da noite.
// Custo medido no primeiro dia: ver o log (prisma-site.log, linha "texto ...").

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chamarClaude, MODELO, MODELO_REDACAO, temChave } from '../api/_claude.js';
import { extrairNumeros } from '../api/_bw-verificar.js';
import { jsonDoYahoo } from './_yahoo-apple.mjs';
// O catálogo das fotos da capa é o mesmo que o site carrega (research/fotos-capa.js, script comum, sem export).
import '../research/fotos-capa.js';

export const FOTOS = globalThis.FotosSite;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A redação roda no Mac (rodadas do site), sem o limite de 300 s das Functions da Vercel que deu ao _claude.js os
// 290 s de padrão. Em 17/11/2026 a abertura das 8h18 esgotou os 290 s com a resposta ainda chegando (a mesma
// redação, refeita às 9h59, levou menos de um minuto e meio por tentativa): aqui cada tentativa tem até 7 minutos,
// e uma segunda tentativa se esgotar. Só este processo; as Functions continuam com os 290 s.
process.env.PRISMA_CLAUDE_TEMPO_MS ||= '420000';
const CACHE = path.join(RAIZ, 'cache', 'site-textos.json');
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const NF = {};
const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const sinal = (v, c) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(c).format(Math.abs(v))}`;
export const pct = (v, c = 2) => (fin(v) ? `${sinal(v * 100, c)}%` : 's/d');
export const num = (v, c = 2) => (fin(v) ? nf(c).format(v) : 's/d');
export const brl = (v, c = 2) => (fin(v) ? `R$ ${nf(c).format(v)}` : 's/d');
const bi = (v) => (fin(v) ? `R$ ${nf(1).format(v / 1e9)} bi` : 's/d');
// `v` em pontos percentuais (o di31D do mercado): 0,09 vira +9 pontos-base.
export const pb = (v) => (fin(v) ? `${sinal(v * 100, 0)} pontos-base` : 's/d');
export const horaSp = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

export function lerCache() { try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { return {}; } }
export function gravarCache(c) {
  // Desde 08/12/2026 a abertura também é redigida fora da trava da rodada (scripts/site-agendado.sh), ao mesmo tempo
  // que a noite pode gravar o fechamento: relê o arquivo e, em cada id, fica a entrada mais nova.
  const disco = lerCache();
  for (const [k, v] of Object.entries(disco)) if (!c[k] || String(v?.em || '') > String(c[k]?.em || '')) c[k] = v;
  // Só os 30 posts mais novos.
  const ids = Object.keys(c).sort((a, b) => String(c[b].em || '').localeCompare(String(c[a].em || ''))).slice(0, 30);
  const fino = Object.fromEntries(ids.map((k) => [k, c[k]]));
  fs.writeFileSync(`${CACHE}.tmp`, JSON.stringify(fino, null, 1));
  fs.renameSync(`${CACHE}.tmp`, CACHE);
}

// ------------------------------------------------------------------ exterior (Yahoo, do Mac)
const EXTERIOR = [
  ['ES=F', 'S&P 500 futuro', 0], ['NQ=F', 'Nasdaq 100 futuro', 0], ['^GSPC', 'S&P 500', 0], ['^IXIC', 'Nasdaq', 0], ['^DJI', 'Dow Jones', 0],
  ['^VIX', 'VIX', 2], ['^TNX', 'Treasury de 10 anos (taxa, %)', 3], ['DX-Y.NYB', 'Índice do dólar (DXY)', 2],
  ['EWZ', 'EWZ (ETF de Brasil em Nova York)', 2], ['BZ=F', 'Petróleo Brent (US$/barril)', 2], ['CL=F', 'Petróleo WTI (US$/barril)', 2],
  ['GC=F', 'Ouro (US$/onça)', 0], ['HG=F', 'Cobre (US$/libra)', 3], ['^STOXX50E', 'Euro Stoxx 50', 0], ['^GDAXI', 'DAX (Alemanha)', 0],
  ['^N225', 'Nikkei (Japão)', 0], ['^HSI', 'Hang Seng (Hong Kong)', 0], ['000001.SS', 'Xangai', 0],
];
// Pelo buscador do macOS (scripts/_yahoo-apple.mjs): desde 24/11/2026 o Yahoo responde 429 ao fetch do Node deste Mac.
// Duas tentativas, uma em cada host (o limite é por host); sem resposta, o símbolo fica fora do texto.
export async function cotarYahoo(simbolo) {
  const url = (host) => `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=10d&interval=1d`;
  let res;
  try { res = (await jsonDoYahoo([url('query1'), url('query2')], { tentativas: 2, espera: 300 }))?.chart?.result?.[0]; } catch { return null; }
  const m = res?.meta; const preco = Number(m?.regularMarketPrice);
  if (!fin(preco)) return null;
  // A variação é contra o último fechamento diário ANTES do dia do último negócio: o
  // chartPreviousClose do Yahoo não é o fechamento da véspera (S&P com +2,51% em 16/11/2026).
  const quando = new Date((m.regularMarketTime || 0) * 1000);
  const diaUlt = quando.toISOString().slice(0, 10);
  const ts = res.timestamp || []; const c = res.indicators?.quote?.[0]?.close || [];
  let ant = null;
  for (let i = ts.length - 1; i >= 0; i--) if (fin(c[i]) && new Date(ts[i] * 1000).toISOString().slice(0, 10) < diaUlt) { ant = c[i]; break; }
  // Na semana (o panorama do fim de semana, scripts/site-panorama.mjs): contra o fechamento de cinco sessões antes.
  const fechamentos = ts.map((t, i) => [new Date(t * 1000).toISOString().slice(0, 10), c[i]]).filter(([d, v]) => fin(v) && d < diaUlt);
  const ant5 = fechamentos.length >= 5 ? fechamentos[fechamentos.length - 5][1] : null;
  return { preco, d1: fin(ant) && ant > 0 ? preco / ant - 1 : null, d5: fin(ant5) && ant5 > 0 ? preco / ant5 - 1 : null, em: quando.toISOString(), dia: diaUlt };
}
async function exterior() {
  const linhas = [];
  for (const [s, nome, casas] of EXTERIOR) {
    const q = await cotarYahoo(s);
    if (q) linhas.push(`- ${nome}: ${num(q.preco, casas)}${fin(q.d1) ? ` (${pct(q.d1, 2)} contra o fechamento anterior)` : ''}, último negócio ${horaSp(q.em)}`);
    await new Promise((ok) => setTimeout(ok, 150));
  }
  return linhas;
}

// ------------------------------------------------------------------ manchetes gerais (RSS)
const RSS = [
  ['Valor', 'https://pox.globo.com/rss/valor'], ['Valor Finanças', 'https://pox.globo.com/rss/valor/financas'], ['Valor Empresas', 'https://pox.globo.com/rss/valor/empresas'],
  ['InfoMoney', 'https://www.infomoney.com.br/mercados/feed/'], ['Money Times', 'https://www.moneytimes.com.br/feed/'],
  ['Estadão Economia', 'https://www.estadao.com.br/arc/outboundfeeds/feeds/rss/sections/economia/?outputType=xml'],
  ['Bloomberg Línea', 'https://www.bloomberglinea.com.br/arc/outboundfeeds/rss/?outputType=xml'],
];
const limpar = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#0?39;|&apos;/g, "'").replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
export async function manchetesGerais(desde) {
  const itens = []; const vistos = new Set();
  await Promise.all(RSS.map(async ([fonte, url]) => {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) return;
      const xml = await r.text();
      for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
        const tag = (n) => (m[0].match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1];
        const titulo = limpar(tag('title')); const link = limpar(tag('link')); const em = new Date(limpar(tag('pubDate')));
        if (!titulo || !/^https:\/\//.test(link) || Number.isNaN(em.getTime()) || em < desde) continue;
        const k = link.split('?')[0];
        if (vistos.has(k)) continue; vistos.add(k);
        itens.push({ titulo, url: link, fonte, em: em.toISOString(), resumo: limpar(tag('description')).slice(0, 260) });
      }
    } catch { /* fonte fora: segue sem ela */ }
  }));
  return itens.sort((a, b) => b.em.localeCompare(a.em)).slice(0, 70);
}

// ------------------------------------------------------------------ o pacote
function pacote(tipo, ctx, ext, gerais) {
  const { mercado: M, empresas, setoresDia, altas, baixas, agenda, DIA, PROX, depois, balProx, vigente } = ctx;
  const fontes = []; // [id, {titulo, url, fonte}]
  const fonte = (x, prefixo) => { const id = `${prefixo}${fontes.length + 1}`; fontes.push([id, { titulo: x.titulo || x.assunto, url: x.url || x.link, fonte: x.fonte || 'CVM' }]); return id; };
  const desdeIso = tipo === 'abertura' ? `${DIA}T17:00:00-03:00` : `${ctx.somaDias(DIA, -1)}T18:00:00-03:00`;
  const noticiasDe = (e, max = 3) => {
    const out = [];
    for (const x of (e.imprensa || []).filter((x) => x.em >= new Date(desdeIso).toISOString()).slice(0, max)) out.push(`    [${fonte(x, 'N')}] ${x.titulo} (${x.fonte}, ${horaSp(x.em)})`);
    for (const x of (e.cvm || []).filter((x) => x.dt >= ctx.somaDias(DIA, -1)).slice(0, 2)) out.push(`    [${fonte({ ...x, fonte: 'CVM' }, 'C')}] CVM, ${x.cat}: ${x.assunto} (${x.dt.split('-').reverse().join('/')})`);
    return out;
  };
  const linhaEmp = (e) => `- ${e.n} (${e.t}), ${e.s || 'sem setor'}: ${brl(e.preco)}, ${pct(e.ret?.d1, 2)} no dia, valor de mercado ${bi(e.vm)}`;
  const bloco = (titulo, linhas) => (linhas.filter(Boolean).length ? [`## ${titulo}`, ...linhas.filter(Boolean), ''] : []);
  const dataBr = (iso) => iso.split('-').reverse().join('/');
  const pregao = tipo === 'abertura' ? `pregão anterior (${dataBr(DIA)})` : `pregão de hoje (${dataBr(DIA)})`;

  const amp = M.amplitude || {};
  const grandes = Object.values(empresas).filter((e) => e.tipo !== 'bdr' && fin(e.ret?.d1) && fin(e.vm)).sort((a, b) => b.vm - a.vm).slice(0, 14);
  const movedores = [...altas, ...baixas];
  const comNoticia = Object.values(empresas).filter((e) => e.tipo !== 'bdr' && !grandes.includes(e) && !movedores.includes(e)
    && ((e.imprensa || []).some((x) => x.em >= new Date(desdeIso).toISOString()) || (e.cvm || []).some((x) => x.dt >= ctx.somaDias(DIA, -1) && /Fato/.test(x.cat))))
    .sort((a, b) => (b.vm || 0) - (a.vm || 0)).slice(0, 12);
  const focus = (M.focus?.tabela || []).filter((x) => ['IPCA', 'Selic', 'Câmbio', 'PIB Total'].includes(x.indicador) && x.ano <= String(Number(ctx.DIA.slice(0, 4)) + 1))
    .map((x) => `- Focus ${x.indicador} ${x.ano}: ${num(x.hoje, 2)} (há uma semana ${num(x.sem1, 2)}), boletim de ${dataBr(M.focus.datas.hoje)}`);
  const agendaLinha = (e) => `- ${e.hora || 'sem hora'} · ${e.pais === 'US' ? 'EUA' : e.pais === 'BR' ? 'Brasil' : e.pais || ''} · ${e.titulo}${e.ticker ? ` (${e.ticker}${e.periodo ? `, ${e.periodo}` : ''})` : ''}${e.fonte ? ` · ${e.fonte}` : ''}`;

  const linhas = [
    `# Pacote de fatos · ${tipo === 'abertura' ? `abertura de ${dataBr(PROX)}` : `fechamento de ${dataBr(DIA)}`}`,
    `Gerado em ${horaSp(new Date().toISOString())} (horário de Brasília). Tudo o que pode ir para o texto está aqui; o que não está, não existe.`,
    '',
    ...bloco(`Bolsa brasileira, ${pregao}`, [
      `- Ibovespa: ${num(M.ibovNivel, 0)} pontos, ${pct(M.ibovD1, 2)} no dia`,
      M.ibovMaxima ? `- Recorde do Ibovespa: ${num(M.ibovMaxima.valor, 0)} pontos, em ${dataBr(M.ibovMaxima.data)}` : null,
      fin(amp.papeis) ? `- Amplitude: ${amp.altas} ações subiram, ${amp.baixas} caíram e ${amp.estaveis} ficaram estáveis, de ${amp.papeis} com liquidez acima de R$ 1 milhão por dia` : null,
      ...setoresDia.map((s) => `- Setor ${s.setor}: ${pct(s.d1, 2)} no dia (média ponderada por valor de mercado, ${s.n} empresas)`),
    ]),
    ...bloco('Maiores empresas da bolsa (com as notícias e comunicados de cada uma)', grandes.flatMap((e) => [linhaEmp(e), ...noticiasDe(e)])),
    ...bloco('Maiores altas do dia (liquidez acima de R$ 5 milhões por dia)', altas.flatMap((e) => [linhaEmp(e), ...noticiasDe(e)])),
    ...bloco('Maiores baixas do dia', baixas.flatMap((e) => [linhaEmp(e), ...noticiasDe(e)])),
    ...bloco('Outras empresas com notícia ou fato relevante', comNoticia.flatMap((e) => [linhaEmp(e), ...noticiasDe(e)])),
    ...bloco('Juros, câmbio e inflação no Brasil', [
      fin(M.di31) ? `- DI de janeiro de 2031: ${num(M.di31, 2)}%, ${pb(M.di31D)} no dia` : null,
      M.di ? `- Curva de DI (taxa, %): ${Object.entries(M.di).map(([k, v]) => `${k.replace('DI1F', 'jan/')} ${num(v, 2)}`).join(', ')}` : null,
      fin(M.usd) ? `- Dólar (PTAX): ${brl(M.usd, 4)}, ${pct(M.usdD1, 2)} no dia` : null,
      `- Selic: ${num(M.selic, 2)}% ao ano`,
      fin(M.ipca12) ? `- IPCA: ${num(M.ipcaMes, 2)}% no mês de referência ${M.ipcaMesRef?.slice(5, 7)}/${M.ipcaMesRef?.slice(0, 4)}, ${num(M.ipca12, 2)}% em 12 meses` : null,
      ...focus,
      vigente && fin(vigente.paraA) ? `- Sistema de valor da casa: cenário ${vigente.atual}; faltam ${num(vigente.paraA * 100, 0)} pontos-base de queda no DI longo para o cenário A` : null,
    ]),
    ...bloco(`Exterior (cotações na hora: Estados Unidos e Wall Street, Europa, Ásia, China, Japão, commodities)`, ext),
    ...bloco(tipo === 'abertura' ? 'Resultados divulgados depois do fechamento anterior' : 'Resultados que saem depois do fechamento de hoje', depois.map(agendaLinha)),
    ...bloco(tipo === 'abertura' ? `Agenda de hoje (${dataBr(PROX)})` : `Agenda de hoje (${dataBr(DIA)}): o que estava marcado`, (tipo === 'abertura' ? agenda.prox : agenda.dia).map(agendaLinha)),
    ...(tipo === 'fechamento' ? bloco(`Agenda do próximo pregão (${dataBr(PROX)})`, [...agenda.prox.map(agendaLinha), ...balProx.slice(0, 8).map(agendaLinha)]) : []),
    // Abertura (17/11/2026): os próximos dias, o dia sem pregão e os proventos, para a agenda do texto ir além de hoje.
    ...(tipo === 'abertura' ? bloco('Próximos dias (agenda)', (agenda.proxDias || []).slice(0, 12).map((e) => `- ${dataBr(e.data)} ${agendaLinha(e).slice(2)}`)) : []),
    ...(tipo === 'abertura' ? bloco('Dias sem pregão na B3', (ctx.semPregao || []).filter((f) => f.data > PROX && f.data <= ctx.somaDias(PROX, 6)).map((f) => `- ${dataBr(f.data)}: ${f.nome}`)) : []),
    ...(tipo === 'abertura' ? bloco('Proventos (data-com: recebe quem tiver a ação no fim do dia)', (ctx.provAgenda || []).slice(0, 10).map((p) => `- ${p.n} (${p.t}): ${p.tipo || 'provento'} de ${brl(p.valor, p.valor >= 0.1 ? 2 : 4)} por ação; data-com ${p.dataCom ? dataBr(p.dataCom) : 'sem data'}${p.pagamento ? `, pagamento ${dataBr(p.pagamento)}` : ''}`)) : []),
    ...bloco('Manchetes gerais da imprensa (mais novas primeiro)', gerais.map((x) => `- [${fonte(x, 'G')}] ${x.titulo} (${x.fonte}, ${horaSp(x.em)})${x.resumo ? ` · ${x.resumo}` : ''}`)),
  ];
  return { texto: linhas.join('\n'), fontes: new Map(fontes) };
}

// ------------------------------------------------------------------ fotos da capa
// A foto de cada texto (pedido do dono, 20/11/2026: "seja mais criativo nas fotos das matérias"): três ids do
// catálogo do site (research/fotos-capa.js), da que mais combina com o fato principal para a menos; o site usa a
// primeira que outra matéria da home ainda não usou.
// É uma chamada À PARTE, curta, depois de o texto passar na conferência, e não um campo da redação: com o catálogo no
// prompt do texto, o panorama da noite de 20/11/2026 foi recusado por "Washington", nome que só estava na descrição
// da foto da Casa Branca. Aqui o texto já está pronto e o catálogo não tem onde vazar. Sonnet em esforço baixo, uns
// 2.000 tokens de entrada: menos de um centavo de dólar. Falhou, sai sem `fotos` e o site escolhe pelas palavras.
// Prazo próprio de 30 s (`tempoMs`): o texto só é gravado depois desta chamada, e o prazo padrão daqui é de 7 minutos
// (em 17/11/2026 a API levou mais de 290 s numa abertura).
export const catalogoDasFotos = () => `Catálogo de fotos, uma por linha (id: o que a foto mostra (quando usar)):\n${FOTOS.textoDoCatalogo()}`;
export const esquemaDasFotos = () => ({ type: 'array', items: { type: 'string', enum: FOTOS.IDS } });
const SISTEMA_FOTOS = `Você é editor de fotografia do site de mercado Prisma, da The Link Research, e escolhe a foto da capa de uma matéria pronta, entre as do catálogo.

Escolha três fotos, da que mais combina com o fato principal da matéria (o da legenda da capa, quando houver, ou o do título) para a menos. Seja específico e criativo: a foto do assunto (o petroleiro para Irã e Oriente Médio, os chips ou o data center para inteligência artificial, o gado para frigoríficos, o martelo para STF e investigações, o Congresso para votação e fiscal, a Casa Branca para o governo americano), não a da bolsa em geral; bolsa, bolsa-queda e bolsa-alta só quando o assunto é o índice e nada se destaca (a queda e a alta, só em dia de movimento forte). Com mais de um fato forte, as três de assuntos diferentes.

${catalogoDasFotos()}`;
const ESQUEMA_FOTOS = { type: 'object', additionalProperties: false, required: ['fotos'], properties: { fotos: esquemaDasFotos() } };

/**
 * As fotos da capa de um texto já conferido: `{ fotos, custo }`. Nunca lança: erro de rede ou de API devolve
 * `fotos` vazio (o site escolhe pelas palavras do texto). `chamar` troca a API nos testes.
 */
export async function escolherFotos({ tipo, titulo, linhaFina, legenda = '', corpo = [], avisar = () => {}, chamar = chamarClaude }) {
  const insumos = [`Matéria: ${tipo}`, legenda ? `Legenda da capa: ${legenda}` : null, `Título: ${titulo}`, `Linha fina: ${linhaFina}`, corpo[0] ? `Primeiro parágrafo: ${corpo[0]}` : null].filter(Boolean).join('\n');
  try {
    const r = await chamar({ rotulo: { origem: 'site-textos' }, sistema: SISTEMA_FOTOS, insumos, tarefa: 'Escolha as três fotos da capa desta matéria.', esquema: ESQUEMA_FOTOS, esforco: 'low', maxTokens: 2000, modelo: MODELO, tempoMs: 30000 });
    const fotos = FOTOS.validas(r.json?.fotos);
    if (!fotos.length) avisar(`fotos ${tipo}: a escolha veio vazia; o site escolhe pelas palavras do texto`);
    return { fotos, custo: r.custo || 0 };
  } catch (e) {
    avisar(`fotos ${tipo}: escolha falhou (${String(e.message).split('\n')[0]}); o site escolhe pelas palavras do texto`);
    return { fotos: [], custo: 0 };
  }
}

// ------------------------------------------------------------------ redação e conferência
const SISTEMA = `Você é editor de mercado da The Link Research e escreve, em português do Brasil, os textos diários do site Prisma: a ABERTURA (antes do pregão: o que vai mover a bolsa hoje) e o FECHAMENTO (depois do pregão: o que aconteceu e por quê).

Leitor: investidor pessoa física qualificado, que quer entender o dia em dois minutos. Texto de jornal de economia: direto, concreto, frases curtas, sem jargão gratuito.

Regras que não podem ser quebradas:
1. Use SÓ os fatos do pacote. Não traga nada da sua memória: nem número, nem evento, nem declaração, nem contexto histórico, nem nome completo ou cargo de pessoa que a manchete não traz (se ela diz só "Moretti", escreva "Moretti"). Se o pacote não diz, o texto não diz.
2. Números: escreva exatamente como estão no pacote (pode arredondar porcentagem para uma casa). Não faça contas próprias: nada de somar, subtrair, converter ou comparar números para criar um novo. Não escreva número por extenso.
3. Causa: só atribua um movimento a um fato quando uma manchete, um comunicado ou o próprio pacote sustentar a ligação (a manchete fala da empresa e do assunto). Sem fato que explique, descreva o movimento sem inventar motivo, ou deixe de fora. "Em meio a" e "após" também são atribuição de causa.
4. Hierarquia: comece pelo que mais importa para o dia (o que moveu ou vai mover o índice e as maiores empresas), não pela ordem do pacote. Uma ação pequena que subiu 15% sem notícia vale uma menção curta, no máximo.
5. Sem recomendação de compra ou venda, sem previsão de preço, sem "pode ser uma oportunidade". Na abertura, diga o que está no radar e quais empresas ou setores os fatos afetam, sem prever o resultado.
6. O leitor não sabe que existe um pacote: nunca escreva "pacote", "segundo os dados fornecidos" ou algo parecido. Sem primeira pessoa, sem clichê ("investidores de olho", "dia agitado", "em compasso de espera", "no radar dos investidores"), sem pergunta retórica, sem exclamação.
7. Ticker entre parênteses na primeira menção de cada empresa, com o ticker exato do pacote.
8. Horários como no pacote ("às 10h30"). Datas por extenso curto ("nesta segunda").
9. Sem atribuir fonte: escreva o fato como fato. Nunca "segundo o Valor", "segundo a Bloomberg", "de acordo com o InfoMoney", "informou o Estadão", nem nome de jornal ou site em lugar nenhum do texto. Vale também para órgão e instituição: em vez de "o IPCA subiu 0,4%, segundo o IBGE", escreva "o IPCA subiu 0,4% em outubro". A instituição entra só quando ela é o sujeito do fato ("o Copom manteve a Selic", "o Focus elevou a projeção"). Fala de pessoa continua com quem disse ("Galípolo disse que...").

Formato:
- titulo: manchete informativa de até 110 caracteres, com o fato principal do dia (não uma lista de assuntos).
- linhaFina: duas ou três frases, de 260 a 380 caracteres, com os fatos mais importantes depois do título (é o texto do quadro da home, em quatro linhas).
- corpo: de 4 a 6 parágrafos, cada um com um assunto (de 2 a 4 frases). Na abertura: exterior e commodities agora; notícias de empresas (balanços da noite, fatos relevantes, manchetes); agenda do dia com horários; juros e câmbio de onde partem. No fechamento: o índice e o que o explicou; as maiores empresas; as maiores altas e baixas com causa quando houver; juros, dólar e exterior; o que vem depois do fechamento e no próximo pregão.
- Focus: quando o boletim do pacote é da semana (a abertura de segunda, ou o fechamento do dia em que saiu), diga o que mudou contra uma semana antes nas projeções de IPCA, Selic, câmbio e PIB do ano e do seguinte, com os números do pacote. Não escreva só que o boletim foi divulgado.
- fontes: os ids ([N1], [G3], [C2]...) das manchetes e comunicados que você usou, em ordem de importância.
- capaKicker e capaTitulo (só na abertura): a legenda da foto da capa na home, com o fato principal do dia. capaKicker: até 26 caracteres em caixa alta, quando ou onde e o quê, com palavras do pacote (ex.: "HOJE · 10H30 · EUA"). capaTitulo: até 34 caracteres, o fato em palavras.`;

const BASE = { titulo: { type: 'string' }, linhaFina: { type: 'string' }, corpo: { type: 'array', items: { type: 'string' } }, fontes: { type: 'array', items: { type: 'string' } } };
const ESQUEMA = {
  fechamento: { type: 'object', additionalProperties: false, required: ['titulo', 'linhaFina', 'corpo', 'fontes'], properties: BASE },
  abertura: { type: 'object', additionalProperties: false, required: ['titulo', 'linhaFina', 'corpo', 'fontes', 'capaKicker', 'capaTitulo'], properties: { ...BASE, capaKicker: { type: 'string' }, capaTitulo: { type: 'string' } } },
};

const arred = (v, c) => Math.round(v * 10 ** c) / 10 ** c;
const VETADO = /\b(recomendamos|recomenda(?:mos)? a compra|vale a pena comprar|compre|aproveite|oportunidade de compra|deve subir|deve cair|tende a subir|tende a cair)\b/i;
/**
 * Número, ticker e nome próprio do texto que não estão no pacote, e termo vetado. Comum aos textos do site e ao
 * relatório por empresa (scripts/_relatorio-empresa.mjs): uma regra só para "só o que está no pacote".
 */
export function errosDeConteudo(todo, pacoteTexto, vetado = VETADO) {
  const erros = [];
  const permitidos = extrairNumeros(pacoteTexto);
  for (const n of extrairNumeros(todo)) {
    const achou = permitidos.some((p) => p.casas >= n.casas && Math.abs(arred(p.absoluto, n.casas) - n.absoluto) < 1e-9);
    if (!achou) erros.push(`número que não está no pacote: "${n.bruto}"`);
  }
  for (const t of new Set(todo.match(/\b[A-Z]{4}\d{1,2}\b/g) || [])) if (!pacoteTexto.includes(t)) erros.push(`ticker que não está no pacote: ${t}`);
  // Nomes próprios: toda palavra com maiúscula fora do começo de frase tem de estar no pacote. Pegou
  // no primeiro teste (16/11/2026) um "Dario Durigan" completado de memória onde a manchete dizia
  // só "Moretti".
  const pacoteMin = pacoteTexto.toLowerCase();
  const nomes = new Set();
  for (const m of todo.matchAll(/(?<=[^\n.!?:]\s|[(“"'‘])\p{Lu}[\p{L}'’-]{2,}/gu)) nomes.add(m[0]);
  for (const nome of nomes) if (!pacoteTexto.includes(nome) && !pacoteMin.includes(nome.toLowerCase())) erros.push(`nome que não está no pacote: ${nome}`);
  if (vetado.test(todo)) erros.push(`termo de recomendação ou previsão: "${todo.match(vetado)[0]}"`);
  return erros;
}

// "Segundo o Valor", "de acordo com a Bloomberg": o dono pediu em 30/11/2026 o fato sem a fonte ("está repetindo
// sempre segundo tal lugar"). O texto que insistir volta para a segunda tentativa com o erro.
const ATRIBUICAO = /\b(?:segundo|de acordo com|conforme)\s+(?:o|a|os|as|dados d[oa]s?)\s+\p{Lu}[\p{L}&.-]*|\b(?:informou|informa|apurou|noticiou|publicou)\s+(?:o|a)\s+(?:Valor|InfoMoney|Bloomberg|Estad[ãa]o|Money Times|Reuters|Folha|CNN|Exame)\b/u;

export function conferir(texto, pacoteTexto, fontes) {
  const todo = [texto.titulo, texto.linhaFina, ...(texto.corpo || [])].join('\n');
  const erros = errosDeConteudo(todo, pacoteTexto);
  const atrib = todo.match(ATRIBUICAO);
  if (atrib) erros.push(`atribuição de fonte (escreva só o fato, sem "segundo"): "${atrib[0]}"`);
  if (!texto.titulo || texto.titulo.length > 140) erros.push('título vazio ou com mais de 140 caracteres');
  if (!texto.linhaFina || texto.linhaFina.length > 440) erros.push('linha fina vazia ou com mais de 440 caracteres');
  if (!Array.isArray(texto.corpo) || texto.corpo.length < 3 || texto.corpo.length > 7) erros.push('o corpo precisa ter de 4 a 6 parágrafos');
  for (const f of texto.fontes || []) if (!fontes.has(f.replace(/[[\]]/g, ''))) erros.push(`fonte que não existe no pacote: ${f}`);
  return erros;
}

/**
 * A legenda da foto da abertura (`capaKicker`, `capaTitulo`), conferida à parte, com as regras do texto (número e
 * nome do pacote) e os tamanhos. Recusada, sai sem ela e o texto fica: a home cai na legenda da agenda, como antes de
 * 20/11/2026. Recusar o texto inteiro por uma palavra da legenda custaria uma segunda chamada ou o automático.
 */
export function legendaDaCapa(t, pac, avisar = () => {}) {
  const kicker = String(t.capaKicker || '').trim().toUpperCase(); const titulo = String(t.capaTitulo || '').trim();
  // Em linhas depois de '-', como os extras do panorama: no começo do texto a primeira palavra (o "Powell" de "Powell
  // fala...") passaria sem conferir, por ser começo de frase.
  const erros = conferir({ titulo: '-', linhaFina: '-', corpo: ['-', '-', '-', titulo, kicker].filter(Boolean), fontes: [] }, pac.texto, pac.fontes);
  if (!titulo || titulo.length > 40) erros.push('capaTitulo vazio ou com mais de 40 caracteres');
  if (!kicker || kicker.length > 32) erros.push('capaKicker vazio ou com mais de 32 caracteres');
  if (erros.length) { avisar(erros.slice(0, 3).join('; ')); return {}; }
  return { capaKicker: kicker, capaTitulo: titulo };
}

async function redigir(tipo, ctx, avisar) {
  const desde = new Date(tipo === 'abertura' ? `${ctx.DIA}T17:00:00-03:00` : `${ctx.DIA}T06:00:00-03:00`);
  const [ext, gerais] = await Promise.all([exterior(), manchetesGerais(desde)]);
  const pac = pacote(tipo, ctx, ext, gerais);
  // SITE_TEXTOS_PREVIA=1: grava o pacote em cache/site-textos-pacote-<tipo>.txt e não chama a API.
  fs.writeFileSync(path.join(RAIZ, 'cache', `site-textos-pacote-${tipo}.txt`), pac.texto);
  if (process.env.SITE_TEXTOS_PREVIA === '1') return { previa: true, caracteres: pac.texto.length };
  const tarefa = `Escreva o texto de ${tipo === 'abertura' ? 'ABERTURA (antes do pregão)' : 'FECHAMENTO (depois do pregão)'} a partir do pacote acima. Responda no formato pedido.`;
  let custo = 0; let erros = []; let ultimo = null; let falhasRede = 0; let tentativa = 0;
  // Até 08/12/2026 eram duas voltas no total: um tempo esgotado e uma recusa (04/12, "Europa" e "Moody's")
  // deixavam o automático no ar o dia inteiro. Agora erro de rede ou tempo não gasta a vez da conferência (até 2
  // erros), e são até 3 redações conferidas; a terceira no Sonnet, mais rápido e barato.
  while (tentativa < 3) {
    tentativa++;
    const modelo = tentativa === 3 ? MODELO : MODELO_REDACAO;
    const extra = erros.length ? `\n\nA versão anterior foi recusada pela conferência automática. Corrija exatamente isto, sem mudar o resto do que estava certo:\n${erros.map((e) => `- ${e}`).join('\n')}` : '';
    let r;
    try { r = await chamarClaude({ rotulo: { origem: 'site-textos' }, sistema: SISTEMA, insumos: pac.texto, tarefa: tarefa + extra, esquema: ESQUEMA[tipo], esforco: 'medium', maxTokens: 24000, modelo }); } catch (e) {
      // Tempo esgotado ou rede (17/11/2026: a abertura das 8h18 ficou no automático o dia inteiro por um tempo
      // esgotado): mais uma chamada nesta rodada, 10 s depois, sem gastar a vez da conferência.
      falhasRede++;
      if (falhasRede > 2) { if (ultimo) break; throw e; }
      avisar(`texto ${tipo}: tentativa ${tentativa} falhou (${String(e.message).split('\n')[0]}); tentando de novo`);
      tentativa--;
      await new Promise((ok) => setTimeout(ok, 10000));
      continue;
    }
    custo += r.custo || 0;
    const t = r.json;
    t.corpo = (t.corpo || []).map((p) => String(p).trim()).filter(Boolean);
    erros = conferir(t, pac.texto, pac.fontes);
    ultimo = { t, erros, modelo: r.modelo || modelo };
    if (!erros.length) return await aprovado(t, ultimo.modelo);
    // Só nome ou número fora do pacote, num parágrafo ou dois: sem eles o texto passa com quatro ou mais, e não
    // se paga outra redação por isso.
    const corte = recortar(t, erros, pac, 4);
    if (corte) { avisar(`texto ${tipo}: tentativa ${tentativa} publicada sem ${t.corpo.length - corte.corpo.length} parágrafo(s) (${erros.slice(0, 3).join('; ')})`); return await aprovado(corte, ultimo.modelo); }
    avisar(`texto ${tipo}: tentativa ${tentativa} recusada (${erros.slice(0, 4).join('; ')})`);
  }
  // Recusado nas três: tira do corpo os parágrafos com o que a conferência barrou (nome ou número fora do pacote) e
  // publica o resto se ele passar inteiro na conferência, com pelo menos três parágrafos. O guarda não afrouxa: o que
  // ficou foi conferido; só o que não dava para conferir saiu.
  if (ultimo) {
    const recorte = recortar(ultimo.t, ultimo.erros, pac);
    if (recorte) { avisar(`texto ${tipo}: publicado sem ${ultimo.t.corpo.length - recorte.corpo.length} parágrafo(s) recusado(s)`); return await aprovado(recorte, ultimo.modelo); }
  }
  return { ok: false, erros, custo };

  async function aprovado(t, modeloUsado) {
      const usadas = [...new Set((t.fontes || []).map((f) => f.replace(/[[\]]/g, '')))].map((f) => pac.fontes.get(f)).filter((x) => x?.url).slice(0, 8);
      const capa = tipo === 'abertura' ? legendaDaCapa(t, pac, (e) => avisar(`texto ${tipo}: legenda da capa recusada (${e}); a home usa a da agenda`)) : {};
      const legenda = capa.capaTitulo ? `${capa.capaKicker} · ${capa.capaTitulo}` : '';
      const f = await escolherFotos({ tipo, titulo: t.titulo, linhaFina: t.linhaFina, legenda, corpo: t.corpo, avisar });
      custo += f.custo;
      return { ok: true, titulo: t.titulo.trim(), linhaFina: t.linhaFina.trim(), corpo: t.corpo, fontes: usadas, fotos: f.fotos, ...capa, custo, tentativas: tentativa, modelo: modeloUsado };
  }
}

/** O texto recusado sem os parágrafos que trazem o que a conferência barrou; null se não sobra texto que passe. */
export function recortar(t, erros, pac, minimo = 3) {
  const termos = [];
  for (const e of erros) {
    const m = e.match(/^(?:nome|ticker) que não está no pacote: (.+)$/) || e.match(/^número que não está no pacote: "(.+)"$/);
    if (!m) return null; // erro de outra espécie (recomendação, atribuição, tamanho): não se recorta
    termos.push(m[1]);
  }
  const tem = (p) => termos.some((x) => p.includes(x));
  if (tem(t.titulo) || tem(t.linhaFina)) return null;
  const corpo = t.corpo.filter((p) => !tem(p));
  if (corpo.length < minimo) return null;
  const novo = { ...t, corpo };
  return conferir(novo, pac.texto, pac.fontes).length ? null : novo;
}

/**
 * Troca título, linha fina e corpo dos posts pelos redigidos: do cache, se já houver para o id, ou
 * redigindo agora os tipos de `redigir`. Nunca lança: sem chave, sem rede ou com erro, fica o automático.
 */
export async function aplicarTextos({ posts, redigir: pedir, ctx, avisar = console.log }) {
  const cache = lerCache();
  let mudou = false;
  for (const [tipo, post] of Object.entries(posts)) {
    let r = cache[post.id];
    const podeTentar = pedir.has(tipo) && !(r?.ok) && (r?.tentativasTotal || 0) < 6;
    if (podeTentar) {
      if (!temChave()) { avisar(`texto ${tipo}: sem ANTHROPIC_API_KEY, fica o automático`); continue; }
      try {
        const novo = await redigir(tipo, ctx, avisar);
        // SITE_TEXTOS_TESTE=1: chama a API e mostra o texto, sem gravar no cache nem no post.
        if (process.env.SITE_TEXTOS_TESTE === '1') { console.log(JSON.stringify(novo, null, 1)); continue; }
        if (novo.previa) { console.log(`texto ${tipo}: prévia, pacote com ${novo.caracteres} caracteres em cache/site-textos-pacote-${tipo}.txt`); continue; }
        r = { ...novo, em: new Date().toISOString(), tentativasTotal: (r?.tentativasTotal || 0) + (novo.tentativas || 2) };
        cache[post.id] = r; mudou = true;
        console.log(`texto ${tipo} ${post.id}: ${r.ok ? 'redigido' : 'recusado, fica o automático'} · US$ ${(r.custo || 0).toFixed(3)}`);
      } catch (e) {
        avisar(`texto ${tipo}: redação falhou (${String(e.message).split('\n')[0]}), fica o automático`);
        cache[post.id] = { ok: false, em: new Date().toISOString(), erros: [e.message], tentativasTotal: (r?.tentativasTotal || 0) + 1 }; mudou = true;
        continue;
      }
    }
    // A hora do post é a da redação, não a fixa do texto automático (08:30 e 18:30): a abertura refeita à
    // uma da tarde saía como "08:30" (16/11/2026).
    // As fotos e a legenda da capa vêm junto com o texto; redação de antes de 20/11/2026 não tem (o site escolhe a
    // foto pelas palavras do texto e a legenda da abertura pela agenda).
    if (r?.ok) {
      Object.assign(post, { titulo: r.titulo, linhaFina: r.linhaFina, corpo: r.corpo, fontes: r.fontes || [], redacao: 'claude', hora: horaSp(r.em).slice(-5) });
      if (r.fotos?.length) post.fotos = r.fotos;
      if (r.capaTitulo) Object.assign(post, { capaKicker: r.capaKicker, capaTitulo: r.capaTitulo });
    }
  }
  if (mudou) gravarCache(cache);
}
