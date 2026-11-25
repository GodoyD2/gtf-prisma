// Tela de Trade Ideas: disponível para todos os usuários com login.
//
// Diferente das outras telas, esta não usa o `store`: as ideias moram numa
// linha própria do Supabase. O servidor confere o login em /api/trade-ideas
// tanto para leitura quanto para gravação.
//
// A tela é lista, editor e pré-visualização do documento. O documento em si sai
// do `trade-ideas.js`, o mesmo que o PDF imprime: a tela nunca mostra um número
// que o PDF não mostre.

import * as api from '../api.js';
import * as fmt from '../fmt.js';
import { graficoTempo, barras, rosca } from '../charts.js';
import { cabecalho } from '../auth.js';
import {
  montarTradeIdea, paginasDaTradeIdea, numerosDaPerna, situacaoDaPerna,
  quandoTocou, retornoNoPreco, ROTULO_ESTADO,
  itemDoPlacar, resumoDoPlacar, paginasDoPlacar, leituraDoPlacar,
  notaDoAcumulado, serieDiariaDoAcumulado, ajustarTextosDoDocumento,
} from '../trade-ideas.js';
import { esc } from '../relatorio.js';
import { abrirModal, fecharModal, toast } from '../ui.js';
import { prepararNavegador, imprimirPaginas } from '../impressao.js';

const VAZIO = { versao: 1, ideias: [] };
/** A tela montada pede os avisos de novo depois de cada gravação. */
let aoGravar = null;

/** Uma operação nova, já com as pernas do tipo escolhido. */
function ideiaNova(tipo = 'longshort') {
  const hoje = new Date().toISOString().slice(0, 10);
  const perna = (lado) => ({ ticker: '', nome: '', lado, entrada: null, alvo1: null, alvo2: null, stop: null, historico: '' });
  return {
    id: `ti-${Date.now().toString(36)}`,
    data: hoje,
    tipo,
    perfil: 'Agressivo',
    analista: 'Eduardo Augusto Stumpp Curvo, CNPI',
    racional: '',
    pernas: tipo === 'longshort' ? [perna('compra'), perna('venda')] : [perna(tipo === 'short' ? 'venda' : 'compra')],
  };
}

/*
 * `Number(null)` é 0 e `Number.isFinite(0)` é true: campo vazio viraria preço
 * zero, e um stop de R$ 0,00 passa despercebido até alguém executar. É a mesma
 * armadilha que já zerou carteira inteira no store.
 */
const numeroOuNulo = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

async function carregarIdeias() {
  const resposta = await fetch('/api/trade-ideas', { headers: await cabecalho() });
  if (resposta.status === 403) return { erro: 'Esta área é restrita.', base: VAZIO };
  if (!resposta.ok) return { erro: `Não consegui ler as trade ideas (HTTP ${resposta.status}).`, base: VAZIO };
  const corpo = await resposta.json();
  return { base: { versao: 1, ideias: Array.isArray(corpo.ideias) ? corpo.ideias : [] } };
}

async function gravarIdeias(base) {
  aoGravar?.();
  const resposta = await fetch('/api/trade-ideas', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(await cabecalho()) },
    body: JSON.stringify(base),
  });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
}

