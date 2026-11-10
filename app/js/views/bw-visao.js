// Brazil Wealth · Visão geral (#/bw-visao): a carta do mês, as regras do motor, as
// propostas em andamento e os números do painel, cada bloco levando à tela dele.
//
// Segue o board BW do canvas aprovado. Não calcula nada que as telas da área não
// calculem: o estado da carta vem de /api/bw?acao=lista (e da edição do mês), as
// propostas de /api/bw?acao=propostas, as regras de /api/bw?acao=regras e os
// números de /api/data?acao=bw-macro. Proposta aparece pelo código dela, nunca
// pelo nome do cliente nem pelo patrimônio: esta tela é a vitrine da área.

import * as fmt from '../fmt.js';
import { esc, toast } from '../ui.js';
import { cabecalho } from '../auth.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeDoMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1];
const fin = Number.isFinite;
const p2 = (v) => (fin(v) ? `${fmt.numero(v, 2)}%` : '–');
const dt = (iso) => (iso ? fmt.data(String(iso).slice(0, 10)) : '–');
const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
const ETAPAS = [
  { id: 'cliente', rotulo: 'Cliente' },
  { id: 'carteira', rotulo: 'Carteira' },
  { id: 'diagnostico', rotulo: 'Diagnóstico' },
  { id: 'reuniao', rotulo: 'Reunião' },
  { id: 'apresentacao', rotulo: 'Apresentação' },
];
const PERFIL_ROTULO = { conservador: 'Conservador', moderado: 'Moderado', arrojado: 'Arrojado', agressivo: 'Agressivo' };

async function pedir(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, headers: { ...(await cabecalho()), ...(opcoes.body ? { 'Content-Type': 'application/json' } : {}) } });
  let j = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
  return j;
}
const bw = (acao, params = {}) => pedir(`/api/bw?${new URLSearchParams({ acao, ...params })}`);

// ------------------------------------------------------------------ carta

/** Em que passo da régua (Insumos, Gerar, Revisar, Publicar) a edição está. */
function passoDaCarta(resumo, detalhe) {
  if (!resumo) return 'insumos';
  if (resumo.status === 'publicada') return 'feita';
  const grupos = detalhe?.grupos || {};
  if (Object.values(grupos).some((g) => g?.secoes?.length)) return 'revisar';
  if (detalhe?.carta?.transcricao || resumo.importada) return 'gerar';
  return 'insumos';
}

function manchete(mes, resumo, ultimaPublicada) {
  const m = `<em>${esc(nomeDoMes(mes))}</em>`;
  if (resumo?.status === 'publicada') return { h: `A carta de ${m} está publicada.`, sub: 'As propostas já usam a alocação dela.' };
  if (resumo) return { h: `A carta de ${m} está em <em>rascunho</em>. Falta revisar e publicar.`, sub: 'Enquanto ela não é publicada, a apresentação de proposta não é gerada.' };
  return {
    h: `A carta de ${m} ainda não começou.`,
    sub: ultimaPublicada ? `A última publicada é a de ${nomeDoMes(ultimaPublicada.mes)} de ${ultimaPublicada.mes.slice(0, 4)}, e é ela que as propostas usam.` : 'Nenhuma carta publicada no Prisma ainda: a apresentação de proposta espera a primeira.',
  };
}

