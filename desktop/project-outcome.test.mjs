import {readOutcomeMaterials} from './app/outcome-materials.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {createProjectOutcomeOrganizer} from './app/project-outcome.mjs';

function fixture(options={}) {
  const timers=new Set(),events=[],requests=[],writes=[];
  const projects=new Map(['one','two'].map(id=>[id,{project:{id},result:'old'}]));
  let library={notes:[],clips:{}}, connected=true;
  const domain={
    incompleteCalendarDays:output=>output==='missing'?[2]:[],
    projectAnalysisNoteId:id=>'analysis-'+id,
    changedOutcomeProjects:(before,after)=>Object.keys(after.clips).filter(id=>before.clips[id]!==after.clips[id]),
    outcomeGuideSources:(snapshot,library)=>{
      const sourceKey=[snapshot.result,library.clips[snapshot.project.id]].join('/');
      return {attachments:options.attachments,sources:sourceKey==='/'?[]:[sourceKey],sourceKey,...options.automaticInputs?.(snapshot,library)};
    },
    outcomeGuideRequest:(_,input,excerpts)=>({prompt:excerpts?JSON.stringify(excerpts):input.sourceKey}),
    readOutcomeGuide:(output,id,input)=>({id,body:output,sourceKey:input.sourceKey}),
    applyProjectOutcome(next,snapshot,previous,guide){
      const id=this.projectAnalysisNoteId(snapshot.project.id);
      const note=next.notes.find(row=>row.id===id);
      assert.equal(previous,note?.projectOutcome?.id);
      if(note)note.projectOutcome=guide;
      else next.notes.push({id,projectOutcome:guide});
      return guide;
    },
  };
  const worker=createProjectOutcomeOrganizer({
    ...options,domain,available:id=>projects.has(id),readProject:id=>projects.get(id),
    readKnowledge:()=>structuredClone(library),writeKnowledge:next=>{writes.push(next);library=next;},
    connection:()=>connected?{tool:'codex',connectionId:'fixture'}:undefined,progress:event=>events.push(event),
    assist:(request,progress,{signal})=>new Promise((resolve,reject)=>{
      progress({stage:'responding'});
      signal.addEventListener('abort',()=>reject(signal.reason));
      requests.push({request,fail:()=>reject(Error('agent unavailable')),finish:(output=request.prompt)=>resolve({...request,output,
        toolPolicy:'read-only-isolated',sourceSessionId:'s',contextPolicy:'new-isolated-session'})});
    }),
    schedule:callback=>{timers.add(callback);return callback;},cancel:callback=>timers.delete(callback),
  });
  const refresh=()=>worker.projectsChanged([...projects.values()]);
  refresh();
  return {worker,projects,events,requests,writes,refresh,timers,connect:value=>{connected=value;worker.reconnect();},
    async flush(){
      for(const callback of [...timers]){timers.delete(callback);callback();}
      await tick();
    },
    clip(value){
      const before=structuredClone(library);
      library.clips.one=value;
      worker.knowledgeChanged(before,library);
    },
    result(value,id='one'){projects.set(id,{...projects.get(id),result:value});refresh();},
  };
}

test('Intake alone never starts a background draft or restart job, and progress still does',async()=>{
  let saved;
  const f=fixture({savePending:ids=>{saved=ids},automaticInputs:({result})=>({
    automaticKey:result==='progress'?'new':'base',awaitingEvidence:result==='plan'
  })});
  f.result('plan');
  await f.flush();
  assert.equal(f.requests.length,0);
  f.result('more-jobs');
  await f.flush();
  assert.equal(f.requests.length,0);
  f.result('progress');
  await f.flush();
  assert.equal(f.requests.length,1);
  f.requests[0].finish();
  await tick();
  f.result('plan','two');
  f.worker.stop();
  assert.deepEqual(saved,[]);
});

test('Baseline, irrelevant edits and coalesced changes call only the affected project once',async()=>{
  const f=fixture();
  assert.equal(f.timers.size,0);
  f.result('old','two');
  await f.flush();
  assert.equal(f.requests.length,0);
  f.clip('a'); f.clip('ab'); f.result('new'); f.clip('abc');
  assert.equal(f.timers.size,1);
  await f.flush();
  assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].request.projectId,'one');
  assert.equal(f.requests[0].request.prompt,'new/abc');
  const manual=f.worker.generate('one','manual');
  f.requests[0].finish();
  const guide=await manual;
  assert.equal(guide.body,'new/abc');
  assert.equal((await f.worker.generate('one','manual2')).id,guide.id);
  assert.equal(f.writes.length,1);
  assert.deepEqual(f.events.map(row=>row.stage),['started','responding','saved']);
  assert.ok(f.events.every(row=>row.automatic && row.projectId==='one'));
  f.result('new'); await f.flush();
  assert.equal(f.requests.length,1);
});

