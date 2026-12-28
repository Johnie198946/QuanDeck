import {useEffect,useState} from 'react';
import {LoadingState} from '../ui/LoadingState';
import {isSection,toolLabels,type Citation,type Target,type Tool,type ToolCall} from '../../data/chat/catalog';
import {noteTools,projectTools} from '../../data/chat/commands';
import {scheduleDraft,todayIn,localZone} from '../../data/chat/query';
import {referenceText} from '../../data/chat/responses';
import {chatBranches,type WorkspaceData} from '../../data/projections/chatSources';
import {scheduleEntries,type AgendaEntry} from '../../data/agendaSchedule';
import {scheduleDate} from '../../data/scheduleOccurrence';
import {timeInZone} from '../../data/timeline';
import {isAnalysisNoteId} from '../../data/projectAnalysisIdentity';
import {createStudio,submitStudio,updateBrief} from '../../data/studioStore';
import {suggestBrief,tripBrief} from '../../data/tripBrief';
import {chatTripBrief} from '../../data/chat/travel';
import {setNoteTodoCompleted} from '../../data/knowledgeStore';
import {getConfiguredAgents} from '../../integration/configuredAgents';
import {reusableAgentProfiles} from '../../integration/agentProfiles';
import {desktopHost} from '../../integration/desktop';
import {checkedNote,referenceClips,setProjectPin,type SavedAction} from '../../state/chatActions';
import {currentWorkspace} from '../../state/workspaceChat';
import {readPreferences} from '../../state/preferences';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {Snapshot} from '../../data/types';
import {SettingsDialog} from '../settings/SettingsDialog';
import {ProjectDialog} from '../projects/ProjectDialog';
import {ProjectMemoryDialog} from '../projects/ProjectMemoryDialog';
import {HomeTaskDialog} from '../homepage/HomeTaskDialog';
import {requestProductDispatch} from '../deck/ProductExecution';
import {DeleteNoteDialog} from '../knowledge/DeleteNoteDialog';
import {blankNote,noteDraftSession,editDraft,flushDraft} from '../knowledge/noteDraft';
import {flightRequestDraft,flightSourceForRequest} from '../../data/receiptFlightResults';
import {CheckFlightDialog} from '../../../ui/workbench/CheckFlight';
import {receiptSearchFields} from '../../../ui/workbench/ReceiptFlightOptions';
import {flightBlockMarkdown} from '../../../ui/workbench/NoteBlocks';
import {airportDraft} from '../../../ui/workbench/FlightSearchForm';
import {SentenceMaker} from '../knowledge/SentenceMaker';
import {CreateScheduleDialog,EditScheduleTodo} from '../../../ui/workbench/ScheduleTodoComposer';
import {ProjectSpacePlanning} from '../../../ui/workbench/ProjectSpacePlanning';
import {ProgressDialog} from '../../../ui/workbench/ProjectProgress';
import {TripSetup} from '../../../ui/workbench/studio/TripSetup';
import {Choice,Review,NoteForm} from './ChatForms';

export type ActionRequest={id:string;call:ToolCall;references?:Citation[]};
type Props={
  request:ActionRequest;close:()=>void;go:(target:Target)=>void;saved:(result:SavedAction)=>void;
  navigate:(call:ToolCall)=>void;change:(call:ToolCall)=>void;projects:Snapshot[];localOnly:boolean;
};
export const destinations:Tool[]=['home','notes','experiences','projects','inbox','ideas','monitor','search','schedule','tasks','board','gantt','outcomes','reports','recap'];
const agendaTools:Tool[]=['editSchedule','finishSchedule','undoSchedule'];
const taskTools:Tool[]=['dispatch','taskDetail','scheduleTask'];
const label=(entry:AgendaEntry)=>scheduleDate(entry,localZone())+' · '+(entry.dayEnd?'全天':timeInZone(entry.at,localZone()))+' · '+entry.source;

