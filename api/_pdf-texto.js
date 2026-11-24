// Texto de PDF remontado pela POSIÇÃO de cada letra, sem dependência: o leitor do run de crédito privado da Safra.
//
// Por que existe: o PDFKit (scripts/sellside-extrair.swift) devolve esse PDF com as letras fora de ordem ("Imobi / iario",
// "2 / 0 / 29"), e a posição que ele dá a cada letra também não bate. O arquivo é gerado pelo Chrome (Skia/PDF) com
// fontes Type3: cada letra é um Td/Tj próprio e a fonte troca no meio da palavra. Aqui cada letra é posicionada pela
// matriz de texto, como o PDF manda, e a linha é remontada pela altura e pela ordem horizontal.
//
// ESTREITO DE PROPÓSITO: cobre o que esse tipo de arquivo usa (tabela xref clássica, FlateDecode, fontes de um byte
// com /Widths, Type3 pela /FontMatrix, Type0 Identity-H de dois bytes, ToUnicode com bfchar e bfrange, q/Q/cm, BT/ET,
// Tf, Tm, Td, TD, T*, Tj, TJ, ', ", Tc, Tw, Tz, TL, Ts e Form XObject). O que fica fora vira AVISO, nunca texto fora
// do lugar em silêncio: xref em stream, outro filtro, fonte sem ToUnicode, letra sem Unicode.
//
// PURO: recebe os bytes e devolve { texto, paginas, avisos }. Não lê disco nem escreve nada.

import zlib from 'node:zlib';

const BRANCO = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);
const NUMERO = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const I = [1, 0, 0, 1, 0, 0];

/** m × n, matrizes do PDF [a b c d e f] (vetor-linha). */
const mult = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

/** Léxico do PDF sobre uma string latin1 (um byte por caractere). */
class Lexico {
  constructor(s, i = 0) { this.s = s; this.i = i; }

  pular() {
    const s = this.s;
    for (;;) {
      while (this.i < s.length && BRANCO.has(s.charCodeAt(this.i))) this.i++;
      if (s[this.i] !== '%') return;
      while (this.i < s.length && s[this.i] !== '\n' && s[this.i] !== '\r') this.i++;
    }
  }

