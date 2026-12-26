import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {outcomeFileKey,outcomeGuideSources} from '../src/data/outcomeGuide';
import {getProjectSpaceCollection} from '../src/data/projections/projectSpaceCollection';
import type {KnowledgeLibrary} from '../src/data/knowledgeNotes';
import {collectionFile,isTripMaterial} from '../ui/workbench/projectSpaceCollectionData';

const project=createEmptySnapshot({id:'originals',name:'周会',outcomeNoteTemplate:'briefing'});
const {id}=project.project;
const original={id:'alpha',name:'需求.html',type:'text/html',size:12,sha256:'a'.repeat(64)};
project.project.attachments=[original];
const library:KnowledgeLibrary={schema:1,decisions:[],notes:[]};
const [item]=getProjectSpaceCollection(library,id,project);
assert.equal(item.id,'attachment:alpha');
assert.strictEqual(item.files![0],original);
assert.equal(isTripMaterial(item),false);
assert.deepEqual(collectionFile(id,item,original).owner,{kind:'project'});
assert.equal(getProjectSpaceCollection(library,'other',project).length,0);
const first=outcomeGuideSources(project,library);
assert.equal(first.sources.length,1);
assert.equal(first.sources[0].materialId,item.id);
assert.equal(first.confirmFiles,true);
assert.equal(first.hasText,false);
assert.deepEqual(first.fileKeys,[outcomeFileKey(id,original,false)]);
assert.equal(first.attachments[0].knowledge,false);
assert.equal(library.notes.length,0);
const changed=structuredClone(project);
changed.project.attachments![0].sha256='b'.repeat(64);
assert.notEqual(outcomeGuideSources(changed,library).sourceKey,first.sourceKey);
const at='2026-11-01T09:00:00Z';
library.notes.push({id:analysisNoteId(id),title:'资料',body:'',createdAt:at,updatedAt:at,revision:1,
  attachments:[],expansions:[],history:[],records:[{id:'record',title:'收藏的原件',body:'',origin:'project',createdAt:at,
    project:{id,name:'周会'},attachments:[{...original,id:'copy'}]}]});
const second=outcomeGuideSources(project,library);
assert.equal(second.attachments.length,1);
assert.equal(second.attachments[0].knowledge,true);
assert.deepEqual(second.fileKeys,first.fileKeys);
assert.equal(getProjectSpaceCollection(library,id,changed).length,2);
assert.equal(outcomeGuideSources(changed,library).attachments.length,2);
for(const template of ['research','notebook','briefing','management','travel'] as const){
  changed.project.outcomeNoteTemplate=template;
  const input=outcomeGuideSources(changed,library);
  assert.equal(input.fileKeys.length,template==='travel'?0:2);
  assert.equal(input.confirmFiles,template!=='travel');
}
console.log('Project attachments keep one verified original and one scoped file receipt across collections and reports.');
