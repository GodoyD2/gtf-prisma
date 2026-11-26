/* Relatório da empresa na página da ação, desde 26/11/2026. Pedido do dono depois da comparação com a Parla Research:
 * o relatório escrito por empresa, só que automático. Claude escreve, com os números da CVM e da B3 e o assunto dos
 * comunicados, o perfil da empresa e o resumo do último resultado (scripts/site-relatorios.mjs, na rodada da noite), e
 * cada número do texto foi conferido contra o pacote de fatos antes de gravar.
 *
 * Uma voz só: o texto descreve fatos e não recomenda. A recomendação e o alvo continuam só em "Nossa visão", e a seção
 * diz isso. O "Sobre a empresa" segue só com o dado da CVM (decisão de 15/11/2026): o relatório é uma seção à parte,
 * marcada como texto automático, com a data e as fontes.
 *
 * Sem export: script comum, tudo em PrismaRelatorio (o app.js chama `baixar`, `bloco` e `ligar`). Testes em
 * tests/relatorio-empresa.test.mjs.
 */
(function (raiz) {
  'use strict';
  const ABERTAS = 2;

  /** O arquivo da empresa. Na Vercel o que não existe volta como a página do site com status 200: JSON que não lê é "não tem". */
  const baixados = new Map();
  function baixar(prefixo) {
    if (!prefixo) return Promise.resolve(null);
    if (!baixados.has(prefixo)) {
      baixados.set(prefixo, fetch(`/historico/relatorios/${encodeURIComponent(prefixo)}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d && d.titulo && Array.isArray(d.secoes) && d.secoes.length ? d : null))
        .catch(() => { baixados.delete(prefixo); return null; }));
    }
    return baixados.get(prefixo);
  }

  /** Só endereço da web: a fonte vem do arquivo da noite, e um link de outro esquema não entra na página. */
  const seguro = (f) => f && /^https?:\/\//i.test(String(f.url || ''));

  /** O parágrafo com as citações [C1] viradas em número que leva ao documento na CVM. Só ids que o arquivo traz. */
  function paragrafo(txt, fontes, esc) {
    const porId = new Map((fontes || []).filter(seguro).map((f, i) => [f.id, { ...f, n: i + 1 }]));
    return esc(txt).replace(/\s*\[(C\d+)\]/g, (m, id) => {
      const f = porId.get(id);
      return f ? `<sup class="re-ref"><a href="${esc(f.url)}" target="_blank" rel="noopener" title="${esc(f.titulo)}">${f.n}</a></sup>` : '';
    });
  }

  function bloco(d, { esc, dataBr }) {
    if (!d) return '';
    const secoes = d.secoes.map((s, i) => `<div class="re-secao"${i >= ABERTAS ? ' data-re-mais hidden' : ''}>
        <h3 class="re-h3">${esc(s.titulo)}</h3>${s.paragrafos.map((p) => `<p>${paragrafo(p, d.fontes, esc)}</p>`).join('')}</div>`).join('');
    const mais = d.secoes.length > ABERTAS ? `<button class="btn re-ver" type="button" data-re-ver aria-expanded="false">Ler o relatório inteiro</button>` : '';
    const lista = (d.fontes || []).filter(seguro);
    const fontes = lista.length ? `<ol class="re-fontes">${lista.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.titulo)}</a>${f.dt ? ` <span class="mudo">· ${dataBr(f.dt)}</span>` : ''}</li>`).join('')}</ol>` : '';
    const dest = (d.destaques || []).length ? `<ul class="re-destaques">${d.destaques.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const em = d.geradoEm ? dataBr(d.geradoEm.slice(0, 10)) : '';
    return `<section id="s-relatorio" class="secao" style="margin-top:36px">
      <div class="secao-cab"><div><p class="sobre">Relatório${d.trimestre ? ` · ${esc(d.trimestre)}` : ''}</p><h2 class="titulo-secao">${esc(d.titulo)}</h2>${d.linhaFina ? `<p class="sub-secao">${esc(d.linhaFina)}</p>` : ''}</div></div>
      <div class="card"><div class="card-corpo re-corpo">${dest}${secoes}${mais}
        <div class="re-pe mudo">
          <p>Texto automático, escrito por inteligência artificial a partir das demonstrações entregues à CVM, das cotações da B3 e do assunto dos comunicados da empresa; cada número foi conferido contra esses dados antes de publicar${em ? `, em ${em}` : ''}${d.dataPreco ? `, com o fechamento de ${dataBr(d.dataPreco)}` : ''}. Descreve fatos e não é recomendação: a da equipe está em Nossa visão.</p>
          ${fontes ? `<p class="re-fontes-tit">Comunicados citados</p>${fontes}` : ''}
        </div>
      </div></div></section>`;
  }

  /** O botão "Ler o relatório inteiro" da seção já na página. */
  function ligar(sec) {
    const bt = sec?.querySelector('[data-re-ver]');
    if (!bt) return;
    bt.addEventListener('click', () => {
      const abrir = bt.getAttribute('aria-expanded') !== 'true';
      sec.querySelectorAll('[data-re-mais]').forEach((el) => { el.hidden = !abrir; });
      bt.setAttribute('aria-expanded', String(abrir));
      bt.textContent = abrir ? 'Ler menos' : 'Ler o relatório inteiro';
      if (!abrir) sec.scrollIntoView({ block: 'start' });
    });
  }

  raiz.PrismaRelatorio = { baixar, bloco, ligar, paragrafo, ABERTAS };
})(typeof window !== 'undefined' ? window : globalThis);
