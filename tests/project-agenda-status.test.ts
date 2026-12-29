import assert from 'node:assert/strict';
import {agendaStatus,scheduleEntries} from '../src/data/agendaSchedule';
import {taskBriefInput} from '../src/data/taskBrief';
import {agendaReminders} from '../src/data/agendaReminders';
import {isAgentTaskPlan} from '../src/data/agentScheduleTime';
import {emptyKnowledge,makeSelection,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {sourceLabel} from '../src/data/chat/responses';
import {agendaSources,projectSources} from '../src/data/projections/chatSources';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {noteChatActivity} from '../src/data/projections/chatTasks';
import {noteConnections} from '../src/data/projections/noteConnections';
import {boardCardStatus,boardLanes,homeBoardCards,reviewReason} from '../src/data/projections/homeBoardData';
import {confirmedDeliveryReply} from '../src/data/relayReply';
import {projectDesk} from '../src/data/projections/projectDesk';
import {subprojectOverview} from '../src/data/projections/subprojects';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import type {RuntimeEvent,RuntimeRunRecord} from '../src/data/runtimeContracts';
import {taskCloseouts} from '../src/data/taskCloseout';
import {queryWorkspace} from '../src/data/workspaceQuestion';
import type {Snapshot,Session} from '../src/data/types';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key),
}});

