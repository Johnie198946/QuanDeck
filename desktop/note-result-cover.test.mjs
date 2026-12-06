import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createResultCoverService,coverSvg} from './app/note-result-cover.mjs';

const drawing={background:'#aabbcc',layers:[{fill:'#102030',path:'M0 0h150v140z'},{fill:'#ffffff',path:'M300 180l-35 20h65z'}]};
function fixture() {
  const source={title:'跨海骑行',body:'从桥上远眺海边灯塔。',covers:{}};
  let calls=0;
  const deps={
    lookup:async()=>source, selected:()=>({tool:'codex',connectionId:'test'}),
    save:(_note,key,art)=>{source.covers[key]=art;},
    assist:async req=>{
      calls++;
      assert.equal(req.kind,'note-result-cover');
      assert.ok(req.prompt.includes(source.title));
      assert.ok(req.prompt.includes(source.body));
      return {...req,sourceSessionId:'test-session',toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',output:drawing};
    }
  };
  return {source,deps,count:()=>calls};
}
const scope={kind:'receipt',id:'one',projectId:'project'};
test('viewing a note answer only reads its matching saved cover',async()=>{
  const {source,deps,count}=fixture(), answer={kind:'answer',id:'one'};
  const run=createResultCoverService(deps);
  assert.equal(await run('note',answer),'');
  const key=createHash('sha256').update(JSON.stringify(['answer',undefined,'one',source.title,source.body])).digest('hex');
  source.covers[key]=drawing;
  assert.equal(await run('note',answer),coverSvg(drawing));
  source.covers[key]={};
  assert.equal(await run('note',answer),'');
  source.covers[key]=drawing;
  source.body+='更新正文。';
  assert.equal(await run('note',answer),'');
  assert.equal(count(),0);
});
test('two viewers and a restarted service reuse the same generated asset',async()=>{
  const {deps,count}=fixture(), run=createResultCoverService(deps);
  const [a,b]=await Promise.all([run('note',scope),run('note',scope)]);
  assert.ok(a.includes(drawing.layers[1].path));
  assert.equal(a,b);
  assert.equal(await createResultCoverService(deps)('note',scope),a);
  assert.equal(count(),1);
});
test('a deleted source or changed answer never gets stale artwork',async()=>{
  const {source,deps}=fixture();
  let current=source;
  const run=createResultCoverService({...deps,lookup:async()=>current,assist:async req=>{
    const result=await deps.assist(req);current=undefined;return result;
  }});
  await assert.rejects(run('note',scope),/已变化/);
  assert.deepEqual(source.covers,{});
  await assert.rejects(run('note',scope),/已移除/);
});
test('reject untrusted markup and pause failed attempts before automatically retrying',async()=>{
  assert.throws(()=>coverSvg({...drawing,layers:[...drawing.layers,{fill:'#abcdef',path:'M0 0"/><image href="https://bad.invalid"/>'}]}));
  let now=0;
  const {deps,count}=fixture();
  const run=createResultCoverService({...deps,now:()=>now,assist:async req=>{
    const receipt=await deps.assist(req);if(count()===1)throw Error('offline');return receipt;
  }});
  await assert.rejects(run('note',scope),/offline/);
  await assert.rejects(run('note',scope),/暂未生成/);
  assert.equal(count(),1);
  now=300001;await run('note',scope);assert.equal(count(),2);
});
