// Entrada do cliente (papel "cliente" da casca, board Cliente do canvas): a carteira
// dele em poucos blocos, sem trilho, sem menu, sem o Carlos e sem lançamento.
//
// Duas telas com a interface de sempre: `resumo` (troca o Resumo da equipe quando o
// papel é cliente) e `documentos` (troca a aba Relatório: só os PDFs que a mesa
// publicou para a carteira). Todo número sai do contexto da carteira (`ctx`) e dos
// mesmos módulos da tela da equipe; aqui só há proporção de barra e a leitura do
// último ajuste, que compara as posições abertas antes e depois do último giro.
//
// O que a carteira não tem não aparece: sem PDF publicado, sem bloco de documentos
// nem botão de relatório; fora das carteiras da casa (que giram todo mês), sem o
// bloco de último ajuste. O disclaimer é o texto completo da compliance, o mesmo dos
// relatórios (`disclaimerCompleto`, app/js/relatorio.js).

import { moeda, pct, data as fmtData } from '../fmt.js';
import { esc } from '../ui.js';
import { cabecalho } from '../auth.js';
import { consolidar } from '../engine.js';
import { carregarBenchmarks } from '../benchmarks.js';
import { recortarSerie, contextoDe } from '../main.js';
import { carteiras as listaDeCarteiras, pref } from '../store.js';
import { DA_CASA } from '../casca.js';
import { corDaCarteira } from '../charts.js';
import { disclaimerCompleto } from '../relatorio.js';
import { carregarSetores, alocacaoPorSetor, nomeDaPosicaoNaTela } from './resumo-v5.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const sinal = (v) => (v > 0 ? 'alta' : v < 0 ? 'baixa' : '');
const TIPO_PROVENTO = { dividendo: 'dividendo', jcp: 'juros sobre capital', rendimento: 'rendimento', restituicao: 'restituição' };
const COMPARAR = [
  { id: 'cdi', rotulo: 'CDI', celular: true },
  { id: 'idiv', rotulo: 'Índice de dividendos (IDIV)' },
  { id: 'ibov', rotulo: 'Ibovespa', celular: true },
  { id: 'ipca', rotulo: 'Inflação (IPCA)' },
];

// --------------------------------------------------------------- documentos

let pdfs = null;
async function pdfsPublicados() {
  if (!pdfs) {
    pdfs = fetch('/api/data?acao=relatorios', { headers: await cabecalho() })
      .then((r) => (r.ok ? r.json() : { relatorios: [] }))
      .then((j) => j.relatorios || [])
      .catch(() => { pdfs = null; return []; });
  }
  return pdfs;
}
/** O relatório mensal da carteira, do mais novo para o mais velho. A nota e a apresentação comercial são da mesa. */
const relatoriosDa = (lista, id) => lista.filter((x) => x.carteiraId === id && x.formato === 'deck').sort((a, b) => b.corte.localeCompare(a.corte));

async function baixar(chave, nome) {
  const r = await fetch(`/api/data?acao=relatorio-pdf&chave=${encodeURIComponent(chave)}`, { headers: await cabecalho() });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || `HTTP ${r.status}`);
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function ligarDownloads(raiz) {
  const ao = async (ev) => {
    const bt = ev.target.closest('[data-cl-pdf]');
    if (!bt) return;
    ev.preventDefault();
    bt.setAttribute('aria-busy', 'true');
    try { await baixar(bt.dataset.clPdf, bt.dataset.nome); } catch (e) { bt.textContent = `Falhou: ${e.message}`; }
    bt.removeAttribute('aria-busy');
  };
  raiz.addEventListener('click', ao);
  document.getElementById('topo-acoes')?.addEventListener('click', ao);
  return () => document.getElementById('topo-acoes')?.removeEventListener('click', ao);
}

const linhaDoc = (x) => `<li><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/></svg>
  <span>Relatório mensal, fechamento de ${fmtData(x.corte)}</span>
  <a href="#" data-cl-pdf="${esc(x.chave)}" data-nome="${esc(x.nome)}">Baixar PDF</a></li>`;

// ------------------------------------------------------------------ contas

/** Retorno entre dois pontos da série (acumulado é fração desde o começo). */
const entre = (a, b) => (a && b ? (1 + b.acumulado) / (1 + a.acumulado) - 1 : null);

function retornosDoCliente(pontos) {
  if (pontos.length < 2) return null;
  const ultimo = pontos[pontos.length - 1];
  const mes = ultimo.dt.slice(0, 7);
  const ano = ultimo.dt.slice(0, 4);
  const antesDoMes = [...pontos].reverse().find((p) => p.dt < `${mes}-01`) || pontos[0];
  const antesDoAno = [...pontos].reverse().find((p) => p.dt < `${ano}-01-01`) || pontos[0];
  return {
    ultimo, mes, ano,
    noMes: entre(antesDoMes, ultimo),
    noAno: entre(antesDoAno, ultimo),
    desdeInicio: ultimo.acumulado,
    inicio: pontos[0].dt,
  };
}

