// MLIT 国土数値情報（鉄道）N02-25, CC BY 4.0. Shape only, never service evidence.
// https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html
import {Worker,workerData,isMainThread,parentPort} from 'node:worker_threads';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,unlink,writeFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {unzipSync} from 'fflate';
import {railStationQuery as stationQuery} from './rail-stop-name.mjs';

const url='https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip';
const digest='aaf76af133b2e771e538fabc4646d2e443dc1d5a67b221382a28d744e706cc9f';
const valid=data=>data.length===14903774&&createHash('sha256').update(data).digest('hex')===digest;
const name=s=>String(s||'').normalize('NFKC').replace(/\s/g,'').replace(/^JR/i,'').replace(/[駅站]$/,'');
const endKey=p=>p.join(',');
const ends=c=>[endKey(c[0]),endKey(c.at(-1))];
const midpoint=c=>c[0].map((x,i)=>(x+c.at(-1)[i])/2);
const near=(x,y)=>!y||Math.hypot((x[0]-y[0])*Math.cos(x[1]*Math.PI/180),x[1]-y[1])<.0045;
const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v)};

async function dataset(root,signal){
  const dir=join(root,'cache','rail'),file=join(dir,'n02-25.zip');
  try{
    if((await stat(file)).size===14903774){
      const cached=await readFile(file,{signal});
      if(valid(cached))return cached;
    }
  }catch{signal.throwIfAborted()}
  // One fixed national archive. No itinerary, search terms, agent data or coordinates on the wire.
  const r=await fetch(url,{credentials:'omit',redirect:'error',signal});
  if(!r.ok)throw Error('无法读取铁路地理资料');
  const parts=[];let size=0;
  for await(const v of r.body){
    size+=v.length;if(size>14903774)throw Error('资料版本不符');
    parts.push(v);
  }
  const data=Buffer.concat(parts);
  if(!valid(data))throw Error('铁路资料已变更');
  const tmp=file+'.'+randomUUID();
  try{
    await mkdir(dir,{recursive:true});
    await writeFile(tmp,data,{mode:0o600,signal});
    await rename(tmp,file);
  }catch{await unlink(tmp).catch(()=>{})}
  return data;
}

// Only join endpoints which are identical in the source. Reject loops with
// two possible paths. Do not connect the nearest pair across a missing link.
function tracePaths(edges,a,b,limit){
  const from=ends(a),to=new Set(ends(b)),adj=new Map();
  const station=[from,[...to]];
  for(const edge of edges){
    const [u,v]=ends(edge);
    if(u===v||station.some(pair=>pair.includes(u)&&pair.includes(v)))continue;
    add(adj,u,[v,edge]);add(adj,v,[u,edge,true]);
  }
  let visits=0;
  const found=[],path=[],seen=new Set();
  function walk(node){
    if(seen.has(node))return true;
    if(++visits>12000||path.length>1800)return false;
    if(to.has(node)){
      if(found.length===limit)return false;
      found.push(path.slice());return true;
    }
    seen.add(node);
    for(const next of adj.get(node)||[]){
      path.push(next);
      if(!walk(next[0]))return false;
      path.pop();
    }
    seen.delete(node);
    return true;
  }
  return from.every(walk)?found:undefined;
}
function trace(edges,a,b){
  const found=tracePaths(edges,a,b,1)?.[0];
  if(!found?.length)return;
  const points=[midpoint(a)];
  for(const [,section,reverse] of found){
    for(let k=0;k<section.length;k++){
      const xy=section[reverse?section.length-1-k:k];
      if(k||points.length===1)points.push(xy);
    }
  }
  points.push(midpoint(b));
  return points;
}

// Iterative Ramer–Douglas–Peucker in local metres. No resampling through bends.
function simplify(points,tol){
  const x=111320*Math.cos(points[0][1]*Math.PI/180);
  const xy=points.map(([lon,lat])=>[lon*x,lat*111320]);
  const keep=new Set([0,points.length-1]),work=[[0,points.length-1]];
  while(work.length){
    const [s,t]=work.pop(),[a,b]=xy[s],dx=xy[t][0]-a,dy=xy[t][1]-b;
    let largest=tol*tol,split;
    for(let j=s+1;j<t;j++){
      const u=xy[j][0]-a,v=xy[j][1]-b;
      const r=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy||1)));
      const d=(u-r*dx)**2+(v-r*dy)**2;
      if(d>largest){largest=d;split=j}
    }
    if(split!=null){keep.add(split);work.push([s,split],[split,t])}
  }
  return points.filter((_,i)=>keep.has(i)).map(pt=>pt.map(v=>+v.toFixed(6)));
}

