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

const COR = {
  tinta: '#0b0d12', tinta2: '#3a4050', tinta3: '#656d83', tinta4: '#9aa0b2', linha: '#e0e3ea', grade: '#eef0f4',
  cobalto: '#2450f0', cobaltoClaro: '#9fb3ff', alta: '#0b8a5c', altaViva: '#0e9f6e', baixa: '#cc3940', baixaViva: '#e5484d',
  ambar: '#d98a1c', violeta: '#7a5af0',
};

/** Passo "bonito" para a grade do eixo. */
function passoBonito(faixa, alvo = 5) {
  const bruto = faixa / alvo;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

/**
 * Gráfico de velas com médias, volume e IFR, e os níveis da operação desenhados por cima.
 * `velas` = [{ d, o, h, l, c, v }], `niveis` = [{ valor, rotulo, tipo: 'entrada'|'stop'|'alvo'|'ref' }].
 */
export function svgVelas({ velas, mm = [], niveis = [], ifr = null, W = 682, H = 420, casas = 2 }) {
  const n = velas.length;
  const hVol = 44; const hIfr = ifr ? 60 : 0; const gap = 10;
  const eixoD = 64; const topo = 10; const baseRot = 20;
  const hPreco = H - hVol - hIfr - gap * (ifr ? 2 : 1) - baseRot - topo;
  const largura = W - eixoD;
  const passoX = largura / n;
  const x = (i) => i * passoX + passoX / 2;

  const valores = velas.flatMap((v) => [v.h, v.l]).concat(niveis.map((l) => l.valor)).concat(mm.flatMap((m) => m.valores.filter(Number.isFinite)));
  let min = Math.min(...valores); let max = Math.max(...valores);
  const folga = (max - min) * 0.04; min -= folga; max += folga;
  const y = (v) => topo + (max - v) / (max - min) * hPreco;

  const partes = [];
  // grade
  const passo = passoBonito(max - min, 5);
  for (let g = Math.ceil(min / passo) * passo; g <= max; g += passo) {
    partes.push(`<line x1="0" x2="${largura}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="${COR.grade}"/>`);
    partes.push(`<text x="${largura + 8}" y="${(y(g) + 4).toFixed(1)}" class="ex">${nf(passo < 1 ? 2 : 0).format(g)}</text>`);
  }
  // faixas de risco e retorno, à direita, como numa plataforma de gráfico
  const entrada = niveis.find((l) => l.tipo === 'entrada');
  const stop = niveis.find((l) => l.tipo === 'stop');
  const alvos = niveis.filter((l) => l.tipo === 'alvo');
  if (entrada && stop && alvos.length) {
    const x0 = x(Math.max(0, n - 26)); const x1 = largura;
    const topoAlvo = Math.max(...alvos.map((a) => a.valor));
    partes.push(`<rect x="${x0}" y="${y(topoAlvo)}" width="${x1 - x0}" height="${y(entrada.valor) - y(topoAlvo)}" fill="${COR.altaViva}" opacity=".09"/>`);
    partes.push(`<rect x="${x0}" y="${y(entrada.valor)}" width="${x1 - x0}" height="${y(stop.valor) - y(entrada.valor)}" fill="${COR.baixaViva}" opacity=".09"/>`);
  }
  // médias
  for (const m of mm) {
    let dPath = ''; let aberto = false;
    m.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) { aberto = false; return; }
      dPath += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; aberto = true;
    });
    partes.push(`<path d="${dPath}" fill="none" stroke="${m.cor}" stroke-width="1.6" stroke-linejoin="round" opacity=".95"/>`);
  }
  // velas
  const corpo = Math.max(1.2, passoX * 0.62);
  velas.forEach((v, i) => {
    const sobe = v.c >= v.o; const cor = sobe ? COR.altaViva : COR.baixaViva;
    const yA = y(Math.max(v.o, v.c)); const yF = y(Math.min(v.o, v.c));
    partes.push(`<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(v.h).toFixed(1)}" y2="${y(v.l).toFixed(1)}" stroke="${cor}" stroke-width="1"/>`);
    partes.push(`<rect x="${(x(i) - corpo / 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${corpo.toFixed(1)}" height="${Math.max(0.8, yF - yA).toFixed(1)}" fill="${sobe ? '#fff' : cor}" stroke="${cor}" stroke-width="1"/>`);
  });
  // níveis da operação: linha no gráfico, valor no eixo e nome à esquerda, sem encavalar
  const estilo = { entrada: [COR.cobalto, ''], stop: [COR.baixa, '5 4'], alvo: [COR.alta, '5 4'], ref: [COR.tinta4, '2 3'] };
  const rotulos = niveis.map((l) => {
    const [cor, traco] = estilo[l.tipo] || estilo.ref;
    partes.push(`<line x1="0" x2="${largura}" y1="${y(l.valor).toFixed(1)}" y2="${y(l.valor).toFixed(1)}" stroke="${cor}" stroke-width="1.3" ${traco ? `stroke-dasharray="${traco}"` : ''}/>`);
    return { y: y(l.valor), y0: y(l.valor), cor, t: nf(casas).format(l.valor), r: l.rotulo };
  }).sort((a, b) => a.y - b.y);
  for (let k = 1; k < rotulos.length; k++) if (rotulos[k].y - rotulos[k - 1].y < 20) rotulos[k].y = rotulos[k - 1].y + 20;
  for (const r of rotulos) {
    partes.push(`<rect x="${largura + 2}" y="${(r.y - 9).toFixed(1)}" width="${eixoD - 2}" height="18" rx="3" fill="${r.cor}"/>`);
    partes.push(`<text x="${largura + eixoD / 2 + 1}" y="${(r.y + 4).toFixed(1)}" class="et">${r.t}</text>`);
    const larg = r.r.length * 6.6 + 14;
    partes.push(`<rect x="0" y="${(r.y - 9).toFixed(1)}" width="${larg.toFixed(1)}" height="18" rx="3" fill="#fff" stroke="${r.cor}" stroke-width="1"/>`);
    partes.push(`<text x="${(larg / 2).toFixed(1)}" y="${(r.y + 3.6).toFixed(1)}" class="nv" fill="${r.cor}">${esc(r.r)}</text>`);
  }
  // as marcas da grade que caem sob uma etiqueta saem
  for (let k = partes.length - 1; k >= 0; k--) {
    const m = /^<text x="[\d.]+" y="([\d.]+)" class="ex">[\d.,]+<\/text>$/.exec(partes[k]);
    if (m && rotulos.some((r) => Math.abs(r.y - (+m[1] - 4)) < 14)) partes.splice(k, 1);
  }
  // volume
  const yVol0 = topo + hPreco + gap; const maxV = Math.max(...velas.map((v) => v.v || 0));
  velas.forEach((v, i) => {
    const h = maxV ? (v.v || 0) / maxV * hVol : 0;
    partes.push(`<rect x="${(x(i) - corpo / 2).toFixed(1)}" y="${(yVol0 + hVol - h).toFixed(1)}" width="${corpo.toFixed(1)}" height="${h.toFixed(1)}" fill="${v.c >= v.o ? COR.altaViva : COR.baixaViva}" opacity=".35"/>`);
  });
  partes.push(`<text x="${largura + 8}" y="${yVol0 + 11}" class="ex">Volume</text>`);
  // IFR
  let fim = yVol0 + hVol;
  if (ifr) {
    const y0 = fim + gap; const yi = (v) => y0 + (100 - v) / 100 * hIfr;
    partes.push(`<rect x="0" y="${yi(70)}" width="${largura}" height="${yi(30) - yi(70)}" fill="${COR.grade}"/>`);
    for (const g of [30, 70]) partes.push(`<line x1="0" x2="${largura}" y1="${yi(g)}" y2="${yi(g)}" stroke="${COR.linha}" stroke-dasharray="3 3"/><text x="${largura + 8}" y="${yi(g) + 4}" class="ex">${g}</text>`);
    let dPath = ''; let aberto = false;
    ifr.forEach((v, i) => { if (!Number.isFinite(v)) { aberto = false; return; } dPath += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${yi(v).toFixed(1)}`; aberto = true; });
    partes.push(`<path d="${dPath}" fill="none" stroke="${COR.violeta}" stroke-width="1.5"/>`);
    partes.push(`<text x="4" y="${y0 + 12}" class="ex">IFR 14</text>`);
    fim = y0 + hIfr;
  }
  // eixo de datas: virada de mês
  let ultimoMes = '';
  velas.forEach((v, i) => {
    const m = v.d.slice(0, 7);
    if (m !== ultimoMes) {
      if (ultimoMes && i > 2 && i < n - 3) partes.push(`<line x1="${x(i)}" x2="${x(i)}" y1="${fim}" y2="${fim + 4}" stroke="${COR.tinta4}"/><text x="${x(i)}" y="${fim + 16}" class="ex" text-anchor="middle">${mesAno(v.d)}</text>`);
      ultimoMes = m;
    }
  });
  partes.push(`<line x1="0" x2="${largura}" y1="${fim}" y2="${fim}" stroke="${COR.linha}"/>`);
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${partes.join('')}</svg>`;
}

/** Linhas em base 100 (ou valores crus), com legenda feita fora. `series` = [{ nome, cor, valores }], `datas` alinhadas. */
export function svgLinhas({ datas, series, W = 682, H = 220, formato = (v) => nf(0).format(v), area = true, refLinha = null, rotuloFinal = true }) {
  const eixoD = 52; const topo = 8; const base = 22; const largura = W - eixoD; const alto = H - topo - base;
  const n = datas.length; const x = (i) => i / (n - 1) * largura;
  const todos = series.flatMap((s) => s.valores.filter(Number.isFinite)).concat(refLinha ?? []);
  let min = Math.min(...todos); let max = Math.max(...todos); const f = (max - min) * 0.06 || 1; min -= f; max += f;
  const y = (v) => topo + (max - v) / (max - min) * alto;
  const partes = [];
  const passo = passoBonito(max - min, 4);
  for (let g = Math.ceil(min / passo) * passo; g <= max; g += passo) partes.push(`<line x1="0" x2="${largura}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="${COR.grade}"/><text x="${largura + 8}" y="${(y(g) + 4).toFixed(1)}" class="ex">${formato(g)}</text>`);
  if (refLinha !== null) partes.push(`<line x1="0" x2="${largura}" y1="${y(refLinha)}" y2="${y(refLinha)}" stroke="${COR.tinta4}" stroke-dasharray="4 3"/>`);
  series.forEach((s, k) => {
    let d = ''; let aberto = false; let ultimo = null;
    s.valores.forEach((v, i) => { if (!Number.isFinite(v)) { aberto = false; return; } d += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; aberto = true; ultimo = i; });
    if (area && k === 0 && ultimo !== null) {
      const primeiro = s.valores.findIndex(Number.isFinite);
      partes.push(`<path d="${d}L${x(ultimo)},${topo + alto}L${x(primeiro)},${topo + alto}Z" fill="${s.cor}" opacity=".08"/>`);
    }
    partes.push(`<path d="${d}" fill="none" stroke="${s.cor}" stroke-width="${k === 0 ? 2 : 1.5}" stroke-linejoin="round"/>`);
    if (rotuloFinal && ultimo !== null) partes.push(`<circle cx="${x(ultimo)}" cy="${y(s.valores[ultimo])}" r="3" fill="${s.cor}"/>`);
  });
  // datas: até 6 rótulos
  const passoD = Math.max(1, Math.round(n / 6));
  for (let i = passoD; i < n - passoD / 2; i += passoD) partes.push(`<text x="${x(i)}" y="${H - 4}" class="ex" text-anchor="middle">${mesAno(datas[i])}</text>`);
  partes.push(`<line x1="0" x2="${largura}" y1="${topo + alto}" y2="${topo + alto}" stroke="${COR.linha}"/>`);
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${partes.join('')}</svg>`;
}

/**
 * Barras agrupadas por categoria (anos), com linha opcional num eixo próprio (margem).
 * `grupos` = [{ nome, cor, valores, claro }], `linha` = { nome, cor, valores, formato }.
 */
export function svgBarras({ cats, grupos, linha = null, W = 682, H = 230, formato = (v) => nf(1).format(v), destacarDesde = null }) {
  const eixoD = 8; const topo = 22; const base = 24; const largura = W - eixoD; const alto = H - topo - base;
  const todos = grupos.flatMap((g) => g.valores.filter(Number.isFinite));
  // com linha, as barras ficam nos dois terços de baixo e a linha corre na faixa de cima, sem cruzar os rótulos
  const max = Math.max(0, ...todos) * (linha ? 1.5 : 1.08); const min = Math.min(0, ...todos) * 1.08;
  const y = (v) => topo + (max - v) / (max - min) * alto;
  const nCat = cats.length; const larguraCat = largura / nCat; const bw = Math.min(30, larguraCat * 0.72 / grupos.length);
  const partes = [`<line x1="0" x2="${largura}" y1="${y(0)}" y2="${y(0)}" stroke="${COR.linha}"/>`];
  cats.forEach((c, i) => {
    const cx = larguraCat * i + larguraCat / 2;
    const projetado = destacarDesde !== null && i >= destacarDesde;
    if (projetado && i === destacarDesde) partes.push(`<rect x="${larguraCat * i}" y="${topo - 18}" width="${largura - larguraCat * i}" height="${alto + 18}" fill="${COR.grade}" opacity=".7"/><text x="${larguraCat * i + 6}" y="${topo - 6}" class="ex">Projeção</text>`);
    grupos.forEach((g, k) => {
      const v = g.valores[i]; if (!Number.isFinite(v)) return;
      const bx = cx - (grupos.length * bw) / 2 + k * bw;
      partes.push(`<rect x="${bx.toFixed(1)}" y="${Math.min(y(v), y(0)).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${Math.abs(y(v) - y(0)).toFixed(1)}" rx="2" fill="${g.cor}" ${projetado ? 'opacity=".55"' : ''}/>`);
      if (g.rotulo ?? k === 0) partes.push(`<text x="${(bx + (bw - 3) / 2).toFixed(1)}" y="${(Math.min(y(v), y(0)) - 5).toFixed(1)}" class="vb" text-anchor="middle">${formato(v)}</text>`);
    });
    partes.push(`<text x="${cx}" y="${H - 6}" class="ex" text-anchor="middle">${esc(c)}</text>`);
  });
  if (linha) {
    const vs = linha.valores.filter(Number.isFinite); const lmax = Math.max(...vs); const lmin = Math.min(...vs);
    const faixa = alto * 0.2; const y0 = topo + 16;
    const yl = (v) => y0 + (lmax === lmin ? faixa / 2 : (lmax - v) / (lmax - lmin) * faixa);
    const fl = linha.formato || ((v) => pct(v, 1));
    let d = '';
    linha.valores.forEach((v, i) => { if (!Number.isFinite(v)) return; const cx = larguraCat * i + larguraCat / 2; d += `${d ? 'L' : 'M'}${cx},${yl(v).toFixed(1)}`; });
    partes.push(`<path d="${d}" fill="none" stroke="${linha.cor}" stroke-width="2"/>`);
    linha.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) return; const cx = larguraCat * i + larguraCat / 2;
      partes.push(`<circle cx="${cx}" cy="${yl(v)}" r="3.2" fill="#fff" stroke="${linha.cor}" stroke-width="2"/><text x="${cx}" y="${yl(v) - 8}" class="ex" text-anchor="middle" fill="${linha.cor}">${fl(v)}</text>`);
    });
  }
  return `<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${partes.join('')}</svg>`;
}

/** Múltiplo no tempo com a média e a banda de um desvio. */
export function svgBanda({ datas, valores, media, inferior, superior, W = 330, H = 170, formato = (v) => `${nf(0).format(v)}x` }) {
  const eixoD = 40; const topo = 8; const base = 20; const largura = W - eixoD; const alto = H - topo - base;
  // pico de lucro deprimido (P/L de 200x num mês) achataria a série inteira: o eixo para em 1,6x o topo da faixa
  const teto = superior * 1.6;
  const vs = valores.filter(Number.isFinite).map((v) => Math.min(v, teto)).concat([inferior, superior]);
  let min = Math.min(...vs); let max = Math.max(...vs); const f = (max - min) * 0.08; min = Math.max(0, min - f); max += f;
  const n = datas.length; const x = (i) => i / (n - 1) * largura; const y = (v) => topo + (max - Math.min(v, teto)) / (max - min) * alto;
  const p = [`<rect x="0" y="${y(superior)}" width="${largura}" height="${y(inferior) - y(superior)}" fill="${COR.cobalto}" opacity=".07"/>`,
    `<line x1="0" x2="${largura}" y1="${y(media)}" y2="${y(media)}" stroke="${COR.tinta3}" stroke-dasharray="4 3"/>`];
  let d = ''; let aberto = false; let ult = null;
  valores.forEach((v, i) => { if (!Number.isFinite(v)) { aberto = false; return; } d += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; aberto = true; ult = i; });
  p.push(`<path d="${d}" fill="none" stroke="${COR.cobalto}" stroke-width="1.8"/>`);
  if (ult !== null) p.push(`<circle cx="${x(ult)}" cy="${y(valores[ult])}" r="3.2" fill="${COR.cobalto}"/>`);
  const marcas = [];
  for (const v of [superior, media, inferior]) if (!marcas.some((m) => Math.abs(y(m) - y(v)) < 13)) marcas.push(v);
  for (const v of marcas) p.push(`<text x="${largura + 6}" y="${y(v) + 4}" class="ex">${formato(v)}</text>`);
  const passoD = Math.max(1, Math.round(n / 4));
  for (let i = passoD; i < n - passoD / 2; i += passoD) p.push(`<text x="${x(i)}" y="${H - 4}" class="ex" text-anchor="middle">${datas[i].slice(0, 4)}</text>`);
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
  return `<section class="disc"><h2 class="secao">Disclaimer</h2><div class="disc-txt">${paragrafos.map(([m, t]) => `<p>${m ? `<b>${m}</b> ` : ''}${esc(t)}</p>`).join('')}</div></section>`;
}

// ------------------------------------------------------------------ documento

const FONTES = '<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=block" rel="stylesheet">';

/**
 * O HTML inteiro, pronto para o Chrome imprimir. A primeira folha é desenhada (altura fixa, sem margem do @page);
 * dali em diante o texto corre e o navegador quebra, com cabeçalho e rodapé pelas caixas de margem.
 */
export function documento({ titulo, rodape, corpo, m = marca() }) {
  const logo = logoUrl(m.cor, 118);
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>${FONTES}
<style>
@page { size: A4 portrait; margin: 70px 56px 58px;
  @top-left { content: url(${logo}); vertical-align: bottom; padding-bottom: 14px; }
  @top-right { content: "${esc(rodape.topo)}"; font: 500 9.5px Inter, sans-serif; color: #656d83; letter-spacing: .06em; text-transform: uppercase; vertical-align: bottom; padding-bottom: 16px; }
  @bottom-left { content: "${esc(rodape.esquerda)}"; font: 400 9.5px Inter, sans-serif; color: #9aa0b2; vertical-align: top; padding-top: 18px; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 500 9.5px Inter, sans-serif; color: #9aa0b2; vertical-align: top; padding-top: 18px; }
}
@page :first { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }
${CSS}
</style></head><body>${corpo}</body></html>`;
}

const CSS = `
:root { --tinta:#0b0d12; --tinta-2:#3a4050; --tinta-3:#656d83; --tinta-4:#9aa0b2; --linha:#e0e3ea; --linha-2:#eef0f4; --papel-2:#f6f7fa;
  --cobalto:#2450f0; --cobalto-fundo:#eaf0ff; --alta:#0b8a5c; --alta-fundo:#e4f5ed; --baixa:#cc3940; --baixa-fundo:#fdecec;
  --neutro:#4b5266; --neutro-fundo:#eef0f4; --escuro:#0b0d12;
  --f-display:'Archivo', 'Inter', sans-serif; --f-ui:'Inter', system-ui, sans-serif; --f-mono:'JetBrains Mono', ui-monospace, monospace; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: var(--f-ui); color: var(--tinta); font-size: 13.5px; line-height: 1.55; }
b, strong { font-weight: 600; color: var(--tinta); }
.mono, .n { font-family: var(--f-mono); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
svg.g { display: block; max-width: 100%; height: auto; overflow: visible; }
svg.g .ex { font: 400 10.5px var(--f-ui); fill: #656d83; }
svg.g .vb { font: 600 10.5px var(--f-mono); fill: #3a4050; }
svg.g .et { font: 600 10.5px var(--f-mono); fill: #fff; text-anchor: middle; }
svg.g .nv { font: 700 9.5px var(--f-ui); text-anchor: middle; letter-spacing: .06em; text-transform: uppercase; }

/* ---------- primeira folha ---------- */
.folha1 { width: 210mm; height: 297mm; position: relative; overflow: hidden; break-after: page; display: flex; flex-direction: column; }
.topo-escuro { background: var(--escuro); color: #eef0f6; padding: 34px 56px 28px; position: relative; overflow: hidden; }
.topo-escuro::before { content: ''; position: absolute; inset: 0; background:
  radial-gradient(520px 260px at 92% -10%, rgba(36,80,240,.55), transparent 70%),
  radial-gradient(380px 220px at 70% 120%, rgba(122,90,240,.28), transparent 70%); }
.topo-escuro::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: linear-gradient(90deg, #1b3fcf, #2450f0 45%, #7a5af0 75%, #e8a23a); }
.topo-escuro > * { position: relative; }
.cab { display: flex; justify-content: space-between; align-items: center; }
.cab .logo svg { height: 19px; width: auto; display: block; }
.cab .tipo { font: 600 10.5px var(--f-ui); letter-spacing: .16em; text-transform: uppercase; color: #a9b0c4; }
.cab .tipo b { color: #fff; }
.eyebrow { font: 600 11px var(--f-ui); letter-spacing: .16em; text-transform: uppercase; color: #9fb3ff; }
.ativo { display: flex; align-items: flex-end; gap: 18px; margin-top: 26px; }
.ativo h1 { font: 800 64px/0.92 var(--f-display); font-stretch: 105%; letter-spacing: -0.02em; color: #fff; }
.ativo .nome { font: 500 17px var(--f-ui); color: #c3c8d7; padding-bottom: 6px; }
.ativo .nome small { display: block; font-size: 12px; color: #8e95ab; margin-top: 2px; }
.manchete { font: 700 24px/1.22 var(--f-display); letter-spacing: -0.01em; color: #fff; margin-top: 18px; max-width: 640px; }
.selo { display: inline-flex; align-items: center; gap: 8px; font: 700 12px var(--f-ui); letter-spacing: .12em; text-transform: uppercase; padding: 7px 13px 7px 11px; border-radius: 999px; }
.selo::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.selo.alta { background: var(--alta-fundo); color: var(--alta); }
.selo.baixa { background: var(--baixa-fundo); color: var(--baixa); }
.selo.neutro { background: var(--neutro-fundo); color: var(--neutro); }
.topo-escuro .selo.alta { background: rgba(14,159,110,.16); color: #4fd4a2; }
.topo-escuro .selo.baixa { background: rgba(229,72,77,.18); color: #ff8a8e; }
.topo-escuro .selo.neutro { background: rgba(255,255,255,.1); color: #d6dae5; }
.corpo1 { padding: 22px 56px 0; flex: 1; display: flex; flex-direction: column; min-height: 0; }
.corpo1 > *, .folha1 > * { flex-shrink: 0; }
.folha1 > .corpo1 { flex-shrink: 1; }
.rodape1 { padding: 0 56px 26px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 10.5px; color: var(--tinta-4); }
.assina { display: flex; align-items: center; gap: 12px; }
.assina .ini { width: 36px; height: 36px; border-radius: 50%; background: var(--cobalto); color: #fff; display: grid; place-items: center; font: 700 13px var(--f-ui); }
.assina .q { font-size: 12.5px; color: var(--tinta-2); line-height: 1.35; }
.assina .q b { display: block; font-size: 13.5px; color: var(--tinta); }

/* ---------- peças ---------- */
.kpis { display: grid; gap: 0; border: 1px solid var(--linha); border-radius: 12px; overflow: hidden; }
.kpis > div { padding: 12px 14px 11px; border-left: 1px solid var(--linha); }
.kpis > div:first-child { border-left: 0; }
.kpis .r { font: 600 10px var(--f-ui); letter-spacing: .12em; text-transform: uppercase; color: var(--tinta-3); }
.kpis .v { font: 600 21px/1.25 var(--f-mono); letter-spacing: -0.02em; margin-top: 4px; }
.kpis .s { font-size: 11.5px; color: var(--tinta-3); margin-top: 1px; }
.kpis-p > div { padding: 10px 14px 9px; } .kpis-p .v { font-size: 19px; }
.kpis .entrada { background: var(--cobalto-fundo); } .kpis .entrada .v { color: var(--cobalto); }
.kpis .stop .v { color: var(--baixa); } .kpis .alvo .v { color: var(--alta); }
.alta-t { color: var(--alta); } .baixa-t { color: var(--baixa); }
.rotulo { font: 600 10.5px var(--f-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--cobalto); margin-bottom: 9px; }
.legenda { display: flex; gap: 16px; font-size: 11px; color: var(--tinta-3); margin-top: 6px; flex-wrap: wrap; }
.legenda i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 6px; }
.fonte { font-size: 10.5px; color: var(--tinta-4); margin-top: 6px; }
.pontos { list-style: none; }
.pontos li { position: relative; padding-left: 22px; margin-bottom: 9px; color: var(--tinta-2); }
.pontos li::before { content: ''; position: absolute; left: 2px; top: 8px; width: 8px; height: 8px; background: var(--cobalto); transform: rotate(45deg); border-radius: 1px; }
.pontos li b { color: var(--tinta); }
h2.secao { font: 700 19px var(--f-display); letter-spacing: -0.01em; margin: 0 0 4px; padding-bottom: 8px; border-bottom: 2px solid var(--tinta); display: flex; align-items: baseline; gap: 12px; break-after: avoid; }
h2.secao .num { font: 600 13px var(--f-mono); color: var(--cobalto); }
h3 { font: 700 15px var(--f-display); margin: 18px 0 6px; break-after: avoid; }
p { color: var(--tinta-2); }
p + p { margin-top: 9px; }
section.s { margin-top: 22px; }
section.s:first-child { margin-top: 0; }
.inteiro { break-inside: avoid; }
.col2 { display: grid; grid-template-columns: 1fr 1fr; gap: 26px; }
.col-lat { display: grid; grid-template-columns: 1fr 236px; gap: 26px; }
table.t { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.t th { font: 600 10px var(--f-ui); letter-spacing: .1em; text-transform: uppercase; color: var(--tinta-3); text-align: right; padding: 0 8px 7px; border-bottom: 1px solid var(--tinta); }
table.t th:first-child, table.t td:first-child { text-align: left; padding-left: 0; }
table.t td { padding: 6px 8px; border-bottom: 1px solid var(--linha-2); text-align: right; font-family: var(--f-mono); font-variant-numeric: tabular-nums; color: var(--tinta); }
table.t td:first-child { font-family: var(--f-ui); color: var(--tinta-2); }
table.t td:last-child, table.t th:last-child { padding-right: 0; }
table.t tr.forte td { font-weight: 600; color: var(--tinta); }
table.t tr.forte td:first-child { color: var(--tinta); font-weight: 600; }
table.t .proj { background: var(--papel-2); }
table.t tr.eu td { background: var(--cobalto-fundo); }
table.t tr.eu td:first-child { font-weight: 600; color: var(--cobalto); }
.ficha { background: var(--papel-2); border-radius: 12px; padding: 16px 16px 12px; }
.ficha .l { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--linha); font-size: 12.5px; }
.ficha .l:last-child { border-bottom: 0; }
.ficha .l span { color: var(--tinta-3); }
.ficha .l b { font: 600 12.5px var(--f-mono); text-align: right; }
.cartoes { display: grid; gap: 12px; }
.cartao { border: 1px solid var(--linha); border-radius: 12px; padding: 11px 13px 10px; break-inside: avoid; }
.cartao .r { font: 600 10px var(--f-ui); letter-spacing: .12em; text-transform: uppercase; color: var(--tinta-3); }
.cartao .v { font: 600 18px/1.3 var(--f-mono); margin-top: 2px; }
.cartao .s { font-size: 11.5px; color: var(--tinta-2); margin-top: 2px; line-height: 1.4; }
.marcador { display: inline-block; font: 600 10px var(--f-ui); letter-spacing: .1em; text-transform: uppercase; padding: 3px 8px; border-radius: 5px; background: var(--neutro-fundo); color: var(--neutro); vertical-align: 2px; }
.marcador.alta { background: var(--alta-fundo); color: var(--alta); } .marcador.baixa { background: var(--baixa-fundo); color: var(--baixa); }
.disc { break-before: page; }
.disc-txt { columns: 2; column-gap: 26px; margin-top: 14px; }
.disc-txt p { font-size: 9.6px; line-height: 1.5; color: var(--tinta-3); margin: 0 0 8px; break-inside: avoid-column; }
.disc-txt p b { color: var(--tinta-2); }
.exemplo { position: absolute; top: 14px; right: 56px; font: 600 9px var(--f-ui); letter-spacing: .14em; text-transform: uppercase; color: #ffb4a0; border: 1px solid rgba(255,180,160,.5); padding: 3px 8px; border-radius: 4px; z-index: 3; }
`;
