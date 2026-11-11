// Tela Mercado (#/ativo) e página da empresa (#/ativo/PETR4).
//
// Sem ticker é a entrada do Estudo: a busca por qualquer papel, o humor do
// último pregão, quem mais subiu no dia e no ano, o mapa de setores, as
// estratégias prontas e o tamanho do acervo de research. Com ticker, a tela só
// abre a página da empresa, que mora em app/js/ativo/pagina.js com as abas.
//
// O Mercado responde a pergunta de quem chega sem papel em mente e manda para
// a lista inteira em Encontrar ações (setor já marcado, estratégia já ligada).
// Não recalcula nada: rankings e amplitude vêm prontos de /api/ativo, e os
// setores, de /api/ativo?setores=1.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, delegar } from '../ui.js';
import {
  pegarAtivo, campoDeBusca, recado, linkEmpresa, limparTicker, nomeSetor, nomeBonito, nomesCurtosDoSetor,
} from '../ativo/comum.js';
import { pedirBuscaAvancada, pedirEstrategia, ESTRATEGIAS } from './acoes-v5.js';
import { primeiraVez, entradaEmCascata, chegou } from '../motion.js';

const fin = Number.isFinite;

// ===========================================================================
// Rankings
// ===========================================================================

/*
 * Os dois rankings do Mercado, ligados à chave do catálogo que os ordena: é
 * ela que vira a ordem (e a coluna) de Encontrar ações no "ver todas". O corte
 * de liquidez é o mesmo do servidor e vem de `criterios`.
 */
const RANKINGS = {
  maioresAltasDia: { titulo: 'Maiores altas do pregão', chave: 'd1', casas: 2 },
  maioresAltasAno: { titulo: 'Maiores altas no ano', chave: 'ytd', casas: 1 },
};

const LINHAS_POR_RANKING = 5;

// ===========================================================================
// Base de preço
// ===========================================================================

/* A tolerância de sempre da tela: mais de três pregões é base parada. */
const PREGOES_DE_TOLERANCIA = 3;

function pregoesDesde(iso) {
  if (!iso) return null;
  const fim = new Date();
  let n = 0;
  for (const d = new Date(`${iso}T12:00:00`); d < fim; d.setDate(d.getDate() + 1)) {
    const dia = d.getDay();
    if (dia !== 0 && dia !== 6) n++;
  }
  // O próprio dia do fechamento não conta como atraso.
  return Math.max(0, n - 1);
}

function avisoDeBase(dataPreco) {
  const atraso = pregoesDesde(dataPreco);
  if (atraso === null || atraso <= PREGOES_DE_TOLERANCIA) return '';
  return recado(`Base de preços no fechamento de ${fmt.data(dataPreco)}, há ${atraso} pregões: rankings, retornos e múltiplos usam esse fechamento até a próxima atualização.`);
}

/** "R$ 1 milhão", "R$ 500 mil": o corte de liquidez escrito como se fala. */
function reaisPorExtenso(v) {
  if (!fin(v) || v <= 0) return null;
  if (v >= 1e9) return `R$ ${fmt.numero(v / 1e9, v % 1e9 ? 1 : 0)} ${v >= 2e9 ? 'bilhões' : 'bilhão'}`;
  if (v >= 1e6) return `R$ ${fmt.numero(v / 1e6, v % 1e6 ? 1 : 0)} ${v >= 2e6 ? 'milhões' : 'milhão'}`;
  if (v >= 1e3) return `R$ ${fmt.numero(v / 1e3, 0)} mil`;
  return fmt.moeda(v, true);
}

/*
 * O tamanho do universo vai no title do campo de busca: embaixo dele era uma
 * frase fixa que ninguém lia duas vezes.
 */
function tamanhoDoUniverso(busca = []) {
  const comResearch = busca.filter((i) => i.r).length;
  const porTipo = busca.reduce((acc, i) => ({ ...acc, [i.k]: (acc[i.k] || 0) + 1 }), {});
  const partes = [
    porTipo.acao || porTipo.unit ? `${fmt.numero((porTipo.acao || 0) + (porTipo.unit || 0), 0)} ações e units` : '',
    porTipo.bdr ? `${fmt.numero(porTipo.bdr, 0)} BDRs` : '',
    porTipo.etf ? `${fmt.numero(porTipo.etf, 0)} ETFs` : '',
  ].filter(Boolean);
  if (!partes.length) return 'Universo de papéis indisponível';
  return `${partes.join(', ')} com preço na B3${comResearch ? `, ${fmt.numero(comResearch, 0)} com research no acervo` : ''}`;
}

