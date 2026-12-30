import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {isTripFlightSearch,studioFlightInput,hasStudioFlights,hasFlightParameters} from '../src/data/studioFlights';
import {withFlightHistory} from '../src/data/studioFlightHistory';
import type {Studio,StudioResult,StudioTurn} from '../src/data/travelStudio';
import {cardEvidence} from '../src/data/projections/chatCards';

const now=new Date(2031,11,12,10);
const ask=(question:string,answer='',mode:StudioTurn['mode']='flights'):StudioTurn=>({
  mode,id:crypto.randomUUID(),question,at:now.toISOString(),
  result:{shape:{answer,flights:[],places:[]}} as unknown as StudioResult
});
const note=blankNote();
note.body='个人工作文档内容，不参与机票搜索';
const studio:Studio={kind:'travel',seed:'出国玩十二天',trip:{destination:'泰国',start:'2031-12-29',days:12,
  when:'年末出发',companions:'稍后确定'},turns:[
    ask('想找个安静的海湾','这里有个人备注','consult'),
    ask('帮我查往返机票','可以先按曼谷往返比较两个机场。请告诉我从哪里出发。','consult')],
  clips:[{id:'a',url:'https://example.org/private',title:'素材',body:'手册里的私人记录'}],favorites:[]};
note.studio=studio;
const input=(q:string)=>studioFlightInput(note,q,'current',now);
const search=(q:string)=>input(q).flight;
const mcpSearch=search('请用 Trip.com MCP 查询机票，从香港出发');
assert.deepEqual(mcpSearch.from,['HKG']);
assert.equal(mcpSearch.sourceOnly,'trip-mcp');
assert.equal(search('不用 Trip.com MCP 查一下机票').sourceOnly,'browser');
assert.equal(search('查一下机票').sourceOnly,undefined);
const followUp={...note,studio:{...studio,turns:[...studio.turns,{...ask('只用 Trip.com MCP 查机票'),flight:mcpSearch}]}};
assert.equal(studioFlightInput(followUp,'2人','current',now).flight.sourceOnly,'trip-mcp');
assert.equal(studioFlightInput(followUp,'来源不限','current',now).flight.sourceOnly,undefined);
assert.deepEqual(mcpSearch.to,['BKK','DMK']);
assert.deepEqual(search('用 Trip.com MCP 查询机票').from,[]);
for(const q of ['请用 Trip.com MCP 查询机票，从香港出发','只用 Trip.com MCP 重新查一下机票',
  '查一下从香港到曼谷的往返机票，2人，只看直飞','用 Trip MCP 搜一下香港到迪拜的飞机']){
  assert.ok(hasFlightParameters(q),q);
}
for(const q of ['Trip.com MCP 怎么用','如果 Trip.com MCP 查不到机票怎么办','不要用 Trip MCP 查机票','只看直飞是不是更贵']){
  assert.ok(!hasFlightParameters(q),q);
}
assert.deepEqual(search('查一下 MCP 到 GRU 的航班').from,['MCP']);
for(const q of ['查一下机票','搜一下香港到迪拜的飞机','香港','2人','从香港出发，两位成人，直飞','12月30日去','改成单程','1月7日回来','转机也可以','只看商务舱']){
  assert.ok(isTripFlightSearch(studio,q),q);
}
for(const q of ['只看海边的景点','推荐几个地方','从机场到市区怎么走','安排十二天的行程，机票另算','不查酒店了','记下我的机票订单','帮我查上次的机票记录','给我行程攻略','机场大巴末班几点']){
  assert.ok(!isTripFlightSearch(studio,q),q);
}
const first=input('从香港出发，2人，直飞');
assert.deepEqual(first.flight,{from:['HKG'],to:['BKK','DMK'],date:'2031-12-29',returnDate:'2032-01-09',
  adults:2,nonstop:true,cabin:1,round:true});
assert.doesNotMatch(first.context,/个人工作|个人备注|私人记录|example.org|海湾/);
studio.turns.push(ask('从香港出发，2人，直飞'));
assert.equal(search('换成三人').adults,3);
assert.equal(search('允许中转').nonstop,false);
assert.equal(search('改查高端经济舱').cabin,2);
assert.equal(search('返程改成1月7号').returnDate,'2032-01-07');
assert.equal(search('改为单程').returnDate,undefined);
assert.equal(search('12月30号出发').date,'2031-12-30');
assert.deepEqual(search('改去东京').to,['HND','NRT']);
assert.deepEqual(search('去廊曼机场').to,['DMK']);
assert.ok(search('带一个小孩').assisted);
assert.ok(search('含托运行李吗').assisted);
const offers=ask('从香港出发，2人，直飞','两种安排可选');
offers.flight=first.flight;
offers.result!.shape.flightCards=[{kind:'flights',from:'HKG',to:'BKK',date:first.flight.date,returnDate:first.flight.returnDate,
  adults:2,cabin:1,directOnly:true,offers:[{airline:'测试航空',flightNumber:'QA123',arrival:'2031-12-29T11:45',sourceUrl:'https://example.org/private'}]}];
