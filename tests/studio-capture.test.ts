import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {readKnowledge} from '../src/data/knowledgeStore';
import {studioRoute} from '../src/data/studioIntents';
import {captureHeading,captureSchedule,homeAction,progressText} from '../src/data/studioCapture';
import {createStudio} from '../src/data/studioStore';
import {captureProgress,deliverWriting,manualProgress,saveWriting} from '../src/data/workStore';
import {adopt,paperText,readPaper} from '../src/data/workPaper';
import {makeOffer,requestWork} from '../src/data/workRequest';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {writingDirectory} from '../src/data/projections/workWriting';
import {writingWeek} from '../src/data/projections/writingWeek';
import {changedRefs} from '../src/data/projections/documentImpact';
import {projectWriting} from '../src/data/projections/projectWriting';
import {writtenProgress} from '../src/data/projections/projectProgress';
import {parseWorkAnswer,taskKey} from '../src/data/workNote';
import {dateInZone,nextDate} from '../src/data/timeline';

const rows=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>rows.get(key)??null,setItem:(key:string,value:string)=>rows.set(key,value),
  removeItem:(key:string)=>rows.delete(key),
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const heading='Orchid 2031年品牌campaign规划';
const action=(s:string)=>homeAction(s,studioRoute(s));
for(const s of [heading,heading+'（初稿）',heading+'\n已汇总首轮反馈。','春季活动策划','记一下明天需要核对海报'])assert.equal(action(s),'record',s);
for(const s of ['帮我写一份年度营销规划','如何做年度规划','帮我做一份东京旅行攻略','想去京都','京都五天旅行规划',
 '搜一下香港到迪拜的飞机','总结本周工作','从上周的任务整理一份工作汇报','有哪些待办？','明天下午三点有会吗？',
 '明天下午三点开会，帮我整理议程','进展怎么样？','请修改项目计划','/本机 查看上周进展',
 '明天三点有空吗','我的日程','今天完成了印刷，帮我做一份复盘','把明天的日程改到周三',
 '不要提醒我明天开会','解释一下「提醒我」的用法','明天三点给我推荐附近的餐厅'])assert.equal(action(s),'ask',s);
for(const s of ['写日程：明天下午三点开会','明天15:00开会','提醒我明天看稿','待办：周三看稿','把评审加入日程',
 '明天开会','下午三点开会','周五上午十点交稿','下星期一上午九点半评审','写日程','明天26:30核稿',
 '明天下午三点讨论营销规划','周三上午10点开规划会','明天14点整理客户资料'])assert.equal(action(s),'schedule',s);
for(const s of ['写进展：已确认新配色','今天我已完成首轮印刷','已提交设计','上周确认了新配色','今天已整理好旅行攻略'])assert.equal(action(s),'progress',s);
assert.equal(progressText('记录项目进展：已确认新配色'),'已确认新配色');
assert.equal(captureHeading('今天已完成年度规划'),false);
assert.equal(captureHeading('今天已经完成年度规划'),false);
const now=new Date(2032,8,13,10,0,0);
const day=nextDate(dateInZone(+now,Intl.DateTimeFormat().resolvedOptions().timeZone),1);
assert.deepEqual(captureSchedule('写日程：明天下午三点开会，持续1小时',now),{date:day,time:'15:00',title:'开会',minutes:60});
assert.deepEqual(captureSchedule('待办：明天看稿',now),{date:day,time:'',title:'看稿',minutes:0});
assert.equal(action('帮我安排明天下午四点评审'),'schedule');
assert.deepEqual(captureSchedule('帮我安排明天下午四点评审',now),{date:day,time:'16:00',title:'评审',minutes:0});
assert.equal(captureSchedule('写日程：安排场地',now).title,'安排场地');
assert.throws(()=>captureSchedule('明天26:30核稿',now),/核对/);

