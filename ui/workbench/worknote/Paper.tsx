import {useFollowing} from './FollowContext';
import React,{useEffect,useRef,useState} from 'react';
import {I,Btn,hostOf,Editable,Cover,useCloseOutside,type DialogType} from './common';
import {SourceStack} from '../../../src/components/ui/ai/SourceStack';
import {webSources} from '../../../src/components/ui/ai/webSources';
import {type Note,type Project,type Offer,type Quote,type Block,block,type WorkLink,type WorkReference} from './model';
import type {PictureOwner} from '../../../src/components/knowledge/NoteMedia';
import {acceptNotePaste} from '../../../src/components/knowledge/notePaste';
import type {ClipboardPaste} from '../../../src/data/notePaste';
import {CardGlyph} from '../../../src/components/knowledge/SentenceCard';
import {currentProduction} from '../../../src/data/workProduction';
import {TaskEntry} from '../../../src/components/projects/TaskEntry';
import type {WorkTarget} from '../../../src/data/projections/workWriting';
import {editionNames,studyModes} from '../../../src/data/workEditions';
import {publicationArt} from '../../../src/data/editionPlates';
import './editorial.css';
import {NoteMenu} from './NoteMenu';
import {blockLine,formattedBlock,markdown,workQuoteSelection} from '../../../src/data/workPaper';
import {useSidebar} from '../studio/StudioInspector';
import {EditionStatus} from '../studio/EditionReader';
import {paperCaptions,type Caption} from '../../../src/data/photoCaption';
import {PhotoCaption} from '../../../src/components/knowledge/PhotoCaption';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {rangeOffset,useRemarkMarks} from './Remarks';
import type {WorkRemark} from '../../../src/data/workNote';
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
export type WorkView='body'|'sources'|'outline'|'edition';
const views={outline:['提纲','toc'],body:['正文','document'],sources:['来源','link'],edition:['成品','box']} as const;
type Props={dispatch:(q:Quote)=>void;owner?:Project;assignments:WorkTarget[];paste:(at:Pick<Quote,'id'|'before'|'start'|'end'>,input:ClipboardPaste)=>void;sourceNote?:()=>void;annotate:(q:Quote)=>void;marks?:WorkRemark[];format:(at?:number)=>void;n:Note;cursor:string;setCursor:(s:string)=>void;open:(v:DialogType,seed?:string)=>void;peek:(ids:WorkLink[])=>void;pending:(o?:Offer)=>void;apply:()=>void;edit:(b:Block,label?:string)=>void;title:(t:string)=>void;add:(b:Block,split?:number,end?:number)=>void;remove:(b:Block)=>void;quote:(q?:Quote)=>void;toggle:()=>void;solo:boolean;go:(id:string)=>void;suggest:(s:string,k?:string,q?:Quote)=>void;message:(s:string)=>void;view:WorkView;chooseView:(s:WorkView)=>void;outline?:React.ReactNode;edition?:React.ReactNode;selectRef:(p:WorkReference)=>void};
export function focusBlock(id:string,start=true){
 const node=document.querySelector<HTMLElement>('[data-focus="'+id+'"]');
 if(!node)return;
 node.focus({preventScroll:true});const r=document.createRange();r.selectNodeContents(node);r.collapse(start);
 const s=getSelection();s?.removeAllRanges();s?.addRange(r);
 node.scrollIntoView({block:'nearest',behavior:'instant'})
}
export function SourceList({ids}:{ids:WorkLink[]}){
 const pages=webSources(ids.map(({url,title})=>[url,title,url]));
 if(!pages.length)return <p>暂无可打开的网页来源。</p>;
 return <div className="qd-web"><SourceStack pages={pages} citations={ids.map(link=>({
   ...link,excerpt:link.detail,label:link.checkedAt?'已读取原页':'Agent 提供'
 }))}/></div>
}
function ProjectSources({owner,info,open,selectRef}:Pick<Props,'owner'|'open'|'selectRef'>&Pick<Note,'info'>){
 const [expanded,expand]=useState(false);
 const {refs}=info;
 // A saved reference is a snapshot. Keep it visible when the live text has changed.
 const available=owner?.materials.filter(m=>!refs.some(r=>
   r.key===m.key&&r.text===m.text&&r.label===m.label&&r.title===m.title
 ))??[];
 const name=owner&&[owner.group,owner.title].filter(Boolean).join(' / ');
 const limit=2;
 function excerpt(item:WorkReference,selected=false){
   return <div className="excerpt quote" key={item.key}>
     <b>{selected&&item.title+' · '}{item.label}</b>
     <p>{item.text}</p>
     <button aria-description={item.title} aria-label={'引用《'+item.label+'》到正文'} onClick={()=>selectRef(item)}>引用到正文 <I n="arrow-right"/></button>
   </div>;
 }
 return <>
   <div className="line projectSourcesHeading">
     <h3>项目摘录</h3>
     <button className="hintAct" aria-haspopup="dialog" onClick={()=>open('references')}><I n="plus"/>管理参考项目</button>
   </div>
   {owner?<div className="projectExcerpts">
     <button className="sourceOwner" aria-haspopup="dialog" onClick={()=>open('project')}>
       <I n="folder"/><span>{name}</span><I n="chevron-down" size={13}/>
     </button>
     <small>所属项目{available.length>0?' · '+available.length+' 份可用摘录':''}</small>
     {!owner.materials.length?<p>已关联此项目，暂无其他笔记、项目说明或任务可供摘录。</p>
       :!available.length&&<p>此项目的摘录已全部选入参考。</p>}
     {available.slice(0,limit).map(item=>excerpt(item))}
     {available.length>limit&&<button className="slim" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
       {expanded?'收起摘录':'展开其余 '+(available.length-limit)+' 份摘录'} <I n="chevron-down" size={14}/>
     </button>}
     {expanded&&available.slice(limit).map(item=>excerpt(item))}
   </div>:<>
     {info.owner&&<p>所属项目暂不可用，请重新选择。</p>}
     <button className="hintAct" aria-haspopup="dialog" onClick={()=>open('project')}><I n="folder"/>{info.owner?'重新选择项目':'关联项目'}</button>
   </>}
   {!!refs.length&&<><h3>已选参考摘录</h3>{refs.map(item=>excerpt(item,true))}</>}
 </>;
}
// A reading aid for a blank page. It must never become part of the editable
// text, an Agent request, a quote, a saved revision or an exported document.
function Preparation({rows}:{rows:WorkTarget[]}){
 const side=useSidebar()!;
 const visible=rows.slice(0,4);
 return <aside className="preparation" aria-label="起草前的分工">
   <div><strong>本篇分工</strong><i/>{rows.length} 项任务</div>
   <ol>{visible.map((task,index)=><li key={task.key} data-done={task.done||undefined}>
     <TaskEntry row={task} index={index} onSelect={row=>side.openReceipt({
       projectId:row.owner.project,taskId:row.task,originNoteId:side.note.id,
     })}/>
   </li>)}</ol>
   {visible.length<rows.length&&<p>另有 {rows.length-visible.length} 项，点页头「任务」查看全部</p>}
 </aside>;
}
// Paragraphs retain their DOM and caret while a sibling changes. Event handlers
// consult the last committed paper so splitting, deleting and formatting still
// use the latest cursor, neighbour and source offsets.
type ParagraphActions={
 focus:(b:Block)=>void;
 menu:(id:string)=>void;
 format:(index:number)=>void;
 type:(id:string)=>void;
 write:Props['edit'];
 change:Props['edit'];
 keyboard:(e:React.KeyboardEvent<HTMLElement>,b:Block,index:number)=>void;
 peek:Props['peek'];
 open:Props['open'];
};
const Paragraph=React.memo(function Paragraph({b,index,caption,note,updating,typing,locked,log,menu,selection,actions}:{
 b:Block;index:number;caption?:Caption;note:PictureOwner;updating:boolean;typing:boolean;locked:boolean;
 log?:ReturnType<typeof savedTarget>;menu:React.ReactNode;selection:React.ReactNode;
 actions:React.RefObject<ParagraphActions>;
}){
 const heading=b.type==='h';
 const numbered=heading&&/^(?:[一二三四五六七八九十百]+、|第[一二三四五六七八九十百0-9]+[章节]|[0-9]{1,2}[.、 ]\s*)/u.test(b.text);
 const format=()=>actions.current.format(index);
 return <div id={'b'+b.id} data-type={b.type} data-lead={index===0&&b.type==='p'&&!!b.text||undefined}
   data-level={heading?b.level||2:undefined} data-numbered={numbered||undefined} data-updating={updating||undefined}
   className={'paragraph '+(heading?'heading':b.type==='p'?'plain':'element')} onFocus={()=>actions.current.focus(b)}>
   <div className="blockGrip" data-pop="">
     <Btn i="grip" size={15} label={'段落操作 '+(index+1)} cls="xs" run={()=>actions.current.menu(b.id)}/>
     {menu}
   </div>
   {caption?<PhotoCaption caption={caption} focusId={b.id} edit={locked?undefined:format}/>:
     !typing&&formattedBlock(b)?<div data-focus={b.id} role="button" tabIndex={0} className="qdw-rich" title="编辑这一段" aria-label={'编辑已排版的第 '+(index+1)+' 段'}
       onClick={e=>{if((e.target as Element).closest('a,button,input')||!getSelection()?.isCollapsed)return;format()}}
       onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();format()}}}>
       <ResultMarkdown documentBody note={note} text={markdown(b)}/></div>:
     b.type==='p'||heading?<Editable start={()=>actions.current.type(b.id)} done={()=>actions.current.type('')} focusId={b.id}
       name={heading?'小节标题 '+b.text:'正文段落 '+(index+1)} tag={heading?'h'+(b.level||2):'p'} text={b.text}
       write={text=>actions.current.write({...b,text})} placeholder={heading?'新标题':'在这里写…'}
       keyboard={e=>actions.current.keyboard(e,b,index)}/>:
     <Result data={b} change={next=>actions.current.change(next)} source={ids=>actions.current.peek(ids)} log={log} openLog={()=>actions.current.open('tasks',b.turn)}/>}
   {selection}
 </div>;
});

