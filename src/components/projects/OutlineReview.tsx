import {createContext,useContext,useState,useRef,type ReactNode} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {desktopHost} from '../../integration/desktop';
import {canAttemptAgentDispatch} from '../../integration/agentProfiles';
import {testForConfig,useConfiguredAgents} from '../../integration/configuredAgents';
import type {RuntimeCommands} from '../../data/runtimeContracts';
import type {Snapshot} from '../../data/types';
import {outlineKey,readOutlineContent,readOutlineResponse,type OutlineSource,type OutlineInput,type ProjectOutline,type OutlineContent} from '../../data/projectOutlines';
import {projectProfile} from '../../data/projectUnderstanding';
import type {NoteSourceRef} from '../../data/noteTaskSource';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import {OutlineTree} from './OutlineTree';
import './outline-review.css';

export function useTaskAgents(target?:Snapshot){
  const {api}=useWorkdeck();
  const {configured,reusableProfiles,tested} = useConfiguredAgents(target?.agents ?? []);
  const runtime = api as typeof api & Partial<RuntimeCommands>;
  const canRun = api.mode === 'live' && typeof runtime.dispatchProjectTask === 'function';
  const host = desktopHost();
  const available = new Map<string,string>();
  if (canRun) {
    for (const profile of configured) {
      const id = profile.agentId || profile.tool;
      const binding = target?.runtimeConnections?.[id];
      if ((profile.scope === 'application' || binding?.connectionId === profile.connectionId || (host && reusableProfiles.includes(profile))) &&
          canAttemptAgentDispatch(profile,binding,testForConfig(profile,tested))) available.set(id,profile.displayName || target?.agents.find(a => a.id === id)?.name || id);
    }
    for (const agent of target?.agents ?? []) {
      const binding = target?.runtimeConnections?.[agent.id];
      if (binding && canAttemptAgentDispatch(undefined,binding)) {
        available.set(agent.id,agent.name);
      }
    }
  }
  const defaultId = target && available.has(target.defaultAgent) ? target.defaultAgent : available.keys().next().value ?? '';
  return {available,defaultId,host,runtime,canRun};
}

