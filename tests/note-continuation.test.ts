import assert from 'node:assert/strict';
import {checkNoteContinuation,failedNoteTurn} from '../src/data/noteContinuation';
import {requestWork} from '../src/data/workRequest';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import type {Studio,StudioTurn,StudioShape} from '../src/data/travelStudio';
import {scopeKey} from '../src/data/workNote';

const at='2026-12-20T10:00:00Z';
const ids=Array.from({length:15},(_,i)=>'image-'+i);
const owner={project:'selected',sub:'current'};
const scope=scopeKey(owner);
const fail:StudioTurn={id:'source',question:'请对照这组图，整理下一阶段的设计',mode:'note',at,memoryScope:scope,
  work:{action:'talk',owner:scope,refs:[]},media:{imageIds:ids,photoBrief:'notes'},
  error:'读取 Codex 模型列表超时，请检查所选程序及网络连接。本次内容尚未发送，原文已保留。'};
const clarify:StudioTurn={id:'legacy',question:'继续',mode:'note',at,memoryScope:scope,
  work:fail.work,result:{mode:'note',revision:1,noteId:'n',requestId:'legacy',at,stats:[],sourceIds:[],raw:'',
  shape:{answer:'你想继续哪项任务？',sources:[]} as unknown as StudioShape,clarification:true}};
const studio=(...turns:StudioTurn[]):Studio=>({kind:'note',seed:'设计',turns,work:{owner,refs:[]},favorites:[],clips:[]});
const resume=(s:Studio,q='继续')=>failedNoteTurn(s,q);
for(const command of ['继续','请继续。','继续上次的任务','接着说','重试','重新发送','请继续分析！','继续研究','麻烦帮我继续上面的分析','再试一下','继续梳理','continue','Retry']){
  assert.equal(resume(studio(fail),command),fail,command);
  assert.equal(resume(studio(fail,clarify),command),fail,command);
}
for(const command of ['','仅本机 继续','继续研究另一个项目','继续，要换材料','不要继续','继续去日本','先别重试','继续那本书','确认','同意','继续执行命令']){
  assert.equal(resume(studio(fail),command),undefined,command);
}
assert.equal(resume(studio()),undefined);
assert.equal(resume({...studio(fail),kind:'travel'}),undefined);
assert.equal(resume(studio(fail,clarify,{...clarify,id:'again'})),fail);
assert.equal(resume(studio(fail,{...clarify,question:'看看新材料'})),undefined);
for(const answer of ['刚才谈到架构，具体想继续哪项任务？','已整理出 3 个阶段。','继续哪项任务？下面是备选项。']){
  const latest={...clarify,result:{...clarify.result!,shape:{...clarify.result!.shape,answer}}};
  assert.equal(resume(studio(fail,latest)),undefined);
}
for(const change of [{error:undefined},{stopped:true},{dismissed:true},{memoryOmitted:true},{memoryScope:''},
  {memoryScope:scopeKey({project:'selected',sub:'other'})},{work:{...fail.work!,refs:['removed']}},
  {work:{...fail.work!,owner:'previous'}},{question:'仅本机 整理资料'},{question:'password=synthetic-example'},
  {workspace:{localOnly:true}},{impact:{}},{channel:'travel'},{candidates:clarify.result},{imageCount:2},
  {result:clarify.result},{originalId:'source'},{dialogue:true}] as Partial<StudioTurn>[]){
  assert.equal(resume(studio(fail,{...fail,id:'second',...change})),undefined,JSON.stringify(change));
}
const direct:StudioTurn={...fail,media:undefined,work:undefined,direct:true,memoryOmitted:true};
assert.equal(resume(studio(direct)),direct);
assert.equal(resume(studio({...direct,timing:{acceptedMs:0,receivedMs:1200}})),undefined);
assert.equal(resume(studio({...direct,error:'受理结果未知'})),undefined);
const continued:StudioTurn={...fail,id:'new',error:undefined,continuation:{turnId:fail.id,text:'继续'}};
const saved=studio(fail,clarify,continued);
assert.doesNotThrow(()=>checkNoteContinuation(saved,continued));
assert.equal(resume(saved),undefined);
const request={requestId:continued.id,noteId:'n',revision:1,question:continued.question,mode:continued.mode,imageIds:ids};
assert.doesNotThrow(()=>checkNoteContinuation(saved,continued,request));
for(const changed of [{question:'继续'},{imageIds:[...ids].reverse()},{imageIds:[]},{direct:true},{requestId:'old'}]){
  assert.throws(()=>checkNoteContinuation(saved,continued,{...request,...changed}),/已保存/);
}
for(const changed of [{stopped:true},{dismissed:true},{error:'已结束'},{result:clarify.result}]){
  const done={...continued,...changed};
  assert.throws(()=>checkNoteContinuation(studio(fail,done),done),/原提问/);
}
for(const changed of [{question:'替代问题'},{direct:true},{memoryScope:'other'},{channel:'research'},
  {media:{...fail.media,imageIds:[...ids].reverse()}},{continuation:{turnId:'wrong',text:'继续'}}] as Partial<StudioTurn>[]){
  const next={...continued,...changed};
  assert.throws(()=>checkNoteContinuation(studio(fail,clarify,next),next),/原提问/);
}
assert.throws(()=>checkNoteContinuation(studio(fail,continued,clarify),continued),/原提问/);
const routing:StudioTurn={...fail,work:undefined,media:undefined,mode:'ideas',interpret:{scope:'note'}};
const routed:StudioTurn={...continued,work:undefined,media:undefined,channel:'research',resolved:true};
assert.doesNotThrow(()=>checkNoteContinuation(studio(routing,routed),routed));
const original={...fail,work:undefined,memoryScope:''};
const other={...clarify,work:undefined,memoryScope:''};
const note:KnowledgeNote={id:'n',title:'样例',body:'说明',createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],
  attachments:[],studio:{...studio(original,other),work:{refs:[]}}};
assert.ok(!requestWork(note,{tasks:[],projects:[]},original.question,'talk').context.includes('哪项任务'));
console.log('PASS failed note continuation, legacy clarification, immutable media order and conversation scope');
