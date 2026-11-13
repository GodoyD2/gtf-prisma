// Mais baratas contra a própria história (#/valor): o ranking diário de valor da bolsa inteira.
//
// Os números de cada empresa vêm prontos do universo (/api/ativo?valor=1, calculados por
// api/_valor.js na rotina noturna); as regras (corte no lucro, régua por tipo de empresa,
// exclusões, veredito) vêm de /api/data?acao=valor-regras e são aplicadas aqui por
// app/js/valor-regras.js. Quem edita vê o efeito de uma mudança antes de salvar.

import * as auth from '../auth.js';
import { esc, icone, toast, delegar, estadoVazio } from '../ui.js';
import { numero, pct, data as dataBR } from '../fmt.js';
import {
  VEREDITOS, REGUAS, ranking, normalizarRegras, regrasPadrao, errosDasRegras, diferencasDeRegras,
} from '../valor-regras.js';

const ANO = new Date().getFullYear();

let dados = null;     // { empresas, dataPreco, geradoEm }
let servidor = null;  // { regras, carimbo, podeEditar, historico, padrao, salvoEm }
let rascunho = null;  // cópia das regras em edição (null fora da edição)
const ui = { aba: 'pl', base: 'A', setor: '', casas: 0, veredito: '', motivo: '' };

