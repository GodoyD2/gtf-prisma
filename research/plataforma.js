/*
 * Plataforma (desde 01/12/2026, pedido do dono): o site da The Link Research, com o research da equipe e os cursos
 * da The Link Educacional (hoje na Memberkit) numa conta só.
 *
 * - O Trading Floor (a sala ao vivo) e os Desafios (Opções e Swing Trade) NÃO ficam neste site (dono, 04/12/2026: "não
 *   vão poder fazer parte do nosso site. Mas, cursos sim... podem ser vendidos por lá no pacote, mas não podem estar na
 *   mesma plataforma"). Eles só aparecem nos planos, como parte do pacote; o acesso é em outra plataforma. Os cursos
 *   ficam todos, inclusive o do Desafio de Opções e as gravações do Trading Floor (dono, 04/12/2026: "podia ter deixado
 *   todos os cursos lá").
 * - A porta de entrada é a home do Prisma (o Mercado), com a estante de cursos e os planos no fim.
 * - Os planos são uma escada, e cada degrau contém o de cima: Investidor, Pro (um desafio, Opções ou Swing Trade) e Black.
 *
 * Registrado no app.js como as outras páginas: window.PrismaPlataforma.paginas(dd) devolve as telas novas e embrulha
 * a home (Mercado) e Carteiras.
 */
