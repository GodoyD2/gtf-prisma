/*
 * Plano de quem visita o site (funil de assinatura, 24/11/2026). Script comum, carregado depois do dados.js e
 * antes do app.js (e do pro-base.js no modo Trader): window.PrismaPlano.
 *
 * O que faz:
 *   - lê a configuração pública da cobrança (/api/assinatura?acao=config): ligada ou não, e os links de compra;
 *   - com a cobrança ligada (ou com o pacote público em modo vitrine), busca o LADO PAGO do pacote em
 *     /api/assinatura?acao=conteudo, com o token de quem está logado, e o encaixa no window.PRISMA: a
 *     recomendação e o alvo da equipe em cada empresa, a composição das carteiras recomendadas. Quem não tem
 *     o plano não recebe o dado: no navegador dele só existe "tem recomendação" (`guiaV`);
 *   - guarda a ORIGEM do clique em "Assinar" (página do papel, raio-X, carteiras...) e monta o link de compra
 *     da Guru com ela.
 *
 * Com a cobrança desligada e o pacote completo (o site de hoje), nada muda: uma leitura da configuração, nenhum
 * redesenho, e o "Ver como" segue mandando sozinho.
 *
 * Quando o plano ou o conteúdo chegam, dispara o evento `prisma:plano` na janela; quem desenha escuta e refaz.
 */
