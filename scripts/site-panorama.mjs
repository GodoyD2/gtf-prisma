// Panorama: o texto do site público nos dias sem pregão na B3 (pedido do dono, 20/11/2026, feriado da
// Consciência Negra: "mesmo hoje sendo feriado, lá fora o mercado tá sendo massacrado.. dólar subindo... e n
// estamos noticiando isso. O ideal seria ter uma notícia nova todos os dias"). Até ali, dia sem pregão não tinha
// rodada nenhuma e a home ficava com a abertura do pregão seguinte, escrita na véspera.
//
// Quando sai (scripts/site-agendado.sh pergunta com `node scripts/site-panorama.mjs --turno`):
//   feriado em dia útil   três versões, cada uma com o exterior na hora e as manchetes até ali: a da manhã
//                         (a partir das 8h30: Ásia, Europa e o futuro de Nova York), a da tarde (13h: Nova York
//                         aberta) e a da noite (18h20: Nova York fechada, o pregão termina às 18h de Brasília
//                         no horário de inverno americano e às 17h no de verão)
//   sábado                uma, a partir das 10h: a semana que passou
//   domingo               uma, a partir das 17h: a semana que vem e o que saiu no fim de semana
// A rodada refaz o texto só uma vez por turno (`turno` no cache/site-textos.json, id panorama-AAAA-MM-DD):
// as rodadas de 30 em 30 minutos do launchd que caem no mesmo turno saem sem fazer nada.
//
// Como a abertura e o fechamento (scripts/site-textos.mjs): PACOTE FECHADO de fatos, o Claude escreve, a
// conferência recusa número, ticker e nome que não estejam no pacote. Falhou duas vezes: fica a versão
// anterior do dia ou, sem nenhuma, um texto automático feito só com os números.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chamarClaude, MODELO_REDACAO, temChave } from '../api/_claude.js';
import { conferir, cotarYahoo, manchetesGerais, lerCache, gravarCache, num, pct, brl, pb, horaSp, FOTOS, escolherFotos } from './site-textos.mjs';
import { temPregao, feriadosB3, proximoPregao } from './_feriados-b3.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.PRISMA_CLAUDE_TEMPO_MS ||= '420000';
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const diaSem = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const dataBr = (iso) => iso.split('-').reverse().join('/');
const extenso = (iso) => `${SEMANA[diaSem(iso)]}, ${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
// "nesta sexta", "neste sábado"
const nesta = (iso) => { const n = SEMANA[diaSem(iso)].replace('-feira', ''); return `${/^(sábado|domingo)$/.test(n) ? 'neste' : 'nesta'} ${n}`; };
const naSemana = (iso) => { const n = SEMANA[diaSem(iso)].replace('-feira', ''); return `${/^(sábado|domingo)$/.test(n) ? 'no' : 'na'} ${n}`; };

/** Dia e minuto do dia em Brasília. */
export function agoraSp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, minutos: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

/** O turno do panorama agora: null em dia com pregão ou antes do primeiro horário do dia. */
export function turnoDoPanorama(dia, minutos) {
  if (temPregao(dia)) return null;
  const s = diaSem(dia);
  if (s === 6) return minutos >= 10 * 60 ? 'sabado' : null;
  if (s === 0) return minutos >= 17 * 60 ? 'domingo' : null;
  if (minutos >= 18 * 60 + 20) return 'noite';
  if (minutos >= 13 * 60) return 'tarde';
  if (minutos >= 8 * 60 + 30) return 'manha';
  return null;
}

/** Por que não há pregão: o nome do feriado, ou "fim de semana". */
export function motivoSemPregao(dia) {
  const s = diaSem(dia);
  if (s === 0 || s === 6) return 'fim de semana';
  return (feriadosB3(Number(dia.slice(0, 4))).get(dia) || 'sem pregão').replace(/ \(sem pregão\)$/, '');
}

// ------------------------------------------------------------------ exterior (Yahoo, do Mac)
// [símbolo, nome, casas, grupo]. Os ADRs foram conferidos no Yahoo em 20/11/2026 pelo nome da companhia (o da
// Embraer é EMBJ desde a troca de ticker; ERJ não responde mais).
export const EXTERIOR_PANORAMA = [
  ['^GSPC', 'S&P 500', 0, 'Nova York'], ['^IXIC', 'Nasdaq', 0, 'Nova York'], ['^DJI', 'Dow Jones', 0, 'Nova York'],
  ['ES=F', 'S&P 500 futuro', 0, 'Nova York'], ['NQ=F', 'Nasdaq 100 futuro', 0, 'Nova York'], ['^VIX', 'VIX, a volatilidade do S&P 500', 2, 'Nova York'],
  ['^TNX', 'Treasury de 10 anos (taxa, %)', 3, 'Juros e dólar lá fora'], ['DX-Y.NYB', 'Índice do dólar contra moedas fortes (DXY)', 2, 'Juros e dólar lá fora'],
  ['^STOXX50E', 'Euro Stoxx 50', 0, 'Europa'], ['^GDAXI', 'DAX (Alemanha)', 0, 'Europa'], ['^FTSE', 'FTSE 100 (Londres)', 0, 'Europa'],
  ['^N225', 'Nikkei (Japão)', 0, 'Ásia'], ['^HSI', 'Hang Seng (Hong Kong)', 0, 'Ásia'], ['000001.SS', 'Xangai (China)', 0, 'Ásia'],
  ['BZ=F', 'Petróleo Brent (US$ por barril)', 2, 'Commodities'], ['CL=F', 'Petróleo WTI (US$ por barril)', 2, 'Commodities'],
  ['GC=F', 'Ouro (US$ por onça)', 0, 'Commodities'], ['HG=F', 'Cobre (US$ por libra)', 3, 'Commodities'], ['BTC-USD', 'Bitcoin (US$)', 0, 'Cripto'],
  ['BRL=X', 'Dólar negociado no exterior (R$)', 4, 'Brasil lá fora'], ['EWZ', 'EWZ, ETF de ações brasileiras em Nova York (US$)', 2, 'Brasil lá fora'],
  ['PBR', 'Petrobras, ADR em Nova York (US$)', 2, 'Brasil lá fora'], ['VALE', 'Vale, ADR em Nova York (US$)', 2, 'Brasil lá fora'],
  ['ITUB', 'Itaú Unibanco, ADR em Nova York (US$)', 2, 'Brasil lá fora'], ['BBD', 'Bradesco, ADR em Nova York (US$)', 2, 'Brasil lá fora'],
  ['NU', 'Nu Holdings (Nubank), em Nova York (US$)', 2, 'Brasil lá fora'], ['EMBJ', 'Embraer, ADR em Nova York (US$)', 2, 'Brasil lá fora'],
  ['ABEV', 'Ambev, ADR em Nova York (US$)', 2, 'Brasil lá fora'], ['SBS', 'Sabesp, ADR em Nova York (US$)', 2, 'Brasil lá fora'],
];
// Taxas: variação em pontos-base. `variacaoEmPontos` em pontos percentuais (o `pb` multiplica por 100).
const TAXAS = new Set(['^TNX']);
const variacaoEmPontos = (e) => e.preco - e.preco / (1 + e.d1);
const GRUPOS = ['Nova York', 'Europa', 'Ásia', 'Juros e dólar lá fora', 'Commodities', 'Cripto', 'Brasil lá fora'];

export async function exteriorPanorama(lista = EXTERIOR_PANORAMA) {
  const out = [];
  for (const [s, nome, casas, g] of lista) {
    const q = await cotarYahoo(s);
    if (q) out.push({ s, nome, casas, g, preco: q.preco, d1: q.d1, d5: q.d5, em: q.em, dia: q.dia });
    await new Promise((ok) => setTimeout(ok, 120));
  }
  return out;
}

// Nova York aberta agora? O último negócio do S&P 500 é de hoje e de menos de 20 minutos atrás.
const nyAberta = (ext, dia) => { const x = ext.find((e) => e.s === '^GSPC'); return !!x && x.dia === dia && Date.now() - Date.parse(x.em) < 20 * 60e3; };

// ------------------------------------------------------------------ o pacote
export function pacotePanorama({ ctx, ext, gerais, turno, dia, agoraIso = new Date().toISOString() }) {
  const M = ctx.mercado || {};
  const fimDeSemana = turno === 'sabado' || turno === 'domingo';
  const motivo = motivoSemPregao(dia);
  const prox = proximoPregao(dia);
  const fontes = [];
  const fonte = (x, prefixo) => { const id = `${prefixo}${fontes.length + 1}`; fontes.push([id, { titulo: x.titulo || x.assunto, url: x.url || x.link, fonte: x.fonte || 'CVM', em: x.em || null }]); return id; };
  const bloco = (titulo, linhas) => (linhas.filter(Boolean).length ? [`## ${titulo}`, ...linhas.filter(Boolean), ''] : []);
  const aberta = nyAberta(ext, dia);
  const linhaExt = (e) => {
    const deHoje = e.dia === dia;
    const quando = deHoje ? `último negócio ${horaSp(e.em)}` : `fechamento de ${dataBr(e.dia)}`;
    // Taxa (Treasury): a variação em pontos-base, não em % da taxa (−2,14% de 4,944% são −10,8 pontos-base).
    const mudou = TAXAS.has(e.s) ? (fin(e.d1) ? pb(variacaoEmPontos(e)) : null) : fin(e.d1) ? pct(e.d1, 2) : null;
    const variacao = mudou ? ` (${mudou} ${deHoje ? 'no dia' : `em ${dataBr(e.dia)}`}` : '';
    const semana = fimDeSemana && fin(e.d5) && !TAXAS.has(e.s) ? `${variacao ? ', ' : ' ('}${pct(e.d5, 2)} em cinco sessões` : '';
    return `- ${e.nome}: ${num(e.preco, e.casas)}${variacao}${semana}${variacao || semana ? ')' : ''}, ${quando}`;
  };
  // A semana na B3, do fechamento de cinco pregões antes ao último (fim de semana).
  const serie = M.ibovSerie || [];
  const ult = serie[serie.length - 1]; const ant5 = serie[serie.length - 6];
  const ibovSemana = ult && ant5 ? ult[1] / ant5[1] - 1 : null;
  const semanaB3 = [];
  if (fimDeSemana && ult && ant5) {
    semanaB3.push(`- Ibovespa de ${dataBr(ant5[0])} a ${dataBr(ult[0])}: ${num(ant5[1], 0)} para ${num(ult[1], 0)} pontos, ${pct(ibovSemana, 2)} em cinco pregões`);
    const iA = (ctx.datas || []).indexOf(ant5[0]); const iU = (ctx.datas || []).indexOf(ult[0]);
    if (iA >= 0 && iU > iA) {
      const mov = Object.values(ctx.empresas || {}).filter((e) => e.tipo !== 'bdr' && (e.liq || 0) >= 5e6)
        .map((e) => { const s = ctx.series?.[e.t]; const a = s?.[iA]; const b = s?.[iU]; return fin(a) && fin(b) && a > 0 ? { e, r: b / a - 1 } : null; })
        .filter(Boolean).sort((a, b) => b.r - a.r);
      const linhaMov = ({ e, r }) => `- ${e.n} (${e.t}): ${pct(r, 2)} em cinco pregões, a ${brl(e.preco)}`;
      if (mov.length >= 10) {
        semanaB3.push('- Maiores altas da semana (liquidez acima de R$ 5 milhões por dia):', ...mov.slice(0, 5).map(linhaMov).map((l) => `  ${l}`));
        semanaB3.push('- Maiores baixas da semana:', ...mov.slice(-5).reverse().map(linhaMov).map((l) => `  ${l}`));
      }
    }
  }
  const desdeNoticias = new Date(Date.parse(agoraIso) - 30 * 3600e3).toISOString();
  const grandes = Object.values(ctx.empresas || {}).filter((e) => e.tipo !== 'bdr' && fin(e.vm)).sort((a, b) => b.vm - a.vm).slice(0, 40);
  const comNoticia = grandes.map((e) => ({ e, n: (e.imprensa || []).filter((x) => x.em >= desdeNoticias).slice(0, 2) })).filter((x) => x.n.length).slice(0, 12);
  const agendaLinha = (e) => `- ${dataBr(e.data)} ${e.hora || 'sem hora'} · ${e.pais === 'US' ? 'EUA' : e.pais === 'BR' ? 'Brasil' : e.pais || ''} · ${e.titulo}${e.ticker ? ` (${e.ticker}${e.periodo ? `, ${e.periodo}` : ''})` : ''}${e.fonte ? ` · ${e.fonte}` : ''}`;
  const agendaHoje = (ctx.agenda || []).filter((e) => e.data === dia);
  const agendaFrente = (ctx.agenda || []).filter((e) => e.data >= prox && e.data <= ctx.somaDias(prox, 6)).slice(0, 14);
  const situacao = fimDeSemana
    ? `Hoje é ${SEMANA[diaSem(dia)]}: a B3 e as bolsas de Nova York, da Europa e da Ásia não abrem (o bitcoin negocia o tempo todo). As cotações das bolsas abaixo são do último fechamento. O próximo pregão da B3 é ${naSemana(prox)}, ${dataBr(prox)}.`
    : `Hoje não há pregão na B3: feriado nacional (${motivo}). Lá fora os mercados funcionam${aberta ? ' e as bolsas de Nova York (Wall Street) estão abertas agora (fecham às 18h de Brasília)' : ext.some((e) => e.s === '^GSPC' && e.dia === dia) ? '; as bolsas de Nova York (Wall Street) já fecharam o pregão de hoje' : '; as bolsas de Nova York (Wall Street) ainda não abriram (abrem às 11h30 de Brasília)'}. O próximo pregão da B3 é ${naSemana(prox)}, ${dataBr(prox)}.`;

  const linhas = [
    `# Pacote de fatos · panorama de ${extenso(dia)}`,
    `Gerado em ${horaSp(agoraIso)} (horário de Brasília). Tudo o que pode ir para o texto está aqui; o que não está, não existe.`,
    situacao,
    '',
    // As notícias vêm primeiro (20/11/2026, o dono leu a primeira versão: "tem que ter as notícias e acontecimentos.
    // Não só tacação de número"). Os ids [G] valem em toda a lista; as cotações vêm depois, como apoio.
    ...bloco('Manchetes gerais da imprensa (mais novas primeiro)', gerais.map((x) => `- [${fonte(x, 'G')}] ${x.titulo} (${x.fonte}, ${horaSp(x.em)})${x.resumo ? ` · ${x.resumo}` : ''}`)),
    ...bloco('Notícias das empresas da bolsa', comNoticia.flatMap(({ e, n }) => [`- ${e.n} (${e.t})`, ...n.map((x) => `    [${fonte(x, 'N')}] ${x.titulo} (${x.fonte}, ${horaSp(x.em)})`)])),
    ...bloco(`Último pregão da B3 (${naSemana(ctx.DIA)}, ${dataBr(ctx.DIA)})`, [
      fin(M.ibovNivel) ? `- Ibovespa: ${num(M.ibovNivel, 0)} pontos, ${pct(M.ibovD1, 2)} no dia` : null,
      fin(M.usd) ? `- Dólar (PTAX do Banco Central): ${brl(M.usd, 4)}, ${pct(M.usdD1, 2)} no dia` : null,
      fin(M.di31) ? `- DI de janeiro de 2031: ${num(M.di31, 2)}%, ${pb(M.di31D)} no dia` : null,
      fin(M.selic) ? `- Selic: ${num(M.selic, 2)}% ao ano` : null,
    ]),
    ...bloco('A semana na B3', semanaB3),
    ...GRUPOS.flatMap((g) => bloco(g === 'Brasil lá fora' ? 'Brasil lá fora: o dólar e as ações brasileiras negociadas no exterior (sem a B3)' : g === 'Nova York' ? 'Bolsas de Nova York (Wall Street)' : g, ext.filter((e) => e.g === g).map(linhaExt))),
    ...bloco(`Agenda de hoje (${dataBr(dia)})`, agendaHoje.map(agendaLinha)),
    ...bloco(`Agenda do próximo pregão e dos dias seguintes (a partir de ${dataBr(prox)})`, agendaFrente.map(agendaLinha)),
  ];
  return { texto: linhas.join('\n'), fontes: new Map(fontes), ibovSemana };
}

