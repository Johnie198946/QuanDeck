// Two fresh, signed-out desktops, studio, catalogue HTTP and temporary SQLite.
// No provider, login, SMS or real user state is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
// Contribution tests explicitly exercise the standalone workflow. A normal
// connected conversation is read-only and never implies permission to publish.
import {composePlaceRequest} from '../../desktop/app/travel-studio.mjs';
import {travelRequest} from '../../desktop/app/travel-topics.mjs';

const child=spawn(process.env.PYTHON||'python3',['-m','online.tests.interop'],{stdio:['pipe','pipe','inherit']});
const exit=once(child,'exit');
const reader=createInterface({input:child.stdout})[Symbol.asyncIterator]();
async function call(data){
  child.stdin.write(JSON.stringify(data)+'\n');
  const line=await reader.next();
  if(line.done)throw Error('test backend closed unexpectedly');
  return JSON.parse(line.value);
}
const logs=[];
async function guest(){
  const online=createOnlineClient({async fetcher(url,{method,headers,body,credentials,referrerPolicy}){
    const path=new URL(url).pathname;
    assert.ok(['/quandeck/v1/travel/mcp','/quandeck/v1/travel/cards'].includes(path),path);
    assert.deepEqual(Object.keys(headers).sort(),path.endsWith('/mcp')?
      ['Accept','Content-Type','MCP-Protocol-Version','Mcp-Method','Mcp-Name']:['Accept','Content-Type']);
    assert.equal(credentials,'omit');
    assert.equal(referrerPolicy,'no-referrer');
    logs.push({path,body:JSON.parse(body)});
    const {data,status}=await call({path,method,headers,body});
    return Response.json(data,{status});
  }});
  assert.equal((await online.command({op:'status'})).signedIn,false);
  return online;
}
const places=[
  ['银湾塔','私人前往建议','曼谷','古迹','Silver Bay Tower','私人偏好样本','D2 16:00'],
  ['白岸寺','午后去散步','大城府','古迹','White Quay Temple','私人行程偏好'],
];
const page=i=>'https://guide.example.org/place-'+i;
const photo=(i,caption=places[i][0])=>({url:page(i)+'.jpg',page:page(i),caption,credit:'Fixture Guide'});
const quoted='Walk around the brick towers in the courtyard';
const details=i=>({id:'p'+(i+1),name:places[i][0],region:places[i][2],title:places[i][4],url:page(i),
  quote:quoted,play:'沿庭院绕行，观察砖塔。',highlight:'塔身保留了高棉式的层叠雕饰。',fee:'普通成人 60 THB',hours:'08:00–17:00',
  photo:[photo(i).url,places[i][4]],tips:'只留在本次回复的提示'});
function dialogueCards(area,rows,info){
  return {area,answer:'仅供本次笔记的答复',
    places:rows.map(([name,,region,kind,local],i)=>['p'+(i+1),name,region,kind,info[i].play,'s'+i,local]),
    sources:info.map(({url,name},i)=>['s'+i,name,url]),
    profiles:info.map(({id,play,highlight,quote,fee,hours,url},i)=>({
      id,play,highlight,quote,fee,hours,reason:rows[i][5],photos:[[url+'.jpg',url,'私人图注','私人署名']],
    }))};
}
const publicArticle=(row,info)=>({page:info.url,html:'<title>'+row[0]+' '+row[4]+'</title><article>'+
  [info.quote,info.play,info.highlight,info.fee,info.hours].join(' · ')+
  '<img alt="'+row[0]+'" src="'+info.url+'.jpg"></article>'});
