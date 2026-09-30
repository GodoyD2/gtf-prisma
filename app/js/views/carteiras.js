// Tela de carteiras: a porta de entrada.

import * as store from '../store.js';
import * as api from '../api.js';
import { consolidar, serieDiaria } from '../engine.js';
import { indicadores } from '../metrics.js';
import { faisca, ehNovo, corDaCarteira } from '../charts.js';
import { abrirModal, fecharModal, confirmar, toast, esc, icone, delegar, estadoVazio, $ } from '../ui.js';
import { moeda, pct, dataCurta, numero } from '../fmt.js';
import { listarBenchmarks, GRUPOS, serieLivreRisco } from '../benchmarks.js';
import { ir, invalidarContexto } from '../main.js';
import { exigeLogin } from '../auth.js';

async function resumoRapido(carteira) {
  const transacoes = store.transacoes(carteira.id);
  const tickers = [...new Set(transacoes.map((t) => t.ticker).filter(Boolean))];
  if (!transacoes.length) return { vazia: true, transacoes: 0 };

  // Mesmo caminho de preço do contexto completo, para o cartão e o Resumo
  // nunca mostrarem patrimônios diferentes.
  const precos = await api.carregarPrecos(tickers);
  const consolidado = consolidar(transacoes, precos.cotacoes);
  const { pontos } = serieDiaria(transacoes, precos.series, { precosAtuais: precos.precosAtuais });

  // Comparar carteiras pelo retorno esconde quanto risco cada uma correu para
  // chegar lá. O CDI vem do cache compartilhado dos benchmarks.
  let ind = null;
  if (pontos.length >= 3) {
    try {
      const cdi = await serieLivreRisco(pontos.map((p) => p.dt));
      ind = indicadores(pontos, null, cdi);
    } catch { /* sem CDI, o cartão mostra só o retorno */ }
  }

  return {
    vazia: false,
    consolidado,
    pontos,
    ativos: consolidado.abertas.length,
    transacoes: transacoes.length,
    ultimaMov: transacoes.length ? transacoes[transacoes.length - 1].dt : null,
    retorno: pontos.length ? pontos[pontos.length - 1].acumulado : 0,
    sharpe: ind?.sharpe ?? null,
    volatilidade: ind?.volatilidade ?? null,
  };
}

function seletorBenchmarks(selecionados) {
  const lista = listarBenchmarks();
  return GRUPOS.map((grupo) => {
    const doGrupo = lista.filter((b) => b.grupo === grupo);
    if (!doGrupo.length) return '';
    return `<div>
      <div class="rotulo" style="margin-bottom:7px">${esc(grupo)}</div>
      <div class="pilulas">
        ${doGrupo.map((b) => `
          <label class="pilula ${selecionados.includes(b.id) ? 'ativa' : ''}" style="--cor:${b.cor}">
            <input type="checkbox" name="bench" value="${b.id}" ${selecionados.includes(b.id) ? 'checked' : ''} hidden>
            <span class="marca-cor"></span>${esc(b.curto)}
          </label>`).join('')}
      </div>
    </div>`;
  }).join('');
}

/* Quem não tem permissão de criar carteira compartilhada ainda cria as privadas dele. */
const soPrivada = (carteira) => !carteira && store.meuAcesso() && !store.meuAcesso().criar;

function formularioCarteira(carteira = null) {
  const cores = store.CORES_CARTEIRA || [];
  const selecionados = carteira?.benchmarks || ['ibov', 'cdi'];
  return `
    <div class="campo">
      <label for="f-nome">Nome</label>
      <input class="entrada" id="f-nome" name="nome" value="${esc(carteira?.nome || '')}" placeholder="Dividendos, Agressiva, BDRs..." maxlength="40" required>
    </div>
    <div class="campo">
      <label for="f-desc">Descrição</label>
      <input class="entrada" id="f-desc" name="descricao" value="${esc(carteira?.descricao || '')}" placeholder="Opcional" maxlength="120">
    </div>
    <div class="campo">
      <label>Cor</label>
      <div class="pilulas">
        ${cores.map((cor, i) => `
          <label class="pilula ${(carteira?.cor || cores[0]) === cor ? 'ativa' : ''}" style="--cor:${corDaCarteira(cor)};width:32px;justify-content:center">
            <input type="radio" name="cor" value="${cor}" ${(carteira?.cor || cores[0]) === cor ? 'checked' : ''} hidden>
            <span class="marca-cor"></span>
          </label>`).join('')}
      </div>
    </div>
    ${exigeLogin() ? `<div class="campo">
      <label class="pilula ${carteira?.privada || soPrivada(carteira) ? 'ativa' : ''}" style="align-self:flex-start">
        <input type="checkbox" name="privada" ${carteira?.privada || soPrivada(carteira) ? 'checked' : ''} ${soPrivada(carteira) ? 'disabled' : ''} hidden>
        <svg width="14" height="14"><use href="#i-cadeado"/></svg> Privada
      </label>
      <div class="ajuda">Só o seu login vê e edita. As outras contas não recebem esta carteira do servidor.</div>
    </div>` : ''}
    <div class="campo">
      <label>Benchmarks desta carteira</label>
      <div class="ajuda">Aparecem sobrepostos no gráfico de rentabilidade. O CDI entra sempre no cálculo de Sharpe e alfa.</div>
      <div class="empilha" style="gap:14px;margin-top:4px">${seletorBenchmarks(selecionados)}</div>
    </div>`;
}

