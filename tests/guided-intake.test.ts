import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createStudio,editStudio,submitStudio} from '../src/data/studioStore';
import {readKnowledge} from '../src/data/knowledgeStore';
import {closeProposal,confirmProposal,pendingProject,previousTrips,refreshProposal,suggestProject} from '../src/data/studioProjectChoice';
import {continuingTrip,keepPersonal,needsGuidance,projectAnswer,projectPaths,proposeProject,travelSubject,uniqueScope} from '../src/data/projections/studioProjects';
import {studioRoute,plainStudioChat,studioIntent} from '../src/data/studioIntents';
import {homeAction} from '../src/data/studioCapture';
import {workspaceIntent} from '../src/data/chat/commands';
import {prepareArrangement,syncArrangement} from '../src/data/workArrangement';
import {suggestedScope,workBrief} from '../src/data/workBrief';
import {writingDirectory} from '../src/data/projections/workWriting';
import {turnOffer} from '../src/data/workRequest';
import {readPaper} from '../src/data/workPaper';
import {conversationInputs} from '../src/data/projections/conversationMemory';
import {taskNotes} from '../src/data/projections/noteConnections';
import {tripOwner} from '../src/data/tripContinuity';
import type {StudioResult,StudioTurn} from '../src/data/travelStudio';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const route=(q:string)=>studioRoute(q);
for(const [q,expected] of [
  ['我想去京都开会',undefined],['我想去京都玩四天','travel'],['帮我比较一下京都和大阪的旅游市场','research'],
  ['帮我把北岸项目本周进展做成工作汇报','briefing'],['研究一下任务管理系统','research'],['请用一句话解释沉没成本',undefined],
] as const)assert.equal(route(q).channel,expected,q);
assert.equal(workspaceIntent('研究一下任务管理系统','note',false),undefined);
for(const q of ['仅本机，今天有哪些任务？','/本机 新建任务「印刷」','只在本机查询 北岸项目']){
  assert.equal(homeAction(q,route(q)),'ask');
  assert.equal(workspaceIntent(q,'note',false)?.localOnly,true);
}
for(const q of ['先别建项目，我想去京都','我想去京都，先聊聊','不要创建项目','仅作参考','不要关联北岸项目'])assert.ok(keepPersonal(q),q);
assert.ok(continuingTrip('继续之前的京都旅行计划'));
assert.equal(travelSubject('继续之前的京都旅行计划')?.destination,'京都');
assert.ok(!continuingTrip('继续之前的京都旅行计划，改成三天'));
assert.equal(travelSubject('我想去哪里'),undefined);
assert.ok(needsGuidance('下周又要讲北岸了，有点乱'));
assert.ok(needsGuidance('帮我整理一下'));
const split='把北岸的发布任务拆成三项';
assert.equal(homeAction(split,route(split)),'manage');
const jobs=workBrief(split).jobs;
assert.equal(jobs.length,3);
assert.equal(new Set(jobs.map(j=>j.title)).size,3);
assert.ok(jobs.every(j=>!j.agentId&&!j.due&&j.title.includes('发布')));
assert.deepEqual(workBrief(split+'：校对清单、现场检查、回访').jobs.map(j=>j.title),['校对清单','现场检查','回访']);
assert.equal(homeAction('请举例如何把任务拆成三项？',route(split)),'ask');

