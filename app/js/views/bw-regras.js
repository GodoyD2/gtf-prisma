// Brazil Wealth · Regras do motor (#/bw-regras). Tudo que decide a análise de carteira e a carta
// fica aqui à vista e editável: bandas da carta (SAA) e do mandato, listas da casa (ações, FIIs,
// ETFs, bancos), custos e garantias, a tabela de tipos de ativo e as instruções aos modelos.
//
// Nada é gravado ao digitar: a edição é um rascunho, e "Simular" roda o motor com ele numa
// proposta real ou no caso de teste, mostrando o que muda antes de salvar. Salvar cria uma versão
// nova (com quem, quando e por quê) e a anterior continua no histórico, para ver ou voltar.

import * as fmt from '../fmt.js';
import { esc, toast, delegar } from '../ui.js';
import { cabecalho } from '../auth.js';

const CLASSES = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'Multimercados', 'RV Conservadora', 'RV Agressiva', 'RV Exterior', 'Alternativos', 'Previdência'];
const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
const REGIMES = ['Isento PF', 'Tabela regressiva', 'Come-cotas', 'Ganho de capital 15%', 'FII e Fiagro', 'Previdência', 'Exterior', 'Cripto'];
const CLASSES_TIPO = [...CLASSES, 'pela taxa', 'pelo mandato'];
const ABAS = [
  ['motor', 'Motor ao vivo'], ['saa', 'Bandas da carta'], ['mandato', 'Bandas da proposta'], ['listas', 'Listas da casa'],
  ['custos', 'Custos e garantias'], ['tipos', 'Tipos de ativo'], ['instrucoes', 'Instruções aos modelos'], ['historico', 'Histórico'],
];
const NOME_CARTAO = { 'acoes-conservadoras': 'Ações conservadoras', 'fiis-recomendados': 'FIIs recomendados', offshore: 'Offshore (ETFs)', 'emissores-bancarios': 'Emissores bancários', 'precedencia-antivieses': 'Precedência', gatilhos: 'Catálogo de gatilhos' };

