// Tela Comparador (#/comparar/PETR4,VALE3): até seis papéis lado a lado.
//
// A pergunta é "qual destes, e por quê", então a tela vai do que todo mundo
// olha primeiro (o preço no mesmo período, na mesma base) para o que explica
// a diferença: indicadores na mesma régua, fatores, e receita, lucro e margens
// no tempo. Tudo chega pronto de /api/ativo?comparar=; aqui só se alinha,
// formata e desenha.
//
// A lista mora na URL (#/comparar/A,B,C) para ser compartilhável, mas mexer
// nela não recarrega a tela: a URL é regravada com replaceState, que não
// dispara o hashchange do roteador. Recarregar a cada papel jogaria fora os
// gráficos, a rolagem e o que já veio do servidor.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, delegar, toast } from '../ui.js';
import {
  pegarAtivo, campoDeBusca, limparTicker, lerListaDeComparacao, linkComparar, linkEmpresa, acharNoSetor,
  slugSetor, nomeSetor, papelHtml, traco, recado, lerPreferencia, gravarPreferencia, lerRecentes, lerFavoritos,
  itemDaBusca, rotuloPeriodo, MAXIMO_COMPARAR, comAbasDeAcoes,
} from '../ativo/comum.js';
import {
  INDICADOR, GRUPOS, FATORES, PERIODOS_RETORNO, valorDaLinha, indicadorHtml, melhorIndice, rotuloHtml,
  rotuloDaReceita,
} from '../ativo/catalogo.js';
import { paleta, radar, barrasAgrupadas, linhasMultiplas, legendaHtml } from '../ativo/graficos.js';

const fin = Number.isFinite;

// ===========================================================================
// O que se compara
// ===========================================================================

/*
 * Linhas da tabela, uma chave do catálogo cada. O grupo e o rótulo vêm do
 * catálogo; aqui só se escolhe o recorte que diz alguma coisa entre empresas
 * diferentes. Valor por ação (LPA, proventos por ação) fica fora: R$ 3 contra
 * R$ 0,40 não compara nada entre duas empresas.
 */
const CHAVES_DA_TABELA = [
  'preco', 'valorDeMercado', 'liquidez',
  'dy', 'pl', 'pvp', 'evEbitda', 'psr', 'peg',
  'divLiqEbitda', 'divLiqPl', 'liquidezCorrente',
  'margemBruta', 'margemEbitda', 'margemLiquida',
  'roe', 'roic', 'roa',
  'cagrReceita5', 'cagrLucro5',
  'payout',
  'm1', 'ytd', 'a1', 'a1Total', 'a5',
  'vol1a', 'beta1a', 'drawdownMax5a',
  'piotroski', 'altman', 'magicRank',
  'upside', 'casas',
];

// Mercado primeiro: preço e tamanho situam a comparação antes dos múltiplos.
const ORDEM_DOS_GRUPOS = ['mercado', 'valuation', 'endividamento', 'eficiencia', 'rentabilidade', 'crescimento',
  'proventos', 'retornos', 'risco', 'scores', 'research'];

const MARGENS = ['margemBruta', 'margemEbitda', 'margemEbit', 'margemLiquida'];

// Janelas do gráfico, as mesmas do quadro de retornos (e da conta do servidor).
const MESES_DA_JANELA = { m1: 1, m3: 3, m6: 6, a1: 12, a2: 24, a5: 60 };

// Quantos exercícios os gráficos anuais mostram: os que a ficha traz.
const EXERCICIOS = 6;

const FORA_DO_UNIVERSO = 'papel fora do universo de ações (FII, ETF de renda fixa ou sem cadastro na B3): sem indicadores';

// ===========================================================================
// Base 100
// ===========================================================================

