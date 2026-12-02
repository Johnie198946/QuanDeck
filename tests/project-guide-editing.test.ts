import assert from 'node:assert/strict';
import { emptyKnowledge, KNOWLEDGE_STORAGE_KEY, parseKnowledge } from '../src/data/knowledgeNotes';
import { createEmptySnapshot } from '../src/data/projectStorage';
import type { IntegrationVersion } from '../src/data/resultIntegration';
import { chapterView, cropRect, guideChapterKey, guideSourceHash, saveGuideChapter, saveGuideCover } from '../ui/workbench/projectGuideEdits';
import { projectGuideData, projectGuideSummary } from '../ui/workbench/projectSpaceGuideData';
import { analysisNoteId } from '../ui/workbench/projectAnalysisNotes';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'window',{value:new EventTarget(),configurable:true});
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)},configurable:true});
const project={id:'p1',name:'旅行'}, second={id:'p2',name:'展览'};
const library=()=>parseKnowledge(storage.get(KNOWLEDGE_STORAGE_KEY)??null);
const owner=(id:string)=>library().notes.find(row=>row.id===analysisNoteId(id));
const at='2026-11-01T09:00:00Z';
const snap=createEmptySnapshot(project);
const version:IntegrationVersion={bundleId:'bundle',id:'v1',version:1,at,revisionId:'first',reviewNote:'通过',title:'旅行',hash:'one',sourcePins:[],
  sections:[{id:'intro',title:'路线',body:'原始路线',sourceIds:[]}]};
const next={...version,id:'v2',version:2,revisionId:'second',hash:'two',parentVersionId:'v1'};
snap.integration={schema:1,sequence:2,bundles:{bundle:{id:'bundle',title:'旅行',version:2,publishedVersionId:'v2',createdAt:at}},
  drafts:{},events:[],revisions:[],receipts:{},versions:[version,next]};
const sourceSnapshot=JSON.stringify(snap.integration);
async function verify() {
  storage.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify(emptyKnowledge()));
  const {chapters,publications}=projectGuideData(snap);
  assert.deepEqual(publications.map(row=>row.id),['v2','v1']);
  const chapter=chapters[0],key=guideChapterKey('v2',chapter.id);
  const draft={title:'散步笔记',text:'走到河边',sourceHash:guideSourceHash(chapter)};
  await saveGuideChapter(project,key,undefined,draft);
  const edit=chapterView(owner(project.id),'v2',chapter);
  assert.equal(edit.title,draft.title);
  assert.equal(chapterView(owner(project.id),'v1',chapter).title,'路线');
  assert.equal(chapterView(owner(second.id),'v2',chapter).title,'路线');
  assert.equal(chapterView(owner(project.id),'v2',{...chapter,text:'上游原件替换'}).title,'路线');
  assert.equal(projectGuideSummary(snap,owner(project.id)).excerpt,'走到河边');
  assert.equal(projectGuideSummary(snap,owner(project.id)).firstChapter,draft.title);
  await assert.rejects(saveGuideChapter(project,key,undefined,draft),/其他窗口/);
  await saveGuideChapter(second,key,undefined,{...draft,title:'另一项目'});
  assert.equal(chapterView(owner(second.id),'v2',chapter).title,'另一项目');
  const rect=cropRect(2000,1000,{x:1,y:0,zoom:2});
  assert.deepEqual([rect.x,rect.y,rect.w],[1000,0,1000]);assert.equal(rect.w/rect.h,2.4);
  await saveGuideCover(project,undefined,{albumId:'mist-2'},{x:1,y:.5,zoom:2},'data:image/webp;base64,fixture');
  const saved=owner(project.id)!;
  assert.equal(saved.projectGuideCover?.coverId,saved.coverId);
  assert.equal(library().coverImages![saved.coverId!],'data:image/webp;base64,fixture');
  await assert.rejects(saveGuideCover(project,undefined,{albumId:'mist-3'},{x:.5,y:.5,zoom:1},'unused'),/其他窗口/);
  assert.equal(owner(second.id)?.coverId,undefined);
  assert.equal(JSON.stringify(snap.integration),sourceSnapshot);
  console.log('Guide chapter edits, versions and cover isolation passed.');
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
