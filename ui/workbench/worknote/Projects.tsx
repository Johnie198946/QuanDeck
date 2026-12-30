import {useId,useState,useMemo,useEffect,useRef,useLayoutEffect} from 'react';
import type {Membership} from '../../../src/data/studioStore';
export type {Membership} from '../../../src/data/studioStore';
import {I,Modal} from './common';
import {noteConnections,connectionId,type ConnectionEdit,type NoteDestination} from '../../../src/data/projections/noteConnections';
import {NoteConnections,RelatedProjects} from './NoteConnections';
import {ProjectBranch,ProjectEntry} from './ProjectEntry';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {scopeKey,type WorkScope,type WorkReference} from '../../../src/data/workNote';
import {foldName} from '../../../src/data/noteTaskIdentity';
import {visibleWork} from '../../../src/data/projections/visibleWork';
import {writingDirectory,requireWorkScope} from '../../../src/data/projections/workWriting';
import {conversationInputs,transferSummary} from '../../../src/data/projections/conversationMemory';
import {scheduleNoteProjects} from '../../../src/data/projections/scheduleNoteProjects';
import type {Studio} from '../../../src/data/travelStudio';
import {writingWeek} from '../../../src/data/projections/writingWeek';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {LoadingState} from '../../../src/components/ui/LoadingState';