// ===========================================================================
// Cartões
// ===========================================================================

function pregaoHtml(mercado) {
  const a = mercado?.amplitude;
  if (!a || !fin(a.altas) || !fin(a.baixas)) {
    return `<section class="es-cartao es-pregao"><h2>Pregão</h2>${recado('Sem amplitude calculada para o último pregão.')}</section>`;
  }
  const estaveis = fin(a.estaveis) ? a.estaveis : 0;
  const total = a.altas + a.baixas + estaveis;
  const liquidez = reaisPorExtenso(mercado?.criterios?.liquidezMinima);
  const linhas = [
    fin(a.acimaMm200Pct)
      ? `<div class="es-par" title="último fechamento acima da média móvel de 200 pregões"><span>Acima da média de 200 dias</span><b>${fmt.pct(a.acimaMm200Pct, 1, false)}</b></div>`
      : '',
    `<div class="es-par"${liquidez ? ` title="${esc(`ações e units com liquidez média acima de ${liquidez} por dia`)}"` : ''}><span>Papéis contados</span><b>${fmt.numero(fin(a.papeis) ? a.papeis : total, 0)}</b></div>`,
  ].join('');
  return `<section class="es-cartao es-pregao">
    <h2>Pregão</h2>
    <div class="es-pregao-nums">
      <span><b class="alta">${fmt.numero(a.altas, 0)}</b> altas</span>
      <span><b class="baixa">${fmt.numero(a.baixas, 0)}</b> baixas</span>
      <span><b>${fmt.numero(estaveis, 0)}</b> ${estaveis === 1 ? 'estável' : 'estáveis'}</span>
    </div>
    <div class="es-pregao-barra" role="img" aria-label="${a.altas} altas, ${estaveis} estáveis e ${a.baixas} baixas">
      <span class="es-b-alta" style="flex:${a.altas}"></span>
      ${estaveis ? `<span class="es-b-estavel" style="flex:${estaveis}"></span>` : ''}
      <span class="es-b-baixa" style="flex:${a.baixas}"></span>
    </div>
    ${linhas}
  </section>`;
}

function rankingHtml(nome, mercado) {
  const cfg = RANKINGS[nome];
  const lista = (mercado?.rankings?.[nome] || []).slice(0, LINHAS_POR_RANKING);
  const descricao = mercado?.criterios?.rankings?.[nome]?.descricao || '';
  const linhas = lista.map((item) => {
    const t = item.t || item.p;
    return `<li><a href="${linkEmpresa(t)}"><b>${esc(t)}</b><span>${esc(nomeBonito(item.n, t))}</span>${fin(item.v)
      ? `<strong class="${fmt.classeSinal(item.v)}">${fmt.pct(item.v, cfg.casas)}</strong>`
      : '<strong>–</strong>'}</a></li>`;
  }).join('');
  return `<section class="es-cartao es-rank">
    <div class="es-rank-cab"><h2${descricao ? ` title="${esc(descricao)}"` : ''}>${esc(cfg.titulo)}</h2>
      <a href="#/acoes" data-ver="${nome}">ver todas</a></div>
    ${linhas ? `<ul>${linhas}</ul>` : recado('Nenhum papel passa no critério hoje.')}
  </section>`;
}

/*
 * A cor do setor em cinco degraus, pelos mesmos cortes da régua de 12 meses do
 * mapa completo (30% é onde a cor satura): alta forte a partir de 30%, média a
 * partir de 10%, fraca abaixo disso; queda forte a partir de 15%.
 */
function degrauDoSetor(r) {
  if (!fin(r)) return 'sem';
  if (r >= 0.30) return 'forte';
  if (r >= 0.10) return 'media';
  if (r >= 0) return 'fraca';
  return r > -0.15 ? 'queda' : 'queda-forte';
}

