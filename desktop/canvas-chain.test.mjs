import assert from 'node:assert/strict';
import test from 'node:test';
import {createCanvasWorkflowRunner} from './app/canvas-workflow.mjs';
import {checkHotelPlatforms} from './app/canvas-hotel-check.mjs';

const at='2026-11-29T01:20:00Z';
const hotel={name:'Kansai Hotel',maxNightlyCny:2000,urls:{booking:'https://www.booking.com/hotel/jp/kansai.en-gb.html',agoda:'https://www.agoda.com/kansai-hotel/hotel/osaka-jp.html',trip:'https://www.trip.com/hotels/osaka-hotel-detail-1234/kansai-hotel/'}};
const stay={checkIn:'2027-01-10',checkOut:'2027-01-11',adults:2,rooms:1};
const own='On-site natural hot spring', nearby='A nearby hot spring is open.';
const dates='2027-01-10 – 2027-01-11, 2 adults, 1 room',price='Double room: CNY 1,800 per night, breakfast included';
const page=async (url,platform)=>({url,title:hotel.name,headline:hotel.name,facilityText:platform==='booking'?own:nearby,text:[hotel.name,platform==='booking'?own:nearby,dates,price].join('\n')});
const proposals=()=>({sites:['booking','agoda','trip'].map(platform=>({platform,identity:hotel.name,onsen:platform==='booking'?own:nearby,offer:price,stay:dates}))});
test('hotel receipts inspect each platform separately and never give an undated room quote or count nearby onsen',async()=>{
  const calls=[];
  const opts={at,hotel,readPage:(url,platform)=>{calls.push(platform);return page(url,platform);},google:()=>assert.fail('explicit page supplied'),ask:proposals};
  const result=await checkHotelPlatforms(opts);
  assert.deepEqual(calls.sort(),['agoda','booking','trip']);assert.equal(result.hotelEvidence.length,3);
  assert.equal(result.hotelEvidence[0].onsen,own);assert.equal(result.hotelEvidence[1].onsen,undefined);
  assert.ok(result.hotelEvidence.every(e=>!e.price && !e.breakfast));assert.match(result.text,/尚未指定/);
  const dated=await checkHotelPlatforms({...opts,hotel:{...hotel,stay}});
  assert.equal(dated.hotelEvidence[0].verdict,'matched'); assert.equal(dated.hotelEvidence[1].verdict,'unknown');assert.equal(dated.hotelEvidence[0].price,price);assert.equal(dated.hotelEvidence[0].breakfast,price);
  const above=await checkHotelPlatforms({...opts,hotel:{...hotel,stay,maxNightlyCny:1799}});
  assert.equal(above.hotelEvidence[0].verdict,'excluded');
  const incorrect=await checkHotelPlatforms({...opts,hotel:{...hotel,stay:{...stay,rooms:2}}});
  assert.ok(incorrect.hotelEvidence.every(e=>!e.price));
  const invented=await checkHotelPlatforms({...opts,hotel:{...hotel,stay},ask:()=>({sites:proposals().sites.map(s=>({...s,offer:'CNY 19 per night'}))})});
  assert.ok(invented.hotelEvidence.every(e=>!e.price));
});
test('discovery opens only indexed official property pages; page restrictions and unrelated hotel titles remain explicit',async()=>{
  const query=[];const seen=[];
  const result=await checkHotelPlatforms({hotel:{name:hotel.name},at,ask:proposals,google:async u=>{
    const p=new URL(u).searchParams.get('q').match(/site:(\w+)\.com/u)[1];query.push(p);
    return {links:['https://random.example/hotel/other',hotel.urls[p]]};},readPage:async(u,p)=>{
    seen.push(p);if(p==='booking')throw Error('平台要求人机验证');if(p==='trip')return {...await page(u,p),title:'Unrelated Lodge',headline:'Unrelated Lodge'};return page(u,p);}});
  assert.deepEqual(query.sort(),['agoda','booking','trip']);assert.equal(seen.length,3);
  assert.deepEqual(result.hotelEvidence.map(e=>e.status),['unavailable','read','unconfirmed']);assert.deepEqual(result.sources,[hotel.urls.agoda]);
});
const card=(id,kind,extra={})=>({noteId:id,idea:{title:id},[kind]:kind==='resultCard'?{expectation:id,...extra}:{tool:'custom',query:id,output:id,...extra}});
const link=(from,to)=>({from,to,id:from+'-'+to});
const profile={tool:'codex',connectionId:'test'};
function runBoard(board,respond,extras={}) {
  return createCanvasWorkflowRunner({plan:()=>board,save:(_id,_sig,res)=>res,readConfigured:()=>[profile],connections:()=>[profile],
    assist:async job=>({...job,sourceSessionId:'test',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',output:respond(job)}),
    google:()=>assert.fail('unexpected google'),...extras})({boardId:'board',...(extras.scope && {scope:extras.scope})});
}
const basic={id:'board',title:'fixture',files:[],notes:[]};
test('downstream result consumes the fresh upstream result, fanout is dispatched in a single downstream batch',async()=>{
  const stale={text:'yesterday stale',by:'agent',at,sources:[]};
  const board={...basic,cards:[card('m','methodCall'),card('first','resultCard',{result:stale}),card('m2','methodCall'),card('b','resultCard'),card('c','resultCard')],
    links:[link('m','first'),link('first','m2'),link('m2','b'),link('m2','c')],targets:['first','b','c'].map(id=>({id,title:id,expectation:id}))};
  const batches=[];
  const output=await runBoard(board,job=>{
    const data=JSON.parse(job.prompt.split('\n').at(-1));batches.push(data.targets.map(t=>t.id));
    if(batches.length===2)assert.equal(data.cards.find(c=>c.noteId==='first').resultCard.result.text,'fresh result');
    return {outputs:data.targets.map((t,i)=>({target:i,text:batches.length===1?'fresh result':'received '+t.id,sources:[]})),missing:''};});
  assert.deepEqual(batches,[['first'],['method-output-0'],['b','c']]);assert.deepEqual(output.map(r=>r.text),['fresh result','received b','received c']);
});
test('read-only input result is used in a scoped hotel check; duplicate targets do not query each platform twice',async()=>{
  const candidate={text:'hotel candidate',at,by:'workflow',status:'partial',sources:[],filtered:{total:1,matched:0,unknown:1,conditions:[],items:[],pendingItems:[{name:hotel.name,facts:['温泉']}]}};
  const board={...basic,cards:[card('input','resultCard',{result:candidate}),card('verify','methodCall',{hotelCheck:hotel}),card('r','resultCard'),card('s','resultCard')],
    links:[link('input','verify'),link('verify','r'),link('verify','s')],targets:[{id:'r'},{id:'s'}]};
  let visits=0,agents=0;
  const receipts=await runBoard(board,job=>{agents++;assert.match(job.prompt,/用户选择了局部运行/u);return proposals();},
    {scope:{nodeIds:board.cards.map(c=>c.noteId),linkIds:board.links.map(e=>e.id)},readHotelPage:(...args)=>{visits++;return page(...args);}});
  assert.equal(visits,3);assert.equal(agents,1);assert.deepEqual(receipts[0],receipts[1]);
});
test('result cycles report the problem without dispatch or overwrite',async()=>{
  const board={...basic,cards:[card('m','methodCall'),card('r','resultCard')],links:[link('m','r'),link('r','m')],targets:[{id:'r'}]};
  await assert.rejects(runBoard(board,()=>assert.fail()),/循环/u);
});

test('a shared generic method executes once when its routes have different depths, including a direct method-to-method connection',async()=>{
  const board={...basic,cards:[card('source','methodCall'),card('a','resultCard'),card('transform','methodCall'),card('b','resultCard')],
    links:[link('source','a'),link('source','transform'),link('a','transform'),link('transform','b')],
    targets:[{id:'a'},{id:'b'}]};
  const seen=[];
  const results=await runBoard(board,job=>{
    const data=JSON.parse(job.prompt.split('\n').at(-1));
    seen.push(...data.cards.filter(c=>c.methodCall).map(c=>c.noteId));
    if(data.cards.some(c=>c.noteId==='transform')) {
      const carried=data.cards.filter(c=>c.resultCard?.result);
      assert.equal(carried.length,2);assert.ok(carried.every(c=>c.resultCard.result.text==='prepared'));
    }
    return {outputs:data.targets.map((t,index)=>({target:index,text:'prepared',sources:[]})),missing:''};
  });
  assert.deepEqual(seen,['source','transform']);assert.equal(results.length,2);
});
test('Agoda locale redirects keep the property identity, transient reads retry and saved sources omit session parameters', async()=>{
  let calls=0;
  const url='https://www.agoda.com/airport-hotel/hotel/osaka-jp.html';
  const chosen={...hotel,name:'机场旅馆',urls:{...hotel.urls,agoda:url.replace('.com/','.com/en-us/')}};
  const outcome=await checkHotelPlatforms({hotel:chosen,at,google:async()=>({links:[]}),readPage:async(address,platform)=>{
    if(platform!=='agoda') throw Error('平台要求人机验证');
    if(++calls===1)throw Error('平台读取超时');
    return {url:url+'?ds=temporary',title:'Airport Hotel, Osaka',headline:'Airport Hotel',facilityText:own,text:'Airport Hotel. On-site natural hot spring.'};
  },ask:async()=>({sites:[{platform:'agoda',identity:'Airport Hotel',onsen:own,offer:'',stay:''}]})});
  assert.equal(calls,2);
  const evidence=outcome.hotelEvidence.find(e=>e.platform==='agoda');
  assert.equal(evidence.status,'read');
  assert.equal(evidence.url,url);
  assert.equal(evidence.onsen,own);
});

test('only complete property facility entries establish or exclude onsen, including the HATAGO response regression',async()=>{
  const reply='We are delighted to have received your kind words regarding our staff, guest rooms, and our hotel’s signature hot spring.';
  for(const [facility,quote,expected] of [
    ['Public bath',reply,undefined],['Public bath','hot spring',undefined],
    [reply,reply,undefined],['Private onsen-style shared bath','Private onsen',undefined],
    ['Artificial hot spring bath','hot spring bath',undefined],['館内には人工温泉風の大浴場があります','温泉',undefined],
    ['Nearby private onsen','private onsen',undefined],['No on-site hot spring','on-site hot spring','excluded'],
    ['Hot spring bath','Hot spring bath','matched'],['On-site natural hot spring','natural hot spring','matched']
  ]) {
    const data=await checkHotelPlatforms({hotel:{...hotel,stay},at,google:()=>assert.fail(),
      readPage:async(url,p)=>({...await page(url,p),facilityText:facility,text:[facility,reply,dates,price].join('\n')}),
      ask:()=>({sites:proposals().sites.map(s=>({...s,onsen:quote}))})});
    for(const e of data.hotelEvidence) {
      assert.equal(e.onsen,expected ? facility : undefined,quote);assert.equal(e.verdict,expected || 'unknown',quote);
    }
  }
});