const store=new LocalWorkdeckDataSource();
const make=async(name:string,group:string,job:string)=>{
  const project=(await store.createProject({name,description:'仅在确认后使用的项目材料'})).projectId!;
  const draft=await prepareArrangement(store,{blank:blankNote(),refs:[],clips:[],
    batch:{project,title:'阶段工作',request:'整理相关进展',newGroup:group,jobs:[{title:job}],linked:[],expectedRevision:0}});
  const {snapshot,saved}=await syncArrangement(store,draft);
  return {project,sub:saved.studio!.work!.owner!.sub,task:Object.values(snapshot.tasks)[0]};
};
async function preview(q:string,travel=false,lookup?:string){
  const note=await createStudio(blankNote(),q,travel);
  const turn:StudioTurn={id:crypto.randomUUID(),question:q,mode:travel?'ideas':'note',at:new Date().toISOString(),
    ...travel?{tripOwner:tripOwner(note.studio!),dialogue:true}:{memoryScope:'',interpret:{scope:'note'}},
    result:{mode:travel?'ideas':'note',clarification:!travel,shape:{answer:'先说明受众好吗？',places:[],days:[],profiles:[],sources:[]}} as unknown as StudioResult};
  const first=await editStudio(note.id,(_,s)=>{s.turns.push(turn)});
  const proposal=await suggestProject(store)(first,turn,turn.result!,lookup);
  return editStudio(note.id,(_,s)=>{s.turns.at(-1)!.projectProposal=proposal});
}

