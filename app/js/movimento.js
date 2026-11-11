// Movimento do visual Novo: mola interrompível e as peças que andam com ela.
//
// Só vale com `data-visual="novo"` no <html>. No Clássico toda função pública
// devolve cedo e nada aqui toca o DOM: o painel fica exatamente como era.
//
// Porta do motor do preview aprovado (dev-rebrand.html, 30-motor.js), sem
// dependência nenhuma. As regras vêm da SPEC do rebranding (seções 5, 8 e 9):
//
//   - Tudo que se move por interação é MOLA, parte do valor que está na tela
//     e herda a velocidade. Interromper é redirecionar, nunca recomeçar.
//   - Parâmetros como os da Apple: amortecimento (ζ) e resposta (s). Rigidez
//     k = (2π/resposta)², atrito c = 4πζ/resposta, massa 1, subpassos de 1/240 s.
//   - Só `transform` e `opacity` animam (mais `--desfoque`, o desfoque do vidro
//     que materializa junto com a escala).
//   - Movimento reduzido: só opacidade, em tempo curto e fixo.
//
// O que usa: modais (nascem do gatilho, voltam para ele; no celular viram folha
// de baixo arrastável), toasts, indicador deslizante de segmentados e abas,
// troca de tela por esmaecer curto, o login da entrada (popover que nasce do
// botão Entrar) e a paleta ⌘K de busca.

import * as store from './store.js';

const temDOM = typeof window !== 'undefined' && typeof document !== 'undefined';
const doc = temDOM ? document : null;
const raiz = temDOM ? document.documentElement : null;

const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
const agora = () => (temDOM && window.performance ? performance.now() : Date.now());
const midia = (q) => (temDOM && window.matchMedia ? window.matchMedia(q) : null);
const mqReduzido = midia('(prefers-reduced-motion: reduce)');
const mqTransp = midia('(prefers-reduced-transparency: reduce)');
// O painel vira celular (barra de abas embaixo) aos 600 px: celular.css.
const mqCelular = midia('(max-width: 600px)');

export const ehNovo = () => !!raiz && raiz.dataset.visual === 'novo';
export const movimentoReduzido = () => !!(mqReduzido && mqReduzido.matches);
const transparenciaReduzida = () => !!(mqTransp && mqTransp.matches);
const ehCelular = () => !!(mqCelular && mqCelular.matches);
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ===================================================================== molas

// SPEC 8.2. Só os presets que o painel usa.
export const molas = {
  soltar: { amortecimento: 1.0, resposta: 0.25 },
  segmento: { amortecimento: 1.0, resposta: 0.30 },
  segmentoLancado: { amortecimento: 0.85, resposta: 0.30 },
  popoverEntra: { amortecimento: 1.0, resposta: 0.35 },
  popoverSai: { amortecimento: 1.0, resposta: 0.28 },
  folha: { amortecimento: 1.0, resposta: 0.30 },
  folhaLancada: { amortecimento: 0.80, resposta: 0.30 },
  toast: { amortecimento: 1.0, resposta: 0.35 },
  toastSai: { amortecimento: 1.0, resposta: 0.25 },
  vista: { amortecimento: 1.0, resposta: 0.22 },
  recusa: { amortecimento: 0.55, resposta: 0.22 },
};

// Repouso por unidade: px param em décimo, escala em meio milésimo.
const REPOUSO = { x: 0.1, y: 0.1, desfoque: 0.1, escala: 0.0005, escalaX: 0.0005, escalaY: 0.0005, opacidade: 0.001 };
const PROPS_TRANSFORM = ['x', 'y', 'escala', 'escalaX', 'escalaY'];
const IDENT = { x: 0, y: 0, escala: 1, escalaX: 1, escalaY: 1, desfoque: 0 };

function parametros(o) {
  const p = typeof o === 'string' ? { mola: o } : (o || {});
  const preset = p.mola ? molas[p.mola] : null;
  const zeta = p.amortecimento ?? preset?.amortecimento ?? 1;
  const resp = Math.max(0.01, p.resposta ?? preset?.resposta ?? 0.3);
  return { k: ((2 * Math.PI) / resp) ** 2, c: (4 * Math.PI * zeta) / resp };
}

// Um laço de quadros só, para todas as molas em movimento.
const corposAtivos = new Set();
const elementosSujos = new Set();
let quadroPedido = false;
let geracao = 0;
let ultimoT = 0;

// Aba escondida não pinta quadro (o requestAnimationFrame para). Nela a mola
// vai direto ao alvo: ninguém vê o caminho, e nada fica preso no meio (um modal
// transparente, uma tela em opacidade zero) esperando a aba voltar.
const escondida = () => doc.visibilityState === 'hidden';

function pedirQuadro(continuando = false) {
  if (quadroPedido) return;
  quadroPedido = true;
  if (!continuando) ultimoT = 0;
  const minha = ++geracao;
  const rodar = (t) => { if (minha === geracao) quadro(t); };
  if (escondida()) setTimeout(() => rodar(agora()), 0);
  else requestAnimationFrame(rodar);
}

// Semi-implícito, com subpassos de no máximo 1/240 s.
function passo(c, dt) {
  let resto = dt;
  while (resto > 1e-6) {
    const h = Math.min(resto, 1 / 240);
    const a = -c.k * (c.valor - c.alvo) - c.c * c.vel;
    c.vel += a * h;
    c.valor += c.vel * h;
    resto -= h;
  }
  if (Math.abs(c.valor - c.alvo) < c.eps && Math.abs(c.vel) < c.eps * 10) {
    c.valor = c.alvo;
    c.vel = 0;
    return true;
  }
  return false;
}

function quadro(t) {
  quadroPedido = false;
  const dt = ultimoT ? Math.min((t - ultimoT) / 1000, 1 / 30) : 1 / 60;
  ultimoT = t;
  const pular = escondida();
  const terminados = [];
  corposAtivos.forEach((c) => {
    let parou;
    if (pular) { c.valor = c.alvo; c.vel = 0; parou = true; } else parou = passo(c, dt);
    if (c.el) elementosSujos.add(c.el);
    if (c.aoQuadro) { try { c.aoQuadro(c.valor, c.vel); } catch (e) { console.error(e); } }
    if (parou) terminados.push(c);
  });
  elementosSujos.forEach(escrever);
  elementosSujos.clear();
  terminados.forEach((c) => { corposAtivos.delete(c); c.ativo = false; c.repousar(); });
  if (corposAtivos.size) pedirQuadro(true); else ultimoT = 0;
}

// Escondeu no meio do movimento: o quadro pedido não vem; termina agora.
if (temDOM) {
  doc.addEventListener('visibilitychange', () => {
    if (!escondida() || !corposAtivos.size) return;
    quadroPedido = false;
    pedirQuadro();
  });
}

