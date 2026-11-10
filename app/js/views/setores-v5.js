// Tela Setores (#/setores e #/setores/<caminho>): a divisão setorial da B3.
//
// Na casca nova é a vista "Mapa de setores" de Encontrar ações: mesmo título e
// o mesmo alternador Tabela | Mapa de setores no cabeçalho (views/acoes.js).
//
// Responde duas perguntas, nessa ordem: onde está o valor do mercado e o que
// ele fez (o mapa), e como cada grupo se compara com os outros e por dentro
// (a árvore com as medianas e, ao abrir um nó, cada empresa contra a mediana
// do grupo). É a ordem em que a mesa lê um setor.
//
// Nenhum número nasce aqui: medianas e retornos de grupo vêm prontos de
// /api/ativo?setores=1 (scripts/universo.mjs), e os indicadores de cada
// empresa, de ?universo=1. A tela formata, ordena, compara e desenha.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, delegar } from '../ui.js';
import { treemap } from '../charts.js';
import {
  pegarAtivo, nomeSetor, slugSetor, linkSetor, acharNoSetor, chaveDeBusca, traco, papelHtml, recado,
  linkComparar, linkEmpresa, lerPreferencia, gravarPreferencia, MAXIMO_COMPARAR, comAbasDeAcoes, nomesCurtosDoSetor,
} from '../ativo/comum.js';
import { INDICADOR, formatarIndicador, contraMediana, motivoNulo, valorDaLinha, classeDoValor } from '../ativo/catalogo.js';
import { corDoTema, visualNovo } from '../ativo/graficos.js';
import { alternadorDeVista } from './acoes-v5.js';

const fin = Number.isFinite;

const NIVEL = { setor: 'Setor', subsetor: 'Subsetor', segmento: 'Segmento' };

/*
 * Janelas do mapa. A escala da cor é fixa por janela, e não a do maior valor
 * do dia: com escala móvel, um mês calmo pintaria +3% com o mesmo verde forte
 * de um mês de +20%, e a cor deixaria de dizer quanto. 30% em 12 meses e 10%
 * em um mês são onde a cor satura; abaixo de um terço disso ela é quase cinza,
 * porque o que não destoa não deveria chamar o olho.
 */
const JANELAS = {
  a1: { chave: 'a1', escala: 0.3 },
  m1: { chave: 'm1', escala: 0.1 },
};

// Medianas que a árvore mostra (as do contrato) e as que a página do nó compara.
const MEDIANAS_DA_ARVORE = ['pl', 'pvp', 'dy', 'roe', 'margemLiquida', 'divLiqEbitda'];
const MEDIANAS_DO_NO = ['pl', 'pvp', 'evEbitda', 'dy', 'roe', 'margemLiquida', 'divLiqEbitda'];

/*
 * Estado da sessão, fora do montar: abrir a Petrobras pela árvore e voltar
 * não pode fechar os nós que estavam abertos nem desfazer a ordenação.
 */
const abertos = new Set();
const ordemArvore = { chave: 'vm', dir: -1 };
const ordemEmpresas = { chave: 'valorDeMercado', dir: -1 };

function lerJanela() {
  const j = lerPreferencia('setores.janela', 'a1');
  return JANELAS[j] ? j : 'a1';
}

// ===========================================================================
// Árvore
// ===========================================================================

/*
 * Subsetor com um filho só, do mesmo nome ("Energia Elétrica" > "Energia
 * Elétrica"), é o mesmo grupo repetido: mesmas empresas, mesmos números.
 * Mostrar as duas linhas seria texto sobrando. A linha fica uma só, com o
 * link do nó mais raso; o caminho completo segue guardado para os filhos,
 * porque `acharNoSetor` anda nível por nível e precisa de todos.
 */
function colapsar(no, acima = []) {
  const caminho = [...acima, no];
  let fundo = no;
  const mesmoNome = (a, b) => chaveDeBusca(nomeSetor(a.nome)) === chaveDeBusca(nomeSetor(b.nome));
  while (fundo.filhos?.length === 1 && mesmoNome(fundo.filhos[0], fundo)) {
    fundo = fundo.filhos[0];
    caminho.push(fundo);
  }
  const nomesTopo = [...acima, no].map((n) => n.nome);
  return { topo: no, no: fundo, caminho, nomesTopo, slug: slugSetor(nomesTopo) };
}

function valorDoNo(no, chave) {
  if (chave === 'empresas') return no.empresas;
  if (chave === 'vm') return no.valorDeMercado;
  if (chave === 'm1' || chave === 'a1') return no.retornos?.[chave];
  return no.medianas?.[chave];
}

/** Nulo vai sempre para o fim, nas duas direções: traço não é "o menor". */
function comparar(a, b, dir) {
  const na = fin(a);
  const nb = fin(b);
  if (!na && !nb) return 0;
  if (!na) return 1;
  if (!nb) return -1;
  return (a - b) * dir;
}

function ordenarNos(itens, ordem) {
  return [...itens].sort((x, y) => comparar(valorDoNo(x.no, ordem.chave), valorDoNo(y.no, ordem.chave), ordem.dir)
    || comparar(x.no.valorDeMercado, y.no.valorDeMercado, -1));
}

const COLUNAS_DA_ARVORE = [
  { id: 'empresas', rotulo: 'Empresas', titulo: 'Empresas classificadas no grupo.' },
  { id: 'vm', rotulo: INDICADOR.valorDeMercado.rotulo, titulo: 'Soma do valor de mercado das empresas do grupo.' },
  ...MEDIANAS_DA_ARVORE.map((k) => ({ id: k, rotulo: INDICADOR[k].rotulo, titulo: `Mediana do grupo. ${INDICADOR[k].explicacao}` })),
  ...['m1', 'a1'].map((k) => ({
    id: k, rotulo: INDICADOR[k].rotulo,
    titulo: `Retorno do grupo em ${INDICADOR[k].rotulo}, ponderado pelo valor de mercado de cada empresa. Preço ajustado, sem proventos.`,
  })),
];

