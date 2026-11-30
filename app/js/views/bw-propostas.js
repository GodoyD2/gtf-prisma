// Brazil Wealth · propostas comerciais (#/bw-propostas/<id>). Fase 1 e Fase 2 da análise de
// carteira sem chamada à API: o consultor monta o Bloco 0 e as posições, sela o Bloco 1 e o
// servidor roda os agentes 2 a 6, os gatilhos e a Dor Primária (api/_bwp-analise.js).
// A leitura do extrato (Agente 1) e a redação dos slides (Agente 7) entram depois, pela API.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, toast, baixarArquivo, delegar } from '../ui.js';
import { cabecalho } from '../auth.js';
import { apresentacaoEmHtml, apresentacaoEmMarkdown } from '../bwp-apresentacao.js';
import { taxaEmTexto, equivalenteBruto } from '../taxa.js';
import { imprimirPaginas, prepararNavegador } from '../impressao.js';
import { ganchosDoAssistente } from '../assistente.js';
import { nomeDoAchado, temaDoAchado, PRIORIDADE, nomesDasPosicoes, SO_PARA_A_MESA } from '../bwp-linguagem.js';
import { comparaveis } from '../rf-comparar.js';

const fin = Number.isFinite;
const R = (v) => fmt.moeda(v, true);
const P = (v, c = 2) => (fin(v) ? `${fmt.numero(v, c)}%` : '–');
const dt = (iso) => (iso ? fmt.data(String(iso).slice(0, 10)) : '–');
const SEV = { C: 'Crítico', A: 'Alto', M: 'Médio', I: 'Info' };
const OBJETIVO = { renda: 'Renda', preservacao: 'Preservação', crescimento: 'Crescimento', sucessao: 'Sucessão', evento: 'Evento programado', reducao_custo: 'Redução de custo', 'não_declarado': 'Não declarado' };
// Colunas da planilha de posições, na ordem do Protocolo de Dossiê. A tabela colada do Excel vem
// separada por tabulação; digitada à mão, por ponto e vírgula.
const COLUNAS = ['aid', 'descricao', 'classe', 'subclasse', 'subclasseFii', 'emissor', 'emissorTipo', 'custodia', 'quantidade', 'precoMedio', 'valor', 'aplicado', 'vencimento', 'liquidez', 'ticker', 'gestora', 'setor', 'domicilio', 'valorUsd', 'flags', 'taxaAdm', 'rebate', 'plFundoMM', 'regimePrev', 'prazoAnos', 'marcadoMercado', 'rating'];