// Estado por elemento: uma mola por propriedade (x e y independentes).
const estados = new WeakMap();
function estadoDe(el) {
  let e = estados.get(el);
  if (!e) { e = { corpos: {}, tocadas: new Set() }; estados.set(el, e); }
  return e;
}
function valorInicial(el, prop) {
  if (prop === 'opacidade') {
    const o = parseFloat(el.style.opacity || getComputedStyle(el).opacity);
    return Number.isFinite(o) ? o : 1;
  }
  if (prop === 'desfoque') {
    const d = parseFloat(el.style.getPropertyValue('--desfoque'));
    return Number.isFinite(d) ? d : 0;
  }
  return IDENT[prop];
}
function corpoDe(el, prop) {
  const e = estadoDe(el);
  let c = e.corpos[prop];
  if (!c) {
    const v = valorInicial(el, prop);
    c = { el, prop, valor: v, vel: 0, alvo: v, k: 0, c: 0, eps: REPOUSO[prop] || 0.001, ativo: false, dono: null };
    c.repousar = () => repousarCorpo(c);
    e.corpos[prop] = c;
  }
  e.tocadas.add(prop);
  return c;
}
const r3 = (v) => Math.round(v * 1000) / 1000;
function escrever(el) {
  const e = estados.get(el);
  if (!e) return;
  const v = (p) => (e.corpos[p] ? e.corpos[p].valor : IDENT[p]);
  if (PROPS_TRANSFORM.some((p) => e.tocadas.has(p))) {
    const s = v('escala');
    const sx = Math.round(s * v('escalaX') * 10000) / 10000;
    const sy = Math.round(s * v('escalaY') * 10000) / 10000;
    el.style.transform = `translate3d(${r3(v('x'))}px, ${r3(v('y'))}px, 0) scale(${sx}, ${sy})`;
  }
  if (e.tocadas.has('opacidade')) el.style.opacity = String(Math.round(limitar(v('opacidade'), 0, 1) * 1000) / 1000);
  if (e.tocadas.has('desfoque')) el.style.setProperty('--desfoque', `${Math.max(0, r3(v('desfoque')))}px`);
}
const algumTransformAtivo = (el) => {
  const e = estados.get(el);
  return !!e && PROPS_TRANSFORM.some((p) => e.corpos[p]?.ativo);
};
function repousarCorpo(c) {
  if (c.el) {
    escrever(c.el);
    if (!algumTransformAtivo(c.el) && c.el.style.willChange) c.el.style.willChange = '';
  }
  if (c.aoFimValor) { const f = c.aoFimValor; c.aoFimValor = null; try { f(); } catch (e) { console.error(e); } }
  if (c.resolverValor) { const r = c.resolverValor; c.resolverValor = null; r(); }
  if (c.dono) c.dono.corpoParou(c);
}
function esquecer(el, prop) {
  const e = estados.get(el);
  if (!e) return;
  const c = e.corpos[prop];
  if (c) { corposAtivos.delete(c); c.ativo = false; delete e.corpos[prop]; }
  e.tocadas.delete(prop);
  if (prop === 'desfoque') el.style.removeProperty('--desfoque');
  if (prop === 'opacidade') el.style.opacity = '';
}
/** Tira do elemento tudo o que o motor escreveu no transform. */
export function limparTransform(el) {
  if (!el) return;
  PROPS_TRANSFORM.forEach((p) => esquecer(el, p));
  el.style.transform = '';
  el.style.willChange = '';
}

/**
 * Anima `props` do elemento com uma mola. Chamar de novo sobre propriedade em
 * movimento mantém valor e velocidade e só troca o alvo (§3 da skill).
 * `velocidade` (px/s ou unidades/s) substitui a atual: é a entrega do gesto.
 */
export function mola(alvo, props, opcoes) {
  const o = typeof opcoes === 'string' ? { mola: opcoes } : (opcoes || {});
  const { k, c: atrito } = parametros(o);
  const reduzido = movimentoReduzido() && !o.forcar;
  let resolver;
  const anim = {
    pronto: new Promise((r) => { resolver = r; }),
    corpos: new Set(),
    resolvida: false,
    parar() { anim.corpos.forEach((c) => { corposAtivos.delete(c); c.ativo = false; c.dono = null; }); anim.fim(true); },
    fim(interrompida) {
      if (anim.resolvida) return;
      anim.resolvida = true;
      if (!interrompida && o.aoFim) { try { o.aoFim(); } catch (e) { console.error(e); } }
      resolver({ interrompida });
    },
    corpoParou(c) {
      anim.corpos.delete(c);
      c.dono = null;
      if (!anim.corpos.size) anim.fim(false);
    },
  };
  if (!alvo || !props) { anim.fim(false); return anim; }
  let algumT = false;
  for (const prop of Object.keys(props)) {
    if (!(prop in REPOUSO)) continue;
    const destino = Number(props[prop]);
    if (!Number.isFinite(destino)) continue;
    const c = corpoDe(alvo, prop);
    if (c.dono && c.dono !== anim) { const antigo = c.dono; antigo.corpos.delete(c); c.dono = null; antigo.fim(true); }
    c.alvo = destino;
    c.k = k;
    c.c = atrito;
    c.eps = o.repouso?.[prop] ?? (REPOUSO[prop] || 0.001);
    if (o.velocidade != null) {
      const vv = typeof o.velocidade === 'number' ? o.velocidade : o.velocidade[prop];
      if (vv != null && Number.isFinite(vv)) c.vel = vv;
    }
    if (reduzido && PROPS_TRANSFORM.includes(prop)) {
      c.valor = destino; c.vel = 0;
      corposAtivos.delete(c); c.ativo = false;
      elementosSujos.add(alvo);
      continue;
    }
    c.dono = anim;
    anim.corpos.add(c);
    c.ativo = true;
    corposAtivos.add(c);
    if (PROPS_TRANSFORM.includes(prop)) algumT = true;
  }
  if (algumT) alvo.style.willChange = 'transform';
  if (!anim.corpos.size) { escrever(alvo); elementosSujos.delete(alvo); anim.fim(false); } else pedirQuadro();
  return anim;
}

/** Escreve sem animar e para essas molas (arrasto 1:1). */
export function definir(alvo, props) {
  if (!alvo) return;
  for (const prop of Object.keys(props || {})) {
    if (!(prop in REPOUSO)) continue;
    const v = Number(props[prop]);
    if (!Number.isFinite(v)) continue;
    const c = corpoDe(alvo, prop);
    if (c.dono) { const a = c.dono; a.corpos.delete(c); c.dono = null; a.fim(true); }
    corposAtivos.delete(c);
    c.ativo = false;
    c.valor = v; c.alvo = v; c.vel = 0;
  }
  escrever(alvo);
}

/** Soma ao valor presente sem perder a velocidade (FLIP de quem foi empurrado). */
function deslocar(alvo, prop, delta) {
  const c = corpoDe(alvo, prop);
  c.valor += delta;
  escrever(alvo);
}

export function valores(alvo) {
  const e = estados.get(alvo);
  const r = {};
  for (const p of ['x', 'y', 'escala', 'escalaX', 'escalaY', 'opacidade', 'desfoque']) {
    r[p] = e?.corpos[p] ? e.corpos[p].valor : (p === 'opacidade' && alvo ? valorInicial(alvo, p) : IDENT[p]);
  }
  return r;
}

export function parar(alvo, props) {
  const e = estados.get(alvo);
  if (!e) return;
  for (const p of props || Object.keys(e.corpos)) {
    const c = e.corpos[p];
    if (!c) continue;
    if (c.dono) { const a = c.dono; a.corpos.delete(c); c.dono = null; a.fim(true); }
    corposAtivos.delete(c);
    c.ativo = false;
    c.alvo = c.valor;
    c.vel = 0;
  }
  if (!algumTransformAtivo(alvo)) alvo.style.willChange = '';
}

/** Mola de um número solto (indicador de segmento). `redirecionar` reativa. */
function molaValor(o) {
  const par = parametros(o);
  const c = {
    el: null, prop: 'valor', valor: Number(o.de) || 0, vel: Number(o.velocidade) || 0,
    alvo: Number(o.para), k: par.k, c: par.c, eps: o.repouso ?? 0.001,
    ativo: false, dono: null, aoQuadro: o.aoQuadro, aoFimValor: null, resolverValor: null,
  };
  c.repousar = () => repousarCorpo(c);
  const iniciar = () => { c.ativo = true; corposAtivos.add(c); pedirQuadro(); };
  iniciar();
  return {
    redirecionar(para, velocidade, preset) {
      c.alvo = Number(para);
      if (preset) { const p = parametros(preset); c.k = p.k; c.c = p.c; }
      if (velocidade != null && Number.isFinite(velocidade)) c.vel = velocidade;
      if (!c.ativo) iniciar();
    },
    fixar(v) { corposAtivos.delete(c); c.ativo = false; c.valor = v; c.alvo = v; c.vel = 0; },
    get valor() { return c.valor; },
  };
}