function motivoDaMediana(chave) {
  return INDICADOR[chave]?.naoSeAplicaAFinanceira
    ? 'nenhuma empresa do grupo tem o indicador: não se aplica a financeira nem existe com a base negativa'
    : 'nenhuma empresa do grupo tem o indicador: base negativa (prejuízo, patrimônio) ou sem demonstração na CVM';
}

function celulaDoNo(no, chave) {
  const v = valorDoNo(no, chave);
  if (chave === 'empresas') return fin(v) ? fmt.numero(v, 0) : traco();
  if (chave === 'vm') return fin(v) ? fmt.moedaCurta(v) : traco('sem valor de mercado das empresas do grupo');
  if (chave === 'm1' || chave === 'a1') {
    if (!fin(v)) return traco('sem retorno: nenhuma empresa do grupo com cotação na janela');
    return `<span class="${classeDoValor(chave, v)}">${formatarIndicador(chave, v)}</span>`;
  }
  return fin(v) ? formatarIndicador(chave, v) : traco(motivoDaMediana(chave));
}

function cabecalhoOrdenavel(colunas, ordem, primeira) {
  const seta = (id) => (ordem.chave === id ? `<span class="ac-set-seta">${ordem.dir < 0 ? '↓' : '↑'}</span>` : '');
  return `<thead><tr>
    <th class="txt">${esc(primeira)}</th>
    ${colunas.map((c) => `<th class="ordenavel${ordem.chave === c.id ? ' ac-set-ordenada' : ''}" data-ordem="${c.id}"
      title="${esc(c.titulo || '')}" aria-sort="${ordem.chave === c.id ? (ordem.dir < 0 ? 'descending' : 'ascending') : 'none'}">${esc(c.rotulo)}${seta(c.id)}</th>`).join('')}
  </tr></thead>`;
}

function linhasDaArvore(nos, acima, nivel) {
  const itens = ordenarNos((nos || []).map((n) => colapsar(n, acima)), ordemArvore);
  let html = '';
  for (const item of itens) {
    const temFilhos = (item.no.filhos || []).length > 0;
    const aberto = temFilhos && abertos.has(item.slug);
    const nome = nomeSetor(item.topo.nome);
    const link = linkSetor(item.nomesTopo);
    const botao = temFilhos
      ? `<button type="button" class="ac-set-abre" data-abrir="${esc(item.slug)}" aria-expanded="${aberto}"
          aria-label="${aberto ? 'Fechar' : 'Abrir'} ${esc(nome)}"><svg><use href="#i-voltar"/></svg></button>`
      : '<span class="ac-set-folha"></span>';
    html += `<tr class="ac-set-n${Math.min(nivel, 2)}">
      <td class="txt"><div class="ac-set-nome" style="--ac-nivel:${nivel}">${botao}<a href="${esc(link)}"
        title="${esc(NIVEL[item.topo.nivel] || '')}">${esc(nome)}</a></div></td>
      ${COLUNAS_DA_ARVORE.map((c) => `<td>${celulaDoNo(item.no, c.id)}</td>`).join('')}
    </tr>`;
    if (aberto) html += linhasDaArvore(item.no.filhos, item.caminho, nivel + 1);
  }
  return html;
}

/** Slugs de todo nó com filhos, para o "Abrir tudo". */
function slugsComFilhos(nos, acima = [], saida = []) {
  for (const n of nos || []) {
    const item = colapsar(n, acima);
    if ((item.no.filhos || []).length) {
      saida.push(item.slug);
      slugsComFilhos(item.no.filhos, item.caminho, saida);
    }
  }
  return saida;
}

function tabelaDaArvore(nos, acima, rotuloPrimeira) {
  return `${cabecalhoOrdenavel(COLUNAS_DA_ARVORE, ordemArvore, rotuloPrimeira)}
    <tbody>${linhasDaArvore(nos, acima, 0)}</tbody>`;
}

// ===========================================================================
// Mapa (treemap do charts.js, com cor pelo retorno)
// ===========================================================================

function rgbDe(texto, reserva) {
  const t = String(texto || '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(t);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = /^#([0-9a-f]{6})$/i.exec(t);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(t);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return reserva;
}

/*
 * O treemap do charts.js grava a cor em atributo, então ela precisa ser
 * literal: lida do tema na hora de desenhar. A troca de tema redesenha a tela
 * inteira (main.js), e a cor lida acompanha. O neutro é o `--neutro`, que é o
 * mesmo nos dois temas e segura texto branco por cima, coisa que o cinza de
 * superfície do tema claro não faria.
 */
function paletaDoMapa() {
  return {
    neutro: rgbDe(corDoTema('--neutro'), [123, 134, 173]),
    alta: rgbDe(corDoTema('--alta'), [53, 214, 164]),
    baixa: rgbDe(corDoTema('--baixa'), [255, 107, 122]),
  };
}

function misturar(a, b, f) {
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * f));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function corDoRetorno(r, escala, paleta) {
  if (!fin(r)) return misturar(paleta.neutro, paleta.neutro, 0);
  return misturar(paleta.neutro, r >= 0 ? paleta.alta : paleta.baixa, Math.min(1, Math.abs(r) / escala));
}

/*
 * Visual novo (SPEC 4.5): a cor do mapa é a régua de degraus do heatmap, cinco
 * por sinal, saturando na mesma escala fixa da janela. Degrau =
 * teto(5 × |retorno| ÷ escala), entre 1 e 5; retorno exatamente zero é o tom
 * neutro. Fundo e texto vêm dos tokens `--heat-*` (visual-novo-acoes.css).
 */
function degrauDoRetorno(r, escala) {
  if (!fin(r)) return null;
  if (r === 0) return 'zero';
  const n = Math.min(5, Math.max(1, Math.ceil((5 * Math.abs(r)) / escala)));
  return `${r > 0 ? 'a' : 'b'}${n}`;
}

