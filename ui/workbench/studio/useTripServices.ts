import {useEffect,useMemo,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {isLocalOnly} from '../../../src/data/chat/privacy';
import type {TripPlan} from '../../../src/data/tripPlan';
import type {Studio,StudioPlace} from '../../../src/data/travelStudio';
import {tripBrief} from '../../../src/data/tripBrief';
import {checkService,localTripOnly,noTimetable,plannedServices,type ServiceCheck} from '../../../src/data/tripTimetable';
import {suggestedLinks,visitConnection} from '../../../src/data/tripTransfers';

type Outcome={key:string;value:ServiceCheck;expires:number};
// An ephemeral projection, never a new TripPlan or an Agent source. A
// late reply from a previous date must not appear on the current day.
export function useTripServices(id:string,studio:Studio,plan:TripPlan|undefined,places:StudioPlace[],active:boolean,visibleDay:number){
  const [results,set]=useState<Map<string,Outcome>>(new Map());
  const [opened,remember]=useState({id,version:plan?.revision,active});
  const enabled=active||opened.id===id&&(opened.active||opened.version!==plan?.revision);
  useEffect(()=>{
    if(opened.id!==id||enabled&&!opened.active)remember({id,version:plan?.revision,active:enabled});
  },[enabled,id,opened,plan?.revision]);
  const memo=useRef(new Map<string,{result:Promise<ServiceCheck|undefined>;until:number}>());
  const checks=useMemo(()=>{
    if(!enabled||!plan||studio.kind!=='travel'||[studio.seed,...studio.turns.map(t=>t.question)].some(t=>isLocalOnly(t)||localTripOnly(t)))return [];
    const area=tripBrief(studio,plan).destination;
    const publicKeys=new Set(places.filter(p=>!p.added&&!p.capture&&p.profile.catalogAt).map(p=>p.key));
    const stations=plannedServices(plan,area);
    const legs=suggestedLinks(plan,area,publicKeys);
    const now=new Set(plan.days[visibleDay]?.items.map(r=>r.id));
    return [...stations,...legs].sort((a,b)=>Number(now.has(b.id))-Number(now.has(a.id)));
  },[studio,plan,places,enabled,visibleDay]);
  const fingerprint=JSON.stringify([id,...checks.map(q=>[q.id,q.key]).sort(([a],[b])=>a.localeCompare(b))]);
  useEffect(()=>{
    const host=desktopHost();
    if(!checks.length||!host||!host.noteRouteChoices&&!host.laterTrains)return;
    let cancelled=false;
    const pending=new Set<string>();
    const run=async()=>{
      const access=await host.googleMapsStatus?.().catch(()=>undefined);
      const allowed=!!access?.configured&&access.automatic!==false;
      if(cancelled)return;
      const cache=memo.current;
      for(const [key,entry] of cache)if(entry.until<=Date.now())cache.delete(key);
      let i=0;
      const next=async()=>{
        while(!cancelled&&i<checks.length){
          const q=checks[i++];
          const key=id+q.key;
          let entry=cache.get(key);
          if(!entry){
            const result='query' in q?allowed&&host.noteRouteChoices?
              host.noteRouteChoices(q.query).then(r=>visitConnection(q,r)).catch(()=>undefined):Promise.resolve(undefined):
              checkService(q,host,allowed,Date.now(),()=>!cancelled).catch(()=>noTimetable);
            entry={result,until:Date.now()+120000};
            pending.add(key);
            cache.set(key,entry);
          }
          const value=await entry.result;
          pending.delete(key);
          if(!cancelled&&value)set(previous=>new Map(previous).set(q.id,{key,value,expires:entry!.until}));
        }
      };
      await Promise.all([next(),next()]);
    };
    const timer=setTimeout(()=>void run().catch(()=>{}),400);
    return ()=>{
      cancelled=true;clearTimeout(timer);
      // Do not reuse a cancelled lookup which may have skipped the operator.
      for(const key of pending)memo.current.delete(key);
    };
    // The signature excludes label edits, album updates and chat tokens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[fingerprint]);
  return useMemo(()=>{
    const live=new Map<string,ServiceCheck>();
    for(const q of checks){
      const row=results.get(q.id);
      if(row&&row.key===id+q.key&&row.expires>Date.now())live.set(q.id,row.value);
    }
    return live;
  },[id,checks,results]);
}