function blocoCarta(mes, resumo, detalhe) {
  const passo = passoDaCarta(resumo, detalhe);
  const ordem = ['insumos', 'gerar', 'revisar', 'publicar'];
  const atual = passo === 'feita' ? ordem.length : ordem.indexOf(passo);
  const passos = [
    ['Insumos', 'transcrição e notas'],
    ['Gerar', 'pesquisa, tese e redação'],
    ['Revisar', 'cada número com a origem'],
    ['Publicar', 'carta e cartão para a análise'],
  ].map(([t, s], i) => {
    const estado = i < atual ? 'feito' : i === atual ? 'atual' : '';
    return `<li class="bv-passo ${estado}"><b>${i + 1}. ${t}</b><span>${i === atual ? 'você está aqui' : s}</span></li>`;
  }).join('');
  const v = detalhe?.verificacao;
  const numeros = [
    ['Teto de custo por edição', fin(detalhe?.tetoUsd) ? `US$ ${fmt.numero(detalhe.tetoUsd, 2)}` : 'US$ 5,00'],
    ['Gasto até aqui', fin(detalhe?.custoTotal) ? `US$ ${fmt.numero(detalhe.custoTotal, 2)}` : resumo ? '–' : 'US$ 0,00'],
    ['Números sem origem conferida', v ? fmt.numero((v.resumo?.bloqueado || 0) + (v.pendentesRevisar || 0), 0) : '–'],
  ].map(([r, n]) => `<div><small>${r}</small><b>${n}</b></div>`).join('');
  const link = `#/bw-carta/${mes}`;
  const botao = passo === 'feita' ? 'Abrir a carta' : passo === 'revisar' ? 'Continuar a revisão' : resumo ? 'Continuar a carta' : 'Começar a carta';
  return `<section class="bv-bloco bv-carta">
    <h2>Carta Macro · ${esc(nomeDoMes(mes)[0].toUpperCase() + nomeDoMes(mes).slice(1))} de ${mes.slice(0, 4)}</h2>
    <ol class="bv-passos">${passos}</ol>
    <div class="bv-numeros">${numeros}</div>
    <div class="bv-botoes"><a class="btn btn-primario" href="${link}">${botao}</a><a class="btn" href="#/bw-carta">Todas as edições</a></div>
  </section>`;
}

// ------------------------------------------------------------------ regras

function blocoRegras(r) {
  if (!r) return `<section class="bv-bloco"><h2>Regras do motor</h2><p class="bv-mudo">Não deu para ler as regras agora.</p><a class="btn" href="#/bw-regras">Abrir as regras</a></section>`;
  const hoje = new Date().toISOString().slice(0, 10);
  const itens = [];
  // Metas da política da carta (SAA): cada perfil precisa fechar em 100%.
  const bandas = r.politicaSaa?.bandas || {};
  const somaSaa = (k) => Object.values(bandas).reduce((s, f) => s + (Array.isArray(f?.[k]) ? f[k][1] : 0), 0);
  const saaFora = PERFIS.filter((_, k) => Math.abs(somaSaa(k) - 100) > 0.001);
  itens.push(saaFora.length
    ? ['aviso', `Política de alocação ${esc(r.politicaSaa?.id || '')} com metas fora de 100%`, `${saaFora.join(', ')}. A carta não fecha a alocação assim.`]
    : ['ok', `Política de alocação ${esc(r.politicaSaa?.id || '')} em vigor`, 'Metas dos quatro perfis fecham em 100%.']);
  // Validade dos cartões de universo: vencido vale como preliminar por 45 dias, depois suspende compra.
  const vig = Object.values(r.universo?.vigencias || {}).filter((x) => x?.vigenciaAte);
  const primeiro = vig.map((x) => x.vigenciaAte).sort()[0];
  if (primeiro) {
    const limite = new Date(`${primeiro}T00:00:00Z`); limite.setUTCDate(limite.getUTCDate() + 45);
    const lim = limite.toISOString().slice(0, 10);
    if (primeiro >= hoje) itens.push(['ok', `Cartões de universo valem até ${dt(primeiro)}`, 'Depois disso entram como preliminares por 45 dias.']);
    else if (lim >= hoje) itens.push(['aviso', `Cartões de universo valem até ${dt(lim)}`, `Venceram em ${dt(primeiro)}. Depois, o motor suspende compra nas classes deles.`]);
    else itens.push(['erro', `Cartões de universo vencidos desde ${dt(primeiro)}`, 'O motor não recomenda compra nas classes deles até a atualização.']);
  }
  // Metas do mandato (skill de carteira): soma diferente de 100 é aviso para o Comitê.
  const mand = r.mandato?.bandas || {};
  const somas = PERFIS.map((p) => [p, (mand[p] || []).reduce((s, f) => s + (Array.isArray(f) ? f[1] : 0), 0)]).filter(([, s]) => Math.abs(s - 100) > 0.001);
  if (somas.length) {
    const valores = [...new Set(somas.map(([, s]) => fmt.numero(s, s % 1 ? 1 : 0)))];
    itens.push(['aviso', `Metas do mandato somam ${valores.join('% e ')}%`, `${somas.map(([p]) => p).join(' e ')}. Decisão do Comitê.`]);
  }
  return `<section class="bv-bloco bv-regras">
    <h2>Regras do motor</h2>
    <ul class="bv-lista">${itens.map(([tom, b, s]) => `<li><i class="bv-${tom}"></i><span><b>${b}</b><small>${esc(s)}</small></span></li>`).join('')}</ul>
    <div class="bv-botoes"><a class="btn" href="#/bw-regras">Abrir as regras</a></div>
  </section>`;
}