// ------------------------------------------------------------------ redação
// Fotos da capa: as do catálogo do site (research/fotos-capa.js), escolhidas numa chamada à parte depois de o texto
// passar na conferência (`escolherFotos`, em site-textos.mjs). Até 20/11/2026 era `tema`, uma de 13 fotos, pedida na
// própria redação.
const SISTEMA = `Você é editor de mercado da The Link Research e escreve, em português do Brasil, o PANORAMA do site Prisma: a NOTÍCIA dos dias em que a B3 não abre (feriado em dia útil ou fim de semana). O texto conta os acontecimentos que importam para quem investe: o que aconteceu, onde, quem disse o quê e por que importa. Os mercados entram como consequência e apoio, nunca como lista de cotações. No sábado, os acontecimentos da semana e o balanço dela; no domingo, o que saiu no fim de semana e a semana que vem.

Leitor: investidor pessoa física qualificado, que quer entender o dia em dois minutos. Texto de jornal de economia: direto, concreto, frases curtas, sem jargão gratuito.

Regras que não podem ser quebradas:
1. Use SÓ os fatos do pacote. Não traga nada da sua memória: nem número, nem evento, nem declaração, nem contexto histórico, nem nome completo ou cargo de pessoa que a manchete não traz. Se o pacote não diz, o texto não diz.
2. É notícia, não boletim: cada parágrafo começa por um acontecimento (uma decisão, uma declaração, uma operação, uma estreia, um dado). Use só os números que contam a história: o movimento principal e um ou dois de apoio por parágrafo. Nunca encadeie cotações ("o Nasdaq caiu X%, o S&P Y% e o Dow Z%"): escolha a que importa.
3. Números: escreva exatamente como estão no pacote (pode arredondar porcentagem para uma casa). Não faça contas próprias. Não escreva número por extenso.
4. Causa: só ligue um movimento a um fato quando uma manchete do pacote sustentar a ligação. "Em meio a" e "após" também são atribuição de causa.
5. A B3 não abre hoje: diga isso uma vez, com o motivo, sem drama. Não preveja a abertura do próximo pregão: o dólar no exterior, o EWZ e os ADRs são a cotação de hoje lá fora, e entram em uma ou duas frases.
6. Cotação "na hora" ainda muda: com a bolsa aberta, "cai", "sobe"; "fechou" só quando o pacote diz que o pregão de lá terminou. No fim de semana, as cotações são do último fechamento: diga de quando.
7. Hierarquia: comece pelo acontecimento mais importante para o investidor brasileiro, não pela ordem do pacote. Notícia do Brasil (economia, política com efeito em mercado, empresas) tem lugar próprio no texto.
8. Sem recomendação de compra ou venda, sem previsão de preço, sem "pode ser uma oportunidade". Nada de notícia sem relação com economia, mercado ou empresas (crime comum, celebridade, esporte).
9. O leitor não sabe que existe um pacote: nunca escreva "pacote" ou "segundo os dados". Sem primeira pessoa, sem clichê ("investidores de olho", "dia agitado", "no radar dos investidores"), sem pergunta retórica, sem exclamação.
10. Ticker da B3 entre parênteses na primeira menção de cada empresa, com o ticker exato do pacote; ADR é "o ADR da Petrobras em Nova York", sem inventar código. Horários e datas como no pacote ("às 10h30", "nesta sexta").

Formato:
- titulo: manchete de até 100 caracteres com o acontecimento principal, em palavras (pode ter um número, não uma lista).
- linhaFina: duas ou três frases, de 220 a 340 caracteres, com os dois ou três acontecimentos do dia; no máximo dois números.
- corpo: de 4 a 6 parágrafos, cada um com um acontecimento ou tema (de 2 a 4 frases): o principal e o efeito nos mercados; os outros acontecimentos lá fora; o Brasil (economia, política com efeito em mercado, empresas); o Brasil negociado lá fora em poucas frases; e o que vem no próximo pregão (agenda com datas e horários).
- destaques: de 3 a 5 acontecimentos do dia, os mais importantes, cada um com titulo (até 70 caracteres, em palavras suas), texto (uma ou duas frases, até 240 caracteres, com o fato e o efeito que a própria manchete aponta; sem leitura sua, como "serve de alerta" ou "mostra que") e fontes (os ids das manchetes que o sustentam).
- capaKicker: até 26 caracteres em caixa alta, onde e o quê (ex.: "NOVA YORK · TECNOLOGIA", "BRASÍLIA · FISCAL").
- capaTitulo: até 34 caracteres, o acontecimento principal para a foto da capa.
- fontes: os ids ([G3], [N1]...) de todas as manchetes que você usou, em ordem de importância.`;
const ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['titulo', 'linhaFina', 'corpo', 'destaques', 'capaKicker', 'capaTitulo', 'fontes'],
  properties: {
    titulo: { type: 'string' }, linhaFina: { type: 'string' }, corpo: { type: 'array', items: { type: 'string' } },
    destaques: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titulo', 'texto', 'fontes'], properties: { titulo: { type: 'string' }, texto: { type: 'string' }, fontes: { type: 'array', items: { type: 'string' } } } } },
    capaKicker: { type: 'string' }, capaTitulo: { type: 'string' },
    fontes: { type: 'array', items: { type: 'string' } },
  },
};
/** Conferência dos campos novos (fatos do dia e capa) com as mesmas regras do texto, sem as de tamanho do corpo. */
function conferirExtras(t, pac) {
  const extras = [t.capaKicker, t.capaTitulo, ...(t.destaques || []).flatMap((d) => [d.titulo, d.texto])].filter(Boolean);
  const erros = conferir({ titulo: '-', linhaFina: '-', corpo: ['-', '-', '-', ...extras], fontes: (t.destaques || []).flatMap((d) => d.fontes || []) }, pac.texto, pac.fontes)
    .filter((e) => !/^(o corpo precisa|título vazio|linha fina vazia)/.test(e));
  if (!Array.isArray(t.destaques) || t.destaques.length < 3 || t.destaques.length > 5) erros.push('destaques: de 3 a 5 acontecimentos');
  for (const d of t.destaques || []) {
    if (!d.titulo || d.titulo.length > 90) erros.push(`destaque com título vazio ou longo demais: "${String(d.titulo).slice(0, 60)}"`);
    if (!d.texto || d.texto.length > 320) erros.push(`destaque com texto vazio ou longo demais: "${String(d.titulo).slice(0, 60)}"`);
    if (!(d.fontes || []).length) erros.push(`destaque sem fonte: "${String(d.titulo).slice(0, 60)}"`);
  }
  if (!t.capaTitulo || t.capaTitulo.length > 40) erros.push('capaTitulo vazio ou com mais de 40 caracteres');
  if (!t.capaKicker || t.capaKicker.length > 32) erros.push('capaKicker vazio ou com mais de 32 caracteres');
  return erros;
}
const FOCO = {
  manha: 'Versão da MANHÃ do feriado: Ásia e Europa já negociaram, Nova York ainda não abriu (o futuro do S&P 500 e do Nasdaq diz como vem).',
  tarde: 'Versão da TARDE do feriado: Nova York aberta; o texto substitui o da manhã, então conte o dia até agora.',
  noite: 'Versão da NOITE do feriado: Nova York já fechou; conte o dia inteiro lá fora e o que vem no próximo pregão da B3.',
  sabado: 'SÁBADO: o balanço da semana que terminou (B3 e exterior) e o que saiu desde o último fechamento.',
  domingo: 'DOMINGO: o que saiu no fim de semana e a agenda da semana que começa, com o fechamento da semana passada como ponto de partida.',
};