// ==================================================================== gestos

/** Onde o gesto vai parar (a projeção da Apple, §6 da skill). */
export const projetar = (v, taxa = 0.998) => ((v / 1000) * taxa) / (1 - taxa);

/** Borda elástica (§9): quanto mais passa, menos acompanha. */
export function elastico(excesso, dimensao, constante = 0.55) {
  if (!excesso) return 0;
  const d = Math.max(1, dimensao);
  return Math.sign(excesso) * (1 - 1 / ((Math.abs(excesso) * constante) / d + 1)) * d;
}

// Velocidade por regressão linear dos últimos 100 ms (SPEC 8.3).
function velocidade(amostras, chave) {
  if (amostras.length < 2) return 0;
  const ult = amostras[amostras.length - 1];
  if (agora() - ult.t > 50) return 0;
  const janela = amostras.filter((a) => ult.t - a.t <= 100);
  if (janela.length < 2) return 0;
  const n = janela.length;
  let st = 0, sv = 0, stt = 0, stv = 0;
  for (const a of janela) { const t = a.t - ult.t; st += t; sv += a[chave]; stt += t * t; stv += t * a[chave]; }
  const den = n * stt - st * st;
  if (Math.abs(den) < 1e-9) return 0;
  return ((n * stv - st * sv) / den) * 1000;
}

/**
 * Arrasto com histerese de 10 px, eixo decidido no primeiro movimento e
 * velocidade na soltura. Com eixo 'y', um primeiro movimento horizontal
 * desiste e deixa a página rolar (detecção em paralelo, §10).
 */
export function arrastar(el, o = {}) {
  const eixo = o.eixo || 'livre';
  const hist = o.histerese ?? 10;
  if (o.touchAction !== false) el.style.touchAction = eixo === 'x' ? 'pan-y' : eixo === 'y' ? 'pan-x' : 'none';
  let g = null;
  const fimDoc = () => {
    window.removeEventListener('pointermove', mover, true);
    window.removeEventListener('pointerup', soltar, true);
    window.removeEventListener('pointercancel', cancelar, true);
  };
  const engolirClique = () => {
    const f = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    el.addEventListener('click', f, { capture: true, once: true });
    requestAnimationFrame(() => requestAnimationFrame(() => el.removeEventListener('click', f, { capture: true })));
  };
  const chamar = (fn, arg) => { if (!fn) return undefined; try { return fn(arg); } catch (e) { console.error(e); return undefined; } };
  function baixar(ev) {
    if (g) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (o.pegar && o.pegar(ev) === false) return;
    g = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, iniciado: false, amostras: [{ t: agora(), x: ev.clientX, y: ev.clientY }] };
    chamar(o.aoPressionar, { x: ev.clientX, y: ev.clientY, evento: ev });
    window.addEventListener('pointermove', mover, true);
    window.addEventListener('pointerup', soltar, true);
    window.addEventListener('pointercancel', cancelar, true);
  }
  function mover(ev) {
    if (!g || ev.pointerId !== g.id) return;
    g.amostras.push({ t: agora(), x: ev.clientX, y: ev.clientY });
    if (g.amostras.length > 40) g.amostras.splice(0, g.amostras.length - 40);
    const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
    if (!g.iniciado) {
      if (Math.hypot(dx, dy) < hist) return;
      const errado = (eixo === 'x' && Math.abs(dy) > Math.abs(dx)) || (eixo === 'y' && Math.abs(dx) > Math.abs(dy));
      const ok = !errado && chamar(o.aoIniciar, { x0: g.x0, y0: g.y0, x: ev.clientX, y: ev.clientY, evento: ev }) !== false;
      if (!ok) { g = null; fimDoc(); chamar(o.aoCancelar); return; }
      g.iniciado = true;
      try { el.setPointerCapture(ev.pointerId); } catch { /* sem captura */ }
    }
    if (ev.cancelable && ev.pointerType !== 'mouse') ev.preventDefault();
    chamar(o.aoMover, { dx, dy, vx: velocidade(g.amostras, 'x'), vy: velocidade(g.amostras, 'y'), evento: ev });
  }
  function soltar(ev) {
    if (!g || ev.pointerId !== g.id) return;
    const e = g; g = null; fimDoc();
    e.amostras.push({ t: agora(), x: ev.clientX, y: ev.clientY });
    if (e.iniciado) {
      engolirClique();
      chamar(o.aoSoltar, { dx: ev.clientX - e.x0, dy: ev.clientY - e.y0, vx: velocidade(e.amostras, 'x'), vy: velocidade(e.amostras, 'y'), evento: ev });
    } else chamar(o.aoTocar, { evento: ev });
  }
  function cancelar(ev) {
    if (!g || ev.pointerId !== g.id) return;
    g = null; fimDoc();
    chamar(o.aoCancelar);
  }
  el.addEventListener('pointerdown', baixar);
  return { destruir() { el.removeEventListener('pointerdown', baixar); fimDoc(); g = null; } };
}

// Tempo fixo só para opacidade (SPEC 8.5): movimento reduzido e troca de tela.
const esmaecendo = new WeakMap();
export function esmaecer(el, para, ms = 150) {
  return new Promise((resolve) => {
    if (!el) { resolve(); return; }
    esmaecendo.get(el)?.cancelar();
    parar(el, ['opacidade']);
    const de = valores(el).opacidade;
    if (ms <= 0 || escondida() || Math.abs(de - para) < 0.001) { definir(el, { opacidade: para }); resolve(); return; }
    const t0 = agora();
    let vivo = true;
    esmaecendo.set(el, { cancelar() { vivo = false; resolve(); } });
    const q = () => {
      if (!vivo) return;
      const t = limitar((agora() - t0) / ms, 0, 1);
      definir(el, { opacidade: de + (para - de) * (1 - (1 - t) ** 3) });
      if (t < 1) requestAnimationFrame(q);
      else { vivo = false; esmaecendo.delete(el); resolve(); }
    };
    requestAnimationFrame(q);
  });
}

// Vibração só em momento causal (SPEC 8.4).
const VIBRA = { encaixe: 8, erro: 12 };
function vibrar(momento) {
  try { if (navigator.vibrate && VIBRA[momento]) navigator.vibrate(VIBRA[momento]); } catch { /* sem vibração */ }
}

// ================================================================ camadas

/**
 * Materializar (SPEC 5.3): escala, opacidade e desfoque de fundo juntos, na
 * mesma mola; a saída é o mesmo caminho ao contrário. Movimento reduzido: só
 * opacidade.
 */
function materializar(el, entrando, { inicio = { escala: 0.96 }, mola: preset, desfoque = 0, novo = false, msReduzido = 150 } = {}) {
  const neutro = { x: 0, y: 0, escala: 1, escalaX: 1, escalaY: 1 };
  const anima = desfoque > 0 && !transparenciaReduzida();
  if (movimentoReduzido()) {
    definir(el, neutro);
    if (novo) definir(el, { opacidade: 0 });
    return esmaecer(el, entrando ? 1 : 0, msReduzido);
  }
  if (entrando) {
    if (novo) {
      definir(el, { ...neutro, ...inicio, opacidade: 0 });
      if (anima) definir(el, { desfoque: 0 });
    }
    const alvo = { ...neutro, opacidade: 1 };
    if (anima) alvo.desfoque = desfoque;
    return mola(el, alvo, { mola: preset, aoFim: () => { if (anima) esquecer(el, 'desfoque'); } }).pronto;
  }
  const alvo = { ...neutro, ...inicio, opacidade: 0 };
  if (anima) {
    if (!estados.get(el)?.corpos.desfoque) definir(el, { desfoque });
    alvo.desfoque = 0;
  }
  return mola(el, alvo, { mola: preset }).pronto;
}

