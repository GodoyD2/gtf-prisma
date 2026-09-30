// Aba Pares da página da empresa: o grupo setorial inteiro na mesma régua.
//
// Múltiplo sozinho não diz se está caro. O Itaú a 10 vezes lucro só quer
// dizer alguma coisa ao lado do Bradesco a 7 e do BTG a 14. A tabela põe o
// grupo inteiro na mesma régua e marca a mediana, que é a referência que a
// mesa usa antes de chamar qualquer papel de barato.
//
// O grupo é o de `linha.grupoSetorial`, o mesmo contra o qual os percentis
// de setor foram calculados: começa no segmento e sobe para subsetor e setor
// quando fica com menos de três empresas. Os números são os do universo
// (`/api/ativo?universo=1`), a mesma linha que a busca avançada e a tela de
// setores leem, então o P/L de um par aqui é o P/L dele em qualquer tela. A
// tabela antiga, só com as empresas que o acervo de research cobre, dava a
// WEG contra o setor inteiro de Bens Industriais; a de agora compara com as
// outras quatro de Máquinas e Equipamentos.
//
// A aba pede o universo ao montar (cache de cinco minutos em comum.js): a
// página da empresa não o traz, e ele é o único lugar com todas as colunas
// de todos os pares.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { pegarAtivo, papelHtml, linkEmpresa, linkSetor, nomeSetor, recado, traco } from './comum.js';
import {
  GRUPOS, INDICADOR, leitorDoUniverso, medianaDe, motivoNulo, formatarIndicador, indicadorHtml, contraMediana,
} from './catalogo.js';

const fin = Number.isFinite;

// Colunas da tabela, na ordem de leitura: tamanho, preço, retorno do capital, dívida, e o que o papel fez.
const COLUNAS = ['valorDeMercado', 'pl', 'pvp', 'evEbitda', 'dy', 'roe', 'margemLiquida', 'divLiqEbitda', 'a1'];

// Bases que o catálogo consulta para dizer por que um múltiplo é nulo (P/L de prejuízo, P/VP de patrimônio negativo).
const BASES = ['lucro12m', 'patrimonio', 'ebitda12m', 'ebit12m', 'receita12m', 'ativoTotal'];

/*
 * Grupo grande vira parede. Os segmentos da árvore param em 17 empresas, mas
 * quem sobe até o setor pode cair num de 53. Abre com as vinte maiores por
 * valor de mercado (a empresa aberta entra sempre) e o resto fica a um clique.
 */
const LIMITE = 20;

const ORDEM_PADRAO = { chave: 'valorDeMercado', desc: true };

const NIVEL = { segmento: 'Segmento', subsetor: 'Subsetor', setor: 'Setor' };

