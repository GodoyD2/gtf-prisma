// Gráficos em SVG, escritos à mão.
//
// Nenhuma biblioteca: o visual é parte do produto e biblioteca genérica sempre
// deixa a cara de biblioteca genérica. Todos redesenham no resize.

import { esc } from './ui.js';
import { moeda, moedaCurta, numero, pct, data as fmtData, mesAno } from './fmt.js';
import { seguidor, rolarPara } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';
let contadorId = 0;

function proximoId() { return `g${++contadorId}`; }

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

// Escala com números redondos (1, 2, 2.5, 5 x 10^n).
function passoBonito(bruto) {
  const expoente = Math.floor(Math.log10(Math.abs(bruto) || 1));
  const base = 10 ** expoente;
  const normalizado = bruto / base;
  const passo = normalizado <= 1 ? 1 : normalizado <= 2 ? 2 : normalizado <= 2.5 ? 2.5 : normalizado <= 5 ? 5 : 10;
  return passo * base;
}

function marcasEixo(minimo, maximo, quantidade = 5) {
  if (!Number.isFinite(minimo) || !Number.isFinite(maximo)) return { marcas: [0], min: 0, max: 1 };
  if (Math.abs(maximo - minimo) < 1e-12) {
    const centro = maximo || 1;
    return { marcas: [centro * 0.9, centro, centro * 1.1], min: centro * 0.9, max: centro * 1.1 };
  }
  const passo = passoBonito((maximo - minimo) / quantidade);
  const piso = Math.floor(minimo / passo) * passo;
  const teto = Math.ceil(maximo / passo) * passo;
  const marcas = [];
  for (let v = piso; v <= teto + passo / 2; v += passo) marcas.push(Number(v.toFixed(10)));
  return { marcas, min: piso, max: teto };
}

function corCss(nome, alternativa) {
  const valor = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
  return valor || alternativa;
}

// ---------------------------------------------------------------------------
// Visual novo
//
// No Clássico os gráficos seguem com o hexadecimal de sempre, sem mudar um
// atributo. No Novo a paleta vem das variáveis CSS (app/css/visual-novo*.css):
// a cor acompanha o tema claro/escuro sem redesenhar, e nenhum hex novo
// aparece no JS. Cada ramificação abaixo pergunta `ehNovo()` na hora de
// desenhar, então trocar o visual em Ajustes vale na próxima montagem da tela.
// ---------------------------------------------------------------------------

export function ehNovo() { return document.documentElement.dataset.visual === 'novo'; }

/*
 * A cor gravada na carteira é um hex da paleta clássica (store.CORES_CARTEIRA).
 * No Novo ela vira a série equivalente; as três sem par direto caem na série
 * mais próxima, e é assim que a Agressiva (laranja) fica ameixa, como no
 * preview aprovado. Cor fora da paleta passa como veio.
 */
const SERIE_DA_CARTEIRA = {
  // Uma cor do Novo para cada cor do seletor: duas carteiras com cores
  // diferentes no Clássico não podem ficar iguais no Novo.
  '#5c6bf5': '--serie-1',
  '#4ea8f5': '--serie-2',
  '#35d6a4': '--serie-3', '#48c5c5': '--carteira-ciano',
  '#c86bf5': '--serie-4', '#f2724b': '--carteira-terracota', '#e35d8f': '--carteira-rosa',
  '#e3b341': '--serie-5',
  '#8b95f8': '--carteira-lavanda', '#2b7fb8': '--carteira-oceano', '#2f9e6b': '--carteira-floresta',
  '#a3c94a': '--carteira-lima', '#c08a4a': '--carteira-bronze', '#9e4a6b': '--carteira-vinho',
  '#d65fc4': '--carteira-magenta', '#6e7fa3': '--carteira-ardosia',
};

export function corDaCarteira(cor) {
  if (!ehNovo()) return cor;
  const serie = SERIE_DA_CARTEIRA[String(cor || '').toLowerCase()];
  return serie ? `var(${serie})` : (cor || 'var(--serie-2)');
}

/** Pinta pela propriedade de estilo: aceita var() e color-mix() em qualquer navegador. */
function pintarNovo(elemento, propriedade, cor) {
  elemento.style.setProperty(propriedade, cor);
}

// ===========================================================================
// Série temporal (patrimônio, rentabilidade comparada, drawdown)
// ===========================================================================

/**
 * @param elemento  contêiner
 * @param config    { datas, series:[{id,nome,cor,valores,area,tracejada,largura,oculta}],
 *                    altura, formatar, formatarEixo, zeroBase, aoPassar, aoClicar }
 *                  `aoClicar(i, data)`: clique ou toque num ponto da série.
 */