/** A geometria que leva o elemento, no lugar final, até o retângulo da origem. */
function geometriaDaOrigem(el, origem) {
  if (!(origem instanceof Element) || !origem.isConnected || !origem.getClientRects().length) return { escala: 0.96 };
  const ro = origem.getBoundingClientRect();
  const antes = el.style.transform;
  el.style.transform = 'none';
  const rf = el.getBoundingClientRect();
  el.style.transform = antes;
  if (!rf.width || !rf.height) return { escala: 0.96 };
  return {
    x: (ro.left + ro.width / 2) - (rf.left + rf.width / 2),
    y: (ro.top + ro.height / 2) - (rf.top + rf.height / 2),
    escalaX: limitar(ro.width / rf.width, 0.05, 1),
    escalaY: limitar(ro.height / rf.height, 0.05, 1),
  };
}

// O último elemento pressionado: é dele que o modal nasce e para ele que volta.
let gatilho = { el: null, t: 0 };
function origemRecente() {
  const el = gatilho.el;
  return el && el.isConnected && agora() - gatilho.t < 4000 ? el : null;
}

// O fundo recua um pouco atrás da tarefa modal, na mesma mola dela (SPEC 5.4).
function recuar() {
  const principal = doc.querySelector('.app > .principal');
  if (!principal) return;
  const abertos = doc.querySelectorAll('#modais > .modal-fundo:not([data-saindo])').length;
  const escala = abertos ? 1 - 0.015 * abertos : 1;
  if (movimentoReduzido() || ehCelular()) { if (escala === 1) limparTransform(principal); return; }
  principal.style.transformOrigin = '50% 30%';
  mola(principal, { escala }, 'folha').pronto.then((r) => {
    if (!r.interrompida && escala === 1) limparTransform(principal);
  });
}

// ---------------------------------------------------------------- modais

const modais = new WeakMap();

/**
 * Chamado pelo `ui.abrirModal` depois de pôr o fundo em #modais.
 * `fechar` é o `fecharModal` do ui.js, para o gesto fechar pelo mesmo caminho
 * que o botão (e resolver quem espera a resposta).
 */
export function entrarModal(fundo, { fechar } = {}) {
  if (!ehNovo() || !fundo) return;
  const modal = fundo.querySelector('.modal');
  if (!modal) return;
  // Quem ainda está saindo perde os ids: o modal novo pode repetir os mesmos.
  doc.querySelectorAll('#modais > .modal-fundo[data-saindo] [id]').forEach((n) => n.removeAttribute('id'));

  const veu = doc.createElement('div');
  veu.className = 'modal-veu';
  veu.setAttribute('aria-hidden', 'true');
  fundo.prepend(veu);

  const folha = ehCelular();
  fundo.classList.toggle('modal-folha', folha);
  const est = { origem: folha ? null : origemRecente(), folha, fechar, vSaida: 0 };
  modais.set(fundo, est);

  definir(veu, { opacidade: 0 });
  if (movimentoReduzido()) {
    esmaecer(veu, 1, 200);
    definir(modal, { opacidade: 0 });
    esmaecer(modal, 1, 200);
  } else {
    mola(veu, { opacidade: 1 }, 'folha');
    if (folha) {
      definir(modal, { y: modal.offsetHeight + 24 });
      mola(modal, { y: 0 }, 'folha');
    } else {
      materializar(modal, true, { mola: 'folha', desfoque: 40, novo: true, inicio: geometriaDaOrigem(modal, est.origem) });
    }
  }
  recuar();
  if (folha) ligarFolha(fundo, modal, est);
}

/** Chamado pelo `ui.fecharModal`. Sai pelo caminho da entrada e só então some. */
export function sairModal(fundo) {
  const est = modais.get(fundo);
  if (!fundo) return;
  if (!ehNovo() || !est) { fundo.remove(); return; }
  if (fundo.dataset.saindo) return;
  fundo.dataset.saindo = 'true';
  fundo.setAttribute('inert', '');
  const modal = fundo.querySelector('.modal');
  const veu = fundo.querySelector('.modal-veu');
  let saida;
  if (movimentoReduzido()) {
    saida = Promise.all([esmaecer(modal, 0, 200), esmaecer(veu, 0, 200)]);
  } else {
    mola(veu, { opacidade: 0 }, 'folha');
    if (est.folha) {
      const v = est.vSaida || 0;
      saida = mola(modal, { y: modal.offsetHeight + 24 }, { mola: Math.abs(v) > 300 ? 'folhaLancada' : 'folha', velocidade: v }).pronto;
    } else {
      saida = materializar(modal, false, { mola: 'folha', desfoque: 40, inicio: geometriaDaOrigem(modal, est.origem) });
    }
  }
  recuar();
  saida.then(() => fundo.remove());
}

/**
 * No celular o modal é uma folha de baixo: arrasto 1:1 pela alça e pelo
 * cabeçalho (e pelo corpo quando está rolado no topo), soltura com projeção e
 * decisão pelo sinal da velocidade, elástico para cima.
 */
function ligarFolha(fundo, modal, est) {
  const alca = doc.createElement('div');
  alca.className = 'modal-alca';
  alca.setAttribute('aria-hidden', 'true');
  modal.prepend(alca);
  const cab = modal.querySelector('.modal-cabeca');
  const corpo = modal.querySelector('.modal-corpo');

  let y0 = 0;
  const pegar = () => { parar(modal, ['y']); y0 = valores(modal).y; };
  const mover = ({ dy }) => {
    let y = y0 + dy;
    if (y < 0) y = -elastico(-y, window.innerHeight);
    definir(modal, { y });
  };
  const voltar = (v = 0) => {
    if (fundo.dataset.saindo) return;
    if (movimentoReduzido()) { definir(modal, { y: 0 }); return; }
    mola(modal, { y: 0 }, { mola: Math.abs(v) > 300 ? 'folhaLancada' : 'folha', velocidade: v, forcar: true });
  };
  const soltar = ({ vy }) => {
    const y = valores(modal).y;
    const fecha = Math.abs(vy) >= 200 ? vy > 0 : y + projetar(vy, 0.99) > modal.offsetHeight * 0.4;
    if (fecha) {
      est.vSaida = vy;
      if (est.fechar) est.fechar(); else sairModal(fundo);
      return;
    }
    voltar(vy);
    vibrar('encaixe');
  };
  const semControle = (ev) => !ev.target.closest('button, a, input, select, textarea, label');
  arrastar(alca, { eixo: 'y', aoPressionar: pegar, aoMover: mover, aoSoltar: soltar, aoTocar: () => voltar(), aoCancelar: () => voltar() });
  alca.style.touchAction = 'none';
  if (cab) arrastar(cab, { eixo: 'y', pegar: semControle, aoPressionar: pegar, aoMover: mover, aoSoltar: soltar, aoTocar: () => voltar(), aoCancelar: () => voltar() });
  if (corpo) {
    arrastar(corpo, {
      eixo: 'y', touchAction: false, pegar: semControle,
      aoIniciar: ({ y0: a, y: b }) => { if (corpo.scrollTop > 0 || b < a) return false; pegar(); return true; },
      aoMover: mover, aoSoltar: soltar, aoCancelar: () => voltar(),
    });
  }
}

