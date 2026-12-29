import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createStudio,editStudio,linkStudioProject,setStudioPlan,updateBrief} from '../src/data/studioStore';
import {readKnowledge} from '../src/data/knowledgeStore';
import {sameTripOwner,tripOwner} from '../src/data/tripContinuity';
import {inScope,requireWorkScope,workScopePath,writingDirectory} from '../src/data/projections/workWriting';
import {projectWriting} from '../src/data/projections/projectWriting';
import {linkedTripNote} from '../src/data/projections/projectSpaceCollection';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {scopeKey,type WorkScope} from '../src/data/workNote';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});

(async()=>{
  const store=new LocalWorkdeckDataSource();
  const make=async(name:string)=>{
    const project=(await store.createProject({name})).projectId!;
    const add=await store.updateProjectPlanning(project,{kind:'subproject',action:'add',name:' 春季   踏勘 ',expectedRevision:0});
    assert.ok(add.ok&&add.subprojectId);
    const sub=add.subprojectId;
    const stale=await store.updateProjectPlanning(project,{kind:'subproject',action:'add',name:'冬季',expectedRevision:0});
    assert.ok(!stale.ok&&!stale.subprojectId);
    const duplicate=await store.updateProjectPlanning(project,{kind:'subproject',action:'add',name:'春季 踏勘',expectedRevision:1});
    assert.ok(!duplicate.ok&&!duplicate.subprojectId);
    const current=(await store.getProjectSnapshot(project))!;
    assert.deepEqual(current.projectPlanning?.subprojects,[{id:sub,name:'春季 踏勘'}]);
    assert.equal(current.projectPlanning?.revision,1);
    return {project,sub};
  };
  const a=await make('海湾'),b=await make('山间');
  assert.notEqual(a.sub,b.sub);
  assert.equal(requireWorkScope(await store.listProjects(),a),'海湾 / 春季 踏勘');
  assert.equal(workScopePath(await store.listProjects(),{project:b.project,sub:a.sub}),undefined);
  const info={destination:'海湾',when:'2031-12-29 至 2032-01-06',companions:'两人',start:'2031-12-29',days:9};
  const n=await createStudio(blankNote(),'海湾漫游',true);
  const plan=await setStudioPlan(n,()=>{},{start:'2031-12-18',days:2});
  const personal=await editStudio(plan.id,(_,s)=>s.turns.push({id:'trip-turn',question:'希望坐火车',mode:'ideas',at:new Date().toISOString(),
    tripOwner:tripOwner(s),projectProposal:{query:'海湾',matches:[],total:0}}));
  const first=await updateBrief(personal,info,{owner:a,refs:[]});
  assert.ok(sameTripOwner(first.studio!,first.studio!.turns[0]));
  assert.equal(first.studio!.turns[0].projectDecision,'linked');
  assert.equal(first.studio!.turns[0].projectProposal,undefined);
  assert.equal(first.projectTripPlan?.days.length,9);
  assert.equal(first.projectTripPlan?.schedule?.startDate,info.start);
  assert.equal(linkedTripNote(await readKnowledge(),a.project)?.id,n.id);
  assert.ok((await store.updateProjectPlanning(a.project,{kind:'subproject',action:'rename',id:a.sub,name:'沿岸',expectedRevision:1})).ok);
  assert.ok((await store.updateProjectPlanning(a.project,{kind:'subproject',action:'add',name:'沿岸',task:'看潮汐',expectedRevision:2})).ok);
  const fresh=await new LocalWorkdeckDataSource().listProjects();
  assert.equal(workScopePath(fresh,a),'海湾 / 沿岸');
  const snapshot=fresh.find(s=>s.project.id===a.project)!;
  assert.equal(projectWriting(snapshot,[first])[0].sub,'沿岸');
  const directory=writingDirectory(fresh,[first]);
  assert.equal(directory.tasks.length,1);
  const task=directory.tasks[0];
  assert.ok(inScope(task,a)&&!inScope(task,b));
  // One note can provide its body to a child and its excerpts to different
  // parents. Each directory must use the current library order and scope.
  const at=first.updatedAt;
  const quotes=[{id:'qa',projectId:a.project,lineIndex:0,text:'素材摘录',at},
    {id:'qb',projectId:b.project,lineIndex:1,text:'素材跨项目',at}];
  let scans=0;
  const cited={...first,title:'原文',body:'素材子项目',get projectQuotes(){scans++;return quotes},
    records:[{id:'ra',project:{id:a.project,name:'海湾'},title:'记录',body:'素材记录',createdAt:at}]};
  const overview={...blankNote(),id:analysisNoteId(a.project),title:'分析',body:'素材分析'};
  const archived={...blankNote(),id:analysisNoteId(b.project),archivedAt:at,body:'素材归档',projectQuotes:quotes};
  const duplicate={...blankNote(),title:'重复',projectQuotes:[quotes[0]]};
  const materials=writingDirectory(fresh,[archived,cited,duplicate,overview],undefined,[]);
  assert.equal(scans,1,'read note excerpts once across all parent and child projects');
  const sources=(owner:WorkScope)=>materials.projects.find(p=>p.id===scopeKey(owner))!.materials
    .filter(r=>r.text.startsWith('素材')).map(r=>[r.label,r.text]);
  assert.deepEqual(sources({project:a.project}),[['原文','素材摘录'],['记录','素材记录'],['分析','素材分析']]);
  assert.deepEqual(sources(a),[['原文','素材子项目']]);
  assert.deepEqual(sources({project:b.project}),[['原文','素材跨项目']]);
  assert.deepEqual(sources(b),[]);
  assert.ok(writingDirectory(fresh,[cited,archived],cited.id,[]).projects.every(
    p=>p.materials.every(r=>!r.text.startsWith('素材'))));
  const moved=await linkStudioProject(first,{owner:b,refs:[]});
  assert.ok(!sameTripOwner(moved.studio!,moved.studio!.turns[0]));
  assert.deepEqual(moved.projectTripPlan,first.projectTripPlan);
  assert.equal(projectWriting(snapshot,[moved]).length,0);
  await assert.rejects(updateBrief(first,info,{owner:a,refs:[]}),/已有修改/);
  await assert.rejects(linkStudioProject(moved,{owner:a,refs:[]},first.studio),/已有修改/);
  const lib=await readKnowledge();
  assert.equal(linkedTripNote(lib,a.project),undefined);
  assert.equal(linkedTripNote(lib,b.project)?.id,n.id);
  assert.equal(lib.notes.length,1);
  assert.equal((await store.updateProjectPlanning(a.project,{kind:'subproject',action:'remove',id:a.sub,expectedRevision:3})).ok,false);
  assert.ok((await store.updateProjectPlanning(a.project,{kind:'subproject',action:'move',taskId:task.task,expectedRevision:3})).ok);
  assert.ok((await store.updateProjectPlanning(a.project,{kind:'subproject',action:'remove',id:a.sub,expectedRevision:4})).ok);
  const after=await store.listProjects();
  assert.throws(()=>requireWorkScope(after,a),/重新选择/);
  assert.equal(requireWorkScope(after,{project:a.project}),'海湾');
  const changed=writingDirectory(after,lib.notes).tasks;
  assert.equal(changed.length,1);
  assert.equal(changed[0].task,task.task);
  assert.equal(changed[0].owner.sub,undefined);
  console.log('Trip and task ownership passed for creation, reload, rename, move, conflicts and removal.');
})().catch(error=>{console.error(error);process.exitCode=1});
