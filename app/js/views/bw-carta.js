// Brazil Wealth · gerador da Carta Macro (#/bw-carta/<AAAA-MM>).
//
// A tela só conduz o caminho; quem decide o que é número aceito é o servidor
// (api/_bw-verificar.js). Cada número do texto aparece pintado: verde conferido,
// amarelo para revisar, vermelho bloqueado. Publicar só acende sem vermelho e
// com todo amarelo confirmado por alguém.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, toast, abrirModal, fecharModal, baixarArquivo, confirmar, delegar } from '../ui.js';
import { cabecalho } from '../auth.js';
import { focus as tabelaFocus, curvas as graficosCurvas, tesouro as tabelaTesouro } from './bw-macro.js';
import { documentoDaCarta, navegadorSemCaixasDeMargem, rodapeDaCarta, paginasNomeadas, PAGINA_ESCURA, PERFIS, CLASSES, AGREGADOS } from '../bw-documento.js';
import { imprimirPaginas } from '../impressao.js';
import { SERIES } from '../bw-series.js';
import { ganchosDoAssistente } from '../assistente.js';

const fin = Number.isFinite;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeDoMes = (mes) => (mes ? `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}` : '');
const dt = (iso) => (iso ? fmt.data(iso.slice(0, 10)) : '–');
const ORIGENS = { painel: 'Painel (id)', conta: 'Conta sobre ids', comite: 'Decisão do comitê (id)', transcricao: 'Trecho da transcrição', notas: 'Trecho das notas', carta_anterior: 'Trecho da carta anterior', estrutural: 'Contagem ou rótulo' };

async function api(metodo, acao, { mes, corpo } = {}) {
  const q = new URLSearchParams({ acao, ...(mes ? { mes } : {}) });
  const r = await fetch(`/api/bw?${q}`, {
    method: metodo,
    headers: { ...(await cabecalho()), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let j = {};
  try { j = await r.json(); } catch { /* resposta sem corpo */ }
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

function lerArquivoBase64(aceita) {
  return new Promise((ok) => {
    const e = document.createElement('input');
    e.type = 'file'; e.accept = aceita;
    e.onchange = () => {
      const f = e.files?.[0];
      if (!f) return ok(null);
      const l = new FileReader();
      l.onload = () => ok({ nome: f.name, base64: String(l.result).split(',')[1] || '' });
      l.readAsDataURL(f);
    };
    e.click();
  });
}

// abrirModal só liga o [data-fechar] do cabeçalho.
const fecharPeloRodape = (m) => { m.querySelectorAll('.modal-pe [data-fechar]').forEach((b) => b.addEventListener('click', fecharModal)); };

const faixa = (score, classe) => {
  if (!fin(score)) return '–';
  if (classe === 'Multimercados' || classe === 'Previdência') return score <= 0 ? 'Sem alocação' : 'Banda [0-10]';
  return score >= 90 ? 'Strong OW' : score >= 60 ? 'Overweight' : score >= 40 ? 'Neutro' : score >= 11 ? 'Underweight' : 'Strong UW';
};

// ------------------------------------------------------------------ blocos da tela

function etapa(_n, titulo, sub, corpo, { feita = false } = {}) {
  return `<section class="cartao bw-etapa${feita ? ' feita' : ''}"><div class="cartao-cabeca"><div><h3>${esc(titulo)}</h3>${sub ? `<span class="rotulo">${sub}</span>` : ''}</div></div><div class="cartao-corpo">${corpo}</div></section>`;
}

/** Levantamento com busca na web: cada fato vem com a fonte e o trecho exato dela; só o confirmado vira insumo. */
function pesquisa(d) {
  const l = d.carta.levantamento;
  const botao = `<button class="btn ${l ? '' : 'btn-primario'}" data-bw="levantar" ${!d.temChave || !d.carta.transcricao ? 'disabled' : ''}>${l ? 'Pesquisar de novo' : 'Pesquisar o cenário'}</button>`;
  if (!l) {
    return `<div class="bw-linha"><div><b>Levantamento do cenário (busca na web)</b><br><small>Roda junto com "Gerar carta": o modelo pesquisa Fed, inflação, geopolítica, resultados de empresas, Copom, fiscal e o que o comitê discutiu, e devolve cada fato com o link e o trecho da fonte.${d.carta.transcricao ? '' : ' Envie a transcrição antes.'}</small></div>${botao}</div>`;
  }
  const porSecao = {};
  for (const f of l.fatos) (porSecao[f.secao] ||= []).push(f);
  const n = l.fatos.filter((f) => f.confirmado).length;
  return `<div class="bw-linha"><div><b>Levantamento do cenário</b><br><small>${l.fatos.length} fatos com fonte · ${l.uso?.buscas ?? '–'} buscas · ${dt(l.em)} · janela ${dt(l.desde)} a ${dt(l.ate)} · ${n} confirmado(s)</small></div>${botao}</div>
    <details class="bw-pesquisa"><summary>Fontes da pesquisa (todas aceitas; desmarque a que não quiser na carta)</summary>
    ${Object.entries(porSecao).map(([sec, fs]) => `<h5>${esc(sec)}</h5>${fs.map((f) => `<label class="bw-fato"><input type="checkbox" data-fato="${f.id}" ${f.confirmado ? 'checked' : ''}>
      <span>${esc(f.texto)}${f.fontes.map((x) => `<br><small><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.titulo)}</a> · “${esc(x.trecho.slice(0, 220))}${x.trecho.length > 220 ? '…' : ''}”</small>`).join('')}</span></label>`).join('')}`).join('')}
    <div class="bw-linha"><span class="mudo-2">Fato desmarcado deixa de valer como fonte; refaça a redação depois.</span><button class="btn" data-bw="confirmar-pesquisa">Salvar seleção</button></div>
    </details>`;
}

// ------------------------------------------------------------------ pauta do mês

const NOME_SECAO = { internacional: 'Cenário internacional', domestico: 'Cenário doméstico · mercado e juros', economia: 'Cenário doméstico · inflação, atividade e fiscal', politica: 'Política' };
const graficoEmTexto = (g) => `${g.series.map((id) => SERIES[id]?.rotulo || id).join(' × ')}${g.series.length > 1 ? ' (base 100)' : ''} · ${g.janela}`;

/** A estrutura que o modelo propôs para o mês: o que é fixo, o que mudou, a seção especial e os gráficos. */
function pautaResumo(d) {
  const pt = d.carta.pauta;
  if (!pt) return d.carta.grade?.proposta ? '' : '<p class="mudo-2" style="margin:0">A estrutura do mês (temas de cada seção, seção especial e gráficos) é decidida junto com a proposta, a partir do que o comitê discutiu.</p>';
  const sub = (x) => `<li><b>${esc(x.titulo)}</b><small>${esc(x.foco)}</small>${(x.graficos || []).map((g) => `<span class="bw-chip-graf">${esc(graficoEmTexto(g))}</span>`).join('')}</li>`;
  return `<div class="bw-pauta">
    <div class="bw-linha"><b>Estrutura desta edição</b><button class="btn btn-p btn-fantasma" data-bw="editar-pauta" ${d.carta.status === 'publicada' ? 'disabled' : ''}>Ajustar estrutura</button></div>
    ${pt.leitura ? `<p class="bw-pauta-leitura">${esc(pt.leitura)}</p>` : ''}
    ${pt.especial ? `<div class="bw-pauta-especial"><span>Seção especial · ${esc(pt.especial.sobretitulo)}</span><b>${esc(pt.especial.titulo)}</b><p>${esc(pt.especial.porque)}</p><ul>${pt.especial.subsecoes.map(sub).join('')}</ul></div>` : '<p class="mudo-2" style="margin:0">Sem seção especial neste mês.</p>'}
    <details><summary>Temas das seções de cenário</summary>${(pt.secoes || []).map((x) => `<p class="bw-sub">${esc(NOME_SECAO[x.secao] || x.secao)}</p><ul>${x.subsecoes.map(sub).join('')}</ul>`).join('')}</details>
    ${pt.recusados?.length ? `<small class="mudo-2">Gráfico pedido sem dado no painel: ${pt.recusados.map(esc).join(' · ')}</small>` : ''}
  </div>`;
}

/** Linha editável "Título | foco | serie+serie 12m; serie 6m" de volta para subseção da pauta. */
function lerLinhaDaPauta(linha) {
  const [titulo, foco = '', graf = ''] = linha.split('|').map((x) => x.trim());
  const graficos = graf.split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [ids, janela = '12m'] = x.split(/\s+/);
    return { series: ids.split('+').map((i) => i.trim()).filter(Boolean), janela, titulo: '' };
  });
  return { titulo, foco, graficos };
}
const linhaDaPauta = (x) => [x.titulo, x.foco, (x.graficos || []).map((g) => `${g.series.join('+')} ${g.janela}`).join('; ')].filter((v, i) => v || i < 2).join(' | ');

