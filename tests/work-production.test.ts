import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {readKnowledge} from '../src/data/knowledgeStore';
import {usedKnowledgeFiles} from '../src/data/deleteKnowledgeNote';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {projectDiscussionRecords,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {prepareArrangement,syncArrangement} from '../src/data/workArrangement';
import {manualProgress,saveWriting} from '../src/data/workStore';
import {newBlock,scopeKey,type WorkOffer} from '../src/data/workNote';
import {adopt,readPaper} from '../src/data/workPaper';
import {approveCopy,saveProductionBrief,archiveCopy,reopenCopy,updateProofMark} from '../src/data/workProductionStore';
import {currentApproval,feedbackRemarks,productionStep,suggestBriefing,preparationContext} from '../src/data/workProduction';
import {linkStudioProject} from '../src/data/studioStore';
import {intakeTasks} from '../src/data/workIntake';
import {requestWork} from '../src/data/workRequest';
import {writingDirectory} from '../src/data/projections/workWriting';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {recordProgress} from '../src/data/progressCommands';
import {changedOutcomeProjects} from '../src/data/projectOutcome';
import {outcomeGuideSources} from '../src/data/outcomeGuide';
import {type HtmlAnnotation} from '../src/data/htmlAnnotationFeedback';

const storage=new Map<string,string>();
const key='quandeck.personal-knowledge.v1';
const files=new Map<string,string>();
const host={readKnowledge:async()=>storage.get(key)??null,
  compareKnowledge:async(before:string|null,after:string)=>{
    if((storage.get(key)??null)!==before)return false;
    storage.set(key,after);return true;
  },
  saveAttachment:async(project:string,input:{bytes:ArrayBuffer;type:string;name:string})=>{
    assert.equal(project,'personal-knowledge');
    const id=crypto.randomUUID();
    files.set(id,new TextDecoder().decode(input.bytes));
    return {id,name:input.name,size:input.bytes.byteLength,type:input.type};
  },
  removeAttachment:async(_project:string,id:string)=>files.delete(id)
};
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>storage.get(k)??null,
  setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:host})});