  /** { t } delimitador, { v } valor simples, { op } palavra (operador ou palavra-chave), null no fim. */
  token() {
    this.pular();
    const s = this.s;
    const c = s[this.i];
    if (c === undefined) return null;
    if (c === '<' && s[this.i + 1] === '<') { this.i += 2; return { t: '<<' }; }
    if (c === '>' && s[this.i + 1] === '>') { this.i += 2; return { t: '>>' }; }
    if (c === '[' || c === ']' || c === '{' || c === '}') { this.i += 1; return { t: c }; }
    if (c === '<') {
      const f = s.indexOf('>', this.i);
      const fim = f < 0 ? s.length : f;
      let hex = s.slice(this.i + 1, fim).replace(/[^0-9a-fA-F]/g, '');
      if (hex.length % 2) hex += '0';
      this.i = fim + 1;
      return { v: { s: Buffer.from(hex, 'hex') } };
    }
    if (c === '(') return { v: { s: this.literal() } };
    if (c === '/') {
      let j = this.i + 1;
      while (j < s.length && !BRANCO.has(s.charCodeAt(j)) && !DELIM.has(s[j])) j++;
      const nome = s.slice(this.i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      this.i = j;
      return { v: { n: nome } };
    }
    let j = this.i;
    while (j < s.length && !BRANCO.has(s.charCodeAt(j)) && !DELIM.has(s[j])) j++;
    if (j === this.i) { this.i += 1; return { t: c }; }
    const w = s.slice(this.i, j);
    this.i = j;
    if (NUMERO.test(w)) return { v: Number(w) };
    if (w === 'true') return { v: true };
    if (w === 'false') return { v: false };
    if (w === 'null') return { v: null };
    return { op: w };
  }

  literal() {
    const s = this.s;
    const bytes = [];
    const ESC = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
    let j = this.i + 1;
    let prof = 1;
    while (j < s.length) {
      const ch = s[j];
      if (ch === '\\') {
        const n = s[j + 1];
        if (n in ESC) { bytes.push(ESC[n]); j += 2; continue; }
        if (n >= '0' && n <= '7') {
          let k = j + 1;
          let oct = '';
          while (k < s.length && oct.length < 3 && s[k] >= '0' && s[k] <= '7') oct += s[k++];
          bytes.push(parseInt(oct, 8) & 255);
          j = k;
          continue;
        }
        if (n === '\r') { j += s[j + 2] === '\n' ? 3 : 2; continue; }
        if (n === '\n') { j += 2; continue; }
        j += 1;
        continue;
      }
      if (ch === '(') prof += 1;
      else if (ch === ')') { prof -= 1; if (prof === 0) break; }
      bytes.push(s.charCodeAt(j) & 255);
      j += 1;
    }
    this.i = j + 1;
    return Buffer.from(bytes);
  }
}

/** Valor a partir de um token: dicionário, lista, referência "n g R" (só fora do conteúdo de página), simples. */
function lerValor(lx, tk = lx.token(), comRef = true) {
  if (!tk) return undefined;
  if (tk.t === '<<') {
    const d = {};
    for (;;) {
      const k = lx.token();
      if (!k || k.t === '>>') break;
      if (k.v && typeof k.v === 'object' && 'n' in k.v) d[k.v.n] = lerValor(lx, lx.token(), comRef);
    }
    return d;
  }
  if (tk.t === '[') {
    const a = [];
    for (;;) {
      const k = lx.token();
      if (!k || k.t === ']') break;
      a.push(lerValor(lx, k, comRef));
    }
    return a;
  }
  if ('v' in tk) {
    if (comRef && typeof tk.v === 'number' && Number.isInteger(tk.v)) {
      const salvo = lx.i;
      const t2 = lx.token();
      if (t2 && typeof t2.v === 'number') {
        const t3 = lx.token();
        if (t3 && t3.op === 'R') return { r: tk.v };
      }
      lx.i = salvo;
    }
    return tk.v;
  }
  return tk.op ? { op: tk.op } : undefined;
}

/** O documento: tabela de objetos (pela xref, ou por varredura quando ela não é a clássica) e leitura sob demanda. */
function abrir(buf, avisos) {
  const txt = buf.toString('latin1');
  const offs = new Map();
  let trailer = null;
  const sx = /startxref\s+(\d+)/g;
  let ultimo = null;
  for (let m = sx.exec(txt); m; m = sx.exec(txt)) ultimo = Number(m[1]);
  const vistos = new Set();
  let off = ultimo;
  let classica = Number.isFinite(off);
  while (classica && Number.isFinite(off) && !vistos.has(off)) {
    vistos.add(off);
    const lx = new Lexico(txt, off);
    const t = lx.token();
    if (!t || t.op !== 'xref') { classica = false; break; }
    for (;;) {
      const a = lx.token();
      if (!a || a.op === 'trailer') break;
      const n = lx.token();
      if (typeof a.v !== 'number' || !n || typeof n.v !== 'number') { classica = false; break; }
      for (let k = 0; k < n.v; k++) {
        lx.pular();
        const m = /^(\d{10}) (\d{5}) ([nf])/.exec(txt.slice(lx.i, lx.i + 18));
        if (!m) { classica = false; break; }
        lx.i += 18;
        if (m[3] === 'n' && !offs.has(a.v + k)) offs.set(a.v + k, Number(m[1]));
      }
      if (!classica) break;
    }
    if (!classica) break;
    const tr = lerValor(lx);
    if (!trailer) trailer = tr;
    off = tr && tr.Prev;
  }
  if (!classica || !offs.size) {
    avisos.add('tabela xref não é a clássica: objetos achados por varredura do arquivo');
    offs.clear();
    for (const m of txt.matchAll(/(\d+)\s+\d+\s+obj\b/g)) offs.set(Number(m[1]), m.index);
    const tm = /trailer\s*(<<)/.exec(txt);
    trailer = tm ? lerValor(new Lexico(txt, tm.index + tm[0].length - 2)) : null;
  }

  const cache = new Map();
  const obj = (n) => {
    if (cache.has(n)) return cache.get(n);
    cache.set(n, null);
    const o = offs.get(n);
    if (!Number.isFinite(o)) return null;
    const lx = new Lexico(txt, o);
    lx.token(); lx.token(); lx.token(); // n g obj
    const v = lerValor(lx);
    const depois = lx.i;
    const t = lx.token();
    let res = v;
    if (t && t.op === 'stream') {
      let ini = lx.i;
      if (txt[ini] === '\r') ini += 1;
      if (txt[ini] === '\n') ini += 1;
      let len = v && v.Length;
      if (len && typeof len === 'object' && 'r' in len) len = obj(len.r);
      let fim = Number.isFinite(len) ? ini + len : -1;
      if (fim < 0 || !/^\s*endstream/.test(txt.slice(fim, fim + 20))) fim = txt.indexOf('endstream', ini);
      res = { dict: v || {}, bytes: buf.subarray(ini, fim < 0 ? txt.length : fim) };
    } else {
      lx.i = depois;
    }
    cache.set(n, res);
    return res;
  };
  const R = (v) => {
    let x = v;
    for (let k = 0; k < 32 && x && typeof x === 'object' && !Array.isArray(x) && 'r' in x; k++) x = obj(x.r);
    return x;
  };
  return { obj, R, trailer };
}

function decodificar(doc, st, avisos) {
  if (!st || !st.bytes) return null;
  const f = doc.R(st.dict.Filter);
  const filtros = (Array.isArray(f) ? f : f ? [f] : []).map(doc.R);
  let b = st.bytes;
  for (const x of filtros) {
    if (x && x.n === 'FlateDecode') {
      if (st.dict.DecodeParms) { avisos.add('stream com DecodeParms: não lido'); return null; }
      try {
        b = zlib.inflateSync(b);
      } catch {
        try { b = zlib.inflateSync(b, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { avisos.add('stream comprimido ilegível'); return null; }
      }
    } else {
      avisos.add(`filtro ${x && x.n} não suportado`);
      return null;
    }
  }
  return b;
}

/** ToUnicode: código -> texto (bfchar e bfrange, destino em UTF-16BE). */
export function lerCMap(texto) {
  const mapa = new Map();
  const uni = (h) => {
    const p = h.length % 4 ? h.padStart(h.length + (4 - (h.length % 4)), '0') : h;
    const b = Buffer.from(p, 'hex');
    let s = '';
    for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i));
    return s;
  };
  for (const bloco of texto.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of bloco[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) mapa.set(parseInt(m[1], 16), uni(m[2]));
  }
  for (const bloco of texto.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of bloco[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      if (m[3].startsWith('[')) {
        const lista = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => uni(x[1]));
        for (let c = lo; c <= hi && c - lo < lista.length; c++) mapa.set(c, lista[c - lo]);
      } else {
        const s0 = uni(m[3].slice(1, -1));
        if (!s0) continue;
        const base = s0.charCodeAt(s0.length - 1);
        for (let c = lo; c <= hi; c++) mapa.set(c, s0.slice(0, -1) + String.fromCharCode(base + (c - lo)));
      }
    }
  }
  return mapa;
}

