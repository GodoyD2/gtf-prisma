// Base comum dos documentos da The Link Research no formato nota (A4 retrato): Trade Idea e Início de cobertura.
//
// Puro: recebe os dados prontos e devolve HTML. Os dois documentos são feitos para serem alimentados por um motor
// (números da base do Prisma + campos editoriais do analista num JSON), então nada aqui lê disco, salvo a marca.
//
// Regras editoriais que valem para os dois, e que este arquivo impõe por construção:
// - quem recomenda é o analista que assina; o documento não cita casa de terceiros nem "segundo tal fonte";
// - a The Link Research não cita a The Link Investimentos;
// - todo número vem com a data de onde veio (preço de fechamento de DD/MM/AAAA);
// - letra miúda só no disclaimer, que é o texto completo da compliance.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Quem assina. O nome do registro na Apimec vai no disclaimer; o de uso, na capa. */
export const ANALISTAS = {
  arthur: { nome: 'Arthur Godoy', registro: 'Arthur Godoy Bezerra de Souza', credencial: 'CNPI-T', tecnico: true },
  sandra: { nome: 'Sandra Peres', registro: 'Sandra Peres', credencial: 'CNPI', tecnico: false },
};

export const RECOMENDACOES = {
  compra: { rotulo: 'Compra', cor: 'alta' },
  venda: { rotulo: 'Venda', cor: 'baixa' },
  neutro: { rotulo: 'Neutro', cor: 'neutro' },
};

// ------------------------------------------------------------------ formatos

const nf = (casas) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const num = (v, casas = 2) => (Number.isFinite(v) ? nf(casas).format(v) : '–');
export const reais = (v, casas = 2) => (Number.isFinite(v) ? `R$ ${nf(casas).format(v)}` : '–');
export const pct = (v, casas = 1, comSinal = false) => {
  if (!Number.isFinite(v)) return '–';
  const s = nf(casas).format(Math.abs(v) * 100);
  return `${v < 0 ? '-' : comSinal && v > 0 ? '+' : ''}${s}%`;
};
export const mult = (v, casas = 1) => (Number.isFinite(v) && v > 0 ? `${nf(casas).format(v)}x` : '–');
export const bi = (v, casas = 1) => {
  if (!Number.isFinite(v)) return '–';
  if (Math.abs(v) < 0.5) return 'R$ 0';
  const a = Math.abs(v);
  if (a >= 1e9) return `R$ ${nf(casas).format(v / 1e9)} bi`;
  if (a >= 1e6) return `R$ ${nf(0).format(v / 1e6)} mi`;
  return `R$ ${nf(0).format(v)}`;
};
export const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const mesAno = (iso) => `${MESES[+iso.slice(5, 7) - 1]}/${iso.slice(2, 4)}`;
export const dataExtenso = (iso) => `${+iso.slice(8, 10)} de ${MESES_LONGOS[+iso.slice(5, 7) - 1]} de ${iso.slice(0, 4)}`;

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Texto do analista com **negrito** permitido e nada mais. */
export const txt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

// ------------------------------------------------------------------ marca

export function marca() {
  const ler = (n) => fs.readFileSync(path.join(RAIZ, 'research', 'marca', n), 'utf8');
  return {
    cor: ler('the-link-research_assinatura_cor.svg'),
    negativo: ler('the-link-research_assinatura_negativo.svg'),
    simbolo: ler('the-link-research_simbolo_cor.svg'),
  };
}

