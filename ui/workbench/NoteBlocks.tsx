import {useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {desktopHost} from '../../src/integration/desktop';
import type {OutputAttachment,Snapshot} from '../../src/data/types';
import {planningTask} from '../../src/data/projectPlanning';
import {FlightSearch} from './FlightSearch';
import './note-blocks.css';

export const blockTypes={idea:'想法',path:'思路',task:'任务',calendar:'日历',booking:'预订'} as const;
export type BlockKind=keyof typeof blockTypes;
export const blockIcons:Record<BlockKind,IconName>={idea:'bulb',path:'merge',task:'check-square',calendar:'calendar',booking:'bookmark'};
type Properties=Record<string,string>;
type Block={id:string;kind:BlockKind;fields:Properties;steps:Properties[]};
type Upload=(files:File[])=>Promise<OutputAttachment[]>;
import {MonthGrid,localTime} from './MonthGrid';
const fieldMap=(value:unknown):value is Properties=>!!value && typeof value==='object' && !Array.isArray(value) && Object.values(value).every(v=>typeof v==='string');
function decode(raw:string):Block|undefined {
  try{const b=JSON.parse(raw);
    if(b && Object.prototype.hasOwnProperty.call(blockTypes,b.kind) && typeof b.id==='string' && fieldMap(b.fields) && Array.isArray(b.steps) && b.steps.every(fieldMap))return b;
  }catch{/* A hand-edited code block can remain ordinary Markdown. */}
}
export function readableBlocks(value:string){
  return value.replace(/^\x60{3}quandeck\r?\n([^\n]+)\r?\n\x60{3}$/gm,(original,raw:string)=>{
    const block=decode(raw);
    if(!block)return original;
    return block.fields.title || block.fields.text || block.steps[0]?.title || block.fields.date || block.fields.category || blockTypes[block.kind];
  });
}
export function blockNode(kind:BlockKind) {
  const node=document.createElement('div');
  node.contentEditable='false';node.textContent='\u200b';
  node.dataset.qdBlock=JSON.stringify({id:crypto.randomUUID(),kind,fields:kind==='calendar'?{date:localTime()}:kind==='booking'?{category:'航班'}:{},steps:kind==='path'?[{}]:[]});
  return node;
}
export function hydrateBlocks(root:HTMLElement){
  for(const code of root.querySelectorAll('pre > code.language-quandeck')){
    const data=decode(code.textContent??'');
    if(!data)continue;
    const node=document.createElement('div');node.contentEditable='false';node.dataset.qdBlock=JSON.stringify(data);
    code.parentElement?.replaceWith(node);
  }
}
export function blockMarkdown(node:HTMLElement){
  const fence=String.fromCharCode(96).repeat(3);
  return '\n\n'+fence+'quandeck\n'+node.dataset.qdBlock!.split(String.fromCharCode(96)).join('\\u0060')+'\n'+fence+'\n\n';
}

export function BlockMenu({choose}:{choose:(kind:BlockKind)=>void}){
  return <div className="qnb-menu" aria-label="选择组件">{(Object.keys(blockTypes) as BlockKind[]).map(kind=><button key={kind} type="button" onClick={()=>choose(kind)}><Icon name={blockIcons[kind]} size={15}/>{blockTypes[kind]}</button>)}</div>;
}

function EditorDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  return <dialog ref={ref} aria-label={title} className="qnb-dialog" onCancel={e=>{e.preventDefault();close();}}>
    <header><strong><Icon name={title==="编辑思路"?"merge":"clock"} size={17}/>{title}</strong><button type="button" aria-label="关闭" onClick={close}><Icon name="close" size={16}/></button></header>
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
type CardProps={node:HTMLElement;noteId:string;save:()=>void;urls:ReadonlyMap<string,string>;upload:Upload;projects:Snapshot[]};
function Card({node,noteId,save,urls,upload,projects}:CardProps){
  const [data,setData]=useState(()=>decode(node.dataset.qdBlock!)!);
  const [open,setOpen]=useState(false),[editing,setEditing]=useState<number>(),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const latest=useRef(data);
  const {kind,fields:f,steps}=data;
  function write(next:Block){
    if(!node.isConnected)return;
    if(JSON.stringify(next).length+(node.closest('.qd-writer-content')?.textContent?.length??0)>49000){setError('此组件已达到笔记长度限制。');return;}
    latest.current=next;node.dataset.qdBlock=JSON.stringify(next);setData(next);save();
  }
  function patch(p:Properties,index?:number){
    const old=latest.current;
    write(index===undefined?{...old,fields:{...old.fields,...p}}:{...old,steps:old.steps.map((s,i)=>i===index?{...s,...p}:s)});
  }
  const field=(key:string,label:string,multi=false,type='text')=><EditField label={label} value={f[key]} multi={multi} type={type} change={v=>patch({[key]:v})}/>;
  const picture=(v:Properties)=>v.image?<img data-block-image={v.image} alt={v.title||'组件配图'} src={urls.get(v.image)}/>:null;
  const imagePicker=(index?:number)=><label className="qnb-upload" title="添加图片"><Icon name="picture" size={16}/><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="添加图片" onChange={async e=>{
    const file=e.target.files?.[0];if(!file)return;try{const [saved]=await upload([file]);if(saved)patch({image:saved.id},index);}catch(err){setError(String(err));}
  }}/></label>;
  async function ask(){
    if(!question.trim()||busy)return;
    const host=desktopHost();if(!host?.expandKnowledge){setError('请在桌面版连接 Agent 后提问。');return;}
    setBusy(true);setError('');
    try{const result=await host.expandKnowledge({noteId,requestId:crypto.randomUUID(),question,selection:{quote:f.text||question,offset:0}});
      patch({text:result.answer});setQuestion('');
    }catch(err){setError(err instanceof Error?err.message:'Agent 暂时无法回答');}finally{setBusy(false);}
  }
  return <section className={'qnb-card qnb-'+kind} aria-label={blockTypes[kind]+'组件'} onPaste={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    {kind==='idea' && <><header><Icon name="bulb"/><strong>想法</strong></header>{field('text','想法内容',true)}
      <form onSubmit={e=>{e.preventDefault();void ask();}}><input aria-label="向 AI 提问" placeholder="请 AI 帮我完善这个想法" value={question} onChange={e=>setQuestion(e.target.value)}/><button type="submit" disabled={!question.trim()||busy} aria-label="发送问题"><Icon name="arrow-right" size={15}/></button></form></>}
    {kind==='path' && steps.map((s,i)=><div className="qnb-step" key={i}>
      {editing===i?<EditorDialog title="编辑思路" close={()=>setEditing(undefined)}><div className="qnb-edit qnb-step-editor">{picture(s)}<EditField label="标题" value={s.title} change={v=>patch({title:v},i)}/><div className="qnb-description"><EditField label="描述" value={s.description} multi change={v=>patch({description:v},i)}/><div className="qnb-input-actions">{imagePicker(i)}<button aria-label="添加链接" onClick={()=>patch({linkEdit:'1'},i)}><Icon name="link" size={15}/></button></div></div>
        {s.linkEdit==='1' && <EditField label="链接" type="url" value={s.link} change={v=>patch({link:v},i)}/>}
        <footer><button onClick={()=>setEditing(undefined)}>完成</button></footer></div></EditorDialog>
        :<><button className="qnb-step-face" title="双击编辑思路" onDoubleClick={()=>setEditing(i)} onKeyDown={e=>{if(e.key==='Enter')setEditing(i);}}>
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
    {kind==='booking' && <><button className="qnb-caption" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon name="bookmark"/>{f.category}预订{f.title?' · '+f.title:''}</button>
      {f.price && <div className="qnb-flight-route"><strong>{f.from} → {f.to}</strong><span>{f.airline} · {f.departure?.slice(-5)}–{f.arrival?.slice(-5)}</span><small>{f.date} · ¥{f.price} · {f.source}</small></div>}
      {open && (f.category==='航班'||!f.category)?<FlightSearch fields={f} save={values=>{patch(values);setOpen(false);}}/>:open&&<div className="qnb-edit"><div className="qnb-options">{['航班','住宿','火车','租车'].map(name=><button aria-pressed={f.category===name} key={name} onClick={()=>patch({category:name})}>{name}</button>)}</div>
        {field('title',f.category==='住宿'?'住宿名称':f.category==='航班'?'航班号':f.category==='火车'?'车次':'租车公司')}
        {field('from',f.category==='住宿'?'地址':'出发地')}{f.category!=='住宿'&&field('to','目的地')}{field('date','开始时间',false,'datetime-local')}{field('end','结束时间',false,'datetime-local')}{field('reference','预订编号')}{field('details','备注',true)}</div>}</>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
export function NoteBlocks({root,...props}:Omit<CardProps,'node'>&{root:RefObject<HTMLDivElement|null>}){
  const [nodes,setNodes]=useState<HTMLElement[]>([]);
  useLayoutEffect(()=>{
    const editor=root.current;if(!editor)return;
    function scan(){const next=Array.from(editor!.querySelectorAll<HTMLElement>('[data-qd-block]'));setNodes(old=>old.length===next.length&&old.every((n,i)=>n===next[i])?old:next);}
    scan();const watch=new MutationObserver(scan);watch.observe(editor,{childList:true,subtree:true});return()=>watch.disconnect();
  },[root]);
  return nodes.map(node=>createPortal(<Card node={node} {...props}/>,node,node.dataset.instance??(node.dataset.instance=crypto.randomUUID())));
}
