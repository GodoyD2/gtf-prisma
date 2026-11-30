/* Economia global (#/global), desde 30/11/2026: indicador antecedente da OCDE, projeções do FMI, curva de futuros do VIX e
 * navios nos estreitos. Dados de historico/global/ (scripts/site-global.mjs, rodada da noite); cada parte tem o seu
 * arquivo, e a que falta simplesmente não aparece. Projeção é sempre atribuída a quem a fez. Sem export: deixa tudo em
 * PrismaGlobal. Testes em tests/site-global.test.mjs.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const ler = (k) => fetch(`/historico/global/${k}.json`).then((r) => (r.ok ? r.text() : null)).then((t) => { try { const j = JSON.parse(t); return j?.geradoEm ? j : null; } catch (e) { return null; } }).catch(() => null);
  /** Leitura do indicador antecedente: nível contra 100 (a tendência) e o rumo em três meses, só como fato. */
  function rumo(s) {
    const u = s.at(-1)?.[1]; const a = s.at(-4)?.[1]; if (!fin(u) || !fin(a)) return '';
    const d = u - a;
    return `${u >= 100 ? 'acima' : 'abaixo'} da tendência, ${Math.abs(d) < 0.05 ? 'estável' : d > 0 ? 'subindo' : 'caindo'}`;
  }
  /** O formato da curva do VIX: do primeiro ao quarto vencimento mensal. */
  function formaDaCurva(c) {
    if (!c || c.length < 4) return null; const d = c[3][1] / c[0][1] - 1;
    return { d, txt: d > 0.02 ? 'subindo: os vencimentos longos estão mais caros que o curto' : d < -0.02 ? 'invertida: o vencimento curto está mais caro que os longos' : 'quase plana' };
  }
  function pagina(dd) {
    const { G, $, $$, esc, num, css, dataBr, aoSair } = dd;
    const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const mesBr = (m) => `${MES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
    const sin = (v, c) => (fin(v) ? `${v > 0 ? '+' : ''}${num(v, c)}` : '—');
    const sec = (id, t, s, corpo, ctl = '') => `<section class="card mq-sec" id="${id}"><div class="card-cab"><div><h3 class="card-titulo">${t}</h3><p class="card-sub">${s}</p></div>${ctl}</div><div class="card-corpo">${corpo}</div></section>`;
    const estado = { cli: 'BRA', rota: null, ind: 'pib' };
    return {
      titulo: () => 'Economia global',
      html: () => '<div class="wrap mq"><div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Economia global</h1><p class="pag-sub">Para onde apontam os indicadores antecedentes, o que o FMI projeta, quanto custa a proteção na bolsa americana e quantos navios passam nos estreitos do mundo.</p></div><div class="mq-atalhos"><a class="btn" href="#/economia">Brasil e EUA</a><a class="btn" href="#/posicoes">Posições em futuros</a></div></div><div id="gl-c"><p class="mudo">Carregando…</p></div></div>',
      async montar() {
        let vivo = true; const par = {}; aoSair(() => { vivo = false; Object.values(par).forEach((f) => f?.()); });
        const [cli, fmi, vix, rotas] = await Promise.all(['cli', 'fmi', 'vix', 'rotas'].map(ler));
        if (!vivo || !$('#gl-c')) return;
        if (!cli && !fmi && !vix && !rotas) { $('#gl-c').innerHTML = '<div class="card" style="padding:28px"><p class="mudo" style="margin:0">Os dados ainda não saíram. Eles são refeitos toda noite.</p></div>'; return; }
        const cor3 = [css('--cobalto'), css('--tinta-3'), css('--tinta-4')];
        $('#gl-c').innerHTML = [
          cli ? sec('gl-cli', 'Indicador antecedente da OCDE', 'Índice feito para virar antes da atividade; 100 é a tendência de longo prazo. Toque num país', '<div class="mq-di"><div><p class="mq-td-tit" id="gl-cli-t"></p><div class="grafico" id="gl-cli-g"></div></div><div id="gl-cli-l"></div></div><p class="mq-fonte" id="gl-cli-f"></p>') : '',
          fmi ? sec('gl-fmi', 'Projeções do FMI', 'World Economic Outlook, variação no ano, em %', '<div id="gl-fmi-t"></div><p class="mq-fonte" id="gl-fmi-f"></p>', '<div class="seg" id="gl-fmi-s"><button type="button" data-i="pib" class="on">PIB</button><button type="button" data-i="ipc">Inflação</button></div>') : '',
          vix ? sec('gl-vix', 'Curva de futuros do VIX', 'Preço de ajuste de cada vencimento mensal', '<div id="gl-vix-g"></div><div id="gl-vix-l"></div><p class="mq-fonte" id="gl-vix-f"></p>') : '',
          rotas ? sec('gl-rot', 'Navios nos estreitos e canais', 'Passagens por dia, média de 7 dias. Toque numa rota', '<div class="mq-di"><div><p class="mq-td-tit" id="gl-rot-t"></p><div class="grafico" id="gl-rot-g"></div></div><div id="gl-rot-l"></div></div><p class="mq-fonte" id="gl-rot-f"></p>') : '',
        ].join('');
        if (cli) {
          const pintar = () => {
            const x = cli.itens.find((y) => y.c === estado.cli) || cli.itens[0];
            $('#gl-cli-t').innerHTML = `<b>${esc(x.n)}</b> · ${num(x.s.at(-1)[1], 2)} em ${mesBr(x.s.at(-1)[0])}, ${rumo(x.s)}`;
            par.cli?.(); par.cli = G.linha($('#gl-cli-g'), { datas: x.s.map((y) => `${y[0]}-01`), series: [{ nome: x.n, cor: css('--cobalto'), valores: x.s.map((y) => y[1]), area: false }], altura: window.innerWidth > 900 ? 510 : 280, fmtY: (v) => num(v, 0), fmtDica: (v) => num(v, 2), linhaRef: { valor: 100, rotulo: 'tendência' } });
            $('#gl-cli-l').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab gl-tab"><thead><tr><th>País</th><th class="num">Índice</th><th class="num">3 meses</th><th class="num">12 meses</th></tr></thead><tbody>${cli.itens.map((y) => { const u = y.s.at(-1)[1]; return `<tr class="link${y.c === x.c ? ' on' : ''}" data-c="${y.c}"><td><b>${esc(y.n)}</b></td><td class="num">${num(u, 1)}</td><td class="num">${sin(u - y.s.at(-4)?.[1], 2)}</td><td class="num">${sin(u - y.s.at(-13)?.[1], 2)}</td></tr>`; }).join('')}</tbody></table></div>`;
          };
          pintar(); $('#gl-cli-l').addEventListener('click', (ev) => { const tr = ev.target.closest('[data-c]'); if (tr) { estado.cli = tr.dataset.c; pintar(); } });
          $('#gl-cli-f').textContent = `Fonte: OCDE, indicador composto antecedente ajustado por amplitude, até ${mesBr(cli.itens[0].s.at(-1)[0])}. O índice diz se a atividade está acima ou abaixo da tendência dela, não o tamanho do crescimento, e o passado é revisado todo mês.`;
        }
        if (fmi) {
          const ano = new Date().getFullYear();
          const pintar = () => {
            $('#gl-fmi-t').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab gl-tab"><thead><tr><th>País</th>${fmi.anos.map((a) => `<th class="num">${a}${a >= ano ? 'E' : ''}</th>`).join('')}</tr></thead><tbody>${fmi.itens.map((x) => `<tr${x.c === 'BRA' ? ' class="on"' : ''}><td><b>${esc(x.n)}</b></td>${x[estado.ind].map((v) => `<td class="num">${fin(v) ? num(v, 1) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
          };
          pintar(); $('#gl-fmi-s').addEventListener('click', (ev) => { const b = ev.target.closest('[data-i]'); if (!b) return; estado.ind = b.dataset.i; $$('#gl-fmi-s button').forEach((y) => y.classList.toggle('on', y === b)); pintar(); });
          $('#gl-fmi-f').textContent = `Fonte: FMI, World Economic Outlook (PIB real e preços ao consumidor, média do ano), ${fmi.primeira ? `consulta de ${dataBr(fmi.geradoEm.slice(0, 10))}` : `números em vigor desde ${dataBr(fmi.mudouEm)}`}. São projeções do FMI, que as refaz em abril e outubro; ${fmi.anos[0]} pode ainda ser estimativa.`;
        }
        if (vix) {
          const venc = vix.hoje.c;
          const pts = (f) => (f ? f.c.map(([d, v]) => [(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${f.data}T00:00:00Z`)) / 864e5 / 30.44, v]) : []);
          const series = [['hoje', vix.hoje], ['semana', vix.semana], ['mes', vix.mes]].filter((x) => x[1]).map(([k, f], i) => ({ nome: `Ajuste de ${dataBr(f.data)}`, cor: cor3[i], pontos: pts(f), largura: i ? 1.6 : 2.4, tracejada: i > 0, pontosVisiveis: i === 0 }));
          par.vix = raiz.PrismaMacro?.curvaXY($('#gl-vix-g'), { series, fmtX: (v, l) => (l ? `em ${num(v, 1)} meses` : `${num(v, 0)}m`), fmtY: (v) => num(v, 0), fmtDica: (v) => num(v, 2), altura: 260 });
          const f = formaDaCurva(venc);
          $('#gl-vix-l').innerHTML = `<div class="mq-leg">${series.map((x) => `<span><i style="background:${x.cor}"></i>${x.nome}</span>`).join('')}</div><div class="cp-mini">${vix.vista && fin(vix.vista.v) ? `<span>VIX à vista <b>${num(vix.vista.v, 2)}</b> (${dataBr(vix.vista.data).slice(0, 5)})</span>` : ''}<span>Próximo vencimento <b>${num(venc[0][1], 2)}</b> (${dataBr(venc[0][0]).slice(0, 5)})</span>${f ? `<span>Curva <b>${f.txt}</b></span>` : ''}</div>`;
          $('#gl-vix-f').textContent = `Fonte: Cboe, preço de ajuste diário de ${dataBr(vix.hoje.data)}, só os vencimentos mensais. O VIX mede a volatilidade que as opções do S&P 500 embutem para os próximos 30 dias; o futuro é o preço dela em cada data.`;
        }
        if (rotas) {
          estado.rota ||= rotas.itens[0].id;
          const pintar = () => {
            const x = rotas.itens.find((y) => y.id === estado.rota) || rotas.itens[0];
            $('#gl-rot-t').innerHTML = `<b>${esc(x.n)}</b> · ${esc(x.sub)}`;
            par.rot?.(); par.rot = G.linha($('#gl-rot-g'), { datas: x.s.map((y) => y[0]), series: [{ nome: 'Navios por dia', cor: css('--cobalto'), valores: x.s.map((y) => y[1]), area: true }], altura: window.innerWidth > 900 ? 340 : 280, fmtY: (v) => num(v, 0), fmtDica: (v) => `${num(v, 1)} navios por dia` });
            const pc = (a, b) => (fin(a) && fin(b) && b > 0 ? `${a / b - 1 > 0 ? '+' : ''}${num((a / b - 1) * 100, 0)}%` : '—');
            $('#gl-rot-l').innerHTML = `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab gl-tab"><thead><tr><th>Rota</th><th class="num">Por dia</th><th class="num">Em 1 ano</th><th class="num">Contra 2023</th></tr></thead><tbody>${rotas.itens.map((y) => `<tr class="link${y.id === x.id ? ' on' : ''}" data-r="${y.id}"><td><b>${esc(y.n)}</b></td><td class="num">${fin(y.m7) ? num(y.m7, 0) : '—'}</td><td class="num">${pc(y.m7, y.m7ano)}</td><td class="num">${pc(y.m7, y.m2023)}</td></tr>`).join('')}</tbody></table></div>`;
          };
          pintar(); $('#gl-rot-l').addEventListener('click', (ev) => { const tr = ev.target.closest('[data-r]'); if (tr) { estado.rota = tr.dataset.r; pintar(); } });
          $('#gl-rot-f').textContent = `Fonte: FMI e Universidade de Oxford, PortWatch, por sinais de satélite dos navios, até ${dataBr(rotas.itens.map((x) => x.ate).sort()[0])}. Conta as passagens, não a carga, e navio com o sinal desligado ou embaralhado não aparece. "Contra 2023" compara com a média daquele ano, antes dos ataques no Mar Vermelho. O PortWatch publica com cerca de uma semana de atraso e revisa os dias recentes.`;
        }
      },
    };
  }
  raiz.PrismaGlobal = { pagina, rumo, formaDaCurva };
})(typeof window !== 'undefined' ? window : globalThis);
