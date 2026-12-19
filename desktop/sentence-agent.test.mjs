import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeSentence,unpackCard} from './app/sentence-agent.mjs';
import {photoSubjects,cardImages} from './app/card-pictures.mjs';
const conn={tool:'codex',connectionId:'selected-fixture'};
const turn={requestId:randomUUID(),text:'把工作分成两个议题，最后留一道讨论题。'};
const card={title:'编辑室',label:'选题画布',parts:[{kind:'columns',rows:[['议题','时间']]}]};
const answer=(r,data)=>({requestId:r.requestId,projectId:r.projectId,connectionId:r.connectionId,tool:conn.tool,sourceSessionId:'fixture',toolPolicy:'agent-defaults',contextPolicy:'new-agent-session',output:{answer:typeof data==='string'?data:JSON.stringify(data)}});
const deps=(assist,more={})=>({connection:conn,assist,signal:new AbortController().signal,readCardDesign:c=>c?.title?c:undefined,readCardMedia:m=>m,...more});
const page='https://example.org/guide';
const subject={subject:'湖心公园',local:'Lake Park',area:'湖滨',kind:'景点',page};
const pics={url:'https://example.org/lake.jpg',page,caption:'湖景',subject:subject.subject};
test('uses the selected provider and real relay capabilities, binds a card reply to its own request',async()=>{
 const active=new AbortController(),approve=()=>false,stages=[];
 const result=await composeSentence(turn,deps((r,progress,opts)=>{
   assert.ok(r.prompt.includes(turn.text));
   assert.equal(r.connectionId,conn.connectionId);
   assert.equal(r.agentRelay,true);
   assert.equal(opts.signal,active.signal);
   assert.equal(opts.askAgentPermission,approve);
   return answer(r,{...card,provider:'wrong'});
 },{signal:active.signal,askAgentPermission:approve,progress:e=>stages.push(e.stage)}));
 assert.equal(result.provider,conn.tool);
 assert.equal(result.design.provider,conn.tool);
 assert.deepEqual(stages,['compose','checking']);
 await assert.rejects(composeSentence(turn,deps(r=>({...answer(r,card),requestId:randomUUID()}))));
 await assert.rejects(composeSentence(turn,deps(r=>({...answer(r,card),connectionId:'different'}))));
 await assert.rejects(composeSentence(turn,deps(null,{connection:undefined})),/默认 Agent/);
});
test('cancellation, overlimit and plain replies do not become a successful card',async()=>{
 const a=new AbortController();
 await assert.rejects(composeSentence(turn,deps(r=>{a.abort();return answer(r,card)},{signal:a.signal})));
 await assert.rejects(composeSentence({...turn,text:'x'.repeat(2401)},deps(()=>assert.fail())));
 const out=await composeSentence(turn,deps(r=>answer(r,'需要补充信息')));
 assert.equal(out.raw,'需要补充信息');
 assert.equal(out.design,undefined);
 assert.equal(unpackCard('<b>无数据</b>'),undefined);
 assert.deepEqual(unpackCard('```json\n'+JSON.stringify(card)+'\n```'),card);
});
test('revision text stays verbatim with the current card and prior edits',async()=>{
 const instruction='最后加两项待办';
 const out=await composeSentence({...turn,change:instruction,prior:card},deps(r=>{
   for(const t of [instruction,turn.text,'编辑室','选题画布'])assert.ok(r.prompt.includes(t));
   return answer(r,card);
 }));
 assert.equal(out.design.label,'选题画布');
});
test('a follow-up searches only unresolved public subjects, keeps the draft and checks its own receipt',async()=>{
 const calls=[],states=[];
 const result=await composeSentence(turn,deps(r=>{
   calls.push(r);
   if(calls.length===1)return answer(r,{...card,places:[subject]});
   assert.notEqual(r.requestId,calls[0].requestId);
   assert.ok(r.prompt.includes(subject.subject)&&!r.prompt.includes(turn.text));
   return answer(r,{places:[{...subject,photos:[pics]}]});
 },{probe:async()=>[true],progress:e=>states.push(e),
   images:async(items,{direct})=>({requested:[subject.subject],pictures:direct?items[0].photos:[]})}));
 assert.equal(calls.length,2);
 assert.equal(states.find(e=>e.stage==='images').draft.title,card.title);
 assert.equal(states.find(e=>e.stage==='supplement').count,1);
 assert.equal(result.media.pictures[0].url,pics.url);
 assert.equal(result.design.title,card.title);
});
test('public photos are bounded, scoped, deduplicated and display links need a successful decode',async()=>{
 const unsafe=[{...subject,page:'file:///etc/hosts',photos:[{url:'data:text/html,opaque'}]}];
 const shape=photoSubjects([...unsafe,...unsafe]);
 assert.equal(shape.places.length,1);
 assert.equal(shape.profiles[0].photos.length,0);
 const all=[{...subject,photos:[pics,pics,{...pics,url:'https://example.org/logo.png'}]}];
 const run=flag=>cardImages(all,{signal:new AbortController().signal,direct:true,probe:async links=>{
   assert.deepEqual(links,[[pics.url,pics.page]]);return [flag];
 }});
 assert.equal((await run(true)).pictures[0].display,true);
 assert.equal((await run(false)).pictures.length,0);
 assert.equal((await run(null)).pictures.length,0);
});
test('network or image validation failures leave text intact, picture-only jobs do not overwrite a card',async()=>{
 const deps1=deps(r=>answer(r,{...card,places:[subject]}),{images:async()=>{throw Error('offline')}});
 const reply=await composeSentence(turn,deps1);
 assert.equal(reply.design.title,card.title);
 assert.deepEqual(reply.media.requested,[subject.subject]);
 await assert.rejects(composeSentence({...turn,mode:'pictures'},deps1),/实景图/);
});