/** Um botão faz o caminho todo: pesquisa, proposta aplicada, alocação pelo motor e redação. */
function gerar(d, andamento) {
  const c = d.carta;
  const feitos = Object.keys(d.grupos).length;
  // Proposta feita e scores sem confirmação, sem texto ainda (primeira edição com FII, D11): o formulário de
  // ajustes vem para cá, porque o passo "Revisar" só abre quando há texto.
  const parouNaConfirmacao = Boolean(c.grade?.proposta) && !c.grade?.confirmada && !feitos && !andamento?.rodando;
  const pronta = !d.verificacao?.gruposFaltando?.length;
  const etapas = andamento?.etapas || [];
  const lista = etapas.length ? `<ol class="bw-andamento">${etapas.map((e) => `<li class="${e.estado}">${esc(e.rotulo)}${e.detalhe ? ` <small>${esc(e.detalhe)}</small>` : ''}</li>`).join('')}</ol>` : '';
  const texto = !c.transcricao ? 'Envie a transcrição do comitê para gerar.'
    : pronta ? 'A carta está pronta abaixo. Ajuste o que quiser e refaça só a redação, ou gere tudo de novo.'
      : 'Pesquisa o cenário na web, propõe tese, scores e projeções a partir da transcrição, calcula a alocação pelo motor e redige a carta inteira. Leva de 5 a 10 minutos.';
  return etapa(2, 'Gerar carta', `gasto desta edição: US$ ${fmt.numero(d.custoTotal || 0, 2)} de no máximo US$ ${fmt.numero(d.tetoUsd || 4, 2)}`, `
    <p class="mudo-2" style="margin:0">${texto}</p>
    ${pautaResumo(d)}
    ${lista}
    <div class="bw-linha">
      <button class="btn btn-primario" data-bw="gerar-tudo" ${!c.transcricao || !d.temChave || andamento?.rodando ? 'disabled' : ''}>${andamento?.rodando ? 'Gerando…' : feitos ? 'Gerar tudo de novo' : 'Gerar carta'}</button>
      ${feitos || (c.grade?.proposta && c.grade?.confirmada) ? `<button class="btn" data-bw="refazer-redacao" ${andamento?.rodando ? 'disabled' : ''}>Refazer só a redação</button>` : ''}
    </div>
    ${d.temChave ? '' : '<div class="bw-aviso">Sem a chave da Anthropic no servidor.</div>'}
    ${parouNaConfirmacao ? `<div class="bw-aviso"><b>A geração parou antes da redação.</b> ${d.fiiPendente ? 'O score de Fundos Imobiliários é novo nesta edição e só vale confirmado na tela (decisão do Comitê).' : 'Os scores ainda não estão confirmados.'} Confira abaixo, marque o que falta e salve: a redação roda em seguida, sem repetir a pesquisa e a proposta.</div>${decisoes(d, { aberto: true })}` : ''}`, { feita: pronta });
}

function insumos(d) {
  const c = d.carta;
  const p = c.painel;
  return etapa(1, 'Insumos', 'a transcrição do comitê é o único obrigatório', `
    <div class="bw-linha">
      <div><b>Painel macro</b><br><small>dados até ${dt(p?.referencia)} · ${d.catalogo} números no catálogo</small></div>
      <button class="btn" data-bw="painel">Fotografar o painel de hoje</button>
    </div>
    <div class="bw-linha">
      <div><b>Transcrição do comitê</b><br><small>${c.transcricao ? `${esc(c.transcricao.nome)} · ${fmt.numero(c.transcricao.caracteres, 0)} caracteres · enviada ${dt(c.transcricao.enviadaEm)}` : 'ainda não enviada (.docx do Meet ou .txt)'}</small></div>
      <button class="btn ${c.transcricao ? '' : 'btn-primario'}" data-bw="transcricao">${c.transcricao ? 'Trocar' : 'Enviar'} transcrição</button>
    </div>
    <div class="bw-linha">
      <div><b>Carta anterior</b><br><small>${c.anterior ? `${nomeDoMes(c.anterior.mes)} · ${fmt.numero(c.anterior.caracteres, 0)} caracteres` : 'nenhuma: a redação não terá molde nem scores de partida'}</small></div>
    </div>
    <div class="campo"><label for="bw-comite">Data do comitê</label><input id="bw-comite" class="entrada" type="date" value="${esc(c.comite || '')}"></div>
    <div class="campo"><label for="bw-notas">Notas e notícias da rodada</label>
      <textarea id="bw-notas" class="entrada bw-area" rows="6" placeholder="Cole aqui o que entra na carta e não está no painel nem na transcrição: resultado de empresa, decisão de banco central de fora, notícia com data. Todo número delas precisa vir com a fonte.">${esc(c.notas || '')}</textarea>
      <small class="mudo-2">O modelo só usa número que esteja no painel, na transcrição, nestas notas ou na carta anterior. O resto vira [VERIFICAR].</small></div>
    <div><button class="btn" data-bw="notas">Salvar data e notas</button></div>`, { feita: Boolean(c.transcricao && p) });
}

