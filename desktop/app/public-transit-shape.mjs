// Public OSM geometry for the drawn atlas. Identical OSM node IDs, never proximity,
// connect successive way members. Google journey facts remain on the Google route.
const modes={bus:['bus','trolleybus','coach'],rail:['train','light_rail','subway','tram','monorail','funicular'],ferry:['ferry']};
modes.transit=[...modes.bus,...modes.rail,...modes.ferry];
const core='https://api.openstreetmap.org/api/0.6/';
const coords=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
const meters=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*Math.PI/360),a[1]-b[1])*111320;
const tidy=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/線/g,'线').replace(/鐵/g,'铁').replace(/[\p{P}\p{Z}]/gu,'');
const roadTypes=/^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|residential|service|busway)$/;
const allowedService=(tags,service)=>{
  const requested=tidy(service).replace(/^(bus|route|公交车?|巴士|バス)/,'').replace(/(号公交车?|号巴士|号线|号|號|系統)$/,'');
  if(!requested || /^(train|rail|transit|ferry|铁路|电车|公共交通|渡轮|列车)$/.test(requested))return true;
  const codes=String(service).normalize('NFKC').match(/(?<![a-z\d])[a-z]{0,3}\d+[a-z]?(?![a-z\d])/ig);
  if(codes?.length) {
    const refs=(tags.ref || tags.name || '').normalize('NFKC').match(/(?<![a-z\d])[a-z]{0,3}\d+[a-z]?(?![a-z\d])/ig) ?? [];
    return codes.some(code=>refs.some(ref=>ref.toLowerCase()===code.toLowerCase()));
  }
  return [tags.ref,tags.name,tags['name:en'],tags['name:ja'],tags['name:zh'],tags.line].some(value=>value && tidy(value).includes(requested));
};
const isCandidate=(e,mode,service)=>e.type==='relation'&&Number.isSafeInteger(e.id)&&e.tags?.type==='route'&&
  modes[mode].includes(e.tags.route)&&allowedService(e.tags,service);
function box(p,radius) {
  const h=radius/111320,w=h/Math.cos(p[1]*Math.PI/180);
  return [p[0]-w,p[1]-h,p[0]+w,p[1]+h].map(n=>n.toFixed(6)).join(',');
}
async function json(geoFetch,url,signal,byteLimit=5000000) {
  const headers={Accept:'application/json'};
  if(typeof window==='undefined')headers['User-Agent']='QuanDeck public route atlas (https://github.com/Johnie198946/QuanDeck)';
  const reply=await geoFetch(url,{signal,headers});
  if(!reply.ok || Number(reply.headers.get('content-length'))>byteLimit)throw Error('OSM unavailable or oversized');
  const reader=reply.body?.getReader();
  if(!reader)throw Error('OSM response missing');
  const buffer=[];let size=0;
  for(;;) {
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>byteLimit){await reader.cancel();throw Error('OSM response exceeds limit');}
    buffer.push(value);
  }
  const bytes=new Uint8Array(size);let offset=0;
  for(const part of buffer){bytes.set(part,offset);offset+=part.byteLength;}
  const data=JSON.parse(new TextDecoder().decode(bytes));
  if(data.remark || !Array.isArray(data.elements) || data.elements.length>85000)throw Error('OSM response incomplete');
  return data.elements;
}
async function candidates(from,to,mode,service,fetcher,deadline) {
  const radius=mode==='bus'?160:450;
  const around=p=>'around:'+radius+','+p[1]+','+p[0];
  const query='[out:json][timeout:4][maxsize:8388608];rel('+around(from)+')[type=route][route~"^('+modes[mode].join('|')+')$"]->.a;rel.a('+around(to)+');out tags 80;';
  try {
    const url=new URL('https://overpass-api.de/api/interpreter');url.searchParams.set('data',query);
    const found=await json(fetcher,url,AbortSignal.any([deadline,AbortSignal.timeout(5700)]),500000);
    if(found.length>=80)return [];
    return found.filter(e=>isCandidate(e,mode,service));
  } catch {
    // The core read API can still return the relations of features around each stop
    // when a public Overpass mirror is overloaded. Intersect relation IDs again.
    const [a,b]=await Promise.all([from,to].map(p=>json(fetcher,core+'map.json?bbox='+box(p,radius),deadline)));
    const ids=new Set(b.filter(e=>isCandidate(e,mode,service)).map(e=>e.id));
    return a.filter(e=>ids.has(e.id)&&isCandidate(e,mode,service));
  }
}
const usableBoard=(member,enter)=>/^(stop|platform)(_|$)/.test(member.role)&&
  !(enter?member.role.endsWith('exit_only'):member.role.endsWith('entry_only'));
