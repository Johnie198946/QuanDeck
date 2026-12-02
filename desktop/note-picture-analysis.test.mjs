import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRuntimeDriver} from '../scripts/runtime/driver.mjs';
import {createNotePictureAnalyzer} from './app/note-picture-analysis.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kGioAAAAASUVORK5CYII=','base64');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const file=id=>({id,name:'private filename '+id+'.png',type:'image/png',size:png.length,sha256:sha(png)});
const result=(index,recognized=true)=>({index,recognized,title:'测试色块',description:'单像素色块',category:'色样',
  purpose:'比对显示颜色',group:'色彩参考',groupDescription:'可用于核对显示样式的素材'});
function receipt(req,rows) {
  return {requestId:req.requestId,projectId:req.projectId,connectionId:req.connectionId,tool:req.tool,
    sourceSessionId:'verified-session',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',output:{pictures:rows}};
}
function fixture(ids=['pic-a']) {
  const config={connectionId:'gallery-test',tool:'codex',model:'configured-model'};
  const data={notes:[{id:'note1',revision:1,title:'private note title',body:'PRIVATE NOTE BODY',attachments:ids.map(file)}],deletedNoteIds:[]};
  const state={data,config,reads:0,calls:[],bytes:Buffer.from(png)};
  const deps={
    readLibrary:()=>structuredClone(state.data),
    writeLibrary:library=>{state.data=structuredClone(library);},
    readBytes:()=>{state.reads++;return state.bytes;},
    selected:()=>state.config,
    assist:async req=>{state.calls.push(req);return receipt(req,req.images.map((_,index)=>result(index+1)));},
  };
  return {state,deps,run:()=>createNotePictureAnalyzer(deps)};
}

test('native analyzer transmits the selected PNG over the read-only Codex image protocol and reuses the saved receipt after reload',async()=>{
  const {state,deps,run}=fixture();
  const binary=fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url));
  const driver=createRuntimeDriver({getConnection:()=>({...state.config,binary,nodePath:process.execPath})});
  deps.assist=req=>{
    state.calls.push(req);
    assert.equal(req.images[0], 'data:image/png;base64,'+png.toString('base64'));
    assert.doesNotMatch(req.prompt,/private filename|private note title|PRIVATE NOTE BODY|pic-a/);
    return driver.assist(req);
  };
  try {
    const [record]=await run()('note1',['pic-a']);
    assert.equal(record.group,'色彩参考');
    assert.equal(record.purpose,'比对显示颜色');
    assert.equal(record.description,'单像素色块');
    assert.equal(record.sha256,sha(png));
    assert.equal(record.provider,'codex');
    assert.ok(Number.isFinite(Date.parse(record.at)));
    state.data=JSON.parse(JSON.stringify(state.data));
    assert.deepEqual(await run()('note1',['pic-a']),[record]);
    assert.equal(state.reads,1);
    assert.equal(state.calls.length,1);
    assert.deepEqual(driver.listRuns(),[]);
  } finally {await driver.close();}
});

test('overlapping requests coalesce, preserve identity/order and provide functional group names across batches',async()=>{
  const ids=['a','b','c','d','e','f'];
  const {state,run}=fixture(ids);
  state.data.notes[0].pictureGallery={groups:[{name:'素材参考',description:'private group text'}]};
  const analyze=run();
  const [rows,subset]=await Promise.all([analyze('note1',ids),analyze('note1',['b','a','b'])]);
  assert.deepEqual(rows.map(row=>row.fileId),ids);
  assert.deepEqual(subset.map(row=>row.fileId),['b','a']);
  assert.deepEqual(state.calls.map(req=>req.images.length),[4,2]);
  assert.match(state.calls[0].prompt,/素材参考/);
  assert.doesNotMatch(state.calls[0].prompt,/private group text/);
  assert.match(state.calls[1].prompt,/色彩参考/);
  assert.equal(state.reads,6);
  state.config.model='different-model';
  await analyze('note1',['a']);
  assert.equal(state.calls.length,3);
});

