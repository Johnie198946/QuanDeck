import assert from 'node:assert/strict';
import {budgetNote} from '../src/data/budgetNote';
import {transferSearch} from '../src/data/nextDeparture';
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