const mediana = (valores) => {
  const o = valores.filter(fin).sort((a, b) => a - b);
  if (!o.length) return null;
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

// ===========================================================================
// Dados
// ===========================================================================

/**
 * Uma linha por empresa do grupo, na ordem do servidor (valor de mercado).
 *
 * Para o par, o objeto `linha` é montado com o que o universo traz, só o
 * bastante para `motivoNulo` dizer por que o número falta: financeira, sem
 * CVM, sem cotação, ou base negativa. Para a empresa aberta vale a linha
 * inteira e os motivos que o servidor escreveu na ficha.
 */
function linhasDoGrupo(d, u) {
  const ler = leitorDoUniverso(u?.campos);
  const porPrefixo = new Map((u?.linhas || []).map((arr) => [ler(arr, 'p'), arr]));
  const meu = d?.linha?.prefixo || null;
  const prefixos = [...(d?.setor?.prefixos || [])];
  if (meu && !prefixos.includes(meu)) prefixos.unshift(meu);

  /*
   * Um trimestre fora da curva sequestra o múltiplo dos doze meses, e o
   * múltiplo não avisa. A empresa aberta traz a marca exata (lucro ou EBIT);
   * dos pares, o universo não traz a coluna. A tabela antiga só marcava quem
   * tem research, o que deixava a marca valendo para parte das linhas: até o
   * universo ter a coluna, só a empresa aberta leva a marca.
   */

  const saida = [];
  for (const p of prefixos) {
    const arr = porPrefixo.get(p);
    if (!arr) continue;
    const eu = p === meu;
    const valores = Object.fromEntries(COLUNAS.map((k) => [k, ler(arr, k)]));
    const linha = eu && d.linha ? d.linha : {
      financeira: !!ler(arr, 'financeira'),
      temFundamentos: ler(arr, 'temFundamentos') !== false,
      semCotacao: !fin(ler(arr, 'preco')),
      indicadores: Object.fromEntries(BASES.map((k) => [k, ler(arr, k)])),
      research: null,
    };
    const dist = eu ? d.linha?.distorcoes : null;
    saida.push({
      prefixo: p,
      ticker: ler(arr, 't') || p,
      nome: ler(arr, 'n') || '',
      eu,
      financeira: !!ler(arr, 'financeira'),
      valores,
      linha,
      motivos: eu ? d.ficha?.motivos || null : null,
      distorcao: eu
        ? { pl: dist?.lucro || null, evEbitda: dist?.ebit || null }
        // Só a empresa aberta leva a marca: nos pares ela vinha da tabela de research,
        // e um par sem research na mesma situação ficaria sem ela.
        : { pl: null, evEbitda: null },
    });
  }
  return saida;
}

function ordenar(linhas, { chave, desc }) {
  const vm = (l) => (fin(l.valores.valorDeMercado) ? l.valores.valorDeMercado : -Infinity);
  // Nulo vai para o fim nas duas direções: traço no topo não é "o melhor".
  return [...linhas].sort((a, b) => {
    const va = a.valores[chave];
    const vb = b.valores[chave];
    const na = !fin(va);
    const nb = !fin(vb);
    if (na !== nb) return na ? 1 : -1;
    if (!na && va !== vb) return desc ? vb - va : va - vb;
    return vm(b) - vm(a) || (a.ticker < b.ticker ? -1 : 1);
  });
}

/** As que aparecem: todas, ou as maiores por valor de mercado com a aberta garantida. */
function visiveis(linhas, todas) {
  if (todas || linhas.length <= LIMITE) return linhas;
  const maiores = ordenar(linhas, ORDEM_PADRAO).slice(0, LIMITE);
  const eu = linhas.find((l) => l.eu);
  if (eu && !maiores.includes(eu)) maiores[maiores.length - 1] = eu;
  return maiores;
}

// ===========================================================================
// Tabela
// ===========================================================================

/*
 * Rótulo da coluna sempre do catálogo. "12 meses" sozinho, no meio de
 * múltiplos, se leria como a base do P/L: a coluna de retorno leva o nome do
 * grupo na frente, que também vem do catálogo.
 */
function rotuloDaColuna(chave) {
  const e = INDICADOR[chave];
  const grupo = e.grupo === 'retornos' ? GRUPOS.find((g) => g.id === 'retornos')?.rotulo : null;
  const texto = grupo ? `${grupo} ${e.rotulo.toLowerCase()}` : e.rotulo;
  return `<span class="ac-rotulo-ind" title="${esc(e.explicacao)}">${esc(texto)}</span>`;
}

/*
 * A coluna que não se aplica a financeira some quando o grupo inteiro é
 * financeiro, porque ali ela seria uma coluna de traços. O P/VP fica sempre:
 * é o múltiplo que compara banco, e continua dizendo algo numa indústria.
 */
function colunasDoGrupo(linhas) {
  const todasFinanceiras = linhas.length > 0 && linhas.every((l) => l.financeira);
  return COLUNAS.filter((k) => !(todasFinanceiras && INDICADOR[k].naoSeAplicaAFinanceira));
}

function marcaDeDistorcao(chave, dist) {
  if (!dist) return '';
  const alvo = chave === 'pl' ? 'lucro' : 'EBIT';
  const titulo = fin(dist.fatia) && dist.fim
    ? `o trimestre encerrado em ${fmt.data(dist.fim)} responde por ${fmt.pct(dist.fatia, 0, false)} do ${alvo} de doze meses: o múltiplo diz mais sobre esse trimestre do que sobre a empresa`
    : 'um trimestre atípico responde por boa parte do resultado de doze meses';
  return `<span class="ac-pr-dist" title="${esc(titulo)}">*</span>`;
}

function celula(l, chave, medianas) {
  const v = l.valores[chave];
  let html = indicadorHtml(chave, v, { linha: l.linha, motivos: l.motivos });
  if (fin(v)) html += marcaDeDistorcao(chave, l.distorcao?.[chave]);
  /*
   * Só a linha da empresa aberta ganha tom contra a mediana, e só fora da
   * faixa de ±20% (a mesma do raio-X): pintar a tabela inteira seria selo
   * de regra cumprida em toda célula, e o que interessa é onde ela destoa.
   * Retorno fica de fora: já tem a cor do sinal, e duas cores na mesma
   * célula diriam coisas diferentes.
   */
  if (l.eu && fin(v) && INDICADOR[chave].mediana) {
    const c = contraMediana(chave, v, medianas[chave]);
    if (c && c.tom !== 'neutro') {
      return `<td class="ac-pr-${c.tom}" title="${esc(`${c.rel} da mediana do grupo (${formatarIndicador(chave, medianas[chave])})`)}">${html}</td>`;
    }
  }
  return `<td>${html}</td>`;
}

function tabelaHtml(estado) {
  const { linhas, colunas, medianas, ordem, todas } = estado;
  const mostradas = ordenar(visiveis(linhas, todas), ordem);

  const cabeca = colunas.map((k) => {
    const ativa = ordem.chave === k;
    const sentido = ativa ? (ordem.desc ? 'descending' : 'ascending') : 'none';
    return `<th class="ordenavel" aria-sort="${sentido}"><button type="button" class="ac-pr-ord" data-ordem="${k}">${rotuloDaColuna(k)}</button></th>`;
  }).join('');

  const corpo = mostradas.map((l) => `<tr${l.eu ? ' class="ac-pr-eu" aria-current="true"' : ` data-ticker="${esc(l.ticker)}"`}>
      <td class="txt">${papelHtml(l.ticker, l.nome, { link: !l.eu })}</td>
      ${colunas.map((k) => celula(l, k, medianas)).join('')}
    </tr>`).join('');

  const rodape = `<tr class="ac-pr-mediana">
      <td class="txt"><b>Mediana</b><span class="ac-pr-n">${linhas.length} empresas</span></td>
      ${colunas.map((k) => {
        if (k === 'valorDeMercado') return '<td></td>';
        const m = medianas[k];
        return `<td>${fin(m) ? `<span class="num">${formatarIndicador(k, m)}</span>` : traco('sem valores suficientes no grupo para a mediana')}</td>`;
      }).join('')}
    </tr>`;

  return `<table class="tabela ac-pr-tabela">
      <thead><tr><th class="txt">Papel</th>${cabeca}</tr></thead>
      <tbody>${corpo}</tbody>
      <tfoot>${rodape}</tfoot>
    </table>`;
}

function rodapeHtml(d, estado) {
  const { linhas, colunas, todas } = estado;
  const g = d.linha?.grupoSetorial;
  const textos = [];
  if (g && g.nivel !== 'segmento' && d.linha?.segmento) {
    textos.push(`O segmento ${nomeSetor(d.linha.segmento)} tem menos de três empresas, então o grupo subiu para o ${g.nivel}.`);
  }
  // Todas na régua do universo: o que não fecha vira traço, nunca número de outra fonte.
  if (colunas.length < COLUNAS.length) textos.push('Grupo financeiro: EV/EBITDA e dívida líquida não se aplicam.');
  if (linhas.some((l) => l.eu && (l.distorcao?.pl || l.distorcao?.evEbitda))) {
    textos.push('* um trimestre atípico responde por boa parte do resultado de doze meses.');
  }
  const botao = linhas.length > LIMITE
    ? `<button type="button" class="btn btn-p btn-fantasma ac-pr-todas">${todas ? `Mostrar só as ${LIMITE} maiores` : `Mostrar todas as ${linhas.length}`}</button>`
    : '';
  return `${textos.map((t) => recado(t)).join('')}${botao}`;
}

// ===========================================================================
// Dispersão
// ===========================================================================

/*
 * A dispersão do charts.js tem os eixos presos a percentual e o título
 * "volatilidade anualizada", e os utilitários de graficos.js não são
 * exportados: aqui vai uma dispersão própria, no mesmo padrão (ResizeObserver,
 * dica no hover, cor por classe CSS, nunca por atributo com hexadecimal).
 */
const NS = 'http://www.w3.org/2000/svg';

function observarTamanho(elemento, desenhar) {
  let largura = 0;
  const observador = new ResizeObserver(() => {
    const nova = elemento.clientWidth;
    if (Math.abs(nova - largura) < 2) return;
    largura = nova;
    if (nova > 40) desenhar(nova);
  });
  observador.observe(elemento);
  if (elemento.clientWidth > 40) desenhar(elemento.clientWidth);
  return () => observador.disconnect();
}

function passoBonito(bruto) {
  const expoente = Math.floor(Math.log10(Math.abs(bruto) || 1));
  const base = 10 ** expoente;
  const n = bruto / base;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * base;
}

function marcasEixo(minimo, maximo, quantidade = 5) {
  if (!fin(minimo) || !fin(maximo) || Math.abs(maximo - minimo) < 1e-12) {
    const centro = fin(maximo) ? maximo : 1;
    const a = Math.min(0, centro * 0.9);
    const b = Math.max(centro * 1.1, a + 1);
    return { marcas: [a, b], min: a, max: b };
  }
  const passo = passoBonito((maximo - minimo) / quantidade);
  const piso = Math.floor(minimo / passo) * passo;
  const teto = Math.ceil(maximo / passo) * passo;
  const marcas = [];
  for (let v = piso; v <= teto + passo / 2; v += passo) marcas.push(Number(v.toFixed(10)));
  return { marcas, min: piso, max: teto };
}

function no(tag, atributos = {}) {
  const elemento = document.createElementNS(NS, tag);
  for (const [chave, valor] of Object.entries(atributos)) if (valor != null) elemento.setAttribute(chave, valor);
  return elemento;
}

function texto(conteudo, atributos) {
  const t = no('text', atributos);
  t.textContent = conteudo;
  return t;
}

function mostrarDica(dica, elemento, clienteX, clienteY) {
  const caixa = elemento.getBoundingClientRect();
  dica.style.opacity = '1';
  const largura = dica.offsetWidth || 180;
  const altura = dica.offsetHeight || 60;
  const x = clienteX - caixa.left + 14;
  const y = clienteY - caixa.top - 10;
  dica.style.left = `${Math.max(4, Math.min(caixa.width - largura - 4, x > caixa.width - largura - 4 ? x - largura - 28 : x))}px`;
  dica.style.top = `${Math.max(4, Math.min(Math.max(4, caixa.height - altura - 4), y))}px`;
}

function quartil(ordenados, q) {
  const pos = (ordenados.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  return ordenados[base + 1] === undefined ? ordenados[base] : ordenados[base] + resto * (ordenados[base + 1] - ordenados[base]);
}

/*
 * Um par a 148 vezes lucro espremeria o grupo inteiro num canto do gráfico.
 * O eixo vai até a cerca externa de Tukey (quartil ± 3 intervalos
 * interquartis), e quem passa dela fica PRESO na borda, com marca vazada e o
 * valor verdadeiro na dica. Sumir com o ponto esconderia justamente o que
 * destoa; esticar o eixo por ele apagaria a comparação entre os outros.
 */
function limitesRobustos(valores) {
  const o = valores.filter(fin).sort((a, b) => a - b);
  if (!o.length) return { min: 0, max: 1 };
  if (o.length < 5) return { min: o[0], max: o[o.length - 1] };
  const q1 = quartil(o, 0.25);
  const q3 = quartil(o, 0.75);
  const iqr = q3 - q1;
  if (!(iqr > 0)) return { min: o[0], max: o[o.length - 1] };
  const dentro = o.filter((v) => v >= q1 - 3 * iqr && v <= q3 + 3 * iqr);
  return { min: dentro[0], max: dentro[dentro.length - 1] };
}

/**
 * Dispersão do grupo: um ponto por empresa, a aberta em destaque, as
 * medianas do grupo tracejadas.
 *
 * @param config.pontos [{ ticker, nome, x, y, vm, eu }]
 * @param config.mediana { x, y }
 */
function dispersaoDoGrupo(elemento, {
  pontos, rotuloX, rotuloY, formatarX, formatarY, eixoX: textoX = formatarX, eixoY: textoY = formatarY,
  mediana: med, aoEscolher, altura = 320,
}) {
  elemento.classList.add('grafico', 'ac-pr-disp');
  elemento.innerHTML = '';
  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const limX = limitesRobustos(pontos.map((p) => p.x));
  const limY = limitesRobustos(pontos.map((p) => p.y));
  // Os dois múltiplos só existem positivos: o eixo x parte do zero, que dá a escala do "barato".
  const xMin = Math.min(0, limX.min);
  const xMax = Math.max(limX.max, fin(med?.x) ? med.x : -Infinity);
  const yMin = Math.min(0, limY.min, fin(med?.y) ? med.y : Infinity);
  const yMax = Math.max(0, limY.max, fin(med?.y) ? med.y : -Infinity);

  const desenhar = (largura) => {
    const eixoX = marcasEixo(xMin, xMax + (xMax - xMin) * 0.06, largura < 420 ? 4 : 6);
    const eixoY = marcasEixo(yMin - (yMax - yMin) * 0.04, yMax + (yMax - yMin) * 0.08, 5);
    const rotulosY = eixoY.marcas.map(textoY);
    const margem = { topo: 22, direita: 18, base: 40, esquerda: Math.max(40, Math.max(...rotulosY.map((t) => t.length)) * 6.2 + 16) };
    const larguraArea = Math.max(60, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;
    const px = (v) => margem.esquerda + ((v - eixoX.min) / (eixoX.max - eixoX.min || 1)) * larguraArea;
    const py = (v) => margem.topo + alturaArea - ((v - eixoY.min) / (eixoY.max - eixoY.min || 1)) * alturaArea;
    const preso = (v, eixo) => Math.max(eixo.min, Math.min(eixo.max, v));

    const svg = no('svg', { viewBox: `0 0 ${largura} ${altura}`, height: altura, width: '100%', role: 'img', 'aria-label': `${rotuloX} contra ${rotuloY} das empresas do grupo` });

    for (const [i, marca] of eixoY.marcas.entries()) {
      const y = py(marca);
      svg.appendChild(no('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha' }));
      svg.appendChild(texto(rotulosY[i], { x: margem.esquerda - 8, y: y + 3.5, 'text-anchor': 'end', class: 'eixo' }));
    }
    for (const marca of eixoX.marcas) {
      const x = px(marca);
      svg.appendChild(no('line', { x1: x, x2: x, y1: margem.topo, y2: margem.topo + alturaArea, class: 'grade-linha' }));
      svg.appendChild(texto(textoX(marca), { x, y: margem.topo + alturaArea + 15, 'text-anchor': 'middle', class: 'eixo' }));
    }
    svg.appendChild(texto(rotuloX, { x: margem.esquerda + larguraArea / 2, y: altura - 4, 'text-anchor': 'middle', class: 'ac-pr-titulo-eixo' }));
    svg.appendChild(texto(rotuloY, { x: margem.esquerda - 8, y: 11, 'text-anchor': 'end', class: 'ac-pr-titulo-eixo' }));
    // O canto que interessa: múltiplo baixo com retorno alto.
    svg.appendChild(texto('mais barato, mais rentável', { x: margem.esquerda + 6, y: margem.topo + 12, class: 'ac-pr-quadrante' }));

    if (fin(med?.x) && med.x >= eixoX.min && med.x <= eixoX.max) {
      const x = px(med.x);
      svg.appendChild(no('line', { x1: x, x2: x, y1: margem.topo, y2: margem.topo + alturaArea, class: 'ac-pr-mediana' }));
      svg.appendChild(texto(`mediana ${formatarX(med.x)}`, { x: x + 4, y: margem.topo - 6, class: 'ac-pr-mediana-rotulo' }));
    }
    if (fin(med?.y) && med.y >= eixoY.min && med.y <= eixoY.max) {
      const y = py(med.y);
      svg.appendChild(no('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: 'ac-pr-mediana' }));
      svg.appendChild(texto(`mediana ${formatarY(med.y)}`, { x: largura - margem.direita, y: y - 5, 'text-anchor': 'end', class: 'ac-pr-mediana-rotulo' }));
    }

    /*
     * Rótulo de ticker ao lado de cada ponto, sem sobrepor: a empresa aberta
     * escolhe primeiro, depois as maiores, e quem não acha lugar à direita,
     * à esquerda, acima ou abaixo fica só com a dica.
     */
    const ocupados = [];
    const cabe = (r) => r.x >= 0 && r.x + r.w <= largura && r.y >= 0 && r.y + r.h <= altura
      && !ocupados.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h);
    const ordem = [...pontos].sort((a, b) => (b.eu - a.eu) || ((b.vm || 0) - (a.vm || 0)));
    const posicoes = new Map(ordem.map((p) => {
      const foraX = p.x > eixoX.max || p.x < eixoX.min;
      const foraY = p.y > eixoY.max || p.y < eixoY.min;
      return [p, { cx: px(preso(p.x, eixoX)), cy: py(preso(p.y, eixoY)), fora: foraX || foraY }];
    }));
    for (const p of ordem) ocupados.push({ x: posicoes.get(p).cx - 6, y: posicoes.get(p).cy - 6, w: 12, h: 12 });

    const grupos = [];
    for (const p of ordem) {
      const { cx, cy, fora } = posicoes.get(p);
      const g = no('g', { class: `ac-pr-alvo${p.eu ? ' ac-pr-alvo-eu' : ''}` });
      g.appendChild(no('circle', { cx, cy, r: 13, fill: 'transparent' }));
      const classe = `ac-pr-ponto${p.eu ? ' ac-pr-ponto-eu' : ''}${fora ? ' ac-pr-fora' : ''}`;
      if (p.eu) {
        g.appendChild(no('rect', { x: cx - 5.5, y: cy - 5.5, width: 11, height: 11, transform: `rotate(45 ${cx} ${cy})`, class: classe }));
      } else {
        g.appendChild(no('circle', { cx, cy, r: 5, class: classe }));
      }

      const w = p.ticker.length * 6.3 + 2;
      const h = 11;
      const opcoes = [
        { x: cx + 9, y: cy - h / 2, ancora: 'start' },
        { x: cx - 9 - w, y: cy - h / 2, ancora: 'end' },
        { x: cx - w / 2, y: cy - 9 - h, ancora: 'middle' },
        { x: cx - w / 2, y: cy + 9, ancora: 'middle' },
      ];
      const lugar = opcoes.find((o) => cabe({ x: o.x, y: o.y, w, h })) || (p.eu ? opcoes[0] : null);
      if (lugar) {
        ocupados.push({ x: lugar.x, y: lugar.y, w, h });
        const tx = lugar.ancora === 'start' ? lugar.x : lugar.ancora === 'end' ? lugar.x + w : lugar.x + w / 2;
        g.appendChild(texto(p.ticker, { x: tx, y: lugar.y + h - 2, 'text-anchor': lugar.ancora, class: `ac-pr-rotulo${p.eu ? ' ac-pr-rotulo-eu' : ''}` }));
      }

      g.addEventListener('mousemove', (ev) => {
        dica.innerHTML = `<div class="dica-data">${esc(p.ticker)}${p.nome ? ` · ${esc(p.nome)}` : ''}</div>
          <div class="dica-linha"><span class="dica-chave">${esc(rotuloX)}</span><b>${esc(formatarX(p.x))}</b></div>
          <div class="dica-linha"><span class="dica-chave">${esc(rotuloY)}</span><b>${esc(formatarY(p.y))}</b></div>
          ${fin(p.vm) ? `<div class="dica-linha"><span class="dica-chave">${esc(INDICADOR.valorDeMercado.rotulo)}</span><b>${esc(formatarIndicador('valorDeMercado', p.vm))}</b></div>` : ''}
          ${fora ? '<div class="ac-dica-nota">Fora da escala do gráfico: o ponto está preso na borda, e o valor é o da dica.</div>' : ''}`;
        mostrarDica(dica, elemento, ev.clientX, ev.clientY);
      });
      g.addEventListener('mouseleave', () => { dica.style.opacity = '0'; });
      if (!p.eu && aoEscolher) g.addEventListener('click', () => aoEscolher(p));
      grupos.push(g);
    }
    // A empresa aberta por cima das outras.
    for (const g of grupos.reverse()) svg.appendChild(g);

    for (const anterior of elemento.querySelectorAll(':scope > svg')) anterior.remove();
    elemento.insertBefore(svg, elemento.firstChild);
  };

  return observarTamanho(elemento, desenhar);
}

/*
 * P/L contra ROE numa indústria; P/VP contra ROE numa financeira. Banco se
 * compara pelo patrimônio, e o ROE é o que justifica pagar mais por ele:
 * banco que rende mais sobre o patrimônio vale mais que o patrimônio.
 */
function eixosDaDispersao(d) {
  return d?.linha?.financeira ? { x: 'pvp', y: 'roe' } : { x: 'pl', y: 'roe' };
}

function desenharDispersao(caixa, d, linhas) {
  const alvo = caixa.querySelector('.ac-pr-disp');
  const nota = caixa.querySelector('.ac-pr-disp-nota');
  if (!alvo) return () => {};
  const { x, y } = eixosDaDispersao(d);
  const pontos = [];
  const fora = [];
  for (const l of linhas) {
    const vx = l.valores[x] ?? null;
    const vy = l.valores[y] ?? null;
    if (fin(vx) && fin(vy)) {
      pontos.push({ ticker: l.ticker, nome: l.nome, x: vx, y: vy, vm: l.valores.valorDeMercado, eu: l.eu });
    } else {
      const chave = fin(vx) ? y : x;
      fora.push({ l, chave });
    }
  }

  // Quem ficou de fora é dito, com o porquê no cursor: sumir em silêncio pareceria que o grupo é menor.
  if (nota) {
    nota.innerHTML = fora.length
      ? recado(`Fora do gráfico, sem ${esc(INDICADOR[x].rotulo)} ou ${esc(INDICADOR[y].rotulo)}: ${fora.map(({ l, chave }) => {
        const motivo = `${INDICADOR[chave].rotulo}: ${motivoNulo(chave, { linha: l.linha, motivos: l.motivos })}`;
        return `<span class="ac-pr-sem" title="${esc(motivo)}">${esc(l.ticker)}</span>`;
      }).join(', ')}.`, { html: true })
      : '';
  }

  if (pontos.length < 2) {
    alvo.innerHTML = `<div class="vazio ac-grafico-vazio"><p>${esc(`Menos de duas empresas do grupo com ${INDICADOR[x].rotulo} e ${INDICADOR[y].rotulo}: não há dispersão para desenhar.`)}</p></div>`;
    return () => {};
  }

  // Eixo com o mínimo de casas que as marcas redondas pedem; dica e mediana com as casas do catálogo.
  const casas = (v) => (Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1);
  return dispersaoDoGrupo(alvo, {
    pontos,
    rotuloX: INDICADOR[x].rotulo,
    rotuloY: INDICADOR[y].rotulo,
    eixoX: (v) => `${fmt.numero(v, casas(v))}x`,
    eixoY: (v) => fmt.pct(v, casas(v * 100), false),
    formatarX: (v) => formatarIndicador(x, v),
    formatarY: (v) => formatarIndicador(y, v),
    mediana: { x: medianaDe(d.setor, x), y: medianaDe(d.setor, y) },
    aoEscolher: (p) => { location.hash = linkEmpresa(p.ticker); },
  });
}

// ===========================================================================
// Aba
// ===========================================================================

function ouvir(elemento, evento, manipulador) {
  if (!elemento) return () => {};
  elemento.addEventListener(evento, manipulador);
  return () => elemento.removeEventListener(evento, manipulador);
}

function cabecaDoGrupo(d) {
  const g = d?.linha?.grupoSetorial;
  if (!g?.caminho?.length) return '';
  const nivel = NIVEL[g.nivel] || 'Grupo';
  return `<a class="rotulo ac-pr-grupo" href="${linkSetor(g.caminho)}" title="abrir o grupo na tela de setores">${esc(nivel)}: ${esc(nomeSetor(g.nome))}</a>`;
}

export default {
  id: 'pares',
  rotulo: 'Pares',

  // Sem grupo setorial (BDR, ETF, empresa fora da árvore da B3) não há com quem comparar.
  disponivel: (d) => !!(d?.linha?.grupoSetorial && (d?.setor?.prefixos?.length || 0) >= 2),

  html(d) {
    if (!d?.linha?.grupoSetorial) return '';
    const { x, y } = eixosDaDispersao(d);
    return `<div class="grade ac-pr">
      <div class="cartao">
        <div class="cartao-cabeca"><h3>Pares do ${esc(d.linha.grupoSetorial.nivel || 'setor')}</h3>${cabecaDoGrupo(d)}</div>
        <div class="tabela-envolve ac-pr-envolve"><div class="cartao-corpo mudo-2">Carregando o grupo setorial...</div></div>
        <div class="ac-pr-rodape"></div>
      </div>
      <div class="cartao">
        <div class="cartao-cabeca"><h3>${esc(INDICADOR[x].rotulo)} contra ${esc(INDICADOR[y].rotulo)}</h3>
          <span class="rotulo">empresas do grupo, medianas tracejadas</span></div>
        <div class="cartao-corpo"><div class="ac-pr-disp"></div><div class="ac-pr-disp-nota"></div></div>
      </div>
    </div>`;
  },

  montar(raiz, d, ctx) {
    const caixa = raiz?.querySelector('.ac-pr');
    if (!caixa) return () => {};
    let vivo = true;
    const limpezas = [];
    let limparDispersao = null;

    // A ordem escolhida sobrevive à troca de aba: fica no estado da tela, em memória.
    const memoria = ctx?.estado && typeof ctx.estado === 'object' ? ctx.estado : {};
    const envolve = caixa.querySelector('.ac-pr-envolve');
    const rodape = caixa.querySelector('.ac-pr-rodape');

    pegarAtivo({ universo: 1 })
      .then((u) => {
        if (!vivo) return;
        const linhas = linhasDoGrupo(d, u);
        if (linhas.length < 2) {
          envolve.innerHTML = '<div class="cartao-corpo mudo-2">O universo não trouxe as outras empresas do grupo.</div>';
          return;
        }
        const colunas = colunasDoGrupo(linhas);
        /*
         * Mediana do servidor onde ela existe (o nó do grupo, calculado sobre
         * as mesmas empresas), para a tabela e a Visão geral nunca mostrarem
         * medianas diferentes. O retorno do grupo no servidor é ponderado por
         * valor de mercado, que responde outra pergunta ("quanto rendeu o
         * setor"); a coluna quer a empresa típica, e a mediana dela é tirada
         * aqui, das mesmas linhas da tabela.
         */
        const medianas = Object.fromEntries(colunas.map((k) => [k,
          INDICADOR[k].mediana ? medianaDe(d.setor, k) : mediana(linhas.map((l) => l.valores[k]))]));
        const estado = {
          linhas,
          colunas,
          medianas,
          ordem: colunas.includes(memoria.paresOrdem?.chave) ? memoria.paresOrdem : ORDEM_PADRAO,
          todas: false,
        };
        const redesenhar = () => {
          envolve.innerHTML = tabelaHtml(estado);
          rodape.innerHTML = rodapeHtml(d, estado);
        };
        redesenhar();

        limpezas.push(ouvir(envolve, 'click', (ev) => {
          const botao = ev.target.closest('[data-ordem]');
          if (botao) {
            const chave = botao.dataset.ordem;
            /*
             * O primeiro clique põe o melhor em cima (P/L crescente, ROE
             * decrescente, pela direção do catálogo); o segundo inverte. Sem
             * direção declarada, o maior vem primeiro.
             */
            const desc = estado.ordem.chave === chave ? !estado.ordem.desc : INDICADOR[chave].menorEhMelhor !== true;
            estado.ordem = { chave, desc };
            memoria.paresOrdem = estado.ordem;
            redesenhar();
            envolve.querySelector(`[data-ordem="${chave}"]`)?.focus();
            return;
          }
          // O link do papel navega sozinho; o resto da linha faz o mesmo.
          if (ev.target.closest('a')) return;
          const tr = ev.target.closest('tr[data-ticker]');
          if (tr) location.hash = linkEmpresa(tr.dataset.ticker);
        }));
        limpezas.push(ouvir(rodape, 'click', (ev) => {
          if (!ev.target.closest('.ac-pr-todas')) return;
          estado.todas = !estado.todas;
          redesenhar();
        }));

        limparDispersao = desenharDispersao(caixa, d, linhas);
      })
      .catch((erro) => {
        if (!vivo) return;
        envolve.innerHTML = `<div class="cartao-corpo mudo-2">Não consegui ler o universo de empresas (${esc(erro.message)}). A tabela de pares depende dele.</div>`;
        const disp = caixa.querySelector('.ac-pr-disp');
        if (disp) disp.innerHTML = '<div class="vazio ac-grafico-vazio"><p>Sem o universo, não há grupo para desenhar.</p></div>';
      });

    return () => {
      vivo = false;
      limparDispersao?.();
      limpezas.forEach((f) => f());
    };
  },
};