function escalaHtml(janela, paleta) {
  const { escala } = JANELAS[janela];
  if (visualNovo()) {
    const degraus = ['b5', 'b4', 'b3', 'b2', 'b1', 'a1', 'a2', 'a3', 'a4', 'a5'];
    return `<div class="ac-set-escala" aria-hidden="true">
    <span class="num">${fmt.pct(-escala, 0)}</span>
    <span class="ac-set-escala-barra">${degraus.map((d) => `<i style="background:var(--heat-${d})"></i>`).join('')}</span>
    <span class="num">${fmt.pct(escala, 0)}</span>
    <span class="ac-set-escala-sem"><i></i>sem retorno</span>
  </div>`;
  }
  const passos = [-1, -0.5, 0, 0.5, 1].map((f) => corDoRetorno(f * escala, escala, paleta));
  return `<div class="ac-set-escala" aria-hidden="true">
    <span class="num">${fmt.pct(-escala, 0)}</span>
    <span class="ac-set-escala-barra">${passos.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
    <span class="num">${fmt.pct(escala, 0)}</span>
    <span class="ac-set-escala-sem"><i></i>sem retorno</span>
  </div>`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// Respiro do texto dentro da caixa (o mesmo recuo que o charts.js usa) e a altura que uma e duas linhas pedem.
const RECUO_DO_ROTULO = 8.5;
const ALTURA_UMA_LINHA = 26;
const ALTURA_DUAS_LINHAS = 44;
// Menos que isto de um nome cortado com reticências não diz qual é o grupo.
const MINIMO_DE_LETRAS = 4;

/*
 * Rótulo da caixa do mapa, sem nada passar da borda.
 *
 * O treemap do charts.js não mede texto: escreve o nome inteiro em toda caixa
 * com mais de 54px, e "Tecnologia da Informação" numa caixa estreita invadia a
 * vizinha. Aqui os textos são refeitos e medidos pelo navegador
 * (`getComputedTextLength`, com a fonte que está na tela):
 *
 *  1. nome inteiro, depois as formas curtas do setor ("Tecnologia", "Consumo
 *     cíc."), depois o nome cortado com reticências, o que couber primeiro;
 *  2. o percentual embaixo do nome, se couber na largura e na altura;
 *  3. sem lugar para o nome, só o percentual; sem lugar nem para ele, só a cor.
 *
 * Mapa de empresas (`item.prefereNome`) faz o contrário no passo 3: a caixa
 * pequena fica com o ticker, que é o que identifica, e a cor já diz o retorno.
 * O nome inteiro e os números estão sempre na dica e no aria-label.
 */
function rotularCaixa(g, retangulo, item, textoDoRetorno) {
  const [modeloNome, modeloValor] = g.querySelectorAll('text');
  // Fora do visual novo o charts.js estiliza por atributo: o texto novo herda o do modelo, ou o padrão dele.
  const estilos = {
    nome: { classe: 'treemap-nome', fill: modeloNome?.getAttribute('fill') || '#fff', style: modeloNome?.getAttribute('style') || 'font-family:var(--mono);font-size:11.5px;font-weight:600;pointer-events:none' },
    valor: { classe: 'treemap-valor', fill: modeloValor?.getAttribute('fill') || 'rgba(255,255,255,0.78)', style: modeloValor?.getAttribute('style') || 'font-family:var(--mono);font-size:10.5px;pointer-events:none' },
  };
  for (const t of g.querySelectorAll('text')) t.remove();

  const x = Number(retangulo?.getAttribute('x')) || 0;
  const y = Number(retangulo?.getAttribute('y')) || 0;
  const largura = Number(retangulo?.getAttribute('width')) || 0;
  const altura = Number(retangulo?.getAttribute('height')) || 0;
  const util = largura - 2 * RECUO_DO_ROTULO;
  if (util <= 0 || altura < ALTURA_UMA_LINHA) return;

  const criar = (tipo, linha) => {
    const t = document.createElementNS(SVG_NS, 'text');
    const e = estilos[tipo];
    if (visualNovo()) t.setAttribute('class', e.classe);
    else { t.setAttribute('fill', e.fill); t.setAttribute('style', e.style); }
    t.setAttribute('x', x + RECUO_DO_ROTULO);
    t.setAttribute('y', y + 19.5 + linha * 16);
    g.appendChild(t);
    return t;
  };
  const cabe = (t) => t.getComputedTextLength() <= util;

  // Passo 1: o nome que couber.
  const nome = criar('nome', 0);
  let coube = false;
  for (const texto of [item.curto, ...(item.curtos || [])]) {
    nome.textContent = texto;
    if (cabe(nome)) { coube = true; break; }
  }
  if (!coube) {
    for (let n = item.curto.length - 1; n >= MINIMO_DE_LETRAS && !coube; n--) {
      nome.textContent = `${item.curto.slice(0, n).trimEnd()}…`;
      coube = cabe(nome);
    }
  }

  const duasLinhas = altura >= ALTURA_DUAS_LINHAS;
  if (coube && (duasLinhas || item.prefereNome)) {
    // Passo 2: o percentual embaixo, quando há altura e largura para ele.
    if (duasLinhas) {
      const valor = criar('valor', 1);
      valor.textContent = textoDoRetorno;
      if (!cabe(valor)) valor.remove();
    }
    return;
  }

  // Passo 3: caixa pequena demais para o nome (ou para as duas linhas): só o percentual, se couber.
  nome.textContent = textoDoRetorno;
  if (!cabe(nome)) nome.remove();
}

/**
 * Treemap por valor de mercado com cor pelo retorno, clicável.
 *
 * Desenha com o `treemap` de charts.js e ajusta cada desenho depois que ele
 * acontece (o gráfico se redesenha sozinho no resize): rótulo que cabe na
 * caixa (`rotularCaixa`), segunda linha com o retorno no lugar do valor de
 * mercado (que a área já mostra), dica com os rótulos certos, clique e teclado. A ordem das caixas
 * é a mesma da lista ordenada por valor, porque o treemap só ordena e fatia.
 *
 * @param itens [{ nome, curto, valor, retorno, link, empresas, nota }]
 */
function mapa(elemento, { itens, janela, altura = 320 }) {
  const paleta = paletaDoMapa();
  const { escala } = JANELAS[janela];
  const rotuloJanela = INDICADOR[janela].rotulo;
  const validos = itens.filter((i) => fin(i.valor) && i.valor > 0).sort((a, b) => b.valor - a.valor);
  if (!validos.length) {
    elemento.innerHTML = '<div class="vazio ac-grafico-vazio"><p>Sem valor de mercado para desenhar o mapa.</p></div>';
    return () => {};
  }
  const total = validos.reduce((s, i) => s + i.valor, 0);
  const textoRetorno = (r) => (fin(r) ? formatarIndicador(janela, r) : '–');
  // No Novo o mapa desenha a cor por estilo: vai o token do degrau; sem retorno, vazado.
  const corDoMapa = (r) => {
    if (!visualNovo()) return corDoRetorno(r, escala, paleta);
    const degrau = degrauDoRetorno(r, escala);
    return degrau ? `var(--heat-${degrau})` : 'transparent';
  };

  const limparTreemap = treemap(elemento, {
    altura,
    itens: validos.map((i) => ({ nome: i.curto, valor: i.valor, cor: corDoMapa(i.retorno), peso: i.valor / total, extra: i.retorno })),
  });
  elemento.classList.add('ac-set-mapa');

  const dica = elemento.querySelector('.dica');
  const linha = (chave, valor, classe = '') => `<div class="dica-linha"><span class="dica-chave">${esc(chave)}</span><b class="${classe}">${valor}</b></div>`;
  const mostrar = (ev, item) => {
    if (!dica) return;
    dica.innerHTML = `<div class="dica-data">${esc(item.nome)}</div>
      ${linha('Valor de mercado', esc(fmt.moedaCurta(item.valor)))}
      ${linha('Participação', esc(fmt.pct(item.valor / total, 1, false)))}
      ${linha(rotuloJanela, fin(item.retorno) ? esc(textoRetorno(item.retorno)) : '<span title="sem cotação na janela">–</span>', classeDoValor(janela, item.retorno))}
      ${fin(item.empresas) ? linha('Empresas', esc(fmt.numero(item.empresas, 0))) : ''}
      ${item.nota ? `<div class="ac-dica-nota">${esc(item.nota)}</div>` : ''}`;
    dica.style.opacity = '1';
    const area = elemento.getBoundingClientRect();
    const largura = dica.offsetWidth || 180;
    dica.style.left = `${Math.max(4, Math.min(area.width - largura - 4, ev.clientX - area.left + 12))}px`;
    dica.style.top = `${Math.max(4, ev.clientY - area.top - 10)}px`;
  };

  const ajustar = () => {
    const svg = elemento.querySelector(':scope > svg');
    if (!svg || svg.dataset.acAjustado) return;
    svg.dataset.acAjustado = '1';
    [...svg.children].filter((g) => g.tagName.toLowerCase() === 'g').forEach((g, i) => {
      const item = validos[i];
      if (!item) return;
      g.dataset.i = String(i);
      g.classList.add('ac-set-caixa');
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'link');
      g.setAttribute('aria-label', `${item.nome}, ${rotuloJanela} ${textoRetorno(item.retorno)}`);
      const retangulo = g.querySelector('rect');
      if (!fin(item.retorno)) g.classList.add('ac-set-caixa-sem');
      else if (visualNovo()) g.dataset.degrau = degrauDoRetorno(item.retorno, escala);
      rotularCaixa(g, retangulo, item, textoRetorno(item.retorno));
      // Registrada depois da do charts.js: roda por último e fica com a dica.
      g.addEventListener('mouseenter', (ev) => mostrar(ev, item));
      g.addEventListener('mousemove', (ev) => mostrar(ev, item));
    });
  };

  const aoClicar = (ev) => {
    const g = ev.target.closest?.('g[data-i]');
    if (g && validos[g.dataset.i]?.link) location.hash = validos[g.dataset.i].link;
  };
  const aoTeclar = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const g = ev.target.closest?.('g[data-i]');
    if (!g) return;
    ev.preventDefault();
    if (validos[g.dataset.i]?.link) location.hash = validos[g.dataset.i].link;
  };

  const observador = new MutationObserver(ajustar);
  observador.observe(elemento, { childList: true });
  ajustar();
  elemento.addEventListener('click', aoClicar);
  elemento.addEventListener('keydown', aoTeclar);

  return () => {
    observador.disconnect();
    limparTreemap();
    elemento.removeEventListener('click', aoClicar);
    elemento.removeEventListener('keydown', aoTeclar);
  };
}

