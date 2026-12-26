import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {usePreferences} from '../../src/state/preferences';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {deskStep,projectDesk,type ProjectStep,type ProjectDesk} from '../../src/data/projections/projectDesk';
import {compareProductAttention,type ProductAttention} from '../../src/data/productAttention';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import {Icon} from '../../src/components/ui/Icon';
import {useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {ArchivedProjectsDialog,DeleteProjectButton} from '../../src/components/projects/ProjectLifecycle';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {OpenNoteSource} from '../../src/components/projects/NoteDispatchTrail';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {ProjectGuideCoverDialog} from './ProjectGuideCoverDialog';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {currentOutcomeText} from './projectGuideEdits';
import {directorySummary} from './projectDirectorySummary';
import {AddProjectTask,ProjectFlight,ProjectEmptyArt,ProjectFolder,ProjectProgressMark,ProjectWhen,useProjectReorder} from './ProjectSignals';
import './subprojects.css';
import './project-inbox-review.css';
import './project-desk.css';

export function ProjectBackButton({onClick,label='返回项目列表'}:{onClick:()=>void;label?:string}){
  return <button className="qr-project-back" type="button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={18}/>
  </button>;
}

type Props={
  projects:Snapshot[];reminders:ProductAttention[];now:number;inboxRequest?:object;
  onOpen:(id:string,groupId?:string)=>void;
  onCreate:()=>void;
  onEdit:(id:string)=>void;
  onTask:(id:string,taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void;
  onNote:OpenNoteSource;
  onSchedule:(key:string,at:number)=>void;
  onAttention:(id:string)=>void;
};

function ProjectActions({project,note,ready,pinned,toggle,edit}:{
  project:Snapshot['project'];note?:KnowledgeNote;ready:boolean;pinned:boolean;toggle:()=>void;edit:()=>void;
}){
  const menu=useId(),tray=useRef<HTMLDivElement>(null);
  const [editing,setEditing]=useState(false);
  const coverUrl=useNoteCover(note?.coverId??projectCoverId(project.id));
  const close=()=>tray.current?.hidePopover();
  return <>
    <button type="button" className="qdesk-more" aria-label={'更多操作：'+project.name} title="更多操作" popoverTarget={menu}>
      <svg width="19" height="19" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.45"/><circle cx="10" cy="10" r="1.45"/><circle cx="16" cy="10" r="1.45"/>
      </svg>
    </button>
    <div ref={tray} className="qdesk-menu" id={menu} popover="auto" aria-label="项目操作">
      <button type="button" aria-pressed={pinned} onClick={()=>{close();toggle()}}><Icon name="pin" size={16}/>{pinned?'取消固定':'固定项目'}</button>
      <button type="button" onClick={()=>{close();edit()}}><Icon name="pencil" size={16}/>编辑项目</button>
      <button type="button" disabled={!ready} onClick={()=>{close();setEditing(true)}}><Icon name="picture" size={16}/>更换封面</button>
      <DeleteProjectButton label projectId={project.id} title={project.name}/>
    </div>
    {editing&&<ProjectGuideCoverDialog project={project} coverId={note?.coverId} coverUrl={coverUrl} settings={note?.projectGuideCover} onClose={()=>setEditing(false)}/>}
  </>;
}

function ProjectRow({desk,next,match,note,summary,pinned,groups,onOpen,onStep,add,children}:{
  desk:ProjectDesk;next?:ProjectStep;match?:{title:string;open:()=>void};note?:KnowledgeNote;summary:string;pinned:boolean;groups:ReturnType<typeof subprojectOverview>['groups'];
  onOpen:Props['onOpen'];onStep:(step:ProjectStep)=>void;add:()=>void;children:React.ReactNode;
}){
  const {project,steps,done,total,today,responses}=desk;
  const allDone=!!total&&!steps.length;
  const owner=next?.card.ownerName;
  const cover=useNoteCover(note?.coverId);
  return <li className="qdesk-row" data-row={project.id}>
    <div className="qdesk-line">
      <button type="button" className="qdesk-name" aria-label={'打开项目：'+project.name}
        data-project-id={project.id} onClick={()=>onOpen(project.id)} title={[project.name,summary].filter(Boolean).join(' · ')}>
        <ProjectFolder id={project.id} color={project.color} cover={cover} complete={allDone}/>
        <span><strong>{project.name}</strong>{pinned&&<Icon name="pin" size={13}/>}</span>
      </button>
      <div className="qdesk-step">
        {match?<button type="button" onClick={match.open} aria-label={'打开项目文档 '+match.title}>
          <Icon name="document" size={14}/><span>{match.title}</span></button>
        :next?<button type="button" onClick={()=>onStep(next)} aria-label={'打开任务：'+next.card.title}>
          <span>{next.card.title}</span>{(next.reminder||next.card.state==='review'||next.card.state==='blocked'||next.card.state==='done')&&
          <small>{next.reminder?.label||next.status}</small>}<Icon name="arrow-right" size={14}/>
        </button>:responses.length?<span>{responses[0].label}</span>:allDone?<span className="qdesk-done">任务已全部完成</span>:<AddProjectTask first onClick={add}/>}
      </div>
      <div className="qdesk-who">{!match&&next&&<>{owner&&owner!=='我'&&<span>{owner}</span>}<ProjectWhen step={next} today={today}/></>}
        {!next&&!!responses.length&&<span>{responses.length} 项等我处理</span>}
      </div>
      <div className="qdesk-count"><ProjectProgressMark total={total} done={done}/></div>
      <div className="qdesk-tools">{children}</div>
    </div>
    {groups.length>0&&<details className="qdesk-groups"><summary><Icon name="chevron-right" size={13}/>{groups.length} 个子项目</summary>
      {groups.map(group=><button type="button" key={group.id} onClick={()=>onOpen(project.id,group.id)}
        aria-label={'打开子项目 '+group.name+'，已完成 '+group.done+' / '+group.total+' 项任务'}>
        <Icon name="folder" size={14}/><strong>{group.name}</strong><span>{group.done} / {group.total}</span>
      </button>)}
    </details>}
  </li>;
}

function ResponseQueue({items,open,handle}:{items:{desk:ProjectDesk;alert:ProductAttention}[];open:Props['onOpen'];handle:(alert:ProductAttention)=>void}){
  const [selected,select]=useState('');
  if(!items.length)return null;
  const i=Math.max(0,items.findIndex(item=>item.alert.id===selected));
  const {desk,alert}=items[i];
  const current=desk.steps.find(s=>s.card.taskId===alert.taskId&&alert.taskId);
  const title=current?.card.title||alert.title;
  const detail=redactRuntimeText(alert.detail);
  return <section className="qdesk-response" aria-label="等我处理">
    <div className="qdesk-queue-title"><h2><span/>{alert.label||'等我处理'}</h2>
      {items.length>1&&<div>
        <button type="button" aria-label="上一项待处理" disabled={!i} onClick={()=>select(items[i-1].alert.id)}><Icon name="chevron-left" size={14}/></button>
        <span>{i+1} / {items.length}</span>
        <button type="button" aria-label="下一项待处理" disabled={i===items.length-1} onClick={()=>select(items[i+1].alert.id)}><Icon name="chevron-right" size={14}/></button>
      </div>}
    </div>
    <div className="qdesk-feature">
      <div key={alert.id} className="qdesk-enter" aria-live="polite">
        <h3>{title}</h3>{detail&&detail!==title&&<p>{detail}</p>}
        <button type="button" className="qdesk-source" onClick={()=>open(desk.project.id)}><Icon name="folder" size={14}/>{desk.project.name}</button>
      </div>
      <button type="button" className="qr-primary-action" onClick={()=>handle(alert)}>{alert.action||'查看并处理'}<Icon name="arrow-right" size={15}/></button>
    </div>
  </section>;
}

export function ProjectInboxIndex({projects,reminders,now,inboxRequest,onOpen,onCreate,onTask,onSchedule,onNote,onEdit,onAttention}:Props){
  const {library,ready,error}=useKnowledgeLibrary();
  const {preferences,update}=usePreferences();
  const pins=preferences.pinnedOutcomes;
  const {cards}=useTaskBoardData(projects,library.notes);
  const [query,search]=useState(''),[filter,choose]=useState('all');
  useEffect(()=>{
    if(inboxRequest){search('');choose('response');}
  },[inboxRequest]);
  const [archive,showArchive]=useState(false);
  const [adding,add]=useState('');
  const rows=useMemo(()=>{
    const notes=new Map(library.notes.filter(n=>!n.archivedAt).map(n=>[n.id,n]));
    const byProject=new Map<string,typeof cards>();
    for(const card of cards)if(card.projectId){
      const group=byProject.get(card.projectId)??[];
      group.push(card);byProject.set(card.projectId,group);
    }
    return projects.map(snapshot=>{
      const {project}=snapshot;
      const desk=projectDesk(project,byProject.get(project.id)??[],reminders,now);
      const note=notes.get(analysisNoteId(project.id));
      const summary=directorySummary(snapshot,note).text;
      const groups=snapshot.projectPlanning?.subprojects?.length?subprojectOverview(snapshot).groups:[];
      const documents=projectWriting(snapshot,library.notes);
      const index=[project.name,summary,currentOutcomeText(note)?.title,...groups.map(g=>g.name),
        ...documents.map(d=>d.title),...(byProject.get(project.id)??[]).map(card=>card.title)].join('\n').toLocaleLowerCase();
      return {desk,note,pinned:!!pins?.includes(project.id),summary,groups,index,documents};
    }).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||(b.desk.project.createdAt||'').localeCompare(a.desk.project.createdAt||'')||a.desk.project.id.localeCompare(b.desk.project.id));
  },[projects,reminders,now,library.notes,pins,cards]);
  const attention=rows.flatMap(({desk})=>desk.responses.map(alert=>({desk,alert}))).sort((a,b)=>compareProductAttention(a.alert,b.alert));
  const late=rows.filter(row=>row.desk.late>0);
  const waiting=rows.filter(row=>row.desk.responses.length);
  const filters=[['all','全部项目',rows.length],['response','等我处理',waiting.length],['late','有逾期',late.length]] as const;
  const selected=filter==='late'?late:filter==='response'?waiting:rows;
  const term=query.trim().toLocaleLowerCase();
  const shown=term?selected.filter(row=>row.index.includes(term)):selected;
  const list=useProjectReorder(shown.map(row=>row.desk.project.id));
  function handle(alert:ProductAttention){
    if(alert.taskId&&alert.kind==='partial')onTask(alert.projectId,alert.taskId,alert.itemId,undefined,alert.id);
    else onAttention(alert.id);
  }
  function openStep({card,reminder}:ProjectStep){
    if(card.projectId&&card.taskId)return onTask(card.projectId,card.taskId,reminder?.itemId,undefined,reminder?.id);
    if(reminder)return handle(reminder);
    if(card.noteId)return onNote(card.noteId,card.todoId);
    if(card.schedule?.[0])return onSchedule(card.schedule[0].key,card.schedule[0].at);
    if(card.projectId)onOpen(card.projectId);
  }
  const create=<button type="button" className="qr-primary-action qr-inbox-create" onClick={onCreate}>
    <Icon name="plus" size={16}/>新建项目</button>;
  return <main className="qdesk" aria-label="项目管理">
    <div className="qdesk-canvas">
      <header className="qdesk-heading"><h1>项目管理{!!rows.length&&<ProjectFlight/>}</h1><div>
        <button type="button" className="qdesk-archive" aria-label="已归档项目" title="已归档项目" onClick={()=>showArchive(true)}>
          <Icon name="box" size={18}/></button>{!!rows.length&&create}
      </div></header>
      {!rows.length?<section className="qdesk-empty">
        <ProjectEmptyArt/><h2>创建你的第一个项目</h2>
        <p>先取个名字，任务和资料随时可以补充。</p>{create}
      </section>:<>
        {!term&&filter!=='late'&&<ResponseQueue items={attention} open={onOpen} handle={handle}/>}
        <div className="qdesk-toolbar">
          <div role="group" aria-label="项目筛选" data-segment-control className="qdesk-choices">
            {filters.map(([id,label,count])=><button type="button" key={id} aria-pressed={id===filter} onClick={()=>choose(id)}>
              {label}{!!count&&<small>{count}</small>}</button>)}
          </div>
          <label className="qdesk-search"><Icon name="search" size={16}/><input type="search" aria-label="搜索项目、任务与成果" placeholder="搜索项目、任务与成果" value={query} onChange={e=>search(e.target.value)}/></label>
        </div>
        {error&&<p className="qdesk-warning" role="alert">笔记暂时无法读取，项目任务仍可查看。</p>}
        <ul className="qdesk-list" ref={list} aria-label="项目列表">
          {shown.map(({desk,pinned,note,groups,summary,documents})=>{
            const {project}=desk;
            const next=deskStep(desk,filter,term);
            const doc=term&&!project.name.toLocaleLowerCase().includes(term)&&documents.find(d=>d.title.toLocaleLowerCase().includes(term));
            const match=doc?{title:doc.title,open:()=>onNote(doc.id)}:undefined;
            return <ProjectRow key={project.id} {...{desk,next,match,pinned,note,groups,summary,onOpen}} onStep={openStep} add={()=>add(project.id)}>
              <ProjectActions project={project} note={note} ready={ready} pinned={pinned} edit={()=>onEdit(project.id)}
                toggle={()=>update({pinnedOutcomes:pinned?pins?.filter(id=>id!==project.id):[project.id,...(pins??[])]})}/>
            </ProjectRow>;
          })}
        </ul>
        {!shown.length&&<div className="qdesk-no-result" role="status">
          <p>{term?'没有找到匹配的项目':filter==='late'?'没有逾期任务':'暂时没有需要你处理的事项'}</p>
          <button type="button" onClick={()=>{search('');choose('all')}}>查看全部项目</button>
        </div>}
      </>}
    </div>
    {archive&&<ArchivedProjectsDialog onClose={()=>showArchive(false)}/>}
    {adding&&<HomeTaskDialog projects={projects} initialProject={adding} projectLocked onCreated={(task,id)=>onTask(id,task)} onClose={()=>add('')}/>}
  </main>;
}
