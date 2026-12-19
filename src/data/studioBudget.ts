import type {TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes,travelDay} from './travelTime';
import type {StudioResult,QuotedExpense,Expense} from './travelStudio';

export const priceBasis={person:'每人',car:'每车',room:'每间房'};
export const expenseType={ride:'交通',stay:'住宿',ticket:'体验',meal:'餐饮',flight:'航班'};
export const money=(row:{low:number;high:number;currency:string})=>row.currency+' '+row.low.toLocaleString('en-US')+
  (row.low===row.high?'':' – '+row.high.toLocaleString('en-US'));
export function checkedService(item:TripItem,i:number,plan?:TripPlan,result?:StudioResult){
  const j=item.journey,t=item.visitTime;
  if(!j?.original||j.original[0]!==i||!t||!result||result.requestId!==j.turn)return;
  const d=travelDay(plan?.schedule?.startDate,i);
  const match=result.ground?.connections?.find(c=>c.i===i&&c.k===j.original![1]&&c.day===d);
  if(!match)return;
  const selected=(j.chosenService?match.options:match.selected?[match.selected]:[]).find(x=>
    x.dep===t.start&&x.arr===clockLabel(clockMinutes(t.start)+t.minutes));
  if(selected)return {...match,selected};
  return match.selected?undefined:match;
}

type Unit=QuotedExpense['unit'];
export function sumExpenses(rows:QuotedExpense[]){
  const groups=new Map<string,{low:number;high:number;unit:Unit;currency:string;count:number}>();
  for(const {currency,unit,low,high} of rows){
    if(!Number.isFinite(low)||!Number.isFinite(high)||low<0||low>high)continue;
    const key=currency+'-'+unit;
    const total=groups.get(key)||{unit,currency,count:0,low:0,high:0};
    total.low+=low;total.high+=high;total.count++;groups.set(key,total);
  }
  return [...groups.values()];
}

export function categoryTotals(prices:QuotedExpense[],target:{unit:Unit;currency:string}){
  const group=prices.filter(x=>x.unit===target.unit&&x.currency===target.currency);
  const sections=(Object.keys(expenseType) as Expense['category'][]).flatMap(category=>
    sumExpenses(group.filter(x=>x.category===category)).map(t=>({category,...t})));
  return sections.length>1?sections:[];
}

// Quote conditions apply to this leg. A day titled "rain alternative"
// alone must not remove a room, meal or regular transfer from the budget.
export function optionalCosts(prices:QuotedExpense[],target:{unit:Unit;currency:string}){
  const same=prices.filter(x=>x.unit===target.unit&&x.currency===target.currency);
  const optional=same.filter(x=>['ride','ticket'].includes(x.category)&&x.source&&
    /(?:仅|只)(?:在|当)?(?:实际)?(?:执行|启用|采用|走|使用|选择)(?:该|此|本)?(?:备用|备选|备份|补拍|雨天)(?:路线|行程|方案|时段|日|计划)?(?:时|才)(?:才)?(?:计入|计费|支付|发生|产生)/.test(x.note));
  if(!optional.length)return '';
  const [base]=sumExpenses(same.filter(x=>!optional.includes(x))),[extra]=sumExpenses(optional);
  if(!extra)return '';
  const dates=[...new Set(optional.map(x=>x.day.slice(5).replace('-','/')))].join('、');
  return '不启用备用安排 '+(base?money(base):target.currency+' 0')+' · '+dates+' 备用另加 '+money(extra);
}

