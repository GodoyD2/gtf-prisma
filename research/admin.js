/*
 * Painel de usuários do site (#/admin, desde 26/11/2026): quem tem conta, quem tem acesso e por quê (assinatura da
 * Guru ou cortesia dada aqui), e as ações de dar acesso, encerrar cortesia, bloquear assinatura e cuidar dos
 * administradores. Só aparece para quem o servidor reconhece como administrador (api/_admin-site.js); a trava é do
 * servidor, a tela só desenha o que ele devolve. Script comum: window.PrismaAdmin, registrado no app.js.
 */
(function () {
  const NOME_PLANO = { essencial: 'Sem plano', investidor: 'Investidor', pro: 'Black' };
  const STATUS = {
    active: 'Ativa', trial: 'Em teste', pastdue: 'Pagamento atrasado', canceled: 'Cancelada', expired: 'Expirada',
    inactive: 'Não paga', started: 'Iniciada', cortesia: 'Cortesia', revogada: 'Encerrada',
  };
  const FILTROS = [['todos', 'Todos'], ['acesso', 'Com acesso'], ['investidor', 'Investidor'], ['pro', 'Black'], ['cortesia', 'Cortesia'], ['sem', 'Sem acesso']];

  function pagina({ $, $$, esc, aoSair }) {
    const dataHora = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    };
    const data = (iso) => (iso ? dataHora(iso).slice(0, 10) : '—');
    const st = { dados: null, filtro: 'todos', busca: '', sessao: null, form: null };
    let vivo = true;

    async function chamar(acao, corpo) {
      const s = await window.PrismaPlano?.sessao?.();
      if (!s?.token) throw Object.assign(new Error('Entre na sua conta para abrir o painel.'), { status: 401 });
      const r = await fetch(`/api/assinatura?acao=${acao}`, corpo
        ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.token}` }, body: JSON.stringify(corpo) }
        : { headers: { Authorization: `Bearer ${s.token}` } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.erro || `Erro ${r.status}`), { status: r.status });
      return j;
    }

    const aviso = (t, erro) => {
      const el = $('#adm-aviso');
      if (!el) return;
      el.textContent = t || '';
      el.classList.toggle('erro', Boolean(erro));
    };

    function origemDe(u) {
      const ativas = u.assinaturas.filter((a) => a.acesso);
      if (!ativas.length) return u.assinaturas.some((a) => a.bloqueada) ? 'Bloqueada' : '—';
      return [...new Set(ativas.map((a) => (a.origem === 'manual' ? 'Cortesia' : 'Guru')))].join(' e ');
    }
    function validade(u) {
      const ativas = u.assinaturas.filter((a) => a.acesso);
      if (!ativas.length) return '—';
      if (ativas.some((a) => !a.ate)) return 'Sem prazo';
      return data(ativas.map((a) => a.ate).sort().pop());
    }
    function passa(u) {
      const b = st.busca.trim().toLowerCase();
      if (b && !u.email.includes(b)) return false;
      const f = st.filtro;
      if (f === 'acesso') return u.nivel !== 'essencial';
      if (f === 'sem') return u.nivel === 'essencial';
      if (f === 'investidor' || f === 'pro') return u.nivel === f;
      if (f === 'cortesia') return u.assinaturas.some((a) => a.acesso && a.origem === 'manual');
      return true;
    }

    function linhaAssinatura(a) {
      const estado = a.bloqueada ? 'Bloqueada' : a.estornada ? 'Estornada' : (STATUS[a.status] || a.status);
      const ate = a.ate ? `${a.acesso ? 'até' : 'em'} ${data(a.ate)}` : (a.acesso ? 'sem prazo' : '');
      const botao = a.origem === 'manual'
        ? (a.acesso ? `<button class="adm-mini" data-encerrar="${esc(a.guruId)}">Encerrar</button>` : '')
        : `<button class="adm-mini" data-bloquear="${esc(a.guruId)}" data-valor="${a.bloqueada ? '0' : '1'}">${a.bloqueada ? 'Desbloquear' : 'Bloquear'}</button>`;
      const nota = [a.nota, a.por && a.origem === 'manual' ? `por ${a.por}` : ''].filter(Boolean).join(' · ');
      return `<li class="${a.acesso ? 'on' : ''}"><span class="adm-pl">${esc(NOME_PLANO[a.plano] || a.plano)}</span>
        <span>${a.origem === 'manual' ? 'Cortesia' : `Guru${a.produto ? ` · ${esc(a.produto)}` : ''}`}</span>
        <span>${esc(estado)}${ate ? ` ${ate}` : ''}${a.cancelaNoFim && a.acesso ? ' · cancela no fim do ciclo' : ''}</span>
        ${nota ? `<span class="mudo">${esc(nota)}</span>` : ''}${botao}</li>`;
    }

    function desenharTabela() {
      const el = $('#adm-lista');
      if (!el || !st.dados) return;
      const lista = st.dados.usuarios.filter(passa);
      $('#adm-cont').textContent = `${lista.length} de ${st.dados.usuarios.length}`;
      el.innerHTML = lista.length ? lista.map((u, i) => `
        <tr>
          <td><div class="adm-email">${esc(u.email || '—')}${u.admin ? ' <span class="chip">Admin</span>' : ''}${u.semConta ? ' <span class="chip">Sem conta no site</span>' : ''}</div>
            <div class="mudo">${u.provedores.length ? esc(u.provedores.map((p) => (p === 'email' ? 'e-mail' : p === 'google' ? 'Google' : p)).join(', ')) : ''}${u.id && !u.confirmado ? ' · e-mail não confirmado' : ''}</div></td>
          <td class="num">${data(u.criadoEm)}</td>
          <td class="num">${dataHora(u.ultimoAcesso)}</td>
          <td><span class="adm-nivel n-${u.nivel}">${NOME_PLANO[u.nivel]}</span></td>
          <td>${esc(origemDe(u))}</td>
          <td class="num">${validade(u)}</td>
          <td class="adm-acoes">${u.assinaturas.length ? `<button class="adm-mini" data-abrir="${i}">${u.assinaturas.length} ${u.assinaturas.length === 1 ? 'registro' : 'registros'}</button>` : ''}
            <button class="adm-mini adm-dar" data-dar="${esc(u.email)}" data-id="${esc(u.id || '')}">Dar acesso</button></td>
        </tr>
        <tr class="adm-det" data-det="${i}" hidden><td colspan="7"><ul class="adm-ass">${u.assinaturas.map(linhaAssinatura).join('')}</ul></td></tr>`).join('')
        : '<tr><td colspan="7" class="mudo">Ninguém neste filtro.</td></tr>';
    }

    function desenhar() {
      const d = st.dados;
      const r = d.resumo;
      const kpi = (n, t) => `<div class="card adm-kpi"><b>${n}</b><span>${t}</span></div>`;
      $('#adm-corpo').innerHTML = `
        <div class="adm-kpis">${kpi(r.contas, 'contas no site')}${kpi(r.comAcesso, 'com acesso pago ou cortesia')}${kpi(r.investidor, 'Investidor')}${kpi(r.pro, 'Black')}${kpi(r.guruAtivas, 'assinaturas da Guru vigentes')}${kpi(r.cortesias, 'cortesias vigentes')}</div>
        ${r.semConta ? `<p class="mudo adm-nota">${r.semConta} ${r.semConta === 1 ? 'e-mail comprou' : 'e-mails compraram'} na Guru e ainda não ${r.semConta === 1 ? 'tem' : 'têm'} conta no site: o acesso entra quando a pessoa criar a conta com o mesmo e-mail.</p>` : ''}
        <div class="card adm-card">
          <div class="adm-barra">
            <input class="adm-entrada" id="adm-busca" type="search" placeholder="Buscar por e-mail" value="${esc(st.busca)}">
            <div class="seg" id="adm-filtros">${FILTROS.map(([k, t]) => `<button data-f="${k}" class="${st.filtro === k ? 'on' : ''}">${t}</button>`).join('')}</div>
            <span class="mudo" id="adm-cont"></span>
            <button class="btn btn-cobalto" id="adm-novo">Dar acesso a um e-mail</button>
          </div>
          <div class="tabela-envolve sem-cartoes"><table class="tabela adm-tab">
            <thead><tr><th>Usuário</th><th>Conta criada</th><th>Último acesso</th><th>Plano agora</th><th>Origem</th><th>Válido até</th><th></th></tr></thead>
            <tbody id="adm-lista"></tbody></table></div>
        </div>
        <div class="card adm-card">
          <div class="card-cab"><div><div class="card-titulo">Administradores</div><div class="card-sub">Quem abre este painel. Precisa ter conta no site com o e-mail confirmado.</div></div></div>
          <ul class="adm-admins">${d.admins.map((a) => `<li><span>${esc(a.email)}</span><span class="mudo">${a.fixo ? 'fixo' : a.por ? `incluído por ${esc(a.por)}` : ''}</span>${a.fixo || a.email === d.eu ? '' : `<button class="adm-mini" data-tirar-admin="${esc(a.email)}">Remover</button>`}</li>`).join('')}</ul>
          <form class="adm-linha" id="adm-form-admin"><input class="adm-entrada" name="email" type="email" placeholder="e-mail de quem você quer incluir" required><button class="btn">Incluir administrador</button></form>
        </div>`;
      desenharTabela();
    }

    function abrirForm(email = '', id = '') {
      fecharForm();
      const veu = document.createElement('div');
      veu.className = 'adm-veu';
      veu.innerHTML = `<form class="card adm-modal" id="adm-form">
        <div class="card-titulo">Dar acesso</div>
        <label>E-mail<input class="adm-entrada" name="email" type="email" required value="${esc(email)}"></label>
        <label>Plano<select class="adm-entrada" name="plano"><option value="investidor">Investidor</option><option value="pro">Black</option></select></label>
        <label>Até (em branco: sem prazo)<input class="adm-entrada" name="ate" type="date"></label>
        <label>Nota (opcional)<input class="adm-entrada" name="nota" maxlength="300" placeholder="ex.: cortesia de lançamento"></label>
        <p class="mudo">Vale para a conta com esse e-mail, inclusive se ela for criada depois.</p>
        <div class="adm-linha"><button type="button" class="btn" id="adm-cancelar">Cancelar</button><button class="btn btn-cobalto">Dar acesso</button></div>
      </form>`;
      document.body.appendChild(veu);
      st.form = veu;
      veu.addEventListener('click', (e) => { if (e.target === veu || e.target.id === 'adm-cancelar') fecharForm(); });
      veu.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const bt = e.target.querySelector('button.btn-cobalto');
        bt.disabled = true;
        try {
          await chamar('admin-conceder', { email: f.get('email'), userId: id || null, plano: f.get('plano'), ate: f.get('ate') || null, nota: f.get('nota') });
          fecharForm();
          aviso(`Acesso dado a ${f.get('email')}.`);
          await carregar();
        } catch (err) { bt.disabled = false; alertaNoForm(e.target, err.message); }
      });
      veu.querySelector('input[name="email"]').focus();
    }
    const alertaNoForm = (form, t) => { let p = form.querySelector('.adm-erro'); if (!p) { p = document.createElement('p'); p.className = 'adm-erro'; form.appendChild(p); } p.textContent = t; };
    function fecharForm() { st.form?.remove(); st.form = null; }

    async function agir(fn, ok) {
      try { await fn(); aviso(ok); await carregar(); } catch (e) { aviso(e.message, true); }
    }

    async function carregar() {
      try {
        st.dados = await chamar('admin-usuarios');
        if (!vivo) return;
        desenhar();
      } catch (e) {
        if (!vivo) return;
        // Sem login ou sem ser administrador: um recado e o caminho, nunca a tela quebrada.
        const recado = e.status === 401 ? 'Entre com uma conta de administrador para abrir o painel.'
          : e.status === 403 ? 'Esta conta não é de administrador. Entre com uma conta de administrador para abrir o painel.'
          : e.message; // 5xx: o servidor já diz que a falha é dele (502) ou da configuração (503)
        const botao = e.status === 401 ? '<a class="btn btn-cobalto" href="#/entrar">Entrar</a>'
          : e.status === 403 ? '<a class="btn" href="#/conta">Minha conta</a>' : '';
        $('#adm-corpo').innerHTML = `<div class="card adm-card adm-vazio"><p>${esc(recado)}</p>${botao}</div>`;
        // "Entrar" pela conta do site, que guarda a volta para #/admin depois do login.
        $('#adm-corpo a[href="#/entrar"]')?.addEventListener('click', (ev) => { if (window.PrismaConta?.entrar) { ev.preventDefault(); window.PrismaConta.entrar(); } });
      }
    }

    return {
      titulo: () => 'Usuários',
      html: () => `<div class="wrap adm"><div class="pag-cab"><div><p class="sobre">Administração</p><h1 class="pag-titulo">Usuários e acessos</h1>
        <p class="pag-sub">Contas do site, assinaturas da Guru e cortesias. Só os administradores veem esta página.</p></div></div>
        <p class="adm-aviso" id="adm-aviso" role="status"></p>
        <div id="adm-corpo"><div class="card adm-card adm-vazio mudo">Carregando…</div></div></div>`,
      montar() {
        vivo = true;
        aoSair(() => { vivo = false; fecharForm(); });
        const raiz = $('.adm');
        raiz.addEventListener('input', (e) => { if (e.target.id === 'adm-busca') { st.busca = e.target.value; desenharTabela(); } });
        raiz.addEventListener('submit', (e) => {
          if (e.target.id !== 'adm-form-admin') return;
          e.preventDefault();
          const email = new FormData(e.target).get('email');
          agir(() => chamar('admin-admins', { email }), `${email} agora é administrador.`);
        });
        raiz.addEventListener('click', (e) => {
          const t = e.target.closest('button');
          if (!t) return;
          if (t.dataset.f) { st.filtro = t.dataset.f; $$('#adm-filtros button').forEach((b) => b.classList.toggle('on', b === t)); desenharTabela(); }
          else if (t.id === 'adm-novo') abrirForm();
          else if (t.dataset.dar !== undefined) abrirForm(t.dataset.dar, t.dataset.id);
          else if (t.dataset.abrir !== undefined) { const det = raiz.querySelector(`[data-det="${t.dataset.abrir}"]`); if (det) det.hidden = !det.hidden; }
          else if (t.dataset.encerrar) { if (confirm('Encerrar esta cortesia agora?')) agir(() => chamar('admin-encerrar', { guruId: t.dataset.encerrar }), 'Cortesia encerrada.'); }
          else if (t.dataset.bloquear) {
            const bloquear = t.dataset.valor === '1';
            if (!bloquear || confirm('Bloquear o acesso desta assinatura? A cobrança na Guru continua; cancele lá se for o caso.')) agir(() => chamar('admin-bloquear', { guruId: t.dataset.bloquear, bloquear }), bloquear ? 'Assinatura bloqueada.' : 'Assinatura desbloqueada.');
          } else if (t.dataset.tirarAdmin) { if (confirm(`Remover ${t.dataset.tirarAdmin} dos administradores?`)) agir(() => chamar('admin-admins', { email: t.dataset.tirarAdmin, remover: true }), 'Administrador removido.'); }
        });
        carregar();
      },
    };
  }

  window.PrismaAdmin = { pagina };
})();
