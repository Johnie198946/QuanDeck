import { requirementSummary, taskRequirementsReader } from './taskRequirements';
import {taskRequestTitle} from '../taskBriefFields';
import {retainedNotes} from '../deleteKnowledgeNote';
import {makeSelection,type KnowledgeLibrary} from '../knowledgeNotes';
import {checkedPhotoPages,photoEvidence} from '../photoBrief';
import type {Snapshot} from '../types';
import type {ActivityReview} from '../activityReview';
import type {ChatNote} from '../projectChatRecords';
import {analysisNoteId,isAnalysisNoteId} from '../projectAnalysisIdentity';
import {getProjectSpaceCollection} from './projectSpaceCollection';
import {currentOutcomeText} from '../guideChapter';
import {chatDocument as readableDocument,flightEvidence,cardEvidence} from './chatCards';
import {projectNoteReceipts} from '../noteReceipts';
import {inboxRows,inboxTaskTitle} from './agentInboxData';
import {visibleSubprojects} from '../businessTasks';
import {buildProjectBranches} from './projectBranches';
import {isDiscarded} from '../taskClosure';
import {projectRegister,type ProjectRegisterNode} from './projectRegister';
import {writtenProgress} from './projectProgress';
import {buildKnowledgeIndex} from '../knowledgeIndex';
import {createResultReader} from '../resultPresentation';
import {currentProjectLog,logKinds} from '../projectLog';
import {methodBoards} from '../methodBoards';
import {selectProductAttention,productReminderHidden,readProductReminderActions} from '../productAttention';
import {noteListItems} from '../noteListItems';
import {scheduleOutcomeGroups} from '../scheduleOutcomeGroups';
import {outcomeShelf} from './outcomeShelf';
import {monitorActivity} from '../monitorActivity';
import {agendaStatus,scheduleEntries} from '../agendaSchedule';
import {scheduleDate,occurrences} from '../scheduleOccurrence';
import {tripBrief} from '../tripBrief';
import {addItinerary,savedLocations,visits,visitText} from './chatItinerary';
import {dateInZone,timeInZone} from '../timeline';
import {sharedItineraryText,planResult,sharedPlaces} from '../travelStudio';
import {withTripReminders} from '../tripReminders';
import {travelIntent} from '../chat/query';
import type {Query,Source,Target} from '../chat/catalog';