(async()=>{
  const api=new LocalWorkdeckDataSource();
  const project=(await api.createProject({name:'秋季展览'})).projectId!;
  const active=async()=>(await api.listProjects()).find(s=>s.project.id===project)!;
  const request='给主办方做一份展期安排说明';
  const brief={...suggestBriefing(request,'briefing'),goal:'确认闭馆时间',audience:'主办方',requirements:'不超过三分钟'};
  const batch={project,title:'展期安排',request,brief,newGroup:'展前准备',linked:[],expectedRevision:(await active()).projectPlanning?.revision??0,
    jobs:[{title:'确认场地'},{title:'核实节目'}]};
  const beforeIntake=await active();
  const draft=await prepareArrangement(api,{blank:blankNote(),batch,edition:'briefing',refs:[],clips:[]});
  const {saved:note,snapshot}=await syncArrangement(api,draft);
  const tasks=intakeTasks(snapshot,note.id);
  const original=await readKnowledge();
  const managed=(value:typeof snapshot)=>{
    const view=structuredClone(value);
    view.project.outcomeNoteTemplate='management';
    return outcomeGuideSources(view,original);
  };
  const placed=managed(snapshot);
  assert.equal(placed.awaitingEvidence,true);
  assert.notEqual(placed.sourceKey,managed(beforeIntake).sourceKey);
  assert.equal(placed.automaticKey,managed(beforeIntake).automaticKey);
  assert.ok(placed.sources.some(r=>r.taskId===tasks[0].id));
  const noAutoRewrite=async()=>{
    const edited=await readKnowledge();
    assert.deepEqual(changedOutcomeProjects(original,edited,new Map(),new Map([[project,snapshot]])),[]);
    for(const outcomeNoteTemplate of ['briefing','research','management'] as const){
      const key=(library:typeof edited)=>{
        const view=structuredClone(snapshot);
        view.project.outcomeNoteTemplate=outcomeNoteTemplate;
        view.project.notebookMemory=projectDiscussionRecords(project,library.notes,view);
        return outcomeGuideSources(view,library).sourceKey;
      };
      assert.equal(key(edited),key(original),outcomeNoteTemplate+' should not regenerate on copy or review changes');
    }
  };
  assert.equal(note.body,'');
  assert.equal(note.studio!.seed,request);
  assert.equal(productionStep(note),'prepare');
  await assert.rejects(approveCopy(note),/请先完成/);
  const log=manualProgress({text:'展馆提前开放',targets:[]});
  const prep=await saveWriting(note,adopt(readPaper(note),log),'prep',log);
  assert.equal(productionStep(prep),'prepare');
  const scope=prep.studio!.work!.owner!;
  const dir=writingDirectory([snapshot],[prep]);
  assert.match(requestWork(prep,dir,'请先写场地部分','draft').context,/核实节目/);
  const offer:WorkOffer={id:'a',owner:scopeKey(scope),data:newBlock('h','营业安排'),
    additional:[newBlock('p','提前开馆，闭馆时间待核实。')],to:{label:'预览',after:''},
    edition:{kind:'briefing',title:'开放时间',turn:'a',revision:prep.revision}};
  const copy=await saveWriting(prep,adopt(readPaper(prep),offer),'copy',offer);
  assert.equal(productionStep(copy),'edit');
  await noAutoRewrite();
  const ok=await approveCopy(copy,'展前准备');
  const approval=currentApproval(ok)!;
  assert.equal(productionStep(ok),'preview');
  await assert.rejects(approveCopy(copy),/变化/);
  const mark:HtmlAnnotation={id:'mark',quote:'提前开馆',comment:'核实日期',
    start:{path:[1],offset:0},end:{path:[1],offset:4},startOffset:0,endOffset:4,
    document:{name:ok.title,artifactId:approval.id,version:'v1'}};
  await assert.rejects(updateProofMark(ok,{...mark,document:{...mark.document,artifactId:'other'}}),/版本/);
  const marked=await updateProofMark(ok,mark);
  const replay=await updateProofMark(marked,mark);
  await noAutoRewrite();
  assert.equal(currentApproval(replay)?.marks.length,1);
  assert.equal(feedbackRemarks([mark],readPaper(marked).blocks)?.[0].quote.start,0);
  assert.equal(feedbackRemarks([mark],[newBlock('p','提前开馆，提前开馆')]),undefined);
  assert.equal(feedbackRemarks([mark,mark],readPaper(marked).blocks),undefined);
  await assert.rejects(archiveCopy(api,marked,'<html>内容</html>'),/请处理/);
  await assert.rejects(archiveCopy(api,ok,'<html>旧版</html>'),/新批注/);
  assert.equal(files.size,0);
  await assert.rejects(saveProductionBrief(marked,{...brief,format:'md'}),/批注/);
  const changed=await saveWriting(marked,{...readPaper(marked),title:'开放时间有变'},'rename');
  assert.equal(productionStep(changed),'stale');
  assert.equal(currentApproval(changed),undefined);
  await assert.rejects(updateProofMark(changed,'mark'),/已变更/);
  const reopened=await reopenCopy(changed);
  const audit=reopened.studio!.work!.production!.feedback!;
  assert.deepEqual(audit[0].marks,[mark]);
  const feedback=requestWork(reopened,dir,'请核对旧版批注','talk',undefined,undefined,undefined,undefined,{feedback:approval.id});
  assert.match(feedback.context,/核实日期/);
  const approved=await approveCopy(reopened);
  const v1='<html><body>版本一</body></html>';
  const copies:string[]=[];
  const created=(file:{name:string})=>{copies.push(file.name);};
  const [archived]=await Promise.all([archiveCopy(api,approved,v1,created),archiveCopy(api,approved,v1,created)]);
  assert.equal(copies.length,1);assert.match(copies[0],/-v1\.html$/);
  assert.equal(productionStep(archived),'archived');
  assert.equal(files.size,1);
  assert.equal((await archiveCopy(api,archived,v1,created)).id,archived.id);
  assert.equal(copies.length,1);
  const v2=await saveProductionBrief(await reopenCopy(archived),{...brief,format:'md'});
  const next=await archiveCopy(api,await approveCopy(v2),'# 版本二');
  const versions=next.studio!.work!.production!.editions!;
  assert.equal(versions.length,2);
  await noAutoRewrite();
  assert.equal(files.get(versions[0].id),v1);
  assert.equal(files.get(versions[1].id),'# 版本二');
  assert.deepEqual(versions[0].tasks,tasks.map(t=>t.id));
  const library=await readKnowledge();
  for(const file of files.keys())assert.ok(usedKnowledgeFiles(library).has(file));
  const latest=await active();
  assert.ok(tasks.every(t=>!latest.tasks[t.id].completion));
  latest.project.notebookMemory=projectDiscussionRecords(project,library.notes,latest);
  const delivery=projectDispatchRecords(latest,tasks[0].id).ledger.notebook.deliverables!;
  const section=preparationContext(latest,tasks[0].id);
  assert.match(section,/只准备「确认场地」/);
  assert.match(section,/待核实问题/);
  assert.match(section,/文案确认后.*Markdown/);
  assert.doesNotMatch(section,/核实节目/);
  assert.equal(preparationContext(latest,tasks[0].id,'child'),'');
  const linked=structuredClone(latest);
  delete linked.tasks[tasks[0].id].workIntake;
  assert.equal(preparationContext(linked,tasks[0].id),'');
  const unbound=structuredClone(latest);
  unbound.project.notebookMemory=undefined;
  assert.equal(preparationContext(unbound,tasks[0].id),'');
  assert.equal(delivery[0].goal,brief.goal);
  assert.equal(delivery[0].archived?.format,'md');
  assert.doesNotMatch(JSON.stringify(delivery),/核实日期|版本一|版本二|\.html|\.md/);
  const memory=savedProjectDiscussion(latest,library.notes,undefined,{sub:'elsewhere'});
  assert.deepEqual(memory.ledger.notebook.deliverables,[]);
  const detached=await linkStudioProject(next,{refs:[]});
  assert.equal(productionStep(detached),undefined);
  assert.equal(projectDiscussionRecords(project,[detached],latest).deliverables,undefined);
  assert.equal(files.size,2);
  for(const file of files.keys())assert.ok(usedKnowledgeFiles(await readKnowledge()).has(file));
  const elsewhere=await linkStudioProject(detached,{owner:{project:'second'},refs:[]});
  assert.equal(elsewhere.studio?.work?.intake,undefined);
  assert.equal(elsewhere.studio?.work?.production,undefined);
  const returned=await linkStudioProject(elsewhere,{owner:scope,refs:[]});
  assert.equal(productionStep(returned),'archived');
  assert.equal(returned.studio?.work?.production?.editions?.length,2);
  assert.equal(returned.studio?.work?.intake?.project,project);
  assert.equal(returned.studio?.work?.priorBindings,undefined);
  await recordProgress(api,{projectId:project,taskId:tasks[0].id,id:'open',text:'展厅已获准提前进场',origin:{kind:'note',noteId:note.id}});
  const progressed=managed(await active());
  assert.equal(progressed.awaitingEvidence,false);
  assert.notEqual(progressed.automaticKey,placed.automaticKey);
  assert.ok(progressed.sources.some(r=>r.body.includes('获准提前进场')));
  console.log('Copy and proof gates, comment recovery, immutable archived editions and scoped delivery memory passed');
})().catch(e=>{console.error(e);process.exitCode=1});