// ---------------------------------------------------------------- toasts

/** Reposiciona quem foi empurrado pela mudança, a partir de onde estava. */
function empurrados(caixa, mudar) {
  const irmaos = caixa ? [...caixa.children].filter((n) => !n.dataset.saindo) : [];
  const antes = new Map(irmaos.map((n) => [n, n.getBoundingClientRect().top]));
  mudar();
  if (movimentoReduzido()) return;
  antes.forEach((topo, n) => {
    if (!n.isConnected || n.dataset.arrastando) return;
    const d = topo - n.getBoundingClientRect().top;
    if (Math.abs(d) < 0.5) return;
    deslocar(n, 'y', d);
    mola(n, { y: 0 }, 'toast');
  });
}

/** Põe o toast na caixa (quem já estava sobe junto) e o faz materializar. */
export function mostrarToast(caixa, item) {
  if (!ehNovo()) { caixa.appendChild(item); return; }
  empurrados(caixa, () => caixa.appendChild(item));
  if (movimentoReduzido()) {
    definir(item, { opacidade: 0 });
    esmaecer(item, 1, 150);
  } else {
    const anima = !transparenciaReduzida();
    definir(item, { y: 16, opacidade: 0 });
    if (anima) definir(item, { desfoque: 0 });
    const alvo = { y: 0, opacidade: 1 };
    if (anima) alvo.desfoque = 40;
    mola(item, alvo, { mola: 'toast', aoFim: () => { if (anima) esquecer(item, 'desfoque'); } });
  }
  ligarArrastoToast(item);
}

/** Tira o toast: pelo tempo desce e some; arrastado, sai na velocidade do dedo. */
export function tirarToast(item, { velocidade: v = 0, lateral = false } = {}) {
  if (!item || item.dataset.saindo) return;
  if (item.dataset.arrastando) { item.dataset.expirou = 'true'; return; }
  item.dataset.saindo = 'true';
  const sair = () => empurrados(item.parentElement, () => item.remove());
  if (movimentoReduzido()) { esmaecer(item, 0, 150).then(sair); return; }
  let alvo = { y: 16, opacidade: 0 };
  let preset = 'toast';
  if (lateral) {
    preset = 'toastSai';
    alvo = ehCelular() ? { y: item.offsetHeight + 60, opacidade: 0 } : { x: Math.sign(v || 1) * (item.offsetWidth + 40), opacidade: 0 };
  }
  mola(item, alvo, { mola: preset, velocidade: lateral ? (ehCelular() ? { y: v } : { x: v }) : undefined }).pronto.then(sair);
}

function ligarArrastoToast(item) {
  const eixoY = ehCelular();
  arrastar(item, {
    eixo: eixoY ? 'y' : 'x',
    pegar: (ev) => !ev.target.closest('button, a'),
    aoIniciar: () => { item.dataset.arrastando = 'true'; parar(item, ['x', 'y']); },
    aoMover: ({ dx, dy }) => {
      if (eixoY) definir(item, { y: dy > 0 ? dy : -elastico(-dy, 120) });
      else definir(item, { x: dx });
    },
    aoSoltar: ({ dx, dy, vx, vy }) => {
      delete item.dataset.arrastando;
      const d = eixoY ? dy : dx;
      const v = eixoY ? vy : vx;
      const proj = d + projetar(v, 0.99);
      const limite = (eixoY ? item.offsetHeight : item.offsetWidth) * 0.5;
      const dispensa = eixoY ? proj > limite : Math.abs(proj) > limite;
      const voltando = Math.abs(v) >= 200 && d !== 0 && Math.sign(v) !== Math.sign(d);
      if (dispensa && !voltando) { tirarToast(item, { velocidade: v || Math.sign(d) * 400, lateral: true }); return; }
      mola(item, eixoY ? { y: 0 } : { x: 0 }, { mola: 'toast', velocidade: v });
      if (item.dataset.expirou) { delete item.dataset.expirou; tirarToast(item); }
    },
    aoCancelar: () => { delete item.dataset.arrastando; mola(item, { x: 0, y: 0 }, 'toast'); },
  });
}

// ===================================================== segmentados e abas

/*
 * O indicador desliza entre as opções em vez de o fundo pular de botão em
 * botão. É um elemento a mais dentro do grupo (com `so-novo`, que o esconde no
 * Clássico), posicionado pelo motor sobre o botão ativo.
 *
 * As telas redesenham o grupo inteiro ao escolher (o período, por exemplo,
 * redesenha o topo). Para o indicador não nascer já no lugar, o pressionar
 * guarda onde ele estava, e o grupo que renasce com as mesmas opções parte de
 * lá. Sem pressionar recente, ele aparece no lugar, sem movimento à toa.
 */
// Desde a branch movimento também os segmentados e abas da Guia, o Ver como e as abas da carteira (motion.css).
const SEL_GRUPO = '.segmento, .ati-abas, .gui-seg, .gui-abas, .cs-vercomo, .cs-abas';
const grupos = new Map();
const memoria = new Map();
const chaveDoGrupo = (el) => `${el.className}|${[...el.children].filter((n) => !n.classList.contains('seg-indicador')).map((n) => n.textContent.trim()).join('|')}`;
const ativoDoGrupo = (el) => el.querySelector(':scope > :is(.ativo, .ativa, .gui-on, .on):not([hidden])');

function ligarGrupo(el) {
  if (grupos.has(el)) return;
  const ind = doc.createElement('span');
  ind.className = 'seg-indicador so-novo';
  ind.setAttribute('aria-hidden', 'true');
  el.dataset.indicador = '';
  el.appendChild(ind);

  const v = { x: 0, y: 0, w: 0, h: 0 };
  const molasDoGrupo = {};
  let posicionado = false;
  const pintar = () => {
    ind.style.transform = `translate3d(${r3(v.x)}px, ${r3(v.y)}px, 0)`;
    ind.style.width = `${Math.max(0, r3(v.w))}px`;
    ind.style.height = `${Math.max(0, r3(v.h))}px`;
  };
  const fixar = (a) => {
    Object.assign(v, a);
    for (const k of Object.keys(molasDoGrupo)) molasDoGrupo[k].fixar(v[k]);
    pintar();
  };
  const ir = (animar, de) => {
    /*
     * Grupo que saiu do documento (a tela trocou o innerHTML) não se mexe mais.
     * Antes o teste era `ind.isConnected`, que é falso para todo filho de um nó
     * solto: o appendChild movia o indicador para o mesmo lugar, o observador
     * via a remoção e a inserção, chamava `ir` de novo, e o laço de microtarefas
     * travava a página (Trade Ideas → Apresentar). A varredura desliga o grupo.
     */
    if (!el.isConnected) return;
    if (ind.parentNode !== el) el.appendChild(ind);
    const b = ativoDoGrupo(el);
    if (!b || !b.offsetWidth) { ind.style.opacity = '0'; return; }
    const a = { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
    if (de) { fixar(de); posicionado = true; }
    if (!animar || !posicionado) { fixar(a); ind.style.opacity = '1'; posicionado = true; return; }
    if (movimentoReduzido()) {
      fixar(a);
      definir(ind, { opacidade: 0 });
      esmaecer(ind, 1, 120);
      return;
    }
    ind.style.opacity = '1';
    animouEm = agora();
    for (const k of Object.keys(a)) {
      if (molasDoGrupo[k]) molasDoGrupo[k].redirecionar(a[k], null, 'segmento');
      else molasDoGrupo[k] = molaValor({ de: v[k], para: a[k], mola: 'segmento', repouso: 0.1, aoQuadro: (val) => { v[k] = val; pintar(); } });
    }
  };

  const observador = new MutationObserver((lista) => {
    if (!lista.some((m) => (m.type === 'attributes' ? m.target !== ind : [...m.removedNodes].includes(ind) || m.addedNodes.length))) return;
    // Mudou no lugar: a lembrança do toque já foi usada aqui.
    memoria.delete(chaveDoGrupo(el));
    ir(true);
  });
  observador.observe(el, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });
  /*
   * O ResizeObserver dispara ao observar e quando o grupo muda de largura, o que acontece na
   * própria escolha (o ativo fica em negrito). Fixar ali matava a mola no primeiro quadro e o
   * indicador pulava: durante a viagem ele só redireciona.
   */
  let animouEm = -Infinity;
  const redimensionar = window.ResizeObserver ? new ResizeObserver(() => ir(agora() - animouEm < 700)) : null;
  redimensionar?.observe(el);

  grupos.set(el, {
    ind,
    guardar() { if (ind.isConnected && ind.style.opacity !== '0') memoria.set(chaveDoGrupo(el), { rect: ind.getBoundingClientRect(), t: agora() }); },
    desligar() { observador.disconnect(); redimensionar?.disconnect(); ind.remove(); delete el.dataset.indicador; },
  });

  // Renasceu das mesmas opções logo depois de um toque: parte de onde estava.
  const chave = chaveDoGrupo(el);
  const lembrada = memoria.get(chave);
  memoria.delete(chave);
  if (lembrada && agora() - lembrada.t < 2500) {
    const r = el.getBoundingClientRect();
    ir(true, {
      x: lembrada.rect.left - r.left - el.clientLeft + el.scrollLeft,
      y: lembrada.rect.top - r.top - el.clientTop + el.scrollTop,
      w: lembrada.rect.width,
      h: lembrada.rect.height,
    });
  } else ir(false);
}

