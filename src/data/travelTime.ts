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
