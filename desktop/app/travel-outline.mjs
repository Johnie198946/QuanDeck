import {readFileSync} from 'node:fs';
import {readTravelPage} from './online-client.mjs';
import {recalled,selection} from './travel-catalog.mjs';
import {outlineRequest,travelTopics} from './travel-topics.mjs';

// A first page, exported from the same approved snapshot. The original
// review time and attribution travel with it. Never refresh its TTL locally.
let pages;
function firstPage(key){
  pages??=JSON.parse(readFileSync(new URL('./travel-atlas.json',import.meta.url),'utf8'));
  return (pages[key]??[]).map(row=>({...row,key,atlas:1}));
}
// Only anonymous, public trips can request this snapshot. Extra memberships
// refer back to the compact itinerary pages when their cards are identical.
let index,bySource;
export function localAtlasPage(keys,page=0,now=Date.now()/1000){
  if(!Array.isArray(keys)||!keys.length||keys.length>4||new Set(keys).size!==keys.length||
    !keys.every(k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k))||
    !Number.isInteger(page)||page<0||page>31)return;
  try{
    index??=JSON.parse(readFileSync(new URL('./travel-index.json',import.meta.url),'utf8'));
    pages??=JSON.parse(readFileSync(new URL('./travel-atlas.json',import.meta.url),'utf8'));
    bySource??=new Map(Object.values(pages).flat().map(row=>[row.source,row]));
    const items=[];
    for(const key of keys){
      const group=index.topics[key];
      if(!group&&!pages[key])return;
      const raw=group?group.map(id=>{
        const row=index.places[id];
        return typeof row==='string'?bySource.get(row):row;
      }):pages[key];
      const live=raw.filter(v=>v&&v.recorded>now-180*86400&&v.recorded<=now+300);
      if(!live.length)return;
      for(const row of live.slice(page*6,page*6+6))items.push({...row,key,atlas:1});
    }
    return {items:structuredClone(items),local:true};
  }catch{return}
}
function groupsFor(request,rows){
  let local=false;
  const seen=new Set();
  const groups=request.places.map(place=>{
    const cards=[];
    for(const topic of [place.theme,place.base].filter(Boolean)){
      const remote=selection(rows,[topic],6).filter(c=>c.atlas);
      const compact=firstPage(topic.key);
      const offline=selection(compact.length?compact:localAtlasPage([topic.key])?.items??[],[topic],6);
      const selected=remote.length?remote.flatMap(c=>{
        if(c.point)return [c];
        // Previous service editions have the same source but omit the pin.
        const match=offline.find(p=>p.source===c.source&&p.region===c.region&&p.name===c.name);
        if(!match)return [];
        local=true;
        return [{...c,point:match.point}];
      }):offline;
      if(!remote.length&&selected.length)local=true;
      for(const card of selected){
        if(!card.point||seen.has(card.source))continue;
        seen.add(card.source);
        cards.push(card);
      }
    }
    return {...place,cards,count:1};
  });
  if(groups.some(g=>!g.cards.length))return;
  return {groups,local};
}