/** A assinatura em data URL, para as caixas de margem do @page (que só aceitam url()). */
function logoUrl(svg, largura) {
  const proporcao = 1000.18 / 120;
  const s = svg.replace(/<svg([^>]*?)width="[^"]*"([^>]*?)height="[^"]*"/, `<svg$1width="${largura}"$2height="${(largura / proporcao).toFixed(1)}"`);
  return `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
}

// ------------------------------------------------------------------ gráficos (SVG puro)

export const COR = {
  tinta: '#0b0d12', tinta2: '#3a4050', tinta3: '#656d83', tinta4: '#9aa0b2', linha: '#e0e3ea', grade: '#eef0f4',
  cobalto: '#2450f0', cobalto2: '#7c97ff', cobalto3: '#c9d5ff', cobaltoFundo: '#eef2ff',
  alta: '#0b8a5c', baixa: '#cc3940',
};

/** Passo "bonito" para a grade do eixo. */
function passoBonito(faixa, alvo = 5) {
  const bruto = faixa / alvo;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

const caminho = (valores, x, y, ok = Number.isFinite) => {
  let d = ''; let aberto = false;
  valores.forEach((v, i) => { if (!ok(v)) { aberto = false; return; } d += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; aberto = true; });
  return d;
};

/**
 * Velas diárias com as médias, o volume e o IFR, e a operação desenhada à frente do último pregão: a faixa verde vai
 * da entrada ao alvo mais longe, a vermelha da entrada ao stop, como a ferramenta de posição de uma plataforma.
 * `velas` = [{ d, o, h, l, c, v }], `niveis` = [{ valor, rotulo, tipo: 'entrada'|'stop'|'alvo' }].
 */
export function svgVelas({ velas, mm = [], niveis = [], ifr = null, W = 682, H = 420, casas = 2, projecao = 24 }) {
  const n = velas.length;
  const hVol = 40; const hIfr = ifr ? 54 : 0; const gap = 14;
  const eixoD = 104; const topo = 8; const baseRot = 20;
  const hPreco = H - hVol - hIfr - gap * (ifr ? 2 : 1) - baseRot - topo;
  const largura = W - eixoD;
  const passoX = largura / (n + projecao);
  const x = (i) => i * passoX + passoX / 2;
  const fimVelas = x(n - 1) + passoX / 2;

  const valores = velas.flatMap((v) => [v.h, v.l]).concat(niveis.map((l) => l.valor));
  let min = Math.min(...valores); let max = Math.max(...valores);
  const folga = (max - min) * 0.04; min -= folga; max += folga;
  const y = (v) => topo + (max - v) / (max - min) * hPreco;

  const p = [];
  const passo = passoBonito(max - min, 6);
  const grade = [];
  for (let g = Math.ceil(min / passo) * passo; g <= max; g += passo) grade.push(g);
  for (const g of grade) p.push(`<line x1="0" x2="${largura}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="${COR.grade}"/>`);

  // a operação, à frente do último pregão
  const ent = niveis.find((l) => l.tipo === 'entrada'); const stop = niveis.find((l) => l.tipo === 'stop');
  const alvos = niveis.filter((l) => l.tipo === 'alvo');
  if (ent && stop && alvos.length) {
    const x0 = fimVelas + passoX * 2; const x1 = largura;
    const longe = alvos.reduce((a, b) => (Math.abs(b.valor - ent.valor) > Math.abs(a.valor - ent.valor) ? b : a));
    const r = (a, b, cor, op) => p.push(`<rect x="${x0.toFixed(1)}" y="${Math.min(y(a), y(b)).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${Math.abs(y(a) - y(b)).toFixed(1)}" fill="${cor}" opacity="${op}"/>`);
    r(ent.valor, longe.valor, COR.alta, 0.11);
    r(ent.valor, stop.valor, COR.baixa, 0.11);
    p.push(`<line x1="${fimVelas.toFixed(1)}" x2="${fimVelas.toFixed(1)}" y1="${topo}" y2="${topo + hPreco}" stroke="${COR.tinta4}" stroke-dasharray="2 3"/>`);
  }

  // médias
  for (const m of mm) p.push(`<path d="${caminho(m.valores, x, y)}" fill="none" stroke="${m.cor}" stroke-width="${m.largura || 1.5}" stroke-linejoin="round" ${m.traco ? `stroke-dasharray="${m.traco}"` : ''}/>`);

  // velas: alta vazada, baixa cheia
  const corpo = Math.max(1.4, passoX * 0.62);
  velas.forEach((v, i) => {
    const sobe = v.c >= v.o;
    const yA = y(Math.max(v.o, v.c)); const yF = y(Math.min(v.o, v.c));
    p.push(`<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(v.h).toFixed(1)}" y2="${y(v.l).toFixed(1)}" stroke="${COR.tinta}" stroke-width=".85"/>`);
    p.push(`<rect x="${(x(i) - corpo / 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${corpo.toFixed(1)}" height="${Math.max(0.9, yF - yA).toFixed(1)}" fill="${sobe ? '#fff' : COR.tinta}" stroke="${COR.tinta}" stroke-width=".85"/>`);
  });

  // níveis: pontilhado fino sobre o histórico, cheio na faixa da operação, e a etiqueta colorida no eixo
  const cores = { entrada: COR.tinta, stop: COR.baixa, alvo: COR.alta };
  const etiquetas = niveis.map((l) => {
    const cor = cores[l.tipo] || COR.tinta3;
    p.push(`<line x1="0" x2="${fimVelas.toFixed(1)}" y1="${y(l.valor).toFixed(1)}" y2="${y(l.valor).toFixed(1)}" stroke="${cor}" stroke-width=".8" stroke-dasharray="1.5 3" opacity=".7"/>`);
    p.push(`<line x1="${(fimVelas + passoX * 2).toFixed(1)}" x2="${largura}" y1="${y(l.valor).toFixed(1)}" y2="${y(l.valor).toFixed(1)}" stroke="${cor}" stroke-width="1.3"/>`);
    return { y: y(l.valor), cor, t: nf(casas).format(l.valor), r: l.rotulo };
  }).sort((a, b) => a.y - b.y);
  const hEt = 17;
  for (let k = 1; k < etiquetas.length; k++) if (etiquetas[k].y - etiquetas[k - 1].y < hEt + 2) etiquetas[k].y = etiquetas[k - 1].y + hEt + 2;
  for (const e of etiquetas) {
    p.push(`<rect x="${largura + 6}" y="${(e.y - hEt / 2).toFixed(1)}" width="${eixoD - 6}" height="${hEt}" rx="2" fill="${e.cor}"/>`);
    p.push(`<text x="${largura + 13}" y="${(e.y + 3.6).toFixed(1)}" class="et">${esc(e.r)}</text>`);
    p.push(`<text x="${W - 7}" y="${(e.y + 3.6).toFixed(1)}" class="et" text-anchor="end">${e.t}</text>`);
  }
  for (const g of grade) if (!etiquetas.some((e) => Math.abs(e.y - y(g)) < 13)) p.push(`<text x="${largura + 10}" y="${(y(g) + 3.6).toFixed(1)}" class="ex">${nf(passo < 1 ? 2 : 0).format(g)}</text>`);

  // volume
  const yVol0 = topo + hPreco + gap; const maxV = Math.max(...velas.map((v) => v.v || 0));
  velas.forEach((v, i) => {
    const h = maxV ? (v.v || 0) / maxV * hVol : 0;
    p.push(`<rect x="${(x(i) - corpo / 2).toFixed(1)}" y="${(yVol0 + hVol - h).toFixed(1)}" width="${corpo.toFixed(1)}" height="${h.toFixed(1)}" fill="${v.c >= v.o ? COR.cobalto3 : '#d3d7e0'}"/>`);
  });
  p.push(`<text x="${largura + 10}" y="${yVol0 + 10}" class="ex">Volume</text>`);
  let fim = yVol0 + hVol;
  if (ifr) {
    const y0 = fim + gap; const yi = (v) => y0 + (100 - v) / 100 * hIfr;
    p.push(`<rect x="0" y="${yi(70)}" width="${fimVelas}" height="${yi(30) - yi(70)}" fill="${COR.cobaltoFundo}"/>`);
    for (const g of [30, 70]) p.push(`<text x="${largura + 10}" y="${yi(g) + 3.6}" class="ex">${g}</text>`);
    p.push(`<path d="${caminho(ifr, x, yi)}" fill="none" stroke="${COR.cobalto}" stroke-width="1.2"/>`);
    const ult = ifr[ifr.length - 1];
    p.push(`<text x="${largura + 10}" y="${y0 + 2}" class="ex">IFR 14${Number.isFinite(ult) ? ` · ${nf(0).format(ult)}` : ''}</text>`);
    fim = y0 + hIfr;
  }
  let ultimoMes = '';
  velas.forEach((v, i) => {
    const m = v.d.slice(0, 7);
    if (m !== ultimoMes) {
      if (ultimoMes && i > 2) p.push(`<text x="${x(i)}" y="${fim + 15}" class="ex" text-anchor="middle">${mesAno(v.d)}</text>`);
      ultimoMes = m;
    }
  });
  p.push(`<line x1="0" x2="${largura}" y1="${fim}" y2="${fim}" stroke="${COR.linha}"/>`);
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${p.join('')}</svg>`;
}

let nGrad = 0;
/** Linhas em base 100 (ou valores crus). A primeira série ganha área em degradê e a etiqueta do último valor. */
export function svgLinhas({ datas, series, W = 682, H = 220, formato = (v) => nf(0).format(v), area = true, refLinha = null }) {
  const eixoD = 50; const topo = 10; const base = 22; const largura = W - eixoD; const alto = H - topo - base;
  const n = datas.length; const x = (i) => i / (n - 1) * largura;
  const todos = series.flatMap((s) => s.valores.filter(Number.isFinite)).concat(refLinha ?? []);
  let min = Math.min(...todos); let max = Math.max(...todos); const f = (max - min) * 0.08 || 1; min -= f; max += f;
  const y = (v) => topo + (max - v) / (max - min) * alto;
  const p = []; const id = `gr${++nGrad}`;
  const passo = passoBonito(max - min, 4);
  for (let g = Math.ceil(min / passo) * passo; g <= max; g += passo) p.push(`<line x1="0" x2="${largura}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="${COR.grade}"/><text x="${largura + 8}" y="${(y(g) + 3.6).toFixed(1)}" class="ex">${formato(g)}</text>`);
  if (refLinha !== null) p.push(`<line x1="0" x2="${largura}" y1="${y(refLinha)}" y2="${y(refLinha)}" stroke="${COR.tinta4}" stroke-dasharray="3 3"/>`);
  [...series].reverse().forEach((s) => {
    const k = series.indexOf(s);
    const d = caminho(s.valores, x, y);
    const ultimo = s.valores.length - 1 - [...s.valores].reverse().findIndex(Number.isFinite);
    if (area && k === 0) {
      const primeiro = s.valores.findIndex(Number.isFinite);
      p.push(`<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.cor}" stop-opacity=".18"/><stop offset="1" stop-color="${s.cor}" stop-opacity="0"/></linearGradient></defs>`);
      p.push(`<path d="${d}L${x(ultimo)},${topo + alto}L${x(primeiro)},${topo + alto}Z" fill="url(#${id})"/>`);
    }
    p.push(`<path d="${d}" fill="none" stroke="${s.cor}" stroke-width="${k === 0 ? 1.8 : 1.3}" stroke-linejoin="round"/>`);
    p.push(`<circle cx="${x(ultimo)}" cy="${y(s.valores[ultimo])}" r="3" fill="${s.cor}" stroke="#fff" stroke-width="1.2"/>`);
  });
  const passoD = Math.max(1, Math.round(n / 6));
  for (let i = passoD; i < n - passoD / 2; i += passoD) p.push(`<text x="${x(i)}" y="${H - 5}" class="ex" text-anchor="middle">${mesAno(datas[i])}</text>`);
  p.push(`<line x1="0" x2="${largura}" y1="${topo + alto}" y2="${topo + alto}" stroke="${COR.linha}"/>`);
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${p.join('')}</svg>`;
}

/**
 * Barras agrupadas por categoria, com linha opcional numa faixa própria no alto (margem).
 * `grupos` = [{ nome, cor, valores, rotulo }], `linha` = { nome, cor, valores, formato }.
 */
export function svgBarras({ cats, grupos, linha = null, W = 682, H = 230, formato = (v) => nf(1).format(v), destacarDesde = null, rotuloProjecao = 'Projeção' }) {
  const topo = linha ? 22 : 18; const base = 24; const largura = W; const alto = H - topo - base;
  const todos = grupos.flatMap((g) => g.valores.filter(Number.isFinite));
  const max = Math.max(0, ...todos) * (linha ? 1.55 : 1.12); let min = Math.min(0, ...todos);
  if (min < 0) min -= (max - min) * 0.16;
  const y = (v) => topo + (max - v) / (max - min) * alto;
  const nCat = cats.length; const larguraCat = largura / nCat; const bw = Math.min(34, larguraCat * 0.7 / grupos.length);
  const p = [];
  if (destacarDesde !== null) p.push(`<rect x="${larguraCat * destacarDesde}" y="0" width="${largura - larguraCat * destacarDesde}" height="${topo + alto}" fill="${COR.cobaltoFundo}"/><text x="${largura - 6}" y="12" class="ex" text-anchor="end" fill="${COR.cobalto}">${esc(rotuloProjecao)}</text>`);
  p.push(`<line x1="0" x2="${largura}" y1="${y(0)}" y2="${y(0)}" stroke="${COR.tinta4}"/>`);
  cats.forEach((c, i) => {
    const cx = larguraCat * i + larguraCat / 2;
    grupos.forEach((g, k) => {
      const v = g.valores[i]; if (!Number.isFinite(v)) return;
      const bx = cx - (grupos.length * bw) / 2 + k * bw + 2;
      const topoB = Math.min(y(v), y(0)); const h = Math.abs(y(v) - y(0));
      p.push(`<rect x="${bx.toFixed(1)}" y="${topoB.toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" fill="${g.cor}"/>`);
      if (g.rotulo ?? k === 0) {
        const ty = v >= 0 ? topoB - 5 : topoB + h + 11;
        p.push(`<text x="${(bx + (bw - 4) / 2).toFixed(1)}" y="${ty.toFixed(1)}" class="vb" text-anchor="middle">${formato(v)}</text>`);
      }
    });
    p.push(`<text x="${cx}" y="${H - 6}" class="ex" text-anchor="middle">${esc(c)}</text>`);
  });
  if (linha) {
    const vs = linha.valores.filter(Number.isFinite); const lmax = Math.max(...vs); const lmin = Math.min(...vs);
    const faixa = alto * 0.18; const y0 = topo + 12;
    const yl = (v) => y0 + (lmax === lmin ? faixa / 2 : (lmax - v) / (lmax - lmin) * faixa);
    const fl = linha.formato || ((v) => pct(v, 1));
    let d = '';
    linha.valores.forEach((v, i) => { if (!Number.isFinite(v)) return; d += `${d ? 'L' : 'M'}${larguraCat * i + larguraCat / 2},${yl(v).toFixed(1)}`; });
    p.push(`<path d="${d}" fill="none" stroke="${linha.cor}" stroke-width="1.6"/>`);
    linha.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) return; const cx = larguraCat * i + larguraCat / 2;
      p.push(`<circle cx="${cx}" cy="${yl(v)}" r="2.8" fill="#fff" stroke="${linha.cor}" stroke-width="1.6"/><text x="${cx}" y="${yl(v) - 8}" class="ex" text-anchor="middle" fill="${linha.cor}">${fl(v)}</text>`);
    });
  }
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${p.join('')}</svg>`;
}

