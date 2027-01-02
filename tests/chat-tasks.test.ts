import assert from 'node:assert/strict';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {projectNoteReceipts} from '../src/data/noteReceipts';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {chatPreview,noteChatActivity} from '../src/data/projections/chatTasks';
import {appointmentsByTask,taskAppointments} from '../src/data/projections/progressTargets';
import type {PlanItem,Session} from '../src/data/types';
import {taskKey} from '../src/data/workNote';

const at='2026-12-21T09:00:00.000Z',later='2026-12-21T10:00:00.000Z';
const note:KnowledgeNote={id:'meeting',title:'开放日',body:'核对场地',createdAt:at,updatedAt:at,
  attachments:[],expansions:[],history:[],revision:1};
function sample(id:string){
  const snapshot=createEmptySnapshot({id,name:'开放日'});
  snapshot.project.timeZone='Asia/Shanghai';
  snapshot.projectPlanning={revision:1,subprojects:[{id:'venue',name:'场地'}],tasks:{}};
  const input={id:'line',text:note.body,at,noteSource:{noteId:note.id,lineIndex:0}};
  const task={id:'same',title:note.body,createdAt:at,subprojectId:'venue',sessionIds:['run'],completion:null,
    manualLock:false,inputs:[input,{...input,id:'second'}]};
  snapshot.tasks.same=task;
  snapshot.sessions.run={id:'run',title:task.title,taskId:task.id,agentId:'codex',origin:'dispatch',dispatchPhase:'acknowledged',
    status:'waiting_reply',startedAt:at,lastActivity:later,tokens:null,step:null,subAgents:[],counted:true,
    runtime:{runId:'dispatch',projectId:id,taskId:task.id,relay:true,purpose:'execution',
      finalReplyId:'current',publicReplyIds:['current'],taskInputIds:['line']} as Session['runtime'],
    rounds:[{id:'draft',at,reply:'不公开的中间步骤'},{id:'current',at:later,reply:id+' 的正式回复'}]};
  return snapshot;
}
const a=sample('north'),b=sample('south');
b.tasks.same.manualClosure={manual:'complete',at:later};
const snapshots=[b,a];
const anchors=projectNoteReceipts(snapshots,[note]).get(note.id)!;
const original=JSON.stringify([snapshots,note,anchors]);
const activity=noteChatActivity(note,snapshots,[...anchors,...anchors]);
assert.equal(activity.rows.length,2,'same names and IDs in different projects, duplicate sources in one note');
assert.deepEqual(activity.rows.map(r=>r.key),[taskKey('north','same'),taskKey('south','same')]);
const [pending,done]=activity.rows;
assert.equal(pending.path,'开放日 / 场地');
assert.ok(!pending.attention&&pending.unread&&!pending.done,'an ordinary reply without a live request must not block work');
assert.equal(pending.preview,'north 的正式回复');
assert.ok(done.done&&!done.attention);
assert.equal(JSON.stringify([snapshots,note,anchors]),original,'rendering never writes or acknowledges a reply');
const read={...note,readReceiptIds:[pending.latest!.id]};
assert.deepEqual(noteChatActivity(read,snapshots,anchors).rows.map(r=>r.unread),[false,true]);
assert.equal(noteChatActivity({...note,id:'other'},snapshots,anchors).rows.length,0);
assert.equal(noteChatActivity({...note,archivedAt:later},snapshots,anchors).rows.length,0);
assert.equal(noteChatActivity(note,[{...a,deletedTasks:{same:{deletedAt:later,task:a.tasks.same}}}],anchors).rows.length,0);
assert.equal(noteChatActivity(note,[{...a,project:{...a.project,deletedAt:later}}],anchors).rows.length,0);

const linked:KnowledgeNote={...note,id:'linked',studio:{kind:'note',seed:'',turns:[],favorites:[],clips:[],
  work:{refs:[],owner:{project:'north',sub:'venue'},intake:{project:'north',linked:['same','same']}}}};
const link=noteChatActivity(linked,snapshots,[]).rows;
assert.equal(link.length,1);
assert.equal(chatPreview(link[0]),undefined);
assert.equal(link[0].preview,'','linking an existing task must not import another note’s reply');
linked.studio!.work!.owner!.sub='other';
assert.equal(noteChatActivity(linked,snapshots,[]).rows.length,0);

const plan=(id:string,start:string):PlanItem=>({id,start,taskId:'same',date:'2026-12-21',title:note.body,kind:'fixed',minutes:30,actual:[]});
a.plans=[plan('past','16:59'),plan('later','18:30'),plan('first','17:45'),
  {...plan('dropped','17:20'),cancelled:true},{...plan('closed','17:21'),completedAt:at},
  {...plan('immediate','17:30'),timing:'immediate'}];
const rows=taskAppointments([a],[],Date.parse(at));
assert.deepEqual(rows.get(pending.key)?.map(row=>row.slot.planId),['first','later','past']);
assert.ok(!rows.has(done.key));
const older=rows.get(pending.key)![0];
assert.ok(!appointmentsByTask([{...older,workItemId:'child'}]).size,'a child appointment must not replace its parent schedule');
assert.equal(appointmentsByTask([{...older,entry:{...older.entry,done:true}}]).size,0);
a.tasks.same.manualClosure={manual:'discard',at};
assert.equal(noteChatActivity(note,snapshots,anchors).rows.length,1,'discarded tasks do not resurface');

const previewProject=sample('public');
const session=previewProject.sessions.run;
session.rounds[0].reply='[草稿](./temporary.png)';
session.rounds[1].reply='- [ ] 分派向导\n- [x] 核对名单';
const previewRow=(n=note)=>noteChatActivity(n,[previewProject],projectNoteReceipts([previewProject],[n]).get(n.id)!).rows[0];
const reply=previewRow();
assert.equal(reply.files,0,'exclude private attachment links');
assert.equal(chatPreview(reply)?.view.kind,'checks');
const amended=previewRow({...note,receiptEdits:{[reply.latest!.id]:'- [ ] 分派向导\n- [x] 核对人员名单'}});
assert.equal(chatPreview(amended)?.view.kind,'edits');
assert.deepEqual(chatPreview({...reply,result:undefined,preview:'仍在准备',steps:[
  {name:'准备讲义',done:true,detail:'已完成'},{name:'调试投影',done:false,detail:'待确认'},
]})?.view.kind,'checks');
session.status='running';
session.runtime!.finalReplyId=undefined;
assert.ok(previewRow().live);
assert.equal(chatPreview(previewRow()),undefined,'a running task cannot inherit a historical chart or checklist');

const running=sample('run');
running.sessions.run.status='running';
running.sessions.run.rounds=[];
const rt=running.sessions.run.runtime!;
rt.finalReplyId=undefined;
rt.publicReplyIds=[];
const current=()=>noteChatActivity(note,[running],projectNoteReceipts([running],[note]).get(note.id)!).rows[0];
assert.equal(current().live?.progress.state,'flowing');
assert.equal(current().status,'进行中');
rt.taskInputIds=['foreign'];
assert.equal(current().live,undefined);
rt.taskInputIds=['line'];
rt.stoppedConfirmed=true;
assert.equal(current().live,undefined);
console.log('PASS note chat task identity, scope, public replies, progress, deletion and appointment selection.');
