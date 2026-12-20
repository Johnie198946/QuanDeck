import {AgentLogo} from '../ui/AgentLogo';
import {ProjectMemoryButton} from './ProjectMemoryDialog';
import {PlanIllustration} from './PlanIllustration';
import {outlineFailure,useOutlineRecovery} from './outlineRecovery';
import {ProjectChoices} from './ProjectChoices';
import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';
import {planningContext} from '../../data/projectOutlines';
import {monthDay} from '../../data/stayChoices';
import {itineraryDisplayText} from '../../data/maps/itineraryText';
import {createContext,useContext,useState,useRef,useMemo,type ReactNode} from 'react';
import {useFormQuestion} from '../chat/useFormQuestion';
import {toolContext} from '../../state/workspaceChat';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {desktopHost} from '../../integration/desktop';
import {canAttemptAgentDispatch} from '../../integration/agentProfiles';
import {testForConfig,useConfiguredAgents} from '../../integration/configuredAgents';
import type {RuntimeCommands} from '../../data/runtimeContracts';
import type {Snapshot} from '../../data/types';
import {outlineKey,readOutlineContent,readOutlineResponse,type OutlineSource,type OutlineInput,type ProjectOutline} from '../../data/projectOutlines';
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
  const [receipt,setReceipt]=useState<{draft:ProjectOutline;snapshot:Snapshot;id:string;count:number;groups:number}>();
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
        const context=await toolContext(api,instruction,instruction,8000,projectId,source.origin?.noteSource?.noteId);
        const response=readOutlineResponse(await host.planNoteSubprojects({projectId,agentId,instruction:context,attachments,source:text}));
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
          if(tasks.length)setReceipt({draft:active,snapshot:updated,id:tasks[0].id,count:tasks.length,groups:new Set(tasks.map(t=>t.subprojectId)).size});
          else toast('相同来源已拆分，请在项目中查看原任务。');
        }
        open(updated.projectPlanning?.outlines?.find(o=>o.id===active.id));
      }}
      note={ref=>{open(undefined);note(ref);}} group={()=>{open(undefined);group(active.projectId);}}/>}
    {receipt&&<ModalDialog className="qo-dialog qo-small" aria-label="已确认拆分" onDismiss={()=>setReceipt(undefined)}>
      <header><DialogCloseButton label="关闭" onClick={()=>setReceipt(undefined)}/><h2>已加入帮你管</h2></header>
      <div className="qo-done"><Icon name="check-square" size={26}/><strong>{receipt.groups} 个子项目 · {receipt.count} 项任务</strong>
        <p>已按你确认的内容写入「{receipt.snapshot.project.name}」任务台账。还没有开始执行。</p>
        <ProjectMemoryButton snapshot={receipt.snapshot} taskId={receipt.id} label="查看任务台账"/></div>
      <footer><button type="button" className="qd-btn ghost" onClick={()=>setReceipt(undefined)}>完成</button>
        <button className="qd-btn primary" onClick={()=>{setReceipt(undefined);group(receipt.draft.projectId,receipt.id);}}>查看子项目</button></footer>
    </ModalDialog>}
  </Reviews.Provider>;
}