export function graficoTempo(elemento, config) {
  const {
    datas = [], series = [], altura = 300,
    formatar = (v) => moeda(v), formatarEixo = (v) => moedaCurta(v),
    zeroBase = false, suave = true, aoPassar = null, aoClicar = null,
    // Série diária de poucos meses repetiria "jun/26" no eixo; quem desenha semanas passa a data curta.
    formatarData = mesAno,
  } = config;

  elemento.classList.add('grafico');
  elemento.innerHTML = '';
  if (!datas.length || !series.length) {
    elemento.innerHTML = `<div class="vazio" style="padding:40px"><p>Sem dados no período.</p></div>`;
    return () => {};
  }

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const novo = ehNovo();

  const desenhar = (largura) => {
    const visiveis = series.filter((s) => !s.oculta);
    const margem = { topo: 12, direita: 14, base: 26, esquerda: 62 };
    const larguraArea = Math.max(60, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;

    let minimo = Infinity;
    let maximo = -Infinity;
    for (const s of visiveis) {
      for (const v of s.valores) {
        if (!Number.isFinite(v)) continue;
        if (v < minimo) minimo = v;
        if (v > maximo) maximo = v;
      }
    }
    if (!Number.isFinite(minimo)) { minimo = 0; maximo = 1; }
    if (zeroBase) { minimo = Math.min(0, minimo); maximo = Math.max(0, maximo); }
    const folga = (maximo - minimo) * 0.08 || Math.abs(maximo) * 0.1 || 1;
    const eixo = marcasEixo(minimo - folga * 0.4, maximo + folga, 5);

    const px = (i) => margem.esquerda + (datas.length === 1 ? larguraArea / 2 : (i / (datas.length - 1)) * larguraArea);
    const py = (v) => margem.topo + alturaArea - ((v - eixo.min) / (eixo.max - eixo.min)) * alturaArea;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);
    svg.setAttribute('width', '100%');

    const defs = document.createElementNS(NS, 'defs');
    svg.appendChild(defs);

    // Grade e eixo Y
    for (const marca of eixo.marcas) {
      const y = py(marca);
      if (y < margem.topo - 1 || y > margem.topo + alturaArea + 1) continue;
      const linha = document.createElementNS(NS, 'line');
      linha.setAttribute('x1', margem.esquerda);
      linha.setAttribute('x2', largura - margem.direita);
      linha.setAttribute('y1', y);
      linha.setAttribute('y2', y);
      linha.setAttribute('class', Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha');
      svg.appendChild(linha);

      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', margem.esquerda - 9);
      texto.setAttribute('y', y + 3.5);
      texto.setAttribute('text-anchor', 'end');
      texto.setAttribute('class', 'eixo');
      texto.textContent = formatarEixo(marca);
      svg.appendChild(texto);
    }

    // Eixo X
    const quantosRotulos = Math.max(2, Math.min(8, Math.floor(larguraArea / 74)));
    const passoRotulo = Math.max(1, Math.floor((datas.length - 1) / (quantosRotulos - 1)));
    for (let i = 0; i < datas.length; i += passoRotulo) {
      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', px(i));
      texto.setAttribute('y', altura - 8);
      texto.setAttribute('text-anchor', i === 0 ? 'start' : 'middle');
      texto.setAttribute('class', 'eixo');
      texto.textContent = formatarData(datas[i]);
      svg.appendChild(texto);
    }

    // Séries
    for (const s of visiveis) {
      const idGradiente = proximoId();
      const pontos = [];
      let caminho = '';
      let iniciou = false;

      for (let i = 0; i < datas.length; i++) {
        const v = s.valores[i];
        if (!Number.isFinite(v)) { iniciou = false; continue; }
        const x = px(i);
        const y = py(v);
        pontos.push([x, y, i]);
        caminho += `${iniciou ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
        iniciou = true;
      }
      if (!pontos.length) continue;

      if (s.area) {
        const gradiente = document.createElementNS(NS, 'linearGradient');
        gradiente.setAttribute('id', idGradiente);
        gradiente.setAttribute('x1', '0'); gradiente.setAttribute('y1', '0');
        gradiente.setAttribute('x2', '0'); gradiente.setAttribute('y2', '1');
        // No Novo o degradê vai da opacidade do tema (--serie-area) a zero, pela cor da série.
        gradiente.innerHTML = novo
          ? `<stop offset="0%" style="stop-color:${s.cor};stop-opacity:var(--serie-area,.2)"/>
             <stop offset="100%" style="stop-color:${s.cor};stop-opacity:0"/>`
          : `
          <stop offset="0%" stop-color="${s.cor}" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="${s.cor}" stop-opacity="0"/>`;
        defs.appendChild(gradiente);

        const baseY = py(Math.max(eixo.min, zeroBase ? 0 : eixo.min));
        const area = document.createElementNS(NS, 'path');
        area.setAttribute('d', `${caminho}L${pontos[pontos.length - 1][0].toFixed(2)} ${baseY}L${pontos[0][0].toFixed(2)} ${baseY}Z`);
        area.setAttribute('fill', `url(#${idGradiente})`);
        svg.appendChild(area);
      }

      const linha = document.createElementNS(NS, 'path');
      linha.setAttribute('d', caminho);
      linha.setAttribute('fill', 'none');
      linha.setAttribute('stroke', s.cor);
      linha.setAttribute('stroke-width', s.largura || 1.8);
      linha.setAttribute('stroke-linejoin', 'round');
      linha.setAttribute('stroke-linecap', 'round');
      // 'pontos' (só o Novo pede): pontilhado redondo, para a série de apoio que fica atrás.
      if (s.tracejada === 'pontos') linha.setAttribute('stroke-dasharray', '0.1 4');
      else if (s.tracejada) linha.setAttribute('stroke-dasharray', '4 4');
      if (novo) pintarNovo(linha, 'stroke', s.cor);
      if (suave) linha.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(linha);
    }

    // Cursor
    const cursor = document.createElementNS(NS, 'g');
    cursor.setAttribute('opacity', '0');
    const vertical = document.createElementNS(NS, 'line');
    vertical.setAttribute('y1', margem.topo);
    vertical.setAttribute('y2', margem.topo + alturaArea);
    vertical.setAttribute('stroke', corCss('--linha-forte', '#334'));
    vertical.setAttribute('stroke-width', '1');
    if (novo) pintarNovo(vertical, 'stroke', 'var(--linha-forte)');
    cursor.appendChild(vertical);

    const bolinhas = visiveis.map((s) => {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('r', '3.5');
      c.setAttribute('fill', corCss('--superficie', '#0d1224'));
      c.setAttribute('stroke', s.cor);
      c.setAttribute('stroke-width', '2');
      if (novo) { pintarNovo(c, 'fill', 'var(--superficie)'); pintarNovo(c, 'stroke', s.cor); }
      cursor.appendChild(c);
      return c;
    });
    svg.appendChild(cursor);

    const captura = document.createElementNS(NS, 'rect');
    captura.setAttribute('x', margem.esquerda);
    captura.setAttribute('y', margem.topo);
    captura.setAttribute('width', larguraArea);
    captura.setAttribute('height', alturaArea);
    captura.setAttribute('fill', 'transparent');
    svg.appendChild(captura);

    /*
     * A mira desliza (motion.seguidor): anda por índice fracionário, então a linha vertical,
     * as bolinhas (interpoladas entre os dois pontos vizinhos) e a dica vão juntas, suaves.
     * Os valores da dica rolam como odômetro curto. Com movimento reduzido, salta.
     */
    const noIndice = (s, fi) => {
      const a = Math.floor(fi);
      const b = Math.min(datas.length - 1, a + 1);
      const va = s.valores[a];
      const vb = s.valores[b];
      if (!Number.isFinite(va)) return Number.isFinite(vb) && fi - a > 0.5 ? vb : NaN;
      if (!Number.isFinite(vb)) return va;
      return va + (vb - va) * (fi - a);
    };
    const pintarMira = (fi) => {
      const x = px(fi);
      vertical.setAttribute('x1', x);
      vertical.setAttribute('x2', x);
      visiveis.forEach((s, indice) => {
        const v = noIndice(s, fi);
        const bolinha = bolinhas[indice];
        if (!Number.isFinite(v)) { bolinha.setAttribute('opacity', '0'); return; }
        bolinha.setAttribute('opacity', '1');
        bolinha.setAttribute('cx', x);
        bolinha.setAttribute('cy', py(v));
      });
      const caixa = svg.getBoundingClientRect();
      if (!caixa.width) return;
      const larguraDica = dica.offsetWidth || 180;
      dica.style.left = `${Math.max(4, Math.min(caixa.width - larguraDica - 4, x / (largura / caixa.width) + 14))}px`;
    };
    const mira = seguidor(pintarMira, { tau: 55 });

    const indiceDo = (ev) => {
      const caixa = svg.getBoundingClientRect();
      const x = (ev.clientX - caixa.left) * (largura / caixa.width);
      const razao = (x - margem.esquerda) / larguraArea;
      return Math.max(0, Math.min(datas.length - 1, Math.round(razao * (datas.length - 1))));
    };
    const mover = (ev) => {
      const caixa = svg.getBoundingClientRect();
      const i = indiceDo(ev);

      const aparecendo = cursor.getAttribute('opacity') !== '1';
      cursor.setAttribute('opacity', '1');

      // A dica nasce uma vez por série visível; depois só o texto de cada linha muda (e rola).
      if (Number(dica.dataset.n) !== visiveis.length || !dica.querySelector('.dica-data')) {
        dica.dataset.n = String(visiveis.length);
        dica.innerHTML = `<div class="dica-data"></div>${visiveis.map((s) => `<div class="dica-linha">
            <span class="dica-chave"><span class="dica-cor" style="background:${s.cor}"></span>${esc(s.nome)}</span>
            <b></b>
          </div>`).join('')}`;
      }
      dica.querySelector('.dica-data').textContent = fmtData(datas[i]);
      const linhas = dica.querySelectorAll('.dica-linha');
      visiveis.forEach((s, indice) => {
        const v = s.valores[i];
        const linha = linhas[indice];
        linha.hidden = !Number.isFinite(v);
        if (Number.isFinite(v)) rolarPara(linha.querySelector('b'), (s.formatar || formatar)(v));
      });
      dica.style.opacity = '1';
      dica.style.top = `${Math.max(4, (ev.clientY - caixa.top) - 20)}px`;
      mira.ir(i, { pular: aparecendo });
      aoPassar?.(i, datas[i]);
    };

    // Ponteiro, não mouse: no iPhone arrastar o dedo na horizontal percorre a série
    // e na vertical continua rolando a página (touch-action pan-y).
    captura.style.touchAction = 'pan-y';
    captura.addEventListener('pointermove', mover);
    captura.addEventListener('pointerdown', mover);
    if (aoClicar) {
      captura.style.cursor = 'pointer';
      captura.addEventListener('click', (ev) => aoClicar(indiceDo(ev), datas[indiceDo(ev)]));
    }
    captura.addEventListener('mouseleave', () => { cursor.setAttribute('opacity', '0'); dica.style.opacity = '0'; mira.soltar(); aoPassar?.(null); });
    if (novo) {
      // Toque: o cursor aparece já no pointerdown (acima) e some quando o dedo sai.
      const soltar = (ev) => {
        if (ev.pointerType === 'mouse') return;
        cursor.setAttribute('opacity', '0'); dica.style.opacity = '0'; aoPassar?.(null);
      };
      captura.addEventListener('pointerup', soltar);
      captura.addEventListener('pointercancel', soltar);
    }

    for (const anterior of elemento.querySelectorAll('svg')) anterior.remove();
    elemento.appendChild(svg);
  };

  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Rosca
// ===========================================================================

/**
 * Rosca de composição.
 *
 * Cada item é `{ nome, valor, cor }`, e `peso` é opcional: quando existe, a
 * dica mostra a participação numa segunda linha. Quando não existe, a linha
 * some. Antes ela era sempre desenhada e, para quem passava só `valor`, saía um
 * "Peso –" pendurado, que é pior que não mostrar nada. É o caso da composição
 * setorial do simulador, em que o valor já É o peso e a segunda linha seria a
 * repetição da primeira.
 */
/*
 * `aoClicar(item)`: quando passado, a fatia vira botão (clique no computador, toque
 * no celular). Quem não passa continua com a rosca só de leitura, como antes.
 */
export function rosca(elemento, { itens = [], altura = 210, formatar = moeda, centro = null, aoLer = null, aoClicar = null }) {
  if (ehNovo()) return roscaNovo(elemento, { itens, altura, formatar, centro, aoLer, aoClicar });
  elemento.classList.add('grafico');
  elemento.innerHTML = '';
  if (!itens.length) return () => {};

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const desenhar = (largura) => {
    const tamanho = Math.min(largura, altura);
    const raio = tamanho / 2 - 6;
    const espessura = raio * 0.34;
    const cx = largura / 2;
    const cy = altura / 2;
    const total = itens.reduce((soma, i) => soma + Math.abs(i.valor), 0) || 1;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);

    const externo = raio;
    const interno = raio - espessura;

    /*
     * Um trecho de anel entre dois ângulos.
     *
     * Fatia de 360 graus é o caso que quebra: o ponto final do arco coincide com
     * o inicial e o SVG não desenha nada, então uma carteira de um setor só
     * aparecia como um buraco com a legenda ao lado. Por isso a volta inteira é
     * cortada em duas metades antes de virar caminho.
     */
    const trecho = (a0, a1) => {
      const grande = a1 - a0 > Math.PI ? 1 : 0;
      const x1 = cx + externo * Math.cos(a0);
      const y1 = cy + externo * Math.sin(a0);
      const x2 = cx + externo * Math.cos(a1);
      const y2 = cy + externo * Math.sin(a1);
      const x3 = cx + interno * Math.cos(a1);
      const y3 = cy + interno * Math.sin(a1);
      const x4 = cx + interno * Math.cos(a0);
      const y4 = cy + interno * Math.sin(a0);
      return `M${x1} ${y1}A${externo} ${externo} 0 ${grande} 1 ${x2} ${y2}L${x3} ${y3}A${interno} ${interno} 0 ${grande} 0 ${x4} ${y4}Z`;
    };

    let angulo = -Math.PI / 2;
    itens.forEach((item) => {
      const fatia = (Math.abs(item.valor) / total) * Math.PI * 2;
      const fim = angulo + fatia;

      const caminho = document.createElementNS(NS, 'path');
      caminho.setAttribute('d', fatia > Math.PI * 2 - 1e-6
        ? trecho(angulo, angulo + Math.PI) + trecho(angulo + Math.PI, fim)
        : trecho(angulo, fim));
      caminho.setAttribute('fill', item.cor);
      caminho.setAttribute('stroke', corCss('--superficie', '#0d1224'));
      caminho.setAttribute('stroke-width', '1.5');
      caminho.style.transition = 'opacity 140ms';
      caminho.style.cursor = aoClicar ? 'pointer' : 'default';
      if (aoClicar) caminho.addEventListener('click', () => aoClicar(item));

      caminho.addEventListener('mouseenter', (ev) => {
        [...svg.querySelectorAll('path')].forEach((p) => { p.style.opacity = p === caminho ? '1' : '0.35'; });
        const caixa = elemento.getBoundingClientRect();
        dica.innerHTML = `<div class="dica-linha">
            <span class="dica-chave"><span class="dica-cor" style="background:${item.cor}"></span>${esc(item.nome)}</span>
            <b>${formatar(item.valor)}</b>
          </div>
          ${Number.isFinite(item.peso) ? `<div class="dica-linha"><span class="dica-chave">Peso</span><b>${pct(item.peso, 2, false)}</b></div>` : ''}`;
        dica.style.opacity = '1';
        dica.style.left = `${Math.min(caixa.width - 180, ev.clientX - caixa.left + 12)}px`;
        dica.style.top = `${ev.clientY - caixa.top - 10}px`;
      });
      caminho.addEventListener('mouseleave', () => {
        [...svg.querySelectorAll('path')].forEach((p) => { p.style.opacity = '1'; });
        dica.style.opacity = '0';
      });

      svg.appendChild(caminho);
      angulo = fim;
    });

    if (centro) {
      const rotulo = document.createElementNS(NS, 'text');
      rotulo.setAttribute('x', cx);
      rotulo.setAttribute('y', cy - 4);
      rotulo.setAttribute('text-anchor', 'middle');
      rotulo.setAttribute('fill', corCss('--txt', '#e9edfa'));
      rotulo.setAttribute('style', 'font-family:var(--mono);font-size:15px;font-weight:500');
      rotulo.textContent = centro.valor;
      svg.appendChild(rotulo);

      const sub = document.createElementNS(NS, 'text');
      sub.setAttribute('x', cx);
      sub.setAttribute('y', cy + 12);
      sub.setAttribute('text-anchor', 'middle');
      sub.setAttribute('fill', corCss('--txt-3', '#5e6889'));
      sub.setAttribute('style', 'font-size:10px;letter-spacing:0.1em;text-transform:uppercase');
      sub.textContent = centro.rotulo;
      svg.appendChild(sub);
    }

    elemento.querySelector('svg')?.remove();
    elemento.appendChild(svg);
  };

  return observarTamanho(elemento, desenhar);
}

/*
 * Rosca do visual novo.
 *
 * A leitura mora no centro, não numa dica flutuante: passar o mouse ou
 * encostar o dedo numa fatia troca o total pelo valor dela e o rótulo pelo
 * nome e o peso; soltar devolve o total. A fatia é lida já no pointerdown,
 * para o toque ter resposta no instante em que encosta, e o arrasto com o
 * dedo percorre as fatias. `aoLer(item | null)` avisa quem desenha uma lista
 * ao lado, para acender a linha correspondente.
 */
function roscaNovo(elemento, { itens, altura, formatar, centro, aoLer, aoClicar = null }) {
  elemento.classList.add('grafico', 'rosca-novo');
  elemento.innerHTML = '';
  if (!itens.length) return () => {};

  const miolo = document.createElement('div');
  miolo.className = 'rosca-centro';
  miolo.innerHTML = '<b class="rosca-centro-valor"></b><span class="rosca-centro-rotulo"></span>';
  elemento.appendChild(miolo);
  const valorCentro = miolo.firstElementChild;
  const rotuloCentro = miolo.lastElementChild;

  const total = itens.reduce((soma, i) => soma + Math.abs(i.valor), 0) || 1;
  let angulos = [];
  let caminhos = [];
  let lida = null;
  let pressionado = false;
  let svg = null;
  let geometria = { cx: 0, cy: 0, externo: 0, interno: 0 };

  const centroPadrao = () => {
    valorCentro.textContent = centro?.valor ?? '';
    rotuloCentro.textContent = centro?.rotulo ?? '';
  };

  const ler = (k) => {
    if (k === lida) return;
    lida = k;
    caminhos.forEach((c, j) => { c.style.opacity = k === null || j === k ? '' : '0.35'; });
    if (k === null) { centroPadrao(); aoLer?.(null); return; }
    const item = itens[k];
    const peso = Number.isFinite(item.peso) ? item.peso : Math.abs(item.valor) / total;
    valorCentro.textContent = item.texto ?? formatar(item.valor);
    rotuloCentro.textContent = `${item.nome} · ${pct(peso, 1, false)}`;
    aoLer?.(item);
  };

  const fatiaEm = (ev) => {
    if (!svg) return null;
    const caixa = svg.getBoundingClientRect();
    const escala = (Number(svg.getAttribute('width')) || caixa.width) / (caixa.width || 1);
    const x = (ev.clientX - caixa.left) * escala - geometria.cx;
    const y = (ev.clientY - caixa.top) * escala - geometria.cy;
    const d = Math.hypot(x, y);
    if (d > geometria.externo + 3 || d < geometria.interno - 3) return null;
    let a = Math.atan2(y, x) + Math.PI / 2;
    if (a < 0) a += Math.PI * 2;
    const k = angulos.findIndex((g) => a >= g.a0 && a < g.a1);
    return k < 0 ? null : k;
  };

  const desenhar = (largura) => {
    const tamanho = Math.min(largura, altura);
    const externo = tamanho / 2 - 2;
    const interno = externo * 0.64;
    const cx = tamanho / 2;
    const cy = tamanho / 2;
    geometria = { cx, cy, externo, interno };

    const novoSvg = document.createElementNS(NS, 'svg');
    novoSvg.setAttribute('viewBox', `0 0 ${tamanho} ${tamanho}`);
    novoSvg.setAttribute('width', tamanho);
    novoSvg.setAttribute('height', tamanho);

    const trecho = (a0, a1) => {
      const grande = a1 - a0 > Math.PI ? 1 : 0;
      const p = (r, a) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
      return `M${p(externo, a0)}A${externo} ${externo} 0 ${grande} 1 ${p(externo, a1)}L${p(interno, a1)}A${interno} ${interno} 0 ${grande} 0 ${p(interno, a0)}Z`;
    };

    angulos = [];
    caminhos = [];
    let acumulado = 0;
    itens.forEach((item) => {
      const fatia = (Math.abs(item.valor) / total) * Math.PI * 2;
      const a0 = acumulado;
      const a1 = acumulado + fatia;
      acumulado = a1;
      angulos.push({ a0, a1 });
      const inicio = a0 - Math.PI / 2;
      const fim = a1 - Math.PI / 2;
      const caminho = document.createElementNS(NS, 'path');
      caminho.setAttribute('d', fatia > Math.PI * 2 - 1e-6
        ? trecho(inicio, inicio + Math.PI) + trecho(inicio + Math.PI, fim)
        : trecho(inicio, fim));
      pintarNovo(caminho, 'fill', item.cor);
      pintarNovo(caminho, 'stroke', 'var(--superficie)');
      caminho.setAttribute('stroke-width', '1');
      caminho.style.transition = 'opacity 140ms';
      novoSvg.appendChild(caminho);
      caminhos.push(caminho);
    });

    elemento.style.width = `${tamanho}px`;
    elemento.style.height = `${tamanho}px`;
    svg?.remove();
    svg = novoSvg;
    elemento.insertBefore(svg, miolo);
    const anterior = lida;
    lida = undefined;
    ler(anterior ?? null);
  };

  elemento.style.touchAction = 'pan-y';
  elemento.addEventListener('pointerdown', (ev) => { pressionado = true; ler(fatiaEm(ev)); });
  elemento.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' || pressionado) ler(fatiaEm(ev)); });
  elemento.addEventListener('pointerup', (ev) => {
    pressionado = false;
    // Toque e clique na mesma fatia em que começou abrem o detalhe, se houver.
    const k = fatiaEm(ev);
    if (aoClicar && k !== null && itens[k]) aoClicar(itens[k]);
    if (ev.pointerType !== 'mouse') ler(null);
  });
  if (aoClicar) elemento.style.cursor = 'pointer';
  elemento.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') ler(null); });
  elemento.addEventListener('pointercancel', () => { pressionado = false; ler(null); });

  centroPadrao();
  // O tamanho vem da caixa de quem contém a rosca: a própria caixa ganha largura fixa ao desenhar.
  const medida = elemento.parentElement || elemento;
  let largura = 0;
  const observador = new ResizeObserver(() => {
    const nova = Math.min(medida.clientWidth, altura);
    if (Math.abs(nova - largura) < 2 || nova < 40) return;
    largura = nova;
    desenhar(nova);
  });
  observador.observe(medida);
  largura = Math.min(medida.clientWidth || altura, altura);
  if (largura > 40) desenhar(largura);
  return () => observador.disconnect();
}

// ===========================================================================
// Treemap
// ===========================================================================

function esquadrinhar(itens, x, y, largura, altura, saida = []) {
  if (!itens.length) return saida;
  if (itens.length === 1) {
    saida.push({ ...itens[0], x, y, largura, altura });
    return saida;
  }

  const total = itens.reduce((soma, i) => soma + i.valor, 0);
  let acumulado = 0;
  let corte = 0;
  for (let i = 0; i < itens.length; i++) {
    acumulado += itens[i].valor;
    if (acumulado >= total / 2) { corte = i + 1; break; }
  }
  corte = Math.max(1, Math.min(itens.length - 1, corte));

  const primeiroGrupo = itens.slice(0, corte);
  const segundoGrupo = itens.slice(corte);
  const somaPrimeiro = primeiroGrupo.reduce((soma, i) => soma + i.valor, 0);
  const fracao = total > 0 ? somaPrimeiro / total : 0.5;

  if (largura >= altura) {
    const larguraA = largura * fracao;
    esquadrinhar(primeiroGrupo, x, y, larguraA, altura, saida);
    esquadrinhar(segundoGrupo, x + larguraA, y, largura - larguraA, altura, saida);
  } else {
    const alturaA = altura * fracao;
    esquadrinhar(primeiroGrupo, x, y, largura, alturaA, saida);
    esquadrinhar(segundoGrupo, x, y + alturaA, largura, altura - alturaA, saida);
  }
  return saida;
}

export function treemap(elemento, { itens = [], altura = 280, agrupar = true }) {
  if (ehNovo()) return treemapNovo(elemento, { itens, altura, agrupar });
  elemento.classList.add('grafico');
  elemento.innerHTML = '';
  if (!itens.length) return () => {};

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const desenhar = (largura) => {
    const ordenados = [...itens].filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor);
    const caixas = esquadrinhar(ordenados, 0, 0, largura, altura);

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);

    for (const caixa of caixas) {
      const grupo = document.createElementNS(NS, 'g');
      const retangulo = document.createElementNS(NS, 'rect');
      retangulo.setAttribute('x', caixa.x + 1);
      retangulo.setAttribute('y', caixa.y + 1);
      retangulo.setAttribute('width', Math.max(0, caixa.largura - 2));
      retangulo.setAttribute('height', Math.max(0, caixa.altura - 2));
      retangulo.setAttribute('rx', '4');
      retangulo.setAttribute('fill', caixa.cor);
      retangulo.setAttribute('fill-opacity', '0.85');
      retangulo.style.transition = 'fill-opacity 140ms';
      grupo.appendChild(retangulo);

      if (caixa.largura > 54 && caixa.altura > 30) {
        const nome = document.createElementNS(NS, 'text');
        nome.setAttribute('x', caixa.x + 9);
        nome.setAttribute('y', caixa.y + 20);
        nome.setAttribute('fill', '#fff');
        nome.setAttribute('style', 'font-family:var(--mono);font-size:11.5px;font-weight:600;pointer-events:none');
        nome.textContent = caixa.nome;
        grupo.appendChild(nome);

        if (caixa.altura > 46) {
          const valor = document.createElementNS(NS, 'text');
          valor.setAttribute('x', caixa.x + 9);
          valor.setAttribute('y', caixa.y + 35);
          valor.setAttribute('fill', 'rgba(255,255,255,0.78)');
          valor.setAttribute('style', 'font-family:var(--mono);font-size:10.5px;pointer-events:none');
          valor.textContent = moedaCurta(caixa.valor);
          grupo.appendChild(valor);
        }
      }

      grupo.addEventListener('mouseenter', (ev) => {
        retangulo.setAttribute('fill-opacity', '1');
        const area = elemento.getBoundingClientRect();
        dica.innerHTML = `<div class="dica-linha"><span class="dica-chave">
            <span class="dica-cor" style="background:${caixa.cor}"></span>${esc(caixa.nome)}</span><b>${moeda(caixa.valor)}</b></div>
          <div class="dica-linha"><span class="dica-chave">Peso</span><b>${pct(caixa.peso ?? 0, 2, false)}</b></div>
          ${Number.isFinite(caixa.extra) ? `<div class="dica-linha"><span class="dica-chave">Resultado</span><b>${pct(caixa.extra)}</b></div>` : ''}`;
        dica.style.opacity = '1';
        dica.style.left = `${Math.min(area.width - 180, ev.clientX - area.left + 12)}px`;
        dica.style.top = `${ev.clientY - area.top - 10}px`;
      });
      grupo.addEventListener('mouseleave', () => { retangulo.setAttribute('fill-opacity', '0.85'); dica.style.opacity = '0'; });

      svg.appendChild(grupo);
    }

    elemento.querySelector('svg')?.remove();
    elemento.appendChild(svg);
  };

  return observarTamanho(elemento, desenhar);
}

