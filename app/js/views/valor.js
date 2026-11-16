// Sistema de valor (#/valor): a bolsa inteira separada em compra, cenário A, armadilha e sem
// desconto, com o cenário de juros e dólar do dia.
//
// Os números de cada empresa vêm prontos do universo (/api/ativo?valor=1: múltiplos contra a
// história em api/_valor.js, sinais das casas, trimestre e sensibilidade em api/_valor-sinais.js,
// leitura dos relatórios em scripts/valor-analises.mjs). As regras (régua e pesos por tipo de
// empresa, cortes, limiares, cenários, vereditos da equipe, exclusões) vêm de
// /api/data?acao=valor-regras e são aplicadas aqui por app/js/valor-regras.js. Quem edita vê o
// efeito antes de salvar.

import * as auth from '../auth.js';
import { esc, icone, toast, delegar, estadoVazio, abrirModal, fecharModal } from '../ui.js';
import { numero, data as dataBR } from '../fmt.js';
import { abrirRelatorio } from '../ativo/relatorios.js';
import {
  VEREDITOS, LEITURAS, REGUAS, MEDIDAS, ranking, normalizarRegras, regrasPadrao, errosDasRegras, diferencasDeRegras,
} from '../valor-regras.js';

const ANO = new Date().getFullYear();

let dados = null;     // { empresas, dataPreco, geradoEm, mercado, analises }
let servidor = null;  // { regras, carimbo, podeEditar, historico, padrao, salvoEm }
let rascunho = null;  // cópia das regras em edição (null fora da edição)
let ultimo = null;    // último cálculo (a ficha abre sem recalcular)
let raizAtual = null;
const ui = { aba: 'compra', base: 'A', setor: '', busca: '', so: '', motivo: '' };

