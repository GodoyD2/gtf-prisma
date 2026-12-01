// Carta Macro em PDF no padrão gráfico das cartas da Brazil Wealth (ago a nov/2026).
//
// O padrão foi tirado das próprias cartas: Archivo no texto (a fonte embutida nos PDFs), serifa
// itálica pesada nos títulos e números (as cartas usam Larken, comercial; aqui Fraunces itálica, a
// gratuita mais próxima), capa e fechamento escuros com pontilhado e filete dourado, páginas
// claras com cabeçalho de logo e sobretítulo, azul-marinho nos destaques, tabelas de cabeçalho
// preto com letra dourada, gráficos numerados no traço da carta. Tabelas e gráficos saem do dado
// (decisões, motor, painel); só o texto vem do modelo. O Focus não entra (dono, 04/11/2026).
//
// A4 em pé: é o papel padrão do Safari, então o PDF sai igual no Chrome e no Safari.

import * as fmt from './fmt.js';
import { esc } from './ui.js';
import { serieDoPainel, recortar, emBase100 } from './bw-series.js';
import { CLASSES as CLASSES_11 } from './bw-classes.js';

const fin = Number.isFinite;
// Ordem fixa: o banco (jsonb) devolve as chaves na ordem dele, não na da carta.
export const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
// Ordem canônica das 11 classes; cada carta mostra só as da versão dela (10 até novembro/2026).
export const CLASSES = CLASSES_11;
const classesDaCarta = (c) => { const tem = new Set((c.grade?.classes || []).map((l) => l.classe)); return CLASSES.filter((cl) => tem.has(cl)); };
// "Renda variável total" só existe nas cartas de 11 classes (o motor só a calcula com Fundos Imobiliários).
export const AGREGADOS = ['Exterior (RF + RV)', 'RV Brasil (Cons. + Agr.)', 'Renda variável total'];
const SUBCLASSE = {
  'RF Pós-fixada': 'CDI', 'RF Inflação': 'IMA-B', 'RF Pré': 'IRF-M', 'RF Exterior': 'Treasuries · IG', Multimercados: 'Banda assimétrica [0-10]',
  'RV Conservadora': 'Blue chips · FII de tijolo', 'RV Agressiva': 'Small / mid · FII de papel', 'RV Exterior': 'Stocks · REITs',
  Alternativos: 'Ouro · cripto · PE · FIDC', Previdência: 'Banda assimétrica [0-10]',
  'Fundos Imobiliários': 'Tijolo · papel · FoF · Fiagro',
};
// Com Fundos Imobiliários como classe (11 classes), o FII sai das linhas de RV.
const SUBCLASSE_11 = { ...SUBCLASSE, 'RV Conservadora': 'Blue chips · dividendos', 'RV Agressiva': 'Small / mid · cíclicas' };
const rotuloDaClasse = (cl, c) => ((c?.grade?.classes || []).some((l) => l.classe === 'Fundos Imobiliários') ? SUBCLASSE_11 : SUBCLASSE)[cl] || '';
// Paleta das classes da carta (especificação BW Plataforma, 5.6).
const COR_CLASSE = {
  'RF Pós-fixada': '#1E3A5F', 'RF Inflação': '#2E5C8A', 'RF Pré': '#4A7BA8', 'RF Exterior': '#6B9BC4', Multimercados: '#7A7A7A',
  'RV Conservadora': '#8B2C2C', 'RV Agressiva': '#B84545', 'RV Exterior': '#D87575', Alternativos: '#6B4E8C', Previdência: '#B5B5B5',
  'Fundos Imobiliários': '#A0703A',
};
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1];
export const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const dt = (iso) => (iso ? fmt.data(String(iso).slice(0, 10)) : '');
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
// Série mensal do BCB vem datada no dia 1º: "01/10/2026" era o mês de outubro inteiro.
const mesAno = (iso) => (iso ? `${MES_CURTO[Number(String(iso).slice(5, 7)) - 1]}/${String(iso).slice(0, 4)}` : '');
export const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');
const num = (v, c = 2) => fmt.numero(v, c);
const p2 = (v, c = 2) => (fin(v) ? `${num(v, c)}%` : '–');
const sinal = (v, c = 2, suf = '') => (fin(v) && Math.abs(v) > 1e-9 ? `${v > 0 ? '+' : '−'}${num(Math.abs(v), c)}${suf}` : '=');
// Edição 04 = agosto de 2026, a numeração das cartas publicadas.
export const edicao = (mes) => String((Number(mes.slice(0, 4)) - 2026) * 12 + Number(mes.slice(5, 7)) - 4).padStart(2, '0');

/** Texto do modelo: *trecho* vira destaque em itálico serifado azul, como nas cartas. */
export function rico(t) {
  return esc(t || '').replace(/\*([^*]+?)\*/g, '<em>$1</em>');
}
/** Título: se o modelo não marcou destaque, destaca o trecho depois da última vírgula, ou as duas últimas palavras. */
function titulo(t) {
  const s = String(t || '');
  if (/\*[^*]+\*/.test(s)) return rico(s);
  const v = s.lastIndexOf(', ');
  if (v > 8) return `${esc(s.slice(0, v + 2))}<em>${esc(s.slice(v + 2).replace(/\.$/, ''))}</em>${s.endsWith('.') ? '.' : ''}`;
  const m = s.match(/^(.*?)(\S+\s+\S+?)(\.?)$/);
  return m ? `${esc(m[1])}<em>${esc(m[2])}</em>${m[3]}` : esc(s);
}
/** Corpo de texto: sem marcação do modelo, destaca o primeiro número com unidade, como a carta faz. */
function corpo(t) {
  const s = String(t || '');
  if (/\*[^*]+\*/.test(s)) return rico(s);
  let feito = false;
  return esc(s).replace(/(?<![\w/,.])([+−-]?(?:R\$|US\$)\s?\d[\d.]*(?:,\d+)?|[+−-]?\d[\d.]*(?:,\d+)?\s?(?:%|bps|pp))/, (x) => (feito ? x : ((feito = true), `<em>${x}</em>`)));
}

/**
 * Texto de corpo em parágrafo, com as linhas que começam por "- " em lista. Sem lista, sai igual
 * ao que sempre saiu. O modelo escreve listas com quebra de linha, e o HTML juntava tudo numa
 * linha só: "contra 30/10: - 2 anos: ... - 5 anos: ...".
 */
function blocoDeTexto(t, { classe = '', prefixo = '' } = {}) {
  const p = (x) => `<p${classe ? ` class="${classe}"` : ''}>${x}</p>`;
  const html = corpo(t);
  if (!/(?:^|\n)\s*[-•]\s+\S/.test(String(t || ''))) return p(`${prefixo}${html}`);
  const out = [];
  let itens = [];
  let primeiro = true;
  const fecha = () => { if (itens.length) out.push(`<ul class="bwd-lista">${itens.map((x) => `<li>${x}</li>`).join('')}</ul>`); itens = []; };
  for (const linha of html.split('\n')) {
    const item = linha.match(/^\s*[-•]\s+(.*\S)\s*$/);
    if (item) {
      if (primeiro && prefixo) out.push(p(prefixo.trim()));
      primeiro = false;
      itens.push(item[1]);
      continue;
    }
    if (!linha.trim()) continue;
    fecha();
    out.push(p(`${primeiro ? prefixo : ''}${linha.trim()}`));
    primeiro = false;
  }
  fecha();
  return out.join('');
}

export const logo = (escuro = false) => `<div class="bwd-logo${escuro ? ' claro' : ''}"><b>BRAZIL</b><span>wealth</span><i></i></div>`;
// Cada seção é uma página NOMEADA do @page: o logo e o sobretítulo da seção saem nas caixas de margem
// de TODA folha dela, e o texto corre de uma folha para a seguinte. Com cabeçalho no HTML, cada
// bloco tinha de abrir folha nova e sobrava meia página em branco no fim de quase todas.
const KICKERS = {
  sumario: (c) => `Carta Macro · ${nomeMes(c.mes)} ${c.mes.slice(0, 4)} · Sumário`, s01: () => '01 · Resumo executivo', s02: () => '02 · Posicionamento tático',
  aloc: () => '02 · Alocação por perfil', s03: () => '03 · Cenário internacional',
  // Doméstico e Política dividem a página nomeada, e Classes e Riscos também: página nomeada nova
  // sempre abre folha, e a seção curta que vinha depois deixava meia página em branco.
  s04: () => '04 · Cenário doméstico · 05 · Política', s06: () => '06 · Visão por classe · 07 · Riscos',
  // Seção especial da pauta: sem número, para não renumerar as fixas quando ela existe num mês e não no outro.
  esp: (c) => `Em foco · ${c?.pauta?.especial?.sobretitulo || 'Tema do mês'}`,
};
// O Safari não implementa as caixas de margem nem a página nomeada: lá o cabeçalho vai no HTML
// (escondido nos outros navegadores) e cada seção abre folha, como antes. Conferido com
// scripts/webkit-print.swift em 05/11/2026: sem isso o PDF do Safari saía sem cabeçalho, sem
// rodapé e com as seções coladas umas nas outras.
let CONTEXTO_KICKER = null;
const pagina = (chave, conteudo, classe = '') => `<section class="bwd-pag ${classe}" style="page: bw-${chave}"><header class="bwd-cab">${logo()}<span>${esc(KICKERS[chave](CONTEXTO_KICKER))}</span></header>${conteudo}</section>`;
const sobretitulo = (t) => `<p class="bwd-sobre">${esc(t)}</p>`;
// Nota de origem escrita para a tela do painel ("; a carta usa ICE via TradingView") não vale dentro da própria carta,
// que é feita com a série do painel: a oração que fala da carta sai. Painel fotografado antes da troca ainda a traz.
export const semNotaDaCarta = (t) => String(t ?? '').replace(/\s*;\s*a carta\b[^;·]*?(?=\s*(?:[;·]|$))/giu, '').trim();
export const fonte = (t) => `<p class="bwd-fonte">Fonte: ${esc(semNotaDaCarta(t))}</p>`;

