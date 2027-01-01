import { readProjectById } from '../../src/data/projectUpdates';
import {matchedLineChange} from '../../src/data/projectReferenceLines';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';
import {ReadProjectFile,ReferencePicker,SourcePassage} from './DiscussionSources';
import {useContext,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {Icon} from '../../src/components/ui/Icon';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {readKnowledge} from '../../src/data/knowledgeStore';
import {currentProjectLog} from '../../src/data/projectLog';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {buildProjectBranches,type ProjectBranch} from '../../src/data/projections/projectBranches';
import {projectResources} from '../../src/data/projections/projectResources';
import {projectDeliverables} from '../../src/data/projections/projectDeliverables';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {getProjectSpaceCollection} from '../../src/data/projections/projectSpaceCollection';
import type {Snapshot} from '../../src/data/types';
import type {ProjectChatTurn,ProjectReference} from '../../src/data/projectChatRecords';
import {projectCollectionIndex} from './projectSpaceCollectionData';
import {chatHistory} from './projectChatStore';
import {captureReferences,changedReferences,checkReference,decisionId,DiscussionContext,discussionSources,sourceTurn,taskFor,
  type SourceData,type Panel,type ContextItem} from './projectDiscussion';

function useSources(snapshot:Snapshot,branches?:ProjectBranch[]){
  const chat=useContext(DiscussionContext);
  const {library}=useKnowledgeLibrary();
  const rows=useMemo(()=>branches??buildProjectBranches(snapshot),[branches,snapshot]);
  return {snapshot,branches:rows,resources:chat?.resources??[],notes:library.notes};
}

export function DecisionOrigin({snapshot,id}:{snapshot:Snapshot;id:string}){
  const turnId=sourceTurn(id);
  return turnId?<Origin snapshot={snapshot} turnId={turnId}/>:null;
}
function Origin({snapshot,turnId}:{snapshot:Snapshot;turnId:string}){
  const chat=useContext(DiscussionContext);
  const data=useSources(snapshot);
  const note=data.notes.find(n=>n.id===analysisNoteId(snapshot.project.id)&&!n.archivedAt);
  const turn=chatHistory(note).find(t=>t.id===turnId);
  if(!chat)return null;
  if(!turn)return <small className="qdt-unavailable">原对话暂不可用</small>;
  const changed=changedReferences(turn,data);
  return <button type="button" className="qdt-why" onClick={()=>chat.select({turnId,origin:true,scope:turn.scope,resourceKey:turn.resourceKey,compareKey:turn.compareKey})}>
    <Icon name="message" size={14}/>为什么这样定？{changed.length>0&&<em>{changed.length} 处依据待复核</em>}
  </button>;
}

export function ReplyActions({turn,inspect,data}:{turn:ProjectChatTurn;inspect:(panel:Panel)=>void;data:SourceData}){
  const chat=useContext(DiscussionContext)!;
  const [planning,plan]=useState(false);
  const branch=taskFor(data.branches,turn.scope);
  if(!turn.reply||turn.status!=='answered'||turn.execution||turn.tripMode||turn.reply.brief||turn.reply.revision)return null;
  const saved=data.snapshot.projectPlanning?.log?.some(l=>l.id===decisionId(turn.id));
  const changed=changedReferences(turn,data);
  const count=turn.references?.length??0;
  return <div className="qdt-reply-actions">
    {count>0&&<button type="button" className="qdt-cite" data-changed={!!changed.length||undefined}
      onClick={()=>inspect({turn,kind:'references',index:changed.length?turn.references?.indexOf(changed[0]):0})}>
      <Icon name="document" size={14}/>{changed.length?changed.length+' 处依据待复核':'查看依据 · '+count}
    </button>}
    <button type="button" onClick={()=>saved?chat.showOverview(decisionId(turn.id)):inspect({turn,kind:'decision'})}>
      <Icon name={saved?'check-circle':'pencil'} size={14}/>{saved?'查看已记决策':'记为决策'}
    </button>
    {branch&&branch.tone!=='done'&&!branch.task.manualClosure&&<button type="button" onClick={()=>plan(true)}>
      <Icon name="calendar" size={14}/>调整排期
    </button>}
    {branch&&planning&&<ProjectSpacePlanning branch={branch} onClose={()=>plan(false)} onSaved={()=>{plan(false);chat.showTimeline()}}/>}
  </div>;
}

function Passage({reference,now,scope}:{reference:ProjectReference;now:ContextItem[];scope?:ProjectChatTurn['scope']}){
  const {state,source,offset}=checkReference(reference,now);
  const same=state==='same';
  const changed=state==='changed'&&source&&matchedLineChange(reference.excerpt,source.text);
  const start=Math.max(0,(offset??0)-170);
  const end=(offset??0)+reference.excerpt.length;
  return <div className="qdt-passage">
    <div className="qdt-subhead"><strong>{reference.title}</strong>
      <small data-warning={!same||undefined}>{same?reference.clipped?'原文节选':'原文':state==='missing'?'来源已移除':'依据有变化'}</small>
    </div>
    {same&&source?<SourcePassage reference={reference} scope={scope} before={(start>0?'…':'')+source.text.slice(start,offset)}
        after={source.text.slice(end,end+170)+(source.text.length>end+170?'…':'')}/>:<>
      <p>提问时的摘录</p><blockquote><mark>{reference.excerpt}</mark></blockquote>
      {source?<><p>现在的原文</p><blockquote>{changed?<>{changed.before}<mark className="qdt-change">{changed.value}</mark>{changed.after}</>:
        source.text.slice(0,2400)+(source.text.length>2400?'…':'')}</blockquote></>:
        <p>无法再定位原件。请重新选择资料后核对。</p>}
    </>}
  </div>;
}

async function verifyDecision(data:SourceData,turn:ProjectChatTurn,revision:number){
  const library=await readKnowledge();
  const {snapshot}=data;
  const project=snapshot.project.id;
  const note=library.notes.find(n=>n.id===analysisNoteId(project)&&!n.archivedAt);
  const saved=chatHistory(note).find(row=>row.id===turn.id&&row.attempt===turn.attempt);
  if(!saved?.reply||saved.reply.text!==turn.reply?.text||saved.status!=='answered')
    throw Error('原回复已发生变化，请从对话重新打开。');
  if((snapshot.projectPlanning?.revision??0)!==revision)throw Error('项目计划已更新，请重新打开预览。');
  const resources=projectResources(getProjectSpaceCollection(library,project,snapshot),projectCollectionIndex(library,project),
    projectWriting(snapshot,library.notes),projectDeliverables(snapshot,note).all).rows;
  if(changedReferences(saved,{snapshot,branches:buildProjectBranches(snapshot),resources,notes:library.notes}).length)
    throw Error('提问时的依据已变化。请核对原文后重新提问。');
}

function DecisionForm({data,turn,close,inspect}:{data:SourceData;turn:ProjectChatTurn;close:()=>void;inspect:(panel:Panel)=>void}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const {snapshot}=data;
  const chat=useContext(DiscussionContext)!;
  const revision=useRef(snapshot.projectPlanning?.revision??0);
  const [subject,editSubject]=useState(()=>turn.reply!.text.replace(/^[#>*\-\s]+/u,'').split(/[。！？\n]/u)[0].replace(/\*\*/g,'').slice(0,160));
  const [action,editAction]=useState('');
  const [error,fail]=useState('');
  const [busy,working]=useState(false);
  const writing=useRef(false);
  const changed=changedReferences(turn,data);
  const branch=taskFor(data.branches,turn.scope);
  const id=decisionId(turn.id);
  const existing=currentProjectLog(snapshot).find(entry=>entry.id===id);
  async function save(){
    if(!subject.trim()||writing.current||existing||!api.updateProjectPlanning)return;
    writing.current=true;working(true);fail('');
    try{
      const fresh=await readProjectById(api, snapshot.project.id);
      if(!fresh)throw Error('项目已移除。');
      await verifyDecision({...data,snapshot:fresh},turn,revision.current);
      const receipt=await api.updateProjectPlanning(snapshot.project.id,{kind:'log',operation:'save',id,expectedRevision:revision.current,
        fields:{kind:'decision',subject:subject.trim(),owner:'',taskId:turn.scope?.taskId,impact:'',action:action.trim()}});
      if(!receipt.ok)throw Error(receipt.message||'决策没有保存，请重试。');
      try{await refreshProjects();}catch{fail('决策已保存，概览刷新失败。请重新打开项目。');return;}
      toast('已记入项目概览');chat.showOverview(id);
    }catch(cause){fail(cause instanceof Error?cause.message:'保存失败，请重试。');}
    finally{working(false);writing.current=false;}
  }
  return <form className="qdt-decision" onSubmit={e=>{e.preventDefault();void save()}}>
    <small>写入概览 · 风险与决策</small>
    <h2>记下这次决定</h2>
    {branch&&<p>关联任务　{branch.title}</p>}
    <label>决定做什么<textarea required value={subject} maxLength={160} rows={3} disabled={busy||!!existing} onChange={e=>editSubject(e.target.value)}/></label>
    <label>后续行动（选填）<textarea value={action} maxLength={600} rows={2} disabled={busy||!!existing} placeholder="例如，补齐依据后再确认" onChange={e=>editAction(e.target.value)}/></label>
    <p>会保留这轮对话的链接，任务状态和排期保持不变。</p>
    {!!changed.length&&<button className="qdt-warning" type="button" onClick={()=>inspect({kind:'references',turn,index:turn.references?.indexOf(changed[0])})}>有 {changed.length} 处依据已变化，请先复核原文</button>}
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={close}>取消</button>
      {existing?<button type="button" className="qr-primary-action" onClick={()=>chat.showOverview(id)}>查看已记决策</button>:
      <button className="qr-primary-action" type="submit" disabled={busy||!!changed.length||!subject.trim()||!api.updateProjectPlanning}>{busy?'正在保存':'确认记入概览'}</button>}
    </footer>
  </form>;
}

export function DiscussionPanel({snapshot,branches,panel,inspect,close}:{
  snapshot:Snapshot;branches:ProjectBranch[];panel?:Panel;inspect:(p:Panel)=>void;close:()=>void;
}){
  const chat=useContext(DiscussionContext)!;
  const data=useSources(snapshot,branches);
  const turn=panel?.turn;
  const target=turn??chat.target;
  const now=discussionSources(data,target);
  const refs=turn?.references??captureReferences(now,'');
  const [index,select]=useState(panel?.index??0);
  const ref=refs[index];
  const head=useRef<HTMLButtonElement>(null);
  const title=turn?taskFor(branches,turn.scope)?.title||turn.question:refs[0]?.title;
  const log=turn&&currentProjectLog(snapshot).find(e=>e.id===decisionId(turn.id));
  useLayoutEffect(()=>{if(turn)head.current?.focus({preventScroll:true});},[turn]);
  return <section className="qdt-panel" aria-label={panel?.kind==='decision'?'决策预览':turn?'核对依据':'资料原文'}>
    <header><button ref={head} type="button" onClick={close}><Icon name="chevron-left" size={16}/>{panel?'返回':'返回资料与成果'}</button>
      {!turn&&target.resourceKey&&<ReferencePicker/>}
      {target.resourceKey&&now.length>0&&<button type="button" onClick={()=>chat.showResource(ref?.kind==='resource'?ref.key:target.resourceKey!)}>打开原件<Icon name="diagonal-arrow" size={14}/></button>}
    </header>
    {turn&&panel?.kind==='decision'?<DecisionForm data={data} turn={turn} close={close} inspect={inspect}/>:<>
      <small>{turn?'核对依据 · 提问时的项目资料':'正在讨论的资料'}</small>
      <h2>{log?.subject||(!turn&&target.compareKey?'对照两份资料':title)}</h2>
      {!turn&&<ReadProjectFile data={data}/>}
      {log&&<p>当时的问题　{turn?.question}</p>}
      {refs.length>1&&(!target.compareKey||turn)&&<nav aria-label="切换依据">{refs.map((entry,i)=><button type="button" key={entry.key+':'+entry.offset} onClick={()=>select(i)}
        aria-pressed={i===index}>{entry.title}{refs.filter(r=>r.key===entry.key).length>1?' · '+(refs.slice(0,i+1).filter(r=>r.key===entry.key).length):''}{checkReference(entry,now).state!=='same'?' · 待复核':''}</button>)}</nav>}
      {!turn&&target.compareKey?refs.map(entry=><Passage key={entry.key} reference={entry} now={now}/>):ref?<Passage reference={ref} now={now} scope={target.scope}/>:<p role="status">这份原文已不可用。</p>}
      {turn&&!log&&<footer><button type="button" className="qr-primary-action" onClick={()=>inspect({kind:'decision',turn})}>记为决策<Icon name="arrow-right" size={15}/></button></footer>}
    </>}
  </section>;
}
