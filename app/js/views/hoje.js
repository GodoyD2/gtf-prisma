// Tela Hoje (prévia da casca nova), nas duas variantes do canvas: administrador e equipe.
//
// Nenhum número nasce aqui e nenhum texto vem de modelo: o "Resumo do dia" é
// frase montada com o dado que já está na tela. Carteira vem do `contextoDe`
// (o mesmo motor do Resumo), mercado, saúde e pendências de /api/hoje, research
// do catálogo de /api/ativo. O que não tem dado some; nada é preenchido por estimativa.

import * as store from '../store.js';
import { moeda, pct, numero, data as dataBr, hoje as hojeIso, MESES_CURTOS } from '../fmt.js';
import { esc } from '../ui.js';
import { corDaCarteira } from '../charts.js';
import { cabecalho } from '../auth.js';
import { pegarAtivo, linkEmpresa, nomeSetor } from '../ativo/comum.js';
import { abrirAssistente } from '../assistente.js';
import { DA_CASA, papel, pegarHoje } from '../casca.js';
import { contextoDe } from '../main.js';
import { recursosLocais } from '../casca-bandeira.js';

const classe = (v) => (v > 0 ? 'alta' : v < 0 ? 'baixa' : '');
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const mesAnoCurto = (iso) => (iso ? `${MESES_CURTOS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}` : '');
const POR_EXTENSO = ['', 'A carteira', 'As duas carteiras', 'As três carteiras', 'As quatro carteiras', 'As cinco carteiras', 'As seis carteiras'];
const TIPO_DE_PROVENTO = { dividendo: 'dividendo', jcp: 'juros sobre capital', rendimento: 'rendimento', restituicao: 'restituição' };
const COR = { ok: 'var(--alta)', aviso: 'var(--aviso)', erro: 'var(--baixa)', neutro: 'var(--txt-3)', semLeitura: 'var(--txt-3)' };
const ROBO = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/></svg>';

