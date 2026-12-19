import assert from 'node:assert/strict';
import { ProjectAssistantRequest } from '../ui/workbench/projectAssistantRequest';
import { ensureAnalysisNote } from '../ui/workbench/projectAnalysisNotes';
import { beginChatTurn, chatHistory, updateChatTurn, changeChatDraftMaterial, type ProjectChatTurn } from '../ui/workbench/projectChatStore';
import { nextReplyChunk, replyWordEnds, streamingMarkdownPreview } from '../src/components/ui/ai/streamPacing';
import { readKnowledge } from '../src/data/knowledgeStore';

const storage = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>storage.get(key) ?? null,
  setItem:(key:string,value:string)=>storage.set(key,value),
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});

async function test() {
  const sample = '你好，世界。';
  const ends = replyWordEnds(sample);
  assert.deepEqual(ends,[3,6]);
  const first = nextReplyChunk(sample,ends,0,()=>0);
  const second = nextReplyChunk(sample,ends,first.end,()=>0);
  assert.equal(first.end,3);
  assert.equal(second.end,sample.length);
  assert.ok(second.delay>first.delay,'a sentence break pauses longer than a clause');
  assert.equal(streamingMarkdownPreview('完成 **第一步'),'完成 **第一步**');
  assert.equal(streamingMarkdownPreview('打开 [任务](https://exam'),'打开 任务');
  assert.equal(streamingMarkdownPreview('```md\n**字面标记'),'```md\n**字面标记');
  const family = '👨‍👩‍👧‍👦';
  assert.equal(replyWordEnds(family+' 完成')[0],family.length+1,'keep graphemes and following whitespace together');
  const project = 'public-test-project';
  await ensureAnalysisNote(project,'示例项目');
  const material = {kind:'link',url:'https://example.com/brief'} as const;
  await changeChatDraftMaterial(project,material);
  const turn:ProjectChatTurn = {id:'first',attempt:'one',question:'现在进展如何？',at:'2026-01-01T00:00:00Z',status:'working',materials:[material]};
  await beginChatTurn(project,turn);
  const reply = {source:'desktop',text:'已完成校对。'} as const;
  await updateChatTurn(project,turn.id,turn.attempt,{status:'answered',activity:['正在核对任务'],reply,feedback:'up'});
  const rows = async()=>chatHistory((await readKnowledge()).notes[0]);
  const original = (await rows())[0];
  const retry = {...turn,id:'second',attempt:'two'};
  await beginChatTurn(project,retry,original);
  assert.deepEqual((await rows())[0],original,'regenerating preserves the first answer and its feedback');
  assert.deepEqual((await rows())[1].materials,[material],'a retry reuses the original material after its draft was consumed');
  await updateChatTurn(project,retry.id,retry.attempt,{status:'stopped',partial:'已读取',activity:['已读取项目台帐']});
  const stopped = (await rows())[1];
  assert.equal(stopped.partial,'已读取','the visible prefix survives reopening');
  assert.deepEqual(stopped.activity,['已读取项目台帐']);
  const replacement = {...retry,attempt:'three'};
  await beginChatTurn(project,replacement,stopped);
  await assert.rejects(()=>beginChatTurn(project,{...retry,attempt:'four'},stopped),/另一个窗口/);
  await assert.rejects(()=>updateChatTurn(project,retry.id,retry.attempt,{status:'answered',reply}),/另一个窗口/);
  assert.equal((await rows()).length,2);
  for (const cancelled of [true,false]) {
    const pending=new ProjectAssistantRequest();
    let result!: (text:string)=>void, receipt!: (value:{requestId:string;stopped:boolean})=>void;
    Object.assign(window, {quandeckDesktop:{stopAssistant:()=>new Promise(resolve=>{receipt=resolve;})}});
    let finished=false;
    const run=pending.invoke(()=>new Promise<string>(resolve=>{result=resolve;})).finally(()=>{finished=true;});
    const stop=pending.stop();
    result('已完成');
    await Promise.resolve();
    assert.equal(finished,false,'wait for the native cancellation receipt even when the answer arrives first');
    receipt({requestId:pending.id,stopped:cancelled});
    assert.equal(await stop,cancelled);
    if (cancelled) await assert.rejects(run,/aborted/i);
    else assert.equal(await run,'已完成');
  }
  console.log('Project chat retries, stopped responses and feedback persist independently.');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
