import type {StudioResult,TravelSource} from './travelStudio';
import type {TripItem} from './tripPlan';

const ids=(value:unknown)=>String(value??'').split(/[,、，;；\s]+/).filter(Boolean);
export const missingReviewSource='部分复核来源需重新查证';

// Compatibility for drafts saved before each review had its own ID scope.
// The raw reply cannot introduce a clickable URL. Match against already
// accepted pages only, and require an exact match to every applied slot.
export function reviewCitations(result?:StudioResult){
  const changes=new Map<string,Map<string,TravelSource|undefined>>();
  const r=result?.review;
  if(!r?.done||!r.reply||r.reason||r.reply.length>1_000_000||!result?.planning)return changes;
  try{
    const raw=JSON.parse(r.reply.slice(r.reply.indexOf('{'),r.reply.lastIndexOf('}')+1));
    if(!Array.isArray(raw?.sources)||!Array.isArray(raw?.patches))return changes;
    const byUrl=new Map(result.shape.sources.map(row=>[row[2],row]));
    const byId=new Map(result.shape.sources.map(row=>[row[0],row]));
    const scoped=new Map<string,string>();
    for(const row of raw.sources){
      if(!Array.isArray(row)||typeof row[0]!=='string'||typeof row[2]!=='string')return changes;
      if(scoped.has(row[0])&&scoped.get(row[0])!==row[2])return changes;
      scoped.set(row[0],row[2]);
    }
    const used=new Set<number>();
    for(const [day,d] of raw.patches){
      const approved=result.shape.days[day-1]?.events;
      if(!Number.isInteger(day)||used.has(day)||!r.changed.includes(day)||!Array.isArray(d?.events)||
        !approved||approved.length!==d.events.length)return new Map<string,Map<string,TravelSource|undefined>>();
      used.add(day);
      for(const [k,e] of approved.entries()){
        const row=d.events[k];
        if(!Array.isArray(row)||!e.slice(0,6).every((value,n)=>value===row[n]))return new Map<string,Map<string,TravelSource|undefined>>();
        for(const id of ids(row[8])){
          const url=scoped.get(id);
          if(!url||!ids(e[8]).includes(id)||!byId.has(id)||byId.get(id)?.[2]===url)continue;
          const key=(day-1)+'.'+k;
          if(!changes.has(key))changes.set(key,new Map());
          changes.get(key)!.set(id,byUrl.get(url));
        }
      }
    }
  }catch{changes.clear()}
  return changes;
}

export function itemCitations(item:TripItem,day:number,result:StudioResult|undefined,changes:ReturnType<typeof reviewCitations>){
  const j=item.journey,original=j?.sources||[];
  const unchanged={citations:original,caution:''};
  if(!changes.size||!j||!result||j.turn!==result.requestId||j.replacement||j.chosenService)return unchanged;
  const slots=result.shape.days[day]?.events||[];
  const match=slots.flatMap((e,k)=>e[2]===j.mode&&e[3]===item.title&&e[4]===j.from&&e[5]===j.to?[k]:[]);
  const k=j.original?.[0]===day?j.original[1]:match.length===1?match[0]:-1;
  const scoped=changes.get(day+'.'+k);
  if(!scoped)return unchanged;
  const urls=new Set<string>();
  let caution='';
  const citations=original.flatMap(source=>{
    const row=scoped.has(source[0])?scoped.get(source[0]):source;
    if(!row){caution=missingReviewSource;return []}
    if(urls.has(row[2]))return [];
    urls.add(row[2]);
    return [row];
  });
  return {citations,caution};
}