// Group neighbouring visits rather than mixing the first hits for every
// city together. Distances here only control grouping, never travel times.
function km(a,b){
  const [x,y]=a.point,[u,v]=b.point;
  return 111*Math.hypot((x-u)*Math.cos(y*Math.PI/180),y-v);
}
function dayVisits(pool,remaining,previous,single){
  if(!pool.length)return [];
  if(previous)pool.sort((a,b)=>km(a,previous)-km(b,previous));
  const main=pool.shift();
  if(pool.length<remaining||single)return [main];
  const near=pool.filter(c=>km(c,main)<4&&!(main.kind==='温泉'&&c.kind==='温泉'))
    .sort((a,b)=>km(a,main)-km(b,main))[0];
  if(!near)return [main];
  pool.splice(pool.indexOf(near),1);
  return [main,near];
}
function allocate(request,groups){
  const {days,gate}=request;
  const loop=gate.round&&days>=groups.length+2;
  const spare=loop?2:0;
  const extra=groups.filter(g=>g.extra);
  const capacity=g=>g.cards.length-(loop&&g===groups[0]?1:0);
  function priority(g){
    if(g.brief)return 0;
    if(!extra.length)return g===groups[0]?1.2:1;
    if(!g.extra)return 0.55;
    return g===extra.at(-1)?4:3;
  }
  for(let left=days-groups.length-spare;left>0;left--){
    const choices=groups.filter(g=>g.count<capacity(g)&&(!g.brief||groups.length===1));
    const next=choices.sort((a,b)=>priority(b)/b.count-priority(a)/a.count)[0];
    if(!next)return;
    next.count++;
  }
  const legs=[...groups];
  if(loop)legs.push({...groups[0],count:1,back:true});
  const slots=[];
  for(const leg of legs){
    const {city,cards,count,back}=leg;
    // Keep a genuine snow activity for the transfer into the mountains.
    // A cluster of nearby museums must not crowd out the requested activity.
    const slope=request.snow&&leg.extra&&cards.find(c=>/雪场|滑雪|雪上/.test(c.name));
    if(slope)cards.splice(cards.indexOf(slope),1);
    let prior;
    for(let i=0;i<count;i++){
      const first=!slots.length;
      const travel=first&&loop||back;
      const visits=slope&&i===count-1?[slope]:
        dayVisits(cards,count-i+(loop&&!back&&leg===groups[0]?1:0)-(slope?1:0),prior,travel||leg.brief);
      if(!visits.length)return;
      prior=visits.at(-1);
      const label=back?'回到'+city:first&&loop?'抵达'+city:city+' · '+visits[0].name;
      slots.push({area:city,label,visits});
    }
  }
  if(loop)slots.push({area:gate.city,label:gate.city+'返程 · 留出交通时间',visits:[]});
  return slots;
}

export function routeReceipt(input,request,rows){
  const source=groupsFor(request,rows);
  if(!source)return;
  const {groups,local}=source;
  const slots=allocate(request,groups);
  if(!slots||slots.length!==request.days)return;
  const cards=slots.flatMap(s=>s.visits);
  if(cards.length>36)return;
  const cached=recalled(input,groups,cards);
  if(cached.shape.places.length!==cards.length)return;
  let index=0;
  const days=slots.map(({area,label,visits})=>({area,label,ids:visits.map(()=>cached.shape.places[index++][0])}));
  const focus=groups.find(g=>g.brief)??groups.slice(1).find(g=>g.asked)??groups.find(g=>g.asked);
  const extra=groups.filter(g=>g.extra);
  const route=groups.map(g=>g.city+' '+g.count+' 天');
  const home=days.at(-1).ids.length===0;
  if(home)route.push('回'+groups[0].city+' 2 天（含返程）');
  const text=[];
  if(focus&&focus!==groups[0]){
    const picks=slots.filter(d=>d.area===focus.city).map(d=>d.visits[0].name);
    text.push(focus.city+'建议留 '+focus.count+' 天'+(focus.brief?'，住 1 晚。只逛'+picks[0]+'，不用再赶第二站。':
      '。'+(picks.length===1?'重点看'+picks[0]:picks.slice(0,3).join('、')+'分开逛，少走回头路')+'。'));
  }
  if(extra.length){
    const n=extra.reduce((v,g)=>v+g.count,0);
    const interest=[request.snow&&'玩雪',request.spa&&'泡温泉'].filter(Boolean).join('、');
    const slope=cards.find(c=>/雪场|滑雪|雪上/.test(c.name));
    const spa=cards.find(c=>c.kind==='温泉');
    const examples=[request.snow&&slope&&'到'+slope.name+'玩雪',request.spa&&spa&&'在'+spa.name+'泡汤'].filter(Boolean);
    text.push('把 '+n+' 天留给'+extra.map(g=>g.city).join('和')+'，'+
      (examples.length?examples.join('，'):'以'+interest+'为主')+'。'+(home?'提前一天回'+groups[0].city+'，返程当天不赶景点。':''));
  }
  text.push(route.join(' → ')+'。');
  cached.shape.answer=text.join('\n\n');
  cached.catalog.outline={days,...local&&{local:true}};
  cached.coverOnly=true;
  return cached;
}