async function redigir(pac, turno, avisar) {
  const tarefa = `Escreva o PANORAMA a partir do pacote acima. ${FOCO[turno] || ''} Responda no formato pedido.`;
  let custo = 0; let erros = [];
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const extra = erros.length ? `\n\nA versão anterior foi recusada pela conferência automática. Corrija exatamente isto, sem mudar o resto do que estava certo:\n${erros.map((e) => `- ${e}`).join('\n')}` : '';
    let r;
    try {
      r = await chamarClaude({ rotulo: { origem: 'site-textos' }, sistema: SISTEMA, insumos: pac.texto, tarefa: tarefa + extra, esquema: ESQUEMA, esforco: 'medium', maxTokens: 24000, modelo: MODELO_REDACAO });
    } catch (e) {
      if (tentativa === 2) throw e;
      avisar(`panorama: tentativa ${tentativa} falhou (${String(e.message).split('\n')[0]}); tentando de novo`);
      await new Promise((ok) => setTimeout(ok, 10000));
      continue;
    }
    custo += r.custo || 0;
    const t = r.json;
    t.corpo = (t.corpo || []).map((p) => String(p).trim()).filter(Boolean);
    erros = [...conferir(t, pac.texto, pac.fontes), ...conferirExtras(t, pac)];
    if (!erros.length) {
      const fonteDe = (f) => pac.fontes.get(String(f).replace(/[[\]]/g, ''));
      const usadas = [...new Set((t.fontes || []).map((f) => f.replace(/[[\]]/g, '')))].map(fonteDe).filter((x) => x?.url).slice(0, 10);
      const destaques = t.destaques.map((d) => ({ titulo: d.titulo.trim(), texto: d.texto.trim(), fontes: (d.fontes || []).map(fonteDe).filter((x) => x?.url).slice(0, 2) }));
      const capaKicker = t.capaKicker.trim().toUpperCase(); const capaTitulo = t.capaTitulo.trim();
      const f = await escolherFotos({ tipo: 'panorama', titulo: t.titulo, linhaFina: t.linhaFina, legenda: `${capaKicker} · ${capaTitulo}`, corpo: t.corpo, avisar });
      custo += f.custo;
      return { ok: true, titulo: t.titulo.trim(), linhaFina: t.linhaFina.trim(), corpo: t.corpo, fontes: usadas, destaques, capaKicker, capaTitulo, fotos: f.fotos, custo, tentativas: tentativa };
    }
    avisar(`panorama: tentativa ${tentativa} recusada (${erros.slice(0, 4).join('; ')})`);
  }
  return { ok: false, erros, custo };
}

