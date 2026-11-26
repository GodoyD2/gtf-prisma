/*
 * Conta do site público (cadastro e login, 26/11/2026). Script comum, carregado ANTES do meu-prisma.js e do
 * plano.js: window.PrismaConta. É o ponto único de entrada na conta:
 *   - entrar com o Google (PKCE, como já era na Minha Carteira) ou por e-mail, sem senha: o Supabase manda um
 *     e-mail com um link e um código; o link abre a sessão em qualquer aparelho e o código vale no aparelho em que
 *     a pessoa pediu. Recuperar o acesso é o mesmo caminho: não existe senha para esquecer;
 *   - aceite dos Termos de Uso e da Política de Privacidade, uma vez por versão, gravado na própria conta
 *     (user_metadata do Supabase: `termos` e `termos_em`). Sem o aceite a sessão não nasce;
 *   - o link do e-mail só abre a sessão direto no navegador que pediu aquele e-mail. Em qualquer outro, a tela
 *     pergunta "Entrar como fulano?": sem isso, um link montado com a sessão de outra pessoa logaria quem
 *     clicasse na conta dela, e a Minha Carteira subiria a carteira local para lá;
 *   - sair, a página da conta (e-mail e plano), as páginas de termos e privacidade e o botão do topo.
 *
 * A CHAVE: o login só existe para quem recebe a configuração do Supabase do público. Ela sai para todos por padrão
 * desde 26/11/2026 (o `login` de /api/assinatura?acao=config, que o plano.js já lê); MEUPRISMA_LOGIN_ABERTO=0 na
 * Vercel fecha, e aí só o navegador aberto uma vez com ?login=1 recebe. Sem ela: nenhum pedido novo, topo igual,
 * nenhuma rota nova ligada em lugar nenhum.
 *
 * A sessão continua na chave da Minha Carteira (prisma.site.meu-prisma.sessao), e quem a renova continua sendo
 * ela (window.MeuPrisma.token) ou o plano.js. Aqui ela só nasce e morre; cada mudança dispara `prisma:conta`.
 *
 * Sem import nem export: as contas puras ficam em PrismaConta.puro, para o teste (tests/conta-site.test.mjs).
 */
