import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {egoFlights,farePage,flightCards} from './app/ego-flights.mjs';
import {lookupFlightReferences} from './app/flight-booking.mjs';
import {composeStudio} from './app/travel-studio.mjs';
import {outputGuide} from './app/travel-contract.mjs';
import {composeFlights,flightGuide} from './app/travel-flights.mjs';

const date='2035-12-30',returnDate='2036-01-05';
const query={from:['AAA'],to:['BBB','CCC'],date,returnDate,adults:2,nonstop:true,cabin:1};
const first={from:'AAA',to:'BBB',departure:date+'T22:55',arrival:'2035-12-31T01:10',airline:'测试航司',number:'QA111',
  minutes:135,stop:'直航',total:1111,round:true};
const back={...first,from:'BBB',to:'AAA',departure:returnDate+'T11:55',arrival:returnDate+'T14:10',number:'QA222',total:2034};
const checkedAt='2035-11-01T00:00:00Z';
const cards=flightCards(query,[first],[[back]],checkedAt);
const search=(overrides={})=>({mode:'flights',requestId:randomUUID(),noteId:randomUUID(),revision:5,question:'两个人，直飞',
  flight:{...query,round:true,...overrides}});
const unexpected=()=>assert.fail('no general travel work should be started');
const host=(extras={})=>({current:()=>true,signal:new AbortController().signal,findBrowser:async()=>'ego-browser',
  assist:unexpected,photos:unexpected,evidence:unexpected,shuttles:unexpected,locate:unexpected,...extras});

test('a fare shown beside a departure survives without a paired return, without pricing another itinerary',()=>{
  const preview=flightCards(query,[first])[0].offers[0];
  assert.deepEqual(preview.referenceFare,{price:1111,currency:'HKD',priceBasis:'往返 · 返程未选',sourceUrl:farePage(query)});
  assert.equal(preview.price,undefined);
  assert.equal(cards[0].offers[0].referenceFare,undefined);
  const timed=flightCards({...query,returnHours:[12,18]},[first])[0].offers[0];
  assert.match(timed.referenceFare.priceBasis,/返程不限时段/);
  assert.equal(timed.price,undefined);
  assert.equal(timed.startingPrice,undefined);
  const loose={...back,round:undefined,total:undefined,displayPrice:630};
  const pair=flightCards(query,[first],[[loose]])[0].offers[0];
  assert.equal(pair.referenceFare.price,630);
  assert.equal(pair.referenceFare.priceBasis,'往返 · 网页展示价');
  assert.equal(pair.price,undefined);
  for(const change of [{round:false},{total:-2},{total:undefined},{total:Infinity}]){
    assert.equal(flightCards(query,[{...first,...change}])[0].offers[0].referenceFare,undefined);
  }
  assert.equal(flightCards(query,[first],[[{...back,round:false}]])[0].offers[0].referenceFare,undefined);
});