function NewOutline({snapshot,close}:{snapshot:Snapshot;close:()=>void}){
  const {available,defaultId}=useTaskAgents(snapshot);
  const {propose}=useOutlineReview();
  const key='quandeck.new-outline.'+snapshot.project.id;
  const [text,setText]=useState(()=>{
    try{return localStorage.getItem(key)??projectProfile(snapshot).goal??'';}catch{return projectProfile(snapshot).goal||'';}
  });
  const [agent,setAgent]=useState('');
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  return <ModalDialog busy={busy} className="qo-dialog qo-small" aria-label="拆子项目" onDismiss={close}>
    <header><DialogCloseButton label="关闭" onClick={close} disabled={busy}/><h2>拆子项目</h2></header>
    <div className="qo-body"><h3>{snapshot.project.name}</h3>
      <textarea rows={4} value={text} aria-label="本次目标" maxLength={8000} disabled={busy}
        placeholder="这次想完成什么？" onChange={e=>{setText(e.target.value);try{localStorage.setItem(key,e.target.value);}catch{fail('无法在本机暂存，请先保留填写内容。');}}}/>
      <label>规划助手{(agent||defaultId)&&<AgentLogo size={20} agent={snapshot.agents.find(a=>a.id===(agent||defaultId))??{id:agent||defaultId,name:available.get(agent||defaultId)||'Agent',color:'#64748b'}}/>}<select value={agent||defaultId} disabled={busy} onChange={e=>setAgent(e.target.value)}>
        {Array.from(available,([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {!available.size&&<p>请先在设置中连接 Agent。</p>}{error&&<p role="alert">{error}</p>}
    </div>
    <footer><button className="qd-btn primary" disabled={busy||!text.trim()||!available.has(agent||defaultId)} onClick={async()=>{
      fail('');wait(true);
      try{await propose(snapshot,{text:text.trim(),attachments:[],agentId:agent||defaultId,instruction:'只拆解本次目标，范围不清请先询问。由我确认分工。'});try{localStorage.removeItem(key);}catch{/* optional recovery */}}
      catch(e){fail(outlineFailure(e));}finally{wait(false);}
    }}>{busy?'正在理解目标…':'生成拆分草案'}</button></footer>
  </ModalDialog>;
}

function preview(text:string){
  return itineraryDisplayText(text).replace(/^(?:#{1,5}|[-*])\s+/gmu,'').replace(/\[S\d+\]|\*\*/gu,'').trim();
}

function OutlineEditor({draft,close,save,note,group}:{
  draft:ProjectOutline;close:()=>void;save:(change:OutlineInput)=>Promise<void>;note:(ref:NoteSourceRef)=>void;group:()=>void;
}){
  const {content,edit,answer,type,dirty,pending,failed,clear,restored}=useOutlineRecovery(draft);
  const [busy,setBusy]=useState(false);
  const waiting=useRef(false);
  const [error,setError]=useState('');
  const [abandon,ask]=useState<'discard'|'close'>();
  const {questions,groups,history,understanding}=content;
  const count=groups.reduce((n,g)=>n+g.tasks.length,0);
  const {id,version,projectId,instruction,text,agentId,attachments,origin}=draft;
  const {snap,projectSnapshots,toast,api}=useWorkdeck();
  const lookup=useFormQuestion(id,'project');
  const [replyText,reply]=useState('');
  const snapshot=[snap,...projectSnapshots].find(row=>row.project.id===projectId);
  const project=snapshot?.project.name;
  const agent=snapshot?.agents.find(row=>row.id===agentId)??{id:agentId,name:agentId,color:'#64748b'};
  const question=questions.length>0;
  const {library,ready}=useKnowledgeLibrary();
  const memory=useMemo(()=>snapshot&&ready?planningContext(snapshot,library):undefined,[snapshot,library,ready]);
  const plan=memory?.projectPlan;
  const dates=plan?.dates;
  const hasBasis=!!(plan?.outcome||plan?.days?.length||memory?.savedFlights?.length||plan?.total);
  const changed=!!memory && !!content.planRevision && content.planRevision!==memory.revision;
  const repeated=questions.some(q=>/(?:提供|发来|补充|告诉|贴出|给我).{0,16}(?:现有|已有|完整|原有|当前|之前的|原来).{0,5}行程/u.test(q));
  const historic=question && (changed || (hasBasis && repeated));
  const reuse=hasBasis?'沿用本项目现有资料和已确认的取舍，按原选段继续拆分。未定方案先比较，保留其他安排。':'按项目最新资料重新核对这份拆分。';
  const canReuse=hasBasis||changed;
  const facts=[plan?.outcome&&'成果笔记',plan?.total&&plan.total+' 份收藏',memory?.savedFlights?.length&&memory.savedFlights.length+' 份候选航班'].filter(Boolean).join(' · ');
  const keyDates=[dates?.first&&monthDay(dates.first)+(dates.arrival?' '+dates.arrival.slice(11,16)+' 抵达':' 开始'),
    dates?.last&&monthDay(dates.last)+' 返程前一晚',dates?.departure&&monthDay(dates.departure.slice(0,10))+' '+dates.departure.slice(11,16)+' 返程',dates?.arrival&&'航班未预订'].filter(Boolean);
  const dismiss=()=>{if(abandon)ask(undefined);else if(failed&&pending)ask('close');else close();};
  async function submit(kind:'ask'|'save'|'confirm'|'dismiss',message=answer.trim()){
    if(waiting.current)return;
    waiting.current=true;setBusy(true);setError('');
    try{
      if(kind==='dismiss'){
        await save({action:'dismiss',id,version});
      }else if(kind==='ask'){
        const host=desktopHost();
        reply('');
        const read=!question&&message===answer.trim()&&lookup.ask(message,{projectId,
          agentConnectionId:snapshot?.runtimeConnections?.[agentId]?.connectionId},content.summary||understanding||text,true);
        if(read){
          const result=await read;reply(result.text);type('');return;
        }
        lookup.clear();
        if(!message||!host?.planNoteSubprojects)throw Error('请在桌面端连接 Agent 并输入补充说明。');
        const previous=readOutlineContent(content);
        const context=message===answer.trim()?await toolContext(api,message,instruction,8000,projectId,origin?.noteSource?.noteId):instruction;
        const response=readOutlineResponse(await host.planNoteSubprojects({projectId,source:text,instruction:context,
          agentId,attachments,previous,answer:message}));
        const next={...response,...(previous.summary!==undefined&&{summary:previous.summary}),groups:response.groups.length?response.groups:previous.groups,
          history:[...history,{question:questions.join('\n'),answer:message}]};
        await save({action:'save',id,version,content:next});
        toast(response.questions.length?'还需补充背景':'已更新原拆分方案');
      }else{
        if(answer.trim())throw Error('有未发送的补充，请先发送或清空。');
        await save({action:kind,id,version,content:readOutlineContent(content)});
        if(kind==='save'){toast('草稿已保留，可从首页继续');close();}
      }
      clear();
    }catch(e){setError(outlineFailure(e));ask(undefined);}
    finally{waiting.current=false;setBusy(false);}
  }
  const ref=origin?.noteSource;
  return <ModalDialog busy={busy} className={'qo-dialog qo-review'+(question?' qo-clarify':'')} aria-label={question?'明确项目范围':'确认拆分方案'}
    onDismiss={dismiss} initialFocus={question?'textarea[aria-label="补充背景"]':'[data-qd-dismiss]'}>
    <header><DialogCloseButton label="关闭草案" disabled={busy} onClick={dismiss}/>
      <h2>{question?(historic?'继续拆分项目':'先了解一下你的项目'):'确认拆分方案'}</h2>
      <button className="qo-icon" type="button" aria-label="删除草稿" disabled={busy} onClick={()=>ask('discard')}><Icon name="trash" size={16}/></button>
    </header>
    <div className="qo-body">
      <div className="qo-crumb">
        <button type="button" disabled={busy||dirty||!!answer} onClick={group}><Icon name="folder" size={14}/>{project}</button>
        {ref&&<button type="button" disabled={busy||dirty||!!answer} onClick={()=>note(ref)}><Icon name="bookmark" size={14}/>{origin.title||'原笔记'}</button>}
        {!question&&<small>{groups.length} 个子项目 · {count} 项任务</small>}
      </div>
      <section className="qo-scope">
        <div><h3>{text}</h3>
          {attachments.length>0&&<p>{attachments.map(file=>file.name).join('、')}</p>}</div>
        <PlanIllustration/>
      </section>
      {question&&<section className="qo-thinking" aria-label="需要确认的问题">
        <strong><AgentLogo agent={agent} size={18}/>{historic?'上次待确认':'请确认'} · {questions.length} 个问题</strong>
        <ol>{questions.map((q,i)=><li key={i}>{q}</li>)}</ol>
        {historic&&<p>项目里已有相关资料。可以只补充变化，或直接沿用现有资料。</p>}
      </section>}
      {!question&&<div className="qo-summary"><label><AgentLogo agent={agent} size={17}/>{agent.name} 整理的目标
        <Icon name="pencil" size={13}/>
        <textarea aria-label="修订拆分目标" rows={2} value={content.summary??understanding} maxLength={2000} disabled={busy}
          placeholder="补充这次的目标和边界" onChange={e=>edit({...content,summary:e.target.value})}/></label>
        {changed&&<button type="button" className="qd-btn ghost" disabled={busy||!!answer.trim()} onClick={()=>void submit('ask',reuse)}>按最新资料更新草案</button>}
      </div>}
      {canReuse&&<section className="qo-basis" aria-label="已有项目资料">
        <details>
          <summary><Icon name="bookmark" size={15}/><span>{changed?'项目资料已更新':facts||'已读取项目行程'}</span><Icon name="chevron-down" size={13}/></summary>
          {memory?.savedFlights?.map((flight,index)=><p key={index}>{flight.text}</p>)}
          {!!plan?.outcome&&<details><summary>{plan.outcome.title}{plan.outcome.edited?' · 已手动编辑':''}</summary>
            <p>{preview(plan.outcome.body)}</p></details>}
          {plan?.days?.map(day=><p key={day.day}><strong>{day.date??'Day '+day.day} {day.title}</strong>{[day.arranged,day.report].filter(Boolean).map((t,i)=><span key={i}>{preview(t)}</span>)}</p>)}
          {!!plan?.selections.length&&<details><summary>项目收藏 · {plan.total}</summary>
            {plan.selections.map((item,i)=><p key={i}><strong>{item.title}</strong><span>{preview(item.text)}</span></p>)}</details>}
        </details>
        {!!keyDates.length&&<small>{keyDates.map(item=><span key={String(item)}>{item}</span>)}</small>}
      </section>}
      {snapshot&&ready&&<ProjectChoices snapshot={snapshot} library={library} disabled={busy}/>}
      {question&&understanding&&<details className="qo-history"><summary>{agent.name} 对目标的理解</summary><p>{understanding}</p></details>}
      {history.length>0&&<details className="qo-history"><summary>已补充 {history.length} 次</summary>{history.map((item,i)=>
        <div key={i}>{item.question&&<small>{item.question}</small>}<p>{item.answer}</p></div>)}</details>}
      {!question&&<OutlineTree groups={groups} agent={agent} busy={busy} change={next=>edit({...content,groups:next})}/>}
    </div>
    <div className="qo-refine">
      <textarea aria-label={question?'补充背景':'追问或调整拆分'} rows={question?3:1} maxLength={4000} disabled={busy} value={answer} onChange={e=>type(e.target.value)}
        placeholder={question&&canReuse?'想补充的变化或偏好（可选）':question?'写下范围、希望交付的成果和分工…':'提问或调整方案，结果会更新到上面…'}
        onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.nativeEvent.isComposing&&answer.trim()){e.preventDefault();void submit('ask');}}}/>
      {!question&&<button type="button" aria-label="发送追问并更新方案" title="发送并更新方案" className="qo-send" disabled={busy||!answer.trim()} onClick={()=>void submit('ask')}><Icon name="plane" size={17}/></button>}
    </div>
    {failed&&<p role="alert">暂存失败。请先保存草稿或复制未发送的回答。</p>}
    {!!(error||replyText)&&<p role={error?'alert':'status'}>{error||replyText}</p>}
    {abandon?<footer role="alert"><span>{abandon==='discard'?'删除当前未确认的草稿？':'本机暂存失败，确定放弃未保存内容？'}</span>
      <button type="button" disabled={busy} onClick={()=>ask(undefined)}>继续编辑</button>
      <button className="qd-btn primary" disabled={busy} type="button" onClick={()=>abandon==='discard'?void submit('dismiss'):close()}>{abandon==='discard'?'删除草稿':'放弃修改'}</button></footer>:
    <footer>
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={()=>dirty&&!answer.trim()?void submit('save'):dismiss()}>{dirty&&!answer.trim()?'保存草稿':'稍后继续'}</button>
      <small role="status">{busy?'正在处理…':<>
        {pending&&!failed&&(restored?'已恢复并暂存 · ':'已暂存 · ')}
        {question?'确认前不会创建任务':changed?'资料已变化，核对后写入台账':'确认后写入任务台账，稍后再开始'}</>}</small>
      {question?<button type="button" className="qd-btn primary" disabled={busy||(!answer.trim()&&!canReuse)} onClick={()=>void submit('ask',answer.trim()||reuse)}>
        {!answer.trim()&&canReuse?'沿用现有资料继续':'补充并继续'}</button>:
        <button type="button" className="qd-btn primary" disabled={busy||!!answer.trim()||!count} onClick={()=>void submit('confirm')}>确认创建 {count} 项任务</button>}
    </footer>}
  </ModalDialog>;
}
