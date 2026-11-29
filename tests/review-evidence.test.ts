import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { noteTaskKey } from '../src/data/noteTaskSource';
import { retainedReviewResult, reviewEvidenceArtifact } from '../src/data/reviewEvidence';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunInput } from '../src/data/runtimeContracts';

async function verify() {
  const directory=mkdtempSync(join(tmpdir(),'quandeck-review-replay-'));
  const {createLocalStore}=createRequire(resolve('package.json'))('./desktop/app/local-store.mjs');
  const store=createLocalStore(directory);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:store.storage});
  const disk=new DatabaseSync(store.file,{readOnly:true});
  const immutableContexts=()=>disk.prepare("SELECT project,id,payload,sha256 FROM immutable_facts WHERE collection='contextPackages' ORDER BY project,id").all();
  const base = new LocalWorkdeckDataSource({
    managedWorkspace:async()=>'/review-fixture',
    prepareProjectWorkspace:async(path,bindings={},_project,agentId)=>({workspacePath:path,issues:[],
      bindings:agentId ? {...bindings,[agentId]:{connectionId:'local',projectPath:path,tool:'codex'}} : bindings}),
  });
  let notify: (event:RuntimeEvent)=>void = ()=>{}, sequence=0;
  const calls:RuntimeRunInput[]=[];
  const driver:RuntimeDriver = {
    subscribe:listener=>{notify=listener;return ()=>{};}, scan:async()=>[],
    run:async input=>{calls.push(input);return {...input,runId:'run-'+calls.length,sessionId:'native-'+calls.length,acceptedAt:new Date().toISOString()};},
    control:async()=>{throw Error('A retained review must not require provider control');},
  };
  const runtime=createRuntimeDataSource(base,driver);
  try {
    const project=(await base.createProject({name:'复核证据'})).projectId!;
    await base.registerAgent({id:'codex',name:'Codex',short:'C',color:'#333333'});
    const makeTask=async(text:string,note:string)=>(await base.createTaskWithAttachments(text,[],project,{
      title:text,key:noteTaskKey(note,0,text),noteSource:{noteId:note,lineIndex:0},dispatch:{agentId:'codex',logic:[]},
    })).taskId!;
    const owner=await makeTask('实现清单','source'), reviewer=await makeTask('验证新清单','reviewer');
    const submit=async(sid:string,kind:string,payload:Record<string,unknown>)=>{
      const s=(await base.load()).sessions[sid], rt=s.runtime!, id='reply-'+ ++sequence;
      const reply={id,text:'<quandeck-submission>'+JSON.stringify({schemaVersion:'quandeck.runtime.v1',
        idempotencyKey:id,binding:rt.collaboration,kind,payload})+'</quandeck-submission>'};
      notify({id,runId:rt.runId!,sessionId:s.source!.sessionId,sequence,at:new Date().toISOString(),
        reply,status:'waiting_reply',turnCompleted:true});
      await runtime.flushRuntime();
    };
    const a=(await runtime.dispatchProjectTask(project,owner,'codex')).sessionId!;
    await submit(a,'result',{title:'交回清单',body:'清单共有三项。',sourceIds:[]});
    const artifact=(await base.load()).collaboration!.artifacts.find(row=>row.key===owner)!;
    const b=(await runtime.dispatchProjectTask(project,reviewer,'codex')).sessionId!;
    await submit(b,'checkpoint',{completed:[],remaining:['复核变更'],note:'等待交付',
      overlap:{taskId:owner,mine:'验证新清单',theirs:'实现清单',reason:'以清单交付为依据',waitForResult:true}});
    await submit(b,'result',{title:'清单复核',body:'交付记录和三项要求都相符。',sourceIds:[artifact.id]});
    const before=await base.load();
    assert.equal(before.sessions[b].runtime?.submissionIssue?.code,'REFERENCE_INVALID');
    assert.ok(retainedReviewResult(before,before.sessions[b],artifact.id));
    const changed=structuredClone(before);
    changed.collaboration!.artifacts.find(row=>row.id===artifact.id)!.body+='changed';
    assert.equal(retainedReviewResult(changed,changed.sessions[b],artifact.id),undefined);
    const stale=structuredClone(before);
    stale.collaboration!.tasks[reviewer].claimEpoch++;
    assert.equal(retainedReviewResult(stale,stale.sessions[b],artifact.id),undefined);
    const replaced=structuredClone(before);
    replaced.collaboration!.tasks[owner].latestSubmissionId='another-version';
    assert.equal(retainedReviewResult(replaced,replaced.sessions[b],artifact.id),undefined);
    const mixed=structuredClone(before);
    mixed.sessions[b].runtime!.context.prompt+='modified';
    assert.equal(retainedReviewResult(mixed,mixed.sessions[b],artifact.id),undefined);
    assert.equal(retainedReviewResult(before,before.sessions[b],'foreign-artifact'),undefined);
    const persistedContexts=immutableContexts();
    assert.ok(persistedContexts.length>=2);
    await runtime.syncReviewDependencies();
    await runtime.syncReviewDependencies();
    const after=await base.load(), receipts=after.collaboration!.artifacts.filter(row=>row.key===reviewer);
    assert.equal(after.collaboration!.tasks[reviewer].status,'in_review');
    assert.equal(receipts.length,1);
    assert.deepEqual(receipts[0].sourceIds,[artifact.id]);
    assert.equal(after.sessions[b].source!.sessionId,before.sessions[b].source!.sessionId);
    assert.equal(calls.length,2);
    assert.deepEqual(immutableContexts(),persistedContexts);
    assert.equal(store.readProject(project).collaboration.tasks[reviewer].status,'in_review');
    assert.equal(disk.prepare('PRAGMA quick_check').get()?.quick_check,'ok');
    const context=after.collaboration!.contextPackages.find(p=>p.id===after.sessions[b].runtime!.collaboration!.contextPackageId)!;
    const original=before.collaboration!.contextPackages.find(p=>p.id===context.id)!;
    assert.deepEqual(context,original,'Desktop dispatch contexts are immutable after their first transaction.');
    assert.equal(receipts[0].reviewEvidence?.artifactId,artifact.id);
    assert.ok(receipts[0].reviewEvidence?.recoveredFrom?.checkpointId);
    assert.equal(receipts[0].reviewEvidence?.recoveredFrom?.messageId,before.sessions[b].runtime!.finalReplyId);
    const forged={...context,reviewEvidence:{...receipts[0].reviewEvidence!,projectId:'foreign-project'}};
    assert.equal(reviewEvidenceArtifact(after,forged),undefined);
    console.log('Retained review replay, original session, immutable version and scope checks passed.');
  } finally {
    runtime.dispose();disk.close();store.close();rmSync(directory,{recursive:true,force:true});
  }
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
