import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {makeSelection,parseKnowledge,updateNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newBlock} from '../src/data/workNote';
import {readPaper,markdown,stampPaper} from '../src/data/workPaper';
import {followScope,followLimit,nextWeekly,latestWeekly,locateTarget,visibleFollows,type FollowSetup,type NoteFollow,type FollowCommand} from '../src/data/noteFollow';
import * as commands from '../src/data/noteFollowCommands';
import {noteMaterials,weeklyMaterials} from '../src/data/projections/noteFollow';
import {followPlan,readFollowReview} from '../src/data/noteFollowPlan';

const start=new Date(2026,11,28,10).getTime();
const iso=new Date(start).toISOString();
const domain={...commands,followLimit,followPlan};
const header=['项目','本期','下期'];
const cells=[header,['预算','手填','待核实'],['费用','按月','待核实'],['回报','待核实','待核实']];
const matrix=newBlock('matrix','方案对照',{cells,id:'compare',turn:'turn'});
const source='预算已批准，费用改为每日汇总。';
const note=():KnowledgeNote=>({
 id:'paper',title:'例会',body:'会前\n\n'+markdown(matrix)+'\n\n会后',revision:1,expansions:[],history:[],attachments:[],updatedAt:iso,createdAt:iso,
 studio:{kind:'note',work:{refs:[],adopted:{turn:['compare']}},turns:[],clips:[],favorites:[],seed:'例会'},
});
const agent={agentId:'codex',name:'本机测试',connectionId:'test-profile'};
const base:FollowSetup={agent,trigger:{kind:'change'},goal:'有新材料时，帮我核对这张表',target:{kind:'matrix',id:'compare'}};
const context=(n:KnowledgeNote)=>({noteId:n.id,revision:n.revision,scope:followScope(n)});
const create=(n:KnowledgeNote,setup=base)=>commands.changeFollow(n,{...context(n),action:'create',setup},start);
const change=(n:KnowledgeNote,f:NoteFollow,action:Exclude<FollowCommand['action'],'create'|'edit'>,rows?:number[])=>commands.changeFollow(n,{...context(n),id:f.id,version:f.version,action,rows},start+2);
const clip=(n:KnowledgeNote,body=source)=>n.studio!.clips.push({id:crypto.randomUUID(),url:'',title:'评审纪要',body});
function tableResult(key:string){
 const proof=[{source:key,quote:'预算已批准，费用改为每日汇总。'}];
 return {summary:'两行发生变化',edits:[{row:1,after:['预算','手填','已批准'],proof},
   {row:2,after:['费用','按月','每日汇总'],proof}],uncertain:['回报仍缺少依据']};
}
const plainResult=(key:string,quote:string,value:string)=>JSON.stringify({summary:'核对完成',edits:[{row:0,after:[value],proof:[{source:key,quote}]}],uncertain:[]});
const noChange=JSON.stringify({summary:'没有需要修订的地方',edits:[],uncertain:[]});
{
 const n=note(),body=n.body;stampPaper(n.studio!.work!,readPaper(n),1);
 const f=create(n);
 assert(!followPlan(n,f,start));
 assert.throws(()=>create(n),/相同/);
 assert.throws(()=>create(n,{...base,goal:'仅本机 处理'}),/跟进要求/);
 assert.throws(()=>create(n,{...base,until:'2026-12-01'}),/日期/);
 clip(n,'只在本机 保密');clip(n,'密码: never-share');clip(n);clip(n);
 const plan=followPlan(n,f,start)!;
 assert.equal(plan.sources.length,1);
 assert(!plan.prompt.includes('never-share')&&!plan.prompt.includes('保密')&&!plan.prompt.includes('会后'));
 const result=tableResult(plan.sources[0].key);
 const parse=(r:unknown)=>readFollowReview(plan,f,JSON.stringify(r),'job',start);
 for(const variant of [{row:0},{row:4},{after:['列数变了']},{proof:[]},{proof:[{source:'S27',quote:'预算'}]},
   {proof:[{source:plan.sources[0].key,quote:'捏造的依据'}]},{after:['预算','手填','密码: abcdef']}]){
   assert.throws(()=>parse({...result,edits:[{...result.edits[0],...variant}]}),/缺少有效出处/);
 }
 assert.throws(()=>parse({...result,edits:[result.edits[0],result.edits[0]]}));
 commands.claimFollow(f,plan,start,'job');
 assert.throws(()=>commands.finishFollow(n,f,plan,start,'stale',noChange));
 commands.finishFollow(n,f,plan,start,'job',JSON.stringify(result));
 assert.equal(n.body,body);assert.equal(n.revision,1);assert.equal(f.review.edits.length,2);
 assert.equal(f.review.edits[0].proof[0].label,'评审纪要');
 const plain=JSON.parse(JSON.stringify(n)) as KnowledgeNote;
 const other=plain.agentFollows![0];
 plain.studio!.clips=[];
 assert.throws(()=>change(plain,other,'accept',[1]),/依据/);
 assert.equal(plain.body,body);
 clip(n,'后到的新材料');
 assert(!followPlan(n,f,start));
 change(n,f,'accept',[2]);
 const applied=locateTarget(n,f.target);
 assert.deepEqual(applied.rows,[...cells.slice(0,2),result.edits[1].after,cells[3]]);
 assert.equal(n.revision,2);assert(n.body.startsWith('会前\n\n')&&n.body.endsWith('\n\n会后'));
 assert.equal(readPaper(n).adopted.turn[0],'compare');
 assert.equal(followPlan(n,f,start)!.sources[0].text,'后到的新材料');
 const loaded=parseKnowledge(JSON.stringify({schema:1,notes:[n],decisions:[]})).notes[0];
 change(loaded,loaded.agentFollows![0],'undo');assert.equal(loaded.body,body);
 Object.assign(n,updateNote(n,{title:n.title,body:n.body+'另一次编辑'},iso));
 assert.throws(()=>change(n,f,'undo'),/其他改动/);
}
{
 const n=note(),chart={kind:'pie' as const,unit:'%',caption:'预算占比',source:'上期报告'};
 n.body=markdown({...matrix,chart,cells:[['类别','占比'],['设备','60'],['材料','40']]});
 const original=n.body,f=create(n);
 clip(n,'设备改为 55%，材料改为 45%。');
 const plan=followPlan(n,f,start)!;
 const proof=[{source:plan.sources[0].key,quote:plan.sources[0].text}];
 const answer={summary:'预算分配有变',uncertain:[],edits:[{row:1,after:['设备','55'],proof},{row:2,after:['材料','45'],proof}]};
 commands.claimFollow(f,plan,start,'pie');
 commands.finishFollow(n,f,plan,start,'pie',JSON.stringify(answer));
 assert.throws(()=>change(n,f,'accept',[1]),/原图/);assert.equal(n.body,original);
 change(n,f,'accept',[1,2]);
 const applied=locateTarget(n,f.target);
 assert.deepEqual(applied.matrix?.chart,chart);
 assert.deepEqual(applied.rows.slice(1),[['设备','55'],['材料','45']]);
 change(n,f,'undo');assert.equal(n.body,original);
}
{
 const n=note();n.body='开头，回款在周五。结尾。';
 const selection=makeSelection(n.body,3,8);
 const f=create(n,{...base,target:{kind:'quote',selection}});
 clip(n,'回款改到周六');
 const p=followPlan(n,f,start)!;
 assert(!p.prompt.includes('开头')&&!p.prompt.includes('结尾'));
 commands.claimFollow(f,p,start,'quote');
 commands.finishFollow(n,f,p,start,'quote',plainResult(p.sources[0].key,'回款改到周六','回款在周六'));
 change(n,f,'accept',[0]);
 assert.equal(n.body,'开头，回款在周六。结尾。');
 assert.equal(followPlan(n,f,start),undefined);
 assert.equal(f.label,'回款在周六');
 change(n,f,'undo');assert.equal(n.body,'开头，回款在周五。结尾。');
 assert.equal(followPlan(n,f,start),undefined);
 n.body='完全不同的正文';
 assert.throws(()=>locateTarget(n,f.target),/重新选择/);
}
{
 const n=note();
 const f=create(n,{...base,target:{kind:'note'},trigger:{kind:'condition',keywords:'财务 报价'},goal:'报价一到就重算 ROI'});
 for(const text of ['财务报价还没到','财务周报','报价 500','还在等财务报价','等财务报价','财务报价未出','收到财务报价了吗？'])clip(n,text);
 assert(!followPlan(n,f,start));
 clip(n,'本期财务报价 800 元');
 const p=followPlan(n,f,start)!;
 assert.equal(p.delta.length,1);
 commands.claimFollow(f,p,start,'once');
 const key=p.sources.find(s=>s.text.includes('800'))!.key;
 commands.finishFollow(n,f,p,start,'once',plainResult(key,'财务报价 800 元','预算按 800 元计算'));
 change(n,f,'accept',[0]);
 assert(f.ended);assert(n.body.endsWith('\n\n预算按 800 元计算'));
 change(n,f,'undo');
 assert.equal(n.body,note().body);
 clip(n,'新的财务报价 300 元');assert(!followPlan(n,f,start));
}
{
 const n=note(),trigger={kind:'weekly' as const,day:5,time:'16:00',project:false};
 const f=create(n,{...base,trigger,target:{kind:'note'},goal:'每周五帮我写周报'});
 const first=new Date(2027,0,1,16).getTime();
 assert.equal(f.next,first);
 assert.equal(nextWeekly(trigger,start),first);
 assert.equal(latestWeekly(trigger,first),first);
 assert(!followPlan(n,f,first-1));
 const later=new Date(2027,0,17,16).getTime();
 const p=followPlan(n,f,later)!;
 assert.equal(p.slot,new Date(2027,0,15,16).getTime());
 assert.match(p.prompt,/2027-01-11 至 2027-01-15/);
 commands.claimFollow(f,p,later,'weekly');
 commands.finishFollow(n,f,p,later,'weekly',noChange);
 assert(!followPlan(n,f,later));assert.equal(f.next,new Date(2027,0,22,16).getTime());
 const next=followPlan(n,f,f.next)!;
 assert.match(next.empty!,/没有新进展/);
 commands.claimFollow(f,next,f.next,'no-evidence');
 assert(!f.running);
 const s=createEmptySnapshot({id:'report',name:'销售'});
 s.tasks.one={id:'one',title:'完成试点',sessionIds:[],manualLock:true,createdAt:iso,completion:{at:new Date(start+300).toISOString(),reason:'manual'}};
 s.tasks.other={id:'other',title:'尚未发生',sessionIds:[],manualLock:true,createdAt:new Date(first+500).toISOString(),completion:null};
 n.studio!.work!.owner={project:'report'};
 const activities=weeklyMaterials(n,s,first);
 assert(activities.some(a=>a.text.includes('完成试点')&&a.text.includes('任务完成')));
 assert(!activities.some(a=>a.text.includes('尚未发生')));
 assert.throws(()=>weeklyMaterials(n,undefined,first));
 assert(commands.syncFollowScope(n,start));assert(f.ended);
}
{
 const n=note();
 const f=create(n,{...base,until:'2026-12-28'});
 change(n,f,'pause');clip(n);assert(!followPlan(n,f,start));
 change(n,f,'resume');assert(followPlan(n,f,start));
 assert(commands.syncFollowScope(n,start+86400000));assert(f.ended);
 const x=note(),g=create(x);x.archivedAt=iso;
 commands.syncFollowScope(x,start);assert(g.ended);
 assert(!noteMaterials(n,base.target).some(s=>s.text.includes('预算')&&s.text.includes('手填')));
}
{
 const n=note(),f=create(n),c={...context(n),id:f.id,version:f.version};
 clip(n);
 change(n,f,'pause');
 assert.throws(()=>commands.changeFollow(n,{...c,action:'edit',setup:base},start));
 const changed=commands.changeFollow(n,{...c,version:f.version,action:'edit',setup:{...base,goal:'仅核对预算'}},start);
 assert.equal(changed.id,f.id);assert.equal(n.agentFollows.length,1);assert(changed.paused);
 change(n,f,'resume');
 const p=followPlan(n,f,start)!;
 assert(p.prompt.includes('仅核对预算'));
 commands.claimFollow(f,p,start,'stale');
 Object.assign(n,updateNote(n,{title:n.title,body:markdown({...matrix,text:'更新后的表格'})},iso));
 assert.throws(()=>commands.finishFollow(n,f,p,start,'stale',JSON.stringify(tableResult(p.sources[0].key))),/变更/);
 assert(!f.review);assert.equal(locateTarget(n,f.target).label,'更新后的表格');
 const local=note();local.body='仅本机 此处不共享';assert.throws(()=>create(local,{...base,target:{kind:'note'}}),/仅本机/);
 const outside=note();outside.studio.work.owner={project:'other'};
 const watch=create(outside);
 outside.studio.membershipRevision=1;
 assert(commands.syncFollowScope(outside,start));assert(watch.ended);
}
{
 const n=note(),trigger={kind:'weekly' as const,day:5,time:'17:30',project:false};
 n.body='每周五准备周报';
 const f=create(n,{...base,goal:n.body,trigger,target:{kind:'note'}});
 n.studio.clips.push({addedAt:new Date(f.next+1000).toISOString(),id:'late',body:'新一轮会议',title:'新一轮会议',url:''});
 const p=followPlan(n,f,f.next+3600000)!;
 assert(p.empty);assert(!p.prompt);
 commands.claimFollow(f,p,f.next+3600000,'no-data');assert(!f.running);
 const q=followPlan(n,f,f.next)!;assert(q.prompt.includes('新一轮会议'));
}
async function native(){
 const url=pathToFileURL(path.join(process.cwd(),'desktop/app/note-follow.mjs')).href;
 const {createNoteFollower,preserveFollows}=await new Function('url','return import(url)')(url);
 const raw=(n:KnowledgeNote)=>JSON.stringify({schema:1,notes:[n],decisions:[]});
 let db=raw(note()),notifications=0,calls=0,drops=1,bad=false,binding='test-profile';
 const read=()=>parseKnowledge(db).notes[0];
 const rule=()=>read().agentFollows![0];
 const write=(action:(n:KnowledgeNote)=>void)=>{const n=read();action(n);db=raw(n)};
 const timers=new Set<unknown>();
 let assistHold:((signal:AbortSignal)=>Promise<void>)|undefined;
 const app=createNoteFollower({domain,read:()=>db,compare:async(old:string,next:string)=>{
    if(drops-->0)return false;
    if(old!==db)return false;db=next;return true;
  },connection:()=>({tool:'codex',connectionId:binding}),enabled:()=>true,now:()=>start,onError:assert.fail,
  notify:()=>notifications++,setTimer:(cb:unknown)=>{timers.add(cb);return cb},clearTimer:(t:unknown)=>timers.delete(t),
  assist:async(request:any,signal:AbortSignal)=>{
    calls++;
    assert.equal(rule().running!.id,request.requestId);
    assert(request.noteThread.scopedWriting&&request.noteThread.selectionSession&&request.agentRelay);
    assert(request.noteThread.inApp&&request.reportSentPrompt);
    assert.equal(request.projectId,'personal-knowledge');
    await assistHold?.(signal);
    const inputs=JSON.parse(request.prompt.split('\n').at(-1)).sources;
    return {...request,requestId:bad?'wrong':request.requestId,toolPolicy:'agent-defaults',contextPolicy:'new-agent-session',sourceSessionId:'test-run',output:{
      answer:inputs[0].text===source?JSON.stringify(tableResult(inputs[0].source)):noChange
    }};
  }});
 const command=(action:string)=>app.command({...context(read()),id:rule().id,version:rule().version,action});
 await app.command({...context(read()),action:'create',setup:base});
 const original=read(),clone=structuredClone(original);clone.id='copy';
 const stale=note();assert(preserveFollows([original],[stale,clone],commands.syncFollowScope,start));
 assert.equal(stale.agentFollows?.[0].id,rule().id);assert.equal(clone.agentFollows,undefined);
 await app.tick();assert.equal(calls,0);
 // Another rule expiring during an Agent call must not swallow the active receipt.
 assistHold=async()=>write(n=>{
   n.agentFollows!.push({...structuredClone(n.agentFollows![0]),id:'other',until:'2026-12-25',running:undefined});
 });
 write(n=>clip(n));await Promise.all([app.tick(),app.tick(),app.tick()]);
 assert(read().agentFollows?.find(f=>f.id==='other')?.ended);
 assistHold=undefined;
 assert.equal(calls,1);assert.equal(notifications,1);assert.equal(read().body,note().body);
 await command('dismiss');await app.tick();assert.equal(calls,1);
 write(n=>clip(n,'新的资料'));bad=true;await app.tick();
 assert(rule().error);await app.tick();assert.equal(calls,2);
 bad=false;await command('retry');await app.tick();assert.equal(calls,3);assert(!rule().error);
 write(n=>clip(n,'换了连接'));binding='replaced';await app.tick();
 assert.match(rule().error!,/连接/);assert.equal(calls,3);
 binding='test-profile';await command('retry');
 let release!:()=>void;
 const pending=new Promise<void>(r=>{release=r});
 let entered!:()=>void;
 const began=new Promise<void>(r=>{entered=r});
 let cancelled=false;
 assistHold=async signal=>{entered();await pending;cancelled=signal.aborted};
 const running=app.tick();await began;
 const interrupted=db;
 await command('pause');release();await running;
 assert(rule().paused&&cancelled);assert(!rule().running);assert(!rule().review);
 db=interrupted;assistHold=undefined;await app.tick();
 assert.match(rule().error!,/中断/);assert.equal(calls,4);
 await command('end');await app.tick();assert(rule().ended);

 // An end during a live check must outlast both the late answer and a stale editor.
 await app.command({...context(read()),action:'create',setup:base});
 write(n=>clip(n,'最新正式纪要'));
 const response=new Promise<void>(r=>{release=r});
 const started=new Promise<void>(r=>{entered=r});
 cancelled=false;
 assistHold=async signal=>{entered();await response;cancelled=signal.aborted};
 const checking=app.tick();await started;
 const editor=read(),beforeEnd=rule();
 await command('end');
 release();await checking;
 assert(cancelled);assert(rule().ended);
 assert(!rule().running&&!rule().review&&!rule().error&&!rule().manual);
 assert.equal(visibleFollows(read()).length,0);
 assert.equal(rule().version,beforeEnd.version+1);
 await assert.rejects(()=>app.command({...context(read()),action:'end',id:beforeEnd.id,version:beforeEnd.version}),/变化/);
 assert(preserveFollows([read()],[editor],commands.syncFollowScope,start));
 clip(editor,'结束后收到的材料');db=raw(editor);
 await app.tick();
 assert.equal(visibleFollows(read()).length,0);assert.equal(calls,5);assert.equal(notifications,1);
 assert.equal(read().body,note().body);
 app.stop();assert.equal(timers.size,0);
 console.log('PASS note follow · scoped evidence, selective accept, undo, weekly/condition, native CAS, provider receipt and interrupted run');
}
void native().catch(error=>{console.error(error);process.exitCode=1});