test('the generated fare reader accepts only a single visible local amount within its own price field',async()=>{
  const journey={...query,to:['BBB'],returnDate:undefined};
  const priceField={offsetWidth:1};
  const time=(at,port)=>({dataset:{testid:at.replace('T',' ')},closest:()=>({innerText:port})});
  const info={offsetWidth:1,querySelectorAll:sel=>sel==='img'?[]:[time(first.departure,'AAA'),time(first.arrival,'BBB')],
    querySelector:sel=>({innerText:sel.includes('stopInfoText')?'直航':sel.includes('Duration')?'2小時15分':'测试航司'})};
  const row={querySelector:sel=>sel==='.select-area-price'?priceField:info,querySelectorAll:()=>[info],innerText:'HK$99'};
  const document={querySelectorAll:s=>s==='.f-info-content'?[row]:[{ariaLabel:'2位成人, 經濟艙',offsetWidth:1}]};
  const page={waitForFunction:async()=>{},evaluate:(reader,input)=>runInNewContext('('+reader+')(input)',{
    document,location:new URL(farePage(journey)),input})};
  const marked=(key,v)=>({stdout:key+' '+JSON.stringify(v)});
  const run=async(_,[,,code])=>{
    if(code.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
    if(code.includes('QUANDECK_SCHEDULE'))return marked('QUANDECK_SCHEDULE',{primary:'p1',documents:[]});
    if(code.includes('QUANDECK_DETAILS'))return marked('QUANDECK_DETAILS',[]);
    if(code.includes('QUANDECK_FLIGHTS')){
      const logs=[];
      const task={page:()=>page};
      await runInNewContext('(async()=>{'+code+'})()',{useTaskSpace:async()=>task,console:{log:s=>logs.push(s)},URL});
      return {stdout:logs.join('\n')};
    }
    return {};
  };
  for(const [text,expected,width=1] of [['HK$1,305',1305],['HK$ 123.50',123.5],['+HK$30'],['HK$1,305\nHK$1,710'],['¥1,200'],['HK$1200',undefined,0]]){
    Object.assign(priceField,{innerText:text,offsetWidth:width});
    const result=await egoFlights(journey,{binary:'ego-browser',run});
    const offer=result.cards[0].offers[0];
    assert.equal(offer.referenceFare?.price,expected);
    assert.equal(offer.price,undefined);
  }
});

test('assisted results retain local currency, incomplete party terms and route-only prices without mixing them',async()=>{
  const base=cards[0], exact=base.offers[0], url='https://example.org/fares';
  const referenceFare={price:32654,priceBasis:'往返 · 网页展示价',currency:'JPY',sourceUrl:url};
  const refs=[{route:'AAA ⇄ BBB',fare:'JPY 23200 起',sourceUrl:url}];
  const run=async offers=>composeFlights(search({assisted:true}),{
    connection:{connectionId:'example',tool:'codex'},guard:()=>{},progress:()=>{},ask:async guide=>{
      assert.match(guide,/referenceFare/);assert.match(guide,/JPY/);
      return {answer:'test'};
    },readAgentFlightReply:()=>({reply:'仅供参考',flights:[
      {...base,offers,references:refs},{...base,adults:1,offers:[exact]},{...base,offers:[],references:[{...refs[0],sourceUrl:'https://localhost/test'}]}
    ]})});
  for(const [row,expected] of [
    [{...exact,price:undefined,currency:undefined,referenceFare},32654],
    [{...exact,priceBasis:'2 人往返预估'},2034],
    [{...exact,priceBasis:'往返'},2034],
    [{...exact,priceBasis:undefined},2034],
    [{...exact,priceBasis:'往返补差价'},undefined],
    [{...exact,priceBasis:'单程'},undefined],
  ]){
    const {shape}=await run([row]);
    assert.equal(shape.flightCards.length,1);
    const [offer]=shape.flightCards[0].offers;
    assert.equal(offer.price,undefined);
    assert.equal(offer.referenceFare?.price,expected);
    assert.deepEqual(shape.flightCards[0].references,refs);
    assert.ok(shape.sources.some(s=>s[2]===url));
  }
  const routeOnly=(await run([])).shape.flightCards[0];
  assert.deepEqual(routeOnly.references,refs);
  assert.deepEqual(routeOnly.offers,[]);
});

test('one exact availability link includes dates, passengers, cabin and airport constraints only',()=>{
  const url=new URL(farePage({...query,from:['HND'],to:['DMK'],cabin:3,context:'unrelated'}));
  assert.equal(url.origin,'https://hk.trip.com');
  assert.deepEqual(Object.fromEntries(url.searchParams),{dcity:'TYO',acity:'BKK',ddate:date,triptype:'rt',class:'c',
    quantity:'2',locale:'zh-HK',curr:'HKD',rdate:returnDate,nonstoponly:'on',dairport:'HND',aairport:'DMK'});
  const ow=new URL(farePage({...query,returnDate:undefined,nonstop:false}));
  assert.equal(ow.searchParams.get('triptype'),'ow');
  assert.ok(!ow.searchParams.has('rdate')&&!ow.searchParams.has('nonstoponly'));
});

test('round trips only use the actual paired total, never a first-leg estimate or a reverse fare',()=>{
  const [card]=cards;
  assert.equal(card.checkedAt,checkedAt);
  const [offer]=card.offers;
  assert.equal(offer.price,2034);assert.equal(offer.currency,'HKD');assert.equal(offer.priceBasis,'2 人往返总价');
  assert.equal(offer.segments[0].arrival,'2035-12-31T01:10');
  assert.equal(offer.returnSegments[0].number,'QA222');
  assert.equal(offer.sourceUrl,farePage(query));
  for(const row of [undefined,{...back,round:false},{...back,total:0},{...back,total:NaN},{...back,from:'CCC'},
    {...back,departure:date+'T11:55'},{...back,stop:'於中途站停留2小時'}]){
    const partial=flightCards(query,[first],[[row]],checkedAt);
    assert.equal(partial[0].offers[0].price,undefined);
  }
  for(const row of [{...first,from:'DDD'},{...first,to:'DDD'},{...first,departure:date+'T27:30'},
    {...first,departure:'2035-11-31T09:10'},{...first,stop:'於中途站停留1小時'}]){
    assert.deepEqual(flightCards(query,[row],[[back]],checkedAt),[]);
  }
  const one=flightCards({...query,returnDate:undefined},[{...first,round:false}]);
  assert.equal(one[0].offers[0].price,1111);assert.equal(one[0].offers[0].priceBasis,'2 人单程总价');
});

test('connections keep the stop count, overnight airport times and flight numbers, never a fictitious direct leg',()=>{
  const route={...query,date:'2035-12-31',nonstop:false,returnDate:undefined};
  const row={...first,departure:route.date+'T22:55',arrival:'2036-01-01T07:10',stop:'於测试城停留2小時',
    round:false,connection:['22:55','AAA 测试机场','测试航司 QA11','飛行時間：2小時','00:55','1月1日','DDD 中转站',
      '於测试城轉機 2小時','02:55','1月1日','DDD 中转站','测试航司 QA12','飛行時間：4小時15分','07:10','1月1日','BBB 机场'].join('\n\n')};
  const offer=flightCards(route,[row])[0].offers[0];
  assert.equal(offer.stops,1);assert.equal(offer.via,'测试城');
  assert.equal(offer.segments[0].arrival,'2036-01-01T00:55');
  assert.equal(offer.segments.at(-1).number,'QA12');
  const changed={...row,connection:row.connection.replace('DDD 中转站','EEE 中转站')};
  assert.equal(flightCards(route,[changed])[0].offers[0].segments,undefined);
  assert.equal(flightCards({...route,nonstop:true},[row]).length,0);
});

test('browser adapter shows a verified preview before pairing, reads stderr and closes only its own space',async()=>{
  const events=[];
  let space;
  const run=async(binary,[mode,flag,script],options)=>{
    assert.equal(binary,'ego-browser');assert.equal(mode,'nodejs');assert.equal(flag,'-e');
    assert.ok(options.timeout<=28000);
    assert.doesNotMatch(script,/private words|process\.env|analytics|password/);
    const name=script.match(/TaskSpace\("([^"]+)"\)/)?.[1];
    space??=name;assert.ok(space&&space===name);
    if(script.includes('task.finish')){events.push('close');return {}}
    if(script.includes('QUANDECK_PRICES')){
      assert.match(script,/createTaskSpace/);
      events.push('prices');
      return {stdout:'QUANDECK_PRICES null'};
    }
    assert.match(script,/useTaskSpace/);
    if(script.includes('QUANDECK_SCHEDULE')){
      events.push('start');
      return {stdout:'QUANDECK_SCHEDULE '+JSON.stringify({primary:'p1',documents:[]})};
    }
    const listing=script.includes('QUANDECK_FLIGHTS');
    events.push(listing?'list':'match');
    return {stderr:'[notice]\n'+(listing?'QUANDECK_FLIGHTS ':'QUANDECK_DETAILS ')+
      JSON.stringify(listing?[first]:[[{number:'QA111',returns:[back]}]])+'\n[ready]'};
  };
  const result=await egoFlights(query,{run,binary:'ego-browser',progress:preview=>{
    events.push('preview');assert.equal(preview[0].offers[0].price,undefined);
  }});
  assert.deepEqual(events,['prices','start','list','preview','match','close']);
  assert.equal(result.cards[0].offers[0].price,2034);
  let closed=0;
  const controller=new AbortController();
  await assert.rejects(egoFlights(query,{binary:'ego-browser',signal:controller.signal,run:async(b,args,o)=>{
    if(args[2].includes('task.finish')){closed++;assert.equal(o.signal,undefined);return {}}
    controller.abort();throw Error('stopped');
  }}),/abort/i);
  assert.equal(closed,1);
});

test('timeouts keep real timetables and an unavailable website produces no invented cards',async()=>{
  const missing=await egoFlights(query,{binary:'ego-browser',run:async()=>{throw Error('unavailable')}});
  assert.equal(missing.cards.length,0);assert.equal(missing.url,farePage(query));assert.match(missing.message,/Ego Lite/);
  const partial=await egoFlights(query,{binary:'ego-browser',run:async(_,args)=>{
    if(args[2].includes('QUANDECK_PRICES'))return {stdout:'QUANDECK_PRICES null'};
    if(args[2].includes('QUANDECK_SCHEDULE'))return {stdout:'QUANDECK_SCHEDULE {"primary":"p1","documents":[]}'};
    if(args[2].includes('QUANDECK_FLIGHTS'))return {stdout:'QUANDECK_FLIGHTS '+JSON.stringify([first])};
    throw Error('not ready');
  }});
  assert.equal(partial.cards[0].offers[0].departure,first.departure);
  assert.equal(partial.cards[0].offers[0].price,undefined);
});

test('a complete request only goes through Ego Lite without a configured model, preserving the revision and actual progress',async()=>{
  const input=search(),events=[];
  const receipt=await composeStudio(input,host({progress:e=>events.push(e),lookup:async(q,{binary,progress})=>{
    assert.deepEqual(q,query);assert.equal(binary,'ego-browser');
    progress(flightCards(query,[first],undefined,checkedAt));
    return {cards,url:farePage(q),message:''};
  }}));
  assert.equal(receipt.requestId,input.requestId);assert.deepEqual(receipt.sourceIds,[input.noteId+'@5']);
  assert.equal(receipt.stats.length,0);assert.equal(receipt.shape.flightCards[0].offers[0].price,2034);
  assert.equal(receipt.shape.sources.length,1);assert.equal(receipt.shape.days.length,0);
  assert.match(events[0].flightSummary,/AAA → BBB\/CCC.*2035-12-30.*2036-01-05.*2 人.*直飞/);
  assert.equal(events[1].flightCards[0].offers[0].price,undefined);
  const form=await lookupFlightReferences({...query,from:'AAA',to:'BBB'},host({lookup:async q=>{
    assert.deepEqual(q.to,['BBB']);return {cards,message:''};
  }}));
  assert.deepEqual(form.card,cards[0]);
});

test('missing or invalid conditions are handled locally with no search, general model call or stale delivery',async()=>{
  for(const [change,word] of [[{from:[]},'出发'],[{to:[]},'飞到'],[{date:undefined},'哪天出发'],[{returnDate:undefined},'哪天返程'],
    [{returnDate:'2035-05-12'},'早于'],[{date:'2020-01-01'},'过去'],[{from:['BBB']},'重合']]){
    const r=await composeStudio(search(change),host({findBrowser:unexpected}));
    assert.ok(r.shape.answer.includes(word));assert.equal(r.shape.flightCards,undefined);
  }
  assert.match((await composeStudio(search(),host({findBrowser:async()=>undefined}))).shape.answer,/Ego Lite/);
  await assert.rejects(composeStudio(search({from:['ABC" ;']}),host()),/航线/);
  await assert.rejects(composeStudio(search({adults:12}),host()),/人数/);
  await assert.rejects(composeStudio(search({departurePeriod:'other'}),host({findBrowser:unexpected})),/时段/);
  let valid=true;
  await assert.rejects(composeStudio(search(),host({current:()=>valid,lookup:async()=>{valid=false;return {cards,message:''}}})),/更改或移除/);
});

test('an undated ticket follow-up gives connection windows without interrupting the rough plan',async()=>{
  for(const patch of [{date:undefined},{returnDate:undefined},{from:[]},{to:[]}]){
    const input=search({...patch,afterPlan:'draft'});
    const result=await composeFlights(input,{
      connection:{connectionId:'example',tool:'codex'},guard:()=>{},progress:()=>{},lookup:unexpected,
      ask:async guide=>{
        assert.match(guide,/不追问、不编造日期或价格/);
        return {answer:'下班后预留至机场的车程，返程选下午落地。'};
      },
      readAgentFlightReply:reply=>({reply,flights:[]})
    });
    assert.match(result.shape.answer,/预留至机场/);
    assert.equal(input.flight.assisted,undefined);
  }
});

test('airport-local windows apply to previous departures, schedule previews and both sides of a paired fare',async()=>{
  const input={...search({departurePeriod:'晚上',returnPeriod:'下午'}),previousFlightId:randomUUID()};
  const dawn={...first,departure:date+'T05:55',arrival:date+'T08:10',number:'QA333'};
  const noon={...back,departure:returnDate+'T12:00',number:'QA444',total:3050};
  const evening={...back,departure:returnDate+'T18:00',arrival:returnDate+'T20:00',number:'QA555'};
  const previous=flightCards(query,[dawn,first],[[back],[back]],new Date().toISOString());
  const events=[];
  const r=await composeStudio(input,host({progress:p=>events.push(p),previousFlights:()=>previous,
    lookup:async (q,{progress})=>{
      assert.deepEqual(q.departureHours,[18,24]);
      assert.deepEqual(q.returnHours,[12,18]);
      const schedules=flightCards(q,[dawn,first]);
      assert.equal(schedules.length,1);
      progress(schedules);
      return {cards:flightCards(q,[dawn,first],[[noon],[back,evening,noon]],checkedAt),url:farePage(q),message:''};
    }}));
  for(const e of events){
    assert.equal(e.provider,'Ego Lite');
    assert.match(e.flightSummary,/去程 18:00–24:00 起飞，返程 12:00–18:00 起飞/);
    assert.deepEqual(e.flightCards.flatMap(c=>c.offers.map(o=>o.flightNumber)),['QA111']);
  }
  const offers=r.shape.flightCards.flatMap(c=>c.offers);
  assert.deepEqual(offers.map(o=>[o.flightNumber,o.returnSegments[0].number,o.price]),[['QA111','QA444',3050]]);
  assert.match(r.shape.answer,/12:00–18:00/);
  const ranked=await composeStudio({...input,question:'最便宜的'},host({previousFlights:()=>previous,
    lookup:async()=>({cards:[],message:'没有符合时段的配对'})}));
  assert.equal(ranked.shape.flightCards,undefined);
});

test('flight progress reaches only the requesting dialog and is detached on success or error',async()=>{
  const source=await readFile(new URL('./app/preload.cjs',import.meta.url),'utf8');
  const ipcRenderer=new EventEmitter(),requests=[],received=[];
  let api;
  ipcRenderer.invoke=(channel,query,requestId)=>new Promise((resolve,reject)=>requests.push({channel,query,requestId,resolve,reject}));
  const contextBridge={exposeInMainWorld:(name,host)=>{if(name==='quandeckDesktop')api=host}};
  runInNewContext(source,{require:name=>{assert.equal(name,'electron');return {ipcRenderer,contextBridge}},
    process:{platform:'darwin'},crypto:{randomUUID}});
  const a=api.lookupFlightReferences({to:'AAA'},card=>received.push(['first',card.to]));
  const b=api.lookupFlightReferences({to:'BBB'},card=>received.push(['second',card.to]));
  assert.equal(requests[0].channel,'flight-reference-search');
  assert.notEqual(requests[0].requestId,requests[1].requestId);
  const send=({requestId,query})=>ipcRenderer.emit('flight-reference-progress',{}, {requestId,card:query});
  send(requests[1]);send(requests[0]);
  requests[0].resolve({message:'done'});
  await a;
  send(requests[0]);
  assert.deepEqual(received,[['second','BBB'],['first','AAA']]);
  requests[1].reject(Error('stopped'));
  await assert.rejects(b,/stopped/);
  assert.equal(ipcRenderer.listenerCount('flight-reference-progress'),0);
});

test('recent timing and price comparisons use only the matching prior receipt, rechecks never reuse it',async()=>{
  const at=new Date().toISOString(),previousFlightId=randomUUID();
  const later={...back,number:'QA300',departure:returnDate+'T18:00',arrival:returnDate+'T20:15',total:2400};
  const prior=flightCards(query,[first],[[back,later]],at);
  for(const [question,price] of [['返程晚一点',2400],['最便宜的',2034],['回程最早',2034]]){
    const input={...search(),question,previousFlightId};
    const out=await composeStudio(input,host({findBrowser:unexpected,previousFlights:(id,turn)=>{
      assert.equal(input.noteId,id);assert.equal(previousFlightId,turn);return prior;
    }}));
    assert.match(out.shape.answer,/刚才查到/);
    assert.equal(out.shape.flightCards[0].checkedAt,at);
    assert.equal(out.shape.flightCards[0].offers.length,2);
    assert.ok(out.shape.flightPreference);
    assert.equal(out.shape.flightCards[0].offers[0].price,price);
  }
  const tied=flightCards(query,[first],[[back,{...later,total:back.total}]],at);
  const tie=await composeStudio({...search(),question:'最便宜的',previousFlightId},
    host({findBrowser:unexpected,previousFlights:()=>tied}));
  assert.match(tie.shape.answer,/总价相同/);
  assert.equal(tie.shape.flightCards[0].offers.length,2);
  for(const [question,change] of [['重新查一下',{}],['返程晚一点',{adults:1}],['最便宜的',{checkedAt:'2020-01-01T00:00:00Z'}]]){
    let calls=0;
    await composeStudio({...search(),question,previousFlightId},host({previousFlights:()=>[{...prior[0],...change}],
      lookup:async()=>{calls++;return {cards,message:''}}}));
    assert.equal(calls,1);
  }
});

test('a recheck can immediately show earlier departures with their original timestamp, never a stale quote',async()=>{
  const previousFlightId=randomUUID(),question='重新查一下';
  const at=new Date(Date.now()-45000).toISOString();
  const prior=flightCards(query,[first],[[back,{...back,number:'QA302'}]],at);
  for(const [patch,show] of [[{},true],[{date:'2035-12-29'},false],[{from:'DDD'},false],
    [{checkedAt:'2020-01-01T00:00:00Z'},false]]){
    const events=[];
    const input={...search(),question,previousFlightId};
    const receipt=await composeStudio(input,host({previousFlights:()=>[{...prior[0],...patch}],progress:p=>events.push(p),
      lookup:async()=>{
        const partial=events[0]?.flightCards;
        assert.equal(!!partial,show);
        if(partial){
          assert.equal(partial[0].checkedAt,at);
          assert.equal(partial[0].offers.length,1);
          assert.equal(partial[0].offers[0].price,undefined);
          assert.equal(partial[0].offers[0].returnSegments,undefined);
          assert.match(partial[0].offers[0].priceBasis,/上次去程/);
        }
        return {cards:[],message:'未找到班次'};
      }}));
    assert.equal(receipt.shape.flightCards,undefined);
  }
});

test('confirmed Trip searches use the selected Agent and enforce the route, party, dates and local departure windows',async()=>{
  const connection={connectionId:'registered',tool:'codex'};
  const guide='Trip.com 官方 MCP search_flights';
  const input={...search({departurePeriod:'晚上',returnPeriod:'上午'}),question:'查两人往返，不要中转'};
  const deps=host({connection,tripStatus:'ready',tripFlightInstructions:guide,findBrowser:unexpected,
    projectMemory:unexpected,readAgentFlightReply:()=>({reply:'查询结果',flights:[
      {...cards[0],date:'2035-12-29'},{...cards[0],adults:1},{...cards[0],cabin:2},{...cards[0],to:'DDD'},cards[0]
    ]}),assist:async request=>{
      assert.equal(request.agentRelay,true);
      assert.equal(request.noteThread.channel,'flights');
      assert.ok(request.prompt.includes(guide));
      return {...request,contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'test',output:{answer:'查询结果'}};
    }});
  const result=await composeStudio(input,deps);
  assert.equal(result.shape.flightCards.length,1);
  assert.equal(result.shape.flightCards[0].offers[0].returnSegments[0].number,'QA222');
  for(const override of [{departurePeriod:'下午'},{returnPeriod:'下午'}]){
    const next=await composeStudio({...input,flight:{...input.flight,...override}},deps);
    assert.equal(next.shape.flightCards,undefined);
  }
  const partial=await composeStudio(search({date:undefined}),{...deps,assist:unexpected});
  assert.match(partial.shape.answer,/哪天出发/);
});

test('only a missing Trip registration or service pause allows an implicit browser fallback',async()=>{
  for(const [question,reply,fallback] of [
    ['查航班','Trip.com MCP 未接入。',true],['查往返，不要中转','Trip.com MCP 暂未开放航班查询。',true],
    ['查机票','Trip.com MCP 暂停，用户拒绝浏览器授权。',false],['查机票','查不到匹配的班次。',false],
    ['只用 Trip.com MCP','Trip.com MCP 暂时不可用。',false],['禁止用浏览器','Trip.com MCP 未接入。',false]
  ]){
    let calls=0;
    const result=await composeFlights({...search(),question},{connection:{connectionId:'one',tool:'claude'},guard:()=>{},
      tripStatus:'ready',today:'2035-01-01',progress:()=>{},ask:async()=>({answer:reply}),
      readAgentFlightReply:()=>({reply,flights:[]}),findBrowser:fallback?async()=>'browser':unexpected,
      lookup:async()=>{calls++;return {message:'已核对网页',cards}}});
    assert.equal(calls,Number(fallback),question);
    assert.equal(!!result.shape.flightCards,fallback);
    assert.ok(result.shape.answer.includes(reply));
  }
  const paused=await composeStudio(search(),host({connection:{connectionId:'one',tool:'codex'},tripStatus:'unavailable',
    lookup:async()=>({message:'已核对网页',cards})}));
  assert.equal(paused.shape.flightCards.length,1);
});

test('complex ticket requirements get one focused prompt and preserve provider approvals and card validation',async()=>{
  const connection={connectionId:'test-provider',tool:'codex'},approve=()=>false;
  const input={...search({assisted:true}),context:'之前要求两人直飞',question:'只看允许托运的航班'};
  const agentReply='有一组可选航班。';
  let calls=0;
  const result=await composeStudio(input,host({connection,findBrowser:unexpected,askAgentPermission:approve,
    assist:async(req,_,opts)=>{
      calls++;
      assert.equal(req.noteThread.channel,'flights');
      assert.equal(opts.askAgentPermission,approve);
      assert.match(req.prompt,/Ego Lite/);assert.match(req.prompt,/之前要求两人直飞/);assert.match(req.prompt,/只看允许托运的航班/);
      assert.doesNotMatch(req.prompt,/实景图|profiles|日帰り|行程手册|逐日画图/);
      return {projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,tool:connection.tool,
        contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer:agentReply}};
    },
    readAgentFlightReply:()=>({reply:agentReply,flights:[
      {...cards[0],date:'2035-12-24'},cards[0],{...cards[0],to:'DDD'},
      {...cards[0],offers:[{...cards[0].offers[0],returnSegments:undefined}]}
    ]})
  }));
  assert.equal(calls,1);assert.equal(result.stats[0].policy,'agent-defaults');
  assert.equal(result.shape.flightCards.length,2);
  assert.equal(result.shape.flightCards[0].offers[0].price,2034);
  assert.equal(result.shape.flightCards[1].offers[0].price,undefined);
  assert.ok(flightGuide(date).length<outputGuide('plan',date).length/2);
  assert.doesNotMatch(flightGuide(date),/"returnSegments":\s*\[\s*\]/);
  assert.match(flightGuide(date),/returnSegments.*未配对时省略/);
  assert.match(outputGuide('plan',date),/逐日画图/);
  assert.doesNotMatch(outputGuide('consult',date),/逐日画图|returnSegments/);
});