studio.turns.push(offers);
const comparison=input('下午以前能到吗');
assert.equal(comparison.previousFlightId,offers.id);
assert.match(comparison.context,/历史候选航班，未核价.*QA123.*11:45/);
assert.doesNotMatch(comparison.context,/个人工作|个人备注|私人记录|example.org/);
assert.doesNotMatch(input('三人，下午以前能到吗').context,/QA123/);
assert.doesNotMatch(input('只看单程').context,/QA123/);
assert.equal(input('只看单程').previousFlightId,offers.id);
assert.equal(input('改去东京').previousFlightId,undefined);
studio.turns.push({...ask('去机场后要预留多少时间赶航班','','consult'),resolved:true});
assert.deepEqual(search('查机票').from,[]);
assert.doesNotMatch(input('下午以前能到吗').context,/QA123/);
studio.turns.push(ask('想看寺庙照片','先看看古城区','explore'));
assert.equal(isTripFlightSearch(studio,'两个人'),false);
assert.equal(isTripFlightSearch(studio,'明天'),false);
assert.deepEqual(search('查机票').from,[]);
studio.trip={destination:'东京',when:'待确定',companions:'两个人'};
studio.turns=[];
const partial=search('查一下机票');
assert.deepEqual(partial.from,[]);
assert.deepEqual(partial.to,['HND','NRT']);
assert.equal(partial.date,undefined);
assert.equal(partial.adults,2);
assert.equal(search('后天从香港飞成田机场的机票').date,'2031-12-14');
assert.equal(search('HKG→HND，2032-01-03 去，2032-01-11 回').returnDate,'2032-01-11');
assert.deepEqual(search('HKG→HND 单程 2032-01-03').to,['HND']);
assert.deepEqual(search('查深圳到大阪的机票').from,['SZX']);
assert.equal(isTripFlightSearch({...studio,kind:'note'},'查询机票'),false);
studio.trip={destination:'泰国',when:'年末',companions:'两个人',start:'2031-12-29'};
assert.deepEqual(search('查机票').cities,['曼谷','清迈','普吉']);
studio.turns.push({...ask('查机票'),flight:search('查机票')});
assert.deepEqual(search('香港').from,['HKG']);
studio.turns.push({...ask('从香港出发，往返'),flight:search('从香港出发，往返')});
assert.deepEqual(search('曼谷').to,['BKK','DMK']);
studio.turns.push({...ask('曼谷','哪天返程？'),flight:search('曼谷')});
assert.equal(search('1月9号').date,'2031-12-29');
assert.equal(search('1月9号').returnDate,'2032-01-09');
assert.equal(search('12月31日出发').date,'2031-12-31');
assert.ok(search('改去布拉格').assisted);
assert.equal(search('从成都出发，2位，直飞').adults,2);
assert.deepEqual(search('从成都出发，2位，直飞').from,['CTU','TFU']);
assert.equal(search('不要求直飞').nonstop,false);
assert.equal(search('不接受转机').nonstop,true);
assert.ok(isTripFlightSearch(studio,'返程晚一点'));
assert.ok(!isTripFlightSearch(studio,'换成有泳池的酒店'));
assert.ok(!isTripFlightSearch(studio,'再看一下海湾公园'));
studio.turns.at(-1)!.basedOnBrief=0;
studio.briefRevision=1;
assert.equal(isTripFlightSearch(studio,'2人'),false);
assert.deepEqual(search('查询机票').from,[]);
const shape=ask('查机票').result!.shape;
shape.flightCards=[{kind:'flights',from:'ABC',to:'DEF',offers:[{airline:'测试航空',flightNumber:'QA104',price:600,currency:'HKD'}]}];
assert.ok(hasStudioFlights(shape));
assert.ok(hasStudioFlights({...shape,flightCards:[{kind:'flights',offers:[],references:[
  {route:'ABC ⇄ DEF',fare:'JPY 12300 起',sourceUrl:'https://example.org/fares'}]}]}));
assert.ok(!hasStudioFlights({...shape,flights:[],flightCards:[{kind:'flights',offers:[],references:[]}]}));
assert.match(cardEvidence(shape.flightCards),/历史候选航班.*QA104.*HKD.*600/);
assert.ok(hasStudioFlights({...shape,flightCards:undefined,flights:[['测试航空','QA112']]}));
console.log('Studio flight context, corrections, handoff and historical ticket reading passed.');