function ligarPilulas(raiz) {
  delegar(raiz, 'change', 'input[type=checkbox], input[type=radio]', (ev, campo) => {
    const pilula = campo.closest('.pilula');
    if (!pilula) return;
    if (campo.type === 'radio') {
      for (const outra of raiz.querySelectorAll(`input[name="${campo.name}"]`)) outra.closest('.pilula')?.classList.remove('ativa');
    }
    pilula.classList.toggle('ativa', campo.checked);
  });
}

function abrirFormulario(carteira = null) {
  const fundo = abrirModal({
    titulo: carteira ? 'Editar carteira' : 'Nova carteira',
    corpo: `<form id="form-carteira" class="empilha" style="gap:16px">${formularioCarteira(carteira)}</form>`,
    pe: `${carteira ? '<div class="cresce"><button class="btn btn-perigo btn-p" data-excluir>Excluir carteira</button></div>' : ''}
         <button class="btn" data-cancelar>Cancelar</button>
         <button class="btn btn-primario" data-salvar>${carteira ? 'Salvar' : 'Criar carteira'}</button>`,
  });

  ligarPilulas(fundo);

  const salvar = async () => {
    const form = fundo.querySelector('#form-carteira');
    const nome = form.nome.value.trim();
    if (!nome) { toast('Dê um nome pra carteira.', 'alerta'); form.nome.focus(); return; }

    const benchmarks = [...form.querySelectorAll('input[name=bench]:checked')].map((i) => i.value);
    const dados = {
      nome,
      descricao: form.descricao.value.trim(),
      cor: form.querySelector('input[name=cor]:checked')?.value,
      benchmarks: benchmarks.length ? benchmarks : ['ibov', 'cdi'],
      ...(form.privada ? { privada: form.privada.checked || soPrivada(carteira) } : {}),
    };

    if (carteira) {
      store.atualizarCarteira(carteira.id, dados);
      invalidarContexto(carteira.id);
      toast('Carteira atualizada.', 'ok', 2200);
    } else {
      const nova = store.criarCarteira(dados);
      toast(`Carteira ${nova.nome} criada.`, 'ok', 2200);
      fecharModal();
      ir('transacoes', nova.id);
      return;
    }
    fecharModal();
    await store.garantirGravado();
    location.reload();
  };

  fundo.querySelector('[data-salvar]').addEventListener('click', salvar);
  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
  fundo.querySelector('#form-carteira').addEventListener('submit', (ev) => { ev.preventDefault(); salvar(); });

  fundo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
    fecharModal();
    const total = store.transacoes(carteira.id).length;
    const certeza = await confirmar(
      `Apagar a carteira "${carteira.nome}" e as ${total} transações dela. Não dá pra desfazer.`,
      { textoOk: 'Apagar carteira' },
    );
    if (!certeza) return;
    store.removerCarteira(carteira.id);
    await store.garantirGravado();
    invalidarContexto();
    toast('Carteira apagada.', 'ok', 2200);
    location.hash = '#/carteiras';
    location.reload();
  });
}

