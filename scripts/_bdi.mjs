// Boletim Diário da B3 (BDI, arquivos.b3.com.br/bdi): o leitor das tabelas, usado pelo aluguel de
// ações (scripts/aluguel.mjs) e pelas opções (scripts/opcoes.mjs).
//
// Pedido: POST /bdi/table/<tabela>/<data>/<data>/<página>/1000, corpo {} e Content-Type JSON. GET
// devolve a casca do site com 200; página acima de 1000 linhas é recusada com 400. A resposta é
// { table: { columns: [{ name }], values: [[...]], pageCount } }. Dia que a B3 ainda não publicou
// (ou que já saiu da janela dela, de cerca de um mês) volta com pageCount 0.
//
// Quando cada tabela do dia D sai (lastUpdateDate, conferido em 17/11/2026): o cadastro de
// instrumentos durante o próprio D; os negócios consolidados por volta das 22h de D; as posições em
// aberto de opções e o aluguel por volta da 1h de D+1. A rodada das 21h30 de D lê, portanto, as
// posições e o aluguel de D-1.

export const BDI = 'https://arquivos.b3.com.br/bdi/table';
const POR_PAGINA = 1000;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** As linhas de uma página como objetos, pelo nome das colunas. */
export function linhasDaTabela(tabela) {
  const nomes = (tabela?.columns || []).map((c) => c.name);
  return (tabela?.values || []).map((v) => Object.fromEntries(nomes.map((n, i) => [n, v[i]])));
}

/**
 * Todas as páginas de uma tabela num dia. `filtro` descarta linha a linha enquanto pagina (o
 * cadastro de instrumentos tem 83 mil linhas, e só as opções interessam).
 */
export async function tabelaDoDia(nome, data, { filtro = null, fetchFn = fetch } = {}) {
  const linhas = [];
  for (let pagina = 1; ; pagina++) {
    let corpo = null;
    for (let tentativa = 0; tentativa < 4 && !corpo; tentativa++) {
      try {
        const r = await fetchFn(`${BDI}/${nome}/${data}/${data}/${pagina}/${POR_PAGINA}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1' }, body: '{}', signal: AbortSignal.timeout(60000),
        });
        if (r.ok) corpo = await r.json(); else throw new Error(`HTTP ${r.status}`);
      } catch (erro) {
        if (tentativa === 3) throw new Error(`${nome} ${data} página ${pagina}: ${erro.message}`);
        await dormir([2000, 8000, 20000][tentativa]);
      }
    }
    const daPagina = linhasDaTabela(corpo.table);
    for (const l of daPagina) if (!filtro || filtro(l)) linhas.push(l);
    if (pagina >= (corpo.table?.pageCount || 0)) break;
    await dormir(150);
  }
  return linhas;
}