// --------------------------------------------------------------- propostas

function textoDaProposta(p, cartaPublicada) {
  if (p.etapa === 'cliente') return 'Faltam perfil e objetivo do cliente.';
  if (p.etapa === 'carteira') return 'Aguardando os extratos e o selo da carteira.';
  if (p.etapa === 'diagnostico') return p.exemplo ? 'Dados fictícios. Diagnóstico pronto para a reunião.' : 'Diagnóstico pronto. Falta a reunião.';
  return cartaPublicada ? 'Pronta para a apresentação.' : 'Espera a carta publicada.';
}

function blocoPropostas(lista) {
  if (!lista) return '<section class="bv-props"><div class="bv-props-cab"><h2>Propostas em andamento</h2></div><p class="bv-mudo">Não deu para ler as propostas agora.</p></section>';
  const propostas = lista.propostas || [];
  const colunas = ETAPAS.map((e) => {
    const daqui = propostas.filter((p) => (p.etapa || (p.selada ? 'diagnostico' : 'carteira')) === e.id);
    const cartoes = daqui.slice(0, 4).map((p) => `<a class="bv-prop" href="#/bw-propostas/${encodeURIComponent(p.id)}">
      <small>${p.exemplo ? 'Caso de teste' : 'Proposta'}</small>
      <b>${p.exemplo ? 'Caso sintético' : esc(String(p.id).toUpperCase())}</b>
      <span>${p.perfil && PERFIL_ROTULO[p.perfil] ? `${PERFIL_ROTULO[p.perfil]} · ` : ''}${esc(textoDaProposta(p, !!lista.carta))}</span></a>`).join('');
    const mais = daqui.length > 4 ? `<a class="bv-mais" href="#/bw-propostas">mais ${daqui.length - 4}</a>` : '';
    return `<div class="bv-coluna"><div class="bv-coluna-cab"><b>${e.rotulo}</b><span>${daqui.length}</span></div>${cartoes}${mais}${daqui.length ? '' : '<div class="bv-vazio">Nenhuma proposta nesta etapa.</div>'}</div>`;
  }).join('');
  return `<section class="bv-props">
    <div class="bv-props-cab"><h2>Propostas em andamento</h2><button type="button" class="btn btn-primario" data-bv-nova>Nova proposta</button></div>
    <div class="bv-colunas">${colunas}</div>
  </section>`;
}

// ------------------------------------------------------------------ painel

