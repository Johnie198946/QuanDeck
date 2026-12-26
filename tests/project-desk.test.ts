import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {emptyProjectDraft,projectDraftInput} from '../src/data/projectIntake';
import {projectGoal} from '../src/data/projectGoal';
import {homeBoardCards,type BoardCard} from '../src/data/projections/homeBoardData';
import {deskDue,deskStep,projectDesk} from '../src/data/projections/projectDesk';
import {settleTask} from '../src/data/taskDisposition';
import type {ProductAttention} from '../src/data/productAttention';

const store=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k),
}});

async function run(){
  const api=new LocalWorkdeckDataSource();
  const nameOnly={...emptyProjectDraft(),name:'  画册  '};
  await assert.rejects(()=>projectDraftInput(nameOnly),/名称和目标/);
  await assert.rejects(()=>projectDraftInput(emptyProjectDraft(),undefined,'quick'),/项目名称/);
  const input=await projectDraftInput(nameOnly,undefined,'quick');
  assert.equal((await api.createProject({...input,setup:{...input.setup!,intake:undefined}})).ok,false);
  const empty=await api.createProject(input);
  assert.ok(empty.ok&&empty.projectId);
  const blank=(await api.getProjectSnapshot(empty.projectId))!;
  assert.equal(blank.project.name,'画册');
  assert.equal(projectGoal(blank.project).source,'missing');
  assert.deepEqual(Object.keys(blank.tasks),[]);
  assert.equal((await api.createProject(input)).projectId,empty.projectId);
  assert.equal((await api.createProject({...input,name:'重名误提交'})).conflictingProject?.id,empty.projectId);

  const draft={...emptyProjectDraft(),name:'音乐节',firstTask:' 临时舞台报价 ',context:'室外区域'};
  const manual=await projectDraftInput(draft,undefined,'quick');
  assert.equal(manual.setup!.tasks?.length,1);
  const unsafe={...manual,setup:{...manual.setup!,tasks:manual.setup!.tasks!.map(task=>({...task,owner:'agent' as const}))}};
  assert.equal((await api.createProject(unsafe)).ok,false);
  assert.equal((await api.createProject({...manual,setup:{...manual.setup!,tasks:[...manual.setup!.tasks!,{...manual.setup!.tasks![0],key:'another'}]}})).ok,false);
  const receipt=await api.createProject(manual);
  assert.ok(receipt.ok&&receipt.projectId);
  const id=receipt.projectId;
  assert.equal((await api.createProject(manual)).projectId,id);
  const edited=await projectDraftInput({...draft,firstTask:'灯光清单'},undefined,'quick');
  assert.equal((await api.createProject(edited)).conflictingProject?.id,id);
  const snapshot=(await new LocalWorkdeckDataSource().getProjectSnapshot(id))!;
  const [task]=Object.values(snapshot.tasks);
  assert.equal(Object.keys(snapshot.tasks).length,1);
  assert.equal(task.title,'临时舞台报价');
  assert.equal(task.owner,'me');
  assert.equal(projectGoal(snapshot.project).goal,'');
  assert.equal(task.sessionIds.length,0);
  assert.equal(snapshot.journal.blocks.filter(b=>b.kind==='task').length,1);
  assert.equal(Object.keys(snapshot.collaboration?.goalPlans??{}).length,0);
  assert.ok(snapshot.collaboration?.tasks[task.id]);
  const clock=Date.parse('2026-12-26T16:00:00Z');
  const home=homeBoardCards([snapshot],[],new Map(),clock);
  const current=projectDesk(snapshot.project,home,[],clock);
  assert.equal(current.total,1);
  assert.equal(current.done,0);
  assert.equal(current.steps[0].card.taskId,task.id);
  await settleTask(api,snapshot,task.id,'complete');
  const completed=(await api.getProjectSnapshot(id))!;
  const done=projectDesk(snapshot.project,homeBoardCards([completed],[],new Map(),clock),[],clock);
  assert.deepEqual([done.total,done.done,done.steps.length],[1,1,0]);
  await settleTask(api,completed,task.id,'reopen');
  const restored=(await new LocalWorkdeckDataSource().getProjectSnapshot(id))!;
  assert.equal(projectDesk(restored.project,homeBoardCards([restored],[],new Map(),clock),[],clock).done,0);

  const card=(key:string,state:BoardCard['state'],due?:string):BoardCard=>({...home[0],key,taskId:key,state,due,title:key,reason:undefined});
  const notice=(kind:ProductAttention['kind'],taskId:string):ProductAttention=>({
    projectId:id,id:kind+taskId,taskId,title:taskId,kind,action:'查看',label:kind,detail:''
  });
  const cards=[card('closed','done','2026-12-01'),card('open','pending','2026-12-26T17:00:00Z'),
    card('blocked','blocked','2026-12-24'),card('late','running','2026-12-26'),card('reply','pending'),
    card('proof','review'),{...card('discard','done'),reason:'已废止'}, {...card('other','pending'),projectId:'elsewhere'}];
  const notices=[notice('overdue','late'),notice('review','proof'),notice('question','reply'),notice('permission','reply'),
    {...notice('permission','other'),projectId:'elsewhere'}];
  const model=projectDesk({...snapshot.project,timeZone:'Asia/Shanghai'},cards,notices,clock);
  assert.equal(model.today,'2026-12-27');
  assert.equal(model.done,1);
  assert.equal(model.total,6);
  assert.equal(model.late,2);
  assert.deepEqual(model.responses.map(r=>r.kind),['permission','question','review']);
  assert.deepEqual(model.steps.map(s=>s.card.key),['reply','proof','late','open','blocked']);
  assert.equal(model.steps[0].reminder?.kind,'permission');
  assert.equal(deskStep(model,'late','')?.card.key,'late');
  assert.equal(deskStep(model,'response','')?.card.key,'reply');
  assert.equal(deskStep(model,'all','closed')?.card.key,'closed');
  assert.equal(deskStep(model,'all','closed')?.late,false);
  assert.equal(deskStep(model,'all','open')?.card.key,'open');
  assert.equal(deskDue(model.steps[3].due!,model.today),'今天');
  assert.equal(deskDue('2027-01-02',model.today),'2027 年 1 月 2 日');
  assert.equal(projectDesk({...snapshot.project,timeZone:'America/Los_Angeles'},cards,[],clock).late,1);
  assert.equal(notices[0].kind,'overdue');
  console.log('PASS project desk · name-only creation · manual task replay · progress · attention · time zones');
}
void run().catch(err=>{console.error(err);process.exitCode=1});
