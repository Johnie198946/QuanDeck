import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRuntimeDriver} from '../scripts/runtime/driver.mjs';
import {sessionMemory} from '../scripts/runtime/session-memory.mjs';
import {createTripGuideReader} from './app/trip-guide.mjs';
import {matchPlacePhotos,readPhotoMatches} from './app/place-photo-match.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kGioAAAAASUVORK5CYII=','base64');
const candidates=[{id:'a',name:'青花寺',area:'京都'},{id:'b',name:'雪庭院',area:'京都'}];
const sign=(image,candidate=1)=>({image,candidate,cue:'sign',reason:'大门有清晰牌匾',confidence:93});
const receipt=req=>({requestId:req.requestId,projectId:req.projectId,connectionId:req.connectionId,tool:req.tool,
  sourceSessionId:'test',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',
  output:{pictures:req.images.map((_,i)=>sign(i+1)).reverse()}});
function setup(count=1){
  const input={requestId:randomUUID(),noteId:'synthetic',matchKey:'key'};
  const connection={tool:'codex',connectionId:'test-reader',model:'vision'};
  const preview={photoIds:Array.from({length:count},(_,i)=>'image-'+i),
    images:Array(count).fill('data:image/png;base64,'+png.toString('base64'))};
  const job={...input,action:'智能配图',photos:preview.photoIds,places:['a','b'],status:'pending'};
  const note={id:input.noteId,body:'private document',studio:{photoMatching:[job]}};
  const controller=new AbortController();
  const requests=[];
  const deps={readNote:()=>structuredClone(note),source:key=>{assert.equal(key,'key');return preview},
    active:()=>true,selected:()=>connection,currentPhotoMatch:()=>true,matchCandidates:()=>candidates,signal:controller.signal,
    assist:async req=>{requests.push(req);return receipt(req)}};
  return {input,deps,requests,connection,job,controller,run:()=>matchPlacePhotos(input,deps)};
}

test('place photo request transports actual pixels on the isolated image channel with no note or vault',async()=>{
  const {deps,run,connection}=setup();
  const binary=fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url));
  let vaultReads=0;
  const driver=createRuntimeDriver({getConnection:()=>({...connection,binary,nodePath:process.execPath}),
    markdownContext:async()=>{vaultReads++;return 'private vault'}});
  deps.assist=req=>{
    assert.equal(sessionMemory(req),'request');
    assert.match(req.prompt,/青花寺/);assert.match(req.prompt,/雪庭院/);
    assert.match(req.prompt,/不能执行/);assert.match(req.prompt,/85/);
    assert.doesNotMatch(req.prompt,/private|https?:|image-0/);
    return driver.assist(req);
  };
  try{
    assert.deepEqual((await run()).matches,[{photo:'image-0',cue:'none',confidence:0,reason:'只有一个像素'}]);
    assert.equal(vaultReads,0);
    assert.deepEqual(driver.listRuns(),[]);
  }finally{await driver.close()}
});

test('bounded batches, fresh IDs and reordered replies preserve the original gallery',async()=>{
  const {requests,run}=setup(18);
  const value=await run();
  assert.deepEqual(requests.map(r=>r.images.length),[8,8,2]);
  assert.equal(new Set(requests.map(r=>r.requestId)).size,3);
  assert.deepEqual(value.matches.map(m=>m.photo),Array.from({length:18},(_,i)=>'image-'+i));
  assert.ok(value.matches.every(m=>m.place==='a'));
});

