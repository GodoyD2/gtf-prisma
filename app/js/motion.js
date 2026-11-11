// Linguagem de movimento das telas (prévia, branch `movimento`).
//
// Quatro gestos, todos de entrada ou de troca, nenhum contínuo:
//
//   - rolarNumero: odômetro. Cada algarismo é uma coluna que rola do valor antigo ao novo,
//     da esquerda para a direita (45 ms entre colunas), na mola. Roda na primeira pintura
//     (a partir de zeros) e quando o valor muda; com o mesmo valor, nada se mexe.
//   - entradaEmCascata: os blocos de uma tela entram com escala .97 → 1, 6 px de subida e
//     opacidade, atrasados pela posição (esquerda/alto primeiro). Tudo termina em < 500 ms.
//   - desenharLinha / animarGrafico: a curva se desenha (stroke-dasharray) e o preenchimento
//     esmaece por baixo; as barras de setor crescem na mola.
//   - trocaSuave / trocarGrafico: troca de período e de aba esmaece (soft), em vez de pular.
//
// As curvas vêm do template do bento-ui-motion-grid, trocadas de draw(t) determinístico para
// tempo real (Web Animations com easing `linear()` amostrado da própria curva):
//   expo  1 - 2^(-10p), normalizada
//   mola  a partir do repouso, ζ ≈ .55 (6.5 de decaimento, 9.86 rad/s), normalizada em p = 1
//   suave criticamente amortecida, 1 - e^(-7p)(1 + 7p), normalizada
//
// Desligado de vez (estado final na hora): prefers-reduced-motion, impressão (beforeprint e
// @media print), relatório sendo impresso (`body.rel-imprimindo`) e aba escondida. Só age onde
// uma tela chama: tabelas grandes (Guia, Comparar, Encontrar ações) e documentos ficam de fora.

const temDOM = typeof window !== 'undefined' && typeof document !== 'undefined';
const midia = (q) => (temDOM && window.matchMedia ? window.matchMedia(q) : null);
const mqReduzido = midia('(prefers-reduced-motion: reduce)');
const mqImpressao = midia('print');
const agora = () => (temDOM && window.performance ? performance.now() : Date.now());

let imprimindo = false;

/** Verdadeiro quando nada deve se mover: a tela vai direto ao estado final. */
export function desligado() {
  if (!temDOM || typeof Element.prototype.animate !== 'function') return true;
  return !!(mqReduzido?.matches || mqImpressao?.matches || imprimindo
    || document.body?.classList.contains('rel-imprimindo')
    || document.visibilityState === 'hidden');
}

// ------------------------------------------------------------------ curvas

const limitar = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const expo = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : (1 - 2 ** (-10 * p)) / (1 - 2 ** -10));
const molaCrua = (p) => 1 - Math.exp(-6.5 * p) * (Math.cos(9.86 * p) + (6.5 / 9.86) * Math.sin(9.86 * p));
export const mola = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : molaCrua(p) / molaCrua(1));
const suaveCru = (q) => 1 - Math.exp(-7 * q) * (1 + 7 * q);
export const suave = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : suaveCru(p) / suaveCru(1));
export const io = (p) => { p = limitar(p); return p < 0.5 ? 16 * p ** 5 : 1 - (-2 * p + 2) ** 5 / 2; };

const amostrar = (f, n) => `linear(${Array.from({ length: n + 1 }, (_, i) => +f(i / n).toFixed(4)).join(', ')})`;
const temLinear = temDOM && window.CSS?.supports?.('animation-timing-function', 'linear(0, 0.5, 1)');
/** Easing de Web Animations para cada curva; sem `linear()`, a cúbica mais parecida. */
const EASE = temLinear
  ? { mola: amostrar(mola, 64), suave: amostrar(suave, 32), expo: amostrar(expo, 32), io: amostrar(io, 32) }
  : { mola: 'cubic-bezier(.3,1.3,.4,1)', suave: 'cubic-bezier(.25,.8,.3,1)', expo: 'cubic-bezier(.16,1,.3,1)', io: 'cubic-bezier(.83,0,.17,1)' };

