import * as auth from '/app/js/auth.js';
export function criarCliente() {
  const canonical = x => JSON.stringify(x, (k,v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])) : v);
  const versions = new Map();
  const queues = new Map();
  const conflicts = new Set();
  const ready = Promise.resolve();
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

  const client = { ready, authorizedFetch, fetch: call };
  const DB = {
    enabled: true,
    async loadShared() {
      await queues.get('config')?.catch(()=>{});
      const r = await json('config'); versions.set('config', r?.updated_at || null); return r;
    },
    resetConflict() { conflicts.delete('config'); },
    async recoverPending(data) {
      await queues.get('config')?.catch(()=>{});
      const r = await json('config');
      const sent = JSON.parse(localStorage.getItem('prisma.gerador.configSent') || 'null');
      const known = localStorage.getItem('prisma.gerador.configVersion');
      if (r.updated_at !== known && canonical(r.data) !== canonical(data) && canonical(r.data) !== canonical(sent?.data))
        throw new Error('Outra sessão alterou a configuração. Exporte seu rascunho antes de carregar a versão da equipe.');
      versions.set('config', r.updated_at);
      localStorage.setItem('prisma.gerador.configVersion',r.updated_at);
      conflicts.delete('config');
      return r;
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
        localStorage.setItem('prisma.gerador.configSent',JSON.stringify({data:snapshot,versao:versions.get('config')}));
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

  const loadShared = DB.loadShared;
  DB.loadShared = async () => {
    const r = await loadShared();
    if (r?.updated_at) localStorage.setItem('prisma.gerador.configVersion', r.updated_at);
    return r;
  };


return { ...client, DB, json };
}