/** "a, b e c" */
const lista = (itens) => (itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`);

/** Posições de verdade: sem o saldo em conta e sem o vendido, que não têm preço médio comparável. */
const posicoes = (ctx) => ctx.consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && p.qtd > 0);

// ------------------------------------------------------------ resumo do dia

function frasesDoDia({ carteiras, mercado, quem }) {
  const frases = [];
  const hoje = hojeIso();
  const prontas = carteiras.filter((c) => c.ctx);

  if (prontas.length) {
    const ate = prontas.map((c) => c.ctx.datas[c.ctx.datas.length - 1]).filter(Boolean).sort().pop();
    const aoVivo = ate === hoje;
    const sujeito = `${POR_EXTENSO[prontas.length] || `As ${prontas.length} carteiras`} ${quem === 'admin' ? 'da casa' : 'que você acompanha'}`;
    const plural = prontas.length > 1;
    const verbo = aoVivo ? (plural ? 'estão em' : 'está em') : (plural ? 'fecharam em' : 'fechou em');
    const valores = prontas.map((c) => `<b>${moeda(c.ctx.consolidado.patrimonio, true)}</b> (${esc(c.carteira.nome)})`);
    frases.push(`${sujeito} ${verbo} ${lista(valores)}${aoVivo ? ', com as cotações de hoje' : ''}.`);

    // Quem mais ajuda e quem mais pesa, contra o preço médio, na primeira carteira.
    const primeira = prontas[0];
    const comPreco = posicoes(primeira.ctx).filter((p) => p.temPreco && Number.isFinite(p.naoRealizadoPct));
    if (comPreco.length > 1) {
      const ordenadas = [...comPreco].sort((a, b) => b.naoRealizadoPct - a.naoRealizadoPct);
      const melhor = ordenadas[0];
      const pior = ordenadas[ordenadas.length - 1];
      const n = (p) => `<b class="${classe(p.naoRealizadoPct)}">${pct(p.naoRealizadoPct, 1)}</b>`;
      if (melhor.naoRealizadoPct > 0 && pior.naoRealizadoPct < 0) {
        frases.push(`Na ${esc(primeira.carteira.nome)}, ${esc(melhor.ticker)} é a posição que mais ajuda (${n(melhor)} sobre o preço médio) e ${esc(pior.ticker)} a que mais pesa (${n(pior)}).`);
      } else if (melhor.naoRealizadoPct > 0) {
        frases.push(`Na ${esc(primeira.carteira.nome)}, todas as posições estão acima do preço médio; ${esc(melhor.ticker)} é a que mais ajuda (${n(melhor)}).`);
      } else {
        frases.push(`Na ${esc(primeira.carteira.nome)}, todas as posições estão abaixo do preço médio; ${esc(pior.ticker)} é a que mais pesa (${n(pior)}).`);
      }
    }
  }

  if (mercado) {
    const partes = [];
    const ib = mercado.ibovespa;
    if (ib) partes.push(`Ibovespa em ${numero(ib.valor, 0)} pontos${ib.semana ? `, ${pct(ib.semana.variacao)} na semana` : ''}.`);
    const dolar = mercado.ptax;
    if (dolar) partes.push(`Dólar PTAX a R$ ${numero(dolar.valor, 4)}${dolar.mes ? `, ${pct(dolar.mes.variacao)} no mês` : ''}.`);
    if (partes.length) frases.push(partes.join(' '));
    const real = mercado.real5;
    if (real) {
      const limiar = `${numero(real.limiar, 0)}%`;
      const posicao = Math.abs(real.valor - real.limiar) < 0.005 ? `no limiar de ${limiar}` : real.valor > real.limiar ? `acima do limiar de ${limiar}` : `abaixo do limiar de ${limiar}`;
      frases.push(`Juro real de 5 anos em ${numero(real.valor, 2)}%, ${posicao} que a casa acompanha.`);
    }
  }
  return frases;
}

function carimboDoResumo({ carteiras, mercado }) {
  const prontas = carteiras.filter((c) => c.ctx);
  const ate = prontas.map((c) => c.ctx.datas[c.ctx.datas.length - 1]).filter(Boolean).sort().pop();
  const fechamento = mercado?.ibovespa?.data || null;
  if (ate && ate === hojeIso()) return fechamento ? `carteiras com as cotações de hoje, mercado no fechamento de ${dataBr(fechamento)}` : 'carteiras com as cotações de hoje';
  const base = [ate, fechamento].filter(Boolean).sort().pop();
  return base ? `dados do fechamento de ${dataBr(base)}` : '';
}

function blocoResumo(dados) {
  const frases = frasesDoDia(dados);
  if (!frases.length) return '';
  return `<section class="hj-bloco hj-resumo" aria-labelledby="hj-resumo-t">
    <div class="hj-resumo-cab"><span class="hj-robo">${ROBO}</span><h2 id="hj-resumo-t">Resumo do dia</h2><span class="hj-cresce"></span><span class="hj-nota">${esc(carimboDoResumo(dados))}</span></div>
    <ul class="hj-frases">${frases.map((f) => `<li><i></i><span>${f}</span></li>`).join('')}</ul>
    <div class="hj-botoes"><button type="button" class="hj-bt" data-hj-conversa>Continuar a conversa</button></div>
  </section>`;
}

// ----------------------------------------------------------------- carteiras

/** A curva do retorno acumulado em 200 x 36, como no canvas: só a linha, na cor da carteira. */
function faisca(pontos, cor) {
  const serie = pontos.map((p) => p.acumulado).filter(Number.isFinite);
  if (serie.length < 2) return '';
  const passo = Math.max(1, Math.ceil(serie.length / 120));
  const amostra = serie.filter((_, i) => i % passo === 0 || i === serie.length - 1);
  const min = Math.min(...amostra);
  const max = Math.max(...amostra);
  const amplitude = max - min || 1;
  const pts = amostra.map((v, i) => `${((i / (amostra.length - 1)) * 200).toFixed(1)},${(32 - ((v - min) / amplitude) * 28).toFixed(1)}`).join(' ');
  return `<svg class="hj-faisca" aria-hidden="true" viewBox="0 0 200 36" preserveAspectRatio="none"><polyline fill="none" style="stroke:${cor}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${pts}"/></svg>`;
}

function cartaoDaCarteira({ carteira, ctx, erro }) {
  const cor = esc(corDaCarteira(carteira.cor) || 'var(--txt-3)');
  const link = `#/${encodeURIComponent(carteira.id)}/resumo`;
  if (!ctx) {
    return `<a class="hj-cart" href="${link}"><span class="hj-cart-topo"><i style="background:${cor}"></i><b>${esc(carteira.nome)}</b></span>
      <span class="hj-nota">Não deu pra montar: ${esc(erro || 'sem dados')}</span></a>`;
  }
  const pts = ctx.pontos;
  const retorno = pts.length ? pts[pts.length - 1].acumulado : null;
  const ind = ctx.indicadores;
  const pe = [`${posicoes(ctx).length} ativos`];
  if (Number.isFinite(ind?.sharpe)) pe.push(`Sharpe ${numero(ind.sharpe, 2)}`);
  if (Number.isFinite(ind?.volatilidade)) pe.push(`vol ${pct(ind.volatilidade, 0, false)}`);
  return `<a class="hj-cart" href="${link}">
    <span class="hj-cart-topo"><i style="background:${cor}"></i><b>${esc(carteira.nome)}</b>${retorno == null ? '' : `<span class="hj-ret ${classe(retorno)}">${pct(retorno)}</span>`}</span>
    <span class="hj-valor">${moeda(ctx.consolidado.patrimonio, true)}</span>
    ${faisca(pts, cor)}
    <span class="hj-nota">${pe.join(' · ')}</span></a>`;
}