// ------------------------------------------------------- animações vivas

const vivas = new Set();

function animar(el, quadros, opcoes) {
  const a = el.animate(quadros, opcoes);
  vivas.add(a);
  const sair = () => vivas.delete(a);
  a.finished.then(sair, sair);
  return a;
}

/** Leva tudo que está andando ao estado final (impressão, movimento reduzido ligado no meio). */
export function terminarTudo() {
  for (const a of [...vivas]) { try { a.finish(); } catch { a.cancel(); } }
}

if (temDOM) {
  window.addEventListener('beforeprint', () => { imprimindo = true; terminarTudo(); });
  window.addEventListener('afterprint', () => { imprimindo = false; });
  mqReduzido?.addEventListener?.('change', () => { if (mqReduzido.matches) terminarTudo(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') terminarTudo(); });
}

/** Primeira pintura desta tela nesta sessão? Responde sim uma vez por chave. */
const vistas = new Set();
export function primeiraVez(chave) {
  if (vistas.has(chave)) return false;
  vistas.add(chave);
  return true;
}

// ================================================================ odômetro

const DIGITO = /\d/;
// Tags próprias (mo-*): nenhum seletor das telas (`.ini-cart-pe b`, `.rs-par span`) as alcança.
// Fita de 12 casas: 9 em cima do 0 e 0 embaixo do 9, para a mola passar do ponto sem mostrar vazio.
const FITA = [9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

/** "R$ 116.225" → { pre: "R$ ", miolo: "116.225", pos: "" }; sem algarismo, null. */
function partes(texto) {
  const m = /^(\D*?)(\d(?:[\d.,]*\d)?)(\D*)$/.exec(texto);
  return m ? { pre: m[1], miolo: m[2], pos: m[3] } : null;
}

const zerado = (texto) => texto.replace(/\d/g, '0');
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const rolando = new WeakMap();

function encerrarRolagem(el) {
  const r = rolando.get(el);
  if (!r) return;
  rolando.delete(el);
  for (const a of r.animacoes) a.cancel();
  // Só devolve o texto se ninguém mexeu no elemento no meio (o passeio do mouse nas curvas mexe).
  if (r.rolo.parentNode === el) el.textContent = r.alvo;
}

/**
 * Odômetro: de `de` para `para` (textos já formatados em pt-BR). Ao fim o elemento fica com o
 * texto exatamente igual a `para`. Enquanto rola, o texto final está no DOM como "fantasma"
 * transparente (dá a largura, a linha de base e o nome acessível) e as colunas, por cima, são
 * aria-hidden.
 */
export function rolarNumero(el, de, para, { dur = 0.7, stagger = 0.045, atraso = 0 } = {}) {
  if (!el) return;
  const alvo = String(para);
  encerrarRolagem(el);
  el.classList.add('mo-num');
  const a = de == null ? null : partes(String(de));
  const b = partes(alvo);
  if (desligado() || !a || !b || String(de) === alvo || el.children.length) { el.textContent = alvo; return; }

  // Miolo alinhado pela direita (unidade com unidade); prefixo e sufixo trocam inteiros.
  const n = Math.max(a.miolo.length, b.miolo.length);
  const ma = a.miolo.padStart(n, ' ');
  const mb = b.miolo.padStart(n, ' ');
  const celulas = [];
  const pecas = [];
  const troca = (x, y) => {
    if (x === y) { pecas.push(`<mo-d class="mo-ch">${escHtml(x)}</mo-d>`); return; }
    celulas.push({ tipo: 'troca', some: !y.trim(), surge: !x.trim() });
    pecas.push(`<mo-c class="mo-col mo-troca" data-i="${celulas.length - 1}"><mo-f class="mo-fita"><mo-d>${escHtml(x) || '&nbsp;'}</mo-d><mo-d>${escHtml(y) || '&nbsp;'}</mo-d></mo-f></mo-c>`);
  };
  troca(a.pre, b.pre);
  for (let i = 0; i < n; i++) {
    const x = ma[i];
    const y = mb[i];
    if (DIGITO.test(x) && DIGITO.test(y)) {
      if (x === y) { pecas.push(`<mo-d class="mo-ch">${x}</mo-d>`); continue; }
      celulas.push({ tipo: 'digito', de: +x, para: +y });
    } else if (DIGITO.test(y) && x === ' ') {
      celulas.push({ tipo: 'digito', de: 0, para: +y, surge: true });
    } else if (DIGITO.test(x) && y === ' ') {
      celulas.push({ tipo: 'digito', de: +x, para: 0, some: true });
    } else { troca(x === ' ' ? '' : x, y === ' ' ? '' : y); continue; }
    pecas.push(`<mo-c class="mo-col" data-i="${celulas.length - 1}"><mo-f class="mo-fita">${FITA.map((d) => `<mo-d>${d}</mo-d>`).join('')}</mo-f></mo-c>`);
  }
  troca(a.pos, b.pos);

  const rolo = document.createElement('mo-rolo');
  rolo.className = 'mo-rolo';
  const direita = /right|end/.test(getComputedStyle(el).textAlign);
  rolo.innerHTML = `<mo-fantasma class="mo-fantasma">${escHtml(alvo)}</mo-fantasma><mo-colunas class="mo-colunas${direita ? ' mo-direita' : ''}" aria-hidden="true">${pecas.join('')}</mo-colunas>`;
  el.textContent = '';
  el.appendChild(rolo);

  const altura = rolo.getBoundingClientRect().height || parseFloat(getComputedStyle(el).fontSize) * 1.2;
  rolo.style.setProperty('--mo-h', `${altura}px`);
  const animacoes = [];
  const duracao = dur * 1000;
  let fim = 0;
  rolo.querySelectorAll('.mo-col').forEach((col, ordem) => {
    const c = celulas[+col.dataset.i];
    const fita = col.firstElementChild;
    const delay = atraso + ordem * stagger * 1000;
    if (c.tipo === 'digito') {
      const y0 = -(c.de + 1) * altura;
      const y1 = -(c.para + 1) * altura;
      animacoes.push(animar(fita, [{ transform: `translateY(${y0}px)` }, { transform: `translateY(${y1}px)` }],
        { duration: duracao, delay, easing: EASE.mola, fill: 'both' }));
    } else {
      animacoes.push(animar(fita, [{ transform: 'translateY(0)' }, { transform: `translateY(${-altura}px)` }],
        { duration: duracao * 0.6, delay, easing: EASE.expo, fill: 'both' }));
    }
    if (c.some || c.surge) {
      const w = `${col.getBoundingClientRect().width || altura * 0.6}px`;
      animacoes.push(animar(col, [{ maxWidth: c.surge ? '0px' : w, opacity: c.surge ? 0 : 1 }, { maxWidth: c.surge ? w : '0px', opacity: c.surge ? 1 : 0 }],
        { duration: duracao * 0.6, delay, easing: EASE.expo, fill: 'both' }));
    }
    fim = Math.max(fim, delay + duracao);
  });
  if (!animacoes.length) { el.textContent = alvo; return; }
  rolando.set(el, { animacoes, rolo, alvo });
  Promise.all(animacoes.map((x) => x.finished)).then(() => {
    if (rolando.get(el)?.rolo === rolo) encerrarRolagem(el);
  }, () => {});
}

/*
 * O último texto mostrado por chave (por carteira e por número). Rolar só quando muda:
 * redesenho com o mesmo valor (voltar à tela, atualizar) não mexe em nada.
 */
const lembrados = new Map();

/** Anima um elemento cujo texto já é o valor final, lembrando o último pela `chave`. */
export function animarNumero(el, chave, opcoes) {
  if (!el || !chave) return;
  const alvo = el.textContent;
  const antes = lembrados.get(chave);
  lembrados.set(chave, alvo);
  if (antes === alvo) { el.classList.add('mo-num'); return; }
  rolarNumero(el, antes ?? zerado(alvo), alvo, opcoes);
}

/** Todos os `[data-mo-num="chave"]` de um contêiner. */
export function animarNumeros(raiz, opcoes) {
  if (!raiz) return;
  for (const el of raiz.querySelectorAll('[data-mo-num]')) animarNumero(el, el.dataset.moNum, opcoes);
}

// =============================================================== cascata

/**
 * Entrada em cascata: escala .97 → 1, 6 px de subida e opacidade. O atraso sai da posição do
 * item no contêiner (esquerda e alto primeiro), até 150 ms; mola de 330 ms no transform e
 * suave de 260 ms na opacidade: tudo pronto em menos de meio segundo.
 */
export function entradaEmCascata(container, itens, { atrasoMax = 150 } = {}) {
  if (!container || desligado()) return;
  const lista = [...(itens || [])].filter((el) => el && el.getClientRects().length);
  if (!lista.length) return;
  const c = container.getBoundingClientRect();
  const W = Math.max(1, c.width);
  const H = Math.max(1, c.height);
  for (const el of lista) {
    const r = el.getBoundingClientRect();
    const fx = limitar((r.left - c.left) / W);
    const fy = limitar((r.top - c.top) / H);
    const delay = Math.round(atrasoMax * limitar(fx * 0.6 + fy * 0.4));
    animar(el, [{ transform: 'translateY(6px) scale(.97)' }, { transform: 'none' }], { duration: 330, delay, easing: EASE.mola, fill: 'backwards' });
    animar(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay, easing: EASE.suave, fill: 'backwards' });
  }
}

// ================================================================ linhas

/** Comprimento na unidade em que o traço é medido (tela, com non-scaling-stroke). */
function comprimento(path) {
  let usuario = 0;
  try { usuario = path.getTotalLength(); } catch { return 0; }
  let tela = 0;
  const m = path.getScreenCTM?.();
  if (m) {
    const N = 96;
    let ant = null;
    for (let i = 0; i <= N; i++) {
      const p = path.getPointAtLength((usuario * i) / N);
      const x = m.a * p.x + m.c * p.y + m.e;
      const y = m.b * p.x + m.d * p.y + m.f;
      if (ant) tela += Math.hypot(x - ant[0], y - ant[1]);
      ant = [x, y];
    }
  }
  return Math.max(usuario, tela) * 1.02 + 2;
}

/**
 * A curva se desenha: stroke-dasharray do comprimento todo, deslocamento de L a 0. `jaPassou`
 * (ms) começa a animação no meio, para um gráfico redesenhado durante a entrada continuar dela.
 */
export function desenharLinha(path, { dur = 900, atraso = 0, jaPassou = 0 } = {}) {
  if (!path || desligado()) return null;
  const L = comprimento(path);
  if (!(L > 0)) return null;
  path.style.strokeDasharray = `${L} ${L}`;
  const a = animar(path, [{ strokeDashoffset: `${L}` }, { strokeDashoffset: '0' }], { duration: dur, delay: atraso, easing: EASE.suave, fill: 'backwards' });
  if (jaPassou) a.currentTime = jaPassou;
  const limpar = () => { path.style.strokeDasharray = ''; };
  a.finished.then(limpar, limpar);
  return a;
}

/** Preenchimento por baixo da curva: esmaece (suave) enquanto a linha anda. */
export function esmaecerArea(el, { dur = 700, atraso = 250, jaPassou = 0 } = {}) {
  if (!el || desligado()) return null;
  const a = animar(el, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, delay: atraso, easing: EASE.suave, fill: 'backwards' });
  if (jaPassou) a.currentTime = jaPassou;
  return a;
}

/** Curva pequena dos cartões da Início: linha, área e a bolinha da ponta, que chega por último. */
export function desenharCurva(graf, { atraso = 0 } = {}) {
  if (!graf || desligado()) return;
  const linha = graf.querySelector('path[fill="none"]');
  const area = graf.querySelector('path:not([fill="none"])');
  desenharLinha(linha, { dur: 900, atraso });
  esmaecerArea(area, { dur: 700, atraso: atraso + 250 });
  const ponta = graf.querySelector('.ini-ponta');
  if (ponta) {
    animar(ponta, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 420, delay: atraso + 760, easing: EASE.mola, fill: 'backwards' });
  }
}

/*
 * Gráfico de tempo (charts.graficoTempo): toda linha cheia se desenha, a tracejada e a área
 * esmaecem. O gráfico se redesenha sozinho (resize, índice que chega depois); durante a
 * janela da entrada o SVG novo continua a animação do ponto em que a anterior estava.
 */
export function animarGrafico(alvo, { dur = 1000 } = {}) {
  if (!alvo || desligado()) return;
  const t0 = agora();
  const janela = dur + 300;
  const aplicar = (svg) => {
    const passou = agora() - t0;
    if (passou >= janela) return;
    for (const p of svg.querySelectorAll('path')) {
      const preenchida = p.getAttribute('fill') && p.getAttribute('fill') !== 'none';
      if (preenchida) esmaecerArea(p, { dur: 700, atraso: 300, jaPassou: passou });
      else if (p.hasAttribute('stroke-dasharray')) esmaecerArea(p, { dur: 500, atraso: 350, jaPassou: passou });
      else desenharLinha(p, { dur, jaPassou: passou });
    }
  };
  const svg = alvo.querySelector('svg');
  if (svg) aplicar(svg);
  const obs = new MutationObserver((lista) => {
    for (const m of lista) for (const n of m.addedNodes) if (n.nodeName.toLowerCase() === 'svg') aplicar(n);
  });
  obs.observe(alvo, { childList: true });
  setTimeout(() => obs.disconnect(), janela);
}

/** Barras horizontais crescem da esquerda na mola, uma depois da outra. */
export function crescerBarras(barras, { stagger = 40, dur = 650 } = {}) {
  if (desligado()) return;
  [...(barras || [])].forEach((b, i) => {
    const largura = b.style.width;
    if (!largura) return;
    animar(b, [{ width: '0%' }, { width: largura }], { duration: dur, delay: 120 + i * stagger, easing: EASE.mola, fill: 'backwards' });
  });
}

// ================================================================= trocas

/** Conteúdo novo de aba ou modo: esmaece (suave), sem pular. */
export function trocaSuave(el, { dur = 260 } = {}) {
  if (!el || desligado()) return;
  animar(el, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: EASE.suave });
}

