// Quem tem página no site público (research/): a regra é uma só, lida pelo site-dados (o pacote do dia) e
// pelo derivados (aluguel e opções por papel). Desde 23/11/2026 o piso é R$ 200 mil por dia na média de
// dois meses (`liquidez` do universo, contando como zero o dia sem negócio); era R$ 1 milhão, e o site
// ficava sem metade dos BDRs líquidos (pedido do dono: "todos os BDRs e stocks da bolsa, os que tenham
// liquidez minimamente decente"). Ranking, mapa, amplitude e setores continuam com o corte de R$ 1 milhão
// deles, no próprio site-dados: aqui é só quem tem página.
// Mora em app/js porque o Guia de BDRs (api/_guia.js) usa o mesmo piso, e a pasta scripts/ não sobe no deploy.
export const LIQUIDEZ_DO_SITE = 200_000;
export const doSite = (l) => !l.sucedidaPor && (l.tipo === 'acao' || l.tipo === 'unit' || l.tipo === 'bdr') && (l.liquidez || 0) >= LIQUIDEZ_DO_SITE;
