/* Seção "Banco Central" da página do banco, desde 30/11/2026: IF.data trimestre a trimestre (carteira, inadimplência,
 * cobertura, Basileia, resultado). Dados de historico/bancos-bacen/<TICKER>.json (scripts/bancos-bacen.mjs, rodada da noite).
 * Só fato, sem leitura de compra ou venda; por isso sem verde e vermelho. Sem export: deixa tudo em PrismaBacen.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const tri = (am) => `${Math.ceil(+am.slice(4) / 3)}T${am.slice(2, 4)}`;
  const base = (am) => `${am.slice(4)}/${am.slice(0, 4)}`;
  const fimDoMes = (am) => `${am.slice(0, 4)}-${am.slice(4)}-${new Date(Date.UTC(+am.slice(0, 4), +am.slice(4), 0)).getUTCDate()}`;
  const anoAntes = (am) => `${+am.slice(0, 4) - 1}${am.slice(4)}`;
  const L = (k, rot, f, dica) => ({ k, rot, f, dica });
  /** As linhas da tabela: campo (ou tri.campo, o resultado isolado no trimestre), rótulo e formato. */
  const GRUPOS = [
    ['Crédito', [L('carteira', 'Carteira de crédito', 'v', 'Contábil, do Resumo do IF.data, com a operação no exterior. Líquida da perda esperada desde 2025.'), L('brasil', 'Carteira no Brasil', 'v', 'Pelo SCR, a que o Banco Central detalha por modalidade e atraso.'), L('pf', 'Pessoa física', 'v'), L('pj', 'Pessoa jurídica', 'v'), L('exterior', 'Carteira no exterior', 'v'), L('clientes', 'Clientes com crédito', 'n')]],
    ['Qualidade', [L('inadimplencia', 'Inadimplência', '%', 'Carteira inadimplida arrastada sobre a carteira no Brasil. Publicada desde o 1T25.'), L('vencido15', 'Vencido há 15 dias ou mais', '%', 'O valor vencido há 15 dias ou mais sobre a carteira no Brasil.'), L('vencido15Pf', 'Vencido, pessoa física', '%'), L('vencido15Pj', 'Vencido, pessoa jurídica', '%'), L('problematicos', 'Ativos problemáticos', '%', 'Sobre a carteira no Brasil. Publicado desde o 1T25.'), L('riscoEH', 'Risco E a H', '%', 'Níveis E, F, G e H da classificação antiga, sobre AA a H. Até 2024.'), L('provisao', 'Perda esperada provisionada', 'v'), L('provisaoPct', 'Perda esperada sobre a carteira bruta', '%'), L('cobertura', 'Cobertura da inadimplência', '%', 'Perda esperada sobre a carteira inadimplida.')]],
    ['Capital', [L('basileia', 'Índice de Basileia', '%'), L('capitalPrincipal', 'Capital principal', '%'), L('nivel1', 'Capital nível I', '%'), L('alavancagem', 'Razão de alavancagem', '%', 'Capital nível I sobre a exposição total.'), L('imobilizacao', 'Imobilização', '%'), L('rwa', 'Ativos ponderados pelo risco', 'v')]],
    ['Balanço', [L('ativo', 'Ativo total', 'v'), L('pl', 'Patrimônio líquido', 'v'), L('captacoes', 'Captações', 'v'), L('depositos', 'Depósitos', 'v'), L('depVista', 'À vista', 'v'), L('depPoupanca', 'Poupança', 'v'), L('depPrazo', 'A prazo', 'v'), L('lci', 'LCI', 'v'), L('lca', 'LCA', 'v'), L('lf', 'Letras financeiras', 'v')]],
    ['Resultado do trimestre', [L('tri.rendasCredito', 'Rendas de operações de crédito', 'v'), L('tri.captacao', 'Despesas de captação', 'v'), L('tri.perdas', 'Perdas com crédito', 'v'), L('tri.intermediacao', 'Resultado da intermediação', 'v', 'Depois das perdas com crédito.'), L('tri.pagamentos', 'Resultado com pagamentos', 'v', 'Publicado à parte desde o 1T25.'), L('tri.servicos', 'Prestação de serviços', 'v'), L('tri.tarifas', 'Tarifas', 'v'), L('tri.pessoal', 'Despesas de pessoal', 'v'), L('tri.administrativas', 'Despesas administrativas', 'v'), L('tri.lucro', 'Lucro líquido', 'v'), L('roe', 'ROE em 12 meses', '%', 'Lucro de quatro trimestres sobre o patrimônio médio de cinco fins de trimestre.')]],
  ];
  const valor = (t, k) => (k.startsWith('tri.') ? t?.tri?.[k.slice(4)] : t?.[k]);
  function secao(j, dd, { todos = false } = {}) {
    const { esc, num, dataBr } = dd;
    const u = j.t[j.t.length - 1]; const a = j.t.find((t) => t.am === anoAntes(u.am));
    const pct = (v, c = 2) => `${num(v * 100, c)}%`;
    const din = (v) => `${v < 0 ? '-' : ''}R$ ${Math.abs(v) >= 1e12 ? `${num(Math.abs(v) / 1e12, 2)} tri` : Math.abs(v) >= 1e9 ? `${num(Math.abs(v) / 1e9, 1)} bi` : `${num(Math.abs(v) / 1e6, 0)} mi`}`;
    const pp = (k) => (fin(u[k]) && fin(a?.[k]) ? `${u[k] >= a[k] ? '+' : ''}${num((u[k] - a[k]) * 100, 1)} pp em um ano` : '');
    const var_ = (k) => { const x = valor(u, k); const y = valor(a, k); return fin(x) && fin(y) && y > 0 ? `${x >= y ? '+' : ''}${num((x / y - 1) * 100, 1)}% em um ano` : ''; };
    const m = j.mediana || {}; const med = (k, c = 1) => (fin(m[k]) ? `mediana de ${m.n} bancos: ${pct(m[k], c)}` : '');
    const lad = (rot, v, ...s) => (v == null ? '' : `<div class="mq-lad"><span class="mq-lad-rot">${rot}</span><b class="mq-lad-val">${v}</b>${s.filter(Boolean).map((x) => `<span class="mq-lad-sub">${x}</span>`).join('')}</div>`);
    const cartoes = [
      lad('Carteira de crédito', fin(u.carteira) ? din(u.carteira) : null, var_('carteira'), fin(u.exterior) && fin(u.brasil) && u.exterior / (u.exterior + u.brasil) > 0.02 ? `${pct(u.exterior / (u.exterior + u.brasil), 0)} no exterior` : ''),
      lad('Inadimplência', fin(u.inadimplencia) ? pct(u.inadimplencia) : null, pp('inadimplencia'), med('inadimplencia')),
      lad('Vencido há 15 dias ou mais', fin(u.vencido15) ? pct(u.vencido15) : null, pp('vencido15'), med('vencido15')),
      lad('Cobertura', fin(u.cobertura) ? pct(u.cobertura, 0) : null, fin(a?.cobertura) ? `era ${pct(a.cobertura, 0)} um ano antes` : '', med('cobertura', 0)),
      lad('Basileia', fin(u.basileia) ? pct(u.basileia, 1) : null, pp('basileia'), med('basileia')),
      lad('Capital principal', fin(u.capitalPrincipal) ? pct(u.capitalPrincipal, 1) : null, pp('capitalPrincipal'), med('capitalPrincipal')),
      lad('Lucro do trimestre', fin(u.tri?.lucro) ? din(u.tri.lucro) : null, var_('tri.lucro')),
      lad('ROE em 12 meses', fin(u.roe) ? pct(u.roe, 1) : null, pp('roe'), med('roe')),
    ].join('');
    const card = (id, t, s, corpo, ctl = '') => `<section class="card" id="${id}"><div class="card-cab"><div><h3 class="card-titulo">${t}</h3><p class="card-sub">${s}</p></div>${ctl}</div><div class="card-corpo">${corpo}</div></section>`;
    const leg = (xs) => `<div class="bb-leg">${xs.map(([n, c]) => `<span><i style="background:var(${c})"></i>${n}</span>`).join('')}</div>`;
    const temMod = j.modalidades?.pf?.length || j.modalidades?.pj?.length;
    const linhasMod = (xs) => xs.filter((x) => x[1] / (u.brasil || Infinity) >= 0.001).map(([n, tot, v, ta, va]) => `<tr><td>${esc(n)}</td><td class="num">${din(tot)}</td><td class="num mq-esconde">${fin(ta) && ta > 0 ? `${tot >= ta ? '+' : ''}${num((tot / ta - 1) * 100, 1)}%` : '–'}</td><td class="num">${fin(v) ? pct(v / tot, 1) : '–'}</td><td class="num">${fin(va) && ta > 0 ? pct(va / ta, 1) : '–'}</td></tr>`).join('');
    const tabMod = temMod ? card('bb-mod', 'Crédito por modalidade', `Carteira no Brasil em ${base(u.am)} e o vencido há 15 dias ou mais de cada uma`, `<div class="tabela-envolve sem-cartoes"><table class="tabela mq-tab bb-mod"><thead><tr><th>Modalidade</th><th class="num">Carteira</th><th class="num mq-esconde">Em um ano</th><th class="num">Vencido</th><th class="num">Há um ano</th></tr></thead><tbody>${j.modalidades.pf?.length ? `<tr class="bb-grupo"><td colspan="5">Pessoa física</td></tr>${linhasMod(j.modalidades.pf)}` : ''}${j.modalidades.pj?.length ? `<tr class="bb-grupo"><td colspan="5">Pessoa jurídica</td></tr>${linhasMod(j.modalidades.pj)}` : ''}</tbody></table></div>`) : '';
    // Tabela: do trimestre mais novo para o mais velho; linha sem número em nenhum trimestre à vista não aparece.
    const cols = [...j.t].reverse().slice(0, todos ? undefined : 12);
    const cel = (t, l) => { const v = valor(t, l.k); if (!fin(v)) return '–'; return l.f === '%' ? num(v * 100, l.k === 'cobertura' ? 0 : 2) : l.f === 'n' ? num(v / 1e6, 2) : num(v / 1e6, Math.abs(v) < 1e8 ? 1 : 0); };
    const un = (f) => (f === '%' ? ' <em>%</em>' : f === 'n' ? ' <em>mi</em>' : '');
    const corpo = GRUPOS.map(([g, ls]) => { const vis = ls.filter((l) => cols.some((t) => fin(valor(t, l.k)) && valor(t, l.k) !== 0)); return vis.length ? `<tr class="bb-grupo"><td class="res-rot">${g}</td><td colspan="${cols.length}"></td></tr>${vis.map((l) => `<tr><td class="res-rot"${l.dica ? ` title="${esc(l.dica)}"` : ''}>${l.rot}${un(l.f)}</td>${cols.map((t) => `<td class="num">${cel(t, l)}</td>`).join('')}</tr>`).join('')}` : ''; }).join('');
    const holding = j.banco.holding ? ` É a operação no Brasil (${esc(j.banco.instituicao)}), na norma contábil do Banco Central, e não o balanço da ${esc(j.banco.holding)} lá fora.` : '';
    const motivos = [...new Set(j.t.map((t) => t.motivoCredito).filter(Boolean))];
    return `<section id="s-bacen" class="secao mq bb" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Banco Central</p><h2 class="titulo-secao">Crédito, inadimplência e capital</h2><p class="pag-sub">O que o banco informa ao Banco Central a cada trimestre, no conglomerado prudencial, até ${base(u.am)}.${holding}</p></div></div>
      <div class="mq-lads">${cartoes}</div>
      <div class="mq-grade2" style="margin-top:14px">
        ${card('bb-c1', 'Atraso na carteira', 'Percentual da carteira no Brasil', `${leg([['Vencido há 15 dias ou mais', '--cobalto'], ['Inadimplência', '--e4'], ['Risco E a H', '--cmp-5']])}<div class="grafico" id="bb-g1"></div>`)}
        ${card('bb-c2', 'Carteira de crédito', 'Contábil, em R$ bilhões', '<div class="grafico" id="bb-g2"></div>')}
        ${card('bb-c3', 'Capital', 'Percentual dos ativos ponderados pelo risco', `${leg([['Basileia', '--cobalto'], ['Capital principal', '--e4']])}<div class="grafico" id="bb-g3"></div>`)}
        ${card('bb-c4', 'Lucro do trimestre', 'Últimos 16 trimestres, em R$ bilhões', '<div class="grafico" id="bb-g4"></div>')}
      </div>
      ${tabMod}
      ${card('bb-tab', 'Trimestre a trimestre', 'R$ milhões, salvo onde indicado', `<div class="tabela-envolve sem-cartoes res-envolve"><table class="tabela res-tab bb-tab"><thead><tr><th class="res-rot"></th>${cols.map((t) => `<th class="num">${tri(t.am)}</th>`).join('')}</tr></thead><tbody>${corpo}</tbody></table></div>${!todos && j.t.length > 12 ? `<button class="btn" type="button" id="bb-todos" style="margin-top:12px">Ver os ${j.t.length} trimestres</button>` : ''}`)}
      <p class="mq-fonte">Fonte: IF.data, Banco Central, data-base ${base(u.am)}, lido em ${dataBr(j.em)}. <b>Inadimplência</b>: carteira inadimplida arrastada (a operação inteira, não só a parcela em atraso) sobre a carteira no Brasil; o Banco Central a publica desde o 1T25. <b>Vencido há 15 dias ou mais</b>: só o valor vencido. O índice que o banco divulga no release usa outra base e pode ser diferente. <b>Cobertura</b>: perda esperada, que inclui o exterior, sobre a carteira inadimplida. O lucro do IF.data é acumulado no semestre; aqui está isolado no trimestre. Em 2025 a norma contábil mudou (Resolução CMN 4.966) e o crédito passou do conglomerado financeiro para o prudencial: compare com cuidado os dois lados.${motivos.length ? ` ${motivos.map(esc).join(' ')}` : ''}</p></section>`;
  }
  function desenhar(j, { G, css, num, el }) {
    const datas = j.t.map((t) => fimDoMes(t.am)); const paradas = [];
    const $ = (id) => el.querySelector(`#${id}`);
    const linha = (id, defs, esc, fmt) => {
      const series = defs.map(([nome, k, cor]) => ({ nome, cor: css(cor), valores: j.t.map((t) => { const v = valor(t, k); return fin(v) ? v * esc : null; }) })).filter((s) => s.valores.some(fin));
      const i0 = Math.max(0, Math.min(...series.map((s) => s.valores.findIndex(fin))));
      if (!series.length || datas.length - i0 < 2) { const c = $(id); c.innerHTML = '<div class="res-vazio">Sem números no período.</div>'; return; }
      if (series.length === 1) series[0].area = true;
      paradas.push(G.linha($(id), { datas: datas.slice(i0), series: series.map((s) => ({ ...s, valores: s.valores.slice(i0) })), altura: 230, fmtY: fmt, fmtDica: fmt }));
    };
    const p1 = (v) => `${num(v, 1)}%`;
    linha('bb-g1', [['Vencido', 'vencido15', '--cobalto'], ['Inadimplência', 'inadimplencia', '--e4'], ['Risco E a H', 'riscoEH', '--cmp-5']], 100, p1);
    linha('bb-g2', [['', 'carteira', '--cobalto']], 1e-9, (v) => num(v, v < 10 ? 1 : 0));
    linha('bb-g3', [['Basileia', 'basileia', '--cobalto'], ['Capital principal', 'capitalPrincipal', '--e4']], 100, p1);
    const ult = j.t.slice(-16);
    paradas.push(G.barras($('bb-g4'), { categorias: ult.map((t) => tri(t.am)), valores: ult.map((t) => (fin(t.tri?.lucro) ? t.tri.lucro / 1e9 : null)), cor: css('--e4'), altura: 230, passoMultiplo: 4, fmt: (x) => num(x, Math.abs(x) < 10 ? 2 : 1) }));
    return () => paradas.forEach((f) => f?.());
  }
  /* ------------------------------------------------------------ Comparar (30/11/2026): os bancos lado a lado */
  /** Modalidade de exibição, na ordem do quadro: [chave, rótulo, nomes do IF.data em PF, nomes em PJ, cor]. */
  const MODALIDADES = [
    ['cartao', 'Cartão de crédito', ['Cartão de Crédito'], [], '--e1'],
    ['consignado', 'Consignado', ['Empréstimo com Consignação em Folha'], [], '--e2'],
    ['pessoal', 'Empréstimo pessoal sem consignação', ['Empréstimo sem Consignação em Folha'], [], '--e3'],
    ['habitacao', 'Habitacional', ['Habitação'], ['Habitacional'], '--e4'],
    ['veiculos', 'Veículos (pessoa física)', ['Veículos'], [], '--e5'],
    ['rural', 'Rural e agroindustrial', ['Rural e Agroindustrial'], ['Rural e Agroindustrial'], '--cmp-6'],
    ['giro', 'Capital de giro', [], ['Capital de Giro', 'Capital de Giro Rotativo'], '--cmp-5'],
    ['outrosPf', 'Outros, pessoa física', null, [], '--tinta-4'],
    ['outrosPj', 'Outros, pessoa jurídica', [], null, '--tinta-3'],
  ];
  /** A carteira no Brasil por modalidade de exibição: { chave: { v, venc } }. `null` na tabela é "o que sobrou". */
  function composicao(j) {
    const out = {};
    const soma = (xs) => ({ v: xs.reduce((a, x) => a + (fin(x[1]) ? x[1] : 0), 0), venc: xs.length && xs.every((x) => fin(x[2]) || !x[1]) ? xs.reduce((a, x) => a + (x[2] || 0), 0) : null });
    const usado = (i) => new Set(MODALIDADES.flatMap((m) => m[i] || []));
    const u = { 2: usado(2), 3: usado(3) };
    for (const m of MODALIDADES) {
      const pega = (i, xs) => (m[i] === null ? xs.filter((x) => !u[i].has(x[0])) : xs.filter((x) => m[i].includes(x[0])));
      out[m[0]] = soma([...pega(2, j.modalidades?.pf || []), ...pega(3, j.modalidades?.pj || [])]);
    }
    const total = Object.values(out).reduce((a, x) => a + x.v, 0);
    return { total, partes: out };
  }
  /**
   * Os grupos do Comparar, no formato do GRUPOS_CMP do app.js. `arqs`: { ticker: arquivo }. Todas na mesma data-base, a
   * mais nova entre elas; banco em outra data-base fica com traço. Sem `rank`: não entra no ranking da comparação.
   */
  function comparar(arqs, { num }) {
    const todos = Object.values(arqs).filter(Boolean);
    if (!todos.length) return null;
    const ref = todos.map((j) => j.base).sort().pop();
    const val = {};
    for (const [t, j] of Object.entries(arqs)) if (j && j.base === ref) val[t] = { u: j.t[j.t.length - 1], c: composicao(j) };
    const de = (k) => (e) => valor(val[e.t]?.u, k) ?? null;
    const pct = (c) => (x) => `${num(x * 100, c)}%`;
    const bi = (x) => `R$ ${Math.abs(x) >= 1e12 ? `${num(x / 1e12, 2)} tri` : `${num(x / 1e9, Math.abs(x) < 1e10 ? 2 : 1)} bi`}`;
    const parte = (k) => (e) => { const c = val[e.t]?.c; return c && c.total > 0 ? c.partes[k].v / c.total : null; };
    const atraso = (k) => (e) => { const p = val[e.t]?.c.partes[k]; return p && p.v > 0 && fin(p.venc) ? p.venc / p.v : null; };
    const tem = (f) => Object.keys(val).some((t) => fin(f({ t })) && f({ t }) !== 0);
    const M = MODALIDADES;
    const grupos = [
      { nome: `Crédito no Banco Central, ${base(ref)}`, linhas: [
        { rot: 'Carteira de crédito', v: de('carteira'), f: bi }, { rot: 'Carteira no Brasil', v: de('brasil'), f: bi },
        { rot: 'Pessoa física', v: (e) => { const x = val[e.t]?.u; return fin(x?.pf) && x.brasil > 0 ? x.pf / x.brasil : null; }, f: pct(0) },
        { rot: 'Pessoa jurídica', v: (e) => { const x = val[e.t]?.u; return fin(x?.pj) && x.brasil > 0 ? x.pj / x.brasil : null; }, f: pct(0) },
        { rot: 'Clientes com crédito', v: de('clientes'), f: (x) => (x >= 1e6 ? `${num(x / 1e6, 1)} mi` : `${num(x / 1e3, 0)} mil`) },
        { rot: 'Inadimplência', dir: -1, v: de('inadimplencia'), f: pct(2) }, { rot: 'Vencido há 15 dias ou mais', dir: -1, v: de('vencido15'), f: pct(2) },
        { rot: 'Perda esperada sobre a carteira', v: de('provisaoPct'), f: pct(1) }, { rot: 'Cobertura da inadimplência', dir: 1, v: de('cobertura'), f: pct(0) },
        { rot: 'Basileia', dir: 1, v: de('basileia'), f: pct(1) }, { rot: 'Capital principal', dir: 1, v: de('capitalPrincipal'), f: pct(1) },
        { rot: 'ROE em 12 meses, no Banco Central', dir: 1, v: de('roe'), f: pct(1) }, { rot: 'Depósitos', v: de('depositos'), f: bi },
      ] },
      // Composição sem direção: ter mais cartão ou mais agro não é melhor nem pior.
      { nome: 'Composição da carteira no Brasil', linhas: M.filter((m) => tem(parte(m[0]))).map((m) => ({ rot: m[1], v: parte(m[0]), f: pct(1) })) },
      { nome: 'Vencido há 15 dias ou mais, por modalidade', linhas: M.filter((m) => tem(atraso(m[0]))).map((m) => ({ rot: m[1], dir: -1, v: atraso(m[0]), f: pct(1) })) },
    ];
    const barras = Object.entries(arqs).filter(([t]) => val[t]).map(([t]) => ({ t, total: val[t].c.total, partes: M.map((m) => [m[1], val[t].c.partes[m[0]].v / val[t].c.total, m[4]]).filter((p) => p[1] > 0) })).filter((b) => b.total > 0);
    const fora = Object.entries(arqs).filter(([t]) => !val[t]).map(([t, j]) => (j ? `${t}: a última data-base é ${base(j.base)}` : `${t}: não é banco no IF.data`));
    return { ref, grupos, barras, fora };
  }
  /** O quadro da composição: uma barra empilhada por banco. */
  function quadroComparar(c, { esc, num }) {
    const cores = MODALIDADES.filter((m) => c.barras.some((b) => b.partes.some((p) => p[0] === m[1])));
    return `<section class="secao card" id="cmp-bacen"><div class="card-cab"><div><h3 class="card-titulo">De que é feita a carteira de crédito</h3><p class="card-sub">Percentual da carteira no Brasil por modalidade, data-base ${base(c.ref)}</p></div></div><div class="card-corpo">${c.barras.map((b) => `<div class="bb-emp"><div class="bb-emp-rot"><b>${esc(b.t)}</b><span>R$ ${num(b.total / 1e9, 1)} bi</span></div><div class="bb-emp-barra" role="img" aria-label="${esc(b.t)}: ${b.partes.map((p) => `${p[0]} ${num(p[1] * 100, 1)}%`).join(', ')}">${b.partes.map((p) => `<i style="width:${(p[1] * 100).toFixed(2)}%;background:var(${p[2]})" title="${esc(p[0])}: ${num(p[1] * 100, 1)}%"></i>`).join('')}</div></div>`).join('')}<div class="bb-leg bb-leg-cmp">${cores.map((m) => `<span><i style="background:var(${m[4]})"></i>${m[1]}</span>`).join('')}</div><p class="mq-fonte">Fonte: IF.data, Banco Central, data-base ${base(c.ref)}, a mesma para todos. Inadimplência: carteira inadimplida arrastada sobre a carteira no Brasil. No Nubank, no Inter e na XP é a operação no Brasil. A composição não tem destaque: ter mais de uma modalidade não é melhor nem pior. Estes números não entram no ranking.${c.fora.length ? ` Sem número: ${c.fora.map(esc).join('; ')}.` : ''}</p></div></section>`;
  }
  const baixar = (t) => fetch(`/historico/bancos-bacen/${encodeURIComponent(t)}.json`).then((r) => (r.ok ? r.text() : null)).then((x) => { try { const j = JSON.parse(x); return j?.t?.length ? j : null; } catch (e) { return null; } }).catch(() => null);
  raiz.PrismaBacen = { secao, desenhar, baixar, tri, GRUPOS, MODALIDADES, composicao, comparar, quadroComparar };
})(typeof window !== 'undefined' ? window : globalThis);
