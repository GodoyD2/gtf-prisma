/* Histórico das recomendações da equipe (#/historico-recomendacoes e a seção da página da ação), desde 24/11/2026.
 * Pedido do dono: cada mudança de recomendação e de alvo dos Guias, com a data e o retorno desde então contra o Ibovespa,
 * TODAS as recomendações, sem filtro (a regra do placar das Trade Ideas).
 *
 * Os números saem prontos de historico/recomendacoes/<livro>.json (scripts/site-recomendacoes.mjs, toda noite). Esta tela
 * só desenha. Na página da ação, a seção entra separada do bloco "Nossa visão" (que é de outra frente), antes das
 * Notícias, e só para quem tem recomendação registrada.
 *
 * Sem export: script comum, deixa tudo em PrismaRecomendacoes.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const cache = new Map();
  const baixar = (livro) => {
    if (!cache.has(livro)) cache.set(livro, fetch(`/historico/recomendacoes/${livro}.json`).then((r) => (r.ok ? r.text() : null)).then((t) => { try { const j = JSON.parse(t); return Array.isArray(j?.entradas) ? j : null; } catch (e) { return null; } }).catch(() => null).then((j) => { if (!j) cache.delete(livro); return j; }));
    return cache.get(livro);
  };

  function pagina(dd) {
    const { $, $$, esc, num, brl, pct, dataBr, aoSair, EMP, linkAcao, recChip } = dd;
    const estado = { livro: 'acoes', rec: '' };
    const pc = (v) => (fin(v) ? `<span class="${v > 0 ? 'alta' : v < 0 ? 'baixa' : 'neutra'}">${pct(v, 1, true)}</span>` : '<span class="mudo">—</span>');
    const linha = (e) => `<tr class="so-pro"><td>${EMP[e.t] ? `<a href="${linkAcao(e.t)}"><b>${esc(e.t)}</b></a>` : `<b>${esc(e.t)}</b>`}</td><td>${dataBr(e.data)}</td><td>${recChip(e.rec) || esc(e.rec)}${e.antes ? ` <span class="mudo">era ${esc(e.antes.rec)}${fin(e.antes.alvo) ? `, ${brl(e.antes.alvo)}` : ''}</span>` : ''}</td><td class="num">${fin(e.alvo) ? brl(e.alvo) : '—'}</td><td class="num">${fin(e.precoInicio) ? brl(e.precoInicio) : '—'}</td><td class="num">${pc(e.ret)}</td><td class="num">${pc(e.retIbov)}</td><td class="num"><b>${pc(e.contraIbov)}</b></td><td>${e.vigente ? '<span class="chip">vigente</span>' : `<span class="mudo">até ${dataBr(e.ate)}</span>`}</td></tr>`;
    const nota = (j) => `Fonte: Guia de Ações e Guia de BDRs da The Link Research, como o site mostra (a última edição publicada ou, sem nenhuma, o Guia em edição), registrados toda noite desde ${dataBr(j.comecaEm)}: antes disso não havia histórico guardado. Entra uma linha nova quando a recomendação muda ou o alvo anda 1% ou mais. Retorno pelo preço de fechamento ajustado por desdobramento e bonificação, sem dividendos, até a mudança seguinte ou o último pregão (${dataBr(j.ultimoPregao)}); o Ibovespa reinveste os proventos das ações dele, então a comparação favorece o índice. Todas as recomendações entram, sem filtro.`;
    const html = () => `<div class="wrap mq rc"><div class="pag-cab"><div><p class="sobre">Research</p><h1 class="pag-titulo">Histórico das recomendações</h1><p class="pag-sub">Cada recomendação e preço-alvo da equipe, com a data, e quanto o papel andou desde então contra o Ibovespa. Todas entram, as que deram certo e as que não deram.</p></div></div>
      <div class="ac-ctl"><div class="seg" id="rc-livro"><button type="button" data-l="acoes" class="on">Guia de Ações</button><button type="button" data-l="bdrs">Guia de BDRs</button></div>
        <div class="seg" id="rc-rec"><button type="button" data-r="" class="on">Todas</button><button type="button" data-r="compra">Compra</button><button type="button" data-r="neutro">Neutro</button><button type="button" data-r="venda">Venda</button></div></div>
      <div id="rc-placar" class="mq-lads"></div>
      <section class="card mq-sec"><div class="tabela-envolve"><table class="tabela rc-tab"><thead><tr><th>Papel</th><th>Desde</th><th>Recomendação</th><th class="num">Alvo</th><th class="num">Preço na data</th><th class="num">Papel</th><th class="num">Ibovespa</th><th class="num">Diferença</th><th></th></tr></thead><tbody id="rc-corpo"><tr><td colspan="9" class="mudo">Carregando…</td></tr></tbody></table></div>
        <div class="card-corpo" style="padding-top:8px"><p class="mq-fonte" id="rc-nota"></p></div></section></div>`;
    async function montar() {
      let vivo = true; aoSair(() => { vivo = false; });
      const desenhar = async () => {
        const j = await baixar(estado.livro);
        if (!vivo || !$('#rc-corpo')) return;
        if (!j) { $('#rc-corpo').innerHTML = '<tr><td colspan="9" class="mudo">O histórico ainda não saiu. Ele é refeito toda noite.</td></tr>'; $('#rc-placar').innerHTML = ''; return; }
        const es = j.entradas.filter((e) => !estado.rec || e.rec === estado.rec);
        $('#rc-corpo').innerHTML = j.vitrine ? `<tr><td colspan="9" class="mudo">As ${j.quantas} recomendações, uma a uma, são para assinantes. <a href="#/planos">Ver planos</a></td></tr>` : es.map(linha).join('') || '<tr><td colspan="9" class="mudo">Nenhuma.</td></tr>';
        $('#rc-placar').innerHTML = ['compra', 'neutro', 'venda'].map((r) => { const p = j.placar[r]; return `<div class="mq-lad"><span class="mq-lad-rot">${r === 'compra' ? 'Compra' : r === 'neutro' ? 'Neutro' : 'Venda'}</span><b class="mq-lad-val">${p.n}</b><span class="mq-lad-sub">${p.comRetorno ? `média de ${pct(p.mediaContraIbov, 1, true)} contra o Ibovespa; ${p.acimaDoIbov} de ${p.comRetorno} acima dele` : 'ainda sem pregão para medir'}</span></div>`; }).join('');
        $('#rc-nota').textContent = nota(j);
      };
      desenhar();
      $('#rc-livro').addEventListener('click', (ev) => { const b = ev.target.closest('[data-l]'); if (!b) return; estado.livro = b.dataset.l; $$('#rc-livro button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#rc-rec').addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (!b) return; estado.rec = b.dataset.r; $$('#rc-rec button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
    }
    /** A seção da página da ação: as entradas do papel, antes das Notícias. */
    async function secaoDaAcao(t, { vivo }) {
      const e = EMP[t];
      const livro = e?.guia?.livro === 'bdrs' ? 'bdrs' : 'acoes';
      const j = await baixar(livro);
      const es = j?.entradas?.filter((x) => x.t === t) || [];
      if (!vivo() || !es.length || document.getElementById('s-historico-rec')) return;
      const alvo = document.getElementById('s-noticias') || document.querySelector('#conteudo .secao:last-of-type');
      if (!alvo) return;
      alvo.insertAdjacentHTML('beforebegin', `<section id="s-historico-rec" class="secao" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Research</p><h2 class="titulo-secao">Histórico da recomendação</h2><p class="sub-secao">Cada recomendação e alvo da equipe para o papel, com a data e o retorno desde então contra o Ibovespa</p></div></div>
        <div class="card"><div class="tabela-envolve"><table class="tabela rc-tab"><thead><tr><th>Desde</th><th>Recomendação</th><th class="num">Alvo</th><th class="num">Preço na data</th><th class="num">Papel</th><th class="num">Ibovespa</th><th class="num">Diferença</th><th></th></tr></thead><tbody>${es.map((x) => linha(x).replace(/^<tr class="so-pro"><td>.*?<\/td>/, '<tr class="so-pro">')).join('')}</tbody></table></div>
        <div class="card-corpo" style="padding-top:8px"><p class="mq-fonte">${esc(nota(j))} <a href="#/historico-recomendacoes">Ver todas</a></p></div></div></section>`);
    }
    return { titulo: () => 'Histórico das recomendações', html, montar, secaoDaAcao };
  }
  raiz.PrismaRecomendacoes = { pagina };
})(typeof window !== 'undefined' ? window : globalThis);
