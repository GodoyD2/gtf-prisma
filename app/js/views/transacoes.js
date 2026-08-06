// Transações: o livro-razão da carteira. Tudo que o app calcula nasce aqui.

import * as store from '../store.js';
import * as api from '../api.js';
import { TIPOS, TIPOS_PROVENTO, valorDaTransacao } from '../engine.js';
import { moeda, numero, quantidade as fmtQtd, data as fmtData, hoje, lerNumero, lerData, normalizarTicker } from '../fmt.js';
import { abrirModal, fecharModal, confirmar, toast, esc, icone, delegar, estadoVazio, $, $$, baixarArquivo, escolherArquivo } from '../ui.js';
import { invalidarContexto, recarregar, ir } from '../main.js';

// ---------------------------------------------------------------------------
// Formulário
// ---------------------------------------------------------------------------

export function abrirFormularioTransacao(carteiraId, transacao = null) {
  const edicao = !!transacao;
  const tx = transacao || { dt: hoje(), tipo: 'compra', ticker: '', qtd: null, preco: null, taxas: 0, provTipo: 'dividendo', fator: 2 };

  const corpo = `
    <form id="form-tx" class="empilha" style="gap:14px">
      <div class="grade g-2" style="gap:12px">
        <div class="campo"><label for="t-tipo">Tipo</label>
          <select class="entrada" id="t-tipo" name="tipo">
            ${Object.entries(TIPOS).map(([id, meta]) => `<option value="${id}" ${tx.tipo === id ? 'selected' : ''}>${meta.rotulo}</option>`).join('')}
          </select>
        </div>
        <div class="campo"><label for="t-data">Data</label>
          <input class="entrada num" id="t-data" name="dt" type="date" value="${esc(tx.dt)}" max="${hoje()}" required>
        </div>
      </div>

      <div class="campo" style="position:relative">
        <label for="t-ticker">Ativo</label>
        <input class="entrada num" id="t-ticker" name="ticker" value="${esc(tx.ticker)}" placeholder="PETR4" autocomplete="off" required style="text-transform:uppercase">
        <div class="sugestoes esconde" id="t-sugestoes"></div>
        <div class="ajuda" id="t-nome"></div>
      </div>

      <div class="grade g-3" style="gap:12px" id="bloco-valores">
        <div class="campo" data-campo="qtd"><label for="t-qtd">Quantidade</label>
          <input class="entrada num" id="t-qtd" name="qtd" inputmode="decimal" value="${tx.qtd ?? ''}" placeholder="100"></div>
        <div class="campo" data-campo="preco"><label for="t-preco" id="rot-preco">Preço unitário</label>
          <input class="entrada num" id="t-preco" name="preco" inputmode="decimal" value="${tx.preco ?? ''}" placeholder="32,50"></div>
        <div class="campo" data-campo="taxas"><label for="t-taxas">Taxas</label>
          <input class="entrada num" id="t-taxas" name="taxas" inputmode="decimal" value="${tx.taxas || ''}" placeholder="0,00"></div>
      </div>

      <div class="grade g-2" style="gap:12px">
        <div class="campo esconde" data-campo="provTipo"><label for="t-prov">Natureza</label>
          <select class="entrada" id="t-prov" name="provTipo">
            ${Object.entries(TIPOS_PROVENTO).map(([id, meta]) => `<option value="${id}" ${tx.provTipo === id ? 'selected' : ''}>${meta.rotulo}</option>`).join('')}
          </select>
        </div>
        <div class="campo esconde" data-campo="fator"><label for="t-fator">Fator</label>
          <input class="entrada num" id="t-fator" name="fator" inputmode="decimal" value="${tx.fator ?? 2}" placeholder="2">
          <div class="ajuda" id="ajuda-fator">1 ação vira 2</div>
        </div>
      </div>

      <div class="campo"><label for="t-obs">Observação</label>
        <input class="entrada" id="t-obs" name="obs" value="${esc(tx.obs || '')}" placeholder="Opcional" maxlength="120"></div>

      <div class="filete info" id="t-total">${icone('info')}<span>Preencha para ver o total.</span></div>
    </form>`;

  const fundo = abrirModal({
    titulo: edicao ? 'Editar transação' : 'Nova transação',
    corpo,
    pe: `${edicao ? '<div class="cresce"><button class="btn btn-perigo btn-p" data-excluir>Excluir</button></div>' : ''}
         <button class="btn" data-cancelar>Cancelar</button>
         ${edicao ? '' : '<button class="btn" data-salvar-mais>Salvar e lançar outra</button>'}
         <button class="btn btn-primario" data-salvar>${edicao ? 'Salvar' : 'Lançar'}</button>`,
  });

  const form = fundo.querySelector('#form-tx');
  const campo = (nome) => fundo.querySelector(`[data-campo="${nome}"]`);

  function ajustarCampos() {
    const tipo = form.tipo.value;
    const ehProvento = tipo === 'provento' || tipo === 'amortizacao';
    const ehEvento = tipo === 'desdobramento' || tipo === 'grupamento';

    campo('provTipo').classList.toggle('esconde', tipo !== 'provento');
    campo('fator').classList.toggle('esconde', !ehEvento);
    campo('qtd').classList.toggle('esconde', ehEvento);
    campo('preco').classList.toggle('esconde', ehEvento);
    campo('taxas').classList.toggle('esconde', ehEvento || ehProvento);

    fundo.querySelector('#rot-preco').textContent = ehProvento ? 'Valor por cota' : 'Preço unitário';
    fundo.querySelector('#t-qtd').placeholder = ehProvento ? 'cotas na data com' : '100';
    fundo.querySelector('#ajuda-fator').textContent = tipo === 'grupamento'
      ? 'fator 0,1 = 10 ações viram 1'
      : 'fator 2 = 1 ação vira 2';
    calcularTotal();
  }

  function calcularTotal() {
    const tipo = form.tipo.value;
    const qtd = lerNumero(form.qtd.value) || 0;
    const preco = lerNumero(form.preco.value) || 0;
    const taxas = lerNumero(form.taxas.value) || 0;
    const alvo = fundo.querySelector('#t-total span');

    if (tipo === 'desdobramento' || tipo === 'grupamento') {
      const fator = lerNumero(form.fator.value) || 1;
      alvo.innerHTML = `Quantidade multiplicada por <b>${numero(fator, 2)}</b>. O preço médio se ajusta sozinho.`;
      return;
    }
    if (!qtd || !preco) { alvo.textContent = 'Preencha quantidade e preço para ver o total.'; return; }

    const provisorio = { tipo, qtd, preco, taxas, valor: null };
    const total = Math.abs(valorDaTransacao(provisorio));
    const rotulo = tipo === 'venda' ? 'Recebe' : (tipo === 'provento' || tipo === 'amortizacao') ? 'Crédito' : 'Custo total';
    alvo.innerHTML = `${rotulo}: <b class="num">${moeda(total)}</b>${taxas ? ` <span class="mudo-2">(${moeda(taxas)} de taxas)</span>` : ''}`;
  }

  form.addEventListener('input', calcularTotal);
  form.tipo.addEventListener('change', ajustarCampos);
  ajustarCampos();

  // Busca de ticker
  const entradaTicker = fundo.querySelector('#t-ticker');
  const caixaSugestoes = fundo.querySelector('#t-sugestoes');
  let temporizador;

  entradaTicker.addEventListener('input', () => {
    entradaTicker.value = entradaTicker.value.toUpperCase();
    clearTimeout(temporizador);
    const termo = entradaTicker.value.trim();
    if (termo.length < 2) { caixaSugestoes.classList.add('esconde'); return; }
    temporizador = setTimeout(async () => {
      const achados = await api.buscarTickers(termo);
      if (!achados.length) { caixaSugestoes.classList.add('esconde'); return; }
      caixaSugestoes.innerHTML = achados.map((a) => `
        <div class="sugestao" data-ticker="${esc(a.ticker)}">
          <b>${esc(a.ticker)}</b><small>${esc(a.nome)}</small></div>`).join('');
      caixaSugestoes.classList.remove('esconde');
    }, 260);
  });

  delegar(caixaSugestoes, 'mousedown', '.sugestao', (ev, item) => {
    entradaTicker.value = item.dataset.ticker;
    caixaSugestoes.classList.add('esconde');
    fundo.querySelector('#t-nome').textContent = item.querySelector('small').textContent;
    fundo.querySelector('#t-qtd').focus();
  });
  entradaTicker.addEventListener('blur', () => setTimeout(() => caixaSugestoes.classList.add('esconde'), 160));

  function coletar() {
    const tipo = form.tipo.value;
    const ticker = normalizarTicker(form.ticker.value);
    const dt = form.dt.value;

    if (!ticker) { toast('Informe o ativo.', 'alerta'); form.ticker.focus(); return null; }
    if (!dt) { toast('Informe a data.', 'alerta'); form.dt.focus(); return null; }

    const dados = { carteiraId, dt, tipo, ticker, taxas: lerNumero(form.taxas.value) || 0, obs: form.obs.value.trim(), valor: null };

    if (tipo === 'desdobramento' || tipo === 'grupamento') {
      const fator = lerNumero(form.fator.value);
      if (!fator || fator <= 0) { toast('Fator inválido.', 'alerta'); return null; }
      return { ...dados, qtd: 0, preco: 0, fator };
    }

    const qtd = lerNumero(form.qtd.value);
    const preco = lerNumero(form.preco.value);
    if (!qtd || qtd <= 0) { toast('Quantidade inválida.', 'alerta'); form.qtd.focus(); return null; }
    if (!Number.isFinite(preco) || preco < 0) { toast('Preço inválido.', 'alerta'); form.preco.focus(); return null; }

    return {
      ...dados,
      qtd,
      preco,
      fator: null,
      provTipo: tipo === 'provento' ? form.provTipo.value : null,
    };
  }

  async function gravar({ continuar = false } = {}) {
    const dados = coletar();
    if (!dados) return;

    if (edicao) store.atualizarTransacao(transacao.id, dados);
    else store.adicionarTransacao(dados);

    invalidarContexto(carteiraId);
    toast(edicao ? 'Transação atualizada.' : `${TIPOS[dados.tipo].rotulo} de ${dados.ticker} lançada.`, 'ok', 2400);

    if (continuar) {
      form.qtd.value = '';
      form.preco.value = '';
      form.obs.value = '';
      form.ticker.focus();
      form.ticker.select();
      calcularTotal();
      return;
    }
    fecharModal();
    await recarregar();
  }

  fundo.querySelector('[data-salvar]').addEventListener('click', () => gravar());
  fundo.querySelector('[data-salvar-mais]')?.addEventListener('click', () => gravar({ continuar: true }));
  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
  form.addEventListener('submit', (ev) => { ev.preventDefault(); gravar(); });

  fundo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
    fecharModal();
    if (!await confirmar(`Excluir ${TIPOS[transacao.tipo].rotulo.toLowerCase()} de ${transacao.ticker} em ${fmtData(transacao.dt)}?`, { textoOk: 'Excluir' })) return;
    store.removerTransacao(transacao.id);
    invalidarContexto(carteiraId);
    toast('Transação excluída.', 'ok', 2200);
    await recarregar();
  });
}

