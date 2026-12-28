// The editable table is the only copy of the observations. Neither the SVG nor
// the legend is persisted, so changing a cell always changes the next render.
export const chartNames={pie:'饼图',line:'折线图',bar:'柱状图'};
export type ChartKind=keyof typeof chartNames;
export type WorkChart={kind:ChartKind;unit:string;source:string;caption:string};

const field=(s:unknown,max:number)=>typeof s==='string'?s.replace(/[\x00-\x1F]/g,' ').trim().slice(0,max):'';
export function readWorkChart(value:unknown):WorkChart|undefined{
 if(!value||typeof value!=='object')return;
 const {kind,unit,source,caption}=value as Partial<WorkChart>;
 if(kind!=='pie'&&kind!=='line'&&kind!=='bar')return;
 return {kind,unit:field(unit,20),source:field(source,160),caption:field(caption,200)};
}
export function chartSeries(cells:string[][],chart:WorkChart){
 if(cells.length<3||cells.length>15||cells.some(row=>row.length!==2)||
   cells[0].some(label=>!label.trim()))return;
 const labels=new Set<string>(),points:{label:string;value:number;display:string}[]=[];
 let total=0;
 for(const row of cells.slice(1)){
   const label=row[0]?.trim(),display=row[1]?.trim();
   if(!label||label.length>60||labels.has(label)||!display||
     !/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(display))return;
   const value=Number(display.replace(/,/g,''));
   if(!Number.isFinite(value)||Math.abs(value)>1e14||value!==0&&Math.abs(value)<1e-8||chart.kind==='pie'&&value<0)return;
   labels.add(label);points.push({label,value,display});total+=value;
 }
 if(chart.kind==='pie'&&(total<=0||/^(?:%|％|百分比|百分数)$/.test(chart.unit)&&Math.abs(total-100)>1e-6))return;
 return {points,total};
}

// Some writing adapters return a sourced two-column matrix with unit and
// caption but omit the plot kind. Only classify clearly labelled comparisons.
export function evidenceChart(cells:string[][],metadata:Record<string,unknown>){
 if(!metadata.source||metadata.kind!==undefined||metadata.chart!==undefined||cells[0]?.length!==2||
    cells.slice(1).some(([name])=>/^(?:合计|总计|小计|总数|全部|总和|平均|平均值|total)$/iu.test(name)))return;
 const [group,metric]=cells[0];
 const unit=field(metadata.unit,20)||metric.match(/[（(]([^()（）]{1,12})[）)]$/u)?.[1];
 if(!unit)return;
 let kind:ChartKind;
 if(/占比|份额|构成/u.test(metric)&&/^(?:%|％|百分比|百分数)$/.test(unit))kind='pie';
 else if(/^(?:时间|时段|年份|年度|月份|日期|季度|周次|小时)$/u.test(group))kind='line';
 else if(/^(?:类别|分类|类型|组别|地区|区域|城市|产品|品牌|方案|渠道|门店|样本组)$/u.test(group))kind='bar';
 else return;
 return readWorkChart({...metadata,unit,kind});
}

type Series=NonNullable<ReturnType<typeof chartSeries>>;
const palette=['#2959a5','#20a093','#efa049','#885da3','#ca5867','#61a5db','#77965a','#c67e55','#244376','#549e76','#b98daf','#879ad5','#42818c','#c9a03f'];
const xml=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const round=(value:number)=>Number(value.toFixed(3));
// Estimate label width in ems, allowing a full date to fit without crowding
// adjacent values. The original text remains in title, desc and the table.
function short(label:string,space:number){
 const chars=Array.from(label);
 const width=(c:string)=>/^[0-9 .,+%:/-]$/.test(c)?0.64:1;
 if(chars.reduce((n,c)=>n+width(c),0)<=space)return label;
 const last=chars.at(-1)!;
 let left=space-width(last)-1,head='';
 for(const c of chars){left-=width(c);if(left<0)break;head+=c}
 return head+'…'+last;
}
const compact=(n:number)=>Math.abs(n)>=1e8?Number((n/1e8).toPrecision(4))+'亿':
 Math.abs(n)>=1e4?Number((n/1e4).toPrecision(4))+'万':String(Number(n.toPrecision(5)));
const text=(x:number,y:number,s:string,anchor='middle',color='#465e76',size=18,weight=500)=>
 '<text x="'+round(x)+'" y="'+round(y)+'" text-anchor="'+anchor+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'">'+xml(s)+'</text>';
const pointTitle=(p:Series['points'][number],unit:string)=>'<title>'+xml(p.label+' · '+p.display+unit)+'</title>';

