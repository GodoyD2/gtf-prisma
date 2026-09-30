// Tela do relatório mensal: monta o documento e manda para o PDF.
//
// A tela é só a moldura. Todo o documento sai do `relatorio.js`, que devolve
// HTML puro: assim o mesmo código serve a visualização e a impressão, e não
// existe a chance de a tela mostrar um número e o PDF outro.

import * as store from '../store.js';
import * as fmt from '../fmt.js';
import { montarRelatorio, paginasDoRelatorio } from '../relatorio.js';
import { paginasDaNota } from '../relatorio-nota.js';
import { paginasComercial } from '../relatorio-comercial.js';
import { avisoDoNavegador, prepararNavegador, imprimirPaginas } from '../impressao.js';

/*
 * Dois formatos do mesmo relatório, com a mesma origem de dados.
 *
 * `deck` é a apresentação 16:9 para a reunião. `nota` é o documento A4 retrato
 * no feitio de research de banco, para circular por e-mail e ser lido em pé de
 * página. Nenhum número muda entre eles: os dois recebem o objeto que sai do
 * `montarRelatorio`.
 */
const FORMATOS = {
  deck: { rotulo: 'Apresentação 16:9', paginas: paginasDoRelatorio, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', arquivo: (nome, data) => `Carteira ${nome} - Relatório ${data}` },
  // A margem da nota é onde o carimbo do PDF desenha a moldura de cada página.
  // `primeiraSemMargem` deixa a capa sangrar sem tirar o recuo do resto.
  nota: { rotulo: 'Nota A4 retrato', paginas: paginasDaNota, classe: 'rel nota-folha', page: 'A4 portrait', margem: '74px 58px 62px', primeiraSemMargem: true, arquivo: (nome, data) => `Carteira ${nome} - Nota ${data}` },
  // Venda para não clientes: narrativa fixa em relatorio-comercial.js, números vivos.
  comercial: { rotulo: 'Apresentação comercial', paginas: paginasComercial, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', arquivo: (nome, data) => `Apresentação Carteira ${nome} - ${data}` },
};

const CHAVE_TEXTOS = 'relatorioTextos';

/** Datas de rebalanceamento, que são as datas possíveis de fechamento. */
function datasPossiveis(transacoes) {
  return [...new Set(transacoes
    .filter((t) => t.tipo === 'compra' || t.tipo === 'venda')
    .map((t) => t.dt))].sort().reverse();
}

export default {
  precisaCarteira: true,

  titulo: (ctx) => `<h1>Relatório</h1><p class="sub">${ctx.carteira?.nome || ''}</p>`,

  acoes: () => '<button class="btn" data-acao="imprimir">Salvar em PDF</button>',

  async montar(raiz, ctx, estado) {
    const transacoes = ctx.transacoes || [];
    const datas = datasPossiveis(transacoes);
    if (!datas.length) {
      raiz.innerHTML = `<div class="vazio"><p>Sem transações nesta carteira: não há relatório a gerar.</p></div>`;
      return () => {};
    }

    const guardados = store.pref(CHAVE_TEXTOS) || {};
    let corte = estado?.relatorioCorte && datas.includes(estado.relatorioCorte) ? estado.relatorioCorte : datas[0];

    raiz.innerHTML = `
      <div class="rel-barra">
        <label class="campo" style="min-width:210px">
          <span>Fechamento</span>
          <select class="entrada" data-campo="corte">
            ${datas.map((d) => `<option value="${d}">${fmt.mesAnoLongo(d)} &middot; ${fmt.data(d)}</option>`).join('')}
          </select>
        </label>
        <label class="campo" style="min-width:180px">
          <span>Formato</span>
          <select class="entrada" data-campo="formato">
            ${Object.entries(FORMATOS).map(([id, f]) => `<option value="${id}">${f.rotulo}</option>`).join('')}
          </select>
        </label>
        <div class="dica-linha" data-papel="resumo"></div>
        <div class="dica-linha" data-papel="aviso" style="margin-left:auto;text-align:right;max-width:520px"></div>
      </div>
      <div class="rel rel-palco" data-papel="palco"></div>`;

    const palco = raiz.querySelector('[data-papel="palco"]');

    // Safari e Chromium tratam o tamanho da página de jeitos diferentes; o
    // porquê e o cadastro do papel estão no impressao.js.
    const aviso = raiz.querySelector('[data-papel="aviso"]');
    function atualizarAviso() { aviso.textContent = avisoDoNavegador(); }
    const resumo = raiz.querySelector('[data-papel="resumo"]');
    const selecao = raiz.querySelector('[data-campo="corte"]');
    const seletorFormato = raiz.querySelector('[data-campo="formato"]');
    selecao.value = corte;
    let formato = estado?.relatorioFormato && FORMATOS[estado.relatorioFormato] ? estado.relatorioFormato : 'deck';
    seletorFormato.value = formato;

    function desenhar() {
      const dados = montarRelatorio({ ...ctx, transacoes }, { ate: corte, textos: guardados[ctx.carteira?.id] || {} });
      palco.className = `${FORMATOS[formato].classe} rel-palco`;
      palco.dataset.papel = 'palco';
      palco.innerHTML = FORMATOS[formato].paginas(dados);
      const semTexto = dados.composicao.filter((p) => !(guardados[ctx.carteira?.id] || {})[p.ticker]?.tese).length;
      resumo.textContent = semTexto
        ? `${dados.composicao.length} ativos, ${semTexto} sem tese cadastrada`
        : `${dados.composicao.length} ativos, todos com tese cadastrada`;
    }

    selecao.addEventListener('change', () => {
      corte = selecao.value;
      if (estado) estado.relatorioCorte = corte;
      desenhar();
    });

    seletorFormato.addEventListener('change', () => {
      formato = seletorFormato.value;
      if (estado) estado.relatorioFormato = formato;
      atualizarAviso();
      desenhar();
    });

    const imprimir = async () => {
      if (!(await prepararNavegador())) return;
      const f = FORMATOS[formato];
      imprimirPaginas({
        classe: f.classe,
        html: palco.innerHTML,
        page: f.page,
        margem: f.margem,
        primeiraSemMargem: !!f.primeiraSemMargem,
        titulo: f.arquivo(ctx.carteira?.nome || 'Carteira', corte.split('-').reverse().join('.')),
      });
    };
    const naBarra = (e) => { if (e.target.closest('[data-acao="imprimir"]')) imprimir(); };
    document.addEventListener('click', naBarra);

    atualizarAviso();
    desenhar();
    return () => document.removeEventListener('click', naBarra);
  },
};