export function Paper(props:Props){
 const following=useFollowing();
 const side=useSidebar()!;
 const {n,open,peek,solo,go,edit,cursor,setCursor,pending,apply,view,chooseView,outline,edition}=props;
 const sourceTab=view==='sources';
 const tabs=(Object.keys(views) as WorkView[]).filter(v=>v==='outline'?outline:v==='edition'?edition:true);
 const activeView=tabs.includes(view)?view:'body';
 const panel=activeView==='outline'?outline:activeView==='edition'?edition:undefined;
 const {blocks}=n.paper;
 useRemarkMarks(blocks,props.marks||[],sourceTab||!!panel);
 const [typing,type]=useState('');
 const plan=currentProduction(n.info);
 const brief=plan?.brief;
 const kind=n.paper.edition?.kind||brief?.edition;
 const lens=n.paper.edition?.lens||brief?.lens;
 const art=React.useMemo(()=>kind?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(publicationArt(kind)):'',[kind]);
 const last=blocks.at(-1);
 const blank=blocks.length===1&&last?.type==='p'&&!last.code&&!last.text.trim();
 const insert=useRef<HTMLButtonElement>(null);
 const [sel,mark]=useState<Quote>(),[tracking,track]=useState(''),[menu,setMenu]=useState('');
 const scroller=useRef<HTMLDivElement>(null);
 const [floatStyle,moveFloat]=useState<React.CSSProperties>({});
 useEffect(()=>{const hide=(e:KeyboardEvent)=>{if(e.key==='Escape')mark(undefined)};document.addEventListener('keydown',hide);return()=>document.removeEventListener('keydown',hide)},[]);
 useCloseOutside(()=>setMenu(''),!!menu);
 const active=blocks.find(b=>b.id===cursor);
 const headers=blocks.filter(b=>b.type==='h');
 const tab=(v:WorkView)=>{if(activeView!==v)chooseView(v);setMenu('');mark(undefined)};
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
   const limit=scroller.current?.getBoundingClientRect().top||0;
   const bottom=scroller.current?.getBoundingClientRect().bottom||innerHeight;
   const top=rpos.top>=limit+50?rpos.top-bounds.y-44:Math.min(bottom-47,rpos.bottom+6)-bounds.y;
   moveFloat({top,left:Math.min(Math.max(rpos.x-bounds.x,0),Math.max(0,bounds.width-(following?546:476)))});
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
  mark(undefined);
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
 useEffect(()=>{locate()},[n.id,activeView]);
 const promptSelection=(s:string)=>{if(!sel)return;const q=sel;mark(undefined); getSelection()?.removeAllRanges();props.suggest(s,undefined,q)};
 const tools=activeView==='body'&&<div className="tools" role="toolbar" aria-label="文档工具栏">
    <button type="button" aria-label="排版与插入" title="格式刷、加粗、斜体、列表、链接、表格与附件" onClick={()=>props.format(active?blockLine(blocks,blocks.indexOf(active)):undefined)}><I n="paragraph" size={15}/>排版</button>
    <NoteMenu name="插入 · 添加组件" className="insertMenu" anchor={insert} shortcut={format} hint="插入组件或调整标题，空行按 / 打开"
      label={<><I n="plus" size={15}/>插入</>}>
      {choose=><>
        <div className="headingChoices" role="group" aria-label="段落与标题">
          {['正文','一级标题','二级标题','三级标题','四级标题','五级标题','六级标题'].map((name,i)=>
            <button key={name} type="button" title={name+' · '+i} aria-label={name} aria-pressed={(active?.type==='h'?active.level:0)===i}
              onClick={()=>choose(()=>format(i))}>{i?'H'+i:'正文'}</button>)}
        </div>
        <button type="button" className="makeCard" onClick={()=>choose(()=>{if(sel)carry();open('cards',sel?.range)})}><CardGlyph/>一句话成卡</button>
        <button type="button" onClick={()=>choose(()=>props.add(block('matrix','数据对比',{cells:[['类别','数值'],['',''],['','']],
          chart:{kind:'bar',unit:'',caption:'',source:''}})))}><I n="chart"/>插入图表</button>
        {([['p','paragraph','新段落'],['matrix','table','空白表格'],['checklist','check-square','待办清单'],['photo','picture','找张照片'],['illustration','paintbrush','生成插画'],['flow','flow','画流程图']] as const)
          .map(([k,i,t])=><button type="button" key={k} onClick={()=>choose(()=>{
            if(k==='p')props.add(block('p',''));
            else if(k==='matrix')props.add(block(k,'新表格',{cells:[['项目','内容','备注'],['','',''],['','','']]}));
            else if(k==='checklist')props.add(block(k,'待办清单',{items:['新待办']}));
            else props.suggest(t,k);
          })}><I n={i}/>{t}</button>)}
      </>}
    </NoteMenu>
    {!!headers.length&&<Btn i="toc" label="文档目录" run={()=>open('toc')} size={17}/>}
 </div>;
 const pendingBlock=n.pending&&<Preview n={n} cursor={cursor} change={pending} source={peek} close={()=>pending()} apply={apply}/>;
 const urls=sourceTab?[...new Map([...n.info.sourceNote?.links||[],...n.chat.flatMap(m=>m.result?.work?.links||[]),...blocks.flatMap(b=>b.sources||[])].map(l=>[l.url,l])).values()]:[];
 const citations=sourceTab?blocks.filter(b=>b.type==='quote'&&b.origin):[];
 const savingAt=n.pending?.to.after;
 const paperFocus=(b:Block)=>{setCursor(b.id);if(sel&&sel.id!==b.id)mark(undefined)};
 const captions=React.useMemo(()=>paperCaptions(blocks,n.chat),[blocks,n.chat]);
 const handlers:ParagraphActions={
   focus:paperFocus,peek,open,type,change:edit,
   menu:id=>{setCursor(id);setMenu(current=>current===id?'':id)},
   format:index=>props.format(blockLine(blocks,index)),
   write:b=>{mark(undefined);edit(b)},
   keyboard:(e,b,j)=>{
     if(!b.code&&e.key==='Enter'&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey){e.preventDefault();const s=window.getSelection();
     if(s&&s.rangeCount){const r=s.getRangeAt(0),range=r.cloneRange();range.selectNodeContents(e.currentTarget);range.setEnd(r.startContainer,r.startOffset);const start=range.toString().length;props.add(block('p',''),start,start+r.toString().length)}}
     if(e.key==='Backspace'&&!b.text&&blocks.length>1){e.preventDefault();props.remove(b);const prev=blocks[j-1];if(prev)requestAnimationFrame(()=>focusBlock(prev.id,false))}
     if(e.key==='/'&&!b.text){e.preventDefault();insert.current?.focus();insert.current?.click()}
     if(e.altKey&&e.key==='F10'){e.preventDefault();insert.current?.focus()}
   }
 };
 const actions=useRef(handlers);
 React.useLayoutEffect(()=>{actions.current=handlers});
 const paragraph=(b:Block,j:number,caption?:Caption)=><React.Fragment key={b.id}>
 <Paragraph b={b} index={j} caption={caption} note={side.note} actions={actions} typing={typing===b.id}
   updating={n.pending?.to.existing?.id===b.id} locked={n.locked} log={b.type==='progress'?savedTarget(n,b.turn):undefined}
   menu={menu===b.id&&<div className="popup">
 <button onClick={()=>{setMenu('');props.add(block('p',''))}}><I n="plus"/>在下方写一段</button>
 <button onClick={()=>{setMenu('');carry({id:b.id,range:b.text,start:0,end:b.text.length,before:b.text})}}><I n="message"/>引用这段</button>
 {following&&(b.type==='matrix'||['p','h'].includes(b.type)&&!b.code&&!!b.text.trim()&&b.text.length<=3600)&&<button disabled={following.disabled}
    onClick={()=>{setMenu('');following.start(b.type==='matrix'?{target:{kind:'matrix',id:b.id}}:{blocks,quote:{id:b.id,range:b.text,start:0,end:b.text.length,before:b.text}})}}>
   <I n="clock"/>{b.type==='matrix'?'跟进这张表':'跟进这段'}</button>}
 <button onClick={()=>{setMenu('');props.remove(b)}}><I n="trash"/>移除这段</button>
 </div>}
   selection={sel?.id===b.id&&<div className="selectionActions" style={floatStyle} onMouseDown={e=>e.preventDefault()}>
   <button aria-label="标记选段" onClick={()=>{props.annotate(sel);mark(undefined);getSelection()?.removeAllRanges()}}><I n="ask-ai" size={14}/>标记</button>
   <button aria-label="给选段加批注" onClick={()=>annotate(sel)}><I n="pencil" size={14}/>批注</button>
   <button aria-label="发送选段到项目" disabled={n.locked} onClick={()=>{props.dispatch(sel);mark(undefined);getSelection()?.removeAllRanges()}}><I n="plane" size={14}/>派发</button>
   <button aria-label="将选段带到对话" onClick={()=>carry()}><I n="message" size={14}/>对话</button>
   {following&&!b.code&&<button aria-label="跟进选段" disabled={following.disabled} onClick={()=>{following.start({blocks,quote:sel});mark(undefined);getSelection()?.removeAllRanges()}}><I n="clock" size={14}/>跟进</button>}
   <button onClick={()=>promptSelection('精简选段')}>精简</button><button onClick={()=>promptSelection('整理成待办清单')}>变清单</button><button onClick={()=>promptSelection('把这段记为进展')}>记进展</button></div>}/>
 {savingAt===b.id&&pendingBlock}
 </React.Fragment>;
 return <main className="paperArea" aria-label="工作笔记正文"><header className="bar">
 {solo&&<Btn i="panel" label="展开批注与对话" cls="restore" run={props.toggle}><span>批注与对话</span></Btn>}
 <div className="pageTabs" role="tablist" aria-label="文档视图" style={{'--views':tabs.length} as React.CSSProperties}
    onKeyDown={e=>{
      if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const i=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tabs.indexOf(activeView)+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
      tab(tabs[i]);e.currentTarget.querySelectorAll('button')[i]?.focus();
    }}>
   {tabs.map(v=><button key={v} type="button" role="tab" id={'work-tab-'+v} aria-controls="work-view"
     aria-selected={activeView===v} tabIndex={activeView===v?0:-1} onClick={()=>tab(v)}>
      <I n={views[v][1]} size={15}/>{views[v][0]}
   </button>)}
 </div>
 <span className="grow"/>
 {tools}
 {activeView==='edition'&&<div className="tools editionReturn">
   <EditionStatus note={side.note}/>
   <button type="button" onClick={()=>tab('body')}><I n="pencil" size={14}/>返回正文</button>
 </div>}</header>
 <div className="workView" id="work-view" role="tabpanel" aria-labelledby={'work-tab-'+activeView} key={activeView}>
 {panel||<div className="pageScroll scroll" ref={scroller} onScroll={locate}>
 {sourceTab?<article className="paper sources"><h1>来源与参考</h1>
 {n.info.sourceNote&&<><h3>从这篇笔记整理</h3><button className="hintAct" disabled={!props.sourceNote} onClick={props.sourceNote}>
  <I n="document"/>{n.info.sourceNote.title} · {props.sourceNote?'打开原稿':'原稿不可用'}</button></>}
 <ProjectSources key={n.owner} owner={props.owner} info={n.info} open={open} selectRef={props.selectRef}/>
 {!!citations.length&&<><h3>正文引用</h3>{citations.map(b=><div key={b.id} className="line extraLink">{b.origin}</div>)}</>}
 <h3>公开资料</h3>{!urls.length?<p>在左侧请助手查资料后，出处会留在这里。</p>:<SourceList ids={urls}/>}
 {blocks.flatMap(b=>b.images||[]).map((v,i)=>v.photo?<div key={i} className="line extraLink"><a href={v.photo.page} target="_blank" rel="noreferrer">{v.title} · {v.photo.credit||hostOf(v.photo.page)} <I n="external"/></a></div>:null)}
 </article>:<><article className="paper" data-edition={kind} data-adopted={!!n.paper.edition||undefined} onPointerUp={e=>{if(!(e.target as Element).closest('button,.selectionActions,.blockGrip,.draft'))selection()}} onKeyUp={e=>{if(e.shiftKey||(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a')selection()}}
  onKeyDown={e=>{
    if((e.metaKey||e.ctrlKey)&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='m'&&!e.nativeEvent.isComposing&&!e.defaultPrevented){
      e.preventDefault();
      if(!e.repeat)annotate(getSelection()?.isCollapsed?undefined:sel);
    }
  }}>
 <header className="pageLead">
 <div className="pageInfo">
 {kind&&<div className="paperEdition">
   <span>{editionNames[kind]}</span><i/>{kind==='study'?studyModes[lens||'insight'].name:brief?.format==='md'?'Markdown':'HTML'}
   {brief?.audience&&<small title={brief.audience}>{brief.audience}</small>}
 </div>}
 <Editable tag="h1" cls="docName" text={n.paper.title} write={props.title} name="笔记标题" placeholder="无标题笔记" focusId="title" single/></div>
 {art?<img className="editionPlate" alt="" aria-hidden="true" src={art}/>:<Cover cls="watercolor"/>}
 </header>
 <section className="bodyContent" aria-label="可编辑正文" onPaste={paste} onBeforeInput={e=>{if(n.locked)e.preventDefault()}}>
 {blocks.map((b,j)=>{
   if(captions.has(j-1))return null;
   const caption=captions.get(j);
   return caption?<figure className="qn-paper-photo" key={b.id}>
     {paragraph(blocks[j+1],j+1)}
     <figcaption>{paragraph(b,j,caption)}</figcaption>
   </figure>:paragraph(b,j);
 })}
 {(!savingAt||!blocks.some(x=>x.id===savingAt))&&pendingBlock}
 {(last?.type!=='p'||last.code||formattedBlock(last))&&<button className="addLine" onClick={()=>props.add(block('p',''),-1)}><I n="plus" size={15}/>继续写</button>}
 </section>
 {brief&&blank&&!n.pending&&!n.info.pending&&!!props.assignments.length&&<Preparation rows={props.assignments}/>}
 </article>
 {!!headers.length&&<nav className="railToc" aria-label="小节导航"><button className="tocTop" onClick={()=>go('title')}><I n="toc" size={16}/><span>文档目录</span></button>{headers.map(h=><button key={h.id} className={h.id===tracking?'reading':''} onClick={()=>go(h.id)} title={h.text} style={{'--level':(h.level||2)-1} as React.CSSProperties}><i/><span>{h.text||'未命名小节'}</span></button>)}</nav>}</>}
 </div>}
 </div></main>
}