// A shared platform in N02 sometimes has two records, one per operator.
// Only the survey's own identical station and track can establish that
// boundary. A name match, a nearby railhead or a straight bridge cannot.
function jointLine(a,b,lines,platforms){
  if(a.id===b.id)return lines.get(a.id)||[];
  if(a.line!==b.line||![a,b].every(s=>/^(北海道|東日本|東海|西日本|四国|九州)旅客鉄道$/u.test(s.company)))return;
  const shared=platforms.get(b.id);
  if(!shared||![...platforms.get(a.id)].some(key=>shared.has(key)))return;
  const combined=[...lines.get(a.id)||[],...lines.get(b.id)||[]];
  return [...new Map(combined.map(edge=>[JSON.stringify(edge),edge])).values()];
}

// A terminal may have a pair of parallel platforms. Only display the
// contiguous geometry they share, with its real endpoints. A split away
// from the station, or two distinct alignments, remains unresolved.
function commonTrack(routes){
  let points=routes[0].track;
  for(const {track} of routes.slice(1)){
    const byPoint=new Map(track.map((xy,i)=>[endKey(xy),i]));
    const start=points.findIndex(xy=>byPoint.has(endKey(xy)));
    if(start<0)return;
    const index=byPoint.get(endKey(points[start]));
    let count=0;
    while(start+count<points.length&&index+count<track.length&&
      endKey(points[start+count])===endKey(track[index+count]))count++;
    if(count<3)return;
    points=points.slice(start,start+count);
  }
  return routes.every(({track})=>near(points[0],track[0])&&near(points.at(-1),track.at(-1)))?points:undefined;
}

// For the interactive map only, a fork need not hide the entire rail
// corridor. Intersect exact directed survey edges across ALL viable paths.
// No chosen branch, no endpoint interpolation, no joining across a gap.
function sharedSections(network,starts,ends){
  const routes=[];
  for(const start of starts)for(const end of ends){
    const options=tracePaths(network,start,end,24-routes.length);
    if(!options)return;
    routes.push(...options);
  }
  if(!routes.length||routes.some(p=>!p.length))return;
  const order=routes.map(path=>new Map(path.map(([,edge,back],i)=>[edge,{i,back}])));
  const parts=[];
  let segment,last;
  for(const [,edge,back] of routes[0]){
    const ids=order.map(o=>o.get(edge));
    if(ids.some(m=>!m||m.back!==back)){segment=undefined;continue}
    if(last&&ids.some((m,i)=>m.i<=last[i].i))return;
    if(!segment||ids.some((m,i)=>m.i!==last[i].i+1)){segment=[];parts.push(segment)}
    const coords=back?edge.slice().reverse():edge;
    for(let k=segment.length?1:0;k<coords.length;k++)segment.push(coords[k]);
    last=ids;
  }
  // Require coverage up to both station areas. Large detours, disconnected
  // islands or unbounded alternatives are of no use as a partial alignment.
  const useful=parts.filter(p=>p.length>=3);
  if(!useful.length||useful.length>10||!starts.every(c=>near(midpoint(c),useful[0][0]))||
    !ends.every(c=>near(midpoint(c),useful.at(-1).at(-1))))return;
  return useful;
}