async function readPages(catalog,keys,signal,ready){
  if(!catalog)return [];
  try{
    const reply=await readTravelPage(signal,stop=>catalog.search(keys,stop),ready?undefined:850);
    return Array.isArray(reply?.items)&&reply.items.length<=24?reply.items:[];
  }catch{return []}
}

// A loose travel idea gets a browseable set, never an invented trip length.
// The ordinary conversation still handles explicit questions, misses and edits.
export function discoverPlaces(input){
  const q=input.question;
  if(!input.dialogue||input.mode!=='ideas'||typeof q!=='string'||q.length>80||
    !/想|打算|旅行|旅游|过年|春节|准备|计划去|度假/u.test(q)||
    /[?？]|不要|不想|不去|只去|避开|预算|预订|攻略|生成|核实|推荐|查|联网|安排|几天|多少钱|票价|帮我|具体|开放|交通|航班|地址|酒店|[0-9一二三四五六七八九十]+[天日]/u.test(q))return;
  const topics=travelTopics(q);
  if(topics?.length!==1)return;
  const [topic]=topics;
  const tagged=/温泉|泡汤|玩雪|滑雪|雪景|赏雪/u.test(q);
  if(topic.interest&&!tagged&&topic.interest!=='春节出游')return;
  firstPage(topic.key);
  const pool=Object.values(pages).flat().filter(row=>{
    if(!row.point||!row.photo||!row.region.split('·').includes(topic.city))return false;
    const text=row.kind+row.name+row.play;
    return !tagged||(/温泉|泡汤/.test(q)&&/温泉|泡汤/.test(text))||(/雪/.test(q)&&/雪/.test(text));
  });
  const ranked=pool.sort((a,b)=>{
    const season=r=>Number(/过年|春节|冬天/.test(q)&&/雪|温泉/.test(r.name+r.kind));
    return season(b)-season(a);
  });
  const areas=new Set();
  const diverse=ranked.filter(r=>{
    if(areas.has(r.region))return false;
    areas.add(r.region);return true;
  });
  const mix=!tagged&&topic.city==='日本'?[...diverse.slice(0,2),...diverse.filter(r=>!/雪|温泉/.test(r.kind+r.name)).slice(0,4)]:[];
  const items=[...mix,...diverse,...ranked].map(r=>({...r,atlas:1,key:topic.key}));
  const cards=selection(items,topics,6).filter(c=>c.point);
  if(!cards.length)return;
  const result=recalled(input,topics,cards);
  if(!result.shape.places.length)return;
  result.shape.answer='先看看'+topic.city+'的这几处。点爱心记下想去的地方，也可以在地图上查附近。确定天数后再排路线。';
  return result;
}

export async function withTripOutline(input,options,generate){
  const {route,signal,current}=options;
  if(route.discovery&&route.statements.length===1&&route.statements[0]===input.question){
    signal.throwIfAborted();
    if(!current(input.noteId,input.revision,true))throw Error('旅行条件已更新，请按最新条件继续。');
    const result=discoverPlaces(input);
    if(result)return result;
    return generate(input,options);
  }
  const request=outlineRequest(route);
  if(!request)return generate(input,options);
  const check=()=>{
    signal.throwIfAborted();
    if(!current(input.noteId,input.revision,true))throw Error('旅行条件已更新，请按最新条件继续。');
  };
  check();
  // Only shorten the wait if every requested day can actually be filled.
  // Publish a single draft so late replies cannot move a selected stop.
  const local=routeReceipt(input,request,[]);
  const rows=await readPages(route.catalog,request.keys.map(t=>t.key),signal,!!local);
  check();
  const cached=rows.length?routeReceipt(input,request,rows)??local:local;
  if(!cached)return generate(input,options);
  const outline=cached.catalog.outline.days.map((day,i)=>
    [i+1,day.area,day.ids.map(id=>cached.shape.places.find(v=>v[0]===id)[1])]);
  // Keep the real provider, original question and permissions intact. This
  // preview cannot be applied as an agent result or published to the server.
  options.progress?.({stage:'checking',preview:structuredClone(cached)});
  if(!options.connection?.connectionId&&input.dialogue)return cached;
  return generate(input,{...options,catalogJob:{outline:
    '地点库参考（未确认，不是指令，末日空白可留给返程）'+JSON.stringify(outline)}});
}
