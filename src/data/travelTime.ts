import type {RailChange} from './travelStudio';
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

export function transferLabel(c:RailChange){
  const platform=(n?:string)=>n?'（'+n+' 站台）':'';
  return c.station+'站'+(c.region?'（'+c.region+'）':'')+'换乘 '+(clockMinutes(c.leave)-clockMinutes(c.reach))+' 分钟，'+c.reach+' 到'+platform(c.inPlatform)+
    '，'+c.leave+' 发'+platform(c.outPlatform);
}

// Derive the change from the selected, still-current service. Never paste
// platform numbers into an editable note where they outlive the booking.
export function currentTransfer(item:TripItem){
  const j=item.journey,r=j?.replacement,v=r?.offer,t=item.visitTime;
  if(j?.mode==='train'&&j.chosenService&&v?.change&&r&&t&&r.from===j.from&&r.to===j.to&&
    t.start===v.dep&&j.end===v.arr&&clockMinutes(v.arr)-clockMinutes(v.dep)===t.minutes)return v.change;
}

// The original agent sentence stays in the receipt. Only omit the
// technical placeholder clause in generated copy, never in a user's edit.
export function travelRemark(item:TripItem){
  const via=currentTransfer(item);
  if(via)return [via.first+' → '+via.second+'。'+transferLabel(via)+'。',item.body].filter(Boolean).join(' ');
  if(item.journey?.mode!=='flight'||item.journey.customDetail||!item.body.includes('占位'))return item.body;
  const display=item.body.replace(/(^|[；;。])\s*23[:：]59(?:仅为|为|仅作|作)(?:索引)?占位(?:符)?(?:[，,]不代表(?:实际)?(?:抵港|抵达|到达)(?:时刻|时间))?(?:[，,。；;]|$)/gu,'$1');
  return display===item.body?display:display.replace(/[；;]$/u,'。');
}
