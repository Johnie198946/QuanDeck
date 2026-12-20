import {publicLink} from './travel-receipt.mjs';

// An independent itinerary checker may restart numbering at new1. Resolve
// references in its own scope before appending its days. A collision never
// overwrites an older row, and an invalid URL cannot inherit that row's link.
export function reviewSources(before,proposal){
  if(!Array.isArray(proposal.sources)||!proposal.sources.length)return proposal;
  const old=(before.sources||[]).filter(Array.isArray);
  const ids=new Set(old.map(s=>s[0]));
  const links=new Map(old.map(s=>[s[2],s[0]]));
  const local=new Map(),taken=new Set(ids);
  for(const row of proposal.sources.slice(0,140)){
    if(!Array.isArray(row)||typeof row[0]!=='string'||!/^[\w.-]{1,64}$/.test(row[0])||Object.hasOwn(Object.prototype,row[0]))continue;
    const [id,title,raw]=row;
    const url=typeof raw==='string'&&/^https:\/\//.test(raw)?publicLink(raw):'';
    taken.add(id);
    if(!local.has(id))local.set(id,[title,url]);
    else if(local.get(id)[1]!==url)local.set(id,['','']);
  }
  const result=structuredClone(proposal),rename=new Map();
  let n=1;
  result.sources=[];
  for(const [id,[title,url]] of local){
    if(!url){rename.set(id,'');continue}
    if(links.has(url)){rename.set(id,links.get(url));continue}
    if(old.length+result.sources.length>=140){rename.set(id,'');continue}
    let dest=id;
    if(ids.has(id)){
      do{dest='check'+n++}while(taken.has(dest));
    }
    taken.add(dest);
    links.set(url,dest);
    rename.set(id,dest);
    result.sources.push([dest,title,url]);
  }
  if(!Array.isArray(result.patches)||![...rename].some(([a,b])=>a!==b))return result;
  const key=id=>rename.has(id)?rename.get(id):ids.has(id)?id:'';
  const refs=x=>[...new Set((Array.isArray(x)?x.join(','):typeof x==='string'?x:'')
    .split(/[,，、;；\s]+/).map(key).filter(Boolean))].join(',');
  for(const pair of result.patches){
    const list=pair?.[1]?.events;
    if(Array.isArray(list))for(const e of list)if(Array.isArray(e)&&e.length>8)e[8]=refs(e[8]);
  }
  if(Array.isArray(result.places))for(const p of result.places)if(Array.isArray(p)&&p.length>5)p[5]=refs(p[5]);
  if(Array.isArray(result.profiles))for(const p of result.profiles){
    if(!p||typeof p!=='object')continue;
    if(p.sources)p.sources=refs(p.sources);
    if(Array.isArray(p.entryHours))for(const h of p.entryHours)if(Array.isArray(h))h[0]=key(h[0]);
  }
  return result;
}
