// Ajustes de celular que precisam de script: o botão "Menu" da barra de abas e o
// rótulo de coluna das tabelas que viram cartões (app/css/celular.css).
//
// Não conhece tela nenhuma: observa o DOM, então vale para as telas de hoje e as
// que vierem, sem cada uma precisar lembrar do celular.

const lateral = document.querySelector('.lateral');
const botao = document.getElementById('nav-mais');

function fecharMenu() {
  lateral?.classList.remove('menu-aberto');
  botao?.setAttribute('aria-expanded', 'false');
}

botao?.addEventListener('click', (ev) => {
  ev.preventDefault();
  const abrir = !lateral.classList.contains('menu-aberto');
  lateral.classList.toggle('menu-aberto', abrir);
  botao.setAttribute('aria-expanded', String(abrir));
});
// Escolheu uma tela, ou tocou fora: fecha.
document.getElementById('nav')?.addEventListener('click', (ev) => {
  if (ev.target.closest('a.nav-item')) fecharMenu();
});
document.addEventListener('click', (ev) => {
  if (lateral?.classList.contains('menu-aberto') && !ev.target.closest('.lateral')) fecharMenu();
});
window.addEventListener('hashchange', fecharMenu);

/*
 * Tabela larga vira cartão no celular: cada célula ganha o nome da coluna em
 * `data-rotulo`, que o CSS mostra antes do valor. Só tabela com seis colunas ou
 * mais: as estreitas cabem na tela como estão, e a tabela de meses é uma grade
 * que perde o sentido empilhada (ela não usa a classe `.tabela`).
 */
const MINIMO_DE_COLUNAS = 6;

function rotular(tabela) {
  const cabecas = [...tabela.querySelectorAll(':scope > thead > tr:last-child > th')];
  if (cabecas.length < MINIMO_DE_COLUNAS || tabela.classList.contains('sem-cartoes')) return;
  tabela.classList.add('em-cartoes');
  const nomes = cabecas.map((th) => th.textContent.replace(/\s+/g, ' ').trim());
  for (const linha of tabela.querySelectorAll(':scope > tbody > tr, :scope > tfoot > tr')) {
    let coluna = 0;
    for (const celula of linha.children) {
      const nome = nomes[coluna] || '';
      if (nome && celula.dataset.rotulo !== nome) celula.dataset.rotulo = nome;
      coluna += Number(celula.getAttribute('colspan')) || 1;
    }
  }
}

let agendado = false;
function varrer() {
  agendado = false;
  for (const tabela of document.querySelectorAll('table.tabela')) rotular(tabela);
}
new MutationObserver(() => {
  if (agendado) return;
  agendado = true;
  // Temporizador, não requestAnimationFrame: rAF fica pausado em aba em segundo plano.
  setTimeout(varrer, 30);
}).observe(document.body, { childList: true, subtree: true });
varrer();