function piePlot({points,total}:Series,unit:string){
 const height=Math.max(310,points.length*34+30),cy=height/2,r=128;
 let angle=-Math.PI/2;
 const pos=(a:number)=>round(156+Math.cos(a)*r)+' '+round(cy+Math.sin(a)*r);
 const body=points.map((p,i)=>{
   const start=angle,share=p.value/total;
   angle+=Math.PI*2*share;
   const color=palette[i],y=cy+(i-(points.length-1)/2)*34;
   const shape=!share?'':share===1?'<circle cx="156" cy="'+cy+'" r="'+r+'"/>':
     '<path stroke="#fff" stroke-width="2" d="M156 '+cy+' L'+pos(start)+' A128 128 0 '+(share>.5?1:0)+' 1 '+pos(angle)+' Z"/>';
   const ratio=Number((share*100).toFixed(1))+'%';
   const percent=unit==='%'||unit==='％';
   const value=compact(p.value)+(percent?'%':'');
   return '<g fill="'+color+'">'+pointTitle(p,unit)+shape+'<rect x="326" y="'+(y-6)+'" width="12" height="12" rx="3"/>'+
     text(351,y+6,short(p.label,percent?10:7),'start','#27445e',19)+text(percent?688:603,y+6,value,'end','#1a3858',18,600)+
     (percent?'':text(696,y+6,ratio,'end'))+'</g>';
 }).join('');
 return {body,height};
}

function axisPlot({points}:Series,{kind,unit}:WorkChart){
 const bar=kind==='bar',n=points.length,values=points.map(p=>p.value);
 const floor=Math.min(0,...values),ceil=Math.max(0,...values),raw=(ceil-floor||1)/4;
 const scale=10**Math.floor(Math.log10(raw)),step=scale*([1,2,2.5,5,10].find(x=>x*scale>=raw)??10);
 const bottom=Math.floor(floor/step),top=Math.ceil(ceil/step)||(!floor?1:0);
 const left=106,width=558,plotHeight=226;
 const y=(v:number)=>round(36+plotHeight*(top-v/step)/(top-bottom));
 const x=(i:number)=>round(left+width*(bar?(i+.5)/n:i/(n-1)));
 const stride=Math.ceil(n/7);
 const spacing=width/(bar?n:n-1)*stride;
 const labelSpace=Math.min(10,(spacing-10)/18);
 const grid=Array.from({length:top-bottom+1},(_,i)=>{
   const tick=step*(bottom+i),at=y(tick);
   return '<path d="M'+left+' '+at+'h'+width+'" stroke="'+(tick===0?'#97a9bb':'#dce5ef')+'"/>'+
     text(left-12,at+6,compact(tick),'end','#597087',16);
 }).join('');
 const line=bar?'':'<path fill="none" stroke="#2c61ad" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" d="'+
   points.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p.value)).join(' ')+'"/>';
 const w=Math.min(56,round(width/n*.6));
 const shapes=points.map((p,i)=>{
   const cx=x(i),cy=y(p.value),latest=i===n-1;
   const show=latest||i%stride===0&&i+stride<n;
   const color=latest?'#117e76':'#305eaa';
   const shape=bar?'<rect x="'+(cx-w/2)+'" y="'+Math.min(cy,y(0))+'" width="'+w+'" height="'+round(Math.abs(cy-y(0)))+'" rx="3" fill="'+color+'"/>':
     '<circle cx="'+cx+'" cy="'+cy+'" r="6" stroke="'+color+'" stroke-width="3" fill="#fff"/>';
   const value=compact(p.value);
   const size=Math.min(19,(spacing-6)/(value.length*.66));
   const labelX=Math.min(cx,713-labelSpace*9);
   return '<g>'+pointTitle(p,unit)+shape+(show?text(cx,cy+(p.value>=0?-15:24),value,'middle',color,size,650)+
     text(labelX,313,short(p.label,labelSpace)):'')+'</g>';
 }).join('');
 return {body:grid+line+shapes,height:336};
}

// Generate only known SVG primitives. User-provided strings go into escaped
// text nodes. The editor uses an image URL, the standalone file uses inline SVG.
export function chartSvg(cells:string[][],config:WorkChart,title:string){
 const chart=readWorkChart(config);
 const series=chart&&chartSeries(cells,chart);
 if(!chart||!series)return;
 const {body,height}=chart.kind==='pie'?piePlot(series,chart.unit):axisPlot(series,chart);
 const name=title+' · '+chartNames[chart.kind]+(chart.unit?'（'+chart.unit+'）':'');
 const description=series.points.map(p=>p.label+' '+p.display+chart.unit).join('，');
 return '<svg xmlns="http://www.w3.org/2000/svg" role="img" data-chart="'+chart.kind+'" aria-label="'+xml(name)+'" viewBox="0 0 720 '+height+'" font-family="system-ui, sans-serif" style="font-variant-numeric:tabular-nums">'+
   '<title>'+xml(name)+'</title><desc>'+xml(description)+'</desc>'+body+'</svg>';
}
