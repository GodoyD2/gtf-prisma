// Rebalance only the selected sectors; preserve each stock's relative share and
// assign the rounding remainder to its sector's last stock.
export function distribuirPesosSetoriais(rows, targets) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.setor)) groups.set(r.setor, []);
    groups.get(r.setor).push(r);
  }
  const result = new Map();
  for (const [sector, items] of groups) {
    const target = Number(targets[sector]);
    if (!Number.isFinite(target) || target < 0 || target > 100) throw new Error('Informe pesos entre 0 e 100%.');
    const total = items.reduce((s,r)=>s+Math.max(0,Number(r.weight)||0),0);
    let allocated=0;
    items.forEach((r,i)=>{
      const weight=i===items.length-1 ? Math.round((target-allocated)*1e6)/1e6 : Math.round(target*(total>0?Math.max(0,Number(r.weight)||0)/total:1/items.length)*1e6)/1e6;
      allocated+=weight;result.set(r.index,weight);
    });
  }
  return result;
}
