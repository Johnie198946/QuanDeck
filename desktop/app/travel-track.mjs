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
function trace(edges,a,b){
  const from=ends(a),to=new Set(ends(b)),adj=new Map();
  const station=[from,[...to]];
  for(const edge of edges){
    const [u,v]=ends(edge);
    if(u===v||station.some(pair=>pair.includes(u)&&pair.includes(v)))continue;
    add(adj,u,[v,edge]);add(adj,v,[u,edge,true]);
  }
  let found,visits=0;
  const path=[],seen=new Set();
  function walk(node){
    if(seen.has(node))return true;
    if(++visits>12000||path.length>1800)return false;
    if(to.has(node)){
      if(found)return false;
      found=path.slice();return true;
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
  if(!from.every(walk)||!found?.length)return;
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

export function connectTracks(stations,sections,requests){
  const lines=new Map(),byName=new Map();
  const key=p=>p.N02_003+'\n'+p.N02_004;
  for(const {properties:p,geometry:g} of stations){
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
        if(a.id!==b.id||!near(midpoint(b.coords),dest))continue;
        if(/新幹線/.test(a.line)!==/新[幹干][線线]|Shinkansen/i.test(hint))continue;
        if(/モノレール|单轨|單軌/.test(hint)&&!/モノレール/.test(a.line))continue;
        if(/京急/.test(hint)&&!/京浜急行/.test(a.company))continue;
        if(/JR|ＪＲ/.test(hint)&&!/旅客鉄道/.test(a.company))continue;
        matches.push([a,b]);
      }
    }
    const named=matches.filter(([m])=>hint.includes(m.line));
    const options=named.length?named:matches;
    // One station name can have several disjoint platforms on the same
    // infrastructure. Only the platform joined to the other station by the
    // source network qualifies. Never rank competing paths by proximity.
    if(!options.length||options.length>12||new Set(options.map(([a])=>a.id)).size>1)continue;
    const routes=options.flatMap(([a,b])=>{
      const track=trace(lines.get(a.id)||[],a.coords,b.coords);
      return track?[{a,track}]:[];
    });
    if(routes.length!==1)continue;
    const [{a,track}]=routes;
    let points;
    for(const tol of [9,16,30,50,80]){
      points=simplify(track,tol);
      if(points.length<=640)break;
    }
    if(points.length>640||points.length<2)continue;
    result.push({i,k,edition:'N02-25',line:a.line,company:a.company,points});
  }
  return result;
}

export function readTracks(bytes,requests,withStations=false){
  if(!valid(bytes))return [];
  const file=n=>'N02-25_GML/UTF-8/N02-25_'+n+'.geojson';
  const files=unzipSync(bytes,{filter:f=>[file('Station'),file('RailroadSection')].includes(f.name)});
  const load=n=>JSON.parse(new TextDecoder().decode(files[file(n)])).features;
  const stations=load('Station'),tracks=connectTracks(stations,load('RailroadSection'),requests);
  return withStations?{tracks,points:stationPoints(stations,requests)}:tracks;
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