function servedInOrder(relation,data,from,to,radius) {
  let boarded=false;
  for(const member of relation.members) {
    const item=data[member.type]?.get(member.ref);
    if(!item || !/^(stop|platform)(_|$)/.test(member.role))continue;
    const points=item.type==='node'?[item]:item.type==='way'?(item.nodes??[]).map(id=>data.node.get(id)).filter(Boolean):[];
    const near=p=>points.some(n=>coords([n.lon,n.lat]) && meters(p,[n.lon,n.lat])<=radius);
    if(boarded && usableBoard(member,false) && near(to))return true;
    if(usableBoard(member,true) && near(from))boarded=true;
  }
  return false;
}
const ends=w=>[w.nodes[0],w.nodes.at(-1)];
const join=(a,b)=>ends(a).find(id=>ends(b).includes(id));
function indexed(elements) {
  const data={way:new Map(),node:new Map(),relation:new Map()};
  for(const e of elements)data[e.type]?.set(e.id,e);
  return data;
}
function coordinate(data,id){const n=data.node.get(id);return n && [n.lon,n.lat];}
function passable(way) {
  const t=way.tags??{};
  return roadTypes.test(t.highway) && ![t.bus,t.psv,t.motor_vehicle,t.vehicle,t.access].some(v=>v==='no'||v==='private');
}
async function fillShortGap(a,b,data,fetcher,signal) {
  // A missing bridge or short split is accepted only if the OSM core map contains
  // one public motor way sharing both exact IDs AND the same road name/ref.
  const sameRoad=(one,two)=>one.tags?.ref&&one.tags.ref===two.tags?.ref||one.tags?.name&&one.tags.name===two.tags?.name;
  if(!passable(a)||!passable(b)||!sameRoad(a,b))return;
  const pairs=ends(a).flatMap(i=>ends(b).map(j=>({i,j,p:coordinate(data,i),q:coordinate(data,j)})))
    .filter(({p,q})=>coords(p)&&coords(q)&&meters(p,q)<65);
  if(pairs.length!==1)return;
  const {i,j,p,q}=pairs[0];
  const nearby=await json(fetcher,core+'map.json?bbox='+box([(p[0]+q[0])/2,(p[1]+q[1])/2],75),signal,1800000);
  const ways=nearby.filter(w=>w.type==='way' && w.id!==a.id && w.id!==b.id && passable(w) && sameRoad(w,a) && sameRoad(w,b)
    && w.nodes?.length>=2 && w.nodes.length<=40 && ends(w).includes(i) && ends(w).includes(j));
  if(ways.length!==1)return;
  for(const n of nearby)if(n.type==='node')data.node.set(n.id,n);
  const points=ways[0].nodes.map(id=>coordinate(data,id));
  if(points.some(p=>!coords(p)) || points.slice(1).reduce((n,p,i)=>n+meters(p,points[i]),0)>100)return;
  return {...ways[0],role:''};
}
function wayDirections(w,mode) {
  const direction=w.tags?.['oneway:bus'] ?? w.tags?.['oneway:psv'] ?? w.tags?.oneway;
  const bus=modes.bus.includes(mode);
  return [w.role!=='backward' && !(bus&&direction==='-1'),
    w.role!=='forward' && !(bus&&(['yes','1','true'].includes(direction)||(!direction&&w.tags?.junction==='roundabout')))];
}
function oriented(run,data,mode) {
  const points=[],permissions=[];
  for(let i=0;i<run.length;i++) {
    const way=run[i],ids=way.nodes;
    const reversed=i?points.at(-1).id===ids.at(-1):run.length>1 && ids[0]===join(way,run[1]);
    const nodes=reversed?ids.slice().reverse():ids;
    if(i && points.at(-1).id!==nodes[0])return;
    const dirs=wayDirections(way,mode);if(reversed)dirs.reverse();
    for(let j=i?1:0;j<nodes.length;j++){
      const p=coordinate(data,nodes[j]);if(!coords(p))return;
      if(points.length)permissions.push(dirs);
      points.push({id:nodes[j],p});
    }
  }
  return {points:points.map(v=>v.p),permissions};
}
function closest(p,line) {
  let best;
  const cos=Math.cos(p[1]*Math.PI/180);
  for(let i=0;i<line.length-1;i++){
    const [a,b]=[line[i],line[i+1]], dx=(b[0]-a[0])*cos,dy=b[1]-a[1],dd=dx*dx+dy*dy;
    if(!dd)continue;
    const t=Math.max(0,Math.min(1,(((p[0]-a[0])*cos)*dx+(p[1]-a[1])*dy)/dd));
    const q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])],dist=meters(p,q);
    if(!best||dist<best.dist)best={index:i,t,q,dist};
  }
  return best;
}
function clip({points,permissions},a,b) {
  const reverse=a.index+a.t>b.index+b.t;
  const [left,right]=reverse?[b,a]:[a,b];
  if(permissions.slice(left.index,right.index+1).some(edge=>!edge[reverse?1:0]))return [];
  const slice=[left.q,...points.slice(left.index+1,right.index+1),right.q];
  const result=slice.filter((p,i)=>!i||meters(p,slice[i-1])>.05);
  return reverse?result.reverse():result;
}
async function routeShape(id,from,to,mode,service,fetcher,signal) {
  const data=indexed(await json(fetcher,core+'relation/'+id+'/full.json',signal));
  const r=data.relation.get(id);
  const snap=modes.bus.includes(r?.tags?.route)?120:360;
  if(!r||!isCandidate(r,mode,service)||!r.members?.length||r.members.length>3500||!servedInOrder(r,data,from,to,snap))return;
  const members=r.members.filter(m=>m.type==='way'&&['','forward','backward'].includes(m.role));
  const runs=[];let run=[],tries=0;const complements=[];
  for(const member of members) {
    const w=data.way.get(member.ref);
    if(!w?.nodes||w.nodes.length<2){if(run.length)runs.push(run);run=[];continue;}
    const way={...w,role:member.role};
    if(run.length && !join(run.at(-1),way)){
      const bridge=modes.bus.includes(r.tags.route) && tries++<2 && await fillShortGap(run.at(-1),way,data,fetcher,signal);
      if(bridge){run.push(bridge);complements.push(bridge.id);}
      else {runs.push(run);run=[];}
    }
    run.push(way);
  }
  if(run.length)runs.push(run);
  const chains=runs.map(run=>oriented(run,data,r.tags.route)).filter(Boolean).map(chain=>({
    chain,from:closest(from,chain.points),to:closest(to,chain.points)
  })).filter(row=>row.from && row.to);
  // A chain ending near a gap must not swallow a stop that belongs on a disconnected
  // continuation. Both globally nearest stop projections must be on one connected chain.
  const nearFrom=Math.min(snap,...chains.map(v=>v.from.dist+1));
  const nearTo=Math.min(snap,...chains.map(v=>v.to.dist+1));
  for(const row of chains) {
    if(row.from.dist>nearFrom || row.to.dist>nearTo)continue;
    const shape=clip(row.chain,row.from,row.to);
    if(shape.length<2 || shape.length>24000)continue;
    return {points:shape,relationId:id,service:r.tags.ref || r.tags.name,complements};
  }
}
/** Optional evidence callback identifies the OSM relation and any explicitly verified short connectors. */
export async function publicTransitShape(from,to,mode,service='',geoFetch=fetch,onEvidence) {
  if(!Object.hasOwn(modes,mode)||!coords(from)||!coords(to)||meters(from,to)<25||meters(from,to)>450000)return [];
  const signal=AbortSignal.timeout(19500);
  try {
    const hits=await candidates(from,to,mode,service,geoFetch,signal);
    if(!hits.length || hits.length>6)return [];
    const shapes=(await Promise.all(hits.map(e=>routeShape(e.id,from,to,mode,service,geoFetch,signal)))).filter(Boolean);
    if(!shapes.length)return [];
    if(shapes.length>1 && shapes.some(s=>JSON.stringify(s.points)!==JSON.stringify(shapes[0].points)))return [];
    const {points,...evidence}=shapes[0];onEvidence?.(evidence);
    return points;
  } catch {return [];}
}