function seletorDeJanela(janela) {
  return `<div class="segmento" role="group" aria-label="Janela do retorno">
    ${Object.keys(JANELAS).map((j) => `<button type="button" data-set-janela="${j}" class="${j === janela ? 'ativo' : ''}"
      aria-pressed="${j === janela}">${esc(INDICADOR[j].rotulo)}</button>`).join('')}
  </div>`;
}

/** Melhor e pior da janela, numa linha: o que destoa, sem repetir o mapa. */
function extremosHtml(itens, janela) {
  const comRetorno = itens.filter((i) => fin(i.retorno));
  if (comRetorno.length < 2) return '';
  const ordenados = [...comRetorno].sort((a, b) => b.retorno - a.retorno);
  const pedaco = (i) => `<a href="${esc(i.link)}">${esc(i.nome)}</a>
    <span class="num ${classeDoValor(janela, i.retorno)}">${formatarIndicador(janela, i.retorno)}</span>`;
  return `<p class="ac-set-extremos"><span class="mudo-2">${esc(INDICADOR[janela].rotulo)}:</span>
    maior ${pedaco(ordenados[0])}<span class="ac-set-ponto">·</span>menor ${pedaco(ordenados[ordenados.length - 1])}</p>`;
}

// ===========================================================================
// Empresas do nó
// ===========================================================================

const COLUNAS_RETORNO = ['d1', 'm1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5'];

/*
 * Linha do universo compacto (?universo=1) no formato da `linha` do modo
 * ticker, só com o que o catálogo lê: `valorDaLinha` e `motivoNulo` passam a
 * funcionar sem saber de onde veio. É o universo que traz `financeira`,
 * `temFundamentos` e as bases (lucro, patrimônio, EBITDA): sem elas, o traço
 * do P/L de quem tem prejuízo diria "sem lucro", que é outra coisa.
 */