const regrasEmUso = () => rascunho || servidor?.regras || regrasPadrao();
const vezes = (v, casas = 1) => (Number.isFinite(v) ? `${numero(v, casas)}x` : '–');
const pctInteiro = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${numero(v * 100, 0)}%` : '–');

async function pedir(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, headers: { 'Content-Type': 'application/json', ...(await auth.cabecalho()), ...(opcoes.headers || {}) } });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(corpo.erro || `HTTP ${r.status}`), { status: r.status, corpo });
  return corpo;
}

// ------------------------------------------------------------------ filtros

function filtrar(lista) {
  return lista.filter((a) => {
    if (ui.setor && a.setor !== ui.setor) return false;
    if (ui.casas && (a.casas || 0) < ui.casas) return false;
    if (ui.veredito === 'sem' && a.veredito) return false;
    if (ui.veredito && ui.veredito !== 'sem' && a.veredito !== ui.veredito) return false;
    return true;
  });
}

function setoresDe(r) {
  const s = new Set();
  for (const lista of [...Object.values(r.porRegua), r.fora]) for (const a of lista) if (a.setor) s.add(a.setor);
  return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

// ------------------------------------------------------------------ pedaços da tabela

function celulaEmpresa(a) {
  const aviso = a.avisos.length
    ? ` <span class="vl-aviso" title="${esc(a.avisos.join('\n'))}">${icone('alerta')}</span>`
    : '';
  return `<td class="vl-emp"><a href="#/ativo/${esc(a.ticker)}"><b>${esc(a.ticker)}</b></a>${aviso}<span class="rotulo">${esc(a.nome || '')}</span></td>`;
}

function dicaDaHistoria(a) {
  const campo = REGUAS[a.regua].campo;
  const anos = a.historia.anos.map((h) => `${h.ano}: ${h.semPreco ? 'sem preço' : Number.isFinite(h.v) && h.v > 0 ? vezes(h.v) : 'prejuízo ou negativo'}`);
  const base = a.medianaManual ? `Mediana manual: ${a.medianaOrigem}.` : `Mediana dos exercícios com ${REGUAS[a.regua].nome} positivo${campo === 'pl' ? ' abaixo do teto' : ''}.`;
  return `${base}\n${anos.join('\n')}`;
}

function celulaVeredito(a) {
  if (rascunho) {
    const atual = rascunho.papeis[a.ticker]?.veredito || '';
    return `<td><select class="entrada vl-sel" data-vl-veredito="${esc(a.ticker)}">
      <option value="">–</option>${Object.entries(VEREDITOS).map(([k, n]) => `<option value="${k}"${k === atual ? ' selected' : ''}>${n}</option>`).join('')}
    </select></td>`;
  }
  if (!a.veredito) return '<td class="mudo-2">–</td>';
  const quando = a.vereditoEm ? ` em ${dataBR(a.vereditoEm)}` : '';
  return `<td><span class="vl-v vl-v-${a.veredito}" title="${esc(`${VEREDITOS[a.veredito]}${quando}${a.vereditoOrigem ? ` · ${a.vereditoOrigem}` : ''}`)}">${VEREDITOS[a.veredito]}</span></td>`;
}

const desconto = (a) => `<td class="num vl-desc ${a.desconto < 0 ? 'vl-barata' : 'mudo'}"><b>${pctInteiro(a.desconto)}</b></td>`;
const mediana = (a) => `<td class="num" title="${esc(dicaDaHistoria(a))}">${vezes(a.mediana)}${a.medianaManual ? '<sup>*</sup>' : ''}</td>`;
const casas = (a) => `<td class="num mudo">${a.casas || '–'}</td>`;

function tabelaPl(lista) {
  const b = ui.base;
  const marca = (k) => (b === k ? ' vl-base' : '');
  return `<table class="tabela vl-tabela">
    <thead><tr><th class="num">#</th><th class="vl-col-emp">Empresa</th>
      <th class="num${marca('A')}">P/L ${ANO}E</th><th class="num">P/L ${ANO + 1}E</th><th class="num${marca('Bc')}">${ANO + 1}E c/ corte</th>
      <th class="num${marca('12m')}">P/L 12m</th><th class="num">Mediana</th><th class="num">Desconto</th><th class="num">Casas</th><th>Veredito</th></tr></thead>
    <tbody>${lista.map((a, i) => `<tr>
      <td class="num mudo">${i + 1}</td>${celulaEmpresa(a)}
      <td class="num${marca('A')}">${vezes(a.plA)}</td>
      <td class="num">${vezes(a.plB)}</td>
      <td class="num${marca('Bc')}" title="${esc(`Corte de ${pctInteiro(-a.corte).replace('+', '')} no lucro de ${ANO + 1} (${a.corteDe === 'papel' ? 'regra do papel' : `grupo ${a.grupo.nome}`})`)}">${vezes(a.plBc)}<span class="vl-corte">${a.corte ? `−${numero(a.corte * 100, 0)}%` : ''}</span></td>
      <td class="num${marca('12m')}">${vezes(a.pl12m)}</td>
      ${mediana(a)}${desconto(a)}${casas(a)}${celulaVeredito(a)}
    </tr>`).join('')}</tbody></table>`;
}

function tabelaPvp(lista) {
  return `<table class="tabela vl-tabela">
    <thead><tr><th class="num">#</th><th class="vl-col-emp">Empresa</th><th class="num vl-base">P/VP</th><th class="num">Mediana</th><th class="num">Desconto</th>
      <th class="num">ROE</th><th class="num">P/L ${ANO}E</th><th class="num">Casas</th><th>Veredito</th></tr></thead>
    <tbody>${lista.map((a, i) => `<tr>
      <td class="num mudo">${i + 1}</td>${celulaEmpresa(a)}
      <td class="num vl-base">${vezes(a.atual, 2)}</td>${mediana(a)}${desconto(a)}
      <td class="num">${Number.isFinite(a.roe) ? pct(a.roe, 1, false) : '–'}</td><td class="num">${vezes(a.plA)}</td>${casas(a)}${celulaVeredito(a)}
    </tr>`).join('')}</tbody></table>`;
}

function tabelaEv(lista) {
  return `<table class="tabela vl-tabela">
    <thead><tr><th class="num">#</th><th class="vl-col-emp">Empresa</th><th class="num vl-base">EV/EBITDA 12m</th><th class="num">Mediana</th><th class="num">Desconto</th>
      <th class="num">P/L ${ANO}E</th><th class="num">Casas</th><th>Veredito</th></tr></thead>
    <tbody>${lista.map((a, i) => `<tr>
      <td class="num mudo">${i + 1}</td>${celulaEmpresa(a)}
      <td class="num vl-base">${vezes(a.atual)}</td>${mediana(a)}${desconto(a)}
      <td class="num">${vezes(a.plA)}</td>${casas(a)}${celulaVeredito(a)}
    </tr>`).join('')}</tbody></table>`;
}

const TITULO_DO_MOTIVO = {
  manual: 'Tirados pela equipe',
  semEstimativa: 'Sem lucro projetado pelas casas',
  semHistoria: 'Pouca história para comparar',
  prejuizo: 'Prejuízo nos últimos 12 meses',
  semMultiplo: 'Sem o múltiplo de hoje',
};

function tabelaFora(lista) {
  const grupos = new Map();
  for (const a of lista) {
    const chave = a.fora[0]?.chave || 'semMultiplo';
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(a);
  }
  const ordem = ['manual', 'semEstimativa', 'semHistoria', 'prejuizo', 'semMultiplo'];
  const chaves = [...grupos.keys()].sort((x, y) => ordem.indexOf(x) - ordem.indexOf(y));
  return `<table class="tabela vl-tabela vl-fora">
    <thead><tr><th class="vl-col-emp">Empresa</th><th>Grupo</th><th>Por que está fora</th></tr></thead>
    <tbody>${chaves.map((c) => `<tr class="vl-sub"><td colspan="3">${esc(TITULO_DO_MOTIVO[c] || c)} · ${grupos.get(c).length}</td></tr>
      ${grupos.get(c).map((a) => `<tr>${celulaEmpresa(a)}<td class="mudo">${esc(a.grupo.nome)}</td>
        <td class="vl-motivo">${esc(a.fora.map((f) => f.texto).join(' '))}</td></tr>`).join('')}`).join('')}</tbody></table>`;
}

// ------------------------------------------------------------------ painel

function resumoHtml(r) {
  const s = r.resumo;
  const rotuloBase = ui.base === 'Bc' ? `P/L ${ANO + 1}E com corte` : ui.base === '12m' ? 'P/L de 12 meses' : `P/L ${ANO}E`;
  const v = s.vereditos;
  return `<div class="faixa-kpi vl-resumo">
    <div class="kpi"><span class="kpi-rotulo">Desconto mediano</span><span class="kpi-valor">${pctInteiro(s.descontoMediano)}</span>
      <span class="kpi-nota">${rotuloBase} contra a mediana · ${s.naRegua} empresas</span></div>
    <div class="kpi"><span class="kpi-rotulo">P/L ${ANO + 1}E com corte</span><span class="kpi-valor">${vezes(s.plBcMediano)}</span>
      <span class="kpi-nota">${vezes(s.medianaHistorica)} na história (medianas)</span></div>
    <div class="kpi"><span class="kpi-rotulo">Vereditos</span><span class="kpi-valor">${v.compra} · ${v.cenarioA} · ${v.armadilha}</span>
      <span class="kpi-nota">compra · cenário A · armadilha</span></div>
  </div>`;
}

function filtrosHtml(r) {
  const op = (valor, rotulo, atual) => `<option value="${esc(valor)}"${String(atual) === String(valor) ? ' selected' : ''}>${esc(rotulo)}</option>`;
  return `<div class="vl-filtros">
    ${ui.aba === 'pl' ? `<select class="entrada vl-sel" id="vl-base" aria-label="Múltiplo que mede o desconto">
      ${op('A', `Desconto pelo P/L ${ANO}E`, ui.base)}${op('Bc', `Pelo P/L ${ANO + 1}E com corte`, ui.base)}${op('12m', 'Pelo P/L de 12 meses', ui.base)}</select>` : ''}
    <select class="entrada vl-sel" id="vl-setor" aria-label="Setor">${op('', 'Todos os setores', ui.setor)}${setoresDe(r).map((s) => op(s, s, ui.setor)).join('')}</select>
    <select class="entrada vl-sel" id="vl-casas" aria-label="Casas com projeção">${op(0, 'Qualquer cobertura', ui.casas)}${op(2, '2 casas ou mais', ui.casas)}${op(3, '3 casas ou mais', ui.casas)}</select>
    <select class="entrada vl-sel" id="vl-veredito" aria-label="Veredito">${op('', 'Todos os vereditos', ui.veredito)}${Object.entries(VEREDITOS).map(([k, n]) => op(k, n, ui.veredito)).join('')}${op('sem', 'Sem veredito', ui.veredito)}</select>
  </div>`;
}

function rankingHtml() {
  const r = ranking(dados.empresas, regrasEmUso(), { anoCorrente: ANO, base: ui.base });
  const abas = [
    ['pl', 'P/L', r.porRegua.pl.length],
    ['pvp', 'Bancos · P/VP', r.porRegua.pvp.length],
    ['evEbitda', 'Commodities · EV/EBITDA', r.porRegua.evEbitda.length],
    ['fora', 'Fora da régua', r.fora.length],
  ];
  const lista = filtrar(ui.aba === 'fora' ? r.fora : r.porRegua[ui.aba]);
  const tabela = !lista.length
    ? estadoVazio({ titulo: 'Nada neste recorte', texto: 'Mude o setor, a cobertura ou o veredito.' })
    : ui.aba === 'pl' ? tabelaPl(lista) : ui.aba === 'pvp' ? tabelaPvp(lista) : ui.aba === 'evEbitda' ? tabelaEv(lista) : tabelaFora(lista);
  return `${resumoHtml(r)}
    <div class="cartao">
      <div class="cartao-cabeca vl-cabeca">
        <div class="segmento">${abas.map(([k, n, q]) => `<button class="${ui.aba === k ? 'ativo' : ''}" data-vl-aba="${k}">${n} <span class="mudo-2">${q}</span></button>`).join('')}</div>
        ${filtrosHtml(r)}
      </div>
      <div class="tabela-envolve">${tabela}</div>
    </div>`;
}

// ------------------------------------------------------------------ regras

function quemEntra(g) {
  if (!g.casa) return 'o que não caiu em nenhum grupo acima';
  const partes = [];
  for (const k of ['segmento', 'subsetor', 'setor', 'tickers']) if (g.casa[k]?.length) partes.push(g.casa[k].join(', '));
  return partes.join(' · ');
}

function regrasHtml() {
  const r = regrasEmUso();
  const ed = !!rascunho;
  const corteIn = (valor, atributos) => (ed
    ? `<input class="entrada num vl-pct" type="number" min="0" max="89" step="1" value="${Number.isFinite(valor) ? Math.round(valor * 100) : ''}" ${atributos}>%`
    : `${Number.isFinite(valor) ? `${numero(valor * 100, 0)}%` : 'do grupo'}`);
  const papeis = Object.entries(r.papeis).sort(([a], [b]) => a.localeCompare(b));
  const fora = Object.entries(r.fora).sort(([a], [b]) => a.localeCompare(b));
  const par = r.parametros;
  const parIn = (k, passo = 1) => (ed ? `<input class="entrada num vl-par" type="number" step="${passo}" min="0" value="${par[k]}" data-vl-par="${k}">` : `<b>${numero(par[k], passo < 1 ? 1 : 0)}</b>`);
  const historico = servidor?.historico || [];
  return `<details class="cartao vl-regras"${ed ? ' open' : ''}>
    <summary class="cartao-cabeca"><h3>Regras do ranking</h3><span class="rotulo">cortes, régua por tipo de empresa, exclusões e vereditos${servidor?.padrao ? ' · padrão do estudo de 12/11' : servidor?.salvoEm ? ` · salvas em ${dataBR(servidor.salvoEm.slice(0, 10))}` : ''}</span></summary>
    <div class="cartao-corpo vl-regras-corpo">
      <p class="vl-texto">O desconto é o múltiplo de hoje contra a mediana do múltiplo de fim dos exercícios de ${ANO - 5} a ${ANO - 1} (valor de mercado no último pregão do exercício sobre o lucro, o patrimônio ou o EBITDA daquele exercício, com a quantidade de ações de hoje). O lucro projetado é a mediana das casas do acervo, a última palavra de cada uma nos últimos 12 meses. O corte vale para o lucro de ${ANO + 1}: P/L com corte = P/L ÷ (1 − corte).</p>

      <h4>Grupos</h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Grupo</th><th>Régua</th><th class="num">Corte ${ANO + 1}</th><th>Quem entra</th></tr></thead>
        <tbody>${r.grupos.map((g, i) => `<tr><td><b>${esc(g.nome)}</b></td>
          <td>${ed ? `<select class="entrada vl-sel" data-vl-regua="${i}">${Object.entries(REGUAS).map(([k, x]) => `<option value="${k}"${k === g.regua ? ' selected' : ''}>${x.nome}</option>`).join('')}</select>` : REGUAS[g.regua].nome}</td>
          <td class="num">${corteIn(g.corte, `data-vl-grupo="${i}"`)}</td><td class="mudo vl-quem">${esc(quemEntra(g))}</td></tr>`).join('')}</tbody></table></div>

      <h4>Papéis com regra própria <span class="rotulo">${papeis.length}</span></h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Papel</th><th class="num">Corte ${ANO + 1}</th><th>Veredito</th><th class="num">Mediana manual</th><th>Desde</th>${ed ? '<th></th>' : ''}</tr></thead>
        <tbody>${papeis.map(([t, e]) => `<tr><td><b>${esc(t)}</b></td>
          <td class="num">${corteIn(e.corte, `data-vl-papel-corte="${esc(t)}"`)}</td>
          <td>${ed ? `<select class="entrada vl-sel" data-vl-veredito="${esc(t)}"><option value="">–</option>${Object.entries(VEREDITOS).map(([k, n]) => `<option value="${k}"${k === e.veredito ? ' selected' : ''}>${n}</option>`).join('')}</select>` : esc(VEREDITOS[e.veredito] || '–')}</td>
          <td class="num">${ed ? `<input class="entrada num vl-num" type="number" step="0.1" min="0" value="${e.mediana ?? ''}" data-vl-papel-mediana="${esc(t)}">` : e.mediana != null ? `<span title="${esc(e.medianaOrigem || '')}">${vezes(e.mediana)}</span>` : '–'}</td>
          <td class="mudo">${e.em ? dataBR(e.em) : '–'}${e.origem ? ` · ${esc(e.origem)}` : e.por ? ` · ${esc(e.por)}` : ''}</td>
          ${ed ? `<td><button class="btn btn-fantasma btn-p" data-vl-tirar-papel="${esc(t)}" title="Volta ao corte do grupo e tira o veredito">${icone('fechar')}</button></td>` : ''}</tr>`).join('')}
        ${ed ? `<tr><td colspan="6"><input class="entrada vl-ticker" id="vl-novo-papel" placeholder="Papel (ex.: WEGE3)" maxlength="6"> <button class="btn btn-fantasma btn-p" data-vl-add-papel>${icone('mais')} Regra para o papel</button></td></tr>` : ''}</tbody></table></div>

      <h4>Fora da régua por decisão da equipe <span class="rotulo">${fora.length}</span></h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Papel</th><th>Motivo</th><th>Desde</th>${ed ? '<th></th>' : ''}</tr></thead>
        <tbody>${fora.map(([t, e]) => `<tr><td><b>${esc(t)}</b></td>
          <td>${ed ? `<input class="entrada vl-motivo-in" value="${esc(e.motivo)}" data-vl-fora-motivo="${esc(t)}">` : esc(e.motivo)}</td>
          <td class="mudo">${e.em ? dataBR(e.em) : '–'}${e.origem ? ` · ${esc(e.origem)}` : e.por ? ` · ${esc(e.por)}` : ''}</td>
          ${ed ? `<td><button class="btn btn-fantasma btn-p" data-vl-tirar-fora="${esc(t)}" title="Volta à régua">${icone('fechar')}</button></td>` : ''}</tr>`).join('')}
        ${ed ? `<tr><td colspan="4"><input class="entrada vl-ticker" id="vl-novo-fora" placeholder="Papel" maxlength="6"> <input class="entrada vl-motivo-in" id="vl-novo-fora-motivo" placeholder="Motivo"> <button class="btn btn-fantasma btn-p" data-vl-add-fora>${icone('mais')} Tirar da régua</button></td></tr>` : ''}</tbody></table></div>

      <h4>Parâmetros</h4>
      <ul class="vl-pars">
        <li>Teto do P/L de fim de exercício na mediana: ${parIn('tetoPl')}x (acima disso o lucro do ano foi mínimo)</li>
        <li>Teto do EV/EBITDA de fim de exercício: ${parIn('tetoEvEbitda')}x</li>
        <li>Exercícios válidos para haver mediana: ${parIn('anosMinimos')}</li>
        <li>Aviso quando o lucro de 12 meses passa de ${parIn('lucroContraHistoria', 0.1)} vezes o lucro mediano da história</li>
        <li>Liquidez mínima: R$ ${parIn('liquidezMinima', 100000)} por dia (média de 2 meses)</li>
      </ul>

      <div class="vl-acoes">${!servidor?.podeEditar ? '<span class="rotulo">Só quem edita o Guia de Ações muda as regras.</span>'
        : ed ? `<input class="entrada vl-motivo-in" id="vl-motivo" placeholder="Motivo da mudança (vai para o histórico)" value="${esc(ui.motivo)}">
          <button class="btn btn-primario" data-vl-salvar>Salvar regras</button><button class="btn btn-fantasma" data-vl-cancelar>Cancelar</button>
          <span class="rotulo" id="vl-diff">${esc(diferencasDeRegras(servidor.regras, rascunho).join(' · ') || 'Nada mudou ainda.')}</span>`
        : '<button class="btn btn-fantasma" data-vl-editar>Editar regras e vereditos</button>'}</div>

      ${historico.length ? `<h4>Histórico</h4><ul class="vl-hist">${historico.map((h) => `<li><span class="mudo">${dataBR(h.em.slice(0, 10))} · ${esc(h.por)}</span>${h.motivo ? ` · ${esc(h.motivo)}` : ''}<br>${esc((h.mudou || []).join(' · '))}</li>`).join('')}</ul>` : ''}
    </div>
  </details>`;
}

// ------------------------------------------------------------------ desenho e eventos

function desenhar(raiz) {
  if (!dados) return;
  const fonte = `Preços de ${dataBR(dados.dataPreco)} · lucro projetado: mediana das casas do acervo · história: múltiplo de fim de ${ANO - 5} a ${ANO - 1}`;
  raiz.innerHTML = `<div class="vl">
    <p class="vl-fonte rotulo">${esc(fonte)}${rascunho ? ' · <b>editando: o ranking já mostra as regras novas</b>' : ''}</p>
    <div id="vl-ranking">${rankingHtml()}</div>
    ${regrasHtml()}
  </div>`;
}

const redesenharRanking = (raiz) => { const el = raiz.querySelector('#vl-ranking'); if (el) el.innerHTML = rankingHtml(); };
const atualizarDiff = (raiz) => {
  const el = raiz.querySelector('#vl-diff');
  if (el && rascunho) el.textContent = diferencasDeRegras(servidor.regras, rascunho).join(' · ') || 'Nada mudou ainda.';
};
const fracao = (texto) => {
  const n = Number(String(texto).replace(',', '.'));
  return texto === '' || !Number.isFinite(n) ? null : n / 100;
};

function ligar(raiz) {
  if (raiz.dataset.vlLigado) return;
  raiz.dataset.vlLigado = '1';
  delegar(raiz, 'click', '[data-vl-aba]', (_, el) => { ui.aba = el.dataset.vlAba; redesenharRanking(raiz); });
  raiz.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.id === 'vl-base') ui.base = el.value;
    else if (el.id === 'vl-setor') ui.setor = el.value;
    else if (el.id === 'vl-casas') ui.casas = Number(el.value) || 0;
    else if (el.id === 'vl-veredito') ui.veredito = el.value;
    else if (rascunho && el.dataset.vlVeredito) {
      const t = el.dataset.vlVeredito;
      const e = { ...(rascunho.papeis[t] || {}) };
      if (el.value) e.veredito = el.value; else delete e.veredito;
      if (Object.keys(e).some((k) => ['corte', 'veredito', 'mediana', 'nota'].includes(k))) rascunho.papeis[t] = e; else delete rascunho.papeis[t];
      desenhar(raiz); return;
    } else if (rascunho && el.dataset.vlGrupo) rascunho.grupos[Number(el.dataset.vlGrupo)].corte = fracao(el.value) ?? 0;
    else if (rascunho && el.dataset.vlRegua) rascunho.grupos[Number(el.dataset.vlRegua)].regua = el.value;
    else if (rascunho && el.dataset.vlPapelCorte) {
      const e = rascunho.papeis[el.dataset.vlPapelCorte];
      const v = fracao(el.value);
      if (v == null) delete e.corte; else e.corte = v;
    } else if (rascunho && el.dataset.vlPapelMediana) {
      const e = rascunho.papeis[el.dataset.vlPapelMediana];
      const v = Number(String(el.value).replace(',', '.'));
      if (el.value === '' || !Number.isFinite(v)) { delete e.mediana; delete e.medianaOrigem; } else { e.mediana = v; e.medianaOrigem = e.medianaOrigem || 'mediana manual'; }
    } else if (rascunho && el.dataset.vlForaMotivo) rascunho.fora[el.dataset.vlForaMotivo].motivo = el.value;
    else if (rascunho && el.dataset.vlPar) { const v = Number(el.value); if (Number.isFinite(v) && v > 0) rascunho.parametros[el.dataset.vlPar] = v; }
    else if (el.id === 'vl-motivo') { ui.motivo = el.value; return; }
    else return;
    redesenharRanking(raiz);
    atualizarDiff(raiz);
  });
  delegar(raiz, 'click', '[data-vl-editar]', () => { rascunho = normalizarRegras(JSON.parse(JSON.stringify(servidor.regras))); desenhar(raiz); });
  delegar(raiz, 'click', '[data-vl-cancelar]', () => { rascunho = null; ui.motivo = ''; desenhar(raiz); });
  delegar(raiz, 'click', '[data-vl-tirar-papel]', (_, el) => { delete rascunho.papeis[el.dataset.vlTirarPapel]; desenhar(raiz); });
  delegar(raiz, 'click', '[data-vl-tirar-fora]', (_, el) => { delete rascunho.fora[el.dataset.vlTirarFora]; desenhar(raiz); });
  delegar(raiz, 'click', '[data-vl-add-papel]', () => {
    const t = (raiz.querySelector('#vl-novo-papel')?.value || '').trim().toUpperCase();
    if (!/^[A-Z]{4}\d{1,2}$/.test(t)) { toast('Digite um código da B3, como WEGE3.', 'erro'); return; }
    if (!rascunho.papeis[t]) rascunho.papeis[t] = { corte: 0 };
    desenhar(raiz);
  });
  delegar(raiz, 'click', '[data-vl-add-fora]', () => {
    const t = (raiz.querySelector('#vl-novo-fora')?.value || '').trim().toUpperCase();
    const motivo = (raiz.querySelector('#vl-novo-fora-motivo')?.value || '').trim();
    if (!/^[A-Z]{4}\d{1,2}$/.test(t)) { toast('Digite um código da B3, como WEGE3.', 'erro'); return; }
    if (!motivo) { toast('Escreva o motivo: ele aparece para quem lê o ranking.', 'erro'); return; }
    rascunho.fora[t] = { motivo };
    desenhar(raiz);
  });
  delegar(raiz, 'click', '[data-vl-salvar]', async (_, el) => {
    const erros = errosDasRegras(rascunho);
    if (erros.length) { toast(erros.join(' '), 'erro', 8000); return; }
    el.disabled = true;
    try {
      const corpo = await pedir('/api/data?acao=valor-regras', { method: 'POST', body: JSON.stringify({ regras: rascunho, carimbo: servidor.carimbo, motivo: ui.motivo }) });
      servidor = corpo;
      rascunho = null;
      ui.motivo = '';
      toast('Regras salvas.', 'ok');
    } catch (e) {
      toast(e.message, 'erro', 8000);
      el.disabled = false;
      return;
    }
    desenhar(raiz);
  });
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Mais baratas</h1><span class="rotulo">contra a própria história, a bolsa inteira</span>',

  async montar(raiz) {
    raiz.innerHTML = `<div class="vl"><p class="rotulo">Carregando o ranking…</p></div>`;
    try {
      const [d, s] = await Promise.all([pedir('/api/ativo?valor=1'), pedir('/api/data?acao=valor-regras')]);
      dados = d;
      servidor = s;
    } catch (e) {
      raiz.innerHTML = estadoVazio({ titulo: 'Ranking indisponível', texto: e.message });
      return;
    }
    if (!dados?.empresas?.length) {
      raiz.innerHTML = estadoVazio({ titulo: 'Ranking indisponível', texto: 'O universo de ações ainda não tem os números de valor. Rode npm run universo.' });
      return;
    }
    ligar(raiz);
    desenhar(raiz);
  },
};
