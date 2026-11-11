// Bandeira da casca nova (prévia v5): trilho de áreas, página Início e as telas novas.
//
// LIGADA para todos por padrão (decisão do dono, 10/11/2026). Quem precisar volta à
// interface anterior em Ajustes ("Visual anterior"), escolha gravada neste navegador em
// localStorage `prisma.casca` = 'atual'. Com 'atual' nada da casca é baixado nem montado:
// a interface é a de produção até 10/11/2026, linha por linha.
//
// Só roupa e navegação: o servidor barra pelo login de verdade nos dois modos, e o que é só
// do dono (pendências e saúde em /api/data?acao=hoje) é decidido no servidor (`acesso.fixo`).
// O script curto do <head> do index.html lê a mesma chave para pôr o CSS da casca antes da
// primeira pintura.

export const CHAVE_CASCA = 'prisma.casca';
/** Folhas da casca, na ordem em que entram (depois de todas as do index.html). */
const FOLHAS = ['casca', 'inicio', 'guia', 'estudo', 'comparar', 'telas-v5', 'motion'];

const ler = (chave) => { try { return localStorage.getItem(chave); } catch { return null; } };
const gravar = (chave, valor) => { try { if (valor == null) localStorage.removeItem(chave); else localStorage.setItem(chave, valor); } catch { /* vale até recarregar */ } };

/** 'nova' | 'atual' | 'auto' (sem escolha neste navegador: vale a nova). */
export function escolhaDaCasca() {
  const v = ler(CHAVE_CASCA);
  return v === 'nova' || v === 'atual' ? v : 'auto';
}

/** Ajustes: grava a escolha ('auto' apaga) e recarrega, porque a casca monta uma vez só. */
export function definirEscolhaDaCasca(valor) {
  gravar(CHAVE_CASCA, valor === 'nova' || valor === 'atual' ? valor : null);
  location.reload();
}

let ligada = false;
let locais = false;

/** Decidida uma vez, depois de a base carregar. */
export function decidirCasca() {
  ligada = escolhaDaCasca() !== 'atual';
  return ligada;
}

export const cascaLigada = () => ligada;

/** Rascunho do Guia e saúde lida dos logs só existem no servidor local (PRISMA_RECURSOS_LOCAIS). */
export function definirRecursosLocais(v) { locais = !!v; }
export const recursosLocais = () => locais;

/**
 * Põe (ou tira) as folhas da casca e troca resumo.css por resumo-v5.css, que é o Resumo
 * novo inteiro. Devolve quando as folhas novas carregaram, para a casca não montar sem roupa.
 */
export function vestirCasca(ligar) {
  const raiz = document.documentElement;
  const resumo = document.querySelector('link[href$="/app/css/resumo.css"], link[href$="/app/css/resumo-v5.css"]');
  if (resumo) resumo.setAttribute('href', ligar ? '/app/css/resumo-v5.css' : '/app/css/resumo.css');
  const esperas = [];
  for (const nome of FOLHAS) {
    const href = `/app/css/${nome}.css`;
    let link = document.querySelector(`link[data-casca-css="${nome}"]`);
    if (!ligar) { link?.remove(); continue; }
    if (link) continue;
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.cascaCss = nome;
    esperas.push(new Promise((ok) => { link.onload = ok; link.onerror = ok; }));
    document.head.appendChild(link);
  }
  if (ligar) {
    // A casca foi desenhada sobre o visual novo: com ela ligada, ele vale sempre.
    raiz.dataset.visual = 'novo';
  } else {
    delete raiz.dataset.casca;
  }
  return Promise.all(esperas);
}