function linhaDoUniverso(arr, campos) {
  const obj = {};
  campos.forEach((c, i) => { obj[c] = arr[i] ?? null; });
  const indicadores = {};
  for (const c of campos) if (INDICADOR[c]?.origem === 'indicadores') indicadores[c] = obj[c];
  const retornos = Object.fromEntries(COLUNAS_RETORNO.map((c) => [c, obj[c]]));
  return {
    prefixo: obj.p, ticker: obj.t, nome: obj.n, tipo: obj.tipo,
    financeira: !!obj.financeira, temFundamentos: obj.temFundamentos !== false,
    semCotacao: obj.preco == null, preco: obj.preco, valorDeMercado: obj.vm, liquidez: obj.liquidez,
    indicadores, retornos,
    research: obj.temResearch ? { casas: obj.casas, alvoMediano: obj.alvoMediano, upside: obj.upside } : null,
  };
}

/** Reserva quando o universo não veio: a linha curta de ?setores=1, sem as bases. */
function linhaDosSetores(p, e) {
  const indicadores = Object.fromEntries(MEDIANAS_DO_NO.map((k) => [k, e[k] ?? null]));
  return {
    prefixo: p, ticker: e.t, nome: e.n, tipo: e.tipo, valorDeMercado: e.vm, liquidez: e.liquidez,
    indicadores, retornos: { d1: e.d1 ?? null, m1: e.m1 ?? null, a1: e.a1 ?? null }, reserva: true,
  };
}

function empresasDoNo(prefixos, setores, universo) {
  const doUniverso = new Map();
  if (Array.isArray(universo?.campos) && Array.isArray(universo?.linhas)) {
    const iP = universo.campos.indexOf('p');
    for (const arr of universo.linhas) doUniverso.set(arr[iP], arr);
  }
  const saida = [];
  for (const p of prefixos) {
    const arr = doUniverso.get(p);
    if (arr) saida.push(linhaDoUniverso(arr, universo.campos));
    else if (setores.empresas?.[p]) saida.push(linhaDosSetores(p, setores.empresas[p]));
  }
  return saida;
}

function motivoDaEmpresa(linha, chave) {
  if (linha.reserva) return 'indicador não calculado: base negativa, sem demonstração ou não se aplica (detalhe na página da empresa)';
  return motivoNulo(chave, { linha });
}

/*
 * Marca de comparação com a mediana: só quando destoa (fora de ±20%, o mesmo
 * corte do raio-X do servidor). "Em linha" não ganha marca, porque regra
 * cumprida não é informação. A seta diz o lado (acima, abaixo) e a cor diz se
 * isso é bom ou ruim para aquele indicador.
 */
function marcaContraMediana(chave, v, mediana) {
  const c = contraMediana(chave, v, mediana);
  if (!c || c.rel === 'em linha') return '<i class="ac-set-contra"></i>';
  const diferenca = v / mediana - 1;
  const leitura = c.tom === 'melhor' ? ', melhor que o grupo' : c.tom === 'pior' ? ', pior que o grupo' : '';
  const titulo = `${fmt.pct(diferenca, 0)} contra a mediana do grupo (${formatarIndicador(chave, mediana)})${leitura}`;
  return `<i class="ac-set-contra ac-set-${c.tom}" title="${esc(titulo)}">${c.rel === 'acima' ? '▲' : '▼'}</i>`;
}

const COLUNAS_DAS_EMPRESAS = [
  { id: 'valorDeMercado' },
  ...MEDIANAS_DO_NO.map((k) => ({ id: k, mediana: true })),
  { id: 'm1' },
  { id: 'a1' },
].map((c) => ({ ...c, rotulo: INDICADOR[c.id].rotulo, titulo: INDICADOR[c.id].explicacao }));

function celulaDaEmpresa(linha, chave, mediana) {
  const v = valorDaLinha(linha, chave);
  const temMarca = mediana !== undefined;
  if (!fin(v)) return `${traco(motivoDaEmpresa(linha, chave))}${temMarca ? '<i class="ac-set-contra"></i>' : ''}`;
  const cor = classeDoValor(chave, v);
  return `<span class="num${cor ? ` ${cor}` : ''}">${formatarIndicador(chave, v)}</span>${temMarca ? marcaContraMediana(chave, v, mediana) : ''}`;
}

