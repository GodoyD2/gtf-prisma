// Proposta de alocação da Brazil Wealth (Agente 7), 16:9, na identidade das cartas: azul-marinho e
// dourado, Archivo no texto, serifa itálica nos títulos e números. Estrutura do deck de referência
// da casa (proposta Leonardo Zortea, out/2026): capa, alinhamento, perfil, carteira atual,
// diagnóstico, cenário do Comitê, alocação, implementação, tributação, liquidez, custos e proposta
// comercial, execução em fases e próximos passos.
//
// O leitor é o CLIENTE. Nenhum código interno sai aqui: AID, gatilho, marca entre colchetes, tier e
// cartão ficam na análise e na tela da mesa; a tradução é uma só, em bwp-linguagem.js. Tabela, KPI
// e gráfico saem da análise; título e pontos vêm do texto conferido do modelo
// (api/_bwp-apresentacao.js), com título de reserva quando o dele foi recusado. Prefixo bwa-.

import * as fmt from './fmt.js';
import { esc } from './ui.js';
import { taxaEmTexto, equivalenteBruto } from './taxa.js';
import { alvoDaProposta } from './bwp-alvo.js';
import { nomeDoAchado, temaDoAchado, PRIORIDADE, SO_PARA_A_MESA, nomesDasPosicoes, RE_CODIGO } from './bwp-linguagem.js';

const fin = Number.isFinite;
const R = (v) => (fin(v) ? fmt.moeda(v, true) : '–');
const P = (v, c = 1) => (fin(v) ? `${fmt.numero(v, c)}%` : '–');
const CLASSES = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'Multimercados', 'RV Conservadora', 'RV Agressiva', 'RV Exterior', 'Alternativos', 'Previdência'];
const COR_CLASSE = {
  'RF Pós-fixada': '#1E3A5F', 'RF Inflação': '#2E5C8A', 'RF Pré': '#4A7BA8', 'RF Exterior': '#6B9BC4', Multimercados: '#7A7A7A',
  'RV Conservadora': '#8B2C2C', 'RV Agressiva': '#B84545', 'RV Exterior': '#D87575', Alternativos: '#6B4E8C', Previdência: '#B5B5B5',
};
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesCurto = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? `${MESES[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}` : 'n.d.');
const rico = (t) => esc(t || '').replace(/(R\$\s?[\d.]+(?:,\d+)?|[−-]?\d[\d.]*(?:,\d+)?\s?(?:%|pp))/g, '<em>$1</em>');
const pedacos = (lista, n) => Array.from({ length: Math.max(1, Math.ceil(lista.length / n)) }, (_, i) => lista.slice(i * n, i * n + n));

const TITULARIDADE = { PF: 'Pessoa física', PJ: 'Pessoa jurídica', 'PF+PJ': 'Pessoa física e jurídica', 'não_declarado': 'A confirmar' };
const OBJETIVO = { preservacao: 'Preservação de capital', renda: 'Geração de renda', crescimento: 'Crescimento de patrimônio', sucessao: 'Planejamento sucessório', evento: 'Evento programado', reducao_custo: 'Redução de custos', 'não_declarado': 'A confirmar' };
const PAIS = { BR: 'Brasil', US: 'Estados Unidos', PT: 'Portugal', '[A CONFIRMAR]': 'A confirmar' };
const objetivo = (o) => OBJETIVO[o] || (o ? o[0].toUpperCase() + o.slice(1) : 'A confirmar');
const SOLIDEZ = { 1: 'Primeira linha', 2: 'Segunda linha', 3: 'Fora do filtro de solvência', 'sem dados': 'Sem dados públicos' };
const REGIME = { Isento: 'Isento de IR', Regressiva: 'Tabela regressiva (22,5% a 15%)', 'Come-cotas': 'Fundo com come-cotas', 'Ganho de capital': 'Ganho de capital (15%)', Exterior: 'Ativo no exterior', Previdência: 'Previdência' };
const PRAZO = { Imediata: 'Imediata (D+0 e D+1)', Curto: 'Até 90 dias', Médio: '91 dias a 2 anos', Longo: '2 a 5 anos', Ilíquido: 'Acima de 5 anos', 'Não classificado': 'A classificar' };
const COR_PRAZO = { Imediata: '#1E3A5F', Curto: '#2E5C8A', Médio: '#6B9BC4', Longo: '#c9a227', Ilíquido: '#8B2C2C', 'Não classificado': '#B5B5B5' };

