/* Movimentação de administradores e controladores (#/insiders e a seção da página da ação), desde 25/11/2026.
 * Dados de historico/insiders/ (scripts/site-insiders.mjs, rodada da noite), da CVM: só compra e venda à vista de ações
 * da própria companhia, por grupo (controlador, conselho, diretoria, outros), como a companhia declarou. É fato, não
 * sinal de compra ou venda: a tela diz o que foi negociado e quando, sem ler intenção.
 * Sem export: script comum, deixa tudo em PrismaInsiders.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const GRUPOS = [['controlador', 'Controlador'], ['conselho', 'Conselho'], ['diretoria', 'Diretoria'], ['outros', 'Outros']];
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
  const ler = (url) => fetch(url).then((r) => (r.ok ? r.text() : null)).then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  /** Fiscal e órgão estatutário juntos em "outros". */
  const porGrupo = (gs) => ({ controlador: gs.controlador || 0, conselho: gs.conselho || 0, diretoria: gs.diretoria || 0, outros: (gs.fiscal || 0) + (gs.estatutario || 0) });

  function pagina(dd) {
    const { $, $$, esc, num, aoSair, EMP, linkAcao, empCel } = dd;
    const reais = (v) => { if (!fin(v) || v === 0) return '<span class="mudo">—</span>'; const a = Math.abs(v); const s = a >= 1e9 ? `${num(a / 1e9, 2)} bi` : a >= 1e6 ? `${num(a / 1e6, 1)} mi` : a >= 1e3 ? `${num(a / 1e3, 0)} mil` : num(a, 0); return `<span class="${v > 0 ? 'alta' : 'baixa'}">${v > 0 ? '+' : '−'}R$ ${s}</span>`; };
    const bruto = (v) => (fin(v) && v > 0 ? `R$ ${v >= 1e9 ? `${num(v / 1e9, 2)} bi` : v >= 1e6 ? `${num(v / 1e6, 1)} mi` : `${num(v / 1e3, 0)} mil`}` : '—');
    // Bloco acima de 20% do valor de mercado num mês é quase sempre troca de controle ou venda em bloco: a tela avisa.
    const grande = (t, v) => { const vm = EMP[t]?.vm; return fin(vm) && vm > 0 && v / vm > 0.2; };
    const estado = { mes: null, lado: '' };
    const NOTA = 'Fonte: CVM, dados abertos (valores mobiliários negociados e detidos, art. 11 da Resolução CVM 44). A companhia entrega até o 10º dia do mês seguinte, por grupo e sem o nome das pessoas. Entram só compra e venda à vista de ações da própria companhia; plano de remuneração, posse, desligamento, empréstimo e subscrição ficam de fora. Valores como a companhia declarou. Negociar ou não negociar tem muitos motivos (prazo de vedação, tributo, plano de venda): é fato, não recomendação.';

    const Pagina = {
      titulo: () => 'Administradores e controladores',
      html: () => `<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Ações</p><h1 class="pag-titulo">Administradores e controladores</h1><p class="pag-sub">O que controladores, conselheiros e diretores compraram e venderam das ações da própria companhia, mês a mês, pelos formulários entregues à CVM.</p></div></div>
        <div class="ac-ctl"><div class="seg" id="in-mes"></div><div class="seg" id="in-lado"><button type="button" data-l="" class="on">Todas</button><button type="button" data-l="c">Compraram mais</button><button type="button" data-l="v">Venderam mais</button></div></div>
        <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo" id="in-n">Companhias</h3><p class="card-sub">Saldo do mês por grupo: compras menos vendas à vista</p></div></div><div class="tabela-envolve" id="in-tab"><p class="mudo" style="padding:20px">Carregando…</p></div>
        <div class="card-corpo"><p class="mq-fonte">${NOTA}</p></div></section></div>`,
      async montar() {
        let vivo = true; aoSair(() => { vivo = false; });
        const j = await ler('/historico/insiders/lista.json');
        if (!vivo || !$('#in-tab')) return;
        if (!j?.linhas) { $('#in-tab').innerHTML = '<p class="mudo" style="padding:20px">A movimentação ainda não saiu. Ela é refeita toda noite.</p>'; return; }
        const meses = [...j.meses].reverse().slice(0, 6);
        estado.mes ||= meses[0];
        $('#in-mes').innerHTML = meses.map((m) => `<button type="button" data-m="${m}"${m === estado.mes ? ' class="on"' : ''}>${rotMes(m)}</button>`).join('');
        const desenhar = () => {
          let xs = j.linhas.filter((r) => r.mes === estado.mes);
          if (estado.lado === 'c') xs = xs.filter((r) => r.saldo > 0); else if (estado.lado === 'v') xs = xs.filter((r) => r.saldo < 0);
          xs.sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo));
          $('#in-n').textContent = `${xs.length} companhias em ${rotMes(estado.mes)}`;
          $('#in-tab').innerHTML = xs.length ? `<table class="tabela"><thead><tr><th>Empresa</th><th class="num">Saldo</th>${GRUPOS.map(([, r]) => `<th class="num">${r}</th>`).join('')}<th class="num">Comprado</th><th class="num">Vendido</th><th></th></tr></thead><tbody>${xs.map((r) => { const g = porGrupo(r.grupos); return `<tr><td>${EMP[r.t] ? `<a href="${linkAcao(r.t)}" style="color:inherit;text-decoration:none">${empCel(EMP[r.t])}</a>` : `<b>${esc(r.t)}</b>`}${grande(r.t, Math.max(r.compra, r.venda)) ? '<div class="mudo" style="font-size:12px">Negócio acima de 20% do valor de mercado: provável bloco ou troca de controle</div>' : ''}</td><td class="num">${reais(r.saldo)}</td>${GRUPOS.map(([k]) => `<td class="num">${reais(g[k])}</td>`).join('')}<td class="num">${bruto(r.compra)}</td><td class="num">${bruto(r.venda)}</td><td>${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">CVM</a>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<p class="mudo" style="padding:20px">Nenhuma companhia neste recorte.</p>';
        };
        desenhar();
        $('#in-mes').addEventListener('click', (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; estado.mes = b.dataset.m; $$('#in-mes button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
        $('#in-lado').addEventListener('click', (ev) => { const b = ev.target.closest('[data-l]'); if (!b) return; estado.lado = b.dataset.l; $$('#in-lado button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      },
      /** A seção da página da ação, antes das Notícias (e depois do histórico da recomendação, se houver). */
      async secaoDaAcao(t, { vivo }) {
        const j = await ler(`/historico/insiders/papel/${encodeURIComponent(t)}.json`);
        if (!vivo() || !j?.meses?.length || document.getElementById('s-insiders')) return;
        const alvo = document.getElementById('s-noticias') || document.querySelector('#conteudo .secao:last-of-type');
        if (!alvo) return;
        alvo.insertAdjacentHTML('beforebegin', `<section id="s-insiders" class="secao" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Administradores</p><h2 class="titulo-secao">Quem é de dentro comprou ou vendeu</h2><p class="sub-secao">Compras menos vendas à vista de ações da companhia por controladores, conselheiros e diretores, mês a mês</p></div></div>
          <div class="card"><div class="tabela-envolve"><table class="tabela"><thead><tr><th>Mês</th><th class="num">Saldo</th>${GRUPOS.map(([, r]) => `<th class="num">${r}</th>`).join('')}<th></th></tr></thead><tbody>${j.meses.map((m) => { const g = porGrupo(Object.fromEntries(Object.entries(m.grupos).map(([k, r]) => [k, r.compra - r.venda]))); return `<tr><td>${rotMes(m.mes)}${grande(t, Math.max(m.compra, m.venda)) ? ' <span class="mudo">bloco</span>' : ''}</td><td class="num">${reais(m.saldo)}</td>${GRUPOS.map(([k]) => `<td class="num">${reais(g[k])}</td>`).join('')}<td>${m.link ? `<a href="${esc(m.link)}" target="_blank" rel="noopener">CVM</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
          <div class="card-corpo" style="padding-top:8px"><p class="mq-fonte">${NOTA} Meses sem compra nem venda à vista não aparecem. <a href="#/insiders">Ver todas as companhias</a></p></div></div></section>`);
      },
    };
    return Pagina;
  }
  raiz.PrismaInsiders = { pagina, porGrupo, rotMes };
})(typeof window !== 'undefined' ? window : globalThis);
