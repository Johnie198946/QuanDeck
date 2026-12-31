import type {NotePage,PageBook} from './notePages';
import {pageGraphic,staticSvg} from './pageGraphics';

type Layout='流程'|'对比'|'分层'|'并列';
type Label={name:string;detail:string};
const ink='#17283A',muted='#44586D',rule='#BAC8D6';
const accentDefault='#176D78';
const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const clean=(s:string)=>s.replace(/(?:\*\*|__|\x60)/g,'').replace(/[。；;]$/u,'').trim();

// Use only an explicit colour from artwork adopted in this manuscript.
// Do not persist a profile, reuse imported text, or probe any external source.
export function manuscriptAccent(book?:PageBook){
  if(!book?.graphics?.length)return accentDefault;
  const ids=new Set([...(book.mainGraphics??[]),...book.items.flatMap(p=>p.hidden?[]:p.graphics??[])]);
  for(const g of book.graphics){
    if(!ids.has(g.id)||!staticSvg(g.source))continue;
    for(const m of g.source.matchAll(/\b(?:fill|stroke|stop-color)=["'](#[0-9a-f]{6})["']/gi)){
      const rgb=m[1].slice(1).match(/../g)!.map(c=>parseInt(c,16));
      const [r,green,b]=rgb;
      if(Math.max(...rgb)-Math.min(...rgb)<50||r*.299+green*.587+b*.114>160)continue;
      return m[1].toUpperCase();
    }
  }
  return accentDefault;
}

export function slideDiagram(page:Pick<NotePage,'title'|'body'>){
  if(page.body.length>12000||/^(?:\x60{3}|~~~)|<svg\b/im.test(page.body))return;
  const lines=page.body.split('\n').map(s=>clean(s.trim())).filter(Boolean);
  const hint=lines.find(s=>/^(?:画面|画面建议|图示|图表|版式|布局|配图|视觉建议)\s*[:：]/u.test(s))
    ?.replace(/^[^:：]+[:：]\s*/u,'')??'';
  if(/(?:无需|不用|不要|不需|不放|不画|纯文字|仅文字|实拍|照片|截图|柱状图|折线图|饼图|散点图|表格|地图)/u.test(hint))return;
  const relation=hint||page.title;
  const type:Layout=/对比|比较|前后|左右|对照|\bvs\.?\b/iu.test(relation)?'对比':
    /分层|层级|架构|层次|堆叠/u.test(relation)?'分层':
    /流程|步骤|链路|路径|旅程|时间线|时间轴|阶段|→|->|⇒/u.test(relation)?'流程':'并列';
  const points=lines.flatMap(s=>{
    const match=/^(?:[-*+•·・]\s*|\d+[.)、）]\s*|要点\s*\d*\s*[:：]\s*)(.+)$/u.exec(s);
    return match&&!/^(?:素材|来源|证据|画面|待补|待核|图源|依据)/u.test(match[1])?[match[1]]:[];
  });
  const flow=hint.replace(/^.*?(?:流程(?:图)?|路径|步骤|链路|时间线|时间轴|分层|架构图|对比(?:图)?)\s*[，,、：:，]\s*/u,'')
    .split(/\s*(?:→|->|⇒|⟶)\s*/u);
  const enumeration=lines.find(line=>/^(?:结论|要点|内容)\s*[:：]/u.test(line)&&line.includes('、'))
    ?.split(/[。；]/u).find(s=>s.includes('、'))?.replace(/^(?:(?:结论|要点|内容)\s*[:：])?\s*(?:包括|包含|重点关注|突出|展示|强化|分别是|分为)?\s*[:：]?\s*/u,'')
    .split(/\s*、\s*/u);
  const list=enumeration?.every(v=>v.length<=16&&!/[，。!?：]|^P\d/i.test(v))?enumeration:[];
  const labels=type==='流程'&&flow.length>1?flow:points.length>1?points:list;
  if(labels.length<2||labels.length>5||type==='对比'&&labels.length!==2||
    labels.some(s=>!s.trim()||s.length>80||/待核实|待补充|^https?:|\]\(|^\[.\]/iu.test(s)))return;
  const data=labels.map(text=>{
    const parts=clean(text).match(/^(.{1,16}?)(?:：|:\s+|[，,；;]|\s+—\s+)\s*(.+)$/u);
    return {name:parts?.[1].trim()||clean(text),detail:parts?.[2].trim()||''};
  });
  if(data.some(item=>!item.name)||new Set(data.map(item=>item.name)).size<2)return;
  return {type,data};
}

function wrap(text:string,width:number,size:number){
  const lines:string[]=[];
  let line='',used=0;
  const unit=(c:string)=>/^[\x20-\x7e]$/.test(c)?(/[MW@%&]/.test(c)?0.95:0.62):1.04;
  for(const word of text.match(/[a-zA-Z0-9]+|./gu)??[]){
    const w=Array.from(word).reduce((n,c)=>n+unit(c)*size,0);
    if(w>width)return;
    if(used+w>width&&line){lines.push(line.trim());line='';used=0}
    line+=word;used+=w;
  }
  if(line)lines.push(line.trim());
  return lines;
}

function textBlock({name,detail}:Label,x:number,y:number,width:number,align:'start'|'middle',maxHeight:number){
  for(const size of [48,44,40,36,32]){
    const secondary=Math.floor(size*.76),headline=wrap(name,width,size),body=wrap(detail,width,secondary);
    if(!headline||!body)continue;
    const h=headline.length*size*1.32+(body.length?16+body.length*secondary*1.48:0);
    if(h>maxHeight)continue;
    const text=(line:string,top:number,px:number,bold:boolean)=>
      '<text x="'+x+'" y="'+Math.round(top)+'" text-anchor="'+align+'" font-size="'+px+'" font-weight="'+(bold?650:400)+'" fill="'+(bold?ink:muted)+'">'+esc(line)+'</text>';
    return {height:h,svg:headline.map((s,i)=>text(s,y+size*(1+i*1.32),size,true)).join('')+
      body.map((s,i)=>text(s,y+headline.length*size*1.32+16+secondary*(1+i*1.48),secondary,false)).join('')};
  }
}

// Transparent groups remain editable when pasted onto a slide. Only source
// labels become text. Geometry never encodes unverified quantities.
export function illustratedPage(page:Pick<NotePage,'title'|'body'>,accent=accentDefault){
  const diagram=slideDiagram(page);
  if(!diagram||!/^#[0-9a-f]{6}$/i.test(accent))return;
  const {type,data}=diagram,n=data.length;
  const parts:string[]=[];
  let height=0;
  const span=1400/n;
  for(const [i,item] of data.entries()){
    const x=20+span*(i+.5);
    let art='',block;
    if(type==='分层'){
      const y=24+i*142,dx=48;
      art='<path d="M40 '+(y+dx)+' l98 -48 h344 l-98 48z" fill="'+accent+'" fill-opacity="'+(1-i*.13)+'"/>'+
        '<path d="M40 '+(y+dx)+' h344 v27 H40z" fill="'+accent+'" fill-opacity=".32"/>'+
        '<path d="M384 '+(y+dx)+' l98 -48 v27 l-98 48z" fill="'+accent+'" fill-opacity=".56"/>'+
        '<path d="M505 '+(y+40)+' h90" stroke="'+rule+'" stroke-width="3"/><circle cx="595" cy="'+(y+40)+'" r="6" fill="'+accent+'"/>';
      block=textBlock(item,628,y-5,784,'start',130);
      height=n*142+26;
    }else if(type==='流程'){
      art='<circle cx="'+x+'" cy="104" r="76" fill="'+accent+'" fill-opacity=".09"/>'+
        '<circle cx="'+x+'" cy="104" r="57" fill="'+accent+'"/>'+
        '<text x="'+x+'" y="119" text-anchor="middle" font-size="44" font-weight="650" fill="#FFFFFF">'+String(i+1).padStart(2,'0')+'</text>';
      if(i<n-1)art+='<path d="M'+(x+83)+' 104 H'+(x+span-88)+' m-16 -16 16 16 -16 16" stroke="'+accent+'" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>';
      block=textBlock(item,x,211,span-35,'middle',260);
      height=Math.max(height,241+(block?.height??0));
    }else if(type==='对比'){
      const hue=i===0?muted:accent;
      const shift=i?'translate(1440 0) scale(-1 1)':'translate(0 0)';
      art='<g transform="'+shift+'"><path d="M40 38 H592 Q617 38 632 68 L696 190 632 312 Q617 342 592 342 H40 Q20 342 20 322 V58 Q20 38 40 38 Z" fill="'+hue+'" fill-opacity=".085"/>'+
        '<path d="M598 41 Q619 42 632 68 L696 190 632 312 Q618 340 598 340" fill="none" stroke="'+hue+'" stroke-linejoin="round" stroke-linecap="round" stroke-width="9"/>'+
        '<path d="M297 39 h84" stroke="'+hue+'" stroke-width="10" stroke-linecap="round"/></g>';
      const measure=textBlock(item,0,0,560,'middle',234);
      if(!measure)return;
      block=textBlock(item,i?1101:339,181-measure.height/2,560,'middle',234);
      height=380;
    }else{
      const centre=x;
      art='<path d="M'+(centre-span*.35)+' 71 h'+(span*.7)+'" stroke="'+rule+'" stroke-width="3"/>'+
        '<circle cx="'+centre+'" cy="71" r="24" fill="'+accent+'" fill-opacity=".12"/>'+
        '<circle cx="'+centre+'" cy="71" r="11" fill="'+accent+'"/>';
      block=textBlock(item,centre,120,span-48,'middle',280);
      height=Math.max(height,166+(block?.height??0));
    }
    if(!block)return;
    parts.push('<g id="part-'+(i+1)+'">'+art+block.svg+'</g>');
  }
  const name=page.title+' · '+type+'图';
  return pageGraphic('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 '+Math.ceil(height)+'" font-family="PingFang SC, Microsoft YaHei, sans-serif"><title>'+esc(name)+'</title>'+parts.join('')+'</svg>',name);
}