// ------------------------------------------------------------------ texto automático (reserva)
const verbo = (v, passado = false) => (v > 0 ? (passado ? 'subiu' : 'sobe') : v < 0 ? (passado ? 'caiu' : 'cai') : (passado ? 'ficou estável' : 'fica estável'));
const pct1 = (v) => pct(Math.abs(v), 1).replace(/^[+−]/, '');
const maiuscula = (x) => x.charAt(0).toUpperCase() + x.slice(1);
/** Texto feito só com os números, para quando a redação falha e não há versão anterior do dia. */
export function automatico({ ext, dia, turno, ibovSemana, ctx, gerais = [] }) {
  const de = (s) => ext.find((e) => e.s === s);
  const fimDeSemana = turno === 'sabado' || turno === 'domingo';
  const prox = proximoPregao(dia);
  const sp = de('^GSPC')?.dia === dia ? de('^GSPC') : de('ES=F');
  const nomeSp = sp?.s === 'ES=F' ? 'o futuro do S&P 500' : 'o S&P 500';
  const dolar = de('BRL=X'); const ewz = de('EWZ'); const ndq = de('^IXIC');
  const mov = (e, nome) => (e && fin(e.d1) ? `${nome} ${verbo(e.d1)} ${pct1(e.d1)}` : null);
  let titulo; let linhaFina;
  if (!fimDeSemana) {
    const partes = [mov(sp, nomeSp), dolar && fin(dolar.preco) ? `o dólar vai a R$ ${num(dolar.preco, 2)} no exterior` : null].filter(Boolean);
    titulo = maiuscula(`${partes.length ? partes.join(' e ') : 'as bolsas lá fora seguem abertas'} com a B3 fechada no feriado`.replace(/^o /, ''));
    const ny = [mov(sp, nomeSp), mov(ndq, 'o Nasdaq')].filter(Boolean);
    linhaFina = `A B3 não abre ${nesta(dia)}, feriado de ${motivoSemPregao(dia)}.${ny.length ? ` Em Nova York, ${ny.join(' e ')}.` : ''}`
      + `${dolar && fin(dolar.preco) ? ` O dólar é negociado a R$ ${num(dolar.preco, 4)} no exterior${fin(dolar.d1) ? ` (${pct(dolar.d1, 2)})` : ''}` : ''}`
      + `${ewz && fin(ewz.d1) ? `${dolar ? ', e' : ' O'} o EWZ, ETF de ações brasileiras em Nova York, ${verbo(ewz.d1)} ${pct1(ewz.d1)}` : ''}.`;
  } else {
    const sp5 = de('^GSPC');
    titulo = `Ibovespa ${fin(ibovSemana) ? `${ibovSemana >= 0 ? 'sobe' : 'cai'} ${pct1(ibovSemana)} na semana` : 'fecha a semana'}${sp5 && fin(sp5.d5) ? `; S&P 500 ${verbo(sp5.d5, true)} ${pct1(sp5.d5)} em cinco sessões` : ''}`;
    linhaFina = `Sem pregão ${nesta(dia)}.${fin(ibovSemana) ? ` O Ibovespa terminou a semana com ${ibovSemana >= 0 ? 'alta' : 'queda'} de ${pct1(ibovSemana)} em cinco pregões.` : ''} O próximo pregão da B3 é ${naSemana(prox)}, ${dataBr(prox)}.`;
  }
  const corpo = [];
  const grupo = (g) => ext.filter((e) => e.g === g && fin(e.d1) && !TAXAS.has(e.s)).map((e) => `${e.nome.split(',')[0].replace(/ \(.*\)$/, '')} ${pct(e.d1, 2)}`);
  for (const [g, rot] of [['Nova York', 'Em Nova York'], ['Europa', 'Na Europa'], ['Ásia', 'Na Ásia'], ['Commodities', 'Nas commodities'], ['Brasil lá fora', 'O Brasil lá fora']]) {
    const xs = grupo(g);
    if (xs.length) corpo.push(`${rot}${fimDeSemana ? ', no último fechamento' : ''}: ${xs.join('; ')}.`);
  }
  const ag = (ctx.agenda || []).filter((e) => e.data >= prox && e.data <= ctx.somaDias(prox, 2)).slice(0, 4);
  if (ag.length) corpo.push(`No próximo pregão da B3, ${naSemana(prox)}: ${ag.map((e) => `${e.titulo}${/^\d{2}:\d{2}$/.test(e.hora || '') ? ` às ${e.hora.replace(':', 'h').replace('h00', 'h')}` : ''}`).join('; ')}.`);
  while (corpo.length < 3) corpo.push('As cotações são do exterior, na hora ou do último fechamento de cada bolsa, e mudam até o fim do dia.');
  // Os fatos do dia, sem redação: as três manchetes gerais mais novas, como o veículo escreveu.
  const destaques = gerais.slice(0, 3).map((x) => ({ titulo: x.titulo, texto: x.resumo ? `${x.resumo.slice(0, 200)}${x.resumo.length > 200 ? '…' : ''}` : '', fontes: [{ titulo: x.titulo, url: x.url, fonte: x.fonte, em: x.em }] }));
  return {
    ok: true, titulo: titulo.slice(0, 140), linhaFina: linhaFina.slice(0, 440), corpo, fontes: destaques.flatMap((d) => d.fontes), destaques,
    capaKicker: fimDeSemana ? 'FIM DE SEMANA' : 'LÁ FORA', capaTitulo: fimDeSemana ? 'A semana nos mercados' : 'Bolsas lá fora com a B3 fechada',
    // A foto pelo assunto das manchetes do dia; sem nenhum, Wall Street no feriado e a bolsa no fim de semana.
    fotos: FOTOS.opcoes({ textos: gerais.slice(0, 3).map((x) => x.titulo), legado: fimDeSemana ? 'bolsa' : 'wall-street' }).slice(0, 3),
  };
}

