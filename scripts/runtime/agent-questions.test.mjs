import test from 'node:test';
import assert from 'node:assert/strict';
import {createSystemAssistant} from './system-assistance.mjs';
import {providerQuestions,providerAnswer} from './agent-questions.mjs';

const questions=[{id:'pick',header:'选项',question:'怎么继续？',options:[{label:'方案一',description:'先看预览'},{label:'移除',isDestructive:true}]},
  {id:'name',question:'名称？',options:null}];
const answer={answers:{pick:{answers:['方案一']},name:{answers:['本次名称']}}};
const base={requestId:'direct-test',projectId:'personal-knowledge',kind:'note-question',tool:'codex',connectionId:'test',
  noteThread:{noteId:'note',selectionSession:true,channel:'direct'},agentRelay:true,prompt:'  原话\n x ',timeoutMs:2000,reportSentPrompt:true};

test('question contracts retain descriptions, free text and multi-select without relaying arbitrary decisions',()=>{
  const parsed=providerQuestions(questions,'codex');
  assert.equal(parsed[0].options[1].isDestructive,true);
  assert.equal(parsed[0].options[0].description,'先看预览');
  assert.equal(providerQuestions([questions[0],questions[0]],'codex'),undefined);
  assert.equal(providerQuestions([{id:'constructor',question:'x'}],'codex'),undefined);
  assert.deepEqual(providerAnswer(parsed,'codex',{...answer,decision:'accept'}),answer);
  assert.equal(providerAnswer(parsed,'codex',{answers:{name:{answers:['one']}}}),undefined);
  assert.equal(providerAnswer(parsed,'codex',{answers:{...answer.answers,name:{answers:['one','two']}}}),undefined);
  const dsh={answers:[{id:'pick',selected:['方案一']},{id:'name',selected:[],custom:'choice'}]};
  assert.deepEqual(providerAnswer(parsed,'dsh',dsh),dsh);
  assert.equal(providerAnswer(parsed,'dsh',{answers:dsh.answers.toReversed()}),undefined);
  const claude=providerQuestions([{question:'选几个',multiSelect:true}],'claude');
  assert.deepEqual(providerAnswer(claude,'claude',{answers:{'选几个':{answers:['a','b']}}}),{answers:{'选几个':'a, b'}});
});

function fixture(run){
  const writes=[],notices=[],connection={tool:'codex',connectionId:'test'};
  const assistant=createSystemAssistant({
    getConnection:()=>connection,markdownContext:()=>assert.fail('unrequested vault access'),
    initializeRuntime:async(_,handlers)=>{
      const notify=(method,p)=>handlers.onNotification(method,{threadId:'session',...p});
      const finish=()=>{
        notify('item/completed',{item:{type:'agentMessage',id:'x',text:'已回答'}});
        notify('turn/completed',{turn:{id:'turn',status:'completed'}});
      };
      const ask=(id,extra={})=>handlers.onRequest({method:'item/tool/requestUserInput',id,
        params:{threadId:'session',turnId:'turn',questions,...extra}});
      const rpc={close:async()=>{},call:async(method,params)=>{
        if(method==='thread/start')return {thread:{id:'session'}};
        assert.equal(method,'turn/start');
        writes.push(params);
        notify('turn/started',{turn:{id:'turn'}});
        setImmediate(()=>run({ask,notify,finish,request:handlers.onRequest}));
        return {turn:{id:'turn'}};
      },reply:(id,data)=>{writes.push({id,data});finish()},reject:id=>{writes.push({id,rejected:true});if(id===6)finish()}};
      handlers.onClient(rpc);return rpc;
    }
  });
  return {assistant,writes,notices,start:askAgentPermission=>assistant.assist(base,e=>notices.push(e),{askAgentPermission})};
}

test('direct notes answer the live Codex question in place and reject a different thread or turn',async()=>{
  const f=fixture(({ask})=>{ask(1,{threadId:'other'});ask(2,{turnId:'other'});ask(3)});
  try{
    let calls=0;
    const result=await f.start(async data=>{
      calls++;
      assert.equal(data.questions[0].options[0].label,'方案一');
      return answer;
    });
    assert.equal(result.output.answer,'已回答');
    assert.equal(result.toolPolicy,'agent-defaults');
    assert.equal(calls,1);
    assert.deepEqual(f.writes,[{threadId:'session',input:[{type:'text',text:base.prompt}]},
      {id:1,rejected:true},{id:2,rejected:true},{id:3,data:answer}]);
    assert.deepEqual(f.notices.filter(n=>n.sentPrompt).map(n=>n.sentPrompt),[base.prompt]);
  }finally{await f.assistant.close()}
});

test('source resolution dismisses a question and a late reply cannot answer a later one',async()=>{
  const f=fixture(({ask,notify,finish})=>{ask(4);notify('serverRequest/resolved',{requestId:4});finish()});
  try{
    let dismissed=false;
    await f.start(async(_,signal)=>new Promise(resolve=>signal.addEventListener('abort',()=>{dismissed=true;resolve(answer)})));
    assert.ok(dismissed);
    assert.equal(f.writes.length,1);
  }finally{await f.assistant.close()}
});

test('an unsupported form can open only the bound conversation and can never become a grant',async()=>{
  const f=fixture(({request})=>request({method:'mcpServer/elicitation/request',id:6,
    params:{threadId:'session',turnId:'turn',sourceSessionId:'untrusted',url:'https://example.invalid'}}));
  try{
    let seen;
    await f.start(async input=>{seen=input;return 0});
    assert.deepEqual(seen,{tool:'codex',unsupported:true,sourceSessionId:'session'});
    assert.deepEqual(f.writes.at(-1),{id:6,rejected:true});
  }finally{await f.assistant.close()}
});

test('an unregistered dynamic client tool reports unavailability without stopping the source turn',async()=>{
  const f=fixture(({request})=>request({method:'item/tool/call',id:5,
    params:{threadId:'session',turnId:'turn',tool:'client-tool',arguments:{}}}));
  try{
    const result=await f.start();
    assert.equal(result.output.answer,'已回答');
    assert.equal(f.writes.at(-1).data.success,false);
  }finally{await f.assistant.close()}
});

test('a cancelled question never supplies a default approval',async()=>{
  const f=fixture(({ask})=>ask(6));
  try{await f.start(async()=>undefined);assert.deepEqual(f.writes.at(-1),{id:6,rejected:true})}
  finally{await f.assistant.close()}
});