test('In-flight changes invalidate the stale response and rerun exactly once with the latest sources',async()=>{
  const f=fixture();
  f.result('first'); await f.flush();
  f.clip('changed'); f.clip('final'); await f.flush();
  assert.equal(f.requests.length,1);
  f.requests[0].finish(); await tick();
  assert.equal(f.writes.length,0);
  await f.flush();
  assert.equal(f.requests.length,2);
  assert.equal(f.requests[1].request.prompt,'first/final');
  f.requests[1].finish(); await tick(); await f.flush();
  assert.equal(f.writes.length,1);
  assert.equal(f.requests.length,2);
});

test('Offline edits resume after connection, failure leaves the last good edition and allows manual retry',async()=>{
  const f=fixture();
  f.connect(false);
  f.clip('original'); await f.flush();
  assert.equal(f.requests.length,0);
  f.connect(true); await f.flush();
  f.requests[0].finish(); await tick();
  f.clip('update'); await f.flush();
  f.requests[1].fail(); await tick(); await f.flush();
  assert.equal(f.events.at(-1).stage,'failed');
  assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].notes[0].projectOutcome.body,'old/original');
  assert.equal(f.requests.length,2);
  const retry=f.worker.generate('one','manual');
  await tick(); f.requests[2].finish();
  assert.equal((await retry).body,'old/update');
  assert.equal(f.writes.length,2);
});

test('A manual request consumes the pending change. Deletion and shutdown cannot revive it.',async()=>{
  const f=fixture();
  f.clip('changed');
  const manual=f.worker.generate('one','retry');
  const ended=assert.rejects(manual,/aborted/i);
  await f.flush();
  assert.equal(f.requests.length,1);
  f.projects.delete('one');f.refresh();
  await ended;
  f.result('latest','two');
  f.worker.stop();await f.flush();
  assert.equal(f.requests.length,1);
  assert.equal(f.writes.length,0);
});

test('Quit retains unfinished work only and resume ignores deleted projects',async()=>{
  let resume=[];
  const f=fixture({savePending:ids=>{resume=ids;}});
  f.result('old','two');
  f.clip('new information');
  f.worker.stop();
  assert.deepEqual(resume,['one']);
  const next=fixture({resume:[...resume,'deleted']});
  await next.flush();
  assert.deepEqual(next.requests.map(row=>row.request.projectId),['one']);
  next.requests[0].finish();
  await tick();
  assert.equal(next.writes.length,1);
});

test('A missing calendar interval gets one correction from the Agent before the guide is saved',async()=>{
  const f=fixture();
  const pending=f.worker.generate('one','missing-slots');
  await tick();
  f.requests[0].finish('missing');
  await tick();
  assert.equal(f.writes.length,0);
  assert.equal(f.requests.length,2);
  assert.match(f.requests[1].request.prompt,/第 2 天.*起止时间.*estimated/);
  assert.notEqual(f.requests[1].request.requestId,f.requests[0].request.requestId);
  f.requests[1].finish({template:'travel'});
  const saved=await pending;
  assert.equal(saved.id,'missing-slots');
  assert.equal(f.writes.length,1);
});

