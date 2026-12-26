import React,{useEffect,useRef,useState} from 'react';
import {I,Btn,hostOf,Editable,Cover,useCloseOutside,type DialogType} from './common';
import {type Note,type Offer,type Quote,type Block,type Project,block,type WorkLink,type WorkReference} from './model';
import {acceptNotePaste} from '../../../src/components/knowledge/notePaste';
import type {ClipboardPaste} from '../../../src/data/notePaste';
import {CardGlyph} from '../../../src/components/knowledge/SentenceCard';
import {blockLine,formattedBlock,markdown,workQuoteSelection} from '../../../src/data/workPaper';
import {useSidebar} from '../studio/StudioInspector';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {rangeOffset,useRemarkMarks} from './Remarks';
import type {WorkRemark} from '../../../src/data/workNote';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {Preview,Result} from './result';
import {occurrenceLabel,slotLabel} from '../../../src/data/projections/progressTargets';
import {pathFor} from '../../../src/data/projections/workWriting';

function savedTarget(n:Note,id?:string){
 const receipt=id&&n.info.deliveries?.[id];
 if(!receipt||!receipt.done||receipt.cancelled||!receipt.updates.length)return;
 const options=receipt.updates.map(x=>{
   if(x.schedule){
     const row=n.occurrences.find(o=>o.slot.key===x.schedule!.key&&o.task===x.task&&o.slot.projectId===x.schedule!.projectId);
     return row?occurrenceLabel(row):slotLabel(x.schedule)+' · 原关联已变化';
   }
   const task=n.tasks.find(t=>t.key===x.task);
   return task?pathFor(task)+' · 整项任务':'原任务不可用';
 });
 return {scope:options.length>1?'查看本次关联':receipt.updates[0].schedule?'查看关联日程':'查看任务',
   text:options.length>1?'已关联 '+options.length+' 处':options[0],title:options.join('\n')};
}
type Props={paste:(at:Pick<Quote,'id'|'before'|'start'|'end'>,input:ClipboardPaste)=>void;sourceNote?:()=>void;annotate:(q:Quote)=>void;marks?:WorkRemark[];format:(at?:number)=>void;n:Note;all:Project[];cursor:string;setCursor:(s:string)=>void;open:(v:DialogType,seed?:string)=>void;peek:(ids:WorkLink[])=>void;pending:(o?:Offer)=>void;apply:()=>void;edit:(b:Block,label?:string)=>void;title:(t:string)=>void;add:(b:Block,split?:number,end?:number)=>void;remove:(b:Block)=>void;quote:(q?:Quote)=>void;roll:(redo:boolean)=>void;toggle:()=>void;solo:boolean;go:(id:string)=>void;suggest:(s:string,k?:string,q?:Quote)=>void;message:(s:string)=>void;sourceTab:boolean;switchSource:(s:boolean)=>void;selectRef:(p:WorkReference)=>void};
export function focusBlock(id:string,start=true){
 const node=document.querySelector<HTMLElement>('[data-focus="'+id+'"]');
 if(!node)return;
 node.focus({preventScroll:true});const r=document.createRange();r.selectNodeContents(node);r.collapse(start);
 const s=getSelection();s?.removeAllRanges();s?.addRange(r);
 node.scrollIntoView({block:'nearest',behavior:'instant'})
}
function Heading({data,change,close}:{data?:Block;change:(level:number)=>void;close:()=>void}){
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(/^[0-6]$/.test(e.key)){e.preventDefault();change(Number(e.key))}else if(e.key==='Escape')close()};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key)},[data]);
 return <div className="popup headingPop">{['正文','一级标题','二级标题','三级标题','四级标题','五级标题','六级标题'].map((s,i)=><button key={i} aria-pressed={(data?.level||0)===i} onClick={()=>change(i)}><small>{i?'H'+i:'¶'}</small><span style={{fontSize:[14,19,17,16,15,14,13][i],fontWeight:i<4&&i?660:520}}>{s}</span><span className="grow"/>{(data?.level||0)===i&&<I n="check" size={14}/>}</button>)}</div>
}
export function SourceList({ids}:{ids:WorkLink[]}){
 return <div className="sourceList">{ids.map(({url,title,detail,checkedAt},i)=><a key={url+i} target="_blank" rel="noreferrer" href={url}><i>{i+1}</i><span><b>{title}</b><small>{hostOf(url)}{checkedAt&&' · 已读取原页'}{detail&&' · '+detail}</small></span><I n="external" size={15}/></a>)}</div>
}
export function Paper(props:Props){
 const side=useSidebar()!;
 const {n,all,open,peek,solo,go,edit,cursor,setCursor,pending,apply,sourceTab,switchSource}=props;
 const {blocks}=n.paper;
 useRemarkMarks(blocks,props.marks||[],sourceTab);
 const [typing,type]=useState('');
 const owner=all.find(p=>p.id===n.owner);
 const [pop,show]=useState(''),[sel,mark]=useState<Quote>(),[tracking,track]=useState(''),[menu,setMenu]=useState('');
 const scroller=useRef<HTMLDivElement>(null);
 const [floatStyle,moveFloat]=useState<React.CSSProperties>({});
 useEffect(()=>{const hide=(e:KeyboardEvent)=>{if(e.key==='Escape')mark(undefined)};document.addEventListener('keydown',hide);return()=>document.removeEventListener('keydown',hide)},[]);
 useCloseOutside(()=>{show('');setMenu('')},!!pop||!!menu);
 const active=blocks.find(b=>b.id===cursor);
 const head=active?.type==='h'?'H'+active.level:'正文',headers=blocks.filter(b=>b.type==='h');
 const tab=(v:boolean)=>{switchSource(v);show('')};
 function paste(event:React.ClipboardEvent<HTMLElement>){
   const field=(event.target as Element).closest<HTMLElement>('.editable[data-focus]');
   const b=field&&blocks.find(block=>block.id===field.dataset.focus);
   const selection=getSelection();
   if(!field||!b||b.code||!selection?.rangeCount)return;
   const range=selection.getRangeAt(0);
   if(!field.contains(range.commonAncestorContainer))return;
   const pre=range.cloneRange();
   pre.selectNodeContents(field);pre.setEnd(range.startContainer,range.startOffset);
   const start=pre.toString().length,end=start+range.toString().length;
   acceptNotePaste(event,input=>{
     if(!field.isConnected)return;
     if(b.text.slice(start,end)!==range.toString())throw Error('粘贴位置已变化，请重试。');
     mark(undefined);props.paste({id:b.id,start,end,before:b.text},input);
   },props.message);
 }
 function selection(){
   const s=getSelection();if(!s?.rangeCount||s.isCollapsed)return mark(undefined);
   const r=s.getRangeAt(0);
   const one=(x:Node)=>(x instanceof HTMLElement?x:x.parentElement)?.closest<HTMLElement>('[data-focus]');
   const field=one(r.startContainer);if(!field||one(r.endContainer)!==field)return mark(undefined);
   const b=blocks.find(x=>x.id===field.dataset.focus);
   if(!b||b.code||!['p','h'].includes(b.type))return mark(undefined);
   const pre=r.cloneRange();pre.selectNodeContents(field);pre.setEnd(r.startContainer,r.startOffset);
   const start=rangeOffset(b.text,field.textContent||'',s.toString(),pre.toString().length),end=start+s.toString().length;
   if(start<0)return mark(undefined);
   if(!s.toString().trim()||b.text.slice(start,end)!==s.toString())return mark(undefined);
   const bounds=(field.closest('.paragraph')||field).getBoundingClientRect(),rpos=r.getBoundingClientRect();
   const limit=scroller.current?.querySelector('.tools')?.getBoundingClientRect().bottom||0;
   const bottom=scroller.current?.getBoundingClientRect().bottom||innerHeight;
   const top=rpos.top>=limit+50?rpos.top-bounds.y-44:Math.min(bottom-47,rpos.bottom+6)-bounds.y;
   moveFloat({top,left:Math.min(Math.max(rpos.x-bounds.x,0),Math.max(0,bounds.width-398))});
   mark({id:b.id,range:s.toString(),start,end,before:b.text});
 }
 function carry(q=sel){
   if(!q)return;
   props.quote(q);mark(undefined);getSelection()?.removeAllRanges();
 }
 function annotate(quote?:Quote){
   try{
     const selection=quote&&workQuoteSelection(blocks,quote);
     if(quote&&!selection){props.message('原文已变化，请重新选择。');return}
     side.work({id:'annotation',selection});
     mark(undefined);
   }catch(error){props.message(error instanceof Error?error.message:'请先保存笔记。')}
 }
 function format(num:number){
  show('');mark(undefined);
  const node=active&&['h','p'].includes(active.type)?active:blocks.find(b=>['h','p'].includes(b.type));
  if(node&&node.text.includes('\n')){props.format(blockLine(blocks,blocks.indexOf(node)));return}
  if(!node){props.add(block(num?'h':'p','',{level:num||undefined}));return}
  edit({...node,prefix:undefined,type:num?'h':'p',level:num||undefined},'调整标题等级');
  requestAnimationFrame(()=>focusBlock(node.id,false));
 }
 function locate(){
   const node=scroller.current;if(!node)return;
   const top=node.getBoundingClientRect().top+110;
   const here=headers.filter(x=>(document.getElementById('b'+x.id)?.getBoundingClientRect().top??Infinity)<top).at(-1);
   track(node.scrollTop>10&&node.scrollTop+node.clientHeight>=node.scrollHeight-3?headers.at(-1)?.id||'':here?.id||'')
 }
 useEffect(()=>{locate()},[n.id,sourceTab]);
 const promptSelection=(s:string)=>{if(!sel)return;const q=sel;mark(undefined); getSelection()?.removeAllRanges();props.suggest(s,undefined,q)};
 const tools=<div className="tools" role="toolbar" aria-label="文档工具栏" data-pop="">
  <button className="format" onClick={()=>show(pop==='head'?'':'head')} title="段落与标题" aria-expanded={pop==='head'}>{head}<span>H1–H6</span><I n="chevron-down" size={13}/></button>
  {pop==='head'&&<Heading data={active} change={format} close={()=>show('')}/>}
  <i className="vline"/><button className="makeCard" onClick={()=>{if(sel)carry();open('cards',sel?.range)}}><CardGlyph/>一句话成卡</button>
  <button type="button" aria-label="排版与插入" title="格式刷、加粗、斜体、列表、链接、表格与附件" onClick={()=>props.format(active?blockLine(blocks,blocks.indexOf(active)):undefined)}><I n="paragraph" size={15}/>排版</button>
  <div className="relative"><button aria-expanded={pop==='insert'} onClick={()=>show(pop==='insert'?'':'insert')}><I n="plus" size={15}/>添加组件<I n="chevron-down" size={12}/></button>
  {pop==='insert'&&<div className="popup">{([['p','paragraph','新段落'],['matrix','table','空白表格'],['checklist','check-square','待办清单'],['photo','picture','找张照片'],['illustration','paintbrush','生成插画'],['flow','flow','画流程图']] as const).map(([k,i,t])=><button key={k} onClick={()=>{
   show('');if(k==='p')props.add(block('p',''));else if(k==='matrix')props.add(block(k,'新表格',{cells:[['项目','内容','备注'],['','',''],['','','']]}));else if(k==='checklist')props.add(block(k,'待办清单',{items:['新待办']}));else props.suggest(t,k)
  }}><I n={i}/>{t}</button>)}</div>}</div>
 <span className="grow"/>
 <Btn i="undo2" label="撤销" size={15} disabled={!n.undo.length} run={()=>props.roll(false)}/><Btn i="redo" label="重做" size={15} disabled={!n.redo.length} run={()=>props.roll(true)}/>
 <Btn i="toc" label="文档目录" run={()=>open('toc')} size={17}/>
 </div>;
 const pendingBlock=n.pending&&<Preview n={n} cursor={cursor} change={pending} source={peek} close={()=>pending()} apply={apply}/>;
 const urls=[...new Map([...n.info.sourceNote?.links||[],...n.chat.flatMap(m=>m.result?.work?.links||[]),...blocks.flatMap(b=>b.sources||[])].map(l=>[l.url,l])).values()];
 const savingAt=n.pending?.to.after;
 const paperFocus=(b:Block)=>{setCursor(b.id);if(sel&&sel.id!==b.id)mark(undefined)};
 return <main className="paperArea" aria-label="工作笔记正文"><header className="bar">
 {solo&&<Btn i="panel" label="展开批注与对话" cls="restore" run={props.toggle}><span>批注与对话</span></Btn>}
 <div className="pageTabs"><button aria-pressed={!sourceTab} onClick={()=>tab(false)}><I n="document" size={15}/>正文</button><button aria-pressed={sourceTab} onClick={()=>tab(true)}><I n="link" size={15}/>来源</button><i style={{transform:'translateX('+(sourceTab?100:0)+'%)'}}/></div>
 <span className="grow"/>
 {sel&&!sourceTab?<button className="accentBtn" onMouseDown={e=>e.preventDefault()} onClick={()=>carry()}><I n="message" size={14}/>带选段追问</button>:
 <button className="progressBtn" aria-label="快速写进展" onClick={()=>props.suggest('写进展')}><I n="pencil" size={15}/>写进展</button>}
 <NewScheduleTodo zone={Intl.DateTimeFormat().resolvedOptions().timeZone} sourceNoteId={n.id} initialProject={n.project?.project} initialSub={n.project?.sub}
   launcher={launch=><button className="progressBtn" aria-label="写日程" aria-haspopup="dialog" disabled={n.locked} onClick={()=>launch()}><I n="calendar-plus" size={15}/>写日程</button>}
   onSaved={()=>open('tasks')}/>
 <button className="taskBtn" onClick={()=>open('tasks')}><I n="check-square" size={15}/>项目任务{!!n.tasks.filter(t=>t.progress.some(x=>x.noteId===n.id)).length&&<b>{n.tasks.filter(t=>t.progress.some(x=>x.noteId===n.id)).length}</b>}</button></header>
 <div className="pageScroll scroll" ref={scroller} onScroll={locate} key={String(sourceTab)}>
 {sourceTab?<article className="paper sources"><h1>来源与参考</h1>
 {n.info.sourceNote&&<><h3>从这篇笔记整理</h3><button className="hintAct" disabled={!props.sourceNote} onClick={props.sourceNote}>
  <I n="document"/>{n.info.sourceNote.title} · {props.sourceNote?'打开原稿':'原稿不可用'}</button></>}
 <h3>项目摘录</h3>{!n.info.refs.length&&<p>没有额外引用其他项目。</p>}
 {n.info.refs.map(p=><div className="excerpt quote" key={p.key}><b>{p.title} · {p.label}</b><p>{p.text}</p><button aria-label={'引用《'+p.label+'》到正文'} onClick={()=>props.selectRef(p)}>引用到正文 <I n="arrow-right"/></button></div>)}
 <button className="hintAct" onClick={()=>open('references')}><I n="plus"/>管理参考项目</button>
 <h3>公开资料</h3>{!urls.length?<p>在左侧请助手查资料后，出处会留在这里。</p>:<SourceList ids={urls}/>}
 {blocks.flatMap(b=>b.images||[]).map((v,i)=>v.photo?<div key={i} className="line extraLink"><a href={v.photo.page} target="_blank" rel="noreferrer">{v.title} · {v.photo.credit||hostOf(v.photo.page)} <I n="external"/></a></div>:null)}
 {blocks.filter(b=>b.type==='quote'&&b.origin).map(b=><div key={b.id} className="line extraLink">{b.origin}</div>)}
 </article>:<><article className="paper" onPointerUp={e=>{if(!(e.target as Element).closest('button,.selectionActions,.blockGrip,.tools,.draft'))selection()}} onKeyUp={e=>{if(e.shiftKey||(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a')selection()}}
  onKeyDown={e=>{
    if((e.metaKey||e.ctrlKey)&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='m'&&!e.nativeEvent.isComposing&&!e.defaultPrevented){
      e.preventDefault();
      if(!e.repeat)annotate(getSelection()?.isCollapsed?undefined:sel);
    }
  }}>
 <header className="pageLead">
 <div className="pageInfo"><button className="projectName" onClick={()=>open('project')}><I n="folder" size={15}/>{owner?(owner.group?'子项目 · ':'项目 · ')+owner.title:'个人笔记 · 选择项目'}<I n="chevron-down" size={12}/></button>
 <Editable tag="h1" cls="docName" text={n.paper.title} write={props.title} name="笔记标题" placeholder="无标题笔记" focusId="title" single/></div>
 <Cover cls="watercolor"/>
 </header>
 {tools}
 <section className="bodyContent" aria-label="可编辑正文" onPaste={paste} onBeforeInput={e=>{if(n.locked)e.preventDefault()}}>
 {blocks.map((b,j)=><React.Fragment key={b.id}>
 <div id={'b'+b.id} data-type={b.type} data-updating={n.pending?.to.existing?.id===b.id||undefined} className={'paragraph '+(b.type==='h'?'heading':b.type==='p'?'plain':'element')} onFocus={()=>paperFocus(b)}>
 <div className="blockGrip" data-pop=""><Btn i="grip" size={15} label={'段落操作 '+(j+1)} cls="xs" run={()=>{setCursor(b.id);setMenu(menu===b.id?'':b.id)}}/>
 {menu===b.id&&<div className="popup">
 <button onClick={()=>{setMenu('');props.add(block('p',''))}}><I n="plus"/>在下方写一段</button>
 <button onClick={()=>{setMenu('');carry({id:b.id,range:b.text,start:0,end:b.text.length,before:b.text})}}><I n="message"/>引用这段</button>
 <button onClick={()=>{setMenu('');props.remove(b)}}><I n="trash"/>移除这段</button>
 </div>}</div>
 {typing!==b.id&&formattedBlock(b)?<div data-focus={b.id} role="button" tabIndex={0} className="qdw-rich" title="编辑这一段" aria-label={'编辑已排版的第 '+(j+1)+' 段'}
   onClick={e=>{if((e.target as Element).closest('a,button,input')||!getSelection()?.isCollapsed)return;props.format(blockLine(blocks,j))}}
   onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();props.format(blockLine(blocks,j))}}}>
   <ResultMarkdown documentBody note={side.note} text={markdown(b)}/></div>:
 b.type==='p'||b.type==='h'?<Editable start={()=>type(b.id)} done={()=>type('')} focusId={b.id} name={b.type==='h'?'小节标题 '+b.text:'正文段落 '+(j+1)} tag={b.type==='h'?'h'+(b.level||2):'p'} text={b.text} write={text=>{mark(undefined);edit({...b,text})}} placeholder={b.type==='h'?'新标题':'在这里写…'}
 keyboard={e=>{
 if(!b.code&&e.key==='Enter'&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey){e.preventDefault();const s=window.getSelection();
 if(s&&s.rangeCount){const r=s.getRangeAt(0),range=r.cloneRange();range.selectNodeContents(e.currentTarget);range.setEnd(r.startContainer,r.startOffset);const start=range.toString().length;props.add(block('p',''),start,start+r.toString().length)}}
 if(e.key==='Backspace'&&!b.text&&blocks.length>1){e.preventDefault();props.remove(b);const prev=blocks[j-1];if(prev)requestAnimationFrame(()=>focusBlock(prev.id,false))}
 if(e.key==='/'&&!b.text){e.preventDefault();show('insert')}
 }}/>:
 <Result data={b} change={next=>edit(next)} source={peek} log={b.type==='progress'?savedTarget(n,b.turn):undefined} openLog={()=>open('tasks',b.turn)}/>}
 {sel?.id===b.id&&<div className="selectionActions" style={floatStyle} onMouseDown={e=>e.preventDefault()}>
   <button aria-label="标记选段" onClick={()=>{props.annotate(sel);mark(undefined);getSelection()?.removeAllRanges()}}><I n="ask-ai" size={14}/>标记</button>
   <button aria-label="给选段加批注" onClick={()=>annotate(sel)}><I n="pencil" size={14}/>批注</button>
   <button aria-label="将选段带到对话" onClick={()=>carry()}><I n="message" size={14}/>对话</button>
   <button onClick={()=>promptSelection('精简选段')}>精简</button><button onClick={()=>promptSelection('整理成待办清单')}>变清单</button><button onClick={()=>promptSelection('把这段记为进展')}>记进展</button></div>}
 </div>{savingAt===b.id&&pendingBlock}
 </React.Fragment>)}
 {(!savingAt||!blocks.some(x=>x.id===savingAt))&&pendingBlock}
 <button className="addLine" onClick={()=>props.add(block('p',''),-1)}><I n="plus" size={15}/>继续写</button>
 </section></article>
 {!!headers.length&&<nav className="railToc" aria-label="小节导航"><button className="tocTop" onClick={()=>go('title')}><I n="toc" size={16}/><span>文档目录</span></button>{headers.map(h=><button key={h.id} className={h.id===tracking?'reading':''} onClick={()=>go(h.id)} title={h.text} style={{'--level':(h.level||2)-1} as React.CSSProperties}><i/><span>{h.text||'未命名小节'}</span></button>)}</nav>}</>}
 </div></main>
}