(() => {
  'use strict';

  /* ================================================================== cursos (The Link Educacional, na Memberkit) */
  const CURSOS = [
    { id: 'desafio', nome: 'Desafio de Opções', sub: '23 aulas · 12h19', prog: 0.18 },
    { id: 'tf', nome: 'Trading Floor', sub: 'Gravações da sala' },
    { id: 'mensais', nome: 'Aulas Mensais com Sérgio Sanita' },
    { id: 'zero', nome: 'Do Zero ao Investidor Profissional' },
    { id: 'sanita', nome: 'Mentoria Sanita' },
    { id: 'brondi', nome: 'Mentoria Brondi' },
  ];

  /* ================================================================== planos: uma escada, cada degrau contém o de cima */
  // Nomes do dono (01/12/2026): "o plano melhor deve ser o black, o plano do meio é o Pro, e o normal é o investidor". As
  // chaves daqui (research, desafio e completo) são os degraus da prévia e não mudam com o nome da tela.
  // Preço por mês, em centavos, como no site. O Investidor tem os três períodos de hoje: R$ 69,90 no mensal, R$ 59,90 no
  // semestral e R$ 49,90 no anual. O Pro é o Investidor mais um desafio: R$ 329 no semestral e R$ 299 no anual. O Black
  // tem tudo: R$ 599 no semestral e R$ 499 no anual. Pro e Black não têm mensal. Os itens do Investidor e do Black são os
  // da página de planos do Prisma. `capas` é o leque no alto do cartão: o que vem em cada um.
  const PERIODOS = { mensal: { nome: 'Mensal', meses: 1 }, semestral: { nome: 'Semestral', meses: 6 }, anual: { nome: 'Anual', meses: 12 } };
  const PLANOS = [
    { id: 'research', nome: 'Investidor', preco: { mensal: 6990, semestral: 5990, anual: 4990 }, capas: ['setores', 'bdrs', 'acoes'],
      lema: 'Para quem decide sozinho e quer o porquê de cada ideia.',
      itens: () => ['Minha Carteira: importe da B3 e da XP e acompanhe rentabilidade, proventos e imposto de renda', 'Relatórios de ações e setoriais, Stock Guide e Guia de BDRs', 'Sistema de valor para a bolsa inteira', 'A visão da equipe em cada papel da sua carteira', 'Aluguel de ações e opções', 'Balanços desde 2010, com planilha'] },
    { id: 'desafio', nome: 'Pro', preco: { semestral: 32900, anual: 29900 }, capas: ['swing', 'desafio'], selo: 'Com um desafio',
      lema: 'Para quem quer operar junto com a mesa.',
      itens: () => ['Um desafio à sua escolha: Opções ou Swing Trade', 'As operações na hora em que a mesa entra', 'O resultado de cada operação, aberta e encerrada', 'As aulas do desafio', 'O grupo com os traders'] },
    { id: 'completo', nome: 'Black', preco: { semestral: 59900, anual: 49900 }, capas: ['zero', 'mensais', 'desafio', 'tf'], selo: 'Com os dois desafios',
      lema: 'Para quem quer as carteiras, o mercado ao vivo e os dois desafios.',
      itens: () => ['Desafio de Opções e, em breve, o Swing Trade', 'Sala Trading Floor: day trade de índice e dólar, ao vivo todo dia', 'Carteiras recomendadas, com composição e rebalanceamento', 'Modo Trader: o terminal em tela cheia', 'Todos os cursos e a aula mensal com Sérgio Sanita', 'Análise da sua carteira com IA', 'Contato direto com os analistas'] },
  ];
  const NIVEIS = ['visitante', 'research', 'desafio', 'completo'];

  /* ================================================================== quem está vendo (controle da prévia) */
  // Até a venda estar ligada ao Prisma, um controle no canto mostra cada degrau. Abre como visitante: é como a
  // maioria chega, e quem tiver o link não vê as posições abertas sem escolher outro degrau.
  const ler = (k, p) => { try { return localStorage.getItem(k) || p; } catch (e) { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* aba anônima */ } };
  // O link também escolhe: ?ver=completo (e ?limpo esconde a prévia, para fotos).
  const Q = new URLSearchParams(location.search);
  const doLink = (k, chave, validos) => { const v = Q.get(k); if (v && validos.includes(v)) { gravar(chave, v); return v; } return null; };
  let ver = doLink('ver', 'prisma.plataforma.plano', NIVEIS) || ler('prisma.plataforma.plano', 'visitante');
  if (!NIVEIS.includes(ver)) ver = 'visitante';
  const LIMPO = Q.has('limpo');
  let previaAberta = false;
  const tem = (nivel) => NIVEIS.indexOf(ver) >= NIVEIS.indexOf(nivel);
  const meusCursos = () => (tem('completo') ? CURSOS.map((c) => c.id) : tem('desafio') ? ['desafio'] : []);
  let periodo = 'anual';
  let escolha = 'opcoes';

  let dd = null; // os ajudantes do app.js (esc, num, pct, logo, P, EMP...), entregues em paginas()

  /* ================================================================== áreas e seções */
  const AREAS = {
    inicio: ['', 'mercado', 'inicio'],
    comunidade: ['comunidade'],
    research: ['ideias', 'guia', 'carteiras', 'carteira', 'noticias', 'post', 'setores', 'resultados', 'insiders', 'bancos', 'fundos'],
    cursos: ['cursos'],
    planos: ['planos'],
    nenhuma: ['admin', 'entrar'],
  };
  function area(rota) {
    for (const [k, l] of Object.entries(AREAS)) if (l.includes(rota)) return k;
    return 'mercado';
  }
  const SECOES = {
    mercado: (mc) => [
      ['Ibovespa', '#/ibovespa', ['ibovespa']],
      ['Ações', '#/acoes', ['acoes', 'acao', 'comparar', 'alugadas', 'encontrar']], ['FIIs', '#/fii', ['fii']], ['ETFs', '#/etf', ['etf']],
      ['Mundo', '#/mercados', ['mercados', 'mapa', 'cripto']], ['Juros', '#/juros', ['juros', 'economia']],
      ...(mc ? [['Minha carteira', '#/minha-carteira', ['minha-carteira']]] : []),
    ],
    research: () => [
      ['Recomendações', '#/ideias', ['ideias']], ['Carteiras', '#/carteiras', ['carteiras', 'carteira']],
      ['Relatórios', '#/guia/acoes', ['guia']], ['Notícias', '#/noticias', ['noticias', 'post']],
      ['Setores', '#/setores', ['setores']], ['Resultados', '#/resultados', ['resultados']],
    ],
    cursos: () => (meusCursos().length ? [['Meus cursos', '#/cursos', ['cursos']], ['Todos', '#/cursos/todos', ['cursos:todos']]] : []),
  };
  function secoes(a, rota, arg, temCarteira) {
    const ch = rota === 'cursos' && arg ? `${rota}:${arg}` : rota;
    montarMenu(ch, temCarteira);
    const lista = SECOES[a] ? SECOES[a](temCarteira) : [];
    if (!lista.length) return '';
    const chave = rota === 'cursos' && arg ? `${rota}:${arg}` : rota;
    return `<nav class="pf-secoes" aria-label="Seções"><div class="wrap">${lista.map(([rot, href, rotas, extra]) => `<a href="${href}" class="${rotas.includes(chave) ? 'on' : ''}">${rot}${extra ? `<span class="pf-breve">${extra}</span>` : ''}</a>`).join('')}</div></nav>`;
  }
  // No computador as páginas de cada área abrem embaixo do item do menu; a linha de seções fica só para o celular.
  function montarMenu(chave, temCarteira) {
    document.querySelectorAll('#nav .pf-menu > a, #nav > a').forEach((a) => {
      const lista = SECOES[a.dataset.rota] ? SECOES[a.dataset.rota](temCarteira) : [];
      let caixa = a.parentElement.classList.contains('pf-menu') ? a.parentElement : null;
      if (!lista.length) { if (caixa) caixa.replaceWith(a); return; }
      if (!caixa) { caixa = document.createElement('div'); caixa.className = 'pf-menu'; a.replaceWith(caixa); caixa.append(a, document.createElement('div')); caixa.lastChild.className = 'pf-sub'; }
      caixa.lastChild.innerHTML = `<div>${lista.map(([rot, href, rotas, extra]) => `<a href="${href}" class="${rotas.includes(chave) ? 'on' : ''}">${rot}${extra ? `<span class="pf-breve">${extra}</span>` : ''}</a>`).join('')}</div>`;
    });
  }
  // Depois do clique o menu fecha, mesmo com o mouse ainda em cima.
  document.addEventListener('click', (e) => {
    const cx = e.target.closest('#nav .pf-menu');
    if (!cx) return;
    e.target.closest('a')?.blur();
    cx.classList.add('fechado');
    cx.addEventListener('mouseleave', () => cx.classList.remove('fechado'), { once: true });
    setTimeout(() => cx.classList.remove('fechado'), 1200);
  });
  /* ================================================================== peças */
  const esc = (s) => dd.esc(s);
  const nf2 = (v) => dd.num(v, 2);
  const sinal = (v) => (v > 0.00005 ? 'alta' : v < -0.00005 ? 'baixa' : '');
  const pctS = (v, c = 1) => (v < -0.00005 ? `−${dd.pct(-v, c)}` : dd.pct(v, c, true));
  const rs = (v) => { const r = Math.round(v); return `${r > 0 ? '+' : r < 0 ? '−' : ''}R$ ${dd.num(Math.abs(r), 0)}`; };
  const ICONES = {
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="13.5" height="12" rx="2.5"/><path d="m16 10.5 5.5-3.5v10l-5.5-3.5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
    sino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    cadeado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    livro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/></svg>',
    whats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.4a8.5 8.5 0 1 1 15.6-4.6z"/></svg>',
    relogio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    arquivo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  };
  const IC = (n) => `<span class="pf-ic">${ICONES[n] || ''}</span>`;

  /* ================================================================== a página principal: o Mercado do Prisma */
  // A página principal é a home do Prisma, do jeito que ela é (dono, 01/12/2026: "a página principal deve ser a do
  // mercado"; a vitrine "não é pra ser landing page"). Só duas mudanças, nos moldes da própria home:
  // - logo depois da faixa escura, uma estante com os cursos e a comunidade, igual à de Relatórios e guias, com as capas
  //   dos produtos (recortadas das telas da Memberkit para a prévia; as finais saem dos arquivos originais);
  // - no fim, no lugar do convite dos planos antigos, a escada nova.
  const IMG = (n) => `/research/unidades/${n}.jpg`;
  const SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const TL = '<svg class="est-tl" viewBox="0 0 103.14 120" aria-hidden="true"><path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z"/><path class="b" d="M15.16 120L22.95 120L81.48 0L73.69 0Z"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z"/></svg>';
  // A capa com a arte do produto; com mais de uma, as capas juntas (Cursos é uma coleção).
  const capaFoto = (nomes) => `<div class="est-moldura" aria-hidden="true"><div class="est-capa pf-capa-foto">${nomes.length > 1
    ? `<span class="pf-capa-grade">${nomes.map((n) => `<img src="${IMG(n)}" alt="" loading="lazy">`).join('')}</span>`
    : `<img src="${IMG(nomes[0])}" alt="" loading="lazy">`}</div></div>`;
  // Sem arte ainda, a capa da família das do Prisma (fundo escuro, a marca-d'água e o título).
  const capaTexto = (topo, kicker, titulo, barras) => `<div class="est-moldura" aria-hidden="true"><div class="est-capa"${barras ? ' style="--ac:#4fd49c"' : ''}>${TL}
    <div class="est-capa-topo"><span>${topo}</span></div>
    ${barras ? `<div class="est-capa-barras">${barras.map((h) => `<i style="--c:#22c55e;--h:${h}%"></i>`).join('')}</div>` : ''}
    <div class="est-capa-meio"><span class="est-capa-kicker">${kicker}</span><b class="est-capa-tit">${titulo}</b></div></div></div>`;
  const cadeado = (plano) => `<span class="pf-est-cad">${ICONES.cadeado}${plano}</span>`;

  // Logo depois da faixa escura, a estante da The Link Educacional: cada curso com a capa dele, e a Comunidade.
  function unidadesHTML() {
    const meus = meusCursos();
    const itens = [
      ...CURSOS.map((c) => ({ href: '#/cursos', capa: capaFoto([c.id]), titulo: c.nome, desc: c.sub || 'The Link Educacional',
        linha: '<span class="est-ed">Educacional</span>', trava: !meus.includes(c.id) && (c.id === 'desafio' ? 'Pro' : 'Black') })),
      { href: '#/comunidade', capa: capaTexto('The Link Research', 'Fórum', 'Comunidade'), titulo: 'Comunidade', desc: 'O fórum da The Link Research.',
        linha: '<span class="est-breve">Em breve</span>' },
    ];
    return `<section class="est pf-unidades" aria-labelledby="pf-unidades-titulo"><div class="wrap">
      <div class="secao-cab"><div><p class="sobre">The Link Educacional</p><h2 class="titulo-secao" id="pf-unidades-titulo">Cursos</h2></div><a class="mais" href="#/cursos">Ver os cursos ${SETA}</a></div>
      <div class="est-estante">${itens.map((it) => `<a class="est-item" href="${it.href}">${it.capa}
        <div class="est-txt"><div class="est-linha">${it.linha}${it.trava ? cadeado(it.trava) : ''}</div><h3>${esc(it.titulo)}</h3><p>${esc(it.desc)}</p></div></a>`).join('')}</div>
    </div></section>`;
  }

  /* ================================================================== planos: as contas, o cupom e o cartão */
  // Mesmas regras da página de planos do Prisma (app.js): o riscado é o preço do período mais curto do plano, o desconto
  // é a conta contra ele, e o cupom vale na assinatura inteira. O cupom é o do site (cupomDoBlack: o da prévia ou, com a
  // cobrança ligada, só o que o servidor informa); o plano de cima, o Black, tem a chave `pro` no servidor.
  const PLANO_DO_CUPOM = { investidor: 'research', pro: 'completo' };
  const reais = (centavos) => dd.num(centavos / 100, 2);
  const cupomAberto = (id) => { const c = dd.cupomDoBlack(); return c && PLANO_DO_CUPOM[c.plano] === id ? c : null; };
  const cupomAplicado = (id) => (dd.cupomResgatado() ? cupomAberto(id) : null);
  // O preço de tela no período; plano sem o período (Pro e Black no mensal) mostra o semestral.
  const tela = (pl, pedido) => pl.preco[pedido] || pl.preco.semestral;
  function valor(pl, pedido) {
    const per = pl.preco[pedido] ? pedido : 'semestral';
    const { meses } = PERIODOS[per];
    const cheio = Math.max(...Object.values(pl.preco));
    const mes = pl.preco[per];
    const total = mes * meses;
    const cupom = cupomAplicado(pl.id);
    if (!cupom) return { per, porMes: mes, total, de: cheio > mes ? cheio : 0, desconto: Math.round((1 - mes / cheio) * 100), economia: (cheio - mes) * meses };
    const pago = Math.round((total * (100 - cupom.desconto)) / 100);
    return { per, cupom, porMes: Math.round(pago / meses), total: pago, de: mes, desconto: 0, economia: total - pago };
  }
  // O selo do seletor de período: o desconto dos planos que têm o período, com "até" quando não dão o mesmo.
  function seloDoPeriodo(per) {
    const ds = PLANOS.filter((pl) => pl.preco[per]).map((pl) => Math.round((1 - pl.preco[per] / Math.max(...Object.values(pl.preco))) * 100));
    const maior = Math.max(...ds);
    return maior > 0 ? `<em>${Math.min(...ds) === maior ? '' : 'até '}−${maior}%</em>` : '';
  }
  function precoHTML(pl, pedido) {
    const v = valor(pl, pedido);
    const ciclo = v.per === 'mensal' ? 'por mês · cancele quando quiser'
      : `${v.economia ? `<b>economia de R$ ${reais(v.economia)} ${v.per === 'anual' ? 'no ano' : 'no semestre'}</b>` : `R$ ${reais(v.total)} ${v.per === 'anual' ? 'por ano' : 'a cada 6 meses'}`}${v.per !== pedido ? ' · sem mensal' : ''}`;
    return `<div class="pf-preco-plano"><div class="pf-de">${v.de ? `<s class="pl-de">R$ ${reais(v.de)}/mês</s>` : ''}${v.desconto ? `<span class="pf-off">−${v.desconto}%</span>` : ''}</div>
      <div class="plano-preco"><span class="pl-moeda">R$</span>${reais(v.porMes)}<small>/mês</small></div><span class="pl-ciclo">${ciclo}</span></div>`;
  }
  // O bilhete no canto de cima do cartão: o convite para resgatar ou, resgatado, o código aplicado.
  function cupomHTML(id) {
    const c = cupomAberto(id);
    if (!c) return '';
    if (cupomAplicado(id)) return `<span class="pl-cupom on" title="Cupom ${esc(c.codigo)} aplicado: ${c.desconto}% na assinatura inteira">${ICONES.check}<b>${esc(c.codigo)}</b><em>−${c.desconto}%</em></span>`;
    return `<button type="button" class="pl-cupom" data-pf="cupom" data-v="${esc(c.codigo)}" title="${c.desconto}% de desconto na assinatura inteira, nas renovações também"><b>−${c.desconto}%</b><em>Resgatar cupom</em></button>`;
  }
  // As capas do leque: as dos relatórios (as da estante, research/capas-arte.js), as dos cursos e a do Swing Trade.
  function capaMini(qual) {
    if (qual === 'swing') return capaTexto('Trading Floor', 'Desafio', 'Swing Trade', [46, 64, 82]);
    const rel = { acoes: 'Guia de Ações', bdrs: 'Guia de BDRs', setores: 'Guias setoriais' }[qual];
    if (!rel) return `<img src="${IMG(qual)}" alt="" width="324" height="424">`;
    const C = window.PrismaCapas;
    if (!C?.fundo) return capaTexto('The Link Research', 'Research', rel);
    return `<div class="est-moldura"><div class="est-capa est-capa-rel" style="background:${C.fundo(qual)}"><div class="est-capa-luz"></div>${C.arte(qual, { cls: 'est-capa-arte', id: 'pl' })}
      <div class="est-capa-topo"><span>The Link Research</span></div><div class="est-capa-meio"><b class="est-capa-tit">${rel}</b></div></div></div>`;
  }
  // A faixa embaixo do preço: no Investidor, as empresas cobertas; nos outros, o plano que vem junto e o preço dele.
  function faixaHTML(i, pedido) {
    if (!i) {
      const logos = Object.values(dd.EMP).filter((e) => (e.guia?.rec || e.guiaV) && /^[A-Z]{4}(3|4|5|6|11)$/.test(e.t)).sort((a, b) => (b.vm || 0) - (a.vm || 0)).slice(0, 4);
      return `<div class="pf-faixa"><span class="pf-logos" aria-hidden="true">${logos.map((e) => dd.logo(e.t, 's')).join('')}</span><b>${dd.COM_REC} recomendações<i> da equipe</i></b></div>`;
    }
    const antes = PLANOS[i - 1];
    return `<div class="pf-faixa">${ICONES.check}<b>Tudo do ${antes.nome}</b><span class="pf-faixa-dir"><s>R$ ${reais(tela(antes, pedido))}</s><em>incluso</em></span></div>`;
  }
  // O segundo desafio para quem já tem o Pro (dono, 02/12/2026: "pra quem já tem o desafio de opções e quiser acessar o
  // desafio de swing trade? Acho que devia ter alguma opção assim" e, a regra: "quem já tinha o desafio de opções,
  // consegue o de swing por 50% de desconto"). Metade do preço do Pro no mesmo período.
  const SEGUNDO = { semestral: 32900 / 2, anual: 29900 / 2 };
  const segundoHTML = (pedido) => `<p class="pf-segundo">Já faz Opções? <button type="button" data-pf="segundo">Swing com 50% off: R$ ${reais(SEGUNDO[pedido] || SEGUNDO.semestral)}</button></p>`;

  // O Private, acima do Black (dono, 02/12/2026): o time inteiro, o Café com Ferri, seis eventos por ano e tudo o que a
  // The Link faz e vier a fazer. Sem preço de tabela: sob consulta, com vagas limitadas.
  const PRIVATE = ['Tudo do Black e todos os produtos da The Link Research, os de hoje e os que vierem', 'Contato direto com o time completo: analistas, traders e gestores', 'Café com Ferri: a análise da sua carteira com Rafael Ferri', '6 eventos por ano, exclusivos, com empresários e convidados especiais', 'Um gestor de relacionamento só seu, no WhatsApp', 'Relatórios e teses antes de todo mundo', 'Lugar reservado na sala ao vivo e nos encontros presenciais', 'Presente de boas-vindas do The Link'];
  // O Private ao lado dos outros três, no mesmo cartão (dono, 02/12/2026: "é pro private ficar alí do lado também, não
  // embaixo... o private precisa de uma imagemzinha também"): preto e dourado, com o leque de tudo o que vem nele.
  function privateHTML(pedido) {
    const black = PLANOS[PLANOS.length - 1];
    const itens = ['Todos os produtos da The Link Research, os de hoje e os que vierem', 'Café com Ferri: a análise da sua carteira', '6 eventos por ano com empresários e convidados', 'O time completo ao seu lado, no WhatsApp'];
    return `<div class="plano pf-cartao pf-private"><span class="selo">Vagas limitadas</span>
      <div class="pf-topo-plano"><div class="pf-leque pf-leque-4" aria-hidden="true">${['tf', 'desafio', 'mensais', 'sanita'].map((q) => `<div class="pf-mini">${capaMini(q)}</div>`).join('')}</div>
        <span class="plano-nome">Private</span><p class="pf-lema">Para quem quer a The Link Research inteira, com o time ao lado.</p></div>
      <div class="pf-preco-plano"><div class="pf-de"></div><div class="plano-preco pf-consulta">Sob consulta</div><span class="pl-ciclo">atendimento dedicado</span></div>
      <div class="pf-faixa">${ICONES.check}<b>Tudo do Black</b><span class="pf-faixa-dir"><s>R$ ${reais(tela(black, pedido))}</s><em>incluso</em></span></div>
      <ul>${itens.slice(0, 4).map((t) => `<li>${ICONES.check}<span>${t}</span></li>`).join('')}</ul>
      <div class="pf-pe"><button type="button" class="btn btn-g pf-btn-plano" data-pf="private">Falar com a equipe</button></div>
    </div>`;
  }
  const nomeNoBotao = (pl, qual) => (pl.id === 'desafio' && qual === 'swing' ? 'Entrar na lista do Swing Trade' : `Assinar o ${pl.nome}`);
  function cartoesHTML(pedido, naHome) {
    const nivel = NIVEIS.indexOf(ver);
    const qual = naHome ? 'opcoes' : escolha; // na home não há a escolha do desafio
    return PLANOS.map((pl, i) => {
      const meu = ver === pl.id;
      const jaTem = nivel > i;
      const botao = jaTem ? `<span class="btn btn-g pf-btn-feito${meu ? ' meu' : ''}">${meu ? `${ICONES.check}Seu plano` : 'Incluído no seu plano'}</span>`
        : `<button type="button" class="btn btn-g pf-btn-plano" data-pf="assinar-plano" data-plano="${pl.id}" data-v="${qual}">${nomeNoBotao(pl, qual)}</button>`;
      const escolher = pl.id === 'desafio' && !naHome && !jaTem
        ? `<div class="seg pf-escolha" role="group" aria-label="Qual desafio">${[['opcoes', 'Opções'], ['swing', 'Swing Trade']].map(([k, r]) => `<button type="button" class="${escolha === k ? 'on' : ''}" aria-pressed="${escolha === k}" data-pf="escolha" data-v="${k}">${r}</button>`).join('')}</div>` : '';
      const itens = pl.itens();
      return `<div class="plano pf-cartao pf-${pl.id}">${pl.selo ? `<span class="selo">${pl.selo}</span>` : ''}${cupomHTML(pl.id)}
        <div class="pf-topo-plano"><div class="pf-leque pf-leque-${pl.capas.length}" aria-hidden="true">${pl.capas.map((q) => `<div class="pf-mini">${capaMini(q)}</div>`).join('')}</div>
          <span class="plano-nome">${pl.nome}</span><p class="pf-lema">${pl.lema}</p></div>
        ${precoHTML(pl, pedido)}
        ${faixaHTML(i, pedido)}
        <ul>${itens.slice(0, 4).map((t) => `<li>${ICONES.check}<span>${t}</span></li>`).join('')}</ul>
        ${pl.id === 'desafio' && !naHome ? segundoHTML(pedido) : ''}
        <div class="pf-pe">${escolher}${botao}</div>
      </div>`;
    }).join('') + privateHTML(pedido);
  }
  // O que muda com o período, o cupom e a escolha do desafio: os cartões, o seletor e o alto da tabela. O resto da página
  // (perguntas abertas, rolagem) fica como está.
  function pintarPlanos() {
    const cartoes = document.querySelector('#pl-cartoes');
    if (cartoes) cartoes.innerHTML = cartoesHTML(periodo);
    const naHome = document.querySelector('#pf-cartoes-home');
    if (naHome) naHome.innerHTML = cartoesHTML('anual', true);
    const cab = document.querySelector('#pl-cab-tabela');
    if (cab) cab.innerHTML = cabecaDaTabela();
    document.querySelectorAll('#pl-periodo button').forEach((b) => { const on = b.dataset.v === periodo; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }

  // Os planos no fim da home, no lugar do convite antigo, nos mesmos cartões da página de planos. Como o convite, todo
  // mundo vê.
  function planosHomeHTML() {
    return `<section class="secao pf-planos-home">
      <div class="secao-cab"><div><p class="sobre">Planos</p><h2 class="titulo-secao">O research da The Link Research, todo dia</h2></div><a class="mais" href="#/planos">Comparar os planos ${SETA}</a></div>
      <div class="planos" id="pf-cartoes-home">${cartoesHTML('anual', true)}</div>
    </section>`;
  }

  // A home do Prisma com estas mudanças. O resto (as notícias e o Ibovespa da faixa escura, Relatórios e guias, mapa,
  // listas, juros, agenda e carteiras) fica como está, e o montar() dela roda igual.
  function envolverMercado(orig) {
    return {
      ...orig,
      titulo: () => 'Início',
      html(...a) {
        let h = orig.html.apply(this, a);
        const est = h.indexOf('<section class="est"');
        const casa = est >= 0 ? est : h.indexOf('<div class="wrap home">');
        if (casa >= 0) h = h.slice(0, casa) + unidadesHTML() + h.slice(casa);
        // As manchetes recebidas dentro do cartão das notícias, à direita do carrossel (dono, 02/12/2026): entram antes do
        // fecho do cartão, que vem logo antes do quadro do Ibovespa.
        const ibov = h.indexOf('<div class="hf-card hf-ibov">');
        const fecho = ibov >= 0 ? h.lastIndexOf('</div>', ibov) : -1;
        if (h.includes('id="hf-noticias"') && fecho > h.indexOf('id="hf-noticias"') && !h.slice(fecho + 6, ibov).trim()) {
          h = h.slice(0, fecho) + portalHTML() + h.slice(fecho);
          h = h.replace('<div class="hf-grade', '<div class="hf-grade pf-com-ultimas');
        }
        return h.replace(/<section class="secao home-cta">[\s\S]*?<\/section>/, planosHomeHTML());
      },
      montar(...a) {
        const r = orig.montar ? orig.montar.apply(this, a) : undefined;
        montarPortal();
        return r;
      },
    };
  }

  // A página de planos do Prisma (dono, 01/12/2026: "como tava antes"), com os três planos: o seletor de período com os
  // descontos, os preços riscados, o bilhete do cupom, a tabela que compara, as perguntas e o convite às assessorias.
  // Cada linha: rótulo e o que Investidor, Pro e Black têm (1 tem, 0 não tem, texto quando é em parte).
  const RECURSOS = () => [
    ['Sua carteira', [
      ['Minha Carteira: importação da B3 e da XP, rentabilidade, proventos e imposto de renda', 1, 1, 1],
      ['Recomendação, alvo e Sistema de valor em cada papel da sua carteira', 1, 1, 1],
      ['Alertas por e-mail: recomendação, alvo, data-com e balanço', 1, 1, 1],
      ['Análise da sua carteira com IA', 0, 0, 1],
    ]],
    ['Research da equipe', [
      [`Recomendação e preço-alvo para ${dd.COM_REC} ações`, 1, 1, 1],
      ['Relatórios de ações e setoriais', 1, 1, 1],
      ['Stock Guide e Guia de BDRs', 1, 1, 1],
      ['Sistema de valor: desconto, lucro e juro de cada ação', 1, 1, 1],
      ['Guia de emissores bancários: de quem comprar CDB, LCI e LCA', 1, 1, 1],
      ['Carteiras recomendadas', 'Rentabilidade', 'Rentabilidade', 'Completas'],
      ['Aviso no dia do rebalanceamento das carteiras', 0, 0, 1],
      ['Contato direto com os analistas', 0, 0, 1],
    ]],
    ['Empresas e mercado', [
      ['Balanços e múltiplos desde 2010, com planilha para o Excel', 1, 1, 1],
      ['Aluguel de ações e grade de opções', 1, 1, 1],
      ['Modo Trader: o terminal em tela cheia', 0, 0, 1],
    ]],
    ['Desafios', [
      ['Desafio de Opções', 0, 'Um dos dois', 1],
      ['Desafio Swing Trade <span class="pf-breve">em breve</span>', 0, 'Um dos dois', 1],
      ['As aulas do desafio e o grupo com os traders', 0, 1, 1],
    ]],
    ['Ao vivo e cursos', [
      ['Sala Trading Floor: day trade de índice e dólar, ao vivo todo dia, no Zoom', 0, 0, 1],
      ['Aula mensal com Sérgio Sanita, no Zoom', 0, 0, 1],
      ['Todos os cursos da The Link Educacional', 0, 0, 1],
    ]],
  ];
  const plano = (id) => PLANOS.find((x) => x.id === id);
  const PERGUNTAS = () => {
    const c = cupomAberto('completo');
    const r = plano('research').preco;
    const m = plano('desafio').preco;
    const t = plano('completo').preco;
    return [
      ['Dá para usar o site sem assinar?', 'Dá. A Minha Carteira (importação da B3 e da XP, rentabilidade, proventos e imposto de renda), a página de cada empresa com 5 anos de resultados, a abertura e o fechamento do mercado, as notícias e a agenda são abertos. A recomendação, o alvo e o Sistema de valor ficam com os planos.'],
      ['Como entro no desafio e nas aulas?', 'No Pro e no Black, o acesso ao Edu e ao app do Desafio é liberado no e-mail da compra, assim que o pagamento é confirmado.'],
      ['O que é o Private?', 'O plano mais completo da The Link Research: tudo do Black e todos os produtos, os de hoje e os que vierem, contato direto com o time, o Café com Ferri (a análise da sua carteira), 6 eventos exclusivos por ano e um gestor de relacionamento. As vagas são limitadas e o preço é sob consulta.'],
      ['Já faço o Desafio de Opções. Posso fazer o Swing Trade também?', `Pode, com 50% de desconto: quem já faz o Desafio de Opções leva o Swing Trade por R$ ${reais(SEGUNDO.anual)} por mês no anual (R$ ${reais(SEGUNDO.semestral)} no semestral). O Black já traz os dois.`],
      ['Como funciona o cupom?', c ? `No cartão do Black, toque em "Resgatar cupom": o desconto de ${c.desconto}% vale na assinatura inteira, nas renovações também, e o código já vai aplicado para a compra.` : 'Quando houver um cupom aberto, ele aparece no cartão do Black, com o botão "Resgatar cupom".'],
      ['Como funcionam o semestral e o anual?', `Você paga o período inteiro de uma vez, mais barato por mês. No Investidor, R$ ${reais(r.semestral)} por mês no semestral e R$ ${reais(r.anual)} no anual, contra R$ ${reais(r.mensal)} no mensal. O Pro e o Black não têm mensal: o Pro sai por R$ ${reais(m.semestral)} por mês no semestral e R$ ${reais(m.anual)} no anual, e o Black por R$ ${reais(t.semestral)} e R$ ${reais(t.anual)}. No fim do período a assinatura renova pelo mesmo prazo, e dá para cancelar a renovação quando quiser no portal de pedidos da Guru.`],
      ['Onde passam a sala e a aula mensal?', 'No Zoom, para quem assina o Black. O acesso é liberado no e-mail da compra.'],
      ['Posso trocar de plano ou cancelar?', 'Quando quiser, no portal de pedidos da Guru, onde também se troca o cartão. Quem cancela continua com acesso até o fim do período já pago.'],
      ['E se eu me arrepender?', 'Você tem 7 dias de garantia, o direito de arrependimento das compras feitas pela internet: pedindo o reembolso em até 7 dias da compra, recebe o valor inteiro de volta, em qualquer plano e período.'],
    ];
  };
  const cabecaDaTabela = () => `<tr><th scope="col"><span class="sr">O que tem</span></th>${PLANOS.map((pl) => `<th scope="col" class="pl-th-${pl.id}"><b>${pl.nome}</b><small>R$ ${reais(valor(pl, periodo).porMes)}<em>/mês</em></small></th>`).join('')}</tr>`;
  const Planos = {
    titulo: () => 'Planos',
    html() {
      const celula = (v) => (v === 1 ? `<td class="pl-sim">${ICONES.check}<span class="sr">Incluído</span></td>`
        : v === 0 ? '<td class="pl-nao"><span aria-hidden="true">—</span><span class="sr">Não incluído</span></td>'
          : `<td class="pl-txt">${v}</td>`);
      const tabela = `<table class="pl-tabela">
        <thead id="pl-cab-tabela">${cabecaDaTabela()}</thead>
        <tbody>${RECURSOS().map(([grupo, linhas]) => `<tr class="pl-grupo"><th colspan="4" scope="colgroup">${grupo}</th></tr>${linhas.map(([rot, ...v]) => `<tr><th scope="row">${rot}</th>${v.map(celula).join('')}</tr>`).join('')}`).join('')}</tbody>
      </table>`;
      return `<div class="wrap pf-planos">
        <div class="pag-cab pl-cab"><div><p class="sobre">Planos</p><h1 class="pag-titulo">O research da The Link Research, todo dia</h1><p class="pag-sub">No Investidor, a recomendação, o alvo e os relatórios da equipe. No Pro, as operações da mesa. No Black, as carteiras recomendadas, o modo Trader, a sala ao vivo e os dois desafios.</p></div></div>
        <div class="pl-periodo"><div class="seg" id="pl-periodo" role="group" aria-label="Período da assinatura">${Object.entries(PERIODOS).map(([k, per]) => `<button type="button" data-pf="periodo" data-v="${k}" aria-pressed="${k === periodo}"${k === periodo ? ' class="on"' : ''}>${per.nome}${seloDoPeriodo(k)}</button>`).join('')}</div></div>
        <div class="planos" id="pl-cartoes">${cartoesHTML(periodo)}</div>
        <p class="pl-garantia">${ICONES.check}<span>Garantia de 7 dias: se você se arrepender, pede o reembolso em até 7 dias da compra e recebe o valor inteiro de volta.</span></p>
        <p class="pl-gratis">Ainda não quer assinar? <a href="#/minha-carteira">Monte a sua carteira sem pagar nada</a> e acompanhe o mercado nas páginas abertas.</p>
        <section class="secao"><div class="secao-cab"><div><p class="sobre">Compare</p><h2 class="titulo-secao">O que cada plano tem</h2></div></div>
          <div class="card pl-cmp"><div class="tabela-envolve">${tabela}</div></div>
        </section>
        <section class="secao"><div class="secao-cab"><div><p class="sobre">Dúvidas</p><h2 class="titulo-secao">Perguntas frequentes</h2></div></div>
          <div class="pl-faq">${PERGUNTAS().map(([p, r]) => `<details><summary>${p}</summary><p>${r}</p></details>`).join('')}</div>
        </section>
        <section class="secao"><div class="cta"><div><p class="sobre" style="color:#9fb3ff">Para assessorias e family offices</p><h2>A The Link Research com a sua equipe e os seus clientes</h2><p>Contas para cada assessor, a carteira de cada cliente lida pelo Sistema de valor, relatório com a marca do escritório e as imagens do dia prontas para mandar.</p><div class="hero-acoes"><a class="btn btn-claro btn-g" href="#/planos" data-assinar="contato">Falar com o The Link</a></div></div><ul class="cta-lista">${['Carteira do cliente contra as carteiras da casa', 'Relatório mensal com a marca do escritório', 'Abertura e fechamento com o logo da assessoria', 'Acesso por assessor, com permissões'].map((t) => `<li>${ICONES.check}<span>${t}</span></li>`).join('')}</ul></div></section>
      </div>`;
    },
  };

  /* ================================================================== Cursos */
  const Cursos = {
    titulo: () => 'Cursos',
    html(arg) {
      const meus = meusCursos();
      const card = (c) => {
        const temCurso = meus.includes(c.id);
        const feito = temCurso && c.prog ? Math.round(c.prog * 100) : 0;
        // A capa já traz o nome do curso: embaixo ficam só o andamento e o detalhe.
        return `<div class="pf-curso">
          <button type="button" class="pf-capa" data-pf="curso" data-id="${c.id}" aria-label="${esc(c.nome)}"><img src="${IMG(c.id)}" alt="" width="648" height="848">${temCurso ? '' : `<span class="pf-cadeado">${IC('cadeado')}</span>`}${feito ? `<span class="pf-prog"><i style="width:${feito}%"></i></span>` : ''}</button>
          <div class="pf-curso-pe"><b>${feito ? `${feito}% feito` : temCurso ? 'Começar' : 'Conhecer'}</b>${c.sub ? `<span>${esc(c.sub)}</span>` : ''}</div>
        </div>`;
      };
      const lista = arg === 'todos' || !meus.length ? CURSOS : CURSOS.filter((c) => meus.includes(c.id));
      return `<div class="wrap pf-pagina"><div class="pf-cab-cursos"><h1>Cursos</h1><span class="pf-dono">The Link Educacional</span></div><div class="pf-cursos">${lista.map(card).join('')}</div></div>`;
    },
  };

  /* ================================================================== a carta do mês, no alto de Carteiras */
  // Hoje a atualização mensal das carteiras The Link mora na área de cursos, como uma aula; aqui fica em Carteiras.
  function cartaDoMes() {
    return `<div class="wrap"><section class="card pf-carta">
      <span class="pf-dono">Carteiras The Link</span>
      <h2>Atualização de janeiro de 2026</h2>
      <p class="pf-leve">Preços de 05/01. Desempenho em dezembro:</p>
      <div class="pf-desemp"><div><small>The Link</small><b class="baixa">−2,41%</b></div><div><small>Dividendos</small><b class="alta">+1,29%</b></div><div><small>Ibovespa</small><b class="alta">+0,34%</b></div></div>
      <ul class="pf-mudou">
        <li><span>The Link</span><span>Sem alterações</span></li>
        <li><span>Dividendos</span><span><span class="alta">Entram</span> GGBR4, GRND3 e ITUB4 · <span class="baixa">saem</span> CURY3, EVEN3 e TGMA3</span></li>
      </ul>
      <div class="pf-carta-pe"><button type="button" class="btn" data-pf="carta">${IC('livro')}Ler a carta do mês</button><button type="button" class="btn" data-pf="pdf">${IC('arquivo')}Carteira The Link</button><button type="button" class="btn" data-pf="pdf">${IC('arquivo')}Carteira Dividendos</button></div>
    </section></div>`;
  }

  /* ================================================================== avisos, detalhe e o controle da prévia */
  function aviso(txt) {
    let caixa = document.querySelector('.pf-avisos');
    if (!caixa) { caixa = document.createElement('div'); caixa.className = 'pf-avisos'; caixa.setAttribute('aria-live', 'polite'); document.body.appendChild(caixa); }
    const t = document.createElement('div');
    t.className = 'pf-aviso';
    t.textContent = txt;
    caixa.appendChild(t);
    setTimeout(() => { t.classList.add('sai'); setTimeout(() => t.remove(), 300); }, 3600);
  }
  function abrirModal(html) {
    fecharModal();
    const v = document.createElement('div');
    v.className = 'pf-veu';
    v.innerHTML = `<div class="pf-modal" role="dialog" aria-modal="true">${html}</div>`;
    v.addEventListener('click', (e) => { if (e.target === v) fecharModal(); });
    document.body.appendChild(v);
  }
  function fecharModal() { document.querySelectorAll('.pf-veu').forEach((v) => v.remove()); }
  // O controle da prévia fica fechado num botão pequeno no canto, para não cobrir a página.
  const NOMES_NIVEL = { visitante: 'Visitante', research: 'Investidor', desafio: 'Pro', completo: 'Black' };
  function previa() {
    if (LIMPO) return;
    let el = document.querySelector('.pf-previa');
    if (!el) { el = document.createElement('div'); document.body.appendChild(el); }
    el.className = `pf-previa${previaAberta ? ' aberta' : ''}`;
    const seg = (act, atual, ops) => `<span class="seg">${ops.map(([k, r]) => `<button type="button" class="${atual === k ? 'on' : ''}" data-pf="${act}" data-v="${k}">${r}</button>`).join('')}</span>`;
    el.innerHTML = previaAberta
      ? `<div class="pf-previa-cab"><b>Prévia</b><button type="button" class="pf-previa-x" data-pf="previa" aria-label="Fechar a prévia">×</button></div><label>Ver como ${seg('ver', ver, [['visitante', 'Visitante'], ['research', 'Investidor'], ['desafio', 'Pro'], ['completo', 'Black']])}</label><a class="pf-previa-painel" href="#/admin" data-so-admin>Painel</a>`
      : `<button type="button" class="pf-previa-botao" data-pf="previa"><b>Prévia</b><span>${NOMES_NIVEL[ver]}</span></button>`;
  }
  // Uma prévia só (dono, 02/12/2026: "deixe apenas o da direita né.. com o painel"): a barra "Ver como" do site (só de
  // administrador) some, e o degrau escolhido aqui vale também para as travas do site (Visitante, Investidor ou Black).
  const MODO_DO_SITE = { visitante: 'gratuito', research: 'investidor', desafio: 'investidor', completo: 'pro' };
  function verComoNoSite() {
    const b = document.querySelector(`#ver-como [data-v="${MODO_DO_SITE[ver]}"]`);
    if (b && !b.classList.contains('on')) b.click();
  }
  new MutationObserver(() => { if (document.body.classList.contains('ver-admin')) verComoNoSite(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // Redesenha a tela aberta sem voltar ao topo (troca de aba, filtro, prévia).
  function redesenhar() { const y = window.scrollY; window.dispatchEvent(new HashChangeEvent('hashchange')); requestAnimationFrame(() => window.scrollTo(0, y)); previa(); }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-pf]');
    if (!a) return;
    const v = a.dataset.v;
    switch (a.dataset.pf) {
      case 'previa': previaAberta = !previaAberta; previa(); break;
      case 'ver': ver = v; gravar('prisma.plataforma.plano', v); verComoNoSite(); redesenhar(); break;
      case 'periodo': periodo = v; pintarPlanos(); break;
      case 'escolha': escolha = v; pintarPlanos(); break;
      case 'cupom': {
        if (v !== dd.cupomDoBlack()?.codigo) break;
        try { sessionStorage.setItem(dd.CHAVE_CUPOM, v); } catch (err) { /* sem armazenamento: o cupom não fica */ }
        pintarPlanos();
        aviso(dd.cupomResgatado() ? `Cupom ${v} aplicado no Black.` : 'Não deu para guardar o cupom neste navegador.');
        break;
      }
      case 'fechar': fecharModal(); break;
      case 'assinar-plano': {
        const pl = plano(a.dataset.plano);
        const val = valor(pl, document.querySelector('#pl-cartoes') ? periodo : 'anual');
        aviso(pl.id === 'desafio' && v === 'swing' ? 'O Swing Trade abre em breve: entra na lista de espera.' : `Abre o checkout do ${pl.nome}${pl.id === 'desafio' ? ', com o Desafio de Opções' : ''} (R$ ${reais(val.porMes)} por mês${val.cupom ? `, com o cupom ${val.cupom.codigo}` : ''}).`);
        break;
      }
      case 'segundo': aviso('Abre o checkout do Swing Trade com 50% de desconto, para quem já faz o Desafio de Opções. O Swing Trade abre em breve.'); break;
      case 'private': aviso('Abre a conversa com a equipe sobre o Private.'); break;
      case 'carta': aviso('Abre a carta completa do mês.'); break;
      case 'pdf': aviso('Baixa o PDF da carteira.'); break;
      case 'curso': {
        const c = CURSOS.find((x) => x.id === a.dataset.id);
        aviso(meusCursos().includes(c.id) ? `Abre "${c.nome}" na área de cursos.` : `Abre a página de "${c.nome}".`);
        break;
      }
      default: break;
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });
  window.addEventListener('hashchange', () => fecharModal());

  const Comunidade = { html: () => `<div class="wrap pf-pagina"><h1 class="pf-vh">Comunidade</h1><div class="card pf-breve-card">${IC('relogio')}<h2>Em desenvolvimento</h2><p>Comunidade The Link Research</p></div></div>` };

  /* ================================================================== Últimas notícias (recebidas por webhook) */
  // Desde 02/12/2026: as notícias que o bot do Felipe Corleta envia ao webhook (api/_ultimas.mjs) aparecem num cartão
  // na página de Notícias, lidas de /api/ultimas?acao=lista. Sem nome de marca na tela. Aberto a todos, como o resto da página.
  const HORA_SP = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const quandoRecebida = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? HORA_SP.format(d).replace(',', '') : ''; };
  const linkSeguro = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  function recebidasHtml(ns, esc) {
    if (!ns) return '<p class="pf-nr-vazio">Não foi possível carregar as notícias agora.</p>';
    if (!ns.length) return '<p class="pf-nr-vazio">Nenhuma notícia recebida ainda</p>';
    return `<ul class="pf-nr-lista">${ns.map((n) => {
      const href = linkSeguro(n.link);
      const tit = n.titulo || n.texto || '';
      const corpo = n.titulo && n.texto ? n.texto : '';
      const tk = (Array.isArray(n.tickers) ? n.tickers : []).slice(0, 4).map((t) => `<span class="pf-nr-tk">${esc(t)}</span>`).join('');
      const etiquetas = `${n.categoria ? `<span class="pf-nr-cat">${esc(n.categoria)}</span>` : ''}${n.atualizacao ? '<span class="pf-nr-at">Atualização</span>' : ''}`;
      const titulo = href ? `<a class="pf-nr-tit" href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(tit)}</a>` : `<span class="pf-nr-tit">${esc(tit)}</span>`;
      return `<li><article class="pf-nr-item">${etiquetas ? `<div class="pf-nr-etqs">${etiquetas}</div>` : ''}${titulo}
        ${corpo ? `<div class="pf-nr-sub">${corpo.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
        ${n.por_que ? `<p class="pf-nr-pq"><b>Por que importa:</b> ${esc(n.por_que)}</p>` : ''}
        <span class="n-meta">${n.fonte ? `<b>${esc(n.fonte)}</b>` : ''}<span>${quandoRecebida(n.publicado_em || n.recebido_em)}</span>${tk}${href ? `<a class="pf-nr-fonte" href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">Ler na fonte</a>` : ''}</span></article></li>`;
    }).join('')}</ul>`;
  }
  /* ------------------------------------------------------------------ as manchetes recebidas na home */
  // Dono, 02/12/2026: "um portalzinho de notícias entre esses dois quadrados, mas como se tivesse dentro e junto da parte
  // dessas notícias da esquerda. O fluxo das notícias grandes vai continuar normal, mas vai ter uma lista com as outras
  // que também saírem nesse webhook. Só o headline, se a pessoa clica, abre com mais detalhes e link."
  // - A coluna "Últimas" entra dentro do cartão do carrossel, à direita dele (embaixo, no celular). O carrossel não muda.
  // - Só manchetes reais, nunca repetidas. Com poucas, um aviso discreto ocupa o resto da coluna.
  // - Relê a lista a cada minuto com a aba visível. Manchete nova entra no topo com um realce que some.
  // - O clique abre um <dialog> com o texto, o "por que importa", a fonte e o link; ← e → andam pelas manchetes.
  //   O diálogo fica dentro do cartão: com o foco nele, o carrossel fica pausado, como já faz com o foco no cartão.
  const buscarUltimas = (n) => fetch(`/api/ultimas?acao=lista&n=${n}`, { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null)).then((j) => (j?.ok && Array.isArray(j.noticias) ? j.noticias : null)).catch(() => null);
  const SP_PARTES = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false });
  const partesSp = (d) => Object.fromEntries(SP_PARTES.formatToParts(d).map((x) => [x.type, x.value]));
  const diaDe = (p) => `${p.year}-${p.month}-${p.day}`;
  const SEMANA = { dom: 'Dom', seg: 'Seg', ter: 'Ter', qua: 'Qua', qui: 'Qui', sex: 'Sex', sáb: 'Sáb' };
  const MESES_NT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const quandoDe = (n) => new Date(n.publicado_em || n.recebido_em);
  // Na lista: "14:34" hoje, "ontem" e, antes disso, "dd/mm" (horário de Brasília).
  function horaLista(d) {
    if (!Number.isFinite(d.getTime())) return '';
    const p = partesSp(d);
    const hoje = partesSp(new Date());
    if (diaDe(p) === diaDe(hoje)) return `${p.hour}:${p.minute}`;
    if (diaDe(p) === diaDe(partesSp(new Date(Date.now() - 864e5)))) return 'ontem';
    return `${p.day}/${p.month}`;
  }
  // No detalhe: "Qua, 2 dez · 14:34".
  function dataLonga(d) {
    if (!Number.isFinite(d.getTime())) return '';
    const p = partesSp(d);
    const sem = SEMANA[String(p.weekday).replace('.', '').toLowerCase()] || '';
    return `${sem ? `${sem}, ` : ''}${Number(p.day)} ${MESES_NT[Number(p.month) - 1]} · ${p.hour}:${p.minute}`;
  }
  const RECENTE = 20 * 60 * 1000;
  const SETA_NT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const SETA_ESQ = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
  const FORA_NT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>';
  const FECHAR_NT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function portalHTML() {
    const esqueleto = Array.from({ length: 4 }, () => '<li class="pf-nt-esq" aria-hidden="true"><i></i><i></i><i></i></li>').join('');
    return `<aside class="pf-nt" aria-label="Últimas manchetes">
      <div class="pf-nt-caixa">
        <div class="pf-nt-cab"><span class="pf-nt-rot"><i class="pf-nt-vivo" aria-hidden="true"></i>Últimas</span><time class="pf-nt-at" aria-label="Atualizado às"></time></div>
        <ul class="pf-nt-lista" aria-busy="true">${esqueleto}</ul>
        <div class="pf-nt-pe"><a href="#/noticias">Todas as notícias<span aria-hidden="true">${SETA_NT}</span></a></div>
      </div>
      <dialog class="pf-nd" aria-labelledby="pf-nd-tit"><div class="pf-nd-folha"></div></dialog>
    </aside>`;
  }

  function itemHTML(n, i, novo) {
    const esc = dd.esc;
    const d = quandoDe(n);
    const fresca = Date.now() - d.getTime() < RECENTE;
    return `<li${novo ? ' class="pf-nt-novo"' : ''}><button type="button" class="pf-nt-item" data-i="${i}">
      <span class="pf-nt-linha"><time>${horaLista(d)}</time>${fresca ? '<i class="pf-nt-fresca" aria-label="Agora"></i>' : ''}${n.categoria ? `<b>${esc(n.categoria)}</b>` : ''}${n.atualizacao ? '<em>Atualização</em>' : ''}</span>
      <span class="pf-nt-tit">${esc(n.titulo || n.texto || '')}</span><span class="pf-nt-ir" aria-hidden="true">${SETA_NT}</span></button></li>`;
  }
  const avisoHTML = '<li class="pf-nt-aviso"><i class="pf-nt-vivo" aria-hidden="true"></i>Novas manchetes entram aqui sozinhas</li>';

  function montarPortal() {
    const raiz = document.querySelector('.pf-nt');
    if (!raiz) return;
    // A foto pode ganhar alguns px de altura (plataforma.css): a arte corta as laterais em vez de sobrar faixa vazia.
    document.querySelectorAll('#hf-noticias .hn-arte > svg').forEach((svg) => svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'));
    // De 1.630 px para cima a manchete do carrossel tem até três linhas. A que não cabe nelas desce o corpo da letra em até
    // quatro passos (plataforma.css, data-aperta) antes de ganhar reticências.
    const largo = window.matchMedia('(min-width: 1630px)');
    const ajustarTitulos = () => document.querySelectorAll('#hf-noticias .hn-tit').forEach((t) => {
      t.removeAttribute('data-aperta');
      if (!largo.matches) return;
      for (let i = 1; i <= 4 && t.scrollHeight > t.clientHeight + 1; i += 1) t.dataset.aperta = String(i);
    });
    ajustarTitulos();
    if (document.fonts?.ready) document.fonts.ready.then(ajustarTitulos);
    let quadro = 0;
    const aoMudarJanela = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(ajustarTitulos); };
    window.addEventListener('resize', aoMudarJanela);
    if (dd.aoSair) dd.aoSair(() => window.removeEventListener('resize', aoMudarJanela));
    const lista = raiz.querySelector('.pf-nt-lista');
    const hora = raiz.querySelector('.pf-nt-at');
    const dlg = raiz.querySelector('.pf-nd');
    const folha = dlg.querySelector('.pf-nd-folha');
    let itens = [];
    let vistos = null;
    let aberta = -1;
    let origem = null;
    let ultima = 0;

    const desenhar = (ns) => {
      const antes = vistos;
      vistos = new Set(ns.map((n) => n.id));
      itens = ns;
      lista.removeAttribute('aria-busy');
      lista.dataset.n = String(ns.length);
      lista.innerHTML = ns.map((n, i) => itemHTML(n, i, antes && !antes.has(n.id))).join('') + (ns.length < 6 ? avisoHTML : '');
      medir();
    };
    // A borda de baixo só esmaece quando há o que rolar.
    const medir = () => lista.classList.toggle('rola', lista.scrollHeight > lista.clientHeight + 2);
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(medir); ro.observe(lista); if (dd.aoSair) dd.aoSair(() => ro.disconnect()); }
    const carregar = async () => {
      if (document.hidden || !lista.isConnected) return;
      ultima = Date.now();
      const ns = await buscarUltimas(60);
      if (!lista.isConnected) return;
      const p = partesSp(new Date());
      hora.textContent = `${p.hour}:${p.minute}`;
      if (!ns) { if (!vistos) desenhar([]); return; }
      const mudou = !vistos || ns.length !== itens.length || ns.some((n, i) => n.id !== itens[i]?.id);
      if (mudou) desenhar(ns);
    };

    function mostrar(i) {
      const esc = dd.esc;
      const n = itens[i];
      if (!n) return;
      aberta = i;
      const href = linkSeguro(n.link);
      const corpo = n.titulo && n.texto ? n.texto : '';
      const tk = (Array.isArray(n.tickers) ? n.tickers : []).slice(0, 6).map((t) => `<span>${esc(t)}</span>`).join('');
      const fonte = n.fonte || '';
      folha.innerHTML = `<header class="pf-nd-topo">
          <span class="pf-nd-sobre">${n.categoria ? `<b>${esc(n.categoria)}</b>` : ''}${n.atualizacao ? '<em>Atualização</em>' : ''}<time>${dataLonga(quandoDe(n))}</time></span>
          <button type="button" class="pf-nd-x" data-nd="fechar" aria-label="Fechar">${FECHAR_NT}</button>
        </header>
        <div class="pf-nd-rolo">
          <h2 id="pf-nd-tit">${esc(n.titulo || n.texto || '')}</h2>
          ${corpo ? `<div class="pf-nd-txt">${corpo.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
          ${n.por_que ? `<section class="pf-nd-pq"><h3>Por que importa</h3><p>${esc(n.por_que)}</p></section>` : ''}
          ${fonte || tk ? `<p class="pf-nd-fonte">${fonte ? `Fonte: <b>${esc(fonte)}</b>` : ''}${tk ? `<span class="pf-nd-tk">${tk}</span>` : ''}</p>` : ''}
        </div>
        <footer class="pf-nd-pe">
          <div class="pf-nd-passos">
            <button type="button" data-nd="-1" aria-label="Manchete anterior"${i <= 0 ? ' disabled' : ''}>${SETA_ESQ}</button>
            <span class="pf-nd-cont"><b>${i + 1}</b> / ${itens.length}</span>
            <button type="button" data-nd="1" aria-label="Próxima manchete"${i >= itens.length - 1 ? ' disabled' : ''}>${SETA_NT}</button>
          </div>
          ${href ? `<a class="pf-nd-abrir" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Abrir na fonte${FORA_NT}</a>` : ''}
        </footer>`;
      folha.querySelector('.pf-nd-rolo').scrollTop = 0;
    }
    const fechar = () => { if (dlg.open) dlg.close(); };

    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('.pf-nt-item');
      if (!b || !itens[b.dataset.i]) return;
      origem = b;
      mostrar(Number(b.dataset.i));
      if (!dlg.open) dlg.showModal();
      dlg.querySelector('.pf-nd-x')?.focus();
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) { fechar(); return; } // fora da folha: o fundo escurecido
      const b = e.target.closest('[data-nd]');
      if (!b) return;
      if (b.dataset.nd === 'fechar') fechar();
      else { const i = aberta + Number(b.dataset.nd); if (itens[i]) { mostrar(i); folha.querySelector(`[data-nd="${b.dataset.nd}"]:not([disabled])`)?.focus(); } }
    });
    // ← e → andam pelas manchetes; o carrossel do cartão não recebe essas teclas.
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.stopPropagation();
      if (e.target.closest?.('a, input, textarea')) return;
      const i = aberta + (e.key === 'ArrowRight' ? 1 : -1);
      if (itens[i]) { e.preventDefault(); mostrar(i); dlg.querySelector('.pf-nd-x')?.focus(); }
    });
    dlg.addEventListener('close', () => {
      const alvo = origem && origem.isConnected ? origem : lista.querySelector(`[data-i="${aberta}"]`);
      aberta = -1;
      alvo?.focus({ preventScroll: true });
    });
    // Na lista, as setas também não trocam o slide do carrossel.
    lista.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation(); });

    carregar();
    const t = setInterval(carregar, 60000);
    const aba = () => { if (!document.hidden && Date.now() - ultima > 60000) carregar(); };
    document.addEventListener('visibilitychange', aba);
    if (dd.aoSair) dd.aoSair(() => { clearInterval(t); document.removeEventListener('visibilitychange', aba); fechar(); });
  }

  function montarRecebidas() {
    const ancora = document.getElementById('posts');
    if (!ancora || document.getElementById('pf-recebidas')) return;
    const esc = dd.esc;
    ancora.insertAdjacentHTML('afterend', `<section class="secao card pf-recebidas" id="pf-recebidas"><div class="card-cab"><div><h3 class="card-titulo">Últimas notícias</h3><p class="card-sub">Da mais recente para a mais antiga, com o link para a fonte</p></div></div><div class="pf-nr-corpo"><p class="pf-nr-vazio">Carregando…</p></div></section>`);
    const corpo = document.querySelector('#pf-recebidas .pf-nr-corpo');
    fetch('/api/ultimas?acao=lista&n=100', { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (corpo.isConnected) corpo.innerHTML = recebidasHtml(j?.ok ? j.noticias : null, esc); });
  }

  // Recebe os ajudantes do app.js e as telas que já existem; devolve as que entram ou mudam.
  function paginas(ajudantes) {
    dd = ajudantes;
    previa();
    const V = ajudantes.VIEWS || {};
    const novas = { cursos: Cursos, comunidade: Comunidade, planos: Planos };
    // A página principal é o Mercado do Prisma (a home dele), com a estante de cursos e os planos novos.
    if (V['']) { const home = envolverMercado(V['']); Object.assign(novas, { '': home, mercado: home, inicio: home }); }
    if (V.noticias) { const n = V.noticias; novas.noticias = { ...n, montar: (...a) => { if (n.montar) n.montar(...a); montarRecebidas(); } }; }
    if (V.carteiras) { const c = V.carteiras; novas.carteiras = { ...c, html: (...a) => cartaDoMes() + c.html(...a) }; }
    return novas;
  }

  /* ================================================================== o relatório da empresa, direto */
  // Dono, 01/12/2026, sobre o cartão do relatório em PDF (research/relatorio-empresa.js): "tá extremamente poluído isso
  // aqui. é pra ser direto. Baixe um relatório de Tal empresa e pronto." e, depois, "pode dar mais ênfase, mas não precisa
  // ter tanta infomação. Digo, tamanho maior". Fica a capa, o nome da empresa e o botão, grandes, num cartão escuro; o
  // aviso de texto automático cabe numa linha. Sem o PDF, a seção é a do Prisma, como era.
  function relatorioDireto(d, { esc, dataBr }) {
    const url = `/historico/relatorios/${encodeURIComponent(d.prefixo)}.pdf`;
    const arquivo = `Relatório ${d.nome || d.ticker || d.prefixo}${d.trimestre ? ` ${d.trimestre}` : ''}.pdf`;
    const tam = d.pdf.kb ? (d.pdf.kb >= 1000 ? `${(d.pdf.kb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.pdf.kb} KB`) : '';
    const em = (d.pdf.em || d.geradoEm || '').slice(0, 10);
    return `<section id="s-relatorio" class="secao pf-re" style="margin-top:28px">
      <div class="card pf-re-card">
        <a class="pf-re-capa" href="${url}" target="_blank" rel="noopener" aria-label="Abrir o relatório em PDF"><span>THE LINK <i>/ RESEARCH</i></span><em>${esc(d.ticker || d.prefixo)}</em><b>${esc(d.nome || '')}</b><s></s></a>
        <div class="pf-re-txt"><span class="pf-re-rot">Relatório${d.trimestre ? ` · ${esc(d.trimestre)}` : ''}</span><b>${esc(d.nome || d.ticker || '')}</b>
          <span class="pf-re-meta">PDF${tam ? `, ${tam}` : ''} · feito com IA a partir da CVM e da B3${em ? `, em ${dataBr(em)}` : ''} · não é recomendação</span></div>
        <a class="btn btn-claro btn-g pf-re-baixar" href="${url}" download="${esc(arquivo)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>Baixar relatório</a>
      </div>
    </section>`;
  }
  if (window.PrismaRelatorio?.bloco) {
    const doPrisma = window.PrismaRelatorio.bloco;
    window.PrismaRelatorio.bloco = (d, x) => (d?.pdf ? relatorioDireto(d, x) : doPrisma(d, x));
  }

  window.PrismaPlataforma = { area, secoes, paginas };
})();