const regrasEmUso = () => rascunho || servidor?.regras || regrasPadrao();
const mercado = () => dados?.mercado?.agora || null;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const vezes = (v, casas = 1) => (fin(v) ? `${numero(v, casas)}x` : '–');
const pctS = (v, casas = 0) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${numero(Math.abs(v * 100), casas)}%` : '–');
const pctN = (v, casas = 1) => (fin(v) ? `${numero(v * 100, casas)}%` : '–');
const reais = (v, casas = 2) => (fin(v) ? `R$ ${numero(v, casas)}` : '–');
const mi = (v) => (fin(v) ? `R$ ${numero(v / 1e6, 0)} mi` : '–');
const confianca = (c) => ({ alta: 'alta', media: 'média', baixa: 'baixa' }[c] || c || '');

async function pedir(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, headers: { 'Content-Type': 'application/json', ...(await auth.cabecalho()), ...(opcoes.headers || {}) } });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(corpo.erro || `HTTP ${r.status}`), { status: r.status, corpo });
  return corpo;
}

function calcular() {
  ultimo = ranking(dados.empresas, regrasEmUso(), { anoCorrente: ANO, base: ui.base, mercado: mercado() });
  return ultimo;
}

// ------------------------------------------------------------------ cenário

function painelDoCenario(r) {
  const c = r.resumo.cenario;
  const cen = regrasEmUso().cenarios;
  const m = mercado() || {};
  const serie = (m.diSerie || []).map((x) => x.contratos?.DI1F31).filter(fin);
  const semana = serie.length >= 2 ? serie[serie.length - 1] - serie[0] : null;
  const bp = (v) => `${numero(Math.abs(v * 100), 0)} bp`;
  const quedaNoC = r.porVeredito.compra.filter((a) => a.caiNoC);
  const cartao = (k) => {
    const x = cen[k];
    const ativo = c.atual === k;
    const oQue = k === 'A' ? `Abre a lista do cenário A: ${r.porVeredito.cenarioA.length} ações.`
      : k === 'B' ? `Só as compras: ${r.porVeredito.compra.length}.`
        : quedaNoC.length ? `Corta ${quedaNoC.length} ${quedaNoC.length === 1 ? 'compra que cai' : 'compras que caem'} mais de ${pctN(regrasEmUso().parametros.quedaNoC, 0)}: ${quedaNoC.slice(0, 6).map((a) => a.ticker).join(', ')}${quedaNoC.length > 6 ? '…' : ''}.` : 'Nenhuma compra cai mais que o limite.';
    const gatilho = k === 'A' ? `DI jan/31 a ${fin(x.di) ? `${numero(x.di, 2)}%` : '–'} ou menos${fin(x.dolar) ? `, dólar a ${reais(x.dolar)}` : ''}`
      : k === 'C' ? `DI jan/31 acima de ${fin(x.di) ? `${numero(x.di, 0)}%` : '–'} e dólar acima de ${reais(x.dolar)}` : 'entre os dois gatilhos';
    return `<div class="vl-cen${ativo ? ' vl-cen-ativo' : ''}">
      <div class="vl-cen-topo"><span class="vl-cen-letra">${k}</span><b>${esc(x.nome)}</b>${ativo ? `<span class="vl-cen-selo">${c.fixado ? 'fixado' : 'vigente'}</span>` : ''}</div>
      <p class="vl-cen-gatilho">${esc(gatilho)}</p>
      <p class="vl-cen-desc">${esc(x.descricao)}</p>
      <p class="vl-cen-faz">${esc(oQue)}</p>
    </div>`;
  };
  const distA = fin(c.paraA) ? (c.paraA > 0 ? `faltam ${bp(c.paraA)} para o gatilho do A` : `${bp(c.paraA)} abaixo do gatilho do A`) : '';
  const distC = fin(c.paraCJuros) && fin(c.paraCDolar) ? `o C está a ${bp(c.paraCJuros)} de juros e ${reais(c.paraCDolar)} de dólar` : '';
  return `<section class="cartao vl-cenario">
    <div class="cartao-cabeca"><h3>Cenário de juros e dólar</h3><span class="rotulo">6 a 12 meses · gatilhos do estudo de 12/11/2026 · DI futuro da B3, Selic, PTAX e Tesouro Direto</span></div>
    <div class="cartao-corpo">
      <div class="vl-mercado">
        <div class="kpi"><span class="kpi-rotulo">DI jan/31</span><span class="kpi-valor">${fin(c.di) ? `${numero(c.di, 2)}%` : '–'}</span>
          <span class="kpi-nota">${c.diData ? dataBR(c.diData) : ''}${fin(semana) && m.diSerie?.[0]?.data ? ` · ${semana > 0 ? '+' : semana < 0 ? '−' : ''}${bp(semana)} desde ${dataBR(m.diSerie[0].data)}` : ''}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Selic</span><span class="kpi-valor">${fin(c.selic) ? `${numero(c.selic, 2)}%` : '–'}</span><span class="kpi-nota">meta do Copom</span></div>
        <div class="kpi"><span class="kpi-rotulo">Dólar</span><span class="kpi-valor">${fin(c.usd) ? numero(c.usd, 4) : '–'}</span><span class="kpi-nota">${c.usdData ? `PTAX ${dataBR(c.usdData)}` : ''}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Prefixado 5 anos</span><span class="kpi-valor">${fin(m.pre5) ? `${numero(m.pre5, 2)}%` : '–'}</span><span class="kpi-nota">Tesouro ${m.jurosData ? dataBR(m.jurosData) : ''}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Juro real 10 anos</span><span class="kpi-valor">${fin(m.real10) ? `${numero(m.real10, 2)}%` : '–'}</span><span class="kpi-nota">IPCA+ interpolado</span></div>
      </div>
      <p class="vl-cen-frase"><b>Vale o cenário ${esc(c.atual)}</b>${c.fixado ? ` (fixado pela equipe; pelos gatilhos seria ${esc(c.auto)})` : ''}${distA ? ` · ${distA}` : ''}${distC ? ` · ${distC}` : ''}.</p>
      <div class="vl-cens">${['A', 'B', 'C'].map(cartao).join('')}</div>
    </div>
  </section>`;
}

// ------------------------------------------------------------------ resumo

function resumoHtml(r) {
  const s = r.resumo;
  const v = s.vereditos;
  const an = dados.analises;
  return `<div class="faixa-kpi vl-resumo">
    <div class="kpi"><span class="kpi-rotulo">Compra · Cenário A · Armadilha</span><span class="kpi-valor">${v.compra} · ${v.cenarioA} · ${v.armadilha}</span>
      <span class="kpi-nota">${v.semDesconto} sem desconto · ${r.fora.length} fora da régua</span></div>
    <div class="kpi"><span class="kpi-rotulo">Desconto mediano das baratas</span><span class="kpi-valor">${pctS(s.descontoMediano)}</span>
      <span class="kpi-nota">compras ${pctS(s.descontoMedianoPorVeredito.compra)} · armadilhas ${pctS(s.descontoMedianoPorVeredito.armadilha)}</span></div>
    <div class="kpi"><span class="kpi-rotulo">Vereditos da equipe</span><span class="kpi-valor">${s.daEquipe}</span>
      <span class="kpi-nota">o sistema sugere outro em ${s.divergentes}</span></div>
    <div class="kpi"><span class="kpi-rotulo">Relatórios lidos</span><span class="kpi-valor">${s.comLeitura}</span>
      <span class="kpi-nota">${an?.acervoAte ? `acervo até ${dataBR(an.acervoAte)}` : 'sem leitura ainda'}${an?.atualizadoEm ? ` · lidos em ${dataBR(an.atualizadoEm.slice(0, 10))}` : ''}</span></div>
  </div>`;
}

// ------------------------------------------------------------------ lista

const ABAS = [
  ['compra', 'Compra'], ['cenarioA', 'Cenário A'], ['armadilha', 'Armadilha'], ['semDesconto', 'Sem desconto'], ['fora', 'Fora da régua'], ['todas', 'Todas'],
];

function listaDaAba(r) {
  const lista = ui.aba === 'fora' ? r.fora
    : ui.aba === 'todas' ? r.todas.filter((a) => a.barateza != null && !a.fora.length).sort((x, y) => x.barateza - y.barateza)
      : r.porVeredito[ui.aba] || [];
  const q = ui.busca.trim().toUpperCase();
  return lista.filter((a) => {
    if (ui.setor && a.setor !== ui.setor) return false;
    if (ui.so === 'divergentes' && !a.divergente) return false;
    if (ui.so === 'equipe' && !a.equipe) return false;
    if (ui.so === 'sistema' && a.equipe) return false;
    if (q && !a.ticker.includes(q) && !String(a.nome || '').toUpperCase().includes(q)) return false;
    return true;
  });
}

function seloVeredito(v) {
  if (!v) return '<span class="mudo-2">–</span>';
  return `<span class="vl-v vl-v-${v}">${esc(VEREDITOS[v] || LEITURAS[v] || v)}</span>`;
}

function celulaVeredito(a) {
  const dica = [
    a.equipe ? `Equipe: ${VEREDITOS[a.equipe]}${a.equipeEm ? ` em ${dataBR(a.equipeEm)}` : ''}${a.equipeOrigem ? ` (${a.equipeOrigem})` : ''}` : 'Sem veredito da equipe: vale o do sistema',
    a.sugerido ? `Sistema: ${VEREDITOS[a.sugerido]}` : '',
    a.leitura ? `Leitura dos relatórios: ${LEITURAS[a.leitura.veredito]} (confiança ${confianca(a.leitura.confianca)})` : '',
    ...a.motivos,
  ].filter(Boolean).join('\n');
  return `<td class="vl-ver" title="${esc(dica)}">${seloVeredito(a.veredito)}<span class="vl-autor">${a.equipe ? 'equipe' : 'sistema'}</span>${a.divergente ? `<span class="vl-div">sistema: ${esc(VEREDITOS[a.sugerido])}</span>` : ''}</td>`;
}

function dicaDasMedidas(a) {
  return [`Desconto composto: ${pctS(a.barateza)} (média ponderada)`, ...a.medidas.map((m) => (m.id === 'alvo'
    ? `${m.nome}: potencial ${pctS(m.upside)} (${m.casas} casas) = ${pctS(m.desconto)} · peso ${pctN(m.peso, 0)}`
    : `${m.rotulo || m.nome}: ${vezes(m.atual)} contra ${vezes(m.mediana)} = ${pctS(m.desconto)} · peso ${pctN(m.peso, 0)}`))].join('\n');
}

function celulaLucro(a) {
  const rev = a.revisoes?.lucroSeguinte?.casas ? a.revisoes.lucroSeguinte : a.revisoes?.lucroAno?.casas ? a.revisoes.lucroAno : null;
  const t = a.trimestre;
  const classe = { cai: 'vl-l-cai', atencao: 'vl-l-atencao', sobe: 'vl-l-sobe', estavel: 'vl-l-estavel' }[a.lucro];
  const marca = { cai: '▼', atencao: '▽', sobe: '▲', estavel: '•' }[a.lucro];
  const dica = a.sinais.length ? a.sinais.map((s) => `${s.lado > 0 ? 'A favor' : 'Contra'}${s.forte ? ' (forte)' : ''}: ${s.texto}`).join('\n') : 'Sem sinal de lucro nos últimos 90 dias.';
  const tri = t && fin(t.lucroVar) ? `${t.periodo} ${pctS(t.lucroVar)}` : t?.sinal ? `${t.periodo} ${t.sinal === 'virouLucro' ? 'virou lucro' : 'prejuízo'}` : '';
  return `<td class="num vl-lucro" title="${esc(dica)}"><span class="${classe}">${marca}</span> ${rev ? pctS(rev.variacao, 1) : '<span class="mudo-2">–</span>'}
    <span class="vl-sub2">${rev ? `${rev.ano}E · ${rev.casas}c` : ''}${rev && tri ? ' · ' : ''}${esc(tri)}</span></td>`;
}

function celulaCasas(a) {
  const c = a.consenso;
  if (!c?.casas) return '<td class="num mudo-2">–</td>';
  return `<td class="num vl-casas" title="${esc(`${c.compra} compra, ${c.neutro} neutro, ${c.venda} venda · alvo mediano ${reais(c.alvoMediano)} (${c.alvoCasas} casas)`)}">${c.compra}·${c.neutro}·${c.venda}<span class="vl-sub2">${pctS(c.upside)}</span></td>`;
}

function celulaCenario(v, ruim) {
  if (!fin(v)) return '<td class="num mudo-2">–</td>';
  return `<td class="num${ruim ? ' vl-ruim' : v > 0.005 ? ' vl-bom' : ''}">${pctS(v)}</td>`;
}

function tabela(lista) {
  return `<table class="tabela vl-tabela">
    <thead><tr><th class="num">#</th><th class="vl-col-emp">Empresa</th><th>Veredito</th>
      <th class="num" title="Média ponderada dos descontos das réguas do grupo e do alvo das casas">Desconto</th>
      <th class="num">Régua</th>
      <th class="num" title="Revisão do lucro em 90 dias (mediana por casa) e o último trimestre na CVM">Lucro</th>
      <th class="num" title="Compra · neutro · venda e o potencial até o alvo mediano">Casas</th>
      <th class="num" title="Reação medida a +1 ponto percentual no prefixado de 5 anos (156 semanas)">Juros</th>
      <th class="num" title="Variação estimada no cenário A (DI no gatilho)">Cen. A</th>
      <th class="num" title="Variação estimada no cenário C (DI e dólar do estresse)">Cen. C</th></tr></thead>
    <tbody>${lista.map((a, i) => `<tr class="vl-linha" data-vl-abrir="${esc(a.ticker)}" tabindex="0">
      <td class="num mudo">${i + 1}</td>
      <td class="vl-emp"><b>${esc(a.ticker)}</b>${a.avisos.length ? ` <span class="vl-aviso" title="${esc(a.avisos.join('\n'))}">${icone('alerta')}</span>` : ''}<span class="rotulo">${esc(a.nome || '')} · ${esc(a.grupo.nome)}</span></td>
      ${celulaVeredito(a)}
      <td class="num vl-desc" title="${esc(dicaDasMedidas(a))}"><b class="${a.barateza < 0 ? 'vl-barata' : ''}">${pctS(a.barateza)}</b></td>
      <td class="num" title="${esc(`${a.rotuloAtual}: ${vezes(a.atual)} contra a mediana ${vezes(a.mediana)}${a.medianaManual ? ` (${a.medianaOrigem})` : ''}`)}">${vezes(a.atual, a.regua === 'pvp' ? 2 : 1)}<span class="vl-sub2">${esc(REGUAS[a.regua].nome)} · ${vezes(a.mediana, a.regua === 'pvp' ? 2 : 1)}</span></td>
      ${celulaLucro(a)}${celulaCasas(a)}
      <td class="num${a.sensivel ? ' vl-sens' : ''}" title="${esc(a.sensibilidade ? `t ${numero(a.sensibilidade.juros.t, 1)} · dólar: ${pctS(a.dolar, 1)} por +10% (t ${numero(a.sensibilidade.dolar.t, 1)}) · R² ${numero(a.sensibilidade.r2, 2)}` : 'Sem série suficiente')}">${pctS(a.juros, 1)}</td>
      ${celulaCenario(a.cenarios?.A)}${celulaCenario(a.cenarios?.C, a.caiNoC)}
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
    <thead><tr><th class="vl-col-emp">Empresa</th><th>Grupo</th><th>Por que está fora</th><th>Leitura dos relatórios</th></tr></thead>
    <tbody>${chaves.map((c) => `<tr class="vl-sub"><td colspan="4">${esc(TITULO_DO_MOTIVO[c] || c)} · ${grupos.get(c).length}</td></tr>
      ${grupos.get(c).map((a) => `<tr class="vl-linha" data-vl-abrir="${esc(a.ticker)}" tabindex="0"><td class="vl-emp"><b>${esc(a.ticker)}</b><span class="rotulo">${esc(a.nome || '')}</span></td><td class="mudo">${esc(a.grupo.nome)}</td>
        <td class="vl-motivo">${esc(a.fora.map((f) => f.texto).join(' '))}</td><td>${a.leitura ? seloVeredito(a.leitura.veredito) : '<span class="mudo-2">–</span>'}</td></tr>`).join('')}`).join('')}</tbody></table>`;
}

function setoresDe(r) {
  return [...new Set(r.todas.map((a) => a.setor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function filtrosHtml(r) {
  const op = (valor, rotulo, atual) => `<option value="${esc(valor)}"${String(atual) === String(valor) ? ' selected' : ''}>${esc(rotulo)}</option>`;
  return `<div class="vl-filtros">
    <input class="entrada vl-sel vl-busca" id="vl-busca" type="search" placeholder="Buscar ação" value="${esc(ui.busca)}" aria-label="Buscar ação">
    <select class="entrada vl-sel" id="vl-setor" aria-label="Setor">${op('', 'Todos os setores', ui.setor)}${setoresDe(r).map((s) => op(s, s, ui.setor)).join('')}</select>
    <select class="entrada vl-sel" id="vl-so" aria-label="Quem decidiu">${op('', 'Equipe e sistema', ui.so)}${op('equipe', 'Só com veredito da equipe', ui.so)}${op('sistema', 'Só pelo sistema', ui.so)}${op('divergentes', 'Onde o sistema discorda', ui.so)}</select>
    <select class="entrada vl-sel" id="vl-base" aria-label="P/L que mede o desconto">${op('A', `P/L ${ANO}E`, ui.base)}${op('Bc', `P/L ${ANO + 1}E com corte`, ui.base)}${op('12m', 'P/L de 12 meses', ui.base)}</select>
  </div>`;
}

const NOTA_DA_ABA = {
  compra: 'Barata contra a própria história, sem sinal de armadilha, e o lucro confirma ou a ação não depende do cenário A. Funciona no cenário base.',
  cenarioA: 'Barata e sem armadilha confirmada, mas a reprecificação depende de a curva devolver ou o lucro ainda não confirmou. É a lista que se abre quando o DI chega ao gatilho do A.',
  armadilha: 'Barata porque o lucro cai: casas cortando o lucro, trimestre fraco, rebaixamento ou a leitura dos relatórios. O desconto está certo.',
  semDesconto: 'Negocia perto ou acima da própria história: não é tese de valor, seja qual for a qualidade.',
  fora: 'Sem régua para comparar: falta projeção, história, o múltiplo de hoje ou a equipe tirou.',
  todas: 'Todas as que têm régua, do maior desconto ao menor.',
};

function listaHtml(r) {
  const contagem = (k) => (k === 'fora' ? r.fora.length : k === 'todas' ? r.resumo.naRegua : r.porVeredito[k].length);
  const lista = listaDaAba(r);
  const corpo = !lista.length
    ? estadoVazio({ titulo: 'Nada neste recorte', texto: 'Mude a aba, o setor ou a busca.' })
    : ui.aba === 'fora' ? tabelaFora(lista) : tabela(lista);
  return `<div class="cartao">
    <div class="cartao-cabeca vl-cabeca">
      <div class="segmento">${ABAS.map(([k, n]) => `<button class="${ui.aba === k ? 'ativo' : ''}" data-vl-aba="${k}">${n} <span class="mudo-2">${contagem(k)}</span></button>`).join('')}</div>
      ${filtrosHtml(r)}
    </div>
    <p class="vl-nota">${esc(NOTA_DA_ABA[ui.aba])} Clique na linha para a ficha completa.</p>
    <div class="tabela-envolve">${corpo}</div>
  </div>`;
}

// ------------------------------------------------------------------ ficha da empresa

function blocoValor(a) {
  const hist = a.historia;
  const casas = a.regua === 'pvp' ? 2 : 1;
  const anos = hist.anos.map((h) => `<th class="num">${h.ano}</th>`).join('');
  const valores = hist.anos.map((h) => `<td class="num">${h.semPreco ? 'sem preço' : fin(h.v) && h.v > 0 ? vezes(h.v, casas) : '<span class="mudo-2">neg.</span>'}</td>`).join('');
  return `<section class="vl-f-bloco"><h4>Valor contra a própria história</h4>
    <div class="tabela-envolve"><table class="tabela vl-mini sem-cartoes"><thead><tr><th>Régua</th><th class="num">Hoje</th><th class="num">Mediana</th><th class="num">Desconto</th><th class="num">Peso</th></tr></thead>
      <tbody>${a.medidas.map((m) => `<tr><td>${esc(m.id === 'alvo' ? `Alvo das casas (${m.casas})` : m.rotulo || m.nome)}${m.principal ? ' <span class="vl-sub2">principal</span>' : ''}</td>
        <td class="num">${m.id === 'alvo' ? reais(m.atual) : vezes(m.atual)}</td><td class="num">${m.id === 'alvo' ? reais(m.mediana) : vezes(m.mediana)}</td>
        <td class="num"><b>${pctS(m.desconto)}</b></td><td class="num mudo">${pctN(m.peso, 0)}</td></tr>`).join('')}
        <tr class="vl-total"><td>Desconto composto</td><td></td><td></td><td class="num"><b>${pctS(a.barateza)}</b></td><td></td></tr></tbody></table></div>
    ${hist.anos.length ? `<p class="vl-f-nota">${esc(REGUAS[a.regua].nome)} de fim de exercício (valor de mercado no último pregão do ano sobre o resultado do ano):</p>
    <div class="tabela-envolve"><table class="tabela vl-mini sem-cartoes"><thead><tr>${anos}<th class="num">Mediana</th></tr></thead><tbody><tr>${valores}<td class="num"><b>${vezes(a.mediana, casas)}</b>${a.medianaManual ? '*' : ''}</td></tr></tbody></table></div>` : ''}
    ${a.medianaManual ? `<p class="vl-f-nota">* Mediana manual: ${esc(a.medianaOrigem)}.</p>` : ''}
    <p class="vl-f-nota">P/L ${ANO}E ${vezes(a.plA)} · ${ANO + 1}E ${vezes(a.plB)} · ${ANO + 1}E com corte de ${pctN(a.corte, 0)} (${a.corteDe === 'papel' ? 'regra do papel' : `grupo ${esc(a.grupo.nome)}`}) ${vezes(a.plBc)} · 12 meses ${vezes(a.pl12m)} · P/VP ${vezes(a.pvp, 2)} · ROE ${pctN(a.roe)} · dívida líquida/EBITDA ${fin(a.divLiqEbitda) ? vezes(a.divLiqEbitda) : '–'} · DY ${pctN(a.dy)}</p>
  </section>`;
}

function blocoCasas(a) {
  const c = a.consenso;
  const r = a.revisoes;
  const linhaRev = (rv, nome) => (rv?.casas
    ? `<li><b>${esc(nome)}:</b> ${pctS(rv.variacao, 1)} (mediana de ${rv.casas} ${rv.casas === 1 ? 'casa' : 'casas'}; ${rv.sobe} ${rv.sobe === 1 ? 'subiu' : 'subiram'}, ${rv.desce} ${rv.desce === 1 ? 'cortou' : 'cortaram'})<span class="vl-sub2">${rv.porCasa.filter((x) => !x.descartada).map((x) => `${esc(x.casa)} ${pctS(x.variacao, 1)} (${dataBR(x.deDt)} a ${dataBR(x.paraDt)})`).join(' · ')}</span></li>`
    : `<li><b>${esc(nome)}:</b> <span class="mudo">nenhuma casa revisou em 90 dias</span></li>`);
  return `<section class="vl-f-bloco"><h4>O que as casas dizem</h4>
    ${c?.casas ? `<p><b>${c.compra}</b> compra · <b>${c.neutro}</b> neutro · <b>${c.venda}</b> venda · alvo mediano <b>${reais(c.alvoMediano)}</b> (${c.alvoCasas} casas), potencial <b>${pctS(c.upside)}</b></p>
      <p class="vl-f-nota">${c.porCasa.map((x) => `${esc(x.casa)}: ${esc(x.rating)}${fin(x.alvo) ? ` ${reais(x.alvo)}` : ''} (${dataBR(x.dt)})`).join(' · ')}</p>` : '<p class="mudo">Sem recomendação no acervo em 12 meses.</p>'}
    ${r ? `<p class="vl-f-sub">Revisões em 90 dias, casa a casa</p><ul class="vl-lista">${linhaRev(r.alvo, 'Alvo')}${linhaRev(r.lucroAno, `Lucro ${ANO}`)}${linhaRev(r.lucroSeguinte, `Lucro ${ANO + 1}`)}
      ${r.mudancas?.length ? `<li><b>Recomendação:</b> ${r.mudancas.map((m) => `${esc(m.casa)} de ${esc(m.de)} para ${esc(m.para)} em ${dataBR(m.dt)}`).join(' · ')}</li>` : ''}</ul>` : ''}
    ${a.documentos.length ? `<p class="vl-f-nota">Últimos relatórios: ${a.documentos.slice(0, 6).map((d) => `<button class="vl-doc" data-vl-doc="${esc(d.chave)}" title="${esc(d.titulo)}">${esc(d.casa)} ${dataBR(d.dt)}</button>`).join(' ')}</p>` : ''}
  </section>`;
}

function blocoTrimestre(a) {
  const t = a.trimestre;
  if (!t) return '';
  return `<section class="vl-f-bloco"><h4>Último trimestre na CVM · ${esc(t.periodo)}</h4>
    <p>Lucro ${mi(t.lucro)} contra ${mi(t.lucroAnt)} um ano antes (<b>${pctS(t.lucroVar)}</b>) · receita ${pctS(t.receitaVar)} · margem EBITDA ${pctN(t.margemEbitda)} (era ${pctN(t.margemEbitdaAnt)}) · margem líquida ${pctN(t.margemLiquida)} (era ${pctN(t.margemLiquidaAnt)})</p>
    <p class="vl-f-nota">Período encerrado em ${dataBR(t.fim)}${t.derivado ? ' · 4T derivado do anual menos os três ITRs' : ''}.${t.diasDesdeOFim > 100 ? ' O trimestre seguinte ainda não chegou à CVM.' : ''}</p>
  </section>`;
}

function blocoJuros(a) {
  const s = a.sensibilidade;
  if (!s) return '';
  const cen = regrasEmUso().cenarios;
  return `<section class="vl-f-bloco"><h4>Juros, dólar e cenários</h4>
    <p>Varia <b>${pctS(a.juros, 1)}</b> a cada +1 ponto no prefixado de 5 anos (t ${numero(s.juros.t, 1)}) e <b>${pctS(a.dolar, 1)}</b> a cada +10% no dólar (t ${numero(s.dolar.t, 1)}), medido em ${s.semanas} semanas, de ${dataBR(s.de)} a ${dataBR(s.ate)} (R² ${numero(s.r2, 2)}).${a.sensivel ? ' Mais sensível a juros que a ação típica.' : ''}</p>
    <p>No cenário A (DI a ${fin(cen.A.di) ? `${numero(cen.A.di, 2)}%` : 'como hoje'}): <b class="vl-bom">${pctS(a.cenarios?.A)}</b> · no C (DI a ${fin(cen.C.di) ? `${numero(cen.C.di, 0)}%` : 'como hoje'}, dólar a ${reais(cen.C.dolar)}): <b class="${a.caiNoC ? 'vl-ruim' : ''}">${pctS(a.cenarios?.C)}</b>${a.caiNoC ? ' · corta no C' : ''}</p>
    <p class="vl-f-nota">Reação típica do preço aos dois fatores juntos, não preço-alvo: não inclui a reprecificação do lucro.</p>
  </section>`;
}

function blocoLeitura(a) {
  const l = a.leitura;
  if (!l) return '<section class="vl-f-bloco"><h4>Leitura dos relatórios</h4><p class="mudo">Sem relatório da empresa no acervo nos últimos 150 dias.</p></section>';
  const p = (rotulo, txt) => (txt ? `<p><b>${rotulo}.</b> ${esc(txt)}</p>` : '');
  const lista = (rotulo, itens) => (itens?.length ? `<p class="vl-f-sub">${rotulo}</p><ul class="vl-lista">${itens.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  const conf = l.conferencia;
  return `<section class="vl-f-bloco vl-leitura"><h4>Leitura dos relatórios ${seloVeredito(l.veredito)} <span class="vl-sub2">confiança ${esc(confianca(l.confianca))}</span></h4>
    ${l.tese ? `<p class="vl-tese">${esc(l.tese)}</p>` : ''}
    ${p('Por que está barata', l.porQueEstaBarata)}${p('O que o trimestre mostrou', l.oQueOTrimestreMostrou)}${p('O que as casas dizem', l.oQueAsCasasDizem)}${p('Juros e dólar', l.jurosEDolar)}
    ${lista('Sinais de armadilha', l.sinaisDeArmadilha)}${lista('Riscos', l.riscos)}
    ${p('Vira ou segue compra se', l.gatilhoDeEntrada)}${p('Sai ou confirma armadilha se', l.gatilhoDeSaida)}
    ${l.fontes?.length ? `<div class="vl-fontes">${l.fontes.map((f) => `<blockquote>“${esc(f.trecho)}”<cite>${esc(f.casa)}, ${esc(f.data)}</cite></blockquote>`).join('')}</div>` : ''}
    <p class="vl-f-nota">Lida em ${l.em ? dataBR(l.em.slice(0, 10)) : '–'} pelo Claude, a partir de ${(l.documentos || []).map((d) => `${esc(d.casa)} ${dataBR(d.dt)}`).join(', ') || 'relatórios do acervo'} e dos números desta ficha.${conf ? ` ${conf.conferidos} de ${conf.numeros} números conferidos contra os relatórios e os dados${conf.removidas?.length ? `; ${conf.removidas.length} frase(s) sem número conferido saíram do texto` : ''}.` : ''} É a leitura do que as casas escreveram, não recomendação.</p>
  </section>`;
}

function blocoVeredito(a) {
  const pode = servidor?.podeEditar;
  const atual = (servidor?.regras || regrasPadrao()).papeis[a.ticker] || {};
  return `<section class="vl-f-bloco vl-f-veredito">
    <div class="vl-f-ver">${seloVeredito(a.veredito)}<span>${a.equipe ? `da equipe${a.equipeEm ? ` em ${dataBR(a.equipeEm)}` : ''}${a.equipeOrigem ? ` · ${esc(a.equipeOrigem)}` : ''}` : a.veredito ? 'sugerido pelo sistema' : 'fora da régua'}</span>
      ${a.divergente ? `<span class="vl-div">o sistema sugere ${esc(VEREDITOS[a.sugerido])}</span>` : ''}</div>
    ${a.motivos.length ? `<ul class="vl-lista">${a.motivos.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    ${a.fora.length ? `<p class="mudo">${esc(a.fora.map((f) => f.texto).join(' '))}</p>` : ''}
    ${a.avisos.length ? `<p class="vl-f-nota">${esc(a.avisos.join(' '))}</p>` : ''}
    ${pode && !rascunho ? `<div class="vl-f-editar">
      <select class="entrada vl-sel" id="vl-f-veredito" aria-label="Veredito da equipe"><option value="">Sem veredito da equipe (vale o do sistema)</option>${Object.entries(VEREDITOS).map(([k, n]) => `<option value="${k}"${atual.veredito === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <input class="entrada vl-motivo-in" id="vl-f-nota" placeholder="Nota da equipe (aparece como aviso)" value="${esc(atual.nota || '')}" maxlength="300">
      <button class="btn btn-primario btn-p" data-vl-f-salvar="${esc(a.ticker)}">Salvar veredito</button>
    </div>` : ''}
  </section>`;
}

function abrirFicha(ticker) {
  const a = ultimo?.todas.find((x) => x.ticker === ticker);
  if (!a) return;
  const corpo = `<div class="vl-ficha">
    <p class="vl-f-topo">${esc(a.nome || '')} · ${esc(a.setor || '')}${a.segmento ? ` / ${esc(a.segmento)}` : ''} · grupo ${esc(a.grupo.nome)} · ${reais(a.preco)} em ${dataBR(dados.dataPreco)} · <a href="#/ativo/${esc(a.ticker)}">página da ação</a></p>
    ${blocoVeredito(a)}
    <div class="vl-f-grade">
      <div>${blocoValor(a)}${blocoTrimestre(a)}${blocoJuros(a)}</div>
      <div>${blocoCasas(a)}${blocoLeitura(a)}</div>
    </div>
  </div>`;
  abrirModal({
    titulo: `${a.ticker} · ${a.veredito ? VEREDITOS[a.veredito] : 'fora da régua'}`,
    corpo,
    largo: true,
    aoMontar: (fundo) => {
      fundo.querySelector('.modal')?.classList.add('vl-modal');
      delegar(fundo, 'click', '[data-vl-doc]', async (_, el) => {
        try { await abrirRelatorio(el.dataset.vlDoc); } catch (e) { toast(e.message, 'erro'); }
      });
      delegar(fundo, 'click', 'a[href^="#/"]', () => fecharModal());
      delegar(fundo, 'click', '[data-vl-f-salvar]', async (_, el) => {
        const t = el.dataset.vlFSalvar;
        const v = fundo.querySelector('#vl-f-veredito')?.value || '';
        const nota = (fundo.querySelector('#vl-f-nota')?.value || '').trim();
        const regras = normalizarRegras(JSON.parse(JSON.stringify(servidor.regras)));
        const e = { ...(regras.papeis[t] || {}) };
        if (v) e.veredito = v; else delete e.veredito;
        if (nota) e.nota = nota; else delete e.nota;
        if (Object.keys(e).some((k) => ['corte', 'veredito', 'mediana', 'nota'].includes(k))) regras.papeis[t] = e; else delete regras.papeis[t];
        el.disabled = true;
        try {
          servidor = await pedir('/api/data?acao=valor-regras', { method: 'POST', body: JSON.stringify({ regras, carimbo: servidor.carimbo, motivo: `Ficha de ${t}` }) });
          toast(`Veredito de ${t} salvo.`, 'ok');
          fecharModal();
          if (raizAtual) desenhar(raizAtual);
        } catch (erro) {
          toast(erro.message, 'erro', 8000);
          el.disabled = false;
        }
      });
    },
  });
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
    ? `<input class="entrada num vl-pct" type="number" min="0" max="89" step="1" value="${fin(valor) ? Math.round(valor * 100) : ''}" ${atributos}>%`
    : `${fin(valor) ? `${numero(valor * 100, 0)}%` : 'do grupo'}`);
  const pesoIn = (g, i, k) => (ed
    ? `<input class="entrada num vl-pct" type="number" min="0" max="100" step="5" value="${Math.round((g.pesos?.[k] || 0) * 100)}" data-vl-peso="${i}" data-vl-medida="${k}">`
    : `${g.pesos?.[k] ? `${numero(g.pesos[k] * 100, 0)}%` : '–'}`);
  const papeis = Object.entries(r.papeis).sort(([a], [b]) => a.localeCompare(b));
  const fora = Object.entries(r.fora).sort(([a], [b]) => a.localeCompare(b));
  const par = r.parametros;
  const parIn = (k, passo = 1, pct = false) => (ed
    ? `<input class="entrada num vl-par" type="number" step="${passo}" min="0" value="${pct ? Math.round(par[k] * 1000) / 10 : par[k]}" data-vl-par="${k}"${pct ? ' data-vl-pct="1"' : ''}>${pct ? '%' : ''}`
    : `<b>${pct ? `${numero(par[k] * 100, 0)}%` : numero(par[k], passo < 1 ? 1 : 0)}</b>`);
  const cen = r.cenarios;
  const cenIn = (k, campo) => (ed
    ? `<input class="entrada num vl-par" type="number" step="${campo === 'di' ? 0.01 : 0.05}" min="0" value="${cen[k][campo] ?? ''}" placeholder="como hoje" data-vl-cen="${k}" data-vl-campo="${campo}">`
    : `<b>${cen[k][campo] == null ? 'como hoje' : campo === 'di' ? `${numero(cen[k][campo], 2)}%` : reais(cen[k][campo])}</b>`);
  const historico = servidor?.historico || [];
  return `<details class="cartao vl-regras"${ed ? ' open' : ''}>
    <summary class="cartao-cabeca"><h3>Regras do sistema</h3><span class="rotulo">cenários, réguas e pesos, cortes, sinais, vereditos da equipe e exclusões${servidor?.padrao ? ' · padrão do estudo de 12/11' : servidor?.salvoEm ? ` · salvas em ${dataBR(servidor.salvoEm.slice(0, 10))}` : ''}</span></summary>
    <div class="cartao-corpo vl-regras-corpo">
      <h4>Cenários</h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Cenário</th><th class="num">DI jan/31</th><th class="num">Dólar</th><th>O que é</th></tr></thead>
        <tbody>${['A', 'B', 'C'].map((k) => `<tr><td><b>${k} · ${esc(cen[k].nome)}</b></td><td class="num">${cenIn(k, 'di')}</td><td class="num">${cenIn(k, 'dolar')}</td><td class="mudo vl-quem">${esc(cen[k].descricao)}</td></tr>`).join('')}</tbody></table></div>
      <p class="vl-texto">Vigente: ${ed ? `<select class="entrada vl-sel" id="vl-cen-atual">${[['auto', 'pelos gatilhos'], ['A', 'A fixado'], ['B', 'B fixado'], ['C', 'C fixado']].map(([v, n]) => `<option value="${v}"${cen.atual === v ? ' selected' : ''}>${n}</option>`).join('')}</select>` : `<b>${cen.atual === 'auto' ? 'pelos gatilhos' : `${cen.atual}, fixado`}</b>`}. Pelos gatilhos vale A com o DI jan/31 no nível do A ou abaixo, C com DI e dólar acima dos dois níveis do C, e B no resto.</p>

      <h4>Grupos, réguas e pesos</h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Grupo</th><th>Régua principal</th><th class="num">Corte ${ANO + 1}</th>${Object.keys(MEDIDAS).map((k) => `<th class="num" title="${esc(MEDIDAS[k])}">Peso ${k === 'alvo' ? 'alvo' : REGUAS[k].nome}</th>`).join('')}<th>Quem entra</th></tr></thead>
        <tbody>${r.grupos.map((g, i) => `<tr><td><b>${esc(g.nome)}</b></td>
          <td>${ed ? `<select class="entrada vl-sel" data-vl-regua="${i}">${Object.entries(REGUAS).map(([k, x]) => `<option value="${k}"${k === g.regua ? ' selected' : ''}>${x.nome}</option>`).join('')}</select>` : REGUAS[g.regua].nome}</td>
          <td class="num">${corteIn(g.corte, `data-vl-grupo="${i}"`)}</td>
          ${Object.keys(MEDIDAS).map((k) => `<td class="num">${pesoIn(g, i, k)}</td>`).join('')}
          <td class="mudo vl-quem">${esc(quemEntra(g))}</td></tr>`).join('')}</tbody></table></div>

      <h4>Sinais e limiares</h4>
      <ul class="vl-pars">
        <li>Sem desconto: desconto composto menor que ${parIn('descontoMinimo', 0.5, true)}</li>
        <li>Revisão do lucro do ano seguinte em 90 dias (mediana por casa): contra abaixo de −${parIn('revisaoQueda', 0.5, true)}, forte abaixo de −${parIn('revisaoForte', 0.5, true)} (com 2 casas ou mais), a favor acima de +${parIn('revisaoAlta', 0.5, true)}</li>
        <li>Lucro do último trimestre contra o do ano anterior: contra abaixo de −${parIn('trimestreQueda', 1, true)}, forte abaixo de −${parIn('trimestreForte', 1, true)}, a favor de +${parIn('trimestreAlta', 1, true)} a +${parIn('trimestreBaseFraca', 5, true)} (acima disso é base fraca)</li>
        <li>Alvo cortado em mais de ${parIn('alvoQueda', 1, true)} em 90 dias: contra</li>
        <li>Depende do cenário A quando cai mais de ${parIn('jurosSensivel', 0.5, true)} por +1 ponto de juros (com t abaixo de −2)</li>
        <li>Alerta de corte no C quando a queda estimada passa de ${parIn('quedaNoC', 1, true)}</li>
        <li>Teto do P/L de fim de exercício na mediana: ${parIn('tetoPl')}x · do EV/EBITDA: ${parIn('tetoEvEbitda')}x · exercícios válidos para haver mediana: ${parIn('anosMinimos')}</li>
        <li>Aviso quando o lucro de 12 meses passa de ${parIn('lucroContraHistoria', 0.1)} vezes o lucro mediano da história · liquidez mínima de R$ ${parIn('liquidezMinima', 100000)} por dia</li>
      </ul>

      <h4>Papéis com regra própria <span class="rotulo">${papeis.length}</span></h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Papel</th><th class="num">Corte ${ANO + 1}</th><th>Veredito da equipe</th><th class="num">Mediana manual</th><th>Nota</th><th>Desde</th>${ed ? '<th></th>' : ''}</tr></thead>
        <tbody>${papeis.map(([t, e]) => `<tr><td><b>${esc(t)}</b></td>
          <td class="num">${corteIn(e.corte, `data-vl-papel-corte="${esc(t)}"`)}</td>
          <td>${ed ? `<select class="entrada vl-sel" data-vl-veredito="${esc(t)}"><option value="">–</option>${Object.entries(VEREDITOS).map(([k, n]) => `<option value="${k}"${k === e.veredito ? ' selected' : ''}>${n}</option>`).join('')}</select>` : esc(VEREDITOS[e.veredito] || '–')}</td>
          <td class="num">${ed ? `<input class="entrada num vl-num" type="number" step="0.1" min="0" value="${e.mediana ?? ''}" data-vl-papel-mediana="${esc(t)}">` : e.mediana != null ? `<span title="${esc(e.medianaOrigem || '')}">${vezes(e.mediana)}</span>` : '–'}</td>
          <td class="mudo vl-quem">${esc(e.nota || '')}</td>
          <td class="mudo">${e.em ? dataBR(e.em) : '–'}${e.origem ? ` · ${esc(e.origem)}` : e.por ? ` · ${esc(e.por)}` : ''}</td>
          ${ed ? `<td><button class="btn btn-fantasma btn-p" data-vl-tirar-papel="${esc(t)}" title="Volta ao corte do grupo e tira o veredito">${icone('fechar')}</button></td>` : ''}</tr>`).join('')}
        ${ed ? `<tr><td colspan="7"><input class="entrada vl-ticker" id="vl-novo-papel" placeholder="Papel (ex.: WEGE3)" maxlength="6"> <button class="btn btn-fantasma btn-p" data-vl-add-papel>${icone('mais')} Regra para o papel</button></td></tr>` : ''}</tbody></table></div>

      <h4>Fora da régua por decisão da equipe <span class="rotulo">${fora.length}</span></h4>
      <div class="tabela-envolve"><table class="tabela vl-tabela"><thead><tr><th>Papel</th><th>Motivo</th><th>Desde</th>${ed ? '<th></th>' : ''}</tr></thead>
        <tbody>${fora.map(([t, e]) => `<tr><td><b>${esc(t)}</b></td>
          <td>${ed ? `<input class="entrada vl-motivo-in" value="${esc(e.motivo)}" data-vl-fora-motivo="${esc(t)}">` : esc(e.motivo)}</td>
          <td class="mudo">${e.em ? dataBR(e.em) : '–'}${e.origem ? ` · ${esc(e.origem)}` : e.por ? ` · ${esc(e.por)}` : ''}</td>
          ${ed ? `<td><button class="btn btn-fantasma btn-p" data-vl-tirar-fora="${esc(t)}" title="Volta à régua">${icone('fechar')}</button></td>` : ''}</tr>`).join('')}
        ${ed ? `<tr><td colspan="4"><input class="entrada vl-ticker" id="vl-novo-fora" placeholder="Papel" maxlength="6"> <input class="entrada vl-motivo-in" id="vl-novo-fora-motivo" placeholder="Motivo"> <button class="btn btn-fantasma btn-p" data-vl-add-fora>${icone('mais')} Tirar da régua</button></td></tr>` : ''}</tbody></table></div>

      <div class="vl-acoes">${!servidor?.podeEditar ? '<span class="rotulo">Só quem edita o Guia de Ações muda as regras.</span>'
        : ed ? `<input class="entrada vl-motivo-in" id="vl-motivo" placeholder="Motivo da mudança (vai para o histórico)" value="${esc(ui.motivo)}">
          <button class="btn btn-primario" data-vl-salvar>Salvar regras</button><button class="btn btn-fantasma" data-vl-cancelar>Cancelar</button>
          <span class="rotulo" id="vl-diff">${esc(diferencasDeRegras(servidor.regras, rascunho).join(' · ') || 'Nada mudou ainda.')}</span>`
        : '<button class="btn btn-fantasma" data-vl-editar>Editar regras, cenários e vereditos</button>'}</div>

      ${historico.length ? `<h4>Histórico</h4><ul class="vl-hist">${historico.map((h) => `<li><span class="mudo">${dataBR(h.em.slice(0, 10))} · ${esc(h.por)}</span>${h.motivo ? ` · ${esc(h.motivo)}` : ''}<br>${esc((h.mudou || []).join(' · '))}</li>`).join('')}</ul>` : ''}
    </div>
  </details>`;
}

function metodoHtml() {
  return `<details class="cartao vl-regras">
    <summary class="cartao-cabeca"><h3>Como o sistema decide</h3><span class="rotulo">fontes, contas e atualização</span></summary>
    <div class="cartao-corpo vl-regras-corpo">
      <p class="vl-texto"><b>Desconto.</b> Cada régua compara o múltiplo de hoje com a mediana do múltiplo de fim dos exercícios de ${ANO - 5} a ${ANO - 1}: valor de mercado no último pregão do exercício sobre o lucro, o patrimônio ou o EBITDA daquele exercício, com a quantidade de ações daquela data (composição do capital na CVM). P/L acima de 80x e EV/EBITDA acima de 40x ficam fora da mediana. O P/L projetado usa o lucro por ação mediano das casas (a última palavra de cada uma em 12 meses). O alvo mediano entra como desconto equivalente: potencial de 50% vale −33%. O desconto composto é a média ponderada pelos pesos do grupo, e a régua principal do grupo precisa existir.</p>
      <p class="vl-texto"><b>Armadilha é lucro.</b> Sinais contra: lucro do ano seguinte cortado pelas casas em 90 dias (mediana da mudança de cada casa contra a palavra dela no começo da janela), lucro do último trimestre na CVM contra o mesmo trimestre do ano anterior, alvo cortado, rebaixamento e a leitura dos relatórios. Um sinal forte, ou dois contra que superam os a favor, fazem a armadilha.</p>
      <p class="vl-texto"><b>Cenário A é juro.</b> A reação a juros e dólar é a regressão do retorno semanal da ação sobre a variação do prefixado de 5 anos do Tesouro e o retorno do dólar (PTAX), nas últimas 156 semanas. Quem cai mais que a ação típica a cada ponto de juros e não tem o lucro confirmando depende de a curva devolver. O impacto em cada cenário é essa reação aplicada ao choque de DI e dólar do cenário.</p>
      <p class="vl-texto"><b>Leitura dos relatórios.</b> Para cada ação líquida com research, o Claude lê a última palavra de até quatro casas (150 dias) e os números desta tela, e escreve a leitura no formato do estudo. Todo número do texto é conferido contra os relatórios e os dados; frase com número que não está nas fontes sai do texto. A leitura é refeita quando chega relatório novo ou trimestre novo na CVM, com teto de US$ 5 por semana.</p>
      <p class="vl-texto"><b>Atualização.</b> Preço, múltiplos, consenso, revisões, trimestre e mercado todo dia útil na rotina da noite; a leitura dos relatórios quando há relatório novo. Fontes: COTAHIST e DI futuro da B3, DFP e ITR da CVM, acervo de research da casa (Consolidação SellSide), Tesouro Transparente e SGS do Banco Central.</p>
    </div>
  </details>`;
}

// ------------------------------------------------------------------ desenho e eventos

function desenhar(raiz) {
  if (!dados) return;
  const r = calcular();
  raiz.innerHTML = `<div class="vl">
    <p class="vl-fonte rotulo">Preços de ${dataBR(dados.dataPreco)} · ${r.resumo.liquidas} ações líquidas · régua: história de ${ANO - 5} a ${ANO - 1}, lucro projetado e alvo das casas${rascunho ? ' · <b>editando: a lista já mostra as regras novas</b>' : ''}</p>
    ${painelDoCenario(r)}
    ${resumoHtml(r)}
    <div id="vl-lista">${listaHtml(r)}</div>
    ${regrasHtml()}
    ${metodoHtml()}
  </div>`;
}

function redesenharLista(raiz) {
  const r = calcular();
  const el = raiz.querySelector('#vl-lista');
  if (el) el.innerHTML = listaHtml(r);
}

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
  delegar(raiz, 'click', '[data-vl-aba]', (_, el) => { ui.aba = el.dataset.vlAba; redesenharLista(raiz); });
  delegar(raiz, 'click', '[data-vl-abrir]', (_, el) => abrirFicha(el.dataset.vlAbrir));
  raiz.addEventListener('keydown', (ev) => {
    const el = ev.target.closest?.('[data-vl-abrir]');
    if (el && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); abrirFicha(el.dataset.vlAbrir); }
  });
  raiz.addEventListener('input', (ev) => {
    if (ev.target.id !== 'vl-busca') return;
    ui.busca = ev.target.value;
    const pos = ev.target.selectionStart;
    redesenharLista(raiz);
    const novo = raiz.querySelector('#vl-busca');
    if (novo) { novo.focus(); novo.setSelectionRange(pos, pos); }
  });
  raiz.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.id === 'vl-base') ui.base = el.value;
    else if (el.id === 'vl-setor') ui.setor = el.value;
    else if (el.id === 'vl-so') ui.so = el.value;
    else if (el.id === 'vl-busca') return;
    else if (rascunho && el.dataset.vlVeredito) {
      const t = el.dataset.vlVeredito;
      const e = { ...(rascunho.papeis[t] || {}) };
      if (el.value) e.veredito = el.value; else delete e.veredito;
      if (Object.keys(e).some((k) => ['corte', 'veredito', 'mediana', 'nota'].includes(k))) rascunho.papeis[t] = e; else delete rascunho.papeis[t];
      desenhar(raiz); return;
    } else if (rascunho && el.dataset.vlGrupo) rascunho.grupos[Number(el.dataset.vlGrupo)].corte = fracao(el.value) ?? 0;
    else if (rascunho && el.dataset.vlRegua) rascunho.grupos[Number(el.dataset.vlRegua)].regua = el.value;
    else if (rascunho && el.dataset.vlPeso) {
      const g = rascunho.grupos[Number(el.dataset.vlPeso)];
      g.pesos = { ...(g.pesos || {}), [el.dataset.vlMedida]: fracao(el.value) ?? 0 };
    } else if (rascunho && el.dataset.vlCen) {
      const v = Number(String(el.value).replace(',', '.'));
      rascunho.cenarios[el.dataset.vlCen][el.dataset.vlCampo] = el.value === '' || !Number.isFinite(v) ? null : v;
      desenhar(raiz); return;
    } else if (rascunho && el.id === 'vl-cen-atual') { rascunho.cenarios.atual = el.value; desenhar(raiz); return; }
    else if (rascunho && el.dataset.vlPapelCorte) {
      const e = rascunho.papeis[el.dataset.vlPapelCorte];
      const v = fracao(el.value);
      if (v == null) delete e.corte; else e.corte = v;
    } else if (rascunho && el.dataset.vlPapelMediana) {
      const e = rascunho.papeis[el.dataset.vlPapelMediana];
      const v = Number(String(el.value).replace(',', '.'));
      if (el.value === '' || !Number.isFinite(v)) { delete e.mediana; delete e.medianaOrigem; } else { e.mediana = v; e.medianaOrigem = e.medianaOrigem || 'mediana manual'; }
    } else if (rascunho && el.dataset.vlForaMotivo) rascunho.fora[el.dataset.vlForaMotivo].motivo = el.value;
    else if (rascunho && el.dataset.vlPar) {
      const v = Number(String(el.value).replace(',', '.'));
      if (Number.isFinite(v) && v > 0) rascunho.parametros[el.dataset.vlPar] = el.dataset.vlPct ? v / 100 : v;
    } else if (el.id === 'vl-motivo') { ui.motivo = el.value; return; }
    else return;
    redesenharLista(raiz);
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
    if (!motivo) { toast('Escreva o motivo: ele aparece para quem lê a lista.', 'erro'); return; }
    rascunho.fora[t] = { motivo };
    desenhar(raiz);
  });
  delegar(raiz, 'click', '[data-vl-salvar]', async (_, el) => {
    const erros = errosDasRegras(rascunho);
    if (erros.length) { toast(erros.join(' '), 'erro', 8000); return; }
    el.disabled = true;
    try {
      servidor = await pedir('/api/data?acao=valor-regras', { method: 'POST', body: JSON.stringify({ regras: rascunho, carimbo: servidor.carimbo, motivo: ui.motivo }) });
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
  titulo: () => '<h1>Sistema de valor</h1><span class="rotulo">barata ou armadilha, a bolsa inteira, no cenário de juros e dólar</span>',

  async montar(raiz) {
    raizAtual = raiz;
    raiz.innerHTML = '<div class="vl"><p class="rotulo">Carregando o sistema de valor…</p></div>';
    try {
      const [d, s] = await Promise.all([pedir('/api/ativo?valor=1'), pedir('/api/data?acao=valor-regras')]);
      dados = d;
      servidor = s;
    } catch (e) {
      raiz.innerHTML = estadoVazio({ titulo: 'Sistema de valor indisponível', texto: e.message });
      return;
    }
    if (!dados?.empresas?.length) {
      raiz.innerHTML = estadoVazio({ titulo: 'Sistema de valor indisponível', texto: 'O universo de ações ainda não tem os números de valor. Rode npm run universo.' });
      return;
    }
    ligar(raiz);
    desenhar(raiz);
    return () => { fecharModal(); raizAtual = null; };
  },
};
