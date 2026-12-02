import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProjectMaterialDistiller } from './app/project-material-insight.mjs';

const fingerprint = 'a'.repeat(64);
const project = 'demo';
const itemId = 'record-one';
const point = {text:'雨天可改走有盖步道。',source:'text',quote:'雨天走有盖步道'};
function fixture() {
  const state = {
    item:{id:itemId,title:'路线备忘',text:'https://example.com/?token=private\n雨天走有盖步道。',files:[]},
    profile:{tool:'codex',connectionId:'agent'}, fingerprint, calls:0, writes:0,
    output:{category:'交通',points:[point],uses:['可用于备选路线']},
  };
  const deps = {
    selected:()=>state.profile,
    load:async (projectId,id)=>projectId===project && id===itemId ? state : undefined,
    save:async (_project,_item,expected,result,agentCurrent)=>{
      if (expected!==state.fingerprint || !agentCurrent()) throw Error('资料或 Agent 已变化');
      state.cached=result;
      state.writes++;
    },
    readFiles:async (_project,item,files)=>{
      assert.equal(item,state.item);
      assert.deepEqual(files,state.item.files.slice(0,4));
      return state.texts;
    },
    assist:async request=>{
      state.calls++;
      assert.equal(request.projectId,project);
      assert.equal(request.kind,'integration');
      assert.ok(!request.prompt.includes('token=private'));
      assert.ok(!request.prompt.includes(itemId));
      state.prompt=request.prompt;
      await state.wait;
      if (state.offline) throw Error('private adapter error');
      return {...request,sourceSessionId:'one-read',contextPolicy:'new-isolated-session',toolPolicy:state.policy??'read-only-isolated',output:state.output};
    },
  };
  const run=createProjectMaterialDistiller(deps);
  return {state,deps,run:()=>run(project,itemId,fingerprint),invoke:run};
}

test('coalesces concurrent requests, reuses a stored receipt, sends only the selected body and records the link coverage',async()=>{
  const {state,deps,run}=fixture();
  const [a,b]=await Promise.all([run(),run()]);
  assert.deepEqual(a,b);
  assert.equal(state.calls,1);
  assert.equal(state.writes,1);
  assert.equal(a.points[0].source,'正文');
  assert.equal(a.provider,'codex');
  assert.deepEqual(a.coverage,['链接目标网页未读取。']);
  assert.deepEqual(await createProjectMaterialDistiller(deps)(project,itemId,fingerprint),a);
  assert.equal(state.calls,1);
});

test('attachment evidence uses at most four selected file texts, reports incomplete coverage and validates source IDs',async()=>{
  const {state,run}=fixture();
  state.item.files=['guide.pdf','photo.jpg','other.pdf','long.txt','skipped.txt'].map((name,id)=>({name,id:String(id)}));
  state.texts=[{text:'最晚进站时间：16:00',status:'partial'},{status:'unsupported'},{text:'到站后出东口',status:'read'},{text:'x'.repeat(6000)+'unexposed',status:'read'}];
  state.output.points=[{text:'最晚进站时间为16:00。',source:'file0',quote:'16:00'}];
  const result=await run();
  assert.ok(!state.prompt.includes('unexposed'));
  assert.equal(result.points[0].source,'guide.pdf');
  assert.ok(result.coverage.some(s=>s.includes('photo.jpg')));
  assert.ok(result.coverage.some(s=>s.includes('另有 1 个附件')));
});

test('rejects unsupported receipts, invented or altered quotes and inferred use without evidence',async()=>{
  const {state,run}=fixture();
  for (const value of [{...point,source:'file99'},{...point,quote:'雨天必须开车'}]) {
    state.output.points=[value]; await assert.rejects(run(),/核对/);
  }
  state.item.text='从[这里](https://example.test/)出发';
  state.output.points=[{...point,quote:'从这里出发'}]; await assert.rejects(run(),/核对/);
  state.output={category:'交通',points:[],uses:['适合用作任务依据']}; await assert.rejects(run(),/核对/);
  state.output={category:'',points:[],uses:[]};
  state.policy='tools-enabled'; await assert.rejects(run(),/核对/);
  assert.equal(state.writes,0);
  state.policy='read-only-isolated';
  assert.deepEqual((await run()).points,[]);
});

test('bare links, unconfigured agents and missing, changed or cross-project materials make no agent call',async()=>{
  const {state,run,invoke}=fixture();
  await assert.rejects(invoke('other',itemId,fingerprint),/变化/);
  await assert.rejects(invoke(project,'foreign',fingerprint),/变化/);
  await assert.rejects(invoke(project,itemId,'b'.repeat(64)),/变化/);
  state.profile=null; await assert.rejects(run(),/连接/);
  state.profile={tool:'codex',connectionId:'agent'};
  state.item.text='https://example.com'; await assert.rejects(run(),/网页未读取/);
  assert.equal(state.calls,0);
  assert.equal(state.writes,0);
});

test('editing during generation or changing configured agents cannot save a stale result, an adapter failure allows retry',async()=>{
  for (const change of [state=>{state.fingerprint='b'.repeat(64);},state=>{state.profile={...state.profile,model:'new'};}]) {
    const {state,run}=fixture();
    let release;
    state.wait=new Promise(resolve=>{release=resolve;});
    const pending=run();
    await new Promise(resolve=>setImmediate(resolve));
    change(state); release();
    await assert.rejects(pending,/变化/);
    assert.equal(state.writes,0);
  }
  const {state,run}=fixture();
  state.offline=true; await assert.rejects(run(),/暂未返回/);
  state.offline=false; assert.equal((await run()).category,'交通');
  assert.equal(state.calls,2);
});

test('a transient attachment read on a partially organized item can be retried against the same fingerprint',async()=>{
  const {state,run}=fixture();
  state.item.files=[{id:'memo',name:'memo.txt'}];
  state.texts=[{status:'failed'}];
  assert.equal((await run()).retryableFiles,true);
  state.texts=[{status:'read',text:'换乘最少需要十五分钟'}];
  state.output.points=[{text:'预留换乘时间。',source:'file0',quote:'换乘最少需要十五分钟'}];
  const result=await run();
  assert.equal(result.retryableFiles,undefined);
  assert.equal(result.points[0].source,'memo.txt');
  assert.equal(state.calls,2);
});
