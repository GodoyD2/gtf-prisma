// Dados editoriais da proposta. Os cálculos não dependem da tela nem do formato.
export const numero = v => {if(typeof v==='number')return Number.isFinite(v)?v:0;let s=String(v??'').replace(/R\$|\s/g,'');if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return Number(s)||0;};
export const dinheiro = v => numero(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const percentual = v => `${numero(v).toLocaleString('pt-BR',{maximumFractionDigits:2})}%`;
export function liberado(r){return ['Vender','Resgatar'].includes(r.action)?r.value:r.action==='Reduzir'?Math.min(r.value,Math.max(0,numero(r.release))):0;}
export function resumoProposta(m){
 const prev=m.prev||[],next=m.next||[],c=m.client||{};
 const fontes=prev.map(r=>({...r,liberado:liberado(r)})).filter(r=>r.liberado>0);
 const resgates=fontes.reduce((s,r)=>s+r.liberado,0),aporte=Math.max(0,numero(c.contribution));
 const alocado=next.reduce((s,r)=>s+r.value,0),parcial=c.scope==='parcial';
 const projetada=parcial?[...prev.map(r=>({...r,value:Math.max(0,r.value-liberado(r))})),...next]:next;
 const atual=prev.reduce((s,r)=>s+r.value,0),futuro=projetada.reduce((s,r)=>s+r.value,0);
 const classes=[...new Set([...prev,...projetada].map(r=>r.cls||'Outros'))].map(cls=>{const antes=prev.filter(r=>r.cls===cls).reduce((s,r)=>s+r.value,0),depois=projetada.filter(r=>r.cls===cls).reduce((s,r)=>s+r.value,0);return {cls,antes,depois,antesPct:atual?antes/atual*100:0,depoisPct:futuro?depois/futuro*100:0};});
 return {fontes,resgates,aporte,alocado,parcial,projetada,atual,futuro,classes,disponivel:resgates+aporte,caixa:m.investTotal-alocado,imobilizado:Math.max(0,numero(c.otherWealth))};
}
const label=r=>r.ticker||r.name||'Ativo';
const taxa=r=>[r.rate,r.maturity&&`Venc. ${r.maturity.split('-').reverse().join('/')}`,r.liquidity&&`Liquidez ${r.liquidity}`].filter(Boolean).join(' · ');
export function paginasProposta(m){
 const c=m.client||{},r=resumoProposta(m),pages=[];
 const table=(title,subtitle,headers,rows)=>{if(!rows.length)return;for(let i=0;i<rows.length;i+=11)pages.push({title: title+(i?' · continuação':''),subtitle,headers,rows:rows.slice(i,i+11)});};
 const text=(title,body)=>{if(!String(body||'').trim())return;const paras=String(body).split(/\n+/);let chunk='';for(const p of paras){for(let j=0;j<p.length;j+=620){const part=p.slice(j,j+620);if(chunk.length+part.length>1000){pages.push({title,body:chunk});chunk='';}chunk+=(chunk?'\n\n':'')+part;}}if(chunk)pages.push({title,body:chunk});};
 pages.push({cover:true,title:'Proposta de realocação',subtitle:c.objective||'Planejamento e alocação patrimonial',body:c.name||'Cliente'});
 pages.push({title:'O ponto de partida',subtitle:c.objective||'Visão consolidada do patrimônio informado',metrics:[['Patrimônio financeiro',dinheiro(r.atual)],['Outros bens',dinheiro(r.imobilizado)],['Capital da proposta',dinheiro(m.investTotal)]],body:[c.horizon&&`Horizonte: ${c.horizon}`,c.profile&&`Perfil: ${c.profile}`,c.otherWealthNote].filter(Boolean).join('\n')});
 text('Diagnóstico e estratégia',[c.diagnosis,c.strategy].filter(Boolean).join('\n\n'));
 table('Patrimônio consolidado','Valores informados na data de referência. Outros bens não compõem os pesos da carteira financeira.',['Classe','Valor atual','% financeiro'],r.classes.filter(x=>x.antes>0).map(x=>[x.cls,dinheiro(x.antes),percentual(x.antesPct)]));
 table('Carteira atual','Posições e condições informadas pelo assessor',['Ativo','Classe','Instituição / carteira','Condições','Saldo'],m.prev.map(x=>[label(x),x.cls,[x.institution,x.bucket].filter(Boolean).join(' · ')||'—',taxa(x)||'—',dinheiro(x.value)]));
 table('Mapa de decisões','Transferências preservam o valor investido e não são consideradas recursos liberados.',['Ativo','Decisão','Saldo atual','Capital liberado'],m.prev.map(x=>[label(x),x.action||'Não definida',dinheiro(x.value),dinheiro(liberado(x))]));
 if(r.parcial){table('Origem dos recursos','Vendas e resgates informados para financiar esta realocação.',['Origem','Decisão','Valor'],[...r.fontes.map(x=>[label(x),x.action,dinheiro(x.liberado)]),...(r.aporte?[['Aporte adicional','Novo capital',dinheiro(r.aporte)]]:[])]);pages.push({title:'Capital e destino',subtitle:'A proposta considera somente a parcela indicada para realocação.',metrics:[['Recursos identificados',dinheiro(r.disponivel)],['Capital para alocar',dinheiro(m.investTotal)],['Saldo da proposta',dinheiro(r.caixa)]],body:Math.abs(r.disponivel-m.investTotal)>.02?`Diferença a conciliar entre os recursos identificados e o capital da proposta: ${dinheiro(m.investTotal-r.disponivel)}. Confirmar a origem dos recursos antes da execução.`:'Origem dos recursos conciliada com o capital da proposta.'});}
 table('Nova alocação',r.parcial?'Novas aplicações desta realocação. Posições mantidas continuam no patrimônio.':'Carteira final desejada. Os valores substituem a alocação atual para fins de comparação.',['Ativo','Classe','Peso na proposta','Valor'],m.next.map(x=>[label(x),x.cls,percentual(x.weight),dinheiro(x.value)]));
 const rf=m.next.filter(x=>x.cls==='Renda Fixa'||x.rate||x.maturity);
 table('Renda fixa · condições','Taxas e condições cadastradas pelo assessor; confirmar a disponibilidade antes de investir.',['Ativo / emissor','Taxa','Vencimento','Liquidez','Valor'],rf.map(x=>[[label(x),x.issuer].filter(Boolean).join(' · '),x.rate||'Não informada',x.maturity?x.maturity.split('-').reverse().join('/'):'Não informado',x.liquidity||'Não informada',dinheiro(x.value)]));
 table('Composição · antes e depois',r.parcial?'Projeção: posições mantidas após vendas e resgates + novas aplicações. Caixa não aplicado é mostrado separadamente.':'Comparação entre a carteira atual e a carteira final proposta.',['Classe','Atual','% atual','Proposta','% proposta'],r.classes.map(x=>[x.cls,dinheiro(x.antes),percentual(x.antesPct),dinheiro(x.depois),percentual(x.depoisPct)]));
 for(const x of m.next)if(x.reason)text(`${label(x)} · racional`,x.reason);
 text('Próximos passos',c.steps||'1. Revisar esta proposta com o cliente.\n2. Confirmar valores, liquidez e condições de cada ativo.\n3. Executar as movimentações após aprovação.\n4. Acompanhar a carteira com o assessor.');
 text('Informações da proposta',[c.notes,`Data de referência: ${(c.refDate||'').split('-').reverse().join('/')}. ${c.analyst?'Assessor: '+c.analyst+'.':''}`,`Capital previsto: ${dinheiro(m.investTotal)}. Alocado: ${dinheiro(r.alocado)}. ${r.caixa>=0?'Saldo não alocado':'Excesso sobre o capital'}: ${dinheiro(Math.abs(r.caixa))}.`,'Documento informativo e confidencial, elaborado a partir das posições e condições cadastradas. Não representa ordem de investimento. Os valores podem variar até a execução. Rentabilidade passada não garante resultados futuros. Investimentos estão sujeitos a riscos, inclusive perda de capital.'].filter(Boolean).join('\n\n'));
 // Duas tabelas curtas dividem a página; carteiras maiores ganham continuação.
 const packed=[];
 for(let i=0;i<pages.length;i++){
  const a=pages[i],b=pages[i+1];
  if(a.rows?.length<=5 && b?.rows?.length<=5 && a.headers.length<=4 && b.headers.length<=5){packed.push({title:a.title+' / '+b.title,tables:[a,b]});i++;}else packed.push(a);
 }
 return packed;
}