/** Mesma conta de `menosMeses` em api/_indicadores.js: dia 31 vira o último dia do mês. */
function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(iso.slice(8, 10)), ultimoDia)).padStart(2, '0')}`;
}

/** Último índice com data <= alvo, ou -1. */
function indiceAte(datas, alvo) {
  let baixo = 0;
  let alto = datas.length - 1;
  let resposta = -1;
  while (baixo <= alto) {
    const meio = (baixo + alto) >> 1;
    if (datas[meio] <= alvo) { resposta = meio; baixo = meio + 1; } else alto = meio - 1;
  }
  return resposta;
}

/*
 * Séries em base 100 no mesmo calendário.
 *
 * A base é o último fechamento até o corte da janela, a mesma convenção dos
 * retornos do servidor: com todos os papéis cobrindo a janela, o fim da linha
 * bate com o "12 meses" da tabela. Quem começa a negociar depois do corte
 * empurra a base de TODOS para a estreia dele, porque base 100 só compara com
 * o mesmo ponto de partida; a tela diz quem empurrou.
 *
 * Papel que não negociou num dia repete o último fechamento (é o preço que
 * valia), mas só dentro da própria série: depois do último negócio a linha
 * para em vez de ficar reta até hoje.
 */
function emBase100(itens, periodo, modo) {
  const series = [];
  const semSerie = [];
  for (const it of itens) {
    const p = it.dado.precoAjustado;
    const d = Array.isArray(p?.d) ? p.d : [];
    const total = modo === 'total' && Array.isArray(p?.total) && p.total.length === d.length ? p.total : null;
    const v = total || p?.c;
    if (d.length < 2 || !Array.isArray(v)) { semSerie.push(it.ticker); continue; }
    series.push({ ...it, d, v, semTotal: modo === 'total' && !total });
  }
  if (!series.length) return { series: [], semSerie };

  const fim = series.reduce((m, s) => (s.d[s.d.length - 1] > m ? s.d[s.d.length - 1] : m), '');
  const corte = periodo === 'ytd' ? `${Number(fim.slice(0, 4)) - 1}-12-31` : menosMeses(fim, MESES_DA_JANELA[periodo] || 12);

  let natural = '';
  for (const s of series) {
    const i = indiceAte(s.d, corte);
    if (i >= 0 && s.d[i] > natural) natural = s.d[i];
  }
  let base = natural;
  let empurrou = null;
  for (const s of series) {
    if (!base || s.d[0] > base) { base = s.d[0]; empurrou = s.ticker; }
  }
  if (natural && base === natural) empurrou = null;

  const calendario = new Set([base]);
  for (const s of series) {
    for (let i = Math.max(0, indiceAte(s.d, base) + 1); i < s.d.length; i++) calendario.add(s.d[i]);
  }
  const datas = [...calendario].sort();

  const saida = [];
  for (const s of series) {
    const i0 = indiceAte(s.d, base);
    const v0 = s.v[i0];
    if (!(fin(v0) && v0 > 0)) { semSerie.push(s.ticker); continue; }
    const ultimo = s.d[s.d.length - 1];
    let j = i0;
    const valores = datas.map((dt) => {
      if (dt > ultimo) return null;
      while (j + 1 < s.d.length && s.d[j + 1] <= dt) j++;
      return fin(s.v[j]) && s.v[j] > 0 ? (s.v[j] / v0) * 100 : null;
    });
    saida.push({ ticker: s.ticker, cor: s.cor, valores, ultimo, semTotal: s.semTotal });
  }
  return { datas, base, fim, empurrou, series: saida, semSerie };
}

// ===========================================================================
// Pedaços de HTML
// ===========================================================================

function segmento(grupo, opcoes, atual, rotulo) {
  return `<div class="segmento" role="group" aria-label="${esc(rotulo)}">
    ${opcoes.map(([valor, texto]) => `<button type="button" data-cmp-${grupo}="${esc(valor)}" class="${valor === atual ? 'ativo' : ''}"
      aria-pressed="${valor === atual}">${esc(texto)}</button>`).join('')}
  </div>`;
}

// "Margem bruta" vira "Bruta" no seletor: o título do cartão já diz que é margem.
function rotuloCurtoDaMargem(chave) {
  const r = INDICADOR[chave].rotulo.replace(/^margem\s+/i, '');
  return r.charAt(0).toUpperCase() + r.slice(1);
}

function tituloDoMelhor(chave) {
  return `melhor entre os comparados: ${INDICADOR[chave].menorEhMelhor ? 'menor' : 'maior'} é melhor`;
}

function tabelaHtml(itens) {
  const cabeca = `<thead><tr>
    <th class="txt">Indicador</th>
    ${itens.map((it) => `<th class="ac-cmp-th">
      <a class="ac-cmp-th-papel" href="${esc(linkEmpresa(it.ticker))}"><i style="background:${esc(it.cor)}"></i>${esc(it.ticker)}</a>
      <small>${esc(it.dado.linha?.nome || '')}</small></th>`).join('')}
  </tr></thead>`;

  let corpo = '';
  const vazias = [];
  for (const id of ORDEM_DOS_GRUPOS) {
    const grupo = GRUPOS.find((g) => g.id === id);
    let linhas = '';
    for (const chave of CHAVES_DA_TABELA.filter((k) => INDICADOR[k]?.grupo === id)) {
      const valores = itens.map((it) => (it.dado.linha ? valorDaLinha(it.dado.linha, chave) : null));
      // Linha sem número em nenhum papel (EV/EBITDA entre bancos) é uma fileira de traços: sai, e o rodapé diz.
      if (!valores.some(fin)) { vazias.push(chave); continue; }
      /*
       * Empate no melhor destaca todos os empatados; empate de todos não
       * destaca nenhum. Marcar só o primeiro de dois Piotroski 6 diria que um
       * é melhor que o outro, e não é.
       */
      const melhor = melhorIndice(chave, valores);
      const numeros = valores.filter(fin);
      const empatados = melhor < 0 ? [] : valores.map((v, i) => (v === valores[melhor] ? i : -1)).filter((i) => i >= 0);
      const destacados = new Set(empatados.length === numeros.length ? [] : empatados);
      linhas += `<tr>
        <td class="txt">${rotuloHtml(chave)}</td>
        ${itens.map((it, i) => {
          const celula = it.dado.linha ? indicadorHtml(chave, valores[i], { linha: it.dado.linha }) : traco(FORA_DO_UNIVERSO);
          return destacados.has(i)
            ? `<td class="ac-cmp-melhor" title="${esc(tituloDoMelhor(chave))}">${celula}</td>`
            : `<td>${celula}</td>`;
        }).join('')}
      </tr>`;
    }
    if (linhas) corpo += `<tr class="ac-cmp-grupo"><td class="txt" colspan="${itens.length + 1}">${esc(grupo?.rotulo || id)}</td></tr>${linhas}`;
  }

  const notas = [];
  if (itens.length > 1) notas.push('Destaque no melhor de cada linha, respeitando a direção do indicador. Tamanho, preço e cobertura não têm melhor e ficam sem destaque.');
  if (vazias.length) notas.push(`Sem número para nenhum dos papéis, e por isso fora da tabela: ${vazias.map((k) => INDICADOR[k].rotulo).join(', ')}.`);
  return `<div class="tabela-envolve"><table class="tabela ac-cmp-tabela">${cabeca}<tbody>${corpo}</tbody></table></div>
    ${notas.length ? `<div class="cartao-corpo ac-cmp-notas">${notas.map((n) => recado(n)).join('')}</div>` : ''}`;
}

function conteudoHtml(itens, estado) {
  const periodos = PERIODOS_RETORNO.map((p) => [p.chave, p.rotulo]);
  return `
    <div class="cartao ac-cmp-cartao">
      <div class="cartao-cabeca ac-cmp-cabeca">
        <div><h3>Desempenho em base 100</h3><span class="rotulo" data-cmp-base-rotulo></span></div>
        <div class="ac-cmp-controles">
          ${segmento('base', [['preco', 'Preço'], ['total', 'Com proventos']], estado.base, 'Série')}
          ${segmento('periodo', periodos, estado.periodo, 'Período')}
        </div>
      </div>
      <div class="cartao-corpo">
        <div data-cmp-grafico="preco"></div>
        <div class="ac-cmp-resumo" data-cmp-resumo></div>
        <div class="ac-cmp-notas" data-cmp-nota="preco"></div>
      </div>
    </div>
    <div class="cartao ac-cmp-cartao">
      <div class="cartao-cabeca">
        <div><h3>Indicadores lado a lado</h3><span class="rotulo">mesma régua do universo de ações</span></div>
      </div>
      ${tabelaHtml(itens)}
    </div>
    <div class="grade g-2 alinha-topo">
      <div class="cartao ac-cmp-cartao">
        <div class="cartao-cabeca">
          <div><h3>Fatores</h3><span class="rotulo">percentil no mercado, 100 = melhor</span></div>
        </div>
        <div class="cartao-corpo">
          <div data-cmp-grafico="radar"></div>
          <div class="ac-cmp-notas" data-cmp-nota="radar"></div>
        </div>
      </div>
      <div class="cartao ac-cmp-cartao">
        <div class="cartao-cabeca ac-cmp-cabeca">
          <div><h3>Margens no tempo</h3><span class="rotulo">por exercício</span></div>
          ${segmento('margem', MARGENS.map((k) => [k, rotuloCurtoDaMargem(k)]), estado.margem, 'Margem')}
        </div>
        <div class="cartao-corpo">
          <div data-cmp-grafico="margens"></div>
          <div class="ac-cmp-notas" data-cmp-nota="margens"></div>
        </div>
      </div>
    </div>
    <div class="grade g-2 alinha-topo">
      <div class="cartao ac-cmp-cartao">
        <div class="cartao-cabeca">
          <div><h3>Receita por exercício</h3><span class="rotulo">demonstração anual da CVM</span></div>
        </div>
        <div class="cartao-corpo">
          <div data-cmp-grafico="receita"></div>
          <div class="ac-cmp-notas" data-cmp-nota="receita"></div>
        </div>
      </div>
      <div class="cartao ac-cmp-cartao">
        <div class="cartao-cabeca">
          <div><h3>Lucro por exercício</h3><span class="rotulo">dos controladores, quando a DRE separa</span></div>
        </div>
        <div class="cartao-corpo">
          <div data-cmp-grafico="lucro"></div>
          <div class="ac-cmp-notas" data-cmp-nota="lucro"></div>
        </div>
      </div>
    </div>`;
}

/** Exercícios presentes em algum dos papéis, os mais recentes. */
function exerciciosDe(itens) {
  const anos = new Set();
  for (const it of itens) for (const p of it.dado.anual || []) if (p?.fim) anos.add(rotuloPeriodo(p.fim));
  return [...anos].filter((a) => a !== '–').sort().slice(-EXERCICIOS);
}

function valoresPorAno(it, anos, ler) {
  const porAno = new Map((it.dado.anual || []).map((p) => [rotuloPeriodo(p.fim), p]));
  return anos.map((a) => {
    const p = porAno.get(a);
    const v = p ? ler(p) : null;
    return fin(v) ? v : null;
  });
}

const listaDeNomes = (tickers) => tickers.join(', ');

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  // Aba da área Ações: o título é o da área, e a faixa de abas diz qual tela é esta.
  titulo: () => '<h1>Ações</h1>',

  async montar(raiz, _ctx, estadoDaRota) {
    raiz = comAbasDeAcoes(raiz, 'comparar');
    let vivo = true;
    let lista = lerListaDeComparacao(estadoDaRota?.alvo);
    const dados = new Map();
    const indiceDeCor = new Map();
    const pendentes = new Set();
    const avisos = [];
    let erroDeCarga = null;
    let dataPreco = null;
    let listaDaBusca = null;
    let setores = null;

    const escolhas = {
      periodo: lerPreferencia('comparar.periodo', 'a1'),
      base: lerPreferencia('comparar.base', 'preco'),
      margem: lerPreferencia('comparar.margem', 'margemLiquida'),
    };
    if (!PERIODOS_RETORNO.some((p) => p.chave === escolhas.periodo)) escolhas.periodo = 'a1';
    if (!['preco', 'total'].includes(escolhas.base)) escolhas.base = 'preco';
    if (!MARGENS.includes(escolhas.margem)) escolhas.margem = 'margemLiquida';

    /*
     * A cor fica presa ao papel enquanto ele está na lista: tirar o segundo
     * não pode fazer o terceiro trocar de cor em todos os gráficos, senão a
     * leitura cruzada (a linha azul é a barra azul) se perde a cada clique.
     */
    const atribuirCor = (t) => {
      if (indiceDeCor.has(t)) return;
      const usados = new Set(indiceDeCor.values());
      let i = 0;
      while (usados.has(i) && i < paleta().length - 1) i++;
      indiceDeCor.set(t, i);
    };
    // No visual novo a paleta é a das séries da identidade (SPEC 4.4).
    const corDe = (t) => paleta()[indiceDeCor.get(t) ?? 0];
    lista.forEach(atribuirCor);

    const gravarUrl = () => {
      const novo = linkComparar(lista);
      if (location.hash !== novo) history.replaceState(history.state, '', novo);
    };

    const nomeDe = (t) => dados.get(t)?.linha?.nome || itemDaBusca(listaDaBusca, t)?.n || '';

    // --------------------------------------------------------------- dados

    const remover = (t) => {
      lista = lista.filter((x) => x !== t);
      indiceDeCor.delete(t);
    };

    const carregar = async (tickers, { forcar = false } = {}) => {
      const pedir = tickers.filter((t) => !dados.has(t));
      if (!pedir.length) return;
      pedir.forEach((t) => pendentes.add(t));
      try {
        const r = await pegarAtivo({ comparar: pedir }, { forcar });
        dataPreco = r?.dataPreco || dataPreco;
        erroDeCarga = null;
        for (const it of r?.itens || []) {
          const pedido = it.pedido;
          pendentes.delete(pedido);
          if (!lista.includes(pedido)) continue;
          if (!it.encontrado) {
            avisos.push(`${pedido} não está na base de preços nem no universo de ações.`);
            remover(pedido);
            continue;
          }
          // O servidor resolve o papel ("PETR" vira PETR4): a lista e a cor passam para o nome resolvido.
          const t = it.ticker || pedido;
          if (t !== pedido) {
            if (lista.includes(t)) lista = lista.filter((x) => x !== pedido);
            else {
              lista = lista.map((x) => (x === pedido ? t : x));
              indiceDeCor.set(t, indiceDeCor.get(pedido));
            }
            indiceDeCor.delete(pedido);
          }
          dados.set(t, it);
        }
      } catch (erro) {
        erroDeCarga = erro.message || 'erro desconhecido';
        avisos.push(`${pedir.join(', ')} não carregou: ${erroDeCarga}.`);
      } finally {
        pedir.forEach((t) => pendentes.delete(t));
      }
      if (vivo) gravarUrl();
    };

    const itensProntos = () => lista.filter((t) => dados.has(t)).map((t) => ({ ticker: t, cor: corDe(t), dado: dados.get(t) }));

    // ---------------------------------------------------------- esqueleto

    raiz.innerHTML = `
      <div class="cartao ac-cmp-cartao">
        <div class="cartao-cabeca">
          <div><h3>Papéis</h3><span class="rotulo" data-cmp-contagem></span></div>
          <button type="button" class="btn btn-p btn-fantasma esconde" data-cmp-limpar>Limpar</button>
        </div>
        <div class="cartao-corpo ac-cmp-topo">
          <div class="ac-cmp-escolha">
            <div class="ac-cmp-chips" data-cmp-chips></div>
            <div class="ac-cmp-campo" data-cmp-campo></div>
          </div>
          <div class="ac-cmp-sugestoes" data-cmp-sugestoes></div>
          <div class="ac-cmp-notas" data-cmp-avisos></div>
        </div>
      </div>
      <div class="ac-cmp-conteudo" data-cmp-conteudo></div>`;

    const busca = campoDeBusca({
      placeholder: 'Adicionar papel: ticker ou nome',
      autofoco: !lista.length,
      excluir: lista,
      onEscolher: (item) => adicionar(item.t),
    });
    raiz.querySelector('[data-cmp-campo]').appendChild(busca.el);

    // ----------------------------------------------------------- topo

    const chipHtml = (t) => {
      const carregando = pendentes.has(t);
      // Sem dado e sem carga em curso: a busca falhou, e o chip diz isso em vez de parecer pronto.
      const falhou = !carregando && !dados.has(t);
      return `<span class="ac-cmp-chip${carregando ? ' ac-cmp-chip-carregando' : ''}${falhou ? ' ac-cmp-chip-falhou' : ''}"
        style="--ac-cor:${esc(corDe(t))}"${falhou ? ' title="não carregou: tire e adicione de novo"' : ''}>
        <i class="ac-cmp-marca"></i>${papelHtml(t, nomeDe(t), { link: !carregando })}
        ${carregando ? '<span class="carregando" aria-label="carregando"></span>' : ''}
        <button type="button" class="ac-cmp-tira" data-cmp-remover="${esc(t)}" aria-label="Tirar ${esc(t)} da comparação"
          title="Tirar da comparação"><svg><use href="#i-fechar"/></svg></button>
      </span>`;
    };

    const sugestaoHtml = (t) => `<button type="button" class="pilula ac-cmp-sugestao" data-cmp-adicionar="${esc(t)}"
      title="${esc(nomeDe(t) || t)}"><svg><use href="#i-mais"/></svg><b>${esc(t)}</b></button>`;

    /*
     * Atalhos para montar a comparação sem digitar: vazia, os papéis vistos e
     * os favoritos; com papel, os pares do mesmo grupo setorial do primeiro,
     * que é a comparação que quase sempre se quer fazer em seguida.
     */
    const sugestoesHtml = () => {
      if (lista.length >= MAXIMO_COMPARAR) return '';
      if (!lista.length) {
        const vistos = [...new Set([...lerRecentes(), ...lerFavoritos()])].slice(0, 8);
        return vistos.length
          ? `<span class="ac-cmp-sugestoes-rotulo">Vistos e favoritos</span>${vistos.map(sugestaoHtml).join('')}`
          : '';
      }
      const primeiro = lista.map((t) => dados.get(t)).find((it) => it?.linha?.grupoSetorial?.caminho?.length);
      if (!primeiro || !setores?.arvore) return '';
      const g = primeiro.linha.grupoSetorial;
      const achado = acharNoSetor(setores.arvore, slugSetor(g.caminho));
      if (!achado) return '';
      const prefixosNaLista = new Set(lista.map((t) => dados.get(t)?.prefixo || t.replace(/\d+$/, '')));
      const pares = achado.prefixos
        .filter((p) => !prefixosNaLista.has(p) && setores.empresas?.[p]?.t)
        .map((p) => setores.empresas[p])
        .sort((a, b) => (b.vm || 0) - (a.vm || 0))
        .slice(0, Math.min(5, MAXIMO_COMPARAR - lista.length))
        .map((e) => e.t);
      if (!pares.length) return '';
      return `<span class="ac-cmp-sugestoes-rotulo">Mesmo grupo de ${esc(primeiro.ticker)}: ${esc(nomeSetor(g.nome))}</span>
        ${pares.map(sugestaoHtml).join('')}`;
    };

    const desenharTopo = () => {
      if (!vivo) return;
      raiz.querySelector('[data-cmp-chips]').innerHTML = lista.map(chipHtml).join('');
      raiz.querySelector('[data-cmp-contagem]').textContent = `${lista.length} de ${MAXIMO_COMPARAR}`;
      raiz.querySelector('[data-cmp-limpar]').classList.toggle('esconde', !lista.length);
      const cheio = lista.length >= MAXIMO_COMPARAR;
      busca.el.classList.toggle('esconde', cheio);
      busca.definirExcluidos(lista);
      const campo = raiz.querySelector('[data-cmp-campo]');
      campo.querySelector('.ac-cmp-cheio')?.remove();
      if (cheio) campo.insertAdjacentHTML('beforeend', `<span class="ac-cmp-cheio">Limite de ${MAXIMO_COMPARAR} papéis. Tire um para trocar.</span>`);
      raiz.querySelector('[data-cmp-sugestoes]').innerHTML = sugestoesHtml();
      raiz.querySelector('[data-cmp-avisos]').innerHTML = avisos.slice(-3).map((a) => recado(a)).join('');
    };

    // -------------------------------------------------------- conteúdo

    let limpezasDoConteudo = {};
    const limpar = (nome) => {
      if (nome) { limpezasDoConteudo[nome]?.(); delete limpezasDoConteudo[nome]; return; }
      Object.values(limpezasDoConteudo).forEach((f) => { try { f(); } catch { /* ok */ } });
      limpezasDoConteudo = {};
    };
    const caixa = (nome) => raiz.querySelector(`[data-cmp-grafico="${nome}"]`);
    const nota = (nome, html) => { const el = raiz.querySelector(`[data-cmp-nota="${nome}"]`); if (el) el.innerHTML = html; };

    const desenharPreco = (itens) => {
      limpar('preco');
      const el = caixa('preco');
      if (!el) return;
      const calculo = emBase100(itens, escolhas.periodo, escolhas.base);
      const resumo = raiz.querySelector('[data-cmp-resumo]');
      const rotulo = raiz.querySelector('[data-cmp-base-rotulo]');
      if (!calculo.series.length) {
        el.innerHTML = '<div class="vazio ac-grafico-vazio"><p>Sem série de preço para os papéis escolhidos.</p></div>';
        resumo.innerHTML = '';
        rotulo.textContent = '';
        nota('preco', '');
        return;
      }
      /*
       * Rótulo do eixo pela janela. Com "mês/ano" a cada N pregões dois
       * rótulos caíam no mesmo mês; marcando só a virada do mês (porMes) isso
       * não acontece, e o eixo fica igual ao da Visão. Em 1 e 3 meses a virada
       * daria um ou dois rótulos: vale dia e mês.
       */
      // A partir de 6 meses o eixo marca a virada do mês com mês/ano, como na Visão.
      const porMes = !['m1', 'm3'].includes(escolhas.periodo);
      const formatarRotulo = porMes ? fmt.mesAno : (d) => fmt.dataCurta(d).slice(0, 5);
      limpezasDoConteudo.preco = linhasMultiplas(el, {
        porMes,
        rotulos: calculo.datas,
        series: calculo.series.map((s) => ({
          nome: s.ticker, cor: s.cor, valores: s.valores,
          formatar: (v) => `${fmt.numero(v, 1)} · ${fmt.pct(v / 100 - 1, 1)}`,
        })),
        altura: 300,
        formatar: (v) => fmt.numero(v, 1),
        formatarEixo: (v) => fmt.numero(v, 0),
        formatarRotulo,
        formatarTitulo: fmt.data,
        referencias: [{ valor: 100 }],
        pontos: false,
      });

      rotulo.textContent = `base 100 em ${fmt.data(calculo.base)}${escolhas.base === 'total' ? ', proventos reinvestidos' : ', preço ajustado'}`;
      // O número de cada papel é o fim da própria linha: o que o gráfico mostra, e nada além.
      resumo.innerHTML = calculo.series.map((s) => {
        const ultimo = [...s.valores].reverse().find(fin);
        const variacao = fin(ultimo) ? ultimo / 100 - 1 : null;
        return `<span class="ac-cmp-res"><i style="background:${esc(s.cor)}"></i><b>${esc(s.ticker)}</b>${fin(variacao)
          ? `<span class="num ${fmt.classeSinal(variacao)}">${fmt.pct(variacao, 1)}</span>` : traco('sem preço no período')}</span>`;
      }).join('');

      const notas = [];
      if (calculo.empurrou) notas.push(`A base está em ${fmt.data(calculo.base)}, o primeiro pregão de ${calculo.empurrou}: base 100 só compara a partir do mesmo dia.`);
      const parados = calculo.series.filter((s) => s.ultimo < calculo.fim);
      if (parados.length) notas.push(`Sem negócio até ${fmt.data(calculo.fim)}: ${parados.map((s) => `${s.ticker} (último em ${fmt.data(s.ultimo)})`).join(', ')}.`);
      const semTotal = calculo.series.filter((s) => s.semTotal).map((s) => s.ticker);
      if (semTotal.length) notas.push(`Sem série com proventos, desenhado só o preço: ${listaDeNomes(semTotal)}.`);
      if (calculo.semSerie.length) notas.push(`Sem série de preço: ${listaDeNomes(calculo.semSerie)}.`);
      nota('preco', notas.map((n) => recado(n)).join(''));
    };

    const desenharRadar = (itens) => {
      limpar('radar');
      const el = caixa('radar');
      if (!el) return;
      const com = itens.filter((it) => FATORES.some((f) => fin(it.dado.linha?.fatores?.[f.chave])));
      const sem = itens.filter((it) => !com.includes(it)).map((it) => it.ticker);
      if (!com.length) {
        el.innerHTML = '<div class="vazio ac-grafico-vazio"><p>Nenhum dos papéis tem fatores calculados.</p></div>';
      } else {
        limpezasDoConteudo.radar = radar(el, {
          eixos: FATORES,
          series: com.map((it) => ({ nome: it.ticker, cor: it.cor, valores: it.dado.linha.fatores })),
          altura: 300,
        });
      }
      nota('radar', `${com.length ? legendaHtml(com.map((it) => ({ nome: it.ticker, cor: it.cor }))) : ''}
        ${sem.length ? recado(`Sem fatores: ${listaDeNomes(sem)} (fora do universo de ações ou sem dado para o percentil).`) : ''}`);
    };

    const desenharMargens = (itens) => {
      limpar('margens');
      const el = caixa('margens');
      if (!el) return;
      const chave = escolhas.margem;
      const anos = exerciciosDe(itens);
      const series = itens.map((it) => ({ nome: it.ticker, cor: it.cor, valores: valoresPorAno(it, anos, (p) => p[chave]) }));
      const com = series.filter((s) => s.valores.some(fin));
      if (!anos.length || !com.length) {
        el.innerHTML = `<div class="vazio ac-grafico-vazio"><p>Sem ${esc(INDICADOR[chave].rotulo.toLowerCase())} nos exercícios publicados.</p></div>`;
      } else {
        limpezasDoConteudo.margens = linhasMultiplas(el, {
          rotulos: anos,
          series: com,
          altura: 260,
          formatar: (v) => fmt.pct(v, 1, false),
          formatarEixo: (v) => fmt.pct(v, 0, false),
          legenda: true,
        });
      }
      // Quem ficou de fora, e por quê: banco não tem margem bruta, BDR não tem CVM.
      const fora = itens.filter((it) => !com.some((s) => s.nome === it.ticker)).map((it) => {
        const linha = it.dado.linha;
        const motivo = !(it.dado.anual || []).length ? 'sem demonstrações anuais na CVM'
          : linha?.financeira && INDICADOR[chave].naoSeAplicaAFinanceira ? 'não se aplica a financeira'
            : 'sem o dado nos exercícios publicados';
        return `${it.ticker} (${motivo})`;
      });
      nota('margens', fora.length ? recado(`Fora do gráfico: ${fora.join('; ')}.`) : '');
    };

    const desenharBarras = (itens, nome, ler) => {
      limpar(nome);
      const el = caixa(nome);
      if (!el) return null;
      const anos = exerciciosDe(itens);
      const series = itens.map((it) => ({ nome: it.ticker, cor: it.cor, valores: valoresPorAno(it, anos, ler) }));
      const com = series.filter((s) => s.valores.some(fin));
      if (!anos.length || !com.length) {
        el.innerHTML = '<div class="vazio ac-grafico-vazio"><p>Sem demonstrações anuais para os papéis escolhidos.</p></div>';
      } else {
        limpezasDoConteudo[nome] = barrasAgrupadas(el, { rotulos: anos, series: com, altura: 250, legenda: true });
      }
      return itens.filter((it) => !com.some((s) => s.nome === it.ticker)).map((it) => it.ticker);
    };

    const desenharResultados = (itens) => {
      const semReceita = desenharBarras(itens, 'receita', (p) => p.receita);
      /*
       * "Receita" de banco é a margem financeira e de seguradora são os
       * prêmios: não é a mesma grandeza da venda de uma indústria, e a barra
       * ao lado engana se ninguém disser.
       */
      const outrosPlanos = itens.filter((it) => {
        const plano = it.dado.linha?.plano || (it.dado.anual || []).at(-1)?.plano;
        return plano && plano !== 'industrial' && (it.dado.anual || []).length;
      }).map((it) => `${it.ticker}, ${rotuloDaReceita(it.dado.linha?.plano || (it.dado.anual || []).at(-1)?.plano).toLowerCase()}`);
      const notasReceita = [];
      if (outrosPlanos.length) notasReceita.push(`Em financeira a linha é outra grandeza e não se compara com venda: ${outrosPlanos.join('; ')}.`);
      if (semReceita?.length) notasReceita.push(`Sem demonstrações anuais na CVM: ${listaDeNomes(semReceita)}.`);
      nota('receita', notasReceita.map((n) => recado(n)).join(''));

      const semLucro = desenharBarras(itens, 'lucro', (p) => (fin(p.lucroControladores) ? p.lucroControladores : p.lucroLiquido));
      nota('lucro', semLucro?.length ? recado(`Sem demonstrações anuais na CVM: ${listaDeNomes(semLucro)}.`) : '');
    };

    const desenharConteudo = () => {
      if (!vivo) return;
      limpar();
      const conteudo = raiz.querySelector('[data-cmp-conteudo]');
      const itens = itensProntos();

      if (!lista.length) {
        conteudo.innerHTML = `<div class="cartao">${estadoVazio({
          titulo: 'Escolha os papéis',
          texto: `Busque pelo ticker ou pelo nome e compare até ${MAXIMO_COMPARAR}: preço na mesma base, indicadores lado a lado, fatores, receita, lucro e margens.`,
        })}</div>`;
        return;
      }
      if (!itens.length) {
        conteudo.innerHTML = erroDeCarga
          ? `<div class="cartao">${estadoVazio({
            titulo: 'Comparação indisponível',
            texto: `Os dados não carregaram: ${erroDeCarga}.`,
            acao: '<button type="button" class="btn" data-cmp-recarregar>Tentar de novo</button>',
          })}</div>`
          : '<div class="cartao esqueleto" style="height:360px"></div><div class="cartao esqueleto" style="height:480px"></div>';
        return;
      }

      conteudo.innerHTML = `${conteudoHtml(itens, escolhas)}
        ${dataPreco ? recado(`Preços de ${fmt.data(dataPreco)}. Indicadores de 12 meses publicados; exercícios da DFP.`) : ''}`;
      desenharPreco(itens);
      desenharRadar(itens);
      desenharMargens(itens);
      desenharResultados(itens);
    };

    // --------------------------------------------------------- gestos

    const adicionar = (bruto) => {
      const t = limparTicker(bruto);
      if (!t) return;
      if (lista.includes(t)) { toast(`${t} já está na comparação.`, 'info'); return; }
      if (lista.length >= MAXIMO_COMPARAR) { toast(`O comparador aceita até ${MAXIMO_COMPARAR} papéis.`, 'alerta'); return; }
      lista = [...lista, t];
      atribuirCor(t);
      gravarUrl();
      const precisa = !dados.has(t);
      if (precisa) pendentes.add(t);
      desenharTopo();
      desenharConteudo();
      if (precisa) {
        carregar([t]).then(() => { desenharTopo(); desenharConteudo(); });
      }
    };

    delegar(raiz, 'click', '[data-cmp-remover]', (ev, el) => {
      remover(el.dataset.cmpRemover);
      gravarUrl();
      desenharTopo();
      desenharConteudo();
    });
    delegar(raiz, 'click', '[data-cmp-adicionar]', (ev, el) => adicionar(el.dataset.cmpAdicionar));
    delegar(raiz, 'click', '[data-cmp-limpar]', () => {
      lista = [];
      indiceDeCor.clear();
      avisos.length = 0;
      gravarUrl();
      desenharTopo();
      desenharConteudo();
      busca.focar();
    });
    delegar(raiz, 'click', '[data-cmp-recarregar]', () => {
      erroDeCarga = null;
      desenharConteudo();
      carregar(lista, { forcar: true }).then(() => { desenharTopo(); desenharConteudo(); });
    });

    // Os seletores redesenham só o próprio gráfico.
    const trocar = (chave, valor, redesenhar) => {
      escolhas[chave] = valor;
      gravarPreferencia(`comparar.${chave}`, valor);
      for (const b of raiz.querySelectorAll(`[data-cmp-${chave}]`)) {
        const ativo = b.dataset[`cmp${chave[0].toUpperCase()}${chave.slice(1)}`] === valor;
        b.classList.toggle('ativo', ativo);
        b.setAttribute('aria-pressed', String(ativo));
      }
      redesenhar(itensProntos());
    };
    delegar(raiz, 'click', '[data-cmp-periodo]', (ev, el) => trocar('periodo', el.dataset.cmpPeriodo, desenharPreco));
    delegar(raiz, 'click', '[data-cmp-base]', (ev, el) => trocar('base', el.dataset.cmpBase, desenharPreco));
    delegar(raiz, 'click', '[data-cmp-margem]', (ev, el) => trocar('margem', el.dataset.cmpMargem, desenharMargens));

    // ------------------------------------------------------ carga inicial

    lista.forEach((t) => pendentes.add(t));
    desenharTopo();
    desenharConteudo();

    // Nome dos papéis ainda sem dado (atalhos, lista em carga): a lista do hub, já em cache para o campo de busca.
    pegarAtivo().then((hub) => {
      listaDaBusca = Array.isArray(hub?.busca) ? hub.busca : null;
      if (listaDaBusca) busca.definirLista(listaDaBusca);
      desenharTopo();
    }).catch(() => {});

    // Os pares só servem de atalho: se a árvore não vier, a tela segue sem eles.
    const carregarSetores = () => pegarAtivo({ setores: 1 }).then((s) => { setores = s; desenharTopo(); }).catch(() => {});

    // Sem await: a limpeza precisa estar registrada no roteador antes de os dados chegarem.
    carregar(lista).then(() => {
      desenharTopo();
      desenharConteudo();
      carregarSetores();
    });

    return () => {
      vivo = false;
      limpar();
      busca.destruir();
    };
  },
};