function ScheduleAction({call,data,close,change,saved,go}:Pick<Props,'close'|'change'|'saved'|'go'>&{call:ToolCall;data:WorkspaceData}){
  const {api,refreshProjects}=useWorkdeck();
  const {tool}=call;
  const entries=scheduleEntries(data.library.notes,data.projects).filter(e=>!e.cancelled&&
    (tool==='editSchedule'?!e.taskUpdate?.artifactId:tool==='finishSchedule'?!e.done:e.done));
  const byName=entries.filter(e=>e.title&&call.text?.includes(e.title));
  const entry=call.entryKey?entries.find(r=>r.key===call.entryKey):byName.length===1?byName[0]:undefined;
  if(!entry)return <Choice title={toolLabels[tool]+' · 选择日程'} close={close} empty="没有匹配的日程。"
    items={entries.map(e=>({id:e.key,title:e.title,detail:label(e)}))} pick={entryKey=>change({...call,entryKey})}
    create={{label:'新建待办',run:()=>change({tool:'addSchedule'})}}/>;
  if(tool==='editSchedule'){
    const move=call.text?.match(/(?:改到|改成|改为|移到|换到|推迟到|提前到|延后到)(.+)/)?.[1];
    const draft=move?scheduleDraft(move):undefined;
    const proposed=draft&&!draft.invalid?{date:/今天|明天|后天|周|号|月|日|[/-]/.test(move!)?draft.date:undefined,time:draft.time||undefined}:undefined;
    return <EditScheduleTodo entry={entry} proposed={proposed} close={close} onSaved={()=>saved({label:'已更新日程',target:{page:'tool',tool:'schedule'}})}/>;
  }
  const original:Target={page:'home',key:entry.key,at:entry.at};
  if(entry.linkedTask||entry.splitStatus||entry.taskUpdate?.artifactId)return <Review title={toolLabels[tool]} close={close}
    confirm="前往日程" run={async()=>go(original)}><p>「{entry.title}」还有关联任务或验收，请在原日程里核对后操作。</p></Review>;
  return <Review title={toolLabels[tool]} close={close} confirm={toolLabels[tool]} run={async()=>{
    const current=await currentWorkspace(api);
    const latest=scheduleEntries(current.library.notes,current.projects).find(e=>e.key===entry.key);
    if(!latest||latest.cancelled||latest.title!==entry.title||latest.at!==entry.at||latest.done!==entry.done||latest.linkedTask||latest.splitStatus||latest.taskUpdate?.artifactId)
      throw Error('日程已有变化，请重新选择。');
    if('noteId' in entry)await setNoteTodoCompleted(entry.noteId,entry.todoId,!entry.done);
    else {await api.completePlanFollowup(entry.planId,!entry.done,entry.projectId);await refreshProjects()}
    saved({label:(entry.done?'已重开':'已完成')+'「'+entry.title+'」',target:original});
  }}><p>「{entry.title}」</p><p>{label(entry)}</p></Review>;
}