(function (raiz) {
  'use strict';
  const doc = raiz.document;
  const CHAVE = 'prisma.site.meu-prisma';
  const CHAVE_SESSAO = `${CHAVE}.sessao`;
  const CHAVE_PKCE = `${CHAVE}.pkce`;
  const CHAVE_LOGIN_TESTE = `${CHAVE}.login-teste`;
  const CHAVE_VOLTA = 'prisma.site.conta.volta';
  const CHAVE_ACEITE = 'prisma.site.conta.aceite';
  const CHAVE_PENDENTE = 'prisma.site.conta.pendente';
  const CHAVE_EMAIL = 'prisma.site.conta.email';
  const CHAVE_PEDIDO = 'prisma.site.conta.pedido';
  // O link do e-mail do Supabase vale uma hora por padrão; o pedido deste navegador vale o mesmo tempo.
  const PEDIDO_VALE_MS = 60 * 60 * 1000;
  // Versão dos Termos e da Política. Mudou o texto de um jeito que pede novo aceite: suba a versão.
  const TERMOS_VERSAO = '2026-11';
  const REENVIO_S = 60;

  /* ------------------------------------------------------------ contas puras */
  const texto = (v) => (typeof v === 'string' ? v.trim() : '');
  const emailValido = (e) => /^[^\s@<>"',;]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(texto(e)) && texto(e).length <= 254;
  const codigoValido = (c) => /^\d{6,8}$/.test(String(c || '').replace(/\s+/g, ''));
  const sessaoDe = (j, agora = Date.now()) => (j?.access_token ? {
    access_token: j.access_token, refresh_token: j.refresh_token || null,
    expira: agora + (Number(j.expires_in) || 3600) * 1000,
    usuario: { id: j.user?.id || null, email: j.user?.email || null },
  } : null);
  const aceitou = (usuario) => texto(usuario?.user_metadata?.termos) === TERMOS_VERSAO;
  /**
   * A volta do login. O Supabase devolve na raiz do site:
   *   - `?code=...` (Google, PKCE);
   *   - `#access_token=...&refresh_token=...` (link do e-mail);
   *   - `?error=...&error_code=...&error_description=...` ou o mesmo no fragmento (link vencido, acesso negado).
   * Devolve null quando o endereço não é uma volta de login. O fragmento de erro só conta com `error_code` ou
   * `error_description`, para uma rota do site nunca ser lida como erro.
   */
  function lerVolta(search, hash) {
    const q = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    const h = String(hash || '').replace(/^#/, '');
    const f = h && !h.startsWith('/') ? new URLSearchParams(h) : new URLSearchParams('');
    const erroDe = (p) => (p.get('error_code') || p.get('error_description') || (p === q && p.get('error')) ? { codigo: p.get('error_code') || p.get('error') || '', descricao: p.get('error_description') || '' } : null);
    if (f.get('access_token')) return { tokens: { access_token: f.get('access_token'), refresh_token: f.get('refresh_token') || null, expires_in: Number(f.get('expires_in')) || 3600 } };
    const erro = erroDe(f) || erroDe(q);
    if (erro) return { erro };
    if (q.get('code')) return { codigo: q.get('code') };
    return null;
  }
  /** A frase para a pessoa, a partir do erro do Supabase (corpo JSON de uma chamada ou a volta do link). */
  function mensagemDeErro(e, onde) {
    const codigo = texto(e?.error_code || e?.codigo || e?.code?.toString?.()).toLowerCase();
    const descricao = texto(e?.msg || e?.error_description || e?.descricao || e?.message).toLowerCase();
    const tem = (...ps) => ps.some((p) => codigo.includes(p) || descricao.includes(p));
    if (tem('otp_expired', 'expired', 'invalid or has expired')) return onde === 'codigo' ? 'Código incorreto ou vencido. Confira os números ou peça outro.' : 'O link venceu ou já foi usado. Peça um novo e-mail abaixo.';
    if (tem('email_not_confirmed', 'not confirmed')) return 'Este e-mail ainda não foi confirmado. Abra o link ou digite o código do e-mail que enviamos; se não achou, peça outro.';
    if (tem('over_email_send_rate_limit', 'over_request_rate_limit', 'rate limit', 'security purposes')) return 'Muitos pedidos em pouco tempo. Espere um minuto e tente de novo.';
    if (tem('email_address_not_authorized', 'not authorized')) return 'O envio de e-mail para este endereço não está liberado agora. Entre com o Google.';
    if (tem('email_address_invalid', 'invalid format', 'unable to validate email')) return 'Este e-mail não foi aceito. Confira o endereço.';
    if (tem('signup_disabled', 'signups not allowed')) return 'A criação de contas está fechada no momento.';
    if (tem('email_provider_disabled', 'otp_disabled', 'provider is not enabled', 'unsupported provider')) return onde === 'google' ? 'A entrada pelo Google não está disponível agora. Use o e-mail.' : 'A entrada por e-mail não está disponível agora. Use o Google.';
    if (tem('access_denied')) return 'A entrada foi cancelada. Tente de novo quando quiser.';
    if (tem('user_banned')) return 'Esta conta está bloqueada.';
    return onde === 'codigo' ? 'Não deu para conferir o código agora. Tente de novo.' : 'Não deu para concluir a entrada agora. Tente de novo.';
  }
  const iniciais = (email) => {
    const nome = texto(email).split('@')[0].replace(/[^a-zA-ZÀ-ÿ0-9.]+/g, '.');
    const partes = nome.split('.').filter(Boolean);
    return ((partes[0]?.[0] || '') + (partes[1]?.[0] || partes[0]?.[1] || '')).toUpperCase() || 'EU';
  };
  /** Só rota do próprio site serve de destino depois do login. */
  const voltaSegura = (h) => (/^#\/[\w\-/.,%]*$/.test(String(h || '')) && !/^#\/(entrar|conta\b)/.test(h) ? h : '#/minha-carteira');
  const NOME_DO_PLANO = { essencial: 'Conta grátis', investidor: 'Investidor', pro: 'Black' };
  /** O link do e-mail entra direto só se este navegador pediu aquele e-mail há pouco (`pedido` = { email, em }). */
  const pedidoConfere = (pedido, email, agora = Date.now()) => Boolean(pedido && texto(email) && texto(pedido.email).toLowerCase() === texto(email).toLowerCase() && agora - Number(pedido.em) >= 0 && agora - Number(pedido.em) < PEDIDO_VALE_MS);
  const puro = { TERMOS_VERSAO, emailValido, codigoValido, sessaoDe, aceitou, lerVolta, mensagemDeErro, iniciais, voltaSegura, pedidoConfere };

  if (!doc) { raiz.PrismaConta = { puro }; return; }

  /* ------------------------------------------------------------ armazenamento */
  const ler = (k, onde) => { try { return (onde || raiz.localStorage).getItem(k); } catch (e) { return null; } };
  const gravar = (k, v, onde) => { try { if (v == null) (onde || raiz.localStorage).removeItem(k); else (onde || raiz.localStorage).setItem(k, v); } catch (e) { /* sem armazenamento */ } };
  const lerJson = (k, onde) => { try { return JSON.parse(ler(k, onde) || 'null'); } catch (e) { return null; } };
  const SS = (() => { try { return raiz.sessionStorage; } catch (e) { return null; } })();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ------------------------------------------------------------ a volta do login, antes de o site escolher a rota */
  const estado = { ocupado: false, erro: null, aviso: null, pendente: null, email: null, enviadoEm: 0 };
  let retorno = null;
  let concluindo = null; // a conclusão da volta em curso (roda uma vez por volta)
  (() => {
    try {
      // ?login=1 liga o login em teste neste navegador; ?login=0 desliga (a Minha Carteira faz o mesmo).
      const ql = /[?&]login=([01])\b/.exec(raiz.location.search);
      if (ql) gravar(CHAVE_LOGIN_TESTE, ql[1] === '1' ? '1' : null);
      const v = lerVolta(raiz.location.search, raiz.location.hash);
      if (!v) return;
      const verificador = ler(CHAVE_PKCE, SS);
      // O código do Google só vale com o verificador deste navegador; erro na query, só se houve pedido daqui.
      if (v.codigo && !verificador) return;
      if (v.erro && !verificador && !/^#(error|error_code|error_description)=/.test(raiz.location.hash) && !/[#&]error_code=/.test(raiz.location.hash)) return;
      gravar(CHAVE_PKCE, null, SS);
      retorno = v.codigo ? { codigo: v.codigo, verificador } : v;
      raiz.history.replaceState(null, '', `${raiz.location.pathname}#/entrar`);
    } catch (e) { /* segue sem login */ }
  })();

  // A volta também pode chegar com o site já aberto na mesma aba (só o fragmento muda, sem recarregar). Este
  // ouvinte é registrado antes do roteador do site, então a rota já é #/entrar quando ele lê o endereço.
  raiz.addEventListener('hashchange', () => {
    try {
      if (raiz.location.hash.startsWith('#/') || raiz.location.hash.length < 2) return;
      const v = lerVolta('', raiz.location.hash);
      if (!v || v.codigo) return;
      retorno = v; concluindo = null;
      raiz.history.replaceState(null, '', `${raiz.location.pathname}${raiz.location.search}#/entrar`);
    } catch (e) { /* segue */ }
  });

  /* ------------------------------------------------------------ configuração (a chave) */
  let cfgP;
  function config() {
    if (cfgP) return cfgP;
    cfgP = (async () => {
      const teste = ler(CHAVE_LOGIN_TESTE) === '1';
      if (!teste) {
        // Sem o teste, só pede a configuração se o servidor disse que o login está aberto: nenhum pedido novo
        // com a chave desligada (o plano.js já lê /api/assinatura?acao=config em toda página).
        try { await raiz.PrismaPlano?.pronto; } catch (e) { /* segue */ }
        if (!raiz.PrismaPlano?.estado?.().login) return null;
      }
      try {
        const r = await raiz.fetch(`/api/meu-prisma-config${teste ? '?teste=1' : ''}`);
        const j = r.ok ? await r.json() : {};
        return j.url && j.anon ? j : null;
      } catch (e) { return null; }
    })();
    return cfgP;
  }
  const loginAberto = async () => !!(await config());

  /* ------------------------------------------------------------ Supabase (auth), por fetch */
  async function auth(cfg, caminho, { metodo = 'GET', corpo, token } = {}) {
    try {
      const r = await raiz.fetch(`${cfg.url}/auth/v1/${caminho}`, { method: metodo, headers: { apikey: cfg.anon, ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      const j = await r.json().catch(() => null);
      return { ok: r.ok, status: r.status, j };
    } catch (e) { return { ok: false, status: 0, j: null }; }
  }
  const voltaDoLogin = () => `${raiz.location.origin}${raiz.location.pathname}`;
  const b64url = (bytes) => raiz.btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  /* ------------------------------------------------------------ sessão */
  const sessaoGuardada = () => { const s = lerJson(CHAVE_SESSAO); return s?.access_token ? s : null; };
  const avisarMudanca = () => { try { raiz.dispatchEvent(new raiz.CustomEvent('prisma:conta', { detail: { entrou: !!sessaoGuardada() } })); } catch (e) { /* navegador sem CustomEvent */ } };
  /** { access_token, id, email } de quem está logado (renovada por quem cuida disso), ou null. */
  async function sessao() {
    try {
      const s = await raiz.PrismaPlano?.sessao?.();
      if (s?.token) return { access_token: s.token, id: s.id || null, email: s.email || null };
    } catch (e) { return null; }
    return null;
  }
  const aceiteLocal = () => { const a = lerJson(CHAVE_ACEITE); return a?.v === TERMOS_VERSAO ? a : null; };
  const marcarAceite = () => gravar(CHAVE_ACEITE, JSON.stringify({ v: TERMOS_VERSAO, em: new Date().toISOString() }));

  /** Grava o aceite na conta. Devolve true se ficou gravado. */
  async function gravarAceite(cfg, token) {
    const em = aceiteLocal()?.em || new Date().toISOString();
    const r = await auth(cfg, 'user', { metodo: 'PUT', token, corpo: { data: { termos: TERMOS_VERSAO, termos_em: em } } });
    return r.ok;
  }
  /**
   * A sessão que acabou de nascer (`s`, com o `usuario` completo do Supabase em `u`). Só vira a sessão do site
   * com os termos aceitos: aceitos nesta visita, grava na conta; sem aceite nenhum, fica pendente e a tela pede.
   */
  async function admitir(cfg, s, u, { confirmar = false } = {}) {
    if (!s?.access_token || !u?.id) { estado.erro = 'Não deu para concluir a entrada agora. Tente de novo.'; return false; }
    s.usuario = { id: u.id, email: u.email || null };
    const esperar = (extra) => { estado.pendente = { ...s, ...extra }; gravar(CHAVE_PENDENTE, JSON.stringify(estado.pendente), SS); return false; };
    // Link que este navegador não pediu: nada acontece sem o clique de quem está na tela.
    if (confirmar) return esperar({ confirmar: true, aceito: aceitou(u) });
    if (!aceitou(u)) {
      if (!aceiteLocal()) return esperar({ aceito: false });
      if (!(await gravarAceite(cfg, s.access_token))) { estado.erro = 'Não deu para registrar o aceite dos termos agora. Tente de novo.'; return esperar({ aceito: false }); }
    }
    // O aceite já está na conta: o deste navegador não fica valendo para a próxima pessoa que o usar.
    gravar(CHAVE_ACEITE, null); gravar(CHAVE_PEDIDO, null);
    delete s.confirmar; delete s.aceito;
    estado.pendente = null; gravar(CHAVE_PENDENTE, null, SS);
    estado.email = null; gravar(CHAVE_EMAIL, null, SS);
    gravar(CHAVE_SESSAO, JSON.stringify(s));
    avisarMudanca();
    pintarTopo();
    return true;
  }
  /** Depois de entrar: a compra que esperava o login continua; senão, volta para onde a pessoa estava. */
  async function seguir() {
    try { if (await raiz.PrismaPlano?.aposLogin?.()) return; } catch (e) { /* segue para a página */ }
    const volta = voltaSegura(ler(CHAVE_VOLTA, SS));
    gravar(CHAVE_VOLTA, null, SS);
    if (raiz.location.hash === volta) redesenhar(); else raiz.location.hash = volta;
  }

  /** Conclui a volta do login guardada no carregamento. Roda uma vez. */
  function concluirVolta() {
    if (concluindo) return concluindo;
    concluindo = (async () => {
      estado.pendente = lerJson(CHAVE_PENDENTE, SS);
      estado.email = ler(CHAVE_EMAIL, SS);
      if (!retorno) return;
      const v = retorno; retorno = null;
      estado.erro = null;
      if (v.erro) { estado.erro = mensagemDeErro(v.erro, 'link'); return; }
      estado.ocupado = true; redesenhar();
      const cfg = await config();
      let ok = false;
      if (!cfg) estado.erro = 'A entrada na conta não está disponível agora.';
      else if (v.codigo) {
        const r = await auth(cfg, 'token?grant_type=pkce', { metodo: 'POST', corpo: { auth_code: v.codigo, code_verifier: v.verificador } });
        if (r.ok) ok = await admitir(cfg, sessaoDe(r.j), r.j?.user); else estado.erro = mensagemDeErro(r.j, 'google');
      } else if (v.tokens) {
        const r = await auth(cfg, 'user', { token: v.tokens.access_token });
        if (r.ok) ok = await admitir(cfg, sessaoDe(v.tokens), r.j, { confirmar: !pedidoConfere(lerJson(CHAVE_PEDIDO), r.j?.email) }); else estado.erro = mensagemDeErro(r.j, 'link');
      }
      estado.ocupado = false;
      if (ok) await seguir(); else redesenhar();
    })();
    return concluindo;
  }

  /* ------------------------------------------------------------ ações */
  async function entrarComGoogle() {
    const cfg = await config();
    if (!cfg) return;
    marcarAceite();
    const verificador = b64url(raiz.crypto.getRandomValues(new Uint8Array(32)));
    const desafio = b64url(await raiz.crypto.subtle.digest('SHA-256', new raiz.TextEncoder().encode(verificador)));
    gravar(CHAVE_PKCE, verificador, SS);
    raiz.location.href = `${cfg.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(voltaDoLogin())}&code_challenge=${encodeURIComponent(desafio)}&code_challenge_method=s256`;
  }
  async function enviarEmail(email) {
    const cfg = await config();
    if (!cfg) return;
    email = texto(email).toLowerCase();
    if (!emailValido(email)) { estado.erro = 'Confira o e-mail: o endereço não parece completo.'; redesenhar(); return; }
    marcarAceite();
    estado.ocupado = true; estado.erro = null; estado.aviso = null; redesenhar();
    // Sem code_challenge de propósito: o link do e-mail abre em outra aba ou em outro aparelho, onde o
    // verificador do PKCE não existe. O link devolve a sessão no fragmento e o código vale por /verify.
    const r = await auth(cfg, `otp?redirect_to=${encodeURIComponent(voltaDoLogin())}`, { metodo: 'POST', corpo: { email, create_user: true, data: { termos: TERMOS_VERSAO, termos_em: aceiteLocal()?.em || new Date().toISOString() } } });
    estado.ocupado = false;
    if (r.ok) { estado.email = email; estado.enviadoEm = Date.now(); gravar(CHAVE_EMAIL, email, SS); gravar(CHAVE_PEDIDO, JSON.stringify({ email, em: Date.now() })); estado.aviso = null; } else estado.erro = r.status ? mensagemDeErro(r.j, 'email') : 'Sem resposta do servidor. Confira a internet e tente de novo.';
    redesenhar();
  }
  async function conferirCodigo(codigo) {
    const cfg = await config();
    if (!cfg || !estado.email) return;
    codigo = String(codigo || '').replace(/\s+/g, '');
    if (!codigoValido(codigo)) { estado.erro = 'Digite o código de números que chegou no e-mail.'; redesenhar(); return; }
    estado.ocupado = true; estado.erro = null; redesenhar();
    const r = await auth(cfg, 'verify', { metodo: 'POST', corpo: { type: 'email', email: estado.email, token: codigo } });
    let ok = false;
    if (r.ok) ok = await admitir(cfg, sessaoDe(r.j), r.j?.user); else estado.erro = r.status ? mensagemDeErro(r.j, 'codigo') : 'Sem resposta do servidor. Confira a internet e tente de novo.';
    estado.ocupado = false;
    if (ok) await seguir(); else redesenhar();
  }
  async function aceitarPendente() {
    const cfg = await config();
    const s = estado.pendente;
    if (!cfg || !s) return;
    // O clique nesta tela é a confirmação; a caixa de aceite só aparece para quem ainda não aceitou.
    if (!s.aceito) marcarAceite();
    estado.ocupado = true; estado.erro = null; redesenhar();
    const r = await auth(cfg, 'user', { token: s.access_token });
    const ok = r.ok ? await admitir(cfg, s, r.j) : (estado.erro = 'A entrada venceu. Entre de novo.', estado.pendente = null, gravar(CHAVE_PENDENTE, null, SS), false);
    estado.ocupado = false;
    if (ok) await seguir(); else redesenhar();
  }
  function desistirPendente() { estado.pendente = null; gravar(CHAVE_PENDENTE, null, SS); estado.erro = null; redesenhar(); }
  async function sair() {
    const s = sessaoGuardada();
    const cfg = await config();
    gravar(CHAVE_SESSAO, null); gravar(CHAVE_ACEITE, null); gravar(CHAVE_PEDIDO, null);
    avisarMudanca();
    pintarTopo();
    // Encerra a sessão também no servidor (o token de renovação deixa de valer). Não respondeu: já saiu daqui.
    if (cfg && s?.access_token) auth(cfg, 'logout?scope=local', { metodo: 'POST', token: s.access_token });
    try { raiz.PrismaPlano?.aposSair?.(); } catch (e) { /* segue */ }
  }
  /** Leva à tela de entrada, lembrando de onde a pessoa veio. */
  function entrar() {
    const h = raiz.location.hash;
    if (!/^#\/entrar/.test(h)) gravar(CHAVE_VOLTA, voltaSegura(h), SS);
    raiz.location.hash = '#/entrar';
  }

  /* ------------------------------------------------------------ o topo */
  let topoLigado = false;
  async function pintarTopo() {
    const cfg = await config();
    if (!cfg) return; // chave desligada: o topo fica como sempre foi
    const s = sessaoGuardada();
    doc.body.classList.add('com-login');
    doc.body.classList.toggle('logado', !!s);
    const link = doc.querySelector('.topo-entrar');
    if (link) { link.removeAttribute('data-assinar'); link.setAttribute('href', '#/entrar'); link.textContent = 'Entrar'; }
    const selo = doc.getElementById('conta');
    if (selo) {
      selo.textContent = s ? iniciais(s.usuario?.email) : '';
      selo.title = s ? `Sua conta: ${s.usuario?.email || ''}` : 'Sua conta';
      selo.setAttribute('role', 'link'); selo.tabIndex = 0;
    }
    const nav = doc.getElementById('nav-movel');
    if (nav) {
      let a = nav.querySelector('[data-rota="conta"]');
      if (!a) { a = doc.createElement('a'); a.dataset.rota = 'conta'; nav.appendChild(a); }
      a.href = s ? '#/conta' : '#/entrar'; a.textContent = s ? 'Conta' : 'Entrar';
    }
    if (topoLigado) return;
    topoLigado = true;
    const abrirConta = () => { raiz.location.hash = '#/conta'; };
    selo?.addEventListener('click', abrirConta);
    selo?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirConta(); } });
    // Clique em "Entrar" (topo ou menu do celular): guarda de onde a pessoa veio.
    doc.addEventListener('click', (ev) => { const a = ev.target.closest?.('a[href="#/entrar"]'); if (a) { ev.preventDefault(); entrar(); } }, true);
    raiz.addEventListener('prisma:conta', () => pintarTopo());
    // Outra aba entrou ou saiu.
    raiz.addEventListener('storage', (ev) => { if (ev.key === CHAVE_SESSAO) { pintarTopo(); avisarMudanca(); } });
  }

  /* ------------------------------------------------------------ telas */
  let redesenhar = () => {};
  const emRevisao = '<p class="ct-revisao">Texto-base em revisão jurídica. Vale a versão publicada depois da revisão.</p>';
  // Nunca vem marcada: o aceite é de quem está na tela agora.
  const caixaAceite = () => `<label class="ct-aceite"><input type="checkbox" id="ct-aceite"><span>Li e aceito os <a href="#/termos" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="#/privacidade" target="_blank" rel="noopener">Política de Privacidade</a>.</span></label>`;
  const recado = () => `${estado.erro ? `<p class="ct-erro" role="alert">${esc(estado.erro)}</p>` : ''}${estado.aviso ? `<p class="ct-aviso" role="status">${esc(estado.aviso)}</p>` : ''}`;
  const IC_GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

  function entrarHtml(cfg) {
    const compra = (() => { try { return raiz.PrismaPlano?.compraPendente?.(); } catch (e) { return null; } })();
    const cab = (t, s) => `<div class="ct-cab"><h1 class="ct-titulo">${t}</h1>${s ? `<p class="ct-sub">${s}</p>` : ''}</div>`;
    if (cfg === undefined || estado.ocupado && !estado.email && !estado.pendente) return `<div class="card ct-cartao">${cab('Um instante', 'Conferindo a sua conta.')}</div>`;
    if (!cfg) return `<div class="card ct-cartao">${cab('A conta abre em breve', 'O cadastro ainda não está aberto. Por enquanto o site está liberado, sem conta.')}<p><a class="btn" href="#/">Voltar ao site</a></p></div>`;
    const s = sessaoGuardada();
    if (s) return `<div class="card ct-cartao">${cab('Você já entrou', `Conectado como <b>${esc(s.usuario?.email || 'sua conta')}</b>.`)}<p class="ct-bts"><a class="btn btn-cobalto" href="#/minha-carteira">Minha Carteira</a><a class="btn" href="#/conta">Minha conta</a></p></div>`;
    if (estado.pendente) {
      const p = estado.pendente; const quem = `<b>${esc(p.usuario?.email || 'seu e-mail')}</b>`;
      const topo = p.confirmar
        ? cab(`Entrar como ${esc(p.usuario?.email || 'esta conta')}?`, `Este link abre a conta de ${quem} neste aparelho. Continue só se foi você quem pediu o e-mail de acesso.`)
        : cab('Falta um passo', `Para concluir a conta de ${quem}, leia e aceite os termos.`);
      return `<div class="card ct-cartao">${topo}${recado()}
        ${p.aceito ? '' : caixaAceite()}
        <p class="ct-bts"><button type="button" class="btn btn-cobalto btn-g" data-ct="aceitar" ${estado.ocupado ? 'disabled' : ''}>${p.confirmar ? 'Entrar' : 'Aceitar e continuar'}</button><button type="button" class="btn btn-g" data-ct="desistir">Cancelar</button></p></div>`;
    }
    if (estado.email) {
      const falta = Math.max(0, REENVIO_S - Math.floor((Date.now() - estado.enviadoEm) / 1000));
      return `<div class="card ct-cartao">${cab('Confira o seu e-mail', `Enviamos uma mensagem para <b>${esc(estado.email)}</b> com um link e um código.`)}${recado()}
        <ol class="ct-passos"><li>Abra o link do e-mail, em qualquer aparelho; ou</li><li>digite aqui o código que veio na mensagem.</li></ol>
        <form class="ct-form" data-ct-form="codigo" novalidate>
          <label class="ct-rot" for="ct-codigo">Código do e-mail</label>
          <input class="campo ct-campo ct-codigo" id="ct-codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="000000" ${estado.ocupado ? 'disabled' : ''}>
          <button type="submit" class="btn btn-cobalto btn-g" ${estado.ocupado ? 'disabled' : ''}>${estado.ocupado ? 'Conferindo' : 'Entrar'}</button>
        </form>
        <p class="ct-nota">Não chegou? Olhe a caixa de spam. <button type="button" class="ct-link" data-ct="reenviar" ${falta ? 'disabled' : ''}>${falta ? `Enviar de novo em ${falta} s` : 'Enviar de novo'}</button> · <button type="button" class="ct-link" data-ct="outro">Usar outro e-mail</button></p></div>`;
    }
    return `<div class="card ct-cartao">${cab(compra ? 'Entre para continuar a assinatura' : 'Entrar ou criar conta', compra ? 'A assinatura fica ligada à sua conta. Depois de entrar, a compra continua sozinha.' : 'A conta é grátis. Com ela a sua carteira fica guardada e aparece no celular e no computador.')}${recado()}
      ${caixaAceite()}
      <button type="button" class="btn btn-g ct-google" data-ct="google">${IC_GOOGLE}<span>Continuar com Google</span></button>
      <div class="ct-ou"><span>ou por e-mail</span></div>
      <form class="ct-form" data-ct-form="email" novalidate>
        <label class="ct-rot" for="ct-email">Seu e-mail</label>
        <input class="campo ct-campo" id="ct-email" type="email" autocomplete="email" inputmode="email" placeholder="voce@exemplo.com" ${estado.ocupado ? 'disabled' : ''}>
        <button type="submit" class="btn btn-cobalto btn-g" ${estado.ocupado ? 'disabled' : ''}>${estado.ocupado ? 'Enviando' : 'Enviar código de acesso'}</button>
      </form>
      <p class="ct-nota">Não existe senha. Você entra pelo Google ou pelo código que mandamos ao seu e-mail, e é assim também que recupera o acesso. Quem já tem conta entra do mesmo jeito.</p></div>`;
  }

  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  function contaHtml(d) {
    const s = sessaoGuardada();
    if (!s) return '';
    const pl = (() => { try { return raiz.PrismaPlano?.estado?.(); } catch (e) { return null; } })();
    let plano;
    if (!pl?.cobranca) plano = '<p class="ct-plano"><b>Conta grátis</b></p><p class="ct-nota">As assinaturas ainda não abriram. Por enquanto o acesso ao site está liberado.</p>';
    else if (d === undefined) plano = '<p class="ct-nota">Consultando a sua assinatura.</p>';
    else if (!d) plano = '<p class="ct-erro">Não deu para consultar a assinatura agora. Recarregue a página em instantes.</p>';
    else {
      const ativas = (d.assinaturas || []).filter((a) => a.acesso);
      const linhas = ativas.map((a) => `<li><b>${esc(NOME_DO_PLANO[a.plano] || a.plano)}</b>${a.ate ? ` · ${a.cancelaNoFim ? 'acesso até' : 'renova em'} ${dataBr(a.ate)}` : ''}${a.cancelaNoFim ? ' · cancelada, sem renovação' : ''}</li>`).join('');
      plano = `<p class="ct-plano"><b>${esc(NOME_DO_PLANO[d.nivel] || 'Conta grátis')}</b></p>${linhas ? `<ul class="ct-lista">${linhas}</ul>` : '<p class="ct-nota">Nenhuma assinatura ativa neste e-mail. Se você comprou com outro e-mail, entre com ele.</p>'}
        <p class="ct-bts">${ativas.length && d.portal ? `<a class="btn" href="${esc(d.portal)}" target="_blank" rel="noopener">Gerenciar assinatura</a>` : ''}<a class="btn ${ativas.length ? '' : 'btn-cobalto'}" href="#/planos">${ativas.length ? 'Ver os planos' : 'Assinar'}</a></p>`;
    }
    return `<div class="card ct-cartao ct-largo"><div class="ct-cab"><h1 class="ct-titulo">Minha conta</h1></div>
      <dl class="ct-dados"><dt>E-mail</dt><dd>${esc(s.usuario?.email || '')}</dd></dl>
      <h2 class="ct-h2">Plano</h2>${plano}
      <h2 class="ct-h2">Seus dados</h2>
      <p class="ct-nota">A conta guarda o seu e-mail e a carteira que você montar na Minha Carteira. Veja os <a href="#/termos">Termos de Uso</a> e a <a href="#/privacidade">Política de Privacidade</a>, que explica como pedir a exclusão da conta e dos dados.</p>
      <p class="ct-bts"><a class="btn" href="#/minha-carteira">Minha Carteira</a><a class="btn btn-cobalto" href="#/admin" data-so-admin>Painel de usuários</a><button type="button" class="btn" data-ct="sair">Sair</button></p></div>`;
  }

  const TERMOS = `<h1 class="ct-titulo">Termos de Uso</h1>${emRevisao}
    <p class="ct-nota">Versão ${TERMOS_VERSAO}.</p>
    <h2>1. O que é o Prisma</h2><p>O Prisma é a plataforma de research da The Link Research: dados de mercado, indicadores, textos e, para assinantes, as recomendações e carteiras preparadas pela equipe de análise.</p>
    <h2>2. Conta</h2><p>A conta é pessoal e gratuita. Você entra com a sua conta do Google ou com um código enviado ao seu e-mail; não há senha. Você responde pelo uso feito com o seu acesso e deve manter o e-mail em dia.</p>
    <h2>3. Conteúdo e limites</h2><p>O conteúdo tem caráter informativo. Não é oferta nem recomendação individual de investimento, e não considera os objetivos, a situação financeira ou as necessidades de cada pessoa. Rentabilidade passada não garante resultado futuro. As decisões de investimento são suas.</p>
    <h2>4. Minha Carteira</h2><p>Os lançamentos, importações e cálculos da Minha Carteira dependem do que você informa e de dados públicos de mercado. São estimativas para acompanhamento, e não substituem o extrato da corretora, o informe de rendimentos nem a orientação de um contador.</p>
    <h2>5. Assinaturas</h2><p>Os planos pagos, quando abertos, são cobrados pela plataforma de pagamentos indicada na compra, que informa preço, período, renovação e cancelamento. O acesso de assinante vale para a conta que fez a compra e não pode ser compartilhado. Vale a garantia informada na página dos planos.</p>
    <h2>6. Uso permitido</h2><p>Você pode usar o conteúdo para fins pessoais. Não é permitido revender, redistribuir ou reproduzir em massa o conteúdo, nem acessar o site por meios automatizados que prejudiquem o serviço.</p>
    <h2>7. Disponibilidade</h2><p>O site depende de fontes de terceiros (bolsa, órgãos reguladores, provedores de dados) e pode ficar indisponível ou mostrar dado atrasado. Cada número traz a data e a fonte.</p>
    <h2>8. Mudanças</h2><p>Estes termos podem mudar. Quando a mudança pedir novo aceite, ele será solicitado na próxima entrada.</p>
    <h2>9. Contato e foro</h2><p>[A DEFINIR PELO JURÍDICO: razão social, CNPJ, endereço, canal de atendimento e foro.]</p>`;
  const PRIVACIDADE = `<h1 class="ct-titulo">Política de Privacidade</h1>${emRevisao}
    <p class="ct-nota">Versão ${TERMOS_VERSAO}. Tratamento de dados conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
    <h2>1. Quem trata os dados</h2><p>[A DEFINIR PELO JURÍDICO: controlador (razão social e CNPJ) e encarregado de dados, com o canal de contato.]</p>
    <h2>2. Dados que guardamos</h2><ul>
      <li><b>Cadastro:</b> o seu e-mail e, se você entra pelo Google, o identificador da conta, o nome e a foto que o Google informa.</li>
      <li><b>Minha Carteira:</b> os lançamentos, as metas e as aplicações que você registra. Arquivos importados são lidos no seu navegador; só o resultado que você confirma é guardado.</li>
      <li><b>Assinatura:</b> o plano, a situação e as datas, recebidos da plataforma de pagamentos. Não recebemos nem guardamos o número do cartão.</li>
      <li><b>Aceite:</b> a versão destes documentos que você aceitou e a data.</li>
      <li><b>No seu navegador:</b> preferências como tema, papéis seguidos e a sessão. Não usamos cookies de publicidade.</li></ul>
    <h2>3. Para que usamos</h2><p>Para criar e manter a sua conta, guardar e mostrar a sua carteira em qualquer aparelho, liberar o conteúdo do seu plano e cumprir obrigações legais. As bases legais são a execução do contrato, o cumprimento de obrigação legal e, quando for o caso, o seu consentimento.</p>
    <h2>4. Com quem compartilhamos</h2><p>Com os operadores que fazem o serviço funcionar: hospedagem do site, banco de dados e autenticação, login do Google e plataforma de pagamentos. [A DEFINIR PELO JURÍDICO: lista nominal dos operadores e transferência internacional.] Não vendemos dados pessoais.</p>
    <h2>5. Por quanto tempo</h2><p>Enquanto a conta existir. Depois da exclusão, só fica o que a lei mandar guardar, pelo prazo que ela mandar.</p>
    <h2>6. Seus direitos</h2><p>Você pode pedir confirmação do tratamento, acesso, correção, portabilidade, anonimização, eliminação dos dados e a revogação do consentimento. A Minha Carteira tem cópia em arquivo, que você baixa quando quiser. Para excluir a conta e os dados ou exercer os demais direitos, use o canal: [A DEFINIR PELO JURÍDICO: e-mail do encarregado].</p>
    <h2>7. Segurança</h2><p>A carteira de cada pessoa fica numa linha própria do banco de dados, que só a própria conta lê e altera. O acesso é feito por conexão cifrada.</p>
    <h2>8. Mudanças</h2><p>Esta política pode mudar. A versão e a data ficam no topo da página.</p>`;

  /** As páginas, no formato do roteador do site: { html, montar, titulo }. */
  function pagina({ $, aoSair, avisar } = {}) {
    const moldura = (dentro, classe) => `<div class="wrap ct ${classe || ''}">${dentro}</div>`;
    let cfgAtual; let dadosDaConta; let relogio = null;
    const pintar = (sel, html) => { const el = doc.querySelector(sel); if (el) el.innerHTML = html; };
    const Entrar = {
      titulo: () => 'Entrar',
      html: () => moldura(`<div id="ct-entrar">${entrarHtml(cfgAtual)}</div>`, 'ct-centro'),
      montar() {
        const foco = () => { const c = doc.querySelector('#ct-codigo, #ct-email'); if (c && !estado.ocupado) { try { c.focus({ preventScroll: true }); } catch (e) { /* sem foco */ } } };
        redesenhar = () => {
          // O que a pessoa já digitou no e-mail não se perde num redesenho.
          const digitado = doc.querySelector('#ct-email')?.value;
          const marcada = doc.querySelector('#ct-aceite')?.checked;
          pintar('#ct-entrar', entrarHtml(cfgAtual));
          const campo = doc.querySelector('#ct-email'); if (campo && digitado) campo.value = digitado;
          const cx = doc.querySelector('#ct-aceite'); if (cx && marcada) cx.checked = true;
          foco();
        };
        config().then(async (cfg) => { cfgAtual = cfg; redesenhar(); await concluirVolta(); redesenhar(); });
        // O contador do "Enviar de novo" anda sozinho.
        relogio = raiz.setInterval(() => { const b = doc.querySelector('[data-ct="reenviar"]'); if (b && estado.email) { const falta = Math.max(0, REENVIO_S - Math.floor((Date.now() - estado.enviadoEm) / 1000)); b.disabled = falta > 0; b.textContent = falta ? `Enviar de novo em ${falta} s` : 'Enviar de novo'; } }, 1000);
        const raizEl = doc.querySelector('#ct-entrar');
        const exigirAceite = () => { const cx = doc.querySelector('#ct-aceite'); if (!cx || cx.checked) return true; estado.erro = 'Marque que leu e aceita os Termos de Uso e a Política de Privacidade.'; redesenhar(); return false; };
        const clique = (ev) => {
          const b = ev.target.closest('[data-ct]');
          if (!b || b.disabled) return;
          const q = b.dataset.ct;
          if (q === 'google') { if (exigirAceite()) { estado.erro = null; entrarComGoogle(); } }
          else if (q === 'aceitar') { if (exigirAceite()) aceitarPendente(); }
          else if (q === 'desistir') desistirPendente();
          else if (q === 'reenviar') enviarEmail(estado.email);
          else if (q === 'outro') { estado.email = null; estado.erro = null; gravar(CHAVE_EMAIL, null, SS); redesenhar(); }
        };
        const envio = (ev) => {
          const f = ev.target.closest('[data-ct-form]');
          if (!f) return;
          ev.preventDefault();
          if (f.dataset.ctForm === 'email') { if (exigirAceite()) enviarEmail(doc.querySelector('#ct-email')?.value); } else conferirCodigo(doc.querySelector('#ct-codigo')?.value);
        };
        raizEl?.addEventListener('click', clique);
        raizEl?.addEventListener('submit', envio);
        aoSair?.(() => { raiz.clearInterval(relogio); redesenhar = () => {}; });
      },
    };
    const Conta = {
      titulo: () => 'Minha conta',
      html: () => moldura(`<div id="ct-conta">${contaHtml(dadosDaConta) || '<div class="card ct-cartao"><div class="ct-cab"><h1 class="ct-titulo">Um instante</h1></div></div>'}</div>`, 'ct-centro'),
      montar() {
        let vivo = true;
        aoSair?.(() => { vivo = false; redesenhar = () => {}; });
        redesenhar = () => { if (vivo) pintar('#ct-conta', contaHtml(dadosDaConta)); };
        (async () => {
          const s = await sessao();
          if (!vivo) return;
          if (!s) { entrar(); return; }
          redesenhar();
          let pl = null; try { pl = await raiz.PrismaPlano?.pronto; } catch (e) { pl = null; }
          if (!pl?.cobranca) return;
          try { const r = await raiz.fetch('/api/assinatura', { headers: { Authorization: `Bearer ${s.access_token}` } }); dadosDaConta = r.ok ? await r.json() : null; } catch (e) { dadosDaConta = null; }
          redesenhar();
        })();
        doc.querySelector('#ct-conta')?.addEventListener('click', async (ev) => {
          if (!ev.target.closest('[data-ct="sair"]')) return;
          dadosDaConta = undefined;
          await sair();
          avisar?.('Você saiu da conta.');
          raiz.location.hash = '#/';
        });
      },
    };
    const texto_ = (titulo, html) => ({ titulo: () => titulo, html: () => moldura(`<article class="card ct-texto">${html}</article>`), montar() {} });
    return { Entrar, Conta, Termos: texto_('Termos de Uso', TERMOS), Privacidade: texto_('Política de Privacidade', PRIVACIDADE) };
  }

  raiz.PrismaConta = { puro, config, loginAberto, sessao, entrar, sair, pagina, pintarTopo };
  // O topo só muda com a chave ligada; a volta de um login é concluída em qualquer página em que o site abrir.
  const iniciar = () => { pintarTopo(); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', iniciar, { once: true }); else iniciar();
})(typeof window !== 'undefined' ? window : globalThis);