export interface WorkspaceData {
  projects:Snapshot[]; library:KnowledgeLibrary; archive?:ActivityReview;
  today:string; zone:string; extra?:Source[]; warnings?:string[];
}
export const join=(...items:(string|false|null|undefined)[])=>items.filter(Boolean).join(' · ');
export function localDay(at:string|undefined,zone:string){
  if(!at||!Number.isFinite(Date.parse(at)))return '';
  return at.length===10?at:dateInZone(Date.parse(at),zone);
}
export function visibleWorkspace(input:WorkspaceData):WorkspaceData{
  const projects=input.projects.filter(s=>s.project.id&&!s.project.deletedAt);
  const owners=new Set(projects.map(p=>analysisNoteId(p.project.id)));
  const ids=new Set(projects.map(s=>s.project.id));
  const removed=new Set(input.library.deletedNoteIds);
  const notes=input.library.notes.filter(n=>!n.archivedAt&&!removed.has(n.id)&&(!n.specProjectId||ids.has(n.specProjectId))&&
    (!isAnalysisNoteId(n.id)||owners.has(n.id)));
  return {...input,projects,library:{...input.library,notes}};
}
export function noteSources(data:WorkspaceData,query:Query) {
  const {projects,library,zone}=data,rows:Source[]=[];
  const location=savedLocations();
  const owners=new Map(projects.map(p=>[analysisNoteId(p.project.id),p.project]));
  const byId=new Map(projects.map(p=>[p.project.id,p.project]));
  const includeReceipts=query.focus?.length||['travel','reference','search','general'].includes(query.kind);
  const linked=includeReceipts&&projects.some(p=>Object.values(p.sessions).some(s=>s.rounds.some(r=>r.travelCards?.length)))
    ?projectNoteReceipts(projects,library.notes):undefined;
  for(const note of library.notes as ChatNote[]){
    const analysis=owners.get(note.id);
    const project=analysis??byId.get(note.specProjectId||note.studio?.work?.owner?.project||'');
    const target:Target=analysis?{page:'tool',tool:'discussion',projectId:analysis.id}:{page:'notes',id:note.id};
    const studio=note.studio,plan=note.projectTripPlan;
    const travel=!!plan||studio?.kind==='travel'||project?.outcomeNoteTemplate==='travel'||travelIntent(note.title);
    const base={note:note.id,project:project?.id,projectName:project?.name,target,date:localDay(note.updatedAt,zone),travel,revision:note.revision};
    const add=(id:string,kind:Source['kind'],title:string,body:string,at?:string,other:Partial<Source>={})=>{
      rows.push({...base,kind,id:note.id+':'+id,title:title||note.title,body,...at&&{date:localDay(at,zone)},...other});
    };
    if(query.kind==='annotations'){
      if(!analysis)for(const a of note.annotations??[])add('annotation:'+a.id,'annotation',note.title,
        join(a.text,a.selection?.quote&&'原文 '+a.selection.quote),a.at,
        {target:{page:'notes',id:note.id,selection:a.selection}});
      continue;
    }
    if(query.kind==='checklist'){
      if(!analysis)for(const item of noteListItems(note)){
        if(item.status==='struck')continue;
        add('row:'+item.start,'checklist',join(note.title,item.number),join(item.remaining,...item.images.map(img=>img.name)),
          undefined,{status:item.status==='partial'?'部分划去':'未划去',
            target:{page:'notes',id:note.id,selection:makeSelection(note.body,item.start,item.end)}});
      }
      continue;
    }
    // A question that created a new note is searchable, but it is not evidence
    // for its own answer or for future reports. Preserve edits, clips and explicit reads.
    const questionOnly=studio?.turns[0]?.workspace&&note.body===studio.seed&&!query.notes?.includes(note.id)&&
      !query.focus?.includes(note.id+':body')&&query.kind!=='notes'&&query.kind!=='search';
    if(!questionOnly&&(!analysis||note.body.trim()))add('body',analysis?'plan':'note',note.title,readableDocument(sharedItineraryText(note)),note.noteDate,
      {status:note.libraryStarred?'已收藏':undefined,travel:travel||travelIntent(note.body.slice(0,1500))||/"kind":"(?:flight|booking|route)"/.test(note.body)});
    const originals=new Set(studio?.collected?.map(source=>source.fileId));
    for(const file of note.attachments)if(!originals.has(file.id))add('file:'+file.id,'file',file.name,note.title,undefined,{fileOwner:'note',fileId:file.id});
    for(const e of note.expansions){
      if(e.workspaceReply)continue;
      const edit=note.receiptEdits?.[e.id],cards=edit===undefined?cardEvidence(e.travelCards):'';
      const text=join(note.title,e.selection?.quote,edit??e.answer,cards);
      add('question:'+e.id,'answer',e.question,text,e.at,{travel:travel||!!cards||travelIntent(e.question+' '+text.slice(0,700)),
        target:analysis?target:{page:'notes',id:note.id,answerId:e.id}});
    }
    for(const anchor of linked?.get(note.id)||[])for(const r of anchor.receipts){
      if(!r.travelCards?.length||r.replyTurn?.discarded||note.receiptEdits?.[r.id]!==undefined)continue;
      const parent=projects.find(p=>p.project.id===r.projectId);
      if(!parent?.tasks[r.taskId]||parent.deletedTasks?.[r.taskId]||parent.collaboration?.tasks[r.taskId]?.archived)continue;
      add('receipt:'+r.id,'place',r.title,join(note.title,r.travelRequest,cardEvidence(r.travelCards)),r.at,
        {travel:true,project:r.projectId,projectName:r.projectName,target:{page:'projects',id:r.projectId,taskId:r.taskId,itemId:r.itemId}});
    }
    for(const r of note.records??[])if(!r.project?.id){
      const cards=cardEvidence(r.answerSnapshot?.cards);
      add('record:'+r.id,'clip',r.title,join(readableDocument(r.body),cards),r.createdAt,{travel:!!cards||travel||travelIntent(r.title)});
    }
    if(query.kind==='history'||query.focus?.length){
      for(const h of note.history)add('version:'+h.revision,'revision',h.title,readableDocument(h.body),h.at,{status:'第 '+h.revision+' 版'});
      for(const [i,c] of (note.changes??[]).entries())add('change:'+i,'revision',note.title,join(c.field,c.before&&'原文 '+c.before,c.after&&'改为 '+c.after),c.at);
    }
    if(studio){
      for(const c of studio.clips)add('clip:'+c.id,'clip',c.title,c.body||c.url,c.addedAt);
      const brief=studio.trip;
      if(brief)add('brief','trip',brief.destination,join(brief.when,brief.companions,studio.seed),note.createdAt,{travel:true,status:'原出行条件'});
      const turns=studio.turns.filter(t=>!t.workspace&&!t.stopped&&!t.dismissed);
      if(studio.userPlaces?.length||turns.some(t=>t.result?.shape.places.length||t.candidates?.shape.places.length)){
        const scheduled=visits(plan);
        for(const place of sharedPlaces({...studio,turns},plan)){
          const p=place.profile;
          const saved=studio.favorites.includes(place.key),visit=scheduled(place.name);
          add('place:'+place.key,'place',place.name,join(visitText(visit),place.local,place.region,place.kind,place.summary,
            p.address,p.intro,p.play,p.season,p.hours,p.fee,p.transport,p.booking,p.tips),place.at,
            {travel:true,visit,region:place.region,status:saved?'想去':'历史候选',
              ...saved&&location(note.id+':place:'+place.key,place)});
        }
      }
      for(const t of turns){
        if(!t.result)continue;
        const {shape:s,budget}=t.result,at=t.result.at||t.at;
        for(const page of checkedPhotoPages(t)??[]){
          const file=note.attachments.find(f=>f.id===page.fileId);
          if(file)add('photo:'+t.id+':'+page.fileId,'answer',note.title+' · 图 '+page.number,
            join(file.name,photoEvidence(page)),at,{status:'照片摘录，需核对原图'});
        }
        const comment=join(t.question,s.answer,s.document&&s.document!==note.body&&s.document);
        if(comment)add('turn:'+t.id,'answer',s.title||note.title,comment,at,{status:t.applied?'已采用':'历史回答'});
        for(const [i,leg] of (s.legs??[]).entries())add(t.id+':leg:'+i,'place',leg[3]||note.title,
          join(leg[0],leg[1],leg[4],leg[5],leg[6],leg[9]),at,{travel:true,status:'历史交通建议'});
        const flights=s.flightCards?.length?s.flightCards.map(card=>cardEvidence([card])):(s.flights??[]).map(f=>f.join(' '));
        for(const [i,f] of flights.entries())add(t.id+':flight:'+i,'place',note.title,f,at,{travel:true,status:'历史候选航班，未核价'});
        for(const [i,e] of (budget?.prices??[]).entries())add(t.id+':cost:'+i,'place',e.label,
          join(e.currency+' '+e.low+'–'+e.high,e.unit,e.note),at,{travel:true,status:'历史报价'});
      }
    }
    if(plan){
      const link:Target=analysis?{page:'tool',projectId:analysis.id,tool:'outcome'}:target;
      const brief=studio?.kind==='travel'?tripBrief(studio,plan):studio?.trip;
      addItinerary(withTripReminders(plan,studio&&planResult(studio)),note.title,brief,link,add,join,data.today);
    }
    if(analysis){
      const outcome=currentOutcomeText(note);
      if(outcome)add('outcome','delivery',outcome.title,readableDocument(outcome.text),outcome.at,{target:{page:'tool',tool:'outcome',projectId:analysis.id},status:'成果笔记'});
      for(const t of note.projectAnalysisChat??[])if(t.status==='answered'&&t.reply&&!t.reply.workspace)
        add('chat:'+t.id,'chat',t.question,t.reply.revision?.markdown||t.reply.text,t.answeredAt||t.at);
    }
  }
  return rows;
}

