// Gráficos da plataforma de ações, em SVG escrito à mão.
//
// Mesmo padrão de app/js/charts.js: o contêiner ganha a classe `grafico`,
// redesenha no resize (ResizeObserver), mostra a dica no hover e devolve a
// função de limpeza. A diferença é de onde vem a cor: aqui ela é aplicada por
// `style` e por classe CSS, nunca por atributo com hexadecimal fixo. Cor
// escrita no atributo não acompanha a troca de tema, e foi assim que a linha
// de preço da tela antiga ficou branca sobre o fundo branco do tema claro.
//
// Nada aqui calcula indicador: os gráficos recebem números prontos.

import { esc } from '../ui.js';
import { moeda, moedaCurta, numero } from '../fmt.js';

const NS = 'http://www.w3.org/2000/svg';
const fin = Number.isFinite;

// ===========================================================================
// Cores
// ===========================================================================

/*
 * Paleta de séries por variável do tema. `var(--x)` funciona em `style` e em
 * `background` da dica, então a mesma série muda de tom quando o tema muda.
 * A primeira é a do papel em foco; as outras seguem a ordem do espectro do
 * prisma, que é a mesma dos gráficos do resto do painel.
 */
export const PALETA = [
  'var(--brand-vivo)',
  'var(--acento)',
  'var(--alta)',
  'var(--ouro)',
  'var(--baixa)',
  'var(--txt-2)',
];

/*
 * Visual novo: as séries saem da paleta de gráficos da identidade (SPEC 4.4),
 * na ordem tinta, azul, petróleo, ameixa, oliva e grafite. As cores que as
 * abas pedem pelo nome do tema (`var(--acento)`, `var(--ouro)`...) viram a
 * série equivalente, para nenhum gráfico da área usar cor de sinal como série.
 * No Clássico nada muda.
 */
const PALETA_NOVA = ['var(--serie-1)', 'var(--serie-2)', 'var(--serie-3)', 'var(--serie-4)', 'var(--serie-5)', 'var(--serie-6)'];
const SERIE_NOVA = {
  'var(--brand-vivo)': 'var(--serie-1)',
  'var(--acento)': 'var(--serie-2)',
  'var(--alta)': 'var(--serie-3)',
  'var(--ouro)': 'var(--serie-4)',
  'var(--txt-2)': 'var(--serie-6)',
  'var(--txt-3)': 'var(--serie-6)',
};

export function visualNovo() {
  return typeof document !== 'undefined' && document.documentElement.dataset.visual === 'novo';
}

/** Paleta de séries do visual em uso. */
export function paleta() {
  return visualNovo() ? PALETA_NOVA : PALETA;
}

/** Cor de uma série no visual em uso: no Novo, a série da identidade equivalente. */
export function corDaSerie(cor) {
  return visualNovo() ? (SERIE_NOVA[cor] || cor) : cor;
}

/**
 * Valor resolvido de uma variável do tema, para quem precisa de cor literal
 * (o `graficoTempo` de charts.js grava a cor em atributo). O main.js redesenha
 * a tela na troca de tema, então a cor resolvida acompanha.
 */
export function corDoTema(variavel, alternativa = '#7b86ad') {
  try {
    const valor = getComputedStyle(document.documentElement).getPropertyValue(variavel).trim();
    return valor || alternativa;
  } catch {
    return alternativa;
  }
}

// ===========================================================================
// Utilitários (os mesmos de charts.js, que não os exporta)
// ===========================================================================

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
  if (!fin(minimo) || !fin(maximo)) return { marcas: [0, 1], min: 0, max: 1 };
  if (Math.abs(maximo - minimo) < 1e-12) {
    const centro = maximo || 1;
    const a = Math.min(centro * 0.9, centro * 1.1);
    const b = Math.max(centro * 0.9, centro * 1.1);
    return { marcas: [a, centro, b], min: a, max: b };
  }
  const passo = passoBonito((maximo - minimo) / quantidade);
  const piso = Math.floor(minimo / passo) * passo;
  const teto = Math.ceil(maximo / passo) * passo;
  const marcas = [];
  for (let v = piso; v <= teto + passo / 2; v += passo) marcas.push(Number(v.toFixed(10)));
  return { marcas, min: piso, max: teto };
}

/*
 * Rótulo de eixo em reais sem casas que não dizem nada: as marcas já são
 * números redondos, e "R$ 800,00 bi" só ocupava a margem e saía cortado.
 */
const compacto = (x) => numero(x, Math.abs(x - Math.round(x)) < 1e-9 ? 0 : 1);
export function moedaEixo(v) {
  if (!fin(v)) return '';
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e9) return `${s}R$ ${compacto(a / 1e9)} bi`;
  if (a >= 1e6) return `${s}R$ ${compacto(a / 1e6)} mi`;
  if (a >= 1e4) return `${s}R$ ${compacto(a / 1e3)} mil`;
  return `${s}R$ ${compacto(a)}`;
}

