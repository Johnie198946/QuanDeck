export const travelDay=(start:string|undefined,i:number)=>{
  const n=Date.parse((start||'')+'T12:00:00Z');
  return Number.isFinite(n)?new Date(n+86400000*i).toISOString().slice(0,10):'';
};
export const clockMinutes=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
export const clockLabel=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