function medianaSimples(valores) {
  const v = valores.filter(fin).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

function tabelaDasEmpresas(no, empresas, colunas) {
  const lista = [...empresas].sort((a, b) => comparar(valorDaLinha(a, ordemEmpresas.chave), valorDaLinha(b, ordemEmpresas.chave), ordemEmpresas.dir)
    || comparar(a.valorDeMercado, b.valorDeMercado, -1));
  const mediana = (c) => (c.mediana ? (fin(no.medianas?.[c.id]) ? no.medianas[c.id] : null) : undefined);

  const linhaDaMediana = `<tr class="ac-set-mediana">
    <td class="txt"><span class="ac-set-mediana-rotulo">Mediana do grupo</span></td>
    ${colunas.map((c) => {
      if (c.mediana) {
        const v = no.medianas?.[c.id];
        return `<td>${fin(v) ? `<span class="num">${formatarIndicador(c.id, v)}</span>` : traco(motivoDaMediana(c.id))}<i class="ac-set-contra"></i></td>`;
      }
      /*
       * Na linha "Mediana do grupo" o retorno também é mediana, calculada aqui
       * sobre as empresas, como a Pares faz. O do servidor é ponderado pelo
       * valor de mercado e já está nos KPIs do topo.
       */
      if (c.id === 'm1' || c.id === 'a1') {
        const v = medianaSimples(empresas.map((l) => valorDaLinha(l, c.id)));
        return `<td title="mediana do retorno das empresas do grupo">${fin(v)
          ? `<span class="num ${classeDoValor(c.id, v)}">${formatarIndicador(c.id, v)}</span>` : traco('sem retorno das empresas na janela')}</td>`;
      }
      return '<td></td>';
    }).join('')}
  </tr>`;

  return `${cabecalhoOrdenavel(colunas, ordemEmpresas, 'Empresa')}
    <tbody>${linhaDaMediana}
      ${lista.map((l) => `<tr class="ac-set-empresa" data-link="${esc(linkEmpresa(l.ticker))}">
        <td class="txt">${papelHtml(l.ticker, l.nome, { link: true })}</td>
        ${colunas.map((c) => `<td>${celulaDaEmpresa(l, c.id, mediana(c))}</td>`).join('')}
      </tr>`).join('')}
    </tbody>`;
}

// ===========================================================================
// Páginas
// ===========================================================================

function esqueleto() {
  return `<div class="cartao esqueleto" style="height:360px"></div>
    <div class="cartao esqueleto" style="height:420px"></div>`;
}

function erroHtml(mensagem) {
  return `<div class="cartao">${estadoVazio({
    titulo: 'Setores indisponíveis',
    texto: `A divisão setorial não carregou: ${mensagem}.`,
    acao: '<button type="button" class="btn" data-set-recarregar>Tentar de novo</button>',
  })}</div>`;
}

function itensDoMapa(nos, acima, janela) {
  return (nos || []).map((n) => {
    const item = colapsar(n, acima);
    return {
      nome: nomeSetor(n.nome), curto: nomeSetor(n.nome), curtos: nomesCurtosDoSetor(n.nome), valor: n.valorDeMercado, retorno: n.retornos?.[janela],
      link: linkSetor(item.nomesTopo), empresas: n.empresas,
    };
  });
}

function itensDasEmpresas(empresas, janela) {
  return empresas.map((l) => ({
    nome: `${l.ticker} · ${l.nome || ''}`.replace(/ · $/, ''), curto: l.ticker, prefereNome: true, valor: l.valorDeMercado,
    retorno: l.retornos?.[janela], link: linkEmpresa(l.ticker),
  }));
}

function rodapeDaBase(d) {
  const partes = [];
  if (d.dataPreco) partes.push(`Preços de ${fmt.data(d.dataPreco)}.`);
  partes.push('Medianas entre as empresas do grupo com o indicador calculado; retorno do grupo ponderado pelo valor de mercado, com preço ajustado e sem proventos.');
  return recado(partes.join(' '));
}

function paginaRaiz(d) {
  const semSetor = (d.semSetor || []).length;
  return `
    <div class="cartao ac-set-cartao">
      <div class="cartao-cabeca">
        <div><h3>Mapa do mercado</h3><span class="rotulo">área pelo valor de mercado, cor pelo retorno</span></div>
        <span data-seletor></span>
      </div>
      <div class="cartao-corpo">
        <div data-mapa></div>
        <div class="ac-set-rodape-mapa" data-rodape-mapa></div>
      </div>
    </div>
    <div class="cartao ac-set-cartao">
      <div class="cartao-cabeca">
        <div><h3>Setor, subsetor e segmento</h3><span class="rotulo">medianas das empresas de cada grupo</span></div>
        <button type="button" class="btn btn-p btn-fantasma" data-set-tudo></button>
      </div>
      <div class="tabela-envolve"><table class="tabela ac-set-arvore" data-arvore></table></div>
      <div class="cartao-corpo ac-set-notas">
        ${rodapeDaBase(d)}
        ${semSetor ? recado(`${semSetor === 1 ? 'Uma empresa fica' : `${semSetor} empresas ficam`} fora da árvore, sem classificação setorial da B3: ${d.semSetor.join(', ')}.`) : ''}
      </div>
    </div>`;
}

function trilhaHtml(achado) {
  const partes = ['<a href="#/setores">Mapa de setores</a>'];
  let anterior = null;
  achado.caminho.forEach((n, i) => {
    const nome = nomeSetor(n.nome);
    if (anterior !== null && chaveDeBusca(nome) === chaveDeBusca(anterior)) return;
    anterior = nome;
    const ultimo = i === achado.caminho.length - 1 || achado.caminho.slice(i + 1).every((m) => chaveDeBusca(nomeSetor(m.nome)) === chaveDeBusca(nome));
    // O último nível é o h2 logo abaixo: repeti-lo na trilha dizia o nome três vezes.
    if (ultimo) return;
    partes.push(`<a href="${esc(linkSetor(achado.caminho.slice(0, i + 1).map((m) => m.nome)))}">${esc(nome)}</a>`);
  });
  return `<nav class="ac-set-trilha" aria-label="Caminho na árvore setorial">${partes.join('<span class="ac-set-sep">›</span>')}</nav>`;
}

function kpisDoNo(no, nivel, pai, totalDoMercado) {
  const participacao = fin(no.valorDeMercado) && totalDoMercado > 0 ? no.valorDeMercado / totalDoMercado : null;
  const retorno = (k) => {
    const v = no.retornos?.[k];
    const doPai = pai?.retornos?.[k];
    return `<div class="kpi"><span class="kpi-rotulo">${esc(INDICADOR[k].rotulo)}</span>
      <span class="kpi-valor">${fin(v) ? `<span class="${classeDoValor(k, v)}">${formatarIndicador(k, v)}</span>` : traco('sem retorno do grupo na janela')}</span>
      <span class="kpi-nota">${pai && fin(doPai) ? `${esc(nomeSetor(pai.nome))}: ${formatarIndicador(k, doPai)}` : 'ponderado por valor de mercado'}</span></div>`;
  };
  return `<div class="faixa-kpi">
    <div class="kpi"><span class="kpi-rotulo">${esc(INDICADOR.valorDeMercado.rotulo)}</span>
      <span class="kpi-valor">${fin(no.valorDeMercado) ? fmt.moedaCurta(no.valorDeMercado) : traco('sem valor de mercado')}</span>
      <span class="kpi-nota">${participacao != null ? `${fmt.pct(participacao, 1, false)} do mercado classificado` : ''}</span></div>
    <div class="kpi"><span class="kpi-rotulo">Empresas</span>
      <span class="kpi-valor">${fmt.numero(no.empresas, 0)}</span>
      <span class="kpi-nota">${esc((NIVEL[nivel] || '').toLowerCase())}</span></div>
    ${retorno('m1')}
    ${retorno('a1')}
  </div>`;
}

function paginaDoNo(achado, base, pai, d, empresas, colunas, ocultas) {
  const nome = nomeSetor(achado.no.nome);
  const temFilhos = (base.no.filhos || []).length > 0;
  const noMapa = empresas.filter((l) => fin(l.valorDeMercado) && l.valorDeMercado > 0).length;
  const maiores = [...empresas].filter((l) => fin(l.valorDeMercado)).sort((a, b) => b.valorDeMercado - a.valorDeMercado)
    .slice(0, MAXIMO_COMPARAR).map((l) => l.ticker);
  const totalDoMercado = (d.arvore || []).reduce((s, n) => s + (fin(n.valorDeMercado) ? n.valorDeMercado : 0), 0);

  return `
    <div class="ac-set-titulo">
      ${trilhaHtml(achado)}
      <h2>${esc(nome)}</h2>
    </div>
    ${achado.ambiguo ? recado(`Há mais de um grupo com esse nome na árvore; este é o de ${achado.nomes.map(nomeSetor).join(' › ')}.`) : ''}
    <div class="cartao ac-set-cartao">${kpisDoNo(base.no, achado.no.nivel, pai, totalDoMercado)}</div>
    ${noMapa >= 3 ? `<div class="cartao ac-set-cartao">
      <div class="cartao-cabeca">
        <div><h3>Mapa das empresas</h3><span class="rotulo">área pelo valor de mercado, cor pelo retorno</span></div>
        <span data-seletor></span>
      </div>
      <div class="cartao-corpo">
        <div data-mapa></div>
        <div class="ac-set-rodape-mapa" data-rodape-mapa></div>
      </div>
    </div>` : ''}
    ${temFilhos ? `<div class="cartao ac-set-cartao">
      <div class="cartao-cabeca">
        <div><h3>Subdivisões</h3><span class="rotulo">medianas das empresas de cada grupo</span></div>
      </div>
      <div class="tabela-envolve"><table class="tabela ac-set-arvore" data-arvore></table></div>
    </div>` : ''}
    <div class="cartao ac-set-cartao">
      <div class="cartao-cabeca">
        <div><h3>Empresas</h3><span class="rotulo">cada uma contra a mediana do grupo</span></div>
        ${maiores.length >= 2 ? `<a class="btn btn-p" href="${esc(linkComparar(maiores))}"
          title="${esc(maiores.join(', '))}"><svg><use href="#i-comparar"/></svg>Comparar as ${maiores.length} maiores</a>` : ''}
      </div>
      ${empresas.length ? `<div class="tabela-envolve"><table class="tabela ac-set-empresas" data-empresas></table></div>`
        : `<div class="cartao-corpo">${recado('Nenhuma empresa do grupo tem linha no universo de ações.')}</div>`}
      <div class="cartao-corpo ac-set-notas">
        ${recado('A seta marca o que destoa da mediana do grupo em mais de 20%, para cima ou para baixo; a cor diz se é melhor ou pior.')}
        ${ocultas.length ? recado(`Sem coluna, porque nenhuma empresa do grupo tem o indicador: ${ocultas.map((k) => INDICADOR[k].rotulo).join(', ')}. ${ocultas.some((k) => INDICADOR[k].naoSeAplicaAFinanceira) ? 'Em financeira eles não se aplicam.' : ''}`.trim()) : ''}
        ${rodapeDaBase(d)}
      </div>
    </div>`;
}

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  // A outra vista de Encontrar ações: o grupo aberto está na trilha e no h2 da página.
  titulo: () => '<div class="es-titulo"><h1>Encontrar ações</h1><div class="es-sub" data-es-sub></div></div>',

  acoes: () => alternadorDeVista('mapa'),

  async montar(raiz, _ctx, estado) {
    raiz = comAbasDeAcoes(raiz, 'setores');
    const limpezas = [];
    let limparMapa = null;
    const alvo = String(estado?.alvo || '').trim();

    const desenharMapa = (itens, janela) => {
      limparMapa?.();
      limparMapa = null;
      const caixa = raiz.querySelector('[data-mapa]');
      if (!caixa) return;
      limparMapa = mapa(caixa, { itens, janela, altura: raiz.clientWidth < 600 ? 260 : 320 });
      const rodape = raiz.querySelector('[data-rodape-mapa]');
      if (rodape) rodape.innerHTML = `${escalaHtml(janela, paletaDoMapa())}${extremosHtml(itens, janela)}`;
      const seletor = raiz.querySelector('[data-seletor]');
      if (seletor) seletor.innerHTML = seletorDeJanela(janela);
    };
    limpezas.push(() => limparMapa?.());

    const carregar = async (forcar = false) => {
      raiz.innerHTML = esqueleto();
      let d;
      let universo = null;
      try {
        // O universo só é preciso na página do nó (motivo do traço, financeira);
        // na raiz a árvore basta. Os dois vêm do mesmo cache da busca avançada.
        [d, universo] = await Promise.all([
          pegarAtivo({ setores: 1 }, { forcar }),
          alvo ? pegarAtivo({ universo: 1 }, { forcar }).catch(() => null) : Promise.resolve(null),
        ]);
      } catch (erro) {
        // Sem esc aqui: o estadoVazio já escapa o texto.
        if (raiz.isConnected) raiz.innerHTML = erroHtml(erro.message || 'erro desconhecido');
        return;
      }
      // A pessoa pode ter trocado de tela enquanto a resposta vinha.
      if (!raiz.isConnected) return;

      const arvore = Array.isArray(d?.arvore) ? d.arvore : [];
      if (!arvore.length) {
        raiz.innerHTML = `<div class="cartao">${estadoVazio({
          titulo: 'Árvore setorial vazia',
          texto: 'O universo de ações ainda não foi gerado nesta base (npm run universo).',
        })}</div>`;
        return;
      }

      // Subtítulo do cabeçalho, como na vista de tabela: quanto há no mapa e de que pregão.
      const subtitulo = document.querySelector('#topo-titulo [data-es-sub]');
      if (subtitulo) {
        const empresas = arvore.reduce((soma, n) => soma + (fin(n.empresas) ? n.empresas : 0), 0);
        subtitulo.textContent = `${fmt.numero(empresas, 0)} empresas em ${fmt.numero(arvore.length, 0)} setores${d.dataPreco ? `, preços de ${fmt.data(d.dataPreco)}` : ''}`;
      }

      let janela = lerJanela();

      if (!alvo) {
        raiz.innerHTML = paginaRaiz(d);
        const itens = () => itensDoMapa(arvore, [], janela);
        desenharMapa(itens(), janela);

        const tabela = raiz.querySelector('[data-arvore]');
        const botaoTudo = raiz.querySelector('[data-set-tudo]');
        const todos = slugsComFilhos(arvore);
        const redesenharArvore = () => {
          tabela.innerHTML = tabelaDaArvore(arvore, [], 'Grupo');
          const tudoAberto = todos.every((s) => abertos.has(s));
          botaoTudo.textContent = tudoAberto ? 'Fechar tudo' : 'Abrir tudo';
          botaoTudo.dataset.estado = tudoAberto ? 'aberto' : 'fechado';
        };
        redesenharArvore();

        delegar(raiz, 'click', '[data-set-tudo]', (ev, el) => {
          if (el.dataset.estado === 'aberto') abertos.clear();
          else todos.forEach((s) => abertos.add(s));
          redesenharArvore();
        });
        ligarArvore(raiz, redesenharArvore);
        delegar(raiz, 'click', '[data-set-janela]', (ev, el) => {
          janela = el.dataset.setJanela;
          gravarPreferencia('setores.janela', janela);
          desenharMapa(itens(), janela);
        });
        return;
      }

      const achado = acharNoSetor(arvore, alvo);
      if (!achado) {
        raiz.innerHTML = `<div class="cartao">${estadoVazio({
          titulo: 'Grupo não encontrado',
          texto: 'Esse setor, subsetor ou segmento não existe na divisão atual da B3. A classificação pode ter mudado.',
          acao: '<a class="btn" href="#/setores">Ver todos os setores</a>',
        })}</div>`;
        return;
      }

      const base = colapsar(achado.no, achado.caminho.slice(0, -1));
      /*
       * O pai de referência é o primeiro acima que é OUTRO grupo de empresas.
       * "Bancos" é o único segmento de "Intermediários Financeiros": os dois
       * têm as mesmas doze empresas, e comparar um com o outro repetiria o
       * número. Sobe até o "Financeiro", que é contexto de verdade.
       */
      const pai = [...achado.caminho.slice(0, -1)].reverse()
        .find((n) => n.empresas !== achado.no.empresas || n.valorDeMercado !== achado.no.valorDeMercado) || null;
      const empresas = empresasDoNo(achado.prefixos, d, universo);

      // Coluna sem nenhum número no grupo (EV/EBITDA entre bancos) sai da tabela, dita no rodapé.
      const ocultas = MEDIANAS_DO_NO.filter((k) => !fin(base.no.medianas?.[k]) && !empresas.some((l) => fin(valorDaLinha(l, k))));
      const colunas = COLUNAS_DAS_EMPRESAS.filter((c) => !ocultas.includes(c.id));

      raiz.innerHTML = paginaDoNo(achado, base, pai, d, empresas, colunas, ocultas);

      const itens = () => itensDasEmpresas(empresas, janela);
      if (raiz.querySelector('[data-mapa]')) desenharMapa(itens(), janela);

      const tabelaArvore = raiz.querySelector('[data-arvore]');
      const redesenharArvore = () => {
        if (tabelaArvore) tabelaArvore.innerHTML = tabelaDaArvore(base.no.filhos, base.caminho, 'Grupo');
      };
      redesenharArvore();
      ligarArvore(raiz, redesenharArvore);

      const tabelaEmpresas = raiz.querySelector('[data-empresas]');
      const redesenharEmpresas = () => {
        if (tabelaEmpresas) tabelaEmpresas.innerHTML = tabelaDasEmpresas(base.no, empresas, colunas);
      };
      redesenharEmpresas();
      delegar(raiz, 'click', '[data-empresas] th[data-ordem]', (ev, el) => {
        alternarOrdem(ordemEmpresas, el.dataset.ordem);
        redesenharEmpresas();
      });
      // A linha inteira abre a empresa; link e botão dentro dela seguem o próprio caminho.
      delegar(raiz, 'click', 'tr[data-link]', (ev, el) => {
        if (ev.target.closest('a, button')) return;
        location.hash = el.dataset.link;
      });
      delegar(raiz, 'click', '[data-set-janela]', (ev, el) => {
        janela = el.dataset.setJanela;
        gravarPreferencia('setores.janela', janela);
        desenharMapa(itens(), janela);
      });
    };

    delegar(raiz, 'click', '[data-set-recarregar]', () => carregar(true));
    await carregar();
    return limpezas;
  },
};

function alternarOrdem(ordem, chave) {
  if (ordem.chave === chave) ordem.dir = -ordem.dir;
  else {
    ordem.chave = chave;
    // Empresas e valor começam do maior; múltiplo com menor-é-melhor, do mais barato.
    ordem.dir = INDICADOR[chave]?.menorEhMelhor ? 1 : -1;
  }
}

/** Abrir e fechar nó e ordenar colunas, na raiz e na página do nó. */
function ligarArvore(raiz, redesenhar) {
  delegar(raiz, 'click', '[data-abrir]', (ev, el) => {
    const slug = el.dataset.abrir;
    if (abertos.has(slug)) abertos.delete(slug);
    else abertos.add(slug);
    redesenhar();
    // O foco volta ao botão redesenhado: quem navega pelo teclado não perde o lugar.
    raiz.querySelector(`[data-abrir="${CSS.escape(slug)}"]`)?.focus();
  });
  delegar(raiz, 'click', '[data-arvore] th[data-ordem]', (ev, el) => {
    alternarOrdem(ordemArvore, el.dataset.ordem);
    redesenhar();
  });
}
