import type {TripDay,TripPlan} from './tripPlan';
import type {Expense,QuotedExpense} from './travelStudio';
import {travelDay} from './travelTime';

export type DailyKind='stay'|'meal';
export type RangeInput={low:number;high:number;currency:string;unit:'room'|'person';memo?:string};
type Allowance=RangeInput&{day:string;label:string;basis:string};
export type DailyInputs=Partial<Record<DailyKind,Allowance>>;
type Line=Expense&{category:DailyKind};
export type MissingDay={line:Line;value?:Allowance;basis:string};

// A manual lunch can have k = -1 after editing because it no longer points to
// a provider event. It still belongs on the lunch row, never in daily totals twice.
export function dailyExpense(e:Expense):e is Line{
  return e.k<0&&(e.category==='stay'||e.category==='meal')&&!e.key.startsWith('manual-');
}

function valid(input:RangeInput,kind:DailyKind){
  return [input.low,input.high].every(n=>Number.isFinite(n)&&n>=0&&n<=1e9&&Math.abs(Math.round(n*100)-n*100)<1e-5)&&
    (input.memo===undefined||typeof input.memo==='string'&&input.memo.length<=140&&!/[\r\n]/.test(input.memo))&&
    input.low<=input.high&&/^[A-Z]{3}$/.test(input.currency)&&
    (input.unit==='person'||kind==='stay'&&input.unit==='room');
}
function basis(day:TripDay,part:DailyKind,priced:QuotedExpense[]){
  const description=part==='meal'?day.advice?.food:day.advice?.base;
  return JSON.stringify([description||'',priced.map(p=>[p.key,p.low,p.high,p.unit,p.currency]).sort()]);
}

// Bind a range to the same day, unquoted remainder and hotel or restaurant.
// If the agent supplies a dated quote or the user adds an individual meal,
// the old range no longer covers that line.
export function dailyLines(plan:TripPlan|undefined,missing:Expense[],prices:QuotedExpense[]){
  const lines:MissingDay[]=[];
  if(!plan)return lines;
  const daily=missing.filter(dailyExpense);
  for(const line of daily){
    const day=plan.days[line.i];
    if(!day||!line.day||line.day!==travelDay(plan.schedule?.startDate,line.i)||
      daily.some(p=>p!==line&&line.i===p.i&&line.category===p.category))continue;
    const fingerprint=basis(day,line.category,prices.filter(p=>p.i===line.i&&p.category===line.category));
    const value=day.allowance?.[line.category];
    const current=value&&value.day===line.day&&value.label===line.label&&value.basis===fingerprint&&valid(value,line.category);
    lines.push({line,basis:fingerprint,value:current?value:undefined});
  }
  return lines.sort((a,b)=>a.line.i-b.line.i);
}

export function rangeGroup(rows:MissingDay[],first:MissingDay){
  const result=[first];
  const samePrice=(a?:RangeInput,b?:RangeInput)=>a&&b?a.low===b.low&&a.high===b.high&&a.currency===b.currency&&a.unit===b.unit&&(a.memo||'')===(b.memo||''):a===b;
  if(first.line.category!=='stay'||/待定|未定|未选|待选|待确认/.test(first.line.label)||!first.line.label.trim())return result;
  for(const row of rows){
    if(row.line.i!==result.at(-1)!.line.i+1||row.line.category!=='stay')continue;
    if(!samePrice(row.value,first.value)||row.line.label!==first.line.label||row.basis!==first.basis)break;
    result.push(row);
  }
  return result;
}

export function recordDaily(plan:TripPlan,rows:MissingDay[],input?:RangeInput){
  for(const {line,basis} of rows){
    if(input&&!valid(input,line.category))throw Error('请核对币种和金额，上限应不低于下限。');
    if(!plan.days[line.i]||line.day!==travelDay(plan.schedule?.startDate,line.i))throw Error('日期已更改，请重新选择。');
    const day=plan.days[line.i];
    if(input)(day.allowance??={})[line.category]={...input,day:line.day,label:line.label,basis};
    else if(day.allowance)delete day.allowance[line.category];
  }
}
export function allowanceQuote({line,value}:MissingDay):QuotedExpense|undefined{
  if(!value)return;
  const {low,high,currency,unit}=value;
  return {...line,key:'allowance-'+line.key,low,high,currency,unit,
    note:'自填预算 · '+(line.category==='stay'?'当晚房费':'当天尚未单列的餐费')+'，非预订凭证'+(value.memo?' · '+value.memo:''),source:''};
}