(async()=>{
  const north=await make('北岸','交付组','确认印刷');
  const south=await make('南岸','展陈组','确认印刷');
  const all=await store.listProjects();
  const names=(text:string)=>projectPaths(text,all).map(p=>p.path).sort();
  assert.deepEqual(names('帮我梳理交付组的工作'),['北岸 / 交付组']);
  assert.deepEqual(names('帮我梳理交付组的确认印刷任务'),['北岸 / 交付组 / 确认印刷']);
  assert.deepEqual(names('先不关联北岸项目'),[]);
  assert.deepEqual(names('帮我梳理确认印刷任务'),['北岸 / 交付组 / 确认印刷','南岸 / 展陈组 / 确认印刷']);
  assert.equal(uniqueScope(projectPaths('梳理确认印刷任务',all)),undefined);
  assert.deepEqual(suggestedScope('帮我把交付组任务拆成三项',all),{project:north.project,sub:north.sub});
  assert.deepEqual(suggestedScope(split,all,{project:south.project}),{project:south.project});
  assert.deepEqual(projectPaths('研究 start 方案',all.map(s=>({...s,project:{...s.project,name:'art'}}))),[]);
  const deleted=structuredClone(all);
  for(const s of deleted)s.project.deletedAt=new Date().toISOString();
  assert.deepEqual(projectPaths('确认印刷任务',deleted),[]);
  const prompt=proposeProject('帮我梳理确认印刷任务',all,[],'')!;
  for(const q of ['是，同一个','确认','第五个'])assert.deepEqual(projectAnswer(q,prompt),{kind:'choose'});
  assert.deepEqual(projectAnswer('第二个',prompt),{kind:'bind',index:1});
  const which=prompt.matches.findIndex(p=>p.scope.project===north.project);
  assert.deepEqual(projectAnswer('选北岸项目',prompt),{kind:'bind',index:which});
  assert.deepEqual(projectAnswer('仅引用北岸 / 交付组 / 确认印刷',prompt),{kind:'reference',index:which});
  assert.deepEqual(projectAnswer('关联确认印刷',prompt),{kind:'choose'});
  assert.equal(projectAnswer('北岸',prompt),undefined);
  assert.equal(projectPaths('帮我整理北岸项目',all,'北岸项目')[0]?.scope.project,north.project);
  assert.equal(projectPaths('这个印刷任务',all,'印刷').length,2);
  assert.deepEqual(projectPaths('这个印刷任务',all,'任务'),[]);
  const tagged=structuredClone(all);
  for(const p of tagged)for(const task of Object.values(p.tasks))task.title=p.project.name+'的发布 · 执行';
  assert.deepEqual(projectPaths('下周又要讲北岸了，有点乱',tagged,'北岸').map(p=>p.path),['北岸']);
  assert.deepEqual(projectPaths('帮我梳理北岸的发布 · 执行',tagged,'北岸').map(p=>p.task),[north.task.id]);
  assert.equal(projectPaths('帮我梳理印刷进度',all,'印刷').length,2);
  assert.deepEqual(projectAnswer('都不是',prompt),{kind:'dismiss'});
  assert.equal(projectAnswer('先比较第一项和第二项',prompt),undefined);
  assert.equal(projectAnswer('是这样的，我下周要讲',prompt),undefined);
  const solo=proposeProject('下周又要讲北岸了，有点乱',all,[],'',undefined,'北岸')!;
  assert.deepEqual(projectAnswer('是，同一个',solo),{kind:'bind',index:0});
  assert.deepEqual(projectAnswer('仅引用',solo),{kind:'reference',index:0});
  assert.equal(solo.lookup,'北岸');
  const first=await preview('下周又要讲北岸了，有点乱',false,'北岸');
  const follow='讲给业务团队听';
  assert.equal(plainStudioChat(follow,first.studio),false);
  assert.deepEqual(studioIntent(follow,first.studio,route(follow))?.clarification,
    {question:first.studio!.seed,ask:'先说明受众好吗？'});
  assert.equal(first.studio!.work,undefined);
  const linked=(await confirmProposal(store,first,{kind:'select',index:0})).saved!;
  assert.equal(linked.studio!.work?.owner?.project,north.project);
  assert.equal(linked.studio!.turns.length,1);
  assert.equal(pendingProject(linked),undefined);
  assert.equal(conversationInputs(linked.studio!)[0].suggestion,undefined);
  assert.equal(turnOffer(linked.studio!.turns[0],readPaper(linked)),undefined);
  const next=studioIntent(follow,linked.studio,route(follow));
  assert.equal(next?.scope,'work');
  assert.equal(next?.clarification?.question,first.studio!.seed);
  const reply='给业务同事讲，先聊思路';
  const discussion=studioRoute(reply,linked.studio);
  assert.equal(discussion.stage,'outline');
  assert.equal(studioIntent(reply,linked.studio,discussion),undefined,'an explicit discussion stage needs no extra classification');
  const audience='给业务同事讲';
  const clarification=studioIntent(audience,linked.studio,studioRoute(audience,linked.studio));
  assert.equal(clarification?.scope,'work');
  assert.equal(clarification?.clarification?.question,first.studio!.seed);
  const moved=structuredClone(linked.studio!);
  moved.work!.owner={project:south.project};
  assert.equal(studioIntent(follow,moved,route(follow))?.clarification,undefined);
  await assert.rejects(confirmProposal(store,first,{kind:'select',index:0}),/变化/);

  const ambiguous=await preview('我想梳理确认印刷任务');
  const list=pendingProject(ambiguous)!.matches;
  assert.equal(list.length,2);
  const index=list.findIndex(m=>m.scope.project===south.project);
  const reverse={listProjects:async()=>(await store.listProjects()).reverse(),createProject:store.createProject.bind(store)};
  const attached=(await confirmProposal(reverse,ambiguous,{kind:'select',index})).saved!;
  assert.deepEqual(attached.studio!.work?.owner,{project:south.project,sub:south.sub});
  assert.deepEqual(attached.relatedWork,[{kind:'task',project:south.project,task:south.task.id}]);
  assert.ok(taskNotes([attached],(await store.listProjects()).find(s=>s.project.id===south.project)!,south.task).length);
  assert.equal((await store.listProjects()).flatMap(s=>Object.keys(s.tasks)).length,2);

  const copy=await preview('帮我梳理北岸项目');
  const material=writingDirectory(all,[]).projects.find(p=>p.scope.project===north.project&&!p.scope.sub)!.materials[0];
  await assert.rejects(confirmProposal(store,copy,{kind:'reference',index:0,membership:{refs:[{...material,text:'未展示文本'}]}}),/变化/);
  const referenced=(await confirmProposal(store,copy,{kind:'reference',index:0,membership:{refs:[material]}})).saved!;
  assert.equal(referenced.studio!.work?.owner,undefined);
  assert.equal(referenced.studio!.work?.refs[0].text,material.text);
  const stale=await preview('帮我梳理北岸项目');
  assert.ok((await store.updateProject(north.project,{name:'北港'})).ok);
  await assert.rejects(confirmProposal(store,stale,{kind:'select',index:0}),/变化/);
  assert.equal(pendingProject(await refreshProposal(store,stale))?.total,0);
  const opted=await preview('帮我梳理南岸项目，先不关联');
  assert.equal(pendingProject(opted),undefined);
  const dismissed=await closeProposal(await preview('帮我梳理南岸项目'),'dismissed');
  assert.equal(pendingProject(dismissed),undefined);
  assert.equal(dismissed.studio!.work,undefined);
  assert.equal(pendingProject(await preview('解释什么是南岸项目')),undefined);
  assert.equal(pendingProject(await preview('如何写项目汇报？')),undefined);
  assert.equal(pendingProject(await preview('我想去京都，先随便聊聊，不要建项目',true)),undefined);
  assert.equal(pendingProject(await preview('我想去京都旅行',true,'虚构')),undefined);
  const travel=await preview('我想去海湾玩四天',true);
  assert.equal(pendingProject(travel)!.name,'海湾旅行计划');
  assert.equal((await store.listProjects()).length,2);
  await assert.rejects(confirmProposal(store,travel,{kind:'create',name:'南岸'}),/同名/);
  const existing=(await confirmProposal(store,travel,{kind:'create',name:'海湾旅行计划'})).saved!;
  assert.equal(existing.studio!.turns[0].tripOwner,tripOwner(existing.studio!));
  assert.equal((await store.listProjects()).length,3);
  await assert.rejects(confirmProposal(store,travel,{kind:'create',name:'海湾旅行计划'}),/变化/);
  const previous=await previousTrips(store,'继续之前的海湾旅行计划');
  assert.equal(previous.length,1);
  assert.equal(previous[0].resume,existing.id);
  assert.equal(previous[0].checkDates,false);
  assert.ok((await previousTrips(store,'继续之前的海湾五天行程'))[0]?.checkDates);
  const more=await preview('我想去海湾',true);
  assert.equal(pendingProject(more)?.matches[0].resume,existing.id);
  assert.equal((await confirmProposal(store,more,{kind:'select',index:0})).open,existing.id);
  assert.equal((await store.listProjects()).length,3);
  assert.equal((await previousTrips(store,'继续之前的海湾旅行计划')).length,1);
  const contested=await preview('我想去临江玩三天',true);
  let renamed=false;
  const interrupted={listProjects:()=>store.listProjects(),createProject:async(input:Parameters<typeof store.createProject>[0])=>{
    const result=await store.createProject(input);
    if(!renamed){
      renamed=true;
      await editStudio(contested.id,current=>{current.title='保留刚才的修改';current.revision++});
    }
    return result;
  }};
  const attempt={kind:'create' as const,name:'临江旅行计划'};
  await assert.rejects(confirmProposal(interrupted,contested,attempt),/继续关联/);
  const updated=(await readKnowledge()).notes.find(n=>n.id===contested.id)!;
  assert.equal(updated.studio!.work,undefined);
  assert.equal((await store.listProjects()).length,4);
  const resumed=await confirmProposal(interrupted,updated,attempt);
  assert.equal(resumed.saved?.title,'保留刚才的修改');
  assert.equal((await store.listProjects()).length,4);
  assert.equal(resumed.saved?.studio?.work?.owner?.project,'project-'+updated.studio!.turns[0].id);
  const outage=await preview('我想梳理南岸项目');
  const failed=await suggestProject({...interrupted,listProjects:async()=>{throw Error('读取失败')}})(
    outage,outage.studio!.turns[0],outage.studio!.turns[0].result!);
  assert.equal(failed?.unavailable,true);
  const down=await editStudio(outage.id,(_,s)=>{s.turns[0].projectProposal=failed});
  await assert.rejects(confirmProposal(store,down,attempt),/变化/);
  assert.equal(pendingProject(await refreshProposal(store,down))?.total,1);
  await assert.rejects(submitStudio(more,'note','仅本机，今天有哪些任务？'),/本机/);
  assert.ok((await readKnowledge()).notes.some(n=>n.id===first.id&&n.studio?.work?.owner?.project===north.project));
  console.log('Guided intake, local intent, literal lookup, hierarchy, disambiguation, stale targets, references and travel continuity passed');
})().catch(e=>{console.error(e);process.exitCode=1});