(async()=>{
 const api=new LocalWorkdeckDataSource();
 const first=(await api.createProject({name:'温室展览'})).projectId!;
 const second=(await api.createProject({name:'春季联展'})).projectId!;
 const one=(await api.createTaskWithAttachments('检查印刷样稿',[],first)).taskId!;
 const two=(await api.createTaskWithAttachments('检查印刷样稿',[],second)).taskId!;
 const membership={owner:{project:first},refs:[]};
 const note=await createStudio(blankNote(),heading,false,'capture',undefined,[],undefined,membership);
 assert.equal(note.title,heading);
 assert.equal(note.body,'');
 assert.equal(note.studio!.seed,heading);
 assert.deepEqual(note.studio!.turns,[]);
 assert.equal((await readKnowledge()).notes[0].title,heading);
 assert.equal(projectWriting(await api.getProjectSnapshot(first),[note])[0].id,note.id);
 const multi=await createStudio(blankNote(),heading+'\n\n发出样稿。',false,'capture');
 assert.equal(multi.body,'发出样稿。');
 const ordinary=await createStudio(blankNote(),'已完成样稿设计',false,'capture');
 assert.equal(ordinary.body,'已完成样稿设计');
 const dir=writingDirectory(await api.listProjects(),[]);
 const targets=[dir.tasks.find(t=>t.task===one)!,dir.tasks.find(t=>t.task===two)!];
 assert(targets.every(Boolean));
 const selection=requestWork(note,dir,heading,'progress');
 for(const updates of [[],[{text:'不存在的原句',match:'T1'}],[{text:heading,match:'T9'}]]){
   const result=parseWorkAnswer({answer:'没有找到任务。',updates},'test')!;
   assert.equal(makeOffer(selection,result,'turn'),undefined);
 }
 const snapshots=structuredClone(await api.listProjects());
 const original=snapshots.find(p=>p.project.id===first)!.tasks[one];
 original.createdAt='2032-09-05T16:00:00Z';
 original.personalRecords=[{id:'private',text:'个人备忘',at:'2032-09-10T04:00:00Z'},
   {id:'public',text:'完成打样',at:'2032-09-11T04:00:00Z',progressOrigin:{kind:'home'}},
   {id:'next',text:'本周交付',at:'2032-09-13T00:00:00Z',progressOrigin:{kind:'home'}}];
 snapshots.find(p=>p.project.id===second)!.tasks[two].createdAt='2032-09-12T16:00:00Z';
 const week=writingWeek(writingDirectory(snapshots,[]),snapshots,[],Date.parse('2032-09-13T02:00:00Z'),'Asia/Shanghai');
 assert.deepEqual([week.start,week.end],['2032-09-06','2032-09-12']);
 assert.deepEqual([...week.tasks],[taskKey(first,one)]);
 assert.match(JSON.stringify(week.projects),/完成打样/);
 assert.doesNotMatch(JSON.stringify(week.projects),/个人备忘|本周交付/);
 const pinned=structuredClone(note);
 pinned.studio!.work!.refs=week.projects.flatMap(p=>p.materials);
 assert.deepEqual(changedRefs(pinned,writingDirectory(snapshots,[])),[]);
 original.personalRecords.splice(1,1);
 assert.deepEqual(changedRefs(pinned,writingDirectory(snapshots,[])).map(r=>r.ref.text),['完成打样']);

 const text='两组印刷样稿均已送审。';
 const entry={text,targets};
 assert.throws(()=>manualProgress({text:'文'.repeat(2001),targets}),/2000/);
 const firstParagraph=adopt(readPaper(note),manualProgress({text,targets:[]},membership.owner));
 assert.equal(firstParagraph.blocks.length,1);
 assert(!paperText(firstParagraph.blocks).startsWith('\n'));
 const count=(await readKnowledge()).notes.length;
 await assert.rejects(captureProgress(api,blankNote(),{text,targets:[{...targets[0],version:-1}]},heading,membership,[]),/已有更新/);
 assert.equal((await readKnowledge()).notes.length,count);
 const {note:saved,delivery}=await captureProgress(api,blankNote(),entry,heading,membership,[]);
 assert(delivery);
 assert.deepEqual(readPaper(saved).blocks.map(b=>[b.type,b.text]),[['progress',text]]);
 assert.equal(saved.title,heading);
 assert.equal(readPaper(saved).blocks[0].id,saved.studio!.work!.adopted![delivery][0]);
 assert.equal(readPaper(saved).blocks[0].turn,delivery);
 assert.deepEqual(saved.studio!.turns,[]);
 const partial={
   addPlanProgress:api.addPlanProgress.bind(api),
   listProjects:api.listProjects.bind(api),collaborate:api.collaborate.bind(api),
   addTaskInput:((...args:Parameters<typeof api.addTaskInput>)=>args[0]===second?
     Promise.resolve({ok:false,message:'离线'}):api.addTaskInput(...args)),
 };
 await assert.rejects(deliverWriting(partial,saved.id,delivery),/离线/);
 const reopened=new LocalWorkdeckDataSource();
 const progress=async(p:string,t:string)=>writtenProgress((await reopened.getProjectSnapshot(p)).tasks[t]);
 assert.equal((await progress(first,one)).length,1);
 assert.equal((await progress(second,two)).length,0);
 for(let i=0;i<2;i++)await deliverWriting(reopened,saved.id,delivery);
 for(const target of targets){
   const records=await progress(target.owner.project,target.task);
   assert.equal(records.length,1);
   assert.equal(records[0].text,text);
   assert.equal(records[0].noteId,saved.id);
   assert.equal((await reopened.getProjectSnapshot(target.owner.project)).collaboration?.tasks[target.task]?.version,target.version);
 }
 const pending=(await readKnowledge()).notes.find(n=>n.id===saved.id)!;
 assert(pending.studio!.work!.deliveries![delivery].done);
 const paper=readPaper(multi),b=paper.blocks[0];
 const quote={before:b.text,range:b.text,id:b.id,start:0,end:b.text.length};
 const offer=manualProgress({text:b.text,targets:[targets[1]]},undefined,quote);
 assert.throws(()=>adopt({...paper,blocks:[{...b,text:'正文已修改'}]},offer),/原句/);
 const applied=adopt(paper,offer);
 const adopted=await saveWriting(multi,applied,'visit',offer);
 assert.equal(adopted.body,multi.body);
 assert.deepEqual(adopted.studio!.work!.adopted![offer.id],[b.id]);
 await deliverWriting(reopened,multi.id,offer.id);
 assert.equal((await progress(second,two)).length,2);
 console.log('Home capture, schedule, last week, scoped progress, durable delivery and retry passed');
})().catch(e=>{console.error(e);process.exitCode=1});