function blocoPainel(m) {
  if (!m) return '<section class="bv-bloco"><h2>Painel macro</h2><p class="bv-mudo">Painel indisponível agora.</p></section>';
  const vs = m.juros?.curvaAtual?.vertices || [];
  const v = (a) => vs.find((x) => Math.abs(x.anos - a) < 1e-9);
  const focus = (ind, campo = 'hoje') => (m.focus?.tabela || []).find((l) => l.indicador === ind && l.ano === String(m.referencia || '').slice(0, 4))?.[campo];
  const bpsFocus = (ind) => { const h = focus(ind); const s = focus(ind, 'sem1'); return fin(h) && fin(s) ? Math.round((Math.round(h * 100) - Math.round(s * 100))) : null; };
  const ano = String(m.referencia || '').slice(0, 4);
  const ptax = m.cambio?.ptax; const ptaxMes = m.cambio?.mes?.fimMesAnterior;
  const ib = m.bolsa;
  const sinal = (x) => (x > 0 ? '+' : '');
  const celulas = [
    ['Selic', p2(m.juros?.selic?.valor), m.juros?.selic?.desde ? `meta em vigor desde ${dt(m.juros.selic.desde)}` : 'meta'],
    ['Juro pré · 1 ano', p2(v(1)?.pre), `ETTJ ANBIMA de ${dt(m.juros?.curvaAtual?.data)}`],
    ['Juro real · 5 anos', p2(v(5)?.ipca), 'limiar de alerta da casa: 8%'],
    ['IPCA 12 meses', p2(m.inflacao?.ipca12?.valor), m.inflacao?.ipca12?.data ? `até ${fmt.mesAno(m.inflacao.ipca12.data)}` : ''],
    ['Dólar (PTAX)', fin(ptax?.valor) ? `R$ ${fmt.numero(ptax.valor, 4)}` : '–', `${dt(ptax?.data)}${ptaxMes && fin(ptax?.valor) ? `, ${fmt.pct(ptax.valor / ptaxMes.valor - 1, 2)} no mês` : ''}`],
    ['Ibovespa', fin(ib?.ibovespa?.valor) ? fmt.numero(ib.ibovespa.valor, 0) : '–', `${dt(ib?.ibovespa?.data)}${ib?.semana ? `, ${fmt.pct(ib.semana.variacao, 2)} na semana` : ''}`],
    [`Focus · IPCA ${ano}`, p2(focus('IPCA')), `relatório de ${dt(m.focus?.datas?.hoje)}${bpsFocus('IPCA') !== null ? `, ${sinal(bpsFocus('IPCA'))}${bpsFocus('IPCA')} bps na semana` : ''}`],
    [`Focus · Selic ${ano}`, p2(focus('Selic')), `relatório de ${dt(m.focus?.datas?.hoje)}${bpsFocus('Selic') !== null ? `, ${sinal(bpsFocus('Selic'))}${bpsFocus('Selic')} bps na semana` : ''}`],
  ].map(([r, n, s]) => `<div class="bv-cel"><small>${esc(r)}</small><b>${n}</b><span>${esc(s)}</span></div>`).join('');
  return `<section class="bv-bloco bv-painel">
    <div class="bv-painel-cab"><h2>Painel macro</h2><span>dados até ${dt(m.referencia)}, cada número com a fonte</span><a href="#/bw">Abrir o painel</a></div>
    <div class="bv-grade">${celulas}</div>
  </section>`;
}

// ------------------------------------------------------------------- tela

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Visão geral</h1><span class="rotulo">Brazil Wealth</span>',

  async montar(raiz) {
    raiz.innerHTML = '<div class="bv"><div class="cartao esqueleto" style="height:260px"></div></div>';
    const mes = new Date().toISOString().slice(0, 7);
    const [lista, propostas, regras, macro] = await Promise.all([
      bw('lista').catch(() => null),
      bw('propostas').catch(() => null),
      bw('regras').then((x) => x.regras).catch(() => null),
      pedir('/api/data?acao=bw-macro').catch(() => null),
    ]);
    const cartas = lista?.cartas || [];
    const doMes = cartas.find((c) => c.mes === mes) || null;
    const ultimaPublicada = cartas.filter((c) => c.status === 'publicada').sort((a, b) => b.mes.localeCompare(a.mes))[0] || null;
    const detalhe = doMes ? await bw('carta', { mes }).catch(() => null) : null;
    if (!raiz.isConnected) return () => {};
    const { h, sub } = manchete(mes, doMes, ultimaPublicada);
    raiz.innerHTML = `<div class="bv">
      <header class="bv-manchete"><h2>${h}</h2><p>${esc(sub)}</p></header>
      <div class="bv-dupla">${blocoCarta(mes, doMes, detalhe)}${blocoRegras(regras)}</div>
      ${blocoPropostas(propostas)}
      ${blocoPainel(macro)}
    </div>`;
    const nova = raiz.querySelector('[data-bv-nova]');
    nova?.addEventListener('click', async () => {
      nova.disabled = true;
      try {
        const r = await pedir('/api/bw?acao=proposta-criar', { method: 'POST', body: JSON.stringify({ cliente: '' }) });
        location.hash = `#/bw-propostas/${r.id}`;
      } catch (e) { toast(`Nova proposta: ${e.message}`, 'erro'); nova.disabled = false; }
    });
    return () => {};
  },
};