test('partial or temporarily unreadable results can be retried without losing valid images',async()=>{
  const {state,deps,run}=fixture(['good','unclear']);
  const normal=deps.assist;
  deps.assist=async req=>receipt(req,[result(1),{index:2,recognized:false,title:'',description:'',category:'',purpose:'',group:'',groupDescription:''}]);
  await assert.rejects(run()('note1',['good','unclear']),/1 张.*其余识别结果已保存/);
  assert.deepEqual(Object.keys(state.data.notes[0].pictureAnalyses),['good']);
  deps.assist=normal;
  const rows=await run()('note1',['good','unclear']);
  assert.deepEqual(rows.map(row=>row.fileId),['good','unclear']);
  assert.equal(state.calls[0].images.length,1);
});

test('malformed, overlong or unverified results never become saved entries',async()=>{
  const {state,deps,run}=fixture();
  for(const invalid of [
    req=>receipt(req,[]),
    req=>receipt(req,[result(2)]),
    req=>receipt(req,[{...result(1),description:'甲'.repeat(21)}]),
    req=>({...receipt(req,[result(1)]),toolPolicy:'write'}),
    ()=>{throw Error('provider unavailable');},
  ]) {
    deps.assist=invalid;
    await assert.rejects(run()('note1',['pic-a']),/重试/);
    assert.equal(state.data.notes[0].pictureAnalyses,undefined);
  }
  deps.assist=req=>receipt(req,[{...result(1),description:'🌸'.repeat(20)}]);
  assert.equal([...(await run()('note1',['pic-a']))[0].description].length,20);
});

test('ownership, supported formats/size, real bytes and configured first Agent are required',async()=>{
  const {state,run}=fixture();
  state.data.notes.push({id:'other',revision:1,attachments:[file('foreign')]});
  const analyze=run();
  await assert.rejects(analyze('note1',['foreign']),/不属于/);
  await assert.rejects(analyze('note1',[]),/请选择|请先选择/);
  const f=state.data.notes[0].attachments[0];
  f.type='image/svg+xml';
  await assert.rejects(analyze('note1',[f.id]),/支持 PNG/);
  f.type='image/png';f.size=9*1024*1024;
  await assert.rejects(analyze('note1',[f.id]),/8 MB/);
  Object.assign(f,file('pic-a'));state.config=undefined;
  await assert.rejects(analyze('note1',[f.id]),/请先在设置/);
  state.config={tool:'claude',connectionId:'other'};
  await assert.rejects(analyze('note1',[f.id]),/暂未支持/);
  state.config={tool:'codex',connectionId:'good'};
  state.bytes=Buffer.from('wrong data');
  await assert.rejects(analyze('note1',[f.id]),/不一致/);
  f.size=state.bytes.length;f.sha256=sha(state.bytes);
  await assert.rejects(analyze('note1',[f.id]),/不是可读取/);
  assert.deepEqual(state.calls,[]);
});

test('concurrent edits are preserved, and removed or changed originals cannot receive late analysis',async()=>{
  for (const [change,error] of [
    [s=>{s.data.notes[0].archivedAt='2026-12-02';},/已移除/],
    [s=>{s.data.deletedNoteIds.push('note1');},/已移除/],
    [s=>{s.data.notes[0].attachments=[];},/不属于/],
    [s=>{s.data.notes[0].attachments[0].sha256='f'.repeat(64);},/有变化/],
    [s=>{s.config.model='different';},/有变化/],
    [s=>{s.data.notes[0].body='edited during inference';},null],
  ]) {
    const {state,deps,run}=fixture();
    deps.assist=req=>{change(state);return receipt(req,[result(1)]);};
    const handle=run()('note1',['pic-a']);
    if(error) {
      await assert.rejects(handle,error);
      assert.equal(state.data.notes[0].pictureAnalyses,undefined);
    } else {
      await handle;
      assert.equal(state.data.notes[0].body,'edited during inference');
    }
  }
});
