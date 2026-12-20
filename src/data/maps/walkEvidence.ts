import type {StudioResult} from '../travelStudio';

type Point = NonNullable<NonNullable<StudioResult['ground']>['points']>[number];
const minutes=(s:string)=>/^\d\d?:\d\d$/.test(s)?Number(s.split(':')[0])*60+Number(s.split(':')[1]):NaN;
function distance(a:Point,b:Point){
  const rad=Math.PI/180;
  const [x,y]=a.xy,[u,v]=b.xy;
  const h=Math.sin((v-y)*rad/2)**2+Math.cos(y*rad)*Math.cos(v*rad)*Math.sin((u-x)*rad/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(h)));
}

// Older matching code could prefer the only exact namesake in the entire
// country. Reject that POI if even a very fast, straight walk from a station
// with independent evidence is implausible. Never infer an alternative pin
// from the name, alter a time estimate, or touch personal coordinates.
export function suspectWalkSources(result:StudioResult){
  const hits=new Set<string>();
  const points=result.ground?.points;
  if(!points?.length||!result.shape.days.length)return hits;
  const byLabel=new Map<string, Point|null>();
  for(const pt of points){
    if(!pt.xy||pt.xy.length!==2||!pt.xy.every(Number.isFinite))continue;
    for(const name of new Set([pt.name,...pt.labels||[]])){
      if(name)byLabel.set(name,byLabel.has(name)?null:pt);
    }
  }
  for(const day of result.shape.days){
    if(!Array.isArray(day?.events))continue;
    for(const row of day.events){
      if(!Array.isArray(row))continue;
      const [start,end,mode,,from,to]=row;
      if(mode!=='walk')continue;
      const a=byLabel.get(from),b=byLabel.get(to),span=minutes(end)-minutes(start);
      if(!a||!b||!(span>0)||distance(a,b)<=Math.max(3,span/6+0.4))continue;
      for(const [stop,site] of [[a,b],[b,a]]){
        if(!site.id||!/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$/.test(site.reference))continue;
        if(!/(駅|站|station)$/i.test(stop.name)||!/^https:\/\/(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\//.test(stop.reference))continue;
        if(!/(駅|站|station)$/i.test(site.name))hits.add(site.reference);
      }
    }
  }
  return hits;
}