type Routes={
  propose:(snapshot:Snapshot,source:OutlineSource)=>Promise<void>;
  open:(draft:ProjectOutline)=>void;
  start:(snapshot:Snapshot)=>void;
};
const Reviews=createContext<Routes|null>(null);
export function useOutlineReview(){
  const context=useContext(Reviews);
  if(!context)throw Error('拆分入口尚未准备好。');
  return context;
}
export function pendingOutlines(projects:Snapshot[],noteId?:string){
  return projects.flatMap(row=>row.project.deletedAt?[]:row.projectPlanning?.outlines??[])
    .filter(draft=>!noteId||draft.origin?.noteSource?.noteId===noteId)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
export function OutlineInbox({projects,noteId}:{projects:Snapshot[];noteId?:string}){
  const {open}=useOutlineReview();
  const pending=pendingOutlines(projects,noteId);
  if(!pending.length)return null;
  return <div className="qo-inbox" aria-label="待确认的拆分">{pending.map(row=>
    <button className="qo-notice" type="button" key={row.id} onClick={()=>open(row)}>
      <Icon name={row.questions.length?'message-question':'folder'} size={16}/>
      <strong>{row.questions.length?'待补充':'待确认'}</strong>
      <span>{projects.find(s=>s.project.id===row.projectId)?.project.name} · {row.text}</span>
      <Icon name="chevron-right" size={15}/>
    </button>)}</div>;
}

export function OutlineCenter({children,group,note}:{children:ReactNode;group:(project:string,taskId?:string)=>void;note:(ref:NoteSourceRef)=>void}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const [active,open]=useState<ProjectOutline>();
  const [creating,start]=useState<Snapshot>();
  const [receipt,setReceipt]=useState<{draft:ProjectOutline;id:string;count:number;groups:number}>();
  const pending=useRef(new Set<string>());
  async function latest(id:string){
    const snapshot=(await api.listProjects()).find(s=>s.project.id===id&&!s.project.deletedAt);
    if(!snapshot)throw Error('找不到当前项目。');
    return snapshot;
  }
  async function write(projectId:string,change:OutlineInput){
    const before=await latest(projectId);
    const result=await api.updateProjectPlanning?.(projectId,{...change,kind:'outline',expectedRevision:before.projectPlanning?.revision??0});
    if(!result?.ok)throw Error(result?.message||'拆分未保存，请重新核对。');
    await refreshProjects();
    return latest(projectId);
  }
  const propose:Routes['propose']=async(snapshot,source)=>{
    const projectId=snapshot.project.id;
    const id=outlineKey(projectId,source);
    if(pending.current.has(id))throw Error('这一段正在拆分，请稍候。');
    pending.current.add(id);
    try{
      let current=await latest(projectId);
      let row=current.projectPlanning?.outlines?.find(o=>o.id===id);
      if(!row){
        const host=desktopHost();
        if(!host?.planNoteSubprojects)throw Error('请在桌面端连接 Agent 后重试。');
        const {text,agentId,instruction,attachments}=source;
        const response=readOutlineResponse(await host.planNoteSubprojects({projectId,agentId,instruction,attachments,source:text}));
        current=await write(projectId,{action:'propose',source,response});
        row=current.projectPlanning?.outlines?.find(o=>o.id===id);
        if(!row)throw Error('拆分已更新，请重新打开项目。');
        toast(current.project.name+(row.questions.length?' · 拆分需要补充背景':' · 拆分草案待确认'));
      }
      start(undefined);open(row);
    }finally{pending.current.delete(id);}
  };
  return <Reviews.Provider value={{propose,start,open}}>{children}
    {creating&&<NewOutline snapshot={creating} close={()=>start(undefined)}/>}
    {active&&<OutlineEditor key={active.id+active.version} draft={active} close={()=>open(undefined)}
      save={async change=>{
        const updated=await write(active.projectId,change);
        if(change.action==='confirm'){
          const tasks=Object.values(updated.tasks).filter(task=>task.splitApproval?.outlineId===active.id&&!updated.collaboration?.tasks[task.id]?.archived);
          if(tasks.length)setReceipt({draft:active,id:tasks[0].id,count:tasks.length,groups:new Set(tasks.map(t=>t.subprojectId)).size});
          else toast('相同来源已拆分，请在项目中查看原任务。');
        }
        open(updated.projectPlanning?.outlines?.find(o=>o.id===active.id));
      }}
      note={ref=>{open(undefined);note(ref);}} group={()=>{open(undefined);group(active.projectId);}}/>}
    {receipt&&<ModalDialog className="qo-dialog qo-small" aria-label="已确认拆分" onDismiss={()=>setReceipt(undefined)}>
      <header><DialogCloseButton label="关闭" onClick={()=>setReceipt(undefined)}/><h2>已加入帮你管</h2></header>
      <div className="qo-done"><Icon name="check-square" size={26}/><strong>{receipt.groups} 个子项目 · {receipt.count} 项任务</strong>
        <p>可以按分工批量开始，或稍后从项目中继续。</p></div>
      <footer><button type="button" className="qd-btn ghost" onClick={()=>setReceipt(undefined)}>完成</button>
        <button className="qd-btn primary" onClick={()=>{setReceipt(undefined);group(receipt.draft.projectId,receipt.id);}}>查看子项目</button></footer>
    </ModalDialog>}
  </Reviews.Provider>;
}

function NewOutline({snapshot,close}:{snapshot:Snapshot;close:()=>void}){
  const {available,defaultId}=useTaskAgents(snapshot);
  const {propose}=useOutlineReview();
  const [text,setText]=useState(()=>projectProfile(snapshot).goal||'');
  const [agent,setAgent]=useState('');
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  return <ModalDialog busy={busy} className="qo-dialog qo-small" aria-label="拆子项目" onDismiss={close}>
    <header><DialogCloseButton label="关闭" onClick={close} disabled={busy}/><h2>拆子项目</h2></header>
    <div className="qo-body"><h3>{snapshot.project.name}</h3>
      <textarea rows={4} value={text} aria-label="本次目标" maxLength={8000} disabled={busy}
        placeholder="这次想完成什么？" onChange={e=>setText(e.target.value)}/>
      <label>规划助手<select value={agent||defaultId} disabled={busy} onChange={e=>setAgent(e.target.value)}>
        {Array.from(available,([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {!available.size&&<p>请先在设置中连接 Agent。</p>}{error&&<p role="alert">{error}</p>}
    </div>
    <footer><button className="qd-btn primary" disabled={busy||!text.trim()||!available.has(agent||defaultId)} onClick={async()=>{
      fail('');wait(true);
      try{await propose(snapshot,{text:text.trim(),attachments:[],agentId:agent||defaultId,instruction:'只拆解本次目标，范围不清请先询问。由我确认分工。'});}
      catch(e){fail(e instanceof Error?e.message:'未能生成拆分。');}finally{wait(false);}
    }}>{busy?'正在理解目标…':'生成拆分草案'}</button></footer>
  </ModalDialog>;
}

function OutlineEditor({draft,close,save,note,group}:{
  draft:ProjectOutline;close:()=>void;save:(change:OutlineInput)=>Promise<void>;note:(ref:NoteSourceRef)=>void;group:()=>void;
}){
  const [content,edit]=useState<OutlineContent>(()=>readOutlineContent(draft));
  const [answer,type]=useState('');
  const [busy,setBusy]=useState(false);
  const waiting=useRef(false);
  const [error,setError]=useState('');
  const [abandon,ask]=useState<'discard'|'close'>();
  const dirty=content.groups!==undefined&&JSON.stringify(content.groups)!==JSON.stringify(draft.groups);
  const {questions,groups,history,understanding}=content;
  const count=groups.reduce((n,g)=>n+g.tasks.length,0);
  const {id,version,projectId,instruction,text,agentId,attachments,origin}=draft;
  const {snap,projectSnapshots,toast}=useWorkdeck();
  const snapshot=[snap,...projectSnapshots].find(row=>row.project.id===projectId);
  const project=snapshot?.project.name;
  const agent=snapshot?.agents.find(row=>row.id===agentId)?.name||agentId;
  const question=questions.length>0;
  const dismiss=()=>{if(abandon)ask(undefined);else if(answer.trim()||dirty)ask('close');else close();};
  async function submit(kind:'ask'|'save'|'confirm'|'dismiss'){
    if(waiting.current)return;
    waiting.current=true;setBusy(true);setError('');
    try{
      if(kind==='dismiss'){
        await save({action:'dismiss',id,version});
      }else if(kind==='ask'){
        const host=desktopHost();
        if(!answer.trim()||!host?.planNoteSubprojects)throw Error('请在桌面端连接 Agent 并输入补充说明。');
        const previous=readOutlineContent(content);
        const response=readOutlineResponse(await host.planNoteSubprojects({projectId,source:text,instruction,
          agentId,attachments,previous,answer:answer.trim()}));
        const next={...response,groups:response.groups.length?response.groups:previous.groups,
          history:[...history,{question:questions.join('\n'),answer:answer.trim()}]};
        await save({action:'save',id,version,content:next});
        toast(response.questions.length?'还需补充背景':'已更新原拆分方案');
      }else{
        if(answer.trim())throw Error('有未发送的补充，请先发送或清空。');
        await save({action:kind,id,version,content:readOutlineContent(content)});
        if(kind==='save'){toast('草稿已保留，可从首页继续');close();}
      }
    }catch(e){setError(e instanceof Error?e.message:'更新失败，请重试。');ask(undefined);}
    finally{waiting.current=false;setBusy(false);}
  }
  const ref=origin?.noteSource;
  return <ModalDialog busy={busy} className={'qo-dialog'+(question?' qo-small':'')} aria-label={question?'明确项目范围':'确认拆分方案'}
    onDismiss={dismiss} initialFocus={question?'textarea[aria-label="补充背景"]':'[data-qd-dismiss]'}>
    <header><DialogCloseButton label="关闭草案" disabled={busy} onClick={dismiss}/>
      <h2>{question?'先了解一下你的项目':'确认拆分方案'}</h2>
      <button className="qo-icon" type="button" aria-label="删除草稿" disabled={busy} onClick={()=>ask('discard')}><Icon name="trash" size={16}/></button>
    </header>
    <div className="qo-body">
      <div className="qo-crumb">
        <button type="button" disabled={busy||dirty||!!answer} onClick={group}><Icon name="folder" size={14}/>{project}</button>
        {ref&&<button type="button" disabled={busy||dirty||!!answer} onClick={()=>note(ref)}><Icon name="bookmark" size={14}/>{origin.title||'原笔记'}</button>}
        {!question&&<small>{groups.length} 个子项目 · {count} 项任务</small>}
      </div>
      <details className="qo-scope"><summary title={text}>{text}</summary><p>{text}</p>
        {attachments.length>0&&<p>{attachments.map(file=>file.name).join('、')}</p>}</details>
      <div className="qo-thinking">
        <span><Icon name="ask-ai" size={17}/></span>
        <div><strong>{agent} · {question?'需要你的补充':'对目标的理解'}</strong>
          {understanding&&<p>{understanding}</p>}
          {question&&<ol>{questions.map((q,i)=><li key={i}>{q}</li>)}</ol>}
        </div>
      </div>
      {history.length>0&&<details className="qo-history"><summary>已补充 {history.length} 次</summary>{history.map((item,i)=>
        <div key={i}>{item.question&&<small>{item.question}</small>}<p>{item.answer}</p></div>)}</details>}
      {!question&&<OutlineTree groups={groups} agent={agent} busy={busy} change={next=>edit({...content,groups:next})}/>}
    </div>
    <div className="qo-refine">
      <textarea aria-label={question?'补充背景':'追问或调整拆分'} rows={question?3:1} maxLength={4000} disabled={busy} value={answer} onChange={e=>type(e.target.value)}
        placeholder={question?'写下范围、希望交付的成果和分工…':'提问或调整方案，结果会更新到上面…'}
        onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.nativeEvent.isComposing&&answer.trim()){e.preventDefault();void submit('ask');}}}/>
      <button type="button" aria-label={question?'发送背景':'发送追问并更新方案'} title="发送并更新方案" className="qo-send" disabled={busy||!answer.trim()} onClick={()=>void submit('ask')}><Icon name="plane" size={17}/></button>
    </div>
    {!!error&&<p role="alert">{error}</p>}
    {abandon?<footer role="alert"><span>{abandon==='discard'?'删除当前未确认的草稿？':'放弃未保存的修改？'}</span>
      <button type="button" disabled={busy} onClick={()=>ask(undefined)}>继续编辑</button>
      <button className="qd-btn primary" disabled={busy} type="button" onClick={()=>abandon==='discard'?void submit('dismiss'):close()}>{abandon==='discard'?'删除草稿':'放弃修改'}</button></footer>:
    <footer>
      <button type="button" className="qd-btn ghost" disabled={busy||!!answer.trim()} onClick={()=>dirty?void submit('save'):close()}>{dirty?'保存草稿':'稍后继续'}</button>
      <small role="status">{busy?'正在处理…':question?'补充后生成草案':'确认只创建任务，稍后可批量开始'}</small>
      {question?<button type="button" className="qd-btn primary" disabled={busy||!answer.trim()} onClick={()=>void submit('ask')}>补充并继续</button>:
        <button type="button" className="qd-btn primary" disabled={busy||!!answer.trim()||!count} onClick={()=>void submit('confirm')}>确认创建 {count} 项任务</button>}
    </footer>}
  </ModalDialog>;
}
