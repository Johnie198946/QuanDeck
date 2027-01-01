import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {blankNote,emptyKnowledge} from '../src/data/knowledgeNotes';
import {
  activeDraftText,discardNoteDraft,editDraft,flushDraft,flushDraftScratch,
  noteDraftSession,unpublishedNotes,uploadNoteFiles,type DraftSession,
} from '../src/components/knowledge/noteDraft';

// A deterministic renderer clock. The fake desktop stores opaque handles only.
let now=0,sequence=0,seals=0,fail=false;
const timers=new Map<number,{at:number;run:()=>void}>();
const values=new Map<string,string>();
const note={...blankNote('saved'),title:'准备',body:'原文'};
let library=JSON.stringify({...emptyKnowledge(),notes:[note]});
function storage(){
  const store:Record<string,string>={};
  Object.defineProperties(store,{
    getItem:{value:(key:string)=>store[key]??null},
    setItem:{value:(key:string,value:string)=>{store[key]=value}},
    removeItem:{value:(key:string)=>{delete store[key]}},
  });
  return store as unknown as Storage;
}
const host=Object.assign(new EventTarget(),{
  setTimeout(run:()=>void,ms:number){timers.set(++sequence,{at:now+ms,run});return sequence},
  clearTimeout(id:number){timers.delete(id)},
  quandeckDesktop:{
    readKnowledge:async()=>library,
    compareKnowledge:async(before:string,next:string)=>{
      if(before!==library)return false;
      library=next;
      return true;
    },
    protectDraft(op:string,key:string,value:string){
      if(op==='open')return values.get(key+value);
      if(fail)return null;
      const id='qdv1:'+ ++seals;
      values.set(key+id,value);
      return id;
    },
  },
});
Object.assign(globalThis,{window:host,sessionStorage:storage(),localStorage:storage()});
Object.defineProperty(performance,'now',{value:()=>now});
function advance(ms:number){
  const stop=now+ms;
  for(;;){
    const due=[...timers].filter(([,t])=>t.at<=stop).sort((a,b)=>a[1].at-b[1].at)[0];
    if(!due)break;
    now=due[1].at;
    timers.delete(due[0]);
    due[1].run();
  }
  now=stop;
}
function scratch(session:DraftSession){
  const key=session.scratchKey,token=localStorage.getItem(key);
  assert.ok(token?.startsWith('qdv1:'));
  return JSON.parse(values.get(key+token)!);
}
async function checkPreviewLifetime(reopen:boolean){
  const session=noteDraftSession(blankNote(reopen?'reopened':'closed'),false);
  const stop=session.observe(()=>{});
  const file=new File(['preview'],'图.png',{type:'image/png'});
  const id='picture-'+session.noteId;
  let finishImport!:()=>void, preview='';
  const desktop=host.quandeckDesktop;
  const compare=desktop.compareKnowledge;
  Object.assign(desktop,{
    importNoteFile:()=>new Promise(resolve=>{
      finishImport=()=>resolve({id,name:file.name,type:file.type,size:file.size});
    }),
  });
  const upload=uploadNoteFiles(session,[file],(_,url,placeholder)=>{
    preview=url;
    editDraft(session,{body:'![图](attachment:'+placeholder+')'});
  },()=>{});
  stop();
  await Promise.resolve();
  assert.equal(resolveObjectURL(preview)?.size,file.size,'the import is still running');
  finishImport();
  assert.deepEqual(await upload,[]);
  desktop.compareKnowledge=async()=>{throw new Error('disk full')};
  try { await assert.rejects(flushDraft(session,true),/disk full/); }
  finally { desktop.compareKnowledge=compare; }
  assert.equal(session.previews.get(id),preview);
  assert.ok(resolveObjectURL(preview),'a failed save keeps the only local preview');
  const unsubscribe=reopen?session.observe(()=>{}):undefined;
  const stored=await flushDraft(session,true);
  assert.equal(stored?.attachments[0]?.id,id);
  assert.equal(stored?.body,'![图](attachment:'+id+')');
  if(unsubscribe){
    unsubscribe();
    const stopAgain=session.observe(()=>{});
    await Promise.resolve();
    assert.ok(resolveObjectURL(preview),'a synchronous remount still needs the image');
    stopAgain();
    await Promise.resolve();
  }
  assert.equal(session.previews.size,0);
  assert.equal(resolveObjectURL(preview),undefined);
}
async function test(){
  const saved=noteDraftSession(note,true);
  const live=activeDraftText(note.id)!;
  for(const letter of '即时输入')editDraft(saved,{body:saved.view.body+letter},'typing');
  assert.equal(live.read(note.revision)?.body,'原文即时输入');
  assert.equal(seals,0);
  advance(159);
  assert.equal(seals,0);
  advance(1);
  assert.equal(scratch(saved).body,'原文即时输入');
  assert.equal(seals,1);
  for(let i=0;i<6;i++){
    editDraft(saved,{title:'标题'+i},'typing');
    advance(100);
  }
  assert.equal(seals,2,'continuous typing cannot starve the checkpoint');
  assert.equal(scratch(saved).title,'标题5');
  editDraft(saved,{body:'马上切换窗口'},'typing');
  flushDraftScratch(saved);
  flushDraftScratch(saved);
  assert.equal(scratch(saved).body,'马上切换窗口');
  assert.equal(seals,3);
  editDraft(saved,{body:'排版前'},'typing');
  editDraft(saved,{body:'**排版后**'});
  assert.equal(scratch(saved).body,'**排版后**');
  advance(1000);
  assert.equal(seals,4,'no stale timer after a structural edit');

  fail=true;
  editDraft(saved,{body:'保护失败后仍可重试'},'typing');
  advance(160);
  assert.match(saved.view.error!,/草稿/);
  assert.equal(scratch(saved).body,'**排版后**');
  fail=false;
  editDraft(saved,{body:'正在保存的内容'},'typing');
  const writing=flushDraft(saved);
  assert.equal(scratch(saved).body,'正在保存的内容','checkpoint before the first await');
  editDraft(saved,{body:'保存过程中输入的最后一句'},'typing');
  const drain=flushDraft(saved,true);
  assert.equal(scratch(saved).body,'保存过程中输入的最后一句','checkpoint while a save is in flight');
  await writing;
  await drain;
  advance(1000);
  assert.equal(JSON.parse(library).notes[0].body,'保存过程中输入的最后一句');
  assert.equal(localStorage.getItem(saved.scratchKey),null);
  assert.equal(live.dirty,false);

  const fresh=noteDraftSession(blankNote('new'),false);
  editDraft(fresh,{body:'新笔记'},'typing');
  assert.equal(unpublishedNotes(new Set())[0].title,'新笔记');
  editDraft(fresh,{body:'新笔记标题'},'typing');
  advance(160);
  assert.equal(unpublishedNotes(new Set())[0].title,'新笔记标题');
  editDraft(fresh,{body:'删除后不能复活'},'typing');
  discardNoteDraft(fresh.noteId);
  advance(1000);
  assert.equal(localStorage.getItem(fresh.scratchKey),null);
  assert.deepEqual(unpublishedNotes(new Set()),[]);
  await checkPreviewLifetime(false);
  await checkPreviewLifetime(true);
  assert.equal(timers.size,0);
  console.log('Note typing checkpoints, recovery, flush during save and deletion passed');
}
void test().catch(error=>{console.error(error);process.exitCode=1});