// A margem esquerda acompanha o rótulo mais largo do eixo (mono de 10px, ~6,2px por caractere).
const margemDoEixo = (textos) => Math.max(34, Math.min(120, Math.max(...textos.map((t) => String(t).length)) * 6.2 + 14));

function no(tag, atributos = {}, estilo = null) {
  const elemento = document.createElementNS(NS, tag);
  for (const [chave, valor] of Object.entries(atributos)) {
    if (valor != null) elemento.setAttribute(chave, valor);
  }
  if (estilo) for (const [chave, valor] of Object.entries(estilo)) elemento.style.setProperty(chave, valor);
  return elemento;
}

function texto(conteudo, atributos, estilo) {
  const t = no('text', atributos, estilo);
  t.textContent = conteudo;
  return t;
}

function novaDica(elemento) {
  const dica = document.createElement('div');
  dica.className = 'dica';
  dica.style.opacity = '0';
  elemento.appendChild(dica);
  return dica;
}

/** Posiciona a dica perto do ponteiro sem sair do contêiner. */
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

const linhaDaDica = (cor, nome, valor) => `<div class="dica-linha">
  <span class="dica-chave">${cor ? `<span class="dica-cor" style="background:${esc(cor)}"></span>` : ''}${esc(nome)}</span>
  <b>${valor}</b></div>`;

function vazio(elemento, mensagem = 'Sem dados para o gráfico.') {
  elemento.innerHTML = `<div class="vazio ac-grafico-vazio"><p>${esc(mensagem)}</p></div>`;
  return () => {};
}

function trocarSvg(elemento, svg) {
  for (const anterior of elemento.querySelectorAll(':scope > svg')) anterior.remove();
  elemento.insertBefore(svg, elemento.firstChild);
}

/** Legenda em HTML com as classes de legenda do app (`.legenda`). */
export function legendaHtml(series) {
  return `<div class="legenda ac-legenda">${(series || []).map((s) => `<span class="legenda-item">
    <span class="legenda-marca${s.tracejada ? ' ac-marca-tracejada' : ''}" style="background:${esc(corDaSerie(s.cor))}"></span>${esc(s.nome)}</span>`).join('')}</div>`;
}

function comLegenda(elemento, series, ligada) {
  elemento.querySelector(':scope > .ac-legenda')?.remove();
  if (!ligada) return;
  elemento.insertAdjacentHTML('beforeend', legendaHtml(series));
}

// ===========================================================================
// Radar de fatores
// ===========================================================================

/**
 * Radar 0 a 100 (fatores em percentil de mercado).
 *
 * Eixo sem valor fica sem vértice: o polígono liga os que existem em vez de
 * desabar no centro, porque zero no radar leria como "o pior do mercado", e
 * nulo é "não deu para medir". A dica diz qual é qual.
 *
 * @param config.eixos  [{ chave, rotulo, explicacao? }] (ou só os rótulos)
 * @param config.series [{ nome, cor, valores }] com valores em array (na
 *   ordem dos eixos) ou objeto por chave (`linha.fatores` serve direto)
 */