function partialAlignment(starts,ends,lines,platforms,hint){
  if(starts.length*ends.length>32||!['','JR','新幹線'].includes(hint))return;
  const direct=[],changes=[];
  for(const a of starts)for(const b of ends){
    if(a.company!==b.company||[a,b].some(s=>/新幹線/.test(s.line)!==(hint==='新幹線')))continue;
    if(hint==='JR'&&!/旅客鉄道$/u.test(a.company))continue;
    if(a.id===b.id){direct.push({a,b});continue}
    // Only permit a single junction on one operator's conventional lines.
    // Its station name AND full surveyed platform must be identical.
    if(hint==='新幹線'||!/^(北海道|東日本|東海|西日本|四国|九州)旅客鉄道$/u.test(a.company))continue;
    const shared=[...platforms.get(a.id)].filter(key=>platforms.get(b.id).has(key));
    if(shared.length>1)return;
    if(shared.length===1)changes.push({a,b,via:JSON.parse(shared[0])[1]});
  }
  const pairs=direct.length?direct:changes;
  if(!pairs.length||new Set(pairs.map(({a,b})=>a.id+'→'+b.id)).size!==1)return;
  const {a,b,via}=pairs[0];
  const from=[...new Set(pairs.map(p=>p.a.coords))],to=[...new Set(pairs.map(p=>p.b.coords))];
  const first=sharedSections(lines.get(a.id)||[],from,via?[via]:to);
  const second=via?sharedSections(lines.get(b.id)||[],[via],to):[];
  if(!first||!second)return;
  for(const tol of [9,16,30,50,80]){
    const pieces=[...first,...second].map(section=>{
      const path=simplify(section,tol);
      return path.length>2?path:section;
    });
    if(pieces.flat().length<=640)return {pieces,edition:'N02-25',company:a.company,line:via?a.line+' / '+b.line:a.line};
  }
}

export function connectTracks(stations,sections,requests,partial){
  const lines=new Map(),byName=new Map(),platforms=new Map();
  const key=p=>p.N02_003+'\n'+p.N02_004;
  for(const {properties:p,geometry:g} of stations){
    if(!platforms.has(key(p)))platforms.set(key(p),new Set());
    platforms.get(key(p)).add(JSON.stringify([p.N02_005,g.coordinates]));
    add(byName,name(p.N02_005),{line:p.N02_003,company:p.N02_004,id:key(p),coords:g.coordinates});
  }
  for(const {properties:p,geometry:g} of sections)add(lines,key(p),g.coordinates);
  const result=[];
  for(const {from,to,hint,src,dest,i,k} of requests.slice(0,48)){
    const matches=[];
    if(!from||!to||name(from)===name(to))continue;
    // A monorail platform may carry the service prefix in the survey even
    // when the timetable uses the interchange name. Do not alias it for JR.
    const stationRecords=label=>{
      const key=name(label),plain=byName.get(key)||[];
      if(!/モノレール|单轨|單軌/.test(hint)||key.startsWith('モノレール'))return plain;
      const platforms=byName.get('モノレール'+key)||[];
      return [...plain,...platforms.filter(s=>/モノレール/.test(s.line))];
    };
    for(const a of stationRecords(from)){
      if(!near(midpoint(a.coords),src))continue;
      for(const b of stationRecords(to)){
        if(a.line!==b.line||!near(midpoint(b.coords),dest))continue;
        if(/新幹線/.test(a.line)!==/新[幹干][線线]|Shinkansen/i.test(hint))continue;
        if(/モノレール|单轨|單軌/.test(hint)&&!/モノレール/.test(a.line))continue;
        if(/京急/.test(hint)&&!/京浜急行/.test(a.company))continue;
        if(/JR|ＪＲ/.test(hint)&&!/旅客鉄道/.test(a.company))continue;
        const network=jointLine(a,b,lines,platforms);
        if(network)matches.push([a,b,network]);
      }
    }
    const gaps=()=>{
      if(!partial||matches.length&&new Set(matches.map(([a,b])=>a.id+'→'+b.id)).size>1)return;
      const parts=partialAlignment(stationRecords(from),stationRecords(to),lines,platforms,hint);
      if(parts)partial.push({i,k,...parts});
    };
    if(!matches.length){gaps();continue}
    const named=matches.filter(([m])=>hint.includes(m.line));
    const options=named.length?named:matches;
    // One station name can have several disjoint platforms on the same
    // infrastructure. Only the platform joined to the other station by the
    // source network qualifies. Never rank competing paths by proximity.
    if(!options.length||options.length>12||new Set(options.map(([a,b])=>a.id+'→'+b.id)).size>1)continue;
    const routes=options.flatMap(([a,b,network])=>{
      const track=trace(network,a.coords,b.coords);
      return track?[{a,b,track}]:[];
    });
    if(!routes.length){gaps();continue}
    const [{a,b}]=routes;
    const track=commonTrack(routes);
    if(!track){gaps();continue}
    const company=a.company===b.company?a.company:a.company+' / '+b.company;
    let points;
    for(const tol of [9,16,30,50,80]){
      points=simplify(track,tol);
      if(points.length<=640)break;
    }
    if(points.length>640||points.length<2)continue;
    result.push({i,k,edition:'N02-25',line:a.line,company,points});
  }
  return result;
}

