import {createHash} from 'node:crypto';
import {articleAlias,textKey} from './travel-query.mjs';
import guides from './travel-guide-links.json' with {type:'json'};

// Server and index builder use the same public, versioned key space. A
// user's message, trip id, coordinates or pasted URL are never search keys.
export const publicKey=(...parts)=>createHash('sha256').update(JSON.stringify(['qd.places.1',...parts])).digest('hex');
// A public topic can outgrow the service's 32 six-row pages. Keep the
// existing key for the first window so older snapshots and clients work.
// Later keys depend only on that public topic and its ordinal.
export const catalogPageSize=6;
export const catalogWindowPages=32;
export function catalogWindowKey(key,page){
  const window=Math.floor(page/catalogWindowPages);
  return window?publicKey('catalog-window',key,window):key;
}
export const filterKey=({city,labels,secluded})=>publicKey('browse',city||'',[...labels].sort(),!!secluded);
// A public listing can cover multiple venues. A detail must bind all
// three fields to the same reviewed card, even for old saved selections.
export const venueIdentity=({name,region,source})=>JSON.stringify([region,name,source]);
const guideRoutes=new Map(guides.map(r=>[JSON.stringify([r.region,r.forms[0]]),r]));
// A subject can select an approved key. A returned card must also prove
// its source before any rule specific to that guide can be applied.
export const guideRoute=({name,region})=>guideRoutes.get(JSON.stringify([region,name]));
export function guidePaused(link,now=Date.now()){
  if(!link?.pause)return false;
  const today=new Date(now+9*3600000).toISOString().slice(0,10);
  const [from,through]=link.pause;
  return from<=today&&(!through||today<=through);
}
export function spelling(row){
  const url=new URL(row.source);
  const names=new Set([row.name,row.local,articleAlias(url)].map(textKey).filter(s=>s.length>=2&&s.length<=96));
  return {names,path:url.origin+url.pathname};
}

// The short rolling checksum is ONLY a prefilter for scanning long clippings.
// Every candidate must also match an approved digest before leaving the app.
export const mark=(n,unit)=>(Math.imul(n,31)+unit)>>>0;
export function permitSearch({allowed,hints}){
  const permits=new Set(allowed),marks=new Set(hints);
  function approved(kind,value){
    const key=publicKey(kind,value);
    return permits.has(key.slice(0,32))?key:undefined;
  }
  function mentions(value,onName){
    const keys=new Set();
    const body=textKey(value.replace(/https?:\/\/[^\s<>]+/giu,raw=>{
      try{
        const u=new URL(raw);
        if(u.protocol==='https:'&&!u.username&&!u.password){
          const key=approved('source',u.origin+u.pathname);
          if(key&&keys.size<16)keys.add(key);
          return ' ·'+articleAlias(u)+'· ';
        }
      }catch{}
      return ' · ';
    }));
    for(let i=0;i<body.length&&keys.size<16;i++){
      let sum=0,best,end=i;
      for(let j=i;j<Math.min(body.length,i+96);j++){
        sum=mark(sum,body.charCodeAt(j));
        if(!marks.has(sum))continue;
        const key=approved('name',body.slice(i,j+1));
        if(key){best=key;end=j}
      }
      if(!best)continue;
      if(!/(?:不要去|别去|不去|排除|避开)$/u.test(body.slice(Math.max(0,i-4),i))){
        keys.add(best);
        onName?.(body.slice(i,end+1));
      }
      i=end;
    }
    return [...keys];
  }
  return {approved,mentions,includesKey:key=>/^[a-f0-9]{64}$/.test(key)&&permits.has(key.slice(0,32))};
}
