import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readFile,readdir,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {composeStudio} from './app/travel-studio.mjs';
import {composePhotoBrief,readPages} from './app/photo-brief.mjs';
import {photoArchiveRequests} from './app/photo-archive.mjs';
import {createMarkdownVault} from './app/markdown-vault.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+y4eUAAAAASUVORK5CYII=','base64');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const at='2026-12-14T08:00:00Z';
const question='根据规划，明确明年做什么，并写营销材料和分阶段方案。';
const answer='渠道试点〔图 1〕，第二阶段为年度培训。';
function fixture(count=6,purpose='briefing'){
  const id=randomUUID(),requestId=randomUUID();
  const files=Array.from({length:count},(_,i)=>({id:'image-'+i,name:'源图-'+i+'.png',type:'image/png',size:png.length,sha256:digest(png)}));
  const imageIds=files.map(f=>f.id).reverse();
  const channel=purpose==='notes'?undefined:purpose;
  const input={mode:'note',revision:3,noteId:id,requestId,question,channel,photoBrief:purpose,imageIds};
  const turn={id:requestId,at,question,channel,mode:'note',media:{imageIds,photoBrief:purpose}};
  const note={id,revision:3,updatedAt:at,title:'业务规划',body:'用户说明\n\n![原图](attachment:image-0)',
    attachments:[...files,{...files[0],id:'unselected',name:'其他材料.png'}],
    studio:{kind:'note',turns:[turn],clips:[]}};
  const requests=[],events=[],reads=[],abort=new AbortController();
  const library={notes:[note]};
  const connection={tool:'codex',connectionId:'fixture'};
  const receipt=(r,payload)=>({projectId:r.projectId,requestId:r.requestId,connectionId:r.connectionId,tool:r.tool,
    sourceSessionId:'synthetic',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',output:{answer:JSON.stringify(payload)}});
  const options={connection,signal:abort.signal,readLibrary:()=>library,current:()=>true,
    readAttachment:async id=>{reads.push(id);return png},progress:e=>events.push(e),
    assist:async (r,tick)=>{
      requests.push(r);
      const ids=r.prompt.match(/图号依次是 ([\d、]+)/u)?.[1]?.split('、').map(Number);
      tick({stage:'accepted',sentPrompt:r.prompt});
      tick({stage:'responding',text:ids?'{"pages":[{"number":1,"text":"隐藏片段"}]}':'{"answer":"可见正文"}'});
      if(ids)return receipt(r,{pages:ids.reverse().map(number=>({number,text:'信号'+number+'号',uncertain:number===2?'数字待核对':''}))});
      return receipt(r,{answer});
    }};
  return {input,note,turn,options,requests,events,reads,abort,library,receipt,files};
}

test('ordered vision batches use only this turn, include every page once in synthesis and keep real receipts',async()=>{
  for(const [n,kind] of [[1,'research'],[9,'briefing'],[60,'management'],[5,'notes']]){
    const {input,options,reads,requests,events}=fixture(n,kind);
    input.context='本轮自选背景';
    let lookups=0;
    const result=await composeStudio(input,{...options,projectMemory:'仅供最后成稿的项目背景',
      photoContext:async query=>{assert.equal(query,question);lookups++;return '已授权的背景资料'}});
    assert.equal(lookups,1);
    assert.deepEqual(reads,input.imageIds);
    assert.deepEqual(requests.slice(0,-1).map(r=>r.noteImages.length),
      Array.from({length:Math.ceil(n/4)},(_,i)=>Math.min(4,n-i*4)));
    assert.equal(new Set(requests.map(r=>r.requestId)).size,requests.length);
    assert.ok(requests.every(r=>r.agentRelay&&r.noteThread.inApp&&r.noteThread.scopedWriting&&r.connectionId==='fixture'));
    assert.ok(requests.slice(0,-1).every(r=>!r.prompt.includes(question)&&!r.prompt.includes('本轮自选背景')&&!r.prompt.includes('仅供最后成稿')));
    const final=requests.at(-1);
    assert.equal(final.noteImages,undefined);
    assert.equal(final.requestId,input.requestId);
    assert.ok(final.prompt.startsWith(question));
    assert.match(final.prompt,/本轮自选背景/);
    assert.match(final.prompt,/仅供最后成稿/);
    assert.match(final.prompt,/已授权的背景资料/);
    assert.match(final.prompt,/2026 年/);
    if(kind==='briefing')assert.match(final.prompt,/对外文案草稿/);
    if(kind==='management')assert.match(final.prompt,/验收指标/);
    if(kind==='research')assert.match(final.prompt,/反例/);
    assert.deepEqual(result.photoPages.map(p=>p.fileId),input.imageIds);
    for(let i=1;i<=n;i++)assert.ok(final.prompt.includes('信号'+i+'号'));
    assert.equal(result.shape.answer,answer);
    assert.equal(result.stats.length,requests.length);
    assert.equal(JSON.stringify(result).includes('base64'),false);
    assert.equal(events.filter(e=>e.readingPhotos).at(-1).readingPhotos.done,n);
    assert.ok(!events.some(e=>e.text?.includes('隐藏片段')));
  }
});
test('missing pages or nonmatching numbers cannot pass as complete and malformed extraction is retried just once',async()=>{
  assert.equal(readPages('{"pages":[{"number":1,"text":"x"},{"number":1,"text":"y"}]}',[1,2]),undefined);
  assert.equal(readPages('{"pages":[{"number":1,"text":""}]}',[1]),undefined);
  const {input,options,receipt}=fixture();
  let count=0;
  await assert.rejects(composeStudio(input,{...options,assist:async r=>{count++;return receipt(r,{pages:[]})}}),/未生成不完整/);
  assert.equal(count,2);
});
test('stale, unrelated, oversized and substituted media never reach the provider',async()=>{
  const {input,options,requests,reads,library,turn}=fixture();
  for(const diff of [{imageIds:['unselected']},{imageIds:input.imageIds.slice().reverse()},{revision:1},{question:'另一轮'},
    {channel:'research'},{photoBrief:undefined},{photoBrief:'research'},{imageIds:[]},{direct:true},{work:{action:'rewrite'}}]){
    await assert.rejects(composeStudio({...input,...diff},options));
  }
  assert.deepEqual(reads,[]);
  await assert.rejects(composeStudio(input,{...options,readAttachment:async()=>Buffer.alloc(png.length)}),/不一致/);
  const large=fixture(61);
  await assert.rejects(composeStudio(large.input,large.options));
  assert.equal(large.reads.length,0);
  turn.stopped=true;await assert.rejects(composeStudio(input,options));
  delete turn.stopped;library.deletedNoteIds=[input.noteId];await assert.rejects(composeStudio(input,options));
  assert.equal(requests.length,0);
});
test('resizing a large original does not mutate it or overrun per-call limits',async()=>{
  const {input,options,requests,files}=fixture(5);
  const original=Buffer.concat([png,Buffer.alloc(9*1024*1024)]);
  const originalHash=digest(original);
  Object.assign(files[0],{size:original.length,sha256:originalHash});
  let resized=0;
  const image={isEmpty:()=>false,getSize:()=>({width:4000,height:3000}),resize:()=>{resized++;return image},toJPEG:()=>Buffer.from([255,216,255,1,2,3])};
  await composeStudio(input,{...options,readAttachment:async id=>id===files[0].id?original:png,nativeImage:{createFromBuffer:()=>image}});
  assert.equal(digest(original),originalHash);
  assert.equal(resized,1);
  assert.match(requests[1].noteImages[0],/^data:image\/jpeg;base64,/u);
  assert.ok(requests.every(r=>(r.noteImages||[]).reduce((n,s)=>n+s.length,0)<=11200000));
});
test('stop and invalid replies terminate without sending a later batch or a final draft',async()=>{
  const {input,options,abort,reads,receipt}=fixture(8);
  await assert.rejects(composeStudio(input,{...options,assist:async r=>{
    abort.abort();return receipt(r,{pages:[]});
  }}),/abort/i);
  assert.equal(reads.length,4);
  const other=fixture(5);
  await assert.rejects(composeStudio(other.input,{...other.options,assist:async r=>({...receipt(r,{}),requestId:randomUUID()})}),/回答/);
  assert.equal(other.reads.length,4);
});
test('text-only Mac agents receive local OCR with an explicit gap for unreadable images; no silent change of provider',async()=>{
  const {input,library,options}=fixture(2);
  let sent,reads=0;
  const environment={tool:'claude',library,readAttachment:options.readAttachment,guard:()=>{},report:()=>{},
    recognize:async()=>({text:reads++?'':'第三季度试点'}),ask:async(guide,images)=>{
      assert.equal(images,undefined);sent=guide;return {answer,sourceIds:['source']};
    }};
  const result=await composePhotoBrief(input,{...environment,platform:'darwin'});
  assert.match(sent,/第三季度试点/);
  assert.match(sent,/未识别出文字/);
  assert.equal(result.photoPages[1].method,'ocr');
  await assert.rejects(composePhotoBrief(input,{...environment,platform:'win32'}),/Codex/);
  const blank=await composePhotoBrief(input,{...environment,platform:'darwin',ask:()=>assert.fail()});
  assert.match(blank.answer,/没有可核实/);
});

async function preparedVault(t){
  const base=await realpath(await mkdtemp(path.join(tmpdir(),'qd-photo-export-')));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const root=path.join(base,'vault');await mkdir(root);
  const f=fixture(6);
  f.turn.result=await composeStudio(f.input,f.options);
  let current=null,time=Date.parse(at)-5000;
  const notices=[];
  const deps={read:()=>current,write:value=>{current=value},readResults:async()=>[],notify:value=>notices.push(value),
    readPhotoLibrary:()=>f.library,readPhotoAttachment:id=>f.options.readAttachment(id),clock:()=>time};
  const vault=createMarkdownVault(deps);
  const parent=path.join(root,'QuanDeck','照片笔记');
  return {...f,vault,base,root,deps,parent,notices,later:()=>{time+=12000}};
}
test('automatic vault writes and reads stay silent, idempotent and incremental across relaunch',async t=>{
  const {vault,root,note,parent,deps,notices,reads}=await preparedVault(t);
  await vault.flush();
  await vault.connect(root,false);
  await vault.flush();
  assert.deepEqual(await readdir(root),[]);
  vault.setAutomatic(true);
  vault.schedulePhotos();vault.schedulePhotos();
  await vault.flush();
  assert.equal(vault.status().issue,undefined);
  const [dir]=await readdir(parent);
  const folder=path.join(parent,dir),files=await readdir(folder);
  assert.equal(files.filter(s=>s.endsWith('.png')).length,1);
  const doc=path.join(folder,'note-01.md'),text=await readFile(doc,'utf8');
  for(const value of [question,'信号6号','数字待核对','渠道试点','源图-5.png'])assert.ok(text.includes(value));
  assert.ok(!text.includes('unselected')&&!text.includes('attachment:')&&!text.includes('base64'));
  assert.ok((await vault.preview('信号6号')).some(row=>row.file.includes('照片笔记')));
  assert.match(await vault.context('渠道试点 年度培训'),/渠道试点/);
  const before=reads.length;
  await writeFile(doc,'用户自己修改');
  note.studio.turns.push({id:'follow',at,question:'追问',result:{shape:{answer:'后续推广材料'}}});
  for(const field of ['workspace','impact','memoryOmitted','dismissed','stopped','direct']){
    note.studio.turns.push({id:field,at,[field]:true,result:{shape:{answer:'无关回复'}}});
  }
  note.studio.turns.push({id:'unrelated',memoryScope:'different-project',at,result:{shape:{answer:'其他项目'}}});
  const reopened=createMarkdownVault(deps);
  await reopened.flush();
  assert.equal((await readdir(parent)).length,2);
  assert.equal(await readFile(doc,'utf8'),'用户自己修改');
  assert.ok((await reopened.preview('后续推广材料')).length);
  assert.equal(reads.length,before);
  assert.deepEqual(notices,[]);
  reopened.disconnect();
  assert.equal(await reopened.context('后续推广材料'),'');
});
test('automatic vault honors connection time, stale turns, interrupted writes and directory boundaries without notifications',async t=>{
  const {vault,root,base,options,note,notices,parent,later}=await preparedVault(t);
  const original=options.readAttachment;
  await vault.connect(root,true);
  options.readAttachment=async()=>{note.revision++;return png};
  await vault.flush();
  assert.deepEqual(await readdir(parent),[]);
  assert.match(vault.status().issue,/照片/);
  options.readAttachment=async()=>{vault.disconnect();return png};
  await vault.flush();
  assert.deepEqual(await readdir(parent),[]);
  options.readAttachment=original;
  if(process.platform!=='win32'){
    const other=path.join(base,'other');await mkdir(other);
    await symlink(other,path.join(other,'QuanDeck'));
    await vault.connect(other,true);
    await vault.flush();
    assert.match(vault.status().issue,/照片/);
    assert.deepEqual(await readdir(other),['QuanDeck']);
  }
  later();
  await vault.connect(root,true);
  await vault.flush();
  assert.deepEqual(await readdir(parent),[]);
  assert.deepEqual(notices,[]);
});
test('all long document segments stay individually searchable, no images are exported from unrelated notes',async t=>{
  const {vault,root,parent,turn}=await preparedVault(t);
  turn.result.shape.answer='年度计划'.repeat(11111)+'目标行业样本';
  await vault.connect(root,true);
  await vault.flush();
  const [name]=await readdir(parent);
  const docs=(await readdir(path.join(parent,name))).filter(f=>f.endsWith('.md'));
  assert.ok(docs.length>1);
  assert.equal(vault.status().count,docs.length);
  for(const doc of docs)assert.ok((await readFile(path.join(parent,name,doc))).length<=96*1024);
  assert.ok((await vault.preview('目标行业样本')).length);
});
test('retry after a lost batch verifies every original, resumes from the last complete prefix and never crosses projects',async()=>{
  const {note,input,options,requests,events,turn,reads}=fixture(9);
  const lost=async (r,tick)=>{
    if(requests.length===1)throw Error('本轮中断');
    return options.assist(r,tick);
  };
  await assert.rejects(composeStudio(input,{...options,assist:lost}),/中断/);
  turn.photoCheckpoint=events.filter(e=>e.photoCheckpoint).at(-1)?.photoCheckpoint;
  turn.error='本轮中断';
  assert.equal(turn.photoCheckpoint.length,4);
  const again={...turn,id:randomUUID(),error:undefined,photoCheckpoint:undefined};
  note.studio.turns.push(again);
  const retry={...input,requestId:again.id};
  const resumed=await composeStudio(retry,options);
  assert.deepEqual(requests.map(r=>r.noteImages?.length||0),[4,4,1,0]);
  assert.deepEqual(reads.slice(-9),input.imageIds);
  assert.equal(resumed.photoPages.length,9);
  assert.match(requests.at(-1).prompt,/信号1号/);
  requests.length=0;
  await assert.rejects(composeStudio(retry,{...options,readAttachment:async()=>Buffer.alloc(png.length)}),/保存的版本/);
  assert.equal(requests.length,0);
  again.memoryScope='changed';
  await composeStudio(retry,options);
  assert.deepEqual(requests.map(r=>r.noteImages?.length||0),[4,4,1,0]);
});

test('12 photos expose the active range before the first receipt and resume from photo 9 after two batches',async()=>{
  const {note,input,options,requests,events,turn}=fixture(12);
  await assert.rejects(composeStudio(input,{...options,assist:async(r,tick)=>{
    const progress=events.filter(e=>e.readingPhotos).at(-1).readingPhotos;
    assert.equal(progress.first,requests.length*4+1);
    assert.equal(progress.last,requests.length*4+4);
    assert.equal(progress.done,requests.length*4);
    if(requests.length===2)throw Error('interrupted batch');
    return options.assist(r,tick);
  }}),/interrupted batch/);
  turn.photoCheckpoint=events.filter(e=>e.photoCheckpoint).at(-1).photoCheckpoint;
  assert.equal(turn.photoCheckpoint.length,8);
  turn.error='interrupted batch';
  const next={...turn,id:randomUUID(),error:undefined,photoCheckpoint:undefined};
  note.studio.turns.push(next);
  const result=await composeStudio({...input,requestId:next.id},options);
  assert.equal(result.photoPages.length,12);
  assert.match(requests[2].prompt,/图号依次是 9、10、11、12/);
  assert.equal(requests.length,4);
});

test('photo synthesis uses the selected method only after extraction and rejects unsupported citations',async()=>{
  const {input,options,requests}=fixture(1);
  const methodGuide='阶段性汇报示例，先讨论大纲。';
  const result=await composeStudio(input,{...options,methodGuide});
  assert.equal(result.shape.answer,answer);
  assert.ok(!requests[0].prompt.includes(methodGuide));
  const final=requests.at(-1).prompt;
  assert.equal(final.split(methodGuide).length,2);
  assert.doesNotMatch(final,/对外文案草稿/);
  assert.match(final,/不声称已经入库/);
  for(const text of ['错引〔图 99〕','错引【图 1、图 2】','错引[图 ０]']){
    const f=fixture(1);
    await assert.rejects(composeStudio(f.input,{...f.options,assist:(r,tick)=>r.noteImages?
      f.options.assist(r,tick):f.receipt(r,{answer:text})}),/没有对应摘录/);
    assert.equal(f.events.findLast(e=>e.photoCheckpoint).photoCheckpoint.length,1);
  }
});
test('a cited earlier batch must still be visible and in the same project',async()=>{
  const f=fixture(1);
  const prior={...f.turn,id:'earlier',media:{photoBrief:'briefing',imageIds:['unselected']},
    result:{photoPages:[{number:1,fileId:'unselected',text:'首图信息',method:'vision'}]}};
  f.note.studio.turns.unshift(prior);
  const result=await composeStudio(f.input,f.options);
  assert.equal(result.photoPages[0].number,2);
  assert.equal(result.shape.answer,answer);
  prior.memoryScope='different';
  await assert.rejects(composeStudio(f.input,f.options),/没有对应摘录/);
});
test('automatic export skips opt-outs and clarification without creating a new eligible conversation',async()=>{
  const f=fixture(1,'notes');
  f.turn.result=await composeStudio(f.input,f.options);
  const requests=()=>photoArchiveRequests(f.library,Date.parse(at)-1);
  assert.equal(requests().length,1);
  f.note.studio.turns.push({id:'later',at,question:'仅作跟进',result:{shape:{answer:'内容'}}});
  for(const q of ['只分析不要入库','看图，不用同步到知识库','不要自动另存','不需要归档','请别存入知识库']){
    f.turn.question=q;
    assert.deepEqual(requests(),[],q);
  }
  f.turn.question='总结并入库';
  f.turn.result.clarification=true;
  assert.deepEqual(requests(),[]);
  f.turn.result.clarification=false;
  f.note.studio.turns[1].question='别同步';
  assert.deepEqual(requests().map(r=>r.turnId),[f.turn.id]);
});

test('explicit continuation recovers a verified photo prefix even after an old contextless clarification',async()=>{
  const {note,input,options,requests,events,turn,reads}=fixture(15,'notes');
  await assert.rejects(composeStudio(input,{...options,assist:async(r,tick)=>{
    if(requests.length===1)throw Error('测试连接中断');
    return options.assist(r,tick);
  }}),/测试连接中断/);
  turn.error='测试连接中断';
  turn.photoCheckpoint=events.find(e=>e.photoCheckpoint)?.photoCheckpoint;
  assert.equal(turn.photoCheckpoint.length,4);
  const continued={...turn,id:randomUUID(),error:undefined,photoCheckpoint:undefined,
    continuation:{turnId:turn.id,text:'继续'}};
  note.studio.turns.push({id:randomUUID(),question:'继续',mode:'note',result:{shape:{answer:'你想继续哪项任务？'}}},continued);
  const result=await composeStudio({...input,requestId:continued.id},options);
  assert.deepEqual(requests.map(r=>r.noteImages?.length??0),[4,4,4,3,0]);
  assert.deepEqual(reads.slice(-15),input.imageIds);
  assert.deepEqual(result.photoPages.map(p=>p.fileId),input.imageIds);
  const final=requests.at(-1).prompt;
  assert.ok(final.startsWith(turn.question));
  assert.ok(!final.includes('哪项任务'));
  for(let i=1;i<=15;i++)assert.equal(final.split('信号'+i+'号').length,2);
});
