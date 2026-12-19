import {fencedBlock,readSentence,readableCard,sentenceBlock,type SentenceBlock} from '../../src/data/sentenceCards';
import {SavedSentence} from '../../src/components/knowledge/SentenceMaker';
import questionLimits from '../../desktop/app/question-limits.json';
import {useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import type {OutputAttachment,Snapshot} from '../../src/data/types';
import {planningTask} from '../../src/data/projectPlanning';
import {NoteRouteBlock} from './NoteRouteBlock';
import {CheckFlightDialog,FlightItineraryCard,storedSearchResults} from './CheckFlight';
import {useReadingDetail} from './ReadingDetailContext';
import './note-blocks.css';

export const blockTypes={idea:'想法',path:'思路',task:'任务',calendar:'日历',booking:'预订',route:'路线',flight:'航班'} as const;
export type BlockKind=keyof typeof blockTypes;
export const blockIcons:Record<BlockKind,IconName>={idea:'bulb',path:'merge',task:'check-square',calendar:'calendar',booking:'bookmark',route:'map',flight:'airplane'};
type Properties=Record<string,string>;
type Block={id:string;kind:BlockKind;fields:Properties;steps:Properties[]};
type Upload=(files:File[])=>Promise<OutputAttachment[]>;
import {MonthGrid,localTime} from './MonthGrid';
const fieldMap=(value:unknown):value is Properties=>!!value && typeof value==='object' && !Array.isArray(value) && Object.values(value).every(v=>typeof v==='string');
function decode(raw:string):Block|SentenceBlock|undefined {
  const sentence=readSentence(raw);
  if(sentence)return sentence;
  try{const b=JSON.parse(raw);
    if(b && Object.prototype.hasOwnProperty.call(blockTypes,b.kind) && typeof b.id==='string' && fieldMap(b.fields) && Array.isArray(b.steps) && b.steps.every(fieldMap))return b;
  }catch{/* A hand-edited code block can remain ordinary Markdown. */}
}
// Inline ideas use a code span so surrounding prose, emphasis, list items and table cells
// keep their position when Markdown is reopened. Existing standalone blocks keep their fence.
const blockPattern = /^\x60{3}quandeck[ \t]*\r?\n([^\n]+)\r?\n\x60{3}[ \t]*$|\x60quandeck-idea:([^\x60\r\n]+)\x60/gm;
const inlinePrefix = 'quandeck-idea:';
function inlineIdeaData(value:string) {
  if (!value.startsWith(inlinePrefix)) return;
  const data=decode(value.slice(inlinePrefix.length));
  return data?.kind==='idea' ? data : undefined;
}

export function isCardCode(raw:string, classes:unknown) {
  return Array.isArray(classes) && classes.includes('language-quandeck') ? !!decode(raw) : !!inlineIdeaData(raw);
}

// Locate the original text by component identity. Older notes can serialize
// the same fields with different whitespace or escaped Unicode characters.
export function findIdeaPassage(body:string, id:string) {
  let found: {offset:number; markdown:string; idea:string} | undefined;
  for (const match of body.matchAll(blockPattern)) {
    const block=decode(match[1] ?? match[2]);
    if (block?.kind !== 'idea' || block.id !== id) continue;
    if (found) return undefined;
    found={offset:match.index!,markdown:match[0],idea:block.fields.text ?? ''};
  }
  return found;
}

export function noteIdeaCards(body:string) {
  const cards = new Map<string,{id:string;text:string;task:boolean}>();
  const duplicates = new Set<string>();
  for (const match of body.matchAll(blockPattern)) {
    const block = decode(match[1] ?? match[2]);
    if (block?.kind !== 'idea' || !block.id || Object.prototype.hasOwnProperty.call(Object.prototype,block.id)) continue;
    if (cards.has(block.id)) duplicates.add(block.id);
    cards.set(block.id,{id:block.id,text:block.fields.text ?? '',task:block.fields.flowTask==='1'});
  }
  for (const id of duplicates) cards.delete(id);
  return cards;
}

export function newIdeaCard(id:string, task:boolean) {
  return '\n\n' + ['```quandeck',JSON.stringify({id,kind:'idea',fields:task?{flowTask:'1'}:{},steps:[]}), '```'].join('\n') + '\n';
}

export function readableBlocks(value:string){
  return value.replace(blockPattern,(original,fenced:string,inline:string)=>{
    const block=decode(fenced ?? inline);
    if(!block)return original;
    if(block.kind==='sentence')return readableCard(block.fields);
    return block.fields.title || block.fields.text || block.steps[0]?.title || block.fields.date || block.fields.category || blockTypes[block.kind];
  });
}
export function blockNode(kind:BlockKind, selectedIdea?:string) {
  const node=document.createElement(selectedIdea === undefined ? 'div' : 'span');
  node.contentEditable='false';node.textContent='\u200b';
  if(kind==='flight')node.dataset.openCheckFlight='true';
  node.dataset.qdBlock=JSON.stringify({id:crypto.randomUUID(),kind,fields:selectedIdea !== undefined ? {text:selectedIdea} : kind==='calendar'?{date:localTime()}:kind==='booking'?{category:'航班'}:{},steps:kind==='path'?[{}]:[]});
  return node;
}
export function hydrateBlocks(root:HTMLElement){
  for (const code of root.querySelectorAll('code:not(pre > code)')) {
    const data=inlineIdeaData(code.textContent ?? '');
    if (!data) continue;
    const node=document.createElement('span');
    node.contentEditable='false'; node.dataset.qdBlock=JSON.stringify(data);
    code.replaceWith(node);
  }
  for(const code of root.querySelectorAll('pre > code.language-quandeck')){
    const data=decode(code.textContent??'');
    if(!data)continue;
    const node=document.createElement('div');node.contentEditable='false';node.dataset.qdBlock=JSON.stringify(data);
    code.parentElement?.replaceWith(node);
  }
}
export function savedReceiptFlightQueries(body:string) {
  const saved=new Map<string,NonNullable<ReturnType<typeof storedSearchResults>>>();
  for(const match of body.matchAll(blockPattern)) {
    const block=decode(match[1] ?? match[2]);
    if(block?.kind!=='flight' || !/^receipt-flight:[a-f0-9]{64}$/.test(block.id) || !block.fields.flightReference)continue;
    const query=storedSearchResults(block.fields);
    if(query)saved.set(block.id,query);
  }
  return saved;
}

export function saveReceiptFlightInBody(body:string,key:string,fields:Properties) {
  const id='receipt-flight:'+key;
  const markdown=fencedBlock(JSON.stringify({id,kind:'flight',fields,steps:[]}));
  for(const match of body.matchAll(blockPattern)){
    const block=decode(match[1] ?? match[2]);
    if(block?.kind==='flight' && block.id===id)
      return body.slice(0,match.index)+markdown+body.slice(match.index!+match[0].length);
  }
  return body+(body && !body.endsWith('\n\n') ? body.endsWith('\n')?'\n':'\n\n' : '')+markdown;
}
export function blockMarkdown(node:HTMLElement){
  if (node.tagName === 'SPAN') {
    // Neither an embedded backtick nor a GFM table separator may terminate the code span.
    const raw=node.dataset.qdBlock!.replace(/`/g,'\\u0060').replace(/\|/g,'\\u007c');
    return '`'+inlinePrefix+raw+'`';
  }
  return '\n\n'+fencedBlock(node.dataset.qdBlock!)+'\n\n';
}

export function BlockMenu({choose}:{choose:(kind:BlockKind)=>void}){
  return <div className="qnb-menu" aria-label="选择组件">{(Object.keys(blockTypes) as BlockKind[]).map(kind=><button key={kind} type="button" onClick={()=>choose(kind)}><Icon name={blockIcons[kind]} size={15}/>{blockTypes[kind]}</button>)}</div>;
}

function EditorDialog({title,close,children,wide=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  return <dialog ref={ref} aria-label={title} className={wide?'qnb-dialog qd-flight-dialog':'qnb-dialog'} onCancel={e=>{e.preventDefault();close();}}>
    <header><strong><Icon name={wide?"plane":title==="编辑思路"?"merge":"clock"} size={17}/>{title}</strong><button data-qd-dismiss type="button" aria-label="关闭" onClick={close}><Icon name="close" size={16}/></button></header>
    {children}</dialog>;
}

function TimePicker({value,change}:{value:string;change:(time:string)=>void}){
  const [open,setOpen]=useState(false),[time,setTime]=useState(value);
  return <div className="qnb-time-picker"><span>时间</span><button onClick={()=>{setTime(value);setOpen(true);}}><Icon name="clock" size={14}/>{value}</button>
    {open && <EditorDialog title="选择时间" close={()=>setOpen(false)}><div className="qnb-time-columns">{['小时','分钟'].map((unit,i)=><div key={unit}><strong>{unit}</strong><div>{Array.from({length:i?60:24},(_,n)=>String(n).padStart(2,'0')).map(n=><button key={n} aria-pressed={time.split(':')[i]===n} onClick={()=>setTime(i?time.slice(0,3)+n:n+time.slice(2))}>{n}</button>)}</div></div>)}</div>
      <footer><button onClick={()=>{change(time);setOpen(false);}}>确定</button></footer></EditorDialog>}</div>;
}

function EditField({label,value,change,multi=false,type='text'}:{label:string;value?:string;change:(v:string)=>void;multi?:boolean;type?:string}){
  return <label className="qnb-field">{label}{multi?<textarea rows={2} maxLength={6000} value={value??''} onChange={e=>change(e.target.value)}/>:<input type={type} maxLength={500} value={value??''} onChange={e=>change(e.target.value)}/>}</label>;
}
export type IdeaCardActions={
  ask:(source:{id:string; question:string})=>string|void;
  busy:boolean;
  sending?:(id:string,text:string)=>boolean;
  renderStatus:(id:string)=>ReactNode;
  renderAnswers:(id:string)=>ReactNode;
  renderFlow?:(id:string)=>ReactNode;
  dispatch?:(id:string)=>void;
};
type CardProps={writeSentence:(node:HTMLElement,expected:string,next?:string,plain?:string)=>Promise<void>;noteId:string;node:HTMLElement;ideaActions?:IdeaCardActions;save:()=>void;replaceBlock:(node:HTMLElement,replacement?:string,plain?:string)=>void;readOnly?:boolean;urls:ReadonlyMap<string,string>;upload:Upload;projects:Snapshot[]};
function Card(props:CardProps){
  const {node,readOnly}=props;
  const [initial,setInitial]=useState(()=>decode(node.dataset.qdBlock!)!);
  if(initial.kind==='sentence'){
    const original=node.dataset.qdBlock!;
    return <SavedSentence fields={initial.fields} disabled={readOnly} change={async value=>{
      const next=typeof value==='object'?sentenceBlock(value,initial.id):undefined;
      if(!node.isConnected||node.dataset.qdBlock!==original)throw Error('卡片已变化，请重新打开。');
      const raw=next&&JSON.stringify(next);
      try{
        await props.writeSentence(node,original,raw,typeof value==='string'?value:undefined);
      }finally{
        if(next&&node.isConnected&&node.dataset.qdBlock===raw)setInitial(next);
      }
    }}/>;
  }
  return <EditableBlock {...props} initial={initial}/>;
}
function EditableBlock({noteId,node,ideaActions,save,replaceBlock,urls,upload,projects,initial}:CardProps&{initial:Block}){
  const [data,setData]=useState(initial);
  const [flightSeed,setFlightSeed]=useState<Record<string,string>>();
  const [open,setOpen]=useState(()=>node.dataset.openCheckFlight==='true'),[editing,setEditing]=useState<number>(),[question,setQuestion]=useState(''),[error,setError]=useState('');
  const latest=useRef(data);
  const {kind,fields:f,steps}=data;
  const sending=kind==='idea' && ideaActions?.sending?.(data.id,question.trim()||f.text?.trim()||'');
  const detail=useReadingDetail();
  const isFlight=kind==='flight' || (kind==='booking' && (!f.category || f.category==='航班'));
  function closeFlight() {delete node.dataset.openCheckFlight;setOpen(false);}
  function write(next:Block){
    if(!node.isConnected)return;
    if(JSON.stringify(next).length+(node.closest('.qd-writer-content')?.textContent?.length??0)>49000){if(kind==='route' || isFlight)throw Error('此组件已达到笔记长度限制。');setError('此组件已达到笔记长度限制。');return;}
    latest.current=next;node.dataset.qdBlock=JSON.stringify(next);setData(next);save();
  }
  function patch(p:Properties,index?:number){
    const old=latest.current;
    write(index===undefined?{...old,fields:{...old.fields,...p}}:{...old,steps:old.steps.map((s,i)=>i===index?{...s,...p}:s)});
  }
  function removeStep(index:number) {
    if (!node.closest('[contenteditable="true"]')) return;
    const current=latest.current;
    if (current.steps.length===1) {
      replaceBlock(node);
      return;
    }
    const remaining=current.steps.filter((_,i)=>i!==index);
    replaceBlock(node,JSON.stringify({...current,steps:remaining}));
  }
  const field=(key:string,label:string,multi=false,type='text')=><EditField label={label} value={f[key]} multi={multi} type={type} change={v=>patch({[key]:v})}/>;
  const picture=(v:Properties)=>v.image?<img data-block-image={v.image} alt={v.title||'组件配图'} src={urls.get(v.image)}/>:null;
  const imagePicker=(index?:number)=><label className="qnb-upload" title="添加图片"><Icon name="picture" size={16}/><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="添加图片" onChange={async e=>{
    const file=e.target.files?.[0];if(!file)return;try{const [saved]=await upload([file]);if(saved)patch({image:saved.id},index);}catch(err){setError(String(err));}
  }}/></label>;
  const flowTask=kind==='idea' && f.flowTask==='1';
  return <><section className={'qnb-card qnb-'+kind} data-idea-card={kind==='idea'?data.id:undefined} aria-label={flowTask?'任务卡片':blockTypes[kind]+'组件'} tabIndex={kind==='path'?0:undefined}
    onClick={event=>{if (kind==='path' && event.target===event.currentTarget) event.currentTarget.focus();}}
    onPaste={event=>event.stopPropagation()} onKeyDown={event=>{
      event.stopPropagation();
      if (kind!=='path' || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target=event.target;
      if (!(target instanceof HTMLElement)) return;
      if (event.key==='Escape' && target.matches('.qnb-step-face')) {
        event.preventDefault();
        event.currentTarget.focus();
      } else if ((event.key==='Delete' || event.key==='Backspace') && (target===event.currentTarget || target.matches('.qnb-step-face'))) {
        event.preventDefault();
        if (event.repeat) return;
        if (target===event.currentTarget) replaceBlock(node);
        else removeStep(Array.from(event.currentTarget.querySelectorAll('.qnb-step')).indexOf(target.closest('.qnb-step')!));
      }
    }}>
    {kind==='route' && <NoteRouteBlock key={data.id} noteId={noteId} blockId={data.id} versionId={f.versionId} title={f.title}
      onSave={(versionId,title)=>{if(!node.isConnected)throw Error('路线卡已移除。');patch({versionId,title});}}
      onRemove={()=>replaceBlock(node)}/>}
    {kind==='idea' && <><header><Icon name={flowTask?'check-square':'bulb'}/>{detail ? <button className="qnb-idea-heading" type="button" onClick={event=>detail.open({kind:'work',id:'idea:'+data.id},event.currentTarget)}>{flowTask?'任务':'想法'}</button> : <strong>{flowTask?'任务':'想法'}</strong>}
        {!flowTask&&ideaActions?.dispatch&&<button type="button" className="qnb-idea-dispatch" disabled={!f.text?.trim()||ideaActions.busy}
          onClick={()=>ideaActions.dispatch?.(data.id)} aria-label="用这条灵感发任务"><Icon name="plane" size={14}/>发任务</button>}</header>
      <label className="qnb-field">{flowTask?'任务要求':'想法内容'}<textarea rows={2} maxLength={6000} data-idea-select={data.id} value={f.text ?? ''} onChange={event=>patch({text:event.target.value})}/></label>
      {ideaActions?.renderFlow?.(data.id)}
      {flowTask ? <button type="button" disabled={!f.text?.trim() || !ideaActions?.dispatch} onClick={()=>ideaActions?.dispatch?.(data.id)}>发送任务</button> : <form onSubmit={event=>{
        event.preventDefault();
        event.stopPropagation();
        const idea=latest.current.fields.text?.trim();
        if(!idea || !ideaActions || ideaActions.busy || sending)return;
        const result=ideaActions.ask({id:latest.current.id,question});
        setError(result ?? '');
        if (!result) setQuestion('');
      }}><input aria-label="向 AI 提问" maxLength={questionLimits.questionChars} placeholder="补充问题（选填）" value={question} onChange={e=>setQuestion(e.target.value)}
        onKeyDown={event=>{if(event.key==='Enter' && event.nativeEvent.isComposing)event.preventDefault();}}/>
        <button type="submit" disabled={!f.text?.trim() || !ideaActions || ideaActions.busy || sending} title="发送想法" aria-label="发送问题"><Icon name="arrow-right" size={15}/></button></form>}
      {ideaActions?.renderStatus(data.id)}</>}
    {kind==='path' && steps.map((s,i)=><div className="qnb-step" key={i} onClick={event=>{
      if (event.target===event.currentTarget) event.currentTarget.querySelector<HTMLButtonElement>('.qnb-step-face')?.focus();
    }}>
      {editing===i?<EditorDialog title="编辑思路" close={()=>setEditing(undefined)}><div className="qnb-edit qnb-step-editor">{picture(s)}<EditField label="标题" value={s.title} change={v=>patch({title:v},i)}/><div className="qnb-description"><EditField label="描述" value={s.description} multi change={v=>patch({description:v},i)}/><div className="qnb-input-actions">{imagePicker(i)}<button aria-label="添加链接" onClick={()=>patch({linkEdit:'1'},i)}><Icon name="link" size={15}/></button></div></div>
        {s.linkEdit==='1' && <EditField label="链接" type="url" value={s.link} change={v=>patch({link:v},i)}/>}
        <footer><button onClick={()=>setEditing(undefined)}>完成</button></footer></div></EditorDialog>
        :<><button type="button" className="qnb-step-face" aria-keyshortcuts="Delete Backspace Enter"
          title="单击选中，双击或按回车编辑，按 Delete 删除当前卡，按 Esc 选中整个思路" onDoubleClick={()=>setEditing(i)} onKeyDown={event=>{
            if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (event.key==='Enter') {event.preventDefault();setEditing(i);}

          }}>
          {picture(s)??<Icon name="picture" size={28}/>}<span><strong><Icon name="merge" size={14}/>{s.title||'思路'}</strong><small>{s.description||'双击填写思路'}</small></span></button>{/^https?:\/\//i.test(s.link??'')&&<a href={s.link} target="_blank" rel="noreferrer">查看链接</a>}</>}
      <div className="qnb-connector"><button className="qnb-next" aria-label="添加下一张思路卡" onClick={()=>{write({...data,steps:[...steps.slice(0,i+1),{},...steps.slice(i+1)]});setEditing(i+1);}}><Icon name="plus" size={12}/></button></div>
    </div>)}
    {kind==='task' && <><button className="qnb-task-face" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <span className="qnb-task-picture">{picture(f)??<Icon name="check-square" size={30}/>}</span>
      <strong>{f.title||'任务'}</strong>{f.description&&<small>{f.description}</small>}
      <small>{[f.owner||'待委派',f.priority||'P3',f.date].filter(Boolean).join(' · ')}</small></button>
      {open && <div className="qnb-edit"><label>从项目任务填入<select aria-label="从项目任务填入" value="" onChange={e=>{if(!e.target.value)return;const [pid,tid]=JSON.parse(e.target.value);const p=projects.find(r=>r.project.id===pid);const t=p?.tasks[tid];if(t && p){const plan=planningTask(p,tid);patch({title:t.title,description:t.brief?.background??'',method:t.brief?.plan??'',deliverable:t.brief?.deliverable??'',priority:plan.priority??'P3',date:plan.end??'',owner:p.agents.find(a=>a.id===(p.sessions[t.sessionIds[t.sessionIds.length-1]]?.agentId || t.noteWork?.agentId || t.scheduleDispatch?.agentId))?.name??''});}}}><option value="">选择任务</option>{projects.map(p=><optgroup key={p.project.id} label={p.project.name}>{Object.values(p.tasks).map(t=><option key={t.id} value={JSON.stringify([p.project.id,t.id])}>{t.title}</option>)}</optgroup>)}</select></label>
        {field('title','任务名称')}{field('description','描述',true)}{field('deliverable','交付件')}{field('method','方法',true)}{field('owner','执行者')}
        <label>优先级<select aria-label="优先级" value={f.priority||'P3'} onChange={e=>patch({priority:e.target.value})}>{['P0','P1','P2','P3'].map(v=><option key={v}>{v}</option>)}</select></label>{field('date','截止日期',false,'date')}{imagePicker()}</div>}</>}
    {kind==='calendar' && <><button className="qnb-caption" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon name="calendar"/>{(f.date||localTime()).replace(/-/g,'/').replace('T',' ')}</button>{open&&<><MonthGrid value={f.date} onChange={date=>patch({date})}/><TimePicker value={f.date.slice(11,16)} change={time=>patch({date:f.date.slice(0,11)+time})}/></>}</>}
    {isFlight && <>
      <FlightItineraryCard fields={f} onEdit={seed=>{setFlightSeed(seed);setOpen(true);}}/>
      {open && <CheckFlightDialog fields={{...f,...flightSeed}} sourceBlockId={data.id} onClose={closeFlight} onSave={async values=>{
        if(!node.isConnected)throw Error('航班组件已移除。');
        write({...latest.current,fields:{...values,category:'航班'}});
        await detail?.commitPlace();
        closeFlight();
        return true;
      }}/>}
    </>}
    {kind==='booking' && !isFlight && <><button className="qnb-caption" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon name="bookmark"/>{f.category}预订{f.title?' · '+f.title:''}</button>
      {open&&<div className="qnb-edit"><div className="qnb-options">{['航班','住宿','火车','租车'].map(name=><button aria-pressed={f.category===name} key={name} onClick={()=>patch({category:name})}>{name}</button>)}</div>
        {field('title',f.category==='住宿'?'住宿名称':f.category==='航班'?'航班号':f.category==='火车'?'车次':'租车公司')}
        {field('from',f.category==='住宿'?'地址':'出发地')}{f.category!=='住宿'&&field('to','目的地')}{field('date','开始时间',false,'datetime-local')}{field('end','结束时间',false,'datetime-local')}{field('reference','预订编号')}{field('details','备注',true)}</div>}</>}
    {error&&<p role="alert">{error}</p>}
  </section>{kind==='idea' && ideaActions?.renderAnswers(data.id)}</>;
}
export function NoteBlocks({root,sentenceOnly,...props}:Omit<CardProps,'node'>&{root:RefObject<HTMLDivElement|null>;sentenceOnly?:boolean}){
  const [nodes,setNodes]=useState<HTMLElement[]>([]);
  useLayoutEffect(()=>{
    const editor=root.current;if(!editor)return;
    function scan(){const next=Array.from(editor!.querySelectorAll<HTMLElement>('[data-qd-block]'));setNodes(old=>old.length===next.length&&old.every((n,i)=>n===next[i])?old:next);}
    scan();const watch=new MutationObserver(scan);watch.observe(editor,{childList:true,subtree:true});return()=>watch.disconnect();
  },[root]);
  return nodes.map(node=>sentenceOnly&&!readSentence(node.dataset.qdBlock!)?null:createPortal(<Card node={node} {...props}/>,node,node.dataset.instance??(node.dataset.instance=crypto.randomUUID())));
}
