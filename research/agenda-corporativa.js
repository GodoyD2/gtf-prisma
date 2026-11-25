/* Agenda corporativa do site público (#/agenda-corporativa), desde 24/11/2026. Pedido do dono: data com, pagamento,
 * assembleias e ofertas num calendário só.
 *
 * Junta três fontes que o site já tem, sem chamada nova ao abrir:
 * - data com e pagamento: o pacote do dia (window.PRISMA.proventos, Fundamentus e B3, na escala de hoje);
 * - balanços: a agenda oficial do pacote (window.PRISMA.agenda, tipo 'balanco': CVM, Nasdaq e o PDF do Research);
 * - assembleias e ofertas: historico/agenda/corporativa.json (scripts/site-agenda-corporativa.mjs, base IPE da CVM).
 * Só fato e data, com o link do documento na CVM. "Só as que eu sigo" usa a mesma lista do botão Seguir da página da ação.
 *
 * Sem export: script comum, deixa tudo em PrismaAgendaCorp. Contas testadas em tests/site-agenda-corporativa.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const somarDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

  /** Os eventos de `hoje` a `hoje + dias`, em ordem: { data, tipo, t, titulo, sub, link }. */
  function montarEventos({ hoje, proventos = [], agenda = [], corp = null, dias = 45 }) {
    const ate = somarDias(hoje, dias);
    const ev = [];
    const dentro = (d) => d && d >= hoje && d <= ate;
    // Dividendo e JCP da mesma empresa no mesmo dia viram uma linha (a regra da home).
    const juntar = new Map();
    for (const p of proventos) {
      for (const [campo, tipo] of [['dataCom', 'com'], ['pagamento', 'pag']]) {
        if (!dentro(p[campo])) continue;
        const k = `${tipo}|${p.t}|${p[campo]}`;
        const x = juntar.get(k) || { data: p[campo], tipo, t: p.t, valor: 0, tipos: new Set(), dy: 0 };
        x.valor += fin(p.valor) ? p.valor : 0; x.tipos.add(p.tipo === 'JCP' ? 'JCP' : 'dividendo'); x.dy += fin(p.dy) ? p.dy : 0;
        juntar.set(k, x);
      }
    }
    for (const x of juntar.values()) ev.push({ data: x.data, tipo: x.tipo, t: x.t, valor: x.valor, tipos: [...x.tipos], dy: x.dy || null });
    for (const a of agenda) if (a?.tipo === 'balanco' && dentro(a.data)) ev.push({ data: a.data, tipo: 'bal', t: a.ticker || null, titulo: a.titulo, sub: [a.hora, a.periodo].filter(Boolean).join(' · '), pais: a.pais || 'BR' });
    for (const a of corp?.assembleias || []) if (dentro(a.data)) ev.push({ data: a.data, tipo: 'ass', t: a.t, titulo: a.tipo, sub: (a.assunto || []).join('; '), link: a.link });
    const ORDEM = { bal: 0, ass: 1, com: 2, pag: 3 };
    return ev.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : ORDEM[a.tipo] - ORDEM[b.tipo] || String(a.t).localeCompare(String(b.t))));
  }

  function pagina(dd) {
    const { $, $$, esc, num, brl, pct, dataBr, aoSair, P, EMP, linkAcao, logo } = dd;
    const NOME = { com: 'Data com', pag: 'Pagamento', bal: 'Resultado', ass: 'Assembleia' };
    const estado = { filtro: '', seguidas: false };
    const seguidas = () => { try { return new Set(JSON.parse(localStorage.getItem('prisma.seguindo') || '[]')); } catch (e) { return new Set(); } };
    const diaLongo = (iso) => { const t = new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' }); return t.charAt(0).toUpperCase() + t.slice(1); };
    const html = () => `<div class="wrap mq ac">
      <div class="pag-cab"><div><p class="sobre">Agenda</p><h1 class="pag-titulo">Agenda corporativa</h1><p class="pag-sub">Data com e pagamento de proventos, divulgação de resultados e assembleias das empresas do Prisma nos próximos 45 dias, e as ofertas públicas recentes.</p></div></div>
      <div class="ac-ctl"><div class="seg" id="ac-filtro" role="group" aria-label="Tipo"><button type="button" data-f="" class="on">Tudo</button><button type="button" data-f="com">Data com</button><button type="button" data-f="pag">Pagamento</button><button type="button" data-f="bal">Resultados</button><button type="button" data-f="ass">Assembleias</button></div>
        <label class="ac-seg"><input type="checkbox" id="ac-seguidas"> Só as que eu sigo</label></div>
      <div class="ac-grade"><div id="ac-lista"><p class="mudo">Carregando…</p></div><aside id="ac-ofertas"></aside></div>
      <p class="mq-fonte" id="ac-fonte"></p></div>`;
    async function montar() {
      let vivo = true; aoSair(() => { vivo = false; });
      let corp = null;
      try { const r = await fetch('/historico/agenda/corporativa.json'); corp = r.ok ? JSON.parse(await r.text()) : null; } catch (e) { corp = null; }
      if (!vivo || !$('#ac-lista')) return;
      const todos = montarEventos({ hoje: P.hoje, proventos: P.proventos || [], agenda: P.agenda || [], corp });
      const empCel = (t, alt) => (t && EMP[t] ? `<a class="emp" href="${linkAcao(t)}">${logo(t, 's')}<span class="emp-txt"><span class="emp-t">${esc(t)}</span><span class="emp-n">${esc(EMP[t].n)}</span></span></a>` : `<span class="emp-txt"><span class="emp-t">${esc(alt || t || '')}</span></span>`);
      const desenhar = () => {
        const seg = estado.seguidas ? seguidas() : null;
        const ev = todos.filter((x) => (!estado.filtro || x.tipo === estado.filtro) && (!seg || (x.t && seg.has(x.t))));
        const porDia = new Map(); for (const x of ev) { if (!porDia.has(x.data)) porDia.set(x.data, []); porDia.get(x.data).push(x); }
        $('#ac-lista').innerHTML = ev.length ? [...porDia.entries()].map(([d, xs]) => `<section class="card ac-dia"><h3 class="ac-data">${esc(diaLongo(d))}${d === P.hoje ? ' <span class="chip">hoje</span>' : ''}</h3>
          ${xs.map((x) => `<div class="ac-ev"><span class="ac-tipo ac-${x.tipo}">${NOME[x.tipo]}</span>${empCel(x.t, x.titulo)}<span class="ac-det">${
            x.tipo === 'com' || x.tipo === 'pag' ? `${x.tipos.join(' e ')} de ${brl(x.valor, 4)} por ação${fin(x.dy) ? ` <span class="mudo">(${pct(x.dy, 2)} do preço)</span>` : ''}`
            : x.tipo === 'bal' ? `${x.pais === 'US' ? 'Resultado lá fora' : 'Resultado'}${x.sub ? ` <span class="mudo">${esc(x.sub)}</span>` : ''}`
            : `${esc(x.titulo)}${x.sub ? ` <span class="mudo">${esc(x.sub.slice(0, 180))}</span>` : ''}${x.link ? ` <a class="mais" href="${esc(x.link)}" target="_blank" rel="noopener">Edital</a>` : ''}`
          }</span></div>`).join('')}</section>`).join('') : `<div class="card" style="padding:22px"><p class="mudo" style="margin:0">${estado.seguidas ? 'Nenhum evento das empresas que você segue nos próximos 45 dias. Siga uma empresa pelo botão na página dela.' : 'Nenhum evento nesse filtro.'}</p></div>`;
      };
      desenhar();
      const ofs = corp?.ofertas || [];
      $('#ac-ofertas').innerHTML = `<section class="card"><div class="card-cab"><div><h3 class="card-titulo">Ofertas públicas recentes</h3><p class="card-sub">Últimos 45 dias, das empresas do Prisma</p></div></div><div class="card-corpo">${ofs.length ? ofs.slice(0, 20).map((o) => `<div class="ac-of"><div>${empCel(o.t)}</div><p><span class="mudo">${dataBr(o.data)} · ${esc(o.tipo)}</span><br>${esc(o.assunto || '')} ${o.link ? `<a class="mais" href="${esc(o.link)}" target="_blank" rel="noopener">Documento</a>` : ''}</p></div>`).join('') : '<p class="mudo" style="margin:0">Nenhuma oferta das empresas do Prisma nos últimos 45 dias.</p>'}</div></section>`;
      $('#ac-fonte').innerHTML = `Fontes: proventos do pacote do dia (B3 e Fundamentus; valor por ação na escala de hoje), calendário de resultados da CVM e da Nasdaq, e documentos entregues à CVM (base IPE${corp?.baseIpeAte ? `, entregues até ${dataBr(corp.baseIpeAte)}: a CVM remonta a base aos domingos` : ''}). Data da assembleia como está no edital.`;
      $('#ac-filtro').addEventListener('click', (ev) => { const b = ev.target.closest('[data-f]'); if (!b) return; estado.filtro = b.dataset.f; $$('#ac-filtro button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#ac-seguidas').addEventListener('change', (ev) => { estado.seguidas = ev.target.checked; desenhar(); });
    }
    return { titulo: () => 'Agenda corporativa', html, montar };
  }
  raiz.PrismaAgendaCorp = { montarEventos, pagina };
})(typeof window !== 'undefined' ? window : globalThis);
