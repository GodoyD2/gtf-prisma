// Leitura da rota a partir do hash. Sem DOM de propósito, para ser testável.
//
// Ficava dentro do `main.js`, onde não dava para exercitar sem navegador, e foi
// exatamente ali que passou um erro silencioso: a regra genérica de "rota
// conhecida" vinha ANTES do caso do `#/ativo/PETR4`, então o PETR4 era lido
// como id de carteira e a tela do ativo abria sempre vazia, sem erro nenhum.

/**
 * Rotas em que o segundo pedaço do caminho NÃO é uma carteira.
 *
 * O valor diz o que o alvo é, e só `ticker` vira `ticker` no retorno: o slug
 * de setor é minúsculo por construção e a lista do comparador é várias coisas
 * de uma vez, então passar os dois pelo `toUpperCase` do ticker os estragaria.
 */
export const ROTAS_COM_ALVO = { ativo: 'ticker', setores: 'slug', comparar: 'lista', aprender: 'slug', 'bw-carta': 'mes', 'bw-propostas': 'id', guia: 'aba', 'guia-bdrs': 'aba' };

// `%` solto no hash faz o decodeURIComponent lançar, e uma rota digitada à mão
// não pode derrubar o desenho da tela inteira.
function decodificar(pedaco) {
  try { return decodeURIComponent(pedaco); } catch { return pedaco; }
}

/**
 * @param hash      `location.hash`
 * @param telas     mapa de rotas conhecidas
 * @param carteiraAtual  usada quando a rota não traz carteira no caminho
 * @returns { rota, carteiraId, ticker, alvo }
 *   `ticker`: o papel de `#/ativo/PETR4`, em maiúsculas, como sempre foi.
 *   `alvo`: o resto do caminho CRU (decodificado, sem mudar caixa), em toda
 *   rota com alvo: `PETR4`, `petroleo-gas-e-biocombustiveis/...`, `PETR4,VALE3`.
 */
export function lerRota(hash, { telas = {}, carteiraAtual = null } = {}) {
  const bruto = String(hash || '').replace(/^#\/?/, '');
  const partes = bruto.split('/').filter(Boolean);

  if (!partes.length) return { rota: 'carteiras', carteiraId: null, ticker: null, alvo: null };

  /*
   * As rotas com alvo próprio vêm primeiro.
   *
   * `#/ativo/PETR4` casaria com a regra genérica logo abaixo, que trata o
   * segundo pedaço como carteira. A ordem aqui é a correção do defeito.
   *
   * O alvo junta o resto do caminho porque o setor é endereçado pela árvore
   * (`#/setores/bens-industriais/servicos/servicos-diversos`): "Serviços
   * Diversos" existe em dois subsetores diferentes, e um slug solto não diria
   * qual dos dois abrir.
   */
  const campo = ROTAS_COM_ALVO[partes[0]];
  if (campo) {
    const alvo = partes.length > 1 ? partes.slice(1).map(decodificar).join('/') : null;
    const ticker = campo === 'ticker' && partes[1] ? decodificar(partes[1]).toUpperCase() : null;
    // A carteira escolhida continua valendo: sair para Setores ou Comparador não pode apagá-la.
    return { rota: partes[0], carteiraId: carteiraAtual, ticker, alvo };
  }

  // As subáreas do Stock picking não são identificadores de carteira.
  if (partes[0] === 'gerador') return { rota: 'gerador', carteiraId: carteiraAtual, ticker: null, alvo: null };

  if (partes[0] === 'carteiras') return { rota: 'carteiras', carteiraId: null, ticker: null, alvo: null };
  if (telas[partes[0]]) return { rota: partes[0], carteiraId: partes[1] || carteiraAtual, ticker: null, alvo: null };

  return { rota: telas[partes[1]] ? partes[1] : 'resumo', carteiraId: partes[0], ticker: null, alvo: null };
}
