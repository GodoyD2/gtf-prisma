/* =============================================================================
   NAVEGAÇÃO — repagina a estrutura sem reescrever a ferramenta
   -----------------------------------------------------------------------------
   A ferramenta nasceu com quatro abas no mesmo nível: Montar Carteira, Ações
   Recomendadas, Universo de Ações e Parâmetros. Só a primeira é trabalho do dia
   a dia; as outras três são configuração que se mexe de vez em quando, e
   estavam competindo por atenção o tempo todo.

   Aqui a estrutura vira:

       CLIENTES   ·   CARTEIRAS DA CASA                              Ajustes

   Clientes é o trabalho inteiro num lugar só: a lista, de onde se abre o painel
   de alguém ou se carrega uma carteira, e logo abaixo a montagem. Ajustes
   recolhe as três abas de configuração num menu, fora do caminho.

   O truque é mover os blocos que já existem entre painéis, em vez de reescrever
   a ferramenta — o que já funciona continua funcionando.
   ========================================================================== */
(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

/* Clientes e a montagem ficam juntos: o fluxo é escolher o cliente e mexer na
   carteira dele. Separar obrigava a ir e voltar de aba a cada passo. */
const PRINCIPAIS = [
  { id: 'build', rotulo: 'Clientes' },
  { id: 'casa',  rotulo: 'Carteiras da casa' },
];
const AJUSTES = [
  { id: 'recommended', rotulo: 'Ações recomendadas' },
  { id: 'universe',    rotulo: 'Universo de ações' },
  { id: 'params',      rotulo: 'Parâmetros' },
];

function reorganizar() {
  const nav = $('.tabs');
  const main = $('.wrap') || $('main');
  if (!nav || !main || nav.dataset.pronto) return;
  nav.dataset.pronto = '1';

  /* ---- painel das carteiras da casa ---- */
  const paneCasa = document.createElement('section');
  paneCasa.className = 'tabpane';
  paneCasa.dataset.pane = 'casa';
  paneCasa.innerHTML = `
    <div class="pagina">
      <div class="card">
        <div class="card__head card__head--row">
          <div>
            <h2>Carteiras da casa</h2>
            <p class="card__hint">Modelos da GTF Capital, revisados todo mês.</p>
          </div>
          <div class="card__head-actions">
            <button class="btn btn--accent btn--sm" id="btnCasaAbrir">Montar a partir delas</button>
          </div>
        </div>
        <div id="casaVitrine" class="casa-vitrine"></div>
      </div>
    </div>`;
  main.appendChild(paneCasa);

  /* ---- barra nova ---- */
  nav.innerHTML =
    PRINCIPAIS.map((t, i) =>
      `<button class="tab${i === 0 ? ' is-active' : ''}" data-tab="${t.id}" role="tab">${t.rotulo}</button>`).join('') +
    `<span class="tabs__espaco"></span>
     <div class="ajustes">
       <button class="tab tab--sutil" id="btnAjustes" type="button">Ajustes</button>
       <div class="ajustes__menu" id="menuAjustes" hidden>
         ${AJUSTES.map((t) => `<button type="button" data-tab="${t.id}">${t.rotulo}</button>`).join('')}
       </div>
     </div>`;

  const painel = (id) => $(`[data-pane="${id}"]`);
  function abrir(id) {
    $$('.tabpane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === id));
    $$('.tabs .tab').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === id));
    // aba de ajuste fica marcada no próprio botão Ajustes
    const ehAjuste = AJUSTES.some((t) => t.id === id);
    $('#btnAjustes').classList.toggle('is-active', ehAjuste);
    $('#menuAjustes').hidden = true;
    if (id === 'casa') vitrine();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  nav.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tab]');
    if (b) { abrir(b.dataset.tab); return; }
    if (ev.target.closest('#btnAjustes')) {
      const m = $('#menuAjustes');
      m.hidden = !m.hidden;
    }
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.ajustes')) $('#menuAjustes').hidden = true;
  });

  $('#btnCasaAbrir').addEventListener('click', () => {
    if (window.CarteirasDaCasa) window.CarteirasDaCasa.abrir();
  });

  abrir('build');
}

/* ------------------------------------------------------- vitrine da casa --- */
let vitrineFeita = false;
async function vitrine() {
  if (vitrineFeita) return;
  const alvo = document.getElementById('casaVitrine');
  if (!alvo) return;
  alvo.innerHTML = '<p class="card__hint">Carregando…</p>';
  try {
    const k = localStorage.getItem('thelink.acesso') || '';
    const r = await window.PrismGerador.fetch('casa');
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || 'falhou');
    const mes = j.meses[0];
    const cs = j.todos[mes];
    alvo.innerHTML = `
      <p class="casa-vitrine__mes">Referência ${mes.split('-').reverse().join('/')}</p>
      <div class="casa-vitrine__cols">
        ${Object.values(cs).map((c) => `
          <section>
            <h3>${c.nome}</h3>
            <ol>${c.ativos.map((a) => `<li><b>${a.ticker}</b><span>${a.pct}%</span></li>`).join('')}</ol>
          </section>`).join('')}
      </div>`;
    vitrineFeita = true;
  } catch (e) {
    alvo.innerHTML = `<p class="card__hint">${e.message}</p>`;
  }
}

document.addEventListener('acesso:liberado', () => setTimeout(reorganizar, 60));
})();