export function chatBranches(projects:Snapshot[],id?:string){
  return projects.filter(s=>!s.project.deletedAt&&(!id||id===s.project.id)).flatMap(s=>buildProjectBranches(s).filter(t=>
    !s.deletedTasks?.[t.taskId]&&(!t.itemId||!s.deletedWorkItems?.[t.taskId+'::'+t.itemId])&&t.node.bucket!=='cancelled'));
}
function taskRows(snapshot:Snapshot,zone:string,notes:KnowledgeLibrary['notes']){
  const resultReader=createResultReader(snapshot);
  const requirements=taskRequirementsReader(snapshot,notes);
  const {project:p}=snapshot,rows:Source[]=[];
  const scope={project:p.id,projectName:p.name};
  function visit(node:ProjectRegisterNode){
    const {taskId,itemId}=node;
    if(!taskId||node.bucket==='cancelled'||snapshot.deletedTasks?.[taskId]||snapshot.collaboration?.tasks[taskId]?.archived)return;
    const task=snapshot.tasks[taskId];
    if(!task)return;
    const key=itemId?taskId+'::'+itemId:taskId,fields=snapshot.projectPlanning?.tasks[key];
    const group=snapshot.projectPlanning?.subprojects?.find(g=>g.id===task.subprojectId);
    const target:Target={page:'projects',id:p.id,taskId,itemId};
    const base={...scope,target,travel:p.outcomeNoteTemplate==='travel'||travelIntent(node.title)};
    const progress=itemId?[]:writtenProgress(task);
    const latest=progress.at(-1);
    const current=requirements(taskId,itemId);
    const requested=requirementSummary(current);
    const description=itemId&&current?undefined:node.description===task.originalTitle?taskRequestTitle(task):node.description;
    const after=snapshot.projectPlanning?.scheduleAfter?.[key]?.split('::')[0];
    const predecessor=after&&!snapshot.deletedTasks?.[after]&&!snapshot.collaboration?.tasks[after]?.archived?snapshot.tasks[after]?.title:undefined;
    rows.push({...base,id:p.id+':task:'+node.key,kind:'task',title:node.title,
      status:!itemId&&task.manualClosure?isDiscarded(task.manualClosure)?'discarded':'manual':node.workBucket,
      date:localDay(task.completion?.at||task.manualClosure?.at||latest?.at||task.createdAt,zone),
      statusLabel:node.taskStatus,
      body:join(group?.name,node.taskStatus??node.state,node.owner,fields?.priority,fields?.start,fields?.end,fields?.milestone&&'里程碑',
        requested,description,node.detail,predecessor&&'前置任务 '+predecessor,latest?.text,latest?.nextStep&&'下一步 '+latest.nextStep)});
    for(const point of progress)rows.push({...base,id:p.id+':'+point.id,kind:'progress',title:node.title,
      body:join(point.text,point.nextStep&&'下一步 '+point.nextStep),date:localDay(point.at,zone)});
    for(const {record,status} of resultReader.entries(taskId,itemId??null)){
      if(record.text)rows.push({...base,id:p.id+':reply:'+record.id,kind:'delivery',title:record.title||node.title,
        body:readableDocument(record.text),travel:base.travel||travelIntent(record.title+' '+record.text.slice(0,500)),status,date:localDay(record.at,zone)});
    }
    node.children.forEach(visit);
  }
  const root=projectRegister(snapshot);
  root.children.forEach(visit);
  for(const entry of currentProjectLog(snapshot)){
    rows.push({...scope,id:p.id+':log:'+entry.id,kind:entry.kind==='decision'?'decision':'plan',
      title:entry.subject,date:localDay(entry.at,zone),body:join(logKinds[entry.kind],entry.owner,entry.impact,entry.action,entry.due,entry.resolution||'待跟进'),
      target:{page:'tool',tool:'outcome',projectId:p.id}});
  }
  return rows;
}
export function projectSources({projects,library,zone}:WorkspaceData){
  const rows:Source[]=[];
  const lookup=new Map(projects.map(s=>[s.project.id,s]));
  for(const r of buildKnowledgeIndex({...library,notes:[]},projects)){
    const s=lookup.get(r.projectId!)!,p=s.project;
    if(r.taskId&&(s.deletedTasks?.[r.taskId]||s.collaboration?.tasks[r.taskId]?.archived||!s.tasks[r.taskId]))continue;
    const target:Target={page:'projects',id:p.id,taskId:r.taskId,itemId:r.itemId};
    const kind=r.kind==='artifact'?'delivery':r.kind==='journal'?'note':r.kind;
    const file=r.file,output=file&&Object.values(s.outputs??{}).find(o=>o.attachments?.some(f=>f.id===file.id));
    if(kind==='task'){
      const item=r.taskId&&!r.itemId?s.tasks[r.taskId]:undefined;
      for(const update of item?.inputs||[]){
        if(!update.text?.trim()||update.autoReviewCheckpointId||update.blockedSessionId||update.resultReference)continue;
        rows.push({id:r.id+':input:'+update.id,kind:'plan',project:p.id,projectName:p.name,title:r.title,
          body:update.text,date:localDay(update.at,zone),target,status:'用户要求'});
      }
      continue;
    }
    rows.push({id:'index:'+r.id,kind,project:p.id,projectName:p.name,title:r.title,
      body:kind==='project'?join(r.text,p.ownerName,p.deadline):readableDocument(r.text),date:localDay(r.at,zone),target,
      travel:p.outcomeNoteTemplate==='travel'||travelIntent(r.title),
      ...file&&{fileId:file.id,fileOwner:output?'output':r.taskId?'task':'project',outputId:output?.id}});
  }
  const notes=retainedNotes(library);
  for(const s of projects){
    rows.push(...taskRows(s,zone,notes));
    const {id,name}=s.project;
    for(const group of visibleSubprojects(s)){
      const list=Object.values(s.tasks).filter(t=>t.subprojectId===group.id&&!s.deletedTasks?.[t.id]&&!s.collaboration?.tasks[t.id]?.archived);
      rows.push({id:id+':group:'+group.id,kind:'plan',project:id,projectName:name,title:group.name,status:'子项目',
        body:list.map(t=>t.title).join('、'),date:'',target:{page:'tool',tool:'planning',projectId:id}});
    }
    for(const item of getProjectSpaceCollection(library,id,s)){
      if(item.projectFile)continue; // Saved in the project, not quoted into chat.
      const cards=cardEvidence(item.answerSnapshot?.cards);
      const detail=join(readableDocument(item.text),flightEvidence(item.flight),cards,item.tripMap?.stops?.map(s=>s.label).join(' → '));
      rows.push({id:id+':material:'+item.id,kind:'clip',project:id,projectName:name,title:item.title,body:detail,
        date:localDay(item.at,zone),note:item.noteId,travel:!!cards||!!item.flight||!!item.tripMap||s.project.outcomeNoteTemplate==='travel'||travelIntent(item.title+' '+item.text.slice(0,400)),
        target:{page:'tool',tool:'materials',projectId:id}});
    }
  }
  return rows;
}
export function agendaSources({projects,library,today,zone}:WorkspaceData,query:Query):Source[]{
  const entries=scheduleEntries(library.notes,projects).filter(e=>!e.cancelled);
  const day=query.period?.start===query.period?.end?query.period?.start:undefined;
  const records=day?occurrences(entries,day,today,zone):entries.map(entry=>({entry,at:entry.at}));
  const notes=new Map(library.notes.map(n=>[n.id,n]));
  return records.map(({entry:e,at})=>{
    const due=scheduleDate(e,zone);
    const time=e.dayEnd?'全天':timeInZone(e.at,zone);
    const todo='noteId' in e?notes.get(e.noteId)?.todos?.find(t=>t.id===e.todoId):undefined;
    const project='projectId' in e?e.projectId:e.linkedTask?.project||todo?.outcome?.projectId;
    const statusLabel=agendaStatus(e);
    return {id:'agenda:'+e.key,title:e.title,kind:'agenda',date:day||due,project,projectName:projects.find(p=>p.project.id===project)?.project.name,
      note:'noteId' in e?e.noteId:undefined,statusLabel,status:e.done?'done':statusLabel==='进行中'?'running':'open',
      body:join(day&&day!==due&&'原定 '+due,time,e.reservedMinutes?e.reservedMinutes+' 分钟':'',statusLabel,e.source,e.progress?.at(-1)?.text,todo?.outcome?.text),
      target:{page:'home',key:e.key,at}};
  });
}
export function shelfSources({projects,library,zone}:WorkspaceData):Source[]{
  const entries=scheduleEntries(library.notes,projects).filter(e=>!e.cancelled);
  const items=outcomeShelf(scheduleOutcomeGroups(entries,library.notes,projects),library.notes,projects);
  return items.map(({entry:e,resultText,trail,outcome,projectName,latest,delivered,uses,at})=>{
    const note='noteId' in e?e.noteId:undefined;
    return {id:'shelf:'+e.key,kind:'shelf',title:e.title,note,project:'projectId' in e?e.projectId:outcome?.projectId,
      projectName,date:localDay(at,zone),status:'done',
      body:join(resultText,outcome?.purpose,latest,trail.length+' 条关联日程',
        ...(outcome?.files||[]).map(f=>f.name),...delivered.map(d=>d.title),...uses.map(u=>u.title&&'用于 '+u.title)),
      target:'noteId' in e?{page:'notes',id:e.noteId,todoId:e.todoId}:{page:'projects',id:e.projectId,taskId:e.taskId}};
  });
}
export function activitySources({projects}:WorkspaceData):Source[]{
  return monitorActivity(projects).map(({project,entry,id})=>({
    id:'activity:'+id,kind:'activity',title:entry.title,
    date:'',status:entry.state,project:project.project.id,projectName:project.project.name,
    body:join(project.agents.find(a=>a.id===entry.agentId)?.name,entry.detail,entry.state==='queued'?'排队中':'执行中'),
    target:{page:'projects',id:project.project.id,taskId:entry.taskId,itemId:entry.itemId}
  }));
}
export function otherSources(data:WorkspaceData):Source[]{
  const rows:Source[]=[],{library,projects}=data;
  for(const {id:boardId,title,board} of methodBoards(library)){
    for(const n of board.nodes)rows.push({id:'canvas:'+boardId+':'+n.noteId,kind:'idea',title:n.idea?.title||title,date:'',
      body:join(title,n.idea?.detail,library.notes.find(x=>x.id===n.noteId)?.title),target:{page:'ideas',id:n.noteId,boardId,canvas:'note'}});
    for(const edge of board.links)rows.push({id:'edge:'+boardId+':'+edge.id,kind:'idea',title:edge.label||title,date:'',
      body:join(title,edge.detail),target:{page:'ideas',id:edge.id,boardId,canvas:'link'}});
  }
  for(const t of library.methodTemplates??[])rows.push({id:'method:'+t.id,kind:'idea',title:t.title,body:t.summary,date:localDay(t.createdAt,data.zone),target:{page:'ideas',id:t.id,templateId:t.id}});
  const hidden=readProductReminderActions();
  for(const row of inboxRows(projects,undefined,hidden)){
    const project=row.snapshot.project;
    rows.push({id:'inbox:'+project.id+':'+row.key,kind:'inbox',title:inboxTaskTitle(row),project:project.id,
      projectName:project.name,status:row.group,body:join(row.agent,row.status,row.problem,row.attention?.detail,row.results[0]?.record.title),
      date:localDay(row.at,data.zone),target:{page:'projects',id:project.id,taskId:row.task.id,itemId:row.item?.id}});
  }
  for(const e of selectProductAttention(projects,Date.now()))if(!productReminderHidden(e,hidden,Date.now()))
    rows.push({id:'alert:'+e.id,kind:'alert',title:e.title,body:join(e.label,e.detail),date:'',project:e.projectId,
      projectName:projects.find(p=>p.project.id===e.projectId)?.project.name,target:{page:'monitor',id:e.id}});
  return rows;
}