/** A alocação vem do motor (servidor): aqui só se mostra. Peso por perfil nunca é editável. */
function tabelaDeAlocacao(c) {
  const a = c.alocacao;
  if (!a?.pesos) return '<p class="mudo-2">Calculada pelo motor assim que todos os scores da edição estiverem preenchidos e salvos.</p>';
  const perfis = PERFIS.filter((p) => a.pesos[p]);
  const classes = CLASSES.filter((cl) => fin(a.pesos[perfis[0]]?.[cl]));
  const cel = (p, cl) => {
    const v = a.pesos[p][cl];
    const d = a.variacoes?.[p]?.[cl];
    return `<td>${fmt.numero(v, 2)}%${fin(d) && d !== 0 ? ` <small class="${d > 0 ? 'alta' : 'baixa'}">(${d > 0 ? '+' : '−'}${fmt.numero(Math.abs(d), 2)})</small>` : ''}</td>`;
  };
  return `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Classe</th>${perfis.map((p) => `<th>${esc(p)}</th>`).join('')}</tr></thead>
    <tbody>${classes.map((cl) => `<tr><td class="txt">${esc(cl)}</td>${perfis.map((p) => cel(p, cl)).join('')}</tr>`).join('')}
    ${AGREGADOS.filter((n) => fin(a.agregados?.[perfis[0]]?.[n])).map((nome) => `<tr class="bw-total"><td class="txt">${esc(nome)}</td>${perfis.map((p) => {
      const v = a.agregados[p][nome];
      const ant = a.agregadosAntes?.[p]?.[nome];
      const d = fin(ant) ? Math.round((v - ant) * 100) / 100 : null;
      return `<td>${fmt.numero(v, 2)}%${fin(d) && d !== 0 ? ` <small class="${d > 0 ? 'alta' : 'baixa'}">(${d > 0 ? '+' : '−'}${fmt.numero(Math.abs(d), 2)})</small>` : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    <small class="mudo-2">Motor BW, política SAA ${esc(a.politica || '2026')}, cliente Híbrido, liquidez zero. Entre parênteses, a variação contra os pesos publicados na edição anterior. Calculado, não editável.</small>
    ${a.transicao?.frase ? `<p class="mudo-2"><small>${esc(a.transicao.frase)}</small></p>` : ''}
    ${a.divergencias?.length ? `<div class="bw-aviso">O motor não reproduz estes pesos do PDF importado: ${a.divergencias.map(esc).join(' · ')}</div>` : ''}`;
}

const hojeIso = () => new Date().toISOString().slice(0, 10);
const scoresEmTexto = (sc) => Object.entries(sc || {}).map(([cl, v]) => `${cl} = ${v}`).join('\n');

/**
 * Grades condicionadas (ESPECIFICACAO-CARTA §2.4): scores que mudam SE um evento datado ocorrer. A equipe
 * escreve ou ajusta cada uma (nome, evento, data, classes que mudam) e aprova; o motor calcula os pesos.
 */
function editorDeGrades(c) {
  const grades = c.grades || [];
  const linhas = grades.map((g, i) => `<tr data-grade="${i}">
      <td class="txt"><input class="entrada" data-gcampo="nome" value="${esc(g.nome || '')}" placeholder="Alternância"></td>
      <td class="txt"><input class="entrada" data-gcampo="evento" value="${esc(g.evento || '')}" placeholder="O que precisa acontecer"></td>
      <td><input class="entrada bw-curto" type="date" data-gcampo="data" value="${esc(g.data || '')}"></td>
      <td class="txt"><textarea class="entrada bw-area" rows="2" data-gcampo="scores" placeholder="RF Pré = 50">${esc(scoresEmTexto(g.scores))}</textarea>${(g.citacoes || []).length ? `<details><summary>${g.citacoes.length} trecho(s) da transcrição</summary>${g.citacoes.map((t) => `<blockquote>${esc(t)}</blockquote>`).join('')}</details>` : ''}</td>
      <td><label class="bw-check"><input type="checkbox" data-gcampo="confirmada" ${g.confirmada ? 'checked' : ''}> aprovada</label></td>
      <td class="txt mudo-2">${g.status && g.status !== 'pendente' ? esc(g.status) : g.confirmada && g.pesos ? 'pesos calculados' : g.confirmada ? 'salve para calcular' : 'proposta, não aprovada'}</td>
    </tr>`).join('');
  return `<h4 class="bw-sub">Grades condicionadas</h4>
    <p class="mudo-2">Scores que mudam se um evento datado ocorrer; até lá vale a grade principal. Uma classe por linha (“RF Pré = 50”). Só a grade aprovada vai ao texto, ao PDF e ao Context Pack.</p>
    <div class="tabela-envolve"><table class="tabela sem-cartoes bw-grades"><thead><tr><th class="txt">Nome</th><th class="txt">Evento</th><th>Data</th><th class="txt">Classes que mudam</th><th>Comitê</th><th class="txt">Situação</th></tr></thead><tbody>${linhas || '<tr><td colspan="6" class="txt mudo-2">Nenhuma grade nesta edição.</td></tr>'}</tbody></table></div>
    <button class="btn btn-fantasma" data-bw="mais-grade">Acrescentar grade</button>`;
}

/** Depois da data do evento, a tela pede o resultado de cada grade aprovada (vale com a carta publicada). */
function resultadoDasGrades(c) {
  const grades = (c.grades || []).filter((g) => g.confirmada);
  if (!grades.length) return '';
  const linha = (g) => {
    if (g.status && g.status !== 'pendente') return `<li><b>${esc(g.nome)}</b>: ${esc(g.status)}${g.statusFonte ? ` (fonte: ${esc(g.statusFonte)})` : ''}${g.statusEm ? `, em ${dt(g.statusEm)}` : ''}.</li>`;
    if (g.data && g.data > hojeIso()) return `<li><b>${esc(g.nome)}</b>: pendente; o resultado se registra depois de ${dt(g.data)}.</li>`;
    return `<li><b>${esc(g.nome)}</b>: o evento (${g.data ? dt(g.data) : 'sem data'}) já passou. Resultado:
      <span class="bw-linha" data-resultado="${esc(g.nome)}"><select class="entrada bw-curto" data-rcampo="status"><option value="materializada">materializada</option><option value="descartada">descartada</option></select>
      <input class="entrada" data-rcampo="fonte" placeholder="Fonte, em uma linha"><button class="btn btn-p" data-bw="grade-status" data-nome="${esc(g.nome)}">Registrar</button></span></li>`;
  };
  return `<div class="bw-aviso"><b>Grades condicionadas.</b> O texto publicado não muda; o resultado vai para o Context Pack, que é o que a proposta lê.<ul>${grades.map(linha).join('')}</ul></div>`;
}

function decisoes(d, { aberto = false } = {}) {
  const c = d.carta;
  const prop = c.grade?.proposta;
  const linhas = CLASSES.map((cl) => (c.grade?.classes || []).find((l) => l.classe === cl)).filter(Boolean).map((l) => {
    const delta = fin(l.score) && fin(l.anterior) ? l.score - l.anterior : null;
    // Classe nova nesta edição (Fundos Imobiliários em dezembro/2026): o score só vale com toque humano (D11).
    const nova = l.nova ? `<label class="bw-check bw-nova"><input type="checkbox" class="bw-confirma-nova" data-classe="${esc(l.classe)}" ${l.confirmadoPor ? 'checked disabled' : ''}> ${l.confirmadoPor ? `confirmado por ${esc(l.confirmadoPor.email || 'tela')}` : 'classe nova: confirmo o score'}</label>` : '';
    return `<tr${l.nova && !l.confirmadoPor ? ' class="bw-pendente"' : ''}>
      <td class="txt">${esc(l.classe)}${nova}</td>
      <td><input class="entrada bw-score" data-classe="${esc(l.classe)}" data-campo="anterior" value="${fin(l.anterior) ? l.anterior : ''}" inputmode="numeric"${l.nova ? ' disabled title="Classe nova: não tem score anterior"' : ''}></td>
      <td><input class="entrada bw-score" data-classe="${esc(l.classe)}" data-campo="score" value="${fin(l.score) ? l.score : ''}" inputmode="numeric"></td>
      <td class="${delta > 0 ? 'alta' : delta < 0 ? 'baixa' : ''}">${fin(delta) ? `${delta > 0 ? '+' : ''}${delta}` : '–'}</td>
      <td>${faixa(l.score, l.classe)}</td>
      <td class="txt bw-just">${esc(l.justificativa || '')}${(l.citacoes || []).length ? `<details><summary>${l.citacoes.length} trecho(s) da transcrição</summary>${l.citacoes.map((t) => `<blockquote>${esc(t)}</blockquote>`).join('')}</details>` : ''}</td>
    </tr>`;
  }).join('');
  const projecoes = (c.projecoes || []).map((p, i) => `<tr data-proj="${i}">
      <td class="txt"><input class="entrada" data-pcampo="indicador" value="${esc(p.indicador)}"></td>
      <td><input class="entrada bw-curto" data-pcampo="ano" value="${esc(p.ano)}"></td>
      <td><input class="entrada bw-curto" data-pcampo="valor" value="${fin(p.valor) ? String(p.valor).replace('.', ',') : ''}"></td>
      <td class="txt bw-just">${p.citacao ? `<blockquote>${esc(p.citacao)}</blockquote>` : '<span class="mudo-2">mantida da carta anterior</span>'}</td></tr>`).join('');
  return `<details class="cartao bw-ajustes"${aberto ? ' open' : ''}><summary><b>Ajustar tese, scores, projeções e fontes</b> <span class="mudo-2">${c.decisoesPeloModelo ? '· aplicados pelo modelo a partir da transcrição, ainda não revisados' : c.grade?.confirmada ? '· revisados pela equipe' : ''}</span></summary><div class="cartao-corpo">${pesquisa(d)}<hr class="bw-hr">` + `
    <div class="bw-linha">
      <div>${prop ? `<b>Proposta de ${dt(prop.em)}</b>` : '<small>O modelo lê a transcrição e propõe teses, scores e projeções, com o trecho que sustenta cada movimento.</small>'}</div>
      <button class="btn ${prop ? '' : 'btn-primario'}" data-bw="propor" ${!c.transcricao || !d.temChave ? 'disabled' : ''}>${prop ? 'Propor de novo' : 'Propor a partir da transcrição'}</button>
    </div>
    ${prop?.pendencias?.length ? `<div class="bw-aviso">Pendências da proposta: ${prop.pendencias.map(esc).join(' · ')}</div>` : ''}
    <h4 class="bw-sub">Tese do mês</h4>
    ${(prop?.teses || []).map((t, i) => `<label class="bw-tese"><input type="radio" name="bw-tese-opcao" value="${i}" ${c.tese === t.tese ? 'checked' : ''}><span><b>${esc(t.tese)}</b><br><small>${esc(t.quandoVale)}</small></span></label>`).join('')}
    <div class="campo"><label for="bw-tese">Tese escolhida pelo Comitê (uma frase, no máximo duas linhas)</label>
      <textarea id="bw-tese" class="entrada bw-area" rows="2">${esc(c.tese || '')}</textarea></div>
    ${(d.alertasScores || []).length ? `<div class="bw-aviso"><b>Checagens de coerência.</b> O Comitê pode seguir; a justificativa fica registrada.<ul>${d.alertasScores.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
    <div class="tabela-envolve"><table class="tabela sem-cartoes bw-grade"><thead><tr><th class="txt">Classe</th><th>Anterior</th><th>Score</th><th>Δ</th><th>Posição</th><th class="txt">Por quê</th></tr></thead><tbody>${linhas}</tbody></table></div>
    ${editorDeGrades(c)}
    <h4 class="bw-sub">Projeções BW</h4>
    <div class="tabela-envolve"><table class="tabela sem-cartoes bw-proj"><thead><tr><th class="txt">Indicador</th><th>Ano</th><th>Valor</th><th class="txt">Origem</th></tr></thead><tbody>${projecoes || '<tr><td colspan="4" class="txt mudo-2">Sem projeções. Proponha a partir da transcrição ou acrescente.</td></tr>'}</tbody></table></div>
    <button class="btn btn-fantasma" data-bw="mais-projecao">Acrescentar projeção</button>
    <h4 class="bw-sub">Alocação por perfil</h4>
    ${tabelaDeAlocacao(c)}
    <div class="bw-linha"><label class="bw-check"><input type="checkbox" id="bw-conf-grade" ${c.grade?.confirmada ? 'checked' : ''}> Tese, scores e projeções conferidos</label>
      <button class="btn btn-primario" data-bw="decidir">Salvar ajustes e refazer a redação</button></div></div></details>`;
}

const PESO = { bloqueado: 0, revisar: 1, ok: 2 };
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pinta os números do trecho numa passada só, para não marcar de novo dentro do texto de ajuda já inserido. */
function marcarNumeros(texto, itens) {
  const html = esc(texto || '');
  if (!itens.length) return html;
  const pior = new Map();
  for (const i of itens) {
    const alvo = esc(i.trecho);
    if (!pior.has(alvo) || PESO[i.status] < PESO[pior.get(alvo).status]) pior.set(alvo, i);
  }
  const re = new RegExp([...pior.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|'), 'g');
  return html.replace(re, (m) => `<mark class="bw-n bw-n-${pior.get(m).status}" title="${esc(pior.get(m).motivo || '')}">${m}</mark>`);
}

function secaoNoDocumento(s, d, editando) {
  const itens = (d.verificacao?.itens || []).filter((i) => i.secao === s.id);
  const de = (onde) => itens.filter((i) => i.onde === onde);
  const c = d.carta;
  let extra = '';
  if (s.id === 'resumo' && c.painel?.focus) extra = tabelaFocus(c.painel.focus);
  if (s.id === 'posicionamento') {
    extra = `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Classe</th><th>Anterior</th><th>Score</th><th>Posição</th></tr></thead><tbody>${CLASSES.map((cl) => (c.grade?.classes || []).find((l) => l.classe === cl)).filter(Boolean).map((l) => `<tr><td class="txt">${esc(l.classe)}</td><td>${l.anterior ?? '–'}</td><td><b>${l.score ?? '–'}</b></td><td>${faixa(l.score, l.classe)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  if (s.id === 'alocacao' && c.alocacao?.confirmada) {
    const perfis = PERFIS.filter((p) => c.alocacao.pesos[p]);
    const classes = CLASSES.filter((cl) => fin(c.alocacao.pesos[perfis[0]]?.[cl]));
    extra = `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Classe</th>${perfis.map((p) => `<th>${esc(p)}</th>`).join('')}</tr></thead><tbody>${classes.map((cl) => `<tr><td class="txt">${esc(cl)}</td>${perfis.map((p) => {
      const v = c.alocacao.pesos[p][cl];
      const a = c.alocacao.anteriores?.[p]?.[cl];
      return `<td>${fmt.numero(v, 2)}%${fin(a) && Math.abs(v - a) > 0.004 ? ` <small class="${v > a ? 'alta' : 'baixa'}">(${v > a ? '+' : '−'}${fmt.numero(Math.abs(v - a), 2)})</small>` : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  if (s.id === 'domestico' && c.painel) extra = `${tabelaTesouro(c.painel.tesouroDireto)}${graficosCurvas(c.painel)}`;
  if (editando) {
    return `<article class="bw-doc-secao editando" data-secao="${esc(s.id)}" data-grupo="${esc(s.grupo)}">
      <div class="campo"><label>Título</label><input class="entrada" data-ed="titulo" value="${esc(s.titulo)}"></div>
      <div class="campo"><label>Manchete</label><textarea class="entrada bw-area" rows="2" data-ed="manchete">${esc(s.manchete)}</textarea></div>
      ${(s.blocos || []).map((b, i) => `<div class="campo"><label>${esc(b.tipo)}${b.titulo ? ` · <input class="entrada bw-curto-largo" data-ed-bloco="${i}" data-ed-campo="titulo" value="${esc(b.titulo)}">` : ''}</label><textarea class="entrada bw-area" rows="${Math.min(10, 2 + Math.ceil((b.texto || '').length / 110))}" data-ed-bloco="${i}" data-ed-campo="texto">${esc(b.texto)}</textarea></div>`).join('')}
      <div class="bw-linha"><button class="btn btn-primario" data-bw="salvar-secao">Salvar e conferir</button><button class="btn btn-fantasma" data-bw="cancelar-edicao">Cancelar</button></div>
    </article>`;
  }
  return `<article class="bw-doc-secao" data-secao="${esc(s.id)}" data-grupo="${esc(s.grupo)}">
    <header><span class="rotulo">${esc(s.titulo)}</span>${c.status === 'publicada' ? '' : '<button class="btn btn-p btn-fantasma" data-bw="editar-secao">Editar</button>'}</header>
    <h2>${marcarNumeros(s.manchete, de('manchete'))}</h2>
    ${(s.blocos || []).map((b, i) => `<div class="bw-bloco bw-b-${esc(b.tipo)}">${b.titulo ? `<h5>${marcarNumeros(b.titulo, de(`bloco ${i + 1} titulo`))}</h5>` : ''}<p>${marcarNumeros(b.texto, de(`bloco ${i + 1}`))}</p></div>`).join('')}
    ${extra}
  </article>`;
}

let GRUPOS_NA_ORDEM = [];

function revisao(d, editando) {
  const v = d.verificacao;
  const ordem = Object.keys(d.grupos).length ? GRUPOS_NA_ORDEM : [];
  const secoes = ordem.flatMap((g) => (d.grupos[g]?.secoes || []).map((s) => ({ ...s, grupo: g })));
  if (!secoes.length) return '';
  const rev = d.carta.revisados || {};
  const problemas = (v?.itens || []).filter((i) => i.status !== 'ok').sort((a, b) => (a.status === b.status ? 0 : a.status === 'bloqueado' ? -1 : 1));
  const lista = problemas.map((i) => `<li class="bw-p bw-p-${i.status}">
      <div><b>${esc(i.trecho)}</b> <span class="mudo-2">· ${esc(i.secao)}</span><br><small>${esc(i.motivo)}</small><br><small class="mudo-2">…${esc(i.contexto)}…</small></div>
      ${i.status === 'revisar' ? `<label class="bw-check"><input type="checkbox" data-bw-revisado="${esc(i.chave)}" ${rev[i.chave] ? 'checked' : ''}> conferido</label>`
        : `<span class="bw-acoes-p"><button class="btn btn-p" data-bw="editar-de" data-secao="${esc(i.secao)}">Editar trecho</button>${i.origem !== 'pendencia' && i.origem !== 'voz' ? `<button class="btn btn-p btn-fantasma" data-bw="declarar" data-secao="${esc(i.secao)}" data-trecho="${esc(i.trecho)}">Declarar origem</button>` : ''}</span>`}
    </li>`).join('');
  return etapa(3, 'A carta', 'cada número conferido contra a sua origem: verde conferido, amarelo vale olhar, vermelho impede publicar', `
    <div class="bw-placar">
      <span class="bw-n bw-n-ok">${v?.resumo.ok ?? 0} conferidos</span>
      <span class="bw-n bw-n-revisar">${v?.resumo.revisar ?? 0} a revisar${v?.pendentesRevisar ? ` (${v.pendentesRevisar} pendentes)` : ''}</span>
      <span class="bw-n bw-n-bloqueado">${v?.resumo.bloqueado ?? 0} bloqueados</span>
    </div>
    ${problemas.length ? `<ul class="bw-problemas">${lista}</ul>` : '<p class="bw-ok">Todos os números conferem.</p>'}
    <div class="bw-documento">${secoes.map((s) => secaoNoDocumento(s, d, editando === s.id)).join('')}</div>`, { feita: v && !v.resumo.bloqueado && !v.pendentesRevisar });
}

function publicacao(d) {
  const v = d.verificacao;
  const c = d.carta;
  if (c.status === 'publicada') {
    return etapa(4, 'Publicada', `${dt(c.publicadaEm)}${c.publicadaPor ? ` por ${esc(c.publicadaPor)}` : ''}`, `${resultadoDasGrades(c)}` + '<p>Esta edição é a carta anterior da próxima.</p><div class="bw-linha"><button class="btn btn-primario" data-bw="pdf">Baixar PDF</button><button class="btn" data-bw="markdown">Baixar texto (Markdown)</button><button class="btn" data-bw="contexto">Context Pack (macro-vigente.md)</button></div>', { feita: true });
  }
  return etapa(4, 'Publicar', 'trava a edição e a torna a carta anterior da próxima', `
    ${resultadoDasGrades(c)}
    ${(d.packFalhas || []).length ? `<div class="bw-aviso"><b>Context Pack incompleto</b> (a versão que a análise de carteira lê). Publicar não trava, mas a proposta vai ler isto: <ul>${d.packFalhas.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
    ${v?.podePublicar ? '<p class="bw-ok">Pronta para publicar.</p>' : `<div class="bw-aviso">Ainda não dá para publicar: ${[
      v?.gruposFaltando?.length ? `faltam ${v.gruposFaltando.length} parte(s) da redação` : '',
      v?.resumo?.bloqueado ? `${v.resumo.bloqueado} item(ns) sem fonte na carta` : '',
    ].filter(Boolean).join(' e ') || 'decisões incompletas'}. A carta já está salva; publicar só trava a edição.</div>`}
    <div class="bw-linha">${v?.resumo?.bloqueado ? '<button class="btn btn-primario" data-bw="corrigir">Corrigir automaticamente</button>' : ''}<button class="btn btn-primario" data-bw="publicar" ${v?.podePublicar ? '' : 'disabled'}>Publicar carta de ${nomeDoMes(c.mes)}</button><button class="btn" data-bw="pdf" ${Object.keys(d.grupos).length ? '' : 'disabled'}>Baixar PDF</button><button class="btn btn-fantasma" data-bw="markdown">Texto (Markdown)</button><button class="btn btn-fantasma" data-bw="contexto">Context Pack</button></div>
    <small class="mudo-2">Baixar PDF abre o diálogo do navegador: escolha "Salvar como PDF", papel A4, e deixe "Gráficos de fundo" marcado.</small>`);
}

// ------------------------------------------------------------------ tela

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Carta Macro</h1><span class="rotulo">Brazil Wealth · da transcrição do comitê à carta, com cada número conferido</span>',

  async montar(raiz, _ctx, estado) {
    let lista = null;
    let d = null;
    let editando = null;
    const emCurso = new Set();
    let andamento = null;
    let mes = /^\d{4}-\d{2}$/.test(estado.alvo || '') ? estado.alvo : null;
    let passo = null;

    const desenhar = () => {
      const opcoes = (lista?.cartas || []).map((c) => `<option value="${c.mes}" ${c.mes === mes ? 'selected' : ''}>${nomeDoMes(c.mes)} · ${c.status}${c.importada ? ' (importada)' : ''}</option>`).join('');
      const topo = `<div class="cartao"><div class="cartao-corpo bw-linha">
        <div class="campo bw-seletor"><label for="bw-edicao">Edição</label><select id="bw-edicao" class="entrada"><option value="">Escolha</option>${opcoes}</select></div>
        <button class="btn btn-primario" data-bw="nova">Nova carta</button>
        <button class="btn" data-bw="importar" ${lista?.temChave ? '' : 'disabled title="Precisa da chave da Anthropic"'}>Importar carta publicada (PDF)</button>
      </div></div>`;
      if (!d) {
        raiz.innerHTML = `<div class="bw">${topo}${lista?.cartas?.length ? '' : `<div class="cartao">${estadoVazio({ titulo: 'Nenhuma carta ainda', texto: 'Importe a última carta publicada (vira a "carta anterior") e crie a do mês.' })}</div>`}</div>`;
        return;
      }
      const c = d.carta;
      const corpo = c.importada
        ? `<div class="cartao"><div class="cartao-corpo"><div class="bw-aviso">Carta importada de ${esc(c.importadaDe || 'PDF')}. Confira os scores e a alocação extraídos: são o ponto de partida da próxima edição.</div></div></div>${decisoes(d)}<div class="cartao"><div class="cartao-corpo"><pre class="bw-markdown">${esc(c.texto || '')}</pre></div></div>`
        : (() => {
          const v = d.verificacao;
          const temTexto = Object.keys(d.grupos).length > 0;
          const etapas = [
            { id: 'insumos', rotulo: 'Insumos', feita: Boolean(c.transcricao && c.painel), pode: true },
            { id: 'gerar', rotulo: 'Gerar', feita: temTexto && !v?.gruposFaltando?.length, pode: true },
            { id: 'revisar', rotulo: 'Revisar', feita: temTexto && v && !v.resumo.bloqueado && !v.pendentesRevisar, pode: temTexto },
            { id: 'publicar', rotulo: c.status === 'publicada' ? 'Publicada' : 'Publicar', feita: c.status === 'publicada', pode: temTexto },
          ];
          if (andamento?.rodando) passo = 'gerar';
          if (!passo && c.status === 'publicada') passo = 'publicar';
          if (!passo || !etapas.find((e) => e.id === passo)?.pode) passo = (etapas.find((e) => !e.feita && e.pode) || etapas.filter((e) => e.pode).at(-1)).id;
          const regua = `<nav class="bw-passos">${etapas.map((e, i) => `<button type="button" class="${e.id === passo ? 'atual' : ''} ${e.feita ? 'feita' : ''}" data-passo="${e.id}" ${e.pode ? '' : 'disabled title="Gere a carta primeiro"'}><span class="bw-num">${e.feita ? '✓' : i + 1}</span>${esc(e.rotulo)}</button>`).join('')}</nav>`;
          const corpoDoPasso = { insumos: () => insumos(d), gerar: () => gerar(d, andamento), revisar: () => `${revisao(d, editando)}${decisoes(d)}`, publicar: () => publicacao(d) }[passo]();
          return `${regua}${corpoDoPasso}`;
        })();
      raiz.innerHTML = `<div class="bw">${topo}${corpo}</div>`;
    };

    const carregar = async () => {
      lista = await api('GET', 'lista');
      GRUPOS_NA_ORDEM = Object.keys(lista.grupos);
      d = mes ? await api('GET', 'carta', { mes }) : null;
      desenhar();
    };

    const executar = async (rotulo, fn) => {
      try { await fn(); } catch (e) { toast(`${rotulo}: ${e.message}`, 'erro', 7000); if (e.status === 409) await carregar().catch(() => {}); }
    };

    const coletarDecisoes = () => {
      const classes = {};
      raiz.querySelectorAll('.bw-score').forEach((i) => {
        classes[i.dataset.classe] ||= { classe: i.dataset.classe };
        const v = i.value.trim();
        classes[i.dataset.classe][i.dataset.campo] = v === '' ? (i.dataset.campo === 'anterior' ? null : '') : Number(v);
      });
      const projecoes = [...raiz.querySelectorAll('[data-proj]')].map((tr) => {
        const campo = (n) => tr.querySelector(`[data-pcampo="${n}"]`).value.trim();
        const orig = d.carta.projecoes[Number(tr.dataset.proj)] || {};
        return { indicador: campo('indicador'), ano: campo('ano'), valor: fmt.lerNumero(campo('valor')), citacao: orig.citacao || '' };
      });
      raiz.querySelectorAll('.bw-confirma-nova').forEach((i) => { if (i.checked && !i.disabled && classes[i.dataset.classe]) classes[i.dataset.classe].confirmar = true; });
      const grades = [...raiz.querySelectorAll('[data-grade]')].map((tr) => {
        const campo = (n) => tr.querySelector(`[data-gcampo="${n}"]`);
        const scores = {};
        for (const l of campo('scores').value.split('\n')) {
          const m = l.match(/^\s*(.+?)\s*[=:]\s*(\d+)\s*$/);
          if (m) scores[m[1]] = Number(m[2]);
        }
        const orig = d.carta.grades?.[Number(tr.dataset.grade)] || {};
        return { nome: campo('nome').value.trim(), evento: campo('evento').value.trim(), data: campo('data').value, scores, confirmada: campo('confirmada').checked, citacoes: orig.citacoes || [] };
      }).filter((g) => g.nome);
      return { classes: Object.values(classes), projecoes, tese: raiz.querySelector('#bw-tese').value, grades };
    };

    const redigir = async (grupo) => {
      emCurso.add(grupo);
      desenhar();
      try {
        await api('POST', 'redigir', { mes, corpo: { grupo } });
        toast(`${lista.grupos[grupo]}: redigido.`, 'ok');
      } catch (e) {
        toast(`${lista.grupos[grupo]}: ${e.message}`, 'erro', 8000);
      } finally {
        emCurso.delete(grupo);
        d = await api('GET', 'carta', { mes });
        desenhar();
      }
    };

    /** Roda o caminho no navegador: cada passo é uma chamada curta ao servidor (limite de 300 s cada). */
    const gerarTudo = async ({ soRedacao = false } = {}) => {
      const grupos = Object.keys(lista.grupos);
      andamento = { rodando: true, etapas: [
        ...(soRedacao ? [] : [{ id: 'pesquisa', rotulo: 'Pesquisa do cenário na web', estado: 'espera' }, { id: 'proposta', rotulo: 'Tese, scores e projeções a partir da transcrição', estado: 'espera' }]),
        ...grupos.map((g) => ({ id: g, rotulo: lista.grupos[g], estado: 'espera' })),
        { id: 'corrigir', rotulo: 'Conferência e correção automática dos números', estado: 'espera' },
      ] };
      const marcar = (id, estado, detalhe = '') => { const e = andamento.etapas.find((x) => x.id === id); if (e) Object.assign(e, { estado, detalhe }); desenhar(); };
      const passo = async (id, fn) => {
        marcar(id, 'rodando');
        try { await fn(); marcar(id, 'ok'); return true; } catch (e) { marcar(id, 'erro', e.message); return false; }
      };
      desenhar();
      if (!soRedacao) {
        if (!(await passo('pesquisa', () => api('POST', 'levantar', { mes })))) toast('A pesquisa falhou; a carta segue só com o painel e a transcrição.', 'alerta', 7000);
        if (!(await passo('proposta', () => api('POST', 'propor', { mes })))) { andamento.rodando = false; d = await api('GET', 'carta', { mes }); desenhar(); return; }
      }
      // Orçamento antes de soltar as partes: elas saem juntas e cada uma só confere o gasto que já existia.
      d = await api('GET', 'carta', { mes });
      // Scores sem confirmação (na primeira edição com Fundos Imobiliários, o score da classe só vale com
      // toque humano, decisão D11): a redação espera. Sem isto, cada parte voltaria 409.
      if (!d.carta.grade?.confirmada) {
        andamento.etapas.filter((e) => e.estado === 'espera').forEach((e) => { e.estado = 'erro'; e.detalhe = 'não iniciada: confirme os scores antes'; });
        andamento.rodando = false;
        desenhar();
        toast(d.fiiPendente
          ? 'O score de Fundos Imobiliários é novo nesta edição e só vale confirmado na tela. Confirme a linha em "Ajustar" e use "Refazer só a redação". Nada foi redigido.'
          : 'Os scores não ficaram confirmados. Confira em "Ajustar" e use "Refazer só a redação". Nada foi redigido.', 'alerta', 12000);
        return;
      }
      // A seção especial só existe quando a pauta do mês a pede.
      if (!d.carta.pauta?.especial) {
        const k = grupos.indexOf('especial');
        if (k >= 0) { grupos.splice(k, 1); andamento.etapas = andamento.etapas.filter((e) => e.id !== 'especial'); desenhar(); }
      }
      const previsto = (d.custoTotal || 0) + grupos.length * (d.previsaoUsd?.redacao || 0.9);
      if (previsto > (d.tetoUsd || 5)) {
        andamento.etapas.filter((e) => e.estado === 'espera').forEach((e) => { e.estado = 'erro'; e.detalhe = 'não iniciada: passaria do teto da edição'; });
        andamento.rodando = false;
        desenhar();
        toast(`A redação pode custar até US$ ${fmt.numero(previsto - (d.custoTotal || 0), 2)} e a edição já gastou US$ ${fmt.numero(d.custoTotal || 0, 2)}: passaria do teto de US$ ${fmt.numero(d.tetoUsd || 5, 2)}. Nada foi chamado.`, 'erro', 10000);
        return;
      }
      const redigirParte = (g) => passo(g, () => api('POST', 'redigir', { mes, corpo: { grupo: g } }));
      if (soRedacao) {
        // Sem a proposta antes, o cache pode ter expirado: a primeira parte termina (e grava o cache)
        // antes das outras saírem, senão cada uma regrava os mesmos 124 mil tokens.
        await redigirParte(grupos[0]);
        await Promise.all(grupos.slice(1).map(redigirParte));
      } else {
        // A proposta acabou de gravar o cache com o mesmo bloco de insumos: as seis só leem.
        await Promise.all(grupos.map(redigirParte));
      }
      await passo('corrigir', async () => {
        const r = await api('POST', 'corrigir', { mes });
        marcar('corrigir', 'ok', r.corrigidos || r.removidos ? `${r.corrigidos} trecho(s) reescrito(s), ${r.removidos} frase(s) sem fonte retirada(s)` : 'nada a corrigir');
      });
      andamento.rodando = false;
      d = await api('GET', 'carta', { mes });
      desenhar();
      passo = 'revisar';
      desenhar();
      toast(`Carta gerada. Custo desta edição: US$ ${fmt.numero(d.custoTotal || 0, 2)}.`, 'ok', 8000);
    };

    delegar(raiz, 'change', '[name="bw-tese-opcao"]', (ev, el) => {
      raiz.querySelector('#bw-tese').value = d.carta.grade.proposta.teses[Number(el.value)].tese;
    });

    delegar(raiz, 'click', '[data-passo]', (_e, el) => { passo = el.dataset.passo; desenhar(); for (let e = raiz; e; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0; });

    delegar(raiz, 'change', '#bw-edicao', (ev, el) => {
      location.hash = el.value ? `#/bw-carta/${el.value}` : '#/bw-carta';
    });

    delegar(raiz, 'change', '[data-bw-revisado]', (ev, el) => executar('Revisão', async () => {
      const r = await api('PUT', 'revisados', { mes, corpo: { versao: d.versao, revisados: { [el.dataset.bwRevisado]: el.checked } } });
      d.versao = r.versao;
      d = await api('GET', 'carta', { mes });
      desenhar();
    }));

    delegar(raiz, 'click', '[data-bw]', (ev, el) => {
      const acao = el.dataset.bw;
      if (acao === 'nova') {
        const proximo = (() => { const h = new Date(); return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}`; })();
        const publicadas = (lista?.cartas || []).filter((c) => c.status === 'publicada');
        abrirModal({
          titulo: 'Nova Carta Macro',
          corpo: `<div class="campo"><label for="bw-n-mes">Mês da edição</label><input id="bw-n-mes" class="entrada" type="month" value="${proximo}"></div>
            <div class="campo"><label for="bw-n-comite">Data do comitê</label><input id="bw-n-comite" class="entrada" type="date"></div>
            <div class="campo"><label for="bw-n-ant">Carta anterior</label><select id="bw-n-ant" class="entrada">${publicadas.map((c) => `<option value="${c.mes}">${nomeDoMes(c.mes)}</option>`).join('')}<option value="">Nenhuma</option></select></div>
            <p class="mudo-2">O painel macro de hoje é fotografado na criação. Dá para fotografar de novo depois.</p>`,
          pe: '<button class="btn btn-fantasma" data-fechar>Cancelar</button><button class="btn btn-primario" id="bw-n-ok">Criar</button>',
          aoMontar: (m) => fecharPeloRodape(m) || m.querySelector('#bw-n-ok').addEventListener('click', () => executar('Nova carta', async () => {
            const novo = m.querySelector('#bw-n-mes').value;
            await api('POST', 'criar', { corpo: { mes: novo, comite: m.querySelector('#bw-n-comite').value || null, anteriorMes: m.querySelector('#bw-n-ant').value || null } });
            fecharModal();
            location.hash = `#/bw-carta/${novo}`;
          })),
        });
        return;
      }
      if (acao === 'editar-pauta') {
        const pt = d.carta.pauta || { secoes: [], especial: null };
        const linhas = (lista) => (lista || []).map(linhaDaPauta).join('\n');
        const e = pt.especial;
        abrirModal({
          titulo: 'Estrutura desta edição',
          corpo: `<p class="mudo-2">Uma subseção por linha: <code>Título | foco | gráficos</code>. Gráfico é opcional: ids separados por <code>+</code> para comparar em base 100, janela <code>3m</code>, <code>6m</code> ou <code>12m</code>, vários separados por <code>;</code>. Depois de salvar, refaça a redação.</p>
            <details><summary class="mudo-2">Séries disponíveis</summary><small class="mudo-2">${Object.entries(SERIES).map(([id, x]) => `<code>${id}</code> ${esc(x.rotulo)}`).join(' · ')}</small></details>
            ${Object.entries(NOME_SECAO).map(([id, nome]) => `<div class="campo"><label>${esc(nome)}</label><textarea class="entrada bw-area mono" rows="3" data-pauta="${id}">${esc(linhas((pt.secoes || []).find((x) => x.secao === id)?.subsecoes))}</textarea></div>`).join('')}
            <label class="bw-check"><input type="checkbox" id="bw-p-tem" ${e ? 'checked' : ''}> Seção especial neste mês</label>
            <div class="campo"><label>Título da seção especial</label><input class="entrada" id="bw-p-tit" value="${esc(e?.titulo || '')}"></div>
            <div class="campo"><label>Rótulo curto</label><input class="entrada" id="bw-p-sob" value="${esc(e?.sobretitulo || '')}"></div>
            <div class="campo"><label>Por que tem seção própria</label><textarea class="entrada bw-area" rows="2" id="bw-p-pq">${esc(e?.porque || '')}</textarea></div>
            <div class="campo"><label>Subseções da especial</label><textarea class="entrada bw-area mono" rows="3" id="bw-p-sub">${esc(linhas(e?.subsecoes))}</textarea></div>`,
          pe: '<button class="btn btn-fantasma" data-fechar>Cancelar</button><button class="btn btn-primario" id="bw-p-ok">Salvar estrutura</button>',
          aoMontar: (m) => fecharPeloRodape(m) || m.querySelector('#bw-p-ok').addEventListener('click', () => executar('Estrutura', async () => {
            const ler = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean).map(lerLinhaDaPauta);
            const secoes = [...m.querySelectorAll('[data-pauta]')].map((t) => ({ secao: t.dataset.pauta, subsecoes: ler(t.value) }));
            const especial = m.querySelector('#bw-p-tem').checked ? { titulo: m.querySelector('#bw-p-tit').value, sobretitulo: m.querySelector('#bw-p-sob').value, porque: m.querySelector('#bw-p-pq').value, subsecoes: ler(m.querySelector('#bw-p-sub').value) } : null;
            // Título de gráfico não é editado aqui: o que já existia é mantido pela posição.
            const antigos = new Map([...(pt.secoes || []).flatMap((x) => x.subsecoes), ...(e?.subsecoes || [])].map((x) => [x.titulo, x]));
            for (const sb of [...secoes.flatMap((x) => x.subsecoes), ...(especial?.subsecoes || [])]) sb.graficos.forEach((g, i) => { g.titulo = antigos.get(sb.titulo)?.graficos?.[i]?.titulo || ''; });
            const r = await api('PUT', 'pauta', { mes, corpo: { versao: d.versao, pauta: { leitura: pt.leitura || '', secoes, especial } } });
            d.versao = r.versao;
            fecharModal();
            toast('Estrutura salva. Refaça a redação para o texto seguir a estrutura nova.', 'ok', 7000);
            await carregar();
          })),
        });
        return;
      }
      if (acao === 'importar') {
        abrirModal({
          titulo: 'Importar carta publicada',
          corpo: `<p>O PDF vira texto (o molde da próxima edição) e os scores e a alocação dele são extraídos para conferência. Leva de um a três minutos.</p>
            <div class="campo"><label for="bw-i-mes">Mês da edição do PDF</label><input id="bw-i-mes" class="entrada" type="month"></div>`,
          pe: '<button class="btn btn-fantasma" data-fechar>Cancelar</button><button class="btn btn-primario" id="bw-i-ok">Escolher PDF</button>',
          aoMontar: (m) => fecharPeloRodape(m) || m.querySelector('#bw-i-ok').addEventListener('click', () => executar('Importação', async () => {
            const alvoMes = m.querySelector('#bw-i-mes').value;
            if (!alvoMes) throw new Error('Informe o mês.');
            const arq = await lerArquivoBase64('.pdf');
            if (!arq) return;
            m.querySelector('#bw-i-ok').disabled = true;
            m.querySelector('#bw-i-ok').textContent = 'Importando…';
            const r = await api('POST', 'importar', { corpo: { mes: alvoMes, nome: arq.nome, pdfBase64: arq.base64 } });
            fecharModal();
            toast(r.aviso || 'Importada.', 'ok', 7000);
            location.hash = `#/bw-carta/${alvoMes}`;
          })),
        });
        return;
      }
      if (!d) return;
      const v = () => d.versao;
      const recarregar = async () => { d = await api('GET', 'carta', { mes }); desenhar(); };
      if (acao === 'painel') executar('Painel', async () => { const r = await api('PUT', 'painel', { mes, corpo: { versao: v() } }); toast(`Painel fotografado: dados até ${dt(r.referencia)}.`, 'ok'); await recarregar(); });
      if (acao === 'transcricao') executar('Transcrição', async () => {
        const arq = await lerArquivoBase64('.docx,.txt');
        if (!arq) return;
        const r = await api('PUT', 'transcricao', { mes, corpo: { versao: v(), nome: arq.nome, base64: arq.base64 } });
        toast(`Transcrição recebida: ${fmt.numero(r.caracteres, 0)} caracteres.`, 'ok');
        await recarregar();
      });
      if (acao === 'notas') executar('Notas', async () => { await api('PUT', 'notas', { mes, corpo: { versao: v(), notas: raiz.querySelector('#bw-notas').value, comite: raiz.querySelector('#bw-comite').value } }); toast('Notas salvas.', 'ok'); await recarregar(); });
      if (acao === 'gerar-tudo') {
        if (Object.keys(d.grupos).length) {
          confirmar('Gerar tudo de novo refaz a pesquisa, a proposta e a redação, e custa de novo (cerca de US$ 2). Para mudar só o texto depois de ajustar scores, use "Refazer só a redação".', { textoOk: 'Gerar de novo', perigo: false }).then((sim) => { if (sim) gerarTudo(); });
        } else gerarTudo();
        return;
      }
      if (acao === 'refazer-redacao') { gerarTudo({ soRedacao: true }); return; }
      if (acao === 'levantar') executar('Pesquisa', async () => {
        el.disabled = true; el.textContent = 'Pesquisando…';
        const r = await api('POST', 'levantar', { mes });
        toast(`Pesquisa pronta: ${r.fatos} fatos com fonte, ${r.buscas} buscas. Confira e confirme.`, 'ok', 7000);
        await recarregar();
      });
      if (acao === 'confirmar-pesquisa') executar('Pesquisa', async () => {
        const confirmados = [...raiz.querySelectorAll('[data-fato]')].filter((i) => i.checked).map((i) => Number(i.dataset.fato));
        await api('PUT', 'pesquisa', { mes, corpo: { versao: v(), confirmados } });
        toast(`${confirmados.length} fato(s) confirmado(s) como fonte da carta.`, 'ok');
        await recarregar();
      });
      if (acao === 'propor') executar('Proposta', async () => {
        el.disabled = true; el.textContent = 'Lendo a transcrição…';
        await api('POST', 'propor', { mes });
        toast('Proposta pronta. Confira cada score antes de confirmar.', 'ok', 6000);
        await recarregar();
      });
      if (acao === 'mais-projecao') { d.carta.projecoes = [...(d.carta.projecoes || []), { indicador: '', ano: '', valor: null, citacao: '' }]; desenhar(); }
      if (acao === 'mais-grade') { d.carta.grades = [...(d.carta.grades || []), { nome: '', evento: '', data: '', scores: {}, confirmada: false }]; desenhar(); }
      if (acao === 'grade-status') executar('Resultado da grade', async () => {
        const caixa = raiz.querySelector(`[data-resultado="${CSS.escape(el.dataset.nome)}"]`);
        const fonte = caixa.querySelector('[data-rcampo="fonte"]').value.trim();
        if (!fonte) throw new Error('Diga a fonte do resultado, em uma linha.');
        await api('PUT', 'grade-status', { mes, corpo: { versao: v(), nome: el.dataset.nome, status: caixa.querySelector('[data-rcampo="status"]').value, fonte } });
        toast(d.carta.status === 'publicada' ? 'Resultado registrado. O Context Pack foi refeito; o texto da carta não muda.' : 'Resultado registrado. Ele entra no Context Pack quando a carta for publicada.', 'ok');
        await recarregar();
      });
      if (acao === 'decidir') executar('Decisões', async () => {
        const { classes, projecoes, tese, grades } = coletarDecisoes();
        const confirmar = raiz.querySelector('#bw-conf-grade').checked;
        if (confirmar && !tese.trim()) throw new Error('Escolha ou escreva a tese do mês antes de aprovar.');
        await api('PUT', 'decisoes', { mes, corpo: { versao: v(), classes, projecoes, tese, confirmarGrade: confirmar, grades } });
        toast('Ajustes salvos. A alocação foi recalculada pelo motor; refazendo a redação.', 'ok');
        await recarregar();
        // Com texto, ou com a proposta pronta e a redação ainda por fazer (parada na confirmação do FII): só a redação.
        if (confirmar && (Object.keys(d.grupos).length || d.carta.grade?.proposta)) { gerarTudo({ soRedacao: true }); return; }
        await recarregar();
      });
      if (acao === 'redigir') redigir(el.dataset.grupo);
      if (acao === 'redigir-tudo') {
        const grupos = Object.keys(lista.grupos);
        // O primeiro grava o cache dos insumos; os outros saem logo depois e o reaproveitam.
        redigir(grupos[0]);
        setTimeout(() => grupos.slice(1).forEach(redigir), 8000);
      }
      if (acao === 'corrigir') executar('Correção', async () => {
        el.disabled = true; el.textContent = 'Corrigindo…';
        const r = await api('POST', 'corrigir', { mes });
        toast(`${r.corrigidos} trecho(s) reescrito(s) com fonte ou sem o dado, ${r.removidos} frase(s) sem fonte retirada(s).`, 'ok', 8000);
        await recarregar();
      });
      if (acao === 'editar-de') { editando = el.dataset.secao; desenhar(); raiz.querySelector('.bw-doc-secao.editando')?.scrollIntoView({ block: 'start' }); return; }
      if (acao === 'editar-secao') { editando = el.closest('[data-secao]').dataset.secao; desenhar(); raiz.querySelector('.bw-doc-secao.editando')?.scrollIntoView({ block: 'start' }); }
      if (acao === 'cancelar-edicao') { editando = null; desenhar(); }
      if (acao === 'salvar-secao') executar('Edição', async () => {
        const art = el.closest('[data-secao]');
        const grupo = art.dataset.grupo;
        const g = d.grupos[grupo];
        const secoes = g.secoes.map((s) => {
          if (s.id !== art.dataset.secao) return s;
          const blocos = s.blocos.map((b, i) => ({ ...b, titulo: art.querySelector(`[data-ed-bloco="${i}"][data-ed-campo="titulo"]`)?.value ?? b.titulo, texto: art.querySelector(`[data-ed-bloco="${i}"][data-ed-campo="texto"]`).value }));
          return { ...s, titulo: art.querySelector('[data-ed="titulo"]').value, manchete: art.querySelector('[data-ed="manchete"]').value, blocos };
        });
        await api('PUT', 'grupo', { mes, corpo: { grupo, versao: g.versao, secoes } });
        editando = null;
        await recarregar();
      });
      if (acao === 'declarar') {
        const secao = el.dataset.secao;
        const trecho = el.dataset.trecho;
        const grupo = Object.keys(d.grupos).find((g) => d.grupos[g].secoes?.some((s) => s.id === secao));
        abrirModal({
          titulo: `Origem de ${trecho}`,
          corpo: `<div class="campo"><label for="bw-d-or">Origem</label><select id="bw-d-or" class="entrada">${Object.entries(ORIGENS).map(([k, r]) => `<option value="${k}">${esc(r)}</option>`).join('')}</select></div>
            <div class="campo"><label for="bw-d-ref">Id (painel ou comitê)</label><input id="bw-d-ref" class="entrada mono" placeholder="td.ipca2032@2026-10-30 ou score.RF Pré"></div>
            <div class="campo"><label for="bw-d-conta">Conta (ids entre chaves)</label><input id="bw-d-conta" class="entrada mono" placeholder="({a} - {b}) * 100"></div>
            <div class="campo"><label for="bw-d-cit">Trecho literal</label><textarea id="bw-d-cit" class="entrada bw-area" rows="3"></textarea></div>
            <p class="mudo-2">A declaração é conferida como as do modelo: se não bater, o número continua bloqueado.</p>`,
          pe: '<button class="btn btn-fantasma" data-fechar>Cancelar</button><button class="btn btn-primario" id="bw-d-ok">Declarar</button>',
          aoMontar: (m) => fecharPeloRodape(m) || m.querySelector('#bw-d-ok').addEventListener('click', () => executar('Declaração', async () => {
            const g = d.grupos[grupo];
            const nova = { trecho, origem: m.querySelector('#bw-d-or').value, ref: m.querySelector('#bw-d-ref').value.trim(), conta: m.querySelector('#bw-d-conta').value.trim(), citacao: m.querySelector('#bw-d-cit').value.trim(), manual: true };
            // A declaração nova vem primeiro: é ela que o verificador tenta antes.
            await api('PUT', 'grupo', { mes, corpo: { grupo, versao: g.versao, numeros: [nova, ...(g.numeros || [])] } });
            fecharModal();
            await recarregar();
          })),
        });
      }
      if (acao === 'publicar') executar('Publicação', async () => {
        if (!(await confirmar(`Publicar a carta de ${nomeDoMes(mes)}? Depois disso ela não muda e vira a carta anterior da próxima.`, { textoOk: 'Publicar', perigo: false }))) return;
        await api('POST', 'publicar', { mes, corpo: { versao: v() } });
        toast('Carta publicada.', 'ok');
        await recarregar();
      });
      if (acao === 'pdf') {
        if (!Object.keys(d.grupos).length) { toast('Gere a carta antes de baixar.', 'alerta'); return; }
        imprimirPaginas({ classe: 'bwd-folha', html: documentoDaCarta({ ...d.carta, definicoes: d.definicoes }, d.grupos, GRUPOS_NA_ORDEM, { semCaixasDeMargem: navegadorSemCaixasDeMargem() }), page: 'A4', margem: '19mm 15mm 17mm', dentroDaPagina: rodapeDaCarta(d.carta), depoisDaPagina: `${paginasNomeadas(d.carta)} ${PAGINA_ESCURA}`, titulo: `Carta Macro Brazil Wealth - ${nomeDoMes(mes)}` });
        return;
      }
      if (acao === 'contexto') executar('Context Pack', async () => {
        const r = await api('GET', 'contexto', { mes });
        baixarArquivo('macro-vigente.md', r.markdown, 'text/markdown');
        if (r.falhas?.length) toast(`Context Pack com pendência: ${r.falhas.join('; ')}.`, 'erro', 8000);
      });
      if (acao === 'markdown') executar('Texto', async () => {
        const r = await api('GET', 'markdown', { mes });
        baixarArquivo(`Carta Macro ${nomeDoMes(mes)}.md`, r.markdown, 'text/markdown');
      });
    });

    raiz.innerHTML = '<div class="cartao esqueleto" style="height:320px"></div>';
    const limparAssistente = ganchosDoAssistente({ versao: () => d?.versao, aoAplicar: () => carregar() });
    try {
      await carregar();
    } catch (e) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Carta Macro indisponível', texto: e.message })}</div>`;
    }
    return limparAssistente;
  },
};