{
  studio.turns=[];
  studio.trip={destination:'泰国',when:'待定',companions:'待定'};
  assert.ok(isTripFlightSearch(studio,'机票查一下'));
  assert.ok(hasFlightParameters('机票查一下'));
  assert.ok(!hasFlightParameters('机票查一下就能预订吗？'));
  studio.turns.push({...ask('机票查一下'),flight:search('机票查一下')});
  const request='12月30日晚香港去曼谷，1月6日下午回';
  assert.ok(isTripFlightSearch(studio,request));
  assert.ok(hasFlightParameters(request));
  const flight=search(request);
  assert.deepEqual(flight,{from:['HKG'],to:['BKK','DMK'],date:'2031-12-30',returnDate:'2032-01-06',
    round:true,adults:1,cabin:1,nonstop:false,departurePeriod:'晚上',returnPeriod:'下午'});
  studio.turns.push({...ask(request),flight});
  assert.equal(search('改为单程').returnPeriod,undefined);
  assert.equal(search('返程改成上午').returnPeriod,'上午');
  assert.equal(search('返程改成上午').departurePeriod,'晚上');
  assert.equal(search('1月7日下午回').date,flight.date);
  assert.equal(search('1月7日下午回').returnDate,'2032-01-07');
  assert.deepEqual(search('1月7日下午回，2人'),{...flight,adults:2,returnDate:'2032-01-07'});
  assert.equal(search('去程不限时间').departurePeriod,undefined);
  assert.equal(search('去程不限时间').returnPeriod,'下午');
  assert.equal(search('时间不限').returnPeriod,undefined);
  assert.equal(search('改为两人').returnPeriod,'下午');
  for(const phrase of ['下午以前能到吗','最晚晚上8点起飞','下午到达','晚上或上午都可以','晚上出发，带小孩',
    '不要晚上出发','返程下午，含托运行李','上午出发，不联网','晚上到机场来得及吗']){
    assert.ok(search(phrase).assisted,phrase);
    assert.ok(!hasFlightParameters(phrase),phrase);
  }
  // Older receipts stored only assisted=true for an otherwise complete timed search.
  const old=studio.turns.at(-1)!;
  old.flight={...flight,departurePeriod:undefined,returnPeriod:undefined,assisted:true};
  assert.deepEqual(search('重新查一下'),flight);
  const leg={from:'HKG',to:'BKK',number:'QA320',airline:'示例航空',departure:flight.date+'T23:00',arrival:'2031-12-31T00:35'};
  const offer={segments:[leg],returnSegments:[],sourceUrl:'https://example.org/flight'};
  const route={kind:'flights',from:'HKG',to:'BKK',date:flight.date,returnDate:flight.returnDate,adults:1,cabin:1};
  const cards=[{...route,offers:[offer,{...offer,sourceUrl:'https://localhost/private'},
    {...offer,segments:[{...leg,from:'AAA'}]}]},
    {...route,date:'2031-12-29',offers:[offer]},{...route,adults:2,offers:[offer]}];
  const result=old.result!;
  result.mode='flights';result.requestId=old.id;result.noteId=note.id;
  result.shape.sources=[];result.shape.answer='只有去程时刻';
  result.raw=[result.shape.answer,'```quandeck-travel',JSON.stringify({version:1,cards}),'```'].join('\n');
  const before=JSON.stringify(studio);
  const restored=withFlightHistory(studio,note.id);
  const view=restored.turns.at(-1)!.result!.shape;
  assert.deepEqual(view.flightCards?.flatMap(c=>c.offers.map(o=>o.flightNumber)),['QA320']);
  assert.equal(view.flightCards?.[0].checkedAt,undefined);
  assert.equal(view.flightCards?.[0].offers[0].price,undefined);
  assert.deepEqual(view.sources.map(s=>s[2]),[offer.sourceUrl]);
  assert.equal(withFlightHistory(restored,note.id),restored);
  assert.equal(withFlightHistory(studio,'unrelated'),studio);
  assert.equal(JSON.stringify(studio),before);
  const priced={...offer,price:22222,currency:'JPY',priceBasis:'往返参考价'};
  const replaceRaw=(offers:unknown[])=>{
    result.raw=[result.shape.answer,'\x60\x60\x60quandeck-travel',JSON.stringify({version:1,cards:[{...route,offers}]}),'\x60\x60\x60'].join('\n');
  };
  replaceRaw([priced]);
  const recovered=withFlightHistory(studio,note.id).turns.at(-1)!.result!.shape.flightCards![0].offers[0];
  assert.equal(recovered.price,undefined);
  assert.equal(recovered.referenceFare?.price,22222);
  assert.match(recovered.referenceFare?.priceBasis||'',/历史.*返程未选/);
  result.shape.flightCards=view.flightCards;
  const beforeAmount=JSON.stringify(studio);
  const withAmount=withFlightHistory(studio,note.id);
  assert.deepEqual(withAmount.turns.at(-1)!.result!.shape.flightCards![0].offers[0].referenceFare,recovered.referenceFare);
  assert.equal(withFlightHistory(withAmount,note.id),withAmount);
  assert.equal(JSON.stringify(studio),beforeAmount);
  for(const options of [[priced,priced],[{...priced,sourceUrl:'https://example.org/different'}],
    [{...priced,segments:[{...leg,number:'QB0123'}]}],[{...priced,priceBasis:'往返补差价'}]]){
    replaceRaw(options);
    assert.equal(withFlightHistory(studio,note.id),studio);
  }
  delete result.shape.flightCards;
  replaceRaw([priced]);
  result.shape.answer='不同的回复';
  assert.equal(withFlightHistory(studio,note.id),studio);
}
