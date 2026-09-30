// Session, persistence and navigation belong to Prisma. No legacy credentials.
(() => {
  const versions = new Map();
  const queues = new Map();
  const conflicts = new Set();
  let auth;
  const ready = (async () => {
    auth = await import('/app/js/auth.js');
    const r = await fetch('/api/estado');
    if (!r.ok) throw new Error('Não foi possível verificar a sessão do Prisma.');
    auth.configurar(await r.json());
    if (auth.exigeLogin() && !await auth.temSessaoValida()) {
      window.top.location.href = '/#/gerador';
      throw new Error('Entre no Prisma para continuar.');
    }
  })();

  async function authorizedFetch(url, options = {}) {
    await ready;
    const r = await fetch(url, { ...options, headers: { ...options.headers, ...await auth.cabecalho() } });
    if (r.status === 401) throw new Error('Sua sessão expirou. Entre novamente no Prisma.');
    return r;
  }
  function call(acao, params = {}, options = {}) {
    return authorizedFetch('/api/gerador?' + new URLSearchParams({ acao, ...params }), options);
  }
  async function json(acao, params, options) {
    const r = await call(acao, params, options);
    const data = await r.json();
    if (!r.ok) { const e = new Error(data?.erro || 'Não foi possível acessar os dados.'); e.status = r.status; throw e; }
    return data;
  }
  function change(key, fn) {
    const queued = (queues.get(key) || Promise.resolve()).catch(() => {}).then(async () => {
      if (conflicts.has(key)) throw new Error('Há conflito com outra sessão. Exporte seu rascunho e recarregue a página.');
      try { return await fn(); } catch (e) { if (e.status === 409) conflicts.add(key); throw e; }
    });
    queues.set(key, queued);
    return queued;
  }
  const writeOptions = (body, method = 'PUT') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  window.PrismGerador = { ready, authorizedFetch, fetch: call };
  window.TheLinkDB = {
    enabled: true,
    async loadShared() {
      const r = await json('config'); versions.set('config', r?.updated_at || null); return r;
    },
    async sharedStamp() { const r = await json('config'); return r?.updated_at || null; },
    saveShared(data) {
      const snapshot = structuredClone(data);
      return change('config', async () => {
        // A pending draft keeps its original version across reloads.
        if (!versions.has('config')) {
          const saved = localStorage.getItem('prisma.gerador.configVersion');
          if (saved) versions.set('config', saved);
          else throw new Error('Recarregue a configuração antes de salvar o rascunho pendente.');
        }
        const r = await json('config', {}, writeOptions({ data: snapshot, versao: versions.get('config') }));
        versions.set('config', r.updated_at);
        localStorage.setItem('prisma.gerador.configVersion', r.updated_at);
        return r.updated_at;
      });
    },
    // Large configurations exceed keepalive's 64KB limit. The durable local
    // pending flag makes the normal authenticated write retry on the next visit.
    saveSharedBeacon(data) { this.saveShared(data).catch(() => {}); },
    async listPortfolios() {
      const list = await json('carteiras');
      for (const r of list) if (!versions.has(r.id)) versions.set(r.id, r.updated_at);
      return list;
    },
    async getPortfolio(id) {
      const r = await json('carteira', { id });
      if (r) versions.set(id, r.updated_at);
      return r;
    },
    savePortfolio(rec) {
      const copy = structuredClone(rec);
      const id = copy.id || crypto.randomUUID();
      return change(id, async () => {
        if (copy.id && !versions.has(id)) throw new Error('Abra a carteira antes de salvar uma alteração.');
        const r = await json('carteira', { id }, writeOptions({ rec: copy, versao: versions.get(id) || null }));
        versions.set(id, r.updated_at); return id;
      });
    },
    deletePortfolio(id) {
      return change(id, async () => {
        await json('carteira', { id }, writeOptions({ versao: versions.get(id) }, 'DELETE'));
        versions.delete(id);
      });
    },
  };

  const loadShared = window.TheLinkDB.loadShared;
  window.TheLinkDB.loadShared = async () => {
    const r = await loadShared();
    if (r?.updated_at) localStorage.setItem('prisma.gerador.configVersion', r.updated_at);
    return r;
  };

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await ready;
      const original = document.querySelector('.appbar__left');
      if (original && document.getElementById('btnAutoPick')) original.innerHTML = '<span class="prisma-gerador-titulo">Montagem de carteiras</span>';
      document.querySelector('.appfoot')?.remove();
      const footer = document.querySelector('.appfoot__brand');
      if (footer) footer.textContent = 'GTF CAPITAL · PRISMA';
      const backup = document.getElementById('btnExport');
      if (backup) {
        backup.textContent = 'Exportar rascunho';
        const b = document.createElement('button'); b.className = 'btn btn--ghost';
        b.textContent = 'Backup completo'; b.id = 'btnBackupPrisma';
        b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const data = await json('backup');
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
            const a = document.createElement('a'); a.href = url; a.download = `prisma-gerador-${new Date().toISOString().slice(0,10)}.json`; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch(e) { alert(e.message); } finally { b.disabled = false; }
        });
        backup.after(b);
      }
      document.dispatchEvent(new CustomEvent('acesso:liberado', { detail: { papel: 'assessor' } }));
      window.parent.postMessage({ tipo: 'prisma:gerador-pronto', montagem: !!document.getElementById('btnAutoPick') }, location.origin);
    } catch (e) {
      document.body.textContent = e.message;
    }
  });
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.tipo === 'prisma:tema') document.documentElement.dataset.tema = e.data.tema;
    if (e.data?.tipo === 'prisma:posicoes') document.dispatchEvent(new CustomEvent('prisma:posicoes', { detail: e.data }));
  });
})();