// ---------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------

const CABECALHOS = {
  data: 'dt', dt: 'dt', date: 'dt',
  tipo: 'tipo', operacao: 'tipo', operação: 'tipo',
  ativo: 'ticker', ticker: 'ticker', papel: 'ticker', codigo: 'ticker', código: 'ticker',
  quantidade: 'qtd', qtd: 'qtd', qtde: 'qtd',
  preco: 'preco', preço: 'preco', valorunitario: 'preco', 'valor unitário': 'preco', cotacao: 'preco',
  taxas: 'taxas', corretagem: 'taxas', custos: 'taxas',
  total: 'valor', valor: 'valor', 'valor total': 'valor',
  natureza: 'provTipo', tipoprovento: 'provTipo',
  obs: 'obs', observacao: 'obs', observação: 'obs',
};

const APELIDOS_TIPO = {
  c: 'compra', compra: 'compra', comprar: 'compra', buy: 'compra',
  v: 'venda', venda: 'venda', vender: 'venda', sell: 'venda',
  provento: 'provento', dividendo: 'provento', dividendos: 'provento', jcp: 'provento', rendimento: 'provento',
  bonificacao: 'bonificacao', 'bonificação': 'bonificacao',
  desdobramento: 'desdobramento', split: 'desdobramento',
  grupamento: 'grupamento', inplit: 'grupamento',
  subscricao: 'subscricao', 'subscrição': 'subscricao',
  amortizacao: 'amortizacao', 'amortização': 'amortizacao',
};

