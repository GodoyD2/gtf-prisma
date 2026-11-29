// O robozinho do Prisma, em todas as telas. Um painel só para o app inteiro, montado no login: a
// conversa sobrevive à troca de tela, e cada pergunta leva a tela atual (rota, carteira, alvo) para
// o servidor, que busca os dados com o acesso de quem perguntou (api/_assistente.js).
//
// Nas telas de proposta e de carta da BW a resposta pode trazer alterações; elas passam pela rota
// da BW, que confere de novo, e só com o clique em Aplicar. A tela que quiser recarregar depois de
// uma alteração registra os ganchos com `ganchosDoAssistente`.

import { esc, toast } from './ui.js';
import { cabecalho } from './auth.js';
import * as fmt from './fmt.js';
import { bonecoSvg } from './bw-boneco.js';
import { cascaLigada } from './casca-bandeira.js';
import { painelEntra, painelSai, entrarMensagem, chegou } from './motion.js';

let el = null;
let tela = {};
let ganchos = {};
let conversa = [];

const EXEMPLOS = {
  carteira: ['Como foi esta carteira no último mês?', 'Quais os destaques da carteira no ano?', 'Quem mais contribuiu e quem mais tirou no mês?'],
  ativo: ['Esta ação está cara pelos múltiplos?', 'O que as casas de research dizem dela?', 'Como está o endividamento?'],
  aprender: ['Explique ROIC de um jeito simples', 'Qual a diferença entre P/L e EV/EBITDA?'],
  'bw-propostas': ['Muda a classe do CDB do C6 para RF Pré', 'Como é calculado o spread de renda fixa deste CDB?', 'Por que o ponto principal é esse?'],
  'bw-carta': ['Encurta a manchete do cenário internacional', 'Sobe o score de RF Exterior para 85', 'Como o peso por perfil sai do score?'],
  'bw-macro': ['O que a carta vigente diz de RF Pré?', 'Como está o juro real hoje?'],
  'bw-rf': ['O que mudou no crédito nesta semana?', 'Qual a melhor LCA de 2 anos de banco Tier 1 ou 2 hoje?'],
  'bw-regras': ['Como o motor classifica um Fiagro?', 'Muda o spread de balcão para 0,5%', 'Quais tipos de fundo o motor conhece?'],
  'trade-ideas': ['Quais operações estão abertas?', 'Como foram as últimas encerradas?'],
  padrao: ['Como foi a Dividendos em outubro?', 'O que é EV/EBITDA?', 'Quais trade ideas estão abertas?'],
};
const TELAS_DE_CARTEIRA = new Set(['resumo', 'rentabilidade', 'proventos', 'transacoes', 'operacoes', 'relatorio', 'noticias']);
const exemplosDaTela = () => ganchos.exemplos || EXEMPLOS[TELAS_DE_CARTEIRA.has(tela.view) ? 'carteira' : tela.view] || EXEMPLOS.padrao;

/** Texto do modelo com o mínimo de formatação: negrito e lista com "- ". */
function formatar(t) {
  const linhas = esc(t || '').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').split('\n');
  let html = ''; let lista = false;
  for (const l of linhas) {
    const item = /^\s*[-•]\s+/.test(l);
    if (item && !lista) { html += '<ul>'; lista = true; }
    if (!item && lista) { html += '</ul>'; lista = false; }
    html += item ? `<li>${l.replace(/^\s*[-•]\s+/, '')}</li>` : l.trim() ? `<p>${l}</p>` : '';
  }
  return lista ? `${html}</ul>` : html;
}