export const message=(e:unknown)=>e instanceof Error?e.message:String(e);
export function Projects({current,references,initialScope,close,save,skip,conversation,source,navigate,projectOnly}:{
 projectOnly?:boolean;
 current:Membership;references?:boolean;initialScope?:WorkScope;skip?:string;conversation?:Studio;source?:KnowledgeNote;
 navigate?:(target:NoteDestination)=>void;close:()=>void;save:(v:Membership,links?:ConnectionEdit)=>Promise<void>|void
}){
 const {api,projectSnapshots,refreshProjects,toast}=useWorkdeck();
 const [opened]=useState({current,links:source?.relatedWork??[]});
 const [owner,select]=useState<WorkScope|undefined>(current.owner),[refs,setRefs]=useState(current.refs);
 const [showLinks,viewLinks]=useState(false);
 const [links,updateLinks]=useState(source?.relatedWork??[]);
 const [ready,loaded]=useState(false);
 const [readError,setReadError]=useState(''),[retry,reload]=useState(0);
 const [mode,tab]=useState(!!references),[query,search]=useState(''),[active,browse]=useState(()=>scopeKey(initialScope));
 const [creating,create]=useState<false|'any'|'inline'>(false),[title,edit]=useState(''),[parent,under]=useState('');
 const [busy,saving]=useState(false),[error,warn]=useState(''),[notes,setNotes]=useState<KnowledgeNote[]>([]);
 const [projects,update]=useState(projectSnapshots);
 const lock=useRef(false),trigger=useRef<HTMLButtonElement|null>(null),picked=useRef<HTMLButtonElement|null>(null);
 const formId=useId();
 const entry=useRef<HTMLFormElement|null>(null),general=useRef<HTMLButtonElement|null>(null);
 const [latestChild,markChild]=useState<WorkScope>();
 const created=useRef<WorkScope|undefined>(undefined);
 useLayoutEffect(()=>{
   if(creating){
     const row=entry.current;
     if(!row)return;
     if(error)row.querySelector('input')?.focus({preventScroll:true});
     row.scrollIntoView({block:'nearest'});
     const slot=row.closest('.projectSlot');
     const reveal=()=>row.scrollIntoView({block:'nearest'});
     slot?.addEventListener('transitionend',reveal,{once:true});
     return ()=>slot?.removeEventListener('transitionend',reveal);
   }
   else if(!busy&&created.current&&scopeKey(created.current)===scopeKey(owner)&&picked.current){
     picked.current.focus({preventScroll:true});
     picked.current.scrollIntoView({block:'nearest'});
     if(created.current.sub&&!effectsReduced()){
       const check=picked.current.querySelector('svg:last-child');
       if(check)check.animate([{opacity:0,transform:'scale(.5) rotate(-16deg)'},{opacity:1,transform:'scale(1.18)'},{transform:'scale(1)'}],
         {duration:290,easing:'cubic-bezier(.2,.75,.3,1)'}).id='qd-child-check';
     }
     created.current=undefined;
   }
 },[creating,parent,owner,projects,error,busy]);
 function begin(button:HTMLButtonElement,id=''){
   if(lock.current)return;
   if(creating==='inline'&&parent===id){cancel();return}
   trigger.current=button;
   create(id?'inline':'any');under(id);edit('');warn('');
 }
 function cancel(){
   if(lock.current)return;
   create(false);edit('');warn('');
   const button=trigger.current;
   requestAnimationFrame(()=>(button?.isConnected?button:general.current)?.focus({preventScroll:true}));
 }
 useEffect(()=>{
   let live=true;
   loaded(false);setReadError('');
   void Promise.all([api.listProjects(),readKnowledge()]).then(([s,lib])=>{
     if(live){update(s.map(visibleWork));setNotes(lib.notes);loaded(true)}
   }).catch(e=>{if(live)setReadError(message(e)||'无法读取项目与参考资料。')});
   return ()=>{live=false};
 },[api,skip,retry]);
 const [lastWeek,filterWeek]=useState(false);
 const count=useMemo(()=>conversation&&owner&&!mode?conversationInputs(conversation,owner).length:0,[conversation,owner,mode]);
 const fixed=projectOnly&&!!current.owner;
 const preview=useMemo(()=>{
   const parent=projectOnly&&ready&&owner&&projects.find(p=>p.project.id===owner.project);
   if(parent&&conversation)return transferSummary(conversation,owner,parent,notes);
 },[projectOnly,ready,owner,projects,notes,conversation]);
 const changed=scopeKey(opened.current.owner)!==scopeKey(owner);
 const calendar=useMemo(()=>!projectOnly&&source?scheduleNoteProjects(source,projects):undefined,[projectOnly,source,projects]);
 const hint=projectOnly&&!owner?'选择项目或子项目。确认后整段对话会保存为项目笔记，不会派发任务。':
   mode?'只带入选中的摘录，保留笔记原来的归属。已发送的对话不会随移除而删除。':
   !changed&&calendar?.binding?'日程已关联「'+calendar.label+'」。本篇提问可参考项目记忆。选择所属项目并确认后，整篇笔记才会加入项目文档。':
   !changed&&calendar?'日程各自保留原关联。选择所属项目并确认后，整篇笔记会加入该项目。':
   !changed&&!fixed||!conversation?'把这篇笔记放进一个项目、子项目，或先保存为个人笔记。':
   !owner?'改为个人笔记后，原项目将不再引用本次会话摘要。已发送的消息保持原样。':
   (count?'确认后，项目可从 '+count+' 轮问答中提取你的要求，未答请求会单独标明。'+
     (conversation.kind==='travel'?'带入旅行条件、已有答复的出处和当前安排。':'助手建议会标为未确认。'):
     conversation.kind==='travel'?'确认后，项目可读取本次可用的旅行条件和安排。':'确认后，后续对话将使用这个项目的记忆。')+
     (current.owner&&!fixed?'原项目的对话不会转入。':'');
 const directory=useMemo(()=>writingDirectory(projects,notes,skip),[projects,notes,skip]);
 const choices=useMemo(()=>source&&ready?noteConnections(source,projects,notes):[],[source,projects,notes,ready]);
 const linkChanges=JSON.stringify(links.map(connectionId))!==JSON.stringify(opened.links.map(connectionId));
 const dirty=changed||linkChanges||JSON.stringify(opened.current.refs)!==JSON.stringify(refs);
 const visit=navigate&&!dirty&&!busy?(target:NoteDestination)=>{close();navigate(target)}:undefined;
 function prefer(scope:WorkScope){select(scope);tab(false);viewLinks(false);search('');filterWeek(false);create(false)}
 async function confirm(){
   if(projectOnly&&!owner)throw Error('请先选择项目。');
   if(fixed&&changed)throw Error('参考了项目资料，只能保存到原项目。');
   if(source&&!dirty){close();return}
   if(scopeKey(current.owner)!==scopeKey(opened.current.owner)||JSON.stringify(current.refs)!==JSON.stringify(opened.current.refs)||
     linkChanges&&JSON.stringify(opened.links.map(connectionId))!==JSON.stringify((source?.relatedWork??[]).map(connectionId)))
     throw Error('项目、参考资料或关联已有修改，请重新打开核对。');
   const snapshots=linkChanges||owner?(await api.listProjects()).map(visibleWork):[];
   if(owner){
     update(snapshots);
     requireWorkScope(snapshots,owner);
   }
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
   if(lock.current)return;
   lock.current=true;saving(true);warn('');
   try{await work()}catch(e){warn(message(e))}finally{lock.current=false;saving(false)}
 }
 async function add(){
   const name=title.trim();if(!name)return;
   let scope:WorkScope|undefined;
   if(!parent){
     const r=await api.createProject({name,requestId:crypto.randomUUID()});
     if(!r.ok||!r.projectId)throw Error(r.message||'项目未创建。');
     scope={project:r.projectId};
   }else{
     const s=projects.find(p=>p.project.id===parent&&!p.project.deletedAt);
     if(!api.updateProjectPlanning||!s)throw Error('请重新选择主项目。');
     const r=await api.updateProjectPlanning(parent,{kind:'subproject',action:'add',name,expectedRevision:s.projectPlanning?.revision??0});
     if(!r.ok){
       const latest=(await api.listProjects()).map(visibleWork);
       update(latest);
       if(!latest.some(p=>p.project.id===parent))create(false);
       throw Error(r.message||'子项目未创建。');
     }
     if(r.subprojectId)scope={project:parent,sub:r.subprojectId};
   }
   // Creation is already committed. A failed refresh must not resubmit it.
   const latest=await api.listProjects().catch(()=>{create(false);throw Error('已创建，请重新打开选择。')});
   await refreshProjects().catch(()=>toast('已创建，请重新打开查看最新项目。','error'));
   create(false);edit('');search('');filterWeek(false);update(latest.map(visibleWork));
   if(!scope){
     // Older remote adapters return no ID. Only accept one newly added match.
     const before=projects.find(s=>s.project.id===parent)?.projectPlanning?.subprojects??[];
     const added=latest.find(s=>s.project.id===parent)?.projectPlanning?.subprojects?.filter(g=>
       !before.some(old=>old.id===g.id)&&foldName(g.name)===foldName(name));
     if(added?.length!==1)throw Error('已创建，请重新选择子项目。');
     scope={project:parent,sub:added[0].id};
   }
   requireWorkScope(latest,scope);
   created.current=scope;markChild(scope.sub?scope:undefined);select(scope);
 }
 // Keep the newly inserted child in its editing position until this
 // picker closes. Stored order and the order of existing siblings stay intact.
 if(latestChild&&!mode&&!match&&!week){
   const root=visible.findIndex(p=>p.scope.project===latestChild.project&&!p.scope.sub);
   const child=visible.findIndex(p=>p.id===scopeKey(latestChild));
   if(root>=0&&child>root+1)visible.splice(root+1,0,...visible.splice(child,1));
 }
 const form=()=> <ProjectEntry id={formId} entry={entry} inline={creating==='inline'}
   projects={projects} parent={parent} under={id=>{under(id);warn('')}} title={title}
   edit={value=>{edit(value);warn('')}} error={error} busy={busy} submit={()=>void run(add)} cancel={cancel}/>;
 const dismiss=()=>{if(!lock.current){if(creating)cancel();else close()}};
 return <Modal title={projectOnly?'转入项目':'项目与参考资料'} onClose={dismiss} foot={<>
   <small role="status">{creating?'创建后立即加入项目列表':projectOnly?'确认后结束临时问答':linkChanges?'确认后保存关联':showLinks?'原任务与日期保持不变':mode?'已选 '+refs.length+' 份材料':'归属和参考资料分别保存'}</small>
   <span className="grow"/>
   {(!showLinks||dirty)&&<button type="button" onClick={dismiss} disabled={busy}>取消</button>}
   {creating?<button key="create" type="submit" form={formId} className="primary" disabled={busy||!title.trim()}>创建并选中</button>:
    <button key="confirm" type="button" className="primary" disabled={busy||!ready||!!initialScope&&!refs.length||projectOnly&&!selected} onClick={()=>void run(confirm)}>{showLinks&&!dirty?'完成':'确认'}</button>}
 </>}>
   {!initialScope&&!projectOnly&&<div className="seg" role="group" aria-label="项目与参考" data-segment-control="">
    <button disabled={busy} aria-pressed={!mode&&!showLinks} onClick={()=>{viewLinks(false);tab(false);search('')}}>所属项目</button>
    {source&&<button disabled={busy} aria-pressed={showLinks} onClick={()=>{viewLinks(true);tab(false);search('');create(false)}}>任务与日程</button>}
    <button disabled={busy} aria-pressed={mode} onClick={()=>{viewLinks(false);tab(true);search('');create(false)}}>参考项目{refs.length?' · '+refs.length:''}</button></div>}
   <p className="helper" aria-live="polite">{showLinks?dirty?'确认保存后即可打开原记录。关联不会派发任务或发送正文。':'点标题打开原记录。新增关联只保存链接，不会派发任务或发送正文。':hint}</p>
   {preview&&selected&&<p className="helper" role="status">
     保存到「{[selected.group,selected.title].filter(Boolean).join(' / ')}」。已答 {preview.answered} 轮，未答 {preview.unanswered} 轮。
     {!!preview.excluded&&<>另有 {preview.excluded} 轮只保留在笔记中。</>}
     {!!preview.review&&<>有 {preview.review} 轮条件待核对，不会替换已确认的决定。</>}
     不派发任务。
   </p>}
   {!creating&&error&&<p className="warn" role="alert">{error}</p>}
   {readError&&<p className="warn" role="alert">{readError} <button type="button" onClick={()=>reload(n=>n+1)}>重新读取</button></p>}
   {fixed?(!ready&&!readError?<LoadingState>正在核对项目</LoadingState>:ready&&!selected&&<p className="warn" role="alert">原项目或子项目已不可用。</p>):
    source&&showLinks?(ready?<NoteConnections rows={choices} owner={owner} links={links} initial={source.relatedWork??[]} noteId={source.id}
      created={day=>{close();toast('已加入 '+day+' 的日程')}} change={updateLinks} open={visit} chooseOwner={prefer}/>:!readError&&<LoadingState>正在读取任务与日程</LoadingState>):<>
   {!mode&&!query&&!week&&creating!=='any'&&source&&<RelatedProjects rows={choices.filter(row=>row.intrinsic||links.some(l=>connectionId(l)===row.id))} owner={owner} chooseOwner={prefer}/>}
   {!mode&&owner&&ready&&!selected&&<p className="warn" role="status">原项目或子项目已不可用，请重新选择归属。</p>}
   {!mode&&source&&changed&&selected&&<p className="helper" role="status">整篇笔记将出现在「{[selected.group,selected.title].filter(Boolean).join(' / ')}」的项目文档中。原有待办归属不变。</p>}
   {!mode&&source&&owner&&visit&&all.some(p=>p.id===scopeKey(owner))&&<button type="button" className="hintAct" onClick={()=>visit({page:'projects',id:owner.project,documents:true})}><I n="folder"/>打开所属项目 <I n="arrow-right" size={14}/></button>}
   {mode&&!!refs.length&&<div className="included">{refs.map(r=><button key={r.key} onClick={()=>toggle(r)} title={'移除 '+r.label}><span>{r.label}</span><I n="close" size={12}/></button>)}</div>}
   <div className="workFilter"><label className="find"><I n="search"/><input placeholder={mode?'搜索项目或摘录':'搜索项目或子项目'} value={query} disabled={!!creating||busy} aria-label="搜索项目" onChange={e=>search(e.target.value)}/></label>
    <button type="button" aria-pressed={lastWeek} disabled={!!creating||busy} onClick={()=>{filterWeek(!lastWeek);browse('')}}>上周有记录</button></div>
   {week&&<small>{week.start} 至 {week.end}</small>}
   <div className="tree">
    {!projectOnly&&!mode&&!query&&!week&&<button disabled={busy} aria-pressed={!owner} onClick={()=>{select(undefined);create(false);warn('')}}><I n="user"/>个人笔记<span className="grow"/>{!owner&&<I n="check"/>}</button>}
    {!ready&&!readError&&<LoadingState size="inline">{mode?'正在读取参考资料':'正在读取项目'}</LoadingState>}
    {(!mode||ready)&&visible.map(p=>{
      const open=active===p.id||!!query&&visible.length===1;
      const chosen=scopeKey(owner)===p.id;
      const inserting=creating==='inline'&&parent===p.scope.project&&!p.scope.sub;
      return <div key={p.id}>
       <div className="projectChoice" data-inserting={inserting||undefined}>
       <button type="button" ref={!mode&&chosen?picked:undefined} aria-pressed={!mode?chosen:undefined}
        aria-expanded={mode?open:undefined} disabled={busy||mode&&!p.materials.length}
        className={p.group?'child':''} onClick={()=>{if(mode)browse(open?'':p.id);else {select(p.scope);create(false);warn('')}}}>
        {p.group&&<ProjectBranch/>}<I n="folder"/><span>{p.title}{!!p.group&&!!query&&<small>{p.group}</small>}</span><span className="grow"/>
        {mode?<><small>{p.materials.length} 份</small><I n={open?'chevron-down':'chevron-right'} size={13}/></>:chosen&&<I n="check"/>}
       </button>
       {!mode&&!p.scope.sub&&<button type="button" className="addChild" disabled={busy||!ready||!api.updateProjectPlanning}
        aria-label={inserting?'取消新建子项目':'在「'+p.title+'」下新建子项目'} title={inserting?'取消新建':'新建子项目'}
        aria-expanded={inserting} aria-controls={inserting?formId:undefined}
        onClick={e=>begin(e.currentTarget,p.scope.project)}><I n="plus" size={17}/></button>}
       </div>
       {!mode&&!p.scope.sub&&<div className="projectSlot" data-open={inserting||undefined} data-placed={!inserting&&latestChild?.project===p.scope.project||undefined}>
         <div>{inserting&&form()}</div>
       </div>}
       {mode&&open&&p.materials.map(m=>{
         const marked=refs.some(v=>v.key===m.key);
         return <button key={m.key} aria-pressed={marked} className="snippet" onClick={()=>toggle(m)}>
          <I n={marked?'check-square':'document'}/><span>{m.label}<small>{m.text}</small></span></button>
       })}
      </div>;
    })}
    {ready&&!visible.length&&<p className="helper">{week?'上周没有匹配记录，可取消筛选查看全部项目。':'没有匹配的项目。'}</p>}
   </div>
   {!mode&&(creating==='any'?form():<button ref={general} className="hintAct addProject" disabled={busy||!ready||!!creating}
     onClick={e=>begin(e.currentTarget)}><I n="plus"/>新建项目或子项目</button>)}
   </>}
 </Modal>
}