function ultimoGiro(carteiras) {
  let ultimo = null;
  for (const c of carteiras) {
    for (const t of store.transacoes(c.carteira.id)) {
      if ((t.tipo === 'compra' || t.tipo === 'venda') && t.ticker !== 'CAIXA' && (!ultimo || t.dt > ultimo)) ultimo = t.dt;
    }
  }
  return ultimo;
}

function blocoCarteiras({ carteiras, quem }) {
  if (!carteiras.length) return '';
  const giro = ultimoGiro(carteiras);
  const todasDaCasa = carteiras.every((c) => DA_CASA.includes(c.carteira.id));
  return `<section aria-labelledby="hj-cart-t">
    <div class="hj-cab"><h2 id="hj-cart-t">${quem === 'admin' ? 'Carteiras da casa' : 'Carteiras que acompanho'}</h2>
      <span class="hj-nota">desde o início${giro ? `, ${todasDaCasa ? 'último giro' : 'última operação'} em ${diaMes(giro)}` : ''}</span></div>
    <div class="hj-carts">${carteiras.map(cartaoDaCarteira).join('')}</div>
  </section>`;
}

// ---------------------------------------------------------- precisa de você

function blocoPendencias(pendencias) {
  const visiveis = (pendencias || []).filter((p) => !p.area || store.temAba(p.area));
  if (!visiveis.length) return '';
  const LIMITE = 6;
  const mostradas = visiveis.slice(0, LIMITE);
  const resto = visiveis.length - mostradas.length;
  return `<section class="hj-bloco" aria-labelledby="hj-pend-t">
    <div class="hj-cab hj-justa"><h2 id="hj-pend-t">Precisa de você</h2><span class="hj-nota">o que vence, o que falhou e o que está parado</span></div>
    <ul class="hj-linhas">${mostradas.map((p) => `<li class="hj-pend">
      <i style="background:${COR[p.cor] || COR.neutro}"></i>
      <span class="hj-pend-txt"><b>${esc(p.titulo)}</b><span>${esc(p.detalhe)}</span></span>
      <a class="hj-bt" href="${esc(p.href)}">${esc(p.acao)}</a></li>`).join('')}</ul>
    ${resto > 0 && recursosLocais() ? `<a class="hj-link" href="#/saude">Mais ${resto} em Saúde dos dados</a>` : ''}
  </section>`;
}