/*
 * Troca de período (ou de "comparar com") no gráfico: a tela inteira redesenha, então a
 * imagem do gráfico velho fica guardada na limpeza e, se a tela nova é a mesma rota logo em
 * seguida, a cópia esmaece por cima enquanto o gráfico novo aparece.
 */
const guardados = new Map();
const rotaAtual = () => String(location.hash || '').split('?')[0];

export function guardarParaTroca(chave, alvo) {
  const svg = alvo?.querySelector('svg');
  if (!svg || !alvo.isConnected) return;
  guardados.set(chave, { copia: svg.cloneNode(true), t: agora(), rota: rotaAtual() });
}

/** Devolve true se fez a troca (aí a entrada do gráfico não roda). */
export function trocarGrafico(chave, alvo, { dur = 320 } = {}) {
  const g = guardados.get(chave);
  guardados.delete(chave);
  if (!g || !alvo || agora() - g.t > 1500 || g.rota !== rotaAtual()) return false;
  if (desligado()) return true;
  const pai = alvo.offsetParent;
  if (!pai) return true;
  const caixaPai = pai.getBoundingClientRect();
  const caixa = alvo.getBoundingClientRect();
  const veu = document.createElement('div');
  veu.className = 'mo-veu';
  veu.setAttribute('aria-hidden', 'true');
  Object.assign(veu.style, {
    left: `${caixa.left - caixaPai.left + pai.scrollLeft - pai.clientLeft}px`,
    top: `${caixa.top - caixaPai.top + pai.scrollTop - pai.clientTop}px`,
    width: `${caixa.width}px`,
  });
  veu.appendChild(g.copia);
  pai.appendChild(veu);
  const sai = animar(veu, [{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: EASE.suave, fill: 'forwards' });
  const tirar = () => veu.remove();
  sai.finished.then(tirar, tirar);
  animar(alvo, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: EASE.suave });
  return true;
}
