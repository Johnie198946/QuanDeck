import assert from 'node:assert/strict';
import {briefingSections} from '../src/data/leadershipBriefing';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {outcomeGuideSources,readOutcomeGuide} from '../src/data/outcomeGuide';
import {applyCollaboration} from '../src/data/collaboration';
import type {KnowledgeLibrary} from '../src/data/knowledgeNotes';

const project=createEmptySnapshot({id:'outcome',name:'研究计划',outcomeNoteTemplate:'research'});
const other=createEmptySnapshot({id:'other',name:'其他项目'});
const task=applyCollaboration(project,{projectId:project.project.id,idempotencyKey:'task',type:'create_task',
  payload:{title:'核对地点',goal:'核对开放时间',owner:'me'}},{kind:'human'});
assert.ok(task.ok && task.resourceId);
const submitted=applyCollaboration(project,{projectId:project.project.id,taskId:task.resourceId!,
  expectedVersion:project.collaboration!.tasks[task.resourceId!].version,idempotencyKey:'submit',type:'submit',
  payload:{title:'地点回执',body:'开放时间需要二次确认。'}},{kind:'human'});
assert.ok(submitted.ok,submitted.message);

const at='2026-12-10T10:00:00Z';
const library:KnowledgeLibrary={schema:1,decisions:[],notes:[{
  id:'notes',title:'背景摘录',body:'周末先核对场地。',revision:1,createdAt:at,updatedAt:at,history:[],attachments:[],expansions:[],
  projectQuotes:[
    {id:'quote',projectId:project.project.id,text:'周末先核对场地。',lineIndex:0,at},
    {id:'separate',projectId:other.project.id,text:'另一个项目的资料。',lineIndex:0,at},
  ],
}]};
const input=outcomeGuideSources(project,library);
assert.equal(input.template,'research');
assert.equal(input.sources.length,2);
assert.match(input.sources[0].body,/周末/);
assert.equal('taskId' in input.sources[1] && input.sources[1].taskId,task.resourceId);
assert.equal(input.sources[1].status,'待核对');
const result=readOutcomeGuide({title:'场地研究',body:'先核实开放时间。 [S1] [S2]',sourceIds:['S1','S2']},'draft',input);
assert.deepEqual(result.sources.map(({id,status})=>[id,status]),[['S1','收藏资料'],['S2','待核对']]);
assert.equal(project.integration?.versions.length??0,0);
assert.throws(()=>readOutcomeGuide({title:'虚假出处',body:'正文',sourceIds:['S3']},'draft',input),/有效来源/);
console.log('Outcome draft uses scoped collection and pending task results while preserving acceptance and publication.');

const untitled=outcomeGuideSources({...project,project:{...project.project,outcomeNoteTemplate:undefined}},library);
assert.equal(untitled.fixedTemplate,undefined);
assert.throws(()=>readOutcomeGuide({template:'briefing',title:'进展汇报',body:'## 已取得成果',sourceIds:['S1']},'new',untitled),/六部分/);
const body=briefingSections.map(({title},i)=>'## 0'+(i+1)+' '+title+'\n\n测试内容 [S1]').join('\n\n');
assert.equal(readOutcomeGuide({template:'briefing',title:'进展汇报',body,sourceIds:['S1']},'new',untitled).template,'briefing');
const report={...project,project:{...project.project,name:'TokenOps 试点',outcomeNoteTemplate:'briefing' as const}};
const withOptions=structuredClone(library);
const defaultInput=outcomeGuideSources(report,withOptions);
assert.match(defaultInput.briefing!,/部门领导/);
withOptions.notes[0].id=analysisNoteId(project.project.id);
withOptions.notes[0].projectBriefing={revision:'1',audience:'executive',innovation:false};
const changedInput=outcomeGuideSources(report,withOptions);
assert.match(changedInput.briefing!,/公司高层/);
assert.notEqual(defaultInput.sourceKey,changedInput.sourceKey);
withOptions.notes[0].projectBriefing.presentation={name:'example.html',html:'PRIVATE_PRESENTATION'};
assert.equal(changedInput.sourceKey,outcomeGuideSources(report,withOptions).sourceKey);
assert.doesNotMatch(JSON.stringify(outcomeGuideSources(report,withOptions)),/PRIVATE_PRESENTATION/);
assert.equal(readOutcomeGuide({template:'notebook',title:'项目记录',body:'## 成果概览',sourceIds:['S1']},'new',untitled).template,'notebook');
assert.throws(()=>readOutcomeGuide({template:'travel',title:'类型冲突',body:'## 行程',sourceIds:['S1']},'new',input),/按格式/);

assert.equal(outcomeGuideSources(project,structuredClone(library)).sourceKey,input.sourceKey);
const changed=structuredClone(library);
changed.notes[0].projectQuotes![0].text+=' 新增来源信息。';
assert.notEqual(outcomeGuideSources(project,changed).sourceKey,input.sourceKey);
assert.equal(result.sourceKey,input.sourceKey);