async function postar(url, corpo) {
  const r = await fetch(url, { method: 'POST', headers: { ...(await cabecalho()), 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  let j = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

/** O main.js avisa a cada troca de tela. Os ganchos da tela anterior caem junto. */
export function telaDoAssistente(t) {
  tela = { view: t.view || null, carteira: t.carteira || null, alvo: t.alvo || null };
  ganchos = {};
  desenharExemplos();
}

/** Tela que edita dado (proposta, carta) registra como recarregar e qual a versão aberta. */
export function ganchosDoAssistente(g) {
  ganchos = g || {};
  desenharExemplos();
  return () => { if (ganchos === g) ganchos = {}; };
}

let relogio = null;
function humor(h, ms = 0) {
  if (!el) return;
  clearTimeout(relogio);
  el.classList.toggle('pensando', h === 'pensando');
  el.classList.toggle('feliz', h === 'feliz');
  if (ms) relogio = setTimeout(() => humor(null), ms);
}

function desenharExemplos() {
  const box = el?.querySelector('.bwi-assist-exemplos');
  if (!box) return;
  box.innerHTML = exemplosDaTela().map((x) => `<button type="button" class="bwi-assist-ex">${esc(x)}</button>`).join('');
}

function saudacao() {
  return `<div class="bwi-assist-oi">${bonecoSvg({ tamanho: 90 })}<p>Oi, eu sou o Carlos. Pergunte sobre carteiras, ações, indicadores, a carta macro, as regras do motor ou qualquer tela do Prisma Interno. Respondo com os números do próprio site.</p></div><div class="bwi-assist-exemplos"></div>`;
}

// --------------------------------------------------------- casca nova
// A casca (app/js/casca.js) encaixa o painel ao lado do conteúdo e o abre pelo
// botão do topo. Fora dela o painel continua flutuando, como sempre.

let abrirPainel = null;
let vendo = '';
const ouvintesDeAbertura = new Set();

export function assistenteAberto() { return !!el && !el.querySelector('.bwi-assist-painel').hidden; }

/** Abre ou fecha. `foco: false` abre sem roubar o cursor (abertura automática da casca). */
export function abrirAssistente(v = true, opcoes = {}) {
  if (!abrirPainel) return;
  abrirPainel(!!v, opcoes);
  if (v && opcoes.texto) { const campo = el.querySelector('textarea'); campo.value = opcoes.texto; campo.focus(); }
}

export function aoAbrirAssistente(fn) { ouvintesDeAbertura.add(fn); return () => ouvintesDeAbertura.delete(fn); }

/** Move o painel para dentro de `onde` (a coluna da casca) ou de volta para o body. */
export function encaixarAssistente(onde) {
  if (!el) return;
  const destino = onde || document.body;
  if (el.parentElement !== destino) destino.appendChild(el);
  el.classList.toggle('encaixado', !!onde);
}

/** Linha "vendo Dividendos, Resumo" do cabeçalho do painel. */
export function vendoNoAssistente(texto) { vendo = texto || ''; pintarVendo(); }
function pintarVendo() {
  const alvo = el?.querySelector('.bwi-assist-vendo');
  if (alvo) alvo.textContent = vendo;
}

/** Monta o robô uma vez, no login. Chamadas seguintes não fazem nada. */
export function iniciarAssistente() {
  if (el) return;
  // Cabeçalho e caixa do painel novos só com a casca; no visual anterior, os de antes.
  const casca = cascaLigada();
  el = document.createElement('div');
  el.className = 'bwi-assist';
  el.innerHTML = `<button class="bwi-assist-abrir" type="button" title="Assistente do Prisma Interno">${bonecoSvg({ tamanho: 44, rotulo: 'Assistente' })}<span>Assistente</span></button>
    <aside class="bwi-assist-painel"${casca ? ' aria-label="Carlos"' : ''} hidden>
      ${casca ? `<header><span class="bwi-assist-quem">${bonecoSvg({ tamanho: 30, rotulo: 'Carlos' })}<span class="bwi-assist-marca" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/></svg></span><span class="bwi-assist-nome"><b>Carlos</b><small class="bwi-assist-vendo"></small></span></span><span class="bwi-assist-botoes"><button class="btn btn-fantasma btn-p" type="button" data-nova title="Começar outra conversa">Nova</button><button class="btn btn-fantasma btn-p bwi-assist-fechar" type="button" data-x aria-label="Recolher o Carlos" title="Recolher o Carlos"><span>Fechar</span><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></button></span></header>`
        : `<header><span class="bwi-assist-quem">${bonecoSvg({ tamanho: 30, rotulo: 'Carlos' })}<b>Carlos</b></span><span><button class="btn btn-fantasma btn-p" type="button" data-nova title="Começar outra conversa">Nova</button><button class="btn btn-fantasma btn-p" type="button" data-x>Fechar</button></span></header>`}
      <div class="bwi-assist-msgs">${saudacao()}</div>
      ${casca ? `<form><div class="bwi-assist-caixa"><textarea class="entrada" rows="2" aria-label="Pergunte ao Carlos" placeholder="Pergunte ou peça uma mudança"></textarea><button class="btn btn-primario" type="submit">Enviar</button></div><small class="mudo-2">Responde com os dados do Prisma, no acesso do seu login.</small></form>`
        : `<form><textarea class="entrada" rows="3" placeholder="Pergunte ou peça uma mudança"></textarea><div class="bw-linha"><small class="mudo-2">Respostas com os dados do Prisma Interno, no acesso do seu login</small><button class="btn btn-primario" type="submit">Enviar</button></div></form>`}
    </aside>`;
  document.body.appendChild(el);
  const painel = el.querySelector('aside');
  const msgs = el.querySelector('.bwi-assist-msgs');
  const campo = el.querySelector('textarea');
  /*
   * Abre e fecha na mola (motion.js): encaixado na casca, a coluna inteira entra de lado;
   * solto, o painel. Fechar espera a saída curta antes de esconder, e quem reabre no meio
   * dela cancela o esconder.
   */
  let saida = 0;
  let fechando = false;
  const abrir = (v, { foco = true } = {}) => {
    const alvo = el.classList.contains('encaixado') ? el : painel;
    const mudou = painel.hidden === v;
    const aplicar = () => {
      painel.hidden = !v;
      el.querySelector('.bwi-assist-abrir').hidden = v;
      if (v) { humor('feliz', 900); if (foco) campo.focus(); }
      if (mudou) for (const fn of ouvintesDeAbertura) { try { fn(v); } catch { /* ouvinte não derruba o painel */ } }
    };
    const minha = ++saida;
    const interrompeu = fechando;
    fechando = false;
    if (!v && mudou) { fechando = true; painelSai(alvo).then(() => { if (minha === saida) { fechando = false; aplicar(); } }); return; }
    aplicar();
    if (v && (mudou || interrompeu)) painelEntra(alvo);
  };
  abrirPainel = abrir;
  pintarVendo();
  el.querySelector('.bwi-assist-abrir').addEventListener('click', () => abrir(true));
  el.querySelector('[data-x]').addEventListener('click', () => abrir(false));
  el.querySelector('[data-nova]').addEventListener('click', () => { conversa = []; msgs.innerHTML = saudacao(); desenharExemplos(); });
  msgs.addEventListener('click', (e) => { const b = e.target.closest('.bwi-assist-ex'); if (b) { campo.value = b.textContent; campo.focus(); } });
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.querySelector('form').requestSubmit(); } });
  desenharExemplos();

  // Mensagem nova sobe de baixo e as anteriores sobem junto (FLIP, motion.js).
  const mensagem = (quem, html) => entrarMensagem(msgs, () => { const d = document.createElement('div'); d.className = `bwi-assist-msg ${quem}`; d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; });

  el.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pergunta = campo.value.trim();
    if (!pergunta) return;
    campo.value = '';
    msgs.querySelector('.bwi-assist-exemplos')?.remove();
    mensagem('eu', esc(pergunta));
    const espera = mensagem('ia', '<span class="bwi-assist-pontos"><i></i><i></i><i></i></span>');
    humor('pensando');
    const rota = { ...tela };
    try {
      const r = await postar('/api/assistente', { pergunta, historico: conversa, rota });
      conversa.push({ quem: 'eu', texto: pergunta }, { quem: 'ia', texto: r.resposta });
      humor('feliz', 1200);
      const validas = (r.acoes || []).filter((a) => !a.recusa);
      const recusadas = (r.acoes || []).filter((a) => a.recusa);
      espera.innerHTML = `${formatar(r.resposta)}
        ${validas.length ? `<div class="bwi-assist-acoes">${validas.map((a, i) => `<label><input type="checkbox" data-i="${i}" checked> ${esc(a.descricao)}</label>`).join('')}<button class="btn btn-primario btn-p" type="button" data-aplicar>Aplicar ${validas.length === 1 ? 'a alteração' : `as ${validas.length} alterações`}</button></div>` : ''}
        ${recusadas.length ? `<small class="mudo-2">Não aplicável: ${recusadas.map((a) => esc(a.recusa)).join('; ')}.</small>` : ''}
        <small class="mudo-2 bwi-assist-custo">US$ ${fmt.numero(r.custo || 0, 3)}</small>`;
      chegou(espera);
      msgs.scrollTop = msgs.scrollHeight;
      espera.querySelector('[data-aplicar]')?.addEventListener('click', async (e) => {
        const escolhidas = [...espera.querySelectorAll('input[data-i]:checked')].map((c) => validas[Number(c.dataset.i)]);
        if (!escolhidas.length) return;
        e.target.disabled = true;
        try {
          // Regra do motor vai para a rota das regras (versão nova); o resto, para a proposta ou a carta aberta.
          const deRegra = escolhidas.filter((a) => a.tipo === 'regra');
          const daTela = escolhidas.filter((a) => a.tipo !== 'regra');
          let total = 0; let refazer = false; let versaoRegras = null;
          if (deRegra.length) { const x = await postar('/api/bw?acao=regras-aplicar', { acoes: deRegra }); total += x.aplicadas; versaoRegras = x.versao; }
          if (daTela.length) {
            const q = r.tipoBw === 'proposta' ? new URLSearchParams({ acao: 'proposta-assistente-aplicar', id: rota.alvo }) : new URLSearchParams({ acao: 'assistente-aplicar', mes: rota.alvo });
            const x = await postar(`/api/bw?${q}`, { versao: ganchos.versao?.(), acoes: daTela });
            total += x.aplicadas; refazer = x.refazerRedacao;
          }
          espera.querySelector('.bwi-assist-acoes').innerHTML = `<span class="bwp-ok">Aplicado: ${total} alteração(ões).${versaoRegras ? ` Regras na versão ${versaoRegras}.` : ''}${refazer ? ' Refaça a redação para o texto acompanhar o score.' : ''}</span>`;
          toast('Alteração aplicada.', 'ok');
          humor('feliz', 2000);
          await ganchos.aoAplicar?.();
        } catch (erro) {
          e.target.disabled = false;
          toast(`Carlos: ${erro.message}`, 'erro', 8000);
        }
      });
    } catch (erro) {
      espera.innerHTML = `<span class="baixa">${esc(erro.message)}</span>`;
      humor(null);
    }
  });
}