(function () {
  'use strict';
  const P = window.PRISMA || {};
  const CHAVE_SESSAO = 'prisma.site.meu-prisma.sessao';
  const CHAVE_LOGIN_TESTE = 'prisma.site.meu-prisma.login-teste';
  const CHAVE_ORIGEM = 'prisma.site.origem';
  const ORDEM = { essencial: 0, investidor: 1, pro: 2 };
  // De onde pode vir um clique em "Assinar". O que não está aqui vira "site".
  const ORIGENS = ['papel', 'raio-x', 'relatorio', 'carteiras', 'trader', 'guia', 'planos', 'conta', 'home', 'comparar', 'balancos'];

  const estado = {
    pronto: false,        // a configuração (e, se for o caso, o conteúdo) já chegou
    cobranca: false,      // a cobrança está ligada na Vercel
    vitrine: !!P.vitrine, // o pacote público veio sem o lado pago
    nivel: 'pro',         // o plano REAL de quem está na página; com a cobrança desligada, tudo liberado
    entrou: false,        // há sessão válida
    config: null,
    falha: false,         // a rota não respondeu: com vitrine, fica trancado
  };
  // Vitrine sem resposta ainda: ninguém tem nada até a rota dizer o contrário.
  if (estado.vitrine) estado.nivel = 'essencial';

  const ler = (k, onde) => { try { return (onde || localStorage).getItem(k); } catch (e) { return null; } };
  const gravar = (k, v, onde) => { try { (onde || localStorage).setItem(k, v); } catch (e) { /* sem armazenamento */ } };

  /* ------------------------------------------------------------ sessão (a da Minha Carteira) */
  const lerSessao = () => { try { return JSON.parse(ler(CHAVE_SESSAO) || 'null'); } catch (e) { return null; } };
  let cfgConta;
  async function configConta() {
    if (cfgConta !== undefined) return cfgConta;
    try {
      const r = await fetch(`/api/meu-prisma-config${ler(CHAVE_LOGIN_TESTE) === '1' ? '?teste=1' : ''}`);
      const j = r.ok ? await r.json() : {};
      cfgConta = j.url && j.anon ? j : null;
    } catch (e) { cfgConta = null; }
    return cfgConta;
  }
  /**
   * { token, id, email } de quem está logado, ou null. Na página do site quem cuida da sessão é a Minha Carteira
   * (window.MeuPrisma.token, um renovador só); no modo Trader, que não a carrega, a renovação é feita aqui e
   * gravada na mesma chave.
   */
  // Os scripts da página rodam em ordem; esperar o fim deles garante que a Minha Carteira já expôs o token.
  const paginaPronta = new Promise((ok) => { if (document.readyState !== 'loading') ok(); else document.addEventListener('DOMContentLoaded', ok, { once: true }); });
  async function sessao() {
    await paginaPronta;
    if (typeof window.MeuPrisma?.token === 'function') { try { return await window.MeuPrisma.token(); } catch (e) { return null; } }
    const s = lerSessao();
    if (!s?.access_token) return null;
    const de = (x) => ({ token: x.access_token, id: x.usuario?.id || null, email: x.usuario?.email || null });
    if (Date.now() < (s.expira || 0) - 60000) return de(s);
    const cfg = await configConta();
    if (!cfg || !s.refresh_token) return null;
    try {
      const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: cfg.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (!j?.access_token) return null;
      const nova = { access_token: j.access_token, refresh_token: j.refresh_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000, usuario: j.user?.id ? { id: j.user.id, email: j.user.email } : s.usuario };
      gravar(CHAVE_SESSAO, JSON.stringify(nova));
      return de(nova);
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------ o lado pago, encaixado no pacote */
  function encaixar(c) {
    if (c.guia && P.empresas) {
      for (const t of Object.keys(c.guia)) if (P.empresas[t]) P.empresas[t].guia = c.guia[t];
    }
    if (c.valor && P.empresas) {
      // A leitura do Sistema de valor volta para dentro do `v` de cada empresa.
      for (const t of Object.keys(c.valor)) { const e = P.empresas[t]; if (e && e.v) Object.assign(e.v, c.valor[t]); }
    }
    if (c.carteiras && Array.isArray(P.carteiras)) {
      for (const cart of P.carteiras) {
        const p = c.carteiras[cart.id];
        if (!p) continue;
        if (Array.isArray(p.composicao)) cart.composicao = p.composicao;
        if (cart.prov12 && Array.isArray(p.papeis)) cart.prov12.papeis = p.papeis;
      }
    }
  }
  const avisarMudanca = () => { try { window.dispatchEvent(new CustomEvent('prisma:plano', { detail: publico() })); } catch (e) { /* navegador sem CustomEvent */ } };

  async function carregar() {
    let cfg = null;
    try { const r = await fetch('/api/assinatura?acao=config'); cfg = r.ok ? await r.json() : null; } catch (e) { cfg = null; }
    estado.config = cfg;
    estado.cobranca = !!cfg?.cobranca;
    // Site de hoje: cobrança desligada e pacote completo. Nada a buscar, nada a redesenhar.
    if (!estado.cobranca && !estado.vitrine) { estado.nivel = 'pro'; estado.pronto = true; return publico(); }
    try {
      const s = await sessao();
      const r = await fetch('/api/assinatura?acao=conteudo', s ? { headers: { Authorization: `Bearer ${s.token}` } } : undefined);
      const c = r.ok ? await r.json() : null;
      if (!c) throw new Error('sem resposta');
      estado.cobranca = !!c.cobranca;
      estado.nivel = c.cobranca ? (c.nivel in ORDEM ? c.nivel : 'essencial') : 'pro';
      estado.entrou = !!c.entrou;
      encaixar(c);
    } catch (e) {
      // Sem a rota: com o pacote em vitrine não há o que mostrar; com o pacote completo e a cobrança ligada,
      // fica trancado (nunca libera na dúvida).
      estado.falha = true;
      estado.nivel = 'essencial';
    }
    estado.pronto = true;
    avisarMudanca();
    return publico();
  }

  /* ------------------------------------------------------------ origem do clique e link de compra */
  const origemValida = (o) => (ORIGENS.includes(o) ? o : 'site');
  function marcarOrigem(o, extra) {
    gravar(CHAVE_ORIGEM, JSON.stringify({ o: origemValida(o), x: String(extra || '').replace(/[^\w-]/g, '').slice(0, 24), em: Date.now() }), sessionStorage);
  }
  function origem() {
    try {
      const j = JSON.parse(ler(CHAVE_ORIGEM, sessionStorage) || 'null');
      // Vale por duas horas: depois disso a compra já não é daquele clique.
      return j && Date.now() - j.em < 2 * 3600 * 1000 ? j : null;
    } catch (e) { return null; }
  }
  /**
   * O link de compra da Guru para o plano e o período, com a origem do clique e, se houver, o id da conta.
   *   - `source` é o que a Guru devolve em last_transaction.source.source, que o api/_assinaturas.js usa para
   *     ligar a assinatura à conta (o `src` de lá). Por isso a origem NÃO vai nele.
   *   - a origem vai nos parâmetros de campanha (utm_source=prisma, utm_medium=site, utm_campaign=<origem>,
   *     utm_content=<papel ou carteira>), que a Guru guarda ao lado.
   * O nome exato dos parâmetros que a Guru aceita no link ainda precisa ser conferido num checkout real.
   */
  // O cupom que o servidor informa (o que está cadastrado na Guru), só se valer para o plano.
  const cupomDoPlano = (plano, codigo) => {
    const c = estado.config?.cupom;
    return c && c.plano === plano && c.codigo && c.codigo === codigo ? c : null;
  };
  function linkDeCompra(plano, periodo, conta, cupom) {
    const cfg = estado.config;
    const base = cfg?.checkoutPorPeriodo?.[plano]?.[periodo] || (periodo === 'mensal' ? cfg?.checkout?.[plano] : null);
    if (!base) return null;
    let u;
    try { u = new URL(base); } catch (e) { return null; }
    if (!/^https:$/.test(u.protocol)) return null;
    const o = origem();
    u.searchParams.set('utm_source', 'prisma');
    u.searchParams.set('utm_medium', 'site');
    u.searchParams.set('utm_campaign', o?.o || 'planos');
    if (o?.x) u.searchParams.set('utm_content', o.x);
    if (conta?.id && /^[0-9a-f-]{36}$/i.test(conta.id)) u.searchParams.set('source', conta.id);
    // O e-mail da conta já preenchido na compra, para a assinatura nascer com o mesmo e-mail (é por ele que o
    // servidor liga a compra à conta quando o `source` não volta). Só vai se o servidor informar o nome do
    // parâmetro (GURU_CHECKOUT_PARAMETRO_EMAIL), que ainda precisa ser conferido num checkout real da Guru.
    const pe = cfg?.emailParametro;
    if (pe && /^[a-z_]{2,24}$/i.test(pe) && conta?.email) u.searchParams.set(pe, conta.email);
    // Cupom resgatado na tela dos planos: só vai o código que o servidor informou para este plano. O nome do
    // parâmetro vem da configuração (GURU_CUPOM_PARAMETRO), porque o da Guru ainda não foi conferido num checkout real.
    const c = cupomDoPlano(plano, cupom);
    if (c) u.searchParams.set(/^[a-z_]{2,24}$/i.test(c.parametro || '') ? c.parametro : 'coupon', c.codigo);
    return u.toString();
  }

  /*
   * Login antes da compra (decisão do dono, 25/11/2026). Quem clica em assinar sem estar logado tem a compra
   * guardada por meia hora, entra na conta e é levado ao link da Guru logo depois do login (`aposLogin`, que a
   * Minha Carteira chama quando a sessão nasce). `aposSair` recarrega a página com a cobrança ligada, para o
   * lado pago que estava na memória ir embora junto com a sessão.
   */
  const CHAVE_COMPRA = 'prisma.site.compra-pendente';
  const loginDisponivel = async () => !!(await configConta());
  function guardarCompra(plano, periodo, cupom) { gravar(CHAVE_COMPRA, JSON.stringify({ plano, periodo, cupom: cupom || null, em: Date.now() }), sessionStorage); }
  function compraPendente() {
    try { const j = JSON.parse(ler(CHAVE_COMPRA, sessionStorage) || 'null'); return j && Date.now() - j.em < 30 * 60 * 1000 ? j : null; } catch (e) { return null; }
  }
  async function aposLogin() {
    conferirAdmin();
    await carregar();
    const c = compraPendente();
    try { sessionStorage.removeItem(CHAVE_COMPRA); } catch (e) { /* sem armazenamento */ }
    if (!c || !estado.cobranca) return false;
    const link = linkDeCompra(c.plano, c.periodo, await sessao(), c.cupom);
    if (link) { location.href = link; return true; }
    return false;
  }
  function aposSair() { conferirAdmin(); if (estado.cobranca || estado.vitrine) location.reload(); }

  /*
   * "Ver como" só para administrador (26/11/2026, pedido do dono): o servidor diz se a sessão deste navegador é de
   * um administrador do site (/api/assinatura?acao=admin-eu, sempre { admin } e nunca erro). Sem sessão nem se
   * pergunta. A resposta chega no evento `prisma:admin` ({ admin }), que o site e o modo Trader escutam; quem não
   * é administrador vê o site como ele é e não tem o "Ver como".
   */
  let admin = false;
  let conferindo = null;
  function conferirAdmin() {
    conferindo = (async () => {
      let a = false;
      try {
        const s = await sessao();
        if (s?.token) {
          const r = await fetch('/api/assinatura?acao=admin-eu', { headers: { Authorization: `Bearer ${s.token}` } });
          const j = r.ok ? await r.json().catch(() => null) : null;
          a = j?.admin === true;
        }
      } catch (e) { a = false; }
      admin = a;
      try { window.dispatchEvent(new CustomEvent('prisma:admin', { detail: { admin: a } })); } catch (e) { /* navegador sem CustomEvent */ }
      return a;
    })();
    return conferindo;
  }

  /*
   * Arquivos pagos de historico/ (balanços, aluguel e opções, bancos lá fora; 25/11/2026). A página lê o estático
   * como sempre; com a cobrança ligada ele vem marcado `vitrine` (a versão do visitante), e quem tem o plano
   * recebe o arquivo inteiro pela rota. Sem a marca, devolve o que veio: com a cobrança desligada nada muda.
   */
  async function completar(pasta, nome, j) {
    if (!j || !j.vitrine) return j;
    await pronto;
    if (publico().teto === 'gratuito') return j;
    try {
      const s = await sessao();
      const r = await fetch(`/api/assinatura?acao=arquivo&pasta=${encodeURIComponent(pasta)}&nome=${encodeURIComponent(nome)}`, s ? { headers: { Authorization: `Bearer ${s.token}` } } : undefined);
      const c = r.ok ? await r.json() : null;
      if (c && typeof c === 'object' && !c.erro) return c;
    } catch (e) { /* fica a vitrine */ }
    return j;
  }

  /** O modo do "Ver como" que corresponde ao plano real. */
  const modoDoNivel = (n) => (n === 'pro' ? 'pro' : n === 'investidor' ? 'investidor' : 'gratuito');
  function publico() {
    return { pronto: estado.pronto, cobranca: estado.cobranca, vitrine: estado.vitrine, nivel: estado.nivel, entrou: estado.entrou, falha: estado.falha, login: !!estado.config?.login, cupom: estado.config?.cupom || null, teto: estado.cobranca || estado.vitrine ? modoDoNivel(estado.nivel) : 'pro' };
  }

  const pronto = carregar();
  conferirAdmin();
  window.PrismaPlano = {
    pronto,                 // promessa: resolve quando o plano está decidido
    estado: publico,
    sessao,
    marcarOrigem,
    origem,
    linkDeCompra,
    loginDisponivel, guardarCompra, compraPendente, aposLogin, aposSair,
    completar,
    /** Conta de papéis com recomendação, para o raio-X de quem não tem o plano. Só números. */
    async raioX(papeis) {
      try {
        // Com a cobrança ligada a rota exige a conta e conta só a carteira guardada nela; a lista vale com ela desligada.
        const s = await sessao();
        const r = await fetch('/api/assinatura?acao=raiox', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.token}` } : {}) }, body: JSON.stringify({ papeis }) });
        return r.ok ? await r.json() : null;
      } catch (e) { return null; }
    },
    recarregar: carregar,
    /** Promessa com true se a sessão deste navegador é de administrador do site (o último resultado conferido). */
    ehAdmin: () => conferindo || Promise.resolve(admin),
  };
})();
