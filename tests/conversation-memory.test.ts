import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {createStudio,editStudio,linkStudioProject} from '../src/data/studioStore';
import {readKnowledge} from '../src/data/knowledgeStore';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {conversationInputs,mergeConversations,projectConversations,selectConversations} from '../src/data/projections/conversationMemory';
import {indexDiscussionNotes,projectDiscussionRecords,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {requestWork} from '../src/data/workRequest';
import {writingDirectory} from '../src/data/projections/workWriting';
import type {StudioTurn} from '../src/data/travelStudio';
import {scopeKey} from '../src/data/workNote';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>storage.get(k)??null,
  setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
let seq=0;
function turn(question:string,answer='建议复核版本',extra:Partial<StudioTurn>={}):StudioTurn{
  const at=new Date(Date.UTC(2032,0,1,1,seq++)).toISOString(),id='turn-'+seq;
  return {at,id,mode:'note',question,memoryScope:'',
    result:{at,shape:{answer},raw:'private-output'} as StudioTurn['result'],...extra};
}

(async()=>{
  const api=new LocalWorkdeckDataSource();
  const project=(await api.createProject({name:'展览一组'})).projectId!;
  const owner={project},membership={owner,refs:[]};
  // Project first. Only completed ordinary turns contribute.
  const start=await createStudio(blankNote(),'明年展览目标',false,false,undefined,[],undefined,membership);
  const note=await editStudio(start.id,(_,s)=>{
    const marker={memoryScope:scopeKey(owner)};
    s.turns.push(turn('项目目标是让展览巡回三座城市。','先确认预算',marker),
      turn('尚未完成','不能带出',{...marker,stopped:true}),
      turn('仅在本机处理这个问题','不能带出',marker),
      turn('请查看附件','不能带出',{...marker,imageCount:1}),
      turn('设置密码：abc123xyz','不能带出',marker),
      turn('浏览其他项目','不能带出',{...marker,workspace:{localOnly:true}}),
      turn('只发原话','不能带出',{...marker,direct:true,memoryOmitted:true}),
      turn('研究选段','不能带出',{...marker,work:{refs:['other'],action:'talk'}}));
  });
  const current=async()=>(await readKnowledge()).notes;
  const one=projectConversations(project,await current());
  assert.equal(conversationInputs(note.studio!,owner).length,1);
  assert.equal(one.length,1);
  assert.equal(one[0].noteId,note.id);
  assert.equal(one[0].suggestion,'先确认预算');
  // Personal first, then create and attach. Legacy direct fallback is an ordinary chat here.
  let recent=await createStudio(blankNote(),'另开一轮',false);
  recent=await editStudio(recent.id,(_,s)=>{
    s.turns.push(turn('演示定在周二。','建议准备海报',{direct:true}),turn('演示定在周二。','建议准备海报'),
      turn('演示改到周三。','可以尝试两场'),turn('预算是多少？','尚未核实'),
      turn('失败轮次','不能带出',{error:'本轮已失败'}));
  });
  assert.equal(projectConversations(project,await current()).length,1);
  const second=(await api.createProject({name:'展览二组'})).projectId!;
  assert.equal(conversationInputs(recent.studio!,{project:second}).length,4);
  assert.equal(conversationInputs(note.studio!,{project:second}).length,0);
  assert.equal(conversationInputs(recent.studio!).length,0);
  const later=await linkStudioProject(recent,{owner:{project:second},refs:[]});
  const scope=projectConversations(second,await current());
  assert.equal(scope.length,3);
  assert.equal(conversationInputs(later.studio!).length,4);
  assert.equal(scope.filter(r=>r.review).length,2);
  assert.ok(scope.every(r=>r.noteId===later.id));
  // Existing project. Re-linking neither duplicates history nor rewrites confirmed facts.
  let plain=await createStudio(blankNote(),'场地选择',false);
  plain=await editStudio(plain.id,(_,s)=>s.turns.push(turn('场地需要容纳 300 人','请核对 /Users/test/private.key')));
  const filed=await linkStudioProject(plain,membership);
  await linkStudioProject(filed,membership);
  const task=(await api.createTaskWithAttachments('场地和消防核验',[],project)).taskId!;
  const snapshot=await api.getProjectSnapshot(project);
  const before=structuredClone(snapshot.collaboration?.decisions);
  const notes = await current();
  const individual = projectDiscussionRecords(project,notes,snapshot);
  const batch = projectDiscussionRecords(project,indexDiscussionNotes(notes),snapshot);
  assert.deepEqual(batch,individual,'batch and individual projections keep the same conversation scope');
  snapshot.project.notebookMemory=batch;
  const memory=savedProjectDiscussion(snapshot,await current());
  assert.deepEqual(snapshot.collaboration?.decisions,before);
  assert.equal(memory.ledger.notebook.conversations?.length,2);
  assert.ok(memory.sourceNoteIds.includes(filed.id));
  const relay=JSON.stringify(projectDispatchRecords(snapshot,task).ledger.notebook);
  assert.match(relay,/场地需要容纳 300 人/);assert.match(relay,/巡回三座城市/);
  assert.doesNotMatch(relay,/private-output|private.key|不能带出|两场|新项目机密/);
  // Reassign, detach and reattach. Previous scopes must never migrate.
  const moved=await linkStudioProject(filed,{owner:{project:second},refs:[]});
  assert.equal(projectConversations(project,await current()).length,1);
  assert.ok(!projectConversations(second,await current()).some(r=>r.noteId===filed.id));
  const dir=writingDirectory(await api.listProjects(),[]);
  assert.doesNotMatch(requestWork(moved,dir,'继续').context,/容纳 300 人/);
  const personal=await linkStudioProject(moved,{refs:[]});
  assert.equal(conversationInputs(personal.studio!,{project:second}).length,0);
  assert.equal(conversationInputs(personal.studio!,owner).length,1);
  await linkStudioProject(personal,{owner:{project:second},refs:[]});
  assert.ok(!projectConversations(second,await current()).some(r=>r.noteId===filed.id));
  assert.equal(projectConversations(project,[{...note,archivedAt:new Date().toISOString()}]).length,0);
  assert.equal(projectConversations(project,[]).length,0);
  const draft=await createStudio(blankNote(),'并发关联',false);
  const preview=await editStudio(draft.id,(_,s)=>s.turns.push(turn('轮椅入口在北面')));
  const changed=await editStudio(draft.id,(_,s)=>s.turns[0].question='轮椅入口在东面');
  await assert.rejects(linkStudioProject(preview,membership),/会话内容或归属已变化/);
  await assert.rejects(linkStudioProject(changed,membership,preview.studio),/会话内容或归属已变化/);
  assert.ok(!projectConversations(project,await current()).some(r=>r.noteId===draft.id));
  const all=Array.from({length:70},(_,i)=>({noteId:'a',turnId:'r'+i,at:String(1000+i),
    request:i===0?'巡回展览的场地预算需要单独核实':'例会记录 '+i}));
  const compressed=selectConversations(mergeConversations(all),{query:'巡回展览的场地预算'});
  assert.equal(compressed.length,12);
  assert.ok(compressed.some(r=>r.turnId==='r0'));
  assert.ok(compressed.some(r=>r.turnId==='r69'));
  const long=await editStudio(note.id,(_,s)=>{
    for(let i=0;i<72;i++)s.turns.push(turn('最新要求必须保留样品 '+String.fromCodePoint(0x5000+i),'另一个建议',{memoryScope:scopeKey(owner)}));
  });
  const stored=projectDiscussionRecords(project,[long],snapshot);
  assert.equal(stored.conversations?.length,48);
  assert.ok(!stored.conversations?.some(r=>r.request.includes('巡回三座城市')));
  const recalled=savedProjectDiscussion(snapshot,[long],undefined,{query:'展览巡回三座城市'});
  assert.equal(recalled.ledger.notebook.conversations?.length,12);
  assert.ok(recalled.ledger.notebook.conversations?.some(r=>r.request.includes('巡回三座城市')));
  const different=await linkStudioProject(long,{owner:{project:second},refs:[]});
  assert.equal(savedProjectDiscussion(snapshot,[different],undefined,{query:'展览巡回三座城市'}).ledger.notebook.conversations,undefined);
  assert.equal(projectConversations(second,[different],undefined,{query:'展览巡回三座城市'}).length,0);
  const named=mergeConversations(['设计负责人是林青','设计负责人改为周然','场地负责人是林青','设计负责人是谁？']
    .map((request,i)=>({...all[i],request})));
  assert.deepEqual(named.filter(r=>r.review).map(r=>r.request),['设计负责人改为周然','设计负责人是林青']);
  const equivalent=mergeConversations(['设计负责人是林青','设计负责人：林青','演示定在周二','演示安排在周二']
    .map((request,i)=>({...all[i],request})));
  assert.ok(equivalent.every(r=>!r.review));
  const foreign={...all[0],sub:'other'};
  assert.deepEqual(selectConversations([foreign],{sub:'own'}),[]);
  console.log('Conversation memory lifecycle and task relay passed');
})().catch(error=>{console.error(error);process.exitCode=1});
