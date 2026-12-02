/* Guia de Ações e Guia de BDRs em PDF (#/guia/acoes e #/guia/bdrs), desde 26/11/2026.
 * Pedido do dono: "quando abrir o guia de ações e guia de BDRs, já abrir direto pra aquele PDF, nem q seja um rascunho".
 * O PDF é o mesmo documento que o Guia interno imprime (app/js/guia-pdf.js), gerado toda noite por
 * scripts/site-guias-pdf.mjs e servido por /api/assinatura?acao=guia-pdf, que confere o plano de quem pede (o PDF traz
 * recomendação e alvo, e um estático seria público). A tabela interativa continua em #/ideias/equipe.
 * Sem export: script comum, deixa tudo em PrismaGuias.
 */
(function (raiz) {
  'use strict';
  const NOMES = { acoes: 'Guia de Ações', bdrs: 'Guia de BDRs' };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mesExtenso = (m) => (/^\d{4}-\d{2}/.test(m || '') ? `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}` : '');
  const dataBr = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
  const livroDaRota = (arg) => (arg === 'bdrs' ? 'bdrs' : 'acoes');

  async function token() {
    try { const s = await raiz.PrismaPlano?.sessao?.(); return s?.token || null; } catch (e) { return null; }
  }

  function pagina(dd) {
    const { $, esc, aoSair } = dd;
    let url = null;
    const soltar = () => { if (url) { URL.revokeObjectURL(url); url = null; } };

    return {
      titulo: (arg) => NOMES[livroDaRota(arg)],
      html: (arg) => {
        const l = livroDaRota(arg);
        const outro = l === 'acoes' ? 'bdrs' : 'acoes';
        return `<div class="wrap gp"><div class="pag-cab"><div><p class="sobre">Research</p><h1 class="pag-titulo">${NOMES[l]}</h1><p class="pag-sub" id="gp-sub">Recomendação e preço-alvo da equipe, no documento do mês.</p></div>
          <div class="gp-acoes"><a class="btn" href="#/guia/${outro}">${NOMES[outro]}</a><a class="btn" href="#/ideias/equipe">Ver a tabela interativa</a></div></div>
          <p class="gp-nota" id="gp-nota" hidden></p>
          <div class="card gp-quadro" id="gp-quadro"><p class="mudo gp-msg">Carregando o PDF…</p></div></div>`;
      },
      async montar(arg) {
        const l = livroDaRota(arg);
        let vivo = true; aoSair(() => { vivo = false; soltar(); });
        const quadro = $('#gp-quadro');
        let meta = null;
        try { const r = await fetch('/api/assinatura?acao=guias'); if (r.ok) meta = (await r.json())?.guias?.[l] || null; } catch (e) { /* segue sem os dados do mês */ }
        if (!vivo) return;
        if (meta) {
          const mes = mesExtenso(meta.mes);
          $('#gp-sub').textContent = `${meta.companhias ? `${meta.companhias} ${l === 'bdrs' ? 'BDRs' : 'empresas'}, ` : ''}${mes ? `edição de ${mes}` : 'edição do mês'}${meta.precosDe ? `, preços de ${dataBr(meta.precosDe)}` : ''}.`;
          if (meta.estado === 'rascunho') { const n = $('#gp-nota'); n.hidden = false; n.textContent = `Rascunho: a equipe ainda está fechando a edição${mes ? ` de ${mes}` : ''}. O documento é refeito toda noite com o que estiver no estudo.`; }
        }
        const tk = await token();
        let r = null;
        try { r = await fetch(`/api/assinatura?acao=guia-pdf&livro=${l}`, { headers: tk ? { Authorization: `Bearer ${tk}` } : {} }); } catch (e) { r = null; }
        if (!vivo) return;
        if (r && r.status === 403) {
          quadro.innerHTML = `<div class="gp-trava"><h3>O ${esc(NOMES[l])} completo é dos planos Investidor, Pro e Black</h3><p class="mudo">Recomendação, preço-alvo e tese de cada papel, no documento do mês.</p><a class="btn btn-cobalto" href="#/planos" data-origem="guia-pdf">Ver planos</a></div>`;
          return;
        }
        if (!r || !r.ok) { quadro.innerHTML = '<p class="mudo gp-msg">O PDF do guia ainda não saiu. Ele é gerado toda noite; enquanto isso, a tabela interativa tem os mesmos números.</p>'; return; }
        const blob = await r.blob();
        if (!vivo) return;
        soltar(); url = URL.createObjectURL(blob);
        const nome = `${NOMES[l]}${meta?.mes ? ` - ${meta.mes}` : ''}${meta?.estado === 'rascunho' ? ' (rascunho)' : ''}.pdf`;
        $('.gp-acoes').insertAdjacentHTML('afterbegin', `<a class="btn" href="${url}" target="_blank" rel="noopener">Abrir em tela cheia</a><a class="btn btn-cobalto" href="${url}" download="${esc(nome)}">Baixar PDF</a>`);
        // No celular o navegador não mostra PDF dentro da página (o Safari do iPhone mostra só a primeira folha): botão.
        if (window.matchMedia('(max-width: 760px)').matches) {
          quadro.innerHTML = `<div class="gp-trava"><h3>${esc(NOMES[l])}</h3><p class="mudo">${meta?.paginas ? `${meta.paginas} páginas em A4 deitado. ` : ''}Abra o PDF para ler no celular.</p><a class="btn btn-cobalto" href="${url}" target="_blank" rel="noopener">Abrir o PDF</a></div>`;
        } else {
          quadro.innerHTML = `<iframe class="gp-pdf" src="${url}#view=FitH" title="${esc(NOMES[l])}"></iframe>`;
        }
      },
    };
  }
  raiz.PrismaGuias = { pagina, livroDaRota };
})(typeof window !== 'undefined' ? window : globalThis);