function varrerGrupos() {
  for (const [el, g] of grupos) if (!el.isConnected) { g.desligar(); grupos.delete(el); }
  if (!ehNovo()) return;
  doc.querySelectorAll(SEL_GRUPO).forEach(ligarGrupo);
}

function desligarGrupos() {
  for (const g of grupos.values()) g.desligar();
  grupos.clear();
}

// ========================================================== troca de tela

/*
 * Navegação lateral não é espacial: a tela nova entra por opacidade e sobe 4 px, na
 * mola `vista` (≈ 220 ms), sem deslizar de lado. Troca de período na mesma tela não
 * esmaece: ali o que muda é número, e número não pisca. O transform sai ao fim: com
 * ele de pé, todo `position: fixed` de dentro da tela (modal da Guia) passaria a ser
 * relativo à tela.
 */
let rotaAnterior = null;
let trocaEm = 0;
let ultimaEsmaecida = null;
const rotaDoHash = () => String(location.hash || '').split('?')[0];

function aoTrocarRota() {
  const rota = rotaDoHash();
  if (rota !== rotaAnterior) trocaEm = agora();
  rotaAnterior = rota;
}

function esmaecerTela(no) {
  if (!ehNovo() || agora() - trocaEm > 1500) return;
  // O esqueleto já entrou esmaecendo: o conteúdo que o substitui parte do meio.
  const deEsqueleto = ultimaEsmaecida && !ultimaEsmaecida.isConnected && ultimaEsmaecida.querySelector('.esqueleto');
  ultimaEsmaecida = no;
  if (movimentoReduzido()) { definir(no, { opacidade: deEsqueleto ? 0.5 : 0 }); esmaecer(no, 1, 150); return; }
  definir(no, { opacidade: deEsqueleto ? 0.5 : 0, y: 4 });
  mola(no, { opacidade: 1, y: 0 }, { mola: 'vista', aoFim: () => limparTransform(no) });
}

// ==================================================== entrada e login

/*
 * No Novo o login não cobre a entrada: ele nasce do botão Entrar, como um
 * popover sem véu (SPEC 5.4, painel paralelo). No celular é folha de baixo,
 * arrastável. O formulário continua o do main.js; aqui só muda onde ele fica e
 * como chega e sai.
 */
const caixasLogin = new WeakMap();

function posicionarLogin(caixa) {
  const form = caixa.querySelector('form');
  const botao = doc.getElementById('pt-entrar');
  if (!form) return;
  if (ehCelular() || !botao || !botao.getClientRects().length) {
    Object.assign(form.style, { left: '', top: '', transformOrigin: '50% 100%' });
    return;
  }
  const r = botao.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight, m = 12, gap = 10;
  const w = form.offsetWidth, h = form.offsetHeight;
  const cabeEmbaixo = vh - r.bottom - gap - m >= h;
  const top = cabeEmbaixo || r.top - gap - m < h ? Math.min(r.bottom + gap, vh - h - m) : r.top - gap - h;
  const left = limitar(r.left, m, Math.max(m, vw - w - m));
  form.style.left = `${Math.round(left)}px`;
  form.style.top = `${Math.round(Math.max(m, top))}px`;
  const ox = limitar(r.left + r.width / 2 - left, 0, w);
  form.style.transformOrigin = `${Math.round(ox)}px ${top >= r.bottom ? 0 : h}px`;
}

function entrarLogin(caixa) {
  const form = caixa.querySelector('form');
  if (!form || caixasLogin.has(caixa)) return;
  const folha = ehCelular();
  caixa.classList.add('pt-caixa-ancorada');
  caixa.classList.toggle('pt-caixa-folha', folha);
  const fechar = caixa.querySelector('#l-fechar');
  if (fechar) form.prepend(fechar);
  const botao = doc.getElementById('pt-entrar');
  botao?.setAttribute('aria-expanded', 'true');

  const porta = caixa.closest('.porta');
  const aoMudar = () => posicionarLogin(caixa);
  window.addEventListener('resize', aoMudar);
  porta?.addEventListener('scroll', aoMudar, { passive: true });

  // Fora do popover: fecha no soltar, e só se o pressionar também foi fora.
  let pressionouFora = false;
  const baixar = (ev) => { pressionouFora = !form.contains(ev.target) && !botao?.contains(ev.target); };
  const subir = (ev) => {
    if (pressionouFora && !form.contains(ev.target) && !botao?.contains(ev.target)) fechar?.click();
    pressionouFora = false;
  };
  if (!folha) {
    doc.addEventListener('pointerdown', baixar, true);
    doc.addEventListener('pointerup', subir, true);
  }

  // Recusa: a sacudida curta do "não" do macOS, uma vez por erro.
  const erro = caixa.querySelector('#l-erro');
  const obsErro = erro ? new MutationObserver(() => {
    if (erro.classList.contains('esconde')) return;
    vibrar('erro');
    if (!movimentoReduzido()) mola(form, { x: 0 }, { mola: 'recusa', velocidade: { x: 440 } });
  }) : null;
  obsErro?.observe(erro, { attributes: true, attributeFilter: ['class'] });

  const est = {
    folha,
    vSaida: 0,
    desligar() {
      window.removeEventListener('resize', aoMudar);
      porta?.removeEventListener('scroll', aoMudar);
      doc.removeEventListener('pointerdown', baixar, true);
      doc.removeEventListener('pointerup', subir, true);
      obsErro?.disconnect();
      botao?.setAttribute('aria-expanded', 'false');
    },
  };
  caixasLogin.set(caixa, est);

  posicionarLogin(caixa);
  if (folha) {
    definir(caixa, { opacidade: 0 });
    if (movimentoReduzido()) { esmaecer(caixa, 1, 200); definir(form, { opacidade: 0 }); esmaecer(form, 1, 200); }
    else {
      mola(caixa, { opacidade: 1 }, 'folha');
      definir(form, { y: form.offsetHeight + 24 });
      mola(form, { y: 0 }, 'folha');
    }
    ligarFolhaLogin(caixa, form, est, fechar);
  } else {
    materializar(form, true, { mola: 'popoverEntra', desfoque: 28, novo: true });
  }
}