function criarFonte(doc, ref, avisos) {
  const R = doc.R;
  const d = R(ref) || {};
  const sub = d.Subtype && d.Subtype.n;
  const nome = (d.BaseFont && d.BaseFont.n) || sub || 'sem nome';
  const f = { nome, bytes: 1, uni: null, larg: () => 0 };
  if (d.ToUnicode) {
    const b = decodificar(doc, R(d.ToUnicode), avisos);
    if (b) f.uni = lerCMap(b.toString('latin1'));
  }
  if (sub === 'Type0') {
    const enc = d.Encoding && d.Encoding.n;
    if (enc !== 'Identity-H') avisos.add(`fonte ${nome}: codificação ${enc || 'em stream'} lida como Identity-H`);
    f.bytes = 2;
    const desc = R((R(d.DescendantFonts) || [])[0]) || {};
    const dw = Number.isFinite(R(desc.DW)) ? R(desc.DW) : 1000;
    const W = new Map();
    const w = (R(desc.W) || []).map(R);
    for (let i = 0; i < w.length;) {
      const c = w[i];
      const nx = w[i + 1];
      if (Array.isArray(nx)) { nx.map(R).forEach((x, k) => W.set(c + k, x)); i += 2; } else { for (let k = c; k <= nx; k++) W.set(k, w[i + 2]); i += 3; }
    }
    f.larg = (code) => (W.has(code) ? W.get(code) : dw) / 1000;
  } else {
    const primeiro = Number.isFinite(R(d.FirstChar)) ? R(d.FirstChar) : 0;
    const ws = (R(d.Widths) || []).map(R);
    const escala = sub === 'Type3' ? Math.abs(((R(d.FontMatrix) || []).map(R))[0] || 0.001) : 0.001;
    f.larg = (code) => (Number.isFinite(ws[code - primeiro]) ? ws[code - primeiro] : 0) * escala;
  }
  if (!f.uni) avisos.add(`fonte ${nome} sem ToUnicode: letras pelo código do byte`);
  return f;
}

