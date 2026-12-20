import type {TripItem} from './tripPlan';

export const travelDay=(start:string|undefined,i:number)=>{
  const n=Date.parse((start||'')+'T12:00:00Z');
  return Number.isFinite(n)?new Date(n+86400000*i).toISOString().slice(0,10):'';
};
export const clockMinutes=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
export const clockLabel=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');

// Normalise only local clock entry. Provider timestamps and ticket times
// keep their stricter schema and never pass through this input helper.
export function enteredClock(value:string){
  const match=/^(\d{1,2}):?(\d{2})$/.exec(value.normalize('NFKC').trim());
  if(!match)return '';
  const time=match[1].padStart(2,'0')+':'+match[2];
  return Number.isFinite(clockMinutes(time))?time:'';
}

// Retain the internal end-of-day boundary for sorting and conflict checks.
// Never turn an explicitly provisional flight boundary into flight duration.
export function pendingArrival(item?:TripItem){
  const time=item?.visitTime,j=item?.journey;
  if(!time||j?.mode!=='flight'||j.end!=='23:59'||clockMinutes(time.start)+time.minutes!==1439)return false;
  return j.pendingArrival??(/23[:：]59[^。；;\n]{0,12}(?:占位|非实际|不代表|仅作索引)/u.test(item.body));
}

export function arrivalLabel(item?:TripItem){
  const t=item?.visitTime;
  return !t?'':pendingArrival(item)?'待核':clockLabel(clockMinutes(t.start)+t.minutes);
}

export function timeWindow(item:TripItem,empty='时间待定'){
  return item.visitTime?item.visitTime.start+'–'+arrivalLabel(item):empty;
}

// The original agent sentence stays in the receipt. Only omit the
// technical placeholder clause in generated copy, never in a user's edit.
export function travelRemark(item:TripItem){
  if(item.journey?.mode!=='flight'||item.journey.customDetail||!item.body.includes('占位'))return item.body;
  const display=item.body.replace(/(^|[；;。])\s*23[:：]59(?:仅为|为|仅作|作)(?:索引)?占位(?:符)?(?:[，,]不代表(?:实际)?(?:抵港|抵达|到达)(?:时刻|时间))?(?:[，,。；;]|$)/gu,'$1');
  return display===item.body?display:display.replace(/[；;]$/u,'。');
}