function detectarSeparador(linha) {
  const candidatos = [';', '\t', ','];
  return candidatos.reduce((melhor, sep) =>
    (linha.split(sep).length > linha.split(melhor).length ? sep : melhor), ';');
}

export function analisarTexto(texto, carteiraId) {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return { transacoes: [], erros: ['Precisa de cabeçalho e pelo menos uma linha.'] };

  const separador = detectarSeparador(linhas[0]);
  const cabecalho = linhas[0].split(separador).map((c) =>
    CABECALHOS[c.trim().toLowerCase().replace(/^"|"$/g, '')] || null);

  if (!cabecalho.includes('dt') || !cabecalho.includes('ticker')) {
    return { transacoes: [], erros: ['O cabeçalho precisa ter pelo menos as colunas "data" e "ativo".'] };
  }

  const transacoes = [];
  const erros = [];

  linhas.slice(1).forEach((linha, indice) => {
    const celulas = linha.split(separador).map((c) => c.trim().replace(/^"|"$/g, ''));
    const bruto = {};
    cabecalho.forEach((chave, i) => { if (chave) bruto[chave] = celulas[i]; });

    const dt = lerData(bruto.dt);
    const ticker = normalizarTicker(bruto.ticker);
    if (!dt || !ticker) { erros.push(`Linha ${indice + 2}: data ou ativo inválido.`); return; }

    const tipoBruto = String(bruto.tipo || 'compra').toLowerCase().trim();
    const tipo = APELIDOS_TIPO[tipoBruto] || (TIPOS[tipoBruto] ? tipoBruto : 'compra');

    const qtd = Math.abs(lerNumero(bruto.qtd) || 0);
    let preco = lerNumero(bruto.preco);
    const valorTotal = lerNumero(bruto.valor);

    if (!Number.isFinite(preco) && Number.isFinite(valorTotal) && qtd > 0) preco = Math.abs(valorTotal) / qtd;
    if (!Number.isFinite(preco)) preco = 0;

    const provTipo = tipo === 'provento'
      ? (/jcp|juros/i.test(bruto.provTipo || tipoBruto) ? 'jcp' : /rendimento/i.test(bruto.provTipo || tipoBruto) ? 'rendimento' : 'dividendo')
      : null;

    transacoes.push({
      carteiraId,
      dt,
      tipo,
      ticker,
      qtd,
      preco,
      taxas: Math.abs(lerNumero(bruto.taxas) || 0),
      valor: !qtd && Number.isFinite(valorTotal) ? Math.abs(valorTotal) : null,
      provTipo,
      fator: tipo === 'desdobramento' || tipo === 'grupamento' ? (lerNumero(bruto.preco) || lerNumero(bruto.qtd) || 2) : null,
      obs: bruto.obs || '',
    });
  });

  return { transacoes, erros };
}

