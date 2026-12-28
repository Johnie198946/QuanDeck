import {createHash} from 'node:crypto';
import {lstat,mkdir,mkdtemp,open,realpath,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {verifiedPhoto} from './note-question-images.mjs';
import {photoExtension} from './photo-brief.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const identity=info=>String(info.dev)+'/'+String(info.ino);
const enc=new TextEncoder();
const changed='笔记或知识库已变化，未另存。请核对后重试。';
const conflict='知识库中的同名副本已变化，已保留原文件。';
const plain=value=>String(value||'').replace(/!\[/gu,'！[').replace(/</gu,'&lt;');
const line=value=>plain(value).replace(/[\r\n]+/gu,' ').trim();

// Only new, completed photo work and its follow-ups are eligible. A
// project binding, automatic-save cutoff or folder change starts a new scope.
// Never expand the scope to a previously existing note or unrelated files.
// A per-turn refusal can only narrow the configured automatic scope. A
// positive request in the note never enables or connects a vault.
const keepLocal=/(?:不|别|无需|不必|禁止)(?:要|用|需要|必|再|自动|把.{0,12}){0,3}(?:入库|归档|另存|同步|[写存放加导].{0,5}知识库)|仅保存在笔记|只存(?:在)?本地/u;
const eligible=t=>t.result&&!t.result.clarification&&!keepLocal.test(t.question)&&!t.error&&!t.stopped&&!t.dismissed&&!t.workspace&&!t.impact&&!t.memoryOmitted&&!t.direct;
export function photoArchiveRequests(library,since){
  const pending=[];
  for(const note of library?.notes??[]){
    if(note.archivedAt||library.deletedNoteIds?.includes(note.id)||note.studio?.kind!=='note')continue;
    const owners=new Set();
    for(const t of note.studio.turns){
      if(!eligible(t)||!(Date.parse(t.at)>=since))continue;
      const owner=t.memoryScope??t.work?.owner??'';
      if(t.media?.photoBrief&&t.result.photoPages?.length)owners.add(owner);
      if(!owners.has(owner))continue;
      if(!t.result.shape?.answer&&!t.result.work?.answer)continue;
      pending.push({noteId:note.id,revision:note.revision,updatedAt:note.updatedAt,turnId:t.id});
    }
  }
  return pending;
}

// Each batch is immutable. Append only the new turn to the vault. This
// avoids duplicating hundreds of megabytes on every text follow-up.
function snapshot(note,turnId){
  const turn=note.studio?.turns?.find(t=>t.id===turnId);
  if(!turn||!eligible(turn))throw Error(changed);
  const pictures=new Map();
  const pages=turn.result.photoPages;
  const ids=turn.media?.imageIds??[];
  if(turn.media?.photoBrief&&(!pages?.length||pages.length!==ids.length||
    pages.some((p,i)=>p.fileId!==ids[i])))throw Error(changed);
  const clips=turn.media?.photoBrief?(note.studio.clips||[]).map(c=>[line(c.title),plain(c.body),plain(c.url)].filter(Boolean).join('\n')):[];
  const sections=[['# '+line(note.title),turn.media?.photoBrief?'## 照片整理':'## 后续对话',plain(turn.question),
    ...clips,plain(turn.result.work?.answer||turn.result.shape.answer)].filter(Boolean).join('\n\n')];
  for(const [i,id] of ids.entries()){
    const file=note.attachments.find(f=>f.id===id);
    if(!file||!/^image\/(?:png|jpeg|webp|gif|hei[cf])$/iu.test(file.type))throw Error(changed);
    pictures.set(id,file);
    const page=pages?.[i];
    sections.push({id,label:page?'图 '+page.number:'对话图片 '+(i+1),text:page?.text,uncertain:page?.uncertain});
  }
  return {pictures,sections};
}

// Split only at paragraph or character boundaries below the vault's 96 KiB
// per-file scan limit. Adjacent files remain linked and separately searchable.
function documents(title,sections,images){
  const parts=[];
  for(const item of sections){
    if(typeof item==='string'){parts.push(item);continue}
    const {name,filename}=images.get(item.id);
    parts.push('### '+item.label+' · '+line(name),'!['+item.label+']('+filename+')',
      plain(item.text),item.uncertain?'待核对 · '+plain(item.uncertain):'');
  }
  const pages=[];
  let size=0,body='';
  for(const para of parts.filter(Boolean)){
    for(const chunk of para.match(/[\s\S]{1,18000}/gu)??[]){
      const length=enc.encode(chunk).length+2;
      if(size+length>88000){pages.push(body);size=0;body=''}
      body+=chunk+'\n\n';size+=length;
    }
  }
  if(body)pages.push(body);
  const name=i=>'note-'+String(i+1).padStart(2,'0')+'.md';
  return pages.map((page,i)=>[name(i),Buffer.from([i?'# '+line(title)+' · '+(i+1):'',page,
    [i?'[上篇]('+name(i-1)+')':'',i+1<pages.length?'[下篇]('+name(i+1)+')':''].filter(Boolean).join(' · ')
  ].filter(Boolean).join('\n\n')+'\n')]);
}

export async function archivePhotoNote({current,valid,directory,safeName,readNote,readAttachment,request}){
  const {noteId,revision,turnId,updatedAt}=request||{};
  if(typeof noteId!=='string'||!noteId||typeof turnId!=='string'||!turnId||
    !Number.isSafeInteger(revision)||typeof updatedAt!=='string'||!valid())throw Error(changed);
  const guard=()=>{
    const note=valid()&&readNote(noteId);
    if(!note||note.id!==noteId||note.archivedAt||note.revision!==revision||note.updatedAt!==updatedAt)
      throw Error(changed);
    return note;
  };
  const note=guard();
  const {pictures,sections}=snapshot(note,turnId);
  const slug=hash(JSON.stringify([noteId,turnId])).slice(0,16);
  const folder=safeName(note.studio.turns.find(t=>t.id===turnId).question?.split('\n')[0]||note.title)+' '+slug;
  let parent=current.root;
  await directory(parent,current.pin);
  for(const part of ['QuanDeck','照片笔记']){
    parent=path.join(parent,part);
    if(!valid())throw Error(changed);
    await mkdir(parent,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e});
    await directory(parent);
  }
  const pin=identity(await directory(parent));
  const target=path.join(parent,folder);
  const existing=await lstat(target).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false});
  // A user may edit the exported copies. Leave an existing batch alone.
  if(existing){
    await directory(target);
    const info=await lstat(path.join(target,'note-01.md'));
    if(!info.isFile()||info.nlink!==1)throw Error(conflict);
    return {existing:true,folder:'QuanDeck/照片笔记/'+folder};
  }
  const output=await mkdtemp(path.join(parent,'.photos-'));
  const outPin=identity(await directory(output));
  let committed=false;
  const verify=async()=>{
    await directory(current.root,current.pin);
    await directory(parent,pin);
    await directory(output,outPin);
    if(!valid())throw Error(changed);
  };
  const write=async(name,bytes)=>{
    await verify();
    const filename=path.join(output,name);
    const handle=await open(filename,'wx',0o600);
    try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
  };
  try{
    const images=new Map(),saved=new Set();
    for(const file of pictures.values()){
      if(!valid())throw Error(changed);
      const bytes=await verifiedPhoto(file,readAttachment);
      const filename='photo-'+hash(bytes).slice(0,24)+photoExtension(file,bytes);
      if(!saved.has(filename))await write(filename,bytes);
      saved.add(filename);images.set(file.id,{name:file.name,filename});
    }
    const docs=documents(note.title,sections,images);
    for(const [name,bytes] of docs)await write(name,bytes);
    await verify();guard();
    if(await lstat(target).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false}))throw Error(conflict);
    guard();
    await rename(output,target);
    committed=true;
    return {existing,images:images.size,documents:docs.length,folder:'QuanDeck/照片笔记/'+folder};
  }finally{
    if(!committed){
      const ours=await directory(output,outPin).then(()=>true,()=>false);
      if(ours)await rm(output,{recursive:true,force:true});
    }
  }
}