export function readTracks(bytes,requests,withStations=false){
  if(!valid(bytes))return [];
  const file=n=>'N02-25_GML/UTF-8/N02-25_'+n+'.geojson';
  const files=unzipSync(bytes,{filter:f=>[file('Station'),file('RailroadSection')].includes(f.name)});
  const load=n=>JSON.parse(new TextDecoder().decode(files[file(n)])).features;
  const partial=withStations&&requests.every(q=>q.displayOnly)?[]:undefined;
  const stations=load('Station'),tracks=connectTracks(stations,load('RailroadSection'),requests,partial);
  return withStations?{tracks,partial,points:stationPoints(stations,requests)}:tracks;
}
// Some transfers are off the end of a named line or at a junction where
// two valid paths exist. Station-level evidence is still useful without a
// unique track. Refuse distant homonyms even if one line is more popular.
// A confirmed JR connection may carry the exact N02 line name. Scope the
// filter to map lookup only. Never infer a service or prefer the nearest town.
function mapStationQuery(label){
  if(typeof label!=='string'||label.length>44)return;
  const via=label.match(/^(JR[一-鿿々ヶぁ-んァ-ヶー]{1,22}駅)（([一-鿿々ヶぁ-んァ-ヶー]{1,20}線)）$/u);
  if(!via)return stationQuery(label);
  const station=stationQuery(via[1]);
  if(station?.company)return {...station,line:via[2]};
}
export function stationPosition(features,label){
  const query=mapStationQuery(label);
  if(!query?.plain)return null;
  // JR can be part of the official name. Never remove it from a different
  // operator or silently choose one of several distant namesakes.
  const rows=features.filter(({properties:p})=>{
    const key=p.N02_005?.normalize('NFKC').replace(/\s/g,'');
    return (!query.line||query.line===p.N02_003)&&(!query.company||query.company.test(p.N02_004))&&
      (key===query.key||key===query.plain);
  });
  if(!rows.length)return null;
  const positions=rows.map(s=>midpoint(s.geometry.coordinates));
  if(positions.some(p=>positions.some(q=>!near(p,q))))return null;
  const [lon,lat]=positions[0];
  if(!(lon>=122&&lon<=154&&lat>=24&&lat<=46))return null;
  const lines=[...new Set(rows.map(r=>r.properties.N02_003).filter(Boolean))];
  return lines.length?{label,lat,lon,lines}:null;
}
const railSource='https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
function stationPoints(stations,requests){
  const labels=new Set(requests.slice(0,48).flatMap(r=>r.labels||[]));
  return [...labels].flatMap(name=>{
    const hit=stationPosition(stations,name);
    return hit?[{name,labels:[name],xy:[hit.lon,hit.lat],reference:railSource,matched:hit.lines.join(' · ')}]:[];
  });
}
function stationFromArchive(bytes,label){
  if(!valid(bytes))return null;
  const file='N02-25_GML/UTF-8/N02-25_Station.geojson';
  const files=unzipSync(bytes,{filter:f=>f.name===file});
  return stationPosition(JSON.parse(new TextDecoder().decode(files[file])).features,label);
}
if(!isMainThread&&workerData?.archive==='N02-25'){
  parentPort.postMessage(workerData.station?
    stationFromArchive(workerData.bytes,workerData.station):readTracks(workerData.bytes,workerData.requests,true));
}
function matchAsync(bytes,requests,signal,station){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{
      workerData:{archive:'N02-25',bytes,requests,station},execArgv:[]
    });
    const halt=()=>{void worker.terminate();resolve([])};
    signal.addEventListener('abort',halt,{once:true});
    worker.once('error',reject);
    worker.once('message',resolve);
    worker.once('exit',()=>{signal.removeEventListener('abort',halt);resolve([])});
  });
}