test('management reads only selected file handles, reports corrupt and partial files, and enforces the budget',async()=>{
  const bytes=Buffer.from('参考材料');
  const file={id:'same',name:'初稿.txt',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  const reads=[];
  const result=await readOutcomeMaterials([{sourceId:'S1',knowledge:false,files:[file,file,{...file,name:'未知.bin'}]},
    {sourceId:'S2',knowledge:true,files:[file,{...file,id:'unknown',name:'未知.bin'},
      ...Array.from({length:42},(_,i)=>({id:'big'+i,name:i+'.md',size:8000}))]}],async(knowledge,id)=>{
        reads.push([knowledge,id]);
        return id==='same'?(knowledge?Buffer.alloc(bytes.length):bytes):Buffer.alloc(8000,65);
      });
  assert.deepEqual(reads.slice(0,2),[[false,'same'],[true,'same']]);
  assert.deepEqual(result.slice(0,4).map(item=>item.status),['read','failed','unsupported','partial']);
  assert.equal(result[0].text,'参考材料');
  assert.equal(result.at(-1).status,'not-read');
  assert(result.reduce((sum,item)=>sum+(item.text?.length??0),0)<=36000);
  assert(!JSON.stringify(result).includes(file.sha256));
  const aborted=AbortSignal.abort();
  await assert.rejects(readOutcomeMaterials([{sourceId:'S1',knowledge:false,files:[file]}],()=>bytes,aborted),{name:'AbortError'});
});

test('management supplies file excerpts to the isolated analysis only and persists the read status',async()=>{
  const bytes=Buffer.from('工作底稿正文内容');
  const file={id:'a-file',name:'底稿.md',size:bytes.length};
  const {worker,requests,writes}=fixture({attachments:[{sourceId:'S1',knowledge:true,files:[file]}],
    readAttachment:async(id,knowledge,fileId)=>{
      assert.deepEqual([id,knowledge,fileId],['one',true,'a-file']);
      return bytes;
    }});
  const pending=worker.generate('one','manual');
  await tick();
  assert.equal(JSON.parse(requests[0].request.prompt)[0].text,bytes.toString());
  requests[0].finish('分析结果');
  const guide=await pending;
  assert.deepEqual(guide.coverage,[{sourceId:'S1',name:'底稿.md',status:'read'}]);
  assert(!JSON.stringify(writes).includes(bytes.toString()));
  worker.stop();
});

test('original HTML is static text only, with hidden containers, code and attributes omitted',async()=>{
  const html=Buffer.from('<!doctype html><html><head><title>secret title</title><style>secret css</style></head>'+
    '<body><h1>候选清单</h1><article data-x="1>2">甲 &amp; 乙</article><script>secret code</script>'+
    '<div hidden><b>secret markup</b></div><aside style="display: none">secret</aside>'+
    '<template>secret</template><img src="data:image/png;base64,secret"><p>共 16 项</p></body></html>');
  const file={id:'source',name:'项目.HTM',size:html.length,sha256:createHash('sha256').update(html).digest('hex')};
  const [row]=await readOutcomeMaterials([{sourceId:'S1',knowledge:false,files:[file]}],()=>html);
  assert.equal(row.text,'候选清单\n甲 & 乙\n共 16 项');
  assert.equal(row.status,'read');
  const [broken]=await readOutcomeMaterials([{sourceId:'S1',knowledge:false,files:[file]}],()=>Buffer.alloc(html.length));
  assert.equal(broken.status,'failed');
  assert.equal(broken.text,undefined);
});

test('file preview stays local and a changed file cannot be sent using stale approval',async()=>{
  let bytes=Buffer.from('first');
  const file={id:'doc',name:'需求.md',size:bytes.length};
  const f=fixture({attachments:[{sourceId:'S1',knowledge:false,files:[file]}],
    automaticInputs:()=>({confirmFiles:true,fileKeys:['revision'],hasText:false}),
    readAttachment:()=>bytes});
  f.result('changed');
  await f.flush();
  f.connect(false);
  const local=await f.worker.preview('one');
  assert.equal(local.files[0].text,'first');
  assert.equal(f.requests.length,0);
  assert.equal(f.writes.length,0);
  f.connect(true);
  await assert.rejects(f.worker.generate('one','unapproved'),/核对/);
  bytes=Buffer.from('later');
  await assert.rejects(f.worker.generate('one','outdated',undefined,local.proof),/不一致/);
  assert.equal(f.requests.length,0);
  const next=await f.worker.preview('one');
  const pending=f.worker.generate('one','approved',undefined,next.proof);
  await tick();
  assert.equal(f.requests.length,1);
  assert.equal(JSON.parse(f.requests[0].request.prompt)[0].text,'later');
  f.requests[0].finish('汇报');
  const guide=await pending;
  assert.deepEqual(guide.coverage,[{sourceId:'S1',name:'需求.md',fileKey:'revision',status:'read',characters:5}]);
  assert(!JSON.stringify(f.writes).includes('later'));
  f.worker.stop();
});

test('an unreadable file cannot produce a report from just its name',async()=>{
  const f=fixture({attachments:[{sourceId:'S1',knowledge:true,files:[{id:'file',name:'正文.bin',size:5}]}],
    automaticInputs:()=>({confirmFiles:true,hasText:false}),readAttachment:()=>Buffer.alloc(5)});
  const preview=await f.worker.preview('one');
  assert.equal(preview.files[0].status,'unsupported');
  await assert.rejects(f.worker.generate('one','empty',undefined,preview.proof),/没有读到/);
  assert.equal(f.requests.length,0);
  assert.equal(f.writes.length,0);
  f.worker.stop();
});