// Only display a separate trial calculation for sourced, single-occupancy
// rates. A floor is never a quote. It has no effect on totals, passes or CSV.
export const stayCaution='按公开房价试算，入住日房价、空房及附加费用待核，未计入小计。';
const nightRate=/每(室|间房?|人)每晚\s*(?:JPY\s*)?([\d,]+)(?:\s*(?:至|到|[-–~])\s*([\d,]+))?\s*(?:日元|円|JPY)(起)?/gi;
const yen=(n:string)=>/^(?:[1-9]\d{2,6}|[1-9]\d{0,2}(?:,\d{3}){1,2})$/.test(n)?Number(n.replace(/,/g,'')):0;
export function stayReferences(rows:Expense[]){
  const groups:{label:string;room:string;start:string;end:string;url:string;low:number;high:number;unit:'room'|'person';nights:number}[]=[];
  const stays=rows.filter(p=>p.category==='stay').sort((a,b)=>a.day.localeCompare(b.day));
  for(const {label,day,lead,leadUrl:url,nightly} of stays){
    if(!lead||!url||!/^https:\/\/[a-z0-9.-]+\//i.test(url)||!label||!day||travelDay(day,0)!==day||
      stays.filter(r=>r.day===day).length!==1)continue;
    if(lead.includes('不计入试算'))continue;
    const text=lead.normalize('NFKC');
    if(!/(?:一人|(?<!\d)1人|单人)(?:入住|使用|房|间|价|住|方案|素泊|单用)/.test(text)||/非单人|双人入住|不适用|不接受|不可单|仅限双人|不含单人|单人加价|单人补差|不能|不支持|限[二两2]|折扣|会员|优惠|另加单人|加床|折后|旧价|过期/.test(text))continue;
    const matches=[...text.matchAll(nightRate)];
    if(matches.length!==1)continue;
    const [,basis,from,to,floor]=matches[0];
    const unit=basis==='人'?'person':'room';
    const low=yen(from),high=to?yen(to):floor?0:low;
    // A fixed amount needs evidence for this room and occupancy, not just a number.
    if(!low||low>1e6||!(floor?!to:to?high>low&&high<=1e6:!!nightly))continue;
    if(nightly&&(nightly.low!==low||nightly.high!==high||nightly.unit!==unit||!nightly.room))continue;
    const room=nightly?.room||'';
    const last=groups.at(-1);
    if(last&&last.unit===unit&&last.label===label&&last.room===room&&last.url===url&&last.low===low&&last.high===high&&travelDay(last.end,1)===day){
      last.end=day;last.nights++;
    }else groups.push({label,room,start:day,end:day,url,low,high,unit,nights:1});
  }
  return groups.map(({label,room,start,end,url,low,high,unit,nights})=>{
    const rate=(n:number)=>money({low:low*n,high:(high||low)*n,currency:'JPY'})+(high?'':' 起');
    const title=[label,room].filter(Boolean).join(' · ')+' · '+start+' 晚'+(nights>1?' 至 '+end+' 晚':'');
    return {title,url,nights,amount:rate(nights),calculation:priceBasis[unit]+'每晚 '+rate(1)+' × '+nights+' 晚'};
  });
}