// Single flight prevents repeated clicks from spawning multiple workers.
// The name is only used in the worker. The only network request, if needed,
// is the same pinned national archive used for rail shapes.
let pendingStation;
export async function publicStationPosition(root,label){
  if(!mapStationQuery(label))return null;
  if(pendingStation)return pendingStation.label===label&&pendingStation.root===root?pendingStation.job:null;
  const stop=AbortSignal.timeout(24000);
  const job=dataset(root,stop).then(bytes=>matchAsync(bytes,[],stop,label))
    .then(v=>v?.label===label?v:null).catch(()=>null);
  pendingStation={root,label,job};
  try{return await job}finally{pendingStation=undefined}
}

// A display lookup can resolve an old or manually edited plan without
// rewriting it. The worker only gets stations and a small service enum.
// Serialize archive decompression across overview, daily map and chat.
const stationJobs=new Map();
let lastStationJob=Promise.resolve();
export async function itineraryRail(root,pairs){
  if(!root||!Array.isArray(pairs)||!pairs.length||pairs.length>48)return;
  const requests=[];
  for(const [k,pair] of pairs.entries()){
    if(!Array.isArray(pair)||pair.length!==3)return;
    const [a,b,service]=pair;
    const from=stationQuery(a),to=stationQuery(b);
    if(!from?.plain||!to?.plain||!['','JR','新幹線'].includes(service))return;
    if(!/[站駅]$/u.test(a)||!/[站駅]$/u.test(b))return;
    requests.push({i:0,k,displayOnly:true,from:from.plain,to:to.plain,labels:[a,b],
      hint:service+(/^JR/i.test(a)||/^JR/i.test(b)?' JR':'')});
  }
  const key=JSON.stringify([root,pairs]);
  if(stationJobs.has(key))return stationJobs.get(key);
  if(stationJobs.size>=6)return;
  const job=lastStationJob.then(async()=>{
    const stop=AbortSignal.timeout(30000);
    const answer=await matchAsync(await dataset(root,stop),requests,stop);
    if(!Array.isArray(answer?.points)||!Array.isArray(answer.tracks))return;
    const attach=t=>({...t,labels:requests[t.k].labels});
    return {points:answer.points,tracks:answer.tracks.map(attach),partial:answer.partial?.map(attach)};
  }).catch(()=>undefined);
  lastStationJob=job.then(()=>{stationJobs.delete(key)});
  stationJobs.set(key,job);
  return job;
}

export async function railTracks(shape,ground,root,normalize,signal,hints=[]){
  if(!root||!(/日本/.test(shape.area||'')||shape.sources?.some(r=>/\.jp\//.test(r[2]))))return [];
  const stop=AbortSignal.any([signal,AbortSignal.timeout(24000)]);
  const clean=s=>name(normalize(s,shape.places||[])).replace(/干線/g,'幹線').replaceAll('户','戸');
  // Pasted route endpoints can disambiguate a platform. They are not
  // independent station evidence and must not displace the survey result.
  const hintFor=s=>hints.find(p=>clean(p.name)===s)?.xy;
  const location=s=>ground.points?.find(p=>[p.name,...p.labels||[]].some(t=>clean(t)===s))?.xy||hintFor(s);
  const requests=[];
  for(const [i,d] of shape.days.entries())for(const [k,e] of d.events.entries()){
    if(e[2]!=='train'||!e[4]||!e[5])continue;
    const from=clean(e[4]),to=clean(e[5]);
    const service=ground.connections?.find(t=>t.i===i&&t.k===k)?.selected;
    const hint=clean(e[3])+' '+clean(service?.line||'');
    requests.push({i,k,from,to,hint,src:location(from),dest:location(to),labels:[e[4],e[5]]});
  }
  if(!requests.length)return [];
  const found=await matchAsync(await dataset(root,stop),requests,stop);
  stop.throwIfAborted();
  // A uniquely identified station is useful even when several track paths
  // or services remain possible. Do not substitute it for tickets or POIs.
  for(const point of found.points||[]){
    if(!near(point.xy,hintFor(clean(point.name))))continue;
    if(ground.points?.some(p=>p.name===point.name||p.labels?.includes(point.name)))continue;
    (ground.points??=[]).push(point);
  }
  return found.tracks||[];
}
