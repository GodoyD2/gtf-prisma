/* Casas de análise no site (research/#/casas e o bloco "Casas de análise" na página da ação), desde 24/11/2026.
 * Decisão do dono, revendo a de 13/11: "O consenso de cada casa acredito que podemos publicar, o que não podemos publicar
 * é o PDF." Daqui sai só dado estruturado (casa, recomendação, alvo e datas, do pacote `P.empresas[t].cs` e `P.casas`,
 * montados por scripts/_casas-site.mjs com as regras de api/_casas.js) e manchete da imprensa com título, veículo e link.
 * Nunca o relatório, título dele ou trecho.
 *
 * Uma voz só para o cliente (16/11/2026): o bloco fica FORA de "Nossa visão", sem o selo de recomendação da equipe e sem
 * as cores de compra e venda, e diz com todas as letras que não é a recomendação da The Link Research.
 *
 * Mudança sempre com as DUAS datas ("de Neutro (09/11) para Compra"): a data do relatório não é a da mudança.
 *
 * Sem export: carrega como script comum e deixa tudo em PrismaCasas (o app.js chama `bloco` e `pagina`). As contas de
 * texto são testadas em tests/casas.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const REC = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda' };
  const n0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const dm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
  /** "09/11", ou "09/11/25" quando o ano é outro que o de referência. */
  const dmA = (iso, ref) => (!iso ? '' : ref && iso.slice(0, 4) !== String(ref).slice(0, 4) ? `${dm(iso)}/${iso.slice(2, 4)}` : dm(iso));
  /** Variação com sinal e sem casas: "+12%", "−44%". */
  const variacao = (v) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0.format(Math.abs(v * 100))}%` : '—');

  /** "de Neutro (09/11) para Compra" */
  function textoRec(m, ref) {
    if (!m?.rec) return '';
    return `de ${REC[m.rec.de] || m.rec.de} (${dmA(m.rec.deDt, ref)}) para ${REC[m.rec.para] || m.rec.para}`;
  }
  /** "de R$ 54,00 (04/11) para R$ 30,00 (−44%)" */
  function textoAlvo(m, brl, ref) {
    if (!m?.alvo) return '';
    return `de ${brl(m.alvo.de)} (${dmA(m.alvo.deDt, ref)}) para ${brl(m.alvo.para)} (${variacao(m.alvo.variacao)})`;
  }
  /** A frase inteira de uma mudança, sem a casa nem a data nova (que vão nas colunas). */
  function textoMudanca(m, brl, ref) {
    return [m?.rec && `recomendação ${textoRec(m, ref)}`, m?.alvo && `preço-alvo ${textoAlvo(m, brl, ref)}`].filter(Boolean).join('; ');
  }

  const temBloco = (e, EMP) => !!(e?.cs || (e?.principal && EMP?.[e.principal]?.cs));

  function cabecalho(esc, nome) {
    return `<div class="secao-cab"><div><p class="sobre">Casas de análise</p><h2 class="titulo-secao">O que bancos e corretoras dizem de ${esc(nome)}</h2><p class="sub-secao">Não é a recomendação da The Link Research: a da equipe está em Nossa visão.</p></div></div>`;
  }

  function imprensaHtml(itens, { esc, dataBr, linkAcao, EMP, comTickers = false }) {
    if (!itens.length) return '';
    return `<ul class="casas-lista">${itens.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.titulo)}</a><span class="mudo"> · ${esc(n.veiculo || '')}${n.em ? ` · ${dataBr(String(n.em).slice(0, 10))}` : ''}</span>${comTickers ? ` ${n.ts.filter((t) => EMP[t]).map((t) => `<a class="chip" href="${linkAcao(t)}">${esc(t)}</a>`).join(' ')}` : ''}</li>`).join('')}</ul>`;
  }

  /** O bloco da página da ação (segunda classe aponta para a principal; sem casa nenhuma, nada). */
  function bloco(e, x) {
    const { P, EMP, esc, brl, dataBr, linkAcao, pro } = x;
    if (!e) return '';
    if (!e.cs) {
      const p = e.principal && EMP[e.principal];
      if (!p?.cs) return '';
      return `<section id="s-casas" class="secao" style="margin-top:36px">${cabecalho(esc, e.n)}
        <div class="card painel"><h3>As casas cobrem a ${esc(e.principal)}</h3><p>Recomendação e preço-alvo dos bancos e corretoras são da ${esc(e.principal)}, a classe que eles acompanham: o alvo de uma classe não vale para a outra.</p><a class="mais" href="${linkAcao(e.principal)}">Ver a ${esc(e.principal)}</a></div></section>`;
    }
    const c = e.cs;
    const ref = P.hoje || c.ate;
    const pot = (a) => (fin(a) && fin(e.preco) && e.preco > 0 ? a / e.preco - 1 : null);
    const casasTxt = (n) => `${n} casa${n === 1 ? '' : 's'}`;
    const resumo = `<div class="faixa-mini casas-resumo">
      <div>Recomendações<b>${c.n ? `${c.compra} compra · ${c.neutro} neutro · ${c.venda} venda` : '—'}</b>${c.n ? casasTxt(c.n) : 'nenhuma conferida'}</div>
      <div>Preço-alvo mediano<b>${brl(c.alvoMed)}</b>${c.comAlvo ? `${casasTxt(c.comAlvo)} com alvo · ${variacao(pot(c.alvoMed))} sobre ${brl(e.preco)}` : 'sem alvo em real'}</div>
      <div>Faixa dos alvos<b>${c.comAlvo > 1 ? `${brl(c.alvoMin)} a ${brl(c.alvoMax)}` : '—'}</b>${c.comAlvo > 1 ? 'menor e maior' : ''}</div>
      <div>Relatório mais recente<b>${dataBr(c.ate)}</b>${P.casas?.ate ? `acervo até ${dataBr(P.casas.ate)}` : ''}</div>
    </div>`;
    const tabela = `<div class="tabela-envolve"><table class="tabela"><thead><tr><th>Casa</th><th>Recomendação</th><th class="num">Preço-alvo</th><th class="num">Sobre o preço de hoje</th></tr></thead><tbody>
      ${c.casas.map((h) => `<tr><td><b>${esc(h.c)}</b></td><td>${h.r ? `${REC[h.r]} <span class="mudo">${dmA(h.rd, ref)}</span>` : '<span class="mudo">—</span>'}</td><td class="num">${fin(h.a) ? `${brl(h.a)} <span class="mudo">${dmA(h.ad, ref)}</span>` : '<span class="mudo">—</span>'}</td><td class="num">${variacao(pot(h.a))}</td></tr>`).join('')}
    </tbody></table></div>`;
    const mud = (P.casas?.mudancas || []).filter((m) => m.t === e.t);
    const mudHtml = mud.length ? `<h4 class="casas-h4">O que mudou em 30 dias</h4><ul class="casas-lista">${mud.map((m) => `<li><span class="mudo">${dataBr(m.dt)}</span> · <b>${esc(m.casa)}</b>: ${esc(textoMudanca(m, brl, ref))}</li>`).join('')}</ul>` : '';
    const na = (P.casas?.imprensa || []).filter((n) => n.ts.includes(e.t)).slice(0, 5);
    const imp = na.length ? `<h4 class="casas-h4">Na imprensa</h4>${imprensaHtml(na, { esc, dataBr, linkAcao, EMP })}` : '';
    return `<section id="s-casas" class="secao" style="margin-top:36px">${cabecalho(esc, e.n)}
      <div class="card"><div class="card-corpo">${resumo}
        ${pro(tabela + mudHtml, 'Casa a casa', 'A recomendação e o preço-alvo de cada banco e corretora ficam com os assinantes.')}
        ${imp}
        <p class="mudo casas-pe">Recomendação e preço-alvo de cada banco e corretora no relatório mais recente, em até 12 meses. A recomendação entra só quando conferida no texto do relatório; o preço-alvo, só em real e na escala do preço. Fonte: relatórios recebidos pela The Link Research, que não são publicados. <a href="#/casas">O que as casas mudaram</a></p>
      </div></div></section>`;
  }

  /** A página #/casas: o que as casas mudaram em 7 ou 30 dias, e as manchetes de casa na imprensa. */
  function pagina(x) {
    const { P, $, $$, esc, brl, dataBr, EMP, empCel, linkAcao, pro, aoSair } = x;
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const menosDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
    const Pg = {
      titulo: () => 'Casas de análise',
      estado: { dias: 7, tipo: '', casa: '', busca: '' },
      html() {
        const C = P.casas;
        const parado = C?.ate && P.hoje && menosDias(P.hoje, 5) > C.ate;
        return `<div class="wrap"><div class="pag-cab"><div><p class="sobre">Casas de análise</p><h1 class="pag-titulo">O que bancos e corretoras mudaram</h1>
          <p class="pag-sub">Cada relatório novo comparado com o anterior da mesma casa: a recomendação, só quando conferida no texto do relatório, e o preço-alvo em real. ${C?.ate ? `Relatórios até ${dataBr(C.ate)}.` : ''}${parado ? ' O acervo não recebe relatório novo há mais de cinco dias.' : ''} Não é a recomendação da The Link Research.</p></div></div>
          ${C ? `<div class="card"><div class="faixa-mini der-kpi" id="cs-kpi"></div>
            <div class="filtros"><div style="display:flex;gap:6px;flex-wrap:wrap" id="cs-dias"></div><div style="display:flex;gap:6px;flex-wrap:wrap" id="cs-tipo"></div><input class="campo" style="width:220px" id="cs-busca" placeholder="Ticker ou empresa" value="${esc(Pg.estado.busca)}"></div>
            <div class="filtros" style="padding-top:0"><div style="display:flex;gap:6px;flex-wrap:wrap" id="cs-casas"></div></div>
            ${pro('<div class="tabela-envolve" id="cs-tabela"></div>', 'O que cada casa mudou', 'A lista casa a casa fica com os assinantes.')}</div>
          <section class="secao" style="margin-top:28px"><div class="secao-cab"><div><p class="sobre">Na imprensa</p><h2 class="titulo-secao">Bancos e corretoras nas manchetes</h2><p class="sub-secao">Inclusive os bancos de fora (JPMorgan, Goldman Sachs, Morgan Stanley, Citi), pelo título como o veículo publicou.</p></div></div>
            <div class="card"><div class="card-corpo" id="cs-imprensa"></div></div></section>` : '<div class="card"><p class="mudo" style="padding:22px;margin:0">As casas de análise ainda não estão neste pacote do site.</p></div>'}
          <p class="mudo der-fonte">Fonte: relatórios de bancos e corretoras recebidos pela The Link Research (BTG, Itaú BBA, Santander, Safra, Bradesco BBI, UBS e XP), que não são publicados, e manchetes da imprensa com o link para o veículo. Mudança com as duas datas: a do relatório anterior e a do novo, porque a troca pode ter acontecido entre eles.</p></div>`;
      },
      montar() {
        const C = P.casas;
        if (!C) return;
        let vivo = true;
        aoSair(() => { vivo = false; });
        const st = Pg.estado;
        const ref = P.hoje || C.ate;
        const todas = (C.mudancas || []).filter((m) => EMP[m.t]);
        const casas = [...new Set(todas.map((m) => m.casa))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
        const chips = (id, opcoes, atual) => { $(id).innerHTML = opcoes.map(([v, r]) => `<button class="chip-f${String(v) === String(atual) ? ' on' : ''}" data-v="${esc(String(v))}" type="button">${esc(r)}</button>`).join(''); };
        const desenhar = () => {
          if (!vivo || !$('#cs-tabela')) return;
          const desde = menosDias(P.hoje || C.ate, st.dias);
          const q = norm(st.busca);
          const janela = todas.filter((m) => m.dt >= desde);
          const kpi = (f) => janela.filter(f).length;
          $('#cs-kpi').innerHTML = [
            `<div>Recomendação elevada<b>${kpi((m) => m.rec?.sentido === 'sobe')}</b>em ${st.dias} dias</div>`,
            `<div>Recomendação rebaixada<b>${kpi((m) => m.rec?.sentido === 'desce')}</b>em ${st.dias} dias</div>`,
            `<div>Preço-alvo para cima<b>${kpi((m) => m.alvo?.variacao > 0)}</b>5% ou mais</div>`,
            `<div>Preço-alvo para baixo<b>${kpi((m) => m.alvo?.variacao < 0)}</b>5% ou mais</div>`,
          ].join('');
          const linhas = janela
            .filter((m) => !st.tipo || (st.tipo === 'rec' ? m.rec : m.alvo))
            .filter((m) => !st.casa || m.casa === st.casa)
            .filter((m) => !q || norm(m.t).includes(q) || norm(EMP[m.t]?.n).includes(q));
          $('#cs-tabela').innerHTML = `<table class="tabela"><thead><tr><th>Data</th><th>Empresa</th><th>Casa</th><th>Recomendação</th><th>Preço-alvo</th></tr></thead><tbody>
            ${linhas.length ? linhas.map((m) => `<tr class="link" data-t="${esc(m.t)}"><td>${dataBr(m.dt)}</td><td>${empCel(EMP[m.t])}</td><td><b>${esc(m.casa)}</b></td><td>${m.rec ? esc(textoRec(m, ref)) : '<span class="mudo">—</span>'}</td><td>${m.alvo ? esc(textoAlvo(m, brl, ref)) : '<span class="mudo">—</span>'}</td></tr>`).join('') : `<tr><td colspan="5" class="mudo">Nenhuma mudança com esse filtro em ${st.dias} dias.</td></tr>`}
          </tbody></table>`;
        };
        chips('#cs-dias', [[7, '7 dias'], [30, '30 dias']], st.dias);
        chips('#cs-tipo', [['', 'Tudo'], ['rec', 'Recomendação'], ['alvo', 'Preço-alvo']], st.tipo);
        chips('#cs-casas', [['', 'Todas as casas'], ...casas.map((c) => [c, c])], st.casa);
        const imp = (C.imprensa || []).filter((n) => n.ts.some((t) => EMP[t]));
        $('#cs-imprensa').innerHTML = imp.length ? imprensaHtml(imp.slice(0, 40), { esc, dataBr, linkAcao, EMP, comTickers: true }) : '<p class="mudo" style="margin:0">Nenhuma manchete de banco ou corretora com ticker no título nos últimos 30 dias.</p>';
        desenhar();
        const ligar = (id, chave, conv = (v) => v) => $(id).addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-v]');
          if (!b) return;
          st[chave] = conv(b.dataset.v);
          $$(`${id} .chip-f`).forEach((y) => y.classList.toggle('on', y === b));
          desenhar();
        });
        ligar('#cs-dias', 'dias', Number);
        ligar('#cs-tipo', 'tipo');
        ligar('#cs-casas', 'casa');
        $('#cs-busca').addEventListener('input', (ev) => { st.busca = ev.target.value; desenhar(); });
        $('#cs-tabela').addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t); });
      },
    };
    return Pg;
  }

  raiz.PrismaCasas = { bloco, temBloco, pagina, textoRec, textoAlvo, textoMudanca, variacao };
})(typeof window !== 'undefined' ? window : globalThis);