export function radar(elemento, { eixos = [], series = [], altura = 280, maximo = 100, formatar = (v) => numero(v, 0) } = {}) {
  elemento.classList.add('grafico', 'ac-radar');
  elemento.innerHTML = '';
  const lista = eixos.map((e) => (typeof e === 'string' ? { chave: e, rotulo: e } : e));
  if (lista.length < 3 || !series.length) return vazio(elemento);

  const valoresDe = (s) => lista.map((e, i) => {
    const v = Array.isArray(s.valores) ? s.valores[i] : s.valores?.[e.chave];
    return fin(v) ? Math.max(0, Math.min(maximo, v)) : null;
  });
  const dados = series.map((s, i) => ({ ...s, cor: corDaSerie(s.cor || paleta()[i % paleta().length]), v: valoresDe(s) }));
  const dica = novaDica(elemento);

  const desenhar = (largura) => {
    const estreito = largura < 360;
    const folgaX = estreito ? 58 : 84;
    const raio = Math.max(40, Math.min(largura / 2 - folgaX, altura / 2 - 28));
    const cx = largura / 2;
    const cy = altura / 2;
    const angulo = (i) => -Math.PI / 2 + (i / lista.length) * Math.PI * 2;
    const ponto = (i, v) => [cx + Math.cos(angulo(i)) * raio * (v / maximo), cy + Math.sin(angulo(i)) * raio * (v / maximo)];

    const svg = no('svg', { viewBox: `0 0 ${largura} ${altura}`, height: altura, width: '100%' });

    // Anéis de 25 em 25: o de 50 é a mediana do mercado e vai um pouco mais forte.
    for (const nivel of [25, 50, 75, 100]) {
      const pts = lista.map((_, i) => ponto(i, (nivel / 100) * maximo).map((x) => x.toFixed(1)).join(',')).join(' ');
      svg.appendChild(no('polygon', { points: pts, class: nivel === 50 ? 'ac-radar-anel ac-radar-meio' : 'ac-radar-anel' }));
    }
    const linhasDeEixo = lista.map((_, i) => {
      const [x, y] = ponto(i, maximo);
      const linha = no('line', { x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1), class: 'ac-radar-eixo' });
      svg.appendChild(linha);
      return linha;
    });
    svg.appendChild(texto('50', { x: cx + 4, y: cy - raio / 2 - 3, class: 'eixo' }));

    lista.forEach((e, i) => {
      const a = angulo(i);
      const x = cx + Math.cos(a) * (raio + 12);
      const y = cy + Math.sin(a) * (raio + 12) + (Math.sin(a) > 0.3 ? 9 : Math.sin(a) < -0.3 ? -2 : 4);
      const ancora = Math.cos(a) > 0.3 ? 'start' : Math.cos(a) < -0.3 ? 'end' : 'middle';
      svg.appendChild(texto(e.rotulo, { x: x.toFixed(1), y: y.toFixed(1), 'text-anchor': ancora, class: 'ac-radar-rotulo' }));
    });

    for (const s of dados) {
      const presentes = s.v.map((v, i) => (v == null ? null : ponto(i, v))).filter(Boolean);
      if (presentes.length >= 3) {
        svg.appendChild(no('polygon', { points: presentes.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' '), class: 'ac-radar-area' }, { fill: s.cor, stroke: s.cor }));
      } else if (presentes.length === 2) {
        svg.appendChild(no('polyline', { points: presentes.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' '), class: 'ac-radar-area' }, { fill: 'none', stroke: s.cor }));
      }
      for (const [x, y] of presentes) {
        svg.appendChild(no('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3, class: 'ac-radar-ponto' }, { stroke: s.cor }));
      }
    }

    // Hover pelo ângulo: o eixo mais próximo do ponteiro acende e a dica traz todas as séries nele.
    const captura = no('rect', { x: 0, y: 0, width: largura, height: altura, fill: 'transparent' });
    svg.appendChild(captura);
    captura.style.touchAction = 'pan-y';
    captura.addEventListener('pointermove', (ev) => {
      const caixa = svg.getBoundingClientRect();
      const escala = largura / caixa.width;
      const dx = (ev.clientX - caixa.left) * escala - cx;
      const dy = (ev.clientY - caixa.top) * escala - cy;
      if (Math.hypot(dx, dy) > raio + 40) { dica.style.opacity = '0'; linhasDeEixo.forEach((l) => l.classList.remove('ativo')); return; }
      const bruto = Math.atan2(dy, dx) + Math.PI / 2;
      const i = ((Math.round((bruto / (Math.PI * 2)) * lista.length) % lista.length) + lista.length) % lista.length;
      linhasDeEixo.forEach((l, k) => l.classList.toggle('ativo', k === i));
      const e = lista[i];
      dica.innerHTML = `<div class="dica-data">${esc(e.rotulo)}</div>
        ${dados.map((s) => linhaDaDica(s.cor, s.nome, s.v[i] == null ? '<span title="sem dado suficiente para o fator">–</span>' : formatar(s.v[i]))).join('')}
        ${e.explicacao ? `<div class="ac-dica-nota">${esc(e.explicacao)}</div>` : ''}`;
      mostrarDica(dica, elemento, ev.clientX, ev.clientY);
    });
    captura.addEventListener('mouseleave', () => { dica.style.opacity = '0'; linhasDeEixo.forEach((l) => l.classList.remove('ativo')); });

    trocarSvg(elemento, svg);
  };

  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Campo de futebol (preço justo por método)
// ===========================================================================

/**
 * Uma faixa horizontal por método de preço justo, com a linha do preço atual
 * atravessando todas.
 *
 * Método sem número continua na lista, com traço e o motivo no hover: sumir
 * com ele esconderia que o Graham não fecha para empresa com prejuízo, e isso
 * é informação.
 *
 * @param config.faixas [{ rotulo, min, max, valor, nota, motivo, cor }]
 *   `valor` é o preço do método; `min`/`max` a faixa da premissa (opcionais)
 * @param config.preco  preço atual
 */
