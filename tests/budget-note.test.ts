import assert from 'node:assert/strict';
import {manualVisitCost,budgetFor} from '../src/data/studioBudget';
import type {TripPlan} from '../src/data/tripPlan';
import {budgetNote} from '../src/data/budgetNote';
import {directChoice,earlierTrainQuery,sameRequest,transferSearch,manualTrainSearch,lookupStop} from '../src/data/nextDeparture';
import type {TripItem} from '../src/data/tripPlan';

const prior={unit:'person',category:'meal',amount:1300,currency:'JPY'} as const;
const price={...prior,amount:1600};
const line='上午逛街。餐费预留 1,300 日元，购物另算。';
const edit=budgetNote(line,prior,price)!;
assert.equal(edit.linked,true);
assert.equal(edit.text,'上午逛街。餐费预留 1,600 日元，购物另算。');
assert.equal(budgetNote(line,price,price)!.linked,false);
assert.equal(budgetNote(line,prior,prior),undefined);
assert.equal(budgetNote(line,prior,{...price,currency:'CNY'}),undefined);
assert.equal(budgetNote(line,prior,{...price,category:'ticket'}),undefined);
assert.equal(budgetNote(line,prior,{...price,unit:'room'}),undefined);
assert.equal(budgetNote(line,prior,{...price,amount:NaN}),undefined);
assert.equal(budgetNote(line,undefined,price),undefined);
assert.equal(budgetNote('餐费预算：JPY 1300',prior,price)?.text,'餐费预算：JPY 1600');
assert.equal(budgetNote('餐费预留1300円',prior,{...price,amount:0})?.text,'餐费预留0円');
for(const s of ['餐费预留 1,300–1,800 日元','餐费预留 1300','已付 1300 日元','“餐费预留 1,300 日元”',
  '餐费预留 1300 日元/晚','门票预算 1,300 日元','餐费预留 1,300 美元','旧餐费预留 1,300 日元',
  '餐费预留 1,300 日元，另预留 100','餐费预留 1,300 日元。餐费预算 1300 円','餐费预留 1,30 日元'])
  assert.equal(budgetNote(s,prior,price),undefined,s);

const req=(from:string,text:string)=>transferSearch({id:'train-1',title:'前往机场',body:text,
  journey:{mode:'train',from,to:'京成上野站'}} as TripItem,'2027-05-18','16:00');
assert.equal(req('京成成田空港站（第一航站楼）','京成Skyliner 33号，时间待核。')?.kind,'skyliner');
assert.equal(req('成田机场第1航站楼站','原车次取消，备选 Skyliner 33号')?.kind,'regular');
assert.equal(req('成田机场第一航站楼',''),undefined);
assert.equal(req('成田机场第3航站楼站',''),undefined);

{
 const title='商店街购物与退税';
 const shopping={...prior,category:'shopping'} as const;
 const next={...shopping,amount:1600};
 const text='预定点心。个人购物预算 1,300 日元。';
 assert.equal(manualVisitCost({title} as TripItem),'shopping');
 assert.equal(manualVisitCost({title:'购物中心午餐'} as TripItem),'meal');
 assert.equal(manualVisitCost({title:'购物中心展览'} as TripItem),'ticket');
 assert.equal(manualVisitCost({title:'购物后取行李'} as TripItem),'ticket');
 assert.equal(budgetNote(text,shopping,next)?.text,'预定点心。个人购物预算 1,600 日元。');
 assert.equal(budgetNote(text,prior,price),undefined);
 assert.equal(budgetNote('个人购物预算 1,300 日元。住宿预算 1,300 日元。',shopping,next),undefined);
 const item={id:'shopping',title,body:text,journey:{mode:'visit',fare:'',from:'',to:title,personalFare:next}} as TripItem;
 const trip={days:[{id:'d',items:[item]}]} as TripPlan;
 const ledger=budgetFor(trip);
 assert.equal(ledger.prices.length,1);
 assert.equal(ledger.prices[0].category,'shopping');
 assert.equal(ledger.totals[0].low,1600);
 assert.equal(ledger.missing.length,0);
 delete item.journey!.personalFare;
 assert.equal(budgetFor(trip).totals.length,0);
}

{
 const original={id:'r1',from:'甲駅',to:'乙駅',kind:'regular',after:'08:50',day:'2027-02-13'} as const;
 const early=earlierTrainQuery(original)!;
 assert.equal(early.after,'06:50');
 assert.equal(earlierTrainQuery({...original,after:'00:10'})!.after,'00:00');
 assert.equal(earlierTrainQuery({...original,after:'00:00'}),undefined);
 const choice={...early,offer:{dep:'07:41',arr:'09:07',url:'https://transit.yahoo.co.jp/search/'}};
 assert.equal(directChoice(original,choice),choice);
 assert.equal(sameRequest(original,choice),undefined);
 assert.equal(directChoice({...original,day:'2027-02-14'},choice),undefined);
 assert.equal(directChoice({...original,id:'another'},choice),undefined);
 assert.equal(directChoice({...original,to:'丙駅'},choice),undefined);
 assert.equal(directChoice(original,{...choice,offer:{...choice.offer,dep:'06:45'}}),undefined);
 assert.equal(directChoice(original,{...choice,offer:{...choice.offer,url:'https://example.org/'}}),undefined);
}

{
 const check=(from:string,locked=false)=>manualTrainSearch({id:'ride',title:'去市区',body:'',timeLocked:locked,
    journey:{mode:'train',from,to:'东京站'}} as TripItem,'2027-05-18','16:00');
 assert.equal(check('成田机场第一航站楼')?.from,'成田机场第一航站楼');
 assert.equal(check('成田机场第一航站楼',true),undefined);
 assert.equal(lookupStop('成田机场第一航站楼'),'成田空港駅');
 assert.equal(lookupStop('成田空港第2ターミナル'),'空港第2ビル駅');
 assert.equal(lookupStop('GALA汤泽站'),'ガーラ湯沢駅');
 for(const label of ['成田机场第三航站楼','成田机场','成田机场 T1 的餐厅','成田机场第1航站楼附近','GALA汤泽滑雪场','GALA汤泽站旁','机场地址T1'])assert.equal(check(label),undefined,label);
}