// Como cada classe é montada, pela visão da casa (cartões de universo). É o "veículo" e o
// "critério" da página de implementação; nada aqui é ativo que o diagnóstico não nomeia.
const VEICULO = {
  'RF Pós-fixada': ['Tesouro Selic, CDB, LCI e LCA de banco de primeira linha', 'Solidez do emissor antes da taxa; até a garantia do FGC por instituição'],
  'RF Inflação': ['Tesouro IPCA+ e debêntures incentivadas', 'Vértices curtos e intermediários; juro real contra a referência do Tesouro'],
  'RF Pré': ['Tesouro Prefixado e CDB prefixado de primeira linha', 'Prazo casado com a leitura de juros do Comitê'],
  'RF Exterior': ['ETF irlandês de acumulação em dólar (LQDE, AGGG, IDTL)', 'Sem imposto sucessório americano; renda reinvestida no fundo'],
  Multimercados: ['Sem novas aplicações', 'Alvo zero na política da casa; posição existente tolerada até o teto da banda'],
  'RV Conservadora': ['Carteira de ações conservadoras da casa', 'Até 15% por ação e 30% por setor'],
  'RV Agressiva': ['Fora do universo recomendado pela casa', 'Exposição a definir com a equipe BW'],
  'RV Exterior': ['ETF irlandês de acumulação (CSPX, UDVD, XMEU, EIMI)', 'Exterior como redutor de risco da carteira'],
  Alternativos: ['FIIs da carteira recomendada da casa', 'Filtro estrutural antes do rendimento; até 20% por fundo'],
  Previdência: ['Plano existente', 'Mantido até o teto da banda; sem resgate por reflexo'],
};

/** Posição pela régua da carta, em português de cliente. */
function posicaoDoScore(score, classe) {
  if (!fin(score)) return '–';
  if (classe === 'Multimercados' || classe === 'Previdência') return score > 0 ? 'Posição tática' : 'Sem alocação';
  return score >= 90 ? 'Sobrepeso forte' : score >= 60 ? 'Sobrepeso' : score >= 40 ? 'Neutro' : score >= 11 ? 'Subpeso' : 'Subpeso forte';
}

/** Achado na linguagem de cliente: prioridade, tema, nome, posições pelo nome e o valor. */
function magnitude(g) {
  if (fin(g.principal)) return R(g.principal);
  if (Array.isArray(g.anual)) return `${R(g.anual[0])} a ${R(g.anual[1])} por ano`;
  if (fin(g.anual)) return `${R(g.anual)} por ano`;
  if (Array.isArray(g.noAto)) return `${R(g.noAto[0])} a ${R(g.noAto[1])} no ato`;
  return '–';
}
const chipPrioridade = (sev) => `<span class="bwa-chip p-${sev}">${PRIORIDADE[sev] || 'Atenção'}</span>`;
const chip = (marca) => `<span class="bwa-chip m-${marca.toLowerCase().replace(/\s+/g, '-')}">${esc(marca)}</span>`;

function taxaCelula(x, titularidade = 'PF') {
  const t = taxaEmTexto(x);
  if (!t) return '<span class="bwa-mudo">–</span>';
  const e = equivalenteBruto(x, { titularidade: titularidade === 'não_declarado' ? 'PF' : titularidade });
  return `${esc(t)}${e ? `<small class="bwa-mudo bwa-eq">bruto ${esc(taxaEmTexto(e))}</small>` : ''}`;
}
/** Referência de taxa da classe no Tesouro Direto que a carta fotografou. */
function referencia(d, classe) {
  const r = d.carta?.referencias?.[classe];
  if (!r?.length) return '';
  return r.map((t) => `${esc(t.titulo.replace('Tesouro ', ''))}: ${esc(t.indexador === 'CDI+' ? `Selic + ${fmt.numero(t.taxa, 2)}%` : taxaEmTexto(t))}`).join('<br>');
}