// ------------------------------------------------------------------ research

async function setoresDe(tickers) {
  if (!tickers.length) return new Map();
  try {
    const r = await fetch(`/api/ativo?setoresDe=${encodeURIComponent([...tickers].sort().join(','))}`, { headers: await cabecalho() });
    if (!r.ok) return new Map();
    const { setores = {} } = await r.json();
    return new Map(Object.entries(setores).map(([t, nome]) => [t, nomeSetor(nome)]));
  } catch {
    return new Map();
  }
}

/** O que liga o relatório às carteiras: papel em carteira, ou o peso do setor dele. */
function relacao(r, carteiras, setores) {
  const prontas = carteiras.filter((c) => c.ctx);
  if (!prontas.length) return null;
  if (r.ticker) {
    const emissor = String(r.ticker).replace(/\d+$/, '');
    let melhor = null;
    for (const c of prontas) {
      for (const p of posicoes(c.ctx)) {
        if (p.ticker.replace(/\d+$/, '') === emissor && (!melhor || p.peso > melhor.peso)) melhor = { ticker: p.ticker, peso: p.peso, nome: c.carteira.nome };
      }
    }
    return melhor ? { forte: true, texto: `toca ${melhor.ticker}, ${pct(melhor.peso, 1, false)} da ${melhor.nome}` } : { forte: false, texto: 'fora das carteiras' };
  }
  if (r.setor && setores.size) {
    const setor = nomeSetor(r.setor);
    let melhor = null;
    for (const c of prontas) {
      const peso = posicoes(c.ctx).reduce((soma, p) => soma + (setores.get(p.ticker) === setor ? p.peso : 0), 0);
      if (peso > 0 && (!melhor || peso > melhor.peso)) melhor = { peso, nome: c.carteira.nome };
    }
    return melhor ? { forte: true, texto: `${setor} é ${pct(melhor.peso, 1, false)} da ${melhor.nome}` } : { forte: false, texto: 'fora das carteiras' };
  }
  return null;
}

async function blocoResearch(carteiras) {
  if (!store.temAba('ativo')) return '';
  let d;
  try { d = await pegarAtivo({ relatorios: 1, busca: '', setor: '', casa: '', tipo: '', de: '', ate: '', pagina: 1, porPagina: 12 }); } catch { return ''; }
  const itens = (Array.isArray(d?.itens) ? d.itens : []).filter((r) => r.data).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0)).slice(0, 6);
  if (!itens.length) return '';
  const emCarteira = [...new Set(carteiras.filter((c) => c.ctx).flatMap((c) => posicoes(c.ctx).map((p) => p.ticker)))];
  const setores = await setoresDe(emCarteira);
  const nota = [Number.isFinite(d.total) ? `${numero(d.total, 0)} documentos no acervo` : '', `último de ${dataBr(itens[0].data)}`].filter(Boolean).join(', ');
  return `<section class="hj-bloco" aria-labelledby="hj-res-t">
    <div class="hj-cab hj-justa"><h2 id="hj-res-t">Research novo</h2><span class="hj-nota">${nota}</span></div>
    <ul class="hj-linhas">${itens.map((r) => {
      const rel = relacao(r, carteiras, setores);
      const titulo = esc(r.titulo || r.empresa || 'Relatório');
      return `<li class="hj-res">
        <span class="hj-res-meta">${esc(r.casa || '')} · ${esc(dataBr(r.data))}</span>
        <span class="hj-res-tit">${r.ticker ? `<a href="${esc(linkEmpresa(r.ticker))}">${titulo}</a>` : titulo}</span>
        ${rel ? `<span class="hj-chip${rel.forte ? ' forte' : ''}">${esc(rel.texto)}</span>` : ''}</li>`;
    }).join('')}</ul>
    <a class="hj-link" href="#/research">Abrir o acervo</a>
  </section>`;
}