// ------------------------------------------------------------------ o post
/** O número da capa: o S&P 500 (ou o futuro, antes de Nova York abrir) no feriado, o Ibovespa da semana no fim de semana. */
function capaDo(ext, dia, turno, ibovSemana) {
  const de = (s) => ext.find((e) => e.s === s);
  const dolar = de('BRL=X');
  const subDolar = dolar && fin(dolar.preco) ? `Dólar lá fora R$ ${num(dolar.preco, 2)}${fin(dolar.d1) ? ` · ${pct(dolar.d1, 2)}` : ''}` : '';
  if (turno === 'sabado' || turno === 'domingo') {
    const sp = de('^GSPC');
    return fin(ibovSemana) ? { rotulo: 'IBOVESPA NA SEMANA', d1: ibovSemana, sub: sp && fin(sp.d5) ? `S&P 500 ${pct(sp.d5, 2)} na semana` : subDolar } : null;
  }
  const sp = de('^GSPC')?.dia === dia ? de('^GSPC') : de('ES=F');
  if (!sp || !fin(sp.d1)) return null;
  return { rotulo: sp.s === 'ES=F' ? 'S&P 500 FUTURO' : 'S&P 500', d1: sp.d1, sub: subDolar };
}

/**
 * Faz (ou refaz, uma vez por turno) o panorama de hoje e devolve o post, ou null fora de dia sem pregão.
 * `forcar`: refaz mesmo com o turno já feito (à mão). Nunca lança: erro de rede ou de API vira aviso.
 */
