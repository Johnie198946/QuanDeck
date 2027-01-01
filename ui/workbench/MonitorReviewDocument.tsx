import { blobFromBytes } from '../../src/data/blobFromBytes';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
type MarkdownNode = {type:string; tagName?:string; children?:MarkdownNode[]; value?:string;
  position?:{start:{line:number;column:number}};properties?:Record<string,unknown>};
import { FigureCode } from '../../src/components/runtime/FigureCode';
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { PreviewBody } from '../../src/components/runtime/AttachmentPreview';
import { htmlText, isReviewSourceFile } from './monitorFile';
import type { Anchor, ReviewMark, Segment } from './monitorAnnotations';

type Props={markdown?:boolean;data:RuntimeAttachmentPreview;file:string;page:number;onPage:(page:number)=>void;mode:'layout'|'text';onMode:(m:'layout'|'text')=>void;
  marks:ReviewMark[];draft?:Anchor; selecting?:boolean;onDraft:(anchor:Anchor)=>void;onPick:(id:string)=>void;current?:string;canAnnotate?:boolean};
type Rect=NonNullable<Anchor['rect']>;
export const MonitorReviewDocument = memo(function MonitorReviewDocument({markdown,data,file,page,onPage,mode,onMode,marks,draft,selecting,onDraft,onPick,current,canAnnotate=true}:Props) {
  const paper=useRef<HTMLDivElement>(null), picture=useRef<HTMLDivElement>(null);
  const start=useRef<[number,number]|null>(null),[box,setBox]=useState<Rect>(),[pos,setPos]=useState<[number,number]>([.5,.5]);
  const [url,setUrl]=useState(''),[imageError,setImageError]=useState(false);
  useEffect(()=>{if(data.kind!=='image')return;const src=URL.createObjectURL(blobFromBytes(data.bytes, data.mime));setUrl(src);return()=>URL.revokeObjectURL(src);},[data]);
  const html=useMemo(()=>data.kind==='html'&&mode==='text'?htmlText(data.html):[],[data,mode]);
  const here=marks.filter(m=>m.anchor.file===file&&m.anchor.page===page);
  function block(part:string,value:string,label:string,base=0,key=part) {
    const fragments = here.map(mark => ({id:mark.id, anchor:mark.anchor, number:marks.indexOf(mark)+1}));
    if(draft?.file===file && draft.page===page) fragments.push({id:'draft',anchor:draft,number:0});
    const intervals = fragments.flatMap(fragment => {
      const segments=fragment.anchor.segments ?? [];
      return segments.filter(segment=>segment.part===part && segment.end>base && segment.start<base+value.length)
        .map(segment=>({...fragment, from:Math.max(0,segment.start-base), to:Math.min(value.length,segment.end-base),
          pin:segment===segments.at(-1) && segment.end<=base+value.length}));
    });
    const points=[...new Set([0,value.length,...intervals.flatMap(interval=>[interval.from,interval.to])])].sort((a,b)=>a-b);
    return <span className="qmr-selectable" data-part={part} data-part-label={label} data-part-offset={base||undefined} key={key}>
      {points.slice(0,-1).map((start,index)=>{
        const end=points[index+1], covering=intervals.filter(interval=>interval.from<=start && interval.to>=end);
        const text=value.slice(start,end);
        if(!covering.length)return text;
        return <span key={start}><mark data-picked={covering.some(item=>item.id===current || item.id==='draft')||undefined}>{text}</mark>
          {covering.filter(item=>item.pin && item.to===end).map(item=>item.id==='draft'
            ? <i key="draft" data-review-anchor="draft" className={'qmr-draft-pin'+(selecting?' is-selecting':'')} aria-hidden="true"/>
            : <button type="button" className="qmr-text-pin" key={item.id} data-review-anchor={item.id} data-number={item.number}
                aria-label={'查看第 '+item.number+' 条注释'} onClick={()=>onPick(item.id)}/>)}</span>;
      })}
    </span>;
  }
  function capture(event:React.SyntheticEvent) {
    if ((event.target as Element).closest('button, input, select, textarea')) return;
    if (!canAnnotate) return;
    const sel=window.getSelection();
    if(!sel||sel.isCollapsed||!sel.rangeCount||!paper.current)return;
    const range=sel.getRangeAt(0);
    if(!paper.current.contains(range.startContainer)||!paper.current.contains(range.endContainer))return;
    const parts:Segment[]=[];const labels:string[]=[];
    for(const node of paper.current.querySelectorAll<HTMLElement>('[data-part]')){
      if(!range.intersectsNode(node))continue;
      const size=node.textContent?.length??0;
      const offset=(container:Node,n:number)=>{const prefix=document.createRange();prefix.selectNodeContents(node);prefix.setEnd(container,n);return prefix.toString().length;};
      const from=node.contains(range.startContainer)?offset(range.startContainer,range.startOffset):0;
      const to=node.contains(range.endContainer)?offset(range.endContainer,range.endOffset):size;
      if(to>from){const base=Number(node.dataset.partOffset??0);parts.push({part:node.dataset.part!,start:from+base,end:to+base});labels.push(node.dataset.partLabel!);}
    }
    if(parts.length)onDraft({file,name:data.name,page,part:parts[0].part,segments:parts,quote:sel.toString().trim().slice(0,300),
      label:labels.length===1?labels[0]:labels[0]+' 至 '+labels.at(-1)});
  }
  // Keep source-line offsets stable when Markdown punctuation is removed by the renderer.
  function anchorMarkdown() {
    return (tree:MarkdownNode) => {
      function attach(parent:MarkdownNode) {
        if(!parent.children)return;
        parent.children=parent.children.flatMap((node):MarkdownNode[]=>{
          if(node.type==='element' && !['pre','code','script','style'].includes(node.tagName??''))attach(node);
          if(node.type!=='text' || !node.position || !node.value?.trim())return [node];
          const {line,column}=node.position.start;
          return node.value.split('\n').flatMap((value,index):MarkdownNode[]=>{
            const number=line+index, offset=index===0 ? column-1 : 0;
            const span:MarkdownNode={type:'element',tagName:'span',properties:{dataSourceLine:number,dataSourceOffset:offset},
              children:[{type:'text',value}]};
            return index ? [{type:'text',value:'\n'},span] : [span];
          });
        });
      }
      attach(tree);
    };
  }
  function point(e:PointerEvent<HTMLDivElement>):[number,number]{const r=e.currentTarget.getBoundingClientRect();const clip=(v:number)=>Math.max(0,Math.min(1,v));return [clip((e.clientX-r.left)/r.width),clip((e.clientY-r.top)/r.height)];}
  function rect(a:[number,number],b:[number,number]):Rect{return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])];}
  function useArea(r:Rect){onDraft({file,name:data.name,page,part:'image',rect:r,label:'图片位置 '+Math.round(r[0]*100)+'%, '+Math.round(r[1]*100)+'%'});}
  function style(r:Rect){return {left:r[0]*100+'%',top:r[1]*100+'%',width:r[2]*100+'%',height:r[3]*100+'%'};}
  const pages=data.kind==='slides'?data.slides.length:data.kind==='spreadsheet'?data.sheets.length:0;
  const diff = /\.(?:patch|diff)$/i.test(data.name);
  const sheet=data.kind==='spreadsheet'?data.sheets[page]:undefined;
  const column=(n:number)=>{let v=n+1,name='';while(v){v--;name=String.fromCharCode(65+v%26)+name;v=Math.floor(v/26);}return name;};
  return <div className="qmr-paper" ref={paper} onPointerUp={capture} onKeyUp={capture}>
    {data.kind==='html'&&<div className="qmr-mode" role="group" aria-label="网页预览方式">
      <button aria-pressed={mode==='layout'} onClick={()=>onMode('layout')}>原始版面</button><button aria-pressed={mode==='text'} onClick={()=>onMode('text')}>选择文字</button></div>}
    {data.kind==='html'&&mode==='layout'&&<PreviewBody data={data} artifactId={file}/>}
    {data.kind==='html'&&mode==='text'&&<div className="qmr-page">{html.length?html.map((s,i)=><p key={i}>{block('html'+i,s,'第 '+(i+1)+' 段')}</p>):<p>网页没有可选择的文字。</p>}</div>}
    {data.kind==='text'&&markdown&&<article className="qmr-page qmr-prose">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[anchorMarkdown]} components={{
        pre:FigureCode,
        span:({node,children})=>{
          const line=Number(node?.properties.dataSourceLine ?? 0);
          const offset=Number(node?.properties.dataSourceOffset ?? 0);
          return line && typeof children==='string' ? block('line'+(line-1),children,'第 '+line+' 行',offset,line+':'+offset) : <span>{children}</span>;
        },
        a:({href,children})=>href?.startsWith('https://') || href?.startsWith('http://') ? <a href={href} target="_blank" rel="noreferrer">{children}</a>:<span>{children}</span>,
        img:({alt})=><span>{alt}</span>,
      }}>{data.text}</ReactMarkdown></article>}
    {data.kind==='text'&&!markdown&&(isReviewSourceFile(data.name)
      ? <div className="qmr-source-file" aria-label={data.name}>
        {data.text.split('\n').map((line, i) => {
          const change = diff && (/^(--- |\+\+\+ |@@)/.test(line) ? 'range' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : undefined);
          return <div className="qmr-source-line" key={i} data-line={i+1} data-change={change || undefined}>
            <code>{block('line'+i,line,'第 '+(i+1)+' 行')}</code>
          </div>;
        })}
      </div>
      : <div className="qmr-page">{data.text.split(/\n/).map((s,i)=><p key={i}>{block('line'+i,s,'第 '+(i+1)+' 行')}</p>)}</div>)}
    {data.kind==='image'&&!imageError&&<div className="qmr-image-wrap"><div className="qmr-image" ref={picture} tabIndex={canAnnotate?0:undefined} role="group" aria-label={canAnnotate?'图片批注位置':'图片及已有批注'} aria-describedby={canAnnotate?'qmr-image-help':undefined}
      onPointerDown={e=>{if(!canAnnotate||(e.target as Element).closest('button')||e.button!==0||!url)return;start.current=point(e);e.currentTarget.setPointerCapture(e.pointerId);setBox(rect(start.current,start.current));}}
      onPointerMove={e=>{if(start.current)setBox(rect(start.current,point(e)));}} onPointerCancel={()=>{start.current=null;setBox(undefined);}}
      onPointerUp={e=>{if(!start.current)return;const r=rect(start.current,point(e));start.current=null;setBox(undefined);useArea(r);}}
      onKeyDown={e=>{if(!canAnnotate||e.target!==e.currentTarget)return;const d:Record<string,[number,number]>={ArrowUp:[0,-.05],ArrowDown:[0,.05],ArrowLeft:[-.05,0],ArrowRight:[.05,0]};if(d[e.key]){e.preventDefault();setPos([Math.max(0,Math.min(1,pos[0]+d[e.key][0])),Math.max(0,Math.min(1,pos[1]+d[e.key][1]))]);}else if(e.key==='Enter'){e.preventDefault();useArea([pos[0],pos[1],0,0]);}}}>
      {url&&<img src={url} alt={data.name} draggable={false} onError={()=>setImageError(true)}/>}
      <span className="qmr-cursor" style={{left:pos[0]*100+'%',top:pos[1]*100+'%'}}/>
      {here.filter(m=>m.anchor.rect).map(m=><button className="qmr-pin" data-review-anchor={m.id} key={m.id} style={style(m.anchor.rect!)} aria-label={'定位批注 '+(marks.indexOf(m)+1)} onClick={()=>onPick(m.id)}><b>{marks.indexOf(m)+1}</b></button>)}
      {(box||draft?.file===file&&draft.rect)&&<span className="qmr-rect" data-review-anchor={box?undefined:"draft"} style={style((box||draft!.rect)!)}/>}</div>
      {canAnnotate&&<p id="qmr-image-help">点选或拖选图片区域。键盘可用方向键定位，Enter 选择。</p>}</div>}
    {imageError&&<p role="alert">图片无法读取，请下载原文件查看。</p>}
    {pages>0&&<div className="qmr-pagination">{sheet&&data.kind==='spreadsheet'?<label>工作表 <select aria-label="工作表" value={page} onChange={e=>onPage(Number(e.target.value))}>{data.sheets.map((s,i)=><option value={i} key={i}>{s.name}</option>)}</select></label>
      : <><button disabled={page<=0} onClick={()=>onPage(page-1)}>上一页</button><span>{page+1} / {pages}</span><button disabled={page>=pages-1} onClick={()=>onPage(page+1)}>下一页</button></>}</div>}
    {data.kind==='slides'&&<div className="qmr-page qmr-slide">{data.slides[page]?.length?data.slides[page].map((s,i)=>i===0?<h3 key={i}>{block('slide'+i,s,'第 '+(page+1)+' 张 · 标题')}</h3>:<p key={i}>{block('slide'+i,s,'第 '+(page+1)+' 张 · 第 '+(i+1)+' 段')}</p>):<p>此页没有可预览的文字。</p>}</div>}
    {data.kind==='document'&&<div className="qmr-page">{data.blocks.map((b,i)=>b.kind==='table'?<div className="qmr-table-scroll" key={i}><table><tbody>{b.rows.map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k}>{block('d'+i+'r'+j+'c'+k,cell,'表格 '+(i+1)+' · '+column(k)+(j+1))}</td>)}</tr>)}</tbody></table></div>:b.kind==='heading'?<h3 key={i}>{block('d'+i,b.text,'标题 '+(i+1))}</h3>:<p key={i}>{block('d'+i,b.text,'第 '+(i+1)+' 段')}</p>)}</div>}
    {sheet&&<div className="qmr-table-scroll"><table><thead><tr><th scope="col">行</th>{Array.from({length:Math.max(1,...sheet.rows.map(row=>row.cells.length))},(_,i)=><th scope="col" key={i}>{column(i)}</th>)}</tr></thead>
      <tbody>{sheet.rows.map((row,i)=><tr key={i}><th scope="row">{row.number}</th>{row.cells.map((c,j)=><td key={j} title={c.formula}>{block('r'+row.number+'c'+j,c.text,sheet.name+' · '+column(j)+row.number)}</td>)}</tr>)}</tbody></table></div>}
    {(data.kind==='video'||data.kind==='pdf')&&<PreviewBody data={data}/>}
    {data.note&&<p className="qmr-file-note">{data.note}</p>}{data.truncated&&<p className="qmr-file-note">预览已截取部分内容，完整内容可下载原文件。</p>}
  </div>;
});