async function api(metodo, acao, { id, corpo } = {}) {
  const q = new URLSearchParams({ acao, ...(id ? { id } : {}) });
  const r = await fetch(`/api/bw?${q}`, { method: metodo, headers: { ...(await cabecalho()), ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  let j = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

/** Planilha de posições: cabeçalho com os nomes de COLUNAS, uma posição por linha. */
export function lerPlanilha(texto) {
  const linhas = String(texto || '').split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return [];
  const sep = linhas[0].includes('\t') ? '\t' : ';';
  const cab = linhas[0].split(sep).map((c) => c.trim());
  const desconhecidas = cab.filter((c) => c && !COLUNAS.includes(c));
  if (desconhecidas.length) throw new Error(`Coluna desconhecida: ${desconhecidas.join(', ')}. Use o cabeçalho do modelo.`);
  return linhas.slice(1).map((l) => Object.fromEntries(l.split(sep).map((v, i) => [cab[i], v.trim()]).filter(([k, v]) => k && v !== '')));
}
export function emPlanilha(posicoes) {
  const usadas = COLUNAS.filter((c) => ['aid', 'descricao', 'classe', 'subclasse', 'emissor', 'emissorTipo', 'custodia', 'valor', 'vencimento', 'liquidez'].includes(c) || posicoes.some((p) => p[c] !== undefined && p[c] !== ''));
  const cel = (p, c) => (c === 'flags' ? (p.flags || []).join(' ') : c === 'marcadoMercado' ? (p.marcadoMercado ? 'sim' : '') : p[c] ?? '');
  return [usadas.join(';'), ...posicoes.map((p) => usadas.map((c) => String(cel(p, c)).replace(/;/g, ',')).join(';'))].join('\n');
}

const opcoes = (lista, atual, rotulos = {}) => lista.map((v) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(rotulos[v] || v)}</option>`).join('');
const campo = (rotulo, html, dica = '') => `<div class="campo"><label>${esc(rotulo)}</label>${html}${dica ? `<small class="mudo-2">${esc(dica)}</small>` : ''}</div>`;

const RE_EXTERIOR = /avenue|interactive|ibkr|schwab|nomad|passfolio|stake|morgan stanley|pershing|xp international|btg (pactual )?(international|miami)|itau international|safra national|exterior|offshore|\busd\b/i;
function linhaDeCustodia(c, i) {
  return `<div class="bwp-custodia" data-custodia="${i}">
    <input class="entrada" name="cNome" placeholder="Corretora ou banco" value="${esc(c.nome || '')}">
    <input class="entrada" name="cData" type="date" value="${esc(c.dataExtrato || '')}" title="Data do extrato">
    <input type="hidden" name="cFonte" value="${esc(c.fonte || '')}">
    <label class="bwp-marca"><input type="checkbox" name="cRec" ${c.reconciliada ? 'checked' : ''}> Conferida</label>
    <label class="bwp-marca"><input type="checkbox" name="cUsd" ${c.moeda === 'USD' ? 'checked' : ''}> Em dólar</label>
    <button class="btn btn-fantasma btn-p" type="button" data-bwp="sem-custodia" title="Remover custódia">×</button>
  </div>`;
}
const lerCustodias = (raiz) => [...raiz.querySelectorAll('[data-custodia]')].map((el) => ({
  nome: el.querySelector('[name=cNome]').value.trim(), dataExtrato: el.querySelector('[name=cData]').value || null, fonte: el.querySelector('[name=cFonte]').value.trim() || null,
  reconciliada: el.querySelector('[name=cRec]').checked, moeda: el.querySelector('[name=cUsd]').checked ? 'USD' : 'BRL',
})).filter((c) => c.nome);

function formBloco0(d) {
  const b = d.proposta.bloco0 || {};
  const n = b.necessidadeCaixa || {};
  const dom = d.dominios;
  const cust = (b.custodias || []).map((c, i) => linhaDeCustodia(c, i)).join('');
  const temDolar = (b.custodias || []).some((c) => c.moeda === 'USD');
  return `<div class="cartao"><div class="cartao-cabeca"><h2>Dados do cliente</h2><small class="mudo-2">O que não foi dito fica "não declarado" e vira pergunta, nunca suposição.</small></div>
    <div class="cartao-corpo"><form class="bwp-form" data-form="bloco0">
      ${campo('Cliente', `<input class="entrada" name="cliente" value="${esc(b.cliente || '')}">`)}
      ${campo('Perfil', `<select class="entrada" name="perfil">${opcoes(['não_declarado', ...dom.perfis], b.perfil || 'não_declarado', { 'não_declarado': 'Não declarado' })}</select>`)}
      ${campo('Objetivo', `<select class="entrada" name="objetivoPrimario">${opcoes(dom.objetivos, b.objetivoPrimario || 'não_declarado', OBJETIVO)}</select>`)}
      ${campo('Horizonte (anos)', `<input class="entrada" name="horizonteAnos" inputmode="decimal" value="${esc(b.horizonteAnos ?? '')}">`)}
      ${campo('Titularidade', `<select class="entrada" name="titularidade">${opcoes(['não_declarado', 'PF', 'PJ', 'PF+PJ'], b.titularidade || 'não_declarado', { 'não_declarado': 'Não declarada', PF: 'Pessoa física', PJ: 'Pessoa jurídica', 'PF+PJ': 'PF e PJ' })}</select>`)}
      ${campo('Necessidade de caixa', `<select class="entrada" name="necTipo">${opcoes(['não_declarado', 'nenhuma', 'mensal', 'evento'], n.tipo || 'não_declarado', { 'não_declarado': 'Não declarada', nenhuma: 'Nenhuma', mensal: 'Retirada mensal', evento: 'Evento com data' })}</select>`)}
      ${campo('Valor (R$)', `<input class="entrada" name="necValor" inputmode="decimal" value="${esc(n.valor ?? '')}">`, 'por mês, ou o total do evento')}
      ${campo('A partir de', `<input class="entrada" name="necInicio" placeholder="MM/AAAA" value="${esc(n.inicio || n.data || '')}">`)}
      <div class="campo bwp-largo"><label>Onde está o patrimônio</label>
        <div class="bwp-custodias" data-custodias>${cust}</div>
        <div class="bw-linha" style="justify-content:flex-start"><button class="btn btn-fantasma btn-p" type="button" data-bwp="custodia">Adicionar corretora ou banco</button>
          <span class="bwp-dolar" ${temDolar ? '' : 'hidden'}>${campo('Dólar (USD/BRL)', `<input class="entrada" name="usdBrl" inputmode="decimal" value="${esc(b.premissas?.usdBrl ?? '')}">`)}</span></div>
        <small class="mudo-2">Corretora lá fora (Avenue, Interactive Brokers, Schwab) já entra "Em dólar": as posições dela são convertidas pela cotação informada.</small></div>
      <details class="bwp-largo bwp-mais"><summary>Mais dados</summary><div class="bwp-form">
        ${campo('Residência fiscal', `<input class="entrada" name="residenciaFiscal" value="${esc(b.residenciaFiscal || 'BR')}">`)}
        ${campo('Investidor qualificado', `<select class="entrada" name="qualificado">${opcoes(['não', 'sim'], b.qualificado ? 'sim' : 'não')}</select>`)}
        ${campo('O perfil veio de', `<select class="entrada" name="perfilOrigem">${opcoes(['suitability_corretora', 'declarado_na_call', 'inferido'], b.perfilOrigem || 'inferido', { suitability_corretora: 'Suitability da corretora', declarado_na_call: 'Dito na reunião', inferido: 'Suposição (proposta sai preliminar)' })}</select>`)}
        ${campo('O objetivo veio de', `<select class="entrada" name="objetivoOrigem">${opcoes(['call', 'assessor', 'inferido'], b.objetivoOrigem || 'inferido', { call: 'Dito pelo cliente', assessor: 'Informado pelo assessor', inferido: 'Suposição' })}</select>`, 'Só o objetivo dito muda a ordem das recomendações')}
        ${campo('Patrimônio declarado (R$)', `<input class="entrada" name="patrimonioDeclarado" inputmode="decimal" value="${esc(b.patrimonioDeclarado ?? '')}">`, b.patrimonioOrigem === 'fonte' ? 'Veio do total dos extratos' : 'Sai do total dos extratos lidos')}
        ${campo('Data da análise', `<input class="entrada" name="dataAnalise" type="date" value="${esc(b.dataAnalise || '')}">`)}
      </div></details>
      <div class="bwp-largo bw-linha"><span></span><button class="btn btn-primario" type="submit">Salvar e seguir</button></div>
    </form></div></div>`;
}

// Colunas que ficam à vista: o que o consultor confere em toda posição. O resto fica no detalhe.
const DETALHE = [
  ['ticker', 'Ticker'], ['emissorTipo', 'Tipo de emissor'], ['domicilio', 'Domicílio'], ['valorUsd', 'Valor em US$'],
  ['aplicado', 'Aplicado (na moeda)'], ['indexador', 'Indexador'], ['gestora', 'Gestora (FII)'], ['setor', 'Setor (ação)'], ['taxaAdm', 'Taxa de adm. (% a.a.)'], ['rebate', 'Rebate (% a.a.)'],
  ['plFundoMM', 'PL do fundo (R$ MM)'], ['regimePrev', 'Regime da previdência'], ['prazoAnos', 'Prazo do COE (anos)'], ['rating', 'Rating'],
];
const MARCAS = ['[P/L CEGO]', '[A CONFIRMAR]', '[NÃO IDENTIFICADO]'];
const num = (v) => (fin(v) ? fmt.numero(v, Number.isInteger(v) ? 0 : 2) : '');

function linhaDePosicao(x, i, dom, aberta, custodias = [], naCarta = null) {
  const eFii = x.subclasse === 'FII' || x.subclasse === 'Fiagro' || x.classe === 'Fundos Imobiliários';
  const pl = fin(x.valor) && fin(x.aplicado) ? x.valor - x.aplicado : null;
  const usd = x.moeda === 'USD';
  const nomesCust = [...new Set([...custodias.map((c) => c.nome), ...(x.custodia ? [x.custodia] : [])])];
  const sel = (nome, lista, atual) => `<select class="entrada" name="${nome}"><option value=""></option>${opcoes(lista, atual)}</select>`;
  const inp = (nome, v, extra = '') => `<input class="entrada" name="${nome}" value="${esc(v ?? '')}" ${extra}>`;
  return `<tr data-linha="${i}">
      <td class="txt">${inp('descricao', x.descricao, 'placeholder="Nome da posição"')}</td>
      <td class="txt">${sel('classe', dom.classes, x.classe)}${naCarta && naCarta !== x.classe ? `<small class="mudo-2 bwp-na-carta" title="A carta usada na análise tem outra régua de classes (fundo imobiliário vai pela sub-classe na carta de 10 classes).">na carta: ${esc(naCarta)}</small>` : ''}</td>
      <td class="txt">${sel('subclasse', dom.subclasses, x.subclasse)}${eFii && dom.subclassesFii ? `<span class="bwp-subfii" title="Sub-classe do fundo imobiliário, pela fonte (relatório do fundo)">${sel('subclasseFii', dom.subclassesFii, x.subclasseFii || '[A CONFIRMAR]')}</span>` : ''}</td>
      <td class="txt">${sel('custodia', nomesCust, x.custodia)}</td>
      <td>${inp('quantidade', num(x.quantidade), 'inputmode="decimal"')}</td>
      <td>${inp('precoMedio', num(x.precoMedio), 'inputmode="decimal"')}</td>
      <td>${inp('valor', num(usd ? x.valorOriginal : x.valor), 'inputmode="decimal"')}</td>
      <td class="bwp-emreais">${usd ? `<span>${fin(x.cambio) ? R(x.valor) : '<span class="baixa">sem câmbio</span>'}</span>` : `<span>${R(x.valor)}</span>`}<small class="${pl > 0 ? 'alta' : pl < 0 ? 'baixa' : 'mudo-2'}">${fin(pl) ? `${pl > 0 ? '+' : ''}${R(pl)}` : '–'}</small></td>
      <td class="txt">${inp('taxaTexto', taxaEmTexto(x), 'placeholder="110% CDI, IPCA+7,5"')}${(() => { const e = equivalenteBruto(x); return e ? `<small class="mudo-2 bwp-eq">bruto ${esc(taxaEmTexto(e))}</small>` : ''; })()}</td>
      <td class="txt bwp-acoes-linha"><button class="btn btn-fantasma btn-p" type="button" data-bwp="detalhe" data-i="${i}" title="Mais campos">${aberta ? 'Menos' : 'Mais'}</button><button class="btn btn-fantasma btn-p" type="button" data-bwp="remover" data-i="${i}" title="Remover posição">×</button></td>
    </tr>
    <tr data-detalhe="${i}" ${aberta ? '' : 'hidden'}><td colspan="10"><div class="bwp-detalhe">
      <div class="campo"><label>Emissor ou gestora</label>${inp('emissor', x.emissor)}</div>
      <div class="campo"><label>Moeda</label><select class="entrada" name="moeda">${opcoes(['BRL', 'USD'], usd ? 'USD' : 'BRL', { BRL: 'Real', USD: 'Dólar' })}</select></div>
      <div class="campo"><label>Vencimento</label>${inp('vencimento', x.vencimento === 'n_a' ? '' : x.vencimento, 'placeholder="AAAA-MM"')}</div>
      <div class="campo"><label>Liquidez</label>${inp('liquidez', x.liquidez === 'no_venc' ? '' : x.liquidez, 'placeholder="D+0, D+30"')}</div>
      ${DETALHE.filter(([k]) => !(usd && k === 'valorUsd')).map(([k, r]) => `<div class="campo"><label>${r}</label>${k === 'emissorTipo' ? sel(k, dom.tiposEmissor, x[k]) : inp(k, ['valorUsd', 'aplicado', 'taxaAdm', 'rebate', 'plFundoMM', 'prazoAnos'].includes(k) ? num(k === 'aplicado' && usd ? x.aplicadoOriginal : x[k]) : x[k])}</div>`).join('')}
      <div class="campo"><label>Marcado a mercado</label><select class="entrada" name="marcadoMercado">${opcoes(['não', 'sim'], x.marcadoMercado ? 'sim' : 'não')}</select></div>
      <div class="campo bwp-largo"><label>Marcas da fonte</label><div class="bw-linha" style="justify-content:flex-start">${MARCAS.map((m) => `<label class="bwp-marca"><input type="checkbox" name="flag" value="${m}" ${(x.flags || []).includes(m) ? 'checked' : ''}> ${m}</label>`).join('')}</div></div>
    </div></td></tr>`;
}

/** Lê a tabela editável de volta para posições (o servidor confere e recusa o que não fecha). */
function lerTabela(raiz) {
  return [...raiz.querySelectorAll('tr[data-linha]')].map((tr) => {
    const det = raiz.querySelector(`tr[data-detalhe="${tr.dataset.linha}"]`);
    const x = {};
    for (const el of [...tr.querySelectorAll('[name]'), ...det.querySelectorAll('[name]:not([type=checkbox])')]) if (el.value.trim() !== '') x[el.name] = el.value.trim();
    x.flags = [...det.querySelectorAll('input[name=flag]:checked')].map((c) => c.value);
    x.marcadoMercado = x.marcadoMercado === 'sim';
    for (const k of ['quantidade', 'precoMedio', 'valor', 'valorUsd', 'aplicado', 'taxaAdm', 'rebate', 'plFundoMM', 'prazoAnos']) if (x[k] !== undefined) x[k] = fmt.lerNumero(x[k]);
    if (x.moeda === 'USD') { x.valorOriginal = x.valor; x.aplicadoOriginal = x.aplicado; delete x.valor; delete x.aplicado; delete x.valorUsd; }
    return x;
  }).filter((x) => x.descricao || fin(x.valor));
}


function blocoLeitura(d) {
  const leituras = d.proposta.leituras || [];
  const restante = Math.max(0, d.tetoUsd - d.gastoUsd);
  return `<div class="bwp-leitura">
    <div class="bw-linha"><div><b>Enviar extratos</b><small>PDF da corretora, print ou Excel. Um arquivo por corretora; o que for lido entra na tabela abaixo para você conferir.</small></div>
      <button class="btn btn-primario" type="button" data-bwp="ler" ${d.temChave && restante > 0 ? '' : `disabled title="${d.temChave ? 'Limite de custo da proposta atingido' : 'Leitura automática indisponível no servidor'}"`}>Enviar extratos</button></div>
    ${leituras.length ? `<ul class="bwp-lista">${leituras.map((l) => `<li><b>${esc(l.custodia)}</b> · ${esc(l.arquivo || '')} · ${l.posicoes} posições · ${R(l.soma)}${fin(l.totalFonte) && fin(l.delta) && Math.abs(l.delta) > 0.5 ? ` <span class="baixa">(${fmt.numero(l.delta, 2)}% contra o total do extrato)</span>` : ''}${(l.avisos || []).length ? `<details><summary class="mudo-2">${l.avisos.length} aviso(s) da leitura</summary><small class="mudo-2">${l.avisos.map(esc).join('<br>')}</small></details>` : ''}</li>`).join('')}</ul>` : ''}
  </div>`;
}

function arquivoEmBase64(f) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => falha(new Error(`Não consegui ler ${f.name}.`));
    r.readAsDataURL(f);
  });
}

function blocoPosicoes(d, linhas, abertas) {
  const total = linhas.reduce((a, x) => a + (fin(x.valor) ? x.valor : 0), 0);
  return `<div class="cartao" data-cartao="posicoes"><div class="cartao-cabeca"><h2>Carteira atual</h2><small class="mudo-2">${linhas.length} posições · ${R(total)}</small></div>
    <div class="cartao-corpo">
      ${blocoLeitura(d)}
      <div class="tabela-envolve"><table class="tabela sem-cartoes bwp-editavel"><thead><tr><th class="txt">Posição</th><th class="txt">Classe</th><th class="txt">Tipo</th><th class="txt">Custódia</th><th>Quantidade</th><th>Preço médio</th><th>Valor atual</th><th>Em R$ · resultado</th><th class="txt">Taxa</th><th></th></tr></thead>
        <tbody>${linhas.map((x, i) => linhaDePosicao(x, i, d.dominios, abertas.has(i), d.proposta.bloco0?.custodias || [], x.aid ? d.analise?.classeNaCarta?.[x.aid] : null)).join('')}</tbody></table></div>
      <div class="bw-linha"><div class="bw-linha"><button class="btn" type="button" data-bwp="linha">Adicionar posição</button>
        <details class="bwp-colar"><summary class="btn btn-fantasma">Colar do Excel</summary><div><small class="mudo-2">Primeira linha com os nomes das colunas: ${esc(COLUNAS.join(', '))}.</small><textarea class="entrada bwp-planilha" data-planilha rows="5" spellcheck="false"></textarea><button class="btn" type="button" data-bwp="colar">Acrescentar à tabela</button></div></details></div>
        <button class="btn btn-primario" data-bwp="posicoes">Salvar posições</button></div>
      <small class="mudo-2">Ativo que não encaixa em nenhuma classe vai em Alternativos com a marca [NÃO IDENTIFICADO], em \"Mais\".</small>
    </div></div>`;
}

function blocoSelo(d) {
  const s = d.selo;
  const selado = d.proposta.selo;
  const fecha = s.status === 'FECHA';
  const pend = d.perguntas || [];
  return `<div class="cartao"><div class="cartao-cabeca"><h2>Conferência</h2>${selado ? `<span class="bwp-ok">Conferida em ${dt(selado.em)}</span>` : ''}</div>
    <div class="cartao-corpo">
      <div class="bwp-confere ${fecha ? 'ok' : 'falha'}"><b>${fecha ? 'A soma das posições confere com o patrimônio.' : 'A soma das posições não confere com o patrimônio.'}</b>
        <span>${R(s.soma)} nas posições${fin(s.declarado) ? ` contra ${R(s.declarado)} dos extratos${fin(s.delta) ? ` (${P(s.delta)})` : ''}` : ''}.${fecha ? '' : ' Tolerância de 0,5%: confira o que falta ou sobra, não estime.'}</span></div>
      ${pend.length ? `<details class="bwp-pendencias" ${selado ? '' : 'open'}><summary>${pend.length} ${pend.length === 1 ? 'pergunta' : 'perguntas'} para o cliente</summary><ul class="bwp-lista">${pend.map((q) => `<li>${esc(q.replace(/\[A CONFIRMAR\]\s*/g, '').replace(/ do Bloco 0/g, ''))}</li>`).join('')}</ul></details>` : ''}
      ${selado ? '' : `<div class="bw-linha"><small>Conferir trava a classificação; mudar uma posição depois refaz o diagnóstico.</small><button class="btn btn-primario" data-bwp="selar" ${fecha && s.posicoes ? '' : 'disabled'}>Conferir e gerar o diagnóstico</button></div>`}
    </div></div>`;
}

const chip = (sev) => `<span class="bwp-sev s-${sev}">${SEV[sev]}</span>`;
function magnitude(g) {
  // O campo é o mesmo, a grandeza não: em crédito é principal em risco, em liquidez é caixa a cobrir.
  if (fin(g.principal)) return `${R(g.principal)} ${g.familia === 'T-LIQ' ? 'a cobrir' : g.id === 'T-TRIB-05' ? 'de passivo sucessório' : ['T-PROD-05', 'T-PROD-09'].includes(g.id) ? 'em posição' : 'de principal'}`;
  if (Array.isArray(g.anual)) return `${R(g.anual[0])} a ${R(g.anual[1])}/ano`;
  if (fin(g.anual)) return `${R(g.anual)}/ano`;
  if (Array.isArray(g.noAto)) return `${R(g.noAto[0])} a ${R(g.noAto[1])} no ato`;
  return '–';
}

/** Diagnóstico para quem decide: o ponto principal e os pontos de atenção, em palavras. */
function resumoDiagnostico(d) {
  const a = d.analise;
  const p = d.proposta;
  const dor = a.dor;
  const nomes = (aids) => nomesDasPosicoes(aids, p.posicoes, 3) || 'carteira como um todo';
  const vistos = new Set();
  const achados = [...a.gatilhos].filter((g) => !SO_PARA_A_MESA.has(g.id) && !vistos.has(g.id) && vistos.add(g.id)).sort((x, y) => 'CAMI'.indexOf(x.sev) - 'CAMI'.indexOf(y.sev));
  const contagem = ['C', 'A', 'M', 'I'].map((sv) => [sv, achados.filter((g) => g.sev === sv).length]).filter(([, n]) => n);
  return `<div class="cartao"><div class="cartao-cabeca"><h2>Diagnóstico</h2><small class="mudo-2">${contagem.map(([sv, n]) => `${n} ${PRIORIDADE[sv].toLowerCase()}`).join(' · ')}</small></div><div class="cartao-corpo">
    <div class="bw-destaques">
      <div class="bw-cartao"><span class="bw-rot">Patrimônio</span><b>${R(a.pl)}</b><small>${a.selo.posicoes} posições</small></div>
      <div class="bw-cartao"><span class="bw-rot">Isento de IR</span><b>${P(a.tributacao.pctIsento, 1)}</b></div>
      <div class="bw-cartao"><span class="bw-rot">Liquidez imediata</span><b>${P(a.liquidez.pctImediata, 1)}</b>${fin(a.liquidez.reservaMinPct) ? `<small>mínimo do perfil ${P(a.liquidez.reservaMinPct, 0)}</small>` : ''}</div>
      <div class="bw-cartao"><span class="bw-rot">Custo estimado</span><b>${P(a.custos.pctTotal)} a.a.</b><small>${R(a.custos.total)} por ano</small></div>
    </div>
    ${dor.primaria ? `<div class="bwp-principal"><span>Ponto principal · ${esc(temaDoAchado(dor.primaria.id))}</span><b>${esc(nomeDoAchado(dor.primaria.id))}</b><small>${R(dor.primaria.magnitude)} · ${P((dor.primaria.magnitude / a.pl) * 100, 1)} do patrimônio · ${esc(nomes(dor.primaria.aids))}</small></div>` : '<p class="bw-ok">Nenhum ponto crítico na carteira.</p>'}
    ${achados.length ? `<ul class="bwp-achados">${achados.slice(0, 8).map((g) => `<li><span class="bwp-sev s-${g.sev}">${PRIORIDADE[g.sev]}</span><b>${esc(nomeDoAchado(g.id))}</b><small>${esc(nomes(g.aids))}</small></li>`).join('')}</ul>${achados.length > 8 ? `<small class="mudo-2">Mais ${achados.length - 8} no detalhe técnico.</small>` : ''}` : ''}
    ${alertasDosCartoesHtml(a)}
    <details class="bwp-tecnico"><summary>Detalhe técnico para a mesa</summary>${blocoDiagnostico(d)}<div class="bwp-prateleira" data-rf-prateleira></div></details>
  </div></div>`;
}

/**
 * Alertas de cartão de universo vencido (D13, 17/11/2026): só para o consultor, nunca bloqueiam a proposta
 * e não vão à apresentação. Análise gravada antes da mudança não tem `alertas`: monta das vigências.
 */
function alertasDosCartoesHtml(a) {
  const lista = a.alertas || (a.vigencias || []).filter((v) => v.situacao !== 'vigente').map((v) => ({ nivel: v.situacao === 'vencido' ? 'alto' : 'atencao', texto: `Cartão ${v.id} vencido há ${v.diasVencido} dias; a proposta usa esta versão.` }));
  if (!lista.length) return '';
  return `<div class="bw-aviso bwp-alertas-cartoes"><b>Para o consultor (não vai ao cliente):</b><ul class="bwp-lista">${lista.map((x) => `<li>${x.nivel === 'alto' ? '<b>' : ''}${esc(x.texto)}${x.nivel === 'alto' ? '</b>' : ''}</li>`).join('')}</ul></div>`;
}

function blocoDiagnostico(d) {
  const a = d.analise;
  if (!a) return '';
  const dor = a.dor;
  const venc = a.vigencias.filter((v) => v.situacao !== 'vigente');
  const gat = [...a.gatilhos].sort((x, y) => 'CAMI'.indexOf(x.sev) - 'CAMI'.indexOf(y.sev));
  const alvo = a.alocacao.alvoMotor;
  const aloc = a.alocacao.classes.map((c) => `<tr><td class="txt">${esc(c.classe)}</td><td>${R(c.valor)}</td><td>${P(c.pct)}</td><td>${c.min ?? '–'} · ${c.alvo ?? '–'} · ${c.max ?? '–'}</td><td class="${c.desvio ? 'baixa' : ''}">${c.desvio ? `${c.desvio > 0 ? '+' : '−'}${fmt.numero(Math.abs(c.desvio), 1)} pp` : 'dentro'}</td>${alvo ? `<td>${P(alvo[c.classe])}</td>` : ''}</tr>`).join('');
  const bk = ['Imediata', 'Curto', 'Médio', 'Longo', 'Ilíquido', 'Não classificado'].filter((k) => a.liquidez.buckets[k]).map((k) => `<div class="bw-cartao"><span class="bw-rot">${k}</span><b>${R(a.liquidez.buckets[k].valor)}</b><small>${P((a.liquidez.buckets[k].valor / a.pl) * 100, 1)} · ${a.liquidez.buckets[k].aids.length} ${a.liquidez.buckets[k].aids.length === 1 ? 'posição' : 'posições'}</small></div>`).join('');
  const fgc = a.tributacao.fgc.map((f) => `<tr><td class="txt">${esc(f.instituicao)}</td><td class="txt">${f.tier === 'sem dados' ? 'Sem dados' : `Tier ${f.tier}`}</td><td>${R(f.total)}</td><td class="${f.excedente ? 'baixa' : ''}">${f.excedente ? R(f.excedente) : '–'}</td><td class="txt mono">${f.aids.join(', ')}</td></tr>`).join('');
  const custos = a.custos.itens.map((x) => `<tr><td class="txt">${esc(x.item)}${x.estimativa ? ' <span class="bwp-flag">[ESTIMATIVA]</span>' : ''}</td><td class="txt">${esc(x.premissa)}</td><td>${R(x.anual)}</td></tr>`).join('');
  return `<div class="cartao bwp-dor"><div class="cartao-cabeca"><h2>Dor Primária</h2><small class="mudo-2">regra ${esc(dor.primaria?.regra || '')} do catálogo de gatilhos</small></div><div class="cartao-corpo">
      ${dor.primaria ? `<p class="bwp-dor-1">${chip(dor.primaria.sev)} <b class="mono">${esc(dor.primaria.id)}</b> · ${esc(dor.primaria.aids.join(', '))} · <b>${R(dor.primaria.magnitude)}</b>${dor.primaria.principal ? (dor.primaria.id.startsWith('T-LIQ') ? ' de caixa a cobrir' : ' de principal em risco') : '/ano'} <span class="mudo-2">(${P((dor.primaria.magnitude / a.pl) * 100, 1)} do patrimônio)</span></p><p class="mudo-2">${esc(dor.primaria.formula)}</p>` : '<p>Nenhum gatilho disparado.</p>'}
      ${dor.secundarias.length ? `<p><b>Secundárias</b></p><ul class="bwp-lista">${dor.secundarias.map((s) => `<li>${chip(s.sev)} <b class="mono">${esc(s.ids.join(' + '))}</b>${s.aids.length ? ` · ${esc(s.aids.join(', '))}` : ''}${fin(s.magnitude) ? ` · ${R(s.magnitude)}` : ''} <span class="mudo-2">${esc(s.formula)}</span></li>`).join('')}</ul>` : ''}
      <small class="mudo-2">Demais gatilhos: ${dor.demais.length}, no anexo. Gatilho que não disparou não é mencionado.</small>
    </div></div>
    ${venc.length ? alertasDosCartoesHtml(a) : ''}
    <div class="cartao"><div class="cartao-cabeca"><h2>Bloco 7 · Gatilhos disparados (${new Set(a.gatilhos.map((g) => g.id)).size} IDs)</h2></div><div class="cartao-corpo"><div class="tabela-envolve"><table class="tabela sem-cartoes bwp-gatilhos"><thead><tr><th class="txt">ID</th><th class="txt">Severidade</th><th class="txt">Posições</th><th>Magnitude</th><th class="txt">Fórmula e evidência</th></tr></thead><tbody>
      ${gat.map((g) => `<tr><td class="txt mono">${esc(g.id)}</td><td class="txt">${chip(g.sev)}</td><td class="txt mono">${esc((g.aids || []).length > 6 ? `${g.aids.slice(0, 5).join(', ')} e mais ${g.aids.length - 5}` : (g.aids || []).join(', '))}</td><td>${magnitude(g)}${g.estimativa ? ' <span class="bwp-flag">[ESTIMATIVA]</span>' : ''}</td><td class="txt">${esc(g.formula || '')}</td></tr>`).join('')}
    </tbody></table></div></div></div>
    <div class="cartao"><div class="cartao-cabeca"><h2>Bloco 4 · Alocação contra a banda do ${esc(a.alocacao.perfil || '')}</h2>${d.carta ? `<small class="mudo-2">alvo: Carta Macro de ${esc(d.carta.mes)} (publicada)</small>` : '<small class="mudo-2">Sem Carta Macro publicada: sem alvo do motor, e o Agente 7 não roda</small>'}</div><div class="cartao-corpo"><div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Classe</th><th>Valor</th><th>Atual</th><th>Banda mín · alvo · máx</th><th>Desvio</th>${alvo ? '<th>Alvo da carta</th>' : ''}</tr></thead><tbody>${aloc}</tbody></table></div>
      <small class="mudo-2">Bandas do mandato de análise de carteira (SKILL.md). Elas diferem das bandas SAA do motor da carta: pendência do Comitê.</small></div></div>
    <div class="cartao"><div class="cartao-cabeca"><h2>Bloco 3 · Liquidez</h2><small class="mudo-2">Imediata é D+0/D+1 sem marcação; só ela conta para a reserva mínima (${P(a.liquidez.reservaMinPct, 0)} do perfil)</small></div><div class="cartao-corpo"><div class="bw-destaques">${bk}</div>
      ${a.liquidez.descobertos.length ? `<div class="bw-aviso">Meses descobertos: ${a.liquidez.descobertos.map((m) => `${m.mes.slice(5)}/${m.mes.slice(0, 4)} (gap ${R(m.gap)})`).join(', ')}.</div>` : a.liquidez.cronograma.length ? '<small class="mudo-2">Cronograma de 36 meses coberto.</small>' : ''}</div></div>
    <div class="cartao"><div class="cartao-cabeca"><h2>Bloco 2 · Tributação e FGC</h2><small class="mudo-2">Isentos ${P(a.tributacao.pctIsento, 1)} do PL · RF tributada ${P(a.tributacao.pctRfTributada, 1)} · titularidade ${esc(a.tributacao.titularidade)}</small></div><div class="cartao-corpo">
      ${fgc ? `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Instituição</th><th class="txt">Tier</th><th>Exposição</th><th>Acima do FGC</th><th class="txt">Posições</th></tr></thead><tbody>${fgc}</tbody></table></div>` : '<small class="mudo-2">Sem RF bancária.</small>'}
      <small class="mudo-2">Financeira, securitizadora e FIDC ficam fora da conta do FGC.</small></div></div>
    <div class="cartao"><div class="cartao-cabeca"><h2>Bloco 5 · Custos</h2><small class="mudo-2">Total ${R(a.custos.total)}/ano (${P(a.custos.pctTotal)} a.a.) · taxa BW estimada ${R(a.custos.taxaBwAnual)}/ano (${P(a.custos.pctTaxaBw)})</small></div><div class="cartao-corpo">
      ${custos ? `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Item</th><th class="txt">Premissa</th><th>R$/ano</th></tr></thead><tbody>${custos}</tbody></table></div>` : ''}</div></div>`;
}


const TEMA = { perfil: 'Perfil', objetivo: 'Objetivo', horizonte: 'Horizonte', fluxo: 'Aportes e retiradas', restricoes: 'Restrições', posicoes_mantidas: 'Posições mantidas', prazo_liquidez: 'Prazo e liquidez', exterior: 'Exterior e câmbio', origem_patrimonio: 'Origem do patrimônio', titularidade: 'Titularidade', sucessao: 'Sucessão e proteção', eventos_vida: 'Eventos de vida', taxa_atual: 'Taxa da consultoria atual', atendimento: 'Modelo de atendimento' };
function ajusteEmTexto(pm) {
  const a = pm.ajuste || {};
  if (a.perfil) return `Perfil: ${a.perfil}`;
  if (a.objetivoPrimario) return `Objetivo: ${OBJETIVO[a.objetivoPrimario] || a.objetivoPrimario}`;
  if (fin(a.horizonteAnos)) return `Horizonte: ${a.horizonteAnos} anos`;
  if (a.necessidadeCaixa) { const n = a.necessidadeCaixa; return n.tipo === 'mensal' ? `Retirada de ${R(n.valor)}/mês desde ${n.inicio}` : n.tipo === 'evento' ? `Evento de ${R(n.valor)} em ${n.data}` : 'Sem necessidade de caixa'; }
  if (a.titularidade) return `Titularidade: ${a.titularidade}`;
  if (a.residenciaFiscal) return `Residência fiscal: ${a.residenciaFiscal}`;
  if (a.qualificado !== undefined) return `Investidor qualificado: ${a.qualificado ? 'sim' : 'não'}`;
  if (a.restricao) return `Restrição: ${a.restricao}`;
  if (a.manter) return `Manter: ${a.manter.join(', ')}`;
  return 'Registro para a apresentação';
}

function blocoReuniao(d) {
  const p = d.proposta;
  const t = p.transcricao;
  const pms = p.premissas || [];
  const b = p.bloco0 || {};
  const registro = [
    ...(b.restricoes || []).map((x) => `Restrição: ${x}`),
    ...(b.manter?.length ? [`Manter: ${b.manter.join(', ')}`] : []),
    ...(b.premissasReuniao || []).map((x) => `${TEMA[x.tema] || x.tema}: ${x.definicao}`),
  ];
  return `<div class="cartao" data-cartao="reuniao"><div class="cartao-cabeca"><h2>Reunião com o cliente</h2><span class="bwp-revisao">${esc(p.revisao || 'R1')} · ${esc(p.status || 'Preliminar')}</span></div><div class="cartao-corpo">
    <small class="mudo-2">Envie a transcrição da reunião: cada premissa vem com a fala que a sustenta e só entra com o seu clique. Aplicar gera a próxima versão da proposta.</small>
    ${t ? `<div class="bw-linha"><span><b>${esc(t.nome)}</b> · ${fmt.numero(t.texto?.length || 0, 0)} caracteres · ${dt(t.em)}</span><span class="bw-linha"><button class="btn btn-fantasma" type="button" data-bwp="trocar-transcricao">Trocar transcrição</button><button class="btn btn-primario" type="button" data-bwp="premissas" ${d.temChave ? '' : 'disabled title="Falta a chave da Anthropic no servidor"'}>${pms.length ? 'Extrair de novo' : 'Extrair premissas'}</button></span></div>` : ''}
    <div class="bwp-transcricao" ${t ? 'hidden' : ''}>
      <textarea class="entrada" data-transcricao rows="6" placeholder="Cole aqui a transcrição (Meet, Gemini, Fireflies) ou envie o arquivo"></textarea>
      <div class="bw-linha"><button class="btn" type="button" data-bwp="arquivo-transcricao">Enviar arquivo (.docx, .txt, .vtt)</button><button class="btn btn-primario" type="button" data-bwp="salvar-transcricao">Salvar transcrição</button></div>
    </div>
    ${pms.length ? `<div class="tabela-envolve"><table class="tabela sem-cartoes bwp-premissas"><thead><tr><th></th><th class="txt">Tema</th><th class="txt">O que ficou definido</th><th class="txt">Trecho da call</th><th class="txt">Ajuste</th><th class="txt">Situação</th></tr></thead><tbody>
      ${pms.map((pm) => `<tr><td><input type="checkbox" data-premissa="${pm.id}" ${pm.aplicada || pm.recusa ? 'disabled' : 'checked'}></td><td class="txt">${esc(TEMA[pm.tema] || pm.tema)}</td><td class="txt">${esc(pm.definicao)}</td><td class="txt"><i>"${esc(pm.citacao)}"</i></td><td class="txt">${esc(ajusteEmTexto(pm))}</td><td class="txt">${pm.aplicada ? '<span class="bwp-ok">Aplicada</span>' : pm.recusa ? `<span class="baixa">Não aplicável: ${esc(pm.recusa)}</span>` : 'A aplicar'}${pm.divergencia ? `<br><span class="bwp-flag">[A CONFIRMAR]</span> ${esc(pm.divergencia)}` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="bw-linha"><small class="mudo-2">Premissa sem trecho que a sustente na transcrição não pode ser aplicada.</small><button class="btn btn-primario" type="button" data-bwp="aplicar" ${pms.some((pm) => !pm.aplicada && !pm.recusa) ? '' : 'disabled'}>Aplicar selecionadas e gerar ${esc(`R${Number(String(p.revisao || 'R1').slice(1)) + 1}`)}</button></div>` : ''}
    ${registro.length ? `<div class="bw-aviso"><b>Registrado da reunião</b><ul>${registro.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
  </div></div>`;
}


function blocoApresentacao(d) {
  const p = d.proposta; const ap = p.apresentacao;
  if (!d.analise) return '';
  const velha = ap && ap.revisao !== (p.revisao || 'R1');
  const pode = d.temChave && d.carta?.pesos;
  const motivo = !d.carta?.pesos ? 'A apresentação usa a Carta Macro publicada como alvo. Publique a carta do mês.' : !d.temChave ? 'Redação automática indisponível no servidor.' : '';
  return `<div class="cartao" data-cartao="apresentacao"><div class="cartao-cabeca"><h2>Apresentação ao cliente</h2><small class="mudo-2">Os números saem do diagnóstico; o texto é conferido número a número.</small></div><div class="cartao-corpo">
    ${motivo ? `<div class="bw-aviso">${esc(motivo)}</div>` : ''}
    ${ap ? `<div class="bw-linha"><span>Gerada em ${dt(ap.geradaEm)} · versão ${esc(ap.revisao)} · carta de ${esc(ap.carta)}</span></div>` : ''}
    ${velha ? `<div class="bw-aviso">O texto é da ${esc(ap.revisao)}; a proposta está na ${esc(p.revisao)}. Gere de novo para o texto acompanhar as premissas.</div>` : ''}
    <div class="bw-linha"><span class="bw-linha"><button class="btn btn-primario" type="button" data-bwp="slides" ${pode ? '' : 'disabled'}>${ap ? 'Gerar de novo' : 'Gerar apresentação'}</button>
      <button class="btn" type="button" data-bwp="pdf-slides">Baixar PDF</button><button class="btn btn-fantasma" type="button" data-bwp="md-slides">Markdown (Claude Design)</button></span></div>
    ${ap?.conferencia?.removidos?.length ? `<details><summary class="mudo-2">${ap.conferencia.removidos.length} trecho(s) do texto recusado(s) na conferência</summary><ul class="bwp-lista">${ap.conferencia.removidos.map((r) => `<li><b>${esc(r.onde)}</b>: ${esc(r.motivo)} · <i>${esc(r.texto)}</i></li>`).join('')}</ul></details>` : ''}
    ${ap ? `<div class="bwp-previa-slides">${apresentacaoEmHtml(d, { previa: true })}</div>` : '<details class="bwp-previa-slides"><summary class="btn btn-fantasma">Ver a prévia sem texto</summary>' + apresentacaoEmHtml(d, { previa: true }) + '</details>'}
  </div></div>`;
}

/** Etapas da proposta, na ordem do trabalho. Cada uma diz se está feita e se já pode abrir. */
function etapasDa(d) {
  const p = d.proposta; const b = p.bloco0 || {};
  return [
    { id: 'cliente', rotulo: 'Cliente', feita: Boolean(b.cliente && b.perfil && b.perfil !== 'não_declarado'), pode: true },
    { id: 'carteira', rotulo: 'Carteira', feita: Boolean(p.selo), pode: true },
    { id: 'diagnostico', rotulo: 'Diagnóstico', feita: Boolean(d.analise), pode: Boolean(d.analise) },
    { id: 'reuniao', rotulo: 'Reunião', feita: (p.revisao || 'R1') !== 'R1', pode: Boolean(d.analise) },
    { id: 'apresentacao', rotulo: 'Apresentação', feita: Boolean(p.apresentacao), pode: Boolean(d.analise) },
  ];
}
function passosHtml(etapas, atual) {
  return `<nav class="bw-passos">${etapas.map((e, i) => `<button type="button" class="${e.id === atual ? 'atual' : ''} ${e.feita ? 'feita' : ''}" data-passo="${e.id}" ${e.pode ? '' : 'disabled title="Confira a carteira primeiro"'}><span class="bw-num">${e.feita ? '✓' : i + 1}</span>${esc(e.rotulo)}</button>`).join('')}</nav>`;
}

// ---------------------------------------------------------------- prateleira de renda fixa (detalhe da mesa)

// A prateleira dos runs (#/bw-rf) contra a renda fixa da carteira: consulta datada, só para a mesa, fora da análise
// selada. Um pedido por sessão; sem ela (área sem a base, runs ainda não sincronizados) o detalhe fica como era.
let prateleiraRf = null;
const taxaRf = (idx, v) => (Number.isFinite(v) ? (idx === "%CDI" ? `${fmt.numero(v, 2)}% do CDI` : idx === "CDI+" ? `CDI + ${fmt.numero(v, 2)}%` : idx === "IPCA+" ? `IPCA + ${fmt.numero(v, 2)}%` : `${fmt.numero(v, 2)}%`) : "–");

function htmlDaPrateleira(lista, p) {
  if (!p) return "<h4>Renda fixa contra a prateleira</h4><p class=\"mudo-2\">Sem a prateleira dos runs por enquanto (Brazil Wealth · Renda fixa).</p>";
  if (!lista.length) return `<h4>Renda fixa contra a prateleira de ${fmt.data(p.ate)}</h4><p class="mudo-2">Nenhuma posição de renda fixa com índice e taxa para comparar.</p>`;
  const item = (x) => `<li><b>${esc(x.descricao)}</b> · ${esc(taxaRf(x.indexador, x.taxa))}${Number.isFinite(x.prazoDias) ? ` · vence em ${fmt.numero(x.prazoDias / 365, 1)} anos` : ""}
    ${x.ofertas.length ? `<br><small>${x.ofertas.map((o) => `${esc(o.emissor)}${o.nivel ? ` (Tier ${o.nivel})` : ""} ${esc(taxaRf(x.indexador, o.taxa))}${Number.isFinite(o.prazoDias) ? `, ${fmt.numero(o.prazoDias / 365, 1)} anos` : ""} · ${esc(o.distribuidor)} ${fmt.dataCurta(o.data)}${Number.isFinite(o.difAnbima) ? ` · ${o.difAnbima > 0 ? "+" : ""}${fmt.numero(o.difAnbima * 100, 0)} bps contra a ANBIMA` : ""}${o.grupo?.ticker ? ` · grupo ${esc(o.grupo.ticker)}${Number.isFinite(o.grupo.divLiqEbitda) ? ` (dív. líq./EBITDA ${fmt.numero(o.grupo.divLiqEbitda, 1)}x)` : ""}` : ""}`).join("<br>")}</small>` : `<br><small class="mudo-2">Nada no mesmo índice, isenção e prazo${x.credito ? "" : " entre bancos de Tier 1 e 2 da casa"}.</small>`}
    ${x.semNivel ? `<br><small class="mudo-2">${x.semNivel} oferta(s) de banco sem nível na lista da casa ficaram de fora.</small>` : ""}
    ${x.credito ? "<br><small class=\"mudo-2\">Crédito privado: a casa não tem universo para ele; é referência para a mesa.</small>" : ""}</li>`;
  return `<h4>Renda fixa contra a prateleira de ${fmt.data(p.ate)}</h4><p class="mudo-2">Uso interno: o run é material dos distribuidores e não vai ao cliente. Mesmo índice, mesma isenção e prazo até um ano para cada lado.</p><ul class="bwp-lista">${lista.map(item).join("")}</ul>`;
}

async function preencherPrateleira(raiz, d) {
  const alvo = raiz.querySelector("[data-rf-prateleira]");
  if (!alvo || !d?.proposta?.posicoes?.length) return;
  if (!prateleiraRf) prateleiraRf = cabecalho().then((h) => fetch("/api/data?acao=bw-rf", { headers: h })).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const base = await prateleiraRf;
  if (!alvo.isConnected) return;
  alvo.innerHTML = htmlDaPrateleira(comparaveis(d.proposta.posicoes, base?.prateleira), base?.prateleira);
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Propostas</h1><span class="rotulo">Brazil Wealth</span>',

  async montar(raiz, _ctx, estado) {
    let lista = null;
    let d = null;
    let id = estado.alvo || null;
    let linhas = [];
    let passo = null;
    let idDesenhado = null;
    const abertas = new Set();

    const desenhar = () => {
      const ops = (lista?.propostas || []).map((p) => `<option value="${esc(p.id)}" ${p.id === id ? 'selected' : ''}>${esc(p.cliente)}${p.perfil ? ` · ${esc(p.perfil)}` : ''} · ${R(p.patrimonio)}${p.exemplo ? ' (caso de teste)' : ''}${p.selada ? '' : ' · rascunho'}</option>`).join('');
      const topo = `<div class="cartao"><div class="cartao-corpo bw-linha">
        <div class="campo bw-seletor"><label for="bwp-escolha">Proposta</label><select id="bwp-escolha" class="entrada"><option value="">Escolha</option>${ops}</select></div>
        <div class="bw-linha"><button class="btn btn-primario" data-bwp="nova">Nova proposta</button><details class="bwp-menu"><summary class="btn btn-fantasma">Mais</summary><div><button class="btn btn-fantasma" data-bwp="exemplo">Abrir o caso de teste</button>${d ? '<button class="btn btn-fantasma" data-bwp="dossie">Baixar dossiê (JSON)</button>' : ''}</div></details></div>
      </div></div>`;
      if (!d) {
        raiz.innerHTML = `<div class="bw">${topo}${lista?.propostas?.length ? '' : `<div class="cartao">${estadoVazio({ titulo: 'Nenhuma proposta ainda', texto: 'Crie uma proposta para começar. O caso de teste, com dados fictícios, está em "Mais".' })}</div>`}</div>`;
        return;
      }
      const etapas = etapasDa(d);
      if (!passo || !etapas.find((e) => e.id === passo)?.pode) passo = (etapas.find((e) => !e.feita && e.pode) || etapas.filter((e) => e.pode).at(-1)).id;
      const i = etapas.findIndex((e) => e.id === passo);
      const prox = etapas[i + 1];
      const corpo = {
        cliente: () => formBloco0(d),
        carteira: () => `${blocoPosicoes(d, linhas, abertas)}${blocoSelo(d)}`,
        diagnostico: () => resumoDiagnostico(d),
        reuniao: () => blocoReuniao(d),
        apresentacao: () => blocoApresentacao(d),
      }[passo]();
      const rodape = prox && prox.pode && passo !== 'cliente' ? `<div class="bw-linha bwp-seguir"><span></span><button class="btn" data-passo="${prox.id}">Seguir para ${esc(prox.rotulo.toLowerCase())}</button></div>` : '';
      raiz.innerHTML = `<div class="bw bwp">${topo}${d.proposta.exemplo ? '<div class="bw-aviso">Caso de teste da casa, com dados fictícios.</div>' : ''}${passosHtml(etapas, passo)}${corpo}${rodape}</div>`;
      preencherPrateleira(raiz, d);
    };

    const carregar = async () => {
      lista = await api('GET', 'propostas');
      if (id !== idDesenhado) passo = null;
      idDesenhado = id;
      d = id ? await api('GET', 'proposta', { id }) : null;
      linhas = structuredClone(d?.proposta?.posicoes || []);
      abertas.clear();
      desenhar();
    };
    const executar = async (rotulo, fn) => {
      try { await fn(); } catch (e) { toast(`${rotulo}: ${e.message}`, 'erro', 8000); if (e.status === 409) await carregar().catch(() => {}); }
    };

    // Escolher a custódia da linha puxa a moeda dela; nome digitado de corretora lá fora marca "Em dólar".
    delegar(raiz, 'change', 'tr[data-linha] select[name=custodia]', (_e, el) => {
      const c = (d?.proposta?.bloco0?.custodias || []).find((x) => x.nome === el.value);
      if (c) raiz.querySelector(`tr[data-detalhe="${el.closest('tr').dataset.linha}"] select[name=moeda]`).value = c.moeda === 'USD' ? 'USD' : 'BRL';
    });
    delegar(raiz, 'change', '[data-custodia] [name=cNome]', (_e, el) => {
      if (RE_EXTERIOR.test(el.value)) { el.closest('[data-custodia]').querySelector('[name=cUsd]').checked = true; const dl = raiz.querySelector('.bwp-dolar'); if (dl) dl.hidden = false; }
    });
    delegar(raiz, 'click', '[data-passo]', (_e, el) => { passo = el.dataset.passo; desenhar(); for (let e = raiz; e; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0; });
    delegar(raiz, 'change', '[data-custodia] [name=cUsd]', () => { const dl = raiz.querySelector('.bwp-dolar'); if (dl) dl.hidden = ![...raiz.querySelectorAll('[name=cUsd]')].some((c) => c.checked); });
    delegar(raiz, 'change', '#bwp-escolha', (_e, el) => { location.hash = el.value ? `#/bw-propostas/${el.value}` : '#/bw-propostas'; });
    delegar(raiz, 'submit', 'form[data-form="bloco0"]', (ev, form) => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const necessidadeCaixa = f.necTipo === 'mensal' ? { tipo: 'mensal', valor: fmt.lerNumero(f.necValor), inicio: f.necInicio } : f.necTipo === 'evento' ? { tipo: 'evento', valor: fmt.lerNumero(f.necValor), data: f.necInicio } : { tipo: f.necTipo };
      const custodias = lerCustodias(form);
      executar('Bloco 0', async () => {
        await api('PUT', 'proposta-bloco0', { id, corpo: { versao: d.versao, bloco0: { ...f, qualificado: f.qualificado === 'sim', horizonteAnos: f.horizonteAnos ? fmt.lerNumero(f.horizonteAnos) : '', patrimonioDeclarado: f.patrimonioDeclarado ? fmt.lerNumero(f.patrimonioDeclarado) : '', usdBrl: f.usdBrl ? fmt.lerNumero(f.usdBrl) : '', necessidadeCaixa, custodias } } });
        toast('Dados do cliente salvos.', 'ok');
        passo = 'carteira';
        await carregar();
      });
    });
    delegar(raiz, 'click', '[data-bwp]', (_e, el) => {
      const acao = el.dataset.bwp;
      if (acao === 'nova') executar('Nova proposta', async () => { const r = await api('POST', 'proposta-criar', { corpo: { cliente: '' } }); location.hash = `#/bw-propostas/${r.id}`; });
      if (acao === 'exemplo') executar('Caso de teste', async () => { const r = await api('POST', 'proposta-criar', { corpo: { exemplo: 'caso-sintetico-01' } }); location.hash = `#/bw-propostas/${r.id}`; });
      // Mexer na estrutura da tabela relê o que foi digitado antes de redesenhar, senão se perde.
      const redesenharTabela = () => { const c = raiz.querySelector('[data-cartao="posicoes"]'); c.outerHTML = blocoPosicoes(d, linhas, abertas); };
      if (acao === 'custodia') { const box = raiz.querySelector('[data-custodias]'); box.insertAdjacentHTML('beforeend', linhaDeCustodia({}, box.children.length)); }
      if (acao === 'sem-custodia') el.closest('[data-custodia]').remove();
      if (acao === 'linha') { linhas = lerTabela(raiz); linhas.push({ flags: [] }); redesenharTabela(); }
      if (acao === 'remover') { linhas = lerTabela(raiz); linhas.splice(Number(el.dataset.i), 1); abertas.clear(); redesenharTabela(); }
      if (acao === 'detalhe') {
        const i = Number(el.dataset.i);
        const det = raiz.querySelector(`tr[data-detalhe="${i}"]`);
        det.hidden = !det.hidden; el.textContent = det.hidden ? 'Mais' : 'Menos';
        if (det.hidden) abertas.delete(i); else abertas.add(i);
      }
      if (acao === 'colar') executar('Colar', async () => {
        const novas = lerPlanilha(raiz.querySelector('[data-planilha]').value).map((x) => ({ ...x, flags: String(x.flags || '').split(/\s+(?=\[)/).filter(Boolean), ...Object.fromEntries(['quantidade', 'precoMedio', 'valor', 'aplicado', 'valorUsd', 'taxaAdm', 'rebate', 'plFundoMM', 'prazoAnos'].filter((k) => x[k] !== undefined).map((k) => [k, fmt.lerNumero(x[k])])) }));
        linhas = [...lerTabela(raiz), ...novas];
        redesenharTabela();
        toast(`${novas.length} posições acrescentadas. Confira e salve.`, 'ok');
      });
      if (acao === 'ler') {
        // A leitura regrava a proposta: edição não salva na tabela se perderia sem aviso.
        const naTela = JSON.stringify(lerTabela(raiz).map((x) => [x.descricao, x.valor]));
        const salvas = JSON.stringify((d.proposta.posicoes || []).map((x) => [x.descricao, x.valor]));
        if (naTela !== salvas) { toast('Salve as posições editadas antes de ler um extrato.', 'erro', 6000); return; }
        const e = document.createElement('input');
        e.type = 'file'; e.multiple = true; e.accept = '.pdf,.xlsx,.xlsm,.csv,.txt,.png,.jpg,.jpeg,.webp';
        e.onchange = () => executar('Leitura', async () => {
          let versao = d.versao;
          // Arquivo que falha no meio não desfaz os anteriores, que já foram gravados: recarrega sempre.
          try {
            for (const f of [...e.files]) {
              toast(`Lendo ${f.name}…`, 'info', 60000);
              const r = await api('POST', 'proposta-ler', { id, corpo: { versao, nome: f.name, base64: await arquivoEmBase64(f) } });
              versao = r.versao;
              toast(`${f.name}: ${r.posicoes} posições de ${r.custodia} (US$ ${fmt.numero(r.custo, 2)}).${r.avisos?.length ? ` ${r.avisos.length} aviso(s).` : ''}`, r.avisos?.length ? 'info' : 'ok', 8000);
            }
          } finally { await carregar(); }
        });
        e.click();
      }
      if (acao === 'trocar-transcricao') { raiz.querySelector('.bwp-transcricao').hidden = false; }
      if (acao === 'salvar-transcricao') executar('Transcrição', async () => {
        await api('PUT', 'proposta-transcricao', { id, corpo: { versao: d.versao, nome: 'transcrição colada', texto: raiz.querySelector('[data-transcricao]').value } });
        toast('Transcrição salva.', 'ok'); await carregar();
      });
      if (acao === 'arquivo-transcricao') {
        const e = document.createElement('input'); e.type = 'file'; e.accept = '.docx,.txt,.vtt,.srt,.md';
        e.onchange = () => executar('Transcrição', async () => {
          const f = e.files[0]; if (!f) return;
          await api('PUT', 'proposta-transcricao', { id, corpo: { versao: d.versao, nome: f.name, base64: await arquivoEmBase64(f) } });
          toast(`${f.name} salva.`, 'ok'); await carregar();
        });
        e.click();
      }
      if (acao === 'premissas') executar('Premissas', async () => {
        toast('Lendo a reunião…', 'info', 60000);
        const r = await api('POST', 'proposta-premissas', { id, corpo: { versao: d.versao } });
        toast(`${r.premissas} premissas, ${r.aplicaveis} aplicáveis (US$ ${fmt.numero(r.custo, 2)}).`, 'ok', 8000); await carregar();
      });
      if (acao === 'aplicar') executar('Aplicar', async () => {
        const ids = [...raiz.querySelectorAll('[data-premissa]:checked:not(:disabled)')].map((c) => Number(c.dataset.premissa));
        const r = await api('PUT', 'proposta-aplicar', { id, corpo: { versao: d.versao, ids } });
        toast(`${r.aplicadas} premissas aplicadas. A análise foi refeita.`, 'ok'); await carregar();
      });
      if (acao === 'slides') executar('Apresentação', async () => {
        toast('Redigindo a apresentação…', 'info', 60000);
        const r = await api('POST', 'proposta-slides', { id, corpo: { versao: d.versao } });
        toast(`Apresentação gerada (US$ ${fmt.numero(r.custo, 2)}).${r.removidos ? ` ${r.removidos} trecho(s) removido(s) na conferência.` : ''}`, 'ok', 8000); await carregar();
      });
      if (acao === 'pdf-slides') executar('PDF', async () => {
        if (!(await prepararNavegador())) return;
        imprimirPaginas({ classe: 'bwa-folha', html: apresentacaoEmHtml(d), page: '13.333in 7.5in', margem: '0', titulo: `Diagnóstico ${d.proposta.bloco0?.cliente || ''} - ${d.proposta.revisao || 'R1'}` });
      });
      if (acao === 'md-slides') baixarArquivo(`BW-Apresentacao-${(d.proposta.bloco0?.cliente || 'Cliente').replace(/\W+/g, '-')}.md`, apresentacaoEmMarkdown(d), 'text/markdown');
      if (acao === 'posicoes') executar('Posições', async () => {
        const posicoes = lerTabela(raiz);
        const r = await api('PUT', 'proposta-posicoes', { id, corpo: { versao: d.versao, posicoes } });
        toast(`${r.posicoes} posições salvas${d.proposta.selo ? '. Confira de novo para refazer o diagnóstico.' : '.'}`, 'ok');
        await carregar();
      });
      if (acao === 'selar') executar('Selo', async () => { await api('POST', 'proposta-selar', { id, corpo: { versao: d.versao } }); toast('Carteira conferida. Diagnóstico pronto.', 'ok'); passo = 'diagnostico'; await carregar(); });
      if (acao === 'dossie') baixarArquivo(`dossie-${(d.proposta.bloco0?.cliente || 'cliente').replace(/\W+/g, '-')}.json`, JSON.stringify({ ...d.proposta, analise: d.analise }, null, 2));
    });

    raiz.innerHTML = '<div class="bw"><div class="cartao"><div class="cartao-corpo">Carregando…</div></div></div>';
    const limparAssistente = ganchosDoAssistente({ versao: () => d?.versao, aoAplicar: () => carregar() });
    await executar('Propostas', carregar);
    return limparAssistente;
  },
};