export async function panoramaDoDia({ ctx, avisar = console.log, forcar = false, agora = new Date() }) {
  const { dia, minutos } = agoraSp(agora);
  const turno = turnoDoPanorama(dia, minutos) || (forcar && !temPregao(dia) ? (diaSem(dia) === 6 ? 'sabado' : diaSem(dia) === 0 ? 'domingo' : 'manha') : null);
  if (!turno) return null;
  const id = `panorama-${dia}`;
  const cache = lerCache();
  const atual = cache[id];
  if (atual?.post && atual.turno === turno && !forcar) return atual.post;
  const tentativas = { ...(atual?.tentativasTurno || {}) };
  if ((tentativas[turno] || 0) >= 3 && !forcar) return atual?.post || null;
  try {
    const desde = new Date(agora.getTime() - 30 * 3600e3);
    const [ext, gerais] = await Promise.all([exteriorPanorama(), manchetesGerais(desde)]);
    if (ext.length < 8) { avisar(`panorama: só ${ext.length} cotações do exterior (Yahoo fora?); fica a versão anterior`); return atual?.post || null; }
    const pac = pacotePanorama({ ctx, ext, gerais, turno, dia, agoraIso: agora.toISOString() });
    fs.writeFileSync(path.join(RAIZ, 'cache', 'site-textos-pacote-panorama.txt'), pac.texto);
    if (process.env.SITE_TEXTOS_PREVIA === '1') { console.log(`panorama: prévia, pacote com ${pac.texto.length} caracteres em cache/site-textos-pacote-panorama.txt`); return atual?.post || null; }
    let texto = null; let custo = 0;
    if (temChave()) {
      tentativas[turno] = (tentativas[turno] || 0) + 1;
      try { const r = await redigir(pac, turno, avisar); custo = r.custo || 0; if (r.ok) texto = { ...r, redacao: 'claude' }; } catch (e) { avisar(`panorama: redação falhou (${String(e.message).split('\n')[0]})`); }
    } else avisar('panorama: sem ANTHROPIC_API_KEY');
    if (process.env.SITE_TEXTOS_TESTE === '1') { console.log(JSON.stringify(texto, null, 1)); return atual?.post || null; }
    if (!texto && atual?.post) {
      // Recusado ou falhou: fica a versão anterior do dia, e o turno pode ser tentado de novo na rodada seguinte.
      cache[id] = { ...atual, tentativasTurno: tentativas, custo: (atual.custo || 0) + custo };
      gravarCache(cache);
      avisar(`panorama ${id}: turno ${turno} sem texto novo, fica a versão das ${atual.post.hora}`);
      return atual.post;
    }
    if (!texto) texto = { ...automatico({ ext, dia, turno, ibovSemana: pac.ibovSemana, ctx, gerais }), redacao: 'auto' };
    const post = {
      id, tipo: 'Panorama', data: dia, hora: horaSp(agora.toISOString()).slice(-5), turno, motivo: motivoSemPregao(dia),
      titulo: texto.titulo, linhaFina: texto.linhaFina, corpo: texto.corpo, fontes: texto.fontes || [], redacao: texto.redacao,
      // Os fatos do dia (cartões com o link da reportagem) e a foto da capa com o acontecimento principal.
      destaques: texto.destaques || [], capaKicker: texto.capaKicker || 'LÁ FORA', capaTitulo: texto.capaTitulo || '',
      // As fotos (o site usa a primeira que outra matéria da home não usou) e, para a versão do site anterior a
      // 20/11/2026, `tema` com a primeira.
      fotos: texto.fotos || [], tema: (texto.fotos || [])[0] || 'bolsa',
      capa: capaDo(ext, dia, turno, pac.ibovSemana),
      exterior: ext.map((e) => ({ g: e.g, nome: e.nome, s: e.s, v: e.preco, c: e.casas, d1: fin(e.d1) ? Math.round(e.d1 * 1e5) / 1e5 : null, d5: fin(e.d5) ? Math.round(e.d5 * 1e5) / 1e5 : null, dia: e.dia,
        ...(TAXAS.has(e.s) && fin(e.d1) ? { bp: Math.round(variacaoEmPontos(e) * 1000) / 10 } : {}) })),
    };
    cache[id] = { ok: texto.redacao === 'claude', post, turno, em: agora.toISOString(), custo: (atual?.custo || 0) + custo, versoes: (atual?.versoes || 0) + 1, tentativasTurno: tentativas };
    gravarCache(cache);
    console.log(`panorama ${id} (${turno}): ${texto.redacao === 'claude' ? 'redigido' : 'automático'} · US$ ${custo.toFixed(3)}`);
    return post;
  } catch (e) {
    avisar(`panorama: ${String(e.message).split('\n')[0]}; fica a versão anterior`);
    return atual?.post || null;
  }
}

