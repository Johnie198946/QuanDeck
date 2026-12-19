// A guide's map viewport is often centred between multiple sights. Use only
// an attributed facility record, with the exact local name and municipality.
// Accept fixed Japan Tourism Association detail pages, never an arbitrary
// redirect, "nearby" pin, agent-supplied lat/lon or third-party map embed.
const detail=/^https:\/\/www\.japan47go\.travel\/ja\/detail\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const compact=v=>typeof v==='string'?v.normalize('NFKC').replace(/[\s・_]/g,'').toLowerCase():'';
const native=v=>compact(v).replace(/岛/g,'島').replace(/县/g,'県').replace(/东/g,'東').replace(/见/g,'見').replace(/宫/g,'宮').replace(/泽/g,'沢');
const entities=new Set(['LocalBusiness','Hotel','LodgingBusiness','Restaurant','Store','TouristAttraction','Place']);
export function directoryPoint(html,page,q){
  if(!detail.test(page)||typeof html!=='string'||typeof q?.name!=='string'||compact(q.name).length<3)return;
  const region=native(q.area);
  const hits=[];
  for(const [,body] of html.matchAll(/<script\b[^>]{0,440}\btype=["']application\/ld\+json["'][^>]{0,440}>([\s\S]*?)<\/script>/gi)){
    if(body.length>80000)continue;
    let row;
    try{row=JSON.parse(body)}catch{continue}
    if(!entities.has(row?.['@type'])||row.url!==page||compact(row.name)!==compact(q.name))continue;
    const a=row.address,g=row.geo;
    if(a?.addressCountry!=='JP'||g?.['@type']!=='GeoCoordinates')continue;
    const state=compact(a.addressRegion),locality=compact(a.addressLocality).replace(/^.+?郡(?=.{1,10}[町村]$)/,'');
    if(state.length<3||locality.length<2||!region.includes(state)||!region.includes(locality))continue;
    const x=g.longitude,y=g.latitude;
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<122||x>154||y<24||y>46)continue;
    hits.push({name:q.name,matched:row.name,labels:q.labels,id:q.id,reference:page,xy:[x,y]});
  }
  if(hits.length===1)return hits[0];
}
export async function directoryStops(shape,work,points,read,signal){
  const jobs=[];
  for(const q of work){
    if(!q.id||q.view||q.rail||points.some(t=>t.id===q.id||t.name===q.name))continue;
    const p=shape.profiles?.find(t=>t.id===q.id);
    const refs=String(p?.sources||shape.places.find(t=>t[0]===q.id)?.[5]||'').split(',');
    const urls=[...new Set((shape.sources||[]).filter(([key,,url])=>refs.includes(key)&&detail.test(url)).map(r=>r[2]))];
    if(urls.length===1)jobs.push([q,urls[0]]);
    if(jobs.length===5)break;
  }
  if(!jobs.length||signal.aborted)return;
  const bound=AbortSignal.any([signal,AbortSignal.timeout(4300)]);
  const data=await Promise.allSettled(jobs.map(async([q,page])=>directoryPoint(await read(page,4000,bound),page,q)));
  for(const r of data)if(r.status==='fulfilled'&&r.value&&!signal.aborted)points.push(r.value);
}
