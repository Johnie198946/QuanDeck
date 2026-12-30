import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import path from 'node:path';
import * as domain from '../src/data/temporaryConversation';
import {temporarySession} from '../src/data/temporaryStore';
import {blankNote,emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {readDiscovery} from '../src/data/discoveryStore';
import {createScheduleTodo,readKnowledge} from '../src/data/knowledgeStore';
import {linkStudioProject} from '../src/data/studioStore';
import {reportReference,temporaryReportText} from '../src/data/projections/temporaryReport';
import {reportRange} from '../src/data/workReport';
import {dateInZone} from '../src/data/timeline';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {projectConversations} from '../src/data/projections/conversationMemory';
import {requestWork} from '../src/data/workRequest';
import {writingDirectory} from '../src/data/projections/workWriting';
import {scopeKey} from '../src/data/workNote';
import {studioContext,type StudioRequest} from '../src/data/travelStudio';

// Real native relay and shared domain in a local fixture. Replace only IPC,
// the persistent store and provider. All IDs and project records are synthetic.
const native=(name:string)=>require(path.resolve('desktop/app/'+name+'.mjs'));
const {temporaryConversations}=native('temporary-conversation');
const {createAssistantRequests}=native('assistant-protocol');
const {changedTodoProgress}=native('project-memory-sync');
const {composeStudio}=native('travel-studio');
const {routePriorities}=native('travel-timing');
const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>storage.get(k)??null,
  setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
const page=Object.assign(new EventTarget(),{quandeckDesktop:undefined as unknown});
Object.defineProperty(globalThis,'window',{value:page});
class Sender extends EventEmitter{isDestroyed(){return false}}
const sender=new Sender(),other=new Sender();
const wire=(question:string,temporary:domain.TemporaryOptions={},noteId=crypto.randomUUID() as string):StudioRequest=>({
  requestId:crypto.randomUUID(),noteId,question,mode:'note',revision:1,temporary});
const initial=wire('做一份工作汇报');
const admit=(input:object)=>domain.admitTemporary({...initial,...input});
for(const extra of [{context:'未授权内容'},{workspace:{}},{work:{}},{discovery:true},{channel:'travel'},{imageIds:['image']},
  {question:'仅在本机处理这条要求'},{question:'概况\n仅限本机：草稿'},{question:'口令：abc123'},{mode:'write'},{noteId:'other'},{question:'a'.repeat(6001)},
  {temporary:{history:['假回执']}},{temporary:{selected:'__proto__'}},{temporary:false},
  {temporary:{source:{id:'n',kind:'note',body:'强制注入'}}},{temporary:{source:{id:'p',kind:'project',version:1,records:['旧操作']}}}])
  assert.throws(()=>admit(extra));
assert.equal(admit({temporary:{selected:'research'}}).turn.channel,'research');
const switched=admit({temporary:{selected:'management'},question:'> 旅行规划\n把材料整理一下'});
assert.equal(switched.turn.channel,'management');
assert.equal(switched.turn.mode,'note');
assert.equal(switched.turn.work,undefined);
assert.equal(switched.note.studio.work,undefined);
assert.equal(domain.admitTemporary(wire('给技术领导写工作汇报')).turn.methodPlan?.method,'briefing.leadership');
const sourceNote={...blankNote('source'),title:'本次参考',body:'只有通过验收才公布。',attachments:[]};
const source=domain.noteEntry(sourceNote).source!;
assert.ok(source.kind==='note');
assert.match(domain.temporarySourceText(source,sourceNote),/通过验收/);
for(const invalid of [{archivedAt:'1'},{revision:2},{body:'密码：not-for-agent'},{title:'仅限本机处理'},{body:'背景\n仅限本机：备忘'}])
  assert.throws(()=>domain.temporarySourceText(source,{...sourceNote,...invalid}));
let payload:string|null=null,writes=0,failWrites=false,failReadback=false,readError=false;
const library=()=>payload?JSON.parse(payload):emptyKnowledge();
const calls:{requestId:string;prompt:string;connectionId:string;reportSentPrompt:boolean;noteThread:{temporary:boolean}}[]=[];
const jobs=createAssistantRequests();
let failure=false,hold:((value:void)=>void)|undefined;
let wait=false;
const api=new LocalWorkdeckDataSource({progressNotes:()=>library().notes});
const records=new Map();
const host=temporaryConversations({
  readKnowledge:library,project:(id:string)=>records.get(id),available:()=>true,
  load:async()=>[{...domain,temporaryReportText},{composeStudio}],projects:()=>[...records.values()],
  discussion:async(id:string,focus:Parameters<typeof savedProjectDiscussion>[3])=>savedProjectDiscussion(records.get(id),library().notes,undefined,focus),
  connection:(_:unknown,name?:string)=>({tool:'codex',connectionId:name||'alpha'}),
  assist:async(request:typeof calls[number])=>{
    calls.push(request);
    if(failure)throw Error('模拟未受理');
    if(wait)await new Promise<void>(resolve=>hold=resolve);
    return {projectId:'personal-knowledge',requestId:request.requestId,connectionId:request.connectionId,
      tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'DO_NOT_KEEP',
      output:{answer:'建议核对样本 '+calls.length}};
  },
});
const ask=(s:Sender,input:StudioRequest)=>jobs.run(s,input.requestId,(stop:AbortSignal)=>host.ask(s,input,stop));
const closed:string[]=[];
page.quandeckDesktop={
  readKnowledge:async()=>{if(readError)throw Error('回读失败');return payload},
  compareKnowledge:async(before:string|null,next:string)=>{
    if(failWrites||before!==payload)return false;
    const previous=library().notes;
    writes++;payload=next;readError=failReadback;
    if(changedTodoProgress(previous,library().notes))api.refreshTodoProgress();
    return true;
  },
  composeStudio:(input:StudioRequest)=>ask(sender,input),
  endTemporary:async(id:string)=>{closed.push(id);return host.end(sender,id)},
  stopAssistant:(id:string)=>{host.stop(sender,id);return jobs.stop(sender,id)},
};
const projects=()=>api.listProjects();
const last=()=>calls.at(-1)!;
const now=()=>new Promise<void>(resolve=>setImmediate(resolve));
(async()=>{
  const project=(await api.createProject({name:'渲染性能调查'})).projectId!;
  const snapshot=await api.getProjectSnapshot(project);
  assert.equal(domain.projectEntry(snapshot,undefined,'missing').source,undefined);
  records.set(project,snapshot);
  const owner={project};
  const stored=()=>library().notes as KnowledgeNote[];
  let latest:KnowledgeNote|undefined;
  const open=()=>temporarySession(note=>latest=note);
  const restricted={...snapshot,project:{...snapshot.project,name:'仅限本机：内部计划'}};
  assert.equal(domain.projectEntry(restricted).source,undefined);
  records.set(project,restricted);
  const stale=open();
  await stale.send('试读',{source:domain.projectEntry(snapshot).source});
  assert.equal(calls.length,0);
  stale.end();
  records.set(project,snapshot);
  const a=open(),prompt='甲组必须提交完整样稿，乙组不得提交样稿。';
  const waiting=a.send(prompt,{selected:'research'});
  assert.equal(readDiscovery(a.id)?.studio?.turns[0].question,prompt);
  assert.equal(readDiscovery(a.id)?.studio?.turns[0].result,undefined);
  assert.throws(()=>a.send('并发重发',{}));
  await assert.rejects(a.keep(owner,projects));
  await waiting;
  assert.equal(latest!.studio!.turns[0].error,undefined,latest!.studio!.turns[0].error);
  assert.equal(last().noteThread.temporary,true);
  assert.equal(last().reportSentPrompt,false);
  assert.match(last().prompt,/研究报告/);
  assert.doesNotMatch(last().prompt,/渲染性能调查/);
  await a.send('改成给技术领导的汇报大纲',{selected:'briefing'},'bravo');
  assert.equal(last().connectionId,'bravo');
  assert.ok(last().prompt.includes(prompt));
  assert.match(last().prompt,/建议核对样本 1/);
  assert.match(last().prompt,/汇报/);
  await a.send('列出项目计划和依赖',{selected:'management'},'alpha');
  assert.match(last().prompt,/目标|交付物/);
  assert.equal(last().connectionId,'alpha');
  assert.ok(!last().prompt.includes(routePriorities));
  await a.send('计划下周去桂林，往返同一个机场，周边几个城市怎么走？',{selected:'travel'});
  assert.match(last().prompt,/旅行规划/);
  assert.ok(last().prompt.includes(routePriorities));
  assert.match(last().prompt,/不要执行写入、派发、预订或发布/);
  assert.equal(last().noteThread.temporary,true);
  assert.equal(payload,null);
  assert.equal(writes,0);
  assert.equal(projectConversations(project,stored()).length,0);
  assert.equal(host.end(other,a.id),false);
  await ask(other,wire('其他窗口的问题',{},a.id));
  assert.ok(!last().prompt.includes(prompt));
  other.emit('render-process-gone');
  assert.equal(other.listenerCount('destroyed'),0);
  a.end();a.end();await now();
  assert.equal(readDiscovery(a.id),undefined);
  assert.equal(sender.listenerCount('destroyed'),0);
  assert.equal(closed.filter(x=>x===a.id).length,1);
  assert.equal(writes,0);
  // A short declaration must reach the actual request even after the last
  // six replies roll off. No imperative or routing word is required.
  const openings=[['research','东区和西区两组各十一人'],['briefing','读者是设计评审会成员'],
    ['management','北组做草图，南组做校对'],['travel','南京福冈往返']] as const;
  for(const [selected,fact] of openings){
    const temp=open();
    const start=calls.length;
    await temp.send(fact,{selected});
    for(const q of ['先概括','换个角度','举例','展开说明','继续','再具体一些','回到开头']){
      await temp.send(q,{selected});
      assert.ok(last().prompt.includes(fact),selected+' lost the opening at '+q);
    }
    assert.equal(calls.length,start+8);
    for(const [other,prior] of openings)if(other!==selected)assert.ok(!last().prompt.includes(prior));
    temp.end();
    await now();
    assert.equal(readDiscovery(temp.id),undefined);
    assert.equal(writes,0);
  }
  console.log('Temporary handoff passed · four unmarked facts beyond the six-reply window');
  const b=open();
  await b.send('仅供个人参考的结论',{});
  assert.doesNotMatch(last().prompt,/甲组|渲染性能调查|建议核对样本/);
  const saved=await b.keep(undefined,projects);
  assert.equal(writes,1);
  assert.equal(saved.studio?.work?.owner,undefined);
  assert.ok(studioContext(saved,'note',undefined,'继续').includes('建议核对样本'));
  assert.doesNotMatch(payload!,/DO_NOT_KEEP|personal-knowledge|甲组/);
  const c=open();
  failure=true;
  await c.send('必须记录未答的里程碑要求',{});
  failure=false;
  await c.send('进一步分析风险',{selected:'management'});
  assert.match(last().prompt,/unanswered/);
  failWrites=true;
  await assert.rejects(c.keep(owner,projects));
  assert.equal(writes,1);assert.equal(readDiscovery(c.id)?.studio?.turns.length,2);
  failWrites=false;failReadback=true;
  await assert.rejects(c.keep(owner,projects),/回读失败/);
  assert.equal(writes,2);assert.ok(readDiscovery(c.id));
  readError=false;failReadback=false;
  assert.deepEqual(c.committed,{owner});
  await assert.rejects(c.keep(undefined,projects),/原目标/);
  assert.throws(()=>c.send('再发一次',{}));
  const promoted=await c.keep(owner,projects);
  assert.equal(writes,2);
  assert.equal(promoted.studio?.turns.length,2);
  assert.ok(promoted.studio?.turns.every(t=>t.memoryScope===scopeKey(owner)));
  const reopened=await readKnowledge();
  const memory=savedProjectDiscussion(snapshot,reopened.notes);
  assert.equal(memory.ledger.notebook.conversations?.length,2);
  assert.ok(memory.ledger.notebook.conversations?.some(t=>t.unanswered&&t.request.includes('未答')));
  assert.ok(memory.ledger.notebook.conversations?.some(t=>t.suggestion?.includes('核对样本')));
  assert.ok(!JSON.stringify(memory).includes('仅供个人'));
  assert.match(requestWork(promoted,writingDirectory(await projects(),[]),'继续').context,/进一步分析风险/);
  assert.equal(projectConversations('other',stored()).length,0);
  const d=open();
  const projectRef=domain.projectEntry(snapshot).source;
  await d.send('分析项目现状',{source:projectRef});
  assert.equal(latest!.studio!.turns[0].error,undefined,latest!.studio!.turns[0].error);
  assert.match(last().prompt,/渲染性能调查/);
  assert.doesNotMatch(last().prompt,/仅供个人参考/);
  assert.throws(()=>d.send('换范围',{}));
  await assert.rejects(d.keep(undefined,projects),/原项目/);
  await assert.rejects(d.keep({project:'other'},projects),/原项目/);
  const before=calls.length;
  records.delete(project);
  await d.send('再次提问',{source:projectRef});
  assert.equal(calls.length,before);
  d.end();
  const e=open();
  const reference=domain.noteEntry(saved).source;
  await e.send('总结一下',{source:reference});
  assert.match(last().prompt,/仅供个人参考/);
  assert.doesNotMatch(last().prompt,/建议核对样本|未答的里程碑/);
  const changed=library();changed.notes.find((n:KnowledgeNote)=>n.id===saved.id).revision++;
  payload=JSON.stringify(changed);
  await assert.rejects(e.keep(undefined,projects),/笔记已变化/);
  e.end();
  const f=open();
  wait=true;
  const late=f.send('不得写入的迟到回复',{});
  await now();assert.ok(hold);
  f.end();hold!();await late;await now();
  assert.equal(readDiscovery(f.id),undefined);
  assert.equal(writes,2);
  const g=open();
  const stopped=g.send('不要带走这项要求',{});
  await now();g.stop();hold!();await stopped;wait=false;
  assert.equal(latest!.studio!.turns.at(-1)?.stopped,true);
  await g.send('新要求',{});
  assert.doesNotMatch(last().prompt,/不要带走这项/);
  assert.equal(readDiscovery(g.id)?.body,'新要求');
  g.end();
  const fresh=wire('一次性内容');
  await ask(sender,fresh);
  sender.emit('did-start-navigation',{},'',false,true);
  assert.equal(host.end(sender,fresh.noteId),false);
  assert.equal(sender.listenerCount('destroyed'),0);
  assert.equal(writes,2);
  await ask(sender,fresh);
  sender.emit('did-start-navigation',{isMainFrame:false,isSameDocument:false});
  sender.emit('did-start-navigation',{isMainFrame:true,isSameDocument:true});
  assert.equal(sender.listenerCount('destroyed'),1);
  sender.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});
  assert.equal(sender.listenerCount('destroyed'),0);
  const today=dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const refresh=async()=>{for(const s of await projects())records.set(s.project.id,s)};
  await api.createTaskWithAttachments('本期样品验收',[],project);
  await api.createTaskWithAttachments('仅限本机：未公开样本',[],project);
  await refresh();
  for(const period of ['day','week','month'] as const){
    const range=reportRange(today,period);
    const ref=reportReference(await projects(),period,range.start,today);
    assert.ok(ref,period);
    assert.equal(ref.source.project,project);
    const data=temporaryReportText(ref.source,await projects());
    assert.match(data,/本期样品验收/);
    assert.doesNotMatch(data,/未公开样本|仅供个人参考/);
    assert.throws(()=>temporaryReportText({...ref.source,id:'0'.repeat(64)},[...records.values()]));
    const scoped=open();
    await scoped.send('分析本期的进展',{selected:'briefing',source:ref.source});
    assert.equal(latest!.studio!.turns[0].error,undefined,latest!.studio!.turns[0].error);
    assert.match(last().prompt,/本期样品验收/);
    assert.doesNotMatch(last().prompt,/未公开样本|仅供个人参考/);
    await assert.rejects(scoped.keep(undefined,projects),/原项目/);
    if(period==='month'){
      await api.createTaskWithAttachments('新增任务',[],project);
      await refresh();
      const sent=calls.length;
      await scoped.send('再核对',{source:ref.source});
      assert.equal(calls.length,sent);
      await assert.rejects(scoped.keep(owner,projects),/已变化/);
    }
    scoped.end();
  }
  const second=(await api.createProject({name:'第二组研究'})).projectId!;
  await api.createTaskWithAttachments('第二组打样',[],second);await refresh();
  const combined=reportReference(await projects(),'day',today,today)!.source;
  assert.equal(combined.project,undefined);
  const monthly=open();
  await monthly.send('给出跨项目汇报要点',{source:combined,selected:'briefing'});
  assert.match(last().prompt,/第二组打样/);
  await assert.rejects(monthly.keep(owner,projects),/跨项目/);
  const kept=await monthly.keep(undefined,projects);
  assert.deepEqual(kept.studio?.turns[0].temporarySource,combined);
  assert.doesNotMatch(JSON.stringify(kept),/第二组打样|本期样品验收|未公开样本/);
  await linkStudioProject(kept,{owner,refs:[]});
  assert.ok(!projectConversations(project,stored()).some(t=>t.noteId===kept.id));

  // A single calendar page can contain several projects and private items.
  // Their original checkboxes exist before any progress or Agent reply.
  const day='2031-04-14',zone=records.get(project).project.timeZone;
  const {noteId}=await createScheduleTodo('复核展架样稿',day,'13:30',zone,'sample',45,{association:{projectId:project}});
  await createScheduleTodo('另一组场地踏勘',day,'15:00',zone,'survey',30,{association:{projectId:second}});
  await createScheduleTodo('家庭聚会',day,'17:30',zone,'private',45);
  assert.equal(stored().find(n=>n.id===noteId)?.todos?.length,3);
  await refresh();
  const baseline=payload;
  const calendar=open();
  const appointmentRef=domain.projectEntry(records.get(project)).source;
  await calendar.send('还有什么日程？',{selected:'management',source:appointmentRef});
  assert.equal(latest!.studio!.turns[0].error,undefined,latest!.studio!.turns[0].error);
  assert.match(last().prompt,/复核展架样稿/);
  assert.match(last().prompt,/2031-04-14 13:30/);
  assert.doesNotMatch(last().prompt,/另一组场地踏勘|家庭聚会|未公开样本/);
  assert.match(last().prompt,/本期样品验收/);
  const packet=savedProjectDiscussion(records.get(project),stored());
  const local=Object.values((await api.getProjectSnapshot(project)).tasks).find(t=>t.title.includes('未公开样本'));
  assert.ok(local);
  assert.doesNotMatch(JSON.stringify(packet),/未公开样本/);
  assert.ok(!packet.ledger.tasks.some(t=>t.key===local.id));
  assert.ok(!packet.blackboard.tasks.some(t=>t.key===local.id));
  calendar.end();
  const blank=open();
  await blank.send('还有什么日程？',{selected:'management'});
  assert.equal(latest!.studio!.turns[0].error,undefined,latest!.studio!.turns[0].error);
  assert.doesNotMatch(last().prompt,/复核展架样稿|另一组场地踏勘|家庭聚会/);
  blank.end();
  assert.equal(payload,baseline);
  console.log('Before first progress · selected appointment only, local task retained outside both Agent views');
  console.log('Temporary conversations passed · four channels, isolated windows, handoff, source withdrawal, races, retry, promotion, reload and scoped report records');
})().catch(e=>{console.error(e);process.exitCode=1});