async function api(metodo, acao, { corpo, params = {} } = {}) {
  const q = new URLSearchParams({ acao, ...params });
  const r = await fetch(`/api/bw?${q}`, { method: metodo, headers: { ...(await cabecalho()), ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  let j = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status, problemas: j.problemas });
  return j;
}

const obter = (o, caminho) => caminho.split('.').reduce((x, k) => x?.[k], o);
function definir(o, caminho, valor) {
  const ks = caminho.split('.');
  let x = o;
  for (const k of ks.slice(0, -1)) x = x[k];
  x[ks.at(-1)] = valor;
}
const num = (caminho, valor, extra = '') => `<input class="entrada bwr-num" data-caminho="${caminho}" data-tipo="numero" inputmode="decimal" value="${esc(Number.isFinite(valor) ? String(valor).replace('.', ',') : '')}" ${extra}>`;
const txt = (caminho, valor, extra = '') => `<input class="entrada" data-caminho="${caminho}" value="${esc(valor ?? '')}" ${extra}>`;
const sel = (caminho, lista, atual) => `<select class="entrada" data-caminho="${caminho}">${lista.map((v) => `<option ${v === atual ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
const marca = (caminho, v) => `<input type="checkbox" data-caminho="${caminho}" data-tipo="marca" ${v ? 'checked' : ''}>`;
const cartao = (titulo, sub, corpo) => `<div class="cartao"><div class="cartao-cabeca"><h2>${esc(titulo)}</h2>${sub ? `<small class="mudo-2">${sub}</small>` : ''}</div><div class="cartao-corpo">${corpo}</div></div>`;

/** Tabela classe × perfil com mínimo, meta e máximo; a soma das metas fica no pé. */
function tabelaDeBandas(r, base, porClasse) {
  const faixa = (cl, i, k) => (porClasse ? `${base}.${cl}.${i}.${k}` : `${base}.${PERFIS[i]}.${CLASSES.indexOf(cl)}.${k}`);
  const valor = (cl, i) => (porClasse ? obter(r, base)[cl][i] : obter(r, base)[PERFIS[i]][CLASSES.indexOf(cl)]);
  const somas = PERFIS.map((_, i) => CLASSES.reduce((s, cl) => s + (Number(valor(cl, i)?.[1]) || 0), 0));
  return `<div class="tabela-envolve"><table class="tabela sem-cartoes bwr-bandas"><thead><tr><th class="txt">Classe</th>${PERFIS.map((p) => `<th>${p}<br><small class="mudo-2">mín · meta · máx</small></th>`).join('')}</tr></thead><tbody>
    ${CLASSES.map((cl) => `<tr><td class="txt">${esc(cl)}</td>${PERFIS.map((_, i) => `<td><span class="bwr-trio">${[0, 1, 2].map((k) => num(faixa(cl, i, k), valor(cl, i)?.[k])).join('')}</span></td>`).join('')}</tr>`).join('')}
    <tr class="bw-total"><td class="txt">Soma das metas</td>${somas.map((s) => `<td class="${Math.abs(s - 100) > 0.001 ? 'baixa' : 'alta'}">${fmt.numero(s, 1)}%</td>`).join('')}</tr>
  </tbody></table></div>`;
}

function abaSaa(r) {
  return cartao('Bandas da Carta Macro (política SAA)', `Peso = mínimo + (máximo − mínimo) × score ÷ 100, normalizado. A meta é o peso com score 50. Política em uso: ${esc(r.politicaSaa.id)}. Mudar as bandas cria uma política nova; carta já feita guarda as dela.`, tabelaDeBandas(r, 'politicaSaa.bandas', true));
}

function abaMandato(r) {
  return cartao('Bandas do mandato (análise de carteira)', 'Os alertas de alocação da proposta usam o mínimo e o máximo destas bandas.', tabelaDeBandas(r, 'mandato.bandas', false))
    + cartao('Reserva mínima de liquidez imediata', '% do patrimônio em D+0 ou D+1, sem marcação a mercado.', `<div class="bwr-linha">${PERFIS.map((p) => `<label class="campo"><span>${p}</span>${num(`mandato.reservaMinima.${p}`, r.mandato.reservaMinima[p])}</label>`).join('')}</div>`);
}

function linhasEditaveis(r, caminho, colunas, novo) {
  const lista = obter(r, caminho) || [];
  return `<div class="tabela-envolve"><table class="tabela sem-cartoes bwr-lista"><thead><tr>${colunas.map((c) => `<th class="txt">${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>
    ${lista.map((x, i) => `<tr>${colunas.map(([k, , tipo]) => `<td class="txt">${tipo === 'numero' ? num(`${caminho}.${i}.${k}`, x[k]) : tipo === 'marca' ? marca(`${caminho}.${i}.${k}`, x[k]) : Array.isArray(tipo) ? sel(`${caminho}.${i}.${k}`, tipo, x[k]) : txt(`${caminho}.${i}.${k}`, x[k])}</td>`).join('')}<td><button class="btn btn-fantasma btn-p" data-tirar="${caminho}" data-i="${i}" title="Tirar a linha">×</button></td></tr>`).join('')}
  </tbody></table></div><button class="btn btn-fantasma btn-p" data-por="${caminho}" data-novo='${esc(JSON.stringify(novo))}'>Acrescentar linha</button>`;
}
const somaPesos = (l) => fmt.numero((l || []).reduce((s, x) => s + (Number(x.peso) || 0), 0), 1);
// Lista de texto simples (um item por linha) guardada como array.
const linhas = (caminho, lista, rot) => `<label class="campo"><span>${rot}</span><textarea class="entrada bw-area mono" rows="${Math.min(10, Math.max(3, (lista || []).length + 1))}" data-caminho="${caminho}" data-tipo="linhas">${esc((lista || []).join('\n'))}</textarea></label>`;

function abaListas(r) {
  const u = r.universo;
  return cartao('Validade dos cartões', 'Vencido há até 45 dias: a proposta sai Preliminar. Mais que isso: sem recomendação de compra nas classes do cartão. O macro vigente é a Carta publicada e não aparece aqui.',
    `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Cartão</th><th class="txt">Data de corte</th><th class="txt">Válido até</th><th class="txt">Classes</th></tr></thead><tbody>${Object.entries(u.vigencias).map(([id, v]) => `<tr><td class="txt">${esc(NOME_CARTAO[id] || id)}</td><td class="txt"><input type="date" class="entrada" data-caminho="universo.vigencias.${id}.dataCorte" value="${esc(v.dataCorte || '')}"></td><td class="txt"><input type="date" class="entrada" data-caminho="universo.vigencias.${id}.vigenciaAte" value="${esc(v.vigenciaAte || '')}"></td><td class="txt"><small>${esc((v.classes || []).join(', ') || '–')}</small></td></tr>`).join('')}</tbody></table></div>`)
    + cartao('Ações conservadoras', `Pesos somam ${somaPesos(u.acoesConservadoras)}%. Limites: ${num('universo.mandatoAcoes.capPorAcao', u.mandatoAcoes.capPorAcao)}% por ação, ${num('universo.mandatoAcoes.capPorSetor', u.mandatoAcoes.capPorSetor)}% por setor.`,
      linhasEditaveis(r, 'universo.acoesConservadoras', [['ticker', 'Ticker'], ['empresa', 'Empresa'], ['setor', 'Setor'], ['peso', 'Peso (%)', 'numero']], { ticker: '', empresa: '', setor: '', peso: 0 }))
    + cartao('FIIs recomendados', `Pesos somam ${somaPesos(u.fiisRecomendados)}%. Filtro estrutural: PL mínimo de R$ ${num('universo.filtroFii.plMinimoMM', u.filtroFii.plMinimoMM)} milhões, volume de R$ ${num('universo.filtroFii.volumeMinimoMM', u.filtroFii.volumeMinimoMM)} milhão por dia, ${num('universo.filtroFii.historicoMinimoMeses', u.filtroFii.historicoMinimoMeses)} meses de histórico.`,
      `${linhasEditaveis(r, 'universo.fiisRecomendados', [['ticker', 'Ticker'], ['gestora', 'Gestora'], ['sleeve', 'Estratégia'], ['peso', 'Peso (%)', 'numero']], { ticker: '', gestora: '', sleeve: '', peso: 0 })}${linhas('universo.gestorasFii', u.gestorasFii, 'Gestoras elegíveis (uma por linha)')}`)
    + cartao('Offshore', 'ETF irlandês de acumulação. Substituto: veículo americano que o diagnóstico manda trocar.',
      `${linhas('universo.offshore', u.offshore, 'ETFs do universo (um por linha)')}<label class="campo"><span>Substitutos (uma troca por linha: SPY = CSPX)</span><textarea class="entrada bw-area mono" rows="6" data-caminho="universo.substitutosUcits" data-tipo="pares">${esc(Object.entries(u.substitutosUcits).map(([k, v]) => `${k} = ${v}`).join('\n'))}</textarea></label>`)
    + cartao('Emissores bancários', 'Nome ou apelido do banco, um por linha. Primeira linha: Tier 1; segunda: Tier 2; fora do filtro: Tier 3. Banco fora da lista sai "sem dados" e é tratado como risco até alguém classificar.',
      `<div class="bwr-linha">${u.emissores.map((e, i) => linhas(`universo.emissores.${i}.nomes`, e.nomes, { 1: 'Primeira linha', 2: 'Segunda linha', 3: 'Fora do filtro de solvência', 'sem dados': 'Sem dados públicos' }[e.tier] || `Tier ${e.tier}`)).join('')}</div>`);
}

function abaCustos(r) {
  const c = r.custos; const g = r.garantias;
  const campo = (rot, html, dica = '') => `<label class="campo"><span>${rot}</span>${html}${dica ? `<small class="mudo-2">${dica}</small>` : ''}</label>`;
  return cartao('Custos estimados da carteira atual', 'Premissas: a cifra que usa uma delas sai marcada como estimativa na proposta.', `<div class="bwr-grade">
      ${campo('Spread de balcão em CDB (% a.a.)', num('custos.spreadBalcao', c.spreadBalcao), 'Sobre o saldo de CDB de banco')}
      ${campo('Corretagem e custódia de ação, FII e ETF (% a.a.)', num('custos.corretagemRV', c.corretagemRV))}
      ${campo('Spread de emissão do COE, mínimo e máximo (%)', `<span class="bwr-trio">${num('custos.spreadCoe.0', c.spreadCoe[0])}${num('custos.spreadCoe.1', c.spreadCoe[1])}</span>`)}
      ${campo('Spread do COE usado na conta (%)', num('custos.spreadCoeCentral', c.spreadCoeCentral))}
      ${campo('Come-cotas, mínimo e máximo (% a.a.)', `<span class="bwr-trio">${num('custos.comeCotas.0', c.comeCotas[0])}${num('custos.comeCotas.1', c.comeCotas[1])}</span>`)}
    </div>`)
    + cartao('Rebate: parte da taxa de administração devolvida ao distribuidor', 'Fração de 0 a 1 (0,4 = 40%). Usada quando o extrato não informa o rebate da posição; vazio = o motor não estima. É a comissão embutida que a troca para a taxa fixa da BW devolve ao cliente.',
      `<div class="bwr-grade">${Object.entries(c.rebateSobreTaxaAdm || {}).map(([k, v]) => campo(k, num(`custos.rebateSobreTaxaAdm.${k}`, v))).join('')}</div>`)
    + cartao('Proposta comercial e garantias', '', `<div class="bwr-grade">
      ${campo('Taxa de consultoria BW (% a.a.)', num('custos.taxaBw.aliquotaAnual', c.taxaBw.aliquotaAnual))}
      ${campo('Mínimo mensal (R$)', num('custos.taxaBw.pisoMensal', c.taxaBw.pisoMensal))}
      ${campo('Garantia do FGC por instituição e CPF (R$)', num('garantias.fgcPorInstituicao', g.fgcPorInstituicao))}
      ${campo('Imposto sucessório americano: isenção (US$)', num('garantias.estateTax.isencaoUsd', g.estateTax.isencaoUsd))}
      ${campo('Imposto sucessório americano: alíquota máxima (%)', num('garantias.estateTax.aliquotaMax', g.estateTax.aliquotaMax))}
    </div>`);
}

function abaTipos(r) {
  return cartao('Tipos de ativo', 'A leitura do extrato escolhe o TIPO; a classe BW sai daqui, por código, e nunca da categoria da corretora ou da meta do fundo. "Pela taxa" segue o indexador; "pelo mandato" é juízo dentro das classes que o tipo permite. Cota: sai pelo preço do dia (não conta como liquidez imediata nem como vencimento).',
    linhasEditaveis(r, 'tipos', [['tipo', 'Tipo'], ['nome', 'O que é'], ['classe', 'Classe BW', CLASSES_TIPO], ['regime', 'Tributação', REGIMES], ['fgc', 'FGC', 'marca'], ['cota', 'Cota', 'marca'], ['credito', 'Crédito', 'marca'], ['aliases', 'Também chamado'], ['observacao', 'Observação']], { tipo: '', nome: '', classe: 'Alternativos', regime: 'Tabela regressiva', fgc: false, cota: false, credito: false, emissor: 'n_a', aliases: '', observacao: '' }))
    + cartao('Como cada tributação funciona', 'É o que o Carlos usa para explicar a tributação e o que a equipe confere. A regra geral; caso particular se trata à parte.',
      Object.entries(r.regimes || {}).map(([k, v]) => `<label class="campo"><span>${esc(k)}</span><textarea class="entrada bw-area" rows="3" data-caminho="regimes.${k}">${esc(v)}</textarea></label>`).join(''));
}

function abaInstrucoes(r) {
  const area = (k, rot, dica) => `<label class="campo"><span>${rot}</span><textarea class="entrada bw-area" rows="5" data-caminho="instrucoes.${k}" placeholder="${esc(dica)}">${esc(r.instrucoes?.[k] || '')}</textarea></label>`;
  return cartao('Instruções aos modelos', 'Texto livre que entra no fim das instruções de cada etapa. Vale para a próxima chamada. Número continua sendo conferido: instrução não libera número sem fonte.',
    `${area('leitura', 'Leitura do extrato', 'Ex.: na XP, "Previdência Privada" sempre é VGBL salvo se o nome disser PGBL.')}
     ${area('apresentacao', 'Apresentação da proposta', 'Ex.: sempre citar a reunião de alinhamento no slide de próximos passos.')}
     ${area('carta', 'Carta Macro', 'Ex.: na seção de política, nunca citar nome de candidato.')}
     ${area('carlos', 'Carlos (assistente)', 'Ex.: ao falar de rentabilidade, sempre comparar com o CDI do período.')}`);
}

function abaHistorico(h) {
  if (!h?.length) return cartao('Histórico', '', '<p class="mudo-2">Nenhuma versão gravada ainda: valem as regras de fábrica, as mesmas do código.</p>');
  return cartao('Histórico', 'Cada versão guarda as regras inteiras. Restaurar grava uma versão nova igual à escolhida.',
    `<ul class="bwr-hist">${h.map((v) => `<li><div><b>Versão ${v.versao}</b> · ${fmt.data(String(v.em).slice(0, 10))}${v.por ? ` · ${esc(v.por)}` : ''}${v.motivo ? `<br><small>${esc(v.motivo)}</small>` : ''}</div>
      <details><summary class="mudo-2">${v.mudou.length} mudança(s)</summary><ul class="bwr-mud">${v.mudou.map((m) => `<li class="mono">${esc(m)}</li>`).join('')}</ul></details>
      <button class="btn btn-fantasma btn-p" data-restaurar="${v.versao}">Restaurar</button></li>`).join('')}</ul>`);
}

/** O motor por dentro, posição a posição, e o que muda com o rascunho. */
function abaMotor(estado) {
  const s = estado.simulacao;
  const opcoes = (estado.propostas || []).filter((p) => p.selada).map((p) => `<option value="${esc(p.id)}" ${p.id === estado.proposta ? 'selected' : ''}>${esc(p.cliente)}</option>`).join('');
  const topo = `<div class="bw-linha"><label class="campo bw-seletor"><span>Rodar o motor em</span><select class="entrada" data-proposta><option value="">Caso de teste da casa (dados fictícios)</option>${opcoes}</select></label><button class="btn btn-primario" data-simular>${estado.mudou ? 'Simular o rascunho' : 'Rodar o motor'}</button></div>`;
  if (!s) return cartao('Motor ao vivo', 'Roda a análise de carteira com as regras do rascunho e com as vigentes, e mostra cada decisão do motor.', topo);
  if (s.conferencia?.problemas?.length) return cartao('Motor ao vivo', '', `${topo}<div class="bw-aviso"><b>O rascunho tem problemas:</b><ul>${s.conferencia.problemas.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  const c = s.comparacao; const t = s.rastro;
  const R = (v) => fmt.moeda(v, true);
  const mud = s.mudancas?.length ? `<div class="bwr-diff"><b>${s.mudancas.length} regra(s) mudam no rascunho</b>
      <ul class="bwr-mud">${s.mudancas.slice(0, 12).map((m) => `<li class="mono">${esc(m)}</li>`).join('')}</ul>
      <p><b>Efeito em ${esc(s.cliente || 'Caso de teste')}:</b> ${c.entram.length} achado(s) a mais, ${c.saem.length} a menos, ${c.posicoes.length} posição(ões) com decisão diferente, custo estimado de ${R(c.custos.antes.total)} para ${R(c.custos.depois.total)}.${c.dor.antes?.id !== c.dor.depois?.id ? ` Ponto principal muda de "${esc(c.dor.antes?.nome || 'nenhum')}" para "${esc(c.dor.depois?.nome || 'nenhum')}".` : ''}</p>
      ${c.entram.length ? `<p class="alta">Entram: ${c.entram.map((g) => esc(`${g.nome} (${g.aids.join(', ') || 'carteira'})`)).join('; ')}</p>` : ''}
      ${c.saem.length ? `<p class="baixa">Saem: ${c.saem.map((g) => esc(`${g.nome} (${g.aids.join(', ') || 'carteira'})`)).join('; ')}</p>` : ''}</div>` : '<p class="mudo-2">Rascunho igual às regras vigentes: abaixo, o motor como está.</p>';
  const mudouAid = new Set(c.posicoes.map((x) => x.depois.aid));
  return cartao('Motor ao vivo', `${esc(s.cliente || 'Caso de teste')}: ${t.posicoes.length} posições. Ponto principal: ${esc(t.dor?.nome || 'nenhum')}. Liquidez imediata ${fmt.numero(t.liquidez.imediata, 1)}% contra reserva de ${fmt.numero(t.liquidez.reserva ?? 0, 0)}%.`, `${topo}${mud}
    <div class="tabela-envolve"><table class="tabela sem-cartoes bwr-rastro"><thead><tr><th class="txt">AID</th><th class="txt">Posição</th><th class="txt">Tipo</th><th class="txt">Classe</th><th>Valor</th><th class="txt">Tributação</th><th class="txt">Liquidez</th><th class="txt">Emissor</th><th class="txt">Universo da casa</th><th class="txt">Achados</th></tr></thead><tbody>
      ${t.posicoes.map((x) => `<tr class="${mudouAid.has(x.aid) ? 'bwr-mudou' : ''}"><td class="txt mono">${esc(x.aid)}</td><td class="txt">${esc(x.nome || '')}</td><td class="txt">${esc(x.tipo || '')}</td><td class="txt">${esc(x.classe)}</td><td>${R(x.valor)}</td><td class="txt">${esc(x.tributacao || '')}</td><td class="txt">${esc(x.liquidez || '')}</td><td class="txt">${x.emissor === null ? '–' : esc(String(x.emissor === 'sem dados' ? 'sem dados' : `Tier ${x.emissor}`))}</td><td class="txt"><small>${esc(x.universo || '–')}</small></td><td class="txt"><small>${x.achados.map(esc).join('<br>') || '–'}</small></td></tr>`).join('')}
    </tbody></table></div>
    <p class="bw-sub">Alocação contra a banda do mandato</p>
    <div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Classe</th><th>Atual</th><th>Banda</th><th>Desvio</th></tr></thead><tbody>${t.classes.map((x) => `<tr><td class="txt">${esc(x.classe)}</td><td>${fmt.numero(x.pct, 1)}%</td><td>${x.min ?? '–'} a ${x.max ?? '–'}%</td><td class="${x.desvio ? 'baixa' : ''}">${x.desvio ? `${fmt.numero(x.desvio, 1)} pp` : 'dentro'}</td></tr>`).join('')}</tbody></table></div>
    <p class="bw-sub">Cartões</p><p class="mudo-2">${t.vigencias.map((v) => `${esc(NOME_CARTAO[v.id] || v.id)}: ${v.ate ? `até ${fmt.data(v.ate)}` : 'sem validade'} (${v.situacao === 'vigente' ? 'vigente' : v.situacao === 'vencido' ? 'vencido há mais de 45 dias: alerta alto ao consultor' : 'vencido: alerta ao consultor'})`).join(' · ')}. Cartão vencido não bloqueia compra.</p>`);
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Regras do motor</h1><span class="rotulo">Brazil Wealth · o que decide a proposta e a carta</span>',

  async montar(raiz) {
    const estado = { aba: 'motor', regras: null, rascunho: null, historico: [], conferencia: null, simulacao: null, propostas: [], proposta: '', mudou: false };
    const desenhar = () => {
      const r = estado.rascunho;
      const corpo = {
        motor: () => abaMotor(estado), saa: () => abaSaa(r), mandato: () => abaMandato(r), listas: () => abaListas(r),
        custos: () => abaCustos(r), tipos: () => abaTipos(r), instrucoes: () => abaInstrucoes(r), historico: () => abaHistorico(estado.historico),
      }[estado.aba]();
      const avisos = estado.conferencia?.avisos?.length ? `<div class="bw-aviso"><b>Avisos das regras:</b> ${estado.conferencia.avisos.map(esc).join(' ')}</div>` : '';
      raiz.innerHTML = `<div class="bw bwr">
        <div class="cartao"><div class="cartao-corpo bw-linha"><div><b>Versão ${estado.regras.versao || 0}</b>${estado.regras.atualizadoEm ? ` · ${fmt.data(String(estado.regras.atualizadoEm).slice(0, 10))}${estado.regras.atualizadoPor ? ` por ${esc(estado.regras.atualizadoPor)}` : ''}` : ' · regras de fábrica'}</div>
          <small class="mudo-2">Também dá para pedir ao Carlos: "muda o spread de balcão para 0,5%".</small></div></div>
        ${avisos}
        <nav class="bw-passos bwr-abas">${ABAS.map(([id, rot]) => `<button type="button" class="${id === estado.aba ? 'atual' : ''}" data-aba-regras="${id}">${rot}</button>`).join('')}</nav>
        ${corpo}
        <div class="bwr-barra ${estado.mudou ? 'aberta' : ''}"><span>${estado.mudou ? 'Há alterações não salvas.' : 'Sem alterações.'}</span>
          <input class="entrada" data-motivo placeholder="Por que mudou (vai para o histórico)">
          <button class="btn btn-fantasma" data-descartar ${estado.mudou ? '' : 'disabled'}>Descartar</button>
          <button class="btn" data-simular ${estado.mudou ? '' : 'disabled'}>Simular</button>
          <button class="btn btn-primario" data-salvar ${estado.mudou ? '' : 'disabled'}>Salvar versão ${Number(estado.regras.versao || 0) + 1}</button></div>
      </div>`;
    };
    const carregar = async () => {
      const r = await api('GET', 'regras');
      estado.regras = r.regras; estado.rascunho = structuredClone(r.regras); estado.historico = r.historico; estado.conferencia = r.conferencia; estado.mudou = false; estado.simulacao = null;
      try { estado.propostas = (await api('GET', 'propostas')).propostas || []; } catch { estado.propostas = []; }
      desenhar();
    };
    const marcarMudanca = () => {
      estado.mudou = JSON.stringify(estado.rascunho) !== JSON.stringify(estado.regras);
      const barra = raiz.querySelector('.bwr-barra');
      if (barra) { barra.classList.toggle('aberta', estado.mudou); barra.querySelector('span').textContent = estado.mudou ? 'Há alterações não salvas.' : 'Sem alterações.'; barra.querySelectorAll('[data-descartar],[data-simular],[data-salvar]').forEach((b) => { b.disabled = !estado.mudou; }); }
    };
    const simular = async () => {
      raiz.querySelector('[data-simular]')?.setAttribute('disabled', '');
      try {
        estado.simulacao = await api('POST', 'regras-simular', { corpo: { regras: estado.rascunho, proposta: estado.proposta || null } });
        estado.aba = 'motor'; desenhar();
      } catch (e) { toast(`Simulação: ${e.message}`, 'erro', 8000); desenhar(); }
    };

    delegar(raiz, 'change', '[data-caminho]', (_e, el) => {
      const c = el.dataset.caminho;
      let v = el.value;
      if (el.dataset.tipo === 'numero') v = v.trim() === '' ? null : fmt.lerNumero(v);
      if (el.dataset.tipo === 'marca') v = el.checked;
      if (el.dataset.tipo === 'linhas') v = v.split('\n').map((x) => x.trim()).filter(Boolean);
      if (el.dataset.tipo === 'pares') v = Object.fromEntries(v.split('\n').map((x) => x.split('=').map((y) => y.trim())).filter(([a, b]) => a && b).map(([a, b]) => [a.toUpperCase(), b]));
      if (c.startsWith('universo.vigencias.') && v === '') v = null;
      definir(estado.rascunho, c, v);
      marcarMudanca();
    });
    delegar(raiz, 'change', '[data-proposta]', (_e, el) => { estado.proposta = el.value; });
    delegar(raiz, 'click', '[data-aba-regras]', (_e, el) => { estado.aba = el.dataset.abaRegras; desenhar(); });
    delegar(raiz, 'click', '[data-tirar]', (_e, el) => { obter(estado.rascunho, el.dataset.tirar).splice(Number(el.dataset.i), 1); marcarMudanca(); desenhar(); });
    delegar(raiz, 'click', '[data-por]', (_e, el) => { obter(estado.rascunho, el.dataset.por).push(JSON.parse(el.dataset.novo)); marcarMudanca(); desenhar(); });
    delegar(raiz, 'click', '[data-simular]', () => simular());
    delegar(raiz, 'click', '[data-descartar]', () => { estado.rascunho = structuredClone(estado.regras); estado.mudou = false; estado.simulacao = null; desenhar(); });
    delegar(raiz, 'click', '[data-salvar]', async () => {
      const motivo = raiz.querySelector('[data-motivo]')?.value || '';
      try {
        const r = await api('PUT', 'regras', { corpo: { regras: estado.rascunho, versaoLida: estado.regras.versao || 0, motivo } });
        toast(`Versão ${r.versao} gravada. Vale a partir da próxima análise.`, 'ok', 6000);
        await carregar();
      } catch (e) { toast(e.message, 'erro', 10000); }
    });
    delegar(raiz, 'click', '[data-restaurar]', async (_e, el) => {
      try {
        const v = await api('GET', 'regras-versao', { params: { v: el.dataset.restaurar } });
        await api('PUT', 'regras', { corpo: { regras: v.regras, versaoLida: estado.regras.versao || 0, motivo: `Restauração da versão ${v.versao}` } });
        toast(`Versão ${v.versao} restaurada como versão nova.`, 'ok'); await carregar();
      } catch (e) { toast(e.message, 'erro', 8000); }
    });

    raiz.innerHTML = '<div class="cartao esqueleto" style="height:320px"></div>';
    try { await carregar(); } catch (e) { raiz.innerHTML = `<div class="cartao"><div class="cartao-corpo">${esc(e.message)}</div></div>`; }
  },
};
