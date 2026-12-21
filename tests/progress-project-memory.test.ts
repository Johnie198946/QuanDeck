import assert from 'node:assert/strict';
import {applyCollaboration,exportCollaboration} from '../src/data/collaboration';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {createEmptySnapshot,freshLibrary} from '../src/data/projectStorage';
import {previewProjectMemory,savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {buildProjectBrief,renderProjectBriefDocument} from '../src/data/projectMemory';
import {projectAgendaProgress} from '../src/data/projections/projectAgendaMemory';
import {projectProgressRecall} from '../src/data/projections/projectProgressRecall';
import {projectDispatchRecords} from '../src/data/projectRelayMemory';
import {projectTodoProgress,todoLinksChanged} from '../src/data/projectTodoMemory';

const at='2031-04-09T01:10:00.000Z',later='2031-04-09T09:25:00.000Z';
const id='exhibit',other='stage',title='工坊到场';
const project=createEmptySnapshot({id,name:'展览'});
const neighbor=createEmptySnapshot({id:other,name:'舞台'});
const library={...freshLibrary(),projects:{[id]:project,[other]:neighbor},activeProjectId:other};
const note:KnowledgeNote={id:'agenda',title:'日程',body:'私人原文不共享',revision:1,createdAt:at,updatedAt:at,
  attachments:[],history:[],expansions:[],todos:[
    {id:'only',text:title,createdAt:at,dueAt:later,lineIndex:0,association:{projectId:id},
      progress:[{id:'early',text:'撤回的预计时间',at},{id:'latest',text:'场地确认可用',nextStep:'核对展台数量',at:later,correctsProgressId:'early'}]},
    {id:'private',text:title,createdAt:at,dueAt:later,lineIndex:1,progress:[{id:'latest',text:'个人安排不共享',at}]},
  ]};
const read=(notes=[note],key=id)=>savedProjectDiscussion(library.projects[key],notes);
const contents=()=>JSON.stringify(read().ledger);
assert.equal(projectTodoProgress(library,[note]),true,'a confirmed project association needs no task');
assert.equal(projectTodoProgress(library,[note]),false,'same source must not advance the project revision');
assert.deepEqual(read().sourceNoteIds,[note.id]);
assert.deepEqual(read().ledger.tasks,[]);
assert.match(contents(),/场地确认可用/);
assert.match(contents(),/核对展台数量/);
assert.doesNotMatch(contents(),/私人原文|个人安排|撤回的预计/);
assert.doesNotMatch(JSON.stringify(read([note],other)),/场地确认|核对展台/);
assert.doesNotMatch(JSON.stringify(read([])),/场地确认|核对展台/);
assert.doesNotMatch(JSON.stringify(read([{...note,archivedAt:later}])),/场地确认|核对展台/);
const preview=()=>previewProjectMemory(library.projects[id],Object.values(library.projects),[note]);
const brief=buildProjectBrief(preview());
assert.equal(brief.counts.total,0);
assert.equal(brief.agendaProgress.length,1);
assert.deepEqual(brief.agendaProgress,buildProjectBrief(library.projects[id]).agendaProgress);
assert.equal(brief.hash,buildProjectBrief(preview()).hash);
assert.match(renderProjectBriefDocument(brief),/日程进展[\s\S]*场地确认可用[\s\S]*核对展台数量/);
const exported=exportCollaboration(preview());
for(const doc of [exported.blackboard,exported.memory]){
  assert.match(doc,/## 日程进展[\s\S]*场地确认可用[\s\S]*核对展台数量/);
  assert.doesNotMatch(doc,/私人原文|个人安排|撤回的预计/);
}
assert.equal(read().ledger.agendaProgress?.[0].scheduledAt,later);

// Between a native note write and the saved index, read the current schedule
// from the same checked owner. Never recover a withdrawn estimate or deadline.
const revised=structuredClone(note),visit=revised.todos![0];
visit.scheduleTitle='复核场地';
visit.completedAt=later;
visit.dueAt='2031-04-13T16:00:00.000Z';
visit.dayEnd=true;
visit.progress!.push({id:'correction',at:'2031-04-10T08:00:00.000Z',text:'场馆已复核',correctsProgressId:'latest',nextStep:'已取消的动作'});
const fresh=read([revised]);
assert.equal(fresh.ledger.agendaProgress?.length,1);
assert.equal(fresh.ledger.agendaProgress?.[0].scheduledAt,visit.dueAt);
assert.equal(fresh.ledger.agendaProgress?.[0].title,'复核场地');
assert.doesNotMatch(JSON.stringify(fresh),/场地确认|核对展台|已取消的动作|撤回的预计/);
const board=previewProjectMemory(library.projects[id],Object.values(library.projects),[revised]);
board.project.timeZone='Asia/Shanghai';
assert.equal(buildProjectBrief(board).agendaProgress[0].schedule,'2031-04-13 全天');
assert.equal(buildProjectBrief(board).counts.completed,0);
assert.doesNotMatch(JSON.stringify(read([{...revised,todos:[{...visit,progress:[]}]}])),/场馆已复核|场地确认/);

const live=library.projects[id];
const created=applyCollaboration(live,{projectId:id,idempotencyKey:'one',type:'create_task',
  payload:{title:'准备展品',goal:'完成布置',criteria:['清点'],owner:'me'}},{kind:'human'});
assert.ok(created.ok,created.message);
const taskId=created.resourceId!;
const linked={...note.todos![0],id:'with-task',lineIndex:2,association:{projectId:id,taskId},
  progress:[{id:'latest',at,text:'灯箱已经运达',nextStep:'布置灯箱'}]};
note.todos!.push(linked);
assert.equal(projectTodoProgress(library,[note]),true);
const packet=read();
const task=packet.ledger.tasks.find(row=>row.key===taskId);
assert.ok(task&&'progress' in task);
assert.equal(task.progress?.[0].text,'灯箱已经运达');
assert.equal(task.nextStep,'布置灯箱');
const finished=structuredClone(note);
finished.todos![2].completedAt=later;
const afterClose=read([finished]);
assert.match(JSON.stringify(afterClose),/灯箱已经运达/);
assert.doesNotMatch(JSON.stringify(afterClose),/布置灯箱/);
assert.equal(afterClose.ledger.tasks.find(row=>row.key===taskId)?.state,'updated','closing the extra appointment cannot settle its task');
assert.equal(contents().split('灯箱已经运达').length,2,'one linked source belongs to one task');
const focused=JSON.stringify(projectDispatchRecords(library.projects[id],taskId));
assert.match(focused,/灯箱已经运达/);
assert.doesNotMatch(focused,/场地确认|核对展台/);

const plans=structuredClone(library.projects[id]);
plans.project.timeZone='Asia/Shanghai';
const plan={id:'one',title:'布置灯光',date:'2031-04-14',start:'09:45',minutes:30,actual:[],kind:'fixed' as const,
  progress:[{id:'early',text:'试灯已通过',nextStep:'已被替代的下一步',at},{id:'latest',at:later,text:'布光完成',nextStep:'拍摄效果'}]};
const reject={...plan,progress:[{id:'early',text:'不可见',at}]};
plans.plans=[plan,{...reject,id:'cancel',cancelled:true},{...reject,id:'dangling',taskId:'missing'},
  {...reject,id:'cycle',follows:{parentId:'cycle',progressId:'early'}},
  {...reject,id:'orphan',follows:{parentId:'cancel',progressId:'early'}},
  {...plan,id:'follow',follows:{parentId:'one',progressId:'early'},progress:[{id:'early',text:'补充试灯',at}]},
  {...plan,id:'imm',timing:'immediate',progress:[{id:'early',text:'暂时没有固定日期',at}]}];
const agenda=projectAgendaProgress(plans);
assert.equal(agenda.length,4);
assert.equal(agenda[0].scheduledAt,'2031-04-14T01:45:00.000Z');
assert.equal(agenda.find(point=>point.planId==='imm')?.scheduledAt,undefined);
assert.doesNotMatch(JSON.stringify(agenda),/已被替代|不可见/);
assert.deepEqual(agenda.map(point=>point.nextStep).filter(Boolean),['拍摄效果']);
const isolated=structuredClone(library);
const sub=isolated.projects[id];
sub.projectPlanning={revision:1,tasks:{},subprojects:[{id:'west',name:'西区'}]};
const scoped=structuredClone(note);
scoped.todos![0].association={projectId:id,subprojectId:'west'};
assert.ok(projectTodoProgress(isolated,[scoped]));
assert.equal(buildProjectBrief(isolated.projects[id]).agendaProgress[0].group,'西区');
const noGroup=structuredClone(isolated);
noGroup.projects[id].projectPlanning!.subprojects=[];
assert.ok(todoLinksChanged(isolated,noGroup));
assert.equal(buildProjectBrief(noGroup.projects[id]).agendaProgress.length,0);
assert.ok(projectTodoProgress(noGroup,[scoped]));
assert.doesNotMatch(JSON.stringify(savedProjectDiscussion(noGroup.projects[id],[scoped])),/场地确认/);
const ambiguous=structuredClone(library);
ambiguous.projects[id].tasks[taskId].inputs=[{id:'also',at,text:'分组到任务',
  noteSource:{noteId:note.id,todoId:note.todos![0].id,lineIndex:0}}];
assert.ok(projectTodoProgress(ambiguous,[note]));
assert.doesNotMatch(JSON.stringify(projectDispatchRecords(ambiguous.projects[id])),/场地确认/);
const guarded=structuredClone(library);
const privateText=structuredClone(note);
privateText.todos![0].progress!.push({id:'hidden',at:later,text:'/本机 私人记录',correctsProgressId:'latest'});
privateText.todos![2].progress=[{id:'one',at,text:'暂不公开 token=secret_test_value'},
  {id:'two',at:later,text:'资料就绪 file:///example/Private/cache',nextStep:'密码为未公开数据'}];
assert.ok(projectTodoProgress(guarded,[privateText]));
const protectedSnapshot=guarded.projects[id];
protectedSnapshot.tasks[taskId].personalRecords=[{id:'personal',at,text:'普通私密备忘'},
  {id:'local',at:later,text:'仅本机 私人记录',progressOrigin:{kind:'home'}}];
protectedSnapshot.plans=[{...plan,title:'密码为未公开数据',progress:[{id:'hidden',at,text:'私密标题内容'}]}];
for(const result of [protectedSnapshot.project.notebookMemory,buildProjectBrief(protectedSnapshot),
  savedProjectDiscussion(protectedSnapshot,[privateText]),projectDispatchRecords(protectedSnapshot,taskId)]){
  assert.doesNotMatch(JSON.stringify(result),/私人记录|未公开数据|secret_test_value|Private|私密|场地确认|撤回的预计/);
}
assert.match(JSON.stringify(savedProjectDiscussion(protectedSnapshot,[privateText])),/资料就绪/);
assert.match(JSON.stringify(privateText),/secret_test_value/,'filtering cannot mutate the original');

const continuity=structuredClone(library);
const owner=continuity.projects[id];
owner.projectPlanning={revision:1,tasks:{},subprojects:[{id:'west',name:'西区'},{id:'east',name:'东区'}]};
owner.tasks[taskId].subprojectId='east';
const diary=structuredClone(scoped);
const previous='展台已经就位，等馆长有时间再来过目。';
diary.todos![0].progress=[{id:'first',at,text:previous},{id:'second',at:later,text:'馆长有空了，可以给他看了'}];
assert.ok(projectTodoProgress(continuity,[diary]));
const history=savedProjectDiscussion(continuity.projects[id],[diary]).ledger;
const west=projectProgressRecall(history,{sub:'west'});
assert.equal(west.length,1);
assert.equal(west[0].prior?.text,previous);
assert.deepEqual(buildProjectBrief(continuity.projects[id]).agendaProgress[0].prior,west[0].prior);
assert.equal(west[0].source.id,'second');
assert.equal(west[0].source.todo,'only');
assert.equal(west[0].scheduledAt,later);
assert.equal(projectProgressRecall(history,{rootOnly:true}).length,0);
const transient=savedProjectDiscussion(continuity.projects[id],[diary],undefined,{sub:'west',query:'展台'});
assert.equal(transient.recentProgress?.length,1);
assert.equal(transient.recentProgress?.[0].prior?.text,previous);
assert.equal(savedProjectDiscussion(continuity.projects[id],[diary]).recentProgress,undefined);
assert.equal('recentProgress' in continuity.projects[id].project.notebookMemory!,false);
const withChat=structuredClone(history);
const report=withChat.agendaProgress![0];
report.text='演示改为周四。';
withChat.notebook.conversations=[
  {request:'演示定在周二',noteId:'chat',turnId:'before',sub:'west',at},
  {request:'演示改为周四',noteId:'neighbor',turnId:'different',sub:'east',at},
];
const conflicting=projectProgressRecall(withChat,{sub:'west'})[0];
assert.equal(conflicting.review,true);
assert.equal(conflicting.sameRequest,undefined,'a sibling message does not share provenance');
withChat.notebook.conversations[0].request='演示改为周四';
const repeat=projectProgressRecall(withChat,{sub:'west'})[0];
assert.deepEqual(repeat.sameRequest,{noteId:'chat',turnId:'before'});
assert.equal(repeat.review,undefined);
assert.equal(projectProgressRecall(withChat,{sub:'west'},'Asia/Shanghai',['演示定在周二'])[0].review,true);
assert.equal(repeat.scheduledAt,later,'the text cannot change a calendar instant');
assert.doesNotMatch(JSON.stringify(west),/灯箱/);
assert.doesNotMatch(JSON.stringify(projectProgressRecall(history,{sub:'east'})),/馆长/);
assert.equal(projectProgressRecall(history,{task:taskId})[0].nextStep,'布置灯箱');
const old=structuredClone(history);
old.agendaProgress![1].at='2030-01-01T12:00:00.000Z';
assert.equal(projectProgressRecall(old,{sub:'west'})[0].prior,undefined);
const noisy=structuredClone(history);
const sample=noisy.agendaProgress![0];
for(let index=0;index<40;index++)noisy.agendaProgress!.push({...sample,todoId:'noise-'+index,
  sub:index%3?'east':'west',at:new Date(Date.parse(later)+index*10000).toISOString(),
  title:'常规事项',text:'清点库存'+index});
const selected=projectProgressRecall(noisy,{sub:'west',query:'馆长过目的时间确认了吗？'});
assert.equal(selected.length,8);
assert.ok(selected.every(item=>item.sub==='west'));
assert.ok(selected.some(item=>item.prior?.text===previous),'rank after selecting scope and before taking a prefix');
assert.ok(selected.some(item=>item.source.todo==='noise-39'),'retain latest evidence');
const byTopic=projectProgressRecall(noisy,{sub:'west',query:'展台是否已经就位'});
assert.ok(byTopic.some(item=>item.prior?.text===previous),'a topic from the resolved condition can recall a short follow-up');
const unrelated=structuredClone(noisy);
unrelated.agendaProgress![0].text='仓库已锁门';
assert.ok(!projectProgressRecall(unrelated,{sub:'west',query:'展台是否已经就位'}).some(item=>item.source.todo==='only'),
  'an unrelated past update must not drag an appointment back into scope');
const corrected=structuredClone(history);
corrected.agendaProgress![1].todoId='different';
assert.ok(projectProgressRecall(corrected).every(update=>!update.prior),'a namesake is not a continuation');

// Revalidate against both the current note and the current project before a
// delayed background refresh. A changed title must not reassign evidence.
const moved=structuredClone(note);
moved.todos![0].association={projectId:other};
delete moved.todos![2].association;
assert.doesNotMatch(JSON.stringify(read([moved])),/场地确认|灯箱已经/);
const removed=structuredClone(library);
removed.projects[other].project.deletedAt=later;
assert.ok(todoLinksChanged(library,removed),'project-only bindings must be invalidated when a project closes');
assert.ok(projectTodoProgress(library,[{...note,archivedAt:later}]));
assert.doesNotMatch(JSON.stringify(projectDispatchRecords(library.projects[id])),/场地确认|灯箱已经/);
console.log('Project-only progress, explicit task links, corrections, privacy, revocation and scoped recall passed');