function mapaHtml(arvore) {
  const setores = (arvore || []).filter((n) => fin(n.valorDeMercado) && n.valorDeMercado > 0)
    .sort((a, b) => b.valorDeMercado - a.valorDeMercado);
  if (!setores.length) return '';
  const ladrilhos = setores.map((n) => {
    const r = n.retornos?.a1;
    const nome = nomeSetor(n.nome);
    const retorno = fin(r) ? fmt.pct(r, 1) : null;
    // O nome inteiro e o número vão sempre na dica: no ladrilho estreito o nome é abreviado ou sai (`ajustarLadrilhos`).
    const titulo = `${nome}: ${retorno ? `${retorno} em 12 meses, ` : ''}${fmt.moedaCurta(n.valorDeMercado)} em ${fmt.numero(n.empresas, 0)} empresas`;
    const nomes = [nome, ...nomesCurtosDoSetor(nome)];
    // A largura é o valor de mercado em dezenas de bilhões; o mínimo do CSS segura o setor pequeno.
    return `<a class="es-setor es-setor-${degrauDoSetor(r)}" href="#/acoes" data-setor="${esc(n.nome)}" data-nomes="${esc(JSON.stringify(nomes))}"
      style="flex-grow:${Math.max(1, Math.round(n.valorDeMercado / 1e10))}" title="${esc(titulo)}" aria-label="${esc(titulo)}">
      <span class="es-setor-nome">${esc(nome)}</span>
      <span class="es-setor-ret">${retorno || '–'}</span>
    </a>`;
  }).join('');
  return `<section class="es-cartao es-mapa">
    <div class="es-cab"><h2>Mapa de setores</h2><span>12 meses, largura pelo valor de mercado, cor pelo retorno</span></div>
    <div class="es-setores">${ladrilhos}</div>
    <p class="es-mapa-pe">Clicar num setor abre Encontrar ações já filtrado por ele.</p>
  </section>`;
}

// Até três linhas de nome por ladrilho: mais que isso estica a fileira inteira por causa de um setor.
const LINHAS_DE_NOME = 3;

/*
 * Nenhum texto passa da borda do ladrilho.
 *
 * A largura de cada um vem do valor de mercado, então setor pequeno fica
 * estreito e o nome inteiro não cabe ("Tecnologia da Informação",
 * "Comunicações"). Para cada ladrilho tenta-se o nome inteiro, depois as
 * formas curtas, da mais comprida para a mais curta; se nenhuma cabe, fica só
 * o percentual, e se nem ele cabe o ladrilho fica só com a cor. Quem mede é o
 * navegador (scrollWidth contra clientWidth de cada texto), com a fonte da tela.
 * Roda de novo quando a largura do mapa muda.
 */
function ajustarLadrilhos(caixa) {
  for (const ladrilho of caixa.querySelectorAll('.es-setor')) {
    const nome = ladrilho.querySelector('.es-setor-nome');
    const retorno = ladrilho.querySelector('.es-setor-ret');
    if (!nome || !retorno) continue;
    let nomes = [];
    try { nomes = JSON.parse(ladrilho.dataset.nomes || '[]'); } catch { /* fica sem nome */ }
    nome.hidden = false;
    retorno.hidden = false;
    const alturaDaLinha = parseFloat(getComputedStyle(nome).lineHeight) || 16;
    // Mede cada texto contra a própria caixa (a área útil, sem o respiro do ladrilho): encostar na borda já é não caber.
    const cabe = () => nome.scrollWidth <= nome.clientWidth && nome.offsetHeight <= alturaDaLinha * LINHAS_DE_NOME + 1;
    let coube = false;
    for (const texto of nomes) {
      nome.textContent = texto;
      if (cabe()) { coube = true; break; }
    }
    if (!coube) {
      nome.hidden = true;
      if (retorno.scrollWidth > retorno.clientWidth) retorno.hidden = true;
    }
  }
}

function estrategiasHtml() {
  return `<section class="es-cartao es-estr">
    <h2>Estratégias prontas</h2>
    <div class="es-chips">${ESTRATEGIAS.map((e) => `<a class="es-chip" href="#/acoes" data-estrategia="${esc(e.id)}" title="${esc(e.descricao)}">${esc(e.rotulo)}</a>`).join('')}</div>
  </section>`;
}