function ligarFolhaLogin(caixa, form, est, fechar) {
  const alca = doc.createElement('div');
  alca.className = 'modal-alca';
  alca.setAttribute('aria-hidden', 'true');
  form.prepend(alca);
  let y0 = 0;
  const pegar = () => { parar(form, ['y']); y0 = valores(form).y; };
  const mover = ({ dy }) => { let y = y0 + dy; if (y < 0) y = -elastico(-y, window.innerHeight); definir(form, { y }); };
  const voltar = (v = 0) => { if (!caixa.dataset.saindo) mola(form, { y: 0 }, { mola: Math.abs(v) > 300 ? 'folhaLancada' : 'folha', velocidade: v, forcar: true }); };
  const soltar = ({ vy }) => {
    const y = valores(form).y;
    const fecha = Math.abs(vy) >= 200 ? vy > 0 : y + projetar(vy, 0.99) > form.offsetHeight * 0.4;
    if (fecha) { est.vSaida = vy; fechar?.click(); return; }
    voltar(vy);
    vibrar('encaixe');
  };
  arrastar(alca, { eixo: 'y', aoPressionar: pegar, aoMover: mover, aoSoltar: soltar, aoTocar: () => voltar(), aoCancelar: () => voltar() });
  alca.style.touchAction = 'none';
  const cab = form.querySelector('h3');
  if (cab) arrastar(cab, { eixo: 'y', aoPressionar: pegar, aoMover: mover, aoSoltar: soltar, aoTocar: () => voltar(), aoCancelar: () => voltar() });
}

/** O main.js tira a caixa de uma vez; ela volta só para sair pelo caminho de entrada. */
function sairLogin(caixa, pai) {
  const est = caixasLogin.get(caixa);
  if (!est || caixa.dataset.saindo || !pai?.isConnected) return;
  caixa.dataset.saindo = 'true';
  caixa.setAttribute('inert', '');
  est.desligar();
  pai.appendChild(caixa);
  const form = caixa.querySelector('form');
  let saida;
  if (movimentoReduzido()) saida = Promise.all([esmaecer(form, 0, 150), esmaecer(caixa, 0, 150)]);
  else if (est.folha) {
    const v = est.vSaida || 0;
    mola(caixa, { opacidade: 0 }, 'folha');
    saida = mola(form, { y: form.offsetHeight + 24 }, { mola: Math.abs(v) > 300 ? 'folhaLancada' : 'folha', velocidade: v }).pronto;
  } else saida = materializar(form, false, { mola: 'popoverSai', desfoque: 28 });
  saida.then(() => caixa.remove());
  doc.getElementById('pt-entrar')?.focus({ preventScroll: true });
}

// ============================================================= paleta ⌘K

/*
 * A busca que o painel já tem (papéis por código ou nome, a mesma do hub de
 * Ações), mais as carteiras e as telas do menu, num lugar só: ⌘K, Ctrl+K ou
 * "/" fora de campo. Sem véu: é painel paralelo, não tarefa modal.
 */
let paleta = null;

function itensDasTelas() {
  return [...doc.querySelectorAll('#nav a.nav-item[data-rota]')]
    .filter((a) => !a.classList.contains('esconde') && a.getAttribute('href'))
    .map((a) => ({ grupo: 'Telas', rotulo: a.textContent.trim(), destino: a.getAttribute('href') }));
}

function itensDasCarteiras() {
  let lista = [];
  try { lista = store.carteiras(); } catch { lista = []; }
  return lista.map((c) => ({ grupo: 'Carteiras', rotulo: c.nome, detalhe: 'Resumo', destino: `#/${c.id}/resumo`, cor: c.cor }));
}

let listaDePapeis = null;
let carregandoPapeis = null;
function garantirPapeis() {
  if (listaDePapeis || carregandoPapeis) return;
  let pode = false;
  try { pode = store.temAba('ativo'); } catch { pode = false; }
  if (!pode) { listaDePapeis = []; return; }
  carregandoPapeis = import('./ativo/comum.js')
    .then(async (comum) => {
      const hub = await comum.pegarAtivo();
      listaDePapeis = { itens: Array.isArray(hub?.busca) ? hub.busca : [], comum };
    })
    .catch(() => { listaDePapeis = []; })
    .finally(() => { carregandoPapeis = null; paleta?.desenhar(); });
}

function resultados(termo) {
  const q = semAcento(termo).trim();
  const bate = (t) => semAcento(t).includes(q);
  const telas = itensDasTelas();
  const carteiras = itensDasCarteiras();
  if (!q) return [...carteiras.slice(0, 6), ...telas];
  const papeis = listaDePapeis?.comum
    ? listaDePapeis.comum.filtrarBusca(listaDePapeis.itens, termo, { limite: 6 })
      .map((p) => ({ grupo: 'Papéis', rotulo: p.t, detalhe: p.n || '', destino: listaDePapeis.comum.linkEmpresa(p.t) }))
    : [];
  return [
    ...papeis,
    ...carteiras.filter((c) => bate(c.rotulo)).slice(0, 6),
    ...telas.filter((t) => bate(t.rotulo)).slice(0, 6),
  ];
}