function tabelaPreta(cab, linhas, { classe = '' } = {}) {
  return `<table class="bwd-tab ${classe}"><thead><tr>${cab.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${linhas.map((l) => `<tr class="${l.classe || ''}">${l.c.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

// ------------------------------------------------------------------ capa

// Número de cartão: com moeda, unidade ou faixa. Data não é número de cartão ("30/11" dava "30").
const NUMERO_DO_CARTAO = /(?<![\w/.,])(?:[+−-]?(?:R\$|US\$)\s?\d[\d.]*(?:,\d+)?|[+−-]?\d[\d.]*(?:,\d+)?\s?(?:%|bps|pp)?(?:-\d[\d.]*(?:,\d+)?%)?)(?![\d/])/g;

/** "167.922 pontos em 03/11. Recuo de…" → valor grande e nota, como os cartões da capa. */
export function valorENota(texto) {
  const s = String(texto || '').replace(/\*/g, '').trim();
  const achados = [...s.matchAll(NUMERO_DO_CARTAO)];
  if (!achados.length) return { valor: '', nota: s };
  // O número que abre o texto é o do cartão; no meio da frase, o primeiro com unidade.
  const m = achados[0].index === 0 ? achados[0] : achados.find((x) => /%|bps|pp|R\$|US\$/.test(x[0])) || achados[0];
  // O número só sai da nota quando abre o texto. Tirado do meio da frase, ele deixava a nota
  // quebrada: a carta de dezembro de 2026 saiu com "é de  do PIB" e "Faixa em , efetiva".
  if (m.index > 0) return { valor: m[0].trim(), nota: s };
  return { valor: m[0].trim(), nota: s.slice(m[0].length).replace(/^[\s.·,:;-]+/, '').trim() };
}
/** Rótulo de cartão é rótulo, não frase: sem o ponto final que o modelo às vezes põe. */
const rotuloCartao = (t) => String(t || '').replace(/\s*\.\s*$/, '');

function capa(c, secCapa) {
  const destaques = (secCapa?.blocos || []).filter((b) => b.tipo === 'destaque').slice(0, 4);
  return `<section class="bwd-escura bwd-capa">
    <div class="bwd-topo">${logo(true)}<span>Confidencial · Comitê de Investimentos</span></div>
    <div class="bwd-capa-meio">
      <p class="bwd-selo"><b>Edição ${edicao(c.mes)}</b><span>${esc(cap(nomeMes(c.mes)))} de ${c.mes.slice(0, 4)}${c.comite ? ` · Comitê de ${ddmm(c.comite)}` : ''}</span></p>
      <h1>Carta Macro<br><span class="ouro">Brazil Wealth</span><br>${esc(cap(nomeMes(c.mes)))} ${c.mes.slice(0, 4)}.</h1>
      ${secCapa?.manchete ? `<p class="bwd-capa-texto">${esc(secCapa.manchete.replace(/\*/g, ''))}</p>` : ''}
    </div>
    <div class="bwd-kpis">${destaques.map((b) => { const { valor, nota } = valorENota(b.texto); return `<div><span>${esc(rotuloCartao(b.titulo))}</span><b>${esc(valor)}</b><small>${esc(nota)}</small></div>`; }).join('')}</div>
  </section>`;
}

// ------------------------------------------------------------------ sumário

const NOMES_SECAO = [
  ['resumo', 'Resumo Executivo'], ['posicionamento', 'Posicionamento Tático'], ['internacional', 'Cenário Internacional'],
  ['domestico', 'Cenário Doméstico'], ['politica', 'Política'], ['classes', 'Visão por Classe de Ativo'], ['riscos', 'Riscos a Monitorar'],
];

function sumario(c, secoes, secCapa) {
  const porId = Object.fromEntries(secoes.map((s) => [s.id, s]));
  const decisao = secCapa?.blocos?.find((b) => /decis/i.test(b.titulo || ''));
  const sobre = secCapa?.blocos?.find((b) => /sobre esta/i.test(b.titulo || ''));
  const item = (n, nome, manchete) => `<li><b>${n}</b><div><span>${esc(nome)}</span><small>${esc(String(manchete || '').replace(/\*/g, ''))}</small></div></li>`;
  const linhas = NOMES_SECAO.filter(([id]) => porId[id]).map(([id, nome], i) => `${item(String(i + 1).padStart(2, '0'), nome, porId[id].manchete)}${id === 'posicionamento' && porId.especial ? item('EF', `Em foco · ${c.pauta?.especial?.sobretitulo || porId.especial.titulo}`, porId.especial.manchete) : ''}`).join('');
  return pagina('sumario', `
    ${sobretitulo('Sumário e tese central')}
    <h2>${titulo(secoes.find((s) => s.id === 'posicionamento')?.manchete || 'Tese central do mês.')}</h2>
    <div class="bwd-tese"><span>Tese central · ${esc(nomeMes(c.mes))}/${c.mes.slice(0, 4)}</span><p>${rico(c.tese || '')}</p></div>
    <p class="bwd-rotulo-lista">Conteúdo desta edição</p>
    <ol class="bwd-indice">${linhas}</ol>
    ${decisao ? `<div class="bwd-caixa amarela"><span>Decisão do Comitê${c.comite ? ` · ${ddmm(c.comite)}` : ''}</span>${blocoDeTexto(decisao.texto)}</div>` : ''}
    ${sobre ? `<p class="bwd-nota-rodape">${esc(sobre.texto.replace(/\*/g, ''))}</p>` : ''}`);
}

// ------------------------------------------------------------------ gráficos de score

const FAIXAS = [
  { rotulo: 'Strong UW · 0-10', de: 0, ate: 10, cor: '#7a1f1f' }, { rotulo: 'UW · 11-39', de: 11, ate: 39, cor: '#b5413f' },
  { rotulo: 'Neutro · 40-59', de: 40, ate: 59, cor: '#6b6b6b' }, { rotulo: 'OW · 60-89', de: 60, ate: 89, cor: '#3f8f5a' },
  { rotulo: 'Strong OW · 90-100', de: 90, ate: 100, cor: '#2d6a42' },
];
const assimetrica = (cl) => cl === 'Multimercados' || cl === 'Previdência';
function posicao(score, cl) {
  if (assimetrica(cl)) return { nome: score > 0 ? 'Banda assimétrica' : 'Sem alocação', cor: '#555' };
  if (score >= 90) return { nome: 'Strong OW', cor: '#2d6a42' };
  if (score >= 60) return { nome: 'Overweight', cor: '#3f8f5a' };
  if (score >= 40) return { nome: 'Neutro', cor: '#555' };
  if (score >= 11) return { nome: 'Underweight', cor: '#a33533' };
  return { nome: 'Strong UW', cor: '#7a1f1f' };
}
let GRADE = null;
const ordenadas = (c) => CLASSES.map((cl) => (c.grade?.classes || []).find((l) => l.classe === cl)).filter(Boolean);

function distribuicao(c) {
  const cls = ordenadas(c);
  return `<div class="bwd-cartao-grafico">
    <p class="bwd-graf-rot">Gráfico 3 · Distribuição de convicções</p>
    <div class="bwd-dist">${FAIXAS.map((f) => {
      const dentro = cls.filter((l) => l.score >= f.de && l.score <= f.ate && !(assimetrica(l.classe) && l.score === 0));
      const estrut = f.de === 0 ? cls.filter((l) => assimetrica(l.classe) && l.score === 0) : [];
      // A faixa numérica não se parte: "Strong UW · 0-10" quebrava no hífen e o "10" descia sozinho.
      const [nomeF, faixa] = f.rotulo.split(' · ');
      return `<div style="border-top-color:${f.cor}"><b style="color:${f.cor}">${dentro.length}</b><span>${esc(nomeF)}${faixa ? ` · <i class="bwd-faixa">${esc(faixa)}</i>` : ''}</span>
        <p>${dentro.map((l) => `${esc(l.classe)} (${l.score})`).join('<br>')}${estrut.length ? `${dentro.length ? '<br>' : ''}${estrut.map((l) => esc(l.classe)).join(' e ')} em 0 estrutural, fora da contagem` : ''}</p></div>`;
    }).join('')}</div>
    ${fonte(`Comitê de Investimentos BW${c.comite ? ` · ${dt(c.comite)}` : ''}`)}
  </div>`;
}

// Sem manchete, o cartão abre só com o rótulo e a legenda numa linha. Na página de posicionamento a manchete é o
// título da própria página, logo acima: repetida no cartão, ela gastava a linha que faltava para as quatro colunas
// de baixo caberem na folha (a terceira coluna de dezembro de 2026 passava duas linhas para uma folha quase vazia).
function termometros(c, manchete = '') {
  const tit = String(manchete || '').trim();
  return `<div class="bwd-cartao-grafico bwd-term-cartao${tit ? '' : ' sem-tit'}">
    <div class="bwd-graf-topo"><div><p class="bwd-graf-rot">Gráfico 1 · Termômetros 0-100 das ${ordenadas(c).length} classes</p>${tit ? `<p class="bwd-graf-tit">${titulo(tit)}</p>` : ''}</div>
      <div class="bwd-leg"><span><i class="atual"></i>${esc(cap(nomeMes(c.mes)))}</span><span><i class="antes"></i>Edição anterior</span></div></div>
    <div class="bwd-term">
      <div class="bwd-term-cab"><span>#</span><span>Classe</span><span class="escala"><em>UW</em><em>Neutro</em><em>OW</em></span><span>Score</span><span>Posição · Δ</span></div>
      ${ordenadas(c).map((l, i) => {
        const p = posicao(l.score, l.classe);
        const d = fin(l.anterior) ? l.score - l.anterior : null;
        const pct = (v) => (assimetrica(l.classe) ? v * 10 : v);
        return `<div class="bwd-term-linha">
          <span class="n">${String(i + 1).padStart(2, '0')}</span>
          <span class="cl">${esc(l.classe)}<small>${esc(rotuloDaClasse(l.classe, c))}</small></span>
          <span class="barra${assimetrica(l.classe) ? ' assim' : ''}">${fin(l.anterior) ? `<i class="antes" style="left:${Math.min(100, pct(l.anterior))}%"></i>` : ''}<i class="atual" style="left:${Math.min(100, pct(l.score))}%"></i></span>
          <span class="sc">${l.score}</span>
          <span class="pos" style="color:${p.cor}"><b>${esc(p.nome)}</b><small>${fin(d) && d !== 0 ? `${d > 0 ? '▲' : '▼'} ${l.anterior} → ${l.score} (${d > 0 ? '+' : '−'}${Math.abs(d)})` : '= mantido'}</small></span>
        </div>`;
      }).join('')}
    </div>
    <div class="bwd-graf-pe"><p>Escala de 0 (Strong UW) a 100 (Strong OW), com 50 no alvo neutro da banda. Multimercados e Previdência em banda assimétrica [0-10].</p>${fonte(`Comitê de Investimentos BW${c.comite ? ` · ${dt(c.comite)}` : ''}`)}</div>
  </div>`;
}

// ------------------------------------------------------------------ alocação

/** Classe com score mantido e peso mudado: efeito da normalização (mesma regra de api/_bw-contexto.js). */
function efeitoCruzadoDoc(c) {
  const v = c.alocacao?.variacoes;
  if (!v) return '';
  const pp = (x) => (Math.abs(x) < 0.005 ? '0,00' : `${x > 0 ? '+' : '−'}${num(Math.abs(x))}`);
  // Primeira edição com Fundos Imobiliários (dezembro/2026): a classe nova e as que cederam banda a ela vêm na
  // frase da transição, gravada pelo servidor com a conta; as demais com score mantido mudaram pela normalização.
  const tr = c.alocacao?.transicao;
  const fora = new Set(tr?.frase ? [tr.classe, ...(tr.afetadas || [])] : []);
  const itens = ordenadas(c).filter((l) => !fora.has(l.classe) && fin(l.anterior) && l.score === l.anterior).map((l) => {
    const mov = PERFIS.map((p) => v[p]?.[l.classe]).filter(fin);
    return mov.length && Math.max(...mov.map(Math.abs)) >= 0.05 ? `${l.classe} (score ${l.score} mantido) variou de ${pp(Math.min(...mov))} a ${pp(Math.max(...mov))} pp entre os perfis` : '';
  }).filter(Boolean);
  const antes = c.anterior?.politica;
  const agora = c.alocacao?.politica;
  let leitura = '';
  if (itens.length) {
    if (tr?.frase && tr.afetadas?.length) leitura = `Nas demais classes com score mantido, a variação é efeito da normalização: ${itens.join('; ')}.`;
    else if (antes && agora && antes !== agora) leitura = `Mudança de política, não de visão: as bandas da política de alocação mudaram nesta edição, então os pesos das classes com score mantido também mudaram: ${itens.join('; ')}. Ler a visão pelo score, não pela variação do peso.`;
    else leitura = `Efeito da normalização, não mudança de visão: ${itens.join('; ')}. O motor divide os pesos pela soma das posições na banda, então mexer no score de uma classe move as demais.`;
  }
  return [tr?.frase || '', leitura].filter(Boolean).join(' ');
}

function rosca(pesos) {
  const r = 46;
  const C = 2 * Math.PI * r;
  let acum = 0;
  const arcos = CLASSES.filter((cl) => pesos[cl] > 0).map((cl) => {
    const frac = pesos[cl] / 100;
    const arco = `<circle r="${r}" cx="60" cy="60" fill="none" stroke="${COR_CLASSE[cl]}" stroke-width="22" stroke-dasharray="${(frac * C).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-acum * C).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
    acum += frac;
    return arco;
  }).join('');
  return `<svg viewBox="0 0 120 120" class="bwd-rosca">${arcos}<circle r="35" cx="60" cy="60" fill="#fff"/></svg>`;
}

/** Na estreia de uma classe, o lead da página diz por que a tabela tem linha sem variação. */
function avisoDaTransicao(a) {
  const tr = a?.transicao;
  if (!tr?.frase) return '';
  const sem = (tr.semComparacao || []).map((n) => ROTULO_AGREGADO[n] || n);
  const linhas = sem.length === 1 ? `a linha ${sem[0]} fica sem variação` : sem.length ? `as linhas ${sem.join(' e ')} ficam sem variação` : '';
  return ` A classe ${tr.classe} estreia nesta edição${linhas ? ` e ${linhas}` : ''}: a leitura do motor, abaixo da tabela, explica.`;
}

function alocacao(c, sec) {
  const a = c.alocacao;
  if (!a?.pesos) return '';
  const soma = (p, cls) => cls.reduce((x, cl) => x + (a.pesos[p][cl] || 0), 0);
  const RF = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior'];
  const RV = ['RV Conservadora', 'RV Agressiva', 'Fundos Imobiliários', 'RV Exterior'];
  // Classe que a edição anterior não tinha (Fundos Imobiliários em dezembro/2026): "nova", não zero.
  const cel = (v, d, nova = false) => `${p2(v)}${nova ? ' (nova)' : fin(d) && Math.abs(d) > 1e-9 ? ` (${sinal(d)})` : ''}`;
  const extDelta = (p) => (fin(a.agregadosAntes?.[p]?.[AGREGADOS[0]]) ? a.agregados[p][AGREGADOS[0]] - a.agregadosAntes[p][AGREGADOS[0]] : null);
  const linhas = classesDaCarta(c).map((cl, i) => ({ classe: i % 2 ? 'z' : '', c: [`<b>${esc(cl)}</b>`, ...PERFIS.map((p) => cel(a.pesos[p][cl], a.variacoes?.[p]?.[cl], Boolean(a.anteriores) && a.variacoes?.[p]?.[cl] === null))] }));
  linhas.push({ classe: 'total', c: ['Total', ...PERFIS.map(() => '100,00%')] });
  for (const nome of AGREGADOS) {
    if (!fin(a.agregados?.[PERFIS[0]]?.[nome])) continue;
    linhas.push({ c: [`<b>${esc(ROTULO_AGREGADO[nome] || nome)}</b>`, ...PERFIS.map((p) => cel(a.agregados[p][nome], fin(a.agregadosAntes?.[p]?.[nome]) ? Math.round((a.agregados[p][nome] - a.agregadosAntes[p][nome]) * 100) / 100 : null))] });
  }
  const notas = (sec?.blocos || []).map((b) => blocoDeTexto(b.texto, { prefixo: b.titulo ? `<b>${esc(b.titulo)}</b> ` : '' })).join('');
  const cruz = efeitoCruzadoDoc(c);
  return pagina('aloc', `
    ${sobretitulo('02 · Alocação por perfil')}
    <h2>Alocação por perfil · <em>${esc(nomeMes(c.mes))}/${c.mes.slice(0, 4)}</em>.</h2>
    <p class="bwd-lead">Pesos do motor BW para cliente Híbrido (bandas originais), liquidez zero. Entre parênteses, a variação em pontos percentuais contra a edição anterior.${esc(avisoDaTransicao(a))}</p>
    <div class="bwd-cartao-grafico">
      <p class="bwd-graf-rot">Gráfico 2 · Carteiras recomendadas por perfil</p>
      <p class="bwd-graf-tit">${titulo(sec?.manchete || '')}</p>
      <div class="bwd-roscas">${PERFIS.map((p) => `<div><p class="nome">${esc(p)}</p>${rosca(a.pesos[p])}
        <dl><div><dt>RF</dt><dd>${p2(soma(p, RF))}</dd></div><div><dt>RV</dt><dd>${p2(soma(p, RV))}</dd></div>
        <div><dt>Alt.</dt><dd>${p2(a.pesos[p].Alternativos)}</dd></div><div><dt>Exterior</dt><dd>${p2(a.agregados?.[p]?.[AGREGADOS[0]])}${fin(extDelta(p)) ? `<small>${sinal(extDelta(p))} pp</small>` : ''}</dd></div></dl></div>`).join('')}</div>
      <div class="bwd-legenda-classes">${CLASSES.filter((cl) => PERFIS.some((p) => a.pesos[p][cl] > 0)).map((cl) => `<span><i style="background:${COR_CLASSE[cl]}"></i>${esc(cl.replace('RF Pós-fixada', 'RF Pós'))}</span>`).join('')}</div>
      ${fonte(`Motor de Alocação BW · política SAA ${a.politica || '2026'}${c.comite ? ` · ${dt(c.comite)}` : ''}`)}
    </div>
    ${tabelaPreta(['Classe', ...PERFIS], linhas, { classe: 'num' })}
    ${fonte(`Motor de alocação BW · scores de ${dt(c.comite) || 'n.d.'} · patrimônio de referência R$ 1 MM`)}
    ${notas || cruz ? `<div class="bwd-caixa cinza compacta">${notas}${cruz ? `<p><b>Leitura do motor.</b> ${esc(cruz)}</p>` : ''}</div>` : ''}
    ${quadroDasGrades(c)}`, 'bwd-alocacao');
}

const ROTULO_AGREGADO = { 'Renda variável total': 'Renda variável total (RV Brasil + FII + RV Exterior)' };

/**
 * Quadro "Grade condicionada": evento, data, status e os pesos que mudam em cada perfil, para cada grade
 * aprovada pelo Comitê. Linhas: as classes que a grade troca e as que mudam de peso por causa delas.
 */
function quadroDasGrades(c) {
  const grades = (c.grades || []).filter((g) => g.confirmada && g.pesos);
  if (!grades.length) return '';
  const principal = Object.fromEntries((c.grade?.classes || []).map((l) => [l.classe, l.score]));
  return grades.map((g) => {
    const cls = classesDaCarta(c).filter((cl) => cl in (g.scores || {}) || PERFIS.some((p) => fin(g.pesos?.[p]?.[cl]) && Math.abs(g.pesos[p][cl] - (c.alocacao.pesos?.[p]?.[cl] ?? 0)) >= 0.005));
    const linhas = cls.map((cl, i) => ({ classe: i % 2 ? 'z' : '', c: [`<b>${esc(cl)}</b>`, `${g.scores?.[cl] ?? principal[cl]}`, ...PERFIS.map((p) => p2(g.pesos[p][cl]))] }));
    const status = g.status && g.status !== 'pendente' ? ` · ${g.status === 'materializada' ? 'materializada' : 'descartada'}` : '';
    return `<div class="bwd-caixa azul"><span>Grade condicionada · ${esc(g.nome)}${status}</span>
      <p><b>Evento:</b> ${esc(g.evento || 'n.d.')}${g.data ? ` · <b>data:</b> ${dt(g.data)}` : ''}. Até lá vale a grade principal; se o evento ocorrer, os scores abaixo substituem os da tabela.</p>
      ${tabelaPreta(['Classe', 'Score', ...PERFIS], linhas, { classe: 'num' })}</div>`;
  }).join('');
}

// ------------------------------------------------------------------ gráficos de linha

/** Curva por vértice no traço da carta: atual em azul com rótulos, anterior tracejada, referências pontilhadas. */
function graficoCurva({ numero, rotulo, tit, atual, antes, campo, refs = [], fonteTxt }) {
  const pts = (cv) => (cv?.vertices || []).filter((v) => fin(v[campo]) && (Math.abs(v.anos - 0.5) < 1e-9 || (Number.isInteger(v.anos) && (v.anos <= 7 || [10, 15, 20, 30].includes(v.anos)))));
  const a = pts(atual);
  if (a.length < 3) return '';
  const b = pts(antes);
  const W = 640; const H = 230; const e = 44; const d = W - 16; const t = 22; const base = H - 30;
  const vals = [...a, ...b].map((v) => v[campo]).concat(refs.map((r) => r.valor));
  const min = Math.floor(Math.min(...vals) * 2) / 2 - 0.25; const max = Math.ceil(Math.max(...vals) * 2) / 2 + 0.25;
  const xs = a.map((v) => v.anos);
  const X = (anos) => e + (xs.indexOf(anos) / (xs.length - 1)) * (d - e);
  const Y = (v) => t + ((max - v) / (max - min)) * (base - t);
  const grade = [];
  for (let v = Math.ceil(min * 2) / 2; v <= max; v += 0.5) grade.push(`<line x1="${e}" x2="${d}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${e - 8}" y="${Y(v) + 3}" class="ey">${num(v, 1)}%</text>`);
  const linha = (l, cls) => `<path class="${cls}" d="${l.filter((v) => xs.includes(v.anos)).map((v, i) => `${i ? 'L' : 'M'}${X(v.anos).toFixed(1)},${Y(v[campo]).toFixed(1)}`).join(' ')}"/>`;
  const rot = (anos) => (Math.abs(anos - 0.5) < 1e-9 ? '6m' : `${anos}a`);
  return `<div class="bwd-cartao-grafico">
    <div class="bwd-graf-topo"><div><p class="bwd-graf-rot">Gráfico ${numero} · ${esc(rotulo)}</p><p class="bwd-graf-tit">${tit}</p></div>
      <div class="bwd-leg"><span><i class="linha"></i>${dt(atual?.data)}</span>${b.length ? `<span><i class="trac"></i>${dt(antes?.data)}</span>` : ''}</div></div>
    <svg viewBox="0 0 ${W} ${H}" class="bwd-svg">${grade.join('')}
      ${refs.map((r) => `<line x1="${e}" x2="${d}" y1="${Y(r.valor)}" y2="${Y(r.valor)}" class="ref" style="stroke:${r.cor || '#13285a'}"/><text x="${d}" y="${Y(r.valor) - 4}" class="refrot" style="fill:${r.cor || '#13285a'}">${esc(r.rotulo)}</text>`).join('')}
      ${b.length ? linha(b, 'antes') : ''}${b.map((v) => (xs.includes(v.anos) ? `<circle cx="${X(v.anos)}" cy="${Y(v[campo])}" r="2.6" class="pa"/>` : '')).join('')}
      ${linha(a, 'atual')}${a.map((v) => `<circle cx="${X(v.anos)}" cy="${Y(v[campo])}" r="3.4" class="pt"/><text x="${X(v.anos)}" y="${Y(v[campo]) - 8}" class="vl">${num(v[campo], 2)}</text><text x="${X(v.anos)}" y="${base + 16}" class="ex">${rot(v.anos)}</text>`).join('')}
    </svg>
    ${fonte(fonteTxt)}
  </div>`;
}

/** Série diária (Brent) com rótulo só nos pontos que a carta marca: início, fundo, pico e último. */
function graficoSerie({ numero, rotulo, tit, serie, prefixo = '', casas = 2, fonteTxt }) {
  const s = (serie || []).filter((p) => fin(p.valor));
  if (s.length < 10) return '';
  const W = 640; const H = 210; const e = 48; const d = W - 18; const t = 22; const base = H - 28;
  const vs = s.map((p) => p.valor);
  const min = Math.min(...vs); const max = Math.max(...vs);
  const pad = (max - min) * 0.12;
  const lo = min - pad; const hi = max + pad;
  const X = (i) => e + (i / (s.length - 1)) * (d - e);
  const Y = (v) => t + ((hi - v) / (hi - lo)) * (base - t);
  const iMin = vs.indexOf(min); const iMax = vs.indexOf(max);
  const marcas = [[0, 'início'], [iMin, 'fundo'], [iMax, 'pico'], [s.length - 1, '']].filter((m, k, arr) => arr.findIndex((x) => x[0] === m[0]) === k);
  const passos = 4;
  const grade = Array.from({ length: passos + 1 }, (_, k) => lo + ((hi - lo) * k) / passos).map((v) => `<line x1="${e}" x2="${d}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${e - 8}" y="${Y(v) + 3}" class="ey">${prefixo}${num(v, 0)}</text>`).join('');
  return `<div class="bwd-cartao-grafico">
    <p class="bwd-graf-rot">Gráfico ${numero} · ${esc(rotulo)}</p><p class="bwd-graf-tit">${tit}</p>
    <svg viewBox="0 0 ${W} ${H}" class="bwd-svg">${grade}
      <path class="atual fina" d="${s.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.valor).toFixed(1)}`).join(' ')}"/>
      ${marcas.map(([i, nome]) => `<circle cx="${X(i)}" cy="${Y(s[i].valor)}" r="3.4" class="pt"/><text x="${X(i)}" y="${Y(s[i].valor) - 8}" class="vl">${num(s[i].valor, casas)}</text><text x="${X(i)}" y="${base + 14}" class="ex">${ddmm(s[i].data)}/${s[i].data.slice(2, 4)}${nome ? ` · ${nome}` : ''}</text>`).join('')}
    </svg>
    ${fonte(fonteTxt)}
  </div>`;
}


/** Barras do fechamento de cada mês (Brent), a do mês corrente em destaque, valor em cima. */
function graficoBarrasMensais({ numero, rotulo, tit, serie, prefixo = '', casas = 2, meses = 14, fonteTxt }) {
  const porMes = new Map();
  for (const p of (serie || []).filter((x) => fin(x.valor))) porMes.set(p.data.slice(0, 7), p);
  const s = [...porMes.values()].slice(-meses);
  if (s.length < 4) return '';
  const W = 640; const H = 200; const e = 40; const d = W - 10; const t = 20; const base = H - 30;
  const max = Math.max(...s.map((p) => p.valor)) * 1.08;
  const passo = (d - e) / s.length; const larg = passo * 0.62;
  const Y = (v) => base - (v / max) * (base - t);
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const grade = [0.25, 0.5, 0.75, 1].map((f) => max * f / 1.08).map((v) => `<line x1="${e}" x2="${d}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${e - 6}" y="${Y(v) + 3}" class="ey">${prefixo}${num(v, 0)}</text>`).join('');
  const barras = s.map((p, i) => {
    const x = e + i * passo + (passo - larg) / 2;
    const ult = i === s.length - 1;
    const pico = p.valor === Math.max(...s.map((q) => q.valor));
    return `<rect x="${x.toFixed(1)}" y="${Y(p.valor).toFixed(1)}" width="${larg.toFixed(1)}" height="${(base - Y(p.valor)).toFixed(1)}" class="${ult ? 'barra-ult' : pico ? 'barra-pico' : 'barra'}"/>
      <text x="${(x + larg / 2).toFixed(1)}" y="${(Y(p.valor) - 5).toFixed(1)}" class="vl escuro">${num(p.valor, casas)}</text>
      <text x="${(x + larg / 2).toFixed(1)}" y="${base + 13}" class="ex">${MES[Number(p.data.slice(5, 7)) - 1]}/${p.data.slice(2, 4)}</text>${ult ? `<text x="${(x + larg / 2).toFixed(1)}" y="${base + 23}" class="ex">${ddmm(p.data)}</text>` : ''}`;
  }).join('');
  return `<div class="bwd-cartao-grafico">
    <p class="bwd-graf-rot">Gráfico ${numero} · ${esc(rotulo)}</p><p class="bwd-graf-tit">${tit}</p>
    <svg viewBox="0 0 ${W} ${H}" class="bwd-svg">${grade}<line x1="${e}" x2="${d}" y1="${base}" y2="${base}" class="eixo"/>${barras}</svg>
    <div class="bwd-graf-pe"><p>Último fechamento de cada mês; o mês corrente pelo último pregão.</p>${fonte(fonteTxt)}</div>
  </div>`;
}

/** Duas ou mais séries no mesmo eixo, rótulo no último ponto de cada uma. */
export function graficoLinhas({ numero, rotulo, tit, series, sufixo = '%', casas = 2, fonteTxt, meia = false, ultimoLivre = false }) {
  const ss = series.map((x) => ({ ...x, pontos: (x.pontos || []).filter((p) => fin(p.valor)) })).filter((x) => x.pontos.length > 10);
  if (!ss.length) return '';
  const W = meia ? 320 : 640; const H = meia ? 190 : 200; const e = 38; const d = W - (meia ? 34 : 40); const t = 18; const base = H - 26;
  const datas = [...new Set(ss.flatMap((x) => x.pontos.map((p) => p.data)))].sort();
  const vs = ss.flatMap((x) => x.pontos.map((p) => p.valor));
  const lo0 = Math.min(...vs); const hi0 = Math.max(...vs); const pad = (hi0 - lo0) * 0.12 || 1;
  const lo = lo0 - pad; const hi = hi0 + pad;
  const X = (data) => e + (datas.indexOf(data) / (datas.length - 1)) * (d - e);
  const Y = (v) => t + ((hi - v) / (hi - lo)) * (base - t);
  const fmtv = (v) => `${num(v, casas)}${sufixo}`;
  const bruto = (hi - lo) / 4; const mag = 10 ** Math.floor(Math.log10(bruto)); const passo = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((x) => x >= bruto);
  const ticks = []; for (let v = Math.ceil(lo / passo) * passo; v <= hi; v += passo) ticks.push(v);
  const casasEixo = passo >= 1 ? 0 : passo >= 0.1 ? 1 : 2;
  const grade = ticks.map((v) => `<line x1="${e}" x2="${d}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${e - 5}" y="${Y(v) + 3}" class="ey">${num(v, casasEixo)}</text>`).join('');
  const marcasX = [0, Math.floor(datas.length / 3), Math.floor((2 * datas.length) / 3), datas.length - 1].map((i) => `<text x="${X(datas[i])}" y="${base + 13}" class="ex">${ddmm(datas[i])}/${datas[i].slice(2, 4)}</text>`).join('');
  const linhas = ss.map((x) => {
    const u = x.pontos[x.pontos.length - 1];
    const mx = x.pontos.reduce((a, p) => (p.valor > a.valor ? p : a));
    const mn = x.pontos.reduce((a, p) => (p.valor < a.valor ? p : a));
    // Com `ultimoLivre`, o valor do último ponto vai para o lado de onde a linha não vem: se ela chega descendo, o
    // número fica embaixo do ponto, senão o traço atravessa o número. Sem a opção, sai como sempre saiu.
    const antes = x.pontos[Math.max(0, x.pontos.length - 4)];
    const colado = (a, b) => Math.abs(X(a.data) - X(b.data)) < 30 && Math.abs(Y(a.valor) - Y(b.valor)) < 12;
    const dyU = ultimoLivre && antes.valor > u.valor && !colado(u, mn) ? 12 : -6;
    const rot = (p, dy) => `<circle cx="${X(p.data)}" cy="${Y(p.valor)}" r="2.6" style="fill:${x.cor}"/><text x="${X(p.data)}" y="${Y(p.valor) + dy}" class="vl" style="fill:${x.cor}">${fmtv(p.valor)}</text>`;
    return `<path d="${x.pontos.map((p, i) => `${i ? 'L' : 'M'}${X(p.data).toFixed(1)},${Y(p.valor).toFixed(1)}`).join(' ')}" class="linha-livre" style="stroke:${x.cor}"/>
      ${rot(mx, -6)}${mn.data !== mx.data ? rot(mn, 12) : ''}${u.data !== mx.data && u.data !== mn.data ? rot(u, dyU) : ''}`;
  }).join('');
  const leg = ss.length > 1 ? `<div class="bwd-leg">${ss.map((x) => `<span><i class="linha" style="background:${x.cor}"></i>${esc(x.nome)}</span>`).join('')}</div>` : '';
  return `<div class="bwd-cartao-grafico${meia ? ' meia' : ''}">
    <div class="bwd-graf-topo"><div><p class="bwd-graf-rot">Gráfico ${numero} · ${esc(rotulo)}</p><p class="bwd-graf-tit">${tit}</p></div>${leg}</div>
    <svg viewBox="0 0 ${W} ${H}" class="bwd-svg">${grade}${linhas}${marcasX}</svg>
    ${fonte(fonteTxt)}
  </div>`;
}

/** Mapa de calor do primário que estabiliza a dívida, s* = (r − g)/(1 + g) × dívida, como na carta. */
function mapaFiscal({ numero, painel }) {
  const d = painel?.fiscal?.dividaBruta?.valor;
  const cv = painel?.juros?.curvaAtual;
  const r5 = (cv?.vertices || []).find((v) => v.anos === 5)?.ipca;
  const ano = Number(String(painel?.focus?.datas?.hoje || painel?.referencia || '').slice(0, 4));
  const gF = painel?.focus?.tabela?.find((l) => l.indicador === 'PIB Total' && l.ano === String(ano + 1))?.hoje;
  const obs = painel?.fiscal?.primario12m?.valor;
  if (!fin(d) || !fin(r5)) return '';
  const rs = [...new Set([Math.round(r5 * 100) / 100, 6.5, 5.5].map((x) => Math.round(x * 100) / 100))].sort((a, b) => b - a);
  const gs = [...new Set([fin(gF) ? Math.round(gF * 100) / 100 : 1.5, 1.5, 2.5])].sort((a, b) => a - b);
  const s = (r, g) => ((r - g) / (100 + g)) * d;
  // O título fala do PIB Focus do ano seguinte, como os cartões fiscais; a menor coluna só sem o Focus.
  const gTitulo = fin(gF) ? gF : gs[0];
  const todos = rs.flatMap((r) => gs.map((g) => s(r, g)));
  const mx = Math.max(...todos); const mn = Math.min(...todos);
  const cor = (v) => { const f = (v - mn) / ((mx - mn) || 1); return `rgba(${Math.round(196 - 40 * f)}, ${Math.round(110 - 70 * f)}, ${Math.round(106 - 66 * f)}, ${(0.28 + 0.62 * f).toFixed(2)})`; };
  return `<div class="bwd-cartao-grafico">
    <p class="bwd-graf-rot">Gráfico ${numero} · Primário que estabiliza a dívida (% do PIB)</p>
    <p class="bwd-graf-tit">Com juro real de <em>${num(r5)}%</em> na ETTJ de 5 anos, estabilizar a dívida de ${num(d, 1)}% do PIB exige primário de <em>${num(s(r5, gTitulo), 1)}%</em>${fin(obs) ? `; o observado em 12 meses é ${obs < 0 ? '−' : ''}${num(Math.abs(obs))}%` : ''}.</p>
    <table class="bwd-calor"><thead><tr><th></th>${gs.map((g) => `<th>PIB real ${num(g, 1)}%${fin(gF) && g === Math.round(gF * 100) / 100 ? ` (Focus ${ano + 1})` : ''}</th>`).join('')}</tr></thead>
    <tbody>${rs.map((r) => `<tr><th>Juro real ${num(r, r === Math.round(r5 * 100) / 100 ? 2 : 1)}%${r === Math.round(r5 * 100) / 100 ? ' (ETTJ 5a)' : ''}</th>${gs.map((g) => `<td style="background:${cor(s(r, g))}" class="${s(r, g) > (mn + mx) / 2 ? 'forte' : ''}">${num(s(r, g), 1)}%</td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="bwd-graf-pe"><p>s* = (r − g) / (1 + g) × dívida bruta. Quanto mais escuro, maior o esforço fiscal.</p>${fonte(`Cálculo Brazil Wealth · ANBIMA · BCB · ${dt(cv?.data)}`)}</div>
  </div>`;
}

/** Primário de 12 meses, mês a mês: barra vermelha é déficit. */
function graficoPrimario({ numero, painel }) {
  const h = [...(painel?.fiscal?.primarioHistorico || []), ...(painel?.fiscal?.primario12m ? [painel.fiscal.primario12m] : [])].filter((p) => fin(p.valor));
  const porMes = new Map(h.map((p) => [p.data.slice(0, 7), p]));
  const s = [...porMes.values()].slice(-12);
  if (s.length < 4) return '';
  const W = 320; const H = 190; const e = 34; const dd = W - 8; const t = 18; const base = H - 26;
  const vs = s.map((p) => p.valor);
  const hi = Math.max(0, ...vs) * 1.2 + (Math.max(0, ...vs) === 0 ? 0.1 : 0); const lo = Math.min(0, ...vs) * 1.2 - (Math.min(0, ...vs) === 0 ? 0.1 : 0);
  const Y = (v) => t + ((hi - v) / (hi - lo)) * (base - t);
  const passo = (dd - e) / s.length; const larg = passo * 0.6;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const barras = s.map((p, i) => {
    const x = e + i * passo + (passo - larg) / 2; const y0 = Y(0); const y1 = Y(p.valor);
    return `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${larg.toFixed(1)}" height="${Math.abs(y1 - y0).toFixed(1)}" class="${p.valor < 0 ? 'barra-neg' : 'barra'}"/>${i === s.length - 1 || i === 0 ? `<text x="${(x + larg / 2).toFixed(1)}" y="${(p.valor < 0 ? y1 + 10 : y1 - 4).toFixed(1)}" class="vl escuro">${p.valor < 0 ? '−' : ''}${num(Math.abs(p.valor))}</text>` : ''}${i % 3 === 0 || i === s.length - 1 ? `<text x="${(x + larg / 2).toFixed(1)}" y="${base + 13}" class="ex">${MES[Number(p.data.slice(5, 7)) - 1]}/${p.data.slice(2, 4)}</text>` : ''}`;
  }).join('');
  return `<div class="bwd-cartao-grafico meia">
    <p class="bwd-graf-rot">Gráfico ${numero} · Primário em 12 meses</p><p class="bwd-graf-tit">% do PIB; negativo é déficit.</p>
    <svg viewBox="0 0 ${W} ${H}" class="bwd-svg"><line x1="${e}" x2="${dd}" y1="${Y(0)}" y2="${Y(0)}" class="eixo"/>${barras}</svg>
    ${fonte(painel?.fiscal?.primario12m?.fonte || 'BCB')}
  </div>`;
}

/** Os quatro números do fiscal em cartões, ao lado do primário mês a mês. */
function cartoesFiscais(painel) {
  const f = painel?.fiscal || {};
  const d = f.dividaBruta?.valor; const p = f.primario12m?.valor;
  const r5 = (painel?.juros?.curvaAtual?.vertices || []).find((v) => v.anos === 5)?.ipca;
  const ano = Number(String(painel?.focus?.datas?.hoje || painel?.referencia || '').slice(0, 4));
  const g = painel?.focus?.tabela?.find((l) => l.indicador === 'PIB Total' && l.ano === String(ano + 1))?.hoje;
  const est = fin(d) && fin(r5) && fin(g) ? ((r5 - g) / (100 + g)) * d : null;
  const itens = [
    ['Dívida bruta', fin(d) ? `${num(d, 1)}%` : null, `do PIB · ${mesAno(f.dividaBruta?.data)}`],
    ['Primário 12 meses', fin(p) ? `${p < 0 ? '−' : ''}${num(Math.abs(p))}%` : null, `do PIB · ${mesAno(f.primario12m?.data)}`],
    ['Primário que estabiliza', fin(est) ? `${num(est, 1)}%` : null, `juro real ETTJ 5a e PIB Focus ${ano + 1}`],
    ['Distância', fin(est) && fin(p) ? `${num(est - p, 1)} pp` : null, 'entre o necessário e o observado'],
  ].filter((x) => x[1]);
  if (!itens.length) return '';
  return `<div class="bwd-cartao-grafico meia bwd-kpi4">${itens.map(([r, v, n]) => `<div><span>${esc(r)}</span><b>${v}</b><small>${esc(n)}</small></div>`).join('')}</div>`;
}

/** Dois cartões lado a lado (meia largura); um só ocupa a linha inteira. */
// Cartão de meia largura vai sempre na grade, mesmo sozinho: esticado na linha inteira ele dobrava de altura.
export const par = (...html) => { const h = html.filter(Boolean); return h.length ? `<div class="bwd-graf-par">${h.join('')}</div>` : ''; };

// ------------------------------------------------------------------ páginas de cenário

/** Cartão de indicador: "Fed Funds · 28/10" / 3,75-4,00% / nota. */
function cartaoIndicador(b) {
  const { valor, nota } = valorENota(b.texto);
  return `<div class="bwd-ind"><span>${esc(rotuloCartao(b.titulo))}</span><b>${esc(valor)}</b><p>${esc(nota)}</p></div>`;
}

function blocosDeCenario(blocos) {
  const out = [];
  let i = 0;
  while (i < blocos.length) {
    const b = blocos[i];
    if (b.tipo === 'destaque') {
      const fila = [];
      while (blocos[i]?.tipo === 'destaque') fila.push(blocos[i++]);
      out.push(`<div class="bwd-inds n${fila.length === 1 ? 1 : Math.min(fila.length, 3) === 3 && fila.length !== 4 ? 3 : 2}">${fila.map(cartaoIndicador).join('')}</div>`);
      continue;
    }
    if ((b.tipo === 'projecao' || b.tipo === 'implicacao') && ['projecao', 'implicacao'].includes(blocos[i + 1]?.tipo)) {
      out.push(`<div class="bwd-par">${[b, blocos[i + 1]].map(caixa).join('')}</div>`);
      i += 2;
      continue;
    }
    out.push(['projecao', 'implicacao', 'leitura', 'diretriz'].includes(b.tipo) ? caixa(b) : b.tipo === 'risco' ? `<div class="bwd-risco"><b>${esc(b.titulo)}</b>${blocoDeTexto(b.texto)}</div>` : blocoDeTexto(b.texto, { classe: 'bwd-par-texto', prefixo: b.titulo ? `<b>${esc(b.titulo)}</b> ` : '' }));
    i++;
  }
  return out.join('');
}

function caixa(b) {
  if (b.tipo === 'leitura') return `<div class="bwd-caixa escura"><span>${esc(b.titulo || 'Leitura da casa')}</span>${blocoDeTexto(b.texto)}</div>`;
  if (b.tipo === 'projecao') return `<div class="bwd-caixa azul"><span>${esc(b.titulo || 'Projeção BW')}</span>${blocoDeTexto(b.texto)}</div>`;
  if (b.tipo === 'implicacao') {
    const l = (GRADE || []).find((x) => new RegExp(`\\b${x.classe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(`${b.titulo || ''}`));
    const sc = l ? (() => { const p = posicao(l.score, l.classe); return `<div class="bwd-selo-score"><b>${l.score}</b><span style="color:${p.cor}">${esc(p.nome)}</span>${l.nova ? '<small>classe nova</small>' : fin(l.anterior) && l.anterior !== l.score ? `<small>era ${l.anterior}</small>` : '<small>mantido</small>'}${l.classe === 'Fundos Imobiliários' ? `<small>${NOTA_FII_CONSERVADOR}</small>` : ''}</div>`; })() : '';
    const miolo = `<span>Implicação de alocação${b.titulo ? ` · ${esc(b.titulo)}` : ''}</span>${blocoDeTexto(b.texto)}`;
    return sc ? `<div class="bwd-caixa amarela com-score">${sc}<div>${miolo}</div></div>` : `<div class="bwd-caixa amarela">${miolo}</div>`;
  }
  return `<div class="bwd-caixa cinza"><span>${esc(b.titulo)}</span>${blocoDeTexto(b.texto)}</div>`;
}

/** Uma seção de cenário vira uma página por subseção, como nas cartas: sobretítulo com o tema e o título-tese. */
function paginasDeCenario(sec, numero, nome, graficos = [], { chave = null } = {}) {
  const partes = [];
  let atual = { titulo: null, frase: sec.manchete, blocos: [] };
  for (const b of sec.blocos || []) {
    if (b.tipo === 'subsecao') {
      if (atual.blocos.length || atual.titulo) partes.push(atual);
      atual = { titulo: b.titulo, frase: b.texto || b.titulo, blocos: [] };
    } else atual.blocos.push(b);
  }
  partes.push(atual);
  // Gráfico entra na subseção cujo tema ele ilustra; o que nenhuma subseção pediu vai para o fim
  // da seção, como o apêndice das cartas, em vez de sumir.
  const vivas = partes.filter((p) => p.blocos.length);
  const onde = graficos.map((g) => {
    if (!g.html) return -1;
    // Gráfico da pauta vai na subseção que o pediu, pelo título exato; os fixos, pelo tema.
    if (g.subsecao) { const k = vivas.findIndex((p) => normTitulo(p.titulo) === normTitulo(g.subsecao)); if (k >= 0) return k; }
    // Par com dois temas (Ibovespa e dólar) vai depois da última subseção que trata de um deles.
    const ks = (g.temas || []).map((termos) => subsecaoDoTema(vivas, termos)).filter((k) => k >= 0);
    return ks.length ? Math.max(...ks) : -1;
  });
  const usados = new Set(onde.map((k, n) => (k >= 0 ? n : -1)).filter((n) => n >= 0));
  const miolos = vivas.map((p, k) => {
    const graf = graficos.filter((g, n) => onde[n] === k).map((g) => g.html).join('');
    // Gráfico no fim da subseção: antes das caixas ele empurrava o título para o pé da folha e
    // abria buraco (medido: 18 páginas contra 17).
    const miolo = `${sobretitulo(`${numero ? `${numero} · ` : ''}${nome}${p.titulo ? ` · ${p.titulo}` : ''}`)}<h2>${titulo(p.frase)}</h2>${blocosDeCenario(p.blocos)}${graf}`;
    return k === 0 ? miolo : `<div class="bwd-sub">${miolo}</div>`;
  });
  const sobra = graficos.filter((g, n) => g.html && !usados.has(n) && g.sempre).map((g) => g.html).join('');
  return pagina(chave || (numero === '05' ? 's04' : `s${numero}`), `${miolos.join('')}${sobra ? `<div class="bwd-sub">${sobretitulo(`${numero ? `${numero} · ` : ''}${nome} · Apêndice`)}${sobra}</div>` : ''}`, numero === '05' ? 'continua' : '');
}

// Termo de tema só casa no começo da palavra: solto, "dívida" casava com "endividadas", e o quadro
// fiscal de um rascunho de dezembro de 2026 foi parar na página de atividade. E cada termo é
// procurado em todos os títulos antes de o seguinte ser tentado, na ordem da lista: o título da
// subseção de curva citava o prêmio eleitoral e puxava para lá o Ibovespa e o dólar; agora "ibov"
// acha a subseção do Ibovespa antes de "elei" entrar.
const RE_TERMO = new Map();
const casaTermo = (termo, texto) => {
  if (!RE_TERMO.has(termo)) RE_TERMO.set(termo, new RegExp(`(?<![\\p{L}\\p{N}])(?:${termo})`, 'iu'));
  return RE_TERMO.get(termo).test(texto);
};
/** Subseção de um tema: termo a termo, na ordem de prioridade, primeiro nos títulos (o tema da subseção) e só depois nas frases, que citam de tudo. */
export function subsecaoDoTema(vivas, termos) {
  for (const campo of ['titulo', 'frase']) {
    for (const t of termos) {
      const k = vivas.findIndex((p) => p[campo] && casaTermo(t, p[campo]));
      if (k >= 0) return k;
    }
  }
  return -1;
}
// Temas dos gráficos fixos, do termo mais específico para o mais geral.
export const TEMAS_DOS_GRAFICOS = {
  treasuries: ['fed(?!\\p{L})', 'federal reserve', 'treasur', 'juro', 'curva', 'infla'],
  brent: ['brent', 'petr[óo]leo', 'commodit', 'energia', 'geopol'],
  ouro: ['ouro', 'cripto', 'bitcoin', 'alternativ'],
  ibovespa: ['ibov', 'bolsa', 'mercado', 'elei', 'choque', 'circuit'],
  dolar: ['d[óo]lar', 'c[âa]mbio', 'ptax'],
  curvas: ['curva', 'juro', 'di(?!\\p{L})', 'pr[ée](?!\\p{L})', 'prefixad', 'ipca\\+', 'tesouro'],
  fiscal: ['fiscal', 'd[íi]vida', 'prim[áa]rio', 'r − g', 'r - g', 'domin'],
};

const normTitulo = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const CORES_SERIE = ['#13285a', '#c9a227', '#8B2C2C', '#6B9BC4'];
let NUMERO_GRAFICO = 15;

/** Gráfico pedido pela pauta: série do painel ou comparação em base 100. Sem dado, sem gráfico. */
function graficoDaPauta(g, painel) {
  const series = (g.series || []).map((id) => serieDoPainel(painel, id)).filter(Boolean);
  if (!series.length) return '';
  const fontes = [...new Set(series.map((x) => x.fonte).filter(Boolean))].join(' · ') || 'Painel macro BW';
  const numero = NUMERO_GRAFICO++;
  if (series.length === 1) {
    const x = series[0];
    return graficoLinhas({ numero, rotulo: `${x.rotulo} · ${x.unidade}`, tit: esc(g.titulo || x.rotulo), series: [{ nome: x.rotulo, cor: CORES_SERIE[0], pontos: recortar(x.pontos, g.janela) }], sufixo: x.sufixo || '', casas: x.casas, fonteTxt: fontes });
  }
  const b = emBase100(series, g.janela);
  if (!b) return '';
  return graficoLinhas({ numero, rotulo: `${series.map((x) => x.rotulo).join(', ')} · base 100 em ${ddmm(b.inicio)}/${b.inicio.slice(2, 4)}`, tit: esc(g.titulo || 'Comparação em base 100'), series: b.series.map((x, i) => ({ nome: x.rotulo, cor: CORES_SERIE[i % CORES_SERIE.length], pontos: x.pontos })), sufixo: '', casas: 0, fonteTxt: fontes });
}

/** Gráficos da pauta para uma seção, cada um preso à subseção que o pediu. */
function graficosDaPauta(subsecoes, painel) {
  return (subsecoes || []).flatMap((sub) => (sub.graficos || []).map((g) => ({ subsecao: sub.titulo, html: graficoDaPauta(g, painel), sempre: true })));
}
const pautaDa = (c, secao) => (c.pauta?.secoes || []).find((x) => x.secao === secao)?.subsecoes || [];

function tesouro(td) {
  if (!td?.titulos?.length) return '';
  const antes = new Map((td.titulosSemanaAntes || []).map((t) => [`${t.titulo}|${t.vencimento}`, t]));
  const ordem = (t) => (t.titulo.includes('Prefixado') ? 0 : t.titulo.includes('IPCA') ? 1 : 2);
  const linhas = td.titulos.filter((t) => !/Selic|Renda\+|Educa\+|IGPM|Juros Semestrais/i.test(t.titulo)).sort((a, b) => ordem(a) - ordem(b) || a.vencimento.localeCompare(b.vencimento)).map((t, i) => {
    const a = antes.get(`${t.titulo}|${t.vencimento}`);
    const ipca = t.titulo.includes('IPCA');
    const tx = (x) => (fin(x) ? `${ipca ? 'IPCA + ' : ''}${num(x, 2)}%` : 'n.d.');
    return { classe: i % 2 ? 'z' : '', c: [`<b>${esc(`${t.titulo.replace('Tesouro ', '')} ${t.vencimento.slice(0, 4)}`)}</b>`, tx(a?.taxaCompra), tx(t.taxaCompra), fin(a?.taxaCompra) ? `${sinal(Math.round((t.taxaCompra - a.taxaCompra) * 100), 0)} bps` : 'n.d.'] };
  });
  return `${tabelaPreta(['Título (Tesouro Direto)', ddmm(td.semanaAntes), ddmm(td.data), 'Variação'], linhas, { classe: 'num' })}${fonte(td.fonte)}`;
}

// ------------------------------------------------------------------ visão por classe, riscos, fechamento

// Banda de Fundos Imobiliários no Conservador (Revisão 2): assimétrica e só uma sub-classe.
const NOTA_FII_CONSERVADOR = 'Conservador: banda 0 · 0 · 5, só Papel High Grade';

/** "O que entra em cada classe": texto fixo do sistema (DEFINICOES_CLASSES), nunca do modelo. */
function definicoes(c) {
  const def = c.definicoes || {};
  const lista = classesDaCarta(c).filter((cl) => def[cl]);
  if (!lista.length) return '';
  return `<p class="bwd-graf-rot">O que entra em cada classe</p>${tabelaPreta(['Classe', 'Definição'], lista.map((cl, i) => ({ classe: i % 2 ? 'z' : '', c: [`<b>${esc(cl)}</b>`, esc(def[cl])] })), { classe: 'definicoes' })}`;
}

function classes(c, sec) {
  if (!sec) return '';
  const leitura = Object.fromEntries((sec.blocos || []).filter((b) => b.tipo === 'classe').map((b) => [b.titulo, b.texto]));
  const diretriz = Object.fromEntries((sec.blocos || []).filter((b) => b.tipo === 'diretriz').map((b) => [b.titulo, b.texto]));
  const extras = (sec.blocos || []).filter((b) => !['classe', 'diretriz'].includes(b.tipo));
  const linhas = ordenadas(c).map((l, i) => {
    const p = posicao(l.score, l.classe);
    const d = fin(l.anterior) ? l.score - l.anterior : 0;
    return { classe: i % 2 ? 'z' : '', c: [`<b>${esc(l.classe)}</b><small style="color:${p.cor}">${esc(p.nome)}</small>${l.classe === 'Fundos Imobiliários' ? `<small>${NOTA_FII_CONSERVADOR}</small>` : ''}`, `<span class="sc">${l.score}</span><span class="seta ${d > 0 ? 'sobe' : d < 0 ? 'desce' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : '='}</span>`, corpo(leitura[l.classe] || ''), esc(String(diretriz[l.classe] || '').replace(/\*/g, ''))] };
  });
  return pagina('s06', `${sobretitulo('06 · Visão por classe de ativo')}<h2>${titulo(sec.manchete)}</h2>
    ${definicoes(c)}
    ${tabelaPreta(['Classe', 'Score', `Leitura de ${nomeMes(c.mes)}`, 'Diretriz de implementação'], linhas, { classe: 'classes' })}
    ${fonte(`Comitê de Investimentos BW${c.comite ? ` · ${dt(c.comite)}` : ''}`)}
    ${extras.map((b) => `<div class="bwd-caixa azul"><span>${esc(b.titulo || '')}</span>${blocoDeTexto(b.texto)}</div>`).join('')}`);
}

function riscos(sec) {
  if (!sec) return '';
  const lista = (sec.blocos || []).filter((b) => b.tipo === 'risco');
  return pagina('s06', `${sobretitulo('07 · Riscos a monitorar')}<h2>${titulo(sec.manchete)}</h2>
    <div class="bwd-riscos">${lista.map((b, i) => `<div><b class="n">${String(i + 1).padStart(2, '0')}</b><div><p class="t">${esc(b.titulo)}</p>${blocoDeTexto(b.texto)}</div></div>`).join('')}</div>`, 'continua');
}

/** "04/11: decisão do Copom. 30/11: …" → linhas do calendário. */
export function calendario(texto) {
  const itens = [];
  const re = /(\d{2}\/\d{2}|[A-ZÁÉÍÓÚ][a-zçãéí]+(?: de [a-zç]+)?)\s*[:·]\s*([^.]+)\./g;
  for (const m of String(texto || '').replace(/\*/g, '').matchAll(re)) itens.push({ quando: m[1], o: cap(m[2].trim()) });
  return itens;
}

/** O disclaimer das cartas, igual na técnica e na dos clientes. `fecha` é a data de fechamento já em DD/MM/AAAA. */
export function disclaimerInstitucional(fecha) {
  return `Documento produzido pelo Comitê de Investimentos da Brazil Wealth com finalidade exclusivamente informativa. Opiniões e recomendações refletem a visão da casa na data de fechamento${fecha ? ` (${fecha})` : ''} e podem mudar sem aviso prévio. Projeções e cenários usam informações públicas e análise interna e não garantem retorno nem protegem contra perdas. Investimentos envolvem riscos, incluindo perda do principal. Rentabilidade passada não garante rentabilidade futura. As alocações sugeridas devem ser adequadas ao perfil de risco (suitability) do investidor. A Brazil Wealth não comenta preferência eleitoral; eventos políticos são tratados apenas pelo efeito sobre preços de ativos.`;
}

function fechamento(c, secRiscos, secCapa) {
  const mon = (secRiscos?.blocos || []).find((b) => b.tipo === 'monitoramento');
  const cal = calendario(mon?.texto);
  const sobre = secCapa?.blocos?.find((b) => /sobre esta/i.test(b.titulo || ''));
  const prox = (() => { const [a, m] = c.mes.split('-').map(Number); return m === 12 ? `Janeiro de ${a + 1}` : `${cap(MESES[m])} de ${a}`; })();
  const fecha = dt(c.painel?.referencia) || '';
  return `<section class="bwd-escura bwd-fim">
    <div class="bwd-topo">${logo(true)}<span>Calendário · Notas finais · Disclaimer</span></div>
    ${cal.length ? `<p class="bwd-ouro-rot">Calendário da próxima janela</p><div class="bwd-cal">${cal.map((x) => `<div><b>${esc(x.quando)}</b><span>${esc(x.o)}</span></div>`).join('')}</div>` : ''}
    <h2 class="bwd-fim-tese">${rico(c.tese ? c.tese.split(/[:;]/)[0] + '.' : '')}</h2>
    <div class="bwd-fim-cols">
      ${sobre ? `<div><p class="bwd-ouro-rot">Sobre esta edição</p><p>${esc(sobre.texto.replace(/\*/g, ''))} Alocações por perfil calculadas pelo motor BW (Híbrido, liquidez zero).</p></div>` : ''}
      <div><p class="bwd-ouro-rot">Carteiras recomendadas</p><p>A Carta Macro define o posicionamento por classe. Nomes, fundos e veículos ficam nas <em>Carteiras Recomendadas</em>, distribuídas em paralelo.</p></div>
    </div>
    <p class="bwd-ouro-rot linha">Disclaimer institucional</p>
    <p class="bwd-disclaimer">${disclaimerInstitucional(fecha)}</p>
    <div class="bwd-fim-pe"><div><p>Brazil Wealth · Comitê de Investimentos</p><small>Consultoria de investimentos independente · CVM</small></div><div class="prox"><b>Próxima edição</b><span>${esc(prox)}</span></div></div>
  </section>`;
}

// ------------------------------------------------------------------ documento

/** HTML do documento inteiro. `ordem` é a ordem dos grupos de seções. */
export function documentoDaCarta(c, grupos, ordem, { semCaixasDeMargem = false } = {}) {
  CONTEXTO_KICKER = c;
  NUMERO_GRAFICO = 15;
  const secoes = ordem.flatMap((g) => grupos[g]?.secoes || []);
  const por = Object.fromEntries(secoes.map((s) => [s.id, s]));
  const m = c.painel;
  const curvas = m?.juros?.curvaAtual ? [
    graficoCurva({ numero: 4, rotulo: 'Curva pré (DI) · ANBIMA', tit: 'Curva pré por vértice, contra o fim do mês anterior.', atual: m.juros.curvaAtual, antes: m.juros.curvaMesAntes, campo: 'pre', refs: fin(m.juros.selic?.valor) ? [{ valor: m.juros.selic.valor, rotulo: `Selic ${num(m.juros.selic.valor, 2)}%` }] : [], fonteTxt: `Anbima · Curva Zero · ${dt(m.juros.curvaAtual.data)}` }),
    graficoCurva({ numero: 5, rotulo: 'Curva de juro real (IPCA+) · ANBIMA', tit: 'Juro real por vértice e o <em>limiar de alerta de 8%</em>.', atual: m.juros.curvaAtual, antes: m.juros.curvaMesAntes, campo: 'ipca', refs: [{ valor: 8, rotulo: 'Limiar de alerta · dominância fiscal', cor: '#b5413f' }], fonteTxt: `Anbima · ETTJ IPCA · ${dt(m.juros.curvaAtual.data)}` }),
    graficoCurva({ numero: 6, rotulo: 'Inflação implícita por vértice', tit: 'Implícita contra a <em>meta e o teto</em>.', atual: m.juros.curvaAtual, antes: m.juros.curvaMesAntes, campo: 'implicita', refs: [{ valor: 4.5, rotulo: 'Teto 4,50%', cor: '#b5413f' }, { valor: 3, rotulo: 'Meta 3,00%', cor: '#3f8f5a' }], fonteTxt: `Anbima · ${dt(m.juros.curvaAtual.data)}` }),
  ].join('') : '';
  GRADE = ordenadas(c);
  const it = m?.internacional || {};
  const tsy = (it.treasuries?.serie || []);
  const brent = graficoBarrasMensais({ numero: 7, rotulo: 'Brent · fechamento mensal', tit: 'Brent futuro, primeiro contrato não vencido, em US$ por barril.', serie: it.brent?.serie, prefixo: 'US$ ', fonteTxt: it.brent?.fonte || 'Yahoo Finance' });
  const treasuries = graficoLinhas({ numero: 8, rotulo: 'Treasuries · 2 e 10 anos', tit: 'Rendimento dos títulos do Tesouro americano, % ao ano.', series: [{ nome: '10 anos', cor: '#13285a', pontos: tsy.map((p) => ({ data: p.data, valor: p.y10 })) }, { nome: '2 anos', cor: '#8aa4c8', pontos: tsy.map((p) => ({ data: p.data, valor: p.y2 })) }], fonteTxt: 'U.S. Department of the Treasury' });
  const ouro = par(
    graficoLinhas({ numero: 9, rotulo: 'Ouro', tit: 'US$ por onça, COMEX.', series: [{ nome: 'Ouro', cor: '#b08a1e', pontos: it.ouro?.serie }], sufixo: '', casas: 0, fonteTxt: it.ouro?.fonte || 'Yahoo Finance', meia: true }),
    graficoLinhas({ numero: 10, rotulo: 'Bitcoin', tit: 'US$ por unidade.', series: [{ nome: 'Bitcoin', cor: '#6B4E8C', pontos: it.bitcoin?.serie }], sufixo: '', casas: 0, fonteTxt: it.bitcoin?.fonte || 'FRED', meia: true }));
  const mercado = par(
    graficoLinhas({ numero: 11, rotulo: 'Ibovespa', tit: 'Pontos, fechamento diário.', series: [{ nome: 'Ibovespa', cor: '#13285a', pontos: m?.bolsa?.serie }], sufixo: '', casas: 0, fonteTxt: m?.bolsa?.fonte || 'B3', meia: true }),
    graficoLinhas({ numero: 12, rotulo: 'Dólar (PTAX)', tit: 'R$ por US$.', series: [{ nome: 'PTAX', cor: '#8B2C2C', pontos: m?.cambio?.serie }], sufixo: '', casas: 2, fonteTxt: m?.cambio?.fonte || 'BCB', meia: true }));
  const fiscal = `${mapaFiscal({ numero: 13, painel: m })}${par(graficoPrimario({ numero: 14, painel: m }), cartoesFiscais(m))}`;
  const resumo = por.resumo;
  const html = `<div class="bwd${semCaixasDeMargem ? ' sem-caixas' : ''}">
    ${capa(c, por.capa)}
    ${sumario(c, secoes, por.capa)}
    ${resumo ? pagina('s01', `${sobretitulo('01 · Resumo executivo')}<h2>${titulo(resumo.manchete)}</h2>
      <div class="bwd-fatos">${(resumo.blocos || []).filter((b) => b.tipo === 'fato' || b.tipo === 'paragrafo').map((b, i) => {
        const tt = String(b.titulo || '').replace(/^\s*0?\d+\s*/, '');
        return `<div><b class="n">${String(i + 1).padStart(2, '0')}</b><div><p class="t">${esc(tt)}</p>${blocoDeTexto(b.texto)}</div></div>`;
      }).join('')}</div>${distribuicao(c)}`) : ''}
    ${por.posicionamento ? pagina('s02', `${sobretitulo('02 · Posicionamento tático por classe')}<h2>${titulo(por.posicionamento.manchete)}</h2>
      ${termometros(c)}
      <div class="bwd-colunas${(por.posicionamento.blocos || []).length >= 4 ? ' n4' : ''}">${(por.posicionamento.blocos || []).map((b) => `<div><p class="t">${titulo(b.titulo || '')}</p>${blocoDeTexto(b.texto)}</div>`).join('')}</div>`) : ''}
    ${alocacao(c, por.alocacao)}
    ${por.especial ? paginasDeCenario(por.especial, '', `Em foco · ${c.pauta?.especial?.sobretitulo || por.especial.titulo}`, graficosDaPauta(c.pauta?.especial?.subsecoes, m), { chave: 'esp' }) : ''}
    ${por.internacional ? paginasDeCenario(por.internacional, '03', 'Cenário internacional', [
      ...graficosDaPauta(pautaDa(c, 'internacional'), m),
      { temas: [TEMAS_DOS_GRAFICOS.treasuries], html: treasuries, sempre: true },
      { temas: [TEMAS_DOS_GRAFICOS.brent], html: brent, sempre: true },
      { temas: [TEMAS_DOS_GRAFICOS.ouro], html: ouro },
    ]) : ''}
    ${por.domestico ? paginasDeCenario(por.domestico, '04', 'Cenário doméstico', [
      ...graficosDaPauta(pautaDa(c, 'domestico'), m),
      { temas: [TEMAS_DOS_GRAFICOS.ibovespa, TEMAS_DOS_GRAFICOS.dolar], html: mercado, sempre: true },
      { temas: [TEMAS_DOS_GRAFICOS.curvas], html: `${curvas}${tesouro(m?.tesouroDireto)}`, sempre: true },
    ]) : ''}
    ${por.economia ? paginasDeCenario(por.economia, '04', 'Cenário doméstico', [
      ...graficosDaPauta(pautaDa(c, 'economia'), m),
      { temas: [TEMAS_DOS_GRAFICOS.fiscal], html: fiscal, sempre: true },
    ]) : ''}
    ${por.politica ? paginasDeCenario(por.politica, '05', 'Política', graficosDaPauta(pautaDa(c, 'politica'), m)) : ''}
    ${classes(c, por.classes)}
    ${riscos(por.riscos)}
    ${fechamento(c, por.riscos, por.capa)}
  </div>`;
  // Gráficos numerados na ordem de leitura. Os fixos nascem com número próprio, mas a subseção em
  // que cada um cai muda a cada mês: a carta de dezembro de 2026 saía com 3, 1, 2, 15, 8...
  let n = 0;
  return html.replace(/(<p class="bwd-graf-rot">Gráfico )\d+/g, (_, a) => `${a}${++n}`);
}

/** Rodapé de cada página clara (caixas de margem do @page), como nas cartas. Capa e fechamento usam a página "escura", sem margem. */
export function rodapeDaCarta(c) {
  const mes = `${nomeMes(c.mes).toUpperCase()} ${c.mes.slice(0, 4)}`;
  return `@bottom-left { content: "CARTA MACROECONÔMICA · ${mes} · CONFIDENCIAL"; font: 500 6.5pt Archivo, sans-serif; letter-spacing: 0.18em; color: #6b6b6b; }
    @bottom-right { content: "BRAZILWEALTH.COM.BR   " counter(page, decimal-leading-zero); font: 600 6.5pt Archivo, sans-serif; letter-spacing: 0.18em; color: #13285a; }`;
}

// Capa e fechamento: página sem margem nem rodapé. Vai DEPOIS da regra geral injetada na hora de
// imprimir: com a ordem invertida, o Chrome aplicou a margem geral também à capa.
/** Uma página nomeada por seção, com o logo à esquerda e o sobretítulo à direita no topo de cada folha. */
export function paginasNomeadas(c) {
  return Object.entries(KICKERS).map(([chave, k]) => paginaNomeada(`bw-${chave}`, k(c))).join('\n');
}

const LOGO_DA_MARGEM = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='96' height='15'><text x='0' y='12.5' font-family='Archivo,Helvetica,Arial' font-size='13' fill='%231c1c1c'>BRAZIL</text><text x='57' y='12.5' font-family='Georgia,serif' font-size='8' fill='%231c1c1c'>wealth</text><rect x='88' y='2.5' width='1' height='11' fill='%231c1c1c'/></svg>").replace(/%2523/g, '%23');
/** Regra de uma página nomeada: logo à esquerda e sobretítulo à direita no topo de cada folha dela. */
export function paginaNomeada(nome, kicker) {
  return `@page ${nome} { @top-left { content: url("${LOGO_DA_MARGEM}"); vertical-align: bottom; padding-bottom: 5mm; } @top-right { content: "${String(kicker).toUpperCase()}"; font: 500 6.5pt Archivo, sans-serif; letter-spacing: 0.24em; color: #6b6b6b; vertical-align: bottom; padding-bottom: 5mm; } }`;
}

export const PAGINA_ESCURA = '@page escura { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }';

/** Safari (e o WebView do iPhone) imprime sem caixa de margem do @page. */
export function navegadorSemCaixasDeMargem(ua = globalThis.navigator?.userAgent || '') {
  return /safari/i.test(ua) && !/chrome|chromium|crios|fxios|edg|android/i.test(ua);
}