/**
 * Quem entrou e quem saiu no último giro: as posições abertas na véspera contra as
 * abertas depois do dia do giro. Caixa e posição zerada no mesmo dia ficam fora.
 */
function ultimoAjuste(transacoes, cotacoes) {
  const giros = transacoes.filter((t) => (t.tipo === 'compra' || t.tipo === 'venda') && t.ticker !== 'CAIXA').map((t) => t.dt).sort();
  const dia = giros[giros.length - 1];
  if (!dia) return null;
  const abertas = (ate) => new Set(consolidar(transacoes.filter((t) => t.dt <= ate), cotacoes).abertas.filter((p) => p.ticker !== 'CAIXA' && p.qtd > 0).map((p) => p.ticker));
  const vespera = transacoes.filter((t) => t.dt < dia).map((t) => t.dt).sort().pop();
  const antes = vespera ? abertas(vespera) : new Set();
  const depois = abertas(dia);
  const entraram = [...depois].filter((t) => !antes.has(t)).sort();
  const sairam = [...antes].filter((t) => !depois.has(t)).sort();
  return entraram.length || sairam.length ? { dia, entraram, sairam } : null;
}

const listaEmTexto = (itens) => (itens.length > 1 ? `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}` : itens[0] || '');

// ------------------------------------------------------------------ blocos

function blocoPatrimonio(ctx, r) {
  const { consolidado } = ctx;
  const rendimento = consolidado.patrimonio - consolidado.fluxoCaixa;
  const nomeMes = MESES[Number(r.mes.slice(5, 7)) - 1];
  const caixa = (rotulo, curto, valor, nota) => `<div class="cl-caixa"><small><span class="cl-largo">${rotulo}</span><span class="cl-curto">${curto}</span></small><b class="${sinal(valor)}">${valor === null ? '–' : pct(valor, valor !== null && Math.abs(valor) >= 0.1 ? 2 : 1)}</b><span class="cl-largo">${nota}</span></div>`;
  return `<div class="cl-patrimonio">
    <small>Patrimônio</small>
    <b class="cl-valor">${moeda(consolidado.patrimonio)}</b>
    <p class="cl-frase">São ${moeda(rendimento, true)} de rendimento sobre os ${moeda(consolidado.fluxoCaixa, true)} aplicados.${consolidado.proventos > 0 ? ` Desse rendimento, ${moeda(consolidado.proventos, true)} vieram de proventos.` : ''}</p>
    <div class="cl-caixas">
      ${caixa(`Em ${nomeMes}`, nomeMes[0].toUpperCase() + nomeMes.slice(1), r.noMes, 'mês em curso')}
      ${caixa(`Em ${r.ano}`, r.ano, r.noAno, 'no ano')}
      ${caixa('Desde o início', 'Desde o início', r.desdeInicio, `desde ${fmtData(r.inicio)}`)}
    </div>
  </div>`;
}

function blocoComparacao(r, indices) {
  const linhas = [{ rotulo: 'Sua carteira', valor: r.desdeInicio, minha: true, celular: true }, ...indices];
  const maior = Math.max(...linhas.map((l) => Math.abs(l.valor || 0)), 0.0001);
  return `<div class="cl-comparacao">
    <h2>Comparação desde o início</h2>
    <p class="cl-sub cl-largo">Sua carteira e os índices no mesmo período.</p>
    <ul>${linhas.map((l) => `<li class="${l.minha ? 'cl-minha' : ''} ${l.celular ? '' : 'cl-so-largo'}">
      <span class="cl-par"><span>${esc(l.rotulo)}</span><b>${Number.isFinite(l.valor) ? pct(l.valor) : '–'}</b></span>
      <i><em style="width:${Number.isFinite(l.valor) ? Math.max(1.5, (Math.abs(l.valor) / maior) * 100) : 0}%"></em></i></li>`).join('')}</ul>
  </div>`;
}

function blocoSetores(alocacao) {
  const lista = alocacao.setores.slice(0, 6);
  const maior = Math.max(...lista.map((s) => s.peso), 0.0001);
  return `<section class="cl-bloco cl-so-largo"><h2>Onde está o dinheiro</h2>
    <ul class="cl-barras">${lista.map((s) => `<li><span class="cl-par"><span>${esc(s.nome)}</span><b>${pct(s.peso, 1, false)}</b></span>
      <i><em style="width:${(s.peso / maior) * 100}%;background:var(${s.variavel})"></em></i></li>`).join('')}</ul></section>`;
}