/*
 * Só o tamanho do acervo e a data do relatório mais recente: é o que diz se
 * vale a pena pesquisar. Sincronização, fila de extração e arquivos ilegíveis
 * são assunto da Saúde dos dados.
 */
function researchHtml(hub) {
  const acervo = hub.acervo || {};
  if (!fin(acervo.documentos)) return '';
  const ultimo = (hub.cobertos || []).map((c) => c.ultimo).filter(Boolean).sort().pop() || null;
  return `<section class="es-cartao es-research">
    <h2>Research</h2>
    <div class="es-research-num">${fmt.numero(acervo.documentos, 0)} relatórios</div>
    <div class="es-research-nota">no acervo${ultimo ? `, o último de ${fmt.data(ultimo)}` : ''}</div>
    <a class="es-link" href="#/research">Pesquisar relatórios</a>
  </section>`;
}

// ===========================================================================
// Mercado
// ===========================================================================

async function montarHub(raiz) {
  // Esqueleto com o desenho da tela (busca, três cartões, mapa) enquanto a base chega.
  raiz.innerHTML = `<div class="es es-mercado mo-esq" aria-busy="true" aria-label="Carregando o mercado">
    <div class="esqueleto" style="height:56px;border-radius:14px"></div>
    <div class="es-linha">${'<div class="es-cartao esqueleto" style="min-height:260px;border-color:transparent"></div>'.repeat(3)}</div>
    <div class="es-cartao esqueleto" style="min-height:190px;border-color:transparent"></div>
  </div>`;

  let hub;
  try {
    hub = await pegarAtivo();
  } catch (erro) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({
      titulo: 'Base de ações indisponível',
      texto: `Não consegui ler o universo de papéis (${erro.message}). Ele é gerado por "npm run universo" e o acervo por "npm run sellside".`,
    })}</div>`;
    return () => {};
  }
  // A pessoa pode ter trocado de tela enquanto a resposta vinha.
  if (!raiz.isConnected) return () => {};

  const limpezas = [];
  let vivo = true;
  const mercado = hub.mercado || {};
  const dataDoPregao = mercado.amplitude?.data || hub.dataPreco || null;
  const subtitulo = document.querySelector('#topo-titulo [data-es-sub]');
  if (subtitulo && dataDoPregao) subtitulo.textContent = `pregão de ${fmt.data(dataDoPregao)}`;

  const primeira = primeiraVez('mercado');
  raiz.innerHTML = `<div class="es es-mercado">
    ${avisoDeBase(hub.dataPreco)}
    <div class="es-busca" id="ac-hub-campo"></div>
    <div class="es-linha">
      ${pregaoHtml(mercado)}
      ${rankingHtml('maioresAltasDia', mercado)}
      ${rankingHtml('maioresAltasAno', mercado)}
    </div>
    <div id="ac-hub-mapa"><div class="es-cartao es-carregando es-mapa-espera esqueleto" style="border-color:transparent"></div></div>
    <div class="es-linha">
      ${estrategiasHtml()}
      ${researchHtml(hub)}
    </div>
  </div>`;

  const campo = campoDeBusca({
    lista: hub.busca || [],
    grande: true,
    autofoco: true,
    limite: 10,
    placeholder: "Ticker ou nome da empresa: PETR4, Rede D'Or, Itaú",
  });
  campo.entrada.title = tamanhoDoUniverso(hub.busca);
  raiz.querySelector('#ac-hub-campo').appendChild(campo.el);
  chegou(raiz.firstElementChild);
  limpezas.push(campo.destruir);

  // "ver todas": a lista inteira do ranking, na mesma ordem e com o mesmo corte de liquidez.
  delegar(raiz, 'click', '[data-ver]', (ev, el) => {
    const nome = el.dataset.ver;
    const cfg = RANKINGS[nome];
    if (!cfg) return;
    ev.preventDefault();
    const criterios = mercado.criterios;
    const descricao = criterios?.rankings?.[nome]?.descricao;
    pedirBuscaAvancada({
      tipo: 'acoes',
      liquidezMin: fin(criterios?.liquidezMinima) ? criterios.liquidezMinima : 0,
      ordem: { chave: cfg.chave, dir: 'desc' },
      nota: `Ordenado como o ranking “${cfg.titulo}” do Mercado${descricao ? `: ${descricao}` : ''}.`,
    });
  });

  delegar(raiz, 'click', '[data-setor]', (ev, el) => {
    ev.preventDefault();
    pedirBuscaAvancada({ setores: [el.dataset.setor] });
  });

  delegar(raiz, 'click', '[data-estrategia]', (ev, el) => {
    ev.preventDefault();
    pedirEstrategia(el.dataset.estrategia);
  });

  // O mapa chega depois: sem a árvore de setores o resto da tela já está de pé.
  pegarAtivo({ setores: 1 })
    .then((d) => {
      if (!vivo) return;
      const caixa = raiz.querySelector('#ac-hub-mapa');
      if (!caixa) return;
      caixa.innerHTML = mapaHtml(d?.arvore);
      const ladrilhos = caixa.querySelector('.es-setores');
      if (!ladrilhos) return;
      ajustarLadrilhos(ladrilhos);
      // Primeira vez no Mercado nesta sessão: os ladrilhos crescem em cascata pela posição.
      if (primeira) entradaEmCascata(ladrilhos, ladrilhos.querySelectorAll('.es-setor'), { escala: 0.9, atrasoMax: 170 });
      else chegou(caixa);
      // A largura dos ladrilhos muda com a janela (e com o Carlos abrindo ao lado): o nome é escolhido de novo.
      if (typeof ResizeObserver === 'function') {
        const observador = new ResizeObserver(() => ajustarLadrilhos(ladrilhos));
        observador.observe(ladrilhos);
        limpezas.push(() => observador.disconnect());
      }
      // Com a fonte de reserva o texto é mais estreito: mede de novo quando a fonte da tela chega.
      document.fonts?.ready.then(() => { if (vivo && ladrilhos.isConnected) ajustarLadrilhos(ladrilhos); }).catch(() => {});
    })
    .catch(() => {
      const caixa = raiz.querySelector('#ac-hub-mapa');
      if (vivo && caixa) caixa.innerHTML = '';
    });

  // Encontrar ações pede a tabela do universo; pedida daqui, ela já está no cache quando a pessoa chega lá.
  pegarAtivo({ universo: 1 }).catch(() => {});

  limpezas.push(() => { vivo = false; });
  return () => limpezas.forEach((f) => { try { f(); } catch { /* segue limpando */ } });
}

// ===========================================================================
// Página da empresa
// ===========================================================================

/*
 * A página da empresa é importada sob demanda.
 *
 * Ela arrasta as abas e os gráficos, e o Mercado não precisa de nada disso.
 * O motivo principal, porém, é isolamento: um erro de carga nesses módulos
 * derrubaria, num import estático, o main.js inteiro (que importa esta tela),
 * e o painel abriria em branco em todas as rotas. Sob demanda, o erro fica
 * contido nesta tela e é dito nela.
 */
async function montarEmpresa(raiz, ctx, estado) {
  let modulo;
  try {
    modulo = await import('../ativo/pagina-v5.js');
  } catch (erro) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({
      titulo: 'Página da empresa indisponível',
      texto: `O módulo da página não carregou (${erro.message}). Recarregue a tela; se persistir, é erro de código.`,
      acao: '<a class="btn" href="#/ativo">Voltar ao mercado</a>',
    })}</div>`;
    return () => {};
  }
  return modulo.montarPaginaDaEmpresa(raiz, ctx, estado);
}

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  titulo: (ctx, estado) => {
    const ticker = limparTicker(estado?.ticker);
    // Na página da empresa a casca esconde este cabeçalho: o título é o da própria página.
    // No Mercado, a data do pregão chega com os dados e é escrita no `montar`.
    return ticker
      ? `<h1>Mercado</h1><span class="rotulo sub">${esc(ticker)}</span>`
      : '<h1>Mercado</h1><span class="sub" data-es-sub></span>';
  },

  async montar(raiz, ctx, estado) {
    if (estado?.ticker) return montarEmpresa(raiz, ctx, estado);
    return montarHub(raiz);
  },
};
