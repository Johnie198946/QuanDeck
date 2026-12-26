// End-to-end across desktop login, studio, catalogue HTTP contracts, SQLite,
// a second identity and a fresh note. No provider, SMS or remote state is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
import {composeStudio} from '../../desktop/app/travel-studio.mjs';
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
async function signedIn(id){
  const online=createOnlineClient({async fetcher(url,{method,headers,body}){
    const path=new URL(url).pathname;
    if(path==='/api/v1/auth/phone/login')return Response.json({success:true,token:id.repeat(32)});
    if(path.includes('/travel/'))logs.push({path,body:JSON.parse(body)});
    const {data,status}=await call({path,method,headers,body});
    return Response.json(data,{status});
  }});
  const session=await online.command({op:'login',phone:'13800000000',code:'000000'});
  assert.ok(session.signedIn);
  return {...online,session};
}
const places=[
  ['银湾塔','私人前往建议','曼谷','古迹','Silver Bay Tower','私人偏好样本','D2 16:00'],
  ['白岸寺','午后去散步','大城府','古迹','White Quay Temple','私人行程偏好'],
];
const page=i=>'https://guide.example.org/place-'+i;
const photo=i=>({url:page(i)+'.jpg',page:page(i),caption:places[i][0],credit:'Fixture Guide'});
const quoted='Walk around the brick towers in the courtyard';
const details=i=>({id:'p'+(i+1),name:places[i][0],region:places[i][2],title:places[i][4],url:page(i),
  quote:quoted,play:'沿庭院绕行，观察砖塔。',highlight:'塔身保留了高棉式的层叠雕饰。',fee:'普通成人 60 THB',hours:'08:00–17:00',
  photo:[photo(i).url,places[i][4]],tips:'只留在本次回复的提示'});
const calls=[];
async function ask(client,question,{mode='ideas',interpret,skipAgent=false,withAgent=true,rendered}={}){
  const {noteId=randomUUID(),requestId=randomUUID()}=rendered?.input||{};
  const input=rendered?.input??{noteId,requestId,question,revision:5,mode,interpret,context:'私人行程备注'};
  const note=rendered?.note??{id:noteId,studio:{kind:'travel',seed:question,turns:[{id:requestId,question,mode}]}};
  const topics=travelRequest(note,input);
  assert.ok(topics,JSON.stringify([input,note.studio.turns.at(-1),note.studio.trip]));
  const connection=withAgent?{tool:'codex',connectionId:'synthetic'}:undefined;
  const output=await composeStudio(input,{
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
      return {projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,tool:'codex',
        contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic-session',
        output:{answer:JSON.stringify(lookup?{profiles:places.map((_,i)=>details(i))}:
          {picks:places,area:'泰国',answer:'只留在本次回复的原文'})}};
    },
    page:async url=>{
      const i=places.findIndex((_,i)=>page(i)===url);
      return {page:url,html:'<title>'+places[i][4]+'</title><article>'+quoted+' · 60 THB 08:00–17:00</article>'};
    },
    evidence:async()=>({media:[],rail:[],windows:[],holidays:[],points:[]}),
    photos:async()=>places.map((_,i)=>({id:'p'+(i+1),photos:[photo(i)]})),
    locate:async()=>[],
  });
  assert.deepEqual(output.sourceIds,[noteId+'@'+input.revision]);
  assert.equal(output.requestId,requestId);
  return output;
}
try{
  const first=await signedIn('q'), second=await signedIn('w');
  assert.notEqual(first.session.account,second.session.account);
  const q='我想去曼谷和大城，看高棉风建筑';
  if(process.argv.includes('--browser')){
    const {exercise}=await import('./travel_ui.mjs');
    await exercise(q,(rendered,index)=>ask([first,second][index],rendered.input.question,
      {rendered,skipAgent:!!index,withAgent:!index}));
    assert.deepEqual(calls,['travel-ideas','idea-sources']);
    assert.deepEqual(logs.map(l=>l.path.split('/').at(-1)),['search','cards','search','search']);
    console.log('PASS · two independent browser contexts → home input → idea cards → explore cards → source sheet and SQLite reuse');
  }else{
  const a=await ask(first,q);
  assert.equal(a.catalog.saved,2,JSON.stringify(a.catalog));
  assert.equal(a.shape.profiles[0].fit.reason,'私人偏好样本');
  assert.deepEqual(calls,['travel-ideas','idea-sources']);
  assert.equal(logs[0].path,'/quandeck/v1/travel/search');
  assert.equal(logs[1].path,'/quandeck/v1/travel/cards');
  const absent=[q,a.noteId,a.requestId,first.session.account,'私人','只留在本次','fixture-tenant','synthetic-session'];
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
  assert.equal(first.travelCatalog(),undefined);
  await assert.rejects(async()=>saved.publish(logs[1].body.items,new AbortController().signal),/登录已结束/);
  console.log('PASS · authenticated A → miss → 2 Agent stages → 2 public venue cards in SQLite → B paraphrase and Explore → 2 hits each, 0 new Agent calls. Account, note, raw text and trip fields absent.');
  }
}finally{
  child.stdin.end();
  const [code]=await exit;
  assert.equal(code,0);
}