/** Interpreta um conteúdo de página (ou de Form XObject) e acumula as letras com posição. */
function interpretar(doc, conteudo, recursos, ctm0, glifos, avisos, fontes, prof = 0) {
  const R = doc.R;
  const lx = new Lexico(conteudo.toString('latin1'));
  const dicFontes = R(recursos && recursos.Font) || {};
  const dicXObj = R(recursos && recursos.XObject) || {};
  const op = [];
  let gs = { ctm: ctm0, fonte: null, tam: 0, tc: 0, tw: 0, tz: 100, tl: 0, ts: 0 };
  const salvos = [];
  let tm = I;
  let tlm = I;

  const fonteDe = (nome) => {
    const ref = dicFontes[nome];
    if (!ref) { avisos.add(`fonte ${nome} não está nos recursos da página`); return null; }
    const chave = ref && typeof ref === 'object' && 'r' in ref ? `o${ref.r}` : `p${prof}:${nome}`;
    if (!fontes.has(chave)) fontes.set(chave, criarFonte(doc, ref, avisos));
    return fontes.get(chave);
  };
  const mostrar = (bytes) => {
    const f = gs.fonte;
    if (!f || !bytes) return;
    for (let i = 0; i + f.bytes <= bytes.length; i += f.bytes) {
      const code = f.bytes === 2 ? bytes.readUInt16BE(i) : bytes[i];
      let c = f.uni ? f.uni.get(code) : undefined;
      if (c === undefined) {
        if (f.uni) f.semUnicode = (f.semUnicode || 0) + 1;
        c = f.bytes === 1 ? String.fromCharCode(code) : '�';
      }
      const tx = (f.larg(code) * gs.tam + gs.tc + (f.bytes === 1 && code === 32 ? gs.tw : 0)) * (gs.tz / 100);
      const m = mult(tm, gs.ctm);
      const trm = mult([gs.tam * (gs.tz / 100), 0, 0, gs.tam, 0, gs.ts], m);
      glifos.push({ c, x: trm[4], y: trm[5], adv: tx * Math.hypot(m[0], m[1]), fs: Math.hypot(trm[2], trm[3]) });
      tm = mult([1, 0, 0, 1, tx, 0], tm);
    }
  };
  const proximaLinha = () => { tlm = mult([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; };
  const ultimos = (n) => op.slice(-n);

  for (;;) {
    const tk = lx.token();
    if (!tk) break;
    if (!tk.op) { op.push(lerValor(lx, tk, false)); continue; }
    switch (tk.op) {
      case 'q': salvos.push({ ...gs }); break;
      case 'Q': if (salvos.length) gs = salvos.pop(); break;
      case 'cm': if (op.length >= 6) gs.ctm = mult(ultimos(6), gs.ctm); break;
      case 'BT': tm = I; tlm = I; break;
      case 'Tf': { const [n, t] = ultimos(2); gs.fonte = n && n.n ? fonteDe(n.n) : null; gs.tam = Number(t) || 0; break; }
      case 'Tm': if (op.length >= 6) { tm = ultimos(6); tlm = tm; } break;
      case 'Td': { const [x, y] = ultimos(2); tlm = mult([1, 0, 0, 1, x, y], tlm); tm = tlm; break; }
      case 'TD': { const [x, y] = ultimos(2); gs.tl = -y; tlm = mult([1, 0, 0, 1, x, y], tlm); tm = tlm; break; }
      case 'T*': proximaLinha(); break;
      case 'Tj': { const s = op[op.length - 1]; mostrar(s && s.s); break; }
      case "'": { const s = op[op.length - 1]; proximaLinha(); mostrar(s && s.s); break; }
      case '"': { const [w, c, s] = ultimos(3); gs.tw = Number(w) || 0; gs.tc = Number(c) || 0; proximaLinha(); mostrar(s && s.s); break; }
      case 'TJ': {
        for (const x of op[op.length - 1] || []) {
          if (typeof x === 'number') tm = mult([1, 0, 0, 1, (-x / 1000) * gs.tam * (gs.tz / 100), 0], tm);
          else if (x && x.s) mostrar(x.s);
        }
        break;
      }
      case 'Tc': gs.tc = Number(op[op.length - 1]) || 0; break;
      case 'Tw': gs.tw = Number(op[op.length - 1]) || 0; break;
      case 'Tz': gs.tz = Number(op[op.length - 1]) || 100; break;
      case 'TL': gs.tl = Number(op[op.length - 1]) || 0; break;
      case 'Ts': gs.ts = Number(op[op.length - 1]) || 0; break;
      case 'Do': {
        const n = op[op.length - 1];
        const xo = n && n.n ? R(dicXObj[n.n]) : null;
        if (xo && xo.dict && xo.dict.Subtype && xo.dict.Subtype.n === 'Form') {
          if (prof >= 8) { avisos.add('Form XObject aninhado demais: não lido'); break; }
          const b = decodificar(doc, xo, avisos);
          const mtx = (R(xo.dict.Matrix) || I).map(R);
          if (b) interpretar(doc, b, R(xo.dict.Resources) || recursos, mult(mtx, gs.ctm), glifos, avisos, fontes, prof + 1);
        }
        break;
      }
      case 'BI': {
        const id = lx.s.indexOf('ID', lx.i);
        const ei = id < 0 ? -1 : lx.s.slice(id + 2).search(/\sEI(\s|$)/);
        lx.i = ei < 0 ? lx.s.length : id + 2 + ei + 3;
        break;
      }
      default: break;
    }
    op.length = 0;
  }
}

const mediana = (v) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/**
 * Linhas da página: letras com o pé na mesma altura (tolerância de 35% do corpo mediano), da esquerda para a direita.
 * Espaço onde o vão entre uma letra e a seguinte passa de 15% do corpo; o caractere de espaço do PDF não é usado, só o vão.
 */
export function montarLinhas(glifos) {
  const vis = glifos.filter((g) => g.c && g.c.trim() && Number.isFinite(g.x) && Number.isFinite(g.y));
  if (!vis.length) return [];
  const corpo = mediana(vis.map((g) => g.fs)) || 1;
  const ordem = [...vis].sort((a, b) => b.y - a.y || a.x - b.x);
  const grupos = [];
  let atual = null;
  for (const g of ordem) {
    if (atual && Math.abs(g.y - atual.y) <= 0.35 * corpo) atual.g.push(g);
    else { atual = { y: g.y, g: [g] }; grupos.push(atual); }
  }
  return grupos.map(({ g }) => {
    const l = g.sort((a, b) => a.x - b.x);
    let s = '';
    let ant = null;
    for (const x of l) {
      if (ant) {
        const vao = x.x - (ant.x + ant.adv);
        const fs = Math.min(x.fs, ant.fs) || corpo;
        if (vao > fs) s += '  ';
        else if (vao > 0.15 * fs) s += ' ';
      }
      s += x.c;
      ant = x;
    }
    return s.normalize('NFC');
  });
}

/** Páginas na ordem do documento (Catalog -> Pages -> Kids), com os recursos herdados do pai. */
function paginas(doc) {
  const R = doc.R;
  const raiz = R(doc.trailer && doc.trailer.Root);
  const out = [];
  const visitar = (no, recursosPai, prof) => {
    const d = R(no);
    if (!d || prof > 32) return;
    const recursos = d.Resources ? R(d.Resources) : recursosPai;
    const tipo = d.Type && d.Type.n;
    if (tipo === 'Pages' || Array.isArray(R(d.Kids))) { for (const k of R(d.Kids) || []) visitar(k, recursos, prof + 1); return; }
    out.push({ d, recursos });
  };
  if (raiz && raiz.Pages) visitar(raiz.Pages, null, 0);
  return out;
}

/** { texto, paginas, avisos }: o texto do PDF, uma linha por linha visual, páginas em sequência. */
export function textoDoPdf(buf) {
  const avisos = new Set();
  const doc = abrir(Buffer.isBuffer(buf) ? buf : Buffer.from(buf), avisos);
  const fontes = new Map();
  const pags = paginas(doc);
  if (!pags.length) avisos.add('nenhuma página encontrada');
  const linhas = [];
  for (const p of pags) {
    const cont = doc.R(p.d.Contents);
    const partes = (Array.isArray(cont) ? cont.map(doc.R) : cont ? [cont] : []).map((st) => decodificar(doc, st, avisos)).filter(Boolean);
    const glifos = [];
    interpretar(doc, Buffer.concat(partes.flatMap((b) => [b, Buffer.from('\n')])), p.recursos, I, glifos, avisos, fontes);
    linhas.push(...montarLinhas(glifos));
  }
  for (const f of fontes.values()) if (f && f.semUnicode) avisos.add(`fonte ${f.nome}: ${f.semUnicode} letra(s) sem Unicode no ToUnicode`);
  return { texto: linhas.join('\n'), paginas: pags.length, avisos: [...avisos] };
}
