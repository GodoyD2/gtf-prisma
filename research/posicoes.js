/* Posições lá fora, desde 30/11/2026: a página #/posicoes (COT da CFTC: quem está comprado e vendido nos futuros do real,
 * do dólar, do petróleo, do ouro...) e a seção "Vendidos a descoberto" da página do BDR (short interest da FINRA).
 * Dados de historico/posicoes/ e historico/vendidos-eua/ (scripts/site-cot.mjs e vendidos-eua.mjs, rodada da noite). É
 * posição declarada, fato: a tela não lê intenção nem aponta direção, e por isso não usa verde e vermelho.
 * Sem export: deixa tudo em PrismaPosicoes.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const ler = (url) => fetch(url).then((r) => (r.ok ? r.text() : null)).then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }).catch(() => null);
  /** "no 75º percentil" em palavras: onde a posição está entre as dos últimos três anos. */
  function lugar(p) {
    if (!fin(p)) return 'sem três anos de história';
    if (p >= 0.9) return 'entre as 10% mais compradas em 3 anos';
    if (p <= 0.1) return 'entre as 10% mais vendidas em 3 anos';
    return `mais comprada que em ${Math.round(p * 100)}% das semanas de 3 anos`;
  }
  function pagina(dd) {
    const { G, $, $$, esc, num, css, dataBr, aoSair } = dd;
    const sin = (v) => `${v > 0 ? '+' : ''}${num(v, 0)}`;
    const estado = { id: 'real', n: 156 };
    return {
      titulo: () => 'Posições em futuros',
      html: () => `<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Posições em futuros</h1><p class="pag-sub">Quanto os investidores não comerciais (fundos e especuladores) estão comprados ou vendidos nas bolsas americanas, toda semana, pelo relatório da CFTC.</p></div></div>
        <section class="card mq-sec" id="ps-g"><div class="card-cab"><div><h3 class="card-titulo" id="ps-t">Carregando…</h3><p class="card-sub" id="ps-s"></p></div><div class="seg" id="ps-n"><button type="button" data-n="156" class="on">3A</button><button type="button" data-n="9999">Tudo</button></div></div><div class="card-corpo"><div class="grafico" id="ps-d"></div><div id="ps-x"></div></div></section>
        <section class="card mq-sec"><div class="card-cab"><div><h3 class="card-titulo">Todos os contratos</h3><p class="card-sub">Comprados menos vendidos, em contratos. Toque para ver o gráfico</p></div></div><div id="ps-l"></div><div class="card-corpo"><p class="mq-fonte" id="ps-f"></p></div></section></div>`,
      async montar() {
        let vivo = true; let parar = null; aoSair(() => { vivo = false; parar?.(); });
        const j = await ler('/historico/posicoes/lista.json');
        if (!vivo || !$('#ps-l')) return;
        if (!j?.itens?.length) { $('#ps-t').textContent = 'As posições ainda não saíram'; $('#ps-s').textContent = 'Elas são refeitas toda noite.'; return; }
        if (!j.itens.some((x) => x.id === estado.id)) estado.id = j.itens[0].id;
        const grupos = [...new Set(j.itens.map((x) => x.g))];
        const tabela = () => { $('#ps-l').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab ps-tab"><thead><tr><th>Contrato</th><th class="num">Saldo</th><th class="num mq-esconde">Na semana</th><th class="num">Do aberto</th><th>3 anos</th></tr></thead><tbody>${grupos.map((g) => `<tr class="mq-td-grupo"><td colspan="5">${esc(g)}</td></tr>${j.itens.filter((x) => x.g === g).map((x) => `<tr class="link${x.id === estado.id ? ' on' : ''}" data-id="${x.id}"><td><b>${esc(x.n)}</b> <span class="mudo mq-esconde">${esc(x.bolsa)}</span></td><td class="num">${sin(x.liq)}</td><td class="num mq-esconde">${fin(x.d1) ? sin(x.d1) : '—'}</td><td class="num">${num(x.fatia * 100, 1)}%</td><td>${fin(x.perc) ? `<span class="ps-r" title="${esc(lugar(x.perc))}"><i style="left:${(x.perc * 100).toFixed(0)}%"></i></span>` : '—'}</td></tr>`).join('')}`).join('')}</tbody></table></div>`; };
        const grafico = async () => {
          const x = j.itens.find((y) => y.id === estado.id);
          $('#ps-t').textContent = x.n; $('#ps-s').textContent = `Comprados menos vendidos entre os não comerciais, em contratos. Acima de zero: ${x.alta}`;
          const a = await ler(`/historico/posicoes/${x.id}.json`);
          if (!vivo || estado.id !== x.id || !$('#ps-d')) return;
          parar?.(); parar = null;
          if (!a?.l?.length) { $('#ps-d').innerHTML = '<p class="mudo">Sem o histórico deste contrato.</p>'; return; }
          const l = a.l.slice(-estado.n);
          parar = G.linha($('#ps-d'), { datas: l.map((y) => y[0]), series: [{ nome: 'Saldo', cor: css('--cobalto'), valores: l.map((y) => y[2] - y[3]), area: false }], altura: 280, fmtY: (v) => (Math.abs(v) >= 1e6 ? `${num(v / 1e6, 1)} mi` : `${num(v / 1e3, 0)} mil`), fmtDica: (v) => `${sin(v)} contratos`, linhaRef: { valor: 0, rotulo: '0' } });
          $('#ps-x').innerHTML = `<div class="cp-mini"><span>Comprados <b>${num(x.compra, 0)}</b></span><span>Vendidos <b>${num(x.venda, 0)}</b></span><span>Contratos em aberto <b>${num(x.aberto, 0)}</b></span><span>Posição <b>${lugar(x.perc)}</b></span></div><p class="mq-fonte">Fonte: CFTC, Commitments of Traders (relatório legado, só futuros), ${esc(x.bolsa)}. Posição de ${dataBr(x.data)}.</p>`;
        };
        const ul = j.itens.map((x) => x.data).sort().at(-1);
        $('#ps-f').textContent = `A CFTC fotografa a posição na terça e publica na sexta; a última é de ${dataBr(ul)}. "Do aberto" é o saldo sobre os contratos em aberto. A régua mostra onde o saldo, como fatia do aberto, está entre os dos últimos três anos: à esquerda mais vendido, à direita mais comprado. É posição declarada, não é previsão nem recomendação.`;
        tabela(); grafico();
        $('#ps-l').addEventListener('click', (ev) => { const tr = ev.target.closest('[data-id]'); if (!tr) return; estado.id = tr.dataset.id; tabela(); grafico(); $('#ps-g').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
        $('#ps-n').addEventListener('click', (ev) => { const b = ev.target.closest('[data-n]'); if (!b) return; estado.n = Number(b.dataset.n); $$('#ps-n button').forEach((y) => y.classList.toggle('on', y === b)); grafico(); });
      },
      /** A seção da página do BDR, antes das Notícias. */
      async secaoDaAcao(t, { vivo }) {
        const e = dd.EMP?.[t]; if (e?.tipo !== 'bdr' || !e.us) return;
        let j = await ler(`/historico/vendidos-eua/${encodeURIComponent(e.us)}.json`);
        // De assinante, como o aluguel (30/11/2026): na vitrine o arquivo vem sem número e o plano pago o completa pela rota.
        if (j?.vitrine && raiz.PrismaPlano?.completar) j = await raiz.PrismaPlano.completar('vendidos-eua', e.us, j);
        const alvo = document.getElementById('s-noticias') || document.querySelector('#conteudo .secao:last-of-type');
        if (!vivo() || !j || !alvo || document.getElementById('s-vendidos')) return;
        const trancar = (h) => (dd.pro ? dd.pro(h, 'Vendidos a descoberto nos Estados Unidos', 'Quantas ações estão vendidas, os dias para cobrir e a série ficam com os planos Investidor, Pro e Black.', 'investidor', { botao: 'Assinar', origem: 'papel', x: t }) : h);
        if (j.vitrine && !j.s) { alvo.insertAdjacentHTML('beforebegin', trancar(`<section id="s-vendidos" class="secao mq" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Lá fora</p><h2 class="titulo-secao">Vendidos a descoberto nos Estados Unidos</h2></div></div><div class="card"><div class="tabela-envolve"><table class="tabela"><tbody>${dd.linhasOcultas ? dd.linhasOcultas(7, 1) : ''}</tbody></table></div></div></section>`)); return; }
        if (!j.s?.length) return;
        const qtd = (v) => (v >= 1e9 ? `${num(v / 1e9, 2)} bi` : v >= 1e6 ? `${num(v / 1e6, 1)} mi` : `${num(v / 1e3, 0)} mil`);
        const ant = j.s.at(-2); const d1 = ant ? j.vendido / ant[1] - 1 : null;
        const anoAlvo = `${Number(j.data.slice(0, 4)) - 1}${j.data.slice(4)}`; const ha1 = [...j.s].reverse().find((x) => x[0] <= anoAlvo); const da = ha1 ? j.vendido / ha1[1] - 1 : null;
        const pct = (v) => `${v > 0 ? '+' : ''}${num(v * 100, 1)}%`;
        alvo.insertAdjacentHTML('beforebegin', trancar(`<section id="s-vendidos" class="secao mq" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Lá fora</p><h2 class="titulo-secao">Vendidos a descoberto nos Estados Unidos</h2><p class="pag-sub">Quantas ações de ${esc(e.us)} estão vendidas a descoberto no mercado americano, na posição de ${dataBr(j.data)}.</p></div></div>
          <div class="mq-lads">${[['Ações vendidas', qtd(j.vendido), fin(d1) ? `${pct(d1)} contra ${dataBr(ant[0]).slice(0, 5)}` : ''], fin(j.pct) ? ['Das ações da companhia', `${num(j.pct * 100, 2)}%`, j.adr ? 'em ADRs' : 'pela capa do último balanço'] : null, fin(j.dias) ? ['Dias para cobrir', num(j.dias, 1), 'pelo volume médio do período'] : null, fin(da) ? ['Em um ano', pct(da), `contra ${dataBr(ha1[0])}`] : null].filter(Boolean).map(([r, v, s]) => `<div class="mq-lad"><span class="mq-lad-rot">${r}</span><b class="mq-lad-val">${v}</b><span class="mq-lad-sub">${s}</span></div>`).join('')}</div>
          <div class="card" style="margin-top:14px"><div class="card-corpo"><div class="grafico" id="vd-g"></div><p class="mq-fonte">Fonte: FINRA, posição consolidada em todas as bolsas, duas vezes por mês, publicada cerca de oito dias úteis depois da data. Na quantidade de ações de hoje (posição de antes de um desdobramento é ajustada). Dias para cobrir: ações vendidas sobre o volume médio diário do período. ${fin(j.pct) ? `A fatia é sobre as ações da companhia${j.adr ? ', em ADRs' : ''}, não sobre o free float. ` : ''}Venda a descoberto pode ser aposta na queda ou proteção de outra posição: o número não diz qual.</p></div></div></section>`));
        const parar = j.s.length > 2 ? G.linha($('#vd-g'), { datas: j.s.map((x) => x[0]), series: [{ nome: 'Ações vendidas', cor: css('--cobalto'), valores: j.s.map((x) => x[1]), area: true }], altura: 230, fmtY: qtd, fmtDica: (v) => `${qtd(v)} de ações` }) : null;
        if (!parar) $('#vd-g').remove();
        aoSair(() => parar?.());
      },
    };
  }
  raiz.PrismaPosicoes = { pagina, lugar };
})(typeof window !== 'undefined' ? window : globalThis);