/** O panorama mais novo do cache, de um dia depois de `depoisDe` (o último pregão) até `ate` (hoje). */
export function panoramaGuardado({ depoisDe, ate }) {
  const c = lerCache();
  return Object.entries(c).filter(([k, v]) => k.startsWith('panorama-') && v?.post && v.post.data > depoisDe && v.post.data <= ate)
    .map(([, v]) => v.post).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`))[0] || null;
}

// `node scripts/site-panorama.mjs --turno`: sai com 0 e escreve o turno se há panorama a fazer agora (dia sem pregão,
// depois do primeiro horário, turno ainda não feito); com 1, e o motivo, se não há. É o que o site-agendado.sh pergunta.
if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes('--turno')) {
  const { dia, minutos } = agoraSp();
  const turno = turnoDoPanorama(dia, minutos);
  if (!turno) { console.log(temPregao(dia) ? `${dia}: tem pregão` : `${dia}: sem pregão, antes do primeiro panorama do dia`); process.exit(1); }
  const v = lerCache()[`panorama-${dia}`];
  if (v?.post && v.turno === turno) { console.log(`${dia}: panorama ${turno} já feito (${v.post.hora})`); process.exit(1); }
  if ((v?.tentativasTurno?.[turno] || 0) >= 3) { console.log(`${dia}: panorama ${turno} já tentado 3 vezes`); process.exit(1); }
  console.log(turno);
  process.exit(0);
}