// ------------------------------------------------------------------- lateral

function blocoMercado(m) {
  if (!m) return '';
  const linhas = [];
  if (m.ibovespa) linhas.push(['Ibovespa', numero(m.ibovespa.valor, 0), m.ibovespa.semana ? `${pct(m.ibovespa.semana.variacao)} na semana` : `em ${diaMes(m.ibovespa.data)}`, m.ibovespa.semana ? classe(m.ibovespa.semana.variacao) : '']);
  if (m.ptax) linhas.push(['Dólar PTAX', `R$ ${numero(m.ptax.valor, 4)}`, m.ptax.mes ? `${pct(m.ptax.mes.variacao)} no mês` : `em ${diaMes(m.ptax.data)}`, '']);
  if (m.selic) linhas.push(['Selic', `${numero(m.selic.valor, 2)}%`, m.selic.desde ? `desde ${dataBr(m.selic.desde)}` : '', '']);
  if (m.pre1) linhas.push(['Juro pré de 1 ano', `${numero(m.pre1.valor, 2)}%`, `ETTJ de ${diaMes(m.pre1.data)}`, '']);
  if (m.real5) linhas.push(['Juro real de 5 anos', `${numero(m.real5.valor, 2)}%`, `limiar da casa: ${numero(m.real5.limiar, 0)}%`, '']);
  if (m.ipca12) linhas.push(['IPCA em 12 meses', `${numero(m.ipca12.valor, 2)}%`, `até ${mesAnoCurto(m.ipca12.data)}`, '']);
  if (!linhas.length) return '';
  return `<section class="hj-bloco" aria-labelledby="hj-merc-t"><h2 id="hj-merc-t">Mercado</h2>
    <ul class="hj-linhas">${linhas.map(([rotulo, valor, nota, cor]) => `<li class="hj-merc"><span>${rotulo}</span><span class="hj-merc-dir"><b>${valor}</b><small class="${cor}">${esc(nota)}</small></span></li>`).join('')}</ul>
    ${store.temAba('bw') ? '<a class="hj-link" href="#/bw">Abrir o painel macro</a>' : ''}
  </section>`;
}

function blocoSaude(saude) {
  if (!saude?.fontes?.length) return '';
  const peso = { erro: 0, aviso: 1 };
  const ancoras = saude.fontes.filter((f) => f.estado === 'ok').slice(0, 2);
  const problemas = saude.fontes.filter((f) => f.estado in peso).sort((a, b) => peso[a.estado] - peso[b.estado]).slice(0, 3);
  const mostradas = [...ancoras, ...problemas];
  return `<section class="hj-bloco" aria-labelledby="hj-saude-t"><h2 id="hj-saude-t">Saúde dos dados</h2>
    <ul class="hj-linhas">${mostradas.map((f) => `<li class="hj-fonte"><i style="background:${COR[f.estado]}"></i><span><b>${esc(f.nome)}</b><small>${esc(f.texto)}</small></span></li>`).join('')}</ul>
    ${recursosLocais() ? `<a class="hj-link" href="#/saude">Ver as ${saude.total} fontes</a>` : ''}
  </section>`;
}

function blocoAcessos(acessos) {
  if (!store.temAba('acessos')) return '';
  const linhas = [];
  if (acessos) {
    linhas.push(['Logins', `${acessos.logins}${acessos.comRegra ? `, sendo ${acessos.comRegra} com regra própria` : ''}`]);
    if (acessos.clientes) linhas.push(['Clientes', `${acessos.clientes} ${acessos.clientes === 1 ? 'entra' : 'entram'} direto na carteira`]);
  }
  return `<section class="hj-bloco" aria-labelledby="hj-ac-t"><h2 id="hj-ac-t">Acessos e custos</h2>
    ${linhas.length
      ? linhas.map(([rotulo, valor]) => `<div class="hj-par"><span>${rotulo}</span><b>${esc(valor)}</b></div>`).join('')
      : '<div class="hj-par"><span>A contagem de logins vem do Supabase, que esta cópia local não usa.</span></div>'}
    <a class="hj-link" href="#/acessos">Abrir acessos</a>
  </section>`;
}

