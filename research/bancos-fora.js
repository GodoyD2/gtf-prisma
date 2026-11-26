/* Bancos lá fora na página do BDR, desde 24/11/2026. Pedido do dono: "Oq eu queria era pros papéis lá fora, aparecer
 * sla, goldman tem alvo tal, ubs tem alvo tal, under ou overweight? neutro?". A recomendação e o preço-alvo de cada
 * banco para a ação lá fora (e.us), em dólares, de historico/bancos-fora/<US>.json (scripts/bancos-fora.mjs, Yahoo
 * Finance), baixado só quando a página do BDR abre.
 *
 * Uma voz só para o cliente (16/11/2026): a seção fica fora de "Nossa visão", sem o selo de recomendação da equipe e sem
 * as cores de compra e venda, e diz que não é a recomendação da The Link Research. A nota é a palavra do banco
 * (Overweight, Equal-Weight, Neutral...); compra, neutro e venda aparecem só no resumo, para contar.
 *
 * Sem export: script comum, tudo em PrismaBancosFora (o app.js chama `baixar`, `bloco` e `ligar`). Testes em
 * tests/bancos-fora.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const VISIVEIS = 10;
  const MUDANCAS = 12;
  const nf = (c) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  /** "US$ 1.100" ou "US$ 20,50": centavos só quando o valor tem. */
  const usd = (v) => (fin(v) ? `US$ ${nf(Math.round(v * 100) % 100 ? 2 : 0).format(v)}` : '—');
  /** Variação com sinal e sem casas: "+12%", "−44%". */
  const variacao = (v) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(0).format(Math.abs(v * 100))}%` : '—');
  const dm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
  /** "09/11", ou "09/11/25" quando o ano não é o de referência. */
  const dmA = (iso, ref) => (!iso ? '' : ref && iso.slice(0, 4) !== String(ref).slice(0, 4) ? `${dm(iso)}/${iso.slice(2, 4)}` : dm(iso));

  /** O arquivo da ação. Na Vercel o que não existe volta como a página do site com status 200: JSON que não lê é "não tem". */
  const baixados = new Map();
  function baixar(us) {
    if (!us) return Promise.resolve(null);
    if (!baixados.has(us)) {
      baixados.set(us, fetch(`/historico/bancos-fora/${encodeURIComponent(us)}.json`)
        .then((r) => (r.ok ? r.json() : null))
        // Arquivo marcado `vitrine` (cobrança ligada): o resumo é aberto e quem tem o plano recebe o banco a banco.
        .then((d) => (d && d.vitrine && window.PrismaPlano?.completar ? window.PrismaPlano.completar('bancos-fora', us, d) : d))
        .then((d) => (d && ((Array.isArray(d.bancos) && d.bancos.length) || d.vitrine?.bancos) ? d : null))
        .catch(() => { baixados.delete(us); return null; }));
    }
    return baixados.get(us);
  }

  /** "rebaixou de Buy para Hold; alvo de US$ 315 para US$ 185 (−41%)" */
  function textoMudanca(m) {
    if (!m) return '';
    const partes = [];
    if (m.tipo === 'elevou' || m.tipo === 'rebaixou') partes.push(`${m.tipo}${m.de ? ` de ${m.de}` : ''}${m.para ? ` para ${m.para}` : ''}`);
    if (m.tipo === 'iniciou') partes.push(`iniciou a cobertura${m.para ? ` com ${m.para}` : ''}`);
    if (fin(m.alvoDe) && fin(m.alvoPara)) partes.push(`${partes.length ? 'alvo' : 'preço-alvo'} de ${usd(m.alvoDe)} para ${usd(m.alvoPara)} (${variacao(m.alvoPara / m.alvoDe - 1)})`);
    else if (fin(m.alvoPara)) partes.push(`alvo de ${usd(m.alvoPara)}`);
    return partes.join('; ');
  }

  const bancosTxt = (n) => `${n} ${n === 1 ? 'banco' : 'bancos'}`;

  /*
   * Os grandes bancos globais primeiro, nesta ordem, e as outras casas depois, da mais recente para a mais antiga (a
   * ordem do arquivo). O dono perguntou por eles pelo nome ("goldman tem alvo tal, ubs tem alvo tal"), e na MU, pela
   * data, o Goldman era o 16º e o UBS o 23º, atrás do botão. Os nomes são os do scripts/_bancos-fora.mjs (APELIDOS).
   */
  const GRANDES = ['Goldman Sachs', 'Morgan Stanley', 'JPMorgan', 'BofA Securities', 'Citi', 'UBS', 'Barclays', 'Wells Fargo', 'Deutsche Bank', 'HSBC', 'BNP Paribas Exane'];
  function ordenar(bancos) {
    const pos = (b) => GRANDES.indexOf(b.c);
    return { grandes: bancos.filter((b) => pos(b) >= 0).sort((a, b) => pos(a) - pos(b)), outras: bancos.filter((b) => pos(b) < 0) };
  }

  /** A seção inteira (id s-bancos), ou '' sem banco nenhum. x: { e (a empresa do BDR), esc, dataBr, pro }. */
  function bloco(d, x) {
    const { e, esc, dataBr, pro } = x;
    if (!d?.bancos?.length && !d?.vitrine?.bancos) return '';
    // Vitrine: sem a lista dos bancos, só quantos são; a tabela entra com enchimento atrás da trava.
    const bancos = d.bancos || [];
    const nBancos = bancos.length || d.vitrine?.bancos || 0;
    const r = d.resumo || {};
    const ref = d.em;
    const us = d.t || e?.us || '';
    const bolsa = e?.cadastro?.bolsas?.[0] || null;
    const pot = (a) => (fin(a) && fin(d.preco) && d.preco > 0 ? a / d.preco - 1 : null);
    const sobre = fin(d.preco) ? ` sobre ${usd(d.preco)}` : '';
    const resumo = `<div class="faixa-mini bf-resumo">
      <div>Recomendações<b>${r.compra ?? 0} compra · ${r.neutro ?? 0} neutro · ${r.venda ?? 0} venda</b>${bancosTxt(r.n ?? nBancos)} em 12 meses${r.semClasse ? ` (${r.semClasse} sem classe)` : ''}</div>
      <div>Preço-alvo mediano<b>${usd(r.alvoMed)}</b>${r.comAlvo ? `${r.comAlvo} com alvo · ${variacao(pot(r.alvoMed))}${sobre}` : 'nenhum alvo publicado'}</div>
      <div>Faixa dos alvos<b>${r.comAlvo > 1 ? `${usd(r.alvoMin)} a ${usd(r.alvoMax)}` : '—'}</b>${r.comAlvo > 1 ? 'menor e maior' : ''}</div>
      <div>Mais recente<b>${r.ate ? dataBr(r.ate) : '—'}</b>${d.em ? `lido em ${dataBr(d.em)}` : ''}</div>
    </div>`;
    const linha = (b, i) => `<tr${i >= VISIVEIS ? ' class="bf-mais" hidden' : ''}><td><b>${esc(b.c)}</b></td><td>${b.r ? esc(b.r) : '<span class="mudo">—</span>'}</td><td class="num">${fin(b.a) ? usd(b.a) : '<span class="mudo">sem alvo</span>'}</td><td class="num">${variacao(pot(b.a))}</td><td class="num mudo">${dmA(b.d, ref)}</td></tr>`;
    const grupo = (txt, escondido) => `<tr class="bf-grupo${escondido ? ' bf-mais' : ''}"${escondido ? ' hidden' : ''}><td colspan="5">${txt}</td></tr>`;
    const { grandes, outras } = ordenar(bancos);
    const dois = grandes.length > 0 && outras.length > 0;
    const corpo = [...(dois ? [grupo('Grandes bancos', false)] : []), ...grandes.map((b, i) => linha(b, i)),
      ...(dois ? [grupo('Outras casas', grandes.length >= VISIVEIS)] : []), ...outras.map((b, i) => linha(b, grandes.length + i))];
    const mais = bancos.length > VISIVEIS ? `<button class="btn bf-ver" type="button" data-bf-ver aria-expanded="false">Ver os ${bancos.length} bancos</button>` : '';
    if (!bancos.length) corpo.push(...Array.from({ length: Math.min(nBancos, VISIVEIS) }, (_, i) => `<tr class="oculta"><td colspan="5"><span class="oculta-barra" style="width:${92 - ((i * 37) % 55)}%"></span></td></tr>`));
    const tabela = `<div class="tabela-envolve"><table class="tabela"><thead><tr><th>Banco</th><th>Recomendação</th><th class="num">Preço-alvo</th><th class="num">Sobre o preço de hoje</th><th class="num">Data</th></tr></thead><tbody>
      ${corpo.join('')}
    </tbody></table></div>${mais}`;
    const mud = (d.mudancas || []).slice(0, MUDANCAS);
    const resto = (d.mudancas || []).length - mud.length;
    const mudHtml = mud.length ? `<h4 class="bf-h4">O que mudou em ${d.mudancasDias || 30} dias</h4><ul class="bf-lista">${mud.map((m) => `<li><span class="mudo">${dataBr(m.d)}</span> · <b>${esc(m.c)}</b>: ${esc(textoMudanca(m))}</li>`).join('')}${resto > 0 ? `<li class="mudo">e mais ${resto}</li>` : ''}</ul>` : '';
    const ajustou = bancos.some((b) => b.aj);
    return `<section id="s-bancos" class="secao" style="margin-top:36px">
      <div class="secao-cab"><div><p class="sobre">Bancos lá fora</p><h2 class="titulo-secao">O que os bancos dizem de ${esc(e?.n || us)} (${esc(us)})</h2><p class="sub-secao">Recomendação e preço-alvo de cada banco para a ação ${bolsa ? `na ${esc(bolsa)}` : 'lá fora'}, em dólares. Não é a recomendação da The Link Research: a da equipe está em Nossa visão.</p></div></div>
      <div class="card"><div class="card-corpo">${resumo}
        ${pro(tabela + mudHtml, 'Banco a banco', 'A recomendação e o preço-alvo de cada banco ficam com os assinantes.')}
        <p class="mudo bf-pe">A última recomendação de cada banco ou corretora em até 12 meses, com a data: sem alvo é quando a última palavra dele não trouxe um. Os grandes bancos globais vêm primeiro; as outras casas, da mais recente para a mais antiga. Overweight, Outperform, Buy e equivalentes contam como compra; Equal-Weight, Neutral, Hold, Market Perform e equivalentes, como neutro; Underweight, Underperform e Sell, como venda. Preço-alvo em dólares, sobre a ação lá fora (${esc(us)}), não sobre o BDR${fin(d.preco) ? `, contra ${usd(d.preco)}${d.precoEm ? ` de ${dataBr(d.precoEm)}` : ''}` : ''}${ajustou ? '; alvo de antes de um desdobramento vai na escala de hoje' : ''}. Fonte: Yahoo Finance${d.em ? `, lido em ${dataBr(d.em)}` : ''}.</p>
      </div></div></section>`;
  }

  /** O botão "Ver os N bancos" da seção já na página. */
  function ligar(sec) {
    const bt = sec?.querySelector('[data-bf-ver]');
    if (!bt) return;
    const total = sec.querySelectorAll('tbody tr:not(.bf-grupo)').length;
    bt.addEventListener('click', () => {
      const abrir = bt.getAttribute('aria-expanded') !== 'true';
      sec.querySelectorAll('tr.bf-mais').forEach((tr) => { tr.hidden = !abrir; });
      bt.setAttribute('aria-expanded', String(abrir));
      bt.textContent = abrir ? 'Ver menos' : `Ver os ${total} bancos`;
    });
  }

  raiz.PrismaBancosFora = { baixar, bloco, ligar, ordenar, textoMudanca, usd, variacao, VISIVEIS, GRANDES };
})(typeof window !== 'undefined' ? window : globalThis);
