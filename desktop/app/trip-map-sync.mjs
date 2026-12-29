import {createHash,randomUUID} from 'node:crypto';
import {mapLink} from './trip-map-link.mjs';
import {shareVenue} from './trip-map-venue.mjs';
import {imageType} from './note-question-images.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const failure=(sync)=>Object.assign(Error('地图同步未完成'),{sync});
const transient=e=>!e?.status||[408,429,500,502,503,504].includes(e.status);
const title=text=>String(text||'').normalize('NFKC').replace(/[<>:"/\\|?*\p{C}]/gu,' ').trim().slice(0,64);
const snapshotKey=(id,type,key)=>hash([id,type,key]);
const sameSource=url=>mapLink(url)?.url;
const timeLimit=15*60000;

function entries(note){
  const rows=new Map();
  if(note?.archivedAt||note?.studio?.kind!=='travel')return rows;
  const {studio,id}=note;
  for(const place of studio.userPlaces||[]){
    const url=sameSource(place.capture?.url);
    if(!url||!place.capture?.version||place.added?.hidden||!studio.favorites.includes(place.key))continue;
    const {name,local,kind,point,profile,capture}=place;
    const {intro,play,address,hours,fee,transport,tips}=profile||{};
    const data={name,local,kind,title:capture.title,point,intro,play,address,hours,fee,transport,tips,
      source:url,album:capture.album};
    rows.set(snapshotKey(id,'place',place.key),{type:'place',url,version:capture.version,data});
  }
  for(const route of studio.mapRoutes||[]){
    if(mapLink(route.url)?.kind!=='route'||!route.version)continue;
    const {version,...data}=route;
    rows.set(snapshotKey(id,'route',route.url),{type:'route',version,data});
  }
  return rows;
}

function changed(before,after){
  const old=entries(before),next=entries(after),tasks=[];
  for(const [key,value] of next){
    const previous=old.get(key);
    if(!previous||previous.version!==value.version||hash(previous.data)!==hash(value.data))tasks.push([key,value]);
  }
  // A deliberate removal deletes only this route's JSON, not a photo that
  // may be referenced from a different place or an independent material.
  for(const [key,value] of old)if(value.type==='route'&&!next.has(key))tasks.push([key,{type:'remove'}]);
  return tasks;
}

// The persistent queue holds references, version checks and provider-only
// public facts. Personal text and photos stay in the existing local archive
// until the authenticated material session seals them in the main process.
export function createTripMapSync({online,readKnowledge,readAttachment,readQueue,writeQueue,
  commitSave,notify=()=>{},available=()=>true,now=Date.now,schedule=setTimeout,cancel=clearTimeout}){
  const proofs=new Map(),running=new Set();
  let timer,closed=false;
  const claims=new Map();
  const rows=()=>readQueue()||{};
  const session=()=>online.mapAccount();
  const emit=()=>{if(!closed)try{notify()}catch{/* A closed window cannot roll back a committed save. */}};
  function store(queue){
    writeQueue(queue);
    emit();
  }
  function rememberVenue(facts,urls){
    if(closed)return;
    for(const [key,row] of proofs)if(row.expires<now()||proofs.size>=100)proofs.delete(key);
    const keys=new Set(urls.map(sameSource).filter(Boolean).map(hash));
    for(const key of keys)proofs.set(key,{facts,expires:now()+timeLimit});
    // The traveller may already have clicked Save while the POI reader
    // was running. A late match must still refer to that exact URL.
    const queue=rows();
    let added=false;
    let library;
    for(const [key,row] of Object.entries(queue)){
      if(!row.awaiting||!keys.has(row.awaiting)||row.saved+timeLimit<now())continue;
      library??=readKnowledge();
      const note=library.notes.find(n=>hash(n.id)===row.note);
      const entry=entries(note).get(key);
      if(!entry||hash(entry.url)!==row.awaiting||hash(entry.data)!==row.check)continue;
      row.public='waiting';row.facts=facts;delete row.awaiting;
      added=true;
    }
    if(added){store(queue);resume()}
  }
  function save(id,previous,library,value,interactive=false){
    const after=library.notes.find(n=>n.id===id&&!n.archivedAt);
    if(!after)return false;
    const work=changed(previous.notes.find(n=>n.id===id),after);
    if(!work.length)return false;
    const queue=rows(),owner=session()?.subject;
    for(const [key,entry] of work){
      const before=queue[key];
      if(entry.type==='remove'&&!before)continue;
      const link=entry.url&&hash(entry.url);
      const proof=link&&proofs.get(link);
      const facts=proof&&proof.expires>=now()?proof.facts:undefined;
      const same=!!before&&before.link===link;
      const row={note:hash(id),type:entry.type,token:randomUUID(),saved:now(),link,
        owner:before&&!interactive?before.owner:before?.owner||owner,ref:before?.ref||randomUUID(),revision:before?.revision||0,
        check:entry.data&&hash(entry.data),private:'waiting'};
      if(before?.owner&&(owner!==before.owner||before.requiresClaim)){
        row.private='account';row.requiresClaim=true;
      }
      if(entry.type==='remove'&&!row.revision&&!running.has('private:'+key)){
        delete queue[key];continue;
      }
      if(facts){
        row.facts=facts;row.public='waiting';
      }else if(same&&before.public){
        row.public=before.public;row.facts=before.facts;
      }else if(link){
        row.awaiting=link;
      }
      queue[key]=row;
    }
    // The knowledge CAS and the pending intent must commit together. No
    // network call can escape a failed local write, even on an app crash.
    commitSave(value,queue);
    if(interactive&&owner&&work.some(([key])=>queue[key]?.private==='waiting'))
      claims.set(hash(id),{owner,expires:now()+60000});
    emit();
    // The queue is already durable. Let a failed dispatch retry from the
    // next activation without rolling the attachment transaction back.
    try{resume()}catch{emit()}
    return true;
  }

  function current(key,row){
    if(closed||!available()||session()?.subject!==row.owner||rows()[key]?.token!==row.token)throw failure('account');
    const note=readKnowledge().notes.find(n=>hash(n.id)===row.note&&!n.archivedAt);
    if(!note)throw failure('stale');
    const entry=entries(note).get(key);
    if(row.type==='remove'?!!entry:!entry||row.check!==hash(entry.data))throw failure('stale');
    return {entry,note};
  }
  async function copyPrivate(key,row,interactive){
    const {entry,note}=current(key,row);
    if(row.type==='remove'&&!row.revision)return;
    const target=await session().storage(interactive);
    current(key,row);
    if(row.type==='remove')return target.remove(row.ref,row.revision);
    const {type,data}=entry;
    const name=title(type==='place'?data.title||data.name:data.stops.map(s=>s.label).join(' → '));
    const files=[],photos=data.album?.photos||[];
    if(!Array.isArray(photos)||photos.length>60)throw failure('attachment');
    for(const photo of photos){
      const file=note.attachments.find(f=>f.id===photo.fileId);
      if(!file||!/^image\/(?:jpeg|png|webp|gif)$/.test(file.type)||!Number.isSafeInteger(file.size)||
        file.size<=0||file.size>25*1024*1024)throw failure('attachment');
      const bytes=Buffer.from(await readAttachment(file.id));
      if(bytes.length!==file.size||imageType(bytes)!==file.type)throw failure('attachment');
      current(key,row);
      const version=await target.photo(bytes,file.type==='image/jpeg'?'jpg':file.type.split('/')[1]);
      files.push({...version,fileId:file.id,credit:photo.credit,source:photo.source});
    }
    current(key,row);
    const bytes=Buffer.from(JSON.stringify({schema:'quandeck.travel-map.v1',type,data,files}));
    return target.save(row.ref,row.revision,bytes,(type==='place'?'地点':'路线')+' · '+name+'.json',name);
  }
  async function transfer(key,row,side,interactive){
    const lock=side+':'+key;
    running.add(lock);
    let result,error;
    try{
      if(side==='public'){
        const note=readKnowledge().notes.find(n=>hash(n.id)===row.note);
        const entry=entries(note).get(key);
        if(!entry||hash(entry.url)!==row.link)throw failure('stale');
        result=await shareVenue(row.facts,online.travelCatalog());
      }else result=await copyPrivate(key,row,interactive);
    }catch(e){error=e}
    finally{running.delete(lock)}
    if(closed||!available())return;
    const queue=rows(),latest=queue[key];
    if(!latest||latest.ref!==row.ref)return;
    const same=latest.token===row.token;
    if(side==='private'&&!error){
      if(row.type==='remove'){
        if(same)delete queue[key];
        else {latest.ref=randomUUID();latest.revision=0}
      }else{
        latest.revision=result.revision;
        if(same)latest.private='done';
      }
    }
    if(same&&side==='public'&&!error){
      latest.public=result;
      delete latest.facts;
    }
    if(same&&error){
      if(side==='public'&&error.sync==='stale'){
        delete latest.facts;delete latest.public;
      }else if(side==='private'&&error.sync)latest.private=error.sync;
      else if(error.status===401||error.status===428)latest[side]=side==='private'?'account':'refused';
      else if(transient(error)){
        latest[side]='retry';
        const tries=Math.min(6,(latest[side+'Tries']||0)+1);
        latest[side+'Tries']=tries;
        latest[side+'Next']=now()+Math.min(120000,2000*2**tries);
      }else latest[side]=error.status===409?'conflict':[413,507].includes(error.status)?'capacity':'refused';
    }
    store(queue);
  }
  // One writer per side. A slow photo upload must never hold up an anonymous
  // place contribution. A newer edit inherits the previous acknowledged CAS.
  function resume(activated=false){
    if(closed||!available())return;
    cancel(timer);
    const queue=rows(),owner=session()?.subject;
    for(const [note,claim] of claims)if(claim.owner!==owner||claim.expires<=now())claims.delete(note);
    let wake=false;
    for(const row of Object.values(queue))if(activated&&owner&&row.owner===owner&&!row.requiresClaim&&row.private==='account'){
      row.private='waiting';wake=true;
    }
    if(wake)store(queue);
    let next=Infinity;
    for(const side of ['public','private']){
      if([...running].some(lock=>lock.startsWith(side+':')))continue;
      for(const [key,row] of Object.entries(queue)){
        if(!['waiting','retry'].includes(row[side]))continue;
        if(side==='private'&&(!owner||owner!==row.owner))continue;
        const delay=(row[side+'Next']||0)-now();
        if(delay>0){next=Math.min(next,delay);continue}
        const interactive=side==='private'&&claims.has(row.note);
        if(interactive)claims.delete(row.note);
        void transfer(key,row,side,interactive).then(resume,()=>emit());
        break;
      }
    }
    if(next<Infinity){
      timer=schedule(resume,next);timer?.unref?.();
    }
  }
  function status(id,action='status'){
    if(typeof id!=='string'||!id||id.length>256||!['status','retry','claim'].includes(action))throw Error('地图同步请求无效。');
    const queue=rows(),note=hash(id),owner=session()?.subject;
    const group=Object.values(queue).filter(r=>r.note===note).sort((a,b)=>b.saved-a.saved);
    if(!group.length)return;
    if(action!=='status'){
      for(const row of group){
        if(action==='claim'&&owner&&(!row.owner||row.owner===owner)){
          row.owner=owner;delete row.requiresClaim;
        }
        if(row.owner===owner&&owner&&!row.requiresClaim&&!['done','stale'].includes(row.private)){
          row.private='waiting';delete row.privateNext;claims.set(note,{owner,expires:now()+60000});
        }
        if(row.facts){row.public='waiting';delete row.publicNext}
      }
      store(queue);resume();
    }
    const pending=group.filter(r=>r.private!=='done');
    const account=pending.some(r=>r.owner&&r.owner!==owner);
    const state=!pending.length?'done':!owner?'signin':
      pending.some(r=>!r.owner||r.owner===owner&&r.requiresClaim)?'claim':
      pending.find(r=>r.owner===owner&&r.private!=='waiting')?.private||(account?'account':'waiting');
    const shared=group.find(r=>r.facts)?.public||group.find(r=>r.public)?.public;
    return {state,shared,pending:pending.length};
  }
  return {save,rememberVenue,resume,status,close(){closed=true;cancel(timer);proofs.clear();claims.clear()}};
}