export function ChatAction({request,close,change,saved,go,navigate,projects,localOnly}:Props){
  const {api,snap,switchProject,toast}=useWorkdeck();
  const [data,setData]=useState<WorkspaceData>(),[error,report]=useState('');
  const {call,id,references=[]}=request;
  const {tool}=call;
  const noteRequired=noteTools.includes(tool);
  const projectRequired=projectTools.includes(tool)||tool==='collect';
  const needAll=noteRequired||projectRequired||taskTools.includes(tool)||agendaTools.includes(tool)||tool==='progress';
  const [pins]=useState(()=>readPreferences().pinnedOutcomes||[]);
  useEffect(()=>{
    if(!needAll)return;
    let alive=true;
    currentWorkspace(api).then(value=>{if(alive)setData(value)}).catch(()=>{if(alive)report('读取最新记录失败。')});
    return ()=>{alive=false};
  },[api,needAll]);
  if(isSection(tool))return <SettingsDialog initialSection={tool} onClose={close}/>;
  if(needAll&&!data)return <Choice title={toolLabels[tool]} close={close} items={[]} pick={()=>{}} empty={error||<LoadingState size="inline">正在读取工作记录</LoadingState>}/>;
  const list=data?.projects??projects;
  const project=list.find(s=>s.project.id===call.projectId);
  if(projectRequired&&!project)return <Choice title={toolLabels[tool]+' · 选择项目'} close={close} empty="请先创建一个项目。"
    items={list.map(s=>({id:s.project.id,title:s.project.name,detail:[s.project.ownerName,s.project.deadline,s.project.description].filter(Boolean).join(' · ')}))}
    pick={projectId=>['materials','outcome','planning','discussion'].includes(tool)?navigate({...call,projectId}):change({...call,projectId})} create={{label:'新建项目',run:()=>change({tool:'project'})}}/>;
  const trip=tool==='tripDates'||tool==='tripIdea';
  const notes=data?.library.notes.filter(n=>!isAnalysisNoteId(n.id)&&(!trip||n.studio?.kind==='travel'||!!n.projectTripPlan))||[];
  const note=notes.find(n=>n.id===call.noteId);
  if(noteRequired&&!note)return <Choice title={toolLabels[tool]+' · 选择笔记'} close={close} empty={trip?'还没有旅行笔记。':'还没有可用的笔记。'}
    items={notes.map(n=>({id:n.id,title:n.title||'无标题',detail:n.updatedAt.slice(0,10)+' · '+n.body.slice(0,100)}))}
    pick={noteId=>tool==='viewNote'?go({page:'notes',id:noteId}):change({...call,noteId,expectedRevision:notes.find(n=>n.id===noteId)?.revision})}
    create={{label:trip?'规划旅行':'新建笔记',run:()=>change({tool:trip?'travel':'note'})}}/>;
  if(agendaTools.includes(tool)&&data)return <ScheduleAction {...{call,data,change,saved,go,close}}/>;
  if(taskTools.includes(tool)){
    const all=chatBranches(list,call.projectId).filter(b=>tool!=='dispatch'||b.tone!=='done');
    const selected=all.find(t=>t.taskId===call.taskId&&t.itemId===call.itemId&&t.projectId===call.projectId);
    if(!selected)return <Choice title={toolLabels[tool]+' · 选择任务'} close={close} empty="暂无可选任务。"
      items={all.map((t,i)=>({title:t.title,detail:[t.row.snapshot.project.name,t.parentTitle,t.status].filter(Boolean).join(' · '),id:String(i)}))}
      pick={i=>{
        const {taskId,itemId,projectId}=all[Number(i)];
        if(tool==='taskDetail')go({page:'projects',id:projectId,taskId,itemId});
        else change({...call,taskId,itemId,projectId});
      }}
      create={{label:'新建任务',run:()=>change({tool:'task',projectId:project?.project.id})}}/>;
    const {projectId,taskId,itemId}=selected;
    if(tool==='scheduleTask')return <ProjectSpacePlanning branch={selected} proposed={call.plan} onClose={close}
      onSaved={()=>saved({label:'已保存「'+selected.title+'」的排期',target:{page:'projects',id:projectId,taskId,itemId}})}/>;
    return <Review title={toolLabels[tool]} close={close} confirm={tool==='dispatch'?'选择 Agent':'打开任务'} run={async()=>{
      if(tool==='taskDetail')return go({page:'projects',id:projectId,taskId,itemId});
      if(projectId!==snap.project.id&&!await switchProject(projectId))throw Error('请重新选择项目。');
      requestProductDispatch({projectId,taskId,itemId});navigate({tool:'inbox',projectId});
    }}><p>{selected.row.snapshot.project.name} · {selected.title}</p></Review>;
  }
  if(tool==='project'||tool==='editProject')return <ProjectDialog projectId={tool==='editProject'?call.projectId:undefined}
    requestId={id} initialName={call.title} initialGoal={call.text} initialDeadline={call.deadline} initialOwner={call.ownerName} onClose={close}
    onSaved={(created,projectId)=>saved({label:created?'项目已创建。要关联会话，请在笔记里选择所属项目。':'项目设置已保存',target:projectId?{page:'tool',tool:'planning',projectId}:{page:'tool',tool:'projects'}})}/>;
  if(tool==='memory'&&project)return <ProjectMemoryDialog snapshot={project} onClose={close}/>;
  if((tool==='unpin'||tool==='pin')&&project)return <Review title={toolLabels[tool]} close={close} confirm={toolLabels[tool]}
    run={async()=>saved(await setProjectPin(api,project.project.id,tool==='pin',pins.includes(project.project.id)))}>
    <p>{project.project.name} · 首页成果笔记</p></Review>;
  if(tool==='task')return <HomeTaskDialog fromAgent projects={list} initialProject={project?.project.id} initialTitle={call.title} initialPlan={call.text}
    onCreated={(taskId,projectId)=>saved({label:'任务已创建',target:{page:'projects',id:projectId,taskId}})} onClose={close}/>;
  if(tool==='progress')return <ProgressDialog projects={list} origin={{kind:'home'}} notes={data?.library.notes} initialText={call.text}
    initial={project?{projectId:project.project.id,taskId:call.taskId||''}:undefined} onDismiss={close}
    onSaved={(projectId,taskId,slot)=>saved({label:'进展已记录',target:slot?{page:'home',key:slot.key,at:slot.at}:{page:'projects',id:projectId,taskId}})}/>;
  if(tool==='addSchedule')return <CreateScheduleDialog initialProject={call.projectId} initialTask={call.projectId?call.taskId:undefined}
    initialSub={call.taskId?project?.tasks[call.taskId]?.subprojectId:undefined} zone={localZone()} draft={{id,date:call.date||todayIn(),time:call.time||'',minutes:call.minutes}} seed={call.title} close={close}
    onSaved={(day,ref)=>saved({label:day+' · 已添加待办',target:{page:'home',key:'note:'+ref.noteId+':'+ref.todoId,at:new Date(day+'T12:00:00').getTime()}})}/>;
  if(tool==='flights'){
    const fields=receiptSearchFields(flightRequestDraft(call.text||''));
    fields.from=fields.from||airportDraft(fields.fromCity);
    fields.to=fields.to||airportDraft(fields.toCity);
    fields.date=call.date||'';fields.end=call.returnDate||'';
    fields.round=String(/往返|来回|回程|返程/.test(call.text||''));
    return <CheckFlightDialog fields={fields} sourceOnly={flightSourceForRequest(call.text||'')} onClose={close} onSave={async value=>{
      const session=noteDraftSession(blankNote(id),false);
      const title=[value.from,value.to].filter(Boolean).join(' → ')+' 航班';
      const body=flightBlockMarkdown(id,value);
      editDraft(session,{title,body});
      const n=await flushDraft(session,true);
      if(!n)return false;
      saved({label:'航班已保存到「'+n.title+'」',target:{page:'notes',id:n.id}});
      return true;
    }}/>;
  }
  if(tool==='card')return <SentenceMaker initial={call.text} close={close} context={referenceText(references,4)}
    insert={async fields=>{
      const n=await createStudio(blankNote(id),fields.text,false,true,undefined,[],fields);
      saved({label:'卡片已保存到「'+n.title+'」',target:{page:'notes',id:n.id}});
    }}/>;
  const connected=(tool==='note'||tool==='travel')&&!localOnly&&!!desktopHost()?.composeStudio&&reusableAgentProfiles(getConfiguredAgents()).profiles.length>0;
  if(tool==='travel'||tool==='tripDates'){
    const editing=tool==='tripDates';
    const existing=note?.studio?tripBrief(note.studio,note.projectTripPlan):note?suggestBrief(note.title):undefined;
    const initial=chatTripBrief(call.text||'',existing);
    const clips=referenceClips(references);
    return <TripSetup initial={initial} editing={editing} seed={call.text||''} membership={editing?note?.studio?.work:undefined} noteId={editing?note?.id:undefined} close={close} saveOnly={!connected}
      context={clips.length?'将带入 '+clips.length+' 条历史参考，保留原行程。':undefined} save={async (info,work,idea)=>{
        if(editing&&note){
          const current=await checkedNote(note.id,call.expectedRevision??note.revision);
          if(current.projectTripPlan?.revision!==note.projectTripPlan?.revision)throw Error('行程已变更，请重新打开。');
          await updateBrief(note,info,work);
          saved({label:'已更新「'+note.title+'」的旅行条件',target:{page:'notes',id:note.id}});
          return;
        }
        const question=idea||'想去'+info.destination+'，'+info.when+'，'+info.companions+'。一起看看有哪些玩法。';
        const n=await createStudio(blankNote(id),question,true,false,undefined,clips,undefined,work,info);
        saved({label:'已创建「'+n.title+'」',target:{page:'notes',id:n.id}});
        if(connected)void submitStudio(n,'ideas',question).catch(e=>toast(e instanceof Error?e.message:'请在旅行笔记里重试','error'));
      }}/>;
  }
  if(tool==='deleteNote'&&note)return <DeleteNoteDialog note={note} close={close} reviewedRevision={call.expectedRevision??note.revision}
    deleted={()=>saved({label:'已删除「'+note.title+'」'})}/>;
  if(tool==='viewNote'&&note)return <Review title="打开笔记" confirm="查看原文" close={close}
    run={async()=>go({page:'notes',id:note.id})}><p>{note.title}</p><blockquote>{note.body.slice(0,260)}</blockquote></Review>;
  if(tool==='note'||noteRequired)return <NoteForm {...{note,call,close,saved,id,connected}} projectName={project?.project.name}/>;
  return <Review title={toolLabels[tool]} confirm="打开" close={close} run={async()=>navigate(call)}><p>{project?.project.name||toolLabels[tool]}</p></Review>;
}
