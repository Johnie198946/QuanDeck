import assert from 'node:assert/strict';
import {setup} from './parallel-fixture';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {briefOriginal} from '../src/data/taskBriefFields';
import {taskPriorityContext} from '../src/data/taskPriority';
import {beginIntelligenceJob,buildSummaryInput,finishSummaryJob,finishTaskTitleJob,latestSummaryForContext,
  requestSummaryIn,requestTaskTitleIn,type TaskTitleInput} from '../src/data/intelligence';
import {buildKnowledgeIndex,searchKnowledge} from '../src/data/knowledgeIndex';
import {projectSources} from '../src/data/projections/chatSources';
import {taskMaterialQuery} from '../src/data/taskMaterialContext';
import {savedTaskBriefInput} from '../src/data/taskBrief';
import {managementOverview} from '../src/data/projections/projectManagement';
import {savedProjectBriefInput,savedProjectDiscussion,previewProjectMemory} from '../src/data/projectBriefAgentInput';
import {projectLedgerTable,exportLedgerView,renderLedgerTable} from '../src/data/projectLedgerTable';
import {buildProjectMemory,renderTaskMemoryDetail} from '../src/data/projectMemory';
import {buildProjectRelayMemory,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {queryTaskMemory,taskMemoryIndexIdentity} from '../src/data/taskMemory';
import {briefKey,criterionKey,cardSpec,criteriaEditReason,taskRequirementsReader,submissionRequirements,type CriteriaNote} from '../src/data/projections/taskRequirements';
import {readTaskRequirements} from '../src/data/workbenchTaskBrief';
import {discussionScopeBrief} from '../src/data/scopedDiscussion';
import type {IdeaPlan,Snapshot} from '../src/data/types';
import {canCompleteReply} from '../src/data/taskClosure';
import {currentRelayReply} from '../src/data/relayReply';
import {applyCollaboration} from '../src/data/collaboration';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {branchFacts,branchAnswer} from '../ui/workbench/projectChatBranch';
import {outcomeGuideSources,outcomeGuideRequest,readOutcomeGuide} from '../src/data/outcomeGuide';

const question='按验收说明整理本次展示，列出配置和期限';
const marker='Orchard734',criterion='布局',detail=marker+' 六处展位。装车前复核供电。';
const stale=/旧版纸质长文|旧版交付物|旧版背景|私有说明|错项目|本机私稿|private-token/;
const field=(text:string)=>({text,version:1,extra:[],hidden:[],refs:[]});

async function run(){
  const {api,read,taskId,projectId,driver}=await setup(question);
  try {
    const source=await read(),task=source.tasks[taskId];
    task.brief={background:'旧版背景',deliverable:'旧版交付物',plan:'旧版纸质长文',criteria:[criterion]};
    task.originalTitle=briefOriginal(question,task.brief);
    const library=emptyKnowledge(),id=analysisNoteId(projectId),scope=briefKey(taskId),key=criterionKey(taskId,criterion);
    const card={title:'演示区',summary:'供电检查',detail,tags:[{tone:'green' as const,text:'装车前'}],version:1};
    const fields={background:field('场地分区'),plan:field('一分钟现场陈述'),deliverable:field('演示用简稿')};
    const note:CriteriaNote={...blankNote(id),body:'本机私稿',projectCriteriaCards:{
      [key]:card,[criterionKey('other',criterion)]:{...card,detail:'同名私有说明'},
      [criterionKey(taskId+'::child',criterion)]:{...card,detail:'子项私有说明'},
      [criterionKey(taskId,'另一条')]:{...card,detail:'已移除私有说明'},
    },projectTaskBriefs:{[scope]:fields}};
    const wrong:CriteriaNote={...blankNote(analysisNoteId('other')),projectCriteriaCards:{[key]:{...card,detail:'错项目'}}};
    library.notes.push(wrong,note);
    const snapshot=()=>previewProjectMemory(source,[source],library.notes);
    const s=snapshot(),before=JSON.stringify(s);
    const asTask={scope:'task',taskId,itemId:null,title:question} as IdeaPlan;
    const table=projectLedgerTable(buildProjectRelayMemory(s,projectId));
    const row=table.rows.find(r=>r.key===taskId)!;
    const formal=cardSpec(s,taskId)!;
    assert.deepEqual(row.requirement.criteria,formal.criteria);
    assert.deepEqual(row.criteria,formal.criteria);
    assert.equal(row.readableCriteria.length,1);
    assert.equal(row.criterionNotes?.[0]?.original,criterion);
    const overview=managementOverview(s,library);
    const target=overview.rows.find(r=>r.taskId===taskId)!;
    const index=()=>buildKnowledgeIndex(library,[s]).find(r=>r.taskId===taskId&&r.kind==='task')!;
    const chat=()=>projectSources({projects:[s],library,zone:'Asia/Shanghai',today:'2026-01-01'})
      .find(r=>r.kind==='task'&&r.target?.page==='projects'&&r.target.taskId===taskId)!;
    const brief=()=>savedTaskBriefInput(target.key,s,library.notes)!;
    const projectBrief=()=>savedProjectBriefInput(s,library.notes);
    const summary=buildSummaryInput(s);
    const branches=buildProjectBranches(s),branch=branches.find(b=>b.taskId===taskId&&!b.itemId)!;
    const ask=()=>branchAnswer('查看验收标准',branchFacts(s,branches,branch,library.notes));
    assert(ask().includes(marker)&&ask().includes('一分钟现场陈述'));
    const report=structuredClone(s);
    report.project.outcomeNoteTemplate='research';
    const submitted=applyCollaboration(report,{type:'submit',taskId,projectId,
      expectedVersion:report.collaboration!.tasks[taskId].version,idempotencyKey:'demo-delivery',
      payload:{title:'资料已送审',body:'旧稿有四处位置。'}},{kind:'human'});
    assert(submitted.ok,submitted.message);
    const guide=()=>outcomeGuideSources(report,library);
    const input=guide(),sourceRow=input.sources.find(r=>'taskId' in r && r.taskId===taskId)!;
    assert.equal(sourceRow.body,'旧稿有四处位置。');
    assert(sourceRow.currentRequirements?.includes(marker));
    assert(JSON.stringify(outcomeGuideRequest(report.project,input)).includes(marker));
    const draft=readOutcomeGuide({title:'待核对',body:'存在分歧。',sourceIds:[sourceRow.id]},'check',input);
    assert(!('currentRequirements' in draft.sources[0]));
    const clone=structuredClone(s);
    const job=requestTaskTitleIn(clone,taskId);
    assert(job.ok,job.message);
    const naming=clone.intelligence!.jobs[job.jobId!].input as TaskTitleInput;
    assert(beginIntelligenceJob(clone,job.jobId!,clone.agents[0].id).ok);
    for(const [name,value] of Object.entries({
      comparison:readTaskRequirements(s,library,taskId),priority:taskPriorityContext(s,taskId).requirements,
      management:target.evidence,quickBrief:brief().rows,projectBrief:projectBrief().rows,
      discussion:discussionScopeBrief(s,asTask,'root'),writing:savedProjectDiscussion(s,library.notes,undefined,{query:question,noteId:'writing-source'}).writingTasks?.[taskId],
      results:buildProjectMemory(s).entries.find(e=>e.key===taskId)?.requirements,detail:renderTaskMemoryDetail(s,taskId),
      ledger:row.readableCriteria,knowledge:index()?.text,chat:chat()?.body,recall:taskMaterialQuery(s,taskId).text,
      summary:summary.ledger.find(r=>r.key===taskId),naming,
    })){
      const text=JSON.stringify(value)??'';
      for(const expected of [marker,'供电检查','演示区','装车前'])assert(text.includes(expected),name+' missing '+expected+' '+text.slice(0,160));
      if(name!=='ledger')for(const expected of ['一分钟现场陈述','场地分区','演示用简稿'])assert(text.includes(expected),name+' missing '+expected);
      assert.doesNotMatch(text,stale,name);
    }
    assert(!target.evidence.accepted);
    assert(!JSON.stringify(summary.facts).includes(marker),'a requirement is not a completed fact');
    assert(!discussionScopeBrief(s,{...asTask,scope:'project'},'root').includes(marker));
    assert(renderLedgerTable(table).includes(marker));
    assert(JSON.stringify(exportLedgerView(table)).includes(marker));
    assert(queryTaskMemory(s,{projectId,query:marker}).items.some(r=>r.key===taskId));
    assert.equal(queryTaskMemory(s,{projectId:'other',query:marker}).total,0);
    assert(searchKnowledge([index()],marker).length);
    assert.equal(JSON.stringify(s),before,'no reader may rewrite a project or spec');

    // A note revision can arrive while the project snapshot is still cached.
    const oldTaskKey=brief().revision,oldProjectKey=projectBrief().evidenceKey;
    card.detail='Revised865 '+'仅登记展具。'.repeat(210)+'尾部最后期限';
    card.version++;
    assert.notEqual(input.sourceKey,guide().sourceKey);
    for(const text of [ask(),index().text,chat().body,JSON.stringify(brief().rows),JSON.stringify(projectBrief().rows)]){
      assert(text.includes('Revised865')&&text.includes('尾部最后期限'));
      assert(!text.includes(marker));
    }
    assert.notEqual(brief().revision,oldTaskKey);
    assert.notEqual(projectBrief().evidenceKey,oldProjectKey);
    assert.notEqual(taskMemoryIndexIdentity(snapshot()),taskMemoryIndexIdentity(s));
    const midTaskKey=brief().revision,midProjectKey=projectBrief().evidenceKey,midGuideKey=guide().sourceKey;
    // No ledger event is necessary for editing a saved note. Cached and
    // in-flight summaries must independently notice this change.
    const during=snapshot(),agent=during.agents[0].id;
    const generated={overview:'待核对',completed:[],current:[],issues:[],nextActions:[]};
    const first=requestSummaryIn(during);
    assert(first.ok&&first.jobId);
    assert(beginIntelligenceJob(during,first.jobId,agent).ok);
    const after=structuredClone(during);
    assert(finishSummaryJob(after,first.jobId,generated).ok);
    assert(latestSummaryForContext(after));
    assert(requestSummaryIn(after).replayed);
    card.detail=card.detail.slice(0,600)+'只修改中间'+card.detail.slice(600);
    assert.notEqual(brief().revision,midTaskKey);
    assert.notEqual(projectBrief().evidenceKey,midProjectKey);
    assert.notEqual(guide().sourceKey,midGuideKey);
    for(const draft of [clone,after,during])draft.project.notebookMemory=snapshot().project.notebookMemory;
    assert(finishTaskTitleJob(clone,job.jobId!,{title:'过期标题'}).stale);
    assert.notEqual(clone.tasks[taskId].title,'过期标题');
    assert(!latestSummaryForContext(after));
    assert(requestSummaryIn(after).jobId);
    const outdated=finishSummaryJob(during,first.jobId,generated);
    assert(outdated.stale&&outdated.jobId);
    assert(!latestSummaryForContext(during));
    assert(beginIntelligenceJob(during,outdated.jobId,agent).ok);
    assert(finishSummaryJob(during,outdated.jobId,generated).ok);
    assert(latestSummaryForContext(during)?.ledger.some(r=>r.currentRequirements?.includes('只修改中间')));
    card.detail='仅本机 本机私稿';
    card.summary='password: private-token';
    for(const text of [index().text,chat().body,JSON.stringify(readTaskRequirements(s,library,taskId))])assert.doesNotMatch(text,stale);
    card.detail=detail;
    fields.plan.text=fields.deliverable.text=fields.background.text='';
    const cleared=readTaskRequirements(s,library,taskId)!;
    assert.deepEqual([cleared.background,cleared.plan,cleared.deliverable],['','','']);
    assert.doesNotMatch(chat().body,stale);
    library.deletedNoteIds=[id];
    assert(!index().text.includes(marker)&&!chat().body.includes(marker));
    assert(!readTaskRequirements(s,library,taskId)?.criterionNotes);
    delete library.deletedNoteIds;
    note.archivedAt='2026-01-01';
    assert(!index().text.includes(marker));
    delete note.archivedAt;
    delete note.projectCriteriaCards![key];
    assert(!index().text.includes(marker));
    assert(!taskRequirementsReader(s,[])(taskId)?.criterionNotes);
    assert(!taskRequirementsReader(s)(taskId,'missing'));
    assert(!taskRequirementsReader(s)('unknown'));
    assert(!submissionRequirements(s,{key:taskId,runId:'missing',specRevision:1}));
    assert(!submissionRequirements(s,{key:taskId,specRevision:1}));
    assert(JSON.stringify(projectDispatchRecords(s,taskId)).includes(marker));
    formal.reason=criteriaEditReason;formal.criteria=[];
    assert(!taskRequirementsReader(s)(taskId)?.criterionNotes);
    assert(!taskMaterialQuery(s,taskId).text.includes(marker));
    assert(!renderTaskMemoryDetail(s,taskId).includes(marker));
    assert(!JSON.stringify(taskPriorityContext(s,taskId).requirements).includes(marker));
    note.projectCriteriaCards![key]=card;
    const ledger=s.collaboration!;
    ledger.specs.push({...formal,id:'reassigned',revision:formal.revision+1,reason:'调整子项目任务与负责人'});
    ledger.tasks[taskId].specRevision++;
    assert.deepEqual(taskRequirementsReader(s,library.notes)(taskId)?.criteria,[]);
    assert(!ask().includes(marker));
    assert(!JSON.stringify(savedProjectDiscussion(s,library.notes,undefined,{query:question,noteId:'writing-source'}).writingTasks??{}).includes(marker));
    delete note.projectCriteriaCards![key];

    // A reply alone cannot satisfy checks written outside the creation brief.
    const start=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
    assert(start.ok,start.message);
    driver.reply(0,'已回复');
    driver.emit('run-1',{status:'paused',stoppedConfirmed:true,reviewWaitInterrupted:true});
    await api.flushRuntime();
    const pending=await read(),reply=currentRelayReply(pending,taskId)!;
    assert(reply&&canCompleteReply(pending,taskId,reply));
    fields.plan.text='开场时按清单核实';
    const revised=previewProjectMemory(pending,[pending],library.notes);
    assert.equal(canCompleteReply(revised,taskId,currentRelayReply(revised,taskId)!),false);
  }finally{api.dispose()}
}
run().then(()=>console.log('Current requirements stay scoped across recall, comparison, briefs, ledger, assessment and review.'))
  .catch(error=>{console.error(error);process.exitCode=1});