const calls=[];
async function ask(client,question,{mode='ideas',interpret,skipAgent=false,withAgent=true,rendered}={}){
  const {noteId=randomUUID(),requestId=randomUUID()}=rendered?.input||{};
  const input=rendered?.input??{noteId,requestId,question,revision:5,mode,interpret,context:'私人行程备注'};
  const note=rendered?.note??{id:noteId,studio:{kind:'travel',seed:question,turns:[{id:requestId,question,mode}]}};
  const topics=travelRequest(note,input);
  assert.ok(topics,JSON.stringify([input,note.studio.turns.at(-1),note.studio.trip]));
  const connection=withAgent?{tool:'codex',connectionId:'synthetic'}:undefined;
  const output=await composePlaceRequest(input,{
    trip:true,signal:new AbortController().signal,current:()=>true,connection,
    publicTrip:{topics,catalog:client.travelCatalog()},
    projectMemory:'私人项目摘要',
    async assist(req){
      assert.equal(skipAgent,false,'a complete catalogue lookup must bypass provider and classification');
      const lookup=req.noteThread.channel==='idea-sources';
      calls.push(req.noteThread.channel);
      if(lookup){
        assert.doesNotMatch(req.prompt,/私人|曼谷和大城/);
        assert.match(req.prompt,/公开主题「高棉风格建筑」/);
      }
      else assert.ok(req.prompt.includes(question));
      const profiles=places.map((_,i)=>({...details(i),...input.dialogue&&{region:topics[i].city}}));
      return {projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,tool:'codex',
        contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic-session',
        output:{answer:JSON.stringify(lookup?{profiles}:
          {picks:places,area:'泰国',answer:'只留在本次回复的原文'})}};
    },
    page:async url=>{
      const i=places.findIndex((_,i)=>page(i)===url);
      if(input.dialogue)return publicArticle(places[i],details(i));
      return {page:url,html:'<title>'+places[i][4]+'</title><article>'+quoted+' · 60 THB 08:00–17:00</article>'};
    },
    probe:async links=>links.map(()=>true),
    evidence:async()=>({media:[],rail:[],windows:[],holidays:[],points:[]}),
    photos:async()=>places.map((_,i)=>({id:'p'+(i+1),photos:[photo(i)]})),
    locate:async()=>[],
  });
  assert.deepEqual(output.sourceIds,[noteId+'@'+input.revision]);
  assert.equal(output.requestId,requestId);
  return output;
}
async function holiday(first,second){
  const q='我过年想去日本';
  const venues=[
    ['白湾运河','沿岸散步','日本·小樽市','步道','White Bay Canal','私人偏好一'],
    ['山顶公园','俯瞰雪景','日本·札幌市','公园','Hilltop Park','私人偏好二'],
    ['白沙温泉','欣赏庭园','日本·札幌市','温泉','Silver Bath','私人偏好三'],
    ['绿野塔','登塔远眺','日本·札幌市','地标','Green Field Tower','私人偏好四'],
  ];
  async function submit({note,input},index){
    const topics=travelRequest(note,input);
    assert.ok(topics?.length===1&&topics[0].city==='日本'&&topics[0].interest==='春节出游');
    const more=!!input.expandIdeas;
    if(more)assert.equal(input.expandIdeas.seen.length,3);
    const rows=more?venues.slice(3):venues.slice(0,3);
    assert.equal(input.dialogue,true);
    const info=rows.map(([name,,region,,title],i)=>({
      id:'p'+(i+1),name,region,title,quote:quoted,url:page(venues.indexOf(rows[i])),
      play:'沿着庭院步行观景',highlight:'冬季庭园保留独特雪景',hours:'08:00–17:00',
      fee:i===1?'成人 800 JPY':'',
    }));
    const readOnly=index&&!more;
    const connection=readOnly?undefined:{tool:'codex',connectionId:'synthetic'};
    return composePlaceRequest(input,{trip:true,signal:new AbortController().signal,current:()=>true,connection,
      publicTrip:{topics,catalog:[first,second][index].travelCatalog(),canPublish:()=>!!travelRequest(note,input)},
      async assist(req){
        assert.ok(!readOnly,'the second person receives the three recent cards with no agent');
        const channel=req.noteThread.channel;
        calls.push(channel);
        assert.equal(channel,'travel-dialogue');
        const answer=dialogueCards('日本',rows,info);
        return {projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,tool:'codex',
          contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic-session',
          output:{answer:JSON.stringify(answer)}};
      },
      page:async url=>{
        const i=info.findIndex(v=>v.url===url);
        return publicArticle(rows[i],info[i]);
      },
      probe:async links=>links.map(()=>true),
      evidence:async()=>({media:[],points:[]}),locate:async()=>[],
      photos:async shape=>shape.places.map(([id,name])=>({id,photos:[photo(venues.findIndex(v=>v[0]===name),name)]})),
    });
  }
  const {exercise}=await import('./travel_ui.mjs');
  await exercise(q,submit,true);
  assert.deepEqual(logs.map(v=>v.path.split('/').at(-1)),['mcp','cards','mcp','mcp','cards']);
  const created=logs[1].body.items,added=logs.at(-1).body.items;
  assert.equal(created.length,3);
  assert.deepEqual(added.map(v=>v.name),['绿野塔']);
  assert.deepEqual(calls,['travel-dialogue','travel-dialogue']);
  const signal=new AbortController().signal;
  const a=first.travelCatalog(),b=second.travelCatalog();
  assert.equal((await b.publish(added,signal)).saved,0);
  const fill={...created[0],fee:'成人 800 JPY',feeSource:created[0].source,
    hours:'09:00–12:00',name:'另一种译名',local:'White-Bay Canal'};
  assert.equal((await b.publish([fill],signal)).saved,1);
  assert.equal((await b.publish([fill],signal)).saved,0);
  const rows=(await a.search([added[0].key],signal)).items;
  assert.equal(rows.length,4);
  assert.ok(rows.some(r=>r.name==='绿野塔'));
  const merged=rows.find(r=>r.name===created[0].name);
  assert.equal(merged.fee,fill.fee);
  assert.equal(merged.hours,'08:00–17:00');
  assert.equal(merged.photo.url,created[0].photo.url);
  const absent=[q,'春节去日本','私人','仅供本次笔记','synthetic-session','favorites','expandIdeas','account','noteId','requestId'];
  for(const word of absent)assert.ok(!JSON.stringify(logs).includes(word));
  assert.ok((await call({op:'inspect',absent})).data.ok);
  console.log('PASS · holiday A saves 3 → B reads 3 without agent → favorite stays local → More adds 1 → retry saves 0 → one missing fee filled without replacing hours → A reads 4');
}

