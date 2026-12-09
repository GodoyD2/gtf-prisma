/* Prisma by The Link Research · site público (gtf-prisma.vercel.app/research/), com os dados do dia de dados.js
   (gerado toda noite por scripts/site-dados.mjs).
 * Nada de relatório ou alvo de outra casa: as recomendações e os alvos são os da equipe (Guia
 * de Ações), o veredito é do Sistema de valor e o resto vem de fonte oficial. */
(function () {
  'use strict';
  const P = window.PRISMA;
  const G = window.Graficos;
  // Mês, ano e trimestre de cada período de balanço e a grade de colunas dos resultados (research/periodos.js).
  const PP = window.PrismaPeriodos;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } };
  /*
   * Altura do que fica grudado no alto ao rolar (a linha do logo e a faixa), lida do CSS: o `html` tem
   * `scroll-padding-top` de `--fixo` + 60 px. As contas de rolagem saem daqui e não de um número fixo:
   * com 100 px no código, as abas da página da ação erravam por 42 px no celular enquanto o menu de lá
   * foi fixo.
   */
  const topoFixo = () => (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 160) - 60;
  /*
   * Meu Prisma (o consolidador, research/meu-prisma.js): liberado para todo mundo em 16/11/2026, pedido do
   * dono ("não tá indo nem pra mobile nem pra outros dispositivos... se eu abro um anônimo, nem pega"). Antes
   * ficava atrás de ?beta=1, que só valia no navegador onde a chave tinha sido ligada. Para esconder de novo,
   * MEU_PRISMA_ABERTO = false: aí ?beta=1 liga só naquele navegador, ?beta=0 desliga, e sem a chave não há
   * item no menu, rota nem entrada na busca.
   */
  const MEU_PRISMA_ABERTO = true;
  const BETA = MEU_PRISMA_ABERTO || (() => { try { const q = /[?&]beta=([01])\b/.exec(location.search); if (q) localStorage.setItem('prisma.site.beta', q[1]); return localStorage.getItem('prisma.site.beta') === '1'; } catch (e) { return false; } })();

  /* ------------------------------------------------------------ formatos */
  const NF = {};
  const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
  const num = (v, c = 2) => (fin(v) ? nf(c).format(v) : '—');
  const brl = (v, c = 2) => (fin(v) ? `R$ ${nf(c).format(v)}` : '—');
  const pct = (v, c = 1, sinal = false) => (fin(v) ? `${sinal && v > 0.00005 ? '+' : ''}${nf(c).format(v * 100)}%` : '—');
  const bp = (d) => (fin(d) ? `${d > 0.0005 ? '+' : ''}${nf(0).format(d * 100)} bp` : '—');
  const mult = (v, c = 1) => (fin(v) ? `${nf(c).format(v)}x` : '—');
  const grande = (v) => {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e12) return `R$ ${nf(2).format(v / 1e12)} tri`;
    if (a >= 1e9) return `R$ ${nf(1).format(v / 1e9)} bi`;
    if (a >= 1e6) return `R$ ${nf(1).format(v / 1e6)} mi`;
    return `R$ ${nf(0).format(v)}`;
  };
  const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
  const dataDM = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
  const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const SEM_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const SEM_LONGA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const dia = (iso) => new Date(`${iso}T12:00:00`);
  const extenso = (iso) => { const d = dia(iso); return `${SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}`; };
  const cap = (s) => String(s).replace(/^\p{L}/u, (c) => c.toUpperCase());
  const cls = (v) => (!fin(v) || Math.abs(v) < 0.00005 ? 'neutra' : v > 0 ? 'alta' : 'baixa');
  const delta = (v, c = 1) => `<span class="${cls(v)}">${fin(v) ? (v > 0.00005 ? '▲ ' : v < -0.00005 ? '▼ ' : '') : ''}${pct(Math.abs(v ?? NaN), c)}</span>`;
  const deltaS = (v, c = 1) => `<span class="${cls(v)}">${pct(v, c, true)}</span>`;
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Trimestre de calendário do fim do período. Data completa com o dia até 10 é o trimestre anterior: o
  // ano de 52 ou 53 semanas da Seagate fecha o terceiro trimestre em 02/10. Sem dia, como antes.
  const trim = (iso) => PP.trimestreDoPeriodo(iso);
  const haQuanto = (iso) => {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (min < 60) return `há ${Math.max(1, min)} min`;
    if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
    const d = Math.round(min / 1440);
    return d === 1 ? 'ontem' : `há ${d} dias`;
  };
  const limpo = (s) => (s ? String(s).replace(/\s*\.\s+/g, ', ') : s);

  /* ------------------------------------------------------------ ícones */
  const IC = {
    evo: '<svg class="evo-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 20v-6M12 20V8M19 20V4"/></svg>',
    velas: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 3v4M7 17v4M17 5v3M17 16v3"/><rect x="4.5" y="7" width="5" height="10" rx="1"/><rect x="14.5" y="8" width="5" height="8" rx="1"/></svg>',
    seta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    ext: '<svg class="ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    estrela: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    sino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    comparar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13M7 17l-3-3M7 17l3-3M17 20V7M17 7l-3 3M17 7l3 3"/></svg>',
    cadeado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
    baixar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.3 1.6 1.9 3.6 3.6 4.3l1.1-1.1 2 1-.6 1.6c-2.7.3-6.5-3.3-6.6-6.1l1.5-.8 1 2z"/></svg>',
    // lentes
    valor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12l9-9 9 9-9 9z" opacity=".25"/><path d="M4 17h16M6 17V9M10 17V6M14 17v-5M18 17v-3"/></svg>',
    lucro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    dividendos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6.5" rx="7" ry="2.8"/><path d="M5 6.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5"/><path d="M5 11.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5"/></svg>',
    divida: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v16M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zM19 8l-2.5 6a2.5 2.5 0 0 0 5 0z"/></svg>',
    qualidade: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/></svg>',
    juros: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>',
  };

  /* ------------------------------------------------------------ empresas e marcas */
  for (const e of Object.values(P.empresas)) { e.s = limpo(e.s); e.ss = limpo(e.ss); e.sg = limpo(e.sg); }
  for (const x of P.mercado.ibov || []) x.s = limpo(x.s);
  const EMP = P.empresas;
  const LISTA = Object.values(EMP);
  // O piso de liquidez de quem tem página (`P.liquidezDoSite`, scripts/_site-regras.mjs): R$ 200 mil por dia desde
  // 23/11/2026; pacote antigo, R$ 1 milhão.
  const PISO_DO_SITE = (() => { const v = P.liquidezDoSite || 1e6; return v >= 1e6 ? `R$ ${num(v / 1e6, 0)} ${v >= 2e6 ? 'milhões' : 'milhão'}` : `R$ ${num(v / 1e3, 0)} mil`; })();
  // Quantas ações têm recomendação da equipe no Guia (edição publicada ou, sem nenhuma, o rascunho).
  // `guiaV` é o que sobra da recomendação no pacote de vitrine (cobrança ligada): existe, sem dizer qual.
  const COM_REC = LISTA.filter((e) => e.guia?.rec || e.guiaV).length;
  // Preço de cada plano pago em cada período, por mês e em centavos. Três degraus desde 25/11/2026 (estudo de preços
  // pedido pelo dono): Investidor, Pro e Black. AS CHAVES SÃO AS DO SERVIDOR (api/_assinaturas.js e os links da Guru), e
  // não batem com o nome na tela: `proSemDesafio` é o plano que a tela chama de Pro, e `pro` (o que leva o Desafio e o
  // curso de opções) é o que a tela chama de Black. Para o acesso no Prisma os dois são o mesmo nível. O Investidor foi
  // de R$ 48,90 a R$ 136,90 no mensal entre 18 e 24/11/2026 e voltou a R$ 69,90 com a escada nova.
  // O total do período é o "por mês" vezes os meses; o desconto mostrado é a conta contra o mensal.
  const PRECO_POR_MES = {
    investidor: { mensal: 6990, semestral: 5990, anual: 4990 },
    proSemDesafio: { semestral: 11990, anual: 9990 },
    // O Black parte do Desafio, que passa a R$ 250 por mês em 2027 (dono, 25/11/2026): fica acima dele e abaixo da
    // soma com o resto. O Black só tem semestral e anual (dono, 25/11/2026), e o plano sem o Desafio acompanha.
    pro: { semestral: 35990, anual: 31990 },
  };
  // O preço de referência do plano (o riscado): o do mensal ou, em quem não tem mensal, o do período mais curto.
  const PRECO_MENSAL = Object.fromEntries(Object.entries(PRECO_POR_MES).map(([k, v]) => [k, v.mensal || Math.max(...Object.values(v))]));
  /** O período em que o plano é vendido: o pedido ou, se o plano não o tem (o Black no mensal), o semestral. */
  const periodoDoPlano = (plano, periodo) => (PRECO_POR_MES[plano]?.[periodo] ? periodo : 'semestral');
  const PERIODOS = {
    mensal: { nome: 'Mensal', meses: 1, desconto: 0 },
    semestral: { nome: 'Semestral', meses: 6, desconto: 20 },
    anual: { nome: 'Anual', meses: 12, desconto: 35 },
  };
  // Cupom do Black (pedido do dono, 25/11/2026: "crie uma espécie de resgatar cupom, aumente o preço de tela levemente,
  // e faça com que tenha uma boa oportunidade nesse cupom"). O preço de tela do Black é o de PRECO_POR_MES, e é o que
  // paga quem não resgata; o botão "Resgatar cupom" do cartão aplica o desconto na assinatura inteira, renovações
  // também ("bota 10% de desconto no cupom, tem que ser na assinatura toda"), e leva o código no
  // link da Guru. Com a cobrança ligada vale SÓ o cupom que o servidor informa (GURU_CUPOM_BLACK e
  // GURU_CUPOM_BLACK_DESCONTO na Vercel, o mesmo cadastrado na Guru): sem ele o botão não aparece, para a tela nunca
  // prometer um desconto que o checkout não dá. Com a cobrança desligada, este é o da prévia.
  const CUPOM_DA_PREVIA = { plano: 'pro', codigo: 'BLACK10', desconto: 10 };
  const CHAVE_CUPOM = 'prisma.site.cupom';
  function cupomDoBlack() {
    const st = window.PrismaPlano?.estado();
    const c = st?.cobranca ? st.cupom : CUPOM_DA_PREVIA;
    return c && c.plano in PRECO_POR_MES && /^[\w-]{2,32}$/.test(c.codigo || '') && c.desconto > 0 && c.desconto < 100 ? c : null;
  }
  const cupomResgatado = () => { try { return sessionStorage.getItem(CHAVE_CUPOM) === cupomDoBlack()?.codigo && !!cupomDoBlack(); } catch (e) { return false; } };
  /** O cupom que vale para o plano agora: só o do Black, e só depois de resgatado. */
  const cupomDoPlano = (plano) => { const c = cupomDoBlack(); return c && c.plano === plano && cupomResgatado() ? c : null; };
  const PERIODO_PADRAO = 'anual';
  /** O plano no período, em centavos: o total cobrado de uma vez, o equivalente por mês, o total sem desconto e o
   * desconto sobre o mensal, em pontos inteiros. */
  function precoNoPeriodo(plano, pedido) {
    const periodo = periodoDoPlano(plano, pedido);
    const { meses, desconto } = PERIODOS[periodo];
    const fixo = PRECO_POR_MES[plano]?.[periodo];
    const total = fixo ? fixo * meses : Math.round((PRECO_MENSAL[plano] * meses * (100 - desconto)) / 100);
    const cheio = PRECO_MENSAL[plano] * meses;
    return { periodo, total, porMes: fixo || Math.round(total / meses), cheio, desconto: Math.round((1 - total / cheio) * 100) };
  }
  /** O plano no período com o cupom (vale em toda cobrança): o total, o equivalente por mês e quanto o cupom tira. */
  function precoComCupom(plano, periodo, cupom) {
    const v = precoNoPeriodo(plano, periodo);
    const total = Math.round((v.total * (100 - cupom.desconto)) / 100);
    return { total, porMes: Math.round(total / PERIODOS[v.periodo].meses), economia: v.total - total };
  }
  /** O selo do seletor de período: o desconto dos planos pagos, com "até" quando eles não dão o mesmo. */
  function seloDoPeriodo(periodo) {
    const ds = ['investidor', 'pro'].filter((p) => PRECO_POR_MES[p][periodo]).map((p) => precoNoPeriodo(p, periodo).desconto);
    const maior = Math.max(...ds);
    return maior > 0 ? `<em>${Math.min(...ds) === maior ? '' : 'até '}−${maior}%</em>` : '';
  }
  const reais = (centavos) => num(centavos / 100, 2);
  /** "Novembro 2026" vira " de novembro de 2026", para "Guia de Ações de novembro de 2026". */
  const MES_DO_GUIA = P.guia?.mes ? ` de ${P.guia.mes.toLowerCase().replace(/ (\d{4})$/, ' de $1')}` : '';
  const M = P.mercado;
  const linkAcao = (t) => `#/acao/${encodeURIComponent(t)}`;
  const LOGOS = new Set([...LISTA.map((e) => e.t), ...(M.ibov || []).map((x) => x.t), 'BOVA11', 'IVVB11', 'DIVO11', 'SMAL11', ...P.carteiras.flatMap((c) => c.composicao.map((p) => p.t))]);
  const logoSrc = (t) => `/research/logos/${encodeURIComponent(t)}.svg`;
  /*
   * O logo tenta, em ordem, research/logos (no repositório), research/logos/etf (fundo na Minha Carteira) e
   * historico/logos (o que a rodada da noite achou para ticker novo, scripts/logos.mjs); só então vão as letras.
   */
  const logo = (t, tam = '') => {
    const s4 = esc(String(t || '').slice(0, 4));
    if (!/^[A-Z0-9]{4,8}$/.test(t || '')) return `<span class="logo ${tam}"><span class="mono">${s4}</span></span>`;
    const r = [`/historico/logos/${t}.svg`];
    if (!LOGOS.has(t) && /(11|39)$/.test(t)) r.unshift(`/research/logos/etf/${t}.svg`);
    return `<span class="logo ${tam}"><img src="${logoSrc(t)}" alt="" loading="lazy" data-r="${r.join('|')}" onerror="var r=this.dataset.r?this.dataset.r.split('|'):[];if(r.length){this.dataset.r=r.slice(1).join('|');this.src=r[0]}else{this.outerHTML='<span class=mono>${s4}</span>'}"></span>`;
  };
  const empCel = (e, tam = 's') => `<span class="emp">${logo(e.t, tam)}<span class="emp-txt"><span class="emp-t">${esc(e.t)}</span><span class="emp-n">${esc(e.n)}</span></span></span>`;
  const empLink = (t, tam = 's') => { const e = EMP[t]; return e ? `<a class="emp" href="${linkAcao(t)}">${logo(t, tam)}<span class="emp-txt"><span class="emp-t">${esc(t)}</span><span class="emp-n">${esc(e.n)}</span></span></a>` : `<span class="emp">${logo(t, tam)}<span class="emp-txt"><span class="emp-t">${esc(t)}</span></span></span>`; };
  // A leitura do Sistema de valor diz o que os números mostram, nunca compra ou venda: no site, a
  // única recomendação é a da equipe (pedido do dono, 16/11/2026: "diz que é compra, e no mesmo lugar
  // diz que é armadilha"). O selo também é outro, de contorno (.chip-v no estilo.css).
  const VER = { compra: 'Desconto confirmado', cenarioA: 'Depende do juro', armadilha: 'Lucro piorando', semDesconto: 'Sem desconto' };
  const chipV = (v, g) => (v ? `<span class="chip-v v-${v}${g ? ' g' : ''}">${VER[v]}</span>` : '');
  // Vitrine (cobrança ligada, sem o plano): `v.vV` diz que o Sistema tem leitura da ação, sem dizer qual.
  const chipOculto = (g) => `<span class="chip-v chip-oculto${g ? ' g' : ''}">Leitura</span>`;
  const chipVOuOculto = (e, g) => chipV(e?.v?.veredito, g) || (e?.v?.vV ? chipOculto(g) : '');
  const REC = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda' };
  const recChip = (r, g) => (r ? `<span class="rec rec-${r}${g ? ' g' : ''}">${REC[r]}</span>` : '');
  // Trava de assinante. nivel 'investidor' (padrão): Investidor e Pro veem; 'pro': só o Pro (carteiras recomendadas).
  // `op`: { botao, origem, x }. A origem do clique (papel, carteiras, raio-x...) segue até o link de compra
  // (research/plano.js); com `botao`, o link abre a página de planos no anual.
  // O nome que a tela dá ao plano de cima (a chave do servidor e o nível continuam `pro`).
  const NOME_DO_TOPO = 'Black';
  const trava = (titulo, texto, nivel, op = {}) => `<div class="pro-trava"><div class="pro-caixa"><span class="pill-pro">${IC.cadeado} ${nivel === 'pro' ? `Plano ${NOME_DO_TOPO}` : 'Assinantes'}</span><h4>${esc(titulo)}</h4><p>${esc(texto)}</p><a class="btn btn-cobalto" href="#/planos"${op.origem ? ` data-origem="${esc(op.origem)}"${op.x ? ` data-origem-x="${esc(op.x)}"` : ''}` : ''}${op.botao ? ' data-anual' : ''}>${esc(op.botao || 'Ver planos')}</a></div></div>`;
  const pro = (html, titulo, texto, nivel = 'investidor', op = {}) => `<div data-pro${nivel === 'pro' ? '="pro"' : ''}><div class="pro-conteudo">${html}</div>${trava(titulo, texto || (nivel === 'pro' ? `Disponível no plano ${NOME_DO_TOPO}.` : `Disponível nos planos Investidor, Pro e ${NOME_DO_TOPO}.`), nivel, op)}</div>`;
  // Linhas de enchimento para o que está trancado e não veio no pacote (vitrine): barras neutras, sem dado nenhum.
  const linhasOcultas = (n, colunas) => Array.from({ length: Math.max(1, Math.min(n || 8, 25)) }, (_, i) => `<tr class="oculta"><td colspan="${colunas}"><span class="oculta-barra" style="width:${92 - ((i * 37) % 55)}%"></span></td></tr>`).join('');
  const serieDe = (t) => P.series[t] || null;
  const ultimos = (arr, n) => arr.slice(Math.max(0, arr.length - n));
  const variacaoDe = (arr, k0) => { const a = arr.slice(k0).filter(fin); return a.length > 1 ? a[a.length - 1] / a[0] - 1 : null; };
  /*
   * Janelas dos gráficos de preço. Até 3A, os pregões de P.datas (o pacote do dia traz três anos); 5A,
   * 10A e Máx vêm do histórico longo, baixado só quando alguém escolhe uma delas.
   */
  const FAIXAS = ['1M', '6M', '1A', '3A', '5A', '10A', 'MAX'];
  const LONGAS = new Set(['5A', '10A', 'MAX']);
  const MESES_DA_FAIXA = { '1M': 1, '6M': 6, '1A': 12, '3A': 36, '5A': 60, '10A': 120 };
  const NOME_DA_FAIXA = { '1M': '1 mês', '6M': '6 meses', '1A': '1 ano', '3A': '3 anos', '5A': '5 anos', '10A': '10 anos' };
  const rotuloFaixa = (f) => (f === 'MAX' ? 'Máx' : f);
  /** N meses de calendário antes, com o dia cortado no fim do mês (31/03 menos um mês é 28/02): a conta do servidor. */
  const menosMeses = (iso, meses) => {
    let m = Number(iso.slice(5, 7)) - 1 - meses;
    const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
    return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(iso.slice(8, 10)), ultimo)).padStart(2, '0')}`;
  };
  /*
   * Primeiro índice de `datas` na janela: o último pregão até N meses de calendário antes do último,
   * o mesmo ponto de partida do servidor para os retornos da tabela (o "5 anos" do topo e o 5A do
   * gráfico dão o mesmo número). Máx é a série toda. Contar 253 pregões levava o "1 ano" a uma
   * semana antes, e o gráfico da PETR4 dava +46% onde os 12 meses da tabela davam +39%.
   */
  const inicioDaJanela = (faixa, datas = P.datas) => {
    const meses = MESES_DA_FAIXA[faixa];
    if (!meses) return 0;
    const corte = menosMeses(datas[datas.length - 1], meses);
    let baixo = 0; let alto = datas.length - 1; let i = 0;
    while (baixo <= alto) { const meio = (baixo + alto) >> 1; if (datas[meio] <= corte) { i = meio; baixo = meio + 1; } else alto = meio - 1; }
    return i;
  };
  const normalizar = (arr) => { const b = arr.find(fin); return arr.map((x) => (fin(x) && b ? x / b - 1 : null)); };
  /*
   * Histórico longo, desde 1995 (historico/precos/, regerado toda noite por scripts/historico-precos.mjs):
   * um arquivo por ação, mais o calendário de pregões, o Ibovespa e o CDI. Só é baixado quando alguém
   * escolhe 5A, 10A ou Máx; o pacote do dia segue com os três anos de sempre.
   */
  const longos = new Map();
  const baixarLongo = (nome) => {
    if (!longos.has(nome)) {
      // Só o "não existe" (404) fica guardado; falha de rede ou do servidor tenta de novo no próximo clique.
      longos.set(nome, fetch(`/historico/precos/${encodeURIComponent(nome)}.json`)
        .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) longos.delete(nome); return null; })
        .catch(() => { longos.delete(nome); return null; }));
    }
    return longos.get(nome);
  };
  /*
   * Gráfico avançado da página da ação (research/grafico-avancado.js): motor, código e CSS só descem quando
   * alguém liga o botão, e as velas vêm de historico/velas/ (scripts/historico-velas.mjs). Sem o arquivo do
   * papel, a linha do fechamento de historico/precos/. Arquivo que não existe chega na Vercel como a página
   * do site com status 200: o JSON que não lê vale como "não tem".
   */
  const scriptsCarregados = new Map();
  const carregarScript = (src) => {
    if (!scriptsCarregados.has(src)) {
      scriptsCarregados.set(src, new Promise((ok, falha) => {
        const el = document.createElement('script');
        el.src = src; el.async = true;
        el.onload = () => ok();
        el.onerror = () => { scriptsCarregados.delete(src); el.remove(); falha(new Error(`não carregou ${src}`)); };
        document.head.appendChild(el);
      }));
    }
    return scriptsCarregados.get(src);
  };
  let cssDoGrafico = null;
  function carregarGraficoAvancado() {
    if (!cssDoGrafico) {
      cssDoGrafico = new Promise((ok) => {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = '/research/grafico-avancado.css';
        l.onload = ok; l.onerror = ok; // sem o CSS o gráfico abre do mesmo jeito, só sem o acabamento
        document.head.appendChild(l);
      });
    }
    return Promise.all([cssDoGrafico, carregarScript('/research/vendor/lightweight-charts-5.2.1.standalone.production.js').then(() => carregarScript('/research/grafico-avancado.js'))]);
  }
  const velasBaixadas = new Map();
  async function velasDoPapel(t) {
    const GA = window.PrismaGraficoAvancado;
    if (!velasBaixadas.has(t)) {
      velasBaixadas.set(t, fetch(`/historico/velas/${encodeURIComponent(t)}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => { velasBaixadas.delete(t); return null; }));
    }
    const [cal, arq] = await Promise.all([baixarLongo('datas'), velasBaixadas.get(t)]);
    return GA.velasDoArquivo(arq, cal?.datas) || GA.fechamentoDoArquivo(await baixarLongo(t), cal?.datas);
  }
  /*
   * Vela de hoje no gráfico avançado (pedido do dono, 23/11/2026: "o pregão já fechou tem horas, e a última
   * vela é do dia 19"; e, no dia seguinte, o gráfico aberto acompanhando o preço). O arquivo de velas só anda com
   * o COTAHIST da noite; até lá a vela do dia sai de duas cotações da B3, a mais nova valendo:
   * - a da rodada do pacote (`vela`: abertura, máxima, mínima, último e o fechamento anterior dela), de 30 em 30
   *   minutos no pregão e a das 18h20 depois dele;
   * - a do navegador (`velaViva`, gravada por atualizarAoVivo), de 5 em 5 minutos, a mesma do preço do topo.
   * Só entra depois da última vela do arquivo e com o fechamento anterior da B3 batendo em 1% com ela: é o que
   * prova que o arquivo está no pregão anterior e na mesma escala (desdobramento no dia não entra). Sem volume:
   * ele chega com o arquivo da noite.
   */
  function comVelaDoDia(dia, t) {
    if (!dia?.d?.length) return dia;
    const e = EMP[t] || {};
    const cand = new Map(); // dia -> { o, h, l, c, ant }
    const v = e.vela;
    if (P.aoVivo?.dia && Array.isArray(v)) cand.set(P.aoVivo.dia, { o: v[0], h: v[1], l: v[2], c: v[3], ant: v[4] });
    const w = e.velaViva;
    if (w?.d) {
      const x = cand.get(w.d);
      const ok = (y) => fin(y) && y > 0;
      const maior = (...a) => Math.max(...a.filter(ok)); const menor = (...a) => Math.min(...a.filter(ok));
      cand.set(w.d, x ? { o: fin(w.o) ? w.o : x.o, h: maior(x.h, w.h, w.c), l: menor(x.l, w.l, w.c), c: w.c, ant: fin(w.ant) ? w.ant : x.ant } : { ...w });
    }
    let out = dia;
    for (const [d, x] of [...cand].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const n = out.d.length;
      if (!(d > out.d[n - 1]) || ![x.o, x.h, x.l, x.c, x.ant].every((y) => fin(y) && y > 0) || Math.abs(x.ant / out.c[n - 1] - 1) > 0.01) continue;
      const so = out.soFechamento;
      out = {
        ...out,
        d: [...out.d, d],
        o: [...out.o, so ? x.c : x.o],
        h: [...out.h, so ? x.c : Math.max(x.h, x.o, x.c)],
        l: [...out.l, so ? x.c : Math.min(x.l, x.o, x.c)],
        c: [...out.c, x.c],
        v: out.v ? [...out.v, null] : out.v,
        doDia: { d },
      };
    }
    return out;
  }
  const chaveDaUltimaVela = (dia) => { const n = dia?.d?.length; return n ? [dia.d[n - 1], dia.o[n - 1], dia.h[n - 1], dia.l[n - 1], dia.c[n - 1]].join('|') : ''; };
  /*
   * A ação lá fora de um BDR no gráfico avançado (pedido do dono, 23/11/2026: "a opção de ver o gráfico não só
   * de todas as BDRs, mas também de suas respectivas stocks, no preço lá fora"): historico/velas-fora/<TICKER>.json
   * (scripts/historico-velas-fora.mjs), em dólares, no calendário de lá. Mesma reserva do velasDoPapel: arquivo
   * que não existe chega na Vercel como a página do site com status 200, e o JSON que não lê vale como "não tem".
   */
  const velasForaBaixadas = new Map();
  function baixarVelasFora(us) {
    if (!velasForaBaixadas.has(us)) {
      velasForaBaixadas.set(us, fetch(`/historico/velas-fora/${encodeURIComponent(us)}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => { velasForaBaixadas.delete(us); return null; }));
    }
    return velasForaBaixadas.get(us);
  }
  /*
   * A vela de hoje da ação lá fora (pedido do dono, 24/11/2026: "MU ainda não tá com o preço de agora no gráfico..
   * não abriu vela hoje"): o arquivo da noite vai até o pregão anterior, e /api/cotacao-b3?fora= traz os últimos
   * cinco pregões de lá pelo Yahoo, o de hoje aberto (cotacoesLaFora, no api/_core.js). Entra o que vier depois do
   * último dia do arquivo, e só se o fechamento desse dia bater com o do Yahoo em 1%, a trava da vela do dia da B3:
   * desdobramento que o arquivo ainda não tem muda a escala. O cache da Vercel (`site=1`) faz cada papel ir ao
   * Yahoo no máximo uma vez a cada 4 minutos.
   */
  async function cotacaoDeFora(us) {
    try {
      const r = await fetch(`/api/cotacao-b3?site=1&fora=${encodeURIComponent(us)}`);
      return r.ok ? (await r.json())?.cotacoes?.[us] || null : null;
    } catch { return null; }
  }
  function comVelaDeFora(dia, q) {
    const n = dia?.d?.length;
    if (!n || !q?.velas?.length) return dia;
    const ult = dia.d[n - 1];
    const ref = q.velas.find((x) => x.d === ult);
    if (!ref || !(dia.c[n - 1] > 0) || Math.abs(ref.c / dia.c[n - 1] - 1) > 0.01) return dia;
    const novas = q.velas.filter((x) => x.d > ult);
    if (!novas.length) return dia;
    const col = (k) => novas.map((x) => x[k]);
    return {
      ...dia,
      d: [...dia.d, ...col('d')], o: [...dia.o, ...col('o')], h: [...dia.h, ...col('h')], l: [...dia.l, ...col('l')], c: [...dia.c, ...col('c')],
      v: dia.v ? [...dia.v, ...novas.map((x) => x.v ?? null)] : dia.v,
      doDia: { d: novas[novas.length - 1].d, de: ult, n: novas.length, em: q.em, aberta: !!q.aberta },
    };
  }
  const horaBr = (iso) => { const x = new Date(iso); return Number.isNaN(x.getTime()) ? '' : x.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); };
  let calendarioLongo = null;
  /** Os pregões do arquivo antes do primeiro de P.datas, seguidos dos de P.datas. */
  async function calendario() {
    if (calendarioLongo) return calendarioLongo;
    const arq = await baixarLongo('datas');
    if (!arq?.datas?.length) return null;
    let n0 = arq.datas.findIndex((d) => d >= P.datas[0]);
    if (n0 < 0) n0 = arq.datas.length;
    calendarioLongo = { datas: [...arq.datas.slice(0, n0), ...P.datas], n0, pos: new Map(arq.datas.map((d, j) => [d, j])) };
    return calendarioLongo;
  }
  /*
   * Série no calendário longo. Do primeiro pregão de P.datas em diante vale a curta, a mesma de 1M a
   * 3A (com o preço do dia); antes, a do arquivo, multiplicada pela razão entre as duas no primeiro
   * pregão em comum. Assim o 5A desenha os últimos três anos igual ao 3A, e um evento que a base e o
   * histórico ajustam diferente não vira degrau na emenda. Sem arquivo, só a curta.
   */
  function emendar(cal, arq, curta) {
    const valor = (d) => { const j = cal.pos.get(d); const v = arq && j != null ? arq.c[j - arq.i] : null; return fin(v) && v > 0 ? v : null; };
    let f = null;
    for (let k = 0; k < curta.length && f == null; k++) { const v = valor(P.datas[k]); if (fin(curta[k]) && v) f = curta[k] / v; }
    const antes = cal.datas.slice(0, cal.n0).map((d) => { const v = f == null ? null : valor(d); return v == null ? null : v * f; });
    return [...antes, ...curta];
  }
  /*
   * Ibovespa das janelas longas: o próprio índice da B3 até o último pregão do arquivo e, depois dele,
   * a variação do BOVA11 da curta (o pregão do dia nas rodadas da abertura e do fechamento). Emendar
   * no começo de P.datas, como nas ações, trocaria três anos do índice pelo ETF, e o "desde 1995"
   * sairia 1,5 ponto acima do índice.
   */
  function indiceAteOFim(cal, arq, curta) {
    if (!arq) return emendar(cal, arq, curta);
    const out = cal.datas.map((d) => { const j = cal.pos.get(d); const v = j != null ? arq.c[j - arq.i] : null; return fin(v) && v > 0 ? v : null; });
    let k = out.length - 1;
    while (k >= 0 && out[k] == null) k -= 1;
    const kc = k - cal.n0;
    if (k < 0 || kc < 0 || !fin(curta[kc])) return out;
    const f = out[k] / curta[kc];
    for (let j = k + 1; j < out.length; j++) { const v = curta[j - cal.n0]; out[j] = fin(v) ? v * f : null; }
    return out;
  }
  /** Trecho herdado de outro papel dentro da janela: a ITUB4 de 1995 é a ITAU4. */
  const herdados = (arq, desde) => (arq?.h || []).filter((x) => x.ate >= desde)
    .map((x) => (x.de <= desde ? `até ${dataBr(x.ate)}, cotação da ${esc(x.t)}` : `de ${dataBr(x.de)} a ${dataBr(x.ate)}, cotação da ${esc(x.t)}`));
  /** Ações que batem com a busca: ticker igual, ticker que começa, nome que começa, nome que contém, segmento ou setor; no empate, as maiores. */
  function acharEmpresas(q, n = 7, fora = []) {
    const b = norm(q).trim();
    if (!b) return [];
    const longe = new Set(fora);
    return LISTA.filter((e) => !longe.has(e.t)).map((e) => {
      const t = norm(e.t); const nome = norm(e.n);
      const sc = t === b ? 100 : t.startsWith(b) ? 80 : nome.startsWith(b) ? 60 : nome.includes(b) ? 40 : norm(e.ss).includes(b) || norm(e.s).includes(b) ? 20 : 0;
      return { e, sc, peso: Math.log10(e.vm || 1) };
    }).filter((x) => x.sc > 0).sort((x, y) => y.sc - x.sc || y.peso - x.peso).slice(0, n).map((x) => x.e);
  }
  const MAX_CMP = 6;   // eram 4 até 18/11/2026 (pedido do dono: "também desse pra adicionar mais 2 empresas")
  /** "petr4,PRIO3,XXXX,PETR4" vira ['PETR4', 'PRIO3']: só ação que o site tem, sem repetir, até quatro. */
  const listaComparar = (arg) => [...new Set(String(arg || '').toUpperCase().split(',').map((x) => x.trim()).filter((t) => EMP[t]))].slice(0, MAX_CMP);
  const linkComparar = (lista) => `#/comparar/${lista.map(encodeURIComponent).join(',')}`;
  /** Para comparar com `e`: o subsetor primeiro, depois o resto do setor, as maiores antes. */
  function paresDe(e, n, fora = []) {
    const longe = new Set([e.t, ...fora]);
    const porVm = (a, b) => (b.vm || 0) - (a.vm || 0);
    const sub = LISTA.filter((x) => !longe.has(x.t) && x.p !== e.p && x.ss === e.ss).sort(porVm);
    const setor = LISTA.filter((x) => !longe.has(x.t) && x.p !== e.p && x.s === e.s && x.ss !== e.ss).sort(porVm);
    return [...sub, ...setor].slice(0, n).map((x) => x.t);
  }
  /*
   * O que a busca oferece antes de alguém digitar: as de maior liquidez média diária. Antes era uma
   * lista fixa de cinco tickers sob o título "Mais buscadas", que o site não mede.
   */
  const maisNegociadas = (n, fora = []) => LISTA.filter((e) => fin(e.liq) && !fora.includes(e.t)).sort((a, b) => b.liq - a.liq).slice(0, n);
  const COR_SETOR = { Financeiro: '#2450f0', 'Petróleo, Gás e Biocombustíveis': '#b7791f', 'Materiais Básicos': '#8d5a3b', 'Bens Industriais': '#2f6f9f', 'Consumo não Cíclico': '#2e8b57', 'Consumo Cíclico': '#d9480f', Saúde: '#c2255c', 'Utilidade Pública': '#12a89d', Comunicações: '#7a5af0', 'Tecnologia da Informação': '#1e9bf0' };
  const SETOR_CURTO = { 'Petróleo, Gás e Biocombustíveis': 'Petróleo e gás', 'Tecnologia da Informação': 'Tecnologia', 'Consumo não Cíclico': 'Consumo não cíclico', 'Consumo Cíclico': 'Consumo cíclico', 'Materiais Básicos': 'Materiais básicos', 'Bens Industriais': 'Bens industriais', 'Utilidade Pública': 'Utilidade pública' };
  const SETOR_RAIO = { 'Petróleo, Gás e Biocombustíveis': 'Petróleo e gás', 'Tecnologia da Informação': 'Tecnologia', 'Consumo não Cíclico': 'Não cíclico', 'Consumo Cíclico': 'Cíclico', 'Materiais Básicos': 'Materiais', 'Bens Industriais': 'Industriais', 'Utilidade Pública': 'Utilidades' };
  const nomeSetor = (s) => SETOR_CURTO[s] || s;

  /* ------------------------------------------------------------ mercado do dia */
  const pre5Ser = (M.diario?.pre5 || []).filter(fin);
  const pre5 = pre5Ser[pre5Ser.length - 1];
  const pre5D = pre5Ser.length > 1 ? pre5 - pre5Ser[pre5Ser.length - 2] : null;
  // Nas rodadas do pregão (site-dados --ao-vivo, de 30 em 30 min no pregão) o preço é o último negócio da B3 de
  // hoje; fora delas, o fechamento do COTAHIST. Indicadores e carteiras seguem em `P.dataPreco`.
  const PREGAO = P.dataPregao || P.dataPreco;
  let ROTULO_PRECO = !P.aoVivo ? `Fechamento de ${dataBr(P.dataPreco)}`
    : P.aoVivo.modo === 'fechamento' ? `Fechamento de ${dataBr(P.aoVivo.dia)}`
      : `Cotação de ${dataBr(P.aoVivo.dia)} às ${P.aoVivo.em.replace(':', 'h')}, com atraso de 15 min`;
  const POSTS = Object.fromEntries(P.posts.map((p) => [p.id, p]));
  const FECH = P.posts.find((p) => p.tipo === 'Fechamento');
  const ABER = P.posts.find((p) => p.tipo === 'Abertura');
  // Panorama: o texto do dia sem pregão na B3 (feriado ou fim de semana, scripts/site-panorama.mjs, desde 20/11/2026).
  const PANO = P.posts.find((p) => p.tipo === 'Panorama');

  /*
   * Criptomoedas da faixa: as dez maiores por valor de mercado, sem stablecoin (preço fixo em dólar
   * não é cripto, é câmbio) e sem token de ativo tokenizado. Cripto negocia 24 horas, então vem do
   * navegador na hora, não do pacote da noite: CoinGecko (ranking, preço em dólar e variação de 24h)
   * e, se ela recusar (o plano gratuito tem limite por IP), a Binance pelos pares contra USDT.
   */
  const FORA_DA_FITA = new Set(['usdt', 'usdc', 'usds', 'dai', 'usde', 'fdusd', 'tusd', 'pyusd', 'usd1', 'busd', 'steth', 'wsteth', 'wbtc', 'weth', 'weeth', 'cbbtc', 'figr_heloc', 'bsc-usd', 'usdtb', 'susde', 'buidl', 'leo']);
  // Na faixa só Bitcoin e Ethereum (pedido do dono, 16/11/2026); o resto fica para a busca.
  const NA_FITA = ['BTC', 'ETH'];
  let criptos = [];
  async function carregarCriptos() {
    try {
      const r = await fetch('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=40&page=1&price_change_percentage=24h');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const lista = (await r.json()).filter((c) => !FORA_DA_FITA.has(c.symbol) && !/usd|eur|brl/i.test(c.symbol) && fin(c.current_price));
      // O preço de agora das dez da busca e da página #/cripto (research/cripto.js) sai desta mesma chamada.
      window.PrismaCripto?.receberVivas?.(lista);
      criptos = lista.filter((c) => NA_FITA.includes(c.symbol.toUpperCase())).map((c) => ({ s: c.symbol.toUpperCase(), n: c.name, preco: c.current_price, d1: fin(c.price_change_percentage_24h) ? c.price_change_percentage_24h / 100 : null, img: c.image }));
    } catch {
      const pares = NA_FITA;
      try {
        const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(pares.map((x) => `${x}USDT`)))}`);
        if (!r.ok) return;
        const porPar = new Map((await r.json()).map((x) => [x.symbol, x]));
        criptos = pares.map((x) => porPar.get(`${x}USDT`)).filter(Boolean)
          .map((x) => ({ s: x.symbol.replace(/USDT$/, ''), preco: Number(x.lastPrice), d1: Number(x.priceChangePercent) / 100 }))
          .filter((x) => fin(x.preco));
      } catch { /* sem cripto: a faixa sai sem elas */ }
    }
    if (criptos.length) desenharFita();
  }
  // Em dólar, como o mercado cota cripto (pedido do dono, 16/11/2026).
  const precoCripto = (v) => (fin(v) ? `US$ ${nf(v >= 100 ? 0 : v >= 1 ? 2 : 4).format(v)}` : '—');

  function desenharFita() {
    // `k`: papel que o preço do dia (atualizarAoVivo) refresca no lugar, sem redesenhar a faixa.
    // Cada item leva à página do número (desde 24/11/2026): Ibovespa, Juros, a página do dólar e do S&P em Mercados, a
    // da cripto e a da ação.
    const it = (rot, val, d, img, k, href) => `<${href ? `a href="${href}"` : 'span'} class="fita-item">${img ? `<img src="${/^https:/.test(img) ? img : logoSrc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}${rot} <b${k ? ` data-vp="${k}"` : ''}>${val}</b>${k ? ` <span data-vd="${k}">${d}</span>` : d || ''}</${href ? 'a' : 'span'}>`;
    const mq = (id) => (VIEWS.mercados ? `#/mercados/${id}` : null);
    const jr = VIEWS.juros ? '#/juros' : null;
    const destaques = [...LISTA].filter((e) => fin(e.ret?.d1) && (e.liq || 0) > 2e8).sort((a, b) => Math.abs(b.ret.d1) - Math.abs(a.ret.d1)).slice(0, 4);
    $('#fita').innerHTML = [
      it('Ibovespa', num(M.ibovNivel, 0), delta(M.ibovD1, 2), null, 'IBOV', '#/ibovespa'),
      it('DI jan/31', `${num(M.di31, 2)}%`, ` <span class="${cls(-M.di31D)}">${bp(M.di31D)}</span>`, null, null, jr),
      it('Juro 5 anos', `${num(pre5, 2)}%`, ` <span class="${cls(-pre5D)}">${bp(pre5D)}</span>`, null, null, jr),
      it('Dólar', brl(M.usd, 4), ` ${delta(M.usdD1, 2)}`, null, null, mq('PTAX')),
      // Selic e IPCA saíram daqui (pedido do dono, 16/11/2026): ficam nos cartões do mercado da home.
      M.sp500 ? it('S&amp;P 500', num(M.sp500.valor, 0), ` ${delta(M.sp500.d1, 2)}`, null, null, mq('SPX')) : '',
      // Logo da cópia do site (research/logos/BTC.svg e ETH.svg, 24/11/2026), não mais o endereço da CoinGecko.
      ...criptos.map((c) => it(c.s === 'BTC' ? 'Bitcoin' : c.s, precoCripto(c.preco), fin(c.d1) ? ` ${delta(c.d1, 2)}` : '', c.s, null, VIEWS.cripto ? `#/cripto/${c.s}` : null)),
      ...destaques.map((e) => it(e.t, brl(e.preco), delta(e.ret.d1, 2), e.t, e.t, linkAcao(e.t))),
    ].filter(Boolean).join('<span class="fita-sep"></span>');
    // Faixa que corre na largura da janela: o conteúdo vai repetido em número PAR de cópias e o trilho
    // anda metade, emendando sem salto. Cópias suficientes para cada metade cobrir a janela; em tela
    // larga, duas deixariam um vão no fim. A velocidade é por largura (40 px/s) de uma metade.
    const el = $('#fita');
    const uma = `<span class="fita-grupo">${el.innerHTML}<span class="fita-sep"></span></span>`;
    const escondida = uma.replace('class="fita-grupo"', 'class="fita-grupo" aria-hidden="true"');
    el.innerHTML = `<span class="fita-trilho">${uma}</span>`;
    const larg = el.querySelector('.fita-grupo')?.scrollWidth || 0;
    const porMetade = larg > 0 ? Math.max(1, Math.ceil((el.clientWidth || window.innerWidth) / larg)) : 1;
    el.innerHTML = `<span class="fita-trilho">${uma}${escondida.repeat(2 * porMetade - 1)}</span>`;
    if (larg) el.style.setProperty('--fita-tempo', `${Math.max(20, (larg * porMetade) / 40)}s`);
  }

  /* ------------------------------------------------------------ capas geradas (imagens prontas) */
  /*
   * Ilustrações da abertura, do fechamento, da manchete e do fato relevante, numa família só (pedido do
   * dono, 15/11/2026: a capa antiga da abertura "está muito feia"): fundo da marca com uma luz na cor do
   * tipo, etiqueta e data no alto, a informação principal à esquerda, um painel de vidro à direita e o
   * espectro no pé. Nada cruza texto (a diagonal da capa antiga passava por cima dos balanços).
   * Com `marca` (a imagem que se baixa e a página do texto) leva a assinatura do Prisma no alto; no quadro
   * da home, a barra de 64°, porque o cabeçalho do site já assina.
   * As classes `an*` são a entrada animada no quadro da home (estilo.css); fora dele não fazem nada, e a
   * imagem baixada é o estado final.
   */
  let nCapa = 0;
  const imgLogo = (t, x, y, tam, id, d) => `<g class="an-logo" style="--d:${d || 0}ms"><clipPath id="${id}"><rect x="${x}" y="${y}" width="${tam}" height="${tam}" rx="${tam * 0.26}"/></clipPath><rect x="${x}" y="${y}" width="${tam}" height="${tam}" rx="${tam * 0.26}" fill="#1a1e29"/>${LOGOS.has(t) ? `<image href="${logoSrc(t)}" x="${x}" y="${y}" width="${tam}" height="${tam}" clip-path="url(#${id})"/>` : `<text x="${x + tam / 2}" y="${y + tam * 0.6}" text-anchor="middle" font-family="Archivo, Inter, sans-serif" font-weight="800" font-size="${tam * 0.26}" fill="#a9b0c4">${esc(String(t).slice(0, 4))}</text>`}<rect x="${x + 0.5}" y="${y + 0.5}" width="${tam - 1}" height="${tam - 1}" rx="${tam * 0.26 - 0.5}" fill="none" stroke="rgba(255,255,255,0.12)"/></g>`;
  const ESP_STOPS = '<stop offset="0" stop-color="#1B3FCF"/><stop offset=".55" stop-color="#2450F0"/><stop offset="1" stop-color="#9FB3FF"/>';
  const corArte = (v) => (!fin(v) || Math.abs(v) < 0.00005 ? '#a9b0c4' : v > 0 ? '#34c48b' : '#ff6b70');
  const pctArte = (v, c = 2) => pct(v, c, true).replace('-', '−');
  const curtoArte = (s, n) => (String(s || '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s || ''));
  const FONTE_D = 'font-family="Archivo, Inter, sans-serif" font-weight="800"';
  const FONTE_T = 'font-family="Inter, sans-serif"';
  /*
   * Selo das capas (ABERTURA, FECHAMENTO...): a largura do retângulo é estimada pelo número de letras
   * e depois acertada pelo texto medido na tela, com a mesma folga dos dois lados. O espaçamento de
   * letra entra depois da última letra também, por isso sai da conta.
   */
  function ajustarSelos(raiz) {
    raiz.querySelectorAll('.selo-t').forEach((t) => {
      let w = 0;
      try { w = t.getComputedTextLength(); } catch { return; }
      if (!w) return;
      const larg = w - (parseFloat(t.getAttribute('letter-spacing')) || 0) + 38;
      t.parentNode.querySelector('.selo-r')?.setAttribute('width', larg.toFixed(1));
      t.parentNode.querySelector('.selo-q')?.setAttribute('x', (64 + larg + 20).toFixed(1));
    });
  }
  // alto: a arte do quadro da home (1200 x 740, dez/2026). O quadro dá à arte a maior parte da altura do cartão e a largura
  // não muda, então a arte ganha altura e os elementos crescem dentro dela, em vez de a de 630 ser cortada nas laterais.
  function moldura(k, { rotulo, data, cor = '#2450F0', txt = '#fff', marca = false, luz = true, alto = false }) {
    const H = alto ? 740 : 630;
    const d = dia(data);
    const quando = `${SEM_CURTA[d.getDay()].toUpperCase()} · ${d.getDate()} ${MES_C[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
    const larg = rotulo.length * 16.4 + 38;
    const assinatura = marca
      ? `<svg x="886" y="57" width="250.05" height="30" viewBox="0 0 1000.18 120"><use href="#i-tlr-assinatura"/></svg>`
      : `<path d="M1108 50 H1136 L1116 94 H1088 Z" fill="${cor}"/>`;
    return {
      defs: `<linearGradient id="${k}-esp" x1="0" x2="1">${ESP_STOPS}</linearGradient><radialGradient id="${k}-luz" cx=".06" cy=".05" r=".8"><stop offset="0" stop-color="${cor}" stop-opacity=".24"/><stop offset="1" stop-color="${cor}" stop-opacity="0"/></radialGradient><linearGradient id="${k}-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
      fundo: `<rect width="1200" height="${H}" fill="#0B0D12"/>${luz ? `<rect width="1200" height="${H}" fill="url(#${k}-luz)"/>` : ''}<rect x="0" y="${H - 6}" width="1200" height="6" fill="url(#${k}-esp)"/>`,
      // na alta, selo e assinatura 15% maiores, presos ao canto de cima de cada lado
      topo: `<g${alto ? ' transform="matrix(1.15 0 0 1.15 -9.6 -7.5)"' : ''}><g class="an" style="--d:0ms"><rect class="selo-r" x="64" y="50" width="${larg.toFixed(1)}" height="44" rx="8" fill="${cor}"/><text class="selo-t" x="83" y="80" ${FONTE_D} font-size="21" fill="${txt}" letter-spacing="2.4">${rotulo}</text><text class="selo-q" x="${(64 + larg + 20).toFixed(1)}" y="80" ${FONTE_T} font-size="21" font-weight="600" fill="#a9b0c4" letter-spacing="1.6">${quando}</text></g></g>${alto ? `<g transform="matrix(1.15 0 0 1.15 -170.4 -7.5)">${assinatura}</g>` : assinatura}`,
      painel: `<rect class="an" style="--d:60ms" x="640" y="${alto ? 148 : 134}" width="496" height="${alto ? 532 : 432}" rx="28" fill="#11141c" stroke="rgba(255,255,255,0.07)"/>`,
      area: `url(#${k}-area)`,
    };
  }
  const svgArte = (m, rotulo, corpo, H = 630) => `<svg viewBox="0 0 1200 ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(rotulo)}"><defs>${m.defs}</defs>${m.fundo}${m.topo}${corpo}</svg>`;
  // Número com rótulo em cima e variação embaixo, os três blocos do pé da abertura e do fechamento.
  const statArte = (x, rot, val, varTxt, varCor, d) => `<g class="an" style="--d:${d}ms"><text x="${x}" y="516" ${FONTE_T} font-size="17" fill="#8d94aa">${rot}</text><text x="${x}" y="553" ${FONTE_D} font-size="31" fill="#fff">${val}</text>${varTxt ? `<text x="${x}" y="583" ${FONTE_T} font-weight="700" font-size="18" fill="${varCor}">${varTxt}</text>` : ''}</g>`;
  const kickerArte = (x, y, txt, d) => `<text class="an" style="--d:${d}ms" x="${x}" y="${y}" ${FONTE_T} font-size="16" font-weight="700" fill="#8d94aa" letter-spacing="2.4">${txt}</text>`;
  // "ontem", ou o dia da semana quando o último pregão não foi na véspera (abertura de segunda: "na sexta").
  function diaDoPregao(iso, referencia) {
    if (!iso) return '';
    if (diasDepois(iso, 1) === referencia) return 'ontem';
    const nome = SEMANA[dia(iso).getDay()].replace('-feira', '');
    return `${/^(sábado|domingo)$/.test(nome) ? 'no' : 'na'} ${nome}`;
  }
  /*
   * Panorama (20/11/2026): a capa é a FOTO do acontecimento principal (`capaFoto`), na home e na página. A primeira
   * versão tinha uma arte só de cotações, e o dono a recusou no mesmo dia: "tem que ter alguma imagem.. tem que
   * ter as notícias e acontecimentos. Não só tacação de número". As cotações ficam na tabela ao lado do texto, com
   * os números da hora dele (`post.exterior`); no fim de semana, as variações da semana (cinco sessões).
   */
  const NOME_CURTO = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^DJI': 'Dow Jones', '^VIX': 'VIX', '^TNX': 'Treasury 10 anos', '^STOXX50E': 'Euro Stoxx 50', '^N225': 'Nikkei', '^HSI': 'Hang Seng', 'BZ=F': 'Petróleo Brent', 'GC=F': 'Ouro', 'BTC-USD': 'Bitcoin', 'BRL=X': 'Dólar lá fora', EWZ: 'EWZ (Brasil em NY)' };
  const semanaDoPanorama = (post) => post.turno === 'sabado' || post.turno === 'domingo';
  function varPanorama(e, semana) {
    if (!e) return { txt: '—', v: null };
    // Treasury: em pontos-base, e a cor ao contrário (juro subindo é queda para a bolsa), como o VIX.
    if (e.s === '^TNX') return { txt: semana ? '' : bp(fin(e.bp) ? e.bp / 100 : null).replace('-', '−'), v: fin(e.bp) && !semana ? -e.bp : null };
    const v = semana ? e.d5 : e.d1;
    return { txt: fin(v) ? pctArte(v, 2) : '—', v };
  }
  function capa(post, { marca = true } = {}) {
    if (post.tipo === 'Panorama') return capaFoto(post);
    const k = `cp${++nCapa}`;
    const abertura = post.tipo !== 'Fechamento';
    const m = moldura(k, { rotulo: abertura ? 'ABERTURA' : 'FECHAMENTO', data: post.data, marca, luz: !abertura });
    const rotulo = `${post.tipo} de ${dataBr(post.data)}`;
    const quandoPregao = diaDoPregao(PREGAO, post.data);
    // Os números do pregão do post (`post.mercado`, desde 17/11/2026), não os de agora: no pregão, `M` é o de
    // hoje, ao vivo, e a capa do fechamento de ontem saía com a variação de hoje. Pacote antigo: `M`.
    const N = post.mercado || M;
    const serieN = N.serie || M.ibovSerie;
    if (!abertura) {
      const serie = ultimos(serieN.map((x) => x[1]), 50);
      const mn = Math.min(...serie); const mx = Math.max(...serie);
      const X = (i) => 64 + i * (536 / (serie.length - 1)); const Y = (v) => 462 - ((v - mn) / (mx - mn || 1)) * 104;
      const linha = serie.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
      const corV = corArte(N.ibovD1);
      const amp = N.amplitude || {};
      const mov = (lista, y0, titulo, base) => `${kickerArte(680, y0, titulo, base)}${lista.slice(0, 3).map((x, i) => {
        const y = y0 + 22 + i * 54; const d = base + 60 + i * 70;
        return `${imgLogo(x.t, 680, y, 40, `${k}-${titulo[8]}${i}`, d)}<g class="an" style="--d:${d}ms"><text x="736" y="${y + 18}" ${FONTE_D} font-size="21" fill="#fff">${esc(x.t)}</text><text x="736" y="${y + 37}" ${FONTE_T} font-size="15" fill="#8d94aa">${esc(curtoArte(x.n, 22))}</text><text x="1096" y="${y + 28}" text-anchor="end" ${FONTE_D} font-size="24" fill="${corArte(x.d1)}">${pctArte(x.d1, 1)}</text></g>`;
      }).join('')}`;
      return svgArte(m, rotulo, `${m.painel}
        ${kickerArte(64, 168, 'IBOVESPA', 80)}
        <text class="an" style="--d:140ms" x="58" y="280" ${FONTE_D} font-size="116" letter-spacing="-4" fill="${corV}">${pctArte(N.ibovD1, 2)}</text>
        <text class="an" style="--d:200ms" x="64" y="324" ${FONTE_T} font-size="28" font-weight="600" fill="#fff">${num(N.ibovNivel, 0)} pontos</text>
        <path class="an-area" style="--d:950ms" d="${linha}L${X(serie.length - 1).toFixed(1)},474 L64,474 Z" fill="${m.area}"/>
        <path class="an-traco" style="--d:260ms" pathLength="1" d="${linha}" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
        <circle class="an-ponto" style="--d:1450ms" cx="${X(serie.length - 1).toFixed(1)}" cy="${Y(serie[serie.length - 1]).toFixed(1)}" r="7" fill="${corV}" stroke="#0B0D12" stroke-width="3"/>
        ${amp.altas || amp.baixas ? `<g class="an" style="--d:320ms"><text x="64" y="516" ${FONTE_T} font-size="17" fill="#8d94aa">Ações do dia</text><text x="64" y="553" ${FONTE_D} font-size="31"><tspan fill="#34c48b">${amp.altas}</tspan><tspan fill="#5d6480"> / </tspan><tspan fill="#ff6b70">${amp.baixas}</tspan></text><text x="64" y="583" ${FONTE_T} font-weight="700" font-size="18" fill="#a9b0c4">subiram / caíram</text></g>` : ''}
        ${statArte(244, 'DI jan/31', `${num(N.di31, 2)}%`, bp(N.di31D).replace('-', '−'), corArte(-N.di31D), 380)}
        ${statArte(424, 'Dólar', brl(N.usd, 2), pctArte(N.usdD1, 2), corArte(N.usdD1), 440)}
        ${mov(post.altas || [], 182, 'MAIORES ALTAS', 200)}${mov(post.baixas || [], 384, 'MAIORES BAIXAS', 420)}`);
    }
    // Abertura (refeita em 17/11/2026, pedido do dono: "mais cara de notícia, e agenda, do que AI", e nada de
    // painel vazio quando não há balanço). É uma agenda: HOJE à esquerda e os próximos dias úteis à direita,
    // um bloco por dia, com tudo o que mexe com a bolsa na mesma lista: indicador e banco central, balanço
    // (os de hoje e os que saíram na noite anterior), data-com e pagamento de provento, e dia sem pregão
    // (`P.semPregao`). Hoje com pouca agenda abre espaço para uma manchete da manhã, com o veículo, em letra
    // de jornal. Fundo liso, sem luz nem vidro; o pé é o fechamento do último pregão. Enxugada no mesmo dia
    // (pedido do dono: com hoje, duas manchetes e quatro dias cheios de eventos, "ficou muito poluído"): até
    // três linhas hoje, uma manchete só e só com hoje vazio ou de uma linha, três dias com um evento cada.
    const semPregao = new Map((P.semPregao || []).map((f) => [f.data, f.nome]));
    const ehBC = (e) => e.tipo === 'banco-central' || /Copom|FOMC|\bFed\b/i.test(e.titulo || '');
    const horaAg = (h) => (/^\d{1,2}:\d{2}$/.test(h || '') ? `${Number(h.slice(0, 2))}H${h.slice(3) === '00' ? '' : h.slice(3)}` : '');
    const valorProv = (v) => `R$ ${num(v, v >= 0.1 ? 2 : 4)}`;
    const tipoProv = (tp) => (/JCP|JUROS/i.test(tp || '') ? 'JCP' : /REST/i.test(tp || '') ? 'RESTITUIÇÃO' : /REND/i.test(tp || '') ? 'RENDIMENTO' : 'DIVIDENDO');
    // Ordem dentro do dia: banco central, indicador em destaque, balanço, outro indicador, data-com, pagamento.
    const itemMacro = (e) => ({ ordem: ehBC(e) ? 0 : e.destaque ? 1 : 2.2, hora: e.hora, titulo: e.titulo, cor: e.pais === 'US' ? '#8ea6ff' : '#a9b0c4', meta: [horaAg(e.hora), e.pais === 'US' ? 'EUA' : 'BRASIL'].filter(Boolean).join(' · ') });
    const itemBal = (e, ontem) => ({ ordem: 2, t: e.ticker, peso: EMP[e.ticker]?.vm || 0, titulo: e.titulo, cor: '#E8A23A', meta: ['BALANÇO', e.periodo, ontem ? 'SAIU ONTEM À NOITE' : /após/.test(e.hora || '') ? 'APÓS O FECHAMENTO' : ''].filter(Boolean).join(' · ') });
    const itemProv = (p, com) => ({ ordem: com ? 2.5 : 4, t: p.t, peso: EMP[p.t]?.liq || 0, titulo: EMP[p.t]?.n || p.t, cor: '#34c48b', meta: `${com ? 'DATA-COM' : 'PAGAMENTO'} · ${tipoProv(p.tipo)}`, valor: valorProv(p.valor) });
    // A mesma empresa com dois proventos no mesmo dia (dividendo e JCP da Tegma) é uma linha só.
    const juntarProv = (ps, com) => {
      const por = new Map();
      for (const p of ps) { if (!por.has(p.t)) por.set(p.t, []); por.get(p.t).push(p); }
      const curto = { DIVIDENDO: 'DIV.', RENDIMENTO: 'REND.', 'RESTITUIÇÃO': 'RESTIT.' };
      return [...por.values()].map((g) => {
        const tipos = [...new Set(g.map((p) => tipoProv(p.tipo)))];
        return { ...itemProv(g[0], com), meta: `${com ? 'DATA-COM' : 'PAGAMENTO'} · ${(tipos.length > 1 ? tipos.map((t) => curto[t] || t) : tipos).join(' E ')}`, valor: valorProv(g.reduce((s, p) => s + p.valor, 0)) };
      });
    };
    const ordenar = (xs) => xs.sort((a, b) => a.ordem - b.ordem || String(a.hora || '99').localeCompare(String(b.hora || '99')) || (b.peso || 0) - (a.peso || 0));
    const provDaBolsa = (P.proventos || []).filter((p) => EMP[p.t] && EMP[p.t].tipo !== 'bdr' && fin(p.valor) && p.valor > 0);
    const itensDoDia = (d, comOntem) => ordenar([
      ...P.agenda.filter((e) => e.data === d && e.tipo !== 'balanco').map(itemMacro),
      ...P.agenda.filter((e) => e.data === d && e.tipo === 'balanco' && e.ticker && e.pais === 'BR').map((e) => itemBal(e, false)),
      ...(comOntem ? P.agenda.filter((e) => e.data === PREGAO && e.data < d && e.tipo === 'balanco' && e.ticker && e.pais === 'BR' && /após/.test(e.hora || '')).map((e) => itemBal(e, true)) : []),
      ...juntarProv(provDaBolsa.filter((p) => p.dataCom === d), true),
      ...juntarProv(provDaBolsa.filter((p) => p.pagamento === d), false),
    ]);
    // Texto que cabe numa largura: corta com reticências pela largura média da letra.
    const cabe = (s, larg, tam, f = 0.56) => curtoArte(s, Math.max(4, Math.floor(larg / (tam * f))));
    const quebra = (s, larg, tam, linhas = 2, f = 0.5) => {
      const max = Math.floor(larg / (tam * f)); const out = []; let atual = '';
      for (const w of String(s).split(/\s+/)) {
        if (!atual) atual = w; else if (`${atual} ${w}`.length <= max) atual += ` ${w}`; else { out.push(atual); atual = w; }
        if (out.length === linhas) break;
      }
      if (out.length < linhas && atual) out.push(atual);
      const usado = out.join(' ').length;
      if (usado < String(s).trim().length) out[out.length - 1] = curtoArte(`${out[out.length - 1]} …`.replace(/ …$/, '…'), max);
      return out.slice(0, linhas);
    };
    const FONTE_S = 'font-family="Source Serif 4, Georgia, serif" font-weight="600"';
    let nl = 0;
    // Uma linha de agenda: logo (empresa) ou marca de cor, etiqueta em versalete e o título.
    const linhaItem = (it, x, y, larg, tamT, dd) => {
      const comLogo = !!it.t;
      const lado = tamT >= 24 ? 46 : 40;
      const xt = comLogo ? x + lado + 14 : x + 18;
      const tamM = tamT >= 24 ? 16 : 15;
      const yt = y + tamM + 8 + tamT;
      const marca = comLogo ? imgLogo(it.t, x, y + 1, lado, `${k}-l${nl++}`, dd) : `<rect class="an" style="--d:${dd}ms" x="${x}" y="${y + 2}" width="5" height="${tamM + tamT + 10}" rx="2.5" fill="${it.cor}"/>`;
      const largValor = it.valor ? it.valor.length * tamT * 0.6 + 16 : 0;
      const mais = it.extra ? `+${it.extra}` : '';
      return `${marca}<g class="an" style="--d:${dd}ms"><text x="${xt}" y="${y + tamM}" ${FONTE_T} font-weight="700" font-size="${tamM}" letter-spacing="1.2" fill="${it.cor}">${esc(cabe(it.meta, x + larg - xt - (mais ? 44 : 0), tamM, 0.68))}</text>${mais ? `<text x="${x + larg}" y="${y + tamM}" text-anchor="end" ${FONTE_T} font-weight="700" font-size="${tamM}" fill="#8d94aa">${mais}</text>` : ''}<text x="${xt}" y="${yt}" ${FONTE_T} font-weight="600" font-size="${tamT}" fill="#eef0f6">${esc(cabe(it.titulo, x + larg - xt - largValor, tamT))}</text>${it.valor ? `<text x="${x + larg}" y="${yt}" text-anchor="end" ${FONTE_T} font-weight="700" font-size="${tamT}" fill="${it.cor}">${esc(it.valor)}</text>` : ''}</g>`;
    };

    // HOJE: até 3 linhas da agenda, as mais importantes; com uma ou nenhuma, uma manchete da manhã completa a coluna.
    const hoje = itensDoDia(post.data, true);
    const XE = 64; const LE = 532;
    let ye = 168;
    let d = 100;
    let esquerda = kickerArte(XE, 148, 'HOJE', d);
    const nHoje = Math.min(hoje.length, 3);
    hoje.slice(0, nHoje).forEach((it) => { esquerda += linhaItem(it, XE, ye, LE, 26, d += 60); ye += 84; });
    if (!hoje.length) { esquerda += `<text class="an" style="--d:${d += 60}ms" x="${XE}" y="${ye + 24}" ${FONTE_T} font-size="23" fill="#a9b0c4">Nenhum indicador, balanço ou provento hoje.</text>`; ye += 48; }
    if (nHoje < 2) {
      // Só manchete em que a home confia (a empresa citada no título, `empresaDaManchete`), nunca chamada
      // de outra casa (rebaixa, eleva o alvo, recomenda: a arte sai assinada pelo Prisma e se baixa), e
      // publicada até a hora da abertura (8h30 de Brasília): a arte é redesenhada do pacote do dia, e às 15h
      // a abertura não pode trazer manchete da tarde. Primeiro as da véspera ao meio-dia em diante; sem
      // nenhuma, as mais novas que houver. As que já são notícia própria no quadro da home ficam para o
      // fim, se sobrar outra.
      const CHAMADA_DE_CASA = new RegExp([
        'rebaix', '\\balvo\\b', 'pre[cç]o-alvo', 'recomend', 'overweight', 'underweight', 'outperform', 'underperform', 'upgrade', 'downgrade',
        '\\bneutr[ao]\\b', '\\bcarteiras?\\b', 'favorit', 'analistas', 'apostas?\\b', 'indica[cç]', 'vale a pena', 'hora de (comprar|vender)',
        'potencial de (alta|valoriza)', '\\bcompre\\b', 'consenso', 'relat[óo]rio', 'casas? de an[áa]lise', 'mant[ée]m (avalia|recomenda|classifica)',
        'reitera', 'inicia cobertura', '\\bBTG\\b', 'Ita[úu] BBA', '\\bXP\\b', 'Safra', '\\bUBS\\b', '\\bBBI\\b', 'Goldman', 'JP ?Morgan',
        'Morgan Stanley', '\\bCiti\\b', 'BofA', 'Bank of America', 'Genial', '[ÁA]gora Invest', 'Empiricus', 'Suno',
      ].join('|'), 'i');
      const ate = `${post.data}T11:30:00Z`;
      const desde = `${diasDepois(post.data, -1)}T15:00:00Z`;
      const confiaveis = [...(P.imprensa || [])].filter((x) => x.titulo && x.fonte && String(x.em) <= ate && !CHAMADA_DE_CASA.test(x.titulo) && empresaDaManchete(x))
        .sort((a, b) => String(b.em).localeCompare(String(a.em)));
      const recentes = confiaveis.filter((x) => String(x.em) >= desde);
      const naHome = new Set(imprensaDaHome().map((x) => x.url));
      const fila = (recentes.length ? recentes : confiaveis);
      const vistas = new Set();
      const manchetes = [...fila.filter((x) => !naHome.has(x.url)), ...fila.filter((x) => naHome.has(x.url))]
        .filter((x) => { const t = empresaDaManchete(x); if (vistas.has(t)) return false; vistas.add(t); return true; }).slice(0, 1);
      const espaco = 476 - ye;
      const cabeN = manchetes.slice(0, Math.max(0, Math.floor((espaco - 34) / 96)));
      if (cabeN.length) {
        esquerda += kickerArte(XE, ye + 30, 'NO NOTICIÁRIO', d += 60);
        ye += 44;
        cabeN.forEach((x) => {
          const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(x.em)).replace(',', '').replace(':', 'h');
          const ls = quebra(x.titulo, LE, 23);
          esquerda += `<g class="an" style="--d:${d += 70}ms"><text x="${XE}" y="${ye + 15}" ${FONTE_T} font-weight="700" font-size="15" letter-spacing="1.2" fill="#8d94aa">${esc(String(x.fonte).toUpperCase())} · ${esc(quando)}</text>${ls.map((l, j) => `<text x="${XE}" y="${ye + 43 + j * 28}" ${FONTE_S} font-size="23" fill="#eef0f6">${esc(l)}</text>`).join('')}</g>`;
          ye += 40 + ls.length * 28;
        });
      }
    }

    // Última reserva (coletor de manchetes fora do ar num dia sem agenda): a maior alta e a maior baixa do
    // último pregão, que estão no fechamento. A coluna nunca fica vazia.
    if (476 - ye >= 150 && FECH) {
      const mov = [...(FECH.altas || []).slice(0, 1).map((x) => ({ ...x, alta: true })), ...(FECH.baixas || []).slice(0, 1).map((x) => ({ ...x, alta: false }))]
        .filter((x) => fin(x.d1)).slice(0, Math.floor((476 - ye - 44) / 72));
      if (mov.length) {
        esquerda += kickerArte(XE, ye + 30, `DESTAQUES ${PREGAO ? `DE ${SEMANA[dia(PREGAO).getDay()].replace('-feira', '').toUpperCase()}` : 'DO ÚLTIMO PREGÃO'}`, d += 60);
        ye += 44;
        mov.forEach((x) => { esquerda += linhaItem({ t: x.t, titulo: x.n || x.t, meta: `${x.t} · ${x.alta ? 'ALTA' : 'BAIXA'}`, cor: x.alta ? '#34c48b' : '#ff6b70', valor: pctArte(x.d1, 1) }, XE, ye, LE, 26, d += 60); ye += 72; });
      }
    }

    // PRÓXIMOS DIAS: os três dias úteis depois de hoje (o dia sem pregão é um bloco dele mesmo), um evento por
    // dia, o primeiro na ordem de importância (banco central, indicador em destaque, balanço, provento).
    const dias = [];
    for (let dd = diasDepois(post.data, 1); dias.length < 3 && dd <= diasDepois(post.data, 12); dd = diasDepois(dd, 1)) {
      const s = dia(dd).getDay();
      if (s > 0 && s < 6) dias.push({ data: dd, feriado: semPregao.get(dd) || null, itens: semPregao.has(dd) ? [] : itensDoDia(dd, false) });
    }
    const XD = 668; const XI = 740; const LI = 1112 - XI;
    const TOPO = 200; const PASSO = 124; const VAO = 64;
    let yd = TOPO;
    let pd = 260;
    let direita = `<rect class="an" style="--d:60ms" x="640" y="128" width="496" height="458" rx="20" fill="#11141c" stroke="rgba(255,255,255,0.07)"/>${kickerArte(XD, 166, 'PRÓXIMOS DIAS', 140)}`;
    dias.forEach((x, i) => {
      const sem = SEM_CURTA[dia(x.data).getDay()].toUpperCase();
      if (i) direita += `<line class="an" style="--d:${pd}ms" x1="${XD}" x2="1112" y1="${yd - VAO / 2 - 2}" y2="${yd - VAO / 2 - 2}" stroke="rgba(255,255,255,0.08)"/>`;
      direita += `<g class="an" style="--d:${pd}ms"><text x="${XD}" y="${yd + 15}" ${FONTE_T} font-weight="700" font-size="15" letter-spacing="1.6" fill="#8d94aa">${sem}</text><text x="${XD}" y="${yd + 48}" ${FONTE_D} font-size="33" fill="${x.feriado ? '#EF6B4D' : '#fff'}">${Number(x.data.slice(8, 10))}</text></g>`;
      if (x.feriado) direita += linhaItem({ titulo: x.feriado, meta: 'SEM PREGÃO NA B3', cor: '#EF6B4D' }, XI, yd, LI, 22, pd + 40);
      else if (!x.itens.length) direita += `<text class="an" style="--d:${pd + 40}ms" x="${XI}" y="${yd + 34}" ${FONTE_T} font-size="20" fill="#6f768c">Sem evento na agenda</text>`;
      else direita += linhaItem(x.itens[0], XI, yd, LI, 22, pd + 40);
      yd += PASSO;
      pd += 120;
    });

    // Pelo dia da semana: a abertura de amanhã aparece na home desde a noite anterior, e lá "ontem" seria hoje.
    const diaPregao = PREGAO ? `${/^(sábado|domingo)$/.test(SEMANA[dia(PREGAO).getDay()]) ? 'no' : 'na'} ${SEMANA[dia(PREGAO).getDay()].replace('-feira', '')}` : '';
    const rotIbov = diaPregao ? `Ibovespa ${diaPregao}` : 'Ibovespa';
    return svgArte(m, rotulo, `${esquerda}
      <line class="an" style="--d:400ms" x1="${XE}" x2="${XE + LE}" y1="490" y2="490" stroke="rgba(255,255,255,0.08)"/>
      ${statArte(64, rotIbov, num(N.ibovNivel, 0), pctArte(N.ibovD1, 2), corArte(N.ibovD1), 420)}
      ${statArte(268, 'DI jan/31', `${num(N.di31, 2)}%`, bp(N.di31D).replace('-', '−'), corArte(-N.di31D), 480)}
      ${statArte(448, 'Dólar', brl(N.usd, 2), pctArte(N.usdD1, 2), corArte(N.usdD1), 540)}
      ${direita}`);
  }
  /*
   * Foto do assunto no quadro da home, para a abertura e o fechamento (pedido do dono, 18/11/2026: uma foto
   * "que comunique com a notícia; por exemplo do Fed, uma nota de dólar"). As fotos são do Unsplash (licença
   * de uso livre, inclusive comercial, sem atribuição obrigatória), baixadas para research/fotos/ e servidas
   * pelo próprio site; o id de cada uma está no catálogo (research/fotos-capa.js). Recorte 1600 x 840 pelo centro
   * (o de Brasília, um pouco acima, para as torres caberem): o recorte por detalhe deixava a nota de dólar só com
   * os olhos do Franklin, e o dono pediu outro enquadramento. Foto nova tem de se ler em qualquer corte e com a
   * legenda no canto de baixo. A arte com a agenda continua na página do texto e na imagem para baixar; aqui a foto
   * leva só o selo e uma legenda.
   */
  /*
   * Desde 20/11/2026 ("seja mais criativo nas fotos das matérias"), as fotos do catálogo de research/fotos-capa.js
   * (window.FotosSite). A foto de cada matéria é a que a redação escolheu (`post.fotos`, três da mais específica
   * para a mais geral) ou, sem ela, a das palavras do próprio texto; e o quadro da home não repete foto: cada
   * matéria fica com a primeira opção dela que as anteriores ainda não usaram (`usadas`, passado pelo carrossel).
   * Na abertura, a legenda da foto é a da redação (`capaKicker`/`capaTitulo`), para a foto e a legenda contarem o
   * mesmo fato; sem ela, o evento principal da agenda, como antes.
   */
  // Sem o catálogo (página guardada de antes dele, com o app.js novo), a home não pode quebrar: fica a foto da bolsa.
  const FS = window.FotosSite || { opcoes: () => ['bolsa'], escolher: (lista) => lista[0] || 'bolsa', porTexto: () => [] };
  function opcoesDeFoto(post) {
    const N = post.mercado || M;
    // Abertura sem a legenda da redação (texto de antes ou legenda recusada na conferência): a legenda na foto é o
    // evento da agenda, e a foto vai com ela, antes da escolhida pela redação (um petroleiro sob "Boletim Focus", não).
    if (post.tipo === 'Abertura' && !post.capaTitulo) {
      const princ = principalDoDia(post.data);
      const daLegenda = princ ? FS.porTexto([princ.titulo]) : [];
      return FS.opcoes({ escolhidas: [...daLegenda, ...(post.fotos || [])], textos: [post.titulo, post.linhaFina], legado: post.tema });
    }
    const textos = [post.capaKicker, post.capaTitulo, post.titulo, post.linhaFina];
    return FS.opcoes({ escolhidas: post.fotos, textos, legado: post.tema, ibovD1: post.tipo === 'Fechamento' ? N.ibovD1 : null });
  }
  /** O evento que puxa o dia da abertura: banco central, depois indicador em destaque, depois o maior balanço. */
  function principalDoDia(d) {
    const bc = (e) => (e.tipo === 'banco-central' || /Copom|FOMC|\bFed\b/i.test(e.titulo || '') ? 1 : 0);
    const hh = (h) => (/^\d{1,2}:\d{2}$/.test(h || '') ? `${Number(h.slice(0, 2))}H${h.slice(3) === '00' ? '' : h.slice(3)}` : '');
    const macro = (P.agenda || []).filter((e) => e.data === d && e.tipo !== 'balanco')
      .sort((a, b) => bc(b) - bc(a) || (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0) || String(a.hora || '99').localeCompare(String(b.hora || '99')));
    if (macro.length) return { kicker: ['HOJE', hh(macro[0].hora), macro[0].pais === 'US' ? 'EUA' : 'BRASIL'].filter(Boolean).join(' · '), titulo: macro[0].titulo };
    const bal = (P.agenda || []).filter((e) => e.data === d && e.tipo === 'balanco' && e.ticker && e.pais === 'BR').sort((a, b) => (EMP[b.ticker]?.vm || 0) - (EMP[a.ticker]?.vm || 0));
    if (bal.length) return { kicker: 'HOJE · BALANÇO', titulo: `${bal[0].titulo}${bal.length > 1 ? ` e mais ${bal.length - 1} empresas` : ''}` };
    return null;
  }
  function capaFoto(post, usadas = null, { alto = false } = {}) {
    const k = `cf${++nCapa}`;
    const panorama = post.tipo === 'Panorama';
    const abertura = post.tipo === 'Abertura';
    const m = moldura(k, { rotulo: panorama ? 'PANORAMA' : abertura ? 'ABERTURA' : 'FECHAMENTO', data: post.data, luz: false, alto });
    // na alta (quadro da home), a legenda desce os 110 de altura a mais e cresce 10%
    const H = alto ? 740 : 630; const dy = H - 630; const f = alto ? 1.1 : 1;
    const N = post.mercado || M;
    const princ = abertura ? (post.capaTitulo ? { kicker: post.capaKicker || 'HOJE', titulo: post.capaTitulo } : principalDoDia(post.data)) : null;
    const foto = FS.escolher(opcoesDeFoto(post), usadas || new Set());
    if (usadas) usadas.add(foto);
    // A etiqueta da legenda é maior que a das outras artes: no celular a foto inteira tem 375 px de largura.
    const etiqueta = (txt) => `<text class="an" style="--d:220ms" x="64" y="${494 + dy - (f - 1) * 120}" ${FONTE_T} font-size="${21 * f}" font-weight="700" fill="#d5dbea" letter-spacing="2.4">${txt}</text>`;
    let legenda = '';
    if (panorama) {
      legenda = `${etiqueta(esc(post.capaKicker || 'LÁ FORA'))}
        <text class="an" style="--d:280ms" x="62" y="${560 + dy}" ${FONTE_D} font-size="${50 * f}" letter-spacing="-1" fill="#fff">${esc(curtoArte(post.capaTitulo || post.titulo, 34))}</text>`;
    } else if (princ) {
      legenda = `${etiqueta(esc(princ.kicker))}
        <text class="an" style="--d:280ms" x="62" y="${560 + dy}" ${FONTE_D} font-size="${50 * f}" letter-spacing="-1" fill="#fff">${esc(curtoArte(princ.titulo, 34))}</text>`;
    } else if (!abertura && fin(N.ibovD1)) {
      legenda = `${etiqueta('IBOVESPA')}
        <text class="an" style="--d:280ms" x="60" y="${566 + dy}" ${FONTE_D} font-size="${62 * f}" letter-spacing="-2" fill="${corArte(N.ibovD1)}">${pctArte(N.ibovD1, 2)}<tspan dx="18" ${FONTE_T} font-size="${28 * f}" font-weight="600" fill="#fff" letter-spacing="0">${num(N.ibovNivel, 0)} pontos</tspan></text>`;
    }
    const svg = `<svg viewBox="0 0 1200 ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(`${post.tipo} de ${dataBr(post.data)}`)}"><defs>${m.defs}
      <linearGradient id="${k}-alto" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".62"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
      <linearGradient id="${k}-pe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B0D12" stop-opacity="0"/><stop offset=".5" stop-color="#0B0D12" stop-opacity=".55"/><stop offset="1" stop-color="#0B0D12" stop-opacity=".94"/></linearGradient></defs>
      <rect width="1200" height="${H}" fill="#0B0D12"/>
      <image class="an-foto" href="/research/fotos/${foto}.jpg" x="0" y="0" width="1200" height="${H}" preserveAspectRatio="xMidYMid slice"/>
      <rect width="1200" height="${alto ? 230 : 210}" fill="url(#${k}-alto)"/>
      ${legenda ? `<rect y="${300 + dy}" width="1200" height="330" fill="url(#${k}-pe)"/>` : ''}
      <rect x="0" y="${H - 6}" width="1200" height="6" fill="url(#${k}-esp)"/>
      ${m.topo}${legenda}</svg>`;
    return svg;
  }
  /*
   * Ilustração da manchete e do fato relevante no quadro da home: a empresa citada, o preço do pregão e
   * os 3 meses de preço com o dia da notícia marcado, para a pessoa ver como a ação andou em volta dela.
   */
  function capaNoticia(n, { alto = false } = {}) {
    const k = `cn${++nCapa}`;
    const e = EMP[n.t] || { t: n.t, n: '' };
    const todas = P.series[n.t] || [];
    const i0 = Math.max(0, todas.length - 66);
    const vals = todas.slice(i0);
    const datas = P.datas.slice(i0);
    const idx = vals.map((v, i) => (fin(v) ? i : -1)).filter((i) => i >= 0);
    const cor = n.cvm ? '#E8A23A' : '#2450F0';
    const txt = n.cvm ? '#0B0D12' : '#fff';
    const m = moldura(k, { rotulo: n.rotulo, data: n.data, cor, txt, alto });
    // na alta (quadro da home, 1200 x 740), logo, código, nome, preço e gráfico crescem uns 20%
    const A = alto;
    const d1 = e.ret?.d1;
    const corD1 = corArte(d1);
    const varTxt = fin(d1) ? pctArte(d1, 2) : '—';
    const largVar = varTxt.length * (A ? 15.5 : 13) + (A ? 36 : 30);
    let grafico = '';
    if (idx.length > 2) {
      const vv = idx.map((i) => vals[i]);
      const mn = Math.min(...vv); const mx = Math.max(...vv);
      const X0 = 680; const X1 = 1096; const Y0 = A ? 286 : 246; const Y1 = A ? 566 : 456;
      const X = (i) => X0 + ((i - idx[0]) / (idx[idx.length - 1] - idx[0])) * (X1 - X0);
      const Y = (v) => Y1 - ((v - mn) / (mx - mn || 1)) * (Y1 - Y0);
      const linha = idx.map((i, j) => `${j ? 'L' : 'M'}${X(i).toFixed(1)},${Y(vals[i]).toFixed(1)}`).join('');
      const ult = idx[idx.length - 1];
      const v3 = vals[ult] / vals[idx[0]] - 1;
      // Notícia de fim de semana cai no último pregão; a de antes da janela, no primeiro.
      let im = datas.findIndex((dd) => dd >= n.data);
      if (im < 0 || !fin(vals[im])) im = ult;
      const xm = X(Math.max(im, idx[0]));
      const rot = n.cvm ? 'Fato relevante' : 'Notícia';
      const larg = rot.length * (A ? 12.5 : 11) + (A ? 38 : 34);
      const xr = Math.min(Math.max(xm - larg / 2, X0 - 6), X1 + 6 - larg);
      grafico = `${A ? `<text class="an" style="--d:140ms" x="680" y="214" ${FONTE_T} font-size="19" font-weight="700" fill="#8d94aa" letter-spacing="2.8">3 MESES</text>` : kickerArte(680, 188, '3 MESES', 140)}
        <text class="an" style="--d:180ms" x="1096" y="${A ? 220 : 192}" text-anchor="end" ${FONTE_D} font-size="${A ? 42 : 34}" fill="${corArte(v3)}">${pctArte(v3, 1)}</text>
        <path class="an-area" style="--d:1000ms" d="${linha}L${X(ult).toFixed(1)},${Y1 + 34} L${X(idx[0]).toFixed(1)},${Y1 + 34} Z" fill="${m.area}"/>
        <g class="an" style="--d:1200ms"><line x1="${xm.toFixed(1)}" x2="${xm.toFixed(1)}" y1="${Y0 - 10}" y2="${Y1 + 26}" stroke="${cor}" stroke-width="2" stroke-dasharray="5 6"/><rect x="${xr.toFixed(1)}" y="${Y1 + 26}" width="${larg.toFixed(1)}" height="${A ? 44 : 38}" rx="${A ? 11 : 10}" fill="${cor}"/><text x="${(xr + larg / 2).toFixed(1)}" y="${Y1 + (A ? 56 : 52)}" text-anchor="middle" ${FONTE_T} font-size="${A ? 22 : 19}" font-weight="700" fill="${txt}">${rot}</text></g>
        <path class="an-traco" style="--d:300ms" pathLength="1" d="${linha}" fill="none" stroke="#fff" stroke-width="${A ? 3.5 : 3}" stroke-linejoin="round" stroke-linecap="round"/>
        <circle class="an-ponto" style="--d:1500ms" cx="${X(ult).toFixed(1)}" cy="${Y(vals[ult]).toFixed(1)}" r="${A ? 8 : 7}" fill="${corD1}" stroke="#11141c" stroke-width="3"/>`;
    }
    if (A) {
      return svgArte(m, `${n.t}: preço dos últimos 3 meses`, `${m.painel}
      ${imgLogo(n.t, 64, 156, 148, `${k}-lg`, 80)}
      <text class="an" style="--d:140ms" x="61" y="402" ${FONTE_D} font-size="90" letter-spacing="-2.5" fill="#fff">${esc(n.t)}</text>
      <text class="an" style="--d:190ms" x="64" y="452" ${FONTE_T} font-size="33" fill="#a9b0c4">${esc(curtoArte(e.n, 30))}</text>
      <text class="an" style="--d:240ms" x="62" y="566" ${FONTE_D} font-size="60" letter-spacing="-1.8" fill="#fff">${brl(e.preco)}</text>
      <g class="an" style="--d:290ms"><rect x="64" y="594" width="${largVar.toFixed(1)}" height="50" rx="12" fill="${corD1}" fill-opacity=".16"/><text x="${(64 + largVar / 2).toFixed(1)}" y="628" text-anchor="middle" ${FONTE_T} font-size="26" font-weight="700" fill="${corD1}">${varTxt}</text><text x="${(64 + largVar + 18).toFixed(1)}" y="628" ${FONTE_T} font-size="23" fill="#8d94aa">no pregão de ${dataDM(PREGAO)}</text></g>
      ${grafico}`, 740);
    }
    return svgArte(m, `${n.t}: preço dos últimos 3 meses`, `${m.painel}
      ${imgLogo(n.t, 64, 146, 124, `${k}-lg`, 80)}
      <text class="an" style="--d:140ms" x="62" y="346" ${FONTE_D} font-size="74" letter-spacing="-2" fill="#fff">${esc(n.t)}</text>
      <text class="an" style="--d:190ms" x="64" y="392" ${FONTE_T} font-size="28" fill="#a9b0c4">${esc(curtoArte(e.n, 30))}</text>
      <text class="an" style="--d:240ms" x="62" y="482" ${FONTE_D} font-size="50" letter-spacing="-1.5" fill="#fff">${brl(e.preco)}</text>
      <g class="an" style="--d:290ms"><rect x="64" y="506" width="${largVar.toFixed(1)}" height="42" rx="10" fill="${corD1}" fill-opacity=".16"/><text x="${(64 + largVar / 2).toFixed(1)}" y="535" text-anchor="middle" ${FONTE_T} font-size="22" font-weight="700" fill="${corD1}">${varTxt}</text><text x="${(64 + largVar + 16).toFixed(1)}" y="535" ${FONTE_T} font-size="20" fill="#8d94aa">no pregão de ${dataDM(PREGAO)}</text></g>
      ${grafico}`);
  }
  async function baixarCapa(post) {
    let svg = capa(post).replace('<svg ', '<svg xmlns:xlink="http://www.w3.org/1999/xlink" ');
    // A foto da capa do panorama vai dentro do arquivo: fora do site, o endereço relativo dela não abre.
    const foto = svg.match(/href="(\/research\/fotos\/[a-z0-9-]+\.jpg)"/);
    if (foto) {
      try {
        const b = await (await fetch(foto[1])).blob();
        const dados = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(b); });
        svg = svg.replace(foto[1], dados);
      } catch { /* sem a foto, sai a arte sem ela */ }
    }
    const simbolos = $('svg[aria-hidden] defs')?.innerHTML || '';
    const completo = svg.replace('</svg>', `<defs>${simbolos}</defs></svg>`);
    const url = URL.createObjectURL(new Blob([completo], { type: 'image/svg+xml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `the-link-${post.id}.svg` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  const textoWhats = (post) => `*${post.tipo} · ${dataBr(post.data)}*\n${post.titulo}\n\n${post.linhaFina}\n\nThe Link Research`;

  /* ------------------------------------------------------------ preço do dia no navegador */
  /*
   * De 5 em 5 minutos, no pregão, a página pede à B3 (pelo /api/cotacao-b3, com cache de 4 minutos na
   * Vercel) o último negócio dos papéis que ela mostra: o Ibovespa e as ações da faixa, o cartão do
   * Ibovespa e os "vistos por você" da home e o preço do topo da página da ação. Pedido do dono,
   * 16/11/2026: o pacote das rodadas de 30 em 30 minutos deixava o preço parado entre uma e outra.
   * Troca o preço e a variação do dia em EMP/M (as telas desenhadas depois já saem com eles) e nos
   * elementos marcados (data-vp preço, data-vd/data-vds/data-vpill variação, data-vq o carimbo).
   * Indicadores, retornos de prazo, valor de mercado e potencial continuam os do pacote.
   * Trava de feriado e de dado estranho: o fechamento anterior que a B3 usa (preço / (1 + variação)) tem
   * de bater em 1% com o nosso, medido uma vez, antes de qualquer troca. Num feriado a B3 devolve o
   * pregão anterior, cuja referência é a véspera dele, e nada é trocado.
   */
  const SP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const agoraSp = () => { const p = Object.fromEntries(SP.formatToParts(new Date()).map((x) => [x.type, x.value])); return { dia: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), util: !['Sat', 'Sun'].includes(p.weekday) }; };
  const vivoHoje = () => P.aoVivo?.dia === agoraSp().dia;
  const noPregao = () => {
    const a = agoraSp();
    // Depois da rodada do fechamento (18h20), o pacote já tem o preço final do dia.
    if (!a.util || a.min < 10 * 60 + 5 || a.min > 18 * 60 + 30) return false;
    return !(vivoHoje() && P.aoVivo.modo === 'fechamento');
  };
  const VIVO_A_CADA = 5 * 60 * 1000;
  const vivoEm = new Map(); // papel -> hora do último pedido
  const REF = new Map(); // papel -> nosso último fechamento, medido antes de qualquer troca
  const refDe = (k) => {
    if (!REF.has(k)) {
      const [p, d] = k === 'IBOV' ? [M.ibovNivel, M.ibovD1] : [EMP[k]?.preco, EMP[k]?.ret?.d1];
      // Com o pacote ao vivo de hoje, o preço já é o de hoje e o fechamento anterior é p / (1 + d).
      REF.set(k, !fin(p) ? null : vivoHoje() ? (fin(d) ? p / (1 + d) : null) : p);
    }
    return REF.get(k);
  };
  function pintarAoVivo() {
    const val = (k) => (k === 'IBOV' ? [M.ibovNivel, M.ibovD1] : [EMP[k]?.preco, EMP[k]?.ret?.d1]);
    $$('[data-vp]').forEach((el) => { const k = el.dataset.vp; el.textContent = k === 'IBOV' ? num(val(k)[0], 0) : brl(val(k)[0]); });
    $$('[data-vd]').forEach((el) => { el.innerHTML = delta(val(el.dataset.vd)[1], 2); });
    $$('[data-vds]').forEach((el) => { el.innerHTML = deltaS(val(el.dataset.vds)[1], 2); });
    $$('[data-vpill]').forEach((el) => { const d = val(el.dataset.vpill)[1]; el.className = `hi-pill ${cls(d)}`; el.innerHTML = delta(d, 2); });
    $$('[data-vq]').forEach((el) => { el.textContent = ROTULO_PRECO; });
    // Quem soma preço com quantidade (o Meu Prisma) refaz a conta quando a cotação muda.
    document.dispatchEvent(new CustomEvent('prisma:precos'));
  }
  let vivoPedindo = false;
  async function atualizarAoVivo(soNovos) {
    if (vivoPedindo || document.hidden || !noPregao()) return;
    const agora = Date.now();
    const marcados = [...new Set($$('[data-vp],[data-vd],[data-vds],[data-vpill]').map((el) => el.dataset.vp || el.dataset.vd || el.dataset.vds || el.dataset.vpill))]
      .filter((k) => k === 'IBOV' || EMP[k]);
    const pedir = marcados.filter((k) => (soNovos ? !vivoEm.has(k) : agora - (vivoEm.get(k) || 0) >= VIVO_A_CADA - 15000)).sort().slice(0, 80);
    if (!pedir.length) { if (soNovos) pintarAoVivo(); return; }
    pedir.forEach((k) => refDe(k));
    vivoPedindo = true;
    try {
      const r = await fetch(`/api/cotacao-b3?site=1&tickers=${pedir.join(',')}`);
      if (!r.ok) return;
      const { cotacoes = {} } = await r.json();
      let quando = null;
      for (const k of pedir) {
        vivoEm.set(k, agora);
        const q = cotacoes[k]?.data;
        const preco = Number(q?.regularMarketPrice);
        const d = Number(q?.regularMarketChangePercent) / 100;
        const ref = REF.get(k);
        if (!fin(preco) || preco <= 0 || !fin(d) || !fin(ref) || Math.abs(preco / (1 + d) / ref - 1) > 0.01) continue;
        if (k === 'IBOV') { M.ibovNivel = preco; M.ibovD1 = d; } else {
          EMP[k].preco = preco; (EMP[k].ret ||= {}).d1 = d;
          // A vela de hoje do gráfico avançado (comVelaDoDia) acompanha o preço do topo, com a abertura, a máxima e a mínima da B3.
          const pos = (x) => { const y = Number(x); return x != null && fin(y) && y > 0 ? y : null; };
          EMP[k].velaViva = { d: agoraSp().dia, o: pos(q.regularMarketOpen), h: pos(q.regularMarketDayHigh), l: pos(q.regularMarketDayLow), c: preco, ant: preco / (1 + d) };
        }
        quando = String(q.regularMarketTime || '').slice(11, 16) || quando;
      }
      if (quando) ROTULO_PRECO = `Cotação de ${dataBr(agoraSp().dia)} às ${quando.replace(':', 'h')}, com atraso de 15 min`;
      pintarAoVivo();
    } catch { /* sem resposta: fica o preço do pacote */ } finally { vivoPedindo = false; }
  }
  setInterval(() => atualizarAoVivo(false), 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizarAoVivo(false); });

  /* ------------------------------------------------------------ roteador */
  const conteudo = $('#conteudo');
  let limpezas = [];
  const aoSair = (f) => { if (typeof f === 'function') limpezas.push(f); };
  let VIEWS = {};
  let rolar = true;
  function rotear() {
    fecharEvo?.();
    limpezas.forEach((f) => { try { f(); } catch (e) { /* nada */ } });
    limpezas = [];
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const [rota = '', arg, extra] = h.split('/');
    // "Meu Prisma" virou "Minha Carteira" em 17/11/2026 (pedido do dono): link antigo vai para o endereço novo.
    if (rota === 'meu-prisma') { location.replace(`${location.pathname}${location.search}#/minha-carteira${arg ? `/${arg}` : ''}`); return; }
    const V = VIEWS[rota] || VIEWS[''];
    conteudo.innerHTML = V.html(arg, extra);
    ajustarSelos(conteudo);
    document.fonts?.ready.then(() => ajustarSelos(conteudo));
    if (V.montar) V.montar(arg, extra);
    atualizarAoVivo(true);
    const ativa = rota === 'acao' || rota === 'comparar' || rota === 'alugadas' || rota === 'encontrar' || rota === 'insiders' ? 'acoes' : rota === 'carteira' ? 'carteiras' : rota === 'guia' ? 'ideias' : rota === 'post' ? 'noticias' : rota === 'juros' || rota === 'economia' || rota === 'bancos' || rota === 'fundos' ? 'mercados' : VIEWS[rota] ? rota : '';
    // Plataforma (cópia de trabalho, research/plataforma.js): o menu de cima é por área, e cada área ganha a sua linha
    // de seções no alto da página.
    const area = window.PrismaPlataforma ? window.PrismaPlataforma.area(rota) : ativa;
    $$('#nav a, #nav-movel a').forEach((a) => a.classList.toggle('on', a.dataset.rota === area));
    if (window.PrismaPlataforma) conteudo.insertAdjacentHTML('afterbegin', window.PrismaPlataforma.secoes(area, rota, arg, !!VIEWS['minha-carteira']));
    // A barra do celular rola de lado: o item da página aberta não pode ficar escondido fora da tela.
    const naBarra = $('#nav-movel a.on');
    if (naBarra) { const barra = naBarra.parentElement; const b = naBarra.getBoundingClientRect(); const r = barra.getBoundingClientRect(); if (b.left < r.left || b.right > r.right) barra.scrollLeft += b.left - r.left - 16; }
    document.title = `${V.titulo ? `${V.titulo(arg)} · ` : ''}The Link Research`;
    if (rolar) window.scrollTo(0, 0);
    rolar = true;
  }

  /* ------------------------------------------------------------ peças reutilizadas */
  function cardPost(p, { grande = false } = {}) {
    return `<article class="card post-card">
      <a class="post-capa" href="#/post/${p.id}" aria-label="${esc(p.titulo)}">${capa(p)}</a>
      <div class="post-corpo">
        <div class="post-meta"><span class="tag tag-post">${p.tipo}</span><span>${cap(extenso(p.data))} · ${p.hora}</span></div>
        <a href="#/post/${p.id}"><h3 class="post-titulo" style="${grande ? 'font-size:23px' : ''}">${esc(p.titulo)}</h3></a>
        <p class="post-dek">${esc(p.linhaFina)}</p>
        <div class="post-acoes"><button class="btn" type="button" data-baixar="${p.id}">${IC.baixar}Baixar imagem</button><button class="btn" type="button" data-whats="${p.id}">${IC.zap}Copiar para o WhatsApp</button></div>
      </div>
    </article>`;
  }
  function ligarPosts(raiz) {
    raiz.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-baixar]');
      if (b) { baixarCapa(POSTS[b.dataset.baixar]); return; }
      const w = ev.target.closest('[data-whats]');
      if (w) {
        const t = textoWhats(POSTS[w.dataset.whats]);
        try { await navigator.clipboard.writeText(t); w.innerHTML = `${IC.check}Texto copiado`; } catch (e) { w.textContent = 'Copie o texto abaixo do título'; }
      }
    });
  }
  function agendaHtml(eventos, { limite = 99, desde = P.hoje } = {}) {
    const dias = [...new Set(eventos.filter((e) => e.data >= desde).map((e) => e.data))].sort();
    let n = 0;
    return dias.map((d) => {
      const evs = eventos.filter((e) => e.data === d).sort((a, b) => String(a.hora || '99').localeCompare(String(b.hora || '99')));
      const macros = evs.filter((e) => e.tipo !== 'balanco');
      const bal = evs.filter((e) => e.tipo === 'balanco' && e.pais === 'BR');
      // Balanços lá fora (desde 24/11/2026, pedido do dono: "no calendário também era pra ter os balanços lá fora"): as
      // companhias com BDR na B3, pelo calendário de resultados da Nasdaq (scripts/agenda.mjs), com o logo do BDR.
      const balUs = evs.filter((e) => e.tipo === 'balanco' && e.pais === 'US');
      if (n >= limite) return '';
      n += macros.length + (bal.length ? 1 : 0) + (balUs.length ? 1 : 0);
      const dd = dia(d);
      return `<div class="agenda-dia"><h4><span class="${d === P.hoje ? 'hoje' : ''}">${d === P.hoje ? 'Hoje' : cap(SEM_CURTA[dd.getDay()])}, ${dataDM(d)}</span></h4>
        ${macros.map((e) => `<div class="ag-item"><span class="ag-hora">${esc(e.hora || '—')}</span><span class="ag-pais ${e.pais === 'US' ? 'us' : ''}">${e.pais === 'US' ? 'EUA' : 'BR'}</span><span class="ag-tit">${e.destaque ? '<span class="estrela">★</span>' : ''}<span>${esc(e.titulo)}</span></span></div>`).join('')}
        ${bal.length ? `<div class="ag-item"><span class="ag-hora">Balanços</span><span class="ag-pais">3T26</span><span class="ag-tit" style="flex-wrap:wrap;gap:6px">${bal.slice(0, 8).map((e) => (e.ticker && LOGOS.has(e.ticker) ? `<a href="${EMP[e.ticker] ? linkAcao(e.ticker) : '#/acoes'}" title="${esc(e.titulo)}${/após/.test(e.hora || '') ? ' · após o fechamento' : ''}">${logo(e.ticker, 's')}</a>` : `<span class="chip">${esc(e.titulo)}</span>`)).join('')}${bal.length > 8 ? `<span class="chip">+${bal.length - 8}</span>` : ''}</span></div>` : ''}
        ${balUs.length ? `<div class="ag-item"><span class="ag-hora">Balanços</span><span class="ag-pais us">EUA</span><span class="ag-tit" style="flex-wrap:wrap;gap:6px">${balUs.slice(0, 8).map((e) => (e.ticker && EMP[e.ticker] && LOGOS.has(e.ticker) ? `<a href="${linkAcao(e.ticker)}" title="${esc(e.titulo)}${e.hora ? ` · ${esc(e.hora)} em Nova York` : ''}">${logo(e.ticker, 's')}</a>` : e.ticker && EMP[e.ticker] ? `<a class="chip" href="${linkAcao(e.ticker)}">${esc(e.titulo)}</a>` : `<span class="chip">${esc(e.titulo)}</span>`)).join('')}${balUs.length > 8 ? `<span class="chip">+${balUs.length - 8}</span>` : ''}</span></div>` : ''}
      </div>`;
    }).join('');
  }
  function cvmHtml(lista, n = 8) {
    const CAT = { 'Fato relevante': 'tag-fr', Comunicado: 'tag-cm', 'Aviso aos acionistas': 'tag-aa' };
    return `<ul class="noticias">${lista.slice(0, n).map((x) => `<li><a class="noticia" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${logo(x.t, 's')}<span><span class="n-tit">${esc(x.assunto || x.cat)}</span><span class="n-meta"><span class="tag ${CAT[x.cat] || 'tag-cm'}">${x.cat}</span><b>${esc(x.t)}</b><span>${dataBr(x.dt)}${x.h ? ` · ${x.h.replace(':', 'h')}` : ''}</span></span></span><span class="n-dir">${IC.ext}</span></a></li>`).join('')}</ul>`;
  }
  // Tudo o que saiu sobre a empresa numa lista só, em duas colunas que se equilibram. Em três cartões
  // lado a lado (posts, CVM e imprensa) o mais curto sobrava em branco, e quase sempre era o de posts.
  function noticiasDaAcao(e, t, posts) {
    const CAT = { 'Fato relevante': 'tag-fr', Comunicado: 'tag-cm', 'Aviso aos acionistas': 'tag-aa' };
    const itens = [
      ...posts.map((p) => ({ quando: p.data, tag: `<span class="tag tag-post">${p.tipo}</span>`, fonte: 'The Link Research', titulo: p.titulo, href: `#/post/${p.id}`, fora: false })),
      ...(e.cvm || []).map((x) => ({ quando: x.dt, tag: `<span class="tag ${CAT[x.cat] || 'tag-cm'}">${x.cat}</span>`, fonte: 'CVM', titulo: x.assunto || x.cat, href: x.link, fora: true })),
      // BDR: os comunicados da empresa à SEC (8-K pelo assunto, 6-K, balanços entregues), como os da CVM daqui.
      ...(e.secDocs || []).map((x) => ({ quando: x.dt, tag: `<span class="tag ${x.form === '8-K' && /Resultado/.test(x.titulo) ? 'tag-fr' : 'tag-cm'}">${esc(x.form)}</span>`, fonte: 'SEC', titulo: x.titulo, href: x.link, fora: true })),
      ...(e.imprensa || []).map((x) => ({ quando: x.em, tag: '', fonte: x.fonte || 'Imprensa', titulo: x.titulo, href: x.url, fora: true, relativo: true })),
    ].filter((x) => x.href && x.titulo).sort((a, b) => String(b.quando).localeCompare(String(a.quando))).slice(0, 12);
    if (!itens.length) return '<p class="mudo" style="padding:18px 22px;margin:0">Nada publicado sobre a empresa nas últimas semanas.</p>';
    return `<ul class="noticias noticias-2">${itens.map((x) => `<li><a class="noticia" href="${esc(x.href)}"${x.fora ? ' target="_blank" rel="noopener noreferrer"' : ''}>${logo(t, 's')}<span><span class="n-tit">${esc(x.titulo)}</span><span class="n-meta">${x.tag}<b>${esc(x.fonte)}</b><span>${x.relativo ? haQuanto(x.quando) : dataBr(x.quando)}</span></span></span><span class="n-dir">${x.fora ? IC.ext : IC.seta}</span></a></li>`).join('')}</ul>`;
  }
  function imprensaHtml(lista, n = 8) {
    return `<ul class="noticias">${lista.slice(0, n).map((x) => `<li><a class="noticia" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${logo(x.t, 's')}<span><span class="n-tit">${esc(x.titulo)}</span><span class="n-meta"><b>${esc(x.fonte || 'Imprensa')}</b><span>${haQuanto(x.em)}</span><span>· ${esc(x.t)}</span></span></span><span class="n-dir">${IC.ext}</span></a></li>`).join('')}</ul>`;
  }
  /*
   * Listas numa linha da grade, que estica todos os cartões até o mais alto: cada lista fica só com
   * os itens que cabem, para nenhum cartão sobrar em branco embaixo. Com vizinho de altura própria
   * (post, mapa, tabela) a altura é a dele; só listas na linha, a da mais curta inteira. Refeito do
   * zero quando a largura muda (o texto quebra diferente) e depois das fontes; numa coluna só
   * (celular) vai tudo. Dia da agenda que fica sem item some junto.
   */
  function encaixar(cards, { seletor = 'li', minimo = 3 } = {}) {
    cards = cards.filter(Boolean);
    if (!cards.length) return () => {};
    const grade = cards[0].parentElement;
    const listas = cards.map((card) => ({ card, itens: [...card.querySelectorAll(seletor)] }));
    const comVizinho = [...grade.children].some((c) => !cards.includes(c));
    const mostrar = (l, n) => {
      l.itens.forEach((x, i) => { x.hidden = i >= n; });
      const ultimo = l.itens[Math.min(n, l.itens.length) - 1];
      if (ultimo?.classList.contains('sep')) ultimo.hidden = true;
      for (const d of l.card.querySelectorAll('.agenda-dia')) d.hidden = ![...d.querySelectorAll(seletor)].some((x) => !x.hidden);
    };
    const altura = (card) => card.getBoundingClientRect().height;
    const ajustar = () => {
      listas.forEach((l) => { l.card.classList.remove('curto'); mostrar(l, l.itens.length); });
      if (getComputedStyle(grade).gridTemplateColumns.split(' ').length < 2) return;
      listas.forEach((l) => mostrar(l, 0));
      let alvo = altura(cards[0]);
      if (!comVizinho) {
        alvo = Infinity;
        for (const l of listas) { mostrar(l, l.itens.length); alvo = Math.min(alvo, altura(l.card)); mostrar(l, 0); }
      }
      for (const l of listas) {
        let n = 0;
        while (n < l.itens.length) {
          mostrar(l, n + 1);
          if (n + 1 > minimo && altura(l.card) > alvo + 1) { mostrar(l, n); break; }
          n += 1;
        }
        // Lista que não enche nem inteira (setor de poucas empresas): o cartão fica na altura dela em
        // vez de esticar com branco dentro. Lista cortada continua esticada: sobra menos de um item.
        if (n < l.itens.length) continue;
        l.card.classList.add('curto');
        l.card.classList.toggle('curto', altura(l.card) < alvo - 60);
      }
    };
    ajustar();
    document.fonts?.ready?.then(() => requestAnimationFrame(ajustar));
    if (!('ResizeObserver' in window)) return () => {};
    let largura = grade.clientWidth;
    let fila = null;
    const ro = new ResizeObserver(() => {
      if (Math.abs(grade.clientWidth - largura) < 2) return;
      largura = grade.clientWidth;
      cancelAnimationFrame(fila);
      fila = requestAnimationFrame(ajustar);
    });
    ro.observe(grade);
    return () => { ro.disconnect(); cancelAnimationFrame(fila); };
  }
  function alvoBarra(preco, alvo) {
    if (!fin(preco) || !fin(alvo)) return '';
    const lo = Math.min(preco, alvo) * 0.9; const hi = Math.max(preco, alvo) * 1.06;
    const x = (v) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
    return `<div class="alvo-barra"><span class="tr"></span><span class="fx" style="left:${x(Math.min(preco, alvo))};width:calc(${x(Math.max(preco, alvo))} - ${x(Math.min(preco, alvo))})${alvo < preco ? ';background:linear-gradient(90deg,var(--baixa-viva),var(--tinta-4))' : ''}"></span><span class="pt" style="left:${x(preco)}" title="Hoje ${brl(preco)}"></span><span class="pt alvo" style="left:${x(alvo)}" title="Alvo ${brl(alvo)}"></span></div>`;
  }
  function cardIdeia(e) {
    const g = e.guia;
    return `<a class="card ideia" href="${linkAcao(e.t)}">
      <div class="ideia-topo">${empCel(e, '')}${recChip(g.rec)}</div>
      <div class="ideia-alvo"><span class="rotulo">Nosso preço-alvo</span><span class="rotulo" style="text-align:right">Potencial</span>
        <span class="valor">${brl(g.alvo)}</span><span class="pot ${g.potencial < 0 ? 'baixa' : ''}">${pct(g.potencial, 0, true)}</span>
        ${alvoBarra(e.preco, g.alvo)}</div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--tinta-3);margin-top:-6px"><span>Hoje ${brl(e.preco)}</span><span>Alvo de ${dataDM(g.alvoEm)}</span></div>
      <div class="ideia-sis">${e.v?.veredito ? chipV(e.v.veredito) : '<span class="chip">Sistema: fora da régua</span>'}<span>${esc(e.v?.explicacao?.titulo || '')}</span></div>
    </a>`;
  }
  const idEscolhidas = () => LISTA.filter((e) => e.guia?.rec === 'compra' && fin(e.guia?.potencial) && e.guia.potencial > 0.1 && e.guia.potencial < 0.9)
    .sort((a, b) => (b.v?.veredito === 'compra') - (a.v?.veredito === 'compra') || b.guia.potencial - a.guia.potencial);

  /*
   * Juros e inflação: o lugar da Selic e do IPCA desde que saíram da faixa do topo (pedido do dono,
   * 16/11/2026: a faixa é de cotação). Números do painel da BW (BCB e IBGE) e o Focus da semana.
   */
  function economiaHtml() {
    const M = P.mercado || {};
    const anoFocus = Number(String(M.focus?.datas?.hoje || P.dataPreco).slice(0, 4));
    const focus = (ind) => M.focus?.tabela?.find((l) => l.indicador === ind && l.ano === String(anoFocus))?.hoje;
    const mesRef = M.ipcaMesRef ? `${MESES_CURTOS[Number(M.ipcaMesRef.slice(5, 7)) - 1]}/${M.ipcaMesRef.slice(2, 4)}` : '';
    const tiles = [
      ['Selic', fin(M.selic) ? `${num(M.selic, 2)}%` : null, 'meta do Copom'],
      ['IPCA 12 meses', fin(M.ipca12) ? `${num(M.ipca12, 2)}%` : null, mesRef ? `até ${mesRef}` : 'IBGE'],
      ['IPCA do mês', fin(M.ipcaMes) ? `${num(M.ipcaMes, 2)}%` : null, mesRef || 'IBGE'],
      [`Focus: IPCA ${anoFocus}`, fin(focus('IPCA')) ? `${num(focus('IPCA'), 2)}%` : null, M.focus?.datas?.hoje ? `mediana de ${dataBr(M.focus.datas.hoje)}` : 'Banco Central'],
      [`Focus: Selic fim de ${anoFocus}`, fin(focus('Selic')) ? `${num(focus('Selic'), 2)}%` : null, 'mediana do mercado'],
    ].filter(([, v]) => v);
    if (!tiles.length) return '';
    return `<div class="home-eco">${tiles.map(([rot, v, sub]) => `<div class="card home-eco-item"><span class="home-eco-rot">${rot}</span><b>${v}</b><small>${esc(sub)}</small></div>`).join('')}</div>`;
  }

  /* ============================================================ MERCADO (início) */
  /*
   * Home (pedido do dono, 15/11/2026: "o cliente precisa entrar no site e já receber os gatilhos de
   * curiosidade para explorar; tem texto de forma exagerada, com pouca informação útil"). Referências:
   * TradeMap, Investidor10, Status Invest e Google Finance. Um bloco por função, título curto e sem
   * parágrafo de apresentação; nada repete a faixa de cotações do cabeçalho (Ibovespa, DI, dólar, Selic
   * e IPCA).
   * Segunda versão, no mesmo dia ("passa a informação, mas não é bonito nem chama atenção"; "uma parte
   * de notícias no começo, um quadrado só que muda de notícia"): a primeira tela é uma faixa escura,
   * continuação do cabeçalho, com as notícias num quadro que troca sozinho e o Ibovespa ao lado. Toda
   * notícia tem ilustração: a capa da abertura e do fechamento e, na manchete e no fato relevante, a
   * empresa citada com 3 meses de preço e o dia da notícia marcado no gráfico.
   */
  // Ações que o visitante abriu, só neste navegador (localStorage): voltam no topo da home.
  const VISTOS = 'prisma.vistos';
  const lerVistos = () => { try { return JSON.parse(localStorage.getItem(VISTOS) || '[]').filter((t) => EMP[t]); } catch (e) { return []; } };
  const marcarVisto = (t) => guardar(VISTOS, JSON.stringify([t, ...lerVistos().filter((x) => x !== t)].slice(0, 8)));
  // Seguir (16/11/2026): ações e carteiras seguidas, também só neste navegador. As ações seguidas abrem
  // a faixa do topo da home; alerta por e-mail fica para quando houver login (o botão Alerta avisa isso).
  const SEGUINDO = 'prisma.seguindo';
  const SEGUINDO_CART = 'prisma.seguindo.carteiras';
  const lerLista = (k) => { try { const x = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
  const lerSeguindo = () => lerLista(SEGUINDO).filter((t) => EMP[t]);
  const segue = (k, id) => lerLista(k).includes(id);
  const alternarSeguir = (k, id) => { const l = lerLista(k); const sim = !l.includes(id); guardar(k, JSON.stringify(sim ? [id, ...l].slice(0, 40) : l.filter((x) => x !== id))); return sim; };
  const botaoSeguir = (k, id, rot) => { const sim = segue(k, id); return `<button class="btn${sim ? ' on' : ''}" type="button" data-seguir="${k}" data-id="${esc(id)}" aria-pressed="${sim}">${IC.estrela}<span>${sim ? 'Seguindo' : rot}</span></button>`; };
  /*
   * Um trimestre que responde por mais de 60% do lucro de 12 meses (ou perde mais de 20% dele) faz o P/L
   * falar do trimestre, não da empresa: a regra do app (`distorcoes` no universo), aqui sobre os quatro
   * últimos trimestres do pacote. Quem cai nela sai das listas que ordenam por lucro: a Light, a Allied
   * (72% num trimestre) e a Vitru abriam o "menor P/L".
   */
  const lucroDistorcido = (e) => {
    const q = (e.tri || []).slice(-4).map((x) => x.lucro);
    if (q.length < 4 || !q.every(fin)) return false;
    const soma = q.reduce((a, b) => a + b, 0);
    return soma > 0 && q.some((x) => x / soma > 0.6 || x / soma < -0.2);
  };
  const ROTULO_REGUA = { pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' };
  const diasDepois = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  // Pela máxima de 52 semanas: o `risco.dd` é a queda desde a máxima da série inteira (a AMER3 dava -100%).
  const daMaxima52 = (e) => (e.risco?.max52 > 0 && fin(e.preco) ? e.preco / e.risco.max52 - 1 : null);
  // BDR entra no pacote desde 15/11/2026 (`tipo: 'bdr'`), mas listas e destaques da home são da bolsa daqui,
  // como o fechamento e a amplitude: a ROXO34 aparecia entre as maiores altas do pregão.
  const daBolsa = (e) => e.tipo !== 'bdr';
  const pilula = (v, c = 2) => `<span class="pil ${cls(v)}">${pct(v, c, true)}</span>`;
  // Altas e baixas entre as que giram mais de R$ 5 milhões por dia, a régua do fechamento; a terceira aba
  // é a contribuição de cada empresa para o Ibovespa no dia, em pontos.
  const MOVERS = {
    altas: { rot: 'Altas', linhas: () => LISTA.filter((e) => daBolsa(e) && fin(e.ret?.d1) && e.liq >= 5e6).sort((a, b) => b.ret.d1 - a.ret.d1).slice(0, 8).map(linhaMov).join(''), ord: 'd1', dir: -1 },
    baixas: { rot: 'Baixas', linhas: () => LISTA.filter((e) => daBolsa(e) && fin(e.ret?.d1) && e.liq >= 5e6).sort((a, b) => a.ret.d1 - b.ret.d1).slice(0, 8).map(linhaMov).join(''), ord: 'd1', dir: 1 },
    puxou: { rot: 'Quem puxou o índice', linhas: () => linhasPuxou(), ord: 'vm', dir: -1 },
  };

  const ICL = {
    historia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.2l2.8 1.8"/></svg>',
    etiqueta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1l8.9 8.9-8.1 8.1z"/><circle cx="8" cy="8" r="1.6"/></svg>',
    queda: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/></svg>',
    alvo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="13" r="7.5"/><circle cx="11" cy="13" r="3.5"/><path d="M11 13l8.5-8.5M15.5 4.5h4v4"/></svg>',
    voltar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  };
  /*
   * Listas da home: cada uma responde uma pergunta que faz abrir a empresa, com um ícone e uma barra por
   * linha (o tamanho do número contra o primeiro da lista). A da equipe fica com o assinante, como a
   * recomendação na página da ação; o desconto contra a história é público lá (a tabela de múltiplos da
   * Valuation), e o veredito do Sistema de valor continua do assinante.
   */
  const LISTAS_HOME = [
    { titulo: 'Maiores dividend yields', sub: 'Proventos de 12 meses sobre o preço', ord: 'dy', ic: IC.dividendos, cor: '--e4',
      lista: () => LISTA.filter((e) => daBolsa(e) && e.ind?.dy > 0).sort((a, b) => b.ind.dy - a.ind.dy), valor: (e) => `<b>${pct(e.ind.dy, 1)}</b>`, barra: (e) => e.ind.dy },
    { titulo: 'Abaixo da própria história', sub: 'Múltiplo de hoje contra a mediana de 5 anos', destino: '#/ideias', pe: 'Ver no Sistema de valor', ic: ICL.historia, cor: '--e1',
      lista: () => LISTA.filter((e) => daBolsa(e) && fin(e.v?.desconto) && e.v.desconto < 0 && ROTULO_REGUA[e.v.regua] && !(e.v.regua === 'pl' && lucroDistorcido(e))).sort((a, b) => a.v.desconto - b.v.desconto),
      valor: (e) => `<b class="alta">${pct(e.v.desconto, 0, true)}</b><small>no ${ROTULO_REGUA[e.v.regua]}</small>`, barra: (e) => -e.v.desconto },
    { titulo: 'Menores P/L', sub: 'Sem trimestre fora da curva no lucro', ord: 'pl', dir: 1, ic: ICL.etiqueta, cor: '--e2',
      lista: () => LISTA.filter((e) => daBolsa(e) && e.ind?.pl > 0 && !lucroDistorcido(e)).sort((a, b) => a.ind.pl - b.ind.pl), valor: (e) => `<b>${mult(e.ind.pl)}</b>`, barra: (e) => e.ind.pl },
    { titulo: 'Maiores altas em 12 meses', sub: 'Variação do preço, sem proventos', ord: 'a1', ic: IC.lucro, cor: '--alta-viva',
      lista: () => LISTA.filter((e) => daBolsa(e) && fin(e.ret?.a1)).sort((a, b) => b.ret.a1 - a.ret.a1), valor: (e) => `<b>${deltaS(e.ret.a1, 0)}</b>`, barra: (e) => e.ret.a1 },
    { titulo: 'Mais longe da máxima', sub: 'Preço de hoje contra a máxima de 52 semanas', ic: ICL.queda, cor: '--baixa-viva',
      lista: () => LISTA.filter((e) => daBolsa(e) && daMaxima52(e) < 0).sort((a, b) => daMaxima52(a) - daMaxima52(b)), valor: (e) => `<b>${deltaS(daMaxima52(e), 0)}</b>`, barra: (e) => -daMaxima52(e) },
    { titulo: 'Compra com mais potencial', sub: 'Recomendação e preço-alvo da equipe', destino: '#/ideias', pe: 'Todas as recomendações', pro: true, ic: ICL.alvo, cor: '--e5',
      lista: () => idEscolhidas().filter(daBolsa).sort((a, b) => b.guia.potencial - a.guia.potencial), valor: (e) => `<b class="alta">${pct(e.guia.potencial, 0, true)}</b><small>até o alvo</small>`, barra: (e) => e.guia.potencial },
  ];
  const linhaMov = (e) => `<a class="home-mov" href="${linkAcao(e.t)}">${empCel(e, 's')}<span class="home-mov-spark">${G.spark(ultimos(serieDe(e.t) || [], 22), { w: 72, h: 26, cor: css(e.ret?.d1 < 0 ? '--baixa-viva' : '--alta-viva') })}</span><span class="home-mov-num"><b>${brl(e.preco)}</b>${pilula(e.ret?.d1)}</span></a>`;
  const JANELAS_IBOV = { '1M': 1, '6M': 6, '1A': 12 };
  const NOME_JANELA = { '1M': '1 mês', '6M': '6 meses', '1A': '12 meses' };

  /* ------------------------------------------------------------ carrossel de notícias da home */
  /*
   * Empresa de uma manchete: o primeiro ticker escrito no título ou, sem ticker, a empresa marcada pela
   * coleta quando o nome dela aparece no título. A marcação da coleta é larga ("Inteligência climática
   * entra na estratégia de grandes eventos esportivos" vinha com CPLE3, e a manchete da Magazine Luiza e
   * da CSN, com BBAS3); na home a ilustração é da empresa, então ela tem de ser a da notícia.
   */
  const GENERICAS = new Set(['banco', 'brasil', 'brasileira', 'energia', 'eletrica', 'grupo', 'holding', 'participacoes', 'companhia', 'industria', 'industrias', 'servicos', 'saneamento', 'seguros', 'seguridade', 'financeira', 'investimentos', 'engenharia', 'transmissao', 'geracao', 'distribuicao', 'telecom', 'comunicacoes', 'alimentos', 'varejo', 'saude', 'educacao', 'construcao', 'incorporacao', 'imobiliaria', 'shopping', 'shoppings', 'logistica', 'transportes', 'mineracao', 'siderurgica', 'petroleo', 'papel', 'celulose', 'agricola', 'tecnologia', 'sistemas', 'locacao', 'veiculos', 'motores', 'maquinas', 'equipamentos', 'quimica', 'textil', 'calcados', 'bebidas', 'ambiental', 'nacional', 'central', 'geral', 'novo', 'nova', 'realty', 'capital', 'global', 'america', 'americanas']);
  function empresaDaManchete(x) {
    const citado = (String(x.titulo).match(/\b[A-Z]{4}\d{1,2}\b/g) || []).find((t) => EMP[t]);
    if (citado) return citado;
    const e = EMP[x.t];
    if (!e) return null;
    const titulo = ` ${norm(x.titulo).replace(/[^a-z0-9]+/g, ' ')} `;
    return norm(e.n).split(/[^a-z0-9]+/).some((w) => w.length >= 4 && !GENERICAS.has(w) && titulo.includes(` ${w} `)) ? x.t : null;
  }
  /*
   * A abertura e o fechamento da casa primeiro, depois até quatro manchetes de empresas diferentes e os
   * fatos relevantes, tudo dos últimos 4 dias. A frente segue um ciclo pelo relógio de Brasília:
   * - do fechamento do pregão até as 7h do dia seguinte, o fechamento lidera (pedido do dono, 16/11/2026).
   *   O pacote da noite já traz a abertura do dia seguinte ("Agenda do dia", das 8h30), e ela tomava a
   *   frente às 18h20;
   * - das 7h ao meio-dia, o post mais novo da casa (no domingo, a abertura de segunda);
   * - do meio-dia até sair o fechamento do dia (sem pregão, até a meia-noite), as notícias de HOJE vão para
   *   a frente, na ordem em que já estavam; as dos dias anteriores continuam no fim (pedido do dono,
   *   18/11/2026: "depois de meio dia ... as notícias que surgem ao decorrer do dia ... na frente").
   */
  // As até quatro manchetes que viram notícia própria no quadro da home: a mais nova de cada empresa
  // citada no título, dos últimos 4 dias, com preço para a ilustração.
  function imprensaDaHome() {
    const corte = diasDepois(P.hoje, -4);
    const usadas = new Set();
    const out = [];
    for (const x of [...(P.imprensa || [])].sort((a, b) => String(b.em).localeCompare(String(a.em)))) {
      if (out.length >= 4) break;
      if (!x.url || !x.titulo || String(x.em).slice(0, 10) < corte) continue;
      const t = empresaDaManchete(x);
      if (!t || usadas.has(t) || !(serieDe(t) || []).some(fin)) continue;
      usadas.add(t);
      out.push({ ...x, t });
    }
    return out;
  }
  function slidesDaHome() {
    const corte = diasDepois(P.hoje, -4);
    const agora = agoraSp();
    const fechamentoDaNoite = FECH && ABER && `${ABER.data} ${ABER.hora}` > `${FECH.data} ${FECH.hora}`
      && (agora.dia === FECH.data || (agora.dia === diasDepois(FECH.data, 1) && agora.min < 7 * 60));
    const posts = fechamentoDaNoite ? [FECH, ABER] : [ABER, FECH].filter(Boolean).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));
    const imprensa = imprensaDaHome();
    const usadas = new Set(imprensa.map((x) => x.t));
    const cvm = [...P.cvm].sort((a, b) => String(b.dt).localeCompare(String(a.dt)))
      .filter((c) => c.cat === 'Fato relevante' && c.assunto && c.link && c.dt >= corte && EMP[c.t] && !usadas.has(c.t)).slice(0, 2);
    // Panorama (dia sem pregão na B3): o de hoje abre o quadro a qualquer hora, porque é o texto da casa sobre o
    // dia; o de antes (o do feriado ou do fim de semana, já com pregão) vai depois da abertura e do fechamento.
    const panoHoje = PANO && PANO.data === agora.dia ? [{ tipo: 'post', p: PANO }] : [];
    const panoAntes = PANO && PANO.data !== agora.dia && PANO.data >= corte ? [{ tipo: 'post', p: PANO }] : [];
    const casa = [...posts.map((p) => ({ tipo: 'post', p })), ...panoAntes];
    const noticias = [...imprensa.map((x) => ({ tipo: 'imprensa', x, dia: diaSp(x.em) })), ...cvm.map((x) => ({ tipo: 'cvm', x, dia: x.dt }))];
    const tarde = agora.min >= 12 * 60 && FECH?.data !== agora.dia;
    if (!tarde) return [...panoHoje, ...casa, ...noticias];
    const deHoje = (s) => s.dia === agora.dia;
    return [...panoHoje, ...noticias.filter(deHoje), ...casa, ...noticias.filter((s) => !deHoje(s))];
  }
  // Dia de Brasília de um instante ISO: a manchete vem em UTC, e depois das 21h o dia em UTC já é o seguinte.
  function diaSp(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    const p = Object.fromEntries(SP.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  }
  const semQuebra = (s) => s.replace(/R\$ /g, 'R$\u00a0').replace(/ (pontos|pts|bp)\b/g, '\u00a0$1');
  const quandoCurto = (iso, hora) => { const d = dia(iso); return `${cap(SEM_CURTA[d.getDay()])}, ${d.getDate()} ${MES_C[d.getMonth()]}${hora ? ` · ${hora}` : ''}`; };
  const dadosChips = (e) => [
    fin(e.ret?.a1) ? `<span class="hn-dado"><small>12 meses</small>${deltaS(e.ret.a1, 0)}</span>` : '',
    e.ind?.pl > 0 ? `<span class="hn-dado"><small>P/L</small><b>${mult(e.ind.pl)}</b></span>` : '',
    e.ind?.dy > 0 ? `<span class="hn-dado"><small>DY</small><b>${pct(e.ind.dy, 1)}</b></span>` : '',
    fin(e.vm) ? `<span class="hn-dado"><small>Valor de mercado</small><b>${grande(e.vm)}</b></span>` : '',
  ].join('');
  function slideHtml(s, i, n, usadas) {
    const fora = ' target="_blank" rel="noopener noreferrer"';
    let arte; let meta; let titulo; let href; let corpo; let pe; let alvo = '';
    if (s.tipo === 'post') {
      const p = s.p;
      href = `#/post/${p.id}`;
      arte = capaFoto(p, usadas, { alto: true });
      meta = `<span class="hn-fonte">The Link Research</span><span>${quandoCurto(p.data, p.hora)}</span>`;
      titulo = p.titulo;
      corpo = `<p class="hn-dek">${semQuebra(esc(p.linhaFina))}</p>`;
      pe = `<a class="hn-cta" href="${href}">Ler ${p.tipo === 'Abertura' ? 'a abertura' : p.tipo === 'Panorama' ? 'o panorama' : 'o fechamento'} ${IC.seta}</a>`;
    } else {
      const x = s.x;
      const cvm = s.tipo === 'cvm';
      const quando = cvm ? x.dt : String(x.em).slice(0, 10);
      href = cvm ? x.link : x.url;
      alvo = fora;
      arte = capaNoticia({ t: x.t, data: quando, rotulo: cvm ? 'FATO RELEVANTE' : 'NA IMPRENSA', cvm }, { alto: true });
      meta = cvm ? `<span class="hn-fonte">Comunicado à CVM</span><span>${quandoCurto(x.dt)}</span>` : `<span class="hn-fonte">${esc(x.fonte || 'Imprensa')}</span><span>${haQuanto(x.em)}</span>`;
      titulo = cvm ? x.assunto : x.titulo;
      corpo = `<div class="hn-dados">${dadosChips(EMP[x.t])}</div>`;
      pe = `<a class="hn-cta" href="${esc(href)}"${fora}>${cvm ? 'Ver o documento' : 'Ler a matéria'} ${IC.ext}</a><a class="hn-cta2" href="${linkAcao(x.t)}">Ver ${esc(x.t)} ${IC.seta}</a>`;
    }
    return `<article class="hn-slide${i ? '' : ' on'}" role="group" aria-roledescription="slide" aria-label="${i + 1} de ${n}"${i ? ' aria-hidden="true" inert' : ''}>
      <a class="hn-arte" href="${esc(href)}"${alvo} tabindex="-1" aria-hidden="true">${arte}</a>
      <div class="hn-txt"><div class="hn-meta">${meta}</div><h3 class="hn-tit"><a href="${esc(href)}"${alvo}>${semQuebra(esc(titulo))}</a></h3>${corpo}<div class="hn-pe">${pe}</div></div>
    </article>`;
  }
  function carrosselHtml(slides) {
    const n = slides.length;
    return `<div class="hf-card hf-noticias" id="hf-noticias" role="region" aria-roledescription="carrossel" aria-label="Notícias">
      <div class="hn-palco">${(() => { const usadas = new Set(); return slides.map((s, i) => slideHtml(s, i, n, usadas)).join(''); })()}</div>
      ${n > 1 ? `<div class="hn-prog">${slides.map((s, i) => `<button type="button" data-ir="${i}" aria-label="Notícia ${i + 1} de ${n}"${i ? '' : ' class="on" aria-current="true"'}><i></i></button>`).join('')}</div>
      <div class="hn-nav"><button type="button" data-passo="-1" aria-label="Notícia anterior">${ICL.voltar}</button><span class="hn-cont"><b>1</b> / ${n}</span><button type="button" data-passo="1" aria-label="Próxima notícia">${IC.seta}</button></div>` : ''}
    </div>`;
  }
  /*
   * Troca sozinha: quem marca o tempo é a animação da barra da notícia aberta (o fim dela passa para a
   * próxima), então pausar a animação pausa o carrossel. Pausa com o ponteiro em cima, com o foco dentro,
   * com a aba escondida e com o quadro fora da tela; quem pede menos movimento troca só pelos botões.
   */
  function ligarCarrossel(raiz) {
    const slides = raiz ? [...raiz.querySelectorAll('.hn-slide')] : [];
    const botoes = raiz ? [...raiz.querySelectorAll('.hn-prog button')] : [];
    const n = slides.length;
    if (n < 2) return () => {};
    const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const contador = raiz.querySelector('.hn-cont b');
    let atual = 0;
    let arrastou = false;
    const pausas = new Set(calmo ? ['calmo'] : []);
    const pausar = (motivo, sim) => { if (sim) pausas.add(motivo); else pausas.delete(motivo); raiz.classList.toggle('pausado', pausas.size > 0); };
    pausar('calmo', calmo);
    const ir = (i) => {
      atual = (i + n) % n;
      slides.forEach((s, k) => {
        const on = k === atual;
        s.classList.toggle('on', on);
        s.toggleAttribute('inert', !on);
        if (on) s.removeAttribute('aria-hidden'); else s.setAttribute('aria-hidden', 'true');
      });
      botoes.forEach((b, k) => { b.classList.remove('on'); b.removeAttribute('aria-current'); b.classList.toggle('feito', k < atual); });
      void botoes[atual].offsetWidth; // recomeça a barra do zero
      botoes[atual].classList.add('on');
      botoes[atual].setAttribute('aria-current', 'true');
      if (contador) contador.textContent = atual + 1;
    };
    raiz.addEventListener('animationend', (ev) => { if (ev.animationName === 'hn-enche' && ev.target.parentElement === botoes[atual]) ir(atual + 1); });
    // Clique depois de arrastar não abre o link que estava embaixo do dedo.
    raiz.addEventListener('click', (ev) => {
      if (arrastou) { arrastou = false; ev.preventDefault(); ev.stopPropagation(); return; }
      const b = ev.target.closest('[data-ir]');
      if (b) { ir(Number(b.dataset.ir)); return; }
      const p = ev.target.closest('[data-passo]');
      if (p) ir(atual + Number(p.dataset.passo));
    }, true);
    raiz.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); ir(atual + (ev.key === 'ArrowRight' ? 1 : -1)); }
    });
    const palco = raiz.querySelector('.hn-palco');
    let x0 = null; let y0 = 0;
    palco.addEventListener('pointerdown', (ev) => { arrastou = false; x0 = ev.clientX; y0 = ev.clientY; if (ev.pointerType !== 'mouse') pausar('toque', true); });
    const soltar = (ev) => {
      if (x0 === null) return;
      const dx = ev.clientX - x0; const dy = ev.clientY - y0;
      x0 = null;
      pausar('toque', false);
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.3) { arrastou = true; ir(atual + (dx < 0 ? 1 : -1)); }
    };
    palco.addEventListener('pointerup', soltar);
    palco.addEventListener('pointercancel', () => { x0 = null; pausar('toque', false); });
    palco.addEventListener('dragstart', (ev) => ev.preventDefault());
    if (matchMedia('(hover: hover)').matches) {
      raiz.addEventListener('mouseenter', () => pausar('mouse', true));
      raiz.addEventListener('mouseleave', () => pausar('mouse', false));
    }
    raiz.addEventListener('focusin', () => pausar('foco', true));
    raiz.addEventListener('focusout', (ev) => { if (!raiz.contains(ev.relatedTarget)) pausar('foco', false); });
    const aba = () => pausar('aba', document.hidden);
    document.addEventListener('visibilitychange', aba);
    let io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(([r]) => pausar('fora', !r.isIntersecting), { threshold: 0.35 });
      io.observe(raiz);
    }
    return () => { document.removeEventListener('visibilitychange', aba); io?.disconnect(); };
  }

  /*
   * Mapa do Ibovespa: uma empresa por bloco. As classes do mesmo emissor (PETR3 e PETR4, BBDC3 e BBDC4)
   * somam o peso e o bloco leva o papel de maior peso, com a variação dele, que é a mesma do resto do
   * site; o balão mostra as duas classes. Duas Petrobras lado a lado gastavam 13% do mapa contando a
   * mesma empresa duas vezes.
   */
  function empresasDoIbov() {
    const m = new Map();
    for (const x of M.ibov || []) {
      if (!fin(x.peso)) continue;
      const k = x.t.slice(0, 4);
      const g = m.get(k) || { classes: [], peso: 0 };
      g.classes.push(x);
      g.peso += x.peso;
      m.set(k, g);
    }
    return [...m.values()].map((g) => { g.classes.sort((a, b) => b.peso - a.peso); const r = g.classes[0]; return { ...g, t: r.t, n: r.n, s: r.s }; });
  }
  // O mapa da home é o do Ibovespa ou, no lugar dele, o do S&P 500 ou o do Nasdaq-100 (research/mapas.js; desde
  // 20/11/2026, pedido do dono: "substituir pelo do ibov, apertando um botão"). Sem o arquivo dos mapas dos EUA,
  // a lista vem vazia e o cartão fica só com o do Ibovespa, sem o seletor.
  const SUB_MAPA_IBOV = '';
  const mapasEua = () => (VIEWS.mapa?.ligar && window.PrismaMapas?.INDICES) || {};
  // A cor de cada período tem o seu limite: ±3% num dia é muito, num ano é nada.
  const PERIODOS_MAPA = {
    d1: { rot: 'Dia', nome: 'no dia', lim: 0.03 },
    s1: { rot: 'Semana', nome: 'em 5 pregões', lim: 0.06 },
    m1: { rot: 'Mês', nome: 'em 1 mês', lim: 0.1 },
    ytd: { rot: 'Ano', nome: 'no ano', lim: 0.3 },
  };
  function retornoNoPeriodo(t, p, d1) {
    if (p === 'd1') return fin(d1) ? d1 : EMP[t]?.ret?.d1 ?? null;
    if (p === 's1') { const s = serieDe(t) || []; const n = s.length; return n > 5 && fin(s[n - 1]) && s[n - 6] > 0 ? s[n - 1] / s[n - 6] - 1 : null; }
    const v = EMP[t]?.ret?.[p];
    return fin(v) ? v : null;
  }
  // A mesma régua do servidor: o mês começa no último pregão até um mês antes; o ano, no último de dezembro.
  function ibovNoPeriodo(p) {
    if (p === 'd1') return M.ibovD1;
    const s = M.ibovSerie || [];
    const n = s.length;
    if (n < 6) return null;
    const fim = s[n - 1];
    let ini = null;
    if (p === 's1') ini = s[n - 6];
    else if (p === 'm1') { const d = new Date(`${fim[0]}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); const c = d.toISOString().slice(0, 10); ini = [...s].reverse().find((x) => x[0] <= c); }
    else ini = [...s].reverse().find((x) => x[0] < `${fim[0].slice(0, 4)}-01-01`);
    return ini && ini[1] > 0 ? fim[1] / ini[1] - 1 : null;
  }
  // Contribuição em pontos: peso no índice vezes a variação do papel vezes o fechamento anterior do
  // índice. Somada, bate com a variação do Ibovespa (13/11/2026: 1.133,6 contra 1.134,2 pontos).
  const nivelAnterior = () => (fin(M.ibovNivel) && fin(M.ibovD1) ? M.ibovNivel / (1 + M.ibovD1) : null);
  const pontosDe = (g, ant) => g.classes.reduce((a, x) => a + (fin(x.d1) ? (x.peso / 100) * x.d1 * ant : 0), 0);
  const pontos = (v) => `${v > 0.5 ? '+' : v < -0.5 ? '-' : ''}${num(Math.abs(v), 0)} pts`;
  function quemPuxou() {
    const ant = nivelAnterior();
    if (!fin(ant)) return [];
    const cs = empresasDoIbov().map((g) => ({ ...g, pts: pontosDe(g, ant), d1: g.classes[0].d1 })).filter((c) => fin(c.pts)).sort((a, b) => b.pts - a.pts);
    const pos = cs.filter((c) => c.pts > 0);
    const neg = cs.filter((c) => c.pts < 0).reverse();
    let np = Math.min(4, pos.length); let nn = Math.min(4, neg.length);
    while (np + nn < 8 && (np < pos.length || nn < neg.length)) { if (np < pos.length) np += 1; else nn += 1; }
    return [...pos.slice(0, np), ...neg.slice(0, nn).reverse()];
  }
  function linhasPuxou() {
    const cs = quemPuxou();
    const max = Math.max(...cs.map((c) => Math.abs(c.pts)), 1);
    return cs.map((c) => {
      const w = (Math.abs(c.pts) / max) * 50;
      const outras = c.classes.length > 1 ? ` title="${c.classes.map((x) => `${x.t} ${pct(x.d1, 2, true)}`).join(', ')}"` : '';
      return `<a class="home-mov home-puxa" href="${linkAcao(c.t)}"${outras}>${empCel(EMP[c.t] || { t: c.t, n: c.n }, 's')}<span class="hp-div" aria-hidden="true"><i class="${c.pts < 0 ? 'neg' : 'pos'}" style="${c.pts < 0 ? 'right' : 'left'}:50%;width:${w.toFixed(1)}%"></i></span><span class="home-mov-num"><b class="${cls(c.pts)}">${pontos(c.pts)}</b><small>${pct(c.d1, 2, true)} · peso ${num(c.peso, 1)}%</small></span></a>`;
    }).join('');
  }
  const dicaMapa = (g, v, p, pts) => {
    const e = EMP[g.t];
    return `<div class="tmd-cab">${LOGOS.has(g.t) ? `<img src="${logoSrc(g.t)}" alt="">` : ''}<span><b>${esc(g.t)}</b><small>${esc(e?.n || g.n || '')}</small></span></div>
      <div class="tmd-lin"><span>Variação ${PERIODOS_MAPA[p].nome}</span>${deltaS(v, 2)}</div>
      ${p === 'd1' && g.classes.length > 1 ? g.classes.slice(1).map((x) => `<div class="tmd-lin"><span>${esc(x.t)} no dia</span>${deltaS(x.d1, 2)}</div>`).join('') : ''}
      ${fin(pts) ? `<div class="tmd-lin"><span>No Ibovespa</span><b class="${cls(pts)}">${pontos(pts)}</b></div>` : ''}
      <div class="tmd-lin"><span>Peso no índice</span><b>${num(g.peso, 2)}%</b></div>
      ${fin(e?.preco) ? `<div class="tmd-lin"><span>Preço</span><b>${brl(e.preco)}</b></div>` : ''}`;
  };
  function gruposDoMapa(p) {
    const lim = PERIODOS_MAPA[p].lim;
    const ant = nivelAnterior();
    const setores = new Map();
    for (const g of empresasDoIbov()) {
      const v = retornoNoPeriodo(g.t, p, g.classes[0].d1);
      const pts = p === 'd1' && fin(ant) ? pontosDe(g, ant) : null;
      const nome = nomeSetor(g.s || 'Outros');
      const st = setores.get(nome) || { itens: [], soma: 0, peso: 0 };
      st.itens.push({ id: g.t, valor: g.peso, cor: G.corVariacao(v, lim), rotulo: g.t, sub: fin(v) ? pct(v, 1, true) : '', href: EMP[g.t] ? linkAcao(g.t) : '#/acoes', titulo: `${g.n} ${pct(v, 2, true)} ${PERIODOS_MAPA[p].nome}`, logo: LOGOS.has(g.t) ? logoSrc(g.t) : null, dica: dicaMapa(g, v, p, pts) });
      // Variação do setor ponderada pelo peso no índice; no dia, classe a classe.
      if (p === 'd1') for (const x of g.classes) { if (fin(x.d1)) { st.soma += x.d1 * x.peso; st.peso += x.peso; } }
      else if (fin(v)) { st.soma += v * g.peso; st.peso += g.peso; }
      setores.set(nome, st);
    }
    return [...setores.entries()].map(([nome, st]) => ({ nome, itens: st.itens, sub: st.peso ? deltaS(st.soma / st.peso, 1) : '' }));
  }
  const legendaMapa = (p) => {
    const l = PERIODOS_MAPA[p].lim;
    return `<span>${pct(-l, 0)}</span>${[-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1].map((k) => `<i style="background:${G.corVariacao(k * l, l)}"></i>`).join('')}<span>+${pct(l, 0)}</span>`;
  };

  /*
   * Calendário da home: proventos a pagar e agenda na mesma linha de lista, em ordem de data e com o dia
   * em destaque na primeira linha de cada data. As duas listas têm a mesma altura de linha, então o
   * encaixe as deixa do mesmo tamanho sem vão: com a agenda em blocos por dia, uma semana de poucos
   * eventos abria buracos entre os dias. Provento da mesma empresa no mesmo dia (dividendo e JCP) é uma
   * linha só, com o yield somado.
   */
  function proventosAPagar(ate) {
    const m = new Map();
    for (const p of P.proventos) {
      if (!p.pagamento || p.pagamento < P.hoje || p.pagamento > ate || !EMP[p.t] || !fin(p.dy)) continue;
      const k = `${p.t}|${p.pagamento}`;
      const x = m.get(k) || { t: p.t, pagamento: p.pagamento, valor: 0, dy: 0, tipos: new Set() };
      x.valor += fin(p.valor) ? p.valor : 0;
      x.dy += p.dy;
      x.tipos.add(/JRS|JCP/.test(p.tipo) ? 'JCP' : 'dividendo');
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => a.pagamento.localeCompare(b.pagamento) || b.dy - a.dy);
  }
  const diaTile = (iso, mostra) => (mostra ? `<span class="hp-data${iso === P.hoje ? ' hoje' : ''}"><b>${Number(iso.slice(8, 10))}</b><small>${MES_C[Number(iso.slice(5, 7)) - 1]}</small></span>` : '<span class="hp-data vazio" aria-hidden="true"></span>');
  function linhasDoCalendario(itens, data, linha) {
    let anterior = null;
    return itens.map((x) => { const d = data(x); const html = linha(x, diaTile(d, d !== anterior)); anterior = d; return html; }).join('');
  }
  function agendaDaHome(ate) {
    const evs = P.agenda.filter((e) => e.data >= P.hoje && e.data <= ate && (e.tipo !== 'balanco' || e.pais === 'BR' || (e.pais === 'US' && e.ticker && EMP[e.ticker])))
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.hora || '99').localeCompare(String(b.hora || '99')));
    return linhasDoCalendario(evs, (e) => e.data, (e, tile) => {
      if (e.tipo === 'balanco') {
        const emp = e.ticker && EMP[e.ticker];
        // Lá fora (BDR): "EUA" e a hora de Nova York (antes da abertura ou após o fechamento de lá).
        const us = e.pais === 'US';
        const corpo = `${tile}${e.ticker ? logo(e.ticker, 's') : '<span class="logo s"></span>'}<span class="hc-txt"><b>${esc(e.titulo)}</b><small>${esc(e.ticker || '')}${e.ticker ? ' · ' : ''}${us ? 'EUA · ' : ''}resultado${e.periodo ? ` do ${esc(e.periodo)}` : ''}</small></span><span class="hc-dir">${us ? esc(e.hora || '') : /após/.test(e.hora || '') ? 'após o pregão' : ''}</span>`;
        return `<li>${emp ? `<a href="${linkAcao(e.ticker)}">${corpo}</a>` : `<div>${corpo}</div>`}</li>`;
      }
      const us = e.pais === 'US';
      return `<li><div>${tile}<span class="hc-pais${us ? ' us' : ''}">${us ? 'EUA' : 'BR'}</span><span class="hc-txt"><b>${e.destaque ? '<span class="estrela">★</span> ' : ''}${esc(e.titulo)}</b><small>${e.tipo === 'banco-central' ? 'Banco central' : 'Indicador'}</small></span><span class="hc-dir">${esc(e.hora || '')}</span></div></li>`;
    });
  }

  const Mercado = {
    titulo: () => 'Mercado',
    estado: { ibov: '6M', mov: 'altas', mapa: 'd1', mapaDe: 'ibov' },
    html() {
      const st = Mercado.estado;
      if (!MOVERS[st.mov]) st.mov = 'altas';
      if (!mapasEua()[st.mapaDe]) st.mapaDe = 'ibov';
      const mapaEua = mapasEua()[st.mapaDe] || null;
      const seguidos = lerSeguindo();
      const vistos = lerVistos().filter((t) => !seguidos.includes(t)).slice(0, Math.max(0, 8 - seguidos.length));
      const slides = slidesDaHome();
      const amp = M.amplitude || {};
      const total = (amp.altas || 0) + (amp.baixas || 0) + (amp.estaveis || 0);
      // Termômetro embaixo do Ibovespa: só as altas e baixas do dia. "Desde o recorde" e "em tendência de
      // alta" saíram (pedido do dono, 16/11/2026: um ou outro, senão é informação demais no cartão).
      const fAltas = total ? amp.altas / total : null;
      const fBaixas = total ? amp.baixas / total : null;
      const leituraAmp = !total ? '' : fAltas >= 0.6 ? ['a', 'Alta espalhada'] : fBaixas >= 0.6 ? ['b', 'Queda espalhada'] : ['', 'Dia dividido'];
      const ate = diasDepois(P.hoje, 14);
      const provs = proventosAPagar(ate);
      const agenda = agendaDaHome(ate);
      const cardLista = (l) => {
        const itens = l.lista().slice(0, 5);
        const escala = Math.max(...itens.map((e) => Math.abs(l.barra(e)) || 0)) || 1;
        const corpo = `<ol class="home-rank hl-rank">${itens.map((e, i) => `<li><a href="${linkAcao(e.t)}"><span class="home-rank-n">${i + 1}</span>${empCel(e, 's')}<span class="hl-barra" aria-hidden="true"><i style="width:${Math.max(6, (Math.abs(l.barra(e)) / escala) * 100).toFixed(0)}%"></i></span><span class="home-rank-v">${l.valor(e)}</span></a></li>`).join('')}</ol>`;
        const pe = `<a class="mais home-pe" href="${l.destino || '#/acoes'}"${l.ord ? ` data-ord="${l.ord}" data-dir="${l.dir ?? -1}"` : ''}>${l.pe || 'Ver a lista completa'} ${IC.seta}</a>`;
        return `<div class="card home-lista" style="--c:var(${l.cor})"><div class="card-cab"><span class="hl-ic" aria-hidden="true">${l.ic}</span><div class="hl-tit"><h3 class="card-titulo">${l.titulo}</h3><p class="card-sub">${l.sub}</p></div></div>${l.pro ? pro(corpo, l.titulo, 'A recomendação e o preço-alvo da equipe ficam com os assinantes.') : corpo}${pe}</div>`;
      };
      const secao = (sobre, titulo, link) => `<div class="secao-cab"><div><p class="sobre">${sobre}</p><h2 class="titulo-secao">${titulo}</h2></div>${link || ''}</div>`;
      // Estante de relatórios (research/estante.js), logo depois da faixa escura: se faltar ou falhar, a home segue sem ela.
      const estante = (() => { try { return window.PrismaEstante?.html ? window.PrismaEstante.html(P, { esc, IC, agora: agoraSp(), setores: !!VIEWS.setores }) : ''; } catch (err) { console.warn('Estante de relatórios:', err); return ''; } })();
      return `<section class="home-faixa"><div class="wrap">
          ${seguidos.length || vistos.length ? `<div class="hf-vistos">${seguidos.length ? '<span>Seguindo</span>' : ''}${[...seguidos, ...(vistos.length ? ['|'] : []), ...vistos].map((t) => { if (t === '|') return `<span${seguidos.length ? ' class="hf-sep"' : ''}>Vistos por você</span>`; const e = EMP[t]; return `<a class="hf-visto" href="${linkAcao(t)}">${logo(t, 's')}<b>${esc(t)}</b><span class="tn" data-vp="${esc(t)}">${brl(e.preco)}</span><span data-vds="${esc(t)}">${deltaS(e.ret?.d1, 2)}</span></a>`; }).join('')}</div>` : ''}
          <div class="hf-grade${slides.length ? '' : ' so-ibov'}">
            ${slides.length ? carrosselHtml(slides) : ''}
            <div class="hf-card hf-ibov">
              <div class="hi-cab">
                <div class="hi-num"><span class="hi-rot">Ibovespa</span>
                  <div class="hi-valor"><span class="tn" data-vp="IBOV">${num(M.ibovNivel, 0)}</span><span class="hi-pill ${cls(M.ibovD1)}" data-vpill="IBOV">${delta(M.ibovD1, 2)}</span></div>
                  <div class="hi-ctx"><span id="home-ibov-ctx"></span><a class="hi-mais" href="#/ibovespa">Desde 1995 e o P/L ${IC.seta}</a></div></div>
                <div class="seg" id="home-ibov-jan">${Object.keys(JANELAS_IBOV).map((f) => `<button type="button" data-f="${f}"${f === st.ibov ? ' class="on"' : ''}>${f}</button>`).join('')}</div>
              </div>
              <div class="grafico" id="home-ibov-g"></div>
              ${total ? `<div class="hi-termo">
              ${total ? `<div class="ht-bloco">
                <div class="ht-cab"><span class="ht-rot">Altas e baixas do dia</span><span class="ht-leitura ${leituraAmp[0]}">${leituraAmp[1]}</span></div>
                <div class="hi-amp-barra" role="img" aria-label="${amp.altas} ações subiram, ${amp.estaveis} ficaram estáveis e ${amp.baixas} caíram">${[['a', amp.altas], ['e', amp.estaveis], ['b', amp.baixas]].filter(([, v]) => v > 0).map(([c, v]) => `<i class="${c}" style="flex:${v}"></i>`).join('')}</div>
                <div class="hi-amp-txt"><span><i class="a"></i><b>${amp.altas}</b> subiram</span><span><i class="e"></i><b>${amp.estaveis}</b> estáveis</span><span><i class="b"></i><b>${amp.baixas}</b> caíram</span></div>
                <span class="ht-nota">Entre as ${total} ações mais negociadas da bolsa, sem BDRs.</span>
              </div>` : ''}
              </div>` : ''}
            </div>
          </div>
        </div></section>
        ${estante}
        <div class="wrap home">
          <section class="home-pregao">
            <div class="card home-mapa encher">
              <div class="card-cab"><div><h3 class="card-titulo" id="mapa-titulo">${mapaEua ? esc(mapaEua.titulo) : 'Mapa do Ibovespa'}</h3><p class="card-sub" id="mapa-sub">${mapaEua ? 'Carregando as cotações…' : SUB_MAPA_IBOV}</p></div>
                <div class="home-mapa-seg">${Object.keys(mapasEua()).length ? `<div class="seg" id="mapa-de" role="group" aria-label="Índice do mapa">${[['ibov', 'Ibovespa'], ...Object.entries(mapasEua()).map(([k, x]) => [k, x.rot])].map(([k, rot]) => `<button type="button" data-m="${k}"${k === st.mapaDe ? ' class="on"' : ''}>${esc(rot)}</button>`).join('')}</div>` : ''}
                  <div class="seg" id="mapa-per"${mapaEua ? ' hidden' : ''}>${Object.entries(PERIODOS_MAPA).map(([k, x]) => `<button type="button" data-p="${k}"${k === st.mapa ? ' class="on"' : ''}>${x.rot}</button>`).join('')}</div></div></div>
              <div class="card-corpo"><div class="treemap" id="mapa"></div>
                <div class="home-mapa-pe"><div class="legenda-cor" id="mapa-leg"></div><span class="home-mapa-ibov" id="mapa-ibov"></span><a class="home-mapa-mais" id="mapa-mais" href="#/mapa/${mapaEua ? st.mapaDe : 'sp500'}"${mapaEua ? '' : ' hidden'}>Abrir a página do mapa ${IC.seta}</a></div></div>
            </div>
            <div class="card home-movers">
              <div class="card-cab"><div><h3 class="card-titulo">Destaques do pregão</h3><p class="card-sub">Ações que giram mais de R$ 5 milhões por dia</p></div></div>
              <div class="seg home-mov-abas" id="home-mov-abas">${Object.entries(MOVERS).map(([k, m]) => `<button type="button" data-m="${k}"${k === st.mov ? ' class="on"' : ''}>${m.rot}</button>`).join('')}</div>
              ${Object.entries(MOVERS).map(([k, m]) => `<div class="home-mov-lista" data-lista="${k}"${k === st.mov ? '' : ' hidden'}>${m.linhas()}</div>`).join('')}
              <a class="mais home-pe" href="#/acoes" id="home-mov-mais">Todas as ações ${IC.seta}</a>
            </div>
          </section>

          <section class="secao">
            ${secao('Explorar', 'Listas da bolsa', `<a class="mais" href="#/acoes">Busca avançada ${IC.seta}</a>`)}
            <div class="grade g-3" id="home-listas">${LISTAS_HOME.map(cardLista).join('')}<div class="card home-lista hl-larga" id="home-alugadas" style="--c:var(--e3)" hidden><div class="card-cab"><span class="hl-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15l-4-4M20 16H5l4 4"/></svg></span><div class="hl-tit"><h3 class="card-titulo">Mais alugadas</h3><p class="card-sub" id="home-alugadas-sub">Fatia das ações em circulação emprestada no banco de títulos da B3</p></div></div><ol class="home-rank hl-rank" id="home-alugadas-ol"></ol><a class="mais home-pe" href="#/alugadas">Ver o ranking completo ${IC.seta}</a></div></div>
          </section>

          <section class="secao">
            ${secao('Economia', 'Juros e inflação', '')}
            ${economiaHtml()}
          </section>

          <section class="secao">
            ${secao('Calendário', 'Proventos e agenda', `<a class="mais" href="#/noticias">Agenda da semana ${IC.seta}</a>`)}
            <div class="grade g-2 home-semana">
              <div class="card encaixe" id="home-prov"><div class="card-cab"><div><h3 class="card-titulo">Proventos a pagar</h3><p class="card-sub">Nos próximos 14 dias, com o yield de cada um</p></div></div>
                ${provs.length ? `<ol class="home-cal">${linhasDoCalendario(provs, (p) => p.pagamento, (p, tile) => `<li><a href="${linkAcao(p.t)}">${tile}${logo(p.t, 's')}<span class="hc-txt"><b>${esc(p.t)}</b><small>${esc(EMP[p.t].n)}</small></span><span class="hc-dir"><b>${pct(p.dy, 2)}</b><small>${brl(p.valor, 2)} · ${[...p.tipos].sort().reverse().join(' e ')}</small></span></a></li>`)}</ol>` : '<p class="mudo home-vazio">Nenhum pagamento declarado para os próximos 14 dias.</p>'}</div>
              <div class="card encaixe" id="home-agenda"><div class="card-cab"><div><h3 class="card-titulo">Agenda</h3><p class="card-sub">Indicadores, bancos centrais e balanços</p></div></div>
                ${agenda ? `<ol class="home-cal">${agenda}</ol>` : '<p class="mudo home-vazio">Nada na agenda dos próximos 14 dias.</p>'}</div>
            </div>
          </section>

          <section class="secao">
            ${secao('The Link Research', 'Carteiras da casa', `<a class="mais" href="#/carteiras">Ver carteiras ${IC.seta}</a>`)}
            <div class="grade g-3">${P.carteiras.map((c) => { const b = Object.values(c.bench)[0]; return `<a class="card cart-card" href="#/carteira/${c.id}" style="--c:${c.cor}"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cart-nome"><i style="background:${c.cor}"></i>${esc(c.nome)}</span><span class="chip">desde ${dataBr(c.desde)}</span></div><div class="cart-ret ${cls(c.acumulado)}">${pct(c.acumulado, 1, true)}</div><div class="cart-vs">${b ? `${esc(b.nome)} no período: <b class="${cls(b.a[b.a.length - 1])}">${pct(b.a[b.a.length - 1], 1, true)}</b>` : ''}</div>${G.spark(c.pontos.map((p) => p[1]), { w: 380, h: 64, cor: c.cor })}</a>`; }).join('')}</div>
          </section>

          <section class="secao home-cta">
            <div><span class="home-cta-sobre">Para assinantes</span><b>O research completo da The Link Research</b><span>Recomendação e preço-alvo para ${COM_REC} ações, os relatórios da equipe e o Sistema de valor para a bolsa inteira. No ${NOME_DO_TOPO}, as carteiras recomendadas, o modo Trader, a sala ao vivo e o Desafio de opções.</span></div>
            <a class="btn btn-claro btn-g" href="#/planos">Assinar a partir de R$ ${reais(precoNoPeriodo('investidor', 'anual').porMes)} por mês</a>
          </section>
        </div>`;
    },
    montar() {
      const st = Mercado.estado;
      // Mais alugadas (18/11/2026, pedido do dono): o ranking chega depois do resto; sem ele o quadro fica escondido.
      baixarRankingAluguel().then((r) => {
        const el = $('#home-alugadas');
        const itens = (r?.linhas || []).filter((x) => EMP[x.t]).slice(0, 5);
        if (!el || !itens.length) return;
        const escala = itens[0].pct || 1;
        $('#home-alugadas-ol').innerHTML = itens.map((x, i) => `<li><a href="${linkAcao(x.t)}"><span class="home-rank-n">${i + 1}</span>${empCel(EMP[x.t], 's')}<span class="hl-barra" aria-hidden="true"><i style="width:${Math.max(6, (x.pct / escala) * 100).toFixed(0)}%"></i></span><span class="home-rank-v"><b>${pct(x.pct, 1)}</b><small>do free float</small></span></a></li>`).join('');
        $('#home-alugadas-sub').textContent = `Fatia das ações em circulação emprestada no banco de títulos da B3, no pregão de ${dataBr(r.d).slice(0, 5)}`;
        el.hidden = false;
      });
      aoSair(ligarCarrossel($('#hf-noticias')));
      // Ibovespa na janela escolhida, com a variação dela ao lado do número.
      let pararIbov = null;
      aoSair(() => pararIbov?.());
      const gIbov = $('#home-ibov-g');
      const corIbov = getComputedStyle(gIbov).getPropertyValue('--hf-linha').trim() || css('--cobalto');
      const desenharIbov = () => {
        const serie = M.ibovSerie || [];
        if (serie.length < 2) return;
        const fimData = serie[serie.length - 1][0];
        const d = new Date(`${fimData}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - JANELAS_IBOV[st.ibov]);
        const corte = d.toISOString().slice(0, 10);
        const j = serie.filter((x) => x[0] >= corte);
        const vari = j.length > 1 ? j[j.length - 1][1] / j[0][1] - 1 : null;
        $('#home-ibov-ctx').innerHTML = fin(vari) ? `${deltaS(vari, 1)} em ${NOME_JANELA[st.ibov]}` : '';
        pararIbov?.();
        pararIbov = G.linha(gIbov, { datas: j.map((x) => x[0]), series: [{ nome: 'Ibovespa', cor: corIbov, valores: j.map((x) => x[1]), area: true, areaOpacidade: 0.32, largura: 2.2 }], altura: 'encher', alturaMin: 70 /* Plataforma: o gráfico encolhe para o quadro do Ibovespa não esticar a faixa */, animar: true, fmtY: (x) => `${num(x / 1000, 0)} mil`, fmtDica: (x) => num(x, 0) });
      };
      desenharIbov();
      $('#home-ibov-jan').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; st.ibov = b.dataset.f; $$('#home-ibov-jan button').forEach((x) => x.classList.toggle('on', x === b)); desenharIbov(); });
      // Abas dos destaques: altas, baixas e as maiores do índice; "Todas as ações" abre a lista na mesma ordem.
      const mais = $('#home-mov-mais');
      const ajustarMais = () => { const m = MOVERS[st.mov]; mais.dataset.ord = m.ord; mais.dataset.dir = m.dir; };
      ajustarMais();
      $('#home-mov-abas').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-m]'); if (!b) return;
        st.mov = b.dataset.m;
        $$('#home-mov-abas button').forEach((x) => x.classList.toggle('on', x === b));
        $$('.home-mov-lista').forEach((x) => { x.hidden = x.dataset.lista !== st.mov; });
        ajustarMais();
      });
      // Link de lista leva a busca avançada já ordenada pela mesma coluna.
      $('.home').addEventListener('click', (ev) => {
        const a = ev.target.closest('a[data-ord]'); if (!a) return;
        Object.assign(Acoes.estado, { ord: a.dataset.ord, dir: Number(a.dataset.dir) || -1, setor: '', busca: '' });
      });
      // Mapa: o do Ibovespa no período escolhido, refeito do zero com a legenda e a variação do índice no mesmo
      // período, ou, no lugar dele, o do S&P 500 ou do Nasdaq-100 (só o dia). Cada troca desliga o anterior antes
      // de ligar o novo: o dos EUA tem um laço de cotação (VIEWS.mapa.ligar) que não passa pela limpeza do
      // roteador, e a base dele pode chegar depois de a pessoa já ter voltado ao Ibovespa. Enquanto ninguém
      // escolhe um índice de lá, a home não pede nada dos mapas dos EUA.
      let pararMapa = null;
      aoSair(() => pararMapa?.());
      const pintarMapa = () => {
        pararMapa?.();
        pararMapa = null;
        const def = mapasEua()[st.mapaDe] || null;
        $('#mapa-per').hidden = !!def;
        $('#mapa-mais').hidden = !def;
        $('#mapa-titulo').textContent = def ? def.titulo : 'Mapa do Ibovespa';
        // No cartão da home, só as maiores empresas, até onde todo quadrado mostra o nome (pedidos do dono, 22/11/2026:
        // "remova as que tenha pouco peso", "o nome de todos os quadrados", e "o mesmo se aplica ao ibov"); o subtítulo
        // diz quantas. A página do mapa dos EUA tem todas.
        let frase = def ? 'Carregando as cotações…' : SUB_MAPA_IBOV; let nota = '';
        const sub = () => { $('#mapa-sub').textContent = `${frase}${nota}`; };
        const aoDesenhar = ({ mostrados, total }) => { nota = ''; sub(); };
        sub();
        if (!def) {
          pararMapa = G.mapa($('#mapa'), gruposDoMapa(st.mapa), { legivel: true, aoDesenhar });
          $('#mapa-leg').innerHTML = legendaMapa(st.mapa);
          const vi = ibovNoPeriodo(st.mapa);
          $('#mapa-ibov').innerHTML = fin(vi) ? `Ibovespa ${deltaS(vi, 2)} ${PERIODOS_MAPA[st.mapa].nome}` : '';
          return;
        }
        $('#mapa-mais').setAttribute('href', `#/mapa/${st.mapaDe}`);
        $('#mapa-leg').innerHTML = VIEWS.mapa.legenda();
        $('#mapa-ibov').innerHTML = '';
        $('#mapa').innerHTML = '<p class="mudo me-espera">Carregando o mapa…</p>';
        pararMapa = VIEWS.mapa.ligar($('#mapa'), st.mapaDe, {
          legivel: true,
          aoDesenhar,
          aoFalhar() { $('#mapa').innerHTML = '<p class="mudo me-espera">O mapa não carregou. Tente de novo em instantes.</p>'; frase = 'Sem cotação no momento'; nota = ''; sub(); },
          aoPintar({ cot, resumo, frase: f }) {
            frase = f; sub();
            const vi = cot?.indice?.[1];
            $('#mapa-ibov').innerHTML = fin(vi) ? `${esc(def.rot)} ${deltaS(vi, 2)} no dia` : fin(resumo.media) ? `Média do mapa ${deltaS(resumo.media, 2)} no dia` : '';
          },
        });
      };
      pintarMapa();
      $('#mapa-per').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-p]'); if (!b) return; st.mapa = b.dataset.p; $$('#mapa-per button').forEach((x) => x.classList.toggle('on', x === b)); pintarMapa(); });
      $('#mapa-de')?.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-m]'); if (!b || b.dataset.m === st.mapaDe) return; st.mapaDe = b.dataset.m; $$('#mapa-de button').forEach((x) => x.classList.toggle('on', x === b)); pintarMapa(); });
      // Proventos e agenda na mesma altura: cada um mostra os itens que cabem na altura do mais curto.
      aoSair(encaixar([$('#home-prov'), $('#home-agenda')], { seletor: 'li', minimo: 4 }));
    },
  };

  /* ============================================================ PÁGINA DA AÇÃO */
  /*
   * Lente "Valor": o múltiplo da régua contra a mediana dos últimos 5 anos. `mt` é a série mês a mês: a do
   * pacote do dia e, quando o arquivo de balanços chega, a longa (sem os buracos do pacote), a mesma do
   * gráfico e da tabela de múltiplos, para os três números da página baterem.
   */
  function lenteDeValor(e, mt) {
    const v = e.v || {};
    const ind = e.ind || {};
    let reg = { pl: 'pl', pvp: 'pvp', evEbitda: 'evEbitda' }[v.regua] || 'pl';
    // BDR em prejuízo (sem P/L), como Moderna e CrowdStrike: a régua é o P/VP.
    if (e.tipo === 'bdr' && !v.regua && !(ind.pl > 0) && ind.pvp > 0) reg = 'pvp';
    const serie = (mt?.[reg] || []).filter((x) => fin(x) && x > 0 && x < 200);
    const atualR = { pl: ind.pl, pvp: ind.pvp, evEbitda: ind.evEbitda }[reg];
    const medR = serie.length ? [...serie].sort((a, b) => a - b)[Math.floor(serie.length / 2)] : null;
    const descR = fin(atualR) && fin(medR) && atualR > 0 ? atualR / medR - 1 : null;
    // BDR sem a série de 5 anos (20-F só anual, múltiplo que não fechou com hoje): fica o múltiplo de hoje e,
    // no texto, o P/L do consenso lá fora. Sem as duas barras lado a lado (16/11/2026): o de hoje é sobre o
    // lucro contábil, o do consenso sobre o dos analistas (em geral sem itens não recorrentes), e a diferença
    // parecia o crescimento esperado.
    const soHoje = e.tipo === 'bdr' && !fin(descR) && atualR > 0;
    const plProj = e.projLaFora?.ntm?.pl ?? e.projLaFora?.anos?.[0]?.pl;
    return {
      id: 'valor', titulo: 'Valor', ic: IC.valor,
      estado: soHoje ? ['Sem histórico', 'e-meio'] : !fin(descR) ? ['Sem base', 'e-meio'] : descR <= -0.15 ? ['Barata', 'e-bom'] : descR <= 0.1 ? ['Justa', 'e-meio'] : ['Cara', 'e-ruim'],
      vis: serie.length ? G.regua({ min: Math.min(...serie), max: Math.max(...serie), mediana: medR, atual: atualR, fmt: (x) => `${nf(x >= 10 ? 0 : 1).format(x)}x` })
        : soHoje ? '<p class="mudo" style="font-size:12.5px;text-align:center">Sem a série de 5 anos para comparar.</p>' : '',
      num: fin(descR) ? pct(descR, 0, true) : soHoje ? mult(atualR, reg === 'pvp' ? 2 : 1) : '—', numSub: soHoje ? `${{ pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' }[reg]} hoje, sem a série de 5 anos` : 'contra a mediana de 5 anos',
      txt: soHoje && reg === 'pl' && plProj > 0 ? `Pelo consenso lá fora, ${mult(plProj)} sobre o lucro esperado ${e.projLaFora?.ntm ? `nos 12 meses até ${mesAno(`${e.projLaFora.ntm.ate}-01`)}` : `para ${paraAnoFiscal(e.projLaFora.anos[0].fim)}`}.`
        : fin(atualR) ? `${{ pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' }[reg]} de ${mult(atualR)} hoje${fin(medR) ? `; mediana de ${mult(medR)} desde ${mt?.d?.[0]?.slice(0, 4) || ''}` : ''}.` : 'Sem múltiplo comparável.',
    };
  }
  /*
   * BDR (pedido do dono, 16/11/2026: "os BDRs tão praticamente sem dados"): o consenso dos analistas da
   * ação lá fora (Zacks, publicado pela Nasdaq) entra no lugar do Sistema de valor, que só cobre as ações
   * daqui; sem recomendação da equipe, o cartão dela sai em vez de ficar em branco.
   * Conferido na NVIDIA (16/11/2026, "confira isso em nvidia"): o ano fiscal que não fecha em dezembro vai
   * pelo mês em que termina (o "2027" dela vai de fev/26 a jan/27 e tinha P/L acima do dos 12 meses até
   * jul/27); os 12 meses são os quatro trimestres ainda não divulgados; ano depois do segundo só com 5
   * estimativas ou mais (o jan/30 tinha 3 e era a barra em destaque); e o P/L dos últimos 12 meses saiu do
   * lado: é sobre o lucro contábil (o da NVIDIA dá US$ 8,00 por ação em 12 meses; o dos analistas, 6,90), e o
   * consenso usa o dos analistas, em geral sem itens não recorrentes (na CrowdStrike, perto do contábil).
   */
  /*
   * P/L do consenso com o preço de agora da ação lá fora (pedido do dono, 04/12/2026: "usar o dólar e o preço ao
   * vivo"). O lucro esperado está em dólar, e o preço do Yahoo também: o câmbio sai da conta. O pacote da noite traz
   * o P/L com o fechamento do BDR; aqui ele é refeito com o último preço de lá, se esse preço estiver a menos de 30%
   * do que o pacote usou (desdobramento que o consenso ainda não tem muda a escala).
   */
  async function plComPrecoDeFora(e) {
    const pj = e?.projLaFora;
    if (!pj || !e.us || !(pj.preco > 0)) return;
    const q = await cotacaoDeFora(e.us);
    const preco = q?.velas?.length ? q.velas[q.velas.length - 1].c : null;
    if (!(preco > 0) || Math.abs(preco / pj.preco - 1) > 0.3) return;
    const eps = { ...(pj.ntm ? { ntm: pj.ntm.eps } : {}), ...Object.fromEntries((pj.anos || []).map((x) => [x.fim, x.eps])) };
    $$('[data-plf]').forEach((el) => { const v = eps[el.dataset.plf]; if (v > 0) el.textContent = mult(preco / v); });
  }
  function consensoBdrHtml(e, g) {
    const pj = e.projLaFora;
    const pe = `<div class="painel-pe">${g?.rec || e.guiaV ? '' : 'Sem recomendação da equipe para este BDR. '}${pj ? `Consenso Zacks lido na Nasdaq em ${dataBr(pj.em)}, sobre a ação lá fora (${esc(e.us || '')}). O lucro é o dos analistas, em geral sem itens não recorrentes, e nem sempre bate com o contábil do P/L de hoje.` : ''}</div>`;
    if (!pj) return `<div class="card painel"><div class="painel-rot"><span>Consenso lá fora</span></div><h3>Sem consenso publicado</h3><p>Os analistas que cobrem ${esc(e.us || e.n)} lá fora não têm projeção publicada.</p>${pe}</div>`;
    const anos = (pj.anos || []).filter((x) => fin(x.eps)).filter((x, i) => i < 2 || (x.n ?? 0) >= 5).slice(0, 4);
    const cresc = anos.length >= 2 && anos[0].eps > 0 ? anos[1].eps / anos[0].eps - 1 : null;
    const ntm = pj.ntm;
    const plProj = ntm?.pl ?? anos[0]?.pl;
    const dez = !anos.length || anos[0].fim.slice(5, 7) === '12';
    const porAno = dez ? 'por exercício' : 'por ano fiscal';
    const quando = ntm ? `nos 12 meses até ${mesAno(`${ntm.ate}-01`)}` : `para ${paraAnoFiscal(anos[0].fim)}`;
    plComPrecoDeFora(e);
    return `<div class="card painel cons-card">
      <div class="painel-rot"><span>Consenso lá fora</span>${ntm?.n || anos[0]?.n ? `<span class="chip">${ntm?.n || anos[0].n} estimativas</span>` : ''}</div>
      ${fin(plProj) || !fin(ntm?.eps ?? anos[0]?.eps) ? `<div class="cons-num"><b data-plf="${ntm ? 'ntm' : anos[0]?.fim}">${mult(plProj)}</b><span>P/L sobre o lucro esperado ${quando}</span></div>`
        : `<div class="cons-num"><b>US$ ${nf(2).format(ntm?.eps ?? anos[0].eps)}</b><span>Lucro por ação esperado ${quando}: os analistas esperam prejuízo, e sem lucro não há P/L</span></div>`}
      ${anos.length ? `<div class="cons-vis"><div class="cons-rot">Lucro por ação esperado, ${porAno}${dez ? '' : ` (termina em ${MESES[Number(anos[0].fim.slice(5, 7)) - 1]})`}</div>${G.miniBarras(anos.map((x) => x.eps), { w: 360, h: 110, cor: css('--cobalto'), todos: true, rotulos: anos.map((x) => anoFiscal(x.fim)), fmt: (x) => `US$ ${nf(2).format(x)}` })}</div>` : ''}
      ${fin(cresc) ? `<p>De US$ ${nf(2).format(anos[0].eps)} ${dez ? `no exercício de ${anos[0].fim.slice(0, 4)}` : `no ano fiscal de ${mesAno(`${inicioFiscal(anos[0].fim)}-01`)} a ${mesAno(`${anos[0].fim}-01`)}`} para US$ ${nf(2).format(anos[1].eps)} no seguinte (${pct(cresc, 0, true)}).</p>` : ''}
      ${anos.some((x) => fin(x.pl)) ? `<div class="cons-pl"><span class="cons-rot">P/L com o preço de hoje, ${porAno}</span><div>${anos.filter((x) => fin(x.pl)).map((x) => `<span class="chip"><b>${anoFiscal(x.fim)}</b> <span data-plf="${x.fim}">${mult(x.pl)}</span></span>`).join('')}</div></div>` : ''}
      ${pe}
    </div>`;
  }
  const qtdGrande = (v) => (!fin(v) ? '—' : v >= 1e9 ? `${nf(2).format(v / 1e9)} bilhões` : v >= 1e6 ? `${nf(1).format(v / 1e6)} milhões` : nf(0).format(v));
  const tituloProprio = (s) => String(s || '').toLowerCase().replace(/(^|[\s,.\-/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const PAISES = { Brazil: 'Brasil', 'United Kingdom': 'Reino Unido', Netherlands: 'Holanda', Ireland: 'Irlanda', Switzerland: 'Suíça', Canada: 'Canadá', Germany: 'Alemanha', France: 'França', Denmark: 'Dinamarca', Japan: 'Japão', 'Cayman Islands': 'Ilhas Cayman', Bermuda: 'Bermudas', Luxembourg: 'Luxemburgo', 'Korea, Republic of': 'Coreia do Sul', Spain: 'Espanha', Italy: 'Itália', Belgium: 'Bélgica', Sweden: 'Suécia', Norway: 'Noruega', Finland: 'Finlândia', Australia: 'Austrália', 'South Africa': 'África do Sul', Mexico: 'México', Argentina: 'Argentina', Chile: 'Chile', Uruguay: 'Uruguai', Singapore: 'Singapura', 'Hong Kong': 'Hong Kong', China: 'China', Taiwan: 'Taiwan', Israel: 'Israel', India: 'Índia', 'Virgin Islands, British': 'Ilhas Virgens Britânicas' };
  const sedeTxt = (x) => (!x?.cidade ? '—' : x.exterior ? `${tituloProprio(x.cidade)} (${PAISES[x.estado] || x.estado || ''})` : `${tituloProprio(x.cidade)}, ${x.estado} (Estados Unidos)`);
  const fimExercicioTxt = (x) => (/^\d{4}$/.test(String(x || '')) ? `${Number(x.slice(2))} de ${MESES[Number(x.slice(0, 2)) - 1]}` : '—');
  const paridadeTxt = (p) => (!fin(p) ? '—' : p >= 1 ? `1 ação = ${nf(p % 1 ? 2 : 0).format(p)} ${p === 1 ? 'BDR' : 'BDRs'}` : `1 BDR = ${nf(1 / p % 1 ? 2 : 0).format(1 / p)} ações`);
  const lenteHtml = (l) => `<div class="card lente" data-lente="${l.id}"><div class="lente-cab"><span class="lente-ic">${l.ic}</span><h4>${l.titulo}</h4><span class="estado ${l.estado[1]}">${l.estado[0]}</span></div><div class="lente-vis">${l.vis}</div><div class="lente-num"><b>${l.num}</b><span>${l.numSub}</span></div><p class="lente-txt">${l.txt}</p></div>`;
  /** As linhas da tabela "Múltiplos e indicadores": hoje, mediana de 5 anos (da série `mt`) e a diferença. */
  /*
   * O que o traço queria dizer, quando dá para saber (pedido do dono, 16/11/2026: "o que ficou sem número"):
   * prejuízo no P/L, EBITDA negativo no EV/EBITDA, patrimônio negativo no P/VP e no ROE (recompras e
   * dividendos acima do lucro acumulado, como McDonald's e Booking).
   */
  const semMultiplo = (ind, k) => (k === 'P/L' && ind?.lucro12m < 0 ? 'prejuízo' : k === 'EV/EBITDA' && ind?.ebitda12m < 0 ? 'EBITDA negativo' : (k === 'P/VP' || k === 'ROE') && ind?.pln ? 'PL negativo' : null);
  const multOuMotivo = (ind, k, v, c = 1) => (fin(v) ? mult(v, c) : semMultiplo(ind, k) ? `<span class="mudo">${semMultiplo(ind, k)}</span>` : '—');
  function multLinhasHtml(e, mt, { semMediana = false } = {}) {
    if (semMediana) return [['P/L', e.ind?.pl], ['P/VP', e.ind?.pvp], ['EV/EBITDA', e.ind?.evEbitda]].filter(([, a]) => fin(a)).map(([k, a]) => `<tr><td><b>${k}</b></td><td class="num">${mult(a, k === 'P/VP' ? 2 : 1)}</td></tr>`).join('');
    const ind = e.ind || {};
    // Mediana só com um ano de meses na série: três pontos (o EV/EBITDA da Chevron) não são os 5 anos.
    const medianaDe = (arr) => { const s = (arr || []).filter((x) => fin(x) && x > 0 && x < 200).sort((a, b) => a - b); return s.length >= 12 ? s[Math.floor(s.length / 2)] : null; };
    return [['P/L', ind.pl, medianaDe(mt?.pl)], ['P/VP', ind.pvp, medianaDe(mt?.pvp)], ['EV/EBITDA', ind.evEbitda, medianaDe(mt?.evEbitda)]]
      // EV/EBITDA não se aplica à financeira (banco, seguradora, credenciadora): a linha sai.
      .filter(([k, a, m]) => !(e.fin && k === 'EV/EBITDA') && (e.tipo !== 'bdr' || fin(a) || fin(m)))
      .map(([k, a, m]) => `<tr data-mk="${{ 'P/L': 'pl', 'P/VP': 'pvp', 'EV/EBITDA': 'evEbitda' }[k]}"><td><b>${k}</b>${IC.evo}</td><td class="num">${multOuMotivo(ind, k, a, k === 'P/VP' ? 2 : 1)}</td>${fin(m) ? `<td class="num mudo">${mult(m, k === 'P/VP' ? 2 : 1)}</td><td class="num ${cls(fin(a) && a > 0 ? m - a : null)}">${fin(a) && a > 0 ? pct(a / m - 1, 0, true) : ''}</td>` : '<td class="num mudo" colspan="2">sem histórico</td>'}</tr>`).join('');
  }
  /** Os últimos `anos` anos de uma série mês a mês ({ d, pl, pvp, evEbitda, ... }): do primeiro mês depois do corte. */
  function janelaDoMt(mt, anos) {
    const ult = mt.d[mt.d.length - 1];
    const corte = `${Number(ult.slice(0, 4)) - anos}${ult.slice(4)}`;
    const i0 = Math.max(0, mt.d.findIndex((x) => x > corte));
    const out = { i0 };
    for (const [k, arr] of Object.entries(mt)) if (Array.isArray(arr)) out[k] = arr.slice(i0);
    return out;
  }
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesAno = (iso) => `${MESES_CURTOS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
  // Ano fiscal lá fora: pelo mês em que termina quando não é dezembro (o "2027" da NVIDIA vai de fev/26 a jan/27).
  const anoFiscal = (fim) => (fim.slice(5, 7) === '12' ? fim.slice(0, 4) : mesAno(`${fim}-01`));
  const paraAnoFiscal = (fim) => (fim.slice(5, 7) === '12' ? fim.slice(0, 4) : `o ano fiscal até ${mesAno(`${fim}-01`)}`);
  const inicioFiscal = (fim) => { const [a, m] = fim.split('-').map(Number); return m === 12 ? `${a}-01` : `${a - 1}-${String(m + 1).padStart(2, '0')}`; };
  const juntarE = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join('; ')} e ${xs[xs.length - 1]}`);

  function lentesDe(e) {
    const v = e.v || {};
    const ind = e.ind || {};
    const out = [];
    // Valor: régua do múltiplo nos últimos 5 anos
    out.push(lenteDeValor(e, e.mt));
    // Lucro: oito trimestres (o BDR, pelos trimestres da companhia lá fora convertidos ao câmbio do dia)
    const tri = e.tri || [];
    const tl = e.triLaFora;
    const t3 = v.trimestre || (tl ? { lucroVar: tl.lucroVar, sinal: tl.sinal, periodo: tl.base === 'trimestre' ? trim(tl.fim) : `exercício de ${tl.fim.slice(0, 4)}` } : null);
    const lucroVar = t3?.lucroVar;
    const qUlt = [...tri].reverse().find((q) => fin(q.lucro));
    const aUlt = [...(e.lucroAnos || [])].reverse().find((a) => fin(a.lucro));
    const ultLucro = qUlt ? { lucro: qUlt.lucro, rot: `do ${trim(qUlt.fim)}` } : aUlt ? { lucro: aUlt.lucro, rot: `de ${aUlt.fim.slice(0, 4)}` } : null;
    // BDR só com o anual: o exercício no prejuízo e os 12 meses mais novos no lucro (a Aura, antes de ganhar os trimestres da CVM).
    const voltou = e.tipo === 'bdr' && !v.trimestre && tl?.sinal === 'prejuizo' && ind.lucro12m > 0 && e.base?.fim > tl.fim;
    out.push({
      id: 'lucro', titulo: 'Lucro', ic: IC.lucro,
      estado: voltou ? ['Voltou ao lucro', 'e-bom'] : t3?.sinal === 'prejuizo' ? ['Prejuízo', 'e-ruim'] : !fin(lucroVar) ? ['Sem comparação', 'e-meio'] : lucroVar >= 0.05 ? ['Crescendo', 'e-bom'] : lucroVar <= -0.05 ? ['Caindo', 'e-ruim'] : ['Estável', 'e-meio'],
      vis: tri.some((q) => fin(q.lucro)) ? G.miniBarras(tri.map((q) => (fin(q.lucro) ? q.lucro / 1e6 : null)), { cor: css('--e4'), rotulos: tri.map((q) => trim(q.fim)), fmt: (x) => (Math.abs(x) >= 1000 ? `${nf(1).format(x / 1000)} bi` : `${nf(0).format(x)} mi`) })
        // BDR de quem só entrega o anual (20-F): os exercícios, ao câmbio do dia.
        : (e.lucroAnos || []).length >= 2 ? G.miniBarras(e.lucroAnos.map((a) => (fin(a.lucro) ? a.lucro / 1e6 : null)), { cor: css('--e4'), rotulos: e.lucroAnos.map((a) => a.fim.slice(0, 4)), fmt: (x) => (Math.abs(x) >= 1000 ? `${nf(1).format(x / 1000)} bi` : `${nf(0).format(x)} mi`) }) : '',
      // Sem a variação (prejuízo nos dois períodos), o resultado do último trimestre ou exercício.
      num: voltou ? 'virou' : fin(lucroVar) ? pct(lucroVar, 0, true) : t3?.sinal === 'virouLucro' ? 'virou' : ultLucro ? grande(ultLucro.lucro) : '—',
      numSub: voltou ? `nos 12 meses até ${dataBr(e.base.fim)}, depois do prejuízo de ${tl.fim.slice(0, 4)}` : !fin(lucroVar) && t3?.sinal !== 'virouLucro' && ultLucro ? `resultado ${ultLucro.rot}` : t3 ? `no ${t3.periodo}, sobre um ano antes` : '',
      txt: fin(ind.lucro12m) ? `Lucro de ${grande(ind.lucro12m)} em 12 meses${fin(ind.mLiq) ? `; margem líquida de ${pct(ind.mLiq)}` : ''}.` : 'Sem demonstração recente.',
    });
    // Dividendos (o BDR: o que a B3 pagou ao BDR em 12 meses, já sem o imposto retido lá fora)
    const dy = ind.dy; const anos = e.dyAno || [];
    const bdrB3 = e.tipo === 'bdr' && e.provB3;
    const prox = (e.provFut || []).filter((p) => p.pagamento && p.pagamento >= P.hoje).sort((a, b) => a.pagamento.localeCompare(b.pagamento))[0];
    const pagos = bdrB3 && !anos.length ? (e.prov || []).slice(0, 8).reverse() : [];
    // BDR com o yield de 12 meses num pagamento só (StoneCo: R$ 11,85 em abril de 2026, 26,6%): não é yield recorrente.
    const umAno = new Date(Date.parse(`${P.hoje}T12:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
    const naJanela = bdrB3 ? (e.prov || []).filter((p) => p.dataCom > umAno && p.dataCom <= P.hoje) : [];
    const unico = naJanela.length === 1 && dy >= 0.05 ? naJanela[0] : null;
    out.push({
      id: 'dividendos', titulo: 'Dividendos', ic: IC.dividendos,
      estado: !fin(dy) ? ['Sem dado', 'e-meio'] : dy === 0 ? ['Sem dividendos', 'e-meio'] : unico ? ['Um pagamento', 'e-meio'] : dy >= 0.08 ? ['Alto', 'e-bom'] : dy >= 0.05 ? ['Bom', 'e-bom'] : dy >= 0.02 ? ['Moderado', 'e-meio'] : ['Baixo', 'e-meio'],
      vis: anos.length ? G.miniBarras(anos.map((x) => (fin(x.dy) ? x.dy * 100 : null)), { cor: css('--v-compra'), rotulos: anos.map((x) => String(x.ano).slice(2)), fmt: (x) => `${nf(1).format(x)}%` })
        : pagos.length >= 2 ? G.miniBarras(pagos.map((p) => p.valor), { cor: css('--v-compra'), rotulos: pagos.map((p) => `${MES_C[Number(p.dataCom.slice(5, 7)) - 1]}/${p.dataCom.slice(2, 4)}`), fmt: (x) => brl(x, x < 1 ? 3 : 2) })
        : dy === 0 ? `<p class="mudo" style="font-size:12.5px;text-align:center">Nenhum pagamento ${e.tipo === 'bdr' ? 'ao BDR ' : ''}nos últimos 12 meses.</p>`
        // Um pagamento só (StoneCo) não faz gráfico: o pagamento no lugar dele, sem vão no cartão.
        : pagos.length === 1 ? `<p class="mudo" style="font-size:12.5px;text-align:center">${brl(pagos[0].valor, pagos[0].valor < 1 ? 3 : 2)} por BDR, data-com em ${dataBr(pagos[0].dataCom)}.</p>` : '',
      num: pct(dy, 1), numSub: bdrB3 ? 'pagos ao BDR em 12 meses' : 'nos últimos 12 meses',
      txt: unico ? 'O yield de 12 meses vem de um pagamento só.' : prox ? `Próximo pagamento: ${brl(prox.valor, 4)} por ${e.tipo === 'bdr' ? 'BDR' : 'ação'} em ${dataBr(prox.pagamento)}.` : dy === 0 ? (anos.length || pagos.length >= 2 ? `Nenhum pagamento ${e.tipo === 'bdr' ? 'ao BDR ' : ''}nos últimos 12 meses.` : '') : fin(ind.payout) ? `Distribui ${pct(ind.payout, 0)} do lucro (payout).` : 'Sem pagamento anunciado.',
    });
    // Endividamento
    const dle = ind.dle;
    const dl = ind.dividaLiquida;
    // Sem EBITDA de 12 meses (o BDR cuja depreciação a SEC e a Nasdaq não fecham), fica o saldo: caixa ou dívida líquida.
    if (!e.fin && !fin(dle) && fin(dl)) {
      const ebitdaNeg = ind.ebitda12m < 0;
      out.push({
        id: 'divida', titulo: 'Endividamento', ic: IC.divida,
        estado: dl < 0 ? ['Caixa líquido', 'e-bom'] : ebitdaNeg ? ['EBITDA negativo', 'e-ruim'] : ['Sem EBITDA', 'e-meio'],
        vis: `<p class="mudo" style="font-size:12.5px;text-align:center">${dl < 0 ? 'Mais caixa e aplicações do que dívida.' : ebitdaNeg ? 'EBITDA negativo em 12 meses: a dívida não se mede contra ele.' : 'Sem EBITDA de 12 meses para medir a dívida contra a geração de caixa.'}</p>`,
        num: grande(Math.abs(dl)), numSub: dl < 0 ? 'de caixa líquido' : 'de dívida líquida',
        txt: dl >= 0 && fin(ind.divLiqPl) ? `Dívida líquida de ${pct(ind.divLiqPl, 0)} do patrimônio.` : '',
      });
    } else out.push({
      id: 'divida', titulo: 'Endividamento', ic: IC.divida,
      estado: e.fin ? ['Financeira', 'e-meio'] : !fin(dle) ? ['Sem dado', 'e-meio'] : dle <= 1.5 ? ['Confortável', 'e-bom'] : dle <= 3 ? ['Atenção', 'e-ambar'] : ['Alto', 'e-ruim'],
      vis: e.fin || !fin(dle) ? `<p class="mudo" style="font-size:12.5px;text-align:center">${e.fin ? 'Em banco, seguradora e credenciadora, captar é a operação: dívida sobre EBITDA não se aplica.' : 'Sem dado de dívida.'}</p>` : G.medidor(dle, { min: -1, max: 5, zonas: [{ ate: 1.5, cor: css('--v-compra') }, { ate: 3, cor: css('--ambar') }, { ate: 5, cor: css('--v-arm') }], tam: 168, centro: `${nf(1).format(dle)}x`, sub: 'dív. líquida / EBITDA' }),
      // Na financeira, a alavancagem: quantas vezes o patrimônio está o ativo.
      num: e.fin && fin(ind.alav) ? `${nf(1).format(ind.alav)}x` : fin(dle) && !e.fin ? `${nf(2).format(dle)}x` : '—', numSub: e.fin && fin(ind.alav) ? 'ativo sobre patrimônio' : 'dívida líquida sobre EBITDA',
      txt: e.fin && fin(ind.alav) ? `O ativo é ${nf(1).format(ind.alav)} vezes o patrimônio.` : fin(ind.dividaLiquida) && !e.fin ? (ind.dividaLiquida < 0 ? `Caixa líquido de ${grande(-ind.dividaLiquida)}.` : `Dívida líquida de ${grande(ind.dividaLiquida)}.`) : '',
    });
    // Rentabilidade
    const pio = e.piotroski || [];
    // Patrimônio negativo (McDonald's, Booking, Dell): o ROE não se aplica, e a medida é o retorno sobre o ativo.
    const peloAtivo = !fin(ind.roe) && ind.pln && fin(ind.roa);
    const roe = peloAtivo ? ind.roa : ind.roe;
    out.push({
      id: 'qualidade', titulo: 'Rentabilidade', ic: IC.qualidade,
      estado: peloAtivo ? ['PL negativo', 'e-meio'] : !fin(roe) ? ['Sem dado', 'e-meio'] : roe >= 0.2 ? ['Alta', 'e-bom'] : roe >= 0.1 ? ['Média', 'e-meio'] : ['Baixa', 'e-ruim'],
      vis: `<div style="display:flex;align-items:center;gap:16px">${G.anel(fin(roe) ? Math.min(1, Math.max(0, roe / 0.4)) : 0, { tam: 84, esp: 10, cor: css('--cobalto'), centro: fin(roe) ? `${nf(0).format(roe * 100)}%` : '—' })}${fin(e.sc?.piotroski) ? `<div><div style="font-size:11.5px;color:var(--tinta-3);margin-bottom:6px">Piotroski ${e.sc.piotroski} de ${e.sc?.piotroskiMax ?? 9}</div><div class="pontos">${pio.map((c) => `<i class="${c.ok ? 'ok' : ''}" title="${esc(c.rotulo)}"></i>`).join('')}</div></div>` : fin(ind.mLiq) ? `<div><div style="font-size:11.5px;color:var(--tinta-3);margin-bottom:4px">Margem líquida</div><div style="font:750 22px/1 var(--f-display)">${pct(ind.mLiq, 1)}</div></div>` : ''}</div>`,
      num: pct(roe, 1), numSub: peloAtivo ? 'retorno sobre o ativo' : 'retorno sobre o patrimônio',
      txt: peloAtivo ? `Patrimônio negativo, de recompras e dividendos acima do lucro acumulado: o ROE não se aplica.${fin(ind.mLiq) ? ` Margem líquida de ${pct(ind.mLiq)}.` : ''}` : fin(ind.roic) ? `Margem líquida de ${pct(ind.mLiq)}; ROIC de ${pct(ind.roic)}.` : fin(ind.mLiq) ? `Margem líquida de ${pct(ind.mLiq)} em 12 meses.` : '',
    });
    /*
     * BDR: no lugar da sensibilidade a juros (que mede a ação contra o prefixado daqui), quanto do retorno
     * de 12 meses veio da ação lá fora e quanto do dólar: (1 + BDR) = (1 + ação) x (1 + dólar).
     */
    if (e.tipo === 'bdr') {
      const rl = e.retLaFora;
      out.push({
        id: 'dolar', titulo: 'Dólar no retorno', ic: IC.juros,
        estado: !rl ? ['Sem dado', 'e-meio'] : rl.dolar >= 0.02 ? ['Dólar ajudou', 'e-bom'] : rl.dolar <= -0.02 ? ['Dólar atrapalhou', 'e-ruim'] : ['Dólar neutro', 'e-meio'],
        vis: rl ? G.miniBarras([rl.laFora * 100, rl.dolar * 100], { cor: css('--cobalto'), rotulos: ['Ação lá fora', 'Dólar'], todos: true, fmt: (x) => `${x > 0 ? '+' : ''}${nf(1).format(x)}%` }) : '',
        num: rl ? pct(rl.a1, 1, true) : '—', numSub: 'o BDR em 12 meses, em reais',
        txt: rl ? `A ação ${rl.laFora >= 0 ? 'subiu' : 'caiu'} ${pct(Math.abs(rl.laFora), 1)} lá fora e o dólar ${rl.dolar >= 0 ? 'subiu' : 'caiu'} ${pct(Math.abs(rl.dolar), 1)} contra o real (PTAX de ${dataBr(rl.de)} a ${dataBr(rl.ate)}).` : '',
      });
      return out;
    }
    // Juros
    const j = v.juros;
    const posJ = fin(j) ? Math.max(0, Math.min(100, 50 + (j / 0.12) * 50)) : 50;
    out.push({
      id: 'juros', titulo: 'Sensibilidade a juros', ic: IC.juros,
      estado: !fin(j) ? ['Sem medida', 'e-meio'] : v.sensivel || j <= -0.04 ? ['Sensível', 'e-a'] : j >= 0.02 ? ['Defensiva', 'e-bom'] : ['Neutra', 'e-meio'],
      vis: `<div class="sens"><span class="tr"></span><span class="zero"></span><span class="mk" style="left:${posJ}%"><i></i></span><div class="pontas"><span>cai com juro alto</span><span>sobe com juro alto</span></div></div>`,
      num: fin(j) ? pct(j, 1, true) : '—', numSub: 'por +1 ponto no juro de 5 anos',
      txt: fin(v.cenarios?.A) ? `Se o DI longo cair abaixo de ${num(M.gatilhoA, 2)}%, o Sistema estima ${pct(v.cenarios.A, 1, true)} na ação.` : 'Medido em 156 semanas de juro prefixado.',
    });
    return out;
  }

  /* ============================================================ BALANÇOS (demonstrações completas) */
  /*
   * historico/balancos/<PREFIXO>.json: o mesmo arquivo que o Prisma interno lê, regerado toda noite por
   * scripts/historico-balancos.mjs. DRE, balanço, fluxo de caixa e indicadores de todos os exercícios
   * desde 2010 e de todos os trimestres desde 2011 que a companhia entregou à CVM, no formato do
   * ficha.historico do Prisma. Baixado quando a página da ação abre; sem ele (404), a seção desenha o
   * resumo do pacote do dia.
   */
  // Arquivo marcado `vitrine` (cobrança ligada): quem tem o plano recebe o inteiro pela rota (research/plano.js).
  const completar = (pasta, nome, j) => (j && j.vitrine && window.PrismaPlano?.completar ? window.PrismaPlano.completar(pasta, nome, j) : j);
  const balancos = new Map();
  const baixarBalancos = (prefixo) => {
    if (!balancos.has(prefixo)) {
      // Só o "não existe" (404) fica guardado; falha de rede tenta de novo na próxima visita à página.
      balancos.set(prefixo, fetch(`/historico/balancos/${encodeURIComponent(prefixo)}.json`)
        .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) balancos.delete(prefixo); return null; })
        .then((j) => completar('balancos', prefixo, j))
        .catch(() => { balancos.delete(prefixo); return null; }));
    }
    return balancos.get(prefixo);
  };
  /*
   * BDR não tem demonstração na CVM: vale o resumo do balanço da companhia lá fora (SEC), na moeda dela
   * (`laFora`, do pacote do dia). Mesmo formato das linhas da CVM, com `moeda` para a tela trocar a
   * unidade, a fonte e a planilha.
   */
  const balancoLaFora = (e) => (e.laFora?.anual?.length || e.laFora?.trimestral?.length ? {
    resumo: true, moeda: e.laFora.moeda || 'USD', fonte: 'SEC', triFonte: e.laFora.triFonte || null,
    anual: (e.laFora.anual || []).map((x) => ({ fim: x.fim, receita: x.receita, ebit: x.ebit, lucroLiquido: x.lucro, patrimonioLiquido: x.patrimonio, margemLiquida: x.margemLiquida, roe: x.roe })),
    trimestral: (e.laFora.trimestral || []).map((x) => ({ fim: x.fim, mesesDoFluxo: 3, receita: x.receita, lucroLiquido: x.lucro })),
  } : null);
  // A moeda do balanço lá fora: dólar na maioria, euro na ASML, real na XP (que entrega à SEC em reais).
  const SIMBOLO_MOEDA = { USD: 'US$', EUR: '€', BRL: 'R$' };
  const NOME_MOEDA = { USD: 'dólares', EUR: 'euros', BRL: 'reais' };
  const moedaRes = (d) => SIMBOLO_MOEDA[d?.moeda || 'BRL'] || d.moeda;
  const emMoeda = (d) => `em ${NOME_MOEDA[d?.moeda || 'BRL'] || d.moeda}`;
  /** O resumo do pacote do dia (8 trimestres e 6 exercícios), no mesmo formato, para quando o arquivo não vem. */
  const resumoDoPacote = (e) => balancoLaFora(e) || ({
    resumo: true,
    anual: (e.anual || []).map((a) => ({ fim: `${a.ano}-12-31`, receita: a.receita, lucroControladores: a.lucro, margemLiquida: a.mLiq, roe: a.roe, divLiqEbitda: a.dle, dividaLiquida: a.dividaLiquida, patrimonioLiquido: a.patrimonio })),
    trimestral: (e.tri || []).map((q) => ({ fim: q.fim, mesesDoFluxo: 3, receita: q.receita, lucroControladores: q.lucro, margemEbitda: q.mEbitda, margemLiquida: q.mLiq })),
  });
  /** Quanto do histórico o visitante vê; o resto da tabela é de assinante. */
  const RES_VISIVEL = { anual: 5, trimestral: 8 };

  /*
   * Linhas de cada demonstração: [campo, rótulo, formato ('v' reais, '%' razão, 'x' vezes), opções].
   * `forte` destaca a linha, `sinal` pinta o negativo (resultado, não custo), `so` limita a anual ou a
   * trimestral, `nao` tira a linha de um plano de contas, `dica` explica a conta. Linha sem número em nenhum período não aparece: banco não tem
   * lucro bruto nem estoque, e a tabela não fica com fileiras de traço.
   */
  const RECEITA_DO_PLANO = { financeiro: 'Resultado bruto da intermediação', seguros: 'Receitas de seguros e resseguros' };
  const DEMONSTRACOES = {
    dre: { nome: 'Resultado', linhas: [
      ['receitaBruta', 'Receitas da intermediação financeira', 'v'],
      ['receita', 'Receita líquida', 'v', { forte: true }],
      ['custo', 'Custo dos produtos e serviços', 'v'],
      ['lucroBruto', 'Lucro bruto', 'v', { forte: true, sinal: true }],
      ['despesasVendas', 'Despesas com vendas', 'v'],
      ['despesasGerais', 'Despesas gerais e administrativas', 'v'],
      ['ebit', 'EBIT', 'v', { forte: true, sinal: true, dica: 'Resultado antes do resultado financeiro (conta 3.05 da CVM): inclui outras receitas e despesas operacionais e a equivalência patrimonial.' }],
      ['depreciacaoAmortizacao', 'Depreciação e amortização', 'v'],
      ['ebitda', 'EBITDA', 'v', { forte: true, sinal: true, dica: 'EBIT mais depreciação e amortização (da DVA).' }],
      ['resultadoFinanceiro', 'Resultado financeiro', 'v', { sinal: true }],
      ['lucroAntesIr', 'Lucro antes do IR', 'v', { sinal: true }],
      ['irCsll', 'IR e CSLL', 'v'],
      ['resultadoDescontinuado', 'Operações descontinuadas', 'v', { sinal: true }],
      ['lucroLiquido', 'Lucro líquido', 'v', { forte: true, sinal: true }],
      ['lucroControladores', 'Lucro dos controladores', 'v', { sinal: true }],
    ] },
    balanco: { nome: 'Balanço', linhas: [
      ['ativoTotal', 'Ativo total', 'v', { forte: true }],
      ['ativoCirculante', 'Ativo circulante', 'v'],
      ['caixa', 'Caixa e equivalentes', 'v'],
      ['aplicacoesCurto', 'Aplicações financeiras', 'v'],
      ['contasReceber', 'Contas a receber', 'v'],
      ['estoques', 'Estoques', 'v'],
      ['ativoNaoCirculante', 'Ativo não circulante', 'v'],
      ['investimentos', 'Investimentos', 'v'],
      ['imobilizado', 'Imobilizado', 'v'],
      ['intangivel', 'Intangível', 'v'],
      ['passivoCirculante', 'Passivo circulante', 'v', { forte: true }],
      ['fornecedores', 'Fornecedores', 'v'],
      ['dividaCurto', 'Empréstimos de curto prazo', 'v'],
      ['passivoNaoCirculante', 'Passivo não circulante', 'v', { forte: true }],
      ['dividaLongo', 'Empréstimos de longo prazo', 'v'],
      ['patrimonioLiquido', 'Patrimônio líquido', 'v', { forte: true, sinal: true }],
      ['naoControladores', 'Participação de não controladores', 'v'],
      ['dividaBruta', 'Dívida bruta', 'v', { dica: 'Empréstimos e financiamentos de curto e de longo prazo.' }],
      ['dividaLiquida', 'Dívida líquida', 'v', { dica: 'Dívida bruta menos caixa e aplicações. Negativa quando há caixa líquido.' }],
    ] },
    caixa: { nome: 'Fluxo de caixa', linhas: [
      ['caixaOperacional', 'Caixa das operações', 'v', { forte: true, sinal: true }],
      ['caixaInvestimento', 'Caixa de investimentos', 'v'],
      ['capex', 'Capex', 'v', { dica: 'Compra de imobilizado e intangível.' }],
      ['fcf', 'Fluxo de caixa livre', 'v', { forte: true, sinal: true, nao: ['financeiro', 'seguros'], dica: 'Caixa das operações mais o capex.' }],
      ['caixaFinanciamento', 'Caixa de financiamentos', 'v'],
      ['dividendosPagos', 'Dividendos e JCP pagos', 'v'],
    ] },
    indicadores: { nome: 'Indicadores', linhas: [
      ['margemBruta', 'Margem bruta', '%'],
      ['margemEbitda', 'Margem EBITDA', '%'],
      ['margemOperacional', 'Margem EBIT', '%'],
      ['margemLiquida', 'Margem líquida', '%', { sinal: true }],
      ['roe', 'ROE', '%', { sinal: true, so: 'anual', dica: 'Lucro líquido sobre o patrimônio líquido.' }],
      ['roa', 'ROA', '%', { sinal: true, so: 'anual', dica: 'Lucro líquido sobre o ativo total.' }],
      ['roic', 'ROIC', '%', { sinal: true, so: 'anual' }],
      ['divLiqEbitda', 'Dívida líquida / EBITDA', 'x'],
      ['divLiqPl', 'Dívida líquida / patrimônio', 'x'],
      ['liquidezCorrente', 'Liquidez corrente', 'x'],
      ['payout', 'Payout', '%', { so: 'anual', dica: 'Proventos declarados sobre o lucro do exercício.' }],
    ] },
  };
  // Fluxo se soma no tempo; foto (balanço) é o saldo do último trimestre. É o que monta a coluna de 12 meses.
  const FLUXOS_RES = ['receita', 'receitaBruta', 'custo', 'lucroBruto', 'despesasVendas', 'despesasGerais', 'ebit', 'depreciacaoAmortizacao', 'ebitda',
    'resultadoFinanceiro', 'lucroAntesIr', 'irCsll', 'resultadoDescontinuado', 'lucroLiquido', 'lucroControladores',
    'caixaOperacional', 'caixaInvestimento', 'capex', 'fcf', 'caixaFinanciamento', 'dividendosPagos'];
  const FOTOS_RES = ['ativoTotal', 'ativoCirculante', 'caixa', 'aplicacoesCurto', 'contasReceber', 'estoques', 'ativoNaoCirculante', 'investimentos',
    'imobilizado', 'intangivel', 'passivoCirculante', 'fornecedores', 'dividaCurto', 'passivoNaoCirculante', 'dividaLongo', 'patrimonioLiquido',
    'naoControladores', 'dividaBruta', 'dividaLiquida'];
  const planoDe = (d) => d.anual?.at(-1)?.plano || d.trimestral?.at(-1)?.plano || 'industrial';

  /** Os últimos doze meses: os quatro trimestres mais recentes somados, com o balanço do último. Só se há trimestre depois do último exercício. */
  function ultimos12(dados) {
    const tri = (dados.trimestral || []).filter((p) => p.mesesDoFluxo === 3).sort((a, b) => a.fim.localeCompare(b.fim));
    const ultAnual = (dados.anual || []).map((a) => a.fim).sort().pop();
    const q = tri.slice(-4);
    if (q.length < 4 || !ultAnual || q[3].fim <= ultAnual) return null;
    // Os quatro têm de ser seguidos: buraco no meio somaria três trimestres com cara de quatro. Pelo mês do período:
    // o trimestre da Dell que fechou em 01/05 e o da Coca-Cola em 03/04 são os de abril e março, não buraco. A folga
    // de um mês é para calendário de trimestres de 12 e 16 semanas (PepsiCo, Costco).
    for (let i = 1; i < 4; i++) if (!PP.trimestresSeguidos(q[i - 1].fim, q[i].fim)) return null;
    const p = { fim: q[3].fim, plano: q[3].plano, consolidado: q.every((x) => x.consolidado !== false) };
    for (const c of FLUXOS_RES) { const vs = q.map((x) => x[c]); p[c] = vs.every(fin) ? vs.reduce((a, x) => a + x, 0) : null; }
    for (const c of FOTOS_RES) p[c] = fin(q[3][c]) ? q[3][c] : null;
    const r = (a, b) => (fin(a) && fin(b) && b !== 0 ? a / b : null);
    const receita = fin(p.receita) && p.receita > 0 ? p.receita : null;
    Object.assign(p, {
      margemBruta: r(p.lucroBruto, receita), margemEbitda: r(p.ebitda, receita), margemOperacional: r(p.ebit, receita), margemLiquida: r(p.lucroLiquido, receita),
      roe: r(p.lucroLiquido, p.patrimonioLiquido), roa: r(p.lucroLiquido, p.ativoTotal), roic: null, payout: null,
      divLiqEbitda: fin(p.ebitda) && p.ebitda > 0 ? r(p.dividaLiquida, p.ebitda) : null, divLiqPl: r(p.dividaLiquida, p.patrimonioLiquido),
      liquidezCorrente: r(p.ativoCirculante, p.passivoCirculante),
      estimados: [...new Set(q.flatMap((x) => x.estimados || []))],
    });
    // Quem só entrega o anual à SEC: os múltiplos da página são do exercício, e esta coluna vai mais longe. A data vai no nome.
    if (dados.triFonte) return { p, rot: `12 meses até ${trim(q[3].fim)}`, dica: `Soma dos quatro trimestres até o ${trim(q[3].fim)} (${dados.triFonte.fonte})`, doze: true };
    return { p, rot: '12 meses', dica: `Soma dos quatro trimestres até o ${trim(q[3].fim)}, com o balanço de ${dataBr(q[3].fim)}`, doze: true };
  }

  /**
   * As colunas da tabela, do período mais novo para o mais velho. A grade é contínua (de 3 em 3 ou de 12
   * em 12 meses, a partir do último período): trimestre que a companhia não entregou vira coluna vazia, em
   * vez de o 3T sair colado no 1T do ano seguinte. Período fora da grade (troca de exercício social) entra
   * mesmo assim. Trimestre que não deu para isolar (`mesesDoFluxo` diferente de 3) fica de fora. A grade é a
   * de `PP.gradeDePeriodos`, pelo mês que o período representa: o exercício da Micron que fechou em 03/09/2026
   * é o de agosto, como os outros, e não ganha uma coluna vazia ao lado de cada ano.
   */
  function colunasRes(dados, per) {
    const anual = per === 'anual';
    const lista = anual ? (dados.anual || []) : (dados.trimestral || []).filter((x) => x.mesesDoFluxo === 3);
    const cols = PP.gradeDePeriodos(lista, anual ? 12 : 3).map(({ p }) => ({ p, rot: anual ? PP.anoDoPeriodo(p.fim) : trim(p.fim) }));
    if (anual && cols.length) { const doze = ultimos12(dados); if (doze) cols.unshift(doze); }
    return cols;
  }
  const linhasRes = (dem, per, cols, plano) => DEMONSTRACOES[dem].linhas.filter(([campo, , , op = {}]) => (!op.so || op.so === per) && !(op.nao || []).includes(plano)
    && cols.some((c) => fin(c.p[campo]) && c.p[campo] !== 0));
  const rotuloRes = (campo, rotulo, plano) => (campo === 'receita' && RECEITA_DO_PLANO[plano] ? RECEITA_DO_PLANO[plano] : rotulo);
  const valorRes = (v, fmt) => {
    if (!fin(v)) return '–';
    if (fmt === '%') return `${nf(1).format(v * 100)}%`;
    if (fmt === 'x') return `${nf(2).format(v)}x`;
    const mi = v / 1e6;
    return nf(Math.abs(mi) < 100 ? 1 : 0).format(mi);
  };

  /** A tabela da demonstração. Da coluna `corte` em diante é de assinante: desfocada para o visitante. */
  function tabelaRes(dados, dem, per, cols, corte) {
    const plano = planoDe(dados);
    const linhas = linhasRes(dem, per, cols, plano);
    if (!linhas.length) return '<div class="res-vazio">A companhia não tem números desta demonstração na base.</div>';
    const th = cols.map((c, i) => {
      const marcas = `${c.p.derivado ? '<sup>*</sup>' : ''}${c.p.consolidado === false ? '<sup>i</sup>' : ''}`;
      const dica = c.dica || (c.p.falta ? 'A companhia não entregou este período à CVM' : c.p.derivado ? 'Derivado: o exercício menos os três primeiros trimestres' : '');
      return `<th class="num${i >= corte ? ' res-pro' : ''}${c.doze ? ' res-doze' : ''}"${dica ? ` title="${esc(dica)}"` : ''}>${c.rot}${marcas}</th>`;
    }).join('');
    const tr = linhas.map(([campo, rotulo, fmt, op = {}]) => {
      const tds = cols.map((c, i) => {
        const v = c.p[campo];
        const fora = c.p.motivosDescarte?.[campo];
        const est = fin(v) && (c.p.estimados || []).includes(campo);
        const k = ['num'];
        if (i >= corte) k.push('res-pro');
        if (c.doze) k.push('res-doze');
        if (op.sinal && fin(v) && v < 0) k.push('baixa');
        if (est) k.push('res-est');
        const dica = fora ? `Fora da conta: ${fora}` : est ? 'Estimado pelo site: soma de linhas do fluxo de caixa' : '';
        return `<td class="${k.join(' ')}"${dica ? ` title="${esc(dica)}"` : ''}>${valorRes(v, fmt)}</td>`;
      }).join('');
      // Linha com dois períodos ou mais abre a evolução dela (abrirEvolucao).
      const serie = cols.filter((c) => !c.doze && fin(c.p[campo])).length >= 2;
      return `<tr${op.forte ? ' class="res-forte"' : ''}${serie ? ` data-evo="${campo}"` : ''}><td class="res-rot"${op.dica ? ` title="${esc(op.dica)}"` : ''}${serie ? ' tabindex="0"' : ''}>${esc(rotuloRes(campo, rotulo, plano))}${serie ? IC.evo : ''}</td>${tds}</tr>`;
    }).join('');
    return `<table class="tabela res-tab"><thead><tr><th class="res-rot">${dem === 'indicadores' ? '' : `${moedaRes(dados)} milhões`}</th>${th}</tr></thead><tbody>${tr}</tbody></table>`;
  }
  function notaRes(dem, per, cols, dados) {
    const t = [];
    // "Último trimestre do exercício", não "4º trimestre": em quem fecha o ano em março (São Martinho, Camil) o derivado é o 1T.
    // Balanço da SEC: sem a marca de derivado na coluna, e o nome é o trimestre do calendário (o 4º do exercício da
    // Micron, até 03/09/2026, sai 3T26). O trimestre que a companhia não informa à parte vem da diferença de acumulados.
    if (per === 'trimestral') {
      // Emissor estrangeiro: a SEC só tem o balanço anual (20-F) estruturado, e os trimestres vêm de outra fonte.
      t.push(dados?.fonte === 'SEC' && dados.triFonte?.tipo === '6k'
        ? `Trimestre isolado, lido do balanço que a companhia entrega à SEC em 6-K. A receita é a linha "receita total" (juros, tarifas e comissões, antes do custo de captação e das perdas de crédito), a mesma do 20-F. O último trimestre do ano é o exercício menos os nove meses. Conferido: a soma dos quatro bate com o exercício${dados.triFonte.anos?.length ? ` (${dados.triFonte.anos.join(', ')})` : ''} a 1,5%.`
        : dados?.fonte === 'SEC' && dados.triFonte
        ? `Trimestre isolado. A companhia entrega à SEC só o balanço anual (20-F); o resultado do trimestre sai em comunicado, sem dado estruturado. Os trimestres são os do ${esc(dados.triFonte.fonte)}, usados porque os exercícios dele${dados.triFonte.anos?.length ? ` (${dados.triFonte.anos.join(', ')})` : ''} batem com os da SEC.`
        : dados?.fonte === 'SEC'
        ? 'Trimestre isolado, com o nome do trimestre do calendário em que termina, que nem sempre é o do exercício da companhia. A SEC não recebe 10-Q do último trimestre do exercício: quando a companhia não informa esse trimestre à parte, ele é o exercício menos os nove meses anteriores.'
        : 'Trimestre isolado. <sup>*</sup> Trimestre derivado: o exercício menos os três trimestres anteriores, porque a CVM não recebe ITR do último trimestre do exercício.');
    }
    if (cols.some((c) => c.doze)) t.push(dados?.triFonte ? `12 meses: a soma dos quatro últimos trimestres (${esc(dados.triFonte.fonte)}). Os múltiplos da página continuam sobre o último exercício.` : '12 meses: a soma dos quatro últimos trimestres, com o balanço do último.');
    if (dem === 'caixa' || dem === 'indicadores') t.push('Capex, dividendos pagos e fluxo de caixa livre (sublinhados) são somas de linhas do fluxo de caixa feitas pelo site.');
    if (cols.some((c) => c.p.consolidado === false)) t.push('<sup>i</sup> Demonstração individual: a companhia não publicou consolidado no período.');
    t.push(dados?.fonte === 'SEC'
      ? `– a linha não se aplica ou não veio no período. Fonte: demonstrações da companhia entregues à SEC (Estados Unidos)${dados.triFonte ? `; trimestres pelo ${esc(dados.triFonte.fonte)}` : ''}, ${emMoeda(dados)}.`
      : '– a companhia não entregou o período ou a linha não se aplica. Fonte: DFP e ITR entregues à CVM, demonstração consolidada.');
    return t.join(' ');
  }
  /** A demonstração inteira em CSV para o Excel (separador ponto e vírgula, vírgula decimal, valores em R$ mil). */
  function planilhaRes(t, dados, dem, per, cols) {
    const plano = planoDe(dados);
    const linhas = linhasRes(dem, per, cols, plano);
    const n = (v, fmt) => (!fin(v) ? '' : String(fmt === 'v' ? Math.round(v / 1e3) : Number((fmt === '%' ? v * 100 : v).toFixed(4))).replace('.', ','));
    const unidade = (fmt) => (fmt === 'v' ? ` (${moedaRes(dados)} mil)` : fmt === '%' ? ' (%)' : ' (vezes)');
    const corpo = [['', ...cols.map((c) => c.rot)], ...linhas.map(([campo, rotulo, fmt]) => [`${rotuloRes(campo, rotulo, plano)}${unidade(fmt)}`, ...cols.map((c) => n(c.p[campo], fmt))])];
    corpo.push([], [`Fonte: ${dados.fonte === 'SEC' ? `demonstrações entregues à SEC (Estados Unidos)${dados.triFonte ? `; trimestres pelo ${dados.triFonte.fonte}` : ''}, ${emMoeda(dados)}` : 'DFP e ITR entregues à CVM'}. The Link Research, dados de ${dataBr(String(dados.geradoEm || P.geradoEm).slice(0, 10))}.`]);
    const celula = (x) => (/[;"\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
    const csv = `﻿${corpo.map((l) => l.map((x) => celula(String(x))).join(';')).join('\r\n')}\r\n`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${t} - ${DEMONSTRACOES[dem].nome} ${per === 'anual' ? 'anual' : 'trimestral'}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  /** A frase do último trimestre contra um ano antes, do Sistema de valor. */
  const fraseDoTrimestre = (v) => (v.trimestre ? `. No ${v.trimestre.periodo}, receita ${pct(v.trimestre.receitaVar, 0, true)} e lucro ${fin(v.trimestre.lucroVar) ? pct(v.trimestre.lucroVar, 0, true) : 'sem comparação'} sobre um ano antes` : '');

  /* ============================================================ INDICADORES ANO A ANO */
  /*
   * Cada exercício com o preço do último pregão do ano (pedido do dono, 15/11/2026, no formato do
   * "Histórico de indicadores" do Investidor10). Tudo sai de dois arquivos que a página já baixa:
   * historico/balancos/<PREFIXO>.json (DFP desde 2010, com a série de ações no tempo em
   * `multiplos.acoes`) e historico/precos/<TICKER>.json (preço ajustado desde 1995).
   *
   * Valor de mercado no fim do ano = o de hoje × (preço ajustado no ano ÷ preço de hoje) × (ações na
   * data ÷ ações de hoje): a mesma conta do multiplosNoTempo do Prisma (`razaoDeAcoes`). LPA e VPA vão
   * na escala de ações de hoje, para o ano de antes de um desdobramento não parecer dez vezes maior.
   * A coluna "Atual" é o pacote do dia (12 meses), o mesmo número do topo da página.
   */
  const fimDoMesIso = (iso) => { const [a, m] = iso.split('-').map(Number); return `${a}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`; };
  function razaoAcoesEm(serie, data) {
    if (!Array.isArray(serie) || !serie.length || !data) return 1;
    const ate = fimDoMesIso(data);
    let r = serie[0][1];
    for (const [dt, v] of serie) { if (dt <= ate) r = v; else break; }
    return fin(r) && r > 0 ? r : 1;
  }
  const IA_LINHAS = [
    ['g', 'Valuation'],
    ['pl', 'P/L', 'x', 'Valor de mercado sobre o lucro dos controladores do exercício.'],
    ['psr', 'P/Receita (PSR)', 'x', 'Valor de mercado sobre a receita líquida.'],
    ['pvp', 'P/VP', 'x', 'Valor de mercado sobre o patrimônio líquido.'],
    ['dy', 'Dividend yield', '%', 'Proventos com data-com no ano sobre o preço, na escala de ações de hoje. A base de proventos começa em 2020.'],
    ['payout', 'Payout', '%', 'Proventos declarados sobre o lucro do exercício.'],
    ['evEbitda', 'EV/EBITDA', 'x', 'Valor da firma (mercado mais dívida líquida) sobre o EBITDA.'],
    ['evEbit', 'EV/EBIT', 'x'],
    ['pEbitda', 'P/EBITDA', 'x'],
    ['pEbit', 'P/EBIT', 'x'],
    ['pAtivo', 'P/Ativo', 'x'],
    ['pCapGiro', 'P/Capital de giro', 'x', 'Valor de mercado sobre ativo circulante menos passivo circulante.'],
    ['lpa', 'LPA', 'R$', 'Lucro dos controladores por ação, na quantidade de ações de hoje.'],
    ['vpa', 'VPA', 'R$', 'Patrimônio líquido por ação, na quantidade de ações de hoje.'],
    ['g', 'Rentabilidade e margens'],
    ['margemBruta', 'Margem bruta', '%'],
    ['margemEbitda', 'Margem EBITDA', '%'],
    ['margemEbit', 'Margem EBIT', '%'],
    ['margemLiquida', 'Margem líquida', '%'],
    ['roe', 'ROE', '%'],
    ['roic', 'ROIC', '%'],
    ['roa', 'ROA', '%'],
    ['giro', 'Giro dos ativos', 'x', 'Receita líquida sobre o ativo total.'],
    ['g', 'Endividamento e liquidez'],
    ['divLiqEbitda', 'Dívida líquida/EBITDA', 'x'],
    ['divLiqEbit', 'Dívida líquida/EBIT', 'x'],
    ['divBrutaPl', 'Dívida bruta/patrimônio', 'x'],
    ['plAtivo', 'Patrimônio/ativos', 'x'],
    ['passivoAtivo', 'Passivos/ativos', 'x'],
    ['liquidezCorrente', 'Liquidez corrente', 'x'],
    ['g', 'Crescimento'],
    ['cagrR5', 'CAGR da receita, 5 anos', '%', 'Crescimento anual composto da receita contra cinco exercícios antes.'],
    ['cagrL5', 'CAGR do lucro, 5 anos', '%', 'Só quando o lucro dos dois exercícios é positivo.'],
  ];
  /** Divisão que só vale com o denominador positivo: múltiplo sobre lucro negativo não tem leitura. */
  const sobrePos = (a, b) => (fin(a) && fin(b) && b > 0 ? a / b : null);
  const sobre = (a, b) => (fin(a) && fin(b) && b !== 0 ? a / b : null);
  function indicadoresDoAno(p, vm, acoesNaData, plano) {
    const lucro = fin(p.lucroControladores) ? p.lucroControladores : p.lucroLiquido;
    const fin_ = plano && plano !== 'industrial';
    // Patrimônio dos CONTROLADORES nas contas por ação e sobre patrimônio (P/VP, VPA, dívida/patrimônio,
    // patrimônio/ativos), como o lucro: conferido contra o Investidor10 na CURY3 (P/VP 2025 7,19, VPA
    // 4,49). O passivo é o ativo menos o patrimônio inteiro, com os minoritários (Passivos/ativos 0,71).
    const plc = fin(p.patrimonioLiquido) ? p.patrimonioLiquido - (fin(p.naoControladores) ? p.naoControladores : 0) : null;
    const passivo = fin(p.ativoTotal) && fin(p.patrimonioLiquido) ? p.ativoTotal - p.patrimonioLiquido : null;
    const ev = !fin_ && fin(vm) && fin(p.dividaLiquida) ? vm + p.dividaLiquida : null;
    return {
      pl: sobrePos(vm, lucro), psr: fin_ ? null : sobrePos(vm, p.receita), pvp: sobrePos(vm, plc),
      payout: fin(p.payout) ? p.payout : null,
      evEbitda: sobrePos(ev, p.ebitda), evEbit: sobrePos(ev, p.ebit),
      pEbitda: fin_ ? null : sobrePos(vm, p.ebitda), pEbit: fin_ ? null : sobrePos(vm, p.ebit),
      pAtivo: sobrePos(vm, p.ativoTotal),
      pCapGiro: fin_ ? null : sobrePos(vm, fin(p.ativoCirculante) && fin(p.passivoCirculante) ? p.ativoCirculante - p.passivoCirculante : null),
      lpa: sobre(lucro, acoesNaData), vpa: sobre(plc, acoesNaData),
      margemBruta: fin_ ? null : p.margemBruta, margemEbitda: fin_ ? null : p.margemEbitda,
      margemEbit: fin_ ? null : (fin(p.margemEbit) ? p.margemEbit : p.margemOperacional), margemLiquida: p.margemLiquida,
      roe: p.roe, roic: fin_ ? null : p.roic, roa: p.roa,
      giro: fin_ ? null : sobrePos(p.receita, p.ativoTotal),
      divLiqEbitda: fin_ ? null : (fin(p.divLiqEbitda) ? p.divLiqEbitda : sobrePos(p.dividaLiquida, p.ebitda)),
      divLiqEbit: fin_ ? null : sobrePos(p.dividaLiquida, p.ebit),
      divBrutaPl: fin_ ? null : sobrePos(p.dividaBruta, plc),
      plAtivo: sobrePos(plc, p.ativoTotal), passivoAtivo: sobrePos(passivo, p.ativoTotal),
      liquidezCorrente: fin_ ? null : p.liquidezCorrente,
    };
  }
  const cagr = (a, b, anos) => (fin(a) && fin(b) && a > 0 && b > 0 ? (a / b) ** (1 / anos) - 1 : null);
  /**
   * As colunas: "Atual" (pacote do dia) e um exercício por ano, do mais novo para o mais velho.
   * `cal`/`serie` são o calendário longo e o preço ajustado já emendado ao do dia (emendar).
   */
  function colunasIndicadores(e, bal, cal, serie) {
    const anual = (bal?.anual || []).filter((p) => p.mesesDoFluxo == null || p.mesesDoFluxo === 12);
    if (!anual.length) return null;
    const plano = bal.financeira ? 'financeira' : (anual.at(-1)?.plano || 'industrial');
    const acoesSerie = bal.multiplos?.acoes || null;
    const precoHoje = serie?.length ? serie[serie.length - 1] : null;
    const precoNoFim = (ano) => {
      if (!cal || !serie) return null;
      let k = -1;
      for (let i = 0; i < cal.datas.length; i++) { if (cal.datas[i] > `${ano}-12-31`) break; if (fin(serie[i])) k = i; }
      return k >= 0 && cal.datas[k] >= `${ano}-01-01` ? { preco: serie[k], data: cal.datas[k] } : null;
    };
    const porAno = new Map(anual.map((p) => [Number(p.fim.slice(0, 4)), p]));
    const dyAno = new Map((e.dyAno || []).filter((x) => !x.parcial).map((x) => [Number(x.ano), x.dy]));
    const cols = [];
    for (const p of [...anual].sort((a, b) => b.fim.localeCompare(a.fim))) {
      const ano = Number(p.fim.slice(0, 4));
      const pf = precoNoFim(ano);
      const razao = razaoAcoesEm(acoesSerie, pf?.data || p.fim);
      const vm = pf && fin(precoHoje) && precoHoje > 0 && fin(e.vm) ? e.vm * (pf.preco / precoHoje) * razao : null;
      // LPA e VPA pela quantidade de ações de HOJE: com a da época, o ano antes de um desdobramento sairia dez vezes maior.
      const ind = indicadoresDoAno(p, vm, fin(e.acoes) ? e.acoes : null, plano);
      const antes = porAno.get(ano - 5);
      const lucro = (x) => (fin(x?.lucroControladores) ? x.lucroControladores : x?.lucroLiquido);
      ind.cagrR5 = antes ? cagr(p.receita, antes.receita, 5) : null;
      ind.cagrL5 = antes ? cagr(lucro(p), lucro(antes), 5) : null;
      ind.dy = dyAno.has(ano) ? dyAno.get(ano) : null;
      cols.push({ rot: String(ano), ind, vm, preco: pf, lucro: lucro(p), payout: p.payout, fim: p.fim });
    }
    const a = e.ind || {};
    const atual = { pl: a.pl, pvp: a.pvp, evEbitda: a.evEbitda, dy: a.dy, payout: a.payout, roe: a.roe, roic: a.roic,
      margemLiquida: a.mLiq, margemEbitda: a.mEbitda, margemBruta: a.mBruta, divLiqEbitda: a.dle, liquidezCorrente: a.liqCorrente,
      lpa: a.lpa, vpa: a.vpa, cagrR5: a.cagrR5, cagrL5: a.cagrL5, psr: sobrePos(e.vm, a.receita12m), pEbitda: sobrePos(e.vm, a.ebitda12m) };
    if (plano !== 'industrial') { atual.psr = null; atual.pEbitda = null; atual.evEbitda = null; atual.divLiqEbitda = null; }
    // As contas de balanço do "Atual" com o balanço mais recente e o valor de mercado de hoje, pela mesma
    // regra dos exercícios (P/VP e VPA pelos controladores, por isso podem diferir do topo da página).
    // Só com o balanço da MESMA data dos 12 meses do pacote: o arquivo longo pode estar um trimestre atrás.
    const ultimo = [...(bal?.trimestral || []), ...anual].find((p) => fin(p.ativoTotal) && p.fim === e.base?.fim);
    if (ultimo) {
      const foto = indicadoresDoAno(ultimo, e.vm, fin(e.acoes) ? e.acoes : null, plano);
      for (const k of ['pvp', 'vpa', 'pAtivo', 'pCapGiro', 'divBrutaPl', 'plAtivo', 'passivoAtivo']) atual[k] = foto[k];
    }
    return { cols: [{ rot: 'Atual', ind: atual, atual: true }, ...cols], plano };
  }
  /* ============================================================ EVOLUÇÃO DE UM INDICADOR */
  /*
   * Clicar numa linha das demonstrações, dos indicadores ano a ano ou num indicador do cartão de
   * valuation abre a série dela em barras (pedido do dono, 16/11/2026: "clicar em um indicador, por
   * exemplo EBITDA, e abrir um gráfico mostrando a evolução"). Os números são os da própria tabela,
   * sem conta nova; o visitante vê só os períodos que a tabela mostra a ele (quem chama corta). A
   * coluna de 12 meses ou "Atual" fica fora das barras e entra no quadro de números.
   * tipo: 'v' dinheiro (em unidades da moeda), '%' fração, 'x' vezes, 'R$' valor por ação.
   */
  let fecharEvo = null;
  function abrirEvolucao({ titulo, sub = '', categorias, valores, tipo, periodo = 'anual', moeda = 'R$', extra = [], nota = '' }) {
    fecharEvo?.();
    const idx = valores.map((v, i) => (fin(v) ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) { avisar('Este indicador não tem dois períodos com número para comparar.'); return; }
    const mx = Math.max(0, ...valores.filter(fin).map(Math.abs));
    const [d, u] = tipo === 'v' ? (mx >= 1e9 ? [1e9, 'bi'] : [1e6, 'mi']) : [1, ''];
    const fmtV = (v) => (!fin(v) ? '—' : tipo === 'v' ? `${v < 0 ? '−' : ''}${moeda} ${nf(Math.abs(v / d) < 10 ? 2 : 1).format(Math.abs(v / d))} ${u}` : tipo === '%' ? pct(v, 1) : tipo === 'R$' ? `${moeda} ${nf(2).format(v)}` : `${nf(2).format(v)}x`);
    const fmtBarra = (x) => (tipo === 'v' ? `${nf(Math.abs(x) < 10 ? 1 : 0).format(x)} ${u}` : tipo === '%' ? `${nf(1).format(x)}%` : tipo === 'R$' ? nf(2).format(x) : `${nf(1).format(x)}x`);
    const iU = idx[idx.length - 1]; const iP = idx[0];
    const vU = valores[iU]; const vP = valores[iP];
    const stats = [['Último', fmtV(vU), categorias[iU]]];
    const passo = periodo === 'trimestral' ? 4 : 1;
    const ant = valores[iU - passo];
    if (fin(ant) && ant !== 0) {
      const dp = (vU - ant) * 100;
      // Variação em % só entre dois números positivos: de lucro para prejuízo, "-103%" não diz nada.
      const varia = tipo === '%' ? `${dp >= 0 ? '+' : '−'}${nf(1).format(Math.abs(dp))} p.p.` : ant > 0 && vU >= 0 ? pct(vU / ant - 1, 1, true) : ant > 0 ? 'Passou a negativo' : vU > 0 ? 'Passou a positivo' : '—';
      stats.push([periodo === 'trimestral' ? 'Contra um ano antes' : 'Contra o ano anterior', varia, `${categorias[iU - passo]}: ${fmtV(ant)}`]);
    }
    if (tipo === 'v' && periodo === 'anual' && vP > 0 && vU > 0 && iU > iP) {
      stats.push(['Crescimento médio ao ano', pct((vU / vP) ** (1 / (iU - iP)) - 1, 1, true), `de ${categorias[iP]} a ${categorias[iU]}`]);
    } else {
      const fins = valores.filter(fin);
      stats.push(['Média do período', fmtV(fins.reduce((a, b) => a + b, 0) / fins.length), `${fins.length} ${periodo === 'trimestral' ? 'trimestres' : 'anos'}`]);
    }
    const iMax = idx.reduce((a, i) => (valores[i] > valores[a] ? i : a), idx[0]);
    const iMin = idx.reduce((a, i) => (valores[i] < valores[a] ? i : a), idx[0]);
    stats.push(['Máximo e mínimo', `${fmtV(valores[iMax])} · ${fmtV(valores[iMin])}`, `${categorias[iMax]} · ${categorias[iMin]}`]);
    for (const [rot, v] of extra) stats.push([rot, fmtV(v), '']);
    const fundo = document.createElement('div');
    fundo.className = 'evo-fundo';
    fundo.innerHTML = `<div class="evo-caixa" role="dialog" aria-modal="true" aria-labelledby="evo-titulo">
      <div class="evo-cab"><div><p class="sobre">Evolução</p><h3 id="evo-titulo">${esc(titulo)}</h3>${sub ? `<p class="card-sub">${esc(sub)}</p>` : ''}</div><button type="button" class="evo-x" aria-label="Fechar">×</button></div>
      <div class="evo-stats">${stats.map(([r, v, c]) => `<div><span>${esc(r)}</span><b>${esc(v)}</b>${c ? `<small>${esc(c)}</small>` : ''}</div>`).join('')}</div>
      <div class="grafico evo-g"></div>
      ${nota ? `<p class="evo-nota">${nota}</p>` : ''}
    </div>`;
    document.body.appendChild(fundo);
    const voltar = document.activeElement;
    const parar = G.barras(fundo.querySelector('.evo-g'), {
      categorias, valores: valores.map((v) => (fin(v) ? (tipo === 'v' ? v / d : tipo === '%' ? v * 100 : v) : null)),
      cor: css('--cobalto'), altura: 260, passoMultiplo: periodo === 'trimestral' ? 4 : 1, fmt: fmtBarra,
    });
    const tecla = (ev) => { if (ev.key === 'Escape') fecharEvo?.(); };
    document.addEventListener('keydown', tecla);
    fundo.addEventListener('click', (ev) => { if (ev.target === fundo || ev.target.closest('.evo-x')) fecharEvo?.(); });
    fecharEvo = () => { fecharEvo = null; parar?.(); document.removeEventListener('keydown', tecla); fundo.remove(); voltar?.focus?.({ preventScroll: true }); };
    fundo.querySelector('.evo-x').focus({ preventScroll: true });
  }
  /** Clique e Enter numa linha marcada (data-evo) de uma tabela chamam `abrir(campo)`. */
  function ligarEvolucao(el, abrir) {
    if (!el) return;
    el.addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-evo]'); if (tr && ev.target.closest('td.res-rot')) abrir(tr.dataset.evo); });
    el.addEventListener('keydown', (ev) => { if (ev.key !== 'Enter' && ev.key !== ' ') return; const tr = ev.target.closest('tr[data-evo]'); if (tr) { ev.preventDefault(); abrir(tr.dataset.evo); } });
  }
  const gratuito = () => document.body.classList.contains('gratuito');

  function tabelaIndicadores(dados, n) {
    const cols = dados.cols.slice(0, n + 1);
    const corte = RES_VISIVEL.anual + 1;
    const fmtV = (v, f) => (!fin(v) ? '<span class="mudo">—</span>' : f === '%' ? pct(v, 2) : f === 'R$' ? num(v, 2) : num(v, 2));
    const th = cols.map((c, i) => `<th class="num${i >= corte ? ' res-pro' : ''}${c.atual ? ' res-doze' : ''}"${c.preco ? ` title="Preço de ${dataBr(c.preco.data)}"` : ''}>${c.rot}</th>`).join('');
    const linhas = IA_LINHAS.filter(([k]) => k === 'g' || cols.some((c) => fin(c.ind[k])));
    const tr = linhas.map(([k, rot, f, dica]) => (k === 'g'
      ? `<tr class="res-forte"><td class="res-rot">${rot}</td>${cols.map(() => '<td></td>').join('')}</tr>`
      : `<tr${dados.cols.filter((c) => !c.atual && fin(c.ind[k])).length >= 2 ? ` data-evo="${k}"` : ''}><td class="res-rot"${dica ? ` title="${esc(dica)}"` : ''}${dados.cols.filter((c) => !c.atual && fin(c.ind[k])).length >= 2 ? ' tabindex="0"' : ''}>${rot}${dados.cols.filter((c) => !c.atual && fin(c.ind[k])).length >= 2 ? IC.evo : ''}</td>${cols.map((c, i) => `<td class="num${i >= corte ? ' res-pro' : ''}${c.atual ? ' res-doze' : ''}${fin(c.ind[k]) && c.ind[k] < 0 ? ' baixa' : ''}">${fmtV(c.ind[k], f)}</td>`).join('')}</tr>`)).join('');
    return { html: `<table class="tabela res-tab"><thead><tr><th class="res-rot"></th>${th}</tr></thead><tbody>${tr}</tbody></table>`, cortado: cols.length > corte };
  }

  /* ============================================================ ALUGUEL E OPÇÕES (B3) */
  /*
   * historico/derivados/<TICKER>.json, de scripts/derivados.mjs (desde 17/11/2026, pedido do dono):
   * aluguel de ações do BDI da B3 com o free float da CVM, e a grade de opções (cadastro e posições em
   * aberto do BDI, preços do COTAHIST). As duas seções entram na página quando o arquivo chega; papel sem
   * arquivo fica sem elas. Fato de mercado, sem leitura: a seção diz o número e de quando ele é.
   */
  const derivados = new Map();
  const baixarDerivados = (t) => {
    if (!derivados.has(t)) {
      // O servidor local devolve a página do site (200, HTML) para arquivo que não existe; a Vercel, 404.
      derivados.set(t, fetch(`/historico/derivados/${encodeURIComponent(t)}.json`)
        .then((r) => { if (r.ok && /json/.test(r.headers.get('content-type') || '')) return r.json(); if (!r.ok && r.status !== 404) derivados.delete(t); return null; })
        .then((j) => completar('derivados', t, j))
        .catch(() => { derivados.delete(t); return null; }));
    }
    return derivados.get(t);
  };
  const taxaAa = (x, c = 2) => (fin(x) ? `${num(x * 100, c)}% a.a.` : '—');
  /** Grade que vale uma seção: 5 séries ou mais, ou negócio no dia. A de 1 ou 2 séries paradas (BDRs) era só ruído. */
  const opcoesValem = (o) => !!o?.venc?.length && (o.venc.reduce((n, v) => n + v.series.length, 0) >= 5 || (o.resumo?.C?.volume || 0) + (o.resumo?.P?.volume || 0) > 0);
  function aluguelHtml(t, a, bdr = false) {
    const tx = a.taxa;
    const comFloat = fin(a.float?.qtd) && a.float.qtd > 0;
    return `<section id="s-aluguel" class="secao" style="margin-top:36px">
      <div class="secao-cab"><div><p class="sobre">Aluguel</p><h2 class="titulo-secao">Ações alugadas</h2><p class="sub-secao">${esc(t)} emprestadas no banco de títulos da B3, posição no fim do pregão de ${dataBr(a.d)}.</p></div>${bdr ? '' : `<a class="mais" href="#/alugadas">Mais alugadas ${IC.seta}</a>`}</div>
      <div class="card"><div class="faixa-mini der-kpi">
        <div>Alugadas<b>${qtdGrande(a.saldo)}</b>${grande(a.valor)}</div>
        <div>Do free float<b>${comFloat ? pct(a.pctFloat, 1) : '—'}</b>${comFloat ? `de ${qtdGrande(a.float.qtd)}${a.float.equivalente ? ' em ações' : ''}` : bdr ? 'BDR: o free float é o da ação lá fora' : 'sem free float declarado'}</div>
        <div>Taxa média do dia<b>${tx ? taxaAa(tx.media) : '—'}</b>${tx ? `de ${num(tx.min * 100, 2)}% a ${num(tx.max * 100, 2)}%` : 'sem empréstimo novo no dia'}</div>
        <div>Dias para cobrir<b>${num(a.diasParaCobrir, 1)}</b>saldo sobre o volume médio</div>
      </div></div>
      <div class="grade g-2" style="margin-top:18px">
        <div class="card"><div class="card-cab"><div><h3 class="card-titulo">${comFloat ? 'Alugado, em % do free float' : 'Ações alugadas, em milhões'}</h3><p class="card-sub">Desde ${dataBr(a.serie?.[0]?.[0])}, início do arquivo</p></div></div><div class="card-corpo"><div class="grafico" id="g-aluguel"></div></div></div>
        <div class="card"><div class="card-cab"><div><h3 class="card-titulo">Taxa média do dia</h3><p class="card-sub">% ao ano, nos empréstimos registrados em cada pregão</p></div></div><div class="card-corpo"><div class="grafico" id="g-taxa"></div></div></div>
      </div>
      <p class="mudo der-fonte">Fonte: B3, Boletim Diário (empréstimo de ativos). Free float: ações em circulação declaradas à CVM no formulário de referência${a.float?.data ? ` de ${dataBr(a.float.data)}` : ''}${a.float?.equivalente ? ', em ações equivalentes à unit' : ''}. Dias para cobrir: saldo alugado dividido pelo volume médio diário de dois meses.</p>
    </section>`;
  }
  /*
   * Coberto, travado e descoberto (pedido do dono, 18/11/2026). A B3 separa a posição em aberto pelo lado de
   * quem VENDEU (lançou) a opção: coberto é o lançador com a ação depositada em garantia, travado é o lançador
   * com opções compradas do mesmo ativo que travam o risco, descoberto é sem nenhum dos dois. Quem comprou não
   * tem essa divisão. As três partes somam o em aberto de cada série (conferido nas 1.924 séries da PETR4 em
   * 18/11/2026), e a venda (put) nunca tem posição coberta (zero nos 175 papéis): ela aparece só com travado e
   * descoberto. Os números vêm das colunas `coberto`, `travado` e `descoberto` de scripts/opcoes.mjs.
   */
  const PARTES_LANCADAS = [['coberto', 'Coberto'], ['travado', 'Travado'], ['descoberto', 'Descoberto']];
  function posicaoLancada(o) {
    const C = Object.fromEntries((o.colunas || []).map((k, i) => [k, i]));
    if (C.coberto === undefined) return null;
    const r = { C: { total: 0, coberto: 0, travado: 0, descoberto: 0 }, P: { total: 0, coberto: 0, travado: 0, descoberto: 0 } };
    for (const v of o.venc || []) for (const x of v.series) {
      const t = r[x[C.tipo]];
      if (!t || !fin(x[C.emAberto])) continue;
      t.total += x[C.emAberto];
      for (const [k] of PARTES_LANCADAS) t[k] += x[C[k]] || 0;
    }
    return r.C.total + r.P.total > 0 ? r : null;
  }
  function lancadasHtml(pl) {
    const linha = (tipo, rot) => {
      const t = pl[tipo];
      if (!(t.total > 0)) return '';
      const partes = PARTES_LANCADAS.filter(([k]) => !(tipo === 'P' && k === 'coberto'));
      const desc = partes.map(([k, nome]) => `${nome} ${pct(t[k] / t.total, 0)}`).join(', ');
      return `<div class="op-lanc-linha"><div class="op-lanc-rot"><b>${rot}</b><span>${qtdGrande(t.total)} em aberto</span></div>
        <div class="op-lanc-barra" role="img" aria-label="${rot}: ${desc}">${partes.map(([k, nome]) => (t[k] > 0 ? `<i class="op-l-${k}" style="flex:${t[k]}" title="${nome}: ${nf(0).format(t[k])} opções (${pct(t[k] / t.total, 1)})"></i>` : '')).join('')}</div>
        <div class="op-lanc-leg">${partes.map(([k, nome]) => `<span><i class="op-l-${k}" aria-hidden="true"></i>${nome} <b>${qtdGrande(t[k])}</b> <small>${pct(t[k] / t.total, 0)}</small></span>`).join('')}</div></div>`;
    };
    return `<div class="op-lanc"><div><h3 class="card-titulo">Em aberto, pelo lado de quem vendeu</h3><p class="card-sub">A B3 separa as opções vendidas (lançadas) em <b>coberto</b>, com a ação depositada em garantia; <b>travado</b>, com opções compradas do mesmo ativo que travam o risco; e <b>descoberto</b>, sem nenhum dos dois. Na venda (put) não existe posição coberta.</p></div>${linha('C', 'Compra (call)')}${linha('P', 'Venda (put)')}</div>`;
  }
  /*
   * Em aberto e descoberto, dia a dia (pedido do dono, 18/11/2026: "como o de ações alugadas", com a troca entre
   * call e put). Vem de o.hist (scripts/derivados.mjs, do arquivo diário dados/opcoes/), uma linha por pregão:
   * [data, em aberto da compra, descoberto da compra, em aberto da venda, descoberto da venda]. Os dias antes de
   * 18/11/2026 foram reconstituídos da B3 (scripts/opcoes-historico.mjs). Dia sem o descoberto quebra a linha.
   */
  const histOpcoesValido = (o) => (o.hist?.linhas || []).filter((x) => fin(x[1]) || fin(x[3])).length >= 2;
  function historicoOpcoesHtml(o) {
    if (!histOpcoesValido(o)) return '';
    return `<div class="card op-hist-card"><div class="card-cab"><div><h3 class="card-titulo">Em aberto e descoberto</h3><p class="card-sub" id="op-hist-sub"></p></div>
        <div class="seg" id="op-hist-tipo" role="group" aria-label="Compra ou venda"><button type="button" data-tipo="C" class="on">Compra (call)</button><button type="button" data-tipo="P">Venda (put)</button></div></div>
      <div class="card-corpo"><div class="legenda" id="op-hist-leg"></div><div class="grafico" id="g-op-hist" style="margin-top:10px"></div></div></div>`;
  }
  function desenharHistOpcoes(o) {
    const el = $('#g-op-hist');
    if (!el || !histOpcoesValido(o)) return null;
    const H = Object.fromEntries((o.hist.colunas || []).map((k, i) => [k, i]));
    const linhas = o.hist.linhas;
    const datas = linhas.map((x) => x[H.d]);
    let tipo = 'C';
    let parar = null;
    const desenhar = () => {
      parar?.();
      const tot = linhas.map((x) => x[H[`emAberto${tipo}`]]);
      const desc = linhas.map((x) => x[H[`descoberto${tipo}`]]);
      // Milhões quando o em aberto passa de um milhão; senão milhares (papel com pouca opção ficaria em 0,1).
      const maior = Math.max(0, ...tot.filter(fin));
      const [escala, unidade] = maior >= 1e6 ? [1e6, 'milhões'] : [1e3, 'mil'];
      const em = (v) => (fin(v) ? v / escala : null);
      const corT = css('--cobalto');
      const corD = css('--op-descoberto');
      $('#op-hist-sub').textContent = `${tipo === 'C' ? 'Calls' : 'Puts'} em aberto e a parte vendida a descoberto, em ${unidade === 'mil' ? 'milhares' : 'milhões'} de opções, desde ${dataBr(datas[0])}, início do arquivo`;
      $('#op-hist-leg').innerHTML = `<span><i style="background:${corT}"></i>Em aberto</span><span><i style="background:${corD}"></i>Descoberto</span>`;
      parar = G.linha(el, {
        datas,
        series: [{ nome: 'Em aberto', cor: corT, valores: tot.map(em), area: true }, { nome: 'Descoberto', cor: corD, valores: desc.map(em) }],
        altura: 240,
        zero: true,
        fmtY: (v) => num(v, unidade === 'mil' ? 0 : 1),
        fmtDica: (v) => `${num(v, unidade === 'mil' ? 0 : 1)} ${unidade}`,
      });
    };
    $('#op-hist-tipo').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-tipo]');
      if (!b || b.dataset.tipo === tipo) return;
      tipo = b.dataset.tipo;
      $$('#op-hist-tipo button').forEach((x) => x.classList.toggle('on', x === b));
      desenhar();
    });
    desenhar();
    return () => parar?.();
  }
  function opcoesHtml(t, o) {
    const r = o.resumo;
    const pl = posicaoLancada(o);
    return `<section id="s-opcoes" class="secao" style="margin-top:36px">
      <div class="secao-cab"><div><p class="sobre">Opções</p><h2 class="titulo-secao">Opções sobre ${esc(t)}</h2><p class="sub-secao">Séries com negócio no pregão de ${dataBr(o.d)} ou com posição em aberto${o.dPosicoes ? ` (posições de ${dataBr(o.dPosicoes)})` : ''}.${fin(o.preco) ? ` ${esc(t)} fechou o pregão a ${brl(o.preco)}.` : ''}</p></div></div>
      <div class="card">
        <div class="faixa-mini der-kpi">
          <div>Volume no dia<b>${r.C.volume + r.P.volume > 0 ? grande(r.C.volume + r.P.volume) : 'Sem negócios'}</b>${r.C.volume + r.P.volume > 0 ? `compra ${grande(r.C.volume)} · venda ${grande(r.P.volume)}` : 'só posições em aberto'}</div>
          <div>Negócios no dia<b>${nf(0).format(r.C.negocios + r.P.negocios)}</b>compra ${nf(0).format(r.C.negocios)} · venda ${nf(0).format(r.P.negocios)}</div>
          <div>Em aberto, compra<b>${qtdGrande(r.C.emAberto)}</b>${nf(0).format(r.C.series)} séries</div>
          <div>Em aberto, venda<b>${qtdGrande(r.P.emAberto)}</b>${nf(0).format(r.P.series)} séries</div>
        </div>
        ${pl ? lancadasHtml(pl) : ''}
      </div>
      ${historicoOpcoesHtml(o)}
      <div class="card op-grade-card">
        <div class="op-ctl">
          <div class="op-venc" id="op-venc" role="group" aria-label="Vencimento"></div>
          <div class="seg" id="op-tipo" role="group" aria-label="Tipo"><button type="button" data-tipo="C" class="on">Compra (call)</button><button type="button" data-tipo="P">Venda (put)</button></div>
          <div class="seg" id="op-faixa" role="group" aria-label="Strikes"><button type="button" data-faixa="perto" class="on">Perto do preço</button><button type="button" data-faixa="todas">Todas</button></div>
        </div>
        <div class="tabela-envolve sem-cartoes"><table class="tabela op-tabela"><thead><tr><th>Série</th><th class="num">Strike</th><th class="num">Último</th><th class="num">Var. no dia</th><th class="num">Negócios</th><th class="num">Volume</th><th class="num">Em aberto</th>${pl ? '<th class="num" title="Vendidas com a ação depositada em garantia">Coberto</th><th class="num" title="Vendidas com opções compradas do mesmo ativo que travam o risco">Travado</th><th class="num" title="Vendidas sem a ação e sem opções que travem o risco">Descoberto</th>' : ''}</tr></thead><tbody id="op-tbody"></tbody></table></div>
        <p class="mudo der-fonte" id="op-pe" style="padding:0 22px 16px"></p>
      </div>
    </section>`;
  }
  function desenharAluguel(a) {
    const serie = a.serie || [];
    const datas = serie.map((x) => x[0]);
    const comFloat = fin(a.float?.qtd) && a.float.qtd > 0;
    const valores = serie.map((x) => (fin(x[1]) ? (comFloat ? (x[1] / a.float.qtd) * 100 : x[1] / 1e6) : null));
    const taxas = serie.map((x) => (fin(x[2]) ? x[2] * 100 : null));
    return [
      G.linha($('#g-aluguel'), { datas, series: [{ nome: comFloat ? 'Do free float' : 'Alugadas', cor: css('--cobalto'), valores, area: true }], altura: 220, fmtY: (v) => (comFloat ? `${num(v, 1)}%` : num(v, 1)), fmtDica: (v) => (comFloat ? `${num(v, 2)}%` : `${num(v, 2)} milhões`) }),
      G.linha($('#g-taxa'), { datas, series: [{ nome: 'Taxa média', cor: css('--e4'), valores: taxas }], altura: 220, fmtY: (v) => `${num(v, 2)}%`, fmtDica: (v) => `${num(v, 2)}% a.a.` }),
    ];
  }
  /** A grade: um vencimento por vez, compra ou venda, com a linha do preço entre os strikes. */
  function montarOpcoes(t, o) {
    const C = Object.fromEntries((o.colunas || []).map((k, i) => [k, i]));
    const venc = o.venc || [];
    if (!venc.length) return;
    const volDe = (v) => v.series.reduce((s, x) => s + (x[C.volume] || 0), 0);
    const st = { tipo: 'C', faixa: 'perto', venc: venc.reduce((m, v) => (volDe(v) > volDe(m) ? v : m), venc[0]).d };
    const semanal = (v) => v.series.every((x) => /W\d$/.test(x[C.serie]));
    const anoDe = (d) => (d.slice(0, 4) !== String(P.hoje || '').slice(0, 4) ? `/${d.slice(2, 4)}` : '');
    $('#op-venc').innerHTML = venc.map((v) => `<button type="button" class="chip-f${v.d === st.venc ? ' on' : ''}" data-v="${v.d}" title="Vencimento em ${dataBr(v.d)}${semanal(v) ? ' (série semanal)' : ''}">${dataDM(v.d)}${anoDe(v.d)}${semanal(v) ? '<small>sem.</small>' : ''}</button>`).join('');
    const vazio = () => '<span class="mudo">—</span>';
    // Coberto, travado e descoberto de cada série (ver posicaoLancada); a put não tem coberto.
    const temLanc = C.coberto !== undefined;
    const colunas = temLanc ? 10 : 7;
    const lanc = (x) => (!temLanc ? '' : PARTES_LANCADAS.map(([k]) => `<td class="num">${(k === 'coberto' && x[C.tipo] === 'P') || !fin(x[C[k]]) || !(x[C.emAberto] > 0) ? vazio() : nf(0).format(x[C[k]])}</td>`).join(''));
    const linhaPreco = `<tr class="sep op-preco"><td colspan="${colunas}">Fechamento de ${esc(t)} no pregão: ${brl(o.preco)}</td></tr>`;
    const desenhar = () => {
      const v = venc.find((x) => x.d === st.venc) || venc[0];
      const doTipo = v.series.filter((x) => x[C.tipo] === st.tipo);
      const perto = fin(o.preco) ? doTipo.filter((x) => Math.abs(x[C.strike] / o.preco - 1) <= 0.15) : doTipo;
      const linhas = st.faixa === 'perto' && perto.length ? perto : doTipo;
      let html = ''; let marcou = !fin(o.preco);
      for (const x of linhas) {
        if (!marcou && x[C.strike] > o.preco) { html += linhaPreco; marcou = true; }
        const dentro = fin(o.preco) && (st.tipo === 'C' ? x[C.strike] < o.preco : x[C.strike] > o.preco);
        const ult = x[C.ultimo]; const ant = x[C.anterior];
        const varia = fin(ult) && fin(ant) && ant > 0 ? ult / ant - 1 : null;
        html += `<tr${dentro ? ' class="dentro"' : ''}><td><b>${esc(x[C.serie])}</b>${x[C.estilo] === 'A' ? ' <span class="chip op-estilo" title="Americana: pode ser exercida a qualquer momento até o vencimento">A</span>' : ''}</td>`
          + `<td class="num">${brl(x[C.strike])}</td><td class="num">${fin(ult) ? brl(ult) : vazio()}</td><td class="num">${fin(varia) ? deltaS(varia, 1) : vazio()}</td>`
          + `<td class="num">${x[C.negocios] ? nf(0).format(x[C.negocios]) : vazio()}</td><td class="num">${x[C.volume] ? grande(x[C.volume]) : vazio()}</td><td class="num">${fin(x[C.emAberto]) ? nf(0).format(x[C.emAberto]) : vazio()}</td>${lanc(x)}</tr>`;
      }
      if (!marcou && linhas.length) html += linhaPreco;
      $('#op-tbody').innerHTML = html || `<tr><td colspan="${colunas}" class="mudo">Nenhuma série de ${st.tipo === 'C' ? 'compra' : 'venda'} neste vencimento.</td></tr>`;
      const fora = doTipo.length - linhas.length;
      $('#op-pe').innerHTML = `${linhas.length} de ${doTipo.length} séries de ${st.tipo === 'C' ? 'compra' : 'venda'} com vencimento em ${dataBr(v.d)}${fora > 0 ? `; as outras ${fora} têm strike a mais de 15% do preço (em "Todas")` : ''}. Sombreadas: dentro do dinheiro. <b>A</b>: americana; as demais, europeias. Preço por opção, em reais; negócios e posição em aberto em opções. Série sem negócio no pregão fica sem preço. Fonte: B3, COTAHIST e Boletim Diário (cadastro de instrumentos e posições em aberto).`;
    };
    $('#op-venc').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-v]'); if (!b) return; st.venc = b.dataset.v; $$('#op-venc button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
    $('#op-tipo').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-tipo]'); if (!b) return; st.tipo = b.dataset.tipo; $$('#op-tipo button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
    $('#op-faixa').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-faixa]'); if (!b) return; st.faixa = b.dataset.faixa; $$('#op-faixa button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
    desenhar();
  }

  /* ============================================================ SOBRE A EMPRESA (CVM) */
  /*
   * historico/empresas/<PREFIXO>.json, de scripts/historico-empresas.mjs: só o que a CVM tem nos
   * formulários cadastral e de referência (fundação, atividade, controle, site, acionistas, free
   * float, empregados). Nenhum texto escrito por modelo: decisão do dono, 15/11/2026.
   */
  const perfis = new Map();
  const baixarPerfil = (prefixo) => {
    if (!perfis.has(prefixo)) {
      perfis.set(prefixo, fetch(`/historico/empresas/${encodeURIComponent(prefixo)}.json`)
        .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) perfis.delete(prefixo); return null; })
        .catch(() => { perfis.delete(prefixo); return null; }));
    }
    return perfis.get(prefixo);
  };
  /*
   * Marcas de evento no gráfico de cotação (pedido do dono, 18/11/2026: "como no TradingView", com o quarto
   * tipo e empilhando). historico/eventos/<PREFIXO>.json, de scripts/historico-eventos.mjs: fatos relevantes,
   * resultados (entrega do ITR e da DFP), aumentos de capital e, por papel, desdobramentos, grupamentos,
   * bonificações e datas com. Os dias depois da base semanal da CVM vêm do pacote (e.cvm, com o plantão da
   * B3), e as datas com que a noite ainda não pegou, de e.prov.
   */
  const eventosDe = new Map();
  const baixarEventos = (prefixo) => {
    if (!eventosDe.has(prefixo)) {
      eventosDe.set(prefixo, fetch(`/historico/eventos/${encodeURIComponent(prefixo)}.json`)
        .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) eventosDe.delete(prefixo); return null; })
        .catch(() => { eventosDe.delete(prefixo); return null; }));
    }
    return eventosDe.get(prefixo);
  };
  const NOME_PROVENTO = (tipo) => (/JRS|JCP|JUROS/i.test(tipo || '') ? 'JCP' : /REST/i.test(tipo || '') ? 'Restituição de capital' : /REND/i.test(tipo || '') ? 'Rendimento' : 'Dividendo');
  const AUMENTO_DE_CAPITAL = /aumento d[eo] capital|aumento do capital social/i;
  function marcasDaAcao(arq, e, t) {
    const out = [];
    for (const [d, titulo, link] of arq?.f || []) out.push({ data: d, tipo: 'fr', titulo, link });
    for (const [d, titulo, link] of arq?.r || []) out.push({ data: d, tipo: 'res', titulo, link });
    for (const [d, titulo, link] of arq?.c || []) out.push({ data: d, tipo: 'cap', titulo, link });
    const doPapel = arq?.papeis?.[t] || {};
    for (const [d, titulo] of doPapel.c || []) out.push({ data: d, tipo: 'cap', titulo, link: null });
    let ultimaDataCom = '';
    for (const [d, v, nome] of doPapel.d || []) {
      out.push({ data: d, tipo: 'prov', titulo: `${nome} de ${brl(v, 4)} por ação (data com)`, link: null });
      if (d > ultimaDataCom) ultimaDataCom = d;
    }
    const ateIpe = arq?.ate?.ipe || '';
    for (const x of e.cvm || []) {
      if (!x.dt || x.dt <= ateIpe) continue;
      if (x.cat === 'Fato relevante') out.push({ data: x.dt, tipo: 'fr', titulo: x.assunto || 'Fato relevante', link: x.link || null });
      else if (AUMENTO_DE_CAPITAL.test(x.assunto || '')) out.push({ data: x.dt, tipo: 'cap', titulo: x.assunto, link: x.link || null });
    }
    for (const p of e.prov || []) {
      if (p.dataCom && p.dataCom > ultimaDataCom && fin(p.valor)) out.push({ data: p.dataCom, tipo: 'prov', titulo: `${NOME_PROVENTO(p.tipo)} de ${brl(p.valor, 4)} por ação (data com)`, link: null });
    }
    return out;
  }
  const marcaHtml = (tipo) => { const T = G.MARCAS[tipo]; return `<i class="mk" style="background:var(${T.cor});color:${T.escura ? 'var(--escuro)' : '#fff'}">${T.letra}</i>`; };
  /** O pé do gráfico: a legenda, ou a lista do grupo clicado, com o documento na CVM. */
  function marcasPeHtml(pe) {
    if (pe.aberto) {
      const itens = pe.aberto.itens;
      const d0 = itens[0].data; const d1 = itens[itens.length - 1].data;
      const quando = d0 === d1 ? `em ${dataBr(d0)}` : `de ${dataBr(d0)} a ${dataBr(d1)}`;
      return `<div class="mk-aberto"><div class="mk-cab"><b>${itens.length === 1 ? 'Evento' : `${itens.length} eventos`} ${quando}</b><button type="button" class="mk-fechar" data-mk-fechar>Fechar</button></div>
        <ul class="mk-lista">${itens.map((x) => `<li>${marcaHtml(x.tipo)}<span class="mk-data">${dataBr(x.data)}</span><span class="mk-tit">${esc(G.textoDaMarca(x))}</span>${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">Documento na CVM</a>` : ''}</li>`).join('')}</ul></div>`;
    }
    const noPeriodo = pe.marcas.filter((x) => x.data >= pe.datas[0] && x.data <= pe.datas[pe.datas.length - 1]).length;
    const recado = pe.carregando ? 'Carregando os eventos…' : noPeriodo ? 'Passe o mouse numa marca para ver o que aconteceu; clique ou toque para abrir a lista com os documentos.' : 'Nenhum evento neste período.';
    const longa = pe.tipos ? ' De 5 anos para cima, só fatos relevantes e eventos de capital; resultados e proventos aparecem até 3 anos.' : '';
    return `<div class="mk-legenda">${(pe.tipos || Object.keys(G.MARCAS)).map((tp) => `<span>${marcaHtml(tp)}${G.MARCAS[tp].nome}</span>`).join('')}<span class="mk-recado">${recado}${longa} Fonte: CVM e B3.</span></div>`;
  }
  const CONTROLE = { Privado: 'Privado', 'Privado Holding': 'Privado (holding)', Estatal: 'Estatal', 'Estatal Holding': 'Estatal (holding)', Estrangeiro: 'Estrangeiro', 'Estrangeiro Holding': 'Estrangeiro (holding)' };
  /** A tabela de acionistas, num cartão de largura inteira: nome de holding não cabe na coluna da empresa. */
  function acionistasHtml(f) {
    const acion = f?.acionistas || [];
    if (!acion.length) return '';
    const temPn = acion.some((a) => fin(a.pn) && a.pn > 0);
    const pc = (v) => (fin(v) ? `${num(v, 2)}%` : '—');
    return `<div class="card"><div class="card-cab"><div><h3 class="card-titulo">Acionistas</h3><p class="card-sub">Formulário de referência à CVM${f.dataAcionistas ? `, atualizado em ${dataBr(f.dataAcionistas)}` : ''}; em % das ações</p></div></div>
      <div class="tabela-envolve" style="margin-top:6px"><table class="tabela"><thead><tr><th>Acionista</th><th class="num">ON</th>${temPn ? '<th class="num">PN</th>' : ''}<th class="num">Total</th></tr></thead><tbody>
      ${acion.map((a) => `<tr${a.grupo ? ' class="mudo"' : ''}><td>${esc(a.nome)}${a.controlador ? ' <span class="chip" title="Integra o bloco de controle">controle</span>' : ''}</td><td class="num">${pc(a.on)}</td>${temPn ? `<td class="num">${pc(a.pn)}</td>` : ''}<td class="num">${pc(a.total)}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  }
  function sobreHtml(f) {
    if (!f) return '';
    const anos = f.fundacao ? new Date().getFullYear() - Number(f.fundacao.slice(0, 4)) : null;
    const pares = [
      ['Fundação', f.fundacao ? `${dataBr(f.fundacao)}${anos > 0 ? ` (${anos} anos)` : ''}` : null],
      ['Controle', f.controle ? (CONTROLE[f.controle] || esc(f.controle)) : null],
      ['Ações em circulação', fin(f.freeFloat) ? `${num(f.freeFloat, 2)}%` : null],
      ['Empregados', fin(f.empregados) ? nf(0).format(f.empregados) : null],
      ['Acionistas', f.numeroAcionistas && [f.numeroAcionistas.pf, f.numeroAcionistas.pj, f.numeroAcionistas.institucionais].some(fin)
        ? nf(0).format((f.numeroAcionistas.pf || 0) + (f.numeroAcionistas.pj || 0) + (f.numeroAcionistas.institucionais || 0)) : null],
      ['Fim do exercício', f.encerramentoExercicio],
      ['Site', f.site ? `<a href="${esc(f.site)}" target="_blank" rel="noopener noreferrer">${esc(f.site.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : null],
    ].filter(([, v]) => v);
    return `<div class="mudo" style="font-size:12px;margin:18px 0 6px">Sobre a empresa</div>
      ${f.atividade ? `<p class="sobre-atividade">${esc(f.atividade)}</p>` : ''}
      ${pares.length ? `<dl class="dl">${pares.map(([k, x]) => `<dt>${k}</dt><dd style="font-weight:600">${x}</dd>`).join('')}</dl>` : ''}
      <p class="mudo" style="font-size:11.5px;margin:10px 0 0">Fonte: CVM, formulários cadastral e de referência.</p>`;
  }

  const Acao = {
    titulo: (t) => String(t || '').toUpperCase(),
    estado: { faixa: '1A', ibov: false, cdi: false, ev: true, dem: 'dre', per: 'anual', mult: '5A', ia: '5' },
    html(tk) {
      const t = String(tk || '').toUpperCase();
      const e = EMP[t];
      if (!e) return `<div class="wrap"><div class="card" style="padding:44px;text-align:center;margin-top:40px"><h1 class="pag-titulo">${esc(t)}</h1><p class="pag-sub" style="margin:12px auto">O site cobre as ${LISTA.length} ações e BDRs com liquidez acima de ${PISO_DO_SITE} por dia.</p><a class="btn" href="#/acoes">Ver todas as ações</a></div></div>`;
      const v = e.v || {};
      const g = e.guia;
      const r = e.risco || {};
      const ind = e.ind || {};
      const porVm = (a, b) => (b.vm || 0) - (a.vm || 0);
      // Par sem o retorno de 12 meses (a Raízen, sem a série de preço) ou sem nenhum múltiplo nem o motivo
      // de não ter (a Tupy, sem balanço no pacote) sai da tabela: a linha era só traço.
      const comNumero = (x) => fin(x.ret?.a1) && ([x.ind?.pl, x.ind?.pvp, x.ind?.roe].some(fin) || !!semMultiplo(x.ind, 'P/L') || !!semMultiplo(x.ind, 'P/VP'));
      // A outra classe da mesma empresa (PETR3 na página da PETR4) não é par: é a mesma companhia.
      const doSub = LISTA.filter((x) => x.t !== t && x.p !== e.p && x.ss === e.ss && comNumero(x)).sort(porVm);
      const pares = doSub.length >= 3 ? doSub : [];
      // O resto do setor completa a tabela até a altura do cartão ao lado (encaixar corta o que sobra):
      // subsetor de três ou quatro empresas deixava metade do cartão em branco.
      const paresUsar = [...pares, ...LISTA.filter((x) => x.t !== t && x.p !== e.p && x.s === e.s && !pares.includes(x) && comNumero(x)).sort(porVm)].slice(0, 16);
      const lentes = lentesDe(e);
      const fat = e.fat || {};
      const leque = G.leque([
        { nome: 'Valor', valor: fat.valor, cor: G.ESPECTRO[0] }, { nome: 'Qualidade', valor: fat.qualidade, cor: G.ESPECTRO[1] }, { nome: 'Crescimento', valor: fat.crescimento, cor: G.ESPECTRO[2] },
        { nome: 'Dividendos', valor: fat.dividendos, cor: G.ESPECTRO[3] }, { nome: 'Momento', valor: fat.momento, cor: G.ESPECTRO[4] }, { nome: 'Risco baixo', valor: fat.risco, cor: G.ESPECTRO[5] },
      ], { w: 380, h: 270 });
      const posts = P.posts.filter((p) => [...p.corpo, p.titulo, p.linhaFina].join(' ').includes(t) || (p.altas || []).concat(p.baixas || []).some((x) => x.t === t));
      const reg = { pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' }[v.regua] || 'P/L';
      const recTxt = g?.rec ? { compra: 'A equipe recomenda compra', neutro: 'A equipe está neutra', venda: 'A equipe recomenda venda' }[g.rec] : null;
      // Vitrine (cobrança ligada, sem o plano): o pacote diz só que existe recomendação (`guiaV`). O bloco mostra
      // isso com o rótulo e o valor de enchimento borrados, e o botão de assinar leva a origem (página do papel).
      const gv = !g?.rec ? e.guiaV || null : null;
      const temRec = !!(g?.rec || gv);
      const temAlvo = g?.rec ? fin(g.alvo) : !!gv?.alvo;
      const travaRec = temRec
        ? [`A equipe tem recomendação${temAlvo ? ' e preço-alvo' : ''} para ${t}`, 'Compra, neutro ou venda, com o alvo e o potencial, nos planos Investidor, Pro e Black.', 'investidor', { botao: 'Assinar', origem: 'papel', x: t }]
        : ['Recomendação e preço-alvo', 'A recomendação e o alvo da equipe ficam com os assinantes.', 'investidor', { origem: 'papel', x: t }];
      const cobrePrincipal = !!(e.principal && (EMP[e.principal]?.guia?.rec || EMP[e.principal]?.guiaV));
      const bdr = e.tipo === 'bdr';
      const nivel = e.ss && e.ss !== e.s ? e.ss : e.sg || '';
      const semMediana = bdr && !(e.mt?.pl || []).some((x) => fin(x) && x > 0);
      // Sem proventos na B3 nem na ficha (a B3 mistura as duas classes da Alphabet): a seção sai.
      const semProventos = bdr && !e.provB3 && !(e.prov || []).length && !(e.provFut || []).length && !(e.dyAno || []).length;
      return `<div class="wrap">
      <nav class="migalhas"><a href="#/acoes">Ações</a><span class="barra">/</span><a href="#/acoes" data-setor="${esc(e.s)}">${esc(e.s)}</a>${nivel ? `<span class="barra">/</span><span>${esc(nivel)}</span>` : ''}</nav>
      <div class="acao-topo" id="acao-topo">
        ${logo(t, 'xl')}
        <div>
          <div class="acao-nome"><h1>${esc(e.n)}</h1><span class="ticker">${esc(t)}</span>${e.classe ? `<span class="chip" title="Classe da ação">${esc(e.classe)}</span>` : ''}${e.tipo === 'bdr' ? `<span class="chip" title="Recibo negociado na B3 de ação listada fora do Brasil">BDR${e.us ? ` de ${esc(e.us)}` : ''}</span>` : ''}</div>
          <div class="acao-sub"><span>${esc(e.razao || (bdr ? tituloProprio(e.cadastro?.nome || '') : ''))}</span><span class="mudo">${esc(e.sg || e.ss || '')}</span>${(e.indices || []).slice(0, 3).map((x) => `<span class="chip">${esc(x.nome)} ${num(x.peso, 2)}%</span>`).join('')}${e.outras?.length ? `<span class="mudo">Também negocia como ${e.outras.map((o) => `<a href="${linkAcao(o)}">${esc(o)}</a>`).join(', ')}</span>` : ''}</div>
        </div>
        <div class="acao-dir">
          <div class="acao-preco"><div class="preco-g" data-vp="${esc(t)}">${brl(e.preco)}</div><div class="preco-var"><span data-vds="${esc(t)}">${deltaS(e.ret?.d1, 2)}</span> <span class="mudo" style="font-weight:500;font-size:13px">no dia</span></div><div class="preco-meta" data-vq>${ROTULO_PRECO}</div></div>
          <div class="acao-acoes">${botaoSeguir(SEGUINDO, t, 'Seguir')}<button class="btn" type="button" data-assinar="alerta">${IC.sino}Alerta</button><a class="btn" href="${linkComparar([t, ...paresDe(e, 2)])}">${IC.comparar}Comparar</a></div>
        </div>
      </div>

      <div class="subnav-envolve" id="subnav-envolve"><nav class="subnav" id="subnav">
        <a href="#s-cotacao" class="on">Cotação</a><a href="#s-visao">Nossa visão</a><a href="#s-raiox">Raio-X</a><a href="#s-valuation">Valuation</a><a href="#s-resultados">Resultados</a><a href="#s-indicadores">Indicadores</a>${semProventos ? '' : '<a href="#s-proventos">Proventos</a>'}<a href="#s-noticias">Notícias</a><a href="#s-empresa">Empresa</a>
        <span class="mini">${logo(t, 's')}<b>${esc(t)}</b><span class="tn">${brl(e.preco)}</span>${deltaS(e.ret?.d1, 2)}${recChip(g?.rec)}</span>
      </nav></div>

      <section id="s-cotacao" class="card">
        <div class="cot-cab"><div class="cot-ret">${[['1 mês', e.ret?.m1], ['6 meses', e.ret?.m6], ['No ano', e.ret?.ytd], ['12 meses', e.ret?.a1], ['5 anos', e.ret?.a5]].filter(([, x]) => !bdr || fin(x)).map(([k, x]) => `<span>${k}<b class="${cls(x)}">${pct(x, 1, true)}</b></span>`).join('')}</div>
          <div class="ctl">${bdr && e.us ? `<div class="seg" id="ga-fontes" role="group" aria-label="O que o gráfico avançado mostra" style="display:none"><button type="button" class="on" data-fonte="bdr" aria-pressed="true" title="O BDR na B3, em reais">${esc(t)} <span style="opacity:.6;font-weight:500">R$</span></button><button type="button" data-fonte="fora" aria-pressed="false" title="A ação ${e.cadastro?.bolsas?.[0] ? `na ${esc(e.cadastro.bolsas[0])}` : 'lá fora'}, em dólares">${esc(e.us)} <span style="opacity:.6;font-weight:500">US$</span></button></div>` : ''}<button class="comp" id="btn-ga" type="button" aria-pressed="false" title="Velas, volume, indicadores e ferramentas de desenho, no estilo do TradingView">${IC.velas}Gráfico avançado</button>${bdr ? '' : '<button class="comp" data-comp="ev" type="button" title="Fatos relevantes, resultados, eventos de capital e proventos"><i style="background:var(--e5)"></i>Eventos</button>'}<button class="comp" data-comp="ibov" type="button"><i style="background:var(--tinta-4)"></i>Ibovespa</button><button class="comp" data-comp="cdi" type="button"><i style="background:var(--e4)"></i>CDI</button><div class="seg" id="faixas">${FAIXAS.map((f) => `<button type="button" data-f="${f}"${f === Acao.estado.faixa ? ' class="on"' : ''}>${rotuloFaixa(f)}</button>`).join('')}</div></div></div>
        <div class="card-corpo" id="cot-corpo" style="padding-top:10px"><p class="mudo" id="ret-periodo" style="margin:0 0 8px;font-size:13px"></p><div class="grafico" id="g-preco"></div><div class="marcas-pe" id="marcas-pe"></div></div>
        <div class="card-corpo" id="ga-casa" style="padding-top:10px;display:none"></div>
        <div class="faixa-mini"><div>Mínima de 52 semanas<b>${brl(r.min52)}</b></div><div>Máxima de 52 semanas<b>${brl(r.max52)}</b></div><div>Valor de mercado<b>${grande(e.vm)}</b></div><div>Liquidez média diária<b>${grande(e.liq)}</b></div></div>
      </section>

      <section id="s-visao" class="secao" style="margin-top:28px">
        <div class="secao-cab"><div><p class="sobre">Nossa visão</p><h2 class="titulo-secao">O que a The Link Research diz de ${esc(e.n)}</h2></div></div>
        <div class="visao${bdr && !temRec ? ' visao-2' : ''}">
          ${bdr && !temRec ? '' : pro(`<div class="card painel" style="height:100%">
            <div class="painel-rot"><span>Recomendação da equipe</span><img src="/research/marca/the-link-research_assinatura_${document.documentElement.dataset.tema === 'escuro' ? 'negativo' : 'cor'}.svg" alt="The Link Research"></div>
            ${g?.rec ? `<div>${recChip(g.rec, true)}</div><h3>${esc(recTxt)}</h3>` : gv ? '<div><span class="rec rec-oculta g">Recomendação</span></div><h3>A equipe tem recomendação</h3>' : cobrePrincipal ? `<h3>A equipe cobre a ${esc(e.principal)}</h3><p>A recomendação e o preço-alvo da equipe são da ${esc(e.principal)}, a classe mais negociada da empresa: o alvo de uma classe não vale para a outra.</p><a class="mais" href="${linkAcao(e.principal)}">Ver a ${esc(e.principal)} ${IC.seta}</a>` : e.tipo === 'bdr' ? '<h3>Ainda sem recomendação</h3><p>A equipe ainda não publicou recomendação para este BDR.</p>' : '<h3>Fora da cobertura dos analistas</h3><p>A equipe ainda não publicou recomendação para esta ação. O Sistema de valor ao lado cobre a bolsa inteira.</p>'}
            ${fin(g?.alvo) ? `<div><div class="mudo" style="font-size:12px;margin-bottom:6px">Nosso preço-alvo</div><div class="alvo-grande"><b>${brl(g.alvo)}</b><span class="${cls(g.potencial)}">${pct(g.potencial, 0, true)}</span></div>${alvoBarra(e.preco, g.alvo)}<div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--tinta-3)"><span>Hoje ${brl(e.preco)}</span><span>Alvo ${brl(g.alvo)}</span></div></div>` : g?.rec ? '<p class="mudo">Sem preço-alvo publicado nesta edição.</p>' : gv?.alvo ? '<div><div class="mudo" style="font-size:12px;margin-bottom:6px">Nosso preço-alvo</div><div class="alvo-grande"><b>R$ 00,00</b><span>00%</span></div><div class="oculta-barra" style="width:100%;margin:10px 0"></div></div>' : ''}
          </div>`, ...travaRec)}
          ${bdr ? consensoBdrHtml(e, g) : pro(`<div class="card painel" style="height:100%">
            <div class="painel-rot"><span>Sistema de valor</span><span class="chip">quantitativo</span></div>
            ${e.principal && !e.v ? `<div><span class="chip">Pela ${esc(e.principal)}</span></div><h3>O Sistema lê a ${esc(e.principal)}</h3><p>A régua compara o preço da classe mais negociada com a história da empresa; a leitura da ${esc(e.principal)} vale para a companhia.</p><a class="mais" href="${linkAcao(e.principal)}">Ver a leitura ${IC.seta}</a>` : `${v.veredito ? `<div>${chipV(v.veredito, true)}</div>` : v.vV ? `<div>${chipOculto(true)}</div>` : '<div><span class="chip">Fora da régua</span></div>'}
            <h3>${esc(v.explicacao?.titulo || (v.vV ? 'O Sistema tem leitura desta ação' : 'Sem avaliação'))}</h3>
            <p>${esc(v.explicacao?.texto || '')}</p>`}
          </div>`, 'Leitura do Sistema de valor', 'A leitura e a explicação ficam com os assinantes.', 'investidor', { botao: 'Assinar', origem: 'papel', x: t })}
          <div class="card painel prisma-card">
            <div class="painel-rot"><span>Fatores da ${bdr ? 'companhia' : 'ação'}</span><span style="color:var(--escuro-tinta-3)">${e.fatEntre === 'bdrs' ? 'percentil entre os BDRs' : 'percentil no mercado'}</span></div>
            <div class="leque">${leque}</div>
          </div>
        </div>
      </section>

      <section id="s-raiox" class="secao" style="margin-top:36px">
        <div class="secao-cab"><div><p class="sobre">Raio-X</p><h2 class="titulo-secao">Resumo dos fundamentos</h2><p class="sub-secao">Valor, lucro, dividendos, endividamento, rentabilidade e ${bdr ? 'o dólar no retorno' : 'sensibilidade a juros'}.${e.base?.fim ? ` Balanços de 12 meses até ${dataBr(e.base.fim)}.` : ''}</p></div></div>
        <div class="lentes">${lentes.map(lenteHtml).join('')}</div>
      </section>

      <section id="s-valuation" class="secao grade g-75" style="margin-top:36px">
        <div class="card encher" style="--grafico-min:260px"><div class="card-cab"><div><h3 class="card-titulo" id="mult-titulo">${reg} mês a mês</h3><p class="card-sub" id="mult-sub">Com a mediana do período</p></div><div class="seg" id="mult-faixas" role="group" aria-label="Janela">${[['5A', '5A'], ['10A', '10A'], ['MAX', 'Máx']].map(([k, r]) => `<button type="button" data-f="${k}"${k === Acao.estado.mult ? ' class="on"' : ''}>${r}</button>`).join('')}</div></div><div class="card-corpo"><div class="grafico" id="g-multiplo"></div><p class="mult-nota" id="mult-nota"></p></div></div>
        <div class="card"><div class="card-cab"><div><h3 class="card-titulo">Múltiplos e indicadores</h3><p class="card-sub">12 meses até ${dataBr(e.base?.fim)}</p></div></div>
          <div class="tabela-envolve" style="margin-top:10px"><table class="tabela"><thead><tr><th>Múltiplo</th><th class="num">Hoje</th>${semMediana ? '' : '<th class="num">Mediana 5 anos</th><th class="num">Diferença</th>'}</tr></thead><tbody id="mult-tbody">${multLinhasHtml(e, e.mt, { semMediana })}</tbody></table></div>
          <div class="card-corpo"><dl class="dl">${[['Dividend yield 12m', pct(ind.dy), 'dy'], ['ROE', pct(ind.roe), 'roe'], ['ROIC', pct(ind.roic), 'roic'], ['Margem bruta', pct(ind.mBruta), 'margemBruta'], ['Margem EBITDA', pct(ind.mEbitda), 'margemEbitda'], ['Margem líquida', pct(ind.mLiq), 'margemLiquida'], ['Liquidez corrente', num(ind.liqCorrente, 2), 'liquidezCorrente'], ['CAGR receita 5 anos', pct(ind.cagrR5)], ['CAGR lucro 5 anos', pct(ind.cagrL5)], ['Beta 1 ano', num(r.beta1a, 2)], ['Volatilidade 1 ano', pct(r.vol1a, 0)]].filter(([, x]) => !bdr || x !== '—').map(([k, x, ia]) => `<dt${ia ? ` data-ia="${ia}"` : ''}>${k}</dt><dd${ia ? ` data-ia="${ia}"` : ''}>${x}</dd>`).join('')}</dl></div></div>
      </section>

      <section id="s-resultados" class="secao" style="margin-top:36px">
        <div class="secao-cab"><div><p class="sobre">Resultados</p><h2 class="titulo-secao">Demonstrações financeiras</h2><p class="sub-secao" id="res-sub">Demonstrações entregues à CVM${fraseDoTrimestre(v)}.</p></div>${e.proximoBalanco ? `<span class="chip">Próximo balanço: ${dataBr(e.proximoBalanco.data)}${e.proximoBalanco.hora ? ` · ${esc(e.proximoBalanco.hora)}` : ''}</span>` : ''}</div>
        <div class="res-ctl">
          <div class="seg" id="res-dem" role="group" aria-label="Demonstração">${Object.entries(DEMONSTRACOES).map(([k, d]) => `<button type="button" data-dem="${k}"${k === Acao.estado.dem ? ' class="on"' : ''}>${d.nome}</button>`).join('')}</div>
          <div class="seg" id="res-per" role="group" aria-label="Período">${[['anual', 'Anual'], ['trimestral', 'Trimestral']].map(([k, r]) => `<button type="button" data-per="${k}"${k === Acao.estado.per ? ' class="on"' : ''}>${r}</button>`).join('')}</div>
          <span class="res-un" id="res-un"></span>
          <button type="button" class="btn res-csv" id="res-csv">${IC.baixar}Baixar planilha</button>
        </div>
        <div class="grade g-2">
          <div class="card"><div class="card-cab"><h3 class="card-titulo" id="res-t-receita">Receita líquida</h3></div><div class="card-corpo"><div class="grafico" id="g-receita"></div></div></div>
          <div class="card"><div class="card-cab"><h3 class="card-titulo">Lucro líquido dos controladores</h3></div><div class="card-corpo"><div class="grafico" id="g-lucro"></div></div></div>
        </div>
        <div class="card res-card" style="margin-top:18px">
          <div class="res-trava" id="res-trava">${IC.cadeado}<p>Visitante vê os últimos ${RES_VISIVEL.anual} exercícios e ${RES_VISIVEL.trimestral} trimestres. O histórico completo, ano a ano e trimestre a trimestre, e a planilha são dos assinantes.</p><a class="btn btn-cobalto" href="#/planos">Ver planos</a></div>
          <div class="tabela-envolve res-envolve" id="res-tabela"><div class="res-vazio">Carregando as demonstrações…</div></div>
          <p class="res-pe" id="res-pe"></p>
        </div>
      </section>

      <section id="s-indicadores" class="secao" style="margin-top:36px">
        <div class="secao-cab"><div><p class="sobre">Indicadores</p><h2 class="titulo-secao">Indicadores ano a ano</h2><p class="sub-secao" id="ia-sub">Cada exercício com o preço do último pregão do ano.</p></div>
          <div class="seg" id="ia-janela" role="group" aria-label="Janela">${[['5', '5 anos'], ['10', '10 anos'], ['MAX', 'Desde 2010']].map(([k, r]) => `<button type="button" data-j="${k}"${k === (Acao.estado.ia || '5') ? ' class="on"' : ''}>${r}</button>`).join('')}</div></div>
        <div class="grade g-2">
          <div class="card"><div class="card-cab"><div><h3 class="card-titulo">Lucro e cotação</h3><p class="card-sub" id="ia-lc-sub">Os dois em base 100 no primeiro ano da janela</p></div></div><div class="card-corpo"><div class="ia-legenda" id="ia-lc-leg"></div><div class="grafico" id="g-lucro-cot"></div></div></div>
          <div class="card"><div class="card-cab"><div><h3 class="card-titulo">Payout</h3><p class="card-sub">Proventos declarados sobre o lucro do exercício</p></div></div><div class="card-corpo"><div class="grafico" id="g-payout"></div></div></div>
        </div>
        <div class="card res-card" style="margin-top:18px">
          <div class="res-trava" id="ia-trava">${IC.cadeado}<p>Visitante vê os últimos ${RES_VISIVEL.anual} exercícios. O histórico completo dos indicadores é dos assinantes.</p><a class="btn btn-cobalto" href="#/planos">Ver planos</a></div>
          <div class="tabela-envolve res-envolve" id="ia-tabela"><div class="res-vazio">Carregando os indicadores…</div></div>
          <p class="res-pe" id="ia-pe"></p>
        </div>
      </section>

      ${semProventos ? '' : `<section id="s-proventos" class="secao grade g-57" style="margin-top:36px">
        <div class="card encher" style="--grafico-min:160px"><div class="card-cab"><div><h3 class="card-titulo">Dividend yield por ano</h3><p class="card-sub">Na escala de ações de hoje; o ano corrente vai até ${dataDM(P.dataPreco)}</p></div></div><div class="card-corpo"><div class="grafico" id="g-dy"></div></div></div>
        <div class="card encaixe" id="acao-proventos"><div class="card-cab"><div><h3 class="card-titulo">${bdr ? 'Proventos pagos ao BDR' : 'Proventos declarados'}</h3><p class="card-sub">${bdr ? `Em reais por BDR, já sem o imposto retido lá fora${(e.prov || []).some((p) => p.aj) ? '; os de antes do desdobramento, na unidade de hoje' : ''}` : 'Os próximos pagamentos e os últimos dois anos'}</p></div></div>
          <div class="tabela-envolve" style="margin-top:10px"><table class="tabela"><thead><tr><th>Data com</th><th>Tipo</th><th class="num">Valor por ${bdr ? 'BDR' : 'ação'}</th><th class="num">Pagamento</th></tr></thead><tbody>
          ${[...(e.provFut || []).filter((p) => p.pagamento && p.pagamento >= P.hoje), ...(e.prov || [])].slice(0, 9).map((p) => `<tr><td>${dataBr(p.dataCom)}</td><td class="mudo">${/JRS|JCP/.test(p.tipo) ? 'JCP' : 'Dividendo'}</td><td class="num">${brl(p.valor, 4)}</td><td class="num ${p.pagamento && p.pagamento >= P.hoje ? 'alta' : 'mudo'}">${p.pagamento ? dataBr(p.pagamento) : 'a definir'}</td></tr>`).join('') || `<tr><td colspan="4" class="mudo">${bdr ? 'Sem proventos pagos ao BDR nos últimos 12 meses.' : 'Sem proventos nos últimos dois anos.'}</td></tr>`}
          </tbody></table></div></div>
      </section>`}

      <section id="s-noticias" class="secao" style="margin-top:36px">
        <div class="secao-cab"><div><p class="sobre">Notícias</p><h2 class="titulo-secao">O que saiu sobre ${esc(e.n)}</h2><p class="sub-secao">${bdr ? 'Abertura e fechamento da The Link Research que citaram o BDR, comunicados da empresa à SEC e manchetes da imprensa brasileira com o nome dela, do mais recente para o mais antigo.' : 'Abertura e fechamento da The Link Research que citaram a ação, comunicados à CVM e manchetes da imprensa, do mais recente para o mais antigo.'}</p></div></div>
        <div class="card">${noticiasDaAcao(e, t, posts)}</div>
      </section>

      <section id="s-empresa" class="secao grade g-57" style="margin-top:36px">
        <div class="card"><div class="card-cab"><div><h3 class="card-titulo">A empresa</h3><p class="card-sub">${bdr ? `Cadastro na SEC (Estados Unidos) e na B3` : 'Cadastro na B3 e na CVM'}</p></div></div><div class="card-corpo">
          <dl class="dl">${(bdr ? [
            ['Companhia', esc(tituloProprio(e.cadastro?.nome || e.pregao || '') || '—')],
            ['Negociada em', `${esc([...new Set(e.cadastro?.bolsas || [])].join(', ') || '—')}${e.us ? ` · ${esc(e.us)}` : ''}`],
            ['Sede', esc(sedeTxt(e.cadastro?.sede))],
            ['Atividade (SEC)', esc(e.cadastro?.atividade || '—')],
            ['Fim do exercício', fimExercicioTxt(e.cadastro?.fimExercicio)],
            ['Setor na B3', esc(e.s || '—')],
            ...(e.ss ? [['Segmento no Guia de BDRs', esc(e.ss)]] : []),
            ['Ações da companhia', qtdGrande(e.acoesLaFora)],
            ['Paridade', paridadeTxt(e.paridade)],
            ['Valor de mercado', grande(e.vm)],
          ].filter(([, x]) => x !== '—') : [['Razão social', esc(e.razao || '—')], ['CNPJ', String(e.cnpj || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') || '—'], ['Setor', esc(e.s || '—')], ['Subsetor', esc(e.ss || '—')], ['Segmento', esc(e.sg || '—')], ['Ações emitidas', fin(e.acoes) ? nf(0).format(e.acoes) : '—'], ['Valor de mercado', grande(e.vm)]]).map(([k, x]) => `<dt>${k}</dt><dd style="font-weight:600">${x}</dd>`).join('')}</dl>
          ${e.indices?.length ? `<div class="mudo" style="font-size:12px;margin:16px 0 8px">Nos índices da B3</div><div class="indices">${e.indices.map((x) => `<div class="indice"><span>${esc(x.nome)}</span><b>${num(x.peso, 2)}%</b></div>`).join('')}</div>` : ''}
          <div id="acao-sobre"></div>
          ${e.raioX?.length ? `<div class="mudo" style="font-size:12px;margin:18px 0 6px">Em frases curtas</div><ul class="noticias">${e.raioX.slice(0, 5).map((x) => `<li style="display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--linha-2);font-size:13px;color:var(--tinta-2)"><i style="flex:none;width:8px;height:8px;border-radius:50%;margin-top:6px;background:${x.tom === 'positivo' ? 'var(--alta-viva)' : x.tom === 'negativo' ? 'var(--baixa-viva)' : 'var(--tinta-4)'}"></i><span>${esc(x.texto)}</span></li>`).join('')}</ul>` : ''}
        </div></div>
        <div class="card encaixe" id="acao-pares"><div class="card-cab"><div><h3 class="card-titulo">Pares</h3><p class="card-sub">${esc(pares.length >= 3 ? e.ss : e.s)}</p></div>${paresUsar.length ? `<a class="mais" href="${linkComparar([t, ...paresUsar.slice(0, 3).map((x) => x.t)])}">Comparar ${IC.seta}</a>` : ''}</div>
          <div class="tabela-envolve" style="margin-top:10px"><table class="tabela"><thead><tr><th>Empresa</th>${bdr ? '<th class="num">P/L</th><th class="num">P/VP</th><th class="num">ROE</th>' : '<th>Equipe</th><th>Sistema</th><th class="num">P/L</th>'}<th class="num">DY</th><th class="num">12 meses</th></tr></thead><tbody>
          ${paresUsar.map((x, i) => `${pares.length && i === pares.length ? `<tr class="sep"><td colspan="6">Outras de ${esc(e.s)}</td></tr>` : ''}<tr class="link" data-t="${x.t}"><td>${empCel(x)}</td>${bdr ? `<td class="num">${multOuMotivo(x.ind, 'P/L', x.ind?.pl)}</td><td class="num">${multOuMotivo(x.ind, 'P/VP', x.ind?.pvp, 2)}</td><td class="num">${fin(x.ind?.roe) ? pct(x.ind.roe, 0) : semMultiplo(x.ind, 'ROE') ? `<span class="mudo">${semMultiplo(x.ind, 'ROE')}</span>` : '—'}</td>` : `<td>${recChip(x.guia?.rec) || '<span class="mudo">—</span>'}</td><td>${chipV(x.v?.veredito) || '<span class="mudo">—</span>'}</td><td class="num">${multOuMotivo(x.ind, 'P/L', x.ind?.pl)}</td>`}<td class="num">${pct(x.ind?.dy)}</td><td class="num">${deltaS(x.ret?.a1, 0)}</td></tr>`).join('')}
          </tbody></table></div></div>
      </section>
      <div id="acao-acionistas" style="margin-top:18px"></div>
      </div>`;
    },
    montar(tk) {
      const t = String(tk || '').toUpperCase();
      const e = EMP[t];
      if (!e) return;
      marcarVisto(t);
      const v = e.v || {};
      const est = Acao.estado;
      // Cada desenho tem a sua vez: o 5A que ainda baixa não pode desenhar por cima do 1M clicado
      // depois, nem na página seguinte.
      let vez = 0; let vivo = true;
      // Marcas de evento: a faixa fica reservada enquanto o arquivo carrega; BDR não tem arquivo.
      const comEventos = e.tipo !== 'bdr' && !!e.p;
      let eventos;
      const pe = { marcas: null, datas: null, aberto: null, carregando: false };
      const desenharPe = () => { const el = $('#marcas-pe'); if (el) el.innerHTML = pe.marcas ? marcasPeHtml(pe) : ''; };
      $('#marcas-pe')?.addEventListener('click', (ev) => { if (ev.target.closest('[data-mk-fechar]')) { pe.aberto = null; desenharPe(); } });
      if (comEventos) baixarEventos(e.p).then((d) => { if (!vivo) return; eventos = d; if (est.ev) desenharPreco(); });
      const desenharPreco = async () => {
        const minha = ++vez;
        const curta = serieDe(t);
        if (!curta) return;
        let datas = P.datas; let s = curta; let ibov = P.benchmarks.BOVA11.c; let cdi = P.benchmarks.CDI.c; let arq = null;
        if (LONGAS.has(est.faixa)) {
          $('#ret-periodo').textContent = 'Carregando o histórico…';
          const [cal, doPapel, doIbov, doCdi] = await Promise.all([calendario(), baixarLongo(t), est.ibov ? baixarLongo('IBOV') : null, est.cdi ? baixarLongo('CDI') : null]);
          if (!vivo || minha !== vez) return;
          // Sem o calendário (arquivo que não veio), fica a série curta inteira, e o texto diz desde quando.
          if (cal) { arq = doPapel; datas = cal.datas; s = emendar(cal, doPapel, curta); ibov = indiceAteOFim(cal, doIbov, ibov); cdi = emendar(cal, doCdi, cdi); }
        }
        const k0 = inicioDaJanela(est.faixa, datas);
        // Ação com menos história que a janela (estreou em 2021 e alguém pediu 10A): o desenho começa no
        // primeiro pregão com preço, e não deixa os anos de antes em branco à esquerda. Ibovespa e CDI
        // saem do mesmo pregão; antes o índice era medido desde o começo da janela, e a comparação punha
        // períodos diferentes lado a lado.
        const i0 = Math.max(0, s.slice(k0).findIndex(fin));
        const kc = k0 + i0;
        const vs = s.slice(kc); const base = vs[0];
        const comp = est.ibov || est.cdi;
        const periodo = i0 > 0 || est.faixa === 'MAX' || (LONGAS.has(est.faixa) && datas === P.datas) ? `desde ${dataBr(datas[kc])}` : `em ${NOME_DA_FAIXA[est.faixa]}`;
        const notas = herdados(arq, datas[kc]);
        $('#ret-periodo').innerHTML = `<b class="${cls(vs[vs.length - 1] / base - 1)}">${pct(vs[vs.length - 1] / base - 1, 1, true)}</b> ${periodo}${est.ibov ? ` · Ibovespa ${pct(variacaoDe(ibov, kc), 1, true)}` : ''}${est.cdi ? ` · CDI ${pct(variacaoDe(cdi, kc), 1, true)}` : ''}${notas.length ? ` · ${notas.join(' · ')}` : ''}`;
        const series = comp ? [{ nome: t, cor: css('--cobalto'), valores: normalizar(vs), area: true }] : [{ nome: t, cor: css('--cobalto'), valores: vs, area: true }];
        if (est.ibov) series.push({ nome: 'Ibovespa', cor: css('--tinta-4'), valores: normalizar(ibov.slice(kc)) });
        if (est.cdi) series.push({ nome: 'CDI', cor: css('--e4'), valores: normalizar(cdi.slice(kc)), tracejada: true });
        // Um observador de tamanho por vez: cada clique criava outro, e os velhos redesenhavam a série
        // antiga quando a janela mudava de largura.
        pararPreco?.();
        const dt = datas.slice(kc);
        // undefined: o arquivo ainda carrega (faixa reservada); null: sem arquivo, só o que o pacote trouxer.
        // De 5 anos para cima, só fato relevante e evento de capital (pedido do dono, 18/11/2026): resultado e
        // provento, quatro ou mais por ano cada, punham a faixa em quatro andares no Máx da PETR4.
        const tipos = LONGAS.has(est.faixa) ? ['fr', 'cap'] : null;
        let marcas = comEventos && est.ev ? (eventos === undefined ? [] : marcasDaAcao(eventos, e, t).filter((x) => !tipos || tipos.includes(x.tipo))) : null;
        if (marcas && eventos === null && !marcas.length) marcas = null;
        Object.assign(pe, { marcas, datas: dt, aberto: null, carregando: eventos === undefined, tipos });
        desenharPe();
        pararPreco = G.linha($('#g-preco'), { datas: dt, series, altura: 320, fmtY: comp ? (x) => pct(x, 0, true) : (x) => num(x, x >= 100 ? 0 : 2), fmtDica: comp ? (x) => pct(x, 1, true) : (x) => brl(x), marcas, aoMarca: (g) => { pe.aberto = g; desenharPe(); } });
      };
      let pararPreco = null;
      aoSair(() => { vivo = false; pararPreco?.(); });
      desenharPreco();
      $('#faixas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; est.faixa = b.dataset.f; $$('#faixas button').forEach((x) => x.classList.toggle('on', x === b)); desenharPreco(); });
      $$('.comp[data-comp]').forEach((b) => { b.classList.toggle('on', !!est[b.dataset.comp]); b.addEventListener('click', () => { est[b.dataset.comp] = !est[b.dataset.comp]; b.classList.toggle('on', est[b.dataset.comp]); desenharPreco(); }); });
      /*
       * Gráfico avançado (pedido do dono, 23/11/2026: "na página de cada ação, sendo ativável, não por
       * default"): o botão troca o gráfico de linha por velas, volume, indicadores e desenhos
       * (research/grafico-avancado.js). A escolha fica no navegador de quem clicou; quem nunca clicou vê
       * sempre o gráfico de linha. Os botões de Eventos, Ibovespa, CDI e janela são do gráfico de linha e
       * somem enquanto o avançado está ligado (ele tem os dele).
       * No BDR, a chave ao lado do botão troca o BDR pela ação lá fora, em dólares (baixarVelasFora). A troca
       * remonta o gráfico, e os desenhos de cada um ficam separados, porque a chave deles é o código. Abre sempre
       * no BDR, que é o papel da página.
       */
      const ga = { ligado: false, parar: null, fonte: 'bdr' };
      const bolsaFora = e.cadastro?.bolsas?.[0] || null;
      // As marcas do Prisma no gráfico avançado (desde 24/11/2026, quando o gráfico do modo Pro passou a ser este): o
      // alvo da equipe só na visão de assinante (aqui ele está atrás da trava), as 52 semanas e o perfil de opções,
      // que chega com o arquivo de derivados, às vezes depois do gráfico (definirPrisma troca sem remontar).
      let derivadosGa = null;
      const prismaGa = () => {
        const g = e.guia; const r = e.risco; const o = derivadosGa?.opcoes;
        return {
          alvo: document.body.classList.contains('assinante') && fin(g?.alvo) ? { preco: g.alvo, rotulo: `Alvo da equipe ${pct(g.potencial, 0, true)}`, nome: 'Preço-alvo da equipe' } : null,
          faixa52: fin(r?.max52) && fin(r?.min52) ? { max: r.max52, min: r.min52 } : null,
          opcoes: opcoesValem(o) ? window.PrismaGraficoAvancado?.perfilDeOpcoes?.(o) || null : null,
        };
      };
      baixarDerivados(t).then((d) => {
        derivadosGa = d;
        if (vivo && ga.ligado && ga.fonte !== 'fora' && opcoesValem(d?.opcoes)) ga.controles?.definirPrisma?.(prismaGa());
      }).catch(() => {});
      // O "Ver como" trocado com o gráfico aberto: o alvo da equipe entra ou sai junto com a trava.
      let gaAssinante = document.body.classList.contains('assinante');
      const vigiaVerComo = new MutationObserver(() => {
        const agora = document.body.classList.contains('assinante');
        if (agora === gaAssinante) return;
        gaAssinante = agora;
        if (ga.ligado && ga.fonte !== 'fora') ga.controles?.definirPrisma?.(prismaGa());
      });
      vigiaVerComo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      aoSair(() => vigiaVerComo.disconnect());
      const opGa = () => {
        ga.controles = null;
        if (ga.fonte === 'fora' && e.us) {
          let arq = null;
          return {
            t: e.us, sub: `${bolsaFora || 'Lá fora'} · US$`, eventos: null,
            carregar: async () => {
              const [a, q] = await Promise.all([baixarVelasFora(e.us), cotacaoDeFora(e.us)]);
              arq = a;
              const dia = comVelaDeFora(window.PrismaGraficoAvancado.velasForaDoArquivo?.(arq) || null, q);
              ga.ultimaVela = chaveDaUltimaVela(dia);
              return dia;
            },
            pe: (d) => {
              const b = arq?.bolsa || bolsaFora; const h = d.doDia;
              const hoje = !h ? '' : h.aberta && h.em
                ? `; ${h.n > 1 ? `as velas depois de ${dataBr(h.de)} são do Yahoo, e a de ${dataBr(h.d)} está` : `a de ${dataBr(h.d)} está`} aberta, com o último preço das ${horaBr(h.em)} (horário de Brasília)`
                : `; ${h.n > 1 ? `as velas depois de ${dataBr(h.de)} são` : `a de ${dataBr(h.d)} é`} do Yahoo, até o arquivo da noite`;
              return `Velas do fechamento diário de ${esc(e.us)} ${b ? `na ${esc(b)}` : 'lá fora'}, em dólares, até ${dataBr(h ? h.de : d.d.at(-1))}, ajustadas por desdobramento e grupamento (Yahoo Finance)${hoje}.`;
            },
            controles: (c) => { ga.controles = c; },
          };
        }
        return {
          t, ...(e.tipo === 'bdr' && e.us ? { sub: 'B3 · R$' } : {}),
          prisma: prismaGa(),
          carregar: async () => { const dia = comVelaDoDia(await velasDoPapel(t), t); ga.ultimaVela = chaveDaUltimaVela(dia); return dia; },
          eventos: comEventos ? () => baixarEventos(e.p).then((d) => marcasDaAcao(d, e, t)) : null,
          controles: (c) => { ga.controles = c; },
        };
      };
      // De 5 em 5 minutos no pregão o navegador atualiza o preço do topo (atualizarAoVivo, que avisa com
      // 'prisma:precos'); o gráfico avançado aberto no papel da B3 recebe a vela de hoje refeita, sem remontar: a
      // janela, os indicadores e os desenhos ficam. Só quando a última vela mudou.
      const aoPreco = async () => {
        const c = ga.controles;
        if (!c || !ga.ligado || ga.fonte === 'fora') return;
        const dia = comVelaDoDia(await velasDoPapel(t), t);
        const chave = chaveDaUltimaVela(dia);
        if (!vivo || ga.controles !== c || ga.fonte === 'fora' || !chave || chave === ga.ultimaVela) return;
        ga.ultimaVela = chave;
        c.novosDados(dia);
      };
      document.addEventListener('prisma:precos', aoPreco);
      aoSair(() => document.removeEventListener('prisma:precos', aoPreco));
      // Com a ação lá fora no gráfico, a vela de hoje dela é refeita de 5 em 5 minutos pelo Yahoo, também sem
      // remontar. O preço de lá anda até as 18h de Brasília, depois do fim do ao vivo da B3, e por isso não espera
      // o 'prisma:precos'.
      const aoPrecoFora = async () => {
        const c = ga.controles;
        if (!c || !ga.ligado || ga.fonte !== 'fora' || !e.us || document.hidden) return;
        const [a, q] = await Promise.all([baixarVelasFora(e.us), cotacaoDeFora(e.us)]);
        const dia = comVelaDeFora(window.PrismaGraficoAvancado.velasForaDoArquivo?.(a) || null, q);
        const chave = chaveDaUltimaVela(dia);
        if (!vivo || ga.controles !== c || ga.fonte !== 'fora' || !chave || chave === ga.ultimaVela) return;
        ga.ultimaVela = chave;
        c.novosDados(dia);
      };
      if (e.tipo === 'bdr' && e.us) {
        const relogioFora = setInterval(aoPrecoFora, 5 * 60 * 1000);
        aoSair(() => clearInterval(relogioFora));
      }
      const ligarGa = async (ligar) => {
        ga.ligado = ligar;
        try { localStorage.setItem('prisma.site.graficoAvancado', ligar ? '1' : '0'); } catch { /* sem armazenamento: vale só agora */ }
        const btn = $('#btn-ga');
        btn.classList.toggle('on', ligar); btn.setAttribute('aria-pressed', String(ligar));
        $$('#s-cotacao .ctl > :not(#btn-ga):not(#ga-fontes)').forEach((x) => { x.style.display = ligar ? 'none' : ''; });
        if ($('#ga-fontes')) $('#ga-fontes').style.display = ligar ? '' : 'none';
        $('#cot-corpo').style.display = ligar ? 'none' : '';
        const casa = $('#ga-casa');
        casa.style.display = ligar ? '' : 'none';
        if (!ligar) { ga.parar?.(); ga.parar = null; desenharPreco(); return; }
        if (ga.parar) return;
        casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Carregando o gráfico avançado…</p>';
        try { await carregarGraficoAvancado(); } catch {
          if (vivo && ga.ligado) casa.innerHTML = '<p class="mudo" style="margin:14px 0;font-size:13px">Não deu para carregar o gráfico avançado agora. Tente de novo em instantes.</p>';
          return;
        }
        if (!vivo || !ga.ligado || ga.parar) return;
        casa.innerHTML = '';
        ga.parar = window.PrismaGraficoAvancado.montar(casa, opGa());
      };
      $('#btn-ga').addEventListener('click', () => ligarGa(!ga.ligado));
      $('#ga-fontes')?.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-fonte]');
        if (!b || b.dataset.fonte === ga.fonte) return;
        ga.fonte = b.dataset.fonte;
        $$('#ga-fontes button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        if (!ga.ligado || !ga.parar) return; // ainda carregando o motor: o ligarGa monta já com a escolha
        ga.parar(); ga.parar = null;
        const casa = $('#ga-casa');
        casa.innerHTML = '';
        ga.parar = window.PrismaGraficoAvancado.montar(casa, opGa());
      });
      aoSair(() => { ga.parar?.(); ga.parar = null; });
      let gaPreferido = false;
      try { gaPreferido = localStorage.getItem('prisma.site.graficoAvancado') === '1'; } catch { /* ok */ }
      if (gaPreferido) ligarGa(true);
      const reg = { pl: 'pl', pvp: 'pvp', evEbitda: 'evEbitda' }[v.regua] || 'pl';
      // Cartão sem desenho (sem histórico do múltiplo, receita que não se aplica, sem proventos) sai da
      // linha e o vizinho fica com a largura toda: vazio ao lado de uma tabela era só branco.
      const semCartao = (sel) => { const c = $(sel)?.closest('.card'); if (!c) return; c.parentElement.classList.remove('grade', 'g-2', 'g-75', 'g-57'); c.remove(); };
      /*
       * Múltiplo mês a mês (pedido do dono, 15/11/2026). A série longa do arquivo de balanços (desde 2011,
       * sem os buracos do pacote, que não tinha ITR antes de 2023) vale em todas as janelas; sem o arquivo,
       * a do pacote, só 5 anos. No P/L, sombreia os meses em que um trimestre sequestra o lucro de 12 meses
       * (`distorcaoPl`, a mesma regra do app) e diz quando a quantidade de ações da época se afasta da de
       * hoje: é ela que entra no valor de mercado de cada mês.
       */
      let mtLongo = null;
      let pararMult = null;
      // Múltiplo do gráfico: o da régua da empresa; clicar em P/L, P/VP ou EV/EBITDA na tabela ao lado troca.
      let regAtivo = reg;
      const NOME_MULT = { pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' };
      const temMultiplo = (mt) => (mt?.[reg] || []).some((x) => fin(x) && x > 0 && x < 200);
      const desenharMult = () => {
        pararMult?.(); pararMult = null;
        const fonte = mtLongo || (e.mt?.d?.length ? e.mt : null);
        if (!fonte) return;
        $$('#mult-faixas button').forEach((b) => { b.classList.toggle('on', b.dataset.f === est.mult); b.disabled = !mtLongo && b.dataset.f !== '5A'; });
        const j = janelaDoMt(fonte, { '5A': 5, '10A': 10 }[mtLongo ? est.mult : '5A'] || 99);
        const val = (j[regAtivo] || []).map((x) => (fin(x) && x > 0 && x < 200 ? x : null));
        $('#mult-titulo').textContent = `${NOME_MULT[regAtivo]} mês a mês`;
        $$('#mult-tbody tr[data-mk]').forEach((tr) => tr.classList.toggle('on', tr.dataset.mk === regAtivo));
        const nota = [];
        const faixas = [];
        // A regra do app vale para os dois lados: trimestre acima de 60% do lucro dos quatro, ou um resultado negativo abaixo de -20%.
        // Mesma frase na nota e na dica do mês sombreado (na dica saía "-686% do lucro de 12 meses").
        const peso = (f) => (f.fatia >= 0 ? `${pct(f.fatia, 0)} do lucro dos quatro trimestres` : `resultado negativo de ${pct(-f.fatia, 0)} do lucro dos quatro trimestres`);
        if (regAtivo === 'pl' && j.distorcaoPl) {
          let atual = null;
          j.distorcaoPl.forEach((x, i) => {
            if (!x) { atual = null; return; }
            if (atual && atual.tri === x[0]) { atual.ate = i; atual.fatia = Math.abs(x[1]) > Math.abs(atual.fatia) ? x[1] : atual.fatia; return; }
            atual = { tri: x[0], de: i, ate: i, fatia: x[1] };
            faixas.push(atual);
          });
          if (faixas.length) {
            const quando = (f) => (f.de === f.ate ? `em ${mesAno(j.d[f.de])}` : `de ${mesAno(j.d[f.de])} a ${mesAno(j.d[f.ate])}`);
            const lista = faixas.slice(-3).reverse().map((f) => `o ${trim(f.tri)} (${peso(f)}) ${quando(f)}`);
            nota.push(`<i class="mult-faixa"></i>Sombreado: um único trimestre distorce o lucro de 12 meses, e o P/L desses meses reflete ele, não a empresa: ${juntarE(lista)}${faixas.length > 3 ? `, e mais ${faixas.length - 3} ${faixas.length - 3 === 1 ? 'trecho' : 'trechos'} antes` : ''}.`);
          }
        }
        // Quantidade de ações: degrau, vale o último ponto até a data. Acima de 10% de diferença, avisa.
        const acoes = [...(mtLongo?.acoes || [])].sort((x, y) => x[0].localeCompare(y[0]));
        if (acoes.length) {
          let pior = null;
          for (const d of j.d) {
            let f = 1;
            for (const [quando, fator] of acoes) if (quando <= d) f = fator; else break;
            if (Math.abs(f - 1) > 0.1 && (!pior || Math.abs(f - 1) > Math.abs(pior.f - 1))) pior = { d, f };
          }
          // Abaixo de 0,1 vez, em porcentagem (a Azevedo & Travassos tinha 0,0089 vez a quantidade de hoje em 2021).
          const quanto = (f) => (f < 0.1 ? `${nf(f < 0.01 ? 2 : 1).format(f * 100)}% da quantidade de ações de hoje` : `${nf(2).format(f)} ${f >= 2 ? 'vezes' : 'vez'} a quantidade de ações de hoje`);
          if (pior) nota.push(`Em ${pior.d.slice(0, 4)} a empresa tinha ${quanto(pior.f)}, e o múltiplo de cada mês usa a quantidade daquela data.`);
        }
        // BDR: antes do primeiro mês do próprio BDR, o múltiplo sai do preço da ação lá fora.
        if (mtLongo?.emendaBdr && j.d[0] < mtLongo.emendaBdr) nota.push(`Até ${mesAno(mtLongo.emendaBdr)}, pelo preço da ação lá fora${mtLongo.us ? ` (${esc(mtLongo.us)})` : ''}; depois, pelo do BDR. Balanços da SEC.`);
        $('#mult-nota').innerHTML = nota.join(' ');
        $('#mult-sub').textContent = `Com a mediana do período${j.d.length ? `, desde ${mesAno(j.d[0])}` : ''}`;
        if (!val.some(fin)) { $('#g-multiplo').innerHTML = '<div class="res-vazio">Sem múltiplo no período.</div>'; return; }
        const ord = val.filter(fin).sort((a, b) => a - b);
        const med = ord[Math.floor(ord.length / 2)];
        const ambar = css('--ambar');
        pararMult = G.linha($('#g-multiplo'), {
          datas: j.d, series: [{ nome: '', cor: css('--e1'), valores: val, area: true }], altura: 'encher', alturaMin: 260,
          fmtY: (x) => mult(x, x >= 10 ? 0 : 1), fmtDica: (x) => mult(x),
          linhaRef: fin(med) ? { valor: med, rotulo: `mediana ${mult(med)}`, cor: css('--tinta-3') } : null,
          faixas: faixas.map((f) => ({ de: f.de, ate: f.ate, cor: ambar, dica: `${trim(f.tri)}: ${peso(f)}` })),
        });
      };
      if (temMultiplo(e.mt) || (e.p && e.tipo !== 'bdr')) {
        if (temMultiplo(e.mt)) desenharMult(); else $('#g-multiplo').innerHTML = '<div class="res-vazio">Carregando o histórico do múltiplo…</div>';
        aoSair(() => pararMult?.());
        $('#mult-faixas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b || b.disabled) return; est.mult = b.dataset.f; desenharMult(); });
        $('#mult-tbody').addEventListener('click', (ev) => {
          const tr = ev.target.closest('tr[data-mk]'); if (!tr) return;
          const fonte = mtLongo || e.mt;
          if (!(fonte?.[tr.dataset.mk] || []).some((x) => fin(x) && x > 0 && x < 200)) { avisar(`Sem histórico de ${NOME_MULT[tr.dataset.mk]} para esta empresa.`); return; }
          regAtivo = tr.dataset.mk; desenharMult();
        });
        // BDR: historico/bdrs/<BDR>.json, os mesmos 5 anos do pacote com o passado da ação lá fora antes deles.
        const longoDoBdr = () => fetch(`/historico/bdrs/${encodeURIComponent(e.t)}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        (e.tipo === 'bdr' ? longoDoBdr() : baixarBalancos(e.p)).then((d) => {
          if (!vivo) return;
          if (e.tipo === 'bdr') {
            // Tabela e lente continuam com os 5 anos do pacote: são os mesmos meses, e o arquivo só acrescenta o passado.
            if (d?.multiplos?.d?.length && temMultiplo(d.multiplos)) { mtLongo = { ...d.multiplos, emendaBdr: d.emenda || null, us: d.us || e.us || null }; desenharMult(); }
            else if (!temMultiplo(e.mt)) semCartao('#g-multiplo');
            return;
          }
          if (d?.multiplos?.d?.length && temMultiplo(d.multiplos)) {
            mtLongo = d.multiplos;
            desenharMult();
            // Tabela de múltiplos e lente "Valor" com a mesma série de 5 anos do gráfico.
            const mt5 = janelaDoMt(mtLongo, 5);
            const tb = $('#mult-tbody'); if (tb) tb.innerHTML = multLinhasHtml(e, mt5);
            const lente = document.querySelector('[data-lente="valor"]'); if (lente) lente.outerHTML = lenteHtml(lenteDeValor(e, mt5));
          } else if (!temMultiplo(e.mt)) semCartao('#g-multiplo');
        });
      } else semCartao('#g-multiplo');
      // Resultados: as demonstrações completas do arquivo de balanços; até ele chegar (ou sem ele), o resumo do pacote.
      let dadosRes = resumoDoPacote(e);
      let pararRes = [];
      const desenharRes = () => {
        pararRes.forEach((f) => f?.()); pararRes = [];
        const { dem, per } = est;
        const cols = colunasRes(dadosRes, per);
        const corte = RES_VISIVEL[per] + (cols[0]?.doze ? 1 : 0);
        // BDR sem o balanço lá fora (o de emissor estrangeiro na SEC, em IFRS, ainda não entra): diz isso, sem falar em CVM.
        const usRes = e.us ? ` (${esc(e.us)})` : '';
        const bdrSemBalanco = e.tipo === 'bdr' && dadosRes.fonte !== 'SEC' && !dadosRes.prefixo;
        $('#res-tabela').innerHTML = cols.length ? tabelaRes(dadosRes, dem, per, cols, corte) : `<div class="res-vazio">${bdrSemBalanco ? `O balanço da companhia lá fora${usRes} ainda não está na base.` : 'A companhia não tem demonstrações na base.'}</div>`;
        $('#res-pe').innerHTML = cols.length ? notaRes(dem, per, cols, dadosRes) : '';
        $('#res-un').textContent = dem === 'indicadores' || !cols.length ? '' : `Valores em ${moedaRes(dadosRes)} milhões`;
        // Sem nada além do que o visitante já vê, não há o que destravar.
        // Na vitrine o arquivo já veio só com o que o visitante vê: a trava fica, porque há mais atrás dela.
        $('#res-trava').classList.toggle('sem', cols.length <= corte && !dadosRes.vitrine);
        const a = dadosRes.periodo?.anual; const q = dadosRes.periodo?.trimestral;
        $('#res-sub').innerHTML = bdrSemBalanco ? `BDR: o balanço que vale é o da companhia lá fora${usRes}.`
          : dadosRes.fonte === 'SEC'
          ? `Balanço da companhia lá fora${usRes}, entregue à SEC, ${emMoeda(dadosRes)}${dadosRes.anual.length ? `: exercícios de ${PP.anoDoPeriodo(dadosRes.anual[0].fim)} a ${PP.anoDoPeriodo(dadosRes.anual[dadosRes.anual.length - 1].fim)}` : ''}${dadosRes.trimestral.length ? ` e trimestres do ${trim(dadosRes.trimestral[0].fim)} ao ${trim(dadosRes.trimestral[dadosRes.trimestral.length - 1].fim)}${dadosRes.triFonte ? ` (pelo ${esc(dadosRes.triFonte.fonte)})` : ''}` : ''}.`
          : `Demonstrações entregues à CVM${a?.de && q?.de ? `: exercícios de ${a.de.slice(0, 4)} a ${a.ate.slice(0, 4)} e trimestres do ${trim(q.de)} ao ${trim(q.ate)}` : ''}${fraseDoTrimestre(v)}.`;
        // Gráficos: do período mais velho para o mais novo, sem a coluna de 12 meses.
        const serie = cols.filter((c) => !c.doze).reverse();
        const cats = serie.map((c) => c.rot);
        $('#res-t-receita').textContent = RECEITA_DO_PLANO[planoDe(dadosRes)] || 'Receita líquida';
        const barras = (sel, arr, cor) => {
          const el = $(sel);
          if (!arr.some(fin)) { el.innerHTML = '<div class="res-vazio">Sem números no período.</div>'; return; }
          const mx = Math.max(0, ...arr.filter(fin).map(Math.abs));
          const [d, u, c] = mx >= 1e9 ? [1e9, 'bi', 1] : [1e6, 'mi', 0];
          pararRes.push(G.barras(el, { categorias: cats, valores: arr.map((x) => (fin(x) ? x / d : null)), cor, altura: 210, passoMultiplo: per === 'trimestral' ? 4 : 1, fmt: (x) => `${nf(Math.abs(x) < 1 && u === 'bi' ? 2 : c).format(x)} ${u}` }));
        };
        barras('#g-receita', serie.map((c) => c.p.receita), css('--cobalto'));
        barras('#g-lucro', serie.map((c) => (fin(c.p.lucroControladores) ? c.p.lucroControladores : c.p.lucroLiquido)), css('--e4'));
      };
      aoSair(() => pararRes.forEach((f) => f?.()));
      desenharRes();
      ligarEvolucao($('#res-tabela'), (campo) => {
        const { dem, per } = est;
        const cols = colunasRes(dadosRes, per);
        const corte = RES_VISIVEL[per] + (cols[0]?.doze ? 1 : 0);
        const vis = gratuito() ? cols.slice(0, corte) : cols;
        const serie = vis.filter((c) => !c.doze).reverse();
        const plano = planoDe(dadosRes);
        const linha = linhasRes(dem, per, cols, plano).find((l) => l[0] === campo);
        if (!linha) return;
        const doze = cols[0]?.doze ? cols[0] : null;
        abrirEvolucao({
          titulo: rotuloRes(campo, linha[1], plano), periodo: per, moeda: moedaRes(dadosRes),
          sub: `${e.n} (${t}) · ${per === 'anual' ? 'exercícios' : 'trimestres isolados'}${linha[2] === '%' || linha[2] === 'x' ? '' : `, em ${moedaRes(dadosRes)}`}`,
          categorias: serie.map((c) => c.rot), valores: serie.map((c) => c.p[campo]), tipo: linha[2] === '%' || linha[2] === 'x' ? linha[2] : 'v',
          extra: doze && fin(doze.p[campo]) ? [[/^12 meses/.test(doze.rot) ? doze.rot : `12 meses (${doze.rot})`, doze.p[campo]]] : [],
          nota: gratuito() && cols.length > corte ? `Visitante vê os últimos ${RES_VISIVEL[per]} ${per === 'anual' ? 'exercícios' : 'trimestres'}. A série completa é dos assinantes.` : '',
        });
      });
      // O arquivo de balanços é da CVM, e o prefixo do BDR pode cruzar com o de uma companhia daqui: só vale o do BDR
      // que entrega à CVM (Inter, Aura, JBS N.V.), e o próprio arquivo tem de dizer que é dele (`bdr`).
      const prefixoRes = e.tipo !== 'bdr' ? e.p : e.fonteBalanco?.fonte === 'CVM' ? e.fonteBalanco.prefixoCvm : null;
      if (prefixoRes) baixarBalancos(prefixoRes).then((d) => { if (vivo && (d?.anual?.length || d?.trimestral?.length) && (e.tipo !== 'bdr' || d.bdr === t)) { dadosRes = d; desenharRes(); } });
      $('#res-dem').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-dem]'); if (!b) return; est.dem = b.dataset.dem; $$('#res-dem button').forEach((x) => x.classList.toggle('on', x === b)); desenharRes(); });
      $('#res-per').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-per]'); if (!b) return; est.per = b.dataset.per; $$('#res-per button').forEach((x) => x.classList.toggle('on', x === b)); desenharRes(); });
      $('#res-csv').addEventListener('click', () => {
        if (document.body.classList.contains('gratuito')) { avisar('A planilha com o histórico completo é dos assinantes.'); return; }
        planilhaRes(t, dadosRes, est.dem, est.per, colunasRes(dadosRes, est.per));
      });
      // Indicadores ano a ano, lucro e cotação, payout: o balanço longo e o preço longo, os dois já baixados por outras seções.
      let pararIa = [];
      const semIndicadores = () => {
        const sec = $('#s-indicadores'); if (sec) sec.outerHTML = '';
        const link = $('#subnav a[href="#s-indicadores"]'); if (link) link.outerHTML = '';
      };
      (async () => {
        // BDR fica de fora: o arquivo de balanços é da CVM, e o prefixo do BDR pode cruzar com o de uma
        // companhia daqui (JBSS32 x JBSS3).
        if (e.tipo === 'bdr') { semIndicadores(); return; }
        const [bal, cal, arq] = await Promise.all([baixarBalancos(e.p), calendario(), baixarLongo(t)]);
        if (!vivo) return;
        const curta = serieDe(t);
        const serie = cal && curta ? emendar(cal, arq, curta) : null;
        const dados = e.tipo === 'bdr' ? null : colunasIndicadores(e, bal, cal, serie);
        if (!dados || dados.cols.length < 2) { semIndicadores(); return; }
        const abrirIa = (k) => {
          const linha = IA_LINHAS.find((l) => l[0] === k);
          if (!linha) return;
          const n = (est.ia || '5') === 'MAX' ? dados.cols.length - 1 : Number(est.ia || '5');
          // Do cartão de valuation vale a janela inteira que o visitante vê, não só a escolhida na tabela.
          const cols = dados.cols.slice(0, (gratuito() ? RES_VISIVEL.anual : Math.max(n, dados.cols.length - 1)) + 1);
          const atual = cols.find((c) => c.atual);
          const serie = cols.filter((c) => !c.atual).reverse();
          abrirEvolucao({
            titulo: linha[1], tipo: linha[2], periodo: 'anual', sub: `${e.n} (${t}) · cada exercício com o preço do último pregão do ano`,
            categorias: serie.map((c) => c.rot), valores: serie.map((c) => c.ind[k]),
            extra: atual && fin(atual.ind[k]) ? [['Atual (12 meses)', atual.ind[k]]] : [],
            nota: `${linha[3] ? `${esc(linha[3])} ` : ''}${gratuito() && dados.cols.length - 1 > RES_VISIVEL.anual ? `Visitante vê os últimos ${RES_VISIVEL.anual} exercícios; o histórico desde 2010 é dos assinantes.` : ''}`,
          });
        };
        ligarEvolucao($('#ia-tabela'), abrirIa);
        // Indicadores do cartão de valuation que têm a mesma série ano a ano.
        $$('[data-ia]').forEach((x) => {
          const k = x.dataset.ia;
          if (dados.cols.filter((c) => !c.atual && fin(c.ind[k])).length < 2) return;
          x.classList.add('evo-on'); x.tabIndex = x.tagName === 'DT' ? 0 : -1;
          if (x.tagName === 'DT') x.insertAdjacentHTML('beforeend', IC.evo);
          x.addEventListener('click', () => abrirIa(k));
          x.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirIa(k); } });
        });
        const desenharIa = () => {
          pararIa.forEach((f) => f?.()); pararIa = [];
          const j = est.ia || '5';
          const n = j === 'MAX' ? dados.cols.length - 1 : Number(j);
          const { html, cortado } = tabelaIndicadores(dados, n);
          $('#ia-tabela').innerHTML = html;
          $('#ia-trava').classList.toggle('sem', !cortado && !bal?.vitrine);
          const anos = dados.cols.slice(1, n + 1).reverse();
          $('#ia-pe').innerHTML = `Múltiplos de cada exercício com o preço do último pregão do ano e o valor de mercado na quantidade de ações da época; LPA e VPA na quantidade de ações de hoje. Atual: 12 meses até ${dataBr(e.base?.fim)}, preço de ${dataBr(P.dataPreco)}.${dados.plano !== 'industrial' ? ' Instituição financeira: sem EBITDA, EV, margens de indústria nem capital de giro.' : ''}`;
          // Lucro e cotação na mesma régua, os dois em base 100 no primeiro ano com lucro positivo e
          // preço. Lucro POR AÇÃO (na quantidade de hoje), não lucro total, para emissão ou recompra
          // não parecer crescimento. Dois eixos com escalas próprias, como no Investidor10, fazem
          // qualquer par de linhas parecer correlacionado, por isso a base comum.
          const comPreco = anos.filter((c) => c.preco && fin(c.ind.lpa));
          const base = comPreco.find((c) => c.ind.lpa > 0);
          const elLc = $('#g-lucro-cot');
          if (!base) { elLc.innerHTML = '<div class="res-vazio">Sem lucro positivo e preço no mesmo ano para comparar.</div>'; $('#ia-lc-leg').innerHTML = ''; }
          else {
            const pts = comPreco.slice(comPreco.indexOf(base));
            const corL = css('--v-compra'); const corP = css('--cobalto');
            $('#ia-lc-sub').textContent = `Lucro por ação e preço ajustado, base 100 em ${base.rot}`;
            $('#ia-lc-leg').innerHTML = `<span><i style="background:${corL}"></i>Lucro por ação</span><span><i style="background:${corP}"></i>Cotação</span>`;
            pararIa.push(G.linha(elLc, { datas: pts.map((c) => c.preco.data), altura: 260,
              series: [{ nome: 'Lucro por ação', cor: corL, valores: pts.map((c) => (c.ind.lpa / base.ind.lpa) * 100), largura: 2.2 },
                { nome: 'Cotação', cor: corP, valores: pts.map((c) => (c.preco.preco / base.preco.preco) * 100), largura: 2.2 }],
              linhaRef: { valor: 100 }, fmtY: (x) => num(x, 0), fmtDica: (x) => num(x, 0) }));
          }
          const elPo = $('#g-payout');
          if (!anos.some((c) => fin(c.payout))) elPo.innerHTML = '<div class="res-vazio">Sem payout na base: ano de prejuízo não tem payout.</div>';
          else pararIa.push(G.barras(elPo, { categorias: anos.map((c) => c.rot), valores: anos.map((c) => (fin(c.payout) ? c.payout * 100 : null)), cor: css('--v-compra'), altura: 260, fmt: (v) => `${num(v, 0)}%` }));
        };
        desenharIa();
        $('#ia-janela').addEventListener('click', (ev) => {
          const b = ev.target.closest('button[data-j]'); if (!b) return;
          est.ia = b.dataset.j;
          $$('#ia-janela button').forEach((x) => x.classList.toggle('on', x === b));
          desenharIa();
        });
      })();
      aoSair(() => pararIa.forEach((f) => f?.()));
      // Sobre a empresa: só dado da CVM.
      if (e.tipo !== 'bdr') baixarPerfil(e.p).then((f) => { if (!vivo || !f) return; if ($('#acao-sobre')) $('#acao-sobre').innerHTML = sobreHtml(f); if ($('#acao-acionistas')) $('#acao-acionistas').innerHTML = acionistasHtml(f); });
      const dy = e.dyAno || [];
      if (!dy.length) semCartao('#g-dy');
      else aoSair(G.barras($('#g-dy'), { categorias: dy.map((x) => `${x.ano}${x.parcial ? '*' : ''}`), valores: dy.map((x) => (fin(x.dy) ? x.dy * 100 : null)), cor: css('--v-compra'), altura: 'encher', alturaMin: 160, fmt: (x) => `${nf(1).format(x)}%` }));
      conteudo.addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t); });
      aoSair(encaixar([$('#acao-pares')], { seletor: 'tbody tr', minimo: 5 }));
      aoSair(encaixar([$('#acao-proventos')], { seletor: 'tbody tr', minimo: 99 }));
      // subnav: seção visível e miniatura presa. As distâncias contam do topo fixo (topoFixo), mais os
      // ~50 px das próprias abas. As abas de Aluguel e Opções chegam depois, com o arquivo: `religar`
      // liga as novas e refaz a lista de seções.
      let links = []; let secoes = [];
      const irPara = (ev) => { ev.preventDefault(); const alvo = $(ev.currentTarget.getAttribute('href')); if (alvo) window.scrollTo({ top: alvo.getBoundingClientRect().top + window.scrollY - (topoFixo() + 50), behavior: 'smooth' }); };
      const religar = () => {
        links = $$('#subnav a');
        links.forEach((a) => { if (!a.dataset.ligado) { a.dataset.ligado = '1'; a.addEventListener('click', irPara); } });
        secoes = links.map((a) => $(a.getAttribute('href'))).filter(Boolean);
      };
      religar();
      // Aluguel e opções (historico/derivados/): as seções entram antes das Notícias quando o arquivo chega.
      baixarDerivados(t).then((d) => {
        if (!vivo || !d || !$('#s-noticias')) return;
        // Aluguel e opções são do plano Investidor (25/11/2026, decisão do dono: seguem a tabela de planos). A trava é
        // visual: os arquivos de historico/derivados continuam públicos até serem servidos por Function.
        const opTrava = { botao: 'Assinar', origem: 'papel', x: t };
        // Vitrine (cobrança ligada, sem o plano): o arquivo diz só que o papel tem aluguel e opções. As seções
        // entram trancadas, com enchimento no lugar dos números.
        if (d.vitrine && !d.aluguel && !d.opcoes) {
          const oculta = (id, titulo) => `<section id="${id}" class="secao" style="margin-top:36px"><div class="secao-cab"><div><p class="sobre">Mercado</p><h2 class="titulo-secao">${titulo}</h2></div></div><div class="card"><div class="tabela-envolve"><table class="tabela"><tbody>${linhasOcultas(8, 1)}</tbody></table></div></div></section>`;
          const vit = (d.vitrine.aluguel ? pro(oculta('s-aluguel', `Aluguel de ${esc(t)}`), 'Aluguel de ações', 'Quanto do free float está alugado, a taxa e a série ficam com os planos Investidor, Pro e Black.', 'investidor', opTrava) : '')
            + (d.vitrine.opcoes ? pro(oculta('s-opcoes', `Opções de ${esc(t)}`), 'Grade de opções', 'A grade, o em aberto e a posição de quem vendeu ficam com os planos Investidor, Pro e Black.', 'investidor', opTrava) : '');
          if (!vit) return;
          $('#s-noticias').insertAdjacentHTML('beforebegin', vit);
          $('#subnav a[href="#s-noticias"]')?.insertAdjacentHTML('beforebegin', (d.vitrine.aluguel ? '<a href="#s-aluguel">Aluguel</a>' : '') + (d.vitrine.opcoes ? '<a href="#s-opcoes">Opções</a>' : ''));
          religar(); marcada = null; marcar();
          return;
        }
        const html = (d.aluguel ? pro(aluguelHtml(t, d.aluguel, e.tipo === 'bdr'), 'Aluguel de ações', 'Quanto do free float está alugado, a taxa e a série ficam com os planos Investidor, Pro e Black.', 'investidor', opTrava) : '')
          + (opcoesValem(d.opcoes) ? pro(opcoesHtml(t, d.opcoes), 'Grade de opções', 'A grade, o em aberto e a posição de quem vendeu ficam com os planos Investidor, Pro e Black.', 'investidor', opTrava) : '');
        if (!html) return;
        $('#s-noticias').insertAdjacentHTML('beforebegin', html);
        $('#subnav a[href="#s-noticias"]')?.insertAdjacentHTML('beforebegin', (d.aluguel ? '<a href="#s-aluguel">Aluguel</a>' : '') + (opcoesValem(d.opcoes) ? '<a href="#s-opcoes">Opções</a>' : ''));
        religar(); marcada = null; marcar();
        if (d.aluguel) desenharAluguel(d.aluguel).forEach((f) => aoSair(f));
        if (opcoesValem(d.opcoes)) { montarOpcoes(t, d.opcoes); aoSair(desenharHistOpcoes(d.opcoes)); }
      });
      // Bancos lá fora (research/bancos-fora.js, historico/bancos-fora/<US>.json, desde 24/11/2026): a recomendação e o
      // preço-alvo de cada banco para a ação lá fora do BDR. A seção entra logo depois de Nossa visão quando o arquivo chega.
      if (e.tipo === 'bdr' && e.us && window.PrismaBancosFora) {
        window.PrismaBancosFora.baixar(e.us).then((d) => {
          if (!vivo || !d || !$('#s-visao') || $('#s-bancos')) return;
          const html = window.PrismaBancosFora.bloco(d, { e, esc, dataBr, pro });
          if (!html) return;
          $('#s-visao').insertAdjacentHTML('afterend', html);
          $('#subnav a[href="#s-visao"]')?.insertAdjacentHTML('afterend', '<a href="#s-bancos">Bancos</a>');
          window.PrismaBancosFora.ligar($('#s-bancos'));
          religar(); marcada = null; marcar();
        });
      }
      // Plataforma (cópia de trabalho): consenso das casas nas ações daqui (research/consenso.js): casa a casa, do acervo
      // do Prisma interno, ou o resumo de mercado. Entra antes do Raio-X, para a ordem não depender de qual arquivo chega
      // primeiro.
      if (e.tipo !== 'bdr' && window.PrismaConsenso) {
        window.PrismaConsenso.baixar(t).then((d) => {
          if (!vivo || !d || !$('#s-raiox') || $('#s-consenso')) return;
          const html = window.PrismaConsenso.bloco(d, { e, esc, dataBr, pro, linkAcao });
          if (!html) return;
          $('#s-raiox').insertAdjacentHTML('beforebegin', html);
          $('#subnav a[href="#s-raiox"]')?.insertAdjacentHTML('beforebegin', '<a href="#s-consenso">Consenso</a>');
          religar(); marcada = null; marcar();
        });
      }
      // Relatório da empresa (research/relatorio-empresa.js, historico/relatorios/<PREFIXO>.json, desde 26/11/2026): o
      // texto automático com o perfil e o último resultado, conferido contra a CVM e a B3. Entra depois de Nossa visão.
      if (e.tipo !== 'bdr' && e.p && window.PrismaRelatorio) {
        window.PrismaRelatorio.baixar(e.p).then((d) => {
          if (!vivo || !d || !$('#s-visao') || $('#s-relatorio')) return;
          const html = window.PrismaRelatorio.bloco(d, { esc, dataBr });
          if (!html) return;
          $('#s-visao').insertAdjacentHTML('afterend', html);
          $('#subnav a[href="#s-visao"]')?.insertAdjacentHTML('afterend', '<a href="#s-relatorio">Relatório</a>');
          window.PrismaRelatorio.ligar($('#s-relatorio'));
          religar(); marcada = null; marcar();
        });
      }
      // Banco Central (research/bancos-bacen.js, historico/bancos-bacen/<TICKER>.json, desde 30/11/2026): IF.data dos bancos.
      if (e.fin && window.PrismaBacen) {
        window.PrismaBacen.baixar(t).then((d) => {
          const res = $('#s-resultados');
          if (!vivo || !d || !res || $('#s-bacen')) return;
          const ddB = { esc, num, dataBr };
          const ligarTodos = () => $('#bb-todos')?.addEventListener('click', () => {
            const tmp = document.createElement('div'); tmp.innerHTML = window.PrismaBacen.secao(d, ddB, { todos: true });
            $('#bb-tab').replaceWith(tmp.querySelector('#bb-tab'));
          });
          res.insertAdjacentHTML('afterend', window.PrismaBacen.secao(d, ddB));
          $('#subnav a[href="#s-resultados"]')?.insertAdjacentHTML('afterend', '<a href="#s-bacen">Banco Central</a>');
          ligarTodos();
          aoSair(window.PrismaBacen.desenhar(d, { G, css, num, el: $('#s-bacen') }));
          religar(); marcada = null; marcar();
        });
      }
      let marcada = null;
      const marcar = () => {
        const limite = topoFixo() + 90; let atual = secoes[0]; for (const s of secoes) if (s.getBoundingClientRect().top < limite) atual = s;
        links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${atual.id}`));
        // No celular as abas rolam de lado: quando a seção muda, a aba dela vem para dentro da tela.
        if (atual.id === marcada) return;
        marcada = atual.id;
        const aba = links.find((a) => a.getAttribute('href') === `#${atual.id}`); const barra = aba?.parentElement;
        if (barra) { const b = aba.getBoundingClientRect(); const r = barra.getBoundingClientRect(); if (b.left < r.left || b.right > r.right) barra.scrollLeft += b.left - r.left - 16; }
      };
      window.addEventListener('scroll', marcar, { passive: true }); marcar();
      const io = { disconnect: () => window.removeEventListener('scroll', marcar) };
      const io2 = new IntersectionObserver(([en]) => $('#subnav-envolve').classList.toggle('preso', !en.isIntersecting), { rootMargin: `-${topoFixo() + 20}px 0px 0px 0px` });
      io2.observe($('#acao-topo'));
      aoSair(() => { io.disconnect(); io2.disconnect(); });
    },
  };

  /* ============================================================ IDEIAS */
  const ABAS_SIS = [
    { id: 'compra', nome: VER.compra, cor: 'var(--v-compra)', explica: '<b>Barata contra a própria história, e o lucro confirma.</b> Não depende de o juro cair.' },
    { id: 'cenarioA', nome: VER.cenarioA, cor: 'var(--v-a)', explica: '<b>Barata, mas depende do juro.</b> A ação reage forte ao juro de 5 anos, e o desconto depende de ele cair. O cenário A do Sistema é o DI de janeiro de 2031 abaixo de ' + num(M.gatilhoA, 2) + '%.' },
    { id: 'armadilha', nome: VER.armadilha, cor: 'var(--ambar)', explica: '<b>Barata contra a própria história, mas o lucro está piorando</b>: trimestre fraco ou expectativa de lucro em queda. O desconto pode estar certo.' },
    { id: 'semDesconto', nome: VER.semDesconto, cor: 'var(--v-sem)', explica: '<b>Negocia perto ou acima da própria história.</b> Pode ser boa empresa, mas não está barata hoje.' },
  ];
  const Ideias = {
    titulo: () => 'Ideias',
    estado: { aba: 'equipe', rec: 'compra', faixa: '', sis: 'compra' },
    html(aba) {
      // Só as recomendações da equipe, sem barra de abas (pedido do dono, 25/11/2026). A lista do Sistema de valor
      // (o ramo 'sistema' do desenhar) ficou sem entrada: #/ideias/sistema abre as recomendações.
      Ideias.estado.aba = 'equipe';
      const st = Ideias.estado;
      const comG = LISTA.filter((e) => e.guia?.rec);
      const cont = { compra: comG.filter((e) => e.guia.rec === 'compra').length, neutro: comG.filter((e) => e.guia.rec === 'neutro').length, venda: comG.filter((e) => e.guia.rec === 'venda').length };
      const rv = M.resumoValor?.vereditos || {};
      // Vitrine (cobrança ligada, sem o plano): o pacote não diz quantas são compra, neutro ou venda, só quantas têm recomendação.
      const semDado = !comG.length && COM_REC > 0;
      const destaques = idEscolhidas().slice(0, 4);
      return `<div class="wrap">
        <div class="pag-cab"><div><p class="sobre">Research</p><h1 class="pag-titulo">Ideias</h1><p class="pag-sub">A recomendação e o preço-alvo são da equipe da The Link Research. O Sistema de valor lê só os números da bolsa inteira todo dia: desconto contra a própria história, lucro e juro.</p></div>
          <div class="card" style="padding:14px 18px;display:flex;gap:22px;align-items:center">${semDado ? `<div><div class="mudo" style="font-size:12px">Com recomendação</div><b style="font:800 24px var(--f-display)">${COM_REC}</b></div>` : `<div><div class="mudo" style="font-size:12px">Compra</div><b style="font:800 24px var(--f-display)" class="alta">${cont.compra}</b></div><div><div class="mudo" style="font-size:12px">Neutro</div><b style="font:800 24px var(--f-display)">${cont.neutro}</b></div><div><div class="mudo" style="font-size:12px">Venda</div><b style="font:800 24px var(--f-display)" class="baixa">${cont.venda}</b></div>`}<div style="border-left:1px solid var(--linha);padding-left:18px"><div class="mudo" style="font-size:12px">Edição</div><b style="font-size:14px">${esc(MES_DO_GUIA.replace(/^ de /, '').replace(/^./, (c) => c.toUpperCase()) || 'Rascunho')}</b></div></div></div>
        ${VIEWS.guia ? '<div class="gp-acoes" style="margin:-8px 0 18px"><a class="btn" href="#/guia/acoes">Guia de Ações em PDF</a><a class="btn" href="#/guia/bdrs">Guia de BDRs em PDF</a></div>' : ''}
        <div id="ideias-corpo"></div>
        ${st.aba === 'equipe' ? `<section class="secao"><div class="secao-cab"><div><p class="sobre">Destaques</p><h2 class="titulo-secao">Compras com mais espaço até o alvo</h2></div></div>${pro(`<div class="grade g-4">${destaques.map(cardIdeia).join('')}</div>`, 'Destaques da equipe')}</section>` : ''}
      </div>`;
    },
    montar() {
      const st = Ideias.estado;
      const corpo = $('#ideias-corpo');
      const desenhar = () => {
        if (st.aba === 'equipe') {
          const faixas = [...new Set(LISTA.filter((e) => e.guia?.rec).map((e) => e.guia.faixa).filter(Boolean))].sort();
          // Primeiro onde a equipe e o Sistema concordam; dentro de cada grupo, o maior potencial até o alvo.
          const ORDEM = st.rec === 'venda' ? { armadilha: 0, semDesconto: 1, cenarioA: 2, compra: 3 } : { compra: 0, cenarioA: 1, semDesconto: 2, armadilha: 3 };
          const grupo = (e) => (e.v?.veredito in ORDEM ? ORDEM[e.v.veredito] : 4);
          const linhas = LISTA.filter((e) => e.guia?.rec && (!st.rec || e.guia.rec === st.rec) && (!st.faixa || e.guia.faixa === st.faixa))
            .sort((a, b) => grupo(a) - grupo(b) || (fin(b.guia.potencial) ? b.guia.potencial : -9) - (fin(a.guia.potencial) ? a.guia.potencial : -9));
          corpo.innerHTML = `<div class="card">
            <div class="filtros"><div class="seg" id="f-rec">${[['compra', 'Compra'], ['neutro', 'Neutro'], ['venda', 'Venda'], ['', 'Todas']].map(([k, n]) => `<button type="button" data-r="${k}"${st.rec === k ? ' class="on"' : ''}>${n}</button>`).join('')}</div>
              <select class="campo" id="f-faixa"><option value="">Todos os setores</option>${faixas.map((f) => `<option${f === st.faixa ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select><span class="mudo" style="margin-left:auto;font-size:12.5px">${linhas.length} ações</span></div>
            ${pro(`<div class="tabela-envolve"><table class="tabela"><thead><tr><th>Empresa</th><th>Recomendação</th><th class="num">Preço</th><th class="num">Nosso alvo</th><th>Potencial</th><th>Sistema de valor</th><th>Setor</th><th class="num">12 meses</th></tr></thead><tbody>
            ${linhas.map((e) => `<tr class="link" data-t="${e.t}"><td>${empCel(e)}</td><td>${recChip(e.guia.rec)}</td><td class="num">${brl(e.preco)}</td><td class="num"><b>${fin(e.guia.alvo) ? brl(e.guia.alvo) : '<span class="mudo">—</span>'}</b></td><td>${fin(e.guia.potencial) ? `<span style="display:inline-flex;align-items:center;gap:8px"><i style="display:block;height:6px;border-radius:3px;width:${Math.min(80, Math.abs(e.guia.potencial) * 80)}px;background:${e.guia.potencial >= 0 ? 'var(--alta-viva)' : 'var(--baixa-viva)'}"></i><b class="${cls(e.guia.potencial)}">${pct(e.guia.potencial, 0, true)}</b></span>` : '<span class="mudo">sem alvo</span>'}</td><td>${chipV(e.v?.veredito) || '<span class="mudo">fora da régua</span>'}</td><td class="mudo">${esc(e.guia.faixa || '')}</td><td class="num">${deltaS(e.ret?.a1, 0)}</td></tr>`).join('')}
            </tbody></table></div>`, 'Recomendações da equipe', 'A tabela completa, com os alvos, fica com os assinantes.')}</div>`;
          $('#f-rec').addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (!b) return; st.rec = b.dataset.r; desenhar(); });
          $('#f-faixa').addEventListener('change', (ev) => { st.faixa = ev.target.value; desenhar(); });
        } else {
          const aba = ABAS_SIS.find((a) => a.id === st.sis);
          const rv = M.resumoValor?.vereditos || {};
          const linhas = LISTA.filter((e) => e.v?.veredito === st.sis).sort((a, b) => (a.v.desconto ?? 0) - (b.v.desconto ?? 0));
          // Vitrine: o pacote não diz qual ação está em cada leitura; a contagem (rv) continua.
          const semLeitura = !linhas.length && (rv[st.sis] || 0) > 0;
          const L = { sobe: ['▲ sobe', 'alta'], cai: ['▼ cai', 'baixa'], estavel: ['estável', 'neutra'], atencao: ['atenção', 'baixa'] };
          corpo.innerHTML = `<div class="card" style="border-radius:0 0 18px 18px;border-top:0">
            <div class="filtros"><div class="seg" id="f-sis">${ABAS_SIS.map((a) => `<button type="button" data-s="${a.id}"${a.id === st.sis ? ' class="on"' : ''}>${a.nome} · ${rv[a.id] ?? 0}</button>`).join('')}</div><span class="mudo" style="margin-left:auto;font-size:12.5px">Cenário vigente: ${esc(M.cenario?.atual || 'B')} · DI jan/31 ${num(M.di31, 2)}%</span></div>
            <div class="explica">${aba.explica} <span class="mudo">O Sistema lê só os números; a recomendação é a da equipe.</span></div>
            ${pro(`<div class="tabela-envolve"><table class="tabela"><thead><tr><th class="pos">#</th><th>Empresa</th><th>Leitura</th><th class="num">Contra a história</th><th>Régua</th><th>Lucro</th><th class="num">Juros (+1 pp)</th><th>Equipe</th><th class="num">12 meses</th></tr></thead><tbody>
            ${semLeitura ? linhasOcultas(Math.min(rv[st.sis], 12), 12) : ''}${linhas.map((e, i) => { const lz = L[e.v.lucro] || ['—', 'neutra']; return `<tr class="link" data-t="${e.t}"><td class="pos">${i + 1}</td><td>${empCel(e)}</td><td>${chipV(e.v.veredito)}</td><td class="num"><span style="display:inline-flex;align-items:center;gap:8px;justify-content:flex-end"><i style="display:block;height:6px;border-radius:3px;width:${Math.min(70, Math.abs(e.v.desconto || 0) * 90)}px;background:${(e.v.desconto || 0) < 0 ? 'var(--alta-viva)' : 'var(--baixa-viva)'}"></i><b>${pct(e.v.desconto, 0, true)}</b></span></td><td class="mudo">${esc(e.v.rotulo || '')} ${mult(e.v.atual)} / ${mult(e.v.mediana)}</td><td class="${lz[1]}">${lz[0]}</td><td class="num ${cls(e.v.juros)}">${pct(e.v.juros, 1, true)}</td><td>${recChip(e.guia?.rec) || '<span class="mudo">—</span>'}</td><td class="num">${deltaS(e.ret?.a1, 0)}</td></tr>`; }).join('')}
            </tbody></table></div>`, 'Sistema de valor completo')}</div>`;
          $('#f-sis').addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; st.sis = b.dataset.s; desenhar(); });
        }
      };
      desenhar();
      corpo.addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t); });
      conteudo.addEventListener('click', (ev) => { const tr = ev.target.closest('.grade tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t); });
    },
  };

  /* ============================================================ AÇÕES (busca avançada) */
  const COLS = [
    { id: 'emp', rot: 'Empresa' },
    { id: 'preco', rot: 'Preço', v: (e) => e.preco, f: (e) => brl(e.preco) },
    { id: 'd1', rot: 'Dia', v: (e) => e.ret?.d1, f: (e) => deltaS(e.ret?.d1, 2) },
    { id: 'a1', rot: '12 meses', v: (e) => e.ret?.a1, f: (e) => deltaS(e.ret?.a1, 0) },
    /*
     * Dívida líquida/EBITDA no lugar de "Da máxima" (pedido do dono, 08/12/2026). Banco e seguradora não têm EBITDA:
     * n/a, e ficam fora da ordem. EBITDA negativo diz isso em vez de traço; negativo é caixa líquido.
     */
    { id: 'dle', rot: 'Dív. líq./EBITDA', dica: 'Dívida líquida sobre o EBITDA de 12 meses. Negativo é caixa líquido; não se aplica a banco e seguradora',
      v: (e) => (e.fin ? null : e.ind?.dle), f: (e) => (e.fin ? '<span class="mudo" title="Não se aplica a banco e seguradora">n/a</span>' : fin(e.ind?.dle) ? mult(e.ind.dle) : fin(e.ind?.ebitda12m) && e.ind.ebitda12m <= 0 ? '<span class="mudo">EBITDA neg.</span>' : '—') },
    { id: 'pl', rot: 'P/L', v: (e) => (e.ind?.pl > 0 ? e.ind.pl : null), f: (e) => mult(e.ind?.pl) },
    { id: 'pvp', rot: 'P/VP', v: (e) => e.ind?.pvp, f: (e) => mult(e.ind?.pvp, 2) },
    { id: 'dy', rot: 'DY', v: (e) => e.ind?.dy, f: (e) => pct(e.ind?.dy) },
    { id: 'roe', rot: 'ROE', v: (e) => e.ind?.roe, f: (e) => pct(e.ind?.roe) },
    { id: 'vm', rot: 'Valor de mercado', v: (e) => e.vm, f: (e) => grande(e.vm) },
    { id: 'rec', rot: 'Equipe' },
    { id: 'ver', rot: 'Sistema' },
  ];
  /*
   * Na aba BDRs, o P/E forward no lugar do P/L (pedido do dono, 23/11/2026): o consenso lá fora para os
   * próximos 12 meses (Zacks, pela Nasdaq), o mesmo número do cartão "Consenso lá fora" da página do BDR,
   * e, sem os 12 meses, o do próximo exercício. Fica com o id do P/L para a ordem escolhida valer nas duas
   * abas. Em 23/11/2026: 63 dos 68 BDRs com os 12 meses, 2 só com o exercício, 2 com prejuízo esperado e a
   * Berkshire sem consenso.
   */
  const epsFwd = (e) => e.projLaFora?.ntm?.eps ?? e.projLaFora?.anos?.[0]?.eps ?? null;
  /*
   * Com o preço de agora lá fora, a mesma conta da página do BDR (plComPrecoDeFora), para a lista e a página darem o
   * mesmo número (dono, 04/12/2026: "quando entro nela o p/e forward diz uns 9,6 mas aq diz mais"). O do pacote usa o
   * preço do BDR da rodada da noite e fica de reserva até a cotação chegar, ou se ela vier a mais de 30% dele.
   */
  const precoForaAgora = new Map();
  let foraBuscadoEm = 0;
  const peFwd = (e) => {
    const eps = epsFwd(e);
    const agora = precoForaAgora.get(e.t);
    if (agora > 0 && eps > 0) return Math.round((agora / eps) * 10) / 10;
    return e.projLaFora?.ntm?.pl ?? e.projLaFora?.anos?.[0]?.pl ?? null;
  };
  async function precosDeForaDaLista(redesenhar) {
    if (Date.now() - foraBuscadoEm < 5 * 60 * 1000) return;
    foraBuscadoEm = Date.now();
    const bdrs = LISTA.filter((e) => e.tipo === 'bdr' && e.us && e.projLaFora?.preco > 0 && epsFwd(e) > 0);
    const grupos = [];
    for (let i = 0; i < bdrs.length; i += 5) grupos.push(bdrs.slice(i, i + 5));
    await Promise.all(grupos.map(async (g) => {
      try {
        const r = await fetch(`/api/cotacao-b3?site=1&fora=${encodeURIComponent(g.map((e) => e.us).join(','))}`);
        const j = r.ok ? await r.json() : null;
        for (const e of g) {
          const v = j?.cotacoes?.[e.us]?.velas;
          const preco = v?.length ? v[v.length - 1].c : null;
          if (preco > 0 && Math.abs(preco / e.projLaFora.preco - 1) <= 0.3) precoForaAgora.set(e.t, preco);
        }
      } catch { /* fica o do pacote */ }
    }));
    redesenhar();
  }
  const COL_PE_FWD = {
    id: 'pl', rot: 'P/E Forward', dica: 'Preço sobre o lucro por ação esperado nos próximos 12 meses, pelo consenso dos analistas lá fora',
    v: (e) => (peFwd(e) > 0 ? peFwd(e) : null),
    f: (e) => (peFwd(e) > 0 ? mult(peFwd(e)) : fin(epsFwd(e)) && epsFwd(e) <= 0 ? '<span class="mudo">prejuízo</span>' : '—'),
  };
  const colunasDe = (tipo) => (tipo === 'bdr' ? COLS.map((c) => (c.id === 'pl' ? COL_PE_FWD : c)) : COLS);
  const Acoes = {
    titulo: () => 'Ações',
    // `tipo`: ações (com units) ou BDRs, separados (pedido do dono, 16/11/2026).
    estado: { setor: '', busca: '', ord: 'vm', dir: -1, tipo: '' },
    html() {
      const setores = [...new Set(LISTA.map((e) => e.s).filter(Boolean))].sort();
      const nBdr = LISTA.filter((e) => e.tipo === 'bdr').length;
      return `<div class="wrap"><div class="pag-cab"><div><p class="sobre">Busca avançada</p><h1 class="pag-titulo">Ações</h1><p class="pag-sub">${LISTA.length} ações e BDRs com liquidez acima de ${PISO_DO_SITE} por dia. Clique numa coluna para ordenar e numa linha para abrir a empresa.</p></div><div style="display:flex;gap:20px;flex-wrap:wrap"><a class="mais" href="#/encontrar">Encontrar ações ${IC.seta}</a><a class="mais" href="#/alugadas">Mais alugadas ${IC.seta}</a><a class="mais" href="#/comparar">Comparar ações ${IC.seta}</a></div></div>
        <div class="card"><div class="filtros"><input class="campo" style="width:240px" id="a-busca" placeholder="Ticker, empresa ou segmento" value="${esc(Acoes.estado.busca)}">
          <div class="seg" id="a-tipo" role="group" aria-label="Tipo">${[['', `Todos (${LISTA.length})`], ['acao', `Ações (${LISTA.length - nBdr})`], ['bdr', `BDRs (${nBdr})`]].map(([k, r]) => `<button type="button" data-tipo="${k}"${k === Acoes.estado.tipo ? ' class="on"' : ''}>${r}</button>`).join('')}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap" id="a-setores"><button class="chip-f${!Acoes.estado.setor ? ' on' : ''}" data-s="" type="button">Todos</button>${setores.map((s) => `<button class="chip-f${s === Acoes.estado.setor ? ' on' : ''}" data-s="${esc(s)}" type="button">${esc(nomeSetor(s))}</button>`).join('')}</div></div>
          <div class="tabela-envolve" id="t-acoes"></div></div></div>`;
    },
    montar() {
      const st = Acoes.estado;
      let desenhar = () => {
        const q = norm(st.busca);
        const cols = colunasDe(st.tipo);
        const col = cols.find((c) => c.id === st.ord);
        const rows = LISTA.filter((e) => !st.tipo || (st.tipo === 'bdr' ? e.tipo === 'bdr' : e.tipo !== 'bdr')).filter((e) => !st.setor || e.s === st.setor).filter((e) => !q || norm(e.t).includes(q) || norm(e.n).includes(q) || norm(e.sg).includes(q) || norm(e.ss).includes(q))
          .sort((a, b) => { const x = col?.v ? col.v(a) : 0; const y = col?.v ? col.v(b) : 0; if (!fin(x)) return 1; if (!fin(y)) return -1; return (x - y) * st.dir; });
        $('#t-acoes').innerHTML = `<table class="tabela"><thead><tr>${cols.map((c) => `<th class="${c.v ? 'ord num' : ''}${c.id === st.ord ? ' on' : ''}" data-c="${c.id}"${c.dica ? ` title="${esc(c.dica)}"` : ''}>${c.rot}${c.id === st.ord ? (st.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>
          ${rows.map((e) => `<tr class="link" data-t="${e.t}"><td>${empCel(e)}</td>${cols.slice(1, -2).map((c) => `<td class="num">${c.f(e)}</td>`).join('')}<td>${recChip(e.guia?.rec) || (e.guiaV ? '<span class="rec rec-oculta">Recomendação</span>' : '<span class="mudo">—</span>')}</td><td>${chipVOuOculto(e) || '<span class="mudo" style="font-size:12px">fora da régua</span>'}</td></tr>`).join('')}</tbody></table>`;
      };
      // O P/E forward só aparece na aba BDRs: a cotação lá fora é buscada ao abrir a aba.
      const foraSeBdr = () => { if (st.tipo === 'bdr') precosDeForaDaLista(() => { if ($('#t-acoes') && st.tipo === 'bdr') desenhar(); }); };
      // O cabeçalho preso ao rolar: com a tabela cabendo na largura, a caixa não rola de lado (ver o estilo.css).
      const caber = () => { const env = $('#t-acoes'); if (env) env.classList.toggle('cabe', env.scrollWidth <= env.clientWidth + 1); };
      const desenharTudo = desenhar;
      desenhar = () => { desenharTudo(); caber(); };
      Acoes.caber = caber;
      if (!Acoes.ouveLargura) { Acoes.ouveLargura = true; window.addEventListener('resize', () => Acoes.caber?.()); }
      desenhar();
      foraSeBdr();
      $('#a-busca').addEventListener('input', (ev) => { st.busca = ev.target.value; desenhar(); });
      $('#a-tipo').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tipo]'); if (!b) return; st.tipo = b.dataset.tipo; $$('#a-tipo button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); foraSeBdr(); });
      $('#a-setores').addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; st.setor = b.dataset.s; $$('#a-setores .chip-f').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#t-acoes').addEventListener('click', (ev) => {
        const th = ev.target.closest('th.ord');
        if (th) { if (st.ord === th.dataset.c) st.dir *= -1; else { st.ord = th.dataset.c; st.dir = -1; } desenhar(); return; }
        const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t);
      });
    },
  };

  /* ============================================================ IBOVESPA NO TEMPO */
  /*
   * historico/ibov/ibov.json, de scripts/ibov-historico.mjs (pedido do dono, 18/11/2026: "um gráfico de ibov,
   * podendo tirar as maiores, como petro, vale, e também gráfico de P/L do ibov, com média ou mediana; ambos com
   * o máximo de tempo possível"; em 19/11/2026: "sem petrobras seria sem a valorização da petrobras, pq às vezes um
   * papel puxa muito a bolsa enquanto os outros ficaram parados" e "puxe dados mais antigos possíveis"). O Ibovespa é
   * o oficial da B3, desde 1995. A linha "sem" é o resto do índice, desde `sem.inicio` (dez/2003, a primeira carteira
   * publicada que sobrou): tira do retorno de cada pregão a parte das empresas escolhidas, pelo peso delas no
   * fechamento anterior (das carteiras publicadas pela B3, `sem.carteiras`), a mesma conta de `retornoSem` no
   * script, a partir do começo da janela (as duas linhas saem do mesmo ponto). O P/L é o da carteira de hoje, mês a
   * mês: soma do valor de mercado sobre soma do lucro contábil de 12 meses (prejuízo negativo), as duas no free
   * float de hoje. Acima de TETO_PL vezes (lucro perto de zero) fica fora da escala, e os meses sem número viram
   * faixa com o porquê escrito (`pl.motivo`: lucro somado negativo ou pouca empresa com lucro na CVM).
   */
  const TETO_PL = 70;
  let ibovHist = null;
  const baixarIbovHist = () => {
    ibovHist ||= fetch('/historico/ibov/ibov.json')
      .then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null))
      .catch(() => null)
      .then((x) => { if (!x?.oficial) ibovHist = null; return x?.oficial ? x : null; });
    return ibovHist;
  };
  /**
   * O Ibovespa sem as empresas escolhidas, em pontos, saindo do mesmo ponto do Ibovespa no pregão `desde` (ou em
   * `sem.k0`, onde a estimativa começa, se `desde` vem antes). Antes disso, vazio.
   */
  function ibovSem(h, ids, desde = 0) {
    const v = new Array(h.datas.length).fill(null);
    const emps = h.sem.empresas.filter((e) => ids.includes(e.id));
    const k0 = Math.max(h.sem.k0, desde);
    if (!emps.length || !(h.sem.k0 >= 0) || !fin(h.oficial[k0])) return v;
    v[k0] = h.oficial[k0];
    for (let k = k0 + 1; k < h.datas.length; k++) {
      const a = h.oficial[k - 1]; const b = h.oficial[k];
      if (!fin(a) || !fin(b) || !fin(v[k - 1])) { v[k] = v[k - 1]; continue; }
      const j = k - h.sem.k0;
      let peso = 0; let contrib = 0;
      for (const e of emps) { const w = e.w[j - 1]; const r = e.r[j]; if (fin(w) && fin(r)) { peso += w / 1e5; contrib += (w / 1e5) * (r / 1e6); } }
      const rIbov = b / a - 1;
      v[k] = v[k - 1] * (1 + (peso < 0.95 ? (rIbov - contrib) / (1 - peso) : rIbov));
    }
    return v;
  }
  const listaNomes = (n) => (n.length <= 2 ? n.join(' e ') : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`);
  const mesAnoLongo = (d) => { const [a, m] = String(d).split('-'); return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m) - 1]}/${a}`; };
  const JANELAS_HIST = ['1A', '5A', '10A', 'Máx'];
  const Ibovespa = {
    titulo: () => 'Ibovespa',
    estado: { janela: 'Máx', sem: ['PETR', 'VALE'], ref: 'media' },
    html() {
      const st = Ibovespa.estado;
      return `<div class="wrap">
        <div class="pag-cab"><div><p class="sobre">Mercado</p><h1 class="pag-titulo">Ibovespa no tempo</h1><p class="pag-sub">O índice da B3 desde 1995, com a opção de tirar as maiores empresas, e o P/L do Ibovespa mês a mês.</p></div></div>
        <section class="card ib-card">
          <div class="card-cab"><div><h3 class="card-titulo">Ibovespa</h3><p class="card-sub" id="ib-sub">Em pontos</p></div>
            <div class="seg" id="ib-jan">${JANELAS_HIST.map((f) => `<button type="button" data-f="${f}"${f === st.janela ? ' class="on"' : ''}>${f}</button>`).join('')}</div></div>
          <div class="card-corpo">
            <div class="ib-tirar"><span class="ib-rot">Tirar do índice</span><div class="ib-chips" id="ib-chips"></div></div>
            <div class="faixa-mini ib-kpis" id="ib-kpis"></div>
            <div class="legenda" id="ib-leg" style="margin-top:14px"></div>
            <div class="grafico" id="g-ib" style="margin-top:10px"></div>
            <p class="mudo ib-nota" id="ib-nota"></p>
          </div>
        </section>
        <section class="card ib-card" style="margin-top:18px">
          <div class="card-cab"><div><h3 class="card-titulo">P/L do Ibovespa</h3><p class="card-sub" id="ib-pl-sub"></p></div>
            <div class="seg" id="ib-ref" role="group" aria-label="Linha de referência"><button type="button" data-r="media"${st.ref === 'media' ? ' class="on"' : ''}>Média</button><button type="button" data-r="mediana"${st.ref === 'mediana' ? ' class="on"' : ''}>Mediana</button></div></div>
          <div class="card-corpo">
            <div class="faixa-mini ib-kpis" id="ib-pl-kpis"></div>
            <div class="grafico" id="g-ib-pl" style="margin-top:14px"></div>
            <p class="mudo ib-nota" id="ib-pl-nota"></p>
          </div>
        </section>
      </div>`;
    },
    async montar() {
      let vivo = true;
      aoSair(() => { vivo = false; });
      const h = await baixarIbovHist();
      if (!vivo || !$('#g-ib')) return;
      if (!h) {
        for (const id of ['#g-ib', '#g-ib-pl']) $(id).innerHTML = '<p class="mudo" style="margin:0">O histórico do Ibovespa ainda não saiu. Ele é refeito toda noite.</p>';
        return;
      }
      const st = Ibovespa.estado;
      const n = h.datas.length;
      const ultimo = n - 1;
      const corSem = css('--ib-sem');
      const corIbov = css('--cobalto');
      let pararIb = null; let pararPl = null;
      aoSair(() => { pararIb?.(); pararPl?.(); });
      const empresas = h.sem.empresas;
      $('#ib-chips').innerHTML = empresas.map((e) => `<button type="button" class="chip-f${st.sem.includes(e.id) ? ' on' : ''}" data-e="${esc(e.id)}" aria-pressed="${st.sem.includes(e.id)}">${esc(e.nome)} <small>${num(e.pesoHoje, 1)}%</small></button>`).join('');
      const desenharIb = () => {
        pararIb?.();
        const ids = st.sem.filter((id) => empresas.some((e) => e.id === id));
        const nomes = listaNomes(empresas.filter((e) => ids.includes(e.id)).map((e) => e.nome));
        const ini = st.janela === 'Máx' ? 0 : inicioDaJanela(st.janela, h.datas);
        const sem = ids.length ? ibovSem(h, ids, ini) : null;
        const datas = h.datas.slice(ini);
        const series = [{ nome: 'Ibovespa', cor: corIbov, valores: h.oficial.slice(ini), area: !sem }];
        if (sem) series.push({ nome: `Sem ${nomes}`, cor: corSem, valores: sem.slice(ini) });
        pararIb = G.linha($('#g-ib'), { datas, series, altura: 300, fmtY: (v) => num(v, 0), fmtDica: (v) => `${num(v, 0)} pontos` });
        $('#ib-sub').textContent = `Em pontos, desde ${dataBr(datas[0])}`;
        $('#ib-leg').innerHTML = series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('');
        // Retornos: o Ibovespa na janela e, com empresas fora, os dois no mesmo período (a linha estimada começa em sem.k0).
        const ret = (arr, a, b) => (fin(arr[a]) && fin(arr[b]) && arr[a] > 0 ? arr[b] / arr[a] - 1 : null);
        const kpis = [`<div>Ibovespa<b>${deltaS(ret(h.oficial, ini, ultimo), 1)}</b>desde ${dataBr(h.datas[ini])}</div>`];
        if (sem) {
          const a = Math.max(ini, h.sem.k0);
          kpis.push(`<div>Sem ${esc(nomes)}<b>${deltaS(ret(sem, a, ultimo), 1)}</b>desde ${dataBr(h.datas[a])}</div>`);
          if (a !== ini) kpis.push(`<div>Ibovespa no mesmo período<b>${deltaS(ret(h.oficial, a, ultimo), 1)}</b>desde ${dataBr(h.datas[a])}</div>`);
          const dif = ret(sem, a, ultimo) - ret(h.oficial, a, ultimo);
          if (fin(dif)) kpis.push(`<div>Diferença<b>${dif > 0.00005 ? '+' : ''}${nf(1).format(dif * 100)} p.p.</b>${dif < 0 ? 'as empresas fora puxaram o índice para cima' : 'as empresas fora puxaram o índice para baixo'}</div>`);
        }
        $('#ib-kpis').innerHTML = kpis.join('');
        const ct = h.sem.carteiras; const cf = h.sem.conferencia?.semCarteira;
        const origem = ct ? ` O peso de cada empresa vem das carteiras que a B3 publicou (${ct.publicadas} cópias guardadas pelo Internet Archive, de ${mesAnoLongo(ct.de)} a ${mesAnoLongo(ct.ateCopia)}, e a de hoje), levado de uma à outra pelo preço; nos quadrimestres sem cópia (${ct.semCarteira.length} de ${ct.quadrimestres}), pelas carteiras vizinhas${cf ? `, que, testadas onde há cópia, erram ${nf(2).format(cf.mediana)} ponto na mediana` : ''}. Antes de 2004 não sobrou carteira publicada.` : '';
        $('#ib-nota').textContent = `O Ibovespa é o oficial da B3, um ponto por pregão desde ${dataBr(h.datas[0])}.${sem ? ` A linha sem ${nomes} é o que o resto do índice fez: tira do retorno de cada pregão a parte dessas empresas, com proventos, pelo peso de cada uma no fechamento anterior. Abaixo do Ibovespa, as empresas tiradas puxaram a bolsa para cima; acima, seguraram.${origem}` : ''}`;
      };
      const pl = h.pl;
      const est = pl.estatisticas || {};
      // Trechos sem número no gráfico, pelo motivo: lucro somado negativo, pouca empresa com lucro na CVM ou acima do teto.
      const motivoDe = (k) => (fin(pl.v[k]) ? (pl.v[k] > TETO_PL ? 'escala' : null) : (pl.motivo?.[k] || 'negativo'));
      const ROTULO_FAIXA = { negativo: 'Lucro negativo', escala: `Acima de ${TETO_PL}x`, cobertura: 'Sem dados' };
      const faixasPl = [];
      for (let k = 0; k < pl.v.length; k++) {
        const mo = motivoDe(k); if (!mo) continue;
        const ult = faixasPl[faixasPl.length - 1];
        if (ult && ult.mo === mo && ult.ate === k - 1) ult.ate = k; else faixasPl.push({ mo, de: k, ate: k });
      }
      const desenharPl = () => {
        pararPl?.();
        const valores = pl.v.map((v) => (fin(v) && v <= TETO_PL ? v : null));
        const ref = st.ref === 'media' ? est.media : est.mediana;
        const rotRef = st.ref === 'media' ? 'Média' : 'Mediana';
        const faixas = faixasPl.map((f) => ({ de: f.de, ate: f.ate, cor: css('--tinta-4'), opacidade: 0.14, rotulo: ROTULO_FAIXA[f.mo], dica: `${ROTULO_FAIXA[f.mo]}: ${f.de === f.ate ? mesAnoLongo(pl.d[f.de]) : `${mesAnoLongo(pl.d[f.de])} a ${mesAnoLongo(pl.d[f.ate])}`}` }));
        // Os meses sobre o lucro de 2009 (antes de valer a DFP de 2010): linha desenhada, faixa mais clara, fora das estatísticas.
        if (pl.lucroAnterior > 0) faixas.unshift({ de: 0, ate: pl.lucroAnterior - 1, cor: css('--tinta-4'), opacidade: 0.07, rotulo: 'Lucro de 2009', dica: `Lucro de 2009: ${mesAnoLongo(pl.d[0])} a ${mesAnoLongo(pl.d[pl.lucroAnterior - 1])}, fora da média e da mediana` });
        pararPl = G.linha($('#g-ib-pl'), { datas: pl.d, series: [{ nome: 'P/L', cor: corIbov, valores, area: true }], altura: 280, faixas, linhaRef: fin(ref) ? { valor: ref, rotulo: `${rotRef} ${num(ref, 1)}` } : null, fmtY: (v) => num(v, 0), fmtDica: (v) => `${num(v, 1)} vezes o lucro` });
      };
      const kAtual = pl.v.length - 1;
      $('#ib-pl-sub').textContent = `Preço sobre o lucro de 12 meses das empresas do índice, mês a mês, desde ${mesAnoLongo(pl.d[0])}`;
      const barato = fin(est.percentil) ? Math.round(100 - est.percentil) : null;
      $('#ib-pl-kpis').innerHTML = [
        `<div>Hoje<b>${num(pl.v[kAtual], 1)}</b>vezes o lucro, em ${dataBr(pl.d[kAtual])}</div>`,
        `<div>Média<b>${num(est.media, 1)}</b>harmônica, desde ${mesAnoLongo(pl.estatisticasDesde || pl.d[0])}</div>`,
        `<div>Mediana<b>${num(est.mediana, 1)}</b>dos meses com P/L desde ${mesAnoLongo(pl.estatisticasDesde || pl.d[0])}</div>`,
        barato != null ? `<div>Mais barato que hoje<b>${num(est.percentil, 0)}%</b>dos meses; ${barato}% foram mais caros</div>` : '',
      ].join('');
      const trechos = { negativo: [], cobertura: [], escala: [] };
      const primeiro = {};
      let iniT = null;
      for (let k = 0; k <= pl.v.length; k++) {
        const m = k < pl.v.length ? motivoDe(k) : null;
        if (iniT != null && m !== motivoDe(iniT)) { const mo = motivoDe(iniT); primeiro[mo] ??= iniT; trechos[mo].push(iniT === k - 1 ? mesAnoLongo(pl.d[iniT]) : `de ${mesAnoLongo(pl.d[iniT])} a ${mesAnoLongo(pl.d[k - 1])}`); iniT = null; }
        if (m && iniT == null) iniT = k;
      }
      // A nota é curta de propósito (pedido do dono, 23/11/2026: no celular ela dava 27 linhas); o porquê de cada
      // regra fica no CLAUDE.md e no scripts/ibov-historico.mjs.
      const TEXTO = {
        negativo: (t) => `Sem P/L ${t}: o lucro somado foi negativo, com as baixas contábeis da Petrobras, da Vale e da Eletrobras.`,
        cobertura: (t) => `Sem P/L ${t}: menos de 70% da carteira tem o lucro na base da CVM.`,
        escala: (t) => `Acima de ${TETO_PL} vezes ${t}, com o lucro perto de zero: fora da escala.`,
      };
      // Em ordem de data: o primeiro trecho de cada motivo decide a posição da frase.
      const notas = Object.keys(trechos).filter((mo) => trechos[mo].length).sort((x, y) => primeiro[x] - primeiro[y]).map((mo) => TEXTO[mo](listaNomes(trechos[mo])));
      const porExercicio = Array.isArray(pl.exercicio) && pl.exercicio.some((x) => x > 0) ? ' Empresa sem lucro de 12 meses no mês usa o do último exercício (quase todas de jul/2011 a fev/2012).' : '';
      $('#ib-pl-nota').textContent = `Carteira teórica de hoje: o valor de mercado somado sobre o lucro de 12 meses somado (prejuízo entra negativo), no free float de hoje. ${pl.lucroAnterior > 0 ? `Começa em ${mesAnoLongo(pl.d[0])}, com o lucro de 2009, o mais antigo nos dados da CVM. Até ${mesAnoLongo(pl.d[pl.lucroAnterior - 1])} é ele que vale, bem menor que o de 2010, e o P/L sai alto: esses meses ficam marcados e fora da média, da mediana e do percentil.` : `Começa em ${mesAnoLongo(pl.d[0])}, com o lucro de 2010.`}${porExercicio} ${notas.join(' ')}`;
      $('#ib-jan').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; st.janela = b.dataset.f; $$('#ib-jan button').forEach((x) => x.classList.toggle('on', x === b)); desenharIb(); });
      $('#ib-chips').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-e]'); if (!b) return;
        const id = b.dataset.e;
        st.sem = st.sem.includes(id) ? st.sem.filter((x) => x !== id) : [...st.sem, id];
        b.classList.toggle('on', st.sem.includes(id)); b.setAttribute('aria-pressed', st.sem.includes(id));
        desenharIb();
      });
      $('#ib-ref').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-r]'); if (!b) return; st.ref = b.dataset.r; $$('#ib-ref button').forEach((x) => x.classList.toggle('on', x === b)); desenharPl(); });
      desenharIb();
      desenharPl();
    },
  };

  /* ============================================================ MAIS ALUGADAS (aluguel de ações, B3) */
  /*
   * historico/derivados/ranking-aluguel.json, de scripts/derivados.mjs (desde 18/11/2026, pedido do dono): uma
   * linha por empresa (ação ou unit do site com free float declarado), nos mesmos números da seção Aluguel da
   * página da ação. Fato de mercado, sem leitura: número, data e definição. A variação é em pontos do free
   * float, contra o pregão `ref` (um mês antes, ou o primeiro do arquivo).
   */
  let rankingAluguel = null;
  const baixarRankingAluguel = () => {
    // Mesma trava da baixarDerivados: o servidor local responde 200 com a página para arquivo que não existe.
    rankingAluguel ||= fetch('/historico/derivados/ranking-aluguel.json')
      .then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null))
      .catch(() => null)
      .then((x) => { if (!x?.linhas) rankingAluguel = null; return x?.linhas ? x : null; });
    return rankingAluguel;
  };
  const pp = (v) => (fin(v) ? `${v > 0.00005 ? '+' : ''}${nf(1).format(v * 100)} p.p.` : '—');
  const COLS_ALUGUEL = [
    { id: 'emp', rot: () => 'Empresa' },
    { id: 'pct', rot: () => 'Do free float', v: (x) => x.pct, f: (x) => pct(x.pct, 1) },
    { id: 'var1m', rot: (r) => (r.ref ? `Desde ${dataBr(r.ref).slice(0, 5)}` : 'No mês'), dica: 'Variação do alugado, em pontos percentuais do free float', v: (x) => x.var1m, f: (x) => pp(x.var1m) },
    { id: 'taxa', rot: () => 'Taxa média do dia', dica: 'Média dos empréstimos registrados no pregão, ao ano', v: (x) => x.taxa, f: (x) => (fin(x.taxa) ? `${nf(2).format(x.taxa * 100)}% a.a.` : '—') },
    { id: 'dias', rot: () => 'Dias para cobrir', dica: 'Saldo alugado sobre o volume médio diário de dois meses', v: (x) => x.dias, f: (x) => num(x.dias, 1) },
    { id: 'valor', rot: () => 'Valor alugado', v: (x) => x.valor, f: (x) => grande(x.valor) },
  ];
  const Alugadas = {
    titulo: () => 'Mais alugadas',
    estado: { setor: '', busca: '', ord: 'pct', dir: -1 },
    html() {
      return `<div class="wrap"><div class="pag-cab"><div><p class="sobre">Aluguel de ações</p><h1 class="pag-titulo">Mais alugadas</h1><p class="pag-sub" id="alu-sub">Empresas com liquidez acima de ${PISO_DO_SITE} por dia, pela fatia das ações em circulação emprestada no banco de títulos da B3.</p></div><a class="mais" href="#/acoes">Busca avançada ${IC.seta}</a></div>
        <div class="card"><div class="faixa-mini der-kpi" id="alu-kpi" hidden></div>
          <div class="filtros"><input class="campo" style="width:240px" id="alu-busca" placeholder="Ticker, empresa ou segmento" value="${esc(Alugadas.estado.busca)}"><div style="display:flex;gap:6px;flex-wrap:wrap" id="alu-setores"></div></div>
          <div class="tabela-envolve" id="t-alugadas"><p class="mudo" style="padding:22px;margin:0">Carregando o ranking…</p></div></div>
        <p class="mudo der-fonte" id="alu-fonte"></p></div>`;
    },
    async montar() {
      let vivo = true;
      aoSair(() => { vivo = false; });
      const r = await baixarRankingAluguel();
      if (!vivo || !$('#t-alugadas')) return;
      if (!r) { $('#t-alugadas').innerHTML = '<p class="mudo" style="padding:22px;margin:0">O ranking ainda não saiu. Ele é refeito toda noite, com a posição de aluguel do pregão anterior.</p>'; return; }
      const st = Alugadas.estado;
      const linhas = r.linhas.filter((x) => EMP[x.t]).map((x) => ({ ...x, e: EMP[x.t] }));
      const link = (x) => `<a href="${linkAcao(x.t)}">${esc(x.t)}</a>`;
      const topo = (lista, v) => lista.filter((x) => fin(v(x))).sort((a, b) => v(b) - v(a))[0];
      const relevantes = linhas.filter((x) => x.pct >= 0.02);
      const [kPct, kTaxa, kValor, kVar] = [topo(linhas, (x) => x.pct), topo(relevantes, (x) => x.taxa), topo(linhas, (x) => x.valor), topo(linhas, (x) => x.var1m)];
      $('#alu-sub').textContent = `As ${linhas.length} empresas com liquidez acima de ${PISO_DO_SITE} por dia e free float declarado, pela fatia das ações em circulação emprestada no banco de títulos da B3. Posição no fim do pregão de ${dataBr(r.d)}. Clique numa coluna para ordenar e numa linha para abrir a empresa.`;
      const kpi = $('#alu-kpi');
      kpi.innerHTML = [
        kPct && `<div>Mais alugada<b>${link(kPct)} · ${pct(kPct.pct, 1)}</b>do free float</div>`,
        kTaxa && `<div>Taxa mais alta<b>${link(kTaxa)} · ${nf(2).format(kTaxa.taxa * 100)}% a.a.</b>entre as com 2% ou mais alugado</div>`,
        kValor && `<div>Maior valor alugado<b>${link(kValor)} · ${grande(kValor.valor)}</b>${pct(kValor.pct, 1)} do free float</div>`,
        kVar && `<div>Mais subiu ${r.ref ? `desde ${dataBr(r.ref).slice(0, 5)}` : 'no mês'}<b>${link(kVar)} · ${pp(kVar.var1m)}</b>do free float</div>`,
      ].filter(Boolean).join('');
      kpi.hidden = !kpi.innerHTML;
      const setores = [...new Set(linhas.map((x) => x.e.s).filter(Boolean))].sort();
      $('#alu-setores').innerHTML = `<button class="chip-f${!st.setor ? ' on' : ''}" data-s="" type="button">Todos</button>${setores.map((s) => `<button class="chip-f${s === st.setor ? ' on' : ''}" data-s="${esc(s)}" type="button">${esc(nomeSetor(s))}</button>`).join('')}`;
      $('#alu-fonte').textContent = `Fonte: B3, Boletim Diário (empréstimo de ativos), posição no fim do pregão de ${dataBr(r.d)}. Uma linha por empresa, pelo papel principal (a PETR4 não soma a PETR3). Free float: ações em circulação declaradas à CVM no formulário de referência; na unit, em ações equivalentes. Taxa média do dia: dos empréstimos registrados no pregão, ao ano. Dias para cobrir: saldo alugado dividido pelo volume médio diário de dois meses.${r.ref ? ` Desde ${dataBr(r.ref)}: variação do alugado em pontos percentuais do free float.` : ''} BDRs e ETFs ficam de fora, por não terem free float declarado à CVM${r.foraPorEvento ? `; e ${r.foraPorEvento === 1 ? 'uma empresa' : `${r.foraPorEvento} empresas`} com desdobramento ou grupamento depois da data do free float` : ''}.`;
      const desenhar = () => {
        const q = norm(st.busca);
        const col = COLS_ALUGUEL.find((c) => c.id === st.ord);
        const rows = linhas.filter((x) => !st.setor || x.e.s === st.setor).filter((x) => !q || norm(x.t).includes(q) || norm(x.e.n).includes(q) || norm(x.e.sg).includes(q) || norm(x.e.ss).includes(q))
          .sort((a, b) => { const p = col.v(a); const s = col.v(b); if (!fin(p)) return 1; if (!fin(s)) return -1; return (p - s) * st.dir; });
        $('#t-alugadas').innerHTML = `<table class="tabela"><thead><tr>${COLS_ALUGUEL.map((c) => `<th class="${c.v ? 'ord num' : ''}${c.id === st.ord ? ' on' : ''}" data-c="${c.id}"${c.dica ? ` title="${esc(c.dica)}"` : ''}>${c.rot(r)}${c.id === st.ord ? (st.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>
          ${rows.length ? rows.map((x) => `<tr class="link" data-t="${x.t}"><td>${empCel(x.e)}</td>${COLS_ALUGUEL.slice(1).map((c) => `<td class="num">${c.f(x)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${COLS_ALUGUEL.length}" class="mudo">Nenhuma empresa com esse filtro.</td></tr>`}</tbody></table>`;
      };
      desenhar();
      $('#alu-busca').addEventListener('input', (ev) => { st.busca = ev.target.value; desenhar(); });
      $('#alu-setores').addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; st.setor = b.dataset.s; $$('#alu-setores .chip-f').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#t-alugadas').addEventListener('click', (ev) => {
        const th = ev.target.closest('th.ord');
        if (th) { if (st.ord === th.dataset.c) st.dir *= -1; else { st.ord = th.dataset.c; st.dir = -1; } desenhar(); return; }
        const tr = ev.target.closest('tr[data-t]'); if (tr) location.hash = linkAcao(tr.dataset.t);
      });
    },
  };

  /* ============================================================ NOTÍCIAS e POST */
  const Noticias = {
    titulo: () => 'Notícias',
    estado: { cat: '' },
    html() {
      return `<div class="wrap"><div class="pag-cab"><div><p class="sobre">Notícias</p><h1 class="pag-titulo">O mercado, todo dia</h1><p class="pag-sub">A abertura e o fechamento montados a partir dos números do dia, os comunicados oficiais das empresas à CVM, o que saiu na imprensa e a agenda da semana.</p></div></div>
        <div class="grade g-2" id="posts">${cardPost(ABER, { grande: true })}${cardPost(FECH, { grande: true })}</div>
        <section class="secao grade g-84">
          <div class="card"><div class="card-cab"><div><h3 class="card-titulo">Comunicados à CVM</h3><p class="card-sub">${P.plantaoAte ? `Base aberta da CVM até ${dataBr(P.cvmAte)} e plantão de notícias da B3 até ${dataBr(P.plantaoAte.slice(0, 10))}, ${P.plantaoAte.slice(11, 16).replace(':', 'h')}` : `Base aberta da CVM, atualizada até ${dataBr(P.cvmAte)}`}</p></div><div class="seg" id="f-cat">${[['', 'Todos'], ['Fato relevante', 'Fatos relevantes'], ['Aviso aos acionistas', 'Avisos'], ['Comunicado', 'Comunicados']].map(([k, n]) => `<button type="button" data-c="${k}"${k === Noticias.estado.cat ? ' class="on"' : ''}>${n}</button>`).join('')}</div></div><div style="margin-top:8px" id="lista-cvm"></div></div>
          <div class="card acompanha"><div class="card-cab"><div><h3 class="card-titulo">Agenda da semana</h3><p class="card-sub">Fontes oficiais: IBGE, BCB, Fed, BLS e CVM; balanços lá fora pela Nasdaq</p></div></div>${agendaHtml(P.agenda, { desde: PREGAO })}</div>
        </section>
        <section class="secao card"><div class="card-cab"><div><h3 class="card-titulo">Na imprensa</h3><p class="card-sub">Manchetes sobre as 45 ações mais negociadas desde 10/11, com o link para o veículo</p></div></div><div style="margin-top:8px;columns:2;column-gap:0">${imprensaHtml(P.imprensa, 24)}</div></section>
      </div>`;
    },
    montar() {
      const desenhar = () => { const c = Noticias.estado.cat; $('#lista-cvm').innerHTML = cvmHtml(P.cvm.filter((x) => !c || x.cat === c), 14); };
      desenhar();
      $('#f-cat').addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b) return; Noticias.estado.cat = b.dataset.c; $$('#f-cat button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      ligarPosts($('#posts'));
    },
  };
  // Ao lado do panorama: as cotações que contam (as da hora do texto) e a agenda do próximo pregão. Era a lista
  // inteira do exterior em grupos, 36 linhas, e o dono pediu notícia em vez de "tacação de número".
  const LA_FORA = ['^GSPC', '^IXIC', '^DJI', '^VIX', '^TNX', '^STOXX50E', '^N225', 'BZ=F', 'GC=F', 'BTC-USD', 'BRL=X', 'EWZ'];
  function panoramaAside(p) {
    const semana = semanaDoPanorama(p);
    const linhas = LA_FORA.map((s) => (p.exterior || []).find((e) => e.s === s)).filter(Boolean).map((e) => {
      const vr = varPanorama(e, semana);
      return `<tr><td>${esc(NOME_CURTO[e.s] || e.nome.split(',')[0])}</td><td class="num">${num(e.v, e.c > 2 ? 2 : e.c)}</td><td class="num" style="color:${vr.v == null ? 'var(--tinta-3)' : (e.s === '^VIX' ? -vr.v : vr.v) > 0 ? 'var(--alta)' : 'var(--baixa)'}">${vr.txt}</td></tr>`;
    }).join('');
    return `<div class="card"><div class="card-cab"><h3 class="card-titulo">${semana ? 'Lá fora, na semana' : `Lá fora, às ${esc(p.hora)}`}</h3></div><div class="tabela-envolve"><table class="tabela"><tbody>${linhas}</tbody></table></div></div>
      <div class="card"><div class="card-cab"><h3 class="card-titulo">Próximo pregão da B3</h3></div>${agendaHtml(P.agenda.filter((e) => e.data === P.proximoPregao))}</div>`;
  }
  const Post = {
    titulo: (id) => POSTS[id]?.tipo || 'Notícia',
    html(id) {
      const p = POSTS[id] || FECH;
      const outro = p === FECH ? ABER : FECH;
      const tickers = [...new Set([...(p.altas || []), ...(p.baixas || [])].map((x) => x.t))];
      return `<div class="wrap"><article class="artigo">
        <div class="artigo-cab"><div class="post-meta"><span class="tag tag-post">${p.tipo}</span><span>${cap(extenso(p.data))} · ${p.hora}</span></div><h1>${esc(p.titulo)}</h1><p class="artigo-dek">${esc(p.linhaFina)}</p>
          <div class="artigo-autor"><span class="av"><img src="/research/marca/the-link-research_simbolo_negativo.svg" alt=""></span><span><b style="color:var(--tinta)">The Link Research</b><br>Equipe de análise · ${p.redacao === 'claude' ? 'redigido com inteligência artificial a partir dos fatos do dia, com os números conferidos' : 'texto automático, montado a partir dos números do dia'}</span></div></div>
        <div class="artigo-capa" id="capa">${capa(p)}</div>
        <div class="compartilhar" id="posts" style="margin-top:14px"><button class="btn" type="button" data-baixar="${p.id}">${IC.baixar}Baixar imagem</button><button class="btn" type="button" data-whats="${p.id}">${IC.zap}Copiar para o WhatsApp</button></div>
        <div class="artigo-grade">
          <div class="artigo-corpo">${p.corpo.map((x) => `<p>${esc(x)}</p>`).join('')}</div>
          ${(p.fontes || []).length ? `<div class="artigo-fontes"><h4>Fontes</h4><ul>${p.fontes.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.titulo)}</a><span>${esc(f.fonte)}</span></li>`).join('')}</ul><p>Texto redigido com inteligência artificial a partir ${p.tipo === 'Panorama' ? 'das cotações do exterior, do último pregão da B3, da agenda' : 'dos números da B3 e do Banco Central, da agenda, dos comunicados à CVM'} e destas reportagens. Cada número foi conferido automaticamente contra as fontes.</p></div>` : ''}
          <aside style="display:flex;flex-direction:column;gap:18px">
            ${p.tipo === 'Fechamento' ? `<div class="card"><div class="card-cab"><h3 class="card-titulo">Ibovespa, 60 pregões</h3></div><div class="card-corpo"><div class="grafico" id="g-ibov"></div></div></div>
            <div class="card"><div class="card-cab"><h3 class="card-titulo">Citadas no texto</h3></div><ul class="noticias" style="margin-top:8px">${tickers.filter((t) => EMP[t]).map((t) => `<li><a class="noticia" style="grid-template-columns:minmax(0,1fr) auto" href="${linkAcao(t)}">${empCel(EMP[t])}<span class="n-dir">${deltaS(EMP[t].ret?.d1, 1)}</span></a></li>`).join('')}</ul></div>` : p.tipo === 'Panorama' ? panoramaAside(p) : `<div class="card"><div class="card-cab"><h3 class="card-titulo">Agenda de hoje</h3></div>${agendaHtml(P.agenda.filter((e) => e.data === P.hoje))}</div>`}
            <a class="card" href="#/post/${outro.id}" style="overflow:hidden"><div class="post-capa">${capa(outro)}</div><div style="padding:14px 16px"><span class="tag tag-post">${outro.tipo}</span><div style="font-weight:650;margin-top:8px">${esc(outro.titulo)}</div></div></a>
          </aside>
        </div>
      </article></div>`;
    },
    montar(id) {
      const p = POSTS[id] || FECH;
      ligarPosts($('#posts'));
      if (p.tipo === 'Fechamento') {
        const s = ultimos(M.ibovSerie, 60);
        aoSair(G.linha($('#g-ibov'), { datas: s.map((x) => x[0]), series: [{ nome: 'Ibovespa', cor: css('--cobalto'), valores: s.map((x) => x[1]), area: true }], altura: 200, fmtY: (x) => nf(0).format(x / 1000) + ' mil', fmtDica: (x) => `${nf(0).format(x)} pts` }));
      }
    },
  };

  /* ============================================================ CARTEIRAS */
  /*
   * Carteira automatizada (26/11/2026, sugestão do Felipe aceita pelo dono): a pessoa escolhe a corretora e cai no
   * WhatsApp da assessoria que atende quem tem conta nela (Genial na GTF, XP e BTG na Brazil Wealth). É assessoria,
   * não análise (Resolução CVM 20): fica num cartão discreto, depois do desempenho, dizendo que o atendimento é da
   * assessoria parceira e que ela confere o perfil. Não cita a The Link Investimentos. Número novo ou corretora nova
   * entram só aqui.
   */
  const CORRETORAS_AUTOMATIZADA = [
    { id: 'genial', nome: 'Genial', tel: '5511972638000', logo: null },
    { id: 'xp', nome: 'XP', tel: '5511998429062', logo: '/research/logos/XPBR31.svg' },
    { id: 'btg', nome: 'BTG', completo: 'BTG Pactual', tel: '5511998429062', logo: '/research/logos/BPAC11.svg' },
  ];
  const linkAutomatizada = (c, k) => `https://wa.me/${k.tel}?text=${encodeURIComponent(`Olá! Vi a carteira ${c.nome} na The Link Research e quero aplicá-la de forma automatizada na minha conta da ${k.completo || k.nome}.`)}`;
  const automatizadaHtml = (c) => `<section class="secao card aut" style="margin-top:22px"><div class="aut-txt"><h3 class="card-titulo">Carteira automatizada</h3><p class="card-sub">Quer esta carteira aplicada e rebalanceada na sua conta? Escolha a corretora e fale com a assessoria pelo WhatsApp.</p></div>
      <div class="aut-corretoras" role="list">${CORRETORAS_AUTOMATIZADA.map((k) => `<a class="aut-btn" role="listitem" href="${linkAutomatizada(c, k)}" target="_blank" rel="noopener" data-corretora="${k.id}" aria-label="Aplicar a carteira ${esc(c.nome)} na ${k.completo || k.nome}, pelo WhatsApp">${k.logo ? `<img src="${k.logo}" alt="" width="28" height="28">` : `<span class="aut-sigla aut-${k.id}" aria-hidden="true">G</span>`}<span>${k.nome}</span></a>`).join('')}</div>
      <p class="aut-aviso">O atendimento é feito por assessoria de investimentos parceira, separada da equipe de análise. Ela confere se a carteira cabe no seu perfil antes de aplicar.</p></section>`;

  const COR_BENCH = { Ibovespa: '--tinta-4', IDIV: '--e1', 'S&P 500 em reais': '--e5', 'S&P 500': '--e5', CDI: '--e4' };
  const Carteiras = {
    titulo: () => 'Carteiras',
    html() {
      return `<div class="wrap"><div class="pag-cab"><div><p class="sobre">Carteiras recomendadas</p><h1 class="pag-titulo">Carteiras da casa</h1><p class="pag-sub">Três carteiras com regra escrita e rebalanceamento registrado. O retorno é total, com proventos, calculado do razão de operações, e cada papel mostra o que a equipe e o Sistema de valor dizem dele.</p></div></div>
        <div class="grade g-3">${P.carteiras.map((c) => { const bs = Object.values(c.bench); return `<a class="card cart-card" href="#/carteira/${c.id}" style="padding:24px"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cart-nome"><i style="background:${c.cor}"></i>${esc(c.nome)}</span><span class="chip">${c.composicao.length} papéis</span></div><div class="mudo" style="font-size:12px;margin-top:12px">Desde ${dataBr(c.desde)}</div><div class="cart-ret ${cls(c.acumulado)}" style="font-size:42px">${pct(c.acumulado, 1, true)}</div><div style="display:flex;gap:18px;flex-wrap:wrap;font-size:12px;color:var(--tinta-3)">${bs.map((b) => `<span>${esc(b.nome)}<br><b class="${cls(b.a[b.a.length - 1])}" style="font-size:14px">${pct(b.a[b.a.length - 1], 1, true)}</b></span>`).join('')}</div>${G.spark(c.pontos.map((p) => p[1]), { w: 380, h: 76, cor: c.cor })}<div style="display:flex;gap:6px;align-items:center">${c.composicao.slice(0, 6).map((p) => logo(p.t, 's')).join('')}<span class="mudo" style="font-size:12px;margin-left:4px">e mais ${Math.max(0, c.composicao.length - 6)}</span></div></a>`; }).join('')}</div></div>`;
    },
  };
  const Carteira = {
    titulo: (id) => P.carteiras.find((c) => c.id === id)?.nome || 'Carteira',
    html(id) {
      const c = P.carteiras.find((x) => x.id === id) || P.carteiras[0];
      const bs = Object.values(c.bench);
      const porAno = {};
      for (const m of c.mensais) { const [a, mm] = m.mes.split('-'); (porAno[a] ||= {})[Number(mm)] = m.r; }
      const corM = (r) => (!fin(r) ? 'var(--papel-2)' : `color-mix(in srgb, ${r >= 0 ? 'var(--alta-viva)' : 'var(--baixa-viva)'} ${Math.round(12 + Math.min(1, Math.abs(r) / 0.06) * 55)}%, var(--papel))`);
      const mensais = `<div class="mensais"><span></span>${MES_C.map((m, i) => `<span class="cab${i >= 6 ? ' c2' : ''}">${m}</span>`).join('')}<span class="cab totc">Ano</span>${Object.keys(porAno).sort().map((a) => { const ms = porAno[a]; const tot = Object.values(ms).reduce((x, r) => x * (1 + r), 1) - 1; return `<span class="ano">${a}</span>${Array.from({ length: 12 }, (_, i) => { const r = ms[i + 1]; return `<span class="cel${fin(r) ? '' : ' vazia'}${i >= 6 ? ' c2' : ''}" style="background:${corM(r)}">${fin(r) ? pct(r, 1) : ''}</span>`; }).join('')}<span class="tot ${cls(tot)}">${pct(tot, 1, true)}</span>`; }).join('')}</div>`;
      // Proventos de 12 meses pela data com: o rendimento primeiro, o mês a mês ao lado de quem pagou
      // (que, como a composição, fica com os assinantes). Carteira sem provento na base (a de BDRs) e
      // pacote antigo sem `prov12` ficam sem o bloco.
      const pv = c.prov12;
      let provHtml = '';
      // Vitrine: os proventos por papel não vieram (`papeisN` diz quantos são); o total sai do mês a mês.
      const pvOculto = !pv?.papeis?.length && pv?.papeisN > 0;
      if (pv?.n && (pv.papeis?.length || pvOculto)) {
        const total = pvOculto ? pv.meses.reduce((s, [, v]) => s + v, 0) : pv.papeis.reduce((s, [, v]) => s + v, 0);
        const topo = (pv.papeis || []).slice(0, 8);
        const resto = (pv.papeis || []).slice(8);
        const somaResto = resto.reduce((s, [, v]) => s + v, 0);
        const linhaPapel = ([t, v]) => { const e = EMP[t]; return `<tr class="${e ? 'link' : ''}" data-t="${e ? t : ''}"><td>${e ? empCel(e) : `<span class="emp">${logo(t, 's')}<span class="emp-txt"><span class="emp-t">${esc(t)}</span></span></span>`}</td><td class="num"><b>${brl(v, 0)}</b></td><td><span style="display:flex;align-items:center;justify-content:flex-end;gap:10px"><span class="prov-barra" style="flex:1;min-width:60px;height:6px;border-radius:3px;background:var(--fundo-2);overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, (v / topo[0][1]) * 100)}%;background:${c.cor}"></i></span><span class="tn" style="width:44px;text-align:right">${pct(v / total, 1)}</span></span></td></tr>`; };
        const outras = resto.length ? `<tr><td class="mudo">Outras ${resto.length} ${resto.length === 1 ? 'empresa' : 'empresas'}</td><td class="num">${brl(somaResto, 0)}</td><td class="mudo"><span class="tn" style="display:block;text-align:right">${pct(somaResto / total, 1)}</span></td></tr>` : '';
        provHtml = `<section class="secao grade g-75" style="margin-top:22px">
          <div class="card encher" style="--grafico-min:200px"><div class="card-cab"><div><h3 class="card-titulo">Proventos em 12 meses</h3><p class="card-sub">Dividendos e JCP pela data com, de ${dataBr(pv.de)} a ${dataBr(pv.ate)}; * mês incompleto</p></div></div>
            <div class="card-corpo"><div style="display:flex;gap:32px;flex-wrap:wrap;align-items:flex-end;margin-bottom:8px"><div><div class="mudo" style="font-size:12px">Dividend yield</div><b style="font:750 34px var(--f-display);color:${c.cor}">${pct(pv.dy, 1)}</b></div><div><div class="mudo" style="font-size:12px">Média por mês</div><b style="font:750 20px var(--f-display)">${brl(total / 12, 0)}</b></div></div>
            <div class="grafico" id="g-prov"></div></div></div>
          ${pro(`<div class="card"><div class="card-cab"><div><h3 class="card-titulo">Quem pagou</h3><p class="card-sub">${pvOculto ? pv.papeisN : pv.papeis.length} ${(pvOculto ? pv.papeisN : pv.papeis.length) === 1 ? 'empresa' : 'empresas'}, inclusive as que já saíram da carteira</p></div></div><div class="tabela-envolve" style="margin-top:10px"><table class="tabela"><thead><tr><th>Papel</th><th class="num">Proventos</th><th>Do total</th></tr></thead><tbody>${pvOculto ? linhasOcultas(Math.min(pv.papeisN, 9), 3) : `${topo.map(linhaPapel).join('')}${outras}`}</tbody></table></div></div>`, 'Proventos por empresa', 'Quanto cada empresa pagou à carteira fica com o plano Black.', 'pro', { botao: 'Assinar o Black', origem: 'carteiras', x: c.id })}
        </section>`;
      }
      const linhas = c.composicao.map((p, i) => { const e = EMP[p.t]; return `<tr class="${e ? 'link' : ''}" data-t="${e ? p.t : ''}"><td class="pos">${i + 1}</td><td>${e ? empCel(e) : `<span class="emp">${logo(p.t, 's')}<span class="emp-txt"><span class="emp-t">${esc(p.t)}</span><span class="emp-n">BDR</span></span></span>`}</td><td><span style="display:flex;align-items:center;gap:10px"><span style="flex:1;min-width:70px;height:6px;border-radius:3px;background:var(--fundo-2);overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, (p.peso / c.composicao[0].peso) * 100)}%;background:${c.cor}"></i></span><b class="tn" style="width:44px;text-align:right">${pct(p.peso, 1)}</b></span></td><td class="num ${cls(p.resultado)}">${pct(p.resultado, 1, true)}</td><td>${recChip(e?.guia?.rec) || '<span class="mudo">—</span>'}</td><td>${chipV(e?.v?.veredito) || '<span class="mudo" style="font-size:12px">—</span>'}</td><td class="num">${e ? pct(e.ind?.dy) : '—'}</td></tr>`; }).join('');
      return `<div class="wrap"><nav class="migalhas"><a href="#/carteiras">Carteiras</a><span class="barra">/</span><span>${esc(c.nome)}</span></nav>
        <div class="pag-cab com-acoes" style="padding-top:18px"><div><p class="sobre" style="color:${c.cor}">Carteira da casa</p><h1 class="pag-titulo">${esc(c.nome)}</h1><p class="pag-sub">Carteira recomendada da The Link Research, rebalanceada pela equipe. Criada em ${dataBr(c.criadaEm)} com patrimônio simulado de R$ 100 mil; último rebalanceamento em ${dataBr(c.ultimoRebalanceamento)}.</p></div><div class="pag-acoes"><button class="btn" type="button" data-assinar="rebalanceamento">${IC.sino}Avisar no rebalanceamento</button>${botaoSeguir(SEGUINDO_CART, c.id, 'Seguir carteira').replace('class="btn', 'class="btn btn-cobalto')}</div></div>
        <div class="card" style="padding:24px 24px 10px"><div style="display:flex;gap:40px;flex-wrap:wrap;align-items:flex-end"><div><div class="mudo" style="font-size:12px">Retorno total desde ${dataBr(c.desde)}</div><div class="cart-ret ${cls(c.acumulado)}" style="font-size:52px;margin-top:6px">${pct(c.acumulado, 2, true)}</div></div>${bs.map((b) => `<div><div class="mudo" style="font-size:12px">${esc(b.nome)} no período</div><b style="font:750 20px var(--f-display)" class="${cls(b.a[b.a.length - 1])}">${pct(b.a[b.a.length - 1], 2, true)}</b></div>`).join('')}<div><div class="mudo" style="font-size:12px">R$ 100 mil viraram</div><b style="font:750 20px var(--f-display)">${brl(c.patrimonio, 0)}</b></div><div><div class="mudo" style="font-size:12px">Proventos em 12 meses</div><b style="font:750 20px var(--f-display)">${brl(c.proventos12m, 0)}</b></div></div>
          <div class="grafico" id="g-cart" style="margin-top:18px"></div><div class="legenda" style="padding:6px 0 12px"><span><i style="background:${c.cor}"></i>${esc(c.nome)}</span>${bs.map((b) => `<span><i style="background:var(${COR_BENCH[b.nome] || '--tinta-4'})"></i>${esc(b.nome)}</span>`).join('')}</div></div>
        ${automatizadaHtml(c)}
        ${provHtml}
        <section class="secao" style="margin-top:22px">${pro(`<div class="card"><div class="card-cab"><div><h3 class="card-titulo">Composição</h3><p class="card-sub">Peso a mercado no fechamento de ${dataBr(P.dataPreco)}, com a recomendação da equipe e a leitura do Sistema de valor</p></div></div><div class="tabela-envolve" style="margin-top:10px"><table class="tabela"><thead><tr><th class="pos">#</th><th>Papel</th><th>Peso</th><th class="num">Desde a entrada</th><th>Equipe</th><th>Sistema</th><th class="num">DY</th></tr></thead><tbody>${linhas || linhasOcultas(c.composicaoN, 7)}</tbody></table></div></div>`, c.composicaoN ? `Composição da carteira: ${c.composicaoN} papéis` : 'Composição da carteira', 'Os papéis, os pesos e o rebalanceamento de cada mês ficam com o plano Black.', 'pro', { botao: 'Assinar o Black', origem: 'carteiras', x: c.id })}</section>
        ${c.composicao.length && window.PrismaRisco ? `<section class="secao" style="margin-top:22px">${pro('<div class="card"><div class="card-cab"><div><h3 class="card-titulo">Risco de cada posição</h3><p class="card-sub">Quanto cada papel contribui para a volatilidade e o beta da carteira de hoje</p></div></div><div class="card-corpo" id="cart-risco"><p class="mudo">Calculando…</p></div></div>', 'Risco de cada posição', 'A parte de cada papel na volatilidade da carteira fica com o plano Black.', 'pro', { botao: 'Assinar o Black', origem: 'carteiras', x: c.id })}</section>` : ''}
        <section class="secao card" style="margin-top:22px"><div class="card-cab"><div><h3 class="card-titulo">Retorno mês a mês</h3><p class="card-sub">Retorno total, com proventos; o mês corrente vai até ${dataBr(P.dataPreco)}</p></div></div><div class="card-corpo">${mensais}</div></section>
      </div>`;
    },
    montar(id) {
      const c = P.carteiras.find((x) => x.id === id) || P.carteiras[0];
      const series = [{ nome: c.nome, cor: c.cor, valores: c.pontos.map((p) => p[1]), area: true }, ...Object.values(c.bench).map((b) => ({ nome: b.nome, cor: css(COR_BENCH[b.nome] || '--tinta-4'), valores: b.a, tracejada: b.nome === 'CDI' }))];
      aoSair(G.linha($('#g-cart'), { datas: c.pontos.map((p) => p[0]), series, altura: 300, fmtY: (x) => pct(x, 0, true), fmtDica: (x) => pct(x, 2, true) }));
      // Risco por papel (research/risco.js): feito aqui, com a composição que o plano da pessoa trouxe.
      if ($('#cart-risco')) {
        let vivo = true; aoSair(() => { vivo = false; });
        const serie = (v) => { const d = []; const k = []; (v || []).forEach((x, i) => { if (fin(x)) { d.push(P.datas[i]); k.push(x); } }); return { d, c: k }; };
        const refT = /Dividendos/.test(c.nome) ? 'DIVO11' : /BDR/.test(c.nome) ? 'IVVB11' : 'BOVA11';
        import('/app/js/metrics.js').then((Met) => {
          if (!vivo || !$('#cart-risco')) return;
          const series = Object.fromEntries(c.composicao.map((p) => [p.t, serie(P.series?.[p.t] || P.benchmarks?.[p.t]?.c)]));
          const r = window.PrismaRisco.decompor({ posicoes: c.composicao.map((p) => ({ id: p.t, valor: p.peso })), series, ref: serie(P.benchmarks?.[refT]?.c), M: Met });
          $('#cart-risco').innerHTML = window.PrismaRisco.html(r, { num, dataBr, refNome: `${esc(P.benchmarks[refT].nome)} (${refT})`, nome: (t, curto) => (!curto && EMP[t] ? `<a href="${linkAcao(t)}"><b>${esc(t)}</b></a>` : `<b>${esc(t)}</b>`) });
        }).catch(() => { if (vivo && $('#cart-risco')) $('#cart-risco').closest('.secao').remove(); });
      }
      const pv = c.prov12;
      if (pv?.n && $('#g-prov')) {
        // A janela é de 365 dias, então as duas pontas são meses incompletos (o último vai até o pregão).
        const ultimoDia = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
        const incompleto = (i) => (i === 0 && pv.de.slice(8) !== '01') || (i === pv.meses.length - 1 && Number(pv.ate.slice(8)) < ultimoDia(pv.ate));
        aoSair(G.barras($('#g-prov'), { categorias: pv.meses.map(([m], i) => `${MES_C[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}${incompleto(i) ? '*' : ''}`), valores: pv.meses.map(([, v]) => v), cor: c.cor, altura: 'encher', alturaMin: 200, larguraRotulo: 48, fmt: (x) => (x >= 1000 ? `${num(x / 1000, 1)} mil` : num(x, 0)) }));
      }
      conteudo.addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-t]'); if (tr && tr.dataset.t) location.hash = linkAcao(tr.dataset.t); });
    },
  };

  /* ============================================================ PLANOS */
  /*
   * Os planos (25/11/2026, pedidos do dono): dois pagos na vitrine, Investidor e Black ("acho melhor ter só dois
   * planos mesmo, senão vai ficar muita assinatura pro cara escolher"). O acesso grátis continua existindo (Minha
   * Carteira e as páginas abertas), mas não é cartão nem coluna: vira uma linha embaixo dos cartões. O Black é o plano
   * `pro` do servidor, com o Desafio e o curso de opções; o `proSemDesafio` é a linha discreta "Já é aluno do
   * Desafio?" embaixo do cartão dele. `plano` é a chave do servidor (ver PRECO_POR_MES).
   * Os cartões mostram os destaques e a tabela de comparação, tudo: item novo de plano entra em RECURSOS_PLANOS (e no
   * cartão, se merecer destaque). O seletor de período abre no anual (pedido do dono, 23/11/2026).
   */
  const PLANOS = [
    {
      id: 'investidor', nome: 'Investidor', plano: 'investidor',
      lema: 'Para quem decide sozinho e quer o porquê de cada ideia.',
      itens: ['Minha Carteira: importe da B3 e da XP e acompanhe rentabilidade, proventos e imposto de renda', `Recomendação e preço-alvo da equipe para ${COM_REC} ações`, 'Relatórios de ações e setoriais, Stock Guide e Guia de BDRs', 'Sistema de valor para a bolsa inteira', 'Aluguel de ações e opções', 'Balanços desde 2010, com planilha', 'A visão da equipe em cada papel da sua carteira'],
      botao: 'Assinar o Investidor', assinar: 'investidor', classe: 'btn-cobalto',
    },
    {
      id: 'black', nome: NOME_DO_TOPO, plano: 'pro', selo: 'Com o Desafio de opções',
      lema: 'Para quem quer as carteiras da equipe, o mercado ao vivo e operar opções.',
      itens: ['Tudo do Investidor', 'Carteiras recomendadas, com composição e rebalanceamento', 'Modo Trader: o terminal em tela cheia', 'Desafio de Opções - Rafael Ferri', 'Sala Trading Floor: day trade de índice e dólar, ao vivo todo dia', 'Aula mensal com Sérgio Sanita', 'Análise da sua carteira com IA', 'Contato direto com os analistas'],
      botao: `Assinar o ${NOME_DO_TOPO}`, assinar: 'black', classe: 'btn-claro',
      alternativa: { plano: 'proSemDesafio', assinar: 'semDesafio', pergunta: 'Já é aluno do Desafio?' },
    },
  ];
  // Cada linha: rótulo e o que Investidor e Black têm (1 tem, 0 não tem, texto quando é em parte).
  const RECURSOS_PLANOS = [
    ['Sua carteira', [
      ['Minha Carteira: importação da B3 e da XP, rentabilidade, proventos e imposto de renda', 1, 1],
      ['Recomendação, alvo e Sistema de valor em cada papel da sua carteira', 1, 1],
      ['Alertas por e-mail: recomendação, alvo, data-com e balanço', 1, 1],
      ['Análise da sua carteira com IA', 0, 1],
    ]],
    ['Research da equipe', [
      [`Recomendação e preço-alvo para ${COM_REC} ações`, 1, 1],
      ['Relatórios de ações e setoriais', 1, 1],
      ['Stock Guide e Guia de BDRs', 1, 1],
      ['Sistema de valor: desconto, lucro e juro de cada ação', 1, 1],
      ['Guia de emissores bancários: de quem comprar CDB, LCI e LCA', 1, 1],
      ['Carteiras recomendadas', 'Rentabilidade', 'Completas'],
      ['Aviso no dia do rebalanceamento das carteiras', 0, 1],
      ['Contato direto com os analistas', 0, 1],
    ]],
    ['Empresas e mercado', [
      ['Balanços e múltiplos desde 2010, com planilha para o Excel', 1, 1],
      ['Aluguel de ações e grade de opções', 1, 1],
      ['Modo Trader: o terminal em tela cheia', 0, 1],
    ]],
    ['Ao vivo', [
      ['Sala Trading Floor: day trade de índice e dólar, ao vivo todo dia, no Zoom', 0, 1],
      ['Aula mensal com Sérgio Sanita, no Zoom', 0, 1],
    ]],
    ['Opções', [
      ['Desafio de Opções - Rafael Ferri', 0, 1],
      ['Curso de opções do Rafael Ferri', 0, 1],
    ]],
  ];
  const PERGUNTAS_PLANOS = [
    ['Dá para usar o site sem assinar?', 'Dá. A Minha Carteira (importação da B3 e da XP, rentabilidade, proventos e imposto de renda), a página de cada empresa com 5 anos de resultados, a abertura e o fechamento do mercado, as notícias e a agenda são abertos. A recomendação, o alvo e o Sistema de valor ficam com os planos.'],
    ['Já sou aluno do Desafio. Preciso pagar por ele de novo?', () => `Não. Embaixo do cartão do ${NOME_DO_TOPO} há a opção sem o Desafio e o curso, por R$ ${reais(precoNoPeriodo('proSemDesafio', 'anual').porMes)} por mês no anual, com todo o resto: carteiras recomendadas, modo Trader, sala Trading Floor, aula mensal, análise da carteira com IA e contato com os analistas.`],
    ['Como entro no Desafio e no curso de opções?', () => `No ${NOME_DO_TOPO}, o acesso ao Edu e ao app do Desafio é liberado no e-mail da compra, assim que o pagamento é confirmado.`],
    ['Como funciona o cupom?', () => { const c = cupomDoBlack(); return c ? `No cartão do ${NOME_DO_TOPO}, toque em "Resgatar cupom": o desconto de ${c.desconto}% vale na assinatura inteira, nas renovações também, e o código já vai aplicado para a compra.` : `Quando houver um cupom aberto, ele aparece no cartão do ${NOME_DO_TOPO}, com o botão "Resgatar cupom".`; }],
    ['Como funcionam o semestral e o anual?', () => `Você paga o período inteiro de uma vez, mais barato por mês que no mensal. No Investidor, R$ ${reais(precoNoPeriodo('investidor', 'semestral').porMes)} por mês no semestral e R$ ${reais(precoNoPeriodo('investidor', 'anual').porMes)} no anual, contra R$ ${reais(PRECO_MENSAL.investidor)} no mensal. O ${NOME_DO_TOPO} não tem mensal: sai por R$ ${reais(precoNoPeriodo('pro', 'semestral').porMes)} por mês no semestral e R$ ${reais(precoNoPeriodo('pro', 'anual').porMes)} no anual. No fim do período a assinatura renova pelo mesmo prazo, e dá para cancelar a renovação quando quiser no portal de pedidos da Guru.`],
    ['Onde passa a aula mensal?', 'No Zoom, para quem assina o Black. O acesso é liberado no e-mail da compra.'],
    ['Posso trocar de plano ou cancelar?', 'Quando quiser, no portal de pedidos da Guru, onde também se troca o cartão. Quem cancela continua com acesso até o fim do período já pago.'],
    ['E se eu me arrepender?', 'Você tem 7 dias de garantia, o direito de arrependimento das compras feitas pela internet: pedindo o reembolso em até 7 dias da compra, recebe o valor inteiro de volta, em qualquer plano e período.'],
  ];
  // O preço de um plano pago no período: o "por mês" grande, o preço de cima riscado quando há desconto e, embaixo,
  // quanto sai de uma vez e quanto se economiza. Com o cupom resgatado, o grande é o preço com o cupom e o riscado, o
  // preço de tela do mesmo período.
  function precoDoCartao(plano, pedido) {
    const v = precoNoPeriodo(plano, pedido);
    const periodo = v.periodo;
    const cupom = cupomDoPlano(plano);
    const quando = periodo === 'anual' ? 'por ano' : periodo === 'semestral' ? 'a cada 6 meses' : 'por mês';
    // Plano sem o período pedido (o Black no mensal): o cartão mostra o semestral e diz por quê.
    const nota = periodo !== pedido ? `Sem mensal: o ${NOME_DO_TOPO} é semestral ou anual. Este é o semestral.` : '';
    if (cupom) {
      const c = precoComCupom(plano, periodo, cupom);
      return {
        nota,
        de: `<s class="pl-de">R$ ${reais(v.porMes)}/mês</s>`,
        preco: `<span class="pl-moeda">R$</span>${reais(c.porMes)}<small>/mês</small>`,
        ciclo: periodo === 'mensal' ? 'por mês, com o cupom · cancele quando quiser'
          : `R$ ${reais(c.total)} ${quando}, com o cupom · R$ ${reais(c.economia)} a menos a cada cobrança`,
      };
    }
    return {
      de: v.desconto ? `<s class="pl-de">R$ ${reais(PRECO_MENSAL[plano])}/mês</s>` : '',
      preco: `<span class="pl-moeda">R$</span>${reais(v.porMes)}<small>/mês</small>`,
      ciclo: periodo === 'mensal' ? 'por mês · cancele quando quiser'
        : `R$ ${reais(v.total)} ${quando}${v.cheio > v.total ? ` · economia de R$ ${reais(v.cheio - v.total)}` : ''}`,
      nota,
    };
  }
  // O cupom no cartão do plano que o tem: o convite para resgatar ou, resgatado, o código aplicado.
  function cupomDoCartao(plano) {
    const c = cupomDoBlack();
    if (!c || c.plano !== plano) return '';
    // No canto de cima do cartão, como um bilhete (pedido do dono, 25/11/2026: "deveria ser aqui em cima.. e mais
    // destacado. Não feio com um monte de texto"). O que o cupom faz no preço aparece no próprio preço, ao resgatar.
    if (cupomResgatado()) return `<span class="pl-cupom on" title="Cupom ${esc(c.codigo)} aplicado: ${c.desconto}% na assinatura inteira">${IC.check}<b>${esc(c.codigo)}</b><em>−${c.desconto}%</em></span>`;
    return `<button type="button" class="pl-cupom" data-cupom="${esc(c.codigo)}" title="${c.desconto}% de desconto na assinatura inteira, nas renovações também"><b>−${c.desconto}%</b><em>Resgatar cupom</em></button>`;
  }
  function cartoesDosPlanos(periodo) {
    const item = (t) => `<li>${IC.check}<span>${t}</span></li>`;
    return PLANOS.map((p) => {
      const pr = precoDoCartao(p.plano, periodo);
      const alt = p.alternativa ? `<p class="pl-alt">${p.alternativa.pergunta} <a href="#/planos" data-assinar="${p.alternativa.assinar}" data-periodo="${periodoDoPlano(p.alternativa.plano, periodo)}">Leve o ${p.nome} sem o Desafio e o curso por R$ ${reais(precoNoPeriodo(p.alternativa.plano, periodo).porMes)}/mês</a></p>` : '';
      return `<div class="card plano pl-${p.id}${p.id === 'investidor' ? ' destaque' : ''}">${p.id === 'black' ? '<i class="pl-deco" aria-hidden="true"></i>' : ''}${p.selo ? `<span class="selo ${p.id === 'black' ? 'pill-pro' : 'pl-selo'}">${p.selo}</span>` : ''}
        <span class="plano-nome">${p.nome}</span>
        <div>${pr.de}<div class="plano-preco">${pr.preco}</div><span class="pl-ciclo">${pr.ciclo}</span>${pr.nota ? `<span class="pl-ciclo pl-sem-mensal">${pr.nota}</span>` : ''}</div>
        ${cupomDoCartao(p.plano)}
        <p>${p.lema}</p>
        <ul>${p.itens.map(item).join('')}</ul>
        <a class="btn btn-g ${p.classe}" href="#/planos" data-assinar="${p.assinar}" data-periodo="${periodoDoPlano(p.plano, periodo)}">${p.botao}</a>
        ${alt}
      </div>`;
    }).join('');
  }
  const cabecaDaTabelaDosPlanos = (periodo) => `<tr><th scope="col"><span class="sr">O que tem</span></th>${PLANOS.map((p) => `<th scope="col" class="pl-th-${p.id}"><b>${p.nome}</b><small>R$ ${reais(precoNoPeriodo(p.plano, periodo).porMes)}<em>/mês</em></small></th>`).join('')}</tr>`;
  const Planos = {
    estado: { periodo: PERIODO_PADRAO },
    titulo: () => 'Planos',
    html() {
      const st = Planos.estado;
      const celula = (v) => (v === 1 ? `<td class="pl-sim">${IC.check}<span class="sr">Incluído</span></td>`
        : v === 0 ? '<td class="pl-nao"><span aria-hidden="true">—</span><span class="sr">Não incluído</span></td>'
          : `<td class="pl-txt">${v}</td>`);
      const tabela = `<table class="pl-tabela">
        <thead id="pl-cab-tabela">${cabecaDaTabelaDosPlanos(st.periodo)}</thead>
        <tbody>${RECURSOS_PLANOS.map(([grupo, linhas]) => `<tr class="pl-grupo"><th colspan="3" scope="colgroup">${grupo}</th></tr>${linhas.map(([rot, ...v]) => `<tr><th scope="row">${rot}</th>${v.map(celula).join('')}</tr>`).join('')}`).join('')}</tbody>
      </table>`;
      return `<div class="wrap">
        <div class="pag-cab pl-cab"><div><p class="sobre">Planos</p><h1 class="pag-titulo">O research da The Link Research, todo dia</h1><p class="pag-sub">No Investidor, a recomendação, o alvo e os relatórios da equipe. No ${NOME_DO_TOPO}, as carteiras recomendadas, o modo Trader, a sala ao vivo e o Desafio de opções.</p></div></div>
        <div class="pl-periodo"><div class="seg" id="pl-periodo" role="group" aria-label="Período da assinatura">${Object.entries(PERIODOS).map(([k, per]) => `<button type="button" data-per="${k}" aria-pressed="${k === st.periodo}"${k === st.periodo ? ' class="on"' : ''}>${per.nome}${seloDoPeriodo(k)}</button>`).join('')}</div></div>
        <div class="planos" id="pl-cartoes">${cartoesDosPlanos(st.periodo)}</div>
        <p class="pl-garantia">${IC.check}<span>Garantia de 7 dias: se você se arrepender, pede o reembolso em até 7 dias da compra e recebe o valor inteiro de volta.</span></p>
        <p class="pl-nota">${window.PrismaPlano?.estado().cobranca ? 'O acesso é liberado na conta do Prisma com o mesmo e-mail da compra.' : 'As assinaturas abrem em breve. Por enquanto, todo o conteúdo está liberado.'}</p>
        <p class="pl-gratis">Ainda não quer assinar? <a href="#/minha-carteira">Monte a sua carteira sem pagar nada</a> e acompanhe o mercado nas páginas abertas.</p>
        <section class="secao"><div class="secao-cab"><div><p class="sobre">Compare</p><h2 class="titulo-secao">O que cada plano tem</h2></div></div>
          <div class="card pl-cmp"><div class="tabela-envolve">${tabela}</div></div>
        </section>
        <section class="secao"><div class="secao-cab"><div><p class="sobre">Dúvidas</p><h2 class="titulo-secao">Perguntas frequentes</h2></div></div>
          <div class="pl-faq">${PERGUNTAS_PLANOS.map(([p, r]) => `<details><summary>${p}</summary><p>${typeof r === 'function' ? r() : r}</p></details>`).join('')}</div>
        </section>
        <section class="secao"><div class="cta"><div><p class="sobre" style="color:#9fb3ff">Para assessorias e family offices</p><h2>A The Link Research com a sua equipe e os seus clientes</h2><p>Contas para cada assessor, a carteira de cada cliente lida pelo Sistema de valor, relatório com a marca do escritório e as imagens do dia prontas para mandar.</p><div class="hero-acoes"><a class="btn btn-claro btn-g" href="#/planos" data-assinar="contato">Falar com o The Link</a></div></div><ul class="cta-lista">${['Carteira do cliente contra as carteiras da casa', 'Relatório mensal com a marca do escritório', 'Abertura e fechamento com o logo da assessoria', 'Acesso por assessor, com permissões'].map((t) => `<li>${IC.check}<span>${t}</span></li>`).join('')}</ul></div></section>
      </div>`;
    },
    montar() {
      const redesenhar = () => {
        $('#pl-cartoes').innerHTML = cartoesDosPlanos(Planos.estado.periodo);
        $('#pl-cab-tabela').innerHTML = cabecaDaTabelaDosPlanos(Planos.estado.periodo);
        ajustarSelos($('#pl-cartoes'));
      };
      $('#pl-periodo')?.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-per]');
        if (!b || b.dataset.per === Planos.estado.periodo) return;
        Planos.estado.periodo = b.dataset.per;
        $$('#pl-periodo button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        redesenhar();
      });
      // Resgatar o cupom: vale nesta visita (sessionStorage), troca o preço do cartão e vai no link da compra.
      $('#pl-cartoes')?.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-cupom]');
        if (!b || b.dataset.cupom !== cupomDoBlack()?.codigo) return;
        try { sessionStorage.setItem(CHAVE_CUPOM, b.dataset.cupom); } catch (e) { /* sem armazenamento: o cupom não fica */ }
        redesenhar();
        if (cupomResgatado()) avisar(`Cupom ${b.dataset.cupom} aplicado no Black.`); else avisar('Não deu para guardar o cupom neste navegador.');
      });
    },
  };

  /* ============================================================ COMPARAR */
  /*
   * #/comparar/PETR4,PRIO3,VALE3: até seis ações (MAX_CMP) lado a lado, com o que o pacote do site tem de cada
   * uma. Valem as regras do site: alvo só o do Guia (sem consenso ou alvo de casa fora dele), e recomendação, alvo e
   * veredito do Sistema de valor ficam com os assinantes (a trava é visual, como no resto). A lista
   * mora no endereço para o link ser compartilhável; mexer nela redesenha sem voltar ao topo.
   */
  // Uma cor por posição na lista (MAX_CMP). A 5ª e a 6ª não são do espectro da marca: violeta e azul-céu, as duas
  // que sobravam nele, ficam a 10 e 13 de ΔE do cobalto e se confundem com ele no gráfico de seis linhas.
  const COR_CMP = ['--cobalto', '--e6', '--e4', '--e5', '--cmp-5', '--cmp-6'];
  const SUGESTOES_CMP = [['Bancos', ['ITUB4', 'BBDC4', 'BBAS3', 'SANB11']], ['Petróleo', ['PETR4', 'PRIO3', 'BRAV3']], ['Mineração e siderurgia', ['VALE3', 'GGBR4', 'CSNA3']], ['Elétricas', ['TAEE11', 'EGIE3', 'CPLE3', 'ISAE4']]];
  const FATORES_CMP = [['valor', 'Valor'], ['qualidade', 'Qualidade'], ['crescimento', 'Crescimento'], ['dividendos', 'Dividendos'], ['momento', 'Momento'], ['risco', 'Risco baixo']];
  // dir: 1 maior é melhor, -1 menor é melhor, sem dir não há melhor. pos: só valor positivo conta
  // (P/L de prejuízo não é o "menor"). naFin: não se aplica a banco e seguradora. fim: a empresa está sem o
  // múltiplo por prejuízo, patrimônio negativo ou EBITDA negativo (o pacote manda nulo nesses casos), e por
  // isso vai para o fim da fila da linha em vez de ficar fora dela. rank: o grupo entra no ranking das
  // comparadas (ficam de fora os de assinante e os percentis do Prisma). A regra da fila, do destaque e do
  // ranking é uma só e mora em research/comparar-ranking.js, com teste em tests/comparar-ranking.test.mjs.
  const GRUPOS_CMP = [
    { nome: 'Cotação', rank: true, linhas: [
      { rot: 'Preço', v: (e) => e.preco, f: (x) => brl(x) },
      { rot: 'No dia', v: (e) => e.ret?.d1, f: (x) => deltaS(x, 2) },
      { rot: 'No ano', dir: 1, v: (e) => e.ret?.ytd, f: (x) => deltaS(x) },
      { rot: '12 meses', dir: 1, v: (e) => e.ret?.a1, f: (x) => deltaS(x) },
      { rot: '12 meses com proventos', dir: 1, v: (e) => e.retT?.a1, f: (x) => deltaS(x) },
      { rot: 'Valor de mercado', v: (e) => e.vm, f: grande },
      { rot: 'Liquidez diária', v: (e) => e.liq, f: grande },
    ] },
    { nome: 'Recomendação da equipe', pro: true, linhas: [
      // Há ação com alvo da equipe e sem recomendação no Guia (bancos em nov/2026): não é "sem cobertura".
      { rot: 'Recomendação', html: (e) => recChip(e.guia?.rec) || (e.guiaV ? '<span class="rec rec-oculta">Recomendação</span>' : '') || `<span class="cmp-na">${fin(e.guia?.alvo) ? 'sem recomendação' : 'sem cobertura'}</span>` },
      { rot: 'Preço-alvo', v: (e) => e.guia?.alvo, f: (x) => brl(x) },
      { rot: 'Potencial até o alvo', dir: 1, v: (e) => e.guia?.potencial, f: (x) => deltaS(x, 0) },
    ] },
    { nome: 'Sistema de valor', pro: true, linhas: [
      { rot: 'Leitura', html: (e) => chipVOuOculto(e) || '<span class="cmp-na">fora da régua</span>' },
      { rot: 'Régua', html: (e) => (e.v?.rotulo && fin(e.v.atual) ? `${esc(e.v.rotulo)} ${mult(e.v.atual, e.v.regua === 'pvp' ? 2 : 1)}` : '—') },
      // Sem verde e vermelho: abaixo da própria mediana é mais barato, o que não é bom nem ruim sozinho.
      { rot: 'Contra a mediana de 5 anos', dir: -1, v: (e) => (fin(e.v?.atual) && fin(e.v?.mediana) && e.v.mediana > 0 ? e.v.atual / e.v.mediana - 1 : null), f: (x) => pct(x, 0, true) },
    ] },
    { nome: 'Múltiplos', rank: true, linhas: [
      { rot: 'P/L', dir: -1, pos: true, v: (e) => e.ind?.pl, f: (x) => mult(x), fim: (e) => fin(e.ind?.lucro12m) && e.ind.lucro12m <= 0 },
      { rot: 'P/VP', dir: -1, pos: true, v: (e) => e.ind?.pvp, f: (x) => mult(x, 2), fim: (e) => fin(e.ind?.vpa) && e.ind.vpa <= 0 },
      { rot: 'EV/EBITDA', dir: -1, pos: true, naFin: true, v: (e) => e.ind?.evEbitda, f: (x) => mult(x), fim: (e) => fin(e.ind?.ebitda12m) && e.ind.ebitda12m <= 0 },
      { rot: 'Dividend yield 12 meses', dir: 1, v: (e) => e.ind?.dy, f: (x) => pct(x) },
    ] },
    { nome: 'Rentabilidade', rank: true, linhas: [
      { rot: 'ROE', dir: 1, v: (e) => e.ind?.roe, f: (x) => pct(x) },
      { rot: 'ROIC', dir: 1, naFin: true, v: (e) => e.ind?.roic, f: (x) => pct(x) },
      { rot: 'Margem EBITDA', dir: 1, naFin: true, v: (e) => e.ind?.mEbitda, f: (x) => pct(x) },
      { rot: 'Margem líquida', dir: 1, v: (e) => e.ind?.mLiq, f: (x) => pct(x) },
    ] },
    { nome: 'Dívida e crescimento', rank: true, linhas: [
      { rot: 'Dívida líquida/EBITDA', dir: -1, naFin: true, v: (e) => e.ind?.dle, f: (x) => mult(x, 2) },
      { rot: 'Liquidez corrente', dir: 1, naFin: true, v: (e) => e.ind?.liqCorrente, f: (x) => num(x, 2) },
      { rot: 'Receita: crescimento ao ano em 5 anos', dir: 1, v: (e) => e.ind?.cagrR5, f: (x) => pct(x) },
      { rot: 'Lucro: crescimento ao ano em 5 anos', dir: 1, v: (e) => e.ind?.cagrL5, f: (x) => pct(x) },
    ] },
    { nome: 'Risco', rank: true, linhas: [
      { rot: 'Volatilidade 1 ano', dir: -1, v: (e) => e.risco?.vol1a, f: (x) => pct(x, 0) },
      { rot: 'Beta 1 ano', v: (e) => e.risco?.beta1a, f: (x) => num(x, 2) },
    ] },
    { nome: 'Fatores, percentil no mercado', linhas: FATORES_CMP.map(([k, rot]) => ({ rot, dir: 1, v: (e) => e.fat?.[k], f: (x) => num(x, 0) })) },
  ];
  // Fila de cada linha, destaque e ranking: research/comparar-ranking.js, carregado antes deste arquivo. Sem ele
  // (index.html antigo em cache com este app.js novo) a tabela sai sem destaque e sem o quadro, mas não quebra.
  const RK = window.PrismaRanking || null;
  /** Quem tem o melhor valor da linha: precisa de dois na fila; empate destaca todos, tudo igual não destaca. */
  const melhoresDaLinha = (l, emps) => (RK ? RK.melhoresDaLinha(l, emps) : new Set());
  const Comparar = {
    titulo: () => 'Comparar',
    estado: { faixa: '1A', ibov: false },
    focar: false,
    html(arg) {
      const lista = listaComparar(arg);
      const emps = lista.map((t) => EMP[t]);
      const chips = emps.map((e, i) => `<span class="cmp-chip"><i style="background:var(${COR_CMP[i]})"></i>${empLink(e.t)}<button type="button" class="cmp-tirar" data-tirar="${esc(e.t)}" title="Tirar ${esc(e.t)} da comparação" aria-label="Tirar ${esc(e.t)} da comparação">×</button></span>`).join('');
      const campo = lista.length < MAX_CMP
        ? `<div class="cmp-add"><input class="campo" id="cmp-campo" placeholder="${lista.length ? 'Adicionar ação' : 'Ticker ou nome da empresa'}" autocomplete="off" spellcheck="false" aria-label="Adicionar ação à comparação"><div class="cmp-lista" id="cmp-lista"></div></div>`
        : `<span class="mudo" style="font-size:12.5px">Até ${MAX_CMP} ações por vez: tire uma para trocar.</span>`;
      const cab = `<div class="pag-cab"><div><p class="sobre">Comparar</p><h1 class="pag-titulo">Ações lado a lado</h1><p class="pag-sub">Até seis empresas com preço, recomendação da equipe, Sistema de valor e indicadores, com o melhor de cada linha em destaque.</p></div></div>`;
      const escolha = `<div class="card"><div class="cmp-escolha">${chips}${campo}</div>${lista.length < 2 ? Comparar.sugestoes(emps) : ''}</div>`;
      if (lista.length < 2) return `<div class="wrap">${cab}${escolha}</div>`;
      const st = Comparar.estado;
      return `<div class="wrap">${cab}${escolha}
        <section class="secao card"><div class="card-cab"><div><h3 class="card-titulo">Desempenho</h3><p class="card-sub" id="cmp-desde"></p></div>
          <div class="ctl"><div class="seg" id="cmp-faixas">${FAIXAS.map((f) => `<button type="button" data-f="${f}" class="${f === st.faixa ? 'on' : ''}">${rotuloFaixa(f)}</button>`).join('')}</div><button class="comp${st.ibov ? ' on' : ''}" id="cmp-ibov" type="button"><i style="background:var(--tinta-4)"></i>Ibovespa</button></div></div>
          <div class="card-corpo"><div class="legenda" id="cmp-legenda"></div><div class="grafico" id="cmp-grafico" style="margin-top:12px"></div></div></section>
        ${Comparar.ranking(emps)}
        <section class="secao card"><div class="card-cab"><div><h3 class="card-titulo">Lado a lado</h3><p class="card-sub">Em destaque, o melhor de cada linha (a seta diz se maior ou menor é melhor). Indicadores dos 12 meses até a última demonstração entregue à CVM; preço de ${dataBr(P.aoVivo?.dia || P.dataPreco)}.</p></div></div>
          <div style="margin-top:10px">${Comparar.tabela(emps)}</div></section>
      </div>`;
    },
    sugestoes(emps) {
      if (emps.length === 1) {
        const pares = paresDe(emps[0], 6);
        return pares.length ? `<div class="cmp-sug"><span class="mudo">Comparar ${esc(emps[0].n)} com:</span>${pares.map((t) => `<button type="button" class="chip-f" data-por="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : '';
      }
      const grupos = SUGESTOES_CMP.map(([nome, ts]) => [nome, ts.filter((t) => EMP[t])]).filter(([, ts]) => ts.length >= 2);
      return `<div class="cmp-sug"><span class="mudo">Comece por:</span>${grupos.map(([nome, ts]) => `<a class="chip-f" href="${linkComparar(ts)}">${esc(nome)}: ${ts.join(', ')}</a>`).join('')}</div>`;
    },
    /*
     * Ranking das comparadas (18/11/2026, pedido do dono: "uma espécie de ranking entre essas empresas comparadas
     * (talvez puxando dos próprios números que estão na tela)"). A conta está em research/comparar-ranking.js:
     * em cada indicador com seta dos grupos `rank`, a melhor leva 100, a pior 0 e as do meio ficam em degraus
     * iguais; a nota é a média. O quadro diz a regra e o que fica de fora, mostra a posição por grupo ao lado
     * da nota (número sozinho não explica) e não chama a primeira de "melhor ação": quem recomenda é a
     * equipe, e a recomendação dela não entra na conta. Igual para visitante e assinante, porque só usa linhas
     * abertas. Com menos de duas empresas com nota, o quadro não aparece.
     */
    ranking(emps) {
      if (!RK) return '';
      const r = RK.rankingDasComparadas(emps, GRUPOS_CMP);
      if (r.empresas.filter((x) => x.nota !== null).length < 2) return '';
      const cor = new Map(emps.map((e, i) => [e.t, COR_CMP[i]]));
      const ord = (n) => `${n}º`;
      const item = (x) => {
        const grupos = r.grupos.map((g) => {
          const y = x.grupos[g]; const tem = y && y.posicao !== null;
          const dica = tem ? `${g}: ${y.nota} pontos em ${y.linhas} ${y.linhas === 1 ? 'indicador' : 'indicadores'}` : `${g}: sem número para comparar`;
          return `<span class="rk-g${tem && y.posicao === 1 ? ' p1' : ''}${tem ? '' : ' sem'}" title="${esc(dica)}"><small>${esc(g)}</small><b>${tem ? ord(y.posicao) : '—'}</b></span>`;
        }).join('');
        const nota = x.nota === null
          ? `<span class="rk-nota sem"><span class="cmp-na">poucos indicadores para comparar</span></span>`
          : `<span class="rk-nota"><b>${x.nota}</b><span class="rk-barra"><i style="width:${x.nota}%;background:var(${cor.get(x.t)})"></i></span>${x.linhas < r.indicadores ? `<small>em ${x.linhas} dos ${r.indicadores} indicadores</small>` : ''}</span>`;
        return `<li class="rk-item"><span class="rk-pos${x.posicao === 1 ? ' p1' : ''}">${x.posicao === null ? '—' : ord(x.posicao)}</span><span class="rk-emp"><i style="background:var(${cor.get(x.t)})"></i>${empLink(x.t)}</span>${nota}<span class="rk-grupos">${x.nota === null ? '' : grupos}</span></li>`;
      };
      return `<section class="secao card" id="cmp-ranking"><div class="card-cab"><div><h3 class="card-titulo">Ranking pelos indicadores</h3><p class="card-sub">A posição de cada empresa em ${r.indicadores} indicadores da tabela abaixo: cotação, múltiplos, rentabilidade, dívida e crescimento e risco. É uma conta sobre os números, não uma recomendação.</p></div></div>
        <ol class="rk">${r.empresas.map(item).join('')}</ol>
        <p class="rk-pe">Como é feita: em cada indicador, a melhor das comparadas leva 100 pontos, a pior leva 0 e as do meio ficam em degraus iguais; empate divide. A nota é a média dos indicadores em que a empresa tem número, todos com o mesmo peso. Quem está sem múltiplo por causa de prejuízo fica em último naquele indicador. Não entram a recomendação da equipe, o Sistema de valor nem os percentis dos fatores, mesmo tendo seta na tabela.</p></section>`;
    },
    linhasDaTabela(grupos, emps) {
      const n = emps.length + 1;
      const seta = (l) => (l.dir ? `<span class="cmp-dir" title="${l.dir > 0 ? 'Maior é melhor' : 'Menor é melhor'}">${l.dir > 0 ? '↑' : '↓'}</span>` : '');
      const celula = (l, e, melhores) => {
        if (l.naFin && e.fin) return '<td class="num"><span class="cmp-na" title="Não se aplica a banco e seguradora">n/a</span></td>';
        if (l.html) return `<td class="num quebra">${l.html(e)}</td>`;
        const x = l.v(e);
        return `<td class="num${melhores.has(e.t) ? ' melhor' : ''}">${fin(x) ? l.f(x) : '—'}</td>`;
      };
      // O título do grupo vai num span (.cmp-grupo) que fica parado quando a tabela rola de lado: a célula ocupa a
      // tabela inteira, e o sticky dela não tem para onde ir.
      return grupos.map((g) => `<tr class="sep"><td colspan="${n}"><span class="cmp-grupo">${esc(g.nome)}${g.pro ? `<a class="pill-pro cmp-trava" href="#/planos">${IC.cadeado} Assinantes</a>` : ''}</span></td></tr>${g.linhas.map((l) => {
        const melhores = melhoresDaLinha(l, emps);
        return `<tr${g.pro ? ' class="so-pro"' : ''}><td>${esc(l.rot)}${seta(l)}</td>${emps.map((e) => celula(l, e, melhores)).join('')}</tr>`;
      }).join('')}`).join('');
    },
    tabela(emps) {
      const corpo = Comparar.linhasDaTabela(GRUPOS_CMP, emps);
      // O cabeçalho com as empresas mora numa faixa própria, FORA da caixa que rola de lado: dentro dela o sticky
      // se prende à caixa e nunca enxerga a página, e era por isso que ele sumia ao descer a tabela. As duas
      // tabelas têm as mesmas classes e o mesmo colgroup, então as colunas batem; o montar() copia a rolagem
      // lateral do corpo para a faixa. O thead de dentro fica só para leitor de tela, com altura zero.
      const cols = `<colgroup><col class="cmp-rot">${emps.map(() => '<col>').join('')}</colgroup>`;
      return `<div class="cmp-topo" id="cmp-topo"><table class="tabela comparar" role="presentation" style="--cmp-n:${emps.length}">${cols}
          <thead><tr><th></th>${emps.map((e, i) => `<th class="num"><div class="cmp-cel"><span class="cmp-cab"><i style="background:var(${COR_CMP[i]})"></i>${empLink(e.t)}</span></div></th>`).join('')}</tr></thead></table></div>
        <div class="tabela-envolve" id="cmp-corpo"><table class="tabela comparar" style="--cmp-n:${emps.length}">${cols}
          <thead class="cmp-leitor"><tr><th scope="col"><span class="sr">Indicador</span></th>${emps.map((e) => `<th scope="col"><span class="sr">${esc(e.t)}</span></th>`).join('')}</tr></thead>
          <tbody>${corpo}</tbody></table></div>`;
    },
    montar(arg) {
      const lista = listaComparar(arg);
      const emps = lista.map((t) => EMP[t]);
      const st = Comparar.estado;
      // Regrava o endereço sem disparar o roteador e redesenha no mesmo lugar da página.
      const ir = (nova) => { history.replaceState(null, '', linkComparar(nova)); rolar = false; const y = window.scrollY; rotear(); window.scrollTo(0, y); };
      // Ticker que o site não tem ou repetido sai também do endereço, que é o que se compartilha.
      if (lista.length && decodeURIComponent(location.hash) !== decodeURIComponent(linkComparar(lista))) history.replaceState(null, '', linkComparar(lista));
      $('.cmp-escolha').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tirar]'); if (b) ir(lista.filter((t) => t !== b.dataset.tirar)); });
      $('.cmp-sug')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-por]'); if (b) ir([...lista, b.dataset.por]); });
      // Cabeçalho das empresas parado no topo: acompanha a rolagem lateral do corpo (celular) e ganha sombra
      // enquanto está grudado. Quem diz que grudou é o próprio cabeçalho: a área observada começa 1 px abaixo
      // do topo fixo, então grudado ele fica com 1 px de fora. Os dois limites (0 e 1) pegam também o pulo
      // direto para o meio da tabela, que uma linha-vigia acima dele não via (ela nunca passava pela tela).
      const topoCmp = $('#cmp-topo'); const corpoCmp = $('#cmp-corpo');
      if (topoCmp && corpoCmp) {
        corpoCmp.addEventListener('scroll', () => { topoCmp.scrollLeft = corpoCmp.scrollLeft; }, { passive: true });
        if ('IntersectionObserver' in window) {
          new IntersectionObserver(([r]) => topoCmp.classList.toggle('grudado', r.intersectionRatio < 1 && r.boundingClientRect.top <= (r.rootBounds?.top ?? 0)),
            { rootMargin: `-${topoFixo() + 1}px 0px 0px 0px`, threshold: [0, 1] }).observe(topoCmp);
        }
      }
      const campo = $('#cmp-campo'); const caixa = $('#cmp-lista');
      if (campo) {
        let achados = [];
        const mostrar = () => {
          const q = campo.value.trim();
          achados = q ? acharEmpresas(q, 7, lista) : (emps.length ? paresDe(emps[0], 6, lista) : maisNegociadas(6, lista).map((e) => e.t)).map((t) => EMP[t]).filter((e) => e && !lista.includes(e.t));
          const titulo = q ? 'Ações' : emps.length ? `Comparar com ${esc(emps[0].n)}` : 'Mais negociadas';
          caixa.innerHTML = achados.length ? `<div class="busca-grupo">${titulo}</div>${achados.map((e, k) => `<div class="busca-item${k === 0 ? ' on' : ''}" data-por="${esc(e.t)}">${empCel(e)}<span class="dir"><span class="tn">${brl(e.preco)}</span>${deltaS(e.ret?.d1, 2)}</span></div>`).join('')}` : '<div class="busca-grupo" style="text-transform:none;letter-spacing:0">Nada encontrado.</div>';
          caixa.classList.add('aberta');
        };
        const pegar = (t) => { Comparar.focar = true; ir([...lista, t]); };
        campo.addEventListener('focus', mostrar);
        campo.addEventListener('input', mostrar);
        campo.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' && achados[0]) { ev.preventDefault(); pegar(achados[0].t); }
          if (ev.key === 'Escape') { caixa.classList.remove('aberta'); campo.blur(); }
        });
        // mousedown: o clique em item não pode deixar o campo perder o foco antes de escolher.
        caixa.addEventListener('mousedown', (ev) => { const it = ev.target.closest('[data-por]'); if (it) { ev.preventDefault(); pegar(it.dataset.por); } });
        const fora = (ev) => { if (!ev.target.closest('.cmp-add')) caixa.classList.remove('aberta'); };
        document.addEventListener('click', fora);
        aoSair(() => document.removeEventListener('click', fora));
        // Quem acabou de pôr uma ação na lista continua no campo, para pôr a próxima.
        if (Comparar.focar) { Comparar.focar = false; campo.focus(); }
      }
      if (emps.length < 2) return;
      let parar = null;
      let vez = 0; let vivo = true;
      aoSair(() => { vivo = false; parar?.(); });
      // Bancos: crédito, capital e composição da carteira pelo IF.data (research/bancos-bacen.js). Só com banco na lista, e
      // fora do ranking: entram depois, quando os arquivos chegam.
      if (window.PrismaBacen?.comparar && emps.some((e) => e.fin)) {
        Promise.all(emps.map(async (e) => [e.t, e.fin ? await window.PrismaBacen.baixar(e.t) : null])).then((pares) => {
          const corpoT = $('#cmp-corpo tbody');
          const c = vivo && corpoT ? window.PrismaBacen.comparar(Object.fromEntries(pares), { num }) : null;
          if (!c) return;
          corpoT.insertAdjacentHTML('beforeend', Comparar.linhasDaTabela(c.grupos, emps));
          if (c.barras.length) corpoT.closest('section').insertAdjacentHTML('beforebegin', window.PrismaBacen.quadroComparar(c, { esc, num }));
        });
      }
      const desenhar = async () => {
        const minha = ++vez;
        let datas = P.datas;
        let curvas = emps.map((e) => serieDe(e.t) || []);
        let ibov = P.benchmarks.BOVA11.c;
        let arqs = [];
        if (LONGAS.has(st.faixa)) {
          $('#cmp-desde').textContent = 'Carregando o histórico…';
          const [cal, doIbov, ...doPapel] = await Promise.all([calendario(), st.ibov ? baixarLongo('IBOV') : null, ...emps.map((e) => baixarLongo(e.t))]);
          if (!vivo || minha !== vez) return;
          if (cal) { datas = cal.datas; curvas = curvas.map((c, i) => emendar(cal, doPapel[i], c)); ibov = indiceAteOFim(cal, doIbov, ibov); arqs = doPapel; }
        }
        parar?.(); parar = null;
        const k0 = inicioDaJanela(st.faixa, datas);
        // Todas a partir do primeiro pregão em que todas têm preço na janela: ação listada há pouco
        // não pode ser posta ao lado de outra medida desde antes dela existir.
        const primeiros = curvas.map((c) => c.slice(k0).findIndex(fin));
        if (primeiros.some((i) => i < 0)) { $('#cmp-grafico').innerHTML = '<p class="mudo">Sem preço de todas nesta janela.</p>'; $('#cmp-legenda').innerHTML = ''; return; }
        // O desenho começa nesse pregão: sem os anos em branco de quem estreou depois do começo da janela.
        const i0 = Math.max(...primeiros); const kc = k0 + i0;
        const desde = (c) => c.slice(kc);
        const series = emps.map((e, i) => ({ nome: e.t, cor: css(COR_CMP[i]), valores: normalizar(desde(curvas[i])) }));
        if (st.ibov) series.push({ nome: 'Ibovespa', cor: css('--tinta-4'), valores: normalizar(desde(ibov)), tracejada: true });
        // Quem herdou o histórico de outro papel dentro da janela (ITUB4 da ITAU4) é dito junto.
        const notas = emps.flatMap((e, i) => herdados(arqs[i], datas[kc]).map((x) => `${esc(e.t)}: ${x}`));
        $('#cmp-desde').innerHTML = `Variação do preço, sem proventos, desde ${dataBr(datas[kc])}${i0 > 0 ? ', o primeiro pregão com preço de todas' : ''}${notas.length ? `. ${notas.join('; ')}` : ''}`;
        $('#cmp-legenda').innerHTML = [...emps.map((e, i) => `<span><i style="background:var(${COR_CMP[i]})"></i><b>${esc(e.t)}</b> ${deltaS(variacaoDe(curvas[i], kc))}</span>`), st.ibov ? `<span><i style="background:var(--tinta-4)"></i><b>Ibovespa</b> ${deltaS(variacaoDe(ibov, kc))}</span>` : ''].join('');
        parar = G.linha($('#cmp-grafico'), { datas: datas.slice(kc), series, altura: 320, fmtY: (x) => pct(x, 0, true), fmtDica: (x) => pct(x, 1, true) });
      };
      desenhar();
      $('#cmp-faixas').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-f]'); if (!b) return; st.faixa = b.dataset.f; $$('#cmp-faixas button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); });
      $('#cmp-ibov').addEventListener('click', (ev) => { st.ibov = !st.ibov; ev.currentTarget.classList.toggle('on', st.ibov); desenhar(); });
    },
  };

  VIEWS = { '': Mercado, acao: Acao, acoes: Acoes, alugadas: Alugadas, comparar: Comparar, ideias: Ideias, carteiras: Carteiras, carteira: Carteira, noticias: Noticias, post: Post, planos: Planos, ibovespa: Ibovespa };
  // Mapas do S&P 500 e do Nasdaq-100 (research/mapas.js, #/mapa/<índice>, desde 20/11/2026): se o arquivo não
  // vier, o site segue sem a página e sem os links para ela.
  if (window.PrismaMapas?.pagina) VIEWS.mapa = window.PrismaMapas.pagina({ G, $, $$, esc, num, pct, deltaS, cls, EMP, LOGOS, logoSrc, linkAcao, aoSair });
  // Criptomoedas (research/cripto.js, #/cripto e #/cripto/<SÍMBOLO>, desde 24/11/2026): as dez maiores por valor de
  // mercado, com o gráfico. Se o arquivo não vier, o site segue sem a página e sem o grupo na busca.
  if (window.PrismaCripto?.pagina) VIEWS.cripto = window.PrismaCripto.pagina({ G, $, $$, esc, num, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, IC });
  // ETFs (research/etf.js, #/etf e #/etf/<TICKER>, desde 24/11/2026): os das listas oficiais da B3 (renda variável e
  // cripto) com giro de página, com o gráfico, o cadastro da CVM e os rendimentos. Se o arquivo não vier, o site segue
  // sem a página e sem o grupo na busca.
  if (window.PrismaEtf?.pagina) VIEWS.etf = window.PrismaEtf.pagina({ G, $, $$, esc, num, brl, grande, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, velasDoPapel, baixarLongo, IC });
  // FIIs (research/fii.js, #/fii e #/fii/<TICKER>, desde 24/11/2026): os que giram uns R$ 100 mil por dia ou mais, com os
  // informes da CVM (patrimônio, valor patrimonial, imóveis, vacância), os rendimentos e o Raio-X contra o segmento. Se o
  // arquivo não vier, o site segue sem a página e sem o grupo na busca.
  if (window.PrismaFii?.pagina) VIEWS.fii = window.PrismaFii.pagina({ G, $, $$, esc, num, brl, grande, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, velasDoPapel, baixarLongo, IC });
  // Mercados, Juros e Economia (research/mercados.js e research/macro.js, desde 24/11/2026): índices globais, câmbio,
  // commodities e índices da B3 como ativos, e as páginas de juros e de economia com os números oficiais do painel
  // macro. Se os arquivos não vierem, o site segue sem as páginas.
  const ddMercados = { G, $, $$, esc, num, pct, deltaS, cls, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, carregarGraficoAvancado, IC, EMP, linkAcao };
  if (window.PrismaMercados?.pagina) VIEWS.mercados = window.PrismaMercados.pagina(ddMercados);
  // Aprender e Encontrar ações (research/aprender.js e research/encontrar.js, desde 24/11/2026): os 40 tópicos do Prisma
  // interno, com a conta feita com os números do site, e o filtro livre sobre o pacote do dia.
  if (window.PrismaAprender?.pagina) VIEWS.aprender = window.PrismaAprender.pagina({ $, $$, esc, num, aoSair, EMP, linkAcao });
  if (window.PrismaEncontrar?.pagina) VIEWS.encontrar = window.PrismaEncontrar.pagina({ $, $$, esc, num, pct, brl, aoSair, P, LISTA, empCel, recChip, linkAcao, nomeSetor });
  // Simulador (research/simulador.js, desde 24/11/2026): atrás da conta grátis do site; sem conta, um exemplo com dado
  // público e o convite. O login é perguntado só em PrismaSimulador.temConta().
  if (window.PrismaSimulador?.pagina) VIEWS.simulador = window.PrismaSimulador.pagina({ G, $, $$, esc, num, pct, css, dataBr, aoSair, baixarLongo });
  // Agenda corporativa (research/agenda-corporativa.js, desde 24/11/2026): data com, pagamento, resultados, assembleias
  // e ofertas, do pacote do dia e da base IPE da CVM.
  if (window.PrismaAgendaCorp?.pagina) VIEWS['agenda-corporativa'] = window.PrismaAgendaCorp.pagina({ $, $$, esc, num, brl, pct, dataBr, aoSair, P, EMP, linkAcao, logo });
  // Histórico das recomendações (research/recomendacoes.js, desde 24/11/2026): página própria e uma seção na página da
  // ação, posta depois que ela monta (a página da ação não muda: o bloco Nossa visão é de outra frente).
  if (window.PrismaRecomendacoes?.pagina) {
    VIEWS['historico-recomendacoes'] = window.PrismaRecomendacoes.pagina({ $, $$, esc, num, brl, pct, dataBr, aoSair, EMP, linkAcao, recChip });
    const montarAcao = VIEWS.acao.montar;
    VIEWS.acao.montar = function (t, ...resto) {
      const r = montarAcao.call(this, t, ...resto);
      let vivo = true; aoSair(() => { vivo = false; });
      VIEWS['historico-recomendacoes'].secaoDaAcao(String(t || '').toUpperCase(), { vivo: () => vivo });
      return r;
    };
  }
  // Guias setoriais e Temporada de resultados (research/setores.js, desde 24/11/2026): gerados dos dados, sem texto da
  // equipe.
  if (window.PrismaSetores?.paginas) {
    const ps = window.PrismaSetores.paginas({ $, $$, esc, num, brl, pct, deltaS, dataBr, aoSair, P, LISTA, EMP, linkAcao, recChip, chipV, empCel, nomeSetor, G, css });
    VIEWS.setores = ps.Setores; VIEWS.resultados = ps.Resultados;
  }
  // Administradores e controladores (research/insiders.js, desde 25/11/2026): página e seção da ação, dos formulários da CVM.
  if (window.PrismaInsiders?.pagina) {
    VIEWS.insiders = window.PrismaInsiders.pagina({ $, $$, esc, num, aoSair, EMP, linkAcao, empCel });
    const montarAcao = VIEWS.acao.montar;
    VIEWS.acao.montar = function (t, ...resto) {
      const r = montarAcao.call(this, t, ...resto);
      let vivo = true; aoSair(() => { vivo = false; });
      VIEWS.insiders.secaoDaAcao(String(t || '').toUpperCase(), { vivo: () => vivo });
      return r;
    };
  }
  // Rotação relativa dos setores (research/rotacao.js, desde 30/11/2026): força e impulso contra o índice.
  if (window.PrismaRotacao?.pagina) VIEWS.rotacao = window.PrismaRotacao.pagina({ $, $$, esc, num, css, dataBr, aoSair, nomeSetor });
  // Posições lá fora (research/posicoes.js, desde 30/11/2026): COT da CFTC e, na página do BDR, o short interest da FINRA.
  if (window.PrismaPosicoes?.pagina) {
    VIEWS.posicoes = window.PrismaPosicoes.pagina({ G, $, $$, esc, num, css, dataBr, aoSair, EMP, pro, linhasOcultas });
    const montarAcao = VIEWS.acao.montar;
    VIEWS.acao.montar = function (t, ...resto) {
      const r = montarAcao.call(this, t, ...resto);
      let vivo = true; aoSair(() => { vivo = false; });
      VIEWS.posicoes.secaoDaAcao(String(t || '').toUpperCase(), { vivo: () => vivo });
      return r;
    };
  }
  // SEC na página do BDR (research/sec-bdr.js, desde 30/11/2026): receita por segmento, 13F e Formulário 4.
  if (window.PrismaSecBdr?.montar) {
    const montarAcao = VIEWS.acao.montar;
    VIEWS.acao.montar = function (t, ...resto) {
      const r = montarAcao.call(this, t, ...resto);
      let vivo = true; aoSair(() => { vivo = false; });
      window.PrismaSecBdr.montar(String(t || '').toUpperCase(), { vivo: () => vivo, dd: { esc, num, dataBr, EMP, pro, linhasOcultas } });
      return r;
    };
  }
  // Economia global (research/global.js, desde 30/11/2026): OCDE, FMI, curva do VIX e navios nos estreitos.
  if (window.PrismaGlobal?.pagina) VIEWS.global = window.PrismaGlobal.pagina({ G, $, $$, esc, num, css, dataBr, aoSair });
  // Bancos emissores e fundos de ações (research/rendafixa.js, desde 25/11/2026): números do IF.data e cota da CVM.
  if (window.PrismaRendaFixa?.paginas) {
    const rf = window.PrismaRendaFixa.paginas({ G, $, $$, esc, num, pct, deltaS, css, dataBr, aoSair, inicioDaJanela, FAIXAS, NOME_DA_FAIXA, rotuloFaixa, baixarLongo });
    VIEWS.bancos = rf.Bancos; VIEWS.fundos = rf.Fundos;
  }
  // Painel de usuários e acessos do site (research/admin.js, desde 26/11/2026): só administradores, pelo endereço #/admin.
  if (window.PrismaAdmin?.pagina) VIEWS.admin = window.PrismaAdmin.pagina({ $, $$, esc, aoSair });
  // Guias em PDF (research/guias.js, desde 26/11/2026): #/guia/acoes e #/guia/bdrs abrem o documento do mês.
  if (window.PrismaGuias?.pagina) VIEWS.guia = window.PrismaGuias.pagina({ $, esc, aoSair });
  // Conta do site (research/conta.js): entrar, a conta, termos e privacidade. As rotas existem sempre; só são
  // ligadas no topo e nas telas com o login disponível.
  if (window.PrismaConta?.pagina) {
    const pc = window.PrismaConta.pagina({ $, aoSair, avisar: (t) => avisar(t) });
    VIEWS.entrar = pc.Entrar; VIEWS.conta = pc.Conta; VIEWS.termos = pc.Termos; VIEWS.privacidade = pc.Privacidade;
  }
  if (window.PrismaMacro?.paginaJuros) { VIEWS.juros = window.PrismaMacro.paginaJuros(ddMercados); VIEWS.economia = window.PrismaMacro.paginaEconomia(ddMercados); }
  // Minha Carteira (era "Meu Prisma" até 17/11/2026; o arquivo e as chaves guardadas seguem com o nome antigo):
  // só com a chave ligada e o arquivo carregado; se ele não vier, o site segue sem a tela.
  if (BETA && typeof window.MeuPrisma === 'function') {
    try {
      VIEWS['minha-carteira'] = window.MeuPrisma({ P, G, $, $$, fin, esc, num, brl, pct, deltaS, cls, css, dataBr, EMP, logo, empCel, linkAcao, pro, aoSair, avisar: (t) => avisar(t), acharEmpresas, rotuloPreco: () => ROTULO_PRECO, inicioDaJanela, recChip, chipV });
      // Na plataforma a Minha Carteira fica dentro do Início (linha de seções), não no menu de cima.
      if (!window.PrismaPlataforma) for (const nav of [$('#nav'), $('#nav-movel')]) {
        if (!nav || nav.querySelector('[data-rota="minha-carteira"]')) continue;
        const a = Object.assign(document.createElement('a'), { href: '#/minha-carteira', textContent: 'Minha Carteira' });
        a.dataset.rota = 'minha-carteira';
        // No celular a barra rola de lado e o item antes de Planos ficava fora da tela: lá ele vem logo
        // depois de Mercado (16/11/2026).
        nav.insertBefore(a, nav.querySelector(nav.id === 'nav-movel' ? '[data-rota="acoes"]' : '[data-rota="planos"]'));
      }
    } catch (e) { VIEWS = Object.fromEntries(Object.entries(VIEWS).filter(([k]) => k !== 'minha-carteira')); }
  }
  // Plataforma (cópia de trabalho, desde 01/12/2026), em research/plataforma.js: a home continua o Mercado, mais curta e
  // com "Agora no The Link" no alto; entram Desafios, Ao vivo (Trading Floor) e Cursos; Planos vira a escada de três
  // degraus; a carta do mês das carteiras The Link entra no alto de Carteiras.
  if (window.PrismaPlataforma?.paginas) Object.assign(VIEWS, window.PrismaPlataforma.paginas({ $, $$, esc, num, pct, brl, P, EMP, logo, linkAcao, aoSair, VIEWS, COM_REC, cupomDoBlack, cupomResgatado, CHAVE_CUPOM }));

  /* ============================================================ BUSCA ⌘K */
  const veu = $('#veu'); const caixa = $('#busca'); const campo = $('#busca-campo'); const res = $('#busca-res');
  let sel = 0; let itens = [];
  const PAGINAS = [['Ibovespa', '#/ibovespa', 'Desde 1995, sem as maiores empresas e o P/L'], ['Ideias', '#/ideias', 'Recomendações e preço-alvo da equipe'], ['Notícias', '#/noticias', 'Abertura, fechamento, CVM e imprensa'], ['Ações', '#/acoes', 'Busca avançada'], ['Comparar', '#/comparar', 'Até quatro ações lado a lado'], ['Mais alugadas', '#/alugadas', 'Aluguel de ações: as mais emprestadas no banco de títulos da B3'],['Carteiras', '#/carteiras', 'Carteiras da casa'], ['Planos', '#/planos', 'Assinatura']];
  if (VIEWS.mapa) PAGINAS.push(['Mapa do S&P 500', '#/mapa/sp500', 'As 500 empresas do índice americano, pela variação do dia'], ['Mapa do Nasdaq-100', '#/mapa/nasdaq100', 'As 100 maiores da Nasdaq, pela variação do dia']);
  if (VIEWS['minha-carteira']) PAGINAS.push(['Minha Carteira', '#/minha-carteira', 'Sua carteira consolidada, com a cotação do dia e o research da casa']);
  if (VIEWS.cripto) PAGINAS.push(['Criptomoedas', '#/cripto', 'As 50 maiores por valor de mercado, com o gráfico de cada uma']);
  if (VIEWS.etf) PAGINAS.push(['ETFs', '#/etf', 'Os da B3, os BDRs de ETF e os maiores dos EUA, com o gráfico de cada um']);
  if (VIEWS.fii) PAGINAS.push(['FIIs', '#/fii', 'Fundos imobiliários: rendimento, P/VP, imóveis e vacância de cada um']);
  if (VIEWS.mercados) PAGINAS.push(['Mercados', '#/mercados', 'Bolsas do mundo, câmbio, commodities e índices da B3'], ['Índices da B3', '#/mercados', 'IFIX, Small Caps, IDIV, IBrX 100 e os setoriais, com a carteira teórica'], ['Prêmio de ADR e BDR', '#/mercados/premios', 'PBR, VALE, ITUB em Nova York contra a B3, e cada BDR contra a ação lá fora']);
  if (VIEWS.rotacao) PAGINAS.push(['Rotação dos setores', '#/rotacao', 'Que setores ganham ou perdem força contra o índice, semana a semana']);
  if (VIEWS.posicoes) PAGINAS.push(['Posições em futuros (COT)', '#/posicoes', 'Comprados e vendidos no real, dólar, petróleo, ouro e S&P 500, pela CFTC']);
  if (VIEWS.global) PAGINAS.push(['Economia global', '#/global', 'Indicador antecedente da OCDE, projeções do FMI, curva do VIX e navios nos estreitos']);
  if (VIEWS.encontrar) PAGINAS.push(['Encontrar ações', '#/encontrar', 'Filtro livre: P/L, dividend yield, ROE, dívida, crescimento']);
  if (VIEWS['agenda-corporativa']) PAGINAS.push(['Agenda corporativa', '#/agenda-corporativa', 'Data com, pagamento de proventos, resultados, assembleias e ofertas'], ['Proventos', '#/agenda-corporativa', 'Data com e pagamento de dividendos e JCP nos próximos dias']);
  if (VIEWS['historico-recomendacoes']) PAGINAS.push(['Histórico das recomendações', '#/historico-recomendacoes', 'Cada recomendação e alvo da equipe, com o retorno desde então contra o Ibovespa']);
  if (VIEWS.setores) PAGINAS.push(['Guias setoriais', '#/setores', 'Cada setor em números: múltiplos, desempenho, recomendações da equipe e rankings'], ['Temporada de resultados', '#/resultados', 'Quem já divulgou o trimestre, com o resumo dos números, e quem vai divulgar']);
  if (VIEWS.guia) PAGINAS.push(['Guia de Ações (PDF)', '#/guia/acoes', 'O documento do mês com a recomendação e o preço-alvo da equipe'], ['Guia de BDRs (PDF)', '#/guia/bdrs', 'O documento do mês dos BDRs, com alvo em reais']);
  if (VIEWS.insiders) PAGINAS.push(['Administradores e controladores', '#/insiders', 'O que controladores, conselheiros e diretores compraram e venderam da própria companhia']);
  if (VIEWS.bancos) PAGINAS.push(['Bancos emissores', '#/bancos', 'Quem emite CDB, LCI e LCA: ativo, Basileia, lucro e ROE pelo Banco Central'], ['Fundos de ações', '#/fundos', 'Os maiores fundos de ações pela cota da CVM, com retorno e volatilidade']);
  if (VIEWS.simulador) PAGINAS.push(['Simulador de carteiras', '#/simulador', 'Monte uma carteira por peso e veja o histórico (conta grátis)']);
  if (VIEWS.aprender) PAGINAS.push(['Aprender', '#/aprender', 'O que é cada indicador, como se calcula e onde engana']);
  if (VIEWS.juros) PAGINAS.push(['Juros', '#/juros', 'Curva do DI futuro, ETTJ, Tesouro Direto, Treasuries, Selic'], ['Economia', '#/economia', 'IPCA, Focus, PIB, desemprego, contas públicas, EUA']);
  /*
   * Grupos da busca que vêm de módulos (research/cripto.js, etf.js, fii.js, mercados.js): cada um com `achar` e
   * `linhaBusca`. O grupo vai antes das ações quando o texto é o código ou o nome inteiro de um item dele (BTC, BOVA11,
   * HGLG11, dólar), para o Enter abrir esse item. A ordem de `itens` tem de ser a mesma do desenho.
   */
  const PROVEDORES = [
    ['Mercados', () => window.PrismaMercados, 6, (x) => `#/mercados/${encodeURIComponent(x.id)}`, (x) => window.PrismaMercados.linhaBusca(x, { esc, num, deltaS })],
    ['ETFs', () => window.PrismaEtf, 6, (x) => `#/etf/${encodeURIComponent(x.t)}`, (x) => window.PrismaEtf.linhaBusca(x, { esc, brl, deltaS })],
    ['FIIs', () => window.PrismaFii, 6, (x) => `#/fii/${encodeURIComponent(x.t)}`, (x) => window.PrismaFii.linhaBusca(x, { esc, brl, deltaS })],
    ['Aprender', () => window.PrismaAprender, 4, (x) => `#/aprender/${encodeURIComponent(x.id)}`, (x) => window.PrismaAprender.linhaBusca(x, { esc })],
    ['Fundos', () => window.PrismaRendaFixa, 5, (x) => `#/fundos/${encodeURIComponent(x.cnpj)}`, (x) => window.PrismaRendaFixa.linhaBusca(x, { esc })],
    ['Criptomoedas', () => window.PrismaCripto, 10, (x) => `#/cripto/${encodeURIComponent(x.s)}`, (x) => window.PrismaCripto.linhaBusca(x, { esc, num, deltaS })],
  ];
  // Páginas que respondem a uma palavra curta: "ibov" leva ao Ibovespa antes das ações que têm "ibov" no nome.
  const ATALHOS = [[/^ibov(espa)?$/, '#/ibovespa'], [/^(juros?|di|di futuro|curva|selic|tesouro( direto)?|treasur(y|ies)|ettj)$/, '#/juros'], [/^(economia|ipca|inflacao|focus|pib|desemprego)$/, '#/economia'], [/^(mercados?|indices|commodities|cambio)$/, '#/mercados']];
  function buscar(q) {
    const n = norm(q).trim();
    // Sem nada digitado: o que a pessoa abriu por último e as mais negociadas, que são dado do site.
    const vistos = n ? [] : lerVistos().slice(0, 4).map((t) => EMP[t]);
    const emp = n ? acharEmpresas(q, 7) : maisNegociadas(5, vistos.map((e) => e.t));
    const cars = P.carteiras.filter((c) => !n || norm(c.nome).includes(n));
    const atalho = n ? ATALHOS.find(([re]) => re.test(n))?.[1] : null;
    let pags = PAGINAS.filter(([nome, , sub]) => !n || norm(nome).includes(n) || norm(sub).includes(n));
    if (atalho) pags = [...PAGINAS.filter((p) => p[1] === atalho).slice(0, 1), ...pags.filter((p) => p[1] !== atalho)];
    const grupos = n ? PROVEDORES.map(([nome, mod, max, href, linhaG]) => { const m = mod(); const r = m?.achar ? m.achar(q, max) : []; return { nome, r, antes: r.some((x) => x.exata), href, linhaG }; }).filter((g) => g.r.length) : [];
    const antes = grupos.filter((g) => g.antes); const depois = grupos.filter((g) => !g.antes);
    const itensAcoes = [...vistos, ...emp].map((e) => ({ href: linkAcao(e.t) }));
    const pagsAntes = atalho ? pags.slice(0, 1) : [];
    const pagsDepois = atalho ? pags.slice(1) : pags;
    itens = [...pagsAntes.map((p) => ({ href: p[1] })), ...antes.flatMap((g) => g.r.map((x) => ({ href: g.href(x) }))), ...itensAcoes, ...depois.flatMap((g) => g.r.map((x) => ({ href: g.href(x) }))), ...cars.map((c) => ({ href: `#/carteira/${c.id}` })), ...pagsDepois.map((p) => ({ href: p[1] }))];
    sel = Math.min(sel, Math.max(0, itens.length - 1));
    let k = 0;
    const it = (html) => `<div class="busca-item${k === sel ? ' on' : ''}" data-k="${k++}">${html}</div>`;
    const acao = (e) => it(`${empCel(e)}<span class="dir"><span class="tn">${brl(e.preco)}</span>${deltaS(e.ret?.d1, 2)}${recChip(e.guia?.rec)}</span>`);
    const pagina = (p) => it(`<span class="emp-txt"><span class="emp-t">${p[0]}</span><span class="emp-n">${p[2]}</span></span>`);
    const grupo = (g) => `<div class="busca-grupo">${g.nome}</div>${g.r.map((x) => it(g.linhaG(x))).join('')}`;
    // A ordem dos grupos é a de `itens`.
    res.innerHTML = `${pagsAntes.length ? `<div class="busca-grupo">Página</div>${pagsAntes.map(pagina).join('')}` : ''}${antes.map(grupo).join('')}${vistos.length ? `<div class="busca-grupo">Vistos por você</div>${vistos.map(acao).join('')}` : ''}
      ${emp.length ? `<div class="busca-grupo">${n ? 'Ações' : 'Mais negociadas'}</div>${emp.map(acao).join('')}` : ''}
      ${depois.map(grupo).join('')}
      ${cars.length ? `<div class="busca-grupo">Carteiras da casa</div>${cars.map((c) => it(`<span class="emp"><span class="logo s" style="background:${c.cor}"></span><span class="emp-txt"><span class="emp-t">${esc(c.nome)}</span><span class="emp-n">desde ${dataBr(c.desde)}</span></span></span><span class="dir ${cls(c.acumulado)}">${pct(c.acumulado, 1, true)}</span>`)).join('')}` : ''}
      ${pagsDepois.length ? `<div class="busca-grupo">Páginas</div>${pagsDepois.map(pagina).join('')}` : ''}
      ${!itens.length ? '<div class="busca-grupo" style="text-transform:none;letter-spacing:0">Nada encontrado.</div>' : ''}`;
  }
  /*
   * A caixa abre por cima do campo do topo, no mesmo lugar e com a mesma largura: quem clica no campo
   * digita ali, e os resultados descem dele. No celular o campo é estreito e a caixa abre no meio da
   * tela, como antes.
   */
  function abrirBusca() {
    const r = $('#abrir-busca').getBoundingClientRect();
    const noCampo = r.width >= 420 && r.bottom > 0;
    caixa.style.top = noCampo ? `${Math.max(6, Math.round(r.top) - 7)}px` : '';
    caixa.style.left = noCampo ? `${Math.round(r.left + r.width / 2)}px` : '';
    caixa.style.width = noCampo ? `${Math.round(r.width)}px` : '';
    veu.classList.add('aberto'); caixa.classList.add('aberta'); campo.value = ''; sel = 0; buscar(''); setTimeout(() => campo.focus(), 20);
    // A lista dos ETFs (~100 KB) só desce quando alguém abre a busca; quando chega, os resultados são refeitos (abaixo).
    window.PrismaEtf?.carregarLista?.();
    window.PrismaFii?.carregarLista?.();
    window.PrismaMercados?.carregarLista?.();
    window.PrismaAprender?.prepararBusca?.();
    window.PrismaRendaFixa?.carregarFundos?.().then(() => { if (caixa.classList.contains('aberta') && campo.value) buscar(campo.value); });
  }
  function fecharTudo() { veu.classList.remove('aberto'); caixa.classList.remove('aberta'); $('#gaveta').classList.remove('aberta'); }
  campo.addEventListener('input', () => { sel = 0; buscar(campo.value); });
  campo.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { sel = Math.min(itens.length - 1, sel + 1); buscar(campo.value); ev.preventDefault(); }
    if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); buscar(campo.value); ev.preventDefault(); }
    if (ev.key === 'Enter' && itens[sel]) { location.hash = itens[sel].href; fecharTudo(); }
  });
  res.addEventListener('click', (ev) => { const d = ev.target.closest('[data-k]'); if (d) { location.hash = itens[Number(d.dataset.k)].href; fecharTudo(); } });
  $('#abrir-busca').addEventListener('click', abrirBusca);
  // A lista das criptomoedas chega depois da página: com a busca aberta, os resultados são refeitos.
  window.PrismaCripto?.aoChegar?.(() => { if (caixa.classList.contains('aberta')) buscar(campo.value); });
  window.PrismaEtf?.aoChegar?.(() => { if (caixa.classList.contains('aberta')) buscar(campo.value); });
  window.PrismaFii?.aoChegar?.(() => { if (caixa.classList.contains('aberta')) buscar(campo.value); });
  window.PrismaMercados?.aoChegar?.(() => { if (caixa.classList.contains('aberta')) buscar(campo.value); });
  veu.addEventListener('click', fecharTudo);
  document.addEventListener('keydown', (ev) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); abrirBusca(); }
    else if (ev.key === '/' && !['input', 'textarea', 'select'].includes(tag)) { ev.preventDefault(); abrirBusca(); }
    else if (ev.key === 'Escape') fecharTudo();
  });

  /* ============================================================ PERGUNTE AO PRISMA */
  const corpoIA = $('#ia-corpo');
  const tickerDaTela = () => { const m = location.hash.match(/^#\/acao\/([^/]+)/); return m ? decodeURIComponent(m[1]).toUpperCase() : null; };
  function sugestoes() {
    const t = tickerDaTela(); const e = t && EMP[t];
    const lista = e ? [`O que a equipe recomenda para ${t}?`, `${t} está barata?`, `Como foi o último trimestre de ${t}?`] : ['Quais são as compras da equipe com mais potencial?', 'Como fechou o mercado ontem?', 'Quem paga dividendos nos próximos dias?'];
    corpoIA.innerHTML = `<div class="msg-ia"><p>Pergunte sobre qualquer ação, carteira ou o mercado do dia. A resposta vem dos números do site, com a fonte de cada um.</p></div>${lista.map((q) => `<button class="sugestao" type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}`;
  }
  function responder(q) {
    const t = (q.toUpperCase().match(/\b[A-Z]{4}\d{1,2}\b/) || [])[0]; const e = t && EMP[t];
    let r;
    if (e && /recomenda|equipe|alvo/i.test(q)) r = e.guia?.rec ? `<p><b>${REC[e.guia.rec]}</b>, pela equipe da The Link Research no ${e.guia.livro === 'bdrs' ? 'Guia de BDRs' : 'Guia de Ações'}${esc(MES_DO_GUIA)}${fin(e.guia.alvo) ? `, com preço-alvo de <b>${brl(e.guia.alvo)}</b> (${pct(e.guia.potencial, 0, true)} sobre o fechamento de ${brl(e.preco)})` : ''}.</p><p><a class="mais" href="${linkAcao(t)}">Abrir ${t} ${IC.seta}</a></p>` : e.guiaV ? `<p>A equipe da The Link Research tem recomendação${e.guiaV.alvo ? ' e preço-alvo' : ''} para ${t}. Ficam com os planos Investidor, Pro e Black.</p><p><a class="mais" href="#/planos" data-origem="papel" data-origem-x="${t}" data-anual>Assinar ${IC.seta}</a></p>` : `<p>${t} ainda não tem recomendação da equipe. O Sistema de valor diz: <b>${VER[e.v?.veredito] || 'fora da régua'}</b>.</p>`;
    else if (e && /barata|caro|valor/i.test(q) && !e.v?.veredito && e.v?.vV) r = `<p>O Sistema de valor tem leitura de ${t}. Fica com os planos Investidor, Pro e Black.</p><p><a class="mais" href="#/planos" data-origem="papel" data-origem-x="${t}" data-anual>Assinar ${IC.seta}</a></p>`;
    else if (e && /barata|caro|valor/i.test(q)) r = `<p><b>${VER[e.v?.veredito] || 'Fora da régua'}.</b> ${esc(e.v?.explicacao?.texto || '')}</p><p class="mudo" style="font-size:12px">Fonte: demonstrações da CVM e preços da B3; mediana de ${M.historiaDe} a ${M.historiaAte}.</p>`;
    else if (e && /trimestre|resultado|lucro/i.test(q)) { const t3 = e.v?.trimestre; r = t3 ? `<p>No <b>${t3.periodo}</b>, a receita ${t3.receitaVar >= 0 ? 'subiu' : 'caiu'} ${pct(Math.abs(t3.receitaVar), 0)} e o lucro ${fin(t3.lucroVar) ? `${t3.lucroVar >= 0 ? 'subiu' : 'caiu'} ${pct(Math.abs(t3.lucroVar), 0)}` : 'não tem comparação'} sobre um ano antes. A margem EBITDA foi de ${pct(t3.margemEbitda)}, contra ${pct(t3.margemEbitdaAnt)}.</p><p class="mudo" style="font-size:12px">Fonte: ITR entregue à CVM.</p>` : '<p>Sem trimestre comparável na CVM.</p>'; }
    else if (/compra|potencial|ideia/i.test(q) && !idEscolhidas().length && COM_REC) r = `<p>As recomendações da equipe, para ${COM_REC} ações, ficam com os planos Investidor, Pro e Black.</p><p><a class="mais" href="#/planos" data-origem="relatorio" data-anual>Assinar ${IC.seta}</a></p>`;
    else if (/compra|potencial|ideia/i.test(q)) r = `<p>As compras da equipe com mais espaço até o alvo:</p><p>${idEscolhidas().slice(0, 6).map((x) => `<a href="${linkAcao(x.t)}" style="font-weight:650;color:var(--cobalto-texto)">${x.t}</a> ${pct(x.guia.potencial, 0, true)}`).join(' · ')}</p>`;
    else if (/fechou|fechamento|mercado/i.test(q)) r = `<p><b>${esc(FECH.titulo)}.</b> ${esc(FECH.linhaFina)}</p><p><a class="mais" href="#/post/${FECH.id}">Ler o fechamento ${IC.seta}</a></p>`;
    else if (/dividend|provent|paga/i.test(q)) r = `<p>Pagamentos nos próximos dias:</p><p>${P.proventos.filter((p) => p.pagamento >= P.hoje && EMP[p.t]).slice(0, 6).map((p) => `<a href="${linkAcao(p.t)}" style="font-weight:650;color:var(--cobalto-texto)">${p.t}</a> ${brl(p.valor, 4)} em ${dataDM(p.pagamento)}`).join(' · ')}</p>`;
    else r = '<p>Por enquanto o assistente responde às perguntas sugeridas. Em breve, qualquer pergunta, com os números do site e a fonte de cada um.</p>';
    corpoIA.insertAdjacentHTML('beforeend', `<div class="msg-usuario">${esc(q)}</div><div class="msg-ia">${r}</div>`);
    corpoIA.scrollTop = corpoIA.scrollHeight;
  }
  $('#abrir-ia').addEventListener('click', () => { sugestoes(); $('#gaveta').classList.add('aberta'); veu.classList.add('aberto'); });
  $('#fechar-ia').addEventListener('click', fecharTudo);
  corpoIA.addEventListener('click', (ev) => { const b = ev.target.closest('[data-q]'); if (b) responder(b.dataset.q); if (ev.target.closest('a')) fecharTudo(); });
  const enviar = () => { const q = $('#ia-campo').value.trim(); if (q) { responder(q); $('#ia-campo').value = ''; } };
  $('#ia-enviar').addEventListener('click', enviar);
  $('#ia-campo').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') enviar(); });

  /* ============================================================ tema e "ver como" */
  $('#tema').addEventListener('click', () => {
    const escuro = document.documentElement.dataset.tema !== 'escuro';
    if (escuro) document.documentElement.dataset.tema = 'escuro'; else delete document.documentElement.dataset.tema;
    guardar('prisma.site.tema', escuro ? 'escuro' : 'claro');
    rolar = false; const y = window.scrollY; rotear(); window.scrollTo(0, y);
  });
  // Sem escolha no botão nem ?tema= no link, o tema é o do aparelho (index.html) e acompanha a troca com a página
  // aberta (o iPhone escurece sozinho à noite). Os gráficos leem as cores ao desenhar, por isso a página é refeita;
  // com um campo em edição, só o CSS troca, para não apagar o que a pessoa digitava.
  const temaDoAparelho = window.matchMedia?.('(prefers-color-scheme: dark)');
  const seguirAparelho = () => {
    let salvo = null;
    try { salvo = localStorage.getItem('prisma.site.tema'); } catch (e) { /* sem armazenamento */ }
    if (/tema=(escuro|claro)/.test(location.search) || salvo === 'escuro' || salvo === 'claro') return;
    const escuro = temaDoAparelho.matches;
    if (escuro === (document.documentElement.dataset.tema === 'escuro')) return;
    if (escuro) document.documentElement.dataset.tema = 'escuro'; else delete document.documentElement.dataset.tema;
    if (document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
    rolar = false; const y = window.scrollY; rotear(); window.scrollTo(0, y);
  };
  if (temaDoAparelho?.addEventListener) temaDoAparelho.addEventListener('change', seguirAparelho);
  else temaDoAparelho?.addListener?.(seguirAparelho);
  // Modos do "Ver como": gratuito (Visitante, o Essencial), investidor e pro.
  const MODOS_VER = ['gratuito', 'investidor', 'pro'];
  // Com a cobrança ligada o plano real é o teto (research/plano.js): o "Ver como" só mostra daí para baixo.
  let TETO_DO_PLANO = window.PrismaPlano?.estado().teto || 'pro';
  let modoPedido = 'pro';
  const verComo = (modo, lembrar) => {
    if (!MODOS_VER.includes(modo)) modo = 'pro';
    modoPedido = modo;
    if (MODOS_VER.indexOf(modo) > MODOS_VER.indexOf(TETO_DO_PLANO)) modo = TETO_DO_PLANO;
    fecharEvo?.();
    document.body.classList.toggle('gratuito', modo === 'gratuito');
    document.body.classList.toggle('assinante', modo !== 'gratuito');
    document.body.classList.toggle('nivel-investidor', modo === 'investidor');
    document.body.classList.toggle('nivel-pro', modo === 'pro');
    $$('#ver-como button').forEach((x) => x.classList.toggle('on', x.dataset.v === modo));
    if (lembrar) guardar('prisma.site.ver', modo);
  };
  $('#ver-como').addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (b) verComo(b.dataset.v, true); });
  // O plano (e, com a cobrança ligada, o lado pago do pacote) chega depois do primeiro desenho: aplica o teto,
  // esconde do "Ver como" o que a pessoa não tem e refaz a página no mesmo lugar. Com a cobrança desligada e o
  // pacote completo o evento não vem, e nada disso roda.
  window.addEventListener('prisma:plano', (ev) => {
    const pl = ev.detail || {};
    TETO_DO_PLANO = MODOS_VER.includes(pl.teto) ? pl.teto : 'pro';
    // `.previa` e os botões têm display próprio no CSS: o atributo hidden não os esconde.
    $$('#ver-como button').forEach((x) => { x.style.display = MODOS_VER.indexOf(x.dataset.v) > MODOS_VER.indexOf(TETO_DO_PLANO) ? 'none' : ''; });
    $('#previa').style.display = TETO_DO_PLANO === 'gratuito' ? 'none' : '';
    // O plano mudou: os arquivos de historico/ guardados nesta visita são lidos de novo (vitrine ou inteiros).
    balancos.clear(); derivados.clear();
    // A composição das carteiras chegou agora: os logos dos papéis dela entram na lista.
    for (const c of P.carteiras || []) for (const p of c.composicao || []) LOGOS.add(p.t);
    verComo(modoPedido);
    rolar = false; const y = window.scrollY; rotear(); window.scrollTo(0, y);
  });

  /* ============================================================ assinatura (ainda não abriu) */
  let relogioDoAviso = null;
  const avisar = (texto) => {
    let no = $('#aviso');
    if (!no) { no = document.createElement('div'); no.id = 'aviso'; no.className = 'aviso'; no.setAttribute('role', 'status'); document.body.appendChild(no); }
    no.textContent = texto;
    no.classList.add('on');
    clearTimeout(relogioDoAviso);
    relogioDoAviso = setTimeout(() => no.classList.toggle('on', false), 4200);
  };
  const AVISO_DO_BOTAO = {
    entrar: 'O login abre junto com as assinaturas. Por enquanto o acesso está liberado.',
    alerta: 'O alerta por e-mail (preço, recomendação e leitura do Sistema) chega com as assinaturas. Enquanto isso, siga a ação: ela fica no topo da home.',
    rebalanceamento: 'O aviso de rebalanceamento por e-mail chega com as assinaturas. Enquanto isso, siga a carteira para guardá-la aqui.',
    contato: 'O atendimento para assessorias abre junto com as assinaturas. Por enquanto o acesso está liberado.',
  };
  /*
   * Origem do clique em "Assinar" (funil, 24/11/2026): todo link para a página de planos marca de onde saiu, e o
   * link de compra da Guru leva isso (research/plano.js). O link que diz a origem (`data-origem`, das travas) vale
   * como está; os outros recebem a da página em que a pessoa está. Em captura, para valer antes da troca de rota.
   */
  // Ideias é o Guia (o relatório da equipe), e a estante da home são os relatórios e guias: origem "relatorio".
  const ORIGEM_DA_ROTA = [[/^#\/acao\//, 'papel'], [/^#\/carteiras?\b/, 'carteiras'], [/^#\/minha-carteira/, 'raio-x'], [/^#\/ideias/, 'relatorio'], [/^#\/comparar/, 'comparar'], [/^#\/planos/, 'planos'], [/^#?\/?$/, 'home']];
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href="#/planos"], a[href$="/research/#/planos"]');
    if (!a || a.dataset.assinar) return;
    if (a.dataset.origem) window.PrismaPlano?.marcarOrigem(a.dataset.origem, a.dataset.origemX || '');
    else if (a.closest('.est, [class^="est-"]')) window.PrismaPlano?.marcarOrigem('relatorio');
    else if (!/^#\/planos/.test(location.hash)) {
      const rota = ORIGEM_DA_ROTA.find(([re]) => re.test(location.hash || '#/'));
      const x = /^#\/(?:acao|carteira)\/([\w-]+)/.exec(location.hash);
      window.PrismaPlano?.marcarOrigem(rota ? rota[1] : 'site', x ? x[1] : '');
    }
    // O botão "Assinar" das travas abre os planos no anual, mesmo que a pessoa tenha trocado o período antes.
    if ('anual' in a.dataset) Planos.estado.periodo = 'anual';
  }, true);
  // O botão diz o nome da tela; o plano é a chave do servidor (o Black é `pro`; `proSemDesafio` é o Black sem o Desafio, para quem já é aluno).
  const PLANO_DO_BOTAO = { investidor: 'investidor', semDesafio: 'proSemDesafio', black: 'pro' };
  document.addEventListener('click', async (ev) => {
    const a = ev.target.closest('[data-assinar]');
    if (!a) return;
    ev.preventDefault();
    // Cobrança ligada: o botão do plano leva à compra na Guru, com a origem do clique e a conta de quem está
    // logado; "Assinar" do topo abre os planos e "Entrar", a Minha Carteira, onde fica o login. Desligada (hoje),
    // o aviso de sempre.
    const pl = window.PrismaPlano;
    if (pl?.estado().cobranca) {
      const qual = a.dataset.assinar;
      const plano = PLANO_DO_BOTAO[qual];
      if (plano) {
        // O login vem antes da compra (decisão do dono, 25/11/2026): a assinatura nasce ligada à conta, e quem
        // paga consegue entrar para destravar. Sem sessão, a pessoa entra primeiro e a compra continua sozinha
        // depois do login (research/plano.js). Com o login indisponível não há como comprar.
        const periodo = a.dataset.periodo || 'anual';
        const conta = await pl.sessao();
        if (!conta) {
          if (await pl.loginDisponivel()) { pl.guardarCompra(plano, periodo, cupomDoPlano(plano)?.codigo); avisar('Entre na sua conta para assinar. A compra continua em seguida.'); location.hash = window.PrismaConta?.pagina ? '#/entrar' : '#/minha-carteira'; } else avisar('As assinaturas ainda não abriram. Por enquanto o acesso está liberado.');
          return;
        }
        const link = pl.linkDeCompra(plano, periodo, conta, cupomDoPlano(plano)?.codigo);
        if (link) { location.href = link; return; }
        avisar('A compra deste plano ainda não está aberta. Tente de novo em instantes.');
        return;
      }
      if (!qual) { location.hash = '#/planos'; return; }
      if (qual === 'entrar') { location.hash = window.PrismaConta?.pagina && await pl.loginDisponivel() ? '#/entrar' : '#/minha-carteira'; return; }
    }
    avisar(AVISO_DO_BOTAO[a.dataset.assinar] || 'As assinaturas abrem em breve. Por enquanto o acesso está liberado.');
  });
  conteudo.addEventListener('click', (ev) => { const a = ev.target.closest('a[data-setor]'); if (a) Acoes.estado.setor = a.dataset.setor; });
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-seguir]');
    if (!b) return;
    const sim = alternarSeguir(b.dataset.seguir, b.dataset.id);
    b.classList.toggle('on', sim); b.setAttribute('aria-pressed', sim);
    const rot = b.querySelector('span'); if (rot) rot.textContent = sim ? 'Seguindo' : b.dataset.seguir === SEGUINDO ? 'Seguir' : 'Seguir carteira';
    const nome = b.dataset.seguir === SEGUINDO ? b.dataset.id : (P.carteiras.find((c) => c.id === b.dataset.id)?.nome || 'a carteira');
    avisar(sim ? (b.dataset.seguir === SEGUINDO ? `Você segue ${nome}. Ela fica no topo da home, neste navegador.` : `Você segue ${nome}, neste navegador.`) : `Você deixou de seguir ${nome}.`);
  });

  // "Ver como" só para administrador logado (26/11/2026, pedido do dono): a barra fica escondida (body.ver-admin a
  // mostra) e o site abre como ele é, sem ler o modo guardado nem o ?ver= do link. Quando o servidor confirma que a
  // sessão é de administrador (evento prisma:admin, do plano.js), a barra aparece e o modo pedido passa a valer;
  // ao sair da conta, volta ao site como ele é.
  verComo('pro');
  const aoAdmin = (ehAdmin) => {
    if (ehAdmin === document.body.classList.contains('ver-admin')) return;
    document.body.classList.toggle('ver-admin', ehAdmin);
    let modo = 'pro';
    if (ehAdmin) {
      const lembrado = (() => { try { return localStorage.getItem('prisma.site.ver'); } catch (e) { return null; } })();
      modo = (/[?&]ver=(gratuito|investidor|pro)\b/.exec(location.search) || [])[1] || (MODOS_VER.includes(lembrado) ? lembrado : 'pro');
    }
    if (modo === modoPedido) return;
    verComo(modo);
    rolar = false; const y = window.scrollY; rotear(); window.scrollTo(0, y);
  };
  window.addEventListener('prisma:admin', (ev) => aoAdmin(ev.detail?.admin === true));
  // A conferência pode ter terminado antes de o evento ter quem o ouvisse.
  window.PrismaPlano?.ehAdmin?.().then((a) => aoAdmin(a === true));
  desenharFita();
  carregarCriptos();
  window.PrismaCripto?.carregarLista?.();
  window.addEventListener('hashchange', rotear);
  rotear();
  // Link direto para uma seção: ?rolar=<id> desce até ela.
  const rolarPara = (/[?&]rolar=([\w-]+)/.exec(location.search) || [])[1];
  if (rolarPara) setTimeout(() => { const el = document.getElementById(rolarPara); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - (topoFixo() + 10)); }, 300);
})();