export function campoDeFutebol(elemento, { faixas = [], preco = null, formatar = moeda, formatarEixo = (v) => moeda(v, true) } = {}) {
  elemento.classList.add('grafico', 'ac-campo');
  elemento.innerHTML = '';
  if (!faixas.length) return vazio(elemento);
  const numeros = [];
  for (const f of faixas) for (const v of [f.min, f.max, f.valor]) if (fin(v)) numeros.push(v);
  if (!numeros.length) return vazio(elemento, 'Nenhum método de preço justo fecha para esta empresa.');
  if (fin(preco)) numeros.push(preco);
  const dica = novaDica(elemento);

  const desenhar = (largura) => {
    const alturaLinha = 34;
    const margem = { topo: fin(preco) ? 22 : 8, base: 24 };
    const colunaRotulo = Math.min(150, Math.max(92, largura * 0.26));
    const colunaValor = largura < 420 ? 64 : 84;
    const x0 = colunaRotulo + 8;
    const x1 = Math.max(x0 + 40, largura - colunaValor);
    const altura = margem.topo + faixas.length * alturaLinha + margem.base;

    // O eixo começa perto do menor preço, não no zero: com zero, métodos entre
    // R$ 45 e R$ 112 ficariam espremidos na metade direita.
    const bruto = { menor: Math.min(...numeros), maior: Math.max(...numeros) };
    const folga = (bruto.maior - bruto.menor) * 0.06 || bruto.maior * 0.1 || 1;
    const eixo = marcasEixo(Math.max(0, bruto.menor - folga), bruto.maior + folga, largura < 420 ? 4 : 5);
    const menor = eixo.min;
    const maior = eixo.max;
    const px = (v) => x0 + ((v - menor) / (maior - menor || 1)) * (x1 - x0);

    const svg = no('svg', { viewBox: `0 0 ${largura} ${altura}`, height: altura, width: '100%' });

    for (const marca of eixo.marcas) {
      const x = px(marca);
      svg.appendChild(no('line', { x1: x, x2: x, y1: margem.topo - 4, y2: altura - margem.base, class: 'grade-linha' }));
      svg.appendChild(texto(formatarEixo(marca), { x, y: altura - 7, 'text-anchor': 'middle', class: 'eixo' }));
    }

    faixas.forEach((f, i) => {
      const y = margem.topo + i * alturaLinha;
      const meio = y + alturaLinha / 2;
      const cor = f.cor || 'var(--brand-vivo)';
      const grupo = no('g', { class: 'ac-campo-linha' });
      grupo.appendChild(no('rect', { x: 0, y, width: largura, height: alturaLinha, class: 'ac-campo-fundo' }));
      grupo.appendChild(texto(f.rotulo, { x: 0, y: meio + 4, class: 'ac-campo-rotulo' }));

      const temFaixa = fin(f.min) && fin(f.max) && f.max > f.min;
      if (temFaixa) {
        grupo.appendChild(no('rect', { x: px(f.min), y: meio - 7, width: Math.max(2, px(f.max) - px(f.min)), height: 14, rx: 3, class: 'ac-campo-faixa' }, { fill: cor }));
      }
      if (fin(f.valor)) {
        grupo.appendChild(no('rect', { x: px(f.valor) - 1.5, y: meio - 10, width: 3, height: 20, rx: 1.5, class: 'ac-campo-marca' }, { fill: cor }));
        grupo.appendChild(texto(formatar(f.valor), { x: largura, y: meio + 4, 'text-anchor': 'end', class: 'ac-campo-valor' }));
      } else {
        const traco = texto('–', { x: largura, y: meio + 4, 'text-anchor': 'end', class: 'ac-campo-valor ac-campo-sem' });
        const titulo = no('title');
        titulo.textContent = f.motivo || 'o método não fecha para esta empresa';
        traco.appendChild(titulo);
        grupo.appendChild(traco);
      }

      grupo.addEventListener('pointermove', (ev) => {
        const potencial = fin(f.valor) && fin(preco) && preco > 0 ? f.valor / preco - 1 : null;
        dica.innerHTML = `<div class="dica-data">${esc(f.rotulo)}</div>
          ${linhaDaDica(cor, 'Preço justo', fin(f.valor) ? formatar(f.valor) : '–')}
          ${temFaixa ? linhaDaDica('', 'Faixa', `${formatar(f.min)} a ${formatar(f.max)}`) : ''}
          ${potencial != null ? linhaDaDica('', 'Contra o preço', `${potencial > 0 ? '+' : ''}${numero(potencial * 100, 1)}%`) : ''}
          ${!fin(f.valor) && f.motivo ? `<div class="ac-dica-nota">${esc(f.motivo)}</div>` : ''}
          ${f.nota ? `<div class="ac-dica-nota">${esc(f.nota)}</div>` : ''}`;
        mostrarDica(dica, elemento, ev.clientX, ev.clientY);
      });
      grupo.addEventListener('mouseleave', () => { dica.style.opacity = '0'; });
      svg.appendChild(grupo);
    });

    if (fin(preco)) {
      const x = px(preco);
      svg.appendChild(no('line', { x1: x, x2: x, y1: margem.topo - 6, y2: altura - margem.base, class: 'ac-campo-preco' }));
      const rotulo = `preço ${formatar(preco)}`;
      const ancora = x > largura - 90 ? 'end' : x < x0 + 60 ? 'start' : 'middle';
      svg.appendChild(texto(rotulo, { x, y: margem.topo - 10, 'text-anchor': ancora, class: 'ac-campo-preco-rotulo' }));
    }

    trocarSvg(elemento, svg);
  };

  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Barras agrupadas (receita x lucro, proventos por ano)
// ===========================================================================

/*
 * Eixo de datas diárias marcado na virada do mês ("out/25"), como o gráfico
 * da Visão: um rótulo a cada N pregões caía no meio do mês e, sem o ano,
 * repetia "10/10 ... 25/09" dezoito vezes. Com mais meses do que cabem,
 * pula de dois em dois, três em três, contados do fim.
 */
function rotulosPorMes(rotulos, larguraArea, larguraRotulo) {
  const viradas = [];
  rotulos.forEach((r, i) => { if (i > 0 && String(r).slice(0, 7) !== String(rotulos[i - 1]).slice(0, 7)) viradas.push(i); });
  const cabem = Math.max(2, Math.floor(larguraArea / larguraRotulo));
  const passo = Math.max(1, Math.ceil(viradas.length / cabem));
  const mostrar = new Set();
  for (let k = viradas.length - 1; k >= 0; k -= passo) mostrar.add(viradas[k]);
  return mostrar;
}

function rotulosDoEixo(total, larguraArea, larguraRotulo) {
  /*
   * Um passo só para o eixo inteiro, contado do FIM: o último período é o
   * assunto e nunca pode ser o rótulo sacrificado. Descartar rótulo por
   * colisão, um a um, deixava buraco irregular no eixo.
   */
  const cabem = Math.max(2, Math.floor(larguraArea / larguraRotulo));
  const passo = Math.max(1, Math.ceil(total / cabem));
  const mostrar = new Set();
  for (let i = total - 1; i >= 0; i -= passo) mostrar.add(i);
  return mostrar;
}

/**
 * Barras lado a lado por período, com negativos para baixo do zero.
 *
 * @param config.rotulos ['2021', '2022', ...]
 * @param config.series  [{ nome, cor, valores, formatar? }]
 * @param config.estimados [bool por período] marca o período com valor estimado
 */
export function barrasAgrupadas(elemento, {
  rotulos = [], series = [], altura = 240, formatar = moedaCurta, formatarEixo = moedaEixo,
  legenda = false, estimados = null, titulos = null,
} = {}) {
  elemento.classList.add('grafico', 'ac-barras');
  elemento.innerHTML = '';
  const dados = series.map((s, i) => ({ ...s, cor: corDaSerie(s.cor || paleta()[i % paleta().length]) }));
  if (!rotulos.length || !dados.length || !dados.some((s) => (s.valores || []).some(fin))) return vazio(elemento);
  const dica = novaDica(elemento);

  const desenhar = (largura) => {
    const todos = dados.flatMap((s) => (s.valores || []).filter(fin));
    const eixo = marcasEixo(Math.min(0, ...todos), Math.max(0, ...todos) * 1.06 || 1, 4);
    const margem = { topo: 10, direita: 8, base: 24, esquerda: margemDoEixo(eixo.marcas.map(formatarEixo)) };
    const larguraArea = Math.max(40, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;
    const py = (v) => margem.topo + alturaArea - ((v - eixo.min) / (eixo.max - eixo.min || 1)) * alturaArea;
    const passo = larguraArea / rotulos.length;
    const larguraGrupo = passo * 0.74;
    const larguraBarra = Math.max(2, larguraGrupo / dados.length - (dados.length > 1 ? 2 : 0));

    const svg = no('svg', { viewBox: `0 0 ${largura} ${altura}`, height: altura, width: '100%' });

    for (const marca of eixo.marcas) {
      const y = py(marca);
      svg.appendChild(no('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha' }));
      svg.appendChild(texto(formatarEixo(marca), { x: margem.esquerda - 8, y: y + 3.5, 'text-anchor': 'end', class: 'eixo' }));
    }

    const base = py(Math.max(eixo.min, Math.min(eixo.max, 0)));
    rotulos.forEach((rotulo, i) => {
      const inicio = margem.esquerda + i * passo + (passo - larguraGrupo) / 2;
      const grupo = no('g', { class: 'ac-barras-grupo' });
      grupo.appendChild(no('rect', { x: margem.esquerda + i * passo, y: margem.topo, width: passo, height: alturaArea, fill: 'transparent' }));
      dados.forEach((s, k) => {
        const v = s.valores?.[i];
        if (!fin(v)) return;
        const y = py(v);
        grupo.appendChild(no('rect', {
          x: (inicio + k * (larguraBarra + (dados.length > 1 ? 2 : 0))).toFixed(2),
          y: Math.min(y, base).toFixed(2),
          width: larguraBarra.toFixed(2),
          height: Math.max(1.2, Math.abs(base - y)).toFixed(2),
          rx: Math.min(2.5, larguraBarra / 2),
          class: `ac-barra${estimados?.[i] ? ' ac-estimado' : ''}`,
        }, { fill: s.cor }));
      });
      grupo.addEventListener('pointermove', (ev) => {
        dica.innerHTML = `<div class="dica-data">${esc(titulos?.[i] ?? rotulo)}${estimados?.[i] ? ' · estimado' : ''}</div>
          ${dados.map((s) => linhaDaDica(s.cor, s.nome, fin(s.valores?.[i]) ? (s.formatar || formatar)(s.valores[i]) : '–')).join('')}`;
        mostrarDica(dica, elemento, ev.clientX, ev.clientY);
      });
      grupo.addEventListener('mouseleave', () => { dica.style.opacity = '0'; });
      svg.appendChild(grupo);
    });

    const mostrar = rotulosDoEixo(rotulos.length, larguraArea, 46);
    rotulos.forEach((rotulo, i) => {
      if (!mostrar.has(i)) return;
      svg.appendChild(texto(rotulo, { x: margem.esquerda + i * passo + passo / 2, y: altura - 7, 'text-anchor': 'middle', class: 'eixo' }));
    });

    trocarSvg(elemento, svg);
  };

  comLegenda(elemento, dados, legenda);
  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Linhas por período (margens no tempo, múltiplo com banda)
// ===========================================================================

/**
 * Linhas sobre um eixo de categorias (exercícios, trimestres ou meses).
 *
 * O `graficoTempo` de charts.js serve para série diária com data; este é para
 * período rotulado ("2023", "2T25"), com banda horizontal e linha de
 * referência, que é o que o gráfico "caro ou barato contra a própria
 * história" pede: a média e o ±1 desvio desenhados atrás da série.
 *
 * @param config.rotulos    categorias do eixo x
 * @param config.series     [{ nome, cor, valores, tracejada, largura, formatar }]
 * @param config.faixas     [{ min, max, rotulo, cor }] bandas horizontais
 * @param config.referencias [{ valor, rotulo, cor, tracejada }] linhas horizontais
 * @param config.formatarRotulo  texto do eixo (padrão: o rótulo)
 * @param config.formatarTitulo  título da dica (padrão: o rótulo)
 */
export function linhasMultiplas(elemento, {
  rotulos = [], series = [], altura = 240, formatar = (v) => numero(v, 2), formatarEixo = null,
  formatarRotulo = (r) => r, formatarTitulo = (r) => r, faixas = [], referencias = [],
  zeroBase = false, legenda = false, pontos = null, estimados = null, porMes = false,
} = {}) {
  elemento.classList.add('grafico', 'ac-linhas');
  elemento.innerHTML = '';
  const dados = series.map((s, i) => ({ ...s, cor: corDaSerie(s.cor || paleta()[i % paleta().length]) }));
  if (!rotulos.length || !dados.some((s) => (s.valores || []).some(fin))) return vazio(elemento);
  const dica = novaDica(elemento);
  const eixoTexto = formatarEixo || formatar;

  const desenhar = (largura) => {
    const numeros = dados.flatMap((s) => (s.valores || []).filter(fin));
    for (const f of faixas) { if (fin(f.min)) numeros.push(f.min); if (fin(f.max)) numeros.push(f.max); }
    for (const r of referencias) if (fin(r.valor)) numeros.push(r.valor);
    let minimo = Math.min(...numeros);
    let maximo = Math.max(...numeros);
    if (zeroBase) { minimo = Math.min(0, minimo); maximo = Math.max(0, maximo); }
    const folga = (maximo - minimo) * 0.08 || Math.abs(maximo) * 0.1 || 1;
    const eixo = marcasEixo(minimo - folga * 0.5, maximo + folga, 4);
    const margem = { topo: 12, direita: 14, base: 26, esquerda: margemDoEixo(eixo.marcas.map(eixoTexto)) };
    const larguraArea = Math.max(40, largura - margem.esquerda - margem.direita);
    const alturaArea = altura - margem.topo - margem.base;

    const px = (i) => margem.esquerda + (rotulos.length === 1 ? larguraArea / 2 : (i / (rotulos.length - 1)) * larguraArea);
    const py = (v) => margem.topo + alturaArea - ((v - eixo.min) / (eixo.max - eixo.min || 1)) * alturaArea;

    const svg = no('svg', { viewBox: `0 0 ${largura} ${altura}`, height: altura, width: '100%' });

    for (const f of faixas) {
      if (!fin(f.min) || !fin(f.max)) continue;
      svg.appendChild(no('rect', {
        x: margem.esquerda, y: py(Math.max(f.min, f.max)), width: larguraArea,
        height: Math.max(1, Math.abs(py(f.min) - py(f.max))), class: 'ac-linhas-faixa',
      }, f.cor ? { fill: f.cor } : null));
    }

    for (const marca of eixo.marcas) {
      const y = py(marca);
      if (y < margem.topo - 1 || y > margem.topo + alturaArea + 1) continue;
      svg.appendChild(no('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: Math.abs(marca) < 1e-12 ? 'zero-linha' : 'grade-linha' }));
      svg.appendChild(texto(eixoTexto(marca), { x: margem.esquerda - 9, y: y + 3.5, 'text-anchor': 'end', class: 'eixo' }));
    }

    for (const r of referencias) {
      if (!fin(r.valor)) continue;
      const y = py(r.valor);
      svg.appendChild(no('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: `ac-linhas-ref${r.tracejada === false ? '' : ' tracejada'}` }, r.cor ? { stroke: r.cor } : null));
      if (r.rotulo) svg.appendChild(texto(r.rotulo, { x: largura - margem.direita, y: y - 4, 'text-anchor': 'end', class: 'ac-linhas-ref-rotulo' }));
    }

    const comPontos = pontos ?? rotulos.length <= 24;
    for (const s of dados) {
      let caminho = '';
      let aberto = false;
      const vertices = [];
      (s.valores || []).forEach((v, i) => {
        if (!fin(v)) { aberto = false; return; }
        const x = px(i).toFixed(2);
        const y = py(v).toFixed(2);
        caminho += `${aberto ? 'L' : 'M'}${x} ${y}`;
        aberto = true;
        vertices.push([x, y, i]);
      });
      if (!vertices.length) continue;
      svg.appendChild(no('path', {
        d: caminho, fill: 'none', 'stroke-width': s.largura || 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.tracejada ? '4 4' : null, 'vector-effect': 'non-scaling-stroke',
      }, { stroke: s.cor }));
      // Ponto isolado (vizinhos nulos) não vira traço: sem o círculo ele sumiria.
      for (const [x, y, i] of vertices) {
        const isolado = !fin(s.valores[i - 1]) && !fin(s.valores[i + 1]);
        if (comPontos || isolado) svg.appendChild(no('circle', { cx: x, cy: y, r: 2.6, class: `ac-linhas-ponto${estimados?.[i] ? ' ac-estimado' : ''}` }, { stroke: s.cor }));
      }
    }

    const mostrar = porMes ? rotulosPorMes(rotulos, larguraArea, 58) : rotulosDoEixo(rotulos.length, larguraArea, 58);
    rotulos.forEach((rotulo, i) => {
      if (!mostrar.has(i)) return;
      const ancora = rotulos.length > 1 && i === 0 ? 'start' : i === rotulos.length - 1 && rotulos.length > 1 ? 'end' : 'middle';
      svg.appendChild(texto(formatarRotulo(rotulo), { x: px(i), y: altura - 8, 'text-anchor': ancora, class: 'eixo' }));
    });

    // Cursor
    const cursor = no('g', { opacity: 0 });
    const vertical = no('line', { y1: margem.topo, y2: margem.topo + alturaArea, class: 'ac-cursor' });
    cursor.appendChild(vertical);
    const bolinhas = dados.map((s) => {
      const c = no('circle', { r: 3.5, class: 'ac-cursor-ponto' }, { stroke: s.cor });
      cursor.appendChild(c);
      return c;
    });
    svg.appendChild(cursor);

    const captura = no('rect', { x: margem.esquerda - 6, y: margem.topo, width: larguraArea + 12, height: alturaArea, fill: 'transparent' });
    svg.appendChild(captura);
    captura.style.touchAction = 'pan-y';
    captura.addEventListener('pointermove', (ev) => {
      const caixa = svg.getBoundingClientRect();
      const escala = largura / caixa.width;
      const x = (ev.clientX - caixa.left) * escala;
      const razao = rotulos.length === 1 ? 0 : (x - margem.esquerda) / larguraArea;
      const i = Math.max(0, Math.min(rotulos.length - 1, Math.round(razao * (rotulos.length - 1))));
      cursor.setAttribute('opacity', '1');
      vertical.setAttribute('x1', px(i));
      vertical.setAttribute('x2', px(i));
      dados.forEach((s, k) => {
        const v = s.valores?.[i];
        bolinhas[k].setAttribute('opacity', fin(v) ? '1' : '0');
        if (fin(v)) { bolinhas[k].setAttribute('cx', px(i)); bolinhas[k].setAttribute('cy', py(v)); }
      });
      dica.innerHTML = `<div class="dica-data">${esc(formatarTitulo(rotulos[i]))}${estimados?.[i] ? ' · estimado' : ''}</div>
        ${dados.map((s) => linhaDaDica(s.cor, s.nome, fin(s.valores?.[i]) ? (s.formatar || formatar)(s.valores[i]) : '–')).join('')}`;
      mostrarDica(dica, elemento, ev.clientX, ev.clientY);
    });
    captura.addEventListener('mouseleave', () => { cursor.setAttribute('opacity', '0'); dica.style.opacity = '0'; });

    trocarSvg(elemento, svg);
  };

  comLegenda(elemento, dados, legenda);
  return observarTamanho(elemento, desenhar);
}

// ===========================================================================
// Peças em HTML (sem observador: são texto)
// ===========================================================================

/**
 * Faixa de 52 semanas: mínima e máxima nas pontas, o preço marcado no meio.
 * Qualquer ponta ausente devolve o traço com o motivo.
 */
export function faixa52(min, max, preco, { formatar = moeda } = {}) {
  if (!fin(min) || !fin(max) || !fin(preco) || max < min) {
    return '<span class="ac-traco" title="sem mínima e máxima de 52 semanas na base de preço">–</span>';
  }
  const pos = max > min ? Math.max(0, Math.min(100, ((preco - min) / (max - min)) * 100)) : 50;
  const titulo = `52 semanas: mínima ${formatar(min)}, máxima ${formatar(max)}, preço ${formatar(preco)}`;
  return `<span class="ac-f52" title="${esc(titulo)}">
    <span class="ac-f52-ponta num">${esc(formatar(min))}</span>
    <span class="ac-f52-trilho"><i style="left:${pos.toFixed(1)}%"></i></span>
    <span class="ac-f52-ponta num">${esc(formatar(max))}</span>
  </span>`;
}

/**
 * Barra de percentil 0 a 100 (100 = melhor, já orientado pelo servidor).
 *
 * Só os extremos ganham cor: percentil 55 pintado de verde seria selo de
 * "regra cumprida", que não informa. O que destoa, para cima ou para baixo,
 * é o que a barra tem de mostrar.
 */
export function barraPercentil(p, { titulo = null, motivo = 'sem percentil: indicador nulo ou grupo com menos de três empresas' } = {}) {
  if (!fin(p)) return `<span class="ac-traco" title="${esc(motivo)}">–</span>`;
  const v = Math.max(0, Math.min(100, p));
  const classe = v >= 80 ? ' ac-pctl-alto' : v <= 20 ? ' ac-pctl-baixo' : '';
  const dica = titulo || `percentil ${numero(v, 0)} de 100 (100 = melhor do grupo)`;
  return `<span class="ac-pctl${classe}" title="${esc(dica)}">
    <span class="ac-pctl-trilho"><i style="width:${v.toFixed(1)}%"></i></span>
    <span class="ac-pctl-num num">${numero(v, 0)}</span>
  </span>`;
}

/**
 * Linha mínima em SVG para caber numa célula (histórico do indicador).
 * Nulo quebra a linha em vez de virar zero; o último ponto ganha marca.
 * Devolve '' com menos de dois números.
 */
export function miniLinha(valores, { largura = 120, altura = 32, cor = 'var(--brand-vivo)', titulo = '' } = {}) {
  const lista = (valores || []).map((v) => (fin(v) ? v : null));
  const numeros = lista.filter((v) => v !== null);
  if (numeros.length < 2) return '';
  const menor = Math.min(...numeros);
  const maior = Math.max(...numeros);
  const amplitude = maior - menor || Math.abs(maior) || 1;
  const px = (i) => (lista.length === 1 ? largura / 2 : 3 + (i / (lista.length - 1)) * (largura - 6));
  const py = (v) => altura - 4 - ((v - menor) / amplitude) * (altura - 8);

  let caminho = '';
  let aberto = false;
  let ultimo = null;
  lista.forEach((v, i) => {
    if (v === null) { aberto = false; return; }
    caminho += `${aberto ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`;
    aberto = true;
    ultimo = [px(i), py(v)];
  });
  const zero = menor < 0 && maior > 0
    ? `<line x1="0" x2="${largura}" y1="${py(0).toFixed(1)}" y2="${py(0).toFixed(1)}" class="ac-mini-zero"/>`
    : '';
  return `<svg class="ac-mini" viewBox="0 0 ${largura} ${altura}" width="${largura}" height="${altura}" preserveAspectRatio="none" role="img"${titulo ? ` aria-label="${esc(titulo)}"` : ''}>
    ${titulo ? `<title>${esc(titulo)}</title>` : ''}
    ${zero}
    <path d="${caminho}" fill="none" style="stroke:${esc(cor)}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    ${ultimo ? `<circle cx="${ultimo[0].toFixed(1)}" cy="${ultimo[1].toFixed(1)}" r="2.2" style="fill:${esc(cor)}"/>` : ''}
  </svg>`;
}
