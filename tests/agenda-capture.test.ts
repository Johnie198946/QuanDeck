import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {addNoteTodoProgress,createScheduleTodo,editScheduleTodo,mutateKnowledge,readKnowledge,removeNoteTodo} from '../src/data/knowledgeStore';
import {appendSelectedProgress} from '../src/data/workStore';
import {occurrenceResolver} from '../src/data/projections/progressTargets';
import {scheduleEntries,type AgendaEntry} from '../src/data/agendaSchedule';
import {progressSuggestions,relatedProgress} from '../src/data/projections/progressSuggestions';
import {homeAction,previousProgress,progressText} from '../src/data/studioCapture';
import {newStudio} from '../src/data/studioStore';
import {studioRoute} from '../src/data/studioIntents';

const rows=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>rows.set(k,v),removeItem:(k:string)=>rows.delete(k)
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const zone='Asia/Shanghai',wed='2032-09-15',thu='2032-09-16';
const title='青穗工坊到现场调研',first='已经通知青穗准备展品，等馆长确认竹编灯笼的样式';
const update='馆长也想看青穗工坊的装置效果，让我尽量安排周二下午，但是周三青穗同事才到，我预计周四才能给馆长看';
const now=Date.parse('2032-09-13T02:00:00Z');

(async()=>{
  const api=new LocalWorkdeckDataSource();
  const append=(entry:AgendaEntry,id:string,text:string)=>appendSelectedProgress(api,{
    text,targets:[],appointments:[{slot:occurrenceResolver([])(entry).slot}],alsoBody:false
  },id);
  const targets=async()=>progressSuggestions((await readKnowledge()).notes,await api.listProjects(),{now,zone}).choices;
  const {noteId,todoId}=await createScheduleTodo(title,wed,'10:00',zone);
  const item=async()=>(await readKnowledge()).notes.find(n=>n.id===noteId)!.todos!.find(t=>t.id===todoId)!;
  const original=(await item()).dueAt;
  assert.equal(original,'2032-09-15T02:00:00.000Z');
  await addNoteTodoProgress(noteId,todoId,'first',first);
  await createScheduleTodo('周四下午现场调研和进展汇报',thu,'14:30',zone);
  const choices=await targets();
  const match=(text:string)=>relatedProgress(choices,text);
  const found=match(update);
  assert.equal(found.length,1);
  const entry=found[0].agenda!;
  assert.equal(entry.title,title);
  assert.ok('noteId' in entry&&entry.noteId===noteId&&entry.todoId===todoId);
  assert.match(found[0].detail,/周三 10:00/);
  assert.equal(found[0].last,first);
  assert.equal(match('背景说明'.repeat(490)+update.slice(-24)+'青穗工坊')[0]?.key,entry.key);
  const names=[{...found[0],subject:'collaboration 联络',history:''},{...found[0],subject:'orchid lab 展台',history:''}];
  assert.deepEqual(relatedProgress(names,'LAB 已确认'),[names[1]]);
  assert.deepEqual(relatedProgress([{...found[0],history:'已核对其他材料'}],'已核对场地'),[]);
  assert.deepEqual(relatedProgress([{...found[0],subject:'𠮷野兰园',history:''}],'𠮷野兰园到场了').length,1);
  for(const text of ['青穗工坊的人已经出发了','青穗还没到','竹编灯笼改好了','青穗工坊已确认新的材料',
    '青穗工坊的人到公司了','青穗工坊说周三到，我周四再给大家看','青穗工坊来消息了，周四才到',
    '青穗工坊发了新方案','青穗工坊今天来不了，改周四了']){
    assert.equal(match(text)[0]?.key,entry.key,text);
    assert.equal(homeAction(text,studioRoute(text),choices),'progress',text);
  }
  for(const text of ['老板希望下周三下午再开会','周四现场调研','去年我已经完成了另一件事','科技公司要求改时间','下午汇报进展'])
    assert.deepEqual(match(text),[],text);
  const action=(v:string)=>homeAction(v,studioRoute(v),choices);
  assert.equal(action(update),'progress');
  assert.equal(action('「青穗工坊」还没到'),'progress');
  assert.equal(action('青穗工坊已完成设计'),'progress');
  assert.equal(action('青穗工坊客户反馈报告'),'record');
  assert.equal(action('明天上午十点和青穗工坊开反馈会'),'schedule');
  assert.equal(action('周三十点跟青穗工坊讨论预计到货时间'),'schedule');
  assert.equal(action('周三10点通知青穗工坊预计出发时间'),'schedule');
  for(const s of ['补充日程进展：','更新待办进展：','记一下最新进展：','新进展，']){
    assert.equal(action(s+update),'progress');
    assert.equal(progressText(s+update),update);
  }
  let reads=0;
  const lazy=(q:string)=>homeAction(q,studioRoute(q),()=>{reads++;return choices});
  for(const v of ['做一份旅行攻略','青穗工坊年度规划','明天三点开会','这事应该怎么处理？'])lazy(v);
  assert.equal(reads,0);
  assert.equal(lazy('青穗工坊还没到'),'progress');
  assert.equal(reads,1);
  const studio=newStudio(update,false);
  const turn={id:'previous',mode:'note' as const,question:update,at:new Date(now).toISOString()};
  studio.turns.push(turn);
  assert.equal(previousProgress(studio,choices),update);
  assert.equal(previousProgress({...studio,turns:[turn,turn]},choices),'');
  assert.equal(previousProgress({...studio,turns:[{...turn,direct:true}]},choices),'');
  assert.equal(previousProgress({...studio,kind:'travel'},choices),'');
  assert.equal(homeAction(update,studioRoute(update)),'progress');
  assert.equal(action('青穗工坊年度活动规划'),'record');
  assert.equal(action('写日程：周四上午十点和青穗工坊开会'),'schedule');
  assert.equal(action('周五下午三点和青穗工坊开会'),'schedule');
  for(const text of ['青穗工坊最新进展如何？','帮我分析青穗工坊的时间冲突','把青穗工坊改到周四',
    '青穗工坊已经确认，帮我整理成报告','请根据青穗工坊反馈规划东京三日游','青穗工坊还没回，给我些建议',
    '青穗工坊还没到，查一下我的日程','青穗工坊已经到场，分析一下影响','把青穗工坊已经提交的方案翻译成英语',
    '青穗工坊反馈，给个建议','青穗工坊已经到了么','通知青穗工坊下午过来调试',
    '青穗工坊说暂时不能确定，想想办法','来看看青穗工坊最近的反馈','青穗工坊发来反馈，做成汇报',
    '想去大阪玩五天','京都五天旅行规划','/本机 查看青穗工坊的反馈','根据青穗工坊反馈写一份项目周报'])
    assert.equal(action(text),'ask',text);

  const count=(await readKnowledge()).notes.length;
  await Promise.all([append(entry,'repeat',update),append(entry,'repeat',update)]);
  await assert.rejects(append(entry,'repeat','另一段'),/其他内容/);
  await assert.rejects(appendSelectedProgress(api,{text:update,targets:[],appointments:[],alsoBody:false},'missing'),/写入位置/);
  const saved=await item();
  assert.equal(saved.completedAt,undefined);
  assert.equal(saved.dueAt,original);
  assert.deepEqual(saved.progress?.map(r=>r.text),[first,update]);
  assert.ok(saved.progress!.every(r=>r.keptTime&&!r.scheduledFor));
  assert.equal((await readKnowledge()).notes.length,count);
  assert.deepEqual(await api.listProjects(),[]);
  assert.equal((await targets()).find(r=>r.key===entry.key)?.last,update);
  assert.equal(previousProgress(studio,await targets()),'');
  await createScheduleTodo(title,thu,'10:30',zone);
  assert.equal(relatedProgress(await targets(),update).length,2);
  await editScheduleTodo(noteId,todoId,{title,expectedTitle:title,expectedAt:entry.at,at:entry.at+60000,dayEnd:false,timeChanged:true});
  await assert.rejects(append(entry,'stale',update),/变化/);
  await assert.rejects(addNoteTodoProgress(noteId,todoId,'stale',update,undefined,{expectedAt:entry.at,expectedOpenTitle:title}),/变化/);
  const current=(await targets()).find(c=>c.key===entry.key)!.agenda!;
  await mutateKnowledge(l=>{l.notes.find(n=>n.id===noteId)!.archivedAt=new Date().toISOString()});
  assert.ok(!(await targets()).some(row=>row.key===entry.key));
  await assert.rejects(append(current,'stale',update),/重新选择/);
  await mutateKnowledge(l=>{
    const n=l.notes.find(n=>n.id===noteId)!;delete n.archivedAt;
    n.todos![0].completedAt=new Date().toISOString();
  });
  assert.ok(!(await targets()).some(row=>row.key===entry.key));
  await assert.rejects(append(current,'closed',update),/变化/);
  await assert.rejects(addNoteTodoProgress(noteId,todoId,'closed',update,undefined,{expectedAt:current.at,expectedOpenTitle:title}),/变化/);
  assert.equal((await item()).progress?.length,2);
  await removeNoteTodo(noteId,todoId);
  await assert.rejects(append(current,'missing',update),/重新选择/);
  assert.equal(relatedProgress(await targets(),update)[0].last,undefined);

  const project=(await api.createProject({name:'布展'})).projectId!;
  const event=await api.addPlan({title:'绿芽展厅彩排',kind:'fixed',date:wed,start:'11:00',minutes:45,calendarEvent:{}},project);
  const plan=(await targets()).find(r=>r.agenda&&'planId' in r.agenda&&r.agenda.planId===event)!.agenda!;
  assert.equal((await append(plan,'once','绿芽展厅刚刚确认灯光')).slot?.projectId,project);
  await append(plan,'once','绿芽展厅刚刚确认灯光');
  const reopened=new LocalWorkdeckDataSource();
  const reloaded=scheduleEntries([],await reopened.listProjects()).find(r=>r.key===plan.key)!;
  assert.equal(reloaded.progress?.length,1);
  assert.equal(reloaded.at,plan.at);
  assert.equal(reloaded.end,plan.end);
  assert.equal(reloaded.done,false);
  await api.editAgendaPlan(event,{title:'临时改名',expectedTitle:plan.title,expectedAt:plan.at,at:plan.at,dayEnd:false,timeChanged:false},project);
  await assert.rejects(append(plan,'old',update),/变化/);
  await assert.rejects(api.addPlanProgress(event,'old',update,project,undefined,{expectedAt:plan.at,expectedOpenTitle:plan.title}),/变化/);
  await api.removePlan(event,project);
  assert.ok(!(await targets()).some(row=>row.key===plan.key));

  const target='复核暖房采购预算',ref=await createScheduleTodo(target,wed,'14:00',zone);
  const note=(await readKnowledge()).notes.find(n=>n.id===ref.noteId)!;
  const todo=note.todos!.find(t=>t.id===ref.todoId)!;
  const before=(await targets()).find(c=>c.title===target)!.agenda!;
  const task=await api.createTaskWithAttachments(target,[],project,{
    key:noteTaskKey(note.id,todo.lineIndex,target),title:note.title,sourceDueAt:todo.dueAt,noteSource:{...ref,lineIndex:todo.lineIndex},
    organization:{expectedRevision:0,name:'采购',personal:true}
  });
  assert.ok(task.ok,task.message);
  await assert.rejects(append(before,'old-link',update),/变化/);
  const mirrors=relatedProgress(await targets(),'暖房采购预算已经通过了');
  assert.equal(mirrors.length,1);
  assert.equal(mirrors[0].task?.task,task.taskId);
  assert.ok(!mirrors[0].agenda);
  const text='暖房采购预算已经通过了';
  const direct={targets:[mirrors[0].task!],text,alsoBody:false};
  const libraryBefore=await readKnowledge();
  await appendSelectedProgress(api,direct,'prior-note',note.id);
  await appendSelectedProgress(api,direct,'prior-note',note.id);
  assert.deepEqual(await readKnowledge(),libraryBefore);
  const linked=relatedProgress(await targets(),text);
  assert.equal(linked.length,1);
  assert.equal(linked[0].last,text);
  assert.equal(linked[0].task?.progress.filter(p=>p.text===text&&p.noteId===note.id).length,1);
  await assert.rejects(appendSelectedProgress(api,{...direct,targets:[...direct.targets,...direct.targets]},'multi',note.id),/写入位置/);
  const snapshot=(await api.getProjectSnapshot(project))!;
  snapshot.tasks[task.taskId!].personalRecords=[{id:'secret',text:'仅个人备忘绿松林，等经理答复',at:new Date().toISOString()}];
  const {directory}=progressSuggestions([note],[snapshot]);
  directory.tasks[0].progress.push({id:'bot',text:'自动回执紫藤苑，等甲方批复',origin:'agent',at:new Date().toISOString()});
  const safe=progressSuggestions([note],[snapshot],{directory}).choices;
  for(const name of ['绿松林','紫藤苑']){
    assert.equal(relatedProgress(safe,name+'已经确认了').length,0);
    assert.ok(!safe.some(row=>row.history.includes(name)));
  }
  assert.deepEqual(relatedProgress(safe,'他们回信了'),[]);
  assert.deepEqual(relatedProgress(safe,'对方点头了'),[]);
  const latest='采购说明已交给甲方，等甲方签字';
  await appendSelectedProgress(api,{...direct,targets:[linked[0].task!],text:latest},'pending-signature');
  const approval='对方点头了';
  const currentTargets=await targets();
  const matched=relatedProgress(currentTargets,approval,{project});
  assert.equal(matched.length,1);
  assert.equal(matched[0].task?.task,task.taskId);
  assert.equal(matched[0].last,latest);
  assert.deepEqual(relatedProgress(currentTargets,approval,{project:'other'}),[]);
  assert.deepEqual(relatedProgress(currentTargets,approval,{project,sub:'other'}),[]);
  const request={...direct,text:approval,targets:[matched[0].task!]};
  await appendSelectedProgress(api,request,'received-signature');
  await appendSelectedProgress(api,request,'received-signature');
  const next=await targets();
  assert.equal(next.find(c=>c.key===matched[0].key)?.task?.progress.filter(p=>p.text===approval).length,1);
  assert.deepEqual(relatedProgress(next,approval),[]);
  assert.deepEqual(await readKnowledge(),libraryBefore);
  console.log('Standalone and linked progress routing, stale guards, private history and idempotent save passed');
})();
