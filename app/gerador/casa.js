// A seleção usa a base viva de Carteiras; não mantém outra cópia da composição.
export function combinarCarteiras(carteiras, mix) {
  const total = Object.values(mix).reduce((s, v) => s + Number(v), 0);
  if (Object.values(mix).some(v => !Number.isFinite(Number(v)) || v < 0 || v > 100) || Math.abs(total - 100) > .000001)
    throw new Error('Distribua 100% entre as carteiras.');
  const ativos = new Map();
  for (const [id, parte] of Object.entries(mix)) {
    if (!Number(parte)) continue;
    const c = carteiras.find(c => c.id === id);
    if (!c?.ativos.length || c.erro) throw new Error('A carteira selecionada não tem posições disponíveis.');
    const soma = c.ativos.reduce((s, a) => s + a.pct, 0);
    if (!Number.isFinite(soma) || Math.abs(soma - 100) > .000001 || c.ativos.some(a => !Number.isFinite(a.pct) || a.pct < 0))
      throw new Error('Confira os pesos da carteira de origem.');
    for (const a of c.ativos) {
      const ticker = a.ticker.toUpperCase();
      const linha = ativos.get(ticker) || { ticker, nome: a.nome, pct: 0 };
      linha.pct += a.pct * Number(parte) / 100;
      ativos.set(ticker, linha);
    }
  }
  const result = [...ativos.values()].filter(a => a.pct > 0).sort((a, b) => b.pct - a.pct);
  // Conserva 100% mesmo após arredondar a combinação de vários ativos.
  result.forEach(a => { a.pct = Math.round(a.pct * 1e6) / 1e6; });
  if (result.length) result[0].pct = Math.round((result[0].pct + 100 - result.reduce((s, a) => s + a.pct, 0)) * 1e6) / 1e6;
  return result;
}

export function montarCarteirasCasa(root, navigate, source) {
  const host = root.querySelector('[data-pane="models"]');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const fmt = v => Number(v).toLocaleString('pt-BR', {maximumFractionDigits:2});
  let carteiras = [], mix = {}, disposed = false, revision = 0, loading = false;
  const lifecycle = new AbortController();
  host.innerHTML = `<div class="card sp-house"><div class="card__head card__head--row"><div>
    <h2>Carteiras da casa</h2><p class="card__hint">As mesmas carteiras da seção Carteiras, com os pesos das posições atuais. Escolha uma ou combine suas participações.</p>
    </div><a class="btn" href="#/carteiras">Gerenciar carteiras ↗</a></div>
    <div class="sp-house-list" aria-live="polite"></div>
    <footer class="sp-house-footer"><p id="casaResumo" aria-live="polite"></p><button class="btn btn--accent" id="casaAplicar" disabled>Usar na montagem</button></footer></div>`;
  const list = host.querySelector('.sp-house-list'), resumo = host.querySelector('#casaResumo'), apply = host.querySelector('#casaAplicar');

  function update() {
    if (loading) { apply.disabled = true; resumo.textContent = 'Carregando posições…'; return; }
    try {
      const ativos = combinarCarteiras(carteiras, mix);
      apply.disabled = !ativos.length;
      resumo.textContent = `${ativos.length} ativos · participação total de 100%`;
    } catch (e) {
      apply.disabled = true;
      const total = Object.values(mix).reduce((s, v) => s + Number(v), 0);
      resumo.textContent = total === 0 ? 'Distribua 100% entre as carteiras para montar a proposta.' : Math.abs(total - 100) > .000001 ? `Participação total: ${fmt(total)}% de 100%` : e.message;
    }
  }

  function render() {
    list.innerHTML = carteiras.map(c => `<section class="sp-house-card">
      <div class="sp-house-card-head"><h3>${esc(c.nome)}</h3><a href="#/${encodeURIComponent(c.id)}/resumo" aria-label="Abrir carteira ${esc(c.nome)}">Abrir ↗</a></div>
      <p class="card__hint">${c.erro ? esc(c.erro) : c.ativos.length ? `${c.ativos.length} ativos · composição atual` : 'Sem posições abertas'}</p>
      <div class="sp-house-mix"><label>Participação na proposta<span><input type="number" min="0" max="100" step="any" data-mix="${esc(c.id)}" aria-label="Participação de ${esc(c.nome)}" value="${mix[c.id] || 0}" ${!c.ativos.length || c.erro ? 'disabled' : ''}>%</span></label>
      <button class="btn btn--sm" data-only="${esc(c.id)}" ${!c.ativos.length || c.erro ? 'disabled' : ''}>Usar 100%</button></div>
      ${c.ativos.length ? `<details class="sp-house-composition"><summary>Ver ativos e pesos</summary><ol>${c.ativos.map(a => `<li><span>${esc(a.ticker)}</span><b>${fmt(a.pct)}%</b></li>`).join('')}</ol>${c.semCotacao ? '<p class="card__hint">Há ativos sem cotação; os pesos usam o preço médio disponível, como em Carteiras.</p>' : ''}</details>` : ''}
    </section>`).join('') || '<p class="card__hint">Crie uma carteira e registre suas posições em Carteiras para usá-la aqui.</p>';
    update();
  }

  async function refresh() {
    const current = ++revision;
    loading = true; update();
    // Impede aplicar uma composição anterior enquanto a base é recalculada.
    list.querySelectorAll('input,button').forEach(el => el.disabled = true);
    try {
      const next = await source.load();
      if (disposed || current !== revision) return;
      carteiras = next;
      mix = Object.fromEntries(carteiras.map(c => [c.id, c.ativos.length && !c.erro ? mix[c.id] || 0 : 0]));
      loading = false; render();
    } catch {
      if (disposed || current !== revision) return;
      loading = false;
      list.innerHTML = '<p>Não foi possível carregar as carteiras. <button class="btn" data-retry>Tentar novamente</button></p>';
      resumo.textContent = ''; apply.disabled = true;
    }
  }
  host.addEventListener('input', e => {
    if (!e.target.matches('[data-mix]')) return;
    mix[e.target.dataset.mix] = e.target.value === '' ? 0 : Number(e.target.value); update();
  }, {signal:lifecycle.signal});
  host.addEventListener('click', e => {
    const only = e.target.closest('[data-only]');
    if (only) { mix = {[only.dataset.only]:100}; render(); }
    if (e.target.closest('[data-retry]')) refresh();
    if (e.target === apply && !apply.disabled && !loading) {
      root.dispatchEvent(new CustomEvent('casa:gerar', {detail:{ativos:combinarCarteiras(carteiras,mix)}}));
      navigate('build');
      root.querySelector('#btnPdf').scrollIntoView({block:'center'});
    }
  }, {signal:lifecycle.signal});
  const unsubscribe = source.subscribe(refresh);
  return {refresh, dispose() {disposed = true; ++revision; lifecycle.abort(); unsubscribe();}};
}
