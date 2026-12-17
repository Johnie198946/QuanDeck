import assert from 'node:assert/strict';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { emptyKnowledge, parseKnowledge, type KnowledgeNote } from '../src/data/knowledgeNotes';
import { cachedMaterialInsight, materialCacheKey, materialFingerprint } from '../src/data/materialInsight';
import { getProjectSpaceCollection } from '../ui/workbench/projectSpaceCollectionData';
import { collectionTaskReference, compactTaskExcerpt, readTaskBriefFields } from '../src/data/taskBriefFields';
import { projectMaterialUsage } from '../ui/workbench/projectMaterialUsage';

const at='2026-01-01T09:00:00Z';
const snapshot=createEmptySnapshot({id:'trip',name:'项目'});
const first='雨天走有盖步道',second='周末开门时间有变化';
const source:KnowledgeNote={id:'notebook',title:'路线',body:[first,second].join('\n'),revision:1,createdAt:at,updatedAt:at,
  attachments:[],expansions:[],history:[],projectQuotes:[first,second].map((text,lineIndex)=>({id:'q'+lineIndex,text,lineIndex,at,projectId:'trip'}))};
const library=emptyKnowledge();
library.notes.push(source,{...source,id:'reader',title:'分区计划',body:'我的计划',projectQuotes:[],
  expansions:[{id:'a',at,question:'路线？',answer:'参考步道',selection:{quote:'计划',offset:1,before:'我',after:''},sourceIds:[],
    memoryRefs:[{kind:'passage',noteId:source.id,revision:1,start:0,end:first.length}]}]});
snapshot.tasks.walk={id:'walk',title:'步行路线',sessionIds:[],completion:null,manualLock:false,createdAt:at,
  inputs:[{id:'in',at,text:'来自笔记\n'+first,noteSource:{noteId:source.id,lineIndex:0}}]};
const items=getProjectSpaceCollection(library,'trip',snapshot);
const selected=items.find(i=>i.quoteId==='q0')!,other=items.find(i=>i.quoteId==='q1')!;
assert.deepEqual(projectMaterialUsage(selected,snapshot,library).map(x=>x.id),['walk','reader']);
assert.deepEqual(projectMaterialUsage(other,snapshot,library),[]);
snapshot.tasks.walk.inputs![0].noteSource!.lineIndex=1;
assert.deepEqual(projectMaterialUsage(selected,snapshot,library).map(x=>x.id),['reader']);

// A task created from a saved item has a traceable excerpt, even when
// another saved item has exactly the same title and text.
const ref=collectionTaskReference('trip',selected);
const brief=readTaskBriefFields({background:ref.background+'\n补充要求',plan:'',deliverable:'',criteria:[],collectionFingerprint:ref.fingerprint});
snapshot.tasks.filed={...snapshot.tasks.walk,id:'filed',inputs:[],brief};
const taskCitations=()=>projectMaterialUsage(selected,snapshot,library).filter(x=>x.id==='filed');
assert.deepEqual(taskCitations().map(x=>x.detail),['任务背景']);
assert.equal(projectMaterialUsage({...selected,id:'different'},snapshot,library).some(x=>x.id==='filed'),false);
assert.notEqual(ref.fingerprint,collectionTaskReference('different',selected).fingerprint);
brief.collectionFingerprint=ref.previous.fingerprint;
assert.deepEqual(taskCitations().map(x=>x.detail),['任务背景']);
brief.background='只保留自己的说明';
assert.deepEqual(taskCitations(),[]);
const attachment=collectionTaskReference('trip',{...selected,text:'![原图](attachment:private-id)'+ '文'.repeat(6200)});
assert.doesNotMatch(attachment.background,/private-id/);
assert.ok(attachment.background.length<6000 && attachment.background.includes('节选'));
const longItem={...selected,text:'跨部门的交付说明'.repeat(850)};
const longRef=collectionTaskReference('trip',longItem);
brief.materialRefs=[longRef.fingerprint];
brief.background=[compactTaskExcerpt(longRef.background),ref.background].join('\n\n');
const longUses=()=>projectMaterialUsage(longItem,snapshot,library).filter(entry=>entry.id==='filed');
assert.deepEqual(longUses().map(x=>x.detail),['任务背景']);
assert.equal(projectMaterialUsage({...longItem,text:longItem.text+'新版本'},snapshot,library).some(x=>x.id==='filed'),false);
brief.background='已移除原来的节选';
assert.deepEqual(longUses(),[]);
delete snapshot.tasks.filed;

snapshot.orchestrations={walk:{taskId:'walk',label:'路线',startedAt:at,syncedAt:at,coordinationTokens:null,
  phases:[],executors:{},attempts:{},itemOrder:['step'],capabilities:{subAgents:false,steps:true,tokens:false,permissionEvents:false},
  items:{step:{id:'step',rootTaskId:'walk',parentTaskId:'walk',title:'步道实勘',phase:'准备',dependsOnTaskIds:[],status:'queued',attemptIds:[],
    inputs:[{id:'sub-input',at,text:first,noteSource:{noteId:source.id,lineIndex:0}}]}}}};
assert.deepEqual(projectMaterialUsage(selected,snapshot,library).filter(row=>row.kind==='task').map(row=>[row.id,row.itemId,row.title]),[['walk','step','步道实勘']]);

const fingerprint=materialFingerprint('trip',selected);
source.materialInsights={[materialCacheKey('trip',selected.id)]:{at,fingerprint,agentKey:'fixture',provider:'测试',category:'路线',
  points:[{text:first,quote:first,source:'正文'}],uses:['安排行程'],coverage:[]}};
assert.equal(cachedMaterialInsight(parseKnowledge(JSON.stringify(library)),'trip',selected)?.category,'路线');
assert.equal(cachedMaterialInsight(library,'other',selected),undefined);
assert.equal(cachedMaterialInsight(library,'trip',{...selected,text:'已改过的路线'}),undefined);
assert.notEqual(materialFingerprint('trip',{...selected,files:[{id:'f',name:'a.txt',size:2,type:'text/plain'}]}),fingerprint);
source.archivedAt=at;
assert.equal(cachedMaterialInsight(library,'trip',selected),undefined);
console.log('Project material usage and persisted insight regressions passed.');