function blocoProventos(carteiras) {
  const primeira = carteiras.find((c) => c.ctx && c.ctx.proventos?.lista?.length);
  if (!primeira) return '';
  const itens = primeira.ctx.proventos.lista.slice(0, 3);
  return `<section class="hj-bloco" aria-labelledby="hj-prov-t"><h2 id="hj-prov-t">Proventos recentes</h2>
    <ul class="hj-linhas">${itens.map((p) => `<li class="hj-prov"><span class="hj-prov-data">${diaMes(p.dt)}</span>
      <span class="hj-prov-quem"><b>${esc(p.ticker)}</b> <span>${TIPO_DE_PROVENTO[p.provTipo] || esc(p.provTipo || '')}</span></span>
      <b class="alta">${moeda(p.total, true)}</b></li>`).join('')}</ul>
    <div class="hj-nota hj-pe">Carteira ${esc(primeira.carteira.nome)}.</div>
  </section>`;
}

// ---------------------------------------------------------------------- tela

export default {
  precisaCarteira: false,
  // O título "Hoje" mora na barra de topo da casca; a tela não repete cabeçalho.
  titulo: () => '<h1>Hoje</h1>',
  acoes: () => '',

  async montar(raiz) {
    const quem = papel() === 'admin' ? 'admin' : 'equipe';
    const todas = store.carteiras();
    const daCasa = DA_CASA.map((id) => todas.find((c) => c.id === id)).filter(Boolean);
    const escolhidas = (quem === 'admin' ? daCasa : todas.slice(0, 6));

    raiz.innerHTML = `<div class="hj" data-papel="${quem}">
      <div class="hj-coluna">
        <div data-hj="resumo"><div class="hj-bloco esqueleto" style="height:190px"></div></div>
        <div data-hj="carteiras">${escolhidas.length ? '<div class="hj-bloco esqueleto" style="height:170px"></div>' : ''}</div>
        <div data-hj="pendencias"></div>
        <div data-hj="research"></div>
      </div>
      <aside class="hj-lateral">
        <div data-hj="mercado"><div class="hj-bloco esqueleto" style="height:340px"></div></div>
        <div data-hj="saude"></div>
        <div data-hj="acessos"></div>
        <div data-hj="proventos"></div>
      </aside></div>`;
    const por = (nome, html) => { const alvo = raiz.querySelector(`[data-hj="${nome}"]`); if (alvo && raiz.isConnected) alvo.innerHTML = html || ''; };
    raiz.addEventListener('click', (ev) => { if (ev.target.closest('[data-hj-conversa]')) abrirAssistente(true); });

    const carteirasProntas = Promise.all(escolhidas.map(async (carteira) => {
      try { return { carteira, ctx: await contextoDe(carteira.id) }; } catch (erro) { return { carteira, ctx: null, erro: erro.message }; }
    }));
    const doServidor = pegarHoje().catch(() => null);

    doServidor.then((h) => {
      por('mercado', blocoMercado(h?.mercado));
      if (quem !== 'admin') return;
      por('pendencias', blocoPendencias(h?.pendencias));
      por('saude', blocoSaude(h?.saude));
      por('acessos', blocoAcessos(h?.acessos));
    });
    carteirasProntas.then((carteiras) => {
      por('carteiras', blocoCarteiras({ carteiras, quem }));
      if (quem !== 'admin') por('proventos', blocoProventos(carteiras));
      blocoResearch(carteiras).then((html) => por('research', html));
    });
    const [carteiras, h] = await Promise.all([carteirasProntas, doServidor]);
    por('resumo', blocoResumo({ carteiras, mercado: h?.mercado || null, quem }));
  },
};