function blocoPosicoes(ctx) {
  const abertas = ctx.consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && p.valorMercado > 0).sort((a, b) => b.peso - a.peso);
  const linha = (p, oculta) => `<li${oculta ? ' hidden data-cl-mais' : ''}><b>${esc(p.ticker)}</b><span>${esc(nomeDaPosicaoNaTela(p, ctx.carteira.id) || '')}</span><em>${pct(p.peso, 1, false)}</em></li>`;
  return `<section class="cl-bloco cl-so-largo"><h2>Maiores posições</h2>
    <ul class="cl-posicoes">${abertas.map((p, i) => linha(p, i >= 5)).join('')}</ul>
    ${abertas.length > 5 ? `<button type="button" class="cl-link" data-cl-todas>Ver as ${abertas.length} posições</button>` : ''}</section>`;
}

function blocoProventos(ctx) {
  const { proventos, consolidado } = ctx;
  if (!proventos?.lista?.length) return '';
  const doze = proventos.ultimos12;
  const rend = consolidado.custoDasAbertas > 0 && doze > 0 ? doze / consolidado.custoDasAbertas : null;
  return `<section class="cl-bloco cl-so-largo"><h2>Proventos</h2>
    <b class="cl-valor-m">${moeda(consolidado.proventos)}</b>
    <p class="cl-sub">recebidos desde o início${rend !== null ? `, ${pct(rend, 1, false)} do custo nos últimos 12 meses` : ''}</p>
    <ul class="cl-prov">${proventos.lista.slice(0, 3).map((x) => `<li><span class="cl-data">${fmtData(x.dt).slice(0, 5)}</span>
      <span class="cl-quem"><b>${esc(x.ticker)}</b> ${esc(TIPO_PROVENTO[x.provTipo] || x.provTipo)}</span><b class="alta">${moeda(x.total, true)}</b></li>`).join('')}</ul></section>`;
}

function blocoAjuste(aj, ctx) {
  if (!aj) return '';
  const comNome = (t) => { const nome = nomeDaPosicaoNaTela({ ticker: t, nome: '' }, ctx.carteira.id); return nome && nome !== t ? `${nome} (${t})` : t; };
  const lado = (rotulo, classe, itens) => (itens.length ? `<div class="cl-lado"><b class="${classe}">${rotulo}</b>
    <span class="cl-largo">${esc(listaEmTexto(itens.map(comNome)))}.</span><span class="cl-curto">${esc(listaEmTexto(itens))}.</span></div>` : '');
  return `<section class="cl-bloco cl-ajuste"><h2><span class="cl-largo">O que mudou no último ajuste</span><span class="cl-curto">Último ajuste</span> <small>${fmtData(aj.dia)}</small></h2>
    <div class="cl-lados">${lado('Entraram', 'alta', aj.entraram)}${lado('Saíram', 'baixa', aj.sairam)}</div></section>`;
}

// -------------------------------------------------------------------- telas

