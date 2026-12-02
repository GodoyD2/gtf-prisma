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

  /**
   * Com PDF (desde 26/11/2026, pedido do dono: "um PDF e não um texto enorme; a pessoa baixa e lê se quiser"), a seção
   * é um cartão com a capa, os destaques e o download; o texto continua na página, fechado, para quem quiser ler aqui.
   */
  function bloco(d, { esc, dataBr }) {
    if (!d) return '';
    if (d.pdf) return cartao(d, { esc, dataBr });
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

  function cartao(d, { esc, dataBr }) {
    const url = `/historico/relatorios/${encodeURIComponent(d.prefixo)}.pdf`;
    const nome = `Relatório The Link Research ${d.ticker || d.prefixo}${d.trimestre ? ` ${d.trimestre}` : ''}.pdf`;
    const em = d.geradoEm ? dataBr(d.geradoEm.slice(0, 10)) : '';
    const dest = (d.destaques || []).length ? `<ul class="re-destaques">${d.destaques.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const texto = d.secoes.map((s) => `<div class="re-secao"><h3 class="re-h3">${esc(s.titulo)}</h3>${s.paragrafos.map((p) => `<p>${paragrafo(p, d.fontes, esc)}</p>`).join('')}</div>`).join('');
    const partes = ['a empresa', 'o último resultado', 'balanço e caixa', 'a ação na bolsa', 'setor e pares', 'cenário econômico'];
    return `<section id="s-relatorio" class="secao" style="margin-top:36px">
      <div class="secao-cab"><div><p class="sobre">Relatório${d.trimestre ? ` · ${esc(d.trimestre)}` : ''}</p><h2 class="titulo-secao">Relatório da empresa em PDF</h2></div></div>
      <div class="card re-cartao"><div class="card-corpo re-cartao-corpo">
        <a class="re-capa" href="${url}" target="_blank" rel="noopener" aria-label="Abrir o relatório em PDF">
          <span class="re-capa-marca">THE LINK <i>/ RESEARCH</i></span>
          <span class="re-capa-t">${esc(d.ticker || '')}</span>
          <b class="re-capa-n">${esc(d.nome || '')}</b>
          <span class="re-capa-tit">${esc(d.titulo)}</span>
          <span class="re-capa-esp"></span>
        </a>
        <div class="re-info">
          <h3 class="re-tit">${esc(d.titulo)}</h3>
          ${d.linhaFina ? `<p class="re-fina">${esc(d.linhaFina)}</p>` : ''}
          ${dest}
          <p class="re-tem mudo">${d.dados ? `Traz ${partes.join(', ')}, com gráficos e tabelas.` : ''}${d.pdf.kb ? ` PDF, ${d.pdf.kb >= 1000 ? `${(d.pdf.kb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.pdf.kb} KB`}.` : ''}</p>
          <div class="re-botoes">
            <a class="btn btn-cobalto" href="${url}" download="${esc(nome)}">Baixar o relatório (PDF)</a>
            <a class="btn" href="${url}" target="_blank" rel="noopener">Abrir em nova aba</a>
            <button class="btn re-ver" type="button" data-re-ver aria-expanded="false">Ler aqui</button>
          </div>
          <p class="re-pe-curto mudo">Texto automático, escrito por inteligência artificial a partir das demonstrações entregues à CVM, das cotações da B3, de dados públicos de juros e inflação e do assunto dos comunicados da empresa; cada número foi conferido contra esses dados antes de publicar${em ? `, em ${em}` : ''}${d.dataPreco ? `, com o fechamento de ${dataBr(d.dataPreco)}` : ''}. Descreve fatos e não é recomendação: a da equipe está em Nossa visão.</p>
        </div>
      </div>
      <div class="card-corpo re-corpo re-texto" data-re-mais hidden>${texto}</div></div></section>`;
  }

  /** O botão "Ler o relatório inteiro" da seção já na página. */
  function ligar(sec) {
    const bt = sec?.querySelector('[data-re-ver]');
    if (!bt) return;
    bt.addEventListener('click', () => {
      const abrir = bt.getAttribute('aria-expanded') !== 'true';
      sec.querySelectorAll('[data-re-mais]').forEach((el) => { el.hidden = !abrir; });
      bt.setAttribute('aria-expanded', String(abrir));
      bt.textContent = abrir ? (sec.querySelector('.re-cartao') ? 'Fechar o texto' : 'Ler menos') : (sec.querySelector('.re-cartao') ? 'Ler aqui' : 'Ler o relatório inteiro');
      if (!abrir) sec.scrollIntoView({ block: 'start' });
    });
  }

  raiz.PrismaRelatorio = { baixar, bloco, cartao, ligar, paragrafo, ABERTAS };
})(typeof window !== 'undefined' ? window : globalThis);