export default {
  precisaCarteira: false,

  titulo: () => '<h1>Trade Ideas</h1><p class="sub">Operações recomendadas</p>',

  acoes: () => '<button class="btn" data-acao="apresentar">Apresentar</button><button class="btn btn-primario" data-acao="nova">Nova operação</button>',

  async montar(raiz, ctx, estado) {
    raiz.innerHTML = '<div class="vazio"><p>Carregando as operações...</p></div>';

    const { base, erro } = await carregarIdeias();
    if (erro) {
      raiz.innerHTML = `<div class="vazio"><p>${erro}</p></div>`;
      return () => {};
    }

    let series = {};
    let editando = null;   // objeto da ideia em edição, ou null na lista
    let ordemHistorico = 'recentes';

    /*
     * Avisos automáticos (api/_trade-avisos.js): o que o Prisma avisou de cada operação e se foi ao Slack.
     * A tela só mostra o registro; quem compara e envia é o servidor, na gravação e nas rodadas de preço.
     */
    let avisos = null;
    let avisosVelhos = true;
    aoGravar = () => { avisosVelhos = true; };
    const TIPO_DO_AVISO = { entrada: 'Entrada', perna: 'Saída de uma ponta', ajuste: 'Resultado atualizado', correcao: 'Correção', reaberta: 'Reaberta pela mesa', niveis: 'Níveis alterados', removida: 'Removida' };
    const ENVIO_DO_AVISO = { enviado: 'Enviado', pendente: 'Na fila', falhou: 'Falhou, tenta de novo', desligado: 'Só registrado', expirado: 'Não enviado' };
    const quandoDoAviso = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

    async function carregarAvisos() {
      avisosVelhos = false;
      try {
        const r = await fetch('/api/trade-ideas?avisos=1', { headers: await cabecalho() });
        avisos = r.ok ? await r.json() : { erro: true };
      } catch { avisos = { erro: true }; }
      desenharAvisos();
    }

    function desenharAvisos() {
      const alvo = raiz.querySelector('#ti-avisos');
      if (!alvo) return;
      const estado = raiz.querySelector('#ti-avisos-estado');
      if (!avisos) { alvo.innerHTML = '<div class="vazio" style="padding:28px"><p>Carregando os avisos...</p></div>'; return; }
      if (avisos.erro) { alvo.innerHTML = '<div class="vazio" style="padding:28px"><p>Não consegui ler os avisos.</p></div>'; return; }
      if (estado) {
        estado.textContent = `Slack ${avisos.slack === 'ligado' ? 'ligado' : 'desligado'}${avisos.conferidoEm ? ` · conferido em ${quandoDoAviso(avisos.conferidoEm)}` : ''}`;
      }
      if (!avisos.avisos?.length) {
        alvo.innerHTML = `<div class="vazio" style="padding:28px"><p>${avisos.desde ? 'Nenhum aviso ainda. Entrada, stop, alvos e encerramento de cada operação aparecem aqui.' : 'O acompanhamento automático ainda não fez a primeira conferência.'}</p></div>`;
        return;
      }
      alvo.innerHTML = `<div class="tabela-envolve"><table class="tabela ti-tabela sem-cartoes">
        <thead><tr><th class="esq">Quando</th><th class="esq">Aviso</th><th class="esq">Operação</th><th>Resultado</th><th class="esq">Slack</th></tr></thead>
        <tbody>${avisos.avisos.map((a) => `<tr title="${esc(String(a.texto || '').replace(/[*_]/g, ''))}">
          <td class="esq n">${quandoDoAviso(a.em)}</td>
          <td class="esq"><span class="ti-desfecho ${(a.tipo === 'encerrada' && a.rotulo !== 'Operação encerrada') || a.tipo === 'perna' ? esc(a.estado || '') : ''}">${esc(a.rotulo || TIPO_DO_AVISO[a.tipo] || (a.tipo === 'encerrada' ? ROTULO_ESTADO[a.estado] : '') || a.tipo)}</span>${a.preliminar ? ' <span class="ti-aviso-nota">último negócio do dia</span>' : ''}</td>
          <td class="esq">${esc(a.operacao || '')}</td>
          <td class="n ${Number.isFinite(a.valor) ? (a.valor >= 0 ? 'alta' : 'baixa') : ''}">${Number.isFinite(a.valor) ? fmt.pct(a.valor, 1) : '–'}</td>
          <td class="esq ti-aviso-envio ${esc(a.envio || '')}">${ENVIO_DO_AVISO[a.envio] || '–'}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
    }

    /** Busca a série de preço de todos os papéis citados, uma vez só. */
    async function carregarSeries() {
      const tickers = [...new Set(base.ideias.flatMap((i) => (i.pernas || []).map((p) => p.ticker).filter(Boolean)))];
      if (!tickers.length) return;
      try {
        series = { ...series, ...(await api.historico(tickers)).series };
      } catch {
        // Sem série o documento sai sem gráfico e sem acompanhamento, e a tela
        // diz isso na página do ativo. Melhor que não abrir.
      }
    }

    await carregarSeries();

    // ------------------------------------------------------------- lista

    /*
     * Um resumo por operação, no formato que a tela precisa.
     *
     * Montar a ideia inteira várias vezes por desenho (uma para o cartão, outra
     * para o placar, outra para cada gráfico) refazia o acompanhamento de vinte
     * operações quatro vezes. Aqui roda uma vez só e todo mundo lê daqui.
     */
    function resumir() {
      // O estado da operação inteira vem do modelo, o mesmo que o PDF de resultados lê.
      return base.ideias.map((i) => {
        const d = montarTradeIdea(i, series);
        return { id: i.id, d, ...itemDoPlacar(d) };
      }).sort((a, b) => String(b.d.data).localeCompare(String(a.d.data)));
    }

    /** Coluna de ativo: no long e short as duas pontas empilham com o lado. */
    const celulaAtivo = (d) => (d.ehLongShort
      ? d.pernas.map((p) => `<span class="ti-perna-linha"><i class="ti-lado ${p.numeros.compra ? 'c' : 'v'}">${p.numeros.compra ? 'L' : 'S'}</i>${esc(p.ticker)}</span>`).join('')
      : `<span class="ti-perna-linha"><i class="ti-lado ${d.pernas[0]?.numeros.compra ? 'c' : 'v'}">${d.pernas[0]?.numeros.compra ? 'C' : 'V'}</i>${esc(d.pernas[0]?.ticker || '')}</span>`);

    const num = (v, casas = 2) => (Number.isFinite(v) ? fmt.numero(v, casas) : '–');

    // -------------------------------------------------------- tabela aberta

    function tabelaAbertas(linhas) {
      if (!linhas.length) return '<div class="vazio" style="padding:28px"><p>Nenhuma operação em aberto.</p></div>';
      return `<div class="tabela-envolve"><table class="tabela ti-tabela">
        <thead><tr>
          <th>Data</th><th class="esq">Ativo</th><th>Entrada</th><th>Stop</th>
          <th>Alvo 1</th><th>Alvo 2</th><th>R/R</th><th>Situação</th><th class="esq">Desfecho</th>
        </tr></thead>
        <tbody>${linhas.map((linha) => {
          const { id, d, valor } = linha;
          const p = d.pernas[0];
          return `<tr data-abrir="${id}">
            <td>${fmt.data(d.data)}</td>
            <td class="ti-ativos">${celulaAtivo(d)}</td>
            <td class="n">${num(p?.entrada)}</td>
            <td class="n baixa">${num(p?.stop)}</td>
            <td class="n alta">${num(p?.alvo1)}</td>
            <td class="n alta">${num(p?.alvo2)}</td>
            <td class="n">${Number.isFinite(p?.numeros.payoff) ? `${num(p.numeros.payoff)}:1` : '–'}</td>
            <td class="n ${valor === null ? '' : valor >= 0 ? 'alta' : 'baixa'}">${valor === null ? 'sem pregão' : fmt.pct(valor, 1)}</td>
            <td class="esq">${acoesDaLinha(linha)}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>`;
    }

    // ----------------------------------------------------- tabela histórico

    function tabelaHistorico(linhas) {
      if (!linhas.length) return '<div class="vazio" style="padding:28px"><p>Nenhuma operação encerrada.</p></div>';
      return `<div class="tabela-envolve"><table class="tabela ti-tabela">
        <thead><tr>
          <th>Entrada</th><th class="esq">Saída</th><th class="esq">Ativo</th><th class="esq">Desfecho</th><th>Pregões</th><th>Resultado</th><th class="esq"></th>
        </tr></thead>
        <tbody>${linhas.map((linha) => { const { id, d, estado, valor, saida, dias } = linha; return `<tr data-abrir="${id}">
          <td>${fmt.data(d.data)}</td>
          <td class="esq">${saida ? fmt.data(saida) : '–'}</td>
          <td class="ti-ativos">${celulaAtivo(d)}</td>
          <td class="esq"><span class="ti-desfecho ${estado}">${ROTULO_ESTADO[estado] || '–'}</span></td>
          <td class="n">${dias ?? '–'}</td>
          <td class="n ${valor === null ? '' : valor >= 0 ? 'alta' : 'baixa'}">${valor === null ? '–' : fmt.pct(valor, 1)}</td>
          <td class="esq">${acoesDaLinha(linha)}</td>
        </tr>`; }).join('')}</tbody>
      </table></div>`;
    }

    // ------------------------------------------------------- marcar à mão

    const HOJE = () => new Date().toISOString().slice(0, 10);

    /**
     * Fecha a operação num nível planejado (stop, alvo 1 ou alvo 2).
     *
     * O preço registrado é o do NÍVEL, não o fechamento do pregão que o
     * disparou: clicar em "Stop" afirma que o stop foi executado, e ele executa
     * no preço da ordem. A data vem do pregão em que a série tocou o nível; se
     * nunca tocou, é a de hoje, porque aí a saída foi decisão e não gatilho.
     */
    async function marcarNivel(id, motivo) {
      const ideia = base.ideias.find((x) => x.id === id);
      if (!ideia) return;
      const campo = { stop: 'stop', alvo1: 'alvo1', alvo2: 'alvo2' }[motivo];

      for (const perna of ideia.pernas) {
        const nivel = perna[campo];
        if (!Number.isFinite(nivel)) {
          toast(`${perna.ticker} não tem ${motivo === 'stop' ? 'stop' : 'esse alvo'} cadastrado.`, 'aviso');
          return;
        }
        const comData = { ...perna, data: ideia.data };
        perna.fechamento = {
          dt: quandoTocou(comData, series[perna.ticker], nivel) || HOJE(),
          motivo,
          preco: nivel,
          retorno: retornoNoPreco(comData, nivel),
        };
        delete perna.manterAberta;
      }
      delete ideia.resultado;
      await persistir(`Operação marcada como ${ROTULO_ESTADO[motivo].toLowerCase()}.`);
    }

    /** Devolve a operação ao estado aberto, ignorando o nível que a série viu. */
    async function reabrir(id) {
      const ideia = base.ideias.find((x) => x.id === id);
      if (!ideia) return;
      for (const perna of ideia.pernas) {
        delete perna.fechamento;
        perna.manterAberta = true;
      }
      delete ideia.resultado;
      await persistir('Operação reaberta. O acompanhamento automático fica suspenso nela.');
    }

    /** Volta a deixar a série decidir o desfecho desta operação. */
    async function automatico(id) {
      const ideia = base.ideias.find((x) => x.id === id);
      if (!ideia) return;
      for (const perna of ideia.pernas) {
        delete perna.fechamento;
        delete perna.manterAberta;
      }
      delete ideia.resultado;
      await persistir('Acompanhamento automático religado.');
    }

    /**
     * Encerramento fora do plano: a mesa saiu por decisão.
     *
     * Aceita preço de saída OU resultado em porcentagem, porque nem toda
     * operação do histórico tem preço de entrada registrado, e nesses casos só o
     * resultado é conhecido. Num long e short o número é do conjunto e fica no
     * nível da operação: repartir entre as pontas inventaria dois resultados.
     */
    function abrirManual(id) {
      const ideia = base.ideias.find((x) => x.id === id);
      if (!ideia) return;
      const d = montarTradeIdea(ideia, series);
      const umaPerna = !d.ehLongShort && Number.isFinite(d.pernas[0]?.entrada);

      abrirModal({
        titulo: `Encerrar ${d.titulo}`,
        corpo: `<div class="campo"><label for="m-data">Data da saída</label>
            <input class="entrada" type="date" id="m-data" value="${d.pernas[0]?.situacao?.dt || HOJE()}"></div>
          ${umaPerna ? `<div class="campo"><label for="m-preco">Preço de saída</label>
            <input class="entrada" id="m-preco" inputmode="decimal" placeholder="ex.: ${fmt.numero(d.pernas[0].entrada, 2)}"></div>` : ''}
          <div class="campo"><label for="m-res">Resultado da operação (%)</label>
            <input class="entrada" id="m-res" inputmode="decimal" placeholder="ex.: -3,5"></div>
          <p class="dica-linha">${umaPerna
            ? 'Informe o preço de saída, e o resultado sai dele. Se preferir, informe só o resultado.'
            : 'Num long e short o resultado é o do conjunto das duas pontas.'}</p>`,
        pe: `<button class="btn" data-fechar-modal>Cancelar</button>
             <button class="btn btn-primario" data-confirmar-manual>Encerrar</button>`,
        aoMontar: (fundo) => {
          fundo.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
          fundo.querySelector('[data-confirmar-manual]').addEventListener('click', async () => {
            const dt = fundo.querySelector('#m-data').value || HOJE();
            const preco = umaPerna ? numeroOuNulo(fundo.querySelector('#m-preco').value) : null;
            const pct = numeroOuNulo(fundo.querySelector('#m-res').value);

            if (!Number.isFinite(preco) && !Number.isFinite(pct)) {
              toast('Informe o preço de saída ou o resultado.', 'aviso');
              return;
            }

            for (const perna of ideia.pernas) {
              delete perna.manterAberta;
              perna.fechamento = { dt, motivo: 'manual' };
            }
            if (umaPerna) {
              const comData = { ...ideia.pernas[0], data: ideia.data };
              const retorno = Number.isFinite(preco) ? retornoNoPreco(comData, preco) : pct / 100;
              ideia.pernas[0].fechamento = { dt, motivo: 'manual', preco: preco ?? null, retorno };
              delete ideia.resultado;
            } else {
              // Sem repartir entre as pontas: o total é o que se sabe.
              ideia.resultado = { dt, motivo: 'manual', retorno: pct / 100 };
            }
            fecharModal();
            await persistir('Operação encerrada.');
          });
        },
      });
    }

    async function persistir(mensagem) {
      try {
        await gravarIdeias(base);
        toast(mensagem, 'ok');
      } catch (erro) {
        toast(`Não consegui salvar: ${erro.message}`, 'erro');
      }
      desenharLista();
    }

    /** Botões de desfecho de uma linha. */
    function acoesDaLinha({ id, d, aberta }) {
      const temNivel = (campo) => d.pernas.every((p) => Number.isFinite(p[campo]));
      const marcado = d.pernas.some((p) => p.fechamento || p.manterAberta) || !!d.resultado;
      const b = (acao, rotulo, classe = '') =>
        `<button class="btn btn-p ${classe}" data-op="${acao}" data-id="${id}">${rotulo}</button>`;

      return `<div class="ti-acoes">
        ${aberta ? `
          ${temNivel('stop') ? b('stop', 'Stop', 'ti-b-stop') : ''}
          ${temNivel('alvo1') ? b('alvo1', 'Alvo 1', 'ti-b-alvo') : ''}
          ${temNivel('alvo2') ? b('alvo2', 'Alvo 2', 'ti-b-alvo') : ''}
          ${b('manual', 'Manual')}`
        : `${b('reabrir', 'Reabrir')}${b('manual', 'Ajustar')}`}
        ${marcado ? b('automatico', 'Automático', 'ti-b-auto') : ''}
      </div>`;
    }

    // ------------------------------------------------------------- desenho

    /* Sem resultado apurável vai para o fim nas duas ordens por valor, e não para o meio. */
    function ordenarHistorico(lista) {
      if (ordemHistorico === 'lucro') return [...lista].sort((a, b) => (b.valor ?? -Infinity) - (a.valor ?? -Infinity));
      if (ordemHistorico === 'perda') return [...lista].sort((a, b) => (a.valor ?? Infinity) - (b.valor ?? Infinity));
      return lista;
    }

    function desenharLista() {
      limparGraficos();
      const linhas = resumir();
      if (!linhas.length) {
        raiz.innerHTML = `<div class="cartao"><div class="cartao-corpo"><div class="vazio">
          <p>Nenhuma operação cadastrada.</p>
          <p class="sub">Use "Nova operação" para montar um long e short ou uma ponta só.</p>
        </div></div></div>`;
        return;
      }

      const abertas = linhas.filter((x) => x.aberta);
      // Encerrada sem resultado apurável não entra em estatística nenhuma: ela
      // não diz se o método funcionou, só que a posição saiu.
      const fechadas = linhas.filter((x) => !x.aberta);
      const comValor = fechadas.filter((x) => x.valor !== null);
      const ganhos = comValor.filter((x) => x.valor >= 0);
      const media = comValor.length ? comValor.reduce((a, x) => a + x.valor, 0) / comValor.length : null;
      const soma = comValor.reduce((a, x) => a + x.valor, 0);

      raiz.innerHTML = `
        <div class="ti-placar">
          <div><span>Operações</span><b>${linhas.length}</b><i>${abertas.length} em aberto</i></div>
          <div><span>Taxa de acerto</span><b>${comValor.length ? fmt.pct(ganhos.length / comValor.length, 0, false) : '–'}</b><i>${ganhos.length} de ${comValor.length} encerradas</i></div>
          <div><span>Resultado médio</span><b class="${media >= 0 ? 'alta' : 'baixa'}">${media === null ? '–' : fmt.pct(media, 1)}</b><i>por operação encerrada</i></div>
          <div><span>Soma dos resultados</span><b class="${soma >= 0 ? 'alta' : 'baixa'}">${fmt.pct(soma, 1)}</b><i>sem ponderar por tamanho</i></div>
        </div>

        <div class="ti-graficos">
          <div class="cartao">
            <div class="cartao-cabeca"><h3>Resultado acumulado</h3><span class="rotulo">por data de saída</span></div>
            <div class="cartao-corpo sem-respiro"><div id="g-ti-curva"></div></div>
          </div>
          <div class="cartao">
            <div class="cartao-cabeca"><h3>Desfechos</h3><span class="rotulo">lucro e prejuízo</span></div>
            <div class="cartao-corpo sem-respiro"><div id="g-ti-rosca"></div>
              <div class="legenda" id="legenda-ti-rosca"></div></div>
          </div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Resultado por operação</h3><span class="rotulo">encerradas, da maior perda ao maior ganho</span></div>
          <div class="cartao-corpo sem-respiro"><div id="g-ti-barras"></div></div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Em aberto</h3><span class="rotulo">${abertas.length} ${abertas.length === 1 ? 'operação' : 'operações'}</span></div>
          <div class="cartao-corpo sem-respiro">${tabelaAbertas(abertas)}</div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Histórico</h3>
            <div class="ati-abas">
              <button class="${ordemHistorico === 'recentes' ? 'ativa' : ''}" data-ordem="recentes">Mais recentes</button>
              <button class="${ordemHistorico === 'lucro' ? 'ativa' : ''}" data-ordem="lucro">Maior lucro</button>
              <button class="${ordemHistorico === 'perda' ? 'ativa' : ''}" data-ordem="perda">Maior perda</button>
            </div>
          </div>
          <div class="cartao-corpo sem-respiro">${tabelaHistorico(ordenarHistorico(fechadas))}</div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Avisos automáticos</h3><span class="rotulo" id="ti-avisos-estado"></span></div>
          <div class="cartao-corpo sem-respiro" id="ti-avisos"></div>
        </div>`;

      desenharGraficos(comValor, fechadas);
      desenharAvisos();
      if (avisosVelhos) carregarAvisos();
    }

    // ------------------------------------------------- apresentação ao cliente

    /*
     * A mesma informação do painel, na língua de quem recebe a recomendação.
     *
     * O painel foi feito para operar: botões de desfecho, R/R, "stop acionado",
     * pregões e uma soma de resultados que não quer dizer nada para quem não
     * monta a operação. Aqui fica só o que responde "as recomendações deram
     * dinheiro?": quantas terminaram no lucro, quanto se ganha quando acerta,
     * quanto se perde quando erra, e cada recomendação numa régua só.
     *
     * TODAS as encerradas entram, ordenadas e não filtradas. Mostrar só as que
     * deram certo seria material de venda, não resultado. E o PDF sai do mesmo
     * resumo, para o cliente nunca receber um número que a tela não mostra.
     */
    function desenharApresentacao() {
      limparGraficos();
      const r = resumoDoPlacar(base.ideias.map((i) => montarTradeIdea(i, series)));
      const a = r.acumulado;
      const escala = Math.max(0, ...[...r.ranking, ...r.abertas].map((x) => Math.abs(x.valor ?? 0)));
      const periodo = r.periodo.de ? `${fmt.data(r.periodo.de)} a ${fmt.data(r.periodo.ate)}` : '';
      const pct = (v) => (Number.isFinite(v) ? fmt.pct(v, 1) : '–');

      const linha = (x, posicao) => {
        const lado = (x.valor ?? 0) >= 0 ? 'pos' : 'neg';
        const largura = escala > 0 && Number.isFinite(x.valor) ? Math.min(50, (Math.abs(x.valor) / escala) * 50) : 0;
        const quando = x.aberta ? `desde ${fmt.data(x.data)}` : `${fmt.data(x.data)} a ${x.saida ? fmt.data(x.saida) : '–'}`;
        return `<div class="tp-linha">
          <span class="tp-pos">${posicao ?? ''}</span>
          <span class="tp-op"><b>${esc(x.nome)}</b><i>${quando}${Number.isFinite(x.dias) ? ` · ${x.dias} pregões` : ''}</i></span>
          <span class="tp-desfecho">${esc(x.desfecho)}${x.estimada ? ' *' : ''}</span>
          <span class="tp-barra"><span class="tp-eixo"></span><span class="tp-valor ${lado}" style="width:${largura}%"></span></span>
          <span class="tp-num ${lado}">${pct(x.valor)}</span>
        </div>`;
      };

      raiz.innerHTML = `
        <div class="tp-apresentacao">
          <div class="tp-cabeca">
            <div>
              <span class="tp-eyebrow">Trade Ideas · resultados</span>
              <h2>Recomendações da mesa</h2>
              <p>${periodo}</p>
            </div>
            <div class="tp-botoes">
              <button class="btn" data-acao="voltar">Voltar ao painel</button>
              <button class="btn btn-primario" data-acao="pdf-placar">Salvar em PDF</button>
            </div>
          </div>

          <div class="tp-kpis">
            <div><span>Terminaram no lucro</span><b>${r.taxa === null ? '–' : fmt.pct(r.taxa, 0, false)}</b><i>${r.acertos} de ${r.ranking.length} encerradas</i></div>
            <div><span>Resultado médio</span><b class="${(r.media ?? 0) >= 0 ? 'alta' : 'baixa'}">${pct(r.media)}</b><i>por recomendação encerrada</i></div>
            <div><span>Ganho médio</span><b class="alta">${pct(r.ganhoMedio)}</b><i>quando deu lucro</i></div>
            <div><span>Perda média</span><b class="baixa">${pct(r.perdaMedia)}</b><i>quando deu prejuízo</i></div>
          </div>

          ${a.pontos.length ? `<div class="tp-graficos">
            <div class="cartao">
              <div class="cartao-cabeca"><h3>Acertos</h3><span class="rotulo">${r.ranking.length} encerradas</span></div>
              <div class="cartao-corpo tp-rosca"><div id="g-tp-rosca"></div><div class="legenda" id="legenda-tp-rosca"></div></div>
            </div>
            <div class="cartao">
              <div class="cartao-cabeca"><h3>Lucro acumulado</h3><span class="rotulo">com ${fmt.moeda(a.ticket, true)} em cada recomendação</span></div>
              <div class="cartao-corpo tp-acumulado">
                <b class="${a.total >= 0 ? 'alta' : 'baixa'}">${fmt.sinalMoeda(a.total, true)}</b>
                <div id="g-tp-acumulado"></div>
                <p class="tp-nota">${esc(notaDoAcumulado(r))}</p>
              </div>
            </div>
          </div>` : ''}

          <p class="tp-leitura">${esc(leituraDoPlacar(r))}</p>

          <div class="cartao">
            <div class="cartao-cabeca"><h3>Recomendação por recomendação</h3><span class="rotulo">da maior alta para a maior queda</span></div>
            <div class="tp-ranking">${r.ranking.map((x, k) => linha(x, k + 1)).join('')}</div>
          </div>

          ${r.abertas.length ? `<div class="cartao">
            <div class="cartao-cabeca"><h3>Em andamento</h3><span class="rotulo">resultado parcial</span></div>
            <div class="tp-ranking">${r.abertas.map((x) => linha(x)).join('')}</div>
          </div>` : ''}

          <p class="tp-nota">Resultados brutos, antes de corretagem e do aluguel das posições vendidas. Resultado passado não garante resultado futuro.${r.estimadas ? ' * Saída estimada pelo fechamento do pregão em que o nível foi rompido; prevalece o registro da mesa quando houver.' : ''}</p>
        </div>`;

      desenharGraficosDoPlacar(r);
    }

    /*
     * Os mesmos dois gráficos do painel da mesa, com uma troca.
     *
     * A rosca é a mesma. A curva do painel soma porcentagens, que é leitura de
     * mesa; na frente do cliente ela pareceria rentabilidade, então aqui sai em
     * reais, com o ticket escrito ao lado. O desenho é idêntico, só muda a régua.
     */
    function desenharGraficosDoPlacar(r) {
      const cor = (nome, reserva) => getComputedStyle(document.documentElement).getPropertyValue(nome).trim() || reserva;
      const itens = [
        { nome: 'No lucro', valor: r.acertos, cor: cor('--alta', '#35d6a4'), media: r.ganhoMedio },
        { nome: 'No prejuízo', valor: r.ranking.length - r.acertos, cor: cor('--baixa', '#ff6b7a'), media: r.perdaMedia },
      ].filter((i) => i.valor > 0);

      const alvoRosca = raiz.querySelector('#g-tp-rosca');
      if (alvoRosca && itens.length) {
        limpezas.push(rosca(alvoRosca, {
          itens,
          altura: 220,
          formatar: (v) => `${v} ${v === 1 ? 'recomendação' : 'recomendações'}`,
          centro: { valor: r.taxa === null ? '–' : fmt.pct(r.taxa, 0, false), rotulo: 'no lucro' },
        }));
        raiz.querySelector('#legenda-tp-rosca').innerHTML = itens.map((i) => `
          <span class="legenda-item" style="cursor:default">
            <span class="legenda-marca" style="background:${i.cor}"></span>${esc(i.nome)}
            <b style="margin-left:auto;font-family:var(--mono)">${i.valor}</b>
            <span style="color:var(--txt-3);font-family:var(--mono);margin-left:10px">média ${fmt.pct(i.media, 1)}</span>
          </span>`).join('');
      }

      const alvoCurva = raiz.querySelector('#g-tp-acumulado');
      const { datas, valores } = serieDiariaDoAcumulado(r.acumulado);
      if (alvoCurva && datas.length > 1) {
        limpezas.push(graficoTempo(alvoCurva, {
          datas,
          series: [{ id: 'acumulado', nome: 'Lucro acumulado', cor: cor('--ciano', '#15bcdf'), valores, area: true, largura: 2 }],
          altura: 240,
          zeroBase: true,
          formatar: (v) => fmt.sinalMoeda(v, true),
          formatarEixo: (v) => fmt.moeda(v, true),
          formatarData: (dt) => fmt.dataCurta(dt),
        }));
      }
    }

    async function imprimirPlacar() {
      if (!(await prepararNavegador())) return;
      const r = resumoDoPlacar(base.ideias.map((i) => montarTradeIdea(i, series)));
      const hoje = new Date().toISOString().slice(0, 10);
      imprimirPaginas({
        classe: 'rel rel-palco',
        html: paginasDoPlacar(r, { hoje }),
        page: '13.333in 7.5in',
        titulo: `Trade Ideas - Resultados - ${hoje.split('-').reverse().join('.')}`,
      });
    }

    // ------------------------------------------------------------ gráficos

    let limpezas = [];
    function limparGraficos() {
      for (const f of limpezas) { try { f(); } catch { /* já desmontado */ } }
      limpezas = [];
    }

    function desenharGraficos(comValor, fechadas) {
      /*
       * Curva acumulada pela data de SAÍDA, não pela de entrada.
       *
       * O resultado só existe quando a operação fecha; ordenar pela entrada
       * colocaria no gráfico um ganho antes do dia em que ele foi realizado, e
       * a curva contaria uma história que não aconteceu nessa ordem.
       */
      const porSaida = [...comValor].filter((x) => x.saida).sort((a, b) => a.saida.localeCompare(b.saida));
      const alvoCurva = raiz.querySelector('#g-ti-curva');
      if (alvoCurva && porSaida.length > 1) {
        let acumulado = 0;
        const valores = porSaida.map((x) => (acumulado += x.valor));
        limpezas.push(graficoTempo(alvoCurva, {
          datas: porSaida.map((x) => x.saida),
          series: [{ id: 'acum', nome: 'Acumulado', cor: '#5c6bf5', valores, area: true, largura: 2 }],
          altura: 240,
          formatar: (v) => fmt.pct(v, 2),
          formatarEixo: (v) => fmt.pct(v, 0, false),
        }));
      } else if (alvoCurva) {
        alvoCurva.innerHTML = '<div class="vazio" style="padding:40px"><p>Poucas operações encerradas para uma curva.</p></div>';
      }

      /*
       * A rosca separa lucro de prejuízo, não o tipo de saída.
       *
       * Se a posição saiu por alvo, por stop ou por decisão da mesa é o
       * mecanismo, e ele já está na coluna Desfecho do histórico. O que se quer
       * de um gráfico é a pergunta que decide se o método presta: quantas
       * ganharam, quantas perderam, e de que tamanho cada lado.
       */
      const ganhos = comValor.filter((x) => x.valor >= 0);
      const perdas = comValor.filter((x) => x.valor < 0);
      const media = (lista) => (lista.length ? lista.reduce((a, x) => a + x.valor, 0) / lista.length : null);

      const itensRosca = [
        { nome: 'Lucro', valor: ganhos.length, cor: '#35d6a4', media: media(ganhos) },
        { nome: 'Prejuízo', valor: perdas.length, cor: '#ff6b7a', media: media(perdas) },
      ].filter((i) => i.valor > 0);

      const alvoRosca = raiz.querySelector('#g-ti-rosca');
      if (alvoRosca && itensRosca.length) {
        limpezas.push(rosca(alvoRosca, {
          itens: itensRosca,
          altura: 240,
          formatar: (v) => `${v} ${v === 1 ? 'operação' : 'operações'}`,
          centro: {
            valor: comValor.length ? fmt.pct(ganhos.length / comValor.length, 0, false) : '–',
            rotulo: 'de acerto',
          },
        }));
        raiz.querySelector('#legenda-ti-rosca').innerHTML = itensRosca.map((i) => `
          <span class="legenda-item" style="cursor:default">
            <span class="legenda-marca" style="background:${i.cor}"></span>${esc(i.nome)}
            <b style="margin-left:auto;font-family:var(--mono)">${i.valor}</b>
            <span style="color:var(--txt-3);font-family:var(--mono);margin-left:10px">média ${fmt.pct(i.media, 1)}</span>
          </span>`).join('');
      }

      /*
       * Uma barra por operação encerrada, da maior perda ao maior ganho.
       *
       * Ordenar por resultado, e não por data, é o que deixa a assimetria à
       * vista: a pergunta que a mesa faz é se os ganhos pagam as perdas, e isso
       * se lê comparando as duas caudas.
       */
      const alvoBarras = raiz.querySelector('#g-ti-barras');
      if (alvoBarras && comValor.length) {
        limpezas.push(barras(alvoBarras, {
          itens: [...comValor].sort((a, b) => a.valor - b.valor).map((x) => ({
            rotulo: x.d.titulo.replace(/\s*×\s*/, '/'),
            valor: x.valor,
            cor: x.valor >= 0 ? '#35d6a4' : '#ff6b7a',
          })),
          altura: 230,
          rotularTodos: true,
          formatar: (v) => fmt.pct(v, 2),
          formatarEixo: (v) => fmt.pct(v, 0, false),
        }));
      }
    }

    // ------------------------------------------------------------ editor

    function campoPerna(p, indice) {
      return `<div class="ti-perna-form" data-perna="${indice}">
        <div class="cabeca">
          <div class="campo" style="width:150px"><label>Ativo</label>
            <input class="entrada" data-p="ticker" value="${p.ticker || ''}" placeholder="ITLC34"></div>
          <div class="campo cresce"><label>Empresa</label>
            <input class="entrada" data-p="nome" value="${p.nome || ''}" placeholder="Intel"></div>
          <div class="campo" style="width:140px"><label>Operação</label>
            <select class="entrada" data-p="lado">
              <option value="compra" ${p.lado !== 'venda' ? 'selected' : ''}>Compra</option>
              <option value="venda" ${p.lado === 'venda' ? 'selected' : ''}>Venda</option>
            </select></div>
        </div>
        <div class="grade">
          <div class="campo"><label>Preço limite de entrada</label>
            <input class="entrada" data-p="entrada" inputmode="decimal" value="${p.entrada ?? ''}"></div>
          <div class="campo"><label>Alvo inicial</label>
            <input class="entrada" data-p="alvo1" inputmode="decimal" value="${p.alvo1 ?? ''}"></div>
          <div class="campo"><label>Alvo final</label>
            <input class="entrada" data-p="alvo2" inputmode="decimal" value="${p.alvo2 ?? ''}"></div>
          <div class="campo"><label>Stop loss</label>
            <input class="entrada" data-p="stop" inputmode="decimal" value="${p.stop ?? ''}"></div>
        </div>
        <div class="campo"><label>Histórico da companhia</label>
          <textarea class="entrada" data-p="historico" placeholder="Quem é a empresa, o que ela faz e o que mudou nos últimos anos.">${p.historico || ''}</textarea></div>
        <div class="dica-linha" data-papel="payoff-${indice}"></div>
      </div>`;
    }

    function desenharEditor() {
      limparGraficos();
      const d = editando;
      raiz.innerHTML = `<div class="ti-editor">
        <div class="cartao"><div class="cartao-corpo">
          <div class="rel-barra">
            <div class="campo" style="min-width:190px"><label>Tipo de operação</label>
              <select class="entrada" data-campo="tipo">
                <option value="longshort" ${d.tipo === 'longshort' ? 'selected' : ''}>Long e Short</option>
                <option value="long" ${d.tipo === 'long' ? 'selected' : ''}>Somente compra</option>
                <option value="short" ${d.tipo === 'short' ? 'selected' : ''}>Somente venda</option>
              </select></div>
            <div class="campo" style="min-width:170px"><label>Data da recomendação</label>
              <input class="entrada" type="date" data-campo="data" value="${d.data}"></div>
            <div class="campo" style="min-width:170px"><label>Perfil de risco</label>
              <input class="entrada" data-campo="perfil" value="${d.perfil || ''}"></div>
            <div class="cresce"></div>
            <button class="btn" data-acao="voltar">Voltar</button>
            <button class="btn btn-perigo btn-p" data-acao="excluir">Excluir</button>
            <button class="btn btn-primario" data-acao="salvar">Salvar</button>
          </div>

          <div class="ti-pernas-form">${d.pernas.map(campoPerna).join('')}</div>

          <div class="campo" style="margin-top:18px"><label>Racional da recomendação</label>
            <textarea class="entrada" data-campo="racional" placeholder="Por que a operação faz sentido. Cada parágrafo em uma linha; a letra encolhe sozinha se o texto passar da página.">${d.racional || ''}</textarea></div>
        </div></div>

        <div class="cartao"><div class="cartao-cabeca">
          <h3>Documento</h3>
          <div class="cresce"></div>
          <button class="btn" data-acao="atualizar-series">Atualizar cotações</button>
          <button class="btn btn-primario" data-acao="imprimir">Salvar em PDF</button>
        </div>
        <div class="ti-aviso-doc" data-papel="aviso-documento" hidden></div>
        <div class="cartao-corpo sem-respiro">
          <div class="rel rel-palco ti-previa" data-papel="palco"></div>
        </div></div>
      </div>`;

      desenharPrevia();
      atualizarPayoffs();
    }

    function desenharPrevia() {
      const palco = raiz.querySelector('[data-papel="palco"]');
      if (!palco) return;
      palco.innerHTML = paginasDaTradeIdea(montarTradeIdea(editando, series));
      // A medida só vale com a fonte do documento carregada: a letra de reserva ocupa outro espaço.
      fonteDoDocumento().then(() => avisarTextos(ajustarTextosDoDocumento(palco)));
    }

    const fonteDoDocumento = () => Promise.all([
      document.fonts.load('400 20px Outfit'),
      document.fonts.load('700 20px Quantico'),
    ]).catch(() => {});

    /** Filete no cartão do documento quando algum texto não cabe nem com a letra mínima. */
    function avisarTextos(naoCouberam) {
      const aviso = raiz.querySelector('[data-papel="aviso-documento"]');
      if (!aviso) return;
      aviso.hidden = !naoCouberam.length;
      aviso.textContent = naoCouberam.length
        ? `Não cabe na página nem com a letra mínima: ${naoCouberam.join(', ')}. Encurte o texto antes de gerar o PDF.`
        : '';
    }

    /** Filete embaixo de cada perna com o que os preços digitados implicam. */
    function atualizarPayoffs() {
      editando.pernas.forEach((p, i) => {
        const alvo = raiz.querySelector(`[data-papel="payoff-${i}"]`);
        if (!alvo) return;
        const x = numerosDaPerna(p);
        if (!Number.isFinite(x.aoAlvo1) && !Number.isFinite(x.aoStop)) { alvo.textContent = ''; return; }
        const partes = [];
        if (Number.isFinite(x.aoAlvo1)) partes.push(`alvo inicial ${fmt.pct(x.aoAlvo1, 1)}`);
        if (Number.isFinite(x.aoAlvo2)) partes.push(`alvo final ${fmt.pct(x.aoAlvo2, 1)}`);
        if (Number.isFinite(x.aoStop)) partes.push(`stop ${fmt.pct(x.aoStop, 1)}`);
        if (Number.isFinite(x.payoff)) partes.push(`risco e retorno ${fmt.numero(x.payoff, 2)} para 1`);
        const s = situacaoDaPerna({ ...p, data: editando.data }, series[p.ticker]);
        if (s) partes.push(s.estado === 'aberta' ? 'em aberto' : ROTULO_ESTADO[s.estado].toLowerCase());
        alvo.textContent = partes.join(' · ');
      });
    }

    // ------------------------------------------------------------ eventos

    function lerFormulario() {
      const raizEditor = raiz.querySelector('.ti-editor');
      if (!raizEditor) return;
      for (const campo of ['data', 'perfil', 'racional']) {
        const el = raizEditor.querySelector(`[data-campo="${campo}"]`);
        if (el) editando[campo] = el.value;
      }
      raizEditor.querySelectorAll('[data-perna]').forEach((caixa) => {
        const i = Number(caixa.dataset.perna);
        const p = editando.pernas[i];
        if (!p) return;
        for (const chave of ['ticker', 'nome', 'lado', 'historico']) {
          const el = caixa.querySelector(`[data-p="${chave}"]`);
          if (el) p[chave] = chave === 'ticker' ? el.value.trim().toUpperCase() : el.value;
        }
        for (const chave of ['entrada', 'alvo1', 'alvo2', 'stop']) {
          const el = caixa.querySelector(`[data-p="${chave}"]`);
          if (el) p[chave] = numeroOuNulo(el.value);
        }
      });
    }

    async function imprimir() {
      const palco = raiz.querySelector('[data-papel="palco"]');
      if (!palco) return;
      // Texto cortado não sai para cliente: a caixa esconderia o fim sem ninguém ver.
      await fonteDoDocumento();
      const naoCouberam = ajustarTextosDoDocumento(palco);
      avisarTextos(naoCouberam);
      if (naoCouberam.length) {
        toast(`Não cabe na página: ${naoCouberam.join(', ')}. Encurte o texto antes de gerar o PDF.`, 'aviso');
        return;
      }
      if (!(await prepararNavegador())) return;
      const d = montarTradeIdea(editando, series);
      imprimirPaginas({
        classe: 'rel rel-palco',
        html: palco.innerHTML,
        page: '13.333in 7.5in',
        titulo: `Trade Ideas ${d.titulo.replace(/\s*×\s*/g, ' x ')} - ${editando.data.split('-').reverse().join('.')}`,
      });
    }

    async function salvar() {
      lerFormulario();
      const i = base.ideias.findIndex((x) => x.id === editando.id);
      if (i >= 0) base.ideias[i] = editando; else base.ideias.push(editando);
      try {
        await gravarIdeias(base);
        await carregarSeries();
        editando = null;
        desenharLista();
      } catch (erro) {
        alert(`Não consegui salvar: ${erro.message}`);
      }
    }

    const naTela = async (e) => {
      /*
       * Os botões de desfecho ficam DENTRO da linha que abre o editor, então
       * são tratados primeiro e a função para aqui. Sem isso, marcar um stop
       * também abriria o editor por baixo do modal.
       */
      const op = e.target.closest('[data-op]');
      if (op) {
        e.stopPropagation();
        const { op: acaoOp, id } = op.dataset;
        if (acaoOp === 'manual') abrirManual(id);
        else if (acaoOp === 'reabrir') await reabrir(id);
        else if (acaoOp === 'automatico') await automatico(id);
        else await marcarNivel(id, acaoOp);
        return;
      }

      const ordem = e.target.closest('[data-ordem]');
      if (ordem) { ordemHistorico = ordem.dataset.ordem; desenharLista(); return; }

      const abrir = e.target.closest('[data-abrir]');
      if (abrir) {
        editando = structuredClone(base.ideias.find((x) => x.id === abrir.dataset.abrir));
        desenharEditor();
        return;
      }

      const acao = e.target.closest('[data-acao]')?.dataset.acao;
      if (!acao) return;

      if (acao === 'nova') { editando = ideiaNova(); desenharEditor(); return; }
      if (acao === 'apresentar') { editando = null; desenharApresentacao(); return; }
      if (acao === 'pdf-placar') { await imprimirPlacar(); return; }
      if (acao === 'voltar') { editando = null; desenharLista(); return; }
      if (acao === 'salvar') { await salvar(); return; }
      if (acao === 'imprimir') { lerFormulario(); desenharPrevia(); imprimir(); return; }
      if (acao === 'atualizar-series') {
        lerFormulario();
        const tickers = editando.pernas.map((p) => p.ticker).filter(Boolean);
        if (tickers.length) series = { ...series, ...(await api.historico(tickers)).series };
        desenharPrevia();
        atualizarPayoffs();
        return;
      }
      if (acao === 'excluir') {
        if (!confirm('Excluir esta operação?')) return;
        base.ideias = base.ideias.filter((x) => x.id !== editando.id);
        try { await gravarIdeias(base); } catch (erro) { alert(`Não consegui excluir: ${erro.message}`); return; }
        editando = null;
        desenharLista();
      }
    };

    /*
     * O tipo troca as pernas, então redesenha; os demais campos só atualizam a
     * prévia. Redesenhar a cada tecla tiraria o foco do campo que está sendo
     * digitado, que é o defeito clássico de formulário que se repinta inteiro.
     */
    const aoMudar = async (e) => {
      if (!editando) return;
      if (e.target.dataset.campo === 'tipo') {
        lerFormulario();
        const tipo = e.target.value;
        const antes = editando.pernas;
        editando.tipo = tipo;
        editando.pernas = tipo === 'longshort'
          ? [antes[0] || ideiaNova().pernas[0], antes[1] || { ...ideiaNova('short').pernas[0] }]
          : [{ ...(antes[0] || ideiaNova().pernas[0]), lado: tipo === 'short' ? 'venda' : 'compra' }];
        desenharEditor();
        return;
      }
      lerFormulario();
      const tickers = editando.pernas.map((p) => p.ticker).filter((t) => t && !series[t]);
      if (tickers.length) {
        try { series = { ...series, ...(await api.historico(tickers)).series }; } catch { /* segue sem série */ }
      }
      desenharPrevia();
      atualizarPayoffs();
    };

    const aoDigitar = () => { if (editando) { lerFormulario(); atualizarPayoffs(); } };

    // Um ouvinte só, no documento: o botão "Nova operação" vive na barra de
    // topo, fora da raiz da tela. Ouvir nos dois disparava a ação duas vezes.
    document.addEventListener('click', naTela);
    raiz.addEventListener('change', aoMudar);
    raiz.addEventListener('input', aoDigitar);

    desenharLista();

    return () => {
      document.removeEventListener('click', naTela);
      limparGraficos();
    };
  },
};