/*
 * Mapa de blocos do visual novo.
 *
 * Com `grupo` nos itens (o setor, na alocação do Resumo), o espaço é dividido
 * primeiro entre os grupos e depois entre os ativos de cada um, então o setor
 * aparece como uma região contígua em vez de peças espalhadas. A cor vem
 * pronta (var() ou color-mix() dos tokens) e vai por estilo; o rótulo usa a
 * tinta do texto, porque as peças são tons misturados à superfície do cartão.
 * A dica aparece já no pointerdown, para o toque ter resposta.
 */
function treemapNovo(elemento, { itens, altura, agrupar = true }) {
  elemento.classList.add('grafico', 'treemap-novo');
  elemento.innerHTML = '';
  if (!itens.length) return () => {};

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const esconder = () => {
    dica.style.opacity = '0';
    for (const r of elemento.querySelectorAll('rect[data-aceso]')) { r.removeAttribute('data-aceso'); r.style.filter = ''; }
  };

  const desenhar = (largura) => {
    const positivos = itens.filter((i) => i.valor > 0);
    // `agrupar: false` mantém o setor só na dica e ordena tudo pelo valor, do maior para o menor.
    const temGrupo = agrupar && positivos.some((i) => i.grupo);
    let caixas;
    if (temGrupo) {
      const grupos = new Map();
      for (const item of positivos) {
        const chave = item.grupo || '';
        if (!grupos.has(chave)) grupos.set(chave, { valor: 0, itens: [] });
        const g = grupos.get(chave);
        g.valor += item.valor;
        g.itens.push(item);
      }
      const ordemGrupos = [...grupos.values()].sort((a, b) => b.valor - a.valor);
      caixas = [];
      for (const g of esquadrinhar(ordemGrupos, 0, 0, largura, altura)) {
        esquadrinhar([...g.itens].sort((a, b) => b.valor - a.valor), g.x, g.y, g.largura, g.altura, caixas);
      }
    } else {
      caixas = esquadrinhar([...positivos].sort((a, b) => b.valor - a.valor), 0, 0, largura, altura);
    }

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);

    for (const caixa of caixas) {
      const grupo = document.createElementNS(NS, 'g');
      const retangulo = document.createElementNS(NS, 'rect');
      retangulo.setAttribute('x', caixa.x + 1.5);
      retangulo.setAttribute('y', caixa.y + 1.5);
      retangulo.setAttribute('width', Math.max(0, caixa.largura - 3));
      retangulo.setAttribute('height', Math.max(0, caixa.altura - 3));
      retangulo.setAttribute('rx', '6');
      pintarNovo(retangulo, 'fill', caixa.cor);
      retangulo.style.transition = 'filter 140ms';
      grupo.appendChild(retangulo);

      if (caixa.largura > 54 && caixa.altura > 30) {
        const nome = document.createElementNS(NS, 'text');
        nome.setAttribute('x', caixa.x + 10);
        nome.setAttribute('y', caixa.y + 21);
        nome.setAttribute('class', 'treemap-nome');
        nome.textContent = caixa.nome;
        grupo.appendChild(nome);

        if (caixa.altura > 48) {
          const valor = document.createElementNS(NS, 'text');
          valor.setAttribute('x', caixa.x + 10);
          valor.setAttribute('y', caixa.y + 37);
          valor.setAttribute('class', 'treemap-valor');
          valor.textContent = moedaCurta(caixa.valor);
          grupo.appendChild(valor);
        }
      }

      const mostrar = (ev) => {
        esconder();
        retangulo.setAttribute('data-aceso', '');
        retangulo.style.filter = 'brightness(1.12)';
        const area = elemento.getBoundingClientRect();
        dica.innerHTML = `<div class="dica-data">${esc(caixa.nome)}${caixa.grupo ? ` · ${esc(caixa.grupo)}` : ''}</div>
          <div class="dica-linha"><span class="dica-chave">Valor</span><b>${moeda(caixa.valor)}</b></div>
          <div class="dica-linha"><span class="dica-chave">Peso</span><b>${pct(caixa.peso ?? 0, 2, false)}</b></div>
          ${Number.isFinite(caixa.extra) ? `<div class="dica-linha"><span class="dica-chave">Resultado</span><b>${pct(caixa.extra)}</b></div>` : ''}`;
        dica.style.opacity = '1';
        const larguraDica = dica.offsetWidth || 180;
        dica.style.left = `${Math.max(4, Math.min(area.width - larguraDica - 4, ev.clientX - area.left + 12))}px`;
        dica.style.top = `${Math.max(4, ev.clientY - area.top - 10)}px`;
      };
      grupo.addEventListener('pointerdown', mostrar);
      grupo.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse') mostrar(ev); });
      grupo.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') esconder(); });

      svg.appendChild(grupo);
    }

    elemento.querySelector('svg')?.remove();
    elemento.appendChild(svg);
  };

  // Toque fora do mapa fecha a dica aberta pelo dedo.
  const fora = (ev) => { if (!elemento.contains(ev.target)) esconder(); };
  document.addEventListener('pointerdown', fora);
  const parar = observarTamanho(elemento, desenhar);
  return () => { parar(); document.removeEventListener('pointerdown', fora); };
}