/** Múltiplo no tempo com a média e a banda de um desvio. Meses acima de 1,5x o topo da faixa ficam em branco. */
export function svgBanda({ datas, valores, media, inferior, superior, W = 330, H = 170, formato = (v) => `${nf(0).format(v)}x` }) {
  const eixoD = 38; const topo = 8; const base = 20; const largura = W - eixoD; const alto = H - topo - base;
  const teto = superior * 1.5;
  const ok = (v) => Number.isFinite(v) && v > 0 && v <= teto;
  const vs = valores.filter(ok).concat([inferior, superior]);
  let min = Math.min(...vs); let max = Math.max(...vs); const f = (max - min) * 0.08; min = Math.max(0, min - f); max += f;
  const n = datas.length; const x = (i) => i / (n - 1) * largura; const y = (v) => topo + (max - v) / (max - min) * alto;
  const p = [`<rect x="0" y="${y(superior)}" width="${largura}" height="${y(inferior) - y(superior)}" fill="${COR.cobaltoFundo}"/>`,
    `<line x1="0" x2="${largura}" y1="${y(media)}" y2="${y(media)}" stroke="${COR.cobalto}" stroke-dasharray="3 3"/>`];
  p.push(`<path d="${caminho(valores, x, y, ok)}" fill="none" stroke="${COR.tinta}" stroke-width="1.3"/>`);
  const ult = valores.length - 1 - [...valores].reverse().findIndex(ok);
  p.push(`<circle cx="${x(ult)}" cy="${y(valores[ult])}" r="3" fill="${COR.tinta}" stroke="#fff" stroke-width="1.2"/>`);
  const marcas = [];
  for (const v of [superior, media, inferior]) if (!marcas.some((m) => Math.abs(y(m) - y(v)) < 13)) marcas.push(v);
  for (const v of marcas) p.push(`<text x="${largura + 6}" y="${y(v) + 3.6}" class="ex">${formato(v)}</text>`);
  const passoD = Math.max(1, Math.round(n / 4));
  for (let i = passoD; i < n - passoD / 2; i += passoD) p.push(`<text x="${x(i)}" y="${H - 4}" class="ex" text-anchor="middle">${datas[i].slice(0, 4)}</text>`);
  p.push(`<line x1="0" x2="${largura}" y1="${topo + alto}" y2="${topo + alto}" stroke="${COR.linha}"/>`);
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${p.join('')}</svg>`;
}

// ------------------------------------------------------------------ disclaimer

/** O texto completo da compliance, o mesmo das notas das carteiras, com quem assina e a data. */
export function disclaimer({ analista, data }) {
  const a = analista;
  const quem = `${a.registro}, ${a.credencial},`;
  const paragrafos = [
    ['', `Este documento foi elaborado em ${dataBr(data)} pelo analista ${quem} unicamente para uso do destinatário original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou de venda de nenhum título ou valor mobiliário contido neste relatório. As decisões de investimentos e estratégias financeiras devem ser realizadas pelo próprio leitor. O analista elabora o presente relatório de forma independente, e o conteúdo do mesmo não pode ser copiado, reproduzido ou distribuído, no todo ou em parte, a terceiros, sem prévia e expressa autorização. Todas as informações utilizadas neste documento foram redigidas com base em informações públicas, de fontes consideradas fidedignas. Embora tenham sido tomadas todas as medidas razoáveis para assegurar que as informações aqui contidas não são incertas ou equívocas no momento de sua publicação, o analista não responde pela veracidade das informações do conteúdo. Em observância aos Artigos 20 e 21 da Resolução CVM nº 20/2021, o analista ${a.registro} declara que:`],
    ['(I)', 'É inteiramente responsável pelas informações e afirmações contidas neste relatório de análise;'],
    ['(II)', 'As recomendações contidas neste relatório refletem única e exclusivamente sua opinião pessoal sobre as companhias analisadas e seus valores mobiliários e foram elaboradas de forma independente e autônoma;'],
    ['(III)', 'Que as informações, opiniões, estimativas e projeções contidas neste documento referem-se à data presente e estão sujeitas a mudanças, não implicando necessariamente na obrigação de qualquer comunicação no sentido de atualização ou revisão com respeito a tal mudança;'],
    ['(IV)', 'Declaro que não possuo qualquer vínculo, interesse financeiro direto ou indireto, ou qualquer outra situação que possa comprometer minha imparcialidade ou configurar conflito de interesses em relação aos valores mobiliários mencionados neste relatório. Caso haja qualquer alteração relevante neste sentido, comprometo-me a divulgar tal informação de maneira clara e com o devido destaque no disclaimer dos relatórios de análise subsequentes.'],
    ['', 'Para mais informações consulte a Resolução CVM nº 20, de 25 de fevereiro de 2021, e também o Código de Conduta da Apimec para o Analista de Valores Mobiliários. Este relatório é destinado exclusivamente ao cliente que o contratou. A sua reprodução ou distribuição não autorizada, sob qualquer forma, no todo ou em parte, implicará em sanções cíveis e criminais cabíveis, incluindo a obrigação de reparação de todas as perdas e danos causados, nos termos da Lei nº 9.610/98 e de outras aplicáveis.'],
    ...(a.tecnico ? [['', `O analista é credenciado pela Apimec como ${a.credencial}, habilitação em análise técnica. A leitura técnica segue critérios fixos e objetivos: tendência pelas médias móveis de 50 e 200 pregões, momento pelo IFR de 14 pregões, e suporte e resistência pela mínima e pela máxima dos últimos 3 meses. Indicadores técnicos descrevem o comportamento passado do preço e não asseguram o comportamento futuro.`]] : []),
    ['', 'Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão sujeitos a perdas, inclusive superiores ao capital aplicado no caso de operações alavancadas. Antes de investir, leia atentamente as informações do produto, avalie sua adequação ao seu perfil de risco e, se necessário, consulte seu assessor de investimentos.'],
  ];
  return `<section class="disc"><h2>Informações importantes</h2><div class="disc-txt">${paragrafos.map(([m, t]) => `<p>${m ? `<b>${m}</b> ` : ''}${esc(t)}</p>`).join('')}</div></section>`;
}

// ------------------------------------------------------------------ componentes

/** O logo da empresa (o mesmo do site), ou null. Lê do disco, como a marca. */
export function logoDe(ticker) {
  const f = path.join(RAIZ, 'research', 'logos', `${ticker}.svg`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
}

// a barra inclinada da assinatura, em grande, como marca d'água do cartão da recomendação
const BARRA = '<svg class="c-barra" viewBox="0 0 66.32 120" preserveAspectRatio="none"><path d="M0 120L7.79 120L66.32 0L58.53 0Z"/></svg>';

/**
 * Abertura da primeira página: a faixa da marca; o logo, o nome e o código da empresa; a cotação e o analista; o cartão
 * da recomendação; e a faixa de números. `meta` = [{ rotulo, valor, nota, cor }]; `cartao` = { rotulo, cor, linhas };
 * `numeros` = [{ rotulo, valor, nota, cor }].
 */
export function abertura({ m, tipo, data, exemplo, kicker, nome, ticker, chips = [], logo, lead, meta = [], cartao, numeros }) {
  return `<header class="faixa">${m.cor}<div class="faixa-d"><b>${esc(tipo)}</b><span>${dataExtenso(data)}</span></div></header>
${exemplo ? '<div class="exemplo">Exemplo de diagramação · os textos não são recomendação</div>' : ''}
<section class="abre">
  <div class="abre-t">
    <div class="kicker">${esc(kicker)}</div>
    <div class="ident">
      ${logo ? `<div class="logo-emp">${logo.replace(/<svg/, '<svg class="lg"')}</div>` : ''}
      <div><h1>${esc(nome)}</h1><div class="chips"><b>${esc(ticker)}</b>${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div></div>
    </div>
    ${lead ? `<p class="lead">${esc(lead)}</p>` : ''}
    <div class="meta" style="grid-template-columns: repeat(${meta.length}, auto)">${meta.map((x) => `<div><span>${x.rotulo}</span><b>${x.valor}</b>${x.nota ? `<em class="${x.cor || ''}">${x.nota}</em>` : ''}</div>`).join('')}</div>
  </div>
  <aside class="cartao ${cartao.cor}">${BARRA}
    <div class="c-rot">Recomendação</div>
    <div class="c-rec">${esc(cartao.rotulo)}</div>
    <div class="c-ls">${cartao.linhas.map(([r, v]) => `<div class="c-l"><span>${r}</span><b>${v}</b></div>`).join('')}</div>
  </aside>
</section>
<div class="numeros" style="grid-template-columns: repeat(${numeros.length}, 1fr)">${numeros.map((x) => `<div><span>${x.rotulo}</span><b class="${x.cor || ''}">${x.valor}</b>${x.nota ? `<em>${x.nota}</em>` : ''}</div>`).join('')}</div>`;
}

let nTab = 0; let nGraf = 0;
export function reiniciarNumeracao() { nTab = 0; nGraf = 0; }
/** Título de figura: "Gráfico 1" em cobalto, o assunto em tinta, e a legenda (opcional) à direita. */
export const figura = (tipo, titulo, legenda = '') => `<div class="cap"><span><i>${tipo === 'tabela' ? `Tabela ${++nTab}` : `Gráfico ${++nGraf}`}</i>${esc(titulo)}</span>${legenda ? `<span class="leg">${legenda}</span>` : ''}</div>`;
export const legendaTabela = (t) => figura('tabela', t);
export const legendaGrafico = (t, leg = '') => figura('grafico', t, leg);
/** Itens de legenda: [{ cor, nome, tipo: 'barra'|'linha'|'traco' }]. */
export const legenda = (itens) => itens.map((i) => `<span><i class="${i.tipo || 'barra'}" style="--c:${i.cor}"></i>${esc(i.nome)}</span>`).join('');

/** Tabela de linhas finas. `linhas` = arrays de células já em HTML; `classes` por linha opcional. */
export function tabela({ cab, linhas, larguras = null, esquerda = [], classes = [] }) {
  const al = (i) => (esquerda.includes(i) ? ' class="esq"' : '');
  return `<table class="t">${larguras ? `<colgroup>${larguras.map((w) => `<col style="width:${w}">`).join('')}</colgroup>` : ''}
<thead><tr>${cab.map((c, i) => `<th${al(i)}>${c}</th>`).join('')}</tr></thead>
<tbody>${linhas.map((l, k) => `<tr class="${classes[k] || ''}">${l.map((c, i) => `<td${al(i)}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/** Lista de chave e valor em duas colunas, com linhas finas. */
export function dados(pares, colunas = 2) {
  return `<dl class="dados" style="grid-template-columns: repeat(${colunas}, 1fr)">${pares.map(([r, v]) => `<div><dt>${r}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

/** Faixa de indicadores grandes, para um bloco do texto. */
export const destaques = (itens) => `<div class="destaques" style="grid-template-columns: repeat(${itens.length}, 1fr)">${itens.map((x) => `<div><span>${x.rotulo}</span><b class="${x.cor || ''}">${x.valor}</b>${x.nota ? `<em>${x.nota}</em>` : ''}</div>`).join('')}</div>`;

/** Seção com o número e o título na coluna da esquerda e o texto na da direita. Figuras com `largo` ocupam as duas. */
export const secao = (n, t, corpo) => `<section class="sec"><div class="rail">${n === '' ? '' : `<span>${String(n).padStart(2, '0')}</span>`}<h2>${esc(t)}</h2></div>${corpo}</section>`;
export const paragrafos = (lista, f = txt) => (lista || []).map((p) => `<p>${f(p)}</p>`).join('');
export const fonte = (t) => `<div class="fonte">${t}</div>`;

// ------------------------------------------------------------------ documento

const FONTES = '<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=Inter:wght@400;500;600;700&display=block" rel="stylesheet">';

/**
 * O HTML inteiro, pronto para o Chrome imprimir. A primeira página abre sem cabeçalho de margem (a faixa da marca é
 * dela); dali em diante o texto corre, com cabeçalho e rodapé pelas caixas de margem do @page.
 */
export function documento({ titulo, rodape, corpo, m = marca() }) {
  const logo = logoUrl(m.cor, 112);
  const fx = "font: 400 9.5px Inter, sans-serif; color: #656d83;";
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>${FONTES}
<style>
@page { size: A4 portrait; margin: 66px 56px 58px;
  @top-left { content: url(${logo}); vertical-align: bottom; padding-bottom: 14px; border-bottom: 1px solid #0b0d12; }
  @top-right { content: "${esc(rodape.topo)}"; ${fx} vertical-align: bottom; padding-bottom: 15px; border-bottom: 1px solid #0b0d12; }
  @bottom-left { content: "Leia as informações importantes no fim deste documento."; ${fx} color: #9aa0b2; vertical-align: top; padding-top: 18px; }
  @bottom-right { content: counter(page) " / " counter(pages); ${fx} vertical-align: top; padding-top: 18px; }
}
@page :first { margin-top: 40px; @top-left { content: none; border: 0; } @top-right { content: none; border: 0; } }
${CSS}
</style></head><body>${corpo}</body></html>`;
}

const CSS = `
:root { --tinta:#0b0d12; --tinta-2:#3a4050; --tinta-3:#656d83; --tinta-4:#9aa0b2; --linha:#e0e3ea; --linha-2:#eceef3; --papel-2:#f7f8fa;
  --cobalto:#2450f0; --cobalto-texto:#1d42d6; --cobalto-fundo:#eef2ff; --alta:#0b8a5c; --alta-fundo:#e6f4ee; --baixa:#cc3940; --baixa-fundo:#fcebec;
  --ambar:#a8690b; --ambar-fundo:#fbf2df;
  --f-d:'Archivo', 'Inter', sans-serif; --f:'Inter', 'Helvetica Neue', Arial, sans-serif; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: var(--f); color: var(--tinta); font-size: 12px; line-height: 1.6; font-variant-numeric: tabular-nums; font-feature-settings: 'tnum', 'cv11'; }
b, strong { font-weight: 600; color: var(--tinta); }
p { color: var(--tinta-2); }
p + p { margin-top: 9px; }
p { orphans: 3; widows: 3; }
.quebra { break-before: page; }
.quebra + .sec { margin-top: 0; }
svg.g { display: block; max-width: 100%; height: auto; overflow: visible; }
svg.g text { font-family: var(--f); }
svg.g .ex { font-size: 9.5px; fill: #656d83; }
svg.g .vb { font-size: 9.5px; font-weight: 600; fill: #3a4050; }
svg.g .et { font-size: 9.5px; font-weight: 600; fill: #fff; }
.alta-t { color: var(--alta) !important; } .baixa-t { color: var(--baixa) !important; }

/* faixa da marca e abertura */
.faixa { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 14px; border-bottom: 2px solid var(--tinta); }
.faixa > svg { width: 188px; height: auto; display: block; }
.faixa-d { text-align: right; font-size: 10px; line-height: 1.4; color: var(--tinta-3); }
.faixa-d b { display: block; font: 600 10px var(--f); letter-spacing: .18em; text-transform: uppercase; color: var(--cobalto-texto); }
.exemplo { margin-top: 8px; font: 600 8.5px var(--f); letter-spacing: .14em; text-transform: uppercase; color: #b4572e; }
.abre { display: grid; grid-template-columns: minmax(0, 1fr) 232px; gap: 30px; align-items: stretch; padding: 24px 0 24px; }
.abre-t { display: flex; flex-direction: column; }
.kicker { font: 600 10px var(--f); letter-spacing: .16em; text-transform: uppercase; color: var(--tinta-3); }
.ident { display: flex; align-items: center; gap: 18px; margin: 16px 0 0; }
.logo-emp { width: 70px; height: 70px; flex: none; border-radius: 10px; overflow: hidden; box-shadow: 0 0 0 1px rgba(11,13,18,.08), 0 6px 18px -6px rgba(11,13,18,.28); }
.logo-emp svg.lg { width: 70px; height: 70px; display: block; }
.abre h1 { font: 700 52px/1 var(--f-d); font-stretch: 96%; letter-spacing: -0.025em; color: var(--tinta); }
.chips { display: flex; align-items: center; gap: 8px; margin-top: 9px; font-size: 10.5px; color: var(--tinta-3); }
.chips b { font: 600 10.5px var(--f); letter-spacing: .06em; color: #fff; background: var(--tinta); padding: 3px 8px; border-radius: 3px; }
.chips span { padding: 2px 8px; border: 1px solid var(--linha); border-radius: 3px; }
.abre .lead { font: 400 16px/1.45 var(--f); color: var(--tinta-2); margin-top: 16px; max-width: 470px; letter-spacing: -0.005em; }
.meta { display: grid; justify-content: start; column-gap: 0; margin-top: auto; padding-top: 18px; }
.meta > div { padding: 0 26px; border-left: 1px solid var(--linha); }
.meta > div:first-child { padding-left: 0; border-left: 0; }
.meta span { display: block; white-space: nowrap; font: 600 8.8px var(--f); letter-spacing: .13em; text-transform: uppercase; color: var(--tinta-3); }
.meta b { display: block; font: 600 19px/1.2 var(--f-d); color: var(--tinta); margin-top: 5px; white-space: nowrap; }
.meta em { display: block; font-style: normal; font-size: 10px; color: var(--tinta-3); margin-top: 1px; }
.cartao { position: relative; overflow: hidden; background: linear-gradient(155deg, #1a2238 0%, #0b0d12 62%); color: #fff; padding: 20px 22px 12px; display: flex; flex-direction: column; border-top: 4px solid #2fc28d; }
.cartao.baixa { border-top-color: #ff5d63; } .cartao.neutro { border-top-color: #c5cad6; }
.cartao .c-barra { position: absolute; right: 18px; top: 14px; width: 40px; height: 82px; fill: #2450f0; opacity: .9; }
.cartao > *:not(.c-barra) { position: relative; }
.cartao .c-rot { font: 600 9px var(--f); letter-spacing: .18em; text-transform: uppercase; color: #8e97ad; }
.cartao .c-rec { font: 700 38px/1 var(--f-d); letter-spacing: -0.02em; margin: 10px 0 16px; color: #fff; }
.cartao .c-ls { margin-top: auto; }
.cartao .c-l { display: flex; justify-content: space-between; gap: 10px; border-top: 1px solid rgba(255,255,255,.12); padding: 6.5px 0; font-size: 10.5px; color: #a9b0c4; }
.cartao .c-l b { color: #fff; font-weight: 600; }
.numeros { display: grid; border-top: 1px solid var(--tinta); border-bottom: 1px solid var(--linha); margin-bottom: 26px; }
.numeros > div { padding: 11px 12px 12px; border-left: 1px solid var(--linha); }
.numeros > div:first-child { border-left: 0; padding-left: 0; }
.numeros span, .destaques span { display: block; font: 600 8.8px var(--f); letter-spacing: .13em; text-transform: uppercase; color: var(--tinta-3); }
.numeros b { display: block; font: 600 21px/1.15 var(--f-d); letter-spacing: -0.01em; margin-top: 7px; color: var(--tinta); }
.numeros em, .destaques em { display: block; font-style: normal; font-size: 10px; color: var(--tinta-3); margin-top: 2px; }

/* seções: número e título na coluna da esquerda */
.sec { display: grid; grid-template-columns: 128px minmax(0, 1fr); column-gap: 26px; margin-top: 26px; }
.sec > * { grid-column: 2; }
/* o filete da seção é dividido entre o título e o primeiro bloco, que ficam na mesma linha da grade: assim ele nunca sobra sozinho no pé da página */
.sec > .rail { grid-column: 1; align-self: stretch; border-top: 1px solid var(--tinta); padding: 13px 26px 0 0; margin-right: -26px; }
.sec > .rail + * { border-top: 1px solid var(--tinta); padding-top: 13px; }
.sec > .rail + * > .cap:first-child, .sec > .rail + .cap { margin-top: 0; }
.sec > .largo { grid-column: 1 / -1; }
.rail span { display: block; font: 600 11px var(--f-d); color: var(--cobalto); letter-spacing: .04em; }
.rail h2 { font: 700 17px/1.2 var(--f-d); letter-spacing: -0.01em; color: var(--tinta); margin-top: 4px; }
.sec h3 { font: 600 12.8px var(--f); color: var(--tinta); margin: 14px 0 3px; break-after: avoid; }
.sec > p:first-of-type { margin-top: 0; }
.inteiro { break-inside: avoid; }
.col2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 26px; }
.cap { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; font: 600 11.5px var(--f); color: var(--tinta); margin: 22px 0 9px; break-after: avoid; }
.cap i { font-style: normal; color: var(--cobalto-texto); margin-right: 8px; }
.cap .leg { display: flex; gap: 14px; font: 400 10px var(--f); color: var(--tinta-3); flex-wrap: wrap; justify-content: flex-end; }
.leg i { display: inline-block; width: 10px; height: 10px; background: var(--c); vertical-align: -1px; margin-right: 6px; }
.leg i.linha { height: 2px; vertical-align: 3px; width: 14px; }
.leg i.traco { height: 0; background: none; border-top: 1.6px dashed var(--c); vertical-align: 3px; width: 14px; }
.fonte { font-size: 9.5px; color: var(--tinta-4); margin-top: 7px; line-height: 1.45; }

/* tabelas de linhas finas */
table.t { width: 100%; border-collapse: collapse; font-size: 11.3px; }
table.t th { font: 600 8.8px var(--f); letter-spacing: .1em; text-transform: uppercase; color: var(--tinta-3); text-align: right; padding: 0 9px 7px; vertical-align: bottom; line-height: 1.3; border-bottom: 1.2px solid var(--tinta); }
table.t th:first-child, table.t td:first-child { text-align: left; padding-left: 0; }
table.t th:last-child, table.t td:last-child { padding-right: 0; }
table.t td { padding: 6.5px 9px; border-bottom: 1px solid var(--linha-2); text-align: right; color: var(--tinta-2); vertical-align: top; line-height: 1.42; }
table.t td b { color: var(--tinta); }
table.t td.esq, table.t th.esq { text-align: left; }
table.t tr.forte td { font-weight: 600; color: var(--tinta); border-top: 1px solid var(--tinta-4); }
table.t td.dest { color: #fff !important; font-weight: 600; background: var(--cobalto); }
table.t tr.eu td { background: var(--cobalto-fundo); color: var(--tinta); }
table.t tr.eu td:first-child { box-shadow: inset 3px 0 0 var(--cobalto); padding-left: 9px; }
dl.dados { display: grid; column-gap: 26px; border-top: 1.2px solid var(--tinta); }
dl.dados div { display: flex; justify-content: space-between; gap: 10px; padding: 6.5px 0; border-bottom: 1px solid var(--linha-2); font-size: 11.3px; }
dl.dados dt { color: var(--tinta-3); } dl.dados dd { font-weight: 600; color: var(--tinta); text-align: right; }
.destaques { display: grid; background: var(--papel-2); margin: 16px 0 4px; }
.destaques > div { padding: 12px 14px; border-left: 1px solid var(--linha); }
.destaques > div:first-child { border-left: 0; }
.destaques b { display: block; font: 600 17px/1.2 var(--f-d); margin-top: 6px; color: var(--tinta); }
.peso { display: inline-block; min-width: 64px; text-align: center; font: 600 9.5px var(--f); letter-spacing: .04em; padding: 3px 8px; border-radius: 2px; }
.peso.alto { background: var(--baixa-fundo); color: var(--baixa); } .peso.medio { background: var(--ambar-fundo); color: var(--ambar); }
.peso.baixo { background: var(--linha-2); color: var(--tinta-2); } .peso.positivo { background: var(--alta-fundo); color: var(--alta); }
ul.pontos { list-style: none; }
ul.pontos li { padding: 7px 0 7px 22px; border-bottom: 1px solid var(--linha-2); position: relative; color: var(--tinta-2); }
ul.pontos li:first-child { padding-top: 0; } ul.pontos li:first-child::before { top: 6px; }
ul.pontos li::before { content: ''; position: absolute; left: 0; top: 14px; width: 10px; height: 2px; background: var(--cobalto); }
ul.pontos li:last-child { border-bottom: 0; }
.visao { background: var(--tinta); color: #fff; padding: 16px 22px; margin-top: 16px; break-inside: avoid; }
.visao .t { font: 600 9px var(--f); letter-spacing: .18em; text-transform: uppercase; color: #8ea5ff; margin-bottom: 7px; }
.visao h4 { font: 700 17px/1.3 var(--f-d); color: #fff; margin-bottom: 6px; }
.visao p { color: #c9cedb; }
.visao.risco { background: var(--baixa-fundo); color: var(--tinta); } .visao.risco .t { color: var(--baixa); } .visao.risco p { color: var(--tinta-2); }
.assinatura { display: grid; grid-template-columns: 1fr 1fr; gap: 26px; margin-top: 26px; break-inside: avoid; }
.assinatura div { border-top: 1px solid var(--tinta); padding-top: 6px; font-size: 10.5px; color: var(--tinta-3); }
.assinatura b { display: block; font-size: 11.5px; }
.disc { break-before: page; }
.disc h2 { font: 700 17px var(--f-d); margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--tinta); }
.disc-txt { columns: 2; column-gap: 26px; }
.disc-txt p { font-size: 9.2px; line-height: 1.5; color: var(--tinta-3); margin: 0 0 7px; break-inside: avoid-column; }
.disc-txt p b { color: var(--tinta-2); }
`;