function slide(n, total, rodape, { sobre, titulo, corpo, pontos = [], classe = '' }) {
  return `<section class="bwa-slide ${classe}">
    <header class="bwa-cab"><div class="bwa-logo"><b>BRAZIL</b><span>wealth</span><i></i></div><span>${esc(sobre)}</span></header>
    <h2 class="bwa-tit">${rico(titulo)}</h2>
    <div class="bwa-corpo">${corpo}${pontos.length ? `<ul class="bwa-pontos">${pontos.map((p) => `<li>${rico(p)}</li>`).join('')}</ul>` : ''}</div>
    <footer class="bwa-pe"><span>${esc(rodape)}</span><b>${String(n).padStart(2, '0')} / ${String(total).padStart(2, '0')}</b></footer>
  </section>`;
}
const tabela = (cab, linhas, classe = '') => `<table class="bwa-tab ${classe}"><thead><tr>${cab.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${linhas.map((l, i) => `<tr class="${i % 2 ? 'z' : ''}">${l.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const kpis = (itens) => `<div class="bwa-kpis">${itens.filter(Boolean).map(([r, v, n]) => `<div><span>${esc(r)}</span><b>${v}</b>${n ? `<small>${esc(n)}</small>` : ''}</div>`).join('')}</div>`;
const lista = (itens) => `<ul class="bwa-lista">${itens.map((x) => `<li>${x}</li>`).join('')}</ul>`;

/**
 * Ressalvas da proposta em palavras de cliente, cada uma com a marca que o deck de referência usa:
 * "A confirmar" (falta dado do cliente), "Preliminar" (a casa ainda revisa), "Definido" (veio da
 * reunião) e "Informativo". Substitui as perguntas da Fase 1, que são escritas para a mesa.
 */
export function ressalvasDoCliente(d) {
  const p = d.proposta; const b = p.bloco0 || {}; const a = d.analise;
  const out = [];
  const add = (marca, texto) => out.push({ marca, texto });
  for (const x of b.premissasReuniao || []) if (x.definicao) add('Definido', x.definicao);
  if (!b.titularidade || b.titularidade === 'não_declarado') add('A confirmar', 'Titularidade da carteira, pessoa física ou jurídica. A tributação foi calculada como pessoa física.');
  if (!b.perfil || b.perfil === 'não_declarado') add('A confirmar', 'Perfil de risco. Sem ele a alocação proposta não tem banda de referência.');
  if (!b.objetivoPrimario || b.objetivoPrimario === 'não_declarado') add('A confirmar', 'Objetivo principal do patrimônio.');
  if (!b.necessidadeCaixa || b.necessidadeCaixa.tipo === 'não_declarado') add('A confirmar', 'Necessidade de caixa: retirada mensal, evento com data ou nenhuma.');
  const com = (f) => (p.posicoes || []).filter((x) => (x.flags || []).includes(f));
  for (const x of com('[NÃO IDENTIFICADO]')) add('A confirmar', `Natureza do ativo "${x.descricao || 'sem nome'}".`);
  const conf = com('[A CONFIRMAR]').filter((x) => !(x.flags || []).includes('[NÃO IDENTIFICADO]'));
  if (conf.length) add('A confirmar', `Dados da fonte a confirmar em ${conf.length === 1 ? '1 posição' : `${conf.length} posições`}: ${nomesDasPosicoes(conf.map((x) => x.aid), p.posicoes)}.`);
  for (const dv of b.divergenciasCall || []) add('A confirmar', String(dv).replace(/\[A CONFIRMAR\]\s*/g, ''));
  if ((p.posicoes || []).some((x) => x.moeda === 'USD' && !fin(x.cambio))) add('A confirmar', 'Cotação do dólar para converter as posições no exterior.');
  for (const c of (b.custodias || []).filter((y) => !y.reconciliada)) add('A confirmar', `Saldo e posições na ${c.nome}${c.dataExtrato ? `, extrato de ${fmt.data(c.dataExtrato)}` : ''}.`);
  const cegas = com('[P/L CEGO]').length;
  if (cegas) add('Informativo', `O extrato não traz o custo de aquisição de ${cegas === 1 ? '1 posição' : `${cegas} posições`}: o resultado acumulado dela${cegas === 1 ? '' : 's'} não é calculado.`);
  const emRevisao = [...new Set((a.vigencias || []).filter((v) => v.situacao !== 'vigente').flatMap((v) => v.classes || []))];
  if (emRevisao.length) add('Preliminar', `Recomendação de ativos em ${emRevisao.join(', ')} sujeita à revisão periódica da carteira recomendada da casa.`);
  return out;
}

/** Alvo da proposta por classe: pesos da carta, com multimercado e previdência tolerados. */
function alvosDaCarta(d) {
  const a = d.analise; const perfil = d.proposta.bloco0?.perfil;
  return alvoDaProposta(a.alocacao.classes, d.carta?.pesos?.[perfil] || a.alocacao.alvoMotor);
}

/** Blocos da apresentação, na ordem do deck de referência da casa. */
export function slidesDaProposta(d) {
  const p = d.proposta; const a = d.analise; const ap = p.apresentacao || { slides: {} };
  const b = p.bloco0 || {};
  // Texto gravado antes da trava de linguagem pode trazer código ou jargão de mesa: sai na leitura.
  const limpo = (x) => (x && !RE_CODIGO.test(x) && !/\btier\b|\bmesa\b|gatilho|dor prim|agente \d|\[A CONFIRMAR\]|cart[aã]o de universo|\b\d{4}-\d{2}\b/i.test(x) ? x : null);
  // Slide de tabela cheia cabe três pontos numa linha; o quarto encavalava no rodapé (alocação, 05/11/2026).
  const MAX_PONTOS = { alocacao: 3, implementacao: 3, produtos: 3, tributacao: 3, liquidez: 3, custos: 3 };
  const t = (chave, reserva) => ({ titulo: limpo(ap.slides?.[chave]?.titulo) || reserva, pontos: (ap.slides?.[chave]?.pontos || []).filter(limpo).slice(0, MAX_PONTOS[chave] || 4) });
  const dor = a.dor;
  const nomes = (aids, max = 3) => nomesDasPosicoes(aids, p.posicoes, max) || 'carteira como um todo';
  // Mesmo achado em várias posições vira uma linha só, com as posições juntas e o valor somado.
  const porId = new Map();
  for (const g of a.gatilhos.filter((x) => !SO_PARA_A_MESA.has(x.id))) {
    const x = porId.get(g.id);
    if (!x) { porId.set(g.id, { ...g, aids: [...g.aids] }); continue; }
    x.aids.push(...g.aids);
    if (fin(g.principal)) x.principal = (x.principal || 0) + g.principal;
    if (fin(g.anual) && fin(x.anual)) x.anual += g.anual;
    if ('CAMI'.indexOf(g.sev) < 'CAMI'.indexOf(x.sev)) x.sev = g.sev;
  }
  const achados = [...porId.values()].sort((x, y) => 'CAMI'.indexOf(x.sev) - 'CAMI'.indexOf(y.sev));
  const alvos = alvosDaCarta(d);
  const S = [];
  let secao = 0;
  const sobre = (nome) => `${String(++secao).padStart(2, '0')} · ${nome}`;

  // capa
  const carta = d.carta?.mes ? `Carta Macro BW ${mesCurto(d.carta.mes)}` : 'Carta Macro BW';
  S.push({ capa: true, secao: 'Capa', html: () => `<section class="bwa-slide bwa-capa">
    <div class="bwa-topo"><div class="bwa-logo claro"><b>BRAZIL</b><span>wealth</span><i></i></div><span>Proposta de alocação · Confidencial</span></div>
    <div class="bwa-capa-meio"><p class="bwa-selo"><b>${esc(p.revisao || 'R1')}</b><span>${esc(p.status || 'Preliminar')} · ${esc(fmt.data(b.dataAnalise || new Date().toISOString().slice(0, 10)))}</span></p>
      <h1>${esc(b.cliente || 'Cliente')}</h1>
      ${limpo(ap.fraseTese) ? `<p class="bwa-capa-tese">${rico(ap.fraseTese)}</p>` : ''}</div>
    <div class="bwa-capa-kpis"><div><span>Patrimônio</span><b>${R(a.pl)}</b></div><div><span>Perfil</span><b>${esc(b.perfil && b.perfil !== 'não_declarado' ? b.perfil : 'A confirmar')}</b></div><div><span>Objetivo</span><b>${esc(objetivo(b.objetivoPrimario))}</b></div><div><span>Referência macro</span><b>${esc(carta)}</b></div></div>
  </section>` });

  // alinhamento e ressalvas
  const rs = ressalvasDoCliente(d);
  S.push({ secao: 'Alinhamento e ressalvas', sobre: sobre('Alinhamento e ressalvas'), titulo: rs.some((x) => x.marca === 'Definido') ? 'O que ficou definido na reunião e o que ainda falta confirmar.' : 'O que esta proposta assume e o que ainda falta confirmar.',
    corpo: rs.length ? `<div class="bwa-ressalvas">${rs.slice(0, 10).map((x) => `<div>${chip(x.marca)}<p>${esc(x.texto)}</p></div>`).join('')}</div>` : '<p class="bwa-nota">Sem ressalvas: todos os dados da proposta foram confirmados com o cliente.</p>' });

  // perfil, objetivos e restrições
  const nec = b.necessidadeCaixa || {};
  const caixa = nec.tipo === 'mensal' ? `Retirada de ${R(nec.valor)} por mês a partir de ${esc(nec.inicio)}` : nec.tipo === 'evento' ? `Evento de ${R(nec.valor)}${nec.data ? ` em ${esc(fmt.data(nec.data))}` : ''}` : nec.tipo === 'nenhuma' ? 'Sem necessidade de caixa declarada' : 'A confirmar';
  const manter = (b.manter || []).map((aid) => p.posicoes.find((x) => x.aid === aid)?.descricao || null).filter(Boolean);
  const restricoes = [...(b.restricoes || []).map(esc), ...manter.map((x) => `Manter ${esc(x)}`)];
  S.push({ secao: 'Perfil e objetivos', sobre: sobre('Perfil e objetivos'), titulo: `${objetivo(b.objetivoPrimario)}${fin(b.horizonteAnos) ? ` em horizonte de ${b.horizonteAnos} anos` : ''}, perfil ${b.perfil && b.perfil !== 'não_declarado' ? b.perfil.toLowerCase() : 'a confirmar'}.`,
    corpo: `<div class="bwa-cartoes">
      <div><p class="bwa-rot">Objetivos declarados</p>${lista([`Objetivo: ${esc(objetivo(b.objetivoPrimario))}`, `Horizonte: ${fin(b.horizonteAnos) ? `${b.horizonteAnos} anos` : 'a confirmar'}`, `Caixa: ${caixa}`])}</div>
      <div><p class="bwa-rot">Situação</p>${lista([`Titularidade: ${esc(TITULARIDADE[b.titularidade] || 'A confirmar')}`, `Residência fiscal: ${esc(PAIS[b.residenciaFiscal] || b.residenciaFiscal || 'Brasil')}`, `Investidor qualificado: ${b.qualificado ? 'sim' : 'não'}`, `Custódias: ${esc((b.custodias || []).map((c) => c.nome).join(', ') || 'a informar')}`])}</div>
      <div class="escuro"><p class="bwa-rot">Restrições e posições mantidas</p>${restricoes.length ? lista(restricoes) : '<p class="bwa-nota">Nenhuma restrição declarada.</p>'}</div>
    </div>` });

  // carteira atual
  const vis = t('visao', `Patrimônio de ${R(a.pl)} em ${a.selo.posicoes} posições.`);
  const barras = a.alocacao.classes.filter((c) => c.valor > 0).sort((x, y) => y.valor - x.valor).map((c) => `<div class="bwa-barra"><span>${esc(c.classe)}</span><i style="width:${Math.max(1, c.pct)}%;background:${COR_CLASSE[c.classe]}"></i><b>${P(c.pct)}</b></div>`).join('');
  S.push({ secao: 'Carteira atual', sobre: sobre('Carteira atual'), ...vis, corpo: `${kpis([['Patrimônio', R(a.pl)], ['Isento de IR', P(a.tributacao.pctIsento)], ['Liquidez imediata', P(a.liquidez.pctImediata), fin(a.liquidez.reservaMinPct) ? `mínimo do perfil: ${P(a.liquidez.reservaMinPct, 0)}` : null], ['Custo estimado', `${fmt.numero(a.custos.pctTotal, 2)}% a.a.`]])}<div class="bwa-barras">${barras}</div>` });

  // composição detalhada
  const ordenadas = [...p.posicoes].sort((x, y) => CLASSES.indexOf(x.classe) - CLASSES.indexOf(y.classe) || y.valor - x.valor);
  const semCusto = p.posicoes.some((x) => !fin(x.aplicado));
  const secComp = sobre('Composição');
  for (const [i, parte] of pedacos(ordenadas, 13).entries()) {
    S.push({ secao: 'Composição', sobre: `${secComp}${i ? ' · cont.' : ''}`, titulo: i ? 'Composição detalhada, continuação.' : `${a.selo.posicoes} posições em ${(b.custodias || []).length > 1 ? `${b.custodias.length} custódias` : (b.custodias?.[0]?.nome || '1 custódia')}.`,
      corpo: `${tabela(['Posição', 'Classe', 'Taxa contratada', 'Custódia', 'Valor', 'Resultado'], parte.map((x) => [`${esc(x.descricao || '')}${x.moeda === 'USD' ? ` <small class="bwa-mudo">US$ ${fmt.numero(x.valorOriginal, 0)}</small>` : ''}`, `<i class="bwa-ponto" style="background:${COR_CLASSE[x.classe]}"></i>${esc(x.classe)}`, taxaCelula(x, b.titularidade), esc(x.custodia || ''), R(x.valor), fin(x.aplicado) ? `<span class="${x.valor < x.aplicado ? 'bwa-baixa' : ''}">${R(x.valor - x.aplicado)}</span>` : '<span class="bwa-mudo">–</span>']), 'comp')}${semCusto && i === 0 ? '<p class="bwa-nota bwa-pe-nota">Resultado em branco: o extrato não informa o custo de aquisição da posição.</p>' : ''}` });
  }

  // diagnóstico: ponto principal e secundários
  const dg = t('diagnostico', dor.primaria ? `${nomeDoAchado(dor.primaria.id)}: ${R(dor.primaria.magnitude)}.` : 'Carteira sem ponto crítico.');
  S.push({ secao: 'Diagnóstico', sobre: sobre('Diagnóstico'), ...dg, corpo: dor.primaria ? `<div class="bwa-dor"><span>Ponto principal · ${esc(temaDoAchado(dor.primaria.id))}</span><b>${R(dor.primaria.magnitude)}</b><small>${esc(nomeDoAchado(dor.primaria.id))} · ${P((dor.primaria.magnitude / a.pl) * 100)} do patrimônio · ${esc(nomes(dor.primaria.aids))}</small></div>${dor.secundarias.map((s) => `<div class="bwa-sec">${chipPrioridade(s.sev)} <b>${esc(s.ids.map(nomeDoAchado).filter((x, i, l) => l.indexOf(x) === i).join(' e '))}</b> · ${esc(nomes(s.aids))}${fin(s.magnitude) && s.magnitude ? ` · ${R(s.magnitude)}` : ''}</div>`).join('')}` : '' });

  // pontos de atenção: uma página, por prioridade; o que não cabe é contado, não escondido
  const pr = t('produtos', `${achados.length} pontos de atenção na carteira atual.`);
  const vistos = achados.slice(0, 10);
  const temValor = vistos.some((g) => magnitude(g) !== '–');
  S.push({ secao: 'Pontos de atenção', sobre: sobre('Pontos de atenção'), ...pr,
    corpo: `${tabela(['Prioridade', 'Tema', 'Ponto', 'Posições', ...(temValor ? ['Valor'] : [])], vistos.map((g) => [chipPrioridade(g.sev), esc(temaDoAchado(g.id)), esc(nomeDoAchado(g.id)), esc(nomes(g.aids, 2)), ...(temValor ? [magnitude(g)] : [])]), 'atencao')}${achados.length > vistos.length ? `<p class="bwa-nota">Mais ${achados.length - vistos.length} ponto${achados.length - vistos.length > 1 ? 's' : ''} de menor prioridade, tratado${achados.length - vistos.length > 1 ? 's' : ''} na execução.</p>` : ''}` });

  // cenário do Comitê
  const grade = CLASSES.map((cl) => (d.carta?.grade || []).find((l) => l.classe === cl)).filter(Boolean);
  const ce = t('cenario', `Cenário do Comitê de Investimentos BW, ${mesCurto(d.carta?.mes)}.`);
  const tese = String(d.carta?.tese || '').replace(/\s+/g, ' ').trim();
  const teseCurta = tese.length > 420 ? `${tese.slice(0, tese.lastIndexOf('. ', 420) + 1 || 420)}` : tese;
  const mudou = grade.filter((l) => fin(l.anterior) && l.anterior !== l.score);
  S.push({ secao: 'Cenário', sobre: sobre(`Comitê BW · ${mesCurto(d.carta?.mes)}`), ...ce, corpo: `<div class="bwa-cenario"><div>${teseCurta ? `<div class="bwa-tese"><p class="bwa-rot">Leitura do Comitê</p><p>${rico(teseCurta)}</p></div>` : ''}${mudou.length ? `<p class="bwa-rot bwa-esp">Movimentos do mês</p>${lista(mudou.map((l) => `${esc(l.classe)}: score de ${l.anterior} para ${l.score}, ${l.score > l.anterior ? 'aumento' : 'redução'} de exposição`))}` : ''}</div><div>${grade.length ? tabela(['Classe', 'Score', '', 'Posição', 'Mês'], grade.map((l) => [esc(l.classe), `<b class="mono">${l.score}</b>`, `<span class="bwa-score"><i style="width:${l.score}%"></i></span>`, esc(posicaoDoScore(l.score, l.classe)), fin(l.anterior) && l.anterior !== l.score ? `<span class="${l.score < l.anterior ? 'bwa-baixa' : 'bwa-alta'}">${l.score > l.anterior ? '+' : '−'}${Math.abs(l.score - l.anterior)}</span>` : '<span class="bwa-mudo">estável</span>']), 'scores') : '<p class="bwa-nota">Scores da carta indisponíveis.</p>'}<p class="bwa-nota">Score de 0 a 100 por classe, com 50 no neutro da banda do perfil.</p></div></div>` });

  // alocação proposta
  const al = t('alocacao', `Alocação proposta para o perfil ${b.perfil ? b.perfil.toLowerCase() : ''}, a partir da carta de ${mesCurto(d.carta?.mes)}.`);
  const movs = new Map((d.movimentos || []).map((m) => [m.classe, m]));
  const score = (cl) => (d.carta?.grade || []).find((l) => l.classe === cl)?.score;
  const soma = (cls, f) => cls.reduce((s, cl) => s + (f(cl) || 0), 0);
  const atualPct = (cl) => a.alocacao.classes.find((c) => c.classe === cl)?.pct || 0;
  const grupos = [['RF local', ['RF Pós-fixada', 'RF Inflação', 'RF Pré']], ['RV local', ['RV Conservadora', 'RV Agressiva']], ['Exterior', ['RF Exterior', 'RV Exterior']], ['Alternativos e outros', ['Alternativos', 'Multimercados', 'Previdência']]];
  S.push({ secao: 'Alocação proposta', sobre: sobre('Alocação proposta'), ...al, corpo: alvos ? `${kpis(grupos.map(([r, cls]) => [r, P(soma(cls, (cl) => alvos[cl]), 1), `hoje ${P(soma(cls, atualPct), 1)}`]))}${tabela(['Classe', 'Score', 'Atual', 'Proposta', 'Valor proposto', 'Movimento'], CLASSES.filter((cl) => alvos[cl] > 0 || atualPct(cl) > 0).map((cl) => { const m = movs.get(cl); return [`<i class="bwa-ponto" style="background:${COR_CLASSE[cl]}"></i>${esc(cl)}`, fin(score(cl)) ? String(score(cl)) : '–', P(atualPct(cl)), P(alvos[cl], 1), R((alvos[cl] / 100) * a.pl), m ? `<span class="${m.delta < 0 ? 'bwa-baixa' : 'bwa-alta'}">${m.delta > 0 ? '+' : '−'}${R(Math.abs(m.delta))}</span>` : '<span class="bwa-mudo">manter</span>']; }), 'num')}` : '<p class="bwa-nota">Sem Carta Macro publicada: a alocação proposta sai com a próxima carta.</p>' });

  // implementação por classe
  const im = t('implementacao', 'Como cada classe é montada.');
  const classesIm = CLASSES.filter((cl) => (alvos?.[cl] || 0) > 0);
  S.push({ secao: 'Implementação', sobre: sobre('Implementação por classe'), ...im, corpo: `${tabela(['Classe', 'Veículo', 'Valor proposto', 'Critério', 'Referência de taxa'], classesIm.map((cl) => { const m = movs.get(cl); const nota = m?.compraSuspensa ? '<small class="bwa-mudo bwa-eq">ativos em revisão pela casa</small>' : m?.semUniverso ? '<small class="bwa-mudo bwa-eq">a definir com a equipe BW</small>' : ''; return [`<i class="bwa-ponto" style="background:${COR_CLASSE[cl]}"></i>${esc(cl)}`, `${esc(VEICULO[cl][0])}${nota}`, R((alvos[cl] / 100) * a.pl), esc(VEICULO[cl][1]), `<small>${referencia(d, cl) || '<span class="bwa-mudo">–</span>'}</small>`]; }), 'impl')}${d.carta?.referencias ? `<p class="bwa-nota">Referência: Tesouro Direto de ${esc(fmt.data(d.carta.referencias.data))}${fin(d.carta.referencias.selic) ? `, Selic de ${fmt.numero(d.carta.referencias.selic, 2)}%` : ''}. Garantia do FGC de R$ 250 mil por instituição e por CPF.</p>` : ''}` });

  // trocas de posição
  const trocas = d.trocas || [];
  if (trocas.length) {
    const secTr = sobre('Posições a trocar');
    for (const [i, parte] of pedacos(trocas, 10).entries()) {
      S.push({ secao: 'Posições a trocar', sobre: `${secTr}${i ? ' · cont.' : ''}`, titulo: i ? 'Posições a trocar, continuação.' : `${trocas.length === 1 ? '1 posição muda' : `${trocas.length} posições mudam`} de veículo ou de emissor.`,
        corpo: `${tabela(['Posição', 'Valor', 'Ação', 'Destino'], parte.map((x) => [esc(x.descricao), R(x.valor), esc(x.acao), esc(x.destino)]), 'trocas')}${manter.length && i === 0 ? `<p class="bwa-nota">Mantidas a pedido do cliente: ${esc(manter.join(', '))}.</p>` : ''}` });
    }
  }

  // tributação
  const tr = t('tributacao', `${P(a.tributacao.pctIsento)} do patrimônio em ativos isentos de IR.`);
  const porRegime = {};
  for (const [i, x] of p.posicoes.entries()) { const r = a.tributacao.porAid[i]?.regime || 'Regressiva'; porRegime[r] = (porRegime[r] || 0) + x.valor; }
  const regimes = Object.entries(porRegime).sort((x, y) => y[1] - x[1]);
  S.push({ secao: 'Tributação', sobre: sobre('Tributação e garantias'), ...tr, corpo: `<div class="bwa-duas"><div><p class="bwa-rot">Regime tributário da carteira atual</p><div class="bwa-pilha">${regimes.map(([r, v]) => `<i style="width:${(v / a.pl) * 100}%;background:${r === 'Isento' ? 'var(--ouro)' : r === 'Regressiva' ? 'var(--navy)' : r === 'Exterior' ? '#6B9BC4' : r === 'Previdência' ? '#B5B5B5' : '#8B2C2C'}"></i>`).join('')}</div>${tabela(['Regime', 'Valor', '% do patrimônio'], regimes.map(([r, v]) => [esc(REGIME[r] || r), R(v), P((v / a.pl) * 100)]), 'num')}<p class="bwa-nota">Titularidade: ${esc(TITULARIDADE[b.titularidade] || 'A confirmar')}.</p></div><div><p class="bwa-rot">Exposição por banco e garantia do FGC</p>${a.tributacao.fgc.length ? tabela(['Instituição', 'Solidez', 'Exposição', 'Acima do FGC'], a.tributacao.fgc.sort((x, y) => y.total - x.total).map((f) => [esc(f.instituicao), esc(SOLIDEZ[f.tier] || 'Sem dados públicos'), R(f.total), f.excedente ? `<span class="bwa-baixa">${R(f.excedente)}</span>` : '<span class="bwa-mudo">dentro</span>']), 'num') : '<p class="bwa-nota">Sem renda fixa bancária na carteira.</p>'}</div></div>` });

  // liquidez
  const lq = t('liquidez', `Liquidez imediata de ${P(a.liquidez.pctImediata)} do patrimônio.`);
  const ordemB = ['Imediata', 'Curto', 'Médio', 'Longo', 'Ilíquido', 'Não classificado'].filter((k) => a.liquidez.buckets[k]);
  S.push({ secao: 'Liquidez', sobre: sobre('Liquidez'), ...lq, corpo: `<div class="bwa-pilha alta">${ordemB.map((k) => `<i style="width:${(a.liquidez.buckets[k].valor / a.pl) * 100}%;background:${COR_PRAZO[k]}" title="${esc(PRAZO[k])}"></i>`).join('')}</div><div class="bwa-duas"><div>${tabela(['Prazo para resgate', 'Valor', '% do patrimônio'], ordemB.map((k) => [`<i class="bwa-ponto" style="background:${COR_PRAZO[k]}"></i>${esc(PRAZO[k])}`, R(a.liquidez.buckets[k].valor), P((a.liquidez.buckets[k].valor / a.pl) * 100)]), 'num')}</div><div>${kpis([fin(a.liquidez.reservaMin) ? ['Reserva mínima do perfil', R(a.liquidez.reservaMin), `${P(a.liquidez.reservaMinPct, 0)} do patrimônio`] : null, ['Disponível hoje', R(a.liquidez.imediata), `${P(a.liquidez.pctImediata)} do patrimônio`]])}${a.liquidez.descobertos.length ? `<p class="bwa-nota">Com a retirada declarada, o caixa disponível não cobre a necessidade a partir de ${esc(fmt.data(`${a.liquidez.descobertos[0].mes}-01`).slice(3))} (${R(a.liquidez.descobertos[0].gap)} no primeiro mês descoberto).</p>` : ''}</div></div>` });

  // custos e proposta comercial
  const cu = t('custos', `Custo atual estimado de ${fmt.numero(a.custos.pctTotal, 2)}% ao ano.`);
  S.push({ secao: 'Custos e proposta comercial', sobre: sobre('Custos e proposta comercial'), ...cu, corpo: `<div class="bwa-duas"><div>${kpis([['Custo atual estimado', R(a.custos.total), `${fmt.numero(a.custos.pctTotal, 2)}% ao ano`]])}${a.custos.itens.length ? tabela(['Custo', 'Por ano', ''], a.custos.itens.slice(0, 7).map((x) => [esc(x.item), R(x.anual), x.estimativa ? '<span class="bwa-mudo">estimado</span>' : '<span class="bwa-mudo">informado</span>']), 'num') : '<p class="bwa-nota">Sem custo explícito identificado no extrato.</p>'}</div><div class="bwa-comercial"><p class="bwa-rot">Proposta comercial</p><b>0,50% ao ano</b><p>sobre o patrimônio assessorado, mínimo de R$ 600 por mês.</p><p class="bwa-comercial-val">${R(a.custos.taxaBwAnual)} por ano · ${fmt.numero(a.custos.pctTaxaBw, 2)}% do patrimônio</p><ul><li>Consultoria fee-only: sem rebate, sem comissão de produto.</li><li>A recomendação não depende de onde o produto é distribuído.</li><li>Revisão mensal com a Carta Macro do Comitê.</li></ul></div></div>` });

  // execução em três fases
  const fases = ['plano_fase1', 'plano_fase2', 'plano_fase3'].map((k, i) => ({ n: i + 1, ...t(k, ['Resolver o ponto principal', 'Tributação e rebalanceamento', 'Liquidez e custos'][i]) }));
  S.push({ secao: 'Execução', sobre: sobre('Execução'), titulo: 'Execução em três fases, começando pelo ponto principal.', corpo: `<div class="bwa-fases">${fases.map((f) => `<div><b>Fase ${f.n}</b><p class="bwa-fase-tit">${rico(String(f.titulo).replace(/^fase\s*\d\s*[:·.-]?\s*/i, '').replace(/^./, (x) => x.toUpperCase()))}</p><ul>${f.pontos.map((x) => `<li>${rico(x)}</li>`).join('')}</ul></div>`).join('')}</div>` });

  // próximos passos
  const px = t('proximos', 'Próximos passos.');
  const confirmar = rs.filter((x) => x.marca === 'A confirmar').length;
  const passos = [
    confirmar && ['Confirmar os pontos em aberto da página de alinhamento', 'Cliente', 'Antes da versão final'],
    ['Validar a proposta e as premissas', 'Cliente e BW', 'Reunião de fechamento'],
    ['Assinar o contrato de consultoria', 'Cliente', 'Após a validação'],
    ['Executar a fase 1', 'BW com a corretora', 'Logo após a assinatura'],
    ['Executar as fases 2 e 3', 'BW com a corretora', 'Nas semanas seguintes'],
    ['Acompanhar a carteira contra a Carta Macro', 'BW', 'Todo mês'],
  ].filter(Boolean);
  S.push({ secao: 'Próximos passos', sobre: sobre('Próximos passos'), ...px, corpo: tabela(['', 'Ação', 'Responsável', 'Quando'], passos.map((x, i) => [`<b class="mono">${i + 1}</b>`, esc(x[0]), esc(x[1]), esc(x[2])]), 'passos') });
  return S;
}

export function apresentacaoEmHtml(d, { previa = false } = {}) {
  const S = slidesDaProposta(d);
  const rodape = `Proposta ${d.proposta.revisao || 'R1'} · ${d.proposta.status || 'Preliminar'} · Confidencial`;
  const html = S.map((s, i) => (s.capa ? s.html() : slide(i + 1, S.length, rodape, { ...s, pontos: s.pontos || [] })));
  return `<div class="bwa${previa ? ' bwa-previa' : ''}">${previa ? html.map((h) => `<div class="bwa-moldura">${h}</div>`).join('') : html.join('')}</div>`;
}

/** Markdown para o Claude Design: um bloco por slide, só com o que o cliente lê. */
export function apresentacaoEmMarkdown(d) {
  const S = slidesDaProposta(d);
  const p = d.proposta; const b = p.bloco0 || {};
  const txt = (h) => String(h || '').replace(/<br\s*\/?>/g, '\n').replace(/<\/(li|tr|p|div)>/g, '\n').replace(/<\/t[dh]>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const topo = [`Cliente: ${b.cliente || ''}`, `Patrimônio: ${R(d.analise.pl)}`, `Custódias: ${(b.custodias || []).map((c) => c.nome).join(', ')}`, `Perfil: ${b.perfil || 'a confirmar'}`, `Status: ${p.revisao || 'R1'} ${p.status || 'Preliminar'}`, `Referência macro: Carta Macro BW ${mesCurto(d.carta?.mes)}`].join('\n');
  return `${topo}\n\n${S.map((s, i) => `# SLIDE ${i + 1} — ${s.capa ? 'CAPA' : txt(s.titulo).toUpperCase()}\n**Seção:** ${s.secao}\n\n${s.capa ? txt(s.html()) : `${txt(s.corpo)}${(s.pontos || []).length ? `\n\n${s.pontos.map((x) => `- ${x}`).join('\n')}` : ''}`}`).join('\n\n')}\n`;
}
