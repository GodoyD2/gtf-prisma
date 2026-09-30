import {paginasProposta,dinheiro} from './proposta.js';
const navy='151C40',blue='168FFF',ink='1B2034',muted='717C91',paper='F7F8FB';
function validar(m){if(!m?.client?.name?.trim())throw new Error('Preencha o nome do cliente.');if(!(m.investTotal>0))throw new Error('Informe um capital maior que zero.');if(!m.next?.length)throw new Error('Adicione ativos à proposta.');if(m.next.some(r=>!Number.isFinite(r.weight)||r.weight<0||!Number.isFinite(r.value)||r.value<0))throw new Error('Revise os valores dos ativos: não podem ser negativos.');}
const fileName=m=>`GTF - Proposta - ${(m.client.name||'Cliente').replace(/[\\/:*?"<>|]/g,'-')}`;
export function pdfProposta(m,{download=true}={}){
 validar(m);
 const {jsPDF}=window.jspdf,doc=new jsPDF({orientation:'landscape',unit:'mm',format:[320,180]});
 const pages=paginasProposta(m),W=320,H=180;
 const fonts=window.ARCHIVO_FONTS||{};for(const [key,style]of[['Regular','normal'],['Bold','bold']])if(fonts[key]){doc.addFileToVFS(key+'.ttf',fonts[key]);doc.addFont(key+'.ttf','Archivo',style);}
 const font=fonts.Regular?'Archivo':'helvetica';const rgb=h=>h.match(/../g).map(n=>parseInt(n,16));
 function text(s,x,y,size=12,color=ink,bold=false,width=274){doc.setFont(font,bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...rgb(color));const lines=doc.splitTextToSize(String(s||''),width);doc.text(lines,x,y);return y+lines.length*size*.45;}
 pages.forEach((p,i)=>{
 if(i)doc.addPage([W,H],'landscape');doc.setFillColor(...rgb(p.cover?navy:paper));doc.rect(0,0,W,H,'F');
 if(p.cover){text('GTF CAPITAL  /  ASSESSORIA PATRIMONIAL',18,19,10,'A4B0D1',true);text('PROPOSTA DE',18,77,32,'FFFFFF',true);text('REALOCAÇÃO',18,97,32,blue,true);text(p.body,18,120,22,'FFFFFF',true);text(p.subtitle,18,136,13,'C6CEE1',false,280);text(`REFERÊNCIA ${(m.client.refDate||'').split('-').reverse().join('/')}   |   CAPITAL ${dinheiro(m.investTotal)}`,18,164,9,'A4B0D1');return;}
 doc.setFillColor(...rgb(navy));doc.rect(0,0,9,H,'F');text('GTF CAPITAL',23,17,9,muted,true);let y=text(p.tables?'Patrimônio e alocação':p.title,23,33,23,ink,true);if(p.subtitle)y=text(p.subtitle,23,y+3,11,muted,false)+4;
 if(p.metrics){const cw=88;p.metrics.forEach(([label,value],j)=>{text(label,23+j*cw,y+9,10,muted);text(value,23+j*cw,y+23,22,blue,true,cw-6);});y+=43;}
 if(p.body)text(p.body,23,y+7,14,ink,false,274);
 if(p.tables)p.tables.forEach((t,j)=>{const x=23+j*141;text(t.title,x,50,16,blue,true,132);text(t.subtitle,x,62,10,muted,false,130);doc.autoTable({startY:83,head:[t.headers],body:t.rows,tableWidth:132,margin:{left:x,right:18,bottom:23},styles:{font,fontSize:9,cellPadding:2.5,overflow:'linebreak',textColor:rgb(ink)},headStyles:{fillColor:rgb(navy),textColor:[255,255,255]},alternateRowStyles:{fillColor:[235,239,245]},theme:'plain'});});
 if(p.rows)doc.autoTable({startY:y+3,head:[p.headers],body:p.rows,margin:{left:23,right:18,bottom:23},styles:{font,fontSize:10,cellPadding:3.1,overflow:'linebreak',textColor:rgb(ink),lineWidth:0},headStyles:{fillColor:rgb(navy),textColor:[255,255,255],fontStyle:'bold'},alternateRowStyles:{fillColor:[235,239,245]},theme:'plain',pageBreak:'avoid',rowPageBreak:'avoid'});
 });
 const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);if(i===1)continue;doc.setFillColor(...rgb(navy));doc.rect(0,168,W,12,'F');text(`${m.client.name||'Cliente'}  ·  Confidencial`,23,175,8,'BBC6E0');text(`${String(i).padStart(2,'0')} / ${String(n).padStart(2,'0')}`,282,175,9,'FFFFFF',true,25);}
 if(download)doc.save(fileName(m)+'.pdf');return doc;
}
export async function pptxProposta(m,{download=true}={}){
 validar(m);
 const deck=new window.PptxGenJS();deck.defineLayout({name:'GTF',width:13.333,height:7.5});deck.layout='GTF';deck.author=m.client.analyst||'GTF Capital';deck.subject='Proposta patrimonial';deck.title='Proposta de '+(m.client.name||'cliente');deck.company='GTF Capital';deck.lang='pt-BR';deck.theme={headFontFace:'Georgia',bodyFontFace:'Arial',lang:'pt-BR'};
 const pages=paginasProposta(m);
 for(const [i,p]of pages.entries()){
 const s=deck.addSlide();s.background={color:p.cover?navy:paper};
 const tx=(t,x,y,w,h,size,color=ink,bold=false)=>s.addText(String(t||''),{x,y,w,h,fontSize:size,color,bold,fontFace:'Arial',margin:0,breakLine:false,vertAnchor:'top',fit:'shrink'});
 if(p.cover){tx('GTF CAPITAL  /  ASSESSORIA PATRIMONIAL',.7,.6,12,.3,11,'A4B0D1',true);tx('PROPOSTA DE',.7,2.65,12,.65,36,'FFFFFF',true);tx('REALOCAÇÃO',.7,3.4,12,.7,36,blue,true);tx(p.body,.7,4.7,12,.6,25,'FFFFFF',true);tx(p.subtitle,.7,5.45,12,.8,16,'C6CEE1');tx(`Referência: ${(m.client.refDate||'').split('-').reverse().join('/')}  |  Capital ${dinheiro(m.investTotal)}`,.7,6.9,12,.3,10,'A4B0D1');continue;}
 tx('GTF CAPITAL',.7,.35,11,.25,10,muted,true);tx(p.tables?'Patrimônio e alocação':p.title,.7,.8,12,.65,29,ink,true);let y=1.6;if(p.subtitle){tx(p.subtitle,.7,y,12,.6,12,muted);y+=.7;}
 if(p.metrics){p.metrics.forEach(([label,value],j)=>{tx(label,.7+j*4,y,3.8,.35,12,muted);tx(value,.7+j*4,y+.45,3.8,.6,26,blue,true);});y+=1.3;}
 if(p.body)tx(p.body,.7,y,11.9,6.75-y,16);
 if(p.tables)p.tables.forEach((t,j)=>{const x=.7+j*6.1;tx(t.title,x,1.65,5.8,.7,20,blue,true);tx(t.subtitle,x,2.45,5.8,.8,11,muted);s.addTable([t.headers.map(text=>({text,options:{bold:true,color:'FFFFFF',fill:navy}})),...t.rows],{x,y:3.4,w:5.8,fontFace:'Arial',fontSize:10,color:ink,border:{type:'solid',pt:.3,color:'E5E9F0'},margin:.07,rowH:.32});});
 if(p.rows)s.addTable([p.headers.map(text=>({text,options:{bold:true,color:'FFFFFF',fill:navy}})),...p.rows],{x:.7,y,w:11.9,h:4.55,fontFace:'Arial',fontSize:11,color:ink,fill:'FFFFFF',border:{type:'solid',pt:.4,color:'E5E9F0'},margin:.08,rowH:.34,autoPage:true,autoPageRepeatHeader:true,autoPageSlideStartY:1.5});
 tx(`${m.client.name||'Cliente'} · Confidencial`,.7,7.08,10,.2,9,muted);tx(`${i+1} / ${pages.length}`,12,7.08,.7,.2,9,muted);
 }
 if(download)await deck.writeFile({fileName:fileName(m)+'.pptx'});return deck;
}