export default {
  precisaCarteira: false,

  titulo: () => `<h1>Carteiras</h1><span class="rotulo">GTF Capital</span>`,

  acoes: () => `
    <button class="btn btn-fantasma btn-icone" data-acao="tema" title="Alternar tema">${icone('tema')}</button>
    <button class="btn btn-primario" data-nova>${icone('mais')} Nova carteira</button>`,

  async montar(raiz) {
    const carteiras = store.carteiras();

    document.querySelector('[data-nova]')?.addEventListener('click', () => abrirFormulario());

    if (!carteiras.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Nenhuma carteira ainda',
        texto: 'Crie a primeira carteira e comece a lançar as transações. O histórico, os proventos e a comparação com benchmark saem daí.',
        acao: '<button class="btn btn-primario" data-nova-vazio>Criar a primeira carteira</button>',
      })}</div>`;
      raiz.querySelector('[data-nova-vazio]').addEventListener('click', () => abrirFormulario());
      return [];
    }

    raiz.innerHTML = `<div class="carteiras-grade" id="grade"></div>`;
    const grade = $('#grade', raiz);

    // Novo: a cor da carteira vira a série equivalente (filete, ponto e faísca).
    const novo = ehNovo();

    for (const carteira of carteiras) {
      const cor = corDaCarteira(carteira.cor);
      const cartao = document.createElement('div');
      cartao.className = 'carteira-cartao';
      cartao.style.setProperty('--cor', cor);
      cartao.dataset.id = carteira.id;
      cartao.innerHTML = `
        <span class="faixa-cor"></span>
        <div class="entre" style="align-items:flex-start">
          <div class="empilha" style="gap:2px;min-width:0">
            <div class="carteira-nome corta">${novo ? '<span class="carteira-ponto" aria-hidden="true"></span>' : ''}${carteira.privada ? `<span title="Privada: só o seu login vê" style="display:inline-flex;vertical-align:-2px;margin-right:6px;color:var(--txt-3)"><svg width="13" height="13"><use href="#i-cadeado"/></svg></span>` : ''}${esc(carteira.nome)}</div>
            <div class="carteira-meta">${esc(carteira.descricao || 'carregando...')}</div>
          </div>
          ${store.podeEditar(carteira.id) ? `<button class="btn btn-fantasma btn-icone btn-p" data-editar title="Editar">${icone('editar')}</button>` : '<span class="mudo-2" style="font-size:11px" title="Seu acesso a esta carteira é só de leitura">leitura</span>'}
        </div>
        <div class="empilha" style="gap:10px">
          <div class="esqueleto" style="height:26px;width:60%"></div>
          <div class="esqueleto" style="height:34px"></div>
        </div>`;
      grade.appendChild(cartao);

      resumoRapido(carteira).then((resumo) => {
        const rodape = cartao.lastElementChild;
        if (resumo.vazia) {
          rodape.innerHTML = `<div class="mudo-2" style="font-size:12.5px;padding:14px 0">
            Sem transações. Abra a carteira e lance a primeira.</div>`;
          cartao.querySelector('.carteira-meta').textContent = esc(carteira.descricao || 'vazia');
          return;
        }

        const { consolidado, pontos, retorno, sharpe, volatilidade } = resumo;
        cartao.querySelector('.carteira-meta').textContent =
          `${resumo.ativos} ativos · ${resumo.transacoes} lançamentos · ${dataCurta(resumo.ultimaMov)}`;

        rodape.innerHTML = `
          <div class="carteira-linha">
            <div class="empilha" style="gap:3px">
              <span class="rotulo">Patrimônio</span>
              <span class="carteira-valor">${moeda(consolidado.patrimonio, true)}</span>
            </div>
            <div class="empilha" style="gap:3px;align-items:flex-end">
              <span class="rotulo">Rentabilidade</span>
              <span class="num ${retorno >= 0 ? 'alta' : 'baixa'}" style="font-size:15px;font-weight:500">${pct(retorno)}</span>
            </div>
          </div>
          ${faisca(pontos.map((p) => 1 + p.acumulado), novo ? { cor, altura: 40 } : { cor: carteira.cor })}
          <div class="entre" style="font-size:11.5px;padding-top:2px">
            <span class="mudo-2" title="Retorno acima do CDI dividido pela volatilidade. Quanto de prêmio por unidade de risco.">Sharpe</span>
            <span class="num">${sharpe === null ? '–' : numero(sharpe, 2)}${volatilidade === null ? '' : ` <span class="mudo-2">· vol ${pct(volatilidade, 0, false)}</span>`}</span>
          </div>
          <div class="entre" style="font-size:11.5px;padding-top:2px">
            <span class="mudo-2">Rendimento</span>
            <span class="num ${consolidado.rendimento >= 0 ? 'alta' : 'baixa'}">${moeda(consolidado.rendimento, true)}</span>
          </div>
          <div class="entre" style="font-size:11.5px">
            <span class="mudo-2">Proventos</span>
            <span class="num ouro">${moeda(consolidado.proventos, true)}</span>
          </div>`;
      }).catch(() => {
        cartao.lastElementChild.innerHTML = '<div class="mudo-2" style="font-size:12.5px">Não deu pra calcular agora.</div>';
      });
    }

    delegar(grade, 'click', '.carteira-cartao', (ev, cartao) => {
      if (ev.target.closest('[data-editar]')) {
        abrirFormulario(store.carteira(cartao.dataset.id));
        return;
      }
      ir('resumo', cartao.dataset.id);
    });

    return [];
  },
};
