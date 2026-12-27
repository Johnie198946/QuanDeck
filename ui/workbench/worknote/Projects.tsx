import {useState,useMemo,useEffect} from 'react';
import type {Membership} from '../../../src/data/studioStore';
export type {Membership} from '../../../src/data/studioStore';
import {I,Modal} from './common';
import {noteConnections,connectionId,type ConnectionEdit,type NoteDestination} from '../../../src/data/projections/noteConnections';
import {NoteConnections,RelatedProjects} from './NoteConnections';
import {WorkLinkPicker,projectOptions} from '../WorkLinkPicker';
import {scopeKey,type WorkScope,type WorkReference} from '../../../src/data/workNote';
import {writingDirectory} from '../../../src/data/projections/workWriting';
import {conversationInputs} from '../../../src/data/projections/conversationMemory';
import type {Studio} from '../../../src/data/travelStudio';
import {writingWeek} from '../../../src/data/projections/writingWeek';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {LoadingState} from '../../../src/components/ui/LoadingState';

export const message=(e:unknown)=>e instanceof Error?e.message:String(e);
export function Projects({current,references,initialScope,close,save,skip,conversation,source,schedules,navigate}:{
 current:Membership;references?:boolean;initialScope?:WorkScope;skip?:string;conversation?:Studio;source?:KnowledgeNote;schedules?:boolean;
 navigate?:(target:NoteDestination)=>void;close:()=>void;save:(v:Membership,links?:ConnectionEdit)=>Promise<void>|void
}){
 const {api,projectSnapshots,refreshProjects,toast}=useWorkdeck();
 const [owner,select]=useState<WorkScope|undefined>(current.owner),[refs,setRefs]=useState(current.refs);
 const [showLinks,viewLinks]=useState(!!schedules);
 const [links,updateLinks]=useState(source?.relatedWork??[]);
 const [ready,loaded]=useState(false);
 const [readError,setReadError]=useState(''),[retry,reload]=useState(0);
 const [mode,tab]=useState(!!references),[query,search]=useState(''),[active,browse]=useState(()=>scopeKey(initialScope));
 const [creating,create]=useState(false),[title,edit]=useState(''),[parent,under]=useState('');
 const [busy,saving]=useState(false),[error,warn]=useState(''),[notes,setNotes]=useState<KnowledgeNote[]>([]);
 const [projects,update]=useState(projectSnapshots);
 useEffect(()=>{
   let live=true;
   loaded(false);setReadError('');
   void Promise.all([api.listProjects(),readKnowledge()]).then(([s,lib])=>{
     if(live){update(s);setNotes(lib.notes);loaded(true)}
   }).catch(e=>{if(live)setReadError(message(e)||'无法读取项目与参考资料。')});
   return ()=>{live=false};
 },[api,skip,retry]);
 const [lastWeek,filterWeek]=useState(false);
 const count=useMemo(()=>conversation&&owner&&!mode?conversationInputs(conversation,owner).length:0,[conversation,owner,mode]);
 const changed=scopeKey(current.owner)!==scopeKey(owner);
 const hint=mode?'只带入选中的摘录，保留笔记原来的归属。已发送的对话不会随移除而删除。':
   !changed||conversation?.kind!=='note'?'把这篇笔记放进一个项目、子项目，或先保存为个人笔记。':
   !owner?'改为个人笔记后，原项目将不再引用本次会话摘要。已发送的消息保持原样。':
   (count?'确认后，项目可从 '+count+' 轮问答中提取你的要求，助手建议会标为未确认。':'确认后，后续对话将使用这个项目的记忆。')+
     (current.owner?'原项目的对话不会转入。':'');
 const directory=useMemo(()=>writingDirectory(projects,notes,skip),[projects,notes,skip]);
 const choices=useMemo(()=>source&&ready?noteConnections(source,projects,notes):[],[source,projects,notes,ready]);
 const linkChanges=JSON.stringify(links.map(connectionId))!==JSON.stringify((source?.relatedWork??[]).map(connectionId));
 const dirty=changed||linkChanges||JSON.stringify(current.refs)!==JSON.stringify(refs);
 const visit=navigate&&!dirty&&!busy?(target:NoteDestination)=>{close();navigate(target)}:undefined;
 function prefer(scope:WorkScope){select(scope);tab(false);viewLinks(false);search('');filterWeek(false);create(false)}
 async function confirm(){
   if(source&&!dirty){close();return}
   const snapshots=source&&(linkChanges||changed)?await api.listProjects():[];
   if(source&&changed&&owner&&!snapshots.some(s=>s.project.id===owner.project&&!s.project.deletedAt&&
      (!owner.sub||s.projectPlanning?.subprojects?.some(g=>g.id===owner.sub))))throw Error('所属项目已有变化，请重新打开核对。');
   await save({owner,refs},linkChanges?{before:source?.relatedWork??[],after:links,choices,projects:snapshots}:undefined);
   close();
 }
 const week=useMemo(()=>lastWeek?writingWeek(directory,projects,notes):undefined,[lastWeek,directory,projects,notes]);
 const all=directory.projects;
 const selected=owner&&all.find(p=>p.id===scopeKey(owner));
 const match=query.trim().toLowerCase();
 const visible=(week?.projects||all).filter(p=>(!week||!mode||p.materials.length)&&[p.title,p.group,...mode?p.materials.flatMap(m=>[m.label,m.text]):[]].join(' ').toLowerCase().includes(match));
 const toggle=(ref:WorkReference)=>{
   if(refs.some(r=>r.key===ref.key))setRefs(refs.filter(r=>r.key!==ref.key));
   else if(refs.length>=6)warn('每次最多选择 6 份摘录。');
   else {setRefs([...refs,ref]);warn('')}
 };
 async function run(work:()=>Promise<void>){
   if(busy)return;
   saving(true);warn('');
   try{await work()}catch(e){warn(message(e))}finally{saving(false)}
 }
 async function add(){
   const name=title.trim();if(!name)return;
   let scope:WorkScope;
   if(!parent){
     const r=await api.createProject({name,requestId:crypto.randomUUID()});
     if(!r.ok||!r.projectId)throw Error(r.message||'项目未创建。');
     scope={project:r.projectId};
   }else{
     const s=projects.find(p=>p.project.id===parent);
     if(!api.updateProjectPlanning||!s)throw Error('请重新选择主项目。');
     const r=await api.updateProjectPlanning(parent,{kind:'subproject',action:'add',name,expectedRevision:s.projectPlanning?.revision??0});
     if(!r.ok)throw Error(r.message||'子项目未创建。');
     const next=(await api.listProjects()).find(p=>p.project.id===parent);
     const sub=next?.projectPlanning?.subprojects?.find(g=>g.name===name&&!s.projectPlanning?.subprojects?.some(old=>old.id===g.id));
     if(!sub)throw Error('请刷新后选择新建的子项目。');
     scope={project:parent,sub:sub.id};
   }
   await refreshProjects();update(await api.listProjects());select(scope);edit('');create(false);search('');filterWeek(false);
 }
 return <Modal title="项目与参考资料" onClose={()=>!busy&&close()} foot={<><small role="status">{linkChanges?'确认后保存关联':showLinks?'原任务与日期保持不变':mode?'已选 '+refs.length+' 份材料':'归属和参考资料分别保存'}</small><span className="grow"/>{(!showLinks||dirty)&&<button onClick={close} disabled={busy}>取消</button>}
   <button className="primary" disabled={busy||creating||!!initialScope&&!refs.length} onClick={()=>void run(confirm)}>{showLinks&&!dirty?'完成':'确认'}</button></>}>
   {!initialScope&&<div className="seg" role="group" aria-label="项目与参考" data-segment-control="">
    <button aria-pressed={!mode&&!showLinks} onClick={()=>{viewLinks(false);tab(false);search('')}}>所属项目</button>
    {source&&<button aria-pressed={showLinks} onClick={()=>{viewLinks(true);tab(false);search('');create(false)}}>任务与日程</button>}
    <button aria-pressed={mode} onClick={()=>{viewLinks(false);tab(true);search('');create(false)}}>参考项目{refs.length?' · '+refs.length:''}</button></div>}
   <p className="helper" aria-live="polite">{showLinks?dirty?'确认保存后即可打开原记录。关联不会派发任务或发送正文。':'点标题打开原记录。新增关联只保存链接，不会派发任务或发送正文。':hint}</p>
   {error&&<p className="warn" role="alert">{error}</p>}
   {readError&&<p className="warn" role="alert">{readError} <button type="button" onClick={()=>reload(n=>n+1)}>重新读取</button></p>}
   {source&&showLinks?(ready?<NoteConnections rows={choices} owner={owner} links={links} initial={source.relatedWork??[]} noteId={source.id}
      created={day=>{close();toast('已加入 '+day+' 的日程')}} change={updateLinks} open={visit} chooseOwner={prefer}/>:!readError&&<LoadingState>正在读取任务与日程</LoadingState>):<>
   {!mode&&!query&&!week&&!creating&&source&&<RelatedProjects rows={choices.filter(row=>row.intrinsic||links.some(l=>connectionId(l)===row.id))} owner={owner} chooseOwner={prefer}/>}
   {!mode&&source&&changed&&selected&&<p className="helper" role="status">整篇笔记将出现在「{[selected.group,selected.title].filter(Boolean).join(' / ')}」的项目文档中。原有待办归属不变。</p>}
   {!mode&&source&&owner&&visit&&all.some(p=>p.id===scopeKey(owner))&&<button type="button" className="hintAct" onClick={()=>visit({page:'projects',id:owner.project,documents:true})}><I n="folder"/>打开所属项目 <I n="arrow-right" size={14}/></button>}
   {mode&&!!refs.length&&<div className="included">{refs.map(r=><button key={r.key} onClick={()=>toggle(r)} title={'移除 '+r.label}><span>{r.label}</span><I n="close" size={12}/></button>)}</div>}
   <div className="workFilter"><label className="find"><I n="search"/><input placeholder={mode?'搜索项目或摘录':'搜索项目或子项目'} value={query} aria-label="搜索项目" onChange={e=>search(e.target.value)}/></label>
    <button type="button" aria-pressed={lastWeek} onClick={()=>{filterWeek(!lastWeek);browse('')}}>上周有记录</button></div>
   {week&&<small>{week.start} 至 {week.end}</small>}
   <div className="tree">
    {!mode&&!query&&!week&&<button aria-pressed={!owner} onClick={()=>select(undefined)}><I n="user"/>个人笔记<span className="grow"/>{!owner&&<I n="check"/>}</button>}
    {!ready&&!readError&&<LoadingState size="inline">{mode?'正在读取参考资料':'正在读取项目'}</LoadingState>}
    {(!mode||ready)&&visible.map(p=>{
      const open=active===p.id||!!query&&visible.length===1;
      const chosen=scopeKey(owner)===p.id;
      return <div key={p.id}>
       <button aria-pressed={!mode?chosen:undefined} aria-expanded={mode?open:undefined} disabled={mode&&!p.materials.length}
        className={p.group?'child':''} onClick={()=>mode?browse(open?'':p.id):select(p.scope)}>
        {p.group&&<span className="indent">└</span>}<I n="folder"/><span>{p.title}{!!p.group&&!!query&&<small>{p.group}</small>}</span><span className="grow"/>
        {mode?<><small>{p.materials.length} 份</small><I n={open?'chevron-down':'chevron-right'} size={13}/></>:chosen&&<I n="check"/>}
       </button>
       {mode&&open&&p.materials.map(m=>{
         const marked=refs.some(v=>v.key===m.key);
         return <button key={m.key} aria-pressed={marked} className="snippet" onClick={()=>toggle(m)}>
          <I n={marked?'check-square':'document'}/><span>{m.label}<small>{m.text}</small></span></button>
       })}
      </div>;
    })}
    {ready&&!visible.length&&<p className="helper">{week?'上周没有匹配记录，可取消筛选查看全部项目。':'没有匹配的项目。'}</p>}
   </div>
   {!mode&&(creating?<form className="stackBox" onSubmit={e=>{e.preventDefault();void run(add)}}>
    <input aria-label="新项目名称" autoFocus placeholder="项目名称" value={title} maxLength={80} onChange={e=>edit(e.target.value)}/>
    <WorkLinkPicker value={parent} label="上级项目" onChange={under} disabled={busy} icon="folder"
      placeholder="选择上级项目" search="搜索项目"
      items={[{id:'',title:'创建独立项目'},...projectOptions(projects.filter(s=>!s.project.deletedAt))]}/>
    <div className="line"><button type="button" onClick={()=>create(false)}>取消</button><span className="grow"/><button className="primary" disabled={!title.trim()||busy}>创建并选中</button></div>
   </form>:<button className="hintAct" onClick={()=>create(true)}><I n="plus"/>新建项目或子项目</button>)}
   </>}
 </Modal>
}