// Recompute on the live plan. Pricing belongs to one dated, identified leg,
// not to an array position after an edit or a different answer with the same place.
export function budgetFor(plan?:TripPlan,result?:StudioResult){
  const start=plan?.schedule?.startDate,days=plan?.days||[],estimate=result?.budget;
  const stale=!!result&&start!==result.shape.start;
  const items=new Map<string,TripItem>();
  const prices:QuotedExpense[]=[],missing:Expense[]=[];
  const availableRails=new Map<string,QuotedExpense>();
  let allRails=0;
  const id=(i:number,k:number)=>i+'.'+k;
  for(const [i,day] of days.entries())for(const item of day.items){
    const j=item.journey,ref=j?.original;
    if(!j)continue;
    if(j.mode==='train')allRails++;
    const category=j.mode==='flight'?'flight':'ride';
    const label=[j.from,j.to].filter(Boolean).join(' → ')||item.title;
    const day=travelDay(start,i);
    if(j.personalFare){
      const {unit,amount,currency}=j.personalFare;
      prices.push({key:'manual-'+item.id,i,k:ref?.[1]??-1,category,day,label,
        low:amount,high:amount,currency,unit,note:item.title+' · 手动填写',source:''});
      continue;
    }
    // Older notes sometimes have a platform ticket in the visit but no
    // expense row. A ticket for photography is distinct from the train fare.
    if(j.mode==='visit'&&/(?:进站|入站|站台|月台)(?:参观)?(?:票|费|券)|入場券|駅入場料/.test(j.fare)&&
      !/无需|不需|免费|不入站|不进站|站外拍摄|已含/.test(j.fare)&&
      !(ref&&ref[0]===i&&j.turn===result?.requestId&&!stale&&
        [...estimate?.prices||[],...estimate?.missing||[]].some(x=>x.i===i&&x.k===ref[1]&&x.day===day))){
      missing.push({key:'platform-'+item.id,i,k:ref?.[1]??-1,category:'ticket',day,
        label:(j.to||j.from||item.title)+' · 站台票',lead:'先问车站能否入内拍摄，再核对票价和停留时限。'});
    }
    if(!ref||ref[0]!==i||j.turn!==result?.requestId||stale){
      if(j.mode!=='walk'&&j.mode!=='visit')missing.push({key:'new-'+item.id,i,k:-1,category,day,label});
      continue;
    }
    const k=ref[1];
    if(!j.chosenService)items.set(id(i,k),item);
    const match=checkedService(item,i,plan,result),offer=match?.selected;
    if(!offer?.tariff||!offer.fare||!match){
      if(j.mode!=='walk'&&j.mode!=='visit'&&(j.chosenService||![...estimate?.prices||[],...estimate?.missing||[]].some(x=>x.i===i&&x.k===k))){
        missing.push({key:'unknown-'+item.id,i,k,category,day,label});
      }
      continue;
    }
    // A covered leg or a through ticket must never create a second charge.
    const covered=/通票|联票|通し|套票|一票|已付|已含|不另|合并|往返|不重复|含在|周游|PASS/i.test(j.fare);
    const quote:QuotedExpense={key:'ride'+id(i,k),i,k,category:'ride',day:match.day,label:j.from+' → '+j.to,
      low:offer.fare,high:offer.fare,unit:'person',currency:'JPY',source:offer.tariff,
      note:[offer.train||offer.line,offer.seat,offer.extra?'票价 '+offer.base+' + 附加费 '+offer.extra:'单程',offer.dep+'–'+offer.arr].filter(Boolean).join(' · ')};
    if(!covered){prices.push(quote);availableRails.set(id(i,k),quote)}
    else if(!estimate?.prices.some(p=>p.i===i&&p.k===k)&&!estimate?.missing.some(p=>p.i===i&&p.k===k)){
      missing.push({key:'through-'+item.id,i,k,category,day,label:label+' · 核对联票范围'});
    }
  }
  const relevant=(r:Expense)=>!stale&&days[r.i]&&r.day===travelDay(start,r.i)&&(r.k<0?
    (r.category==='stay'?r.i<days.length-1&&days[r.i].advice?.base===result?.shape.days[r.i]?.base:
      r.category==='meal'&&days[r.i].advice?.food===result?.shape.days[r.i]?.food):
    items.has(id(r.i,r.k))&&!availableRails.has(id(r.i,r.k)));
  const datedRails=availableRails.size;
  for(const p of estimate?.prices||[])if(relevant(p)){
    prices.push(p);
    const key=id(p.i,p.k),ride=items.get(key)?.journey;
    if(ride?.mode==='train'&&p.category==='ride'&&p.unit==='person'&&p.low>0&&p.source&&
        !/通票|联票|通し|套票|一票|已付|已含|不另|合并|往返|不重复|含在|周游|PASS/i.test(ride.fare)){
      availableRails.set(key,p);
    }
  }
  for(const p of estimate?.missing||[])if(relevant(p))missing.push(p);
  const order=(a:Expense,b:Expense)=>a.i-b.i||(a.k<0?100-a.k:a.k)-(b.k<0?100-b.k:b.k);
  prices.sort(order);missing.sort(order);
  const passes=(estimate?.passes||[]).flatMap(pass=>{
    const used=new Set(pass.rides.map(([i,k])=>id(i,k)));
    const candidates=Array.from(availableRails).filter(([key,row])=>used.has(key)&&row.currency===pass.currency).map(([,v])=>v);
    if(!candidates.length||pass.length<1||!Number.isInteger(pass.length))return [];
    const sameCurrency=[...availableRails.values()].filter(v=>v.currency===pass.currency);
    const total=sameCurrency.reduce((sum,r)=>sum+r.low,0);
    // The last ride may fall before a pass expires. Compare those starts as
    // well, without adding any travel outside the requested days.
    const windows=days.map((_,i)=>{
      const rides=candidates.filter(r=>r.i>=i&&r.i<i+pass.length);
      const covered=rides.reduce((n,v)=>n+v.low,0);
      const extra=total-covered,withPass=pass.cost+extra,difference=pass.cost-covered;
      return {start:travelDay(start,i),end:travelDay(start,i+pass.length-1),
        covered,count:rides.length,extra,withPass,difference,ratio:difference/total};
    }).filter(w=>w.count);
    if(!windows.length)return [];
    const highest=windows.reduce((best,w)=>w.covered>best.covered?w:best);
    const details=sameCurrency.map(r=>{
      const eligible=used.has(id(r.i,r.k));
      return {label:r.label,day:r.day,key:r.key,low:r.low,eligible,included:eligible&&r.day>=highest.start&&r.day<=highest.end};
    });
    return [{...pass,...highest,windows,details,single:total}];
  });
  return {stale,prices,missing,totals:sumExpenses(prices),passes,railCount:availableRails.size,datedRails,allRails};
}


export function expenseMatches(item:TripItem,i:number,result?:StudioResult){
  const j=item.journey;
  return (v:Expense)=>v.i===i&&(
    v.key==='manual-'+item.id||v.key==='new-'+item.id||v.key==='unknown-'+item.id||v.key==='through-'+item.id||
    j?.original?.[0]===i&&j.turn===result?.requestId&&v.k===j.original[1]&&v.k>=0&&!v.key.startsWith('manual-')
  );
}