const resumo = {
  precisaCarteira: true,
  titulo: (ctx) => `<h1>Carteira ${esc(ctx.carteira.nome)}</h1>`,
  // O botão só existe quando a mesa publicou o PDF: ele é preenchido no `montar`.
  acoes: () => '<span data-cl-relatorio hidden></span>',

  async montar(raiz, ctx) {
    const r = retornosDoCliente(ctx.pontos);
    if (!r) {
      raiz.innerHTML = '<div class="cl"><section class="cl-bloco"><h2>Sua carteira ainda não tem histórico</h2><p class="cl-sub">Os números aparecem depois do primeiro fechamento.</p></section></div>';
      return [];
    }
    const daCasa = DA_CASA.includes(ctx.carteira.id);
    const aj = daCasa ? ultimoAjuste(ctx.transacoes, ctx.cotacoes) : null;
    const corte = r.ultimo.dt;

    raiz.innerHTML = `<div class="cl">
      <header class="cl-cel-cab"><h1>Sua carteira</h1><span>fechamento de ${fmtData(corte)}</span></header>
      <section class="cl-bloco cl-principal">${blocoPatrimonio(ctx, r)}<div data-cl-comparacao>${blocoComparacao(r, [])}</div></section>
      <div class="cl-trio"><div data-cl-setores class="cl-so-largo"><section class="cl-bloco esqueleto" style="height:280px"></section></div>${blocoPosicoes(ctx)}${blocoProventos(ctx)}</div>
      ${blocoAjuste(aj, ctx)}
      <div data-cl-docs></div>
      <div data-cl-casa class="cl-so-largo"></div>
      <footer class="cl-pe">
        <p>Posição do fechamento de ${fmtData(corte)}. Rentabilidade passada não é garantia de rentabilidade futura.</p>
        <details class="cl-disclaimer"><summary>Informações importantes</summary>${disclaimerCompleto(corte)}</details>
      </footer>
    </div>`;

    const limpar = [ligarDownloads(raiz)];
    raiz.querySelector('[data-cl-todas]')?.addEventListener('click', (ev) => {
      for (const li of raiz.querySelectorAll('[data-cl-mais]')) li.hidden = false;
      ev.currentTarget.remove();
    });

    // Índices no mesmo período da carteira: CDI e Ibovespa no celular, mais IDIV e IPCA na tela larga.
    carregarBenchmarks(COMPARAR.map((c) => c.id), ctx.datas, pref('metas') || {}).then((b) => {
      const indices = COMPARAR.map((c) => {
        const serie = b?.[c.id]?.serie ? recortarSerie(b[c.id].serie, ctx.datas) : null;
        return { ...c, valor: serie?.c?.length ? serie.c[serie.c.length - 1] : null };
      }).filter((c) => Number.isFinite(c.valor));
      const alvo = raiz.querySelector('[data-cl-comparacao]');
      if (alvo) alvo.innerHTML = blocoComparacao(r, indices);
    }).catch(() => {});

    carregarSetores(ctx.consolidado.abertas.map((p) => p.ticker)).then((setores) => {
      const alvo = raiz.querySelector('[data-cl-setores]');
      if (alvo) alvo.outerHTML = blocoSetores(alocacaoPorSetor(ctx.consolidado.abertas.filter((p) => p.ticker !== 'CAIXA'), setores));
    });

    pdfsPublicados().then((lista) => {
      const meus = relatoriosDa(lista, ctx.carteira.id);
      if (!meus.length) return;
      const alvo = raiz.querySelector('[data-cl-docs]');
      if (alvo) alvo.outerHTML = `<section class="cl-bloco cl-docs"><h2>Documentos</h2><ul class="cl-lista-docs">${meus.slice(0, 2).map(linhaDoc).join('')}</ul></section>`;
      const lugar = document.querySelector('#topo-acoes [data-cl-relatorio]');
      if (lugar) lugar.outerHTML = `<a class="btn" href="#" data-cl-pdf="${esc(meus[0].chave)}" data-nome="${esc(meus[0].nome)}">Baixar o relatório do mês</a>`;
    });

    // Carteiras da casa que o login enxerga, pelo retorno desde o início de cada uma.
    const casa = DA_CASA.map((id) => listaDeCarteiras().find((c) => c.id === id)).filter(Boolean);
    if (casa.length) {
      Promise.all(casa.map((c) => contextoDe(c.id).then((x) => x.pontos[x.pontos.length - 1]?.acumulado ?? null).catch(() => null))).then((rets) => {
        const alvo = raiz.querySelector('[data-cl-casa]');
        if (!alvo || !alvo.isConnected) return;
        alvo.innerHTML = `<h2 class="cl-casa-tit">Para acompanhar: carteiras da casa <small>rentabilidade desde o início de cada uma</small></h2>
          <div class="cl-casa">${casa.map((c, i) => `<a href="#/${encodeURIComponent(c.id)}/resumo" class="cl-casa-item"><i style="background:${esc(corDaCarteira(c.cor) || 'var(--txt-3)')}"></i><b>${esc(c.nome)}</b><span class="${sinal(rets[i])}">${Number.isFinite(rets[i]) ? pct(rets[i]) : ''}</span></a>`).join('')}</div>`;
      });
    }
    return limpar;
  },
};

const documentos = {
  precisaCarteira: true,
  titulo: (ctx) => `<h1>Carteira ${esc(ctx.carteira.nome)}</h1>`,
  async montar(raiz, ctx) {
    raiz.innerHTML = '<div class="cl"><section class="cl-bloco esqueleto" style="height:160px"></section></div>';
    const meus = relatoriosDa(await pdfsPublicados(), ctx.carteira.id);
    const corte = ctx.datas[ctx.datas.length - 1];
    raiz.innerHTML = `<div class="cl">
      <header class="cl-cel-cab"><h1>Documentos</h1><span>da carteira ${esc(ctx.carteira.nome)}</span></header>
      <section class="cl-bloco cl-docs"><h2>Documentos</h2>
      ${meus.length ? `<ul class="cl-lista-docs">${meus.map(linhaDoc).join('')}</ul>` : '<p class="cl-sub">Nenhum documento publicado para esta carteira ainda. Quando a casa publicar o relatório do mês, ele aparece aqui.</p>'}</section>
      <footer class="cl-pe"><details class="cl-disclaimer"><summary>Informações importantes</summary>${disclaimerCompleto(corte)}</details></footer>
    </div>`;
    return [ligarDownloads(raiz)];
  },
};

/** Telas do papel cliente que substituem as da equipe, pela mesma rota. */
export const TELAS_DO_CLIENTE = { resumo, relatorio: documentos };
