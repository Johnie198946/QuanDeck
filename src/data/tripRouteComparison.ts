import type {MapOption} from './tripMapImport';

// Comparisons are shortcuts into the original provider order. Never sort
// the saved array or treat an unavailable fare as zero.
export function routeMinutes(value?:string){
  const text=value?.normalize('NFKC').trim().replace(/[、,·]\s*\d+(?:\.\d+)?\s*(?:米|千米|公里|km|m)$/i,'');
  const match=text?.match(/^(?:约|大约|about)?\s*(?:(\d{1,3})\s*(?:小时|小時|時間|hours?|hrs?|h))?\s*(?:(\d{1,4})\s*(?:分钟|分鐘|分|minutes?|mins?|m))?$/i);
  if(!match||!match[1]&&!match[2])return;
  return Number(match[1]||0)*60+Number(match[2]||0);
}
function clockMinutes(value?:string){
  const time=value?.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if(time)return Number(time[1])*60+Number(time[2]);
}
export function arrivalDay(o:MapOption){
  const from=clockMinutes(o.departure),to=clockMinutes(o.arrival),eta=routeMinutes(o.eta);
  if(from==null||to==null||eta==null)return;
  const span=from+eta-to,days=Math.round(span/1440);
  if(days>0&&Math.abs(span-1440*days)<=2)return days===1?'次日':'+'+days+' 天';
}
export function transitChanges(o:MapOption){
  if(o.mode!=='transit'||o.steps.some(s=>s.mode==='transit'))return;
  const legs=o.steps.filter(s=>s.mode!=='walking').length;
  if(legs)return legs===1?'直达':'换乘 '+(legs-1)+' 次';
}
function amount(o:MapOption){
  const match=o.fare?.normalize('NFKC').trim().match(/^((?:JP|HK|US|SG|CA|AU)?[¥$€£₩₹]|JPY|CNY|HKD|USD|EUR)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(日元|港元|元|円)?\s*(起)?$/i);
  if(!match||!!match[1]===!!match[4])return;
  const currency=(match[1]||match[4]).toUpperCase();
  const unit=/^(?:JP¥|JPY|日元|円)$/.test(currency)?'JPY':currency;
  return {value:Number(match[2].replace(/,/g,'')+(match[3]||'')),unit,minimum:!!match[5],basis:o.fareBasis};
}
export function routeHighlights(options:MapOption[]){
  const shortcuts:{label:string;index:number;value:string}[]=[];
  if(options.length<2)return shortcuts;
  const best=(values:Array<number|undefined>)=>{
    if(!values.every((v):v is number=>v!=null&&Number.isFinite(v))||new Set(values).size<2)return;
    return values.indexOf(Math.min(...values));
  };
  const fast=best(options.map(o=>routeMinutes(o.eta)));
  if(fast!=null)shortcuts.push({label:'最快',index:fast,value:options[fast].eta});
  const prices=options.map(amount);
  if(prices.every(p=>p&&p.unit===prices[0]?.unit&&p.basis===prices[0]?.basis&&p.minimum===prices[0]?.minimum)){
    const cheap=best(prices.map(p=>p?.value));
    if(cheap!=null)shortcuts.push({label:prices.some(p=>p?.minimum)?'最低起价':'最低票价',index:cheap,value:options[cheap].fare!});
  }
  return shortcuts;
}