function abrirImportacao(carteiraId) {
  const modelo = 'data;tipo;ativo;quantidade;preco;taxas;obs\n'
    + '15/03/2024;compra;PETR4;300;38,20;4,90;\n'
    + '22/05/2024;provento;PETR4;300;1,15;;dividendo\n'
    + '10/07/2024;venda;PETR4;100;41,80;4,90;';

  const fundo = abrirModal({
    titulo: 'Importar transações',
    largo: true,
    corpo: `
      <div class="campo">
        <label>Cole a planilha ou o CSV</label>
        <div class="ajuda">Aceita ponto e vírgula, vírgula ou tabulação. Colunas reconhecidas: data, tipo, ativo, quantidade, preço, taxas, total, obs.</div>
        <textarea class="entrada" id="i-texto" placeholder="${esc(modelo)}" style="min-height:180px"></textarea>
      </div>
      <div class="linha-flex">
        <button class="btn btn-p" data-arquivo>${icone('subir')} Escolher arquivo</button>
        <button class="btn btn-p" data-modelo>${icone('baixar')} Baixar modelo</button>
      </div>
      <div id="i-previa"></div>`,
    pe: `<button class="btn" data-cancelar>Cancelar</button>
         <button class="btn btn-primario" data-importar disabled>Importar</button>`,
  });

  const areaTexto = fundo.querySelector('#i-texto');
  const previa = fundo.querySelector('#i-previa');
  const botao = fundo.querySelector('[data-importar]');
  let prontas = [];

  function analisar() {
    const texto = areaTexto.value.trim();
    if (!texto) { previa.innerHTML = ''; botao.disabled = true; return; }

    const { transacoes, erros } = analisarTexto(texto, carteiraId);
    prontas = transacoes;
    botao.disabled = !transacoes.length;

    previa.innerHTML = `
      ${erros.length ? `<div class="filete">${icone('alerta')}<span>${erros.slice(0, 4).map(esc).join(' · ')}${erros.length > 4 ? ` e mais ${erros.length - 4}` : ''}</span></div>` : ''}
      ${transacoes.length ? `
        <div class="filete info" style="margin-top:8px">${icone('info')}<span><b>${transacoes.length}</b> transações reconhecidas.</span></div>
        <div class="tabela-envolve" style="margin-top:10px;max-height:230px;overflow-y:auto;border:1px solid var(--linha);border-radius:var(--r-p)">
          <table class="tabela">
            <thead><tr><th>Data</th><th>Tipo</th><th>Ativo</th><th>Qtd</th><th>Preço</th><th>Total</th></tr></thead>
            <tbody>${transacoes.slice(0, 40).map((t) => `
              <tr><td class="texto">${fmtData(t.dt)}</td>
                  <td class="texto"><span class="tag ${TIPOS[t.tipo].classe}">${TIPOS[t.tipo].rotulo}</span></td>
                  <td class="texto"><b>${esc(t.ticker)}</b></td>
                  <td>${fmtQtd(t.qtd)}</td><td>${numero(t.preco, 2)}</td>
                  <td>${moeda(Math.abs(valorDaTransacao(t)), true)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>` : ''}`;
  }

  areaTexto.addEventListener('input', analisar);

  fundo.querySelector('[data-arquivo]').addEventListener('click', async () => {
    const arquivo = await escolherArquivo('.csv,.txt,.tsv');
    if (!arquivo) return;
    areaTexto.value = arquivo.texto;
    analisar();
  });

  fundo.querySelector('[data-modelo]').addEventListener('click', () => {
    baixarArquivo('modelo-transacoes.csv', modelo, 'text/csv');
  });

  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
  botao.addEventListener('click', async () => {
    store.adicionarTransacoes(prontas);
    invalidarContexto(carteiraId);
    fecharModal();
    toast(`${prontas.length} transações importadas.`, 'ok', 3200);
    await recarregar();
  });
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------

export default {
  precisaCarteira: true,

  titulo: (ctx) => `<h1>${esc(ctx.carteira.nome)}</h1><span class="rotulo">Transações</span>`,

  acoes: (ctx) => `
    <button class="btn" data-importar>${icone('subir')} Importar</button>
    <button class="btn btn-fantasma btn-icone" data-exportar title="Exportar CSV">${icone('baixar')}</button>
    <button class="btn btn-primario" data-nova-tx>${icone('mais')} Nova transação</button>`,

  async montar(raiz, ctx) {
    document.querySelector('[data-nova-tx]')?.addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));
    document.querySelector('[data-importar]')?.addEventListener('click', () => abrirImportacao(ctx.carteira.id));
    document.querySelector('[data-exportar]')?.addEventListener('click', () => exportarCsv(ctx));

    const transacoes = [...ctx.transacoes].reverse();

    if (!transacoes.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Nenhuma transação',
        texto: 'Lance uma a uma ou cole a planilha inteira. Compra, venda, provento, bonificação, desdobramento e subscrição são reconhecidos.',
        acao: `<div class="linha-flex"><button class="btn btn-primario" data-primeira>Lançar transação</button>
               <button class="btn" data-importar-vazio>Importar planilha</button></div>`,
      })}</div>`;
      raiz.querySelector('[data-primeira]').addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));
      raiz.querySelector('[data-importar-vazio]').addEventListener('click', () => abrirImportacao(ctx.carteira.id));
      return [];
    }

    const tickers = [...new Set(transacoes.map((t) => t.ticker))].sort();

    raiz.innerHTML = `
      <div class="cartao">
        <div class="cartao-cabeca">
          <div class="linha-flex" style="flex-wrap:wrap;gap:8px">
            <div class="busca">
              ${icone('lupa')}
              <input class="entrada" id="f-busca" placeholder="Buscar ativo ou observação" style="width:240px">
            </div>
            <select class="entrada" id="f-tipo" style="width:auto">
              <option value="">Todos os tipos</option>
              ${Object.entries(TIPOS).map(([id, meta]) => `<option value="${id}">${meta.rotulo}</option>`).join('')}
            </select>
            <select class="entrada" id="f-ticker" style="width:auto">
              <option value="">Todos os ativos</option>
              ${tickers.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
            </select>
          </div>
          <span class="rotulo" id="f-contagem">${transacoes.length} lançamentos</span>
        </div>
        <div class="cartao-corpo sem-respiro">
          <div class="tabela-envolve" id="lista-tx"></div>
        </div>
      </div>`;

    const lista = $('#lista-tx', raiz);

    function desenharLista() {
      const busca = $('#f-busca', raiz).value.trim().toUpperCase();
      const tipo = $('#f-tipo', raiz).value;
      const ticker = $('#f-ticker', raiz).value;

      const filtradas = transacoes.filter((t) =>
        (!tipo || t.tipo === tipo)
        && (!ticker || t.ticker === ticker)
        && (!busca || t.ticker.includes(busca) || (t.obs || '').toUpperCase().includes(busca)));

      $('#f-contagem', raiz).textContent = `${filtradas.length} de ${transacoes.length} lançamentos`;

      if (!filtradas.length) { lista.innerHTML = estadoVazio({ titulo: 'Nada com esse filtro' }); return; }

      lista.innerHTML = `<table class="tabela">
        <thead><tr>
          <th>Data</th><th>Tipo</th><th>Ativo</th><th>Qtd</th><th>Preço</th><th>Taxas</th><th>Total</th><th>Observação</th><th></th>
        </tr></thead>
        <tbody>
          ${filtradas.map((t) => {
            const total = valorDaTransacao(t);
            const ehEvento = t.tipo === 'desdobramento' || t.tipo === 'grupamento';
            return `<tr data-id="${t.id}" style="cursor:pointer">
              <td class="texto mudo">${fmtData(t.dt)}</td>
              <td class="texto"><span class="tag ${TIPOS[t.tipo].classe}">${TIPOS[t.tipo].rotulo}${t.provTipo === 'jcp' ? ' · JCP' : ''}</span></td>
              <td class="texto"><b>${esc(t.ticker)}</b></td>
              <td>${ehEvento ? `<span class="mudo-2">×${numero(t.fator || 1, 2)}</span>` : fmtQtd(t.qtd)}</td>
              <td>${ehEvento ? '–' : numero(t.preco, 2)}</td>
              <td class="mudo-2">${t.taxas ? numero(t.taxas, 2) : '–'}</td>
              <td class="${total > 0 ? '' : total < 0 ? 'alta' : 'mudo-2'}">${ehEvento ? '–' : moeda(Math.abs(total), true)}</td>
              <td class="texto mudo-2 corta" style="max-width:200px">${esc(t.obs || '')}</td>
              <td><button class="btn btn-fantasma btn-icone btn-p" data-excluir="${t.id}" title="Excluir">${icone('lixo')}</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    }

    desenharLista();
    for (const id of ['f-busca', 'f-tipo', 'f-ticker']) $(`#${id}`, raiz).addEventListener('input', desenharLista);

    delegar(lista, 'click', 'tr[data-id]', async (ev, linha) => {
      const botaoExcluir = ev.target.closest('[data-excluir]');
      const transacao = transacoes.find((t) => t.id === linha.dataset.id);
      if (!transacao) return;

      if (botaoExcluir) {
        ev.stopPropagation();
        if (!await confirmar(`Excluir ${TIPOS[transacao.tipo].rotulo.toLowerCase()} de ${transacao.ticker} em ${fmtData(transacao.dt)}?`, { textoOk: 'Excluir' })) return;
        store.removerTransacao(transacao.id);
        invalidarContexto(ctx.carteira.id);
        toast('Transação excluída.', 'ok', 2000);
        await recarregar();
        return;
      }
      abrirFormularioTransacao(ctx.carteira.id, transacao);
    });

    return [];
  },
};

function exportarCsv(ctx) {
  const linhas = ['data;tipo;ativo;quantidade;preco;taxas;total;natureza;obs'];
  for (const t of ctx.transacoes) {
    linhas.push([
      fmtData(t.dt), t.tipo, t.ticker,
      String(t.qtd).replace('.', ','),
      String(t.preco).replace('.', ','),
      String(t.taxas || 0).replace('.', ','),
      String(Math.abs(valorDaTransacao(t)).toFixed(2)).replace('.', ','),
      t.provTipo || '', (t.obs || '').replace(/;/g, ','),
    ].join(';'));
  }
  const nome = `transacoes-${ctx.carteira.nome.toLowerCase().replace(/\s+/g, '-')}-${hoje()}.csv`;
  baixarArquivo(nome, `﻿${linhas.join('\n')}`, 'text/csv');
  toast('CSV exportado.', 'ok', 2200);
}