// ===========================================================================
// Barras (proventos por mês)
// ===========================================================================

export function barras(elemento, { itens = [], altura = 220, cor = '#e3b341', formatar = moeda,
  formatarEixo = moedaCurta, rotuloX = (i) => i.rotulo, rotularTodos = false }) {
  elemento.classList.add('grafico');
  elemento.innerHTML = '';
  if (!itens.length) return () => {};

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const desenhar = (largura) => {
    const margem = { topo: 10, direita: 8, base: 24, esquerda: 58 };
    const larguraArea = Math.max(40, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;
    const maximo = Math.max(...itens.map((i) => i.valor), 0);
    const minimo = Math.min(...itens.map((i) => i.valor), 0);
    const eixo = marcasEixo(minimo, maximo * 1.08, 4);

    const py = (v) => margem.topo + alturaArea - ((v - eixo.min) / (eixo.max - eixo.min)) * alturaArea;
    const larguraBarra = Math.max(2, (larguraArea / itens.length) * 0.66);
    const passo = larguraArea / itens.length;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);

    for (const marca of eixo.marcas) {
      const y = py(marca);
      const linha = document.createElementNS(NS, 'line');
      linha.setAttribute('x1', margem.esquerda);
      linha.setAttribute('x2', largura - margem.direita);
      linha.setAttribute('y1', y); linha.setAttribute('y2', y);
      linha.setAttribute('class', Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha');
      svg.appendChild(linha);

      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', margem.esquerda - 8);
      texto.setAttribute('y', y + 3.5);
      texto.setAttribute('text-anchor', 'end');
      texto.setAttribute('class', 'eixo');
      texto.textContent = formatarEixo(marca);
      svg.appendChild(texto);
    }

    const base = py(0);
    itens.forEach((item, i) => {
      const x = margem.esquerda + i * passo + (passo - larguraBarra) / 2;
      const y = py(item.valor);

      // Uma barra só, ou empilhada por natureza quando o item traz partes.
      const partes = item.partes?.length
        ? item.partes.filter((p) => p.valor > 0)
        : [{ nome: '', cor: item.cor || cor, valor: item.valor }];

      const grupo = document.createElementNS(NS, 'g');
      let acumulado = 0;
      partes.forEach((parte, indice) => {
        const topo = py(acumulado + parte.valor);
        const pe = py(acumulado);
        const pedaco = document.createElementNS(NS, 'rect');
        pedaco.setAttribute('x', x);
        pedaco.setAttribute('y', Math.min(topo, pe));
        pedaco.setAttribute('width', larguraBarra);
        pedaco.setAttribute('height', Math.max(1.2, Math.abs(pe - topo)));
        if (indice === partes.length - 1) pedaco.setAttribute('rx', Math.min(3, larguraBarra / 2));
        pedaco.setAttribute('fill', parte.cor);
        pedaco.setAttribute('fill-opacity', '0.85');
        pedaco.style.transition = 'fill-opacity 140ms';
        grupo.appendChild(pedaco);
        acumulado += parte.valor;
      });

      const acender = (ev) => {
        for (const r of grupo.children) r.setAttribute('fill-opacity', '1');
        const area = elemento.getBoundingClientRect();
        dica.innerHTML = `<div class="dica-data">${esc(item.rotuloLongo || item.rotulo)}</div>
          ${partes.filter((p) => p.nome).map((p) => `
            <div class="dica-linha"><span class="dica-chave">
              <span class="dica-cor" style="background:${p.cor}"></span>${esc(p.nome)}</span>
              <b>${formatar(p.valor)}</b></div>`).join('')}
          <div class="dica-linha" style="border-top:1px solid var(--linha-suave);margin-top:4px;padding-top:5px">
            <span class="dica-chave">Total</span><b>${formatar(item.valor)}</b></div>`;
        dica.style.opacity = '1';
        dica.style.left = `${Math.min(area.width - 180, x + larguraBarra / 2)}px`;
        dica.style.top = `${Math.max(2, y - 70)}px`;
      };
      grupo.addEventListener('mouseenter', acender);
      // Novo: o toque acende a barra já no pointerdown.
      if (ehNovo()) grupo.addEventListener('pointerdown', acender);
      grupo.addEventListener('mouseleave', () => {
        for (const r of grupo.children) r.setAttribute('fill-opacity', '0.85');
        dica.style.opacity = '0';
      });
      svg.appendChild(grupo);
    });

    // O teto de 12 rótulos existe para eixo de datas, onde mostrar um a cada
    // três meses basta. Num eixo de papéis cada barra precisa do próprio nome,
    // senão a maioria fica sem identificação.
    const quantos = rotularTodos
      ? itens.length
      : Math.max(2, Math.min(12, Math.floor(larguraArea / 52)));
    const passoRotulo = Math.max(1, Math.ceil(itens.length / quantos));
    itens.forEach((item, i) => {
      if (i % passoRotulo !== 0 && i !== itens.length - 1) return;
      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', margem.esquerda + i * passo + passo / 2);
      texto.setAttribute('y', altura - 7);
      texto.setAttribute('text-anchor', 'middle');
      texto.setAttribute('class', 'eixo');
      texto.textContent = rotuloX(item);
      svg.appendChild(texto);
    });

    elemento.querySelector('svg')?.remove();
    elemento.appendChild(svg);
  };

  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Dispersão risco x retorno
// ===========================================================================

export function dispersao(elemento, { pontos = [], altura = 300 }) {
  elemento.classList.add('grafico');
  elemento.innerHTML = '';
  if (!pontos.length) return () => {};

  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);

  const desenhar = (largura) => {
    const margem = { topo: 14, direita: 16, base: 34, esquerda: 54 };
    const larguraArea = Math.max(40, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;

    const eixoX = marcasEixo(0, Math.max(...pontos.map((p) => p.x)) * 1.1, 5);
    const eixoY = marcasEixo(Math.min(0, ...pontos.map((p) => p.y)), Math.max(...pontos.map((p) => p.y)) * 1.1, 5);

    const px = (v) => margem.esquerda + ((v - eixoX.min) / (eixoX.max - eixoX.min)) * larguraArea;
    const py = (v) => margem.topo + alturaArea - ((v - eixoY.min) / (eixoY.max - eixoY.min)) * alturaArea;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
    svg.setAttribute('height', altura);

    for (const marca of eixoY.marcas) {
      const y = py(marca);
      const linha = document.createElementNS(NS, 'line');
      linha.setAttribute('x1', margem.esquerda); linha.setAttribute('x2', largura - margem.direita);
      linha.setAttribute('y1', y); linha.setAttribute('y2', y);
      linha.setAttribute('class', Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha');
      svg.appendChild(linha);
      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', margem.esquerda - 8); texto.setAttribute('y', y + 3.5);
      texto.setAttribute('text-anchor', 'end'); texto.setAttribute('class', 'eixo');
      texto.textContent = pct(marca, 0, false);
      svg.appendChild(texto);
    }

    for (const marca of eixoX.marcas) {
      const x = px(marca);
      const texto = document.createElementNS(NS, 'text');
      texto.setAttribute('x', x); texto.setAttribute('y', altura - 16);
      texto.setAttribute('text-anchor', 'middle'); texto.setAttribute('class', 'eixo');
      texto.textContent = pct(marca, 0, false);
      svg.appendChild(texto);
    }

    const legendaX = document.createElementNS(NS, 'text');
    legendaX.setAttribute('x', margem.esquerda + larguraArea / 2);
    legendaX.setAttribute('y', altura - 2);
    legendaX.setAttribute('text-anchor', 'middle');
    legendaX.setAttribute('class', 'eixo');
    legendaX.textContent = 'volatilidade anualizada';
    svg.appendChild(legendaX);

    for (const ponto of pontos) {
      const grupo = document.createElementNS(NS, 'g');
      const forma = document.createElementNS(NS, ponto.destaque ? 'rect' : 'circle');
      if (ponto.destaque) {
        forma.setAttribute('x', px(ponto.x) - 6); forma.setAttribute('y', py(ponto.y) - 6);
        forma.setAttribute('width', 12); forma.setAttribute('height', 12);
        forma.setAttribute('transform', `rotate(45 ${px(ponto.x)} ${py(ponto.y)})`);
      } else {
        forma.setAttribute('cx', px(ponto.x)); forma.setAttribute('cy', py(ponto.y));
        forma.setAttribute('r', 5);
      }
      forma.setAttribute('fill', ponto.cor);
      forma.setAttribute('stroke', corCss('--superficie', '#0d1224'));
      forma.setAttribute('stroke-width', '1.5');
      grupo.appendChild(forma);

      const acender = (ev) => {
        const area = elemento.getBoundingClientRect();
        dica.innerHTML = `<div class="dica-data">${esc(ponto.nome)}</div>
          <div class="dica-linha"><span class="dica-chave">Retorno</span><b>${pct(ponto.y)}</b></div>
          <div class="dica-linha"><span class="dica-chave">Volatilidade</span><b>${pct(ponto.x, 1, false)}</b></div>`;
        dica.style.opacity = '1';
        dica.style.left = `${Math.min(area.width - 180, ev.clientX - area.left + 12)}px`;
        dica.style.top = `${ev.clientY - area.top - 10}px`;
      };
      grupo.addEventListener('mouseenter', acender);
      if (ehNovo()) grupo.addEventListener('pointerdown', acender);
      grupo.addEventListener('mouseleave', () => { dica.style.opacity = '0'; });
      svg.appendChild(grupo);
    }

    elemento.querySelector('svg')?.remove();
    elemento.appendChild(svg);
  };

  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Faísca (miniatura no cartão de carteira)
// ===========================================================================

export function faisca(valores, { largura = 220, altura = 34, cor = '#5c6bf5' } = {}) {
  const limpos = valores.filter(Number.isFinite);
  if (limpos.length < 2) return '';
  const minimo = Math.min(...limpos);
  const maximo = Math.max(...limpos);
  const amplitude = maximo - minimo || 1;
  const id = proximoId();

  const pontos = limpos.map((v, i) => {
    const x = (i / (limpos.length - 1)) * largura;
    const y = altura - 2 - ((v - minimo) / amplitude) * (altura - 4);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });

  const positivo = limpos[limpos.length - 1] >= limpos[0];
  const corFinal = positivo ? cor : 'var(--baixa)';

  /*
   * Novo: a faísca é a identidade da carteira no cartão, na cor dela sempre
   * (o sinal do retorno já está no número ao lado), com a área na opacidade
   * do tema.
   */
  if (ehNovo()) {
    return `<svg class="faisca" viewBox="0 0 ${largura} ${altura}" preserveAspectRatio="none" width="100%">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" style="stop-color:${cor};stop-opacity:var(--serie-area,.2)"/>
      <stop offset="100%" style="stop-color:${cor};stop-opacity:0"/>
    </linearGradient></defs>
    <path d="M${pontos.join('L')}L${largura} ${altura}L0 ${altura}Z" style="fill:url(#${id})"/>
    <path d="M${pontos.join('L')}" style="fill:none;stroke:${cor}" stroke-width="1.5"
          stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg>`;
  }

  return `<svg class="faisca" viewBox="0 0 ${largura} ${altura}" preserveAspectRatio="none" width="100%">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${corFinal}" stop-opacity="0.3"/>
      <stop offset="100%" stop-color="${corFinal}" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="M${pontos.join('L')}L${largura} ${altura}L0 ${altura}Z" fill="url(#${id})"/>
    <path d="M${pontos.join('L')}" fill="none" stroke="${corFinal}" stroke-width="1.6"
          stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

// ===========================================================================
// Tabela de retornos mensais
// ===========================================================================

export function tabelaMensal(mensais, { benchmark = null, rotuloBenchmark = '' } = {}) {
  if (!mensais.length) return '<div class="vazio"><p>Sem meses fechados ainda.</p></div>';

  const porAno = new Map();
  const parciais = new Set();
  for (const { mes, retorno, parcial } of mensais) {
    const [ano, numero] = mes.split('-');
    if (!porAno.has(ano)) porAno.set(ano, new Array(12).fill(null));
    porAno.get(ano)[Number(numero) - 1] = retorno;
    // Mês ainda aberto: o rebalanceamento seguinte não aconteceu.
    if (parcial) parciais.add(mes);
  }

  const benchPorAno = new Map();
  if (benchmark) {
    for (const { mes, retorno } of benchmark) {
      const [ano, numero] = mes.split('-');
      if (!benchPorAno.has(ano)) benchPorAno.set(ano, new Array(12).fill(null));
      benchPorAno.get(ano)[Number(numero) - 1] = retorno;
    }
  }

  const extremo = Math.max(...mensais.map((m) => Math.abs(m.retorno)), 0.01);
  const cabecalho = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  const novo = ehNovo();

  /*
   * Novo: cinco degraus por sinal, fundo e texto dos tokens --heat-* (texto
   * com contraste de 4,5:1 em cada degrau, nos dois temas). O degrau é a
   * distância a zero em quintos do maior mês da tabela.
   */
  const degrau = (valor) => {
    if (!Number.isFinite(valor)) return null;
    if (valor === 0) return 'zero';
    const d = Math.min(5, Math.max(1, Math.ceil((5 * Math.abs(valor)) / extremo - 1e-9)));
    return `${valor > 0 ? 'a' : 'b'}${d}`;
  };

  const cor = (valor) => {
    if (!Number.isFinite(valor)) return '';
    if (novo) {
      const d = degrau(valor);
      return `background:var(--heat-${d});color:var(--heat-${d}-txt)`;
    }
    const intensidade = Math.min(1, Math.abs(valor) / extremo) * 0.75 + 0.08;
    return valor >= 0
      ? `background:rgba(53,214,164,${intensidade.toFixed(3)});color:${intensidade > 0.45 ? '#04120d' : 'var(--alta)'}`
      : `background:rgba(255,107,122,${intensidade.toFixed(3)});color:${intensidade > 0.45 ? '#1a0508' : 'var(--baixa)'}`;
  };

  /**
   * O mês do benchmark vai dentro da própria célula, embaixo do número da
   * carteira. Coluna separada dobraria a largura da tabela; linha separada
   * afastaria os dois números que existem justamente para serem comparados.
   * Herda a cor do fundo com opacidade, porque a célula clara e a escura
   * precisam das duas leituras.
   */
  const linhaDoBench = (ano, i) => {
    if (!benchmark) return '';
    const v = benchPorAno.get(ano)?.[i];
    return Number.isFinite(v) ? `<small>${pct(v, 1, false)}</small>` : '<small>&nbsp;</small>';
  };

  let corpo = '';
  for (const [ano, meses] of [...porAno.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
    const total = meses.filter(Number.isFinite).reduce((f, r) => f * (1 + r), 1) - 1;
    const totalBench = benchPorAno.has(ano)
      ? benchPorAno.get(ano).filter(Number.isFinite).reduce((f, r) => f * (1 + r), 1) - 1
      : null;

    corpo += `<tr>
      <td>${ano}</td>
      ${meses.map((v, i) => Number.isFinite(v)
        ? `<td><button class="celula clicavel${parciais.has(`${ano}-${String(i + 1).padStart(2, '0')}`) ? ' em-curso' : ''}" data-mes="${ano}-${String(i + 1).padStart(2, '0')}" style="${cor(v)}" title="${parciais.has(`${ano}-${String(i + 1).padStart(2, '0')}`) ? 'Mês em curso: o próximo rebalanceamento ainda não aconteceu' : 'Ver de onde veio este número'}">${pct(v, 1, false)}${linhaDoBench(ano, i)}</button></td>`
        : `<td><div class="celula" style="color:var(--txt-3)">–${linhaDoBench(ano, i)}</div></td>`).join('')}
      <td class="ano-total ${total >= 0 ? 'alta' : 'baixa'}">${pct(total, 1)}</td>
      ${benchmark ? `<td class="mudo-2">${totalBench === null ? '–' : pct(totalBench, 1, false)}</td>` : ''}
    </tr>`;
  }

  return `<div class="tabela-envolve"><table class="meses">
    <thead><tr>
      <th>Ano</th>
      ${cabecalho.map((m) => `<th>${m}</th>`).join('')}
      <th class="ano-total">Ano</th>
      ${benchmark ? `<th>${esc(rotuloBenchmark)}</th>` : ''}
    </tr></thead>
    <tbody>${corpo}</tbody>
  </table></div>${novo ? `<div class="meses-escala" aria-hidden="true"><span>−</span>${
    ['b5', 'b4', 'b3', 'b2', 'b1', 'a1', 'a2', 'a3', 'a4', 'a5'].map((d) => `<i style="background:var(--heat-${d})"></i>`).join('')
  }<span>+</span></div>` : ''}`;
}