test('only unassigned thumbnails and eligible place names reach the visual model',async()=>{
  const {deps,job,requests,run}=setup(12);
  const preview=deps.source('key');
  preview.images=preview.images.map((_,i)=>'data:image/png;base64,'+Buffer.concat([png,Buffer.from(String(i))]).toString('base64'));
  job.places=['b'];
  deps.matchCandidates=()=>[candidates[1]];
  const indexes=[0,2,3,5,6,7,8,9,11];
  job.photos=indexes.map(i=>preview.photoIds[i]);
  const answer=await run();
  assert.deepEqual(requests.map(r=>r.images.length),[8,1]);
  assert.deepEqual(requests.flatMap(r=>r.images),indexes.map(i=>preview.images[i]));
  assert.ok(requests.every(r=>!r.prompt.includes('青花寺')&&r.prompt.includes('雪庭院')));
  assert.deepEqual(answer.matches.map(m=>m.photo),job.photos);
  assert.ok(answer.matches.every(m=>m.place==='b'));
});

test('ambiguous, weak and malformed identifications do not turn into accepted cards',()=>{
  const check=(rows,options=candidates)=>readPhotoMatches({pictures:rows},['p','q'],options);
  const weak=check([{...sign(1),cue:'context'},sign(2,0)]);
  assert.ok(weak[0].confidence<85);
  assert.equal(weak[1].place,undefined);
  assert.equal(check([sign(1),sign(2)],[candidates[0],{...candidates[0],id:'other'}])[0].place,undefined);
  for(const rows of [[sign(1)],[sign(1),sign(1)],[sign(3),sign(2)],[sign(1,3),sign(2)],
      [sign(1),{...sign(2),reason:'https://example.org'}],[sign(1),{...sign(2),confidence:101}]])
    assert.throws(()=>check(rows),/核对配图/);
});

test('unknown, cancelled, changed version, wrong tool or receipt cannot apply even a partial batch',async()=>{
  for(const mode of ['missing','cancel','owner','tool','wrong','profile','settled']){
    const {job,deps,run,controller}=setup(12);
    let calls=0,live=true;
    deps.active=()=>live;
    if(mode==='profile')deps.selected=()=>({tool:'codex',connectionId:live?'test-reader':'other',model:'vision'});
    if(mode==='missing')deps.readNote=()=>undefined;
    if(mode==='tool')deps.selected=()=>({tool:'dsh'});
    deps.assist=async req=>{
      calls++;
      if(mode==='cancel')controller.abort();
      if(mode==='owner'||mode==='profile')live=false;
      if(mode==='settled')job.status='stopped';
      return mode==='wrong'?{...receipt(req),requestId:'other'}:receipt(req);
    };
    await assert.rejects(run(),mode);
    assert.equal(calls,['tool','missing'].includes(mode)?0:1);
  }
});

test('only the originating window can reuse an approved public post and its ordered image IDs',async()=>{
  const id='abcdef0123456789abcdef01';
  const note={noteId:id,title:'京都',desc:'①青花寺 ②雪庭院',imageList:Array.from({length:18},(_,i)=>({urlDefault:'https://sns.xhscdn.com/'+i}))};
  const state={note:{noteDetailMap:{[id]:{note}}}};
  const reader=createTripGuideReader({resolve:async()=>[{address:'8.8.8.8',family:4}],
    fetchPage:async(url,_,signal,asset)=>asset?{bytes:Buffer.concat([png,Buffer.from(url.pathname)])}:
      {text:'<script>window.__INITIAL_STATE__='+JSON.stringify(state)+'</script>'}});
  const url='https://www.xiaohongshu.com/explore/'+id;
  const first=await reader(url,'place',4);
  await assert.rejects(reader(first.photoKey,'place-images',5));
  const images=await reader(first.photoKey,'place-images',4);
  const preview=reader.source(4,images.matchKey);
  assert.equal(preview.images.length,18);
  assert.equal(preview.body,note.desc);
  assert.deepEqual(preview.photoIds,preview.images.map(i=>createHash('sha256').update(Buffer.from(i.split(',')[1],'base64')).digest('hex')));
  assert.throws(()=>reader.source(5,images.matchKey));
  const guide=await reader(url,undefined,4);
  assert.deepEqual(reader.source(4,guide.matchKey).photoIds,images.photoIds);
  reader.release(4);
  assert.throws(()=>reader.source(4,images.matchKey));
});
