import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {isTripFlightSearch,studioFlightInput,hasStudioFlights} from '../src/data/studioFlights';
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
assert.match(cardEvidence(shape.flightCards),/历史候选航班.*QA104.*HKD.*600/);
assert.ok(hasStudioFlights({...shape,flightCards:undefined,flights:[['测试航空','QA112']]}));
console.log('Studio flight context, corrections, handoff and historical ticket reading passed.');