async function checkProjectDispatch(){
  // Only transport is simulated. Creation, scheduling, dispatch, persistence
  // and all of the reads below use the client commands and projections.
  const base=new LocalWorkdeckDataSource();
  const records:RuntimeRunRecord[]=[];
  let emit:(event:RuntimeEvent)=>void;
  const api=createRuntimeDataSource(base,{
    relayTasks:true,subscribe:fn=>{emit=fn;return ()=>{};},listRuns:()=>records,scan:async()=>[],control:async()=>({}),
    run:async input=>{
      const run:RuntimeRunRecord={...input,runId:'run',sessionId:'source',status:'queued',
        acceptedAt:new Date().toISOString(),acceptance:'acknowledged',events:[]};
      records.push(run);return run;
    },
  });
  try{
    const project=(await api.createProject({name:'放映计划'})).projectId!;
    await api.registerAgent({id:'codex',name:'Codex',short:'C',color:'#222222'});
    await api.bindRuntimeConnection('codex',{connectionId:'synthetic',tool:'codex',projectPath:'/fixture'});
    const title='根据笔记整理一份场次说明';
    const task=(await api.createTaskWithAttachments(title,[],project,undefined,'manual')).taskId!;
    const reload=async()=>(await base.getProjectSnapshot(project))!;
    const before=await reload();
    assert.equal(before.tasks[task].owner,'me');
    const sent=await api.dispatchProjectTask(project,task,'codex');
    assert(sent.ok,sent.message);
    const id=sent.sessionId!;
    const at=new Date().toISOString();
    const note:KnowledgeNote={id:'reference',title:'场次',body:'记录',createdAt:at,updatedAt:at,
      revision:1,history:[],attachments:[],expansions:[]};
    const library={...emptyKnowledge(),notes:[note]};
    assert.deepEqual(boardLanes.map(([,label])=>label),['待开始','进行中','受阻','待确认','已完成']);
    const report=(s:Snapshot,reason:string,expected=reason)=>{
      const projects=[s], now=Date.now();
      const entries=scheduleEntries([note],projects).filter(e=>e.linkedTask?.task===task);
      assert.equal(entries.length,1,expected);
      const [entry]=entries;
      const cards=homeBoardCards(projects,[note],new Map(),now);
      const card=cards.find(c=>c.taskId===task)!;
      const desk=projectDesk(s.project,cards,[],now);
      const step=desk.steps.find(x=>x.card.taskId===task);
      // The note picker only lists real appointments. Add an explicit
      // reminder to a separate copy, leaving immediate runs untouched.
      const timed={...s,plans:s.plans.map(plan=>({...plan,reminder:{source:'manual' as const,at}}))};
      const links=noteConnections(note,[timed],[note]);
      const workspace={projects,library,today:s.date,zone:s.project.timeZone};
      const index=agendaSources(workspace,{kind:'agenda',text:''});
      const taskSource=projectSources(workspace).find(item=>item.kind==='task'&&item.title===title)!;
      const scheduleSource=index.find(item=>item.id==='agenda:'+entry.key)!;
      const answer=queryWorkspace({projects,library,noteId:note.id,selection:makeSelection(note.body,0,2)},
        '列出全部日程','',now,{area:'home',search:''})!;
      const labels={
        calendar:agendaStatus(entry),list:boardCardStatus(card),detail:entry.taskUpdate?.status,
        drawer:buildProjectBranches(s).find(row=>row.taskId===task&&!row.itemId)?.taskStatus,
        project:step?.status,summary:subprojectOverview(s).loose.find(row=>row.task.id===task)?.label,
        noteSummary:noteChatActivity({...note,relatedWork:[{kind:'task',project,task}]},projects,[]).rows[0]?.status,
        noteTask:links.find(c=>c.link.kind==='task'&&c.link.task===task)?.status,
        noteSchedule:links.find(c=>c.link.kind==='schedule'&&c.link.key===entry.key)?.status,
      };
      const brief=taskBriefInput(card,[note],s).rows.find(row=>row.label==='状态');
      assert(brief?.text.startsWith(expected+' · '+card.ownerName),brief?.text);
      assert(Object.values(labels).every(label=>label===expected),expected+' '+JSON.stringify(labels));
      assert.equal(taskCloseouts(s).get(task)?.root.label,reason,'retain the exact execution or reply fact');
      assert.equal(boardLanes.find(([state])=>state===card.state)?.[1],expected);
      if(reason==='回复待确认') assert.equal(reviewReason(card),'回复待确认');
      for(const item of [taskSource,scheduleSource]){
        assert(item.body.includes(expected),item.body);
        assert(sourceLabel({...item,excerpt:item.body}).includes(expected),expected);
      }
      assert(answer.rows.find(row=>row.label===title)?.detail?.includes(expected),expected);
      assert.equal(entry.done,false);
      assert.equal(entry.taskUpdate?.artifactId,undefined);
      assert.equal(s.tasks[task].owner,'me');
      assert.equal(s.collaboration!.reviews.length,0);
      assert.equal(s.collaboration!.submissions.length,0);
      assert.deepEqual(card.schedule,[entry]);
    };
    const update=async(patch:Partial<RuntimeEvent>,reason:string,label=reason)=>{
      const run=records[0],sequence=run.events!.length+1;
      const event={id:'event-'+sequence,sequence,at:new Date().toISOString(),runId:run.runId,sessionId:run.sessionId,...patch};
      run.events!.push(event);run.status=event.status;emit(event);
      await api.flushRuntime();
      report(await reload(),reason,label);
    };
    report(await reload(),'排队中','进行中');
    await update({status:'running'},'进行中');
    const live=await reload();
    report((await new LocalWorkdeckDataSource().getProjectSnapshot(project))!,'进行中');
    const plan=live.plans.find(p=>p.id===live.tasks[task].schedulePlanId)!;
    assert(isAgentTaskPlan(live,plan));
    await update({status:'waiting_permission',request:{id:'read',kind:'permission',token:'test-read',prompt:'读取场次表'}},'等我授权','待确认');
    await update({status:'running',requestResolved:'read'},'进行中');
    await update({status:'waiting_reply',request:{id:'ask',kind:'question',token:'test-ask',prompt:'按哪一场整理？'}},'等我回复','待确认');
    await update({status:'running',requestResolved:'ask'},'进行中');
    await update({status:'waiting_reply',turnCompleted:true,reply:{id:'answer',text:'晚场安排核对完毕。'}},'回复待确认','待确认');
    const answered=(await new LocalWorkdeckDataSource().getProjectSnapshot(project))!;
    report(answered,'回复待确认','待确认');
    // A confirmed intermediate answer can still seed a draft after a restart.
    // A paused provider must not turn it into an active run or a completed task.
    const interrupted=structuredClone(answered);
    const paused=interrupted.sessions[id];
    paused.status='paused';
    Object.assign(paused.runtime!,{reviewWaitInterrupted:true,stoppedConfirmed:true});
    report(structuredClone(interrupted),'回复待确认','待确认');
    paused.runtime!.confirmedReplyId='answer';
    report(interrupted,'已暂停','受阻');
    assert.equal(confirmedDeliveryReply(interrupted,task)?.id,'answer');
    assert.equal(taskCloseouts(interrupted).get(task)?.root.relay?.state,'reply_confirmed');
    assert(!interrupted.tasks[task].completion);
    assert.equal(records.length,1);
    const change=(edit:(session:Session)=>void)=>{
      const s=structuredClone(live);edit(s.sessions[id]);return s;
    };
    report(change(r=>{r.status='paused';r.runtime!.stoppedConfirmed=true;}),'已暂停','受阻');
    report(change(r=>{r.status='failed';r.failure='已中断';}),'执行失败','受阻');
    report(change(r=>{r.runtime!.disconnected=true;}),'执行中断','受阻');
    report(change(r=>{r.dispatchPhase='unknown';}),'受理待核实','受阻');
    report(change(r=>{r.dispatchPhase='submitting';}),'发送中','进行中');
    report(change(r=>{r.status='cancelled';}),'已停止','受阻');
    report(change(r=>{r.status='failed';r.dispatchPhase='rejected';r.runtime!.stoppedConfirmed=true;
      delete r.source;delete r.runtime!.acceptedAt;}),'未发送','受阻');
    const retry=structuredClone(live);
    retry.tasks[task].sessionIds.push('new');
    retry.sessions.new={...structuredClone(retry.sessions[id]),id:'new',status:'pending',dispatchPhase:'submitting'};
    report(retry,'发送中','进行中');

    // Other executions, similarly named appointments and historical imports
    // never acquire this task's live indicator, review button or reminder type.
    for (const edit of [
      (r:Session)=>{r.linkedAsHistory=true;},(r:Session)=>{r.runtime!.purpose='discussion';},
      (r:Session)=>{r.taskId='other';},(r:Session)=>{r.runtime!.taskId='other';},
      (r:Session)=>{r.runtime!.projectId='other';},(r:Session)=>{r.runtime!.workItemId='child';},
    ]){
      const foreign=change(edit);
      assert(!isAgentTaskPlan(foreign,plan));
      const entry=scheduleEntries([],[foreign])[0];
      assert.equal(entry.taskUpdate,undefined);
      assert.notEqual(agendaStatus(entry),'进行中');
      const card=homeBoardCards([foreign],[],new Map(),Date.now()).find(row=>row.taskId===task)!;
      assert.notEqual(boardCardStatus(card),'进行中',edit.toString());
    }
    // Old imports may repeat IDs as well as display names. Lookups are scoped
    // to a project even when both snapshots have exactly the same task/plan IDs.
    const other=structuredClone(before);
    other.project.id='second';
    other.tasks[task].schedulePlanId=plan.id;
    other.plans=[structuredClone(plan)];
    for(const projects of [[other,live],[live,other]]){
      const rows=scheduleEntries([],projects);
      const cards=homeBoardCards(projects,[],new Map(),Date.now());
      for(const [scope,label] of [[project,'进行中'],['second','待开始']]){
        const events=rows.filter(row=>row.linkedTask?.project===scope&&row.linkedTask.task===task);
        const matching=cards.filter(card=>card.projectId===scope&&card.taskId===task);
        assert.deepEqual(events.map(agendaStatus),[label]);
        assert.deepEqual(matching.map(boardCardStatus),[label]);
        assert.deepEqual(matching[0].schedule,events);
      }
    }
    const extras=structuredClone(live);
    extras.plans.push({...plan,id:'follow',follows:{parentId:plan.id,progressId:'followup'}},{...plan,id:'separate'});
    const copies=scheduleEntries([],[extras]);
    assert.equal(copies.length,3);
    assert.deepEqual(copies.filter(row=>agendaStatus(row)==='进行中').map(row=>row.key),['plan:'+project+':'+plan.id]);
    const standalone=structuredClone(live);
    delete standalone.tasks[task].schedulePlanId;
    assert.equal(agendaStatus(scheduleEntries([],[standalone])[0]),'进行中','one unambiguous legacy root');
    const twin={...standalone,plans:[...standalone.plans,{...plan,id:'ambiguous'}]};
    assert(scheduleEntries([],[twin]).every(row=>!row.linkedTask&&!row.taskUpdate&&agendaStatus(row)!=='进行中'));
    const personal=structuredClone(before);
    personal.plans=[{...plan,reminder:undefined,minutes:30,timing:'scheduled',start:'12:00',date:personal.date,progress:[{id:'a',at,text:'核对中'}]}];
    personal.tasks[task].schedulePlanId=plan.id;
    const [written]=scheduleEntries([],[personal]);
    assert.equal(agendaStatus(written),'进行中');
    assert.equal(written.taskUpdate,undefined);
    assert.equal(agendaReminders([written],{},written.at,personal.project.timeZone).alerts[0]?.due,written.at);
    assert.equal(boardCardStatus(homeBoardCards([personal],[],new Map(),Date.now())[0]),'进行中');
    personal.collaboration!.events.push({id:'back',sequence:personal.collaboration!.events.length+1,type:'human_task_state',at,taskKey:task,detail:'ready',actor:'human'});
    assert.equal(agendaStatus(scheduleEntries([],[personal])[0]),'待开始');
    assert.equal(boardCardStatus(homeBoardCards([personal],[],new Map(),Date.now())[0]),'待开始');
    const meeting={...note,todos:[{id:'separate',text:title,createdAt:at,dueAt:at,lineIndex:0,association:{projectId:project,taskId:task}}]};
    assert.equal(agendaStatus(scheduleEntries([meeting],[live]).find(e=>'noteId' in e)!),'待办');
    const archived=structuredClone(live);
    archived.collaboration!.tasks[task].archived=true;
    assert.equal(scheduleEntries([],[archived]).length,0);
    assert.equal(homeBoardCards([archived],[],new Map(),Date.now()).length,0);
    console.log('Project execution, calendar, note links, task cards, desk, workspace, retry, identity, progress and reminders passed');
  }finally{api.dispose();}
}
void checkProjectDispatch();