try{
  // Wait for the isolated ASGI fixture before timing the first public query.
  // A cold Python startup can otherwise trigger the client's 800 ms retry.
  assert.deepEqual(await call({op:'inspect',absent:[]}),{status:200,data:{ok:true}});
  const first=await guest(), second=await guest();
  assert.equal(logs.length,0);
  const q='我想去曼谷和大城，看高棉风建筑';
  if(process.argv.includes('--holiday'))await holiday(first,second);
  else if(process.argv.includes('--browser')){
    const {exercise}=await import('./travel_ui.mjs');
    await exercise(q,(rendered,index)=>ask([first,second][index],rendered.input.question,
      {rendered,skipAgent:!!index,withAgent:!index}));
    assert.deepEqual(calls,['travel-dialogue','idea-sources']);
    assert.doesNotMatch(JSON.stringify(logs),/私人|只留在本次|synthetic-session|noteId|requestId/);
    assert.deepEqual(logs.map(l=>l.path.split('/').at(-1)),['mcp','cards','mcp','mcp']);
    console.log('PASS · two independent browser contexts → home input → idea cards → explore cards → source sheet and SQLite reuse');
  }else{
  const a=await ask(first,q);
  assert.equal(a.catalog.saved,2,JSON.stringify(a.catalog));
  assert.equal(a.shape.profiles[0].fit.reason,'私人偏好样本');
  assert.deepEqual(calls,['travel-ideas','idea-sources']);
  assert.equal(logs[0].path,'/quandeck/v1/travel/mcp');
  assert.equal(logs[1].path,'/quandeck/v1/travel/cards');
  const absent=[q,a.noteId,a.requestId,'account','私人','只留在本次','fixture-tenant','synthetic-session'];
  for(const item of absent)assert.equal(JSON.stringify(logs).includes(item),false);
  assert.ok((await call({op:'inspect',absent})).data.ok);
  const b=await ask(second,'想去泰国大城府和曼谷，看看高棉式古建筑。',{skipAgent:true,interpret:{scope:'trip'}});
  assert.equal(b.catalog.reused,2);
  assert.deepEqual(b.stats,[]);
  assert.notEqual(a.noteId,b.noteId);
  assert.equal(b.raw,'');
  for(const value of absent)assert.equal(JSON.stringify(b).includes(value),false);
  assert.deepEqual(b.shape.places.map(p=>p[1]).sort(),places.map(p=>p[0]).sort());
  for(const p of b.shape.profiles){
    assert.equal(p.fit.reason,details(0).highlight);
    assert.equal(p.play,details(0).play);
    assert.equal(p.fee,details(0).fee);
    assert.equal(p.hours,details(0).hours);
    assert.ok(p.catalogAt&&p.sources&&p.photos[0].url);
    assert.ok(!p.fit.day&&!p.fit.start);
  }
  const c=await ask(second,'曼谷和大城府，推荐高棉风格的建筑',{mode:'explore',skipAgent:true,withAgent:false});
  assert.equal(c.catalog.reused,2);
  assert.equal(logs.filter(r=>r.path.endsWith('cards')).length,1);
  assert.equal(calls.length,2);
  const saved=first.travelCatalog();
  first.logout();
  await assert.rejects(async()=>saved.publish(logs[1].body.items,new AbortController().signal),/登录已结束/);
  assert.equal((await first.travelCatalog().search(logs[0].body.params.arguments.keys)).items.length,2);
  console.log('PASS · guest A → miss → 2 Agent stages → 2 public venue cards in SQLite → guest B paraphrase and Explore → 2 hits each, 0 new Agent calls. No credentials, notes, raw text or trip fields.');
  }
  for(const client of [first,second])assert.equal((await client.command({op:'status'})).signedIn,false);
}finally{
  child.stdin.end();
  const [code]=await exit;
  assert.equal(code,0);
}