const escHtml = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function abrirPaleta() {
  if (paleta) { paleta.campo.focus(); return; }
  const anterior = doc.activeElement;
  const el = doc.createElement('div');
  el.className = 'paleta';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Buscar');
  el.innerHTML = `
    <div class="paleta-busca">
      <svg aria-hidden="true"><use href="#i-lupa"/></svg>
      <input class="paleta-campo" type="text" autocomplete="off" spellcheck="false" enterkeyhint="go"
        role="combobox" aria-expanded="true" aria-controls="paleta-lista" aria-autocomplete="list"
        placeholder="Papel, carteira ou tela">
      <kbd class="paleta-tecla">esc</kbd>
    </div>
    <div class="paleta-lista" id="paleta-lista" role="listbox" aria-label="Resultados"></div>`;
  // Véu leve atrás da paleta: a página recua um passo enquanto a busca está aberta.
  let veu = doc.createElement('div');
  veu.className = 'mo-paleta-veu';
  veu.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(veu);
  definir(veu, { opacidade: 0 });
  esmaecer(veu, 1, movimentoReduzido() ? 0 : 200);
  doc.body.appendChild(el);
  const campo = el.querySelector('.paleta-campo');
  const lista = el.querySelector('.paleta-lista');
  let achados = [];
  let marcado = 0;

  // Seleção que desliza: um fundo só, atrás dos itens, levado na mola `segmento` até o marcado.
  let sel = null;
  let selMolas = null;
  const levarSelecao = (alvo, animar) => {
    if (!alvo) { if (sel) sel.style.opacity = '0'; return; }
    if (!sel || sel.parentNode !== lista) {
      sel = doc.createElement('span');
      sel.className = 'mo-paleta-sel';
      sel.setAttribute('aria-hidden', 'true');
      lista.prepend(sel);
      lista.dataset.moSel = '';
      selMolas = null;
    }
    const v = { y: alvo.offsetTop, h: alvo.offsetHeight };
    sel.style.opacity = '1';
    const pintar = (y, h) => { sel.style.transform = `translate3d(0, ${r3(y)}px, 0)`; sel.style.height = `${r3(h)}px`; };
    if (!animar || !selMolas || movimentoReduzido()) {
      selMolas?.y.fixar(v.y); selMolas?.h.fixar(v.h);
      if (!selMolas) {
        const atual = { y: v.y, h: v.h };
        selMolas = {
          y: molaValor({ de: v.y, para: v.y, mola: 'segmento', repouso: 0.1, aoQuadro: (x) => { atual.y = x; pintar(atual.y, atual.h); } }),
          h: molaValor({ de: v.h, para: v.h, mola: 'segmento', repouso: 0.1, aoQuadro: (x) => { atual.h = x; pintar(atual.y, atual.h); } }),
        };
      }
      pintar(v.y, v.h);
      return;
    }
    selMolas.y.redirecionar(v.y, null, 'segmento');
    selMolas.h.redirecionar(v.h, null, 'segmento');
  };
  const marcar = (i, animar = true) => {
    marcado = i;
    lista.querySelectorAll('.paleta-item').forEach((n, j) => n.setAttribute('aria-selected', String(j === i)));
    const alvo = lista.querySelector(`[data-i="${i}"]`);
    levarSelecao(alvo, animar);
    if (alvo) {
      campo.setAttribute('aria-activedescendant', alvo.id);
      const topo = alvo.offsetTop, fim = topo + alvo.offsetHeight;
      if (topo < lista.scrollTop) lista.scrollTop = topo - 6;
      else if (fim > lista.scrollTop + lista.clientHeight) lista.scrollTop = fim - lista.clientHeight + 6;
    } else campo.removeAttribute('aria-activedescendant');
  };
  const desenhar = () => {
    const termo = campo.value;
    achados = resultados(termo);
    if (!achados.length) {
      lista.innerHTML = `<p class="paleta-vazio">${carregandoPapeis ? 'Carregando a lista de papéis…' : 'Nada com esse nome ou código.'}</p>`;
      marcar(-1);
      return;
    }
    let grupo = null;
    lista.innerHTML = achados.map((it, i) => {
      const titulo = it.grupo !== grupo ? `<p class="paleta-grupo">${escHtml(it.grupo)}</p>` : '';
      grupo = it.grupo;
      const ponto = it.cor ? `<span class="paleta-ponto" style="background:${escHtml(it.cor)}"></span>` : '';
      return `${titulo}<div class="paleta-item" role="option" id="paleta-${i}" data-i="${i}" aria-selected="false">
        ${ponto}<span class="paleta-rotulo">${escHtml(it.rotulo)}</span>
        ${it.detalhe ? `<span class="paleta-detalhe">${escHtml(it.detalhe)}</span>` : ''}</div>`;
    }).join('');
    marcar(0, false);
    // Resultados novos entram em cascata curta (os primeiros oito; o resto já nasce no lugar).
    if (!movimentoReduzido()) {
      [...lista.querySelectorAll('.paleta-item, .paleta-grupo')].slice(0, 10).forEach((n, j) => {
        n.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, delay: j * 18, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      });
    }
  };
  const escolher = (i) => {
    const it = achados[i];
    if (!it) return;
    fechar(false);
    if (location.hash !== it.destino) location.hash = it.destino;
  };
  const fechar = (devolver = true) => {
    if (!paleta || paleta.el !== el) return;
    paleta = null;
    doc.removeEventListener('pointerdown', fora, true);
    el.setAttribute('inert', '');
    if (veu) { const v = veu; veu = null; esmaecer(v, 0, 160).then(() => v.remove()); }
    if (devolver && anterior?.isConnected) anterior.focus?.({ preventScroll: true });
    materializar(el, false, { mola: 'popoverSai', desfoque: 28 }).then(() => el.remove());
  };
  const fora = (ev) => { if (!el.contains(ev.target)) fechar(); };

  campo.addEventListener('input', () => { garantirPapeis(); desenhar(); });
  campo.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!achados.length) return;
      const n = achados.length;
      marcar((marcado + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      escolher(marcado);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      fechar();
    }
  });
  lista.addEventListener('pointermove', (ev) => {
    const n = ev.target.closest('.paleta-item');
    if (n && Number(n.dataset.i) !== marcado) marcar(Number(n.dataset.i));
  });
  lista.addEventListener('click', (ev) => {
    const n = ev.target.closest('.paleta-item');
    if (n) escolher(Number(n.dataset.i));
  });
  doc.addEventListener('pointerdown', fora, true);

  paleta = { el, campo, desenhar, fechar };
  garantirPapeis();
  desenhar();
  el.style.transformOrigin = '50% 0';
  materializar(el, true, { mola: 'popoverEntra', desfoque: 28, novo: true });
  campo.focus({ preventScroll: true });
}

function aoTeclar(ev) {
  if (!ehNovo() || ev.defaultPrevented) return;
  const tecla = String(ev.key || '').toLowerCase();
  const atalho = (ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && tecla === 'k';
  const alvo = ev.target;
  const digitando = alvo instanceof Element && (alvo.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
  const barra = tecla === '/' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !digitando;
  if (!atalho && !barra) return;
  // Só com o painel aberto e sem tarefa modal por cima.
  if (doc.querySelector('.porta') || doc.querySelector('#modais > .modal-fundo:not([data-saindo])')) return;
  if (doc.querySelector('.app')?.classList.contains('esconde')) return;
  ev.preventDefault();
  if (paleta && atalho) { paleta.fechar(); return; }
  abrirPaleta();
}

// =================================================================== início

function aoMudarVisual() {
  if (ehNovo()) varrerGrupos();
  else {
    desligarGrupos();
    paleta?.fechar();
  }
}

let iniciado = false;
/** Liga os ouvintes globais. Idempotente; tudo checa o visual na hora de agir. */
export function iniciarMovimento() {
  if (iniciado || !temDOM) return;
  iniciado = true;

  // iOS só aplica :active com algum ouvinte de toque: a pressão responde no toque.
  doc.addEventListener('touchstart', () => {}, { passive: true });

  doc.addEventListener('pointerdown', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    gatilho = { el: alvo?.closest('button, a, [role="button"], tr, .cartao, .carteira-cartao') || null, t: agora() };
    const grupo = alvo?.closest(SEL_GRUPO);
    if (grupo) grupos.get(grupo)?.guardar();
  }, true);
  doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      const a = doc.activeElement;
      gatilho = { el: a && a !== doc.body ? a : null, t: agora() };
      const grupo = a?.closest?.(SEL_GRUPO);
      if (grupo) grupos.get(grupo)?.guardar();
    }
  }, true);
  doc.addEventListener('keydown', aoTeclar);

  rotaAnterior = rotaDoHash();
  window.addEventListener('hashchange', aoTrocarRota);

  // Um observador só: grupos novos, tela nova, login entrando e saindo.
  let varreduraPedida = false;
  new MutationObserver((lista) => {
    if (!ehNovo()) return;
    let grupoNovo = false;
    for (const m of lista) {
      for (const n of m.addedNodes) {
        if (!(n instanceof Element)) continue;
        if (n.classList.contains('pt-caixa')) entrarLogin(n);
        if (m.target.id === 'tela' && n.classList.contains('tela-conteudo')) esmaecerTela(n);
        if (!grupoNovo && (n.matches(SEL_GRUPO) || n.querySelector(SEL_GRUPO))) grupoNovo = true;
      }
      for (const n of m.removedNodes) {
        if (n instanceof Element && n.classList.contains('pt-caixa') && !n.dataset.saindo) sairLogin(n, m.target);
      }
    }
    if (grupoNovo && !varreduraPedida) {
      varreduraPedida = true;
      // Microtarefa: o indicador entra antes da pintura, já no lugar certo.
      queueMicrotask(() => { varreduraPedida = false; varrerGrupos(); });
    }
  }).observe(doc.body, { childList: true, subtree: true });

  new MutationObserver(aoMudarVisual).observe(raiz, { attributes: true, attributeFilter: ['data-visual'] });
  aoMudarVisual();
}
