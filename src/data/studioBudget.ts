import {pickedDeparture} from './nextDeparture';
import {dailyLines,allowanceQuote} from './dailyCosts';
import {continuousTicket,visitTicket} from './visitTicket';
import type {TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes,travelDay} from './travelTime';
import type {StudioResult,QuotedExpense,Expense,VisitCost} from './travelStudio';

export const priceBasis={person:'每人',car:'每车',room:'每间房'};
export const expenseType={ride:'交通',stay:'住宿',ticket:'体验',meal:'餐饮',shopping:'购物',flight:'航班'};
export const money=(row:{low:number;high:number;currency:string})=>row.currency+' '+row.low.toLocaleString('en-US')+
  (row.low===row.high?'':' – '+row.high.toLocaleString('en-US'));
export function checkedService(item:TripItem,i:number,plan?:TripPlan,result?:StudioResult){
  result=result?.byDay?.get(i)??result;
  const j=item.journey,t=item.visitTime;
  const day=travelDay(plan?.schedule?.startDate,i);
  const picked=pickedDeparture(item,day);
  if(picked)return {day,i,k:j?.original?.[1]??-1,selected:picked,options:[picked],before:[picked.dep,picked.arr] as [string,string],changed:true,beforeGap:0,afterGap:0};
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
// Compare explicitly paired base rates from the same room. The optional
// breakfast is a separate scenario. Never add it to the room or trip total.
function boardRates(text:string){
  const pairs=[...text.matchAll(/每(室|间房?|人)每晚\s*(?:素泊|无餐|不含早[餐]?|不含餐)(?:含消费税|含税)?\s*([\d,]+)\s*(?:日元|円)起[、,，]\s*(?:含早[餐]?|含早餐方案)(?:含消费税|含税)?\s*([\d,]+)\s*(?:日元|円)起/g)];
  if(pairs.length!==1)return;
  const [,unit,first,second]=pairs[0],low=yen(first),meal=yen(second);
  if(!low||meal<low||meal>1e6||/(?:折抵|积分|折后|优惠|回馈|還元|特价|折扣)/.test(text.slice(0,pairs[0].index)))return;
  return {unit,low,meal};
}
export function stayReferences(rows:Expense[]){
  const groups:{label:string;room:string;start:string;end:string;url:string;low:number;high:number;breakfast?:number;unit:'room'|'person';nights:number}[]=[];
  const stays=rows.filter(p=>p.category==='stay').sort((a,b)=>a.day.localeCompare(b.day));
  for(const {label,day,lead,leadUrl:url,nightly} of stays){
    if(!lead||!url||!/^https:\/\/[a-z0-9.-]+\//i.test(url)||!label||!day||travelDay(day,0)!==day||
      stays.filter(r=>r.day===day).length!==1)continue;
    if(lead.includes('不计入试算'))continue;
    const text=lead.normalize('NFKC');
    if(!/(?:一人|(?<!\d)1人|单人)(?:入住|使用|房|间|价|住|方案|素泊|单用)/.test(text)||/非单人|双人入住|不适用|不接受|不可单|仅限双人|不含单人|单人加价|单人补差|不能|不支持|限[二两2]|折扣|会员|优惠|另加单人|加床|折后|旧价|过期/.test(text))continue;
    if((text.match(/每(?:室|间房?|人)每晚/g)||[]).length!==1)continue;
    const pair=!nightly?boardRates(text):undefined;
    const matches=[...text.matchAll(nightRate)];
    if(pair?matches.length:matches.length!==1)continue;
    const [,basis,from,to,floor]=pair?['',pair.unit,String(pair.low),'','起']:matches[0];
    const unit=basis==='人'?'person':'room';
    const low=yen(from),high=to?yen(to):floor?0:low;
    // A fixed amount needs evidence for this room and occupancy, not just a number.
    if(!low||low>1e6||!(floor?!to:to?high>low&&high<=1e6:!!nightly))continue;
    if(nightly&&(nightly.low!==low||nightly.high!==high||nightly.unit!==unit||!nightly.room))continue;
    const room=nightly?.room||'';
    const last=groups.at(-1);
    if(last&&last.unit===unit&&last.label===label&&last.room===room&&last.url===url&&last.low===low&&last.high===high&&last.breakfast===pair?.meal&&travelDay(last.end,1)===day){
      last.end=day;last.nights++;
    }else groups.push({label,room,breakfast:pair?.meal,start:day,end:day,url,low,high,unit,nights:1});
  }
  return groups.map(({label,room,start,end,url,low,high,unit,nights,breakfast})=>{
    const rate=(n:number)=>money({low:low*n,high:(high||low)*n,currency:'JPY'})+(high?'':' 起');
    const title=[label,room].filter(Boolean).join(' · ')+' · '+start+' 晚'+(nights>1?' 至 '+end+' 晚':'');
    const extra=breakfast?'。若改订含早，'+nights+' 晚共 JPY '+(breakfast*nights).toLocaleString()+' 起，需核对供餐时间':'';
    return {title,url,nights,amount:(breakfast?'不含早 ':'')+rate(nights),calculation:(breakfast?'不含早 · ':'')+priceBasis[unit]+'每晚 '+rate(1)+' × '+nights+' 晚'+extra};
  });
}

// Recompute on the live plan. Pricing belongs to one dated, identified leg,
// not to an array position after an edit or a different answer with the same place.
// A visit may be in a station or in a shop. Classify what the visitor does,
// not the venue. A room quote is per night and must not be added twice.
export function visitExpense(item:TripItem):'meal'|'stay'|'ticket'{
 const title=item.title;
 if(/早餐|晚餐|午餐|午饭|晚饭|用餐|下午茶|小吃|餐费|品尝|吃饭/.test(title))return 'meal';
 if(/购物|取景|拍摄|摄影|寄存|退房|行李|确认|步行|集合|散步|取暖|泡汤|日归|温泉浴/.test(title))return 'ticket';
 if(/入住|住宿|过夜|房费/.test(title)||item.category==='stay')return 'stay';
 return item.category==='food'?'meal':'ticket';
}

// A shopping allowance is optional. Do not create a quote or a missing
// entrance fee just because an activity happens to be in a shopping district.
export function manualVisitCost(item:TripItem):VisitCost {
  const kind=visitExpense(item);
  if(kind==='ticket'&&/购物(?!中心|广场|商场|街区|区|街|村)|买手信|买礼物|买伴手礼|采购伴手礼|逛街采购/.test(item.title)&&
      !/退房|寄存|取行李|接驳|取票|门票|展览|入场/.test(item.title))return 'shopping';
  return kind;
}

// A time change intentionally drops the original quote index. Match only a
// unique direct ride in the same dated plan, with independent line evidence.
// The index is used solely for the pass comparison, never to recover a fare.
function passSlot(item:TripItem,i:number,day:string,plan:TripPlan,result:StudioResult){
  const j=item.journey!,offer=j.replacement!.offer;
  const fare=offer.fare;
  if(j.turn!==result.requestId||offer.change||offer.operator||!offer.line||!fare)return;
  const events=result.shape.days[i]?.events||[];
  const matches=events.flatMap((e,k)=>e[2]==='train'&&e[4]===j.from&&e[5]===j.to?[k]:[]);
  if(matches.length!==1||plan.days[i].items.filter(t=>t.journey?.mode==='train'&&
     t.journey.from===j.from&&t.journey.to===j.to).length!==1)return;
  const k=matches[0];
  const before=result.ground?.connections?.find(c=>c.i===i&&c.k===k&&c.day===day)?.selected;
  if(before)return !before.change&&before.line===offer.line?k:undefined;
  const quote=result.budget?.prices.find(p=>p.i===i&&p.k===k&&p.day===day&&p.category==='ride'&&p.source&&
    p.unit==='person'&&p.currency==='JPY'&&fare>=p.low&&fare<=p.high);
  if(!quote||/换乘|转乘|经由|联票|往返|套票|不另/.test(quote.note))return;
  const line=(s:string)=>s.normalize('NFKC').replace(/东京/gu,'東京').replace(/metro/gi,'メトロ')
    .replace(/线/g,'線').replace(/银/g,'銀').replace(/丸之内/g,'丸ノ内').replace(/成田特快/g,'成田エクスプレス');
  const named=line(offer.line).replace(/^JR(?:特急)?/,'').replace(/\d+号$/,'');
  if(named.length>=3&&line(quote.note).includes(named))return k;
}

export function railCoverage({railCount,allRails,datedRails,manualRails}:ReturnType<typeof budgetFor>){
  if(!allRails)return '';
  const parts=[datedRails&&datedRails+' 段按日期查得',manualRails&&manualRails+' 段自填'].filter(Boolean);
  return '铁路 '+railCount+' / '+allRails+' 段有金额'+(parts.length?'，其中 '+parts.join('，'):'')+'。';
}
export function budgetFor(plan?:TripPlan,result?:StudioResult){
  const start=plan?.schedule?.startDate,days=plan?.days||[],estimate=result?.budget;
  const stale=!!result&&(start||'')!==(result.shape.start||'');
  const items=new Map<string,TripItem>();
  const prices:QuotedExpense[]=[],missing:Expense[]=[];
  const remarks=new Map<string,string>();
  const availableRails=new Map<string,QuotedExpense>();
  const manualDays=new Set<string>();
  // Coverage of prices is independent of eligibility for a specific pass.
  const railPrices=new Map<string,QuotedExpense>();
  let allRails=0,manualRails=0;
  const id=(i:number,k:number)=>i+'.'+k;
  for(const [i,day] of days.entries())for(const item of day.items){
    const source=result?.byDay?.get(i)??result;
    const j=item.journey,ref=j?.original;
    if(!j)continue;
    if(j.mode==='train')allRails++;
    const category=j.mode==='flight'?'flight':j.mode==='visit'?j.personalFare?.category||visitExpense(item):'ride';
    const label=j.mode==='visit'?item.title:[j.from,j.to].filter(Boolean).join(' → ')||item.title;
    const day=travelDay(start,i);
    if(j.personalFare){
      if(j.mode==='train')manualRails++;
      const {unit,amount,currency}=j.personalFare;
      if(category==='meal'||category==='stay')manualDays.add(i+'.'+category);
      prices.push({key:'manual-'+item.id,i,k:ref?.[1]??-1,category,day,label,
        low:amount,high:amount,currency,unit,note:item.title+(category==='shopping'?' · 购物':'')+' · 手动填写',source:''});
      continue;
    }
    if(j.replacement){
      const offer=pickedDeparture(item,day);
      const k=ref?.[1]??-1;
      if(offer?.tariff&&offer.fare){
        const quoted:QuotedExpense={key:'changed-'+item.id,i,k,category:'ride',day,label,unit:'person',currency:'JPY',
          low:offer.icFare||offer.fare,high:offer.fare,source:offer.tariff,
          note:[offer.train||offer.line,offer.timetable,offer.dep+'–'+offer.arr,offer.icFare?'IC 卡或纸票，含特急费':offer.seat].filter(Boolean).join(' · ')};
        prices.push(quoted);
        railPrices.set(item.id,quoted);
        const slot=!stale&&plan&&result?passSlot(item,i,day,plan,result):undefined;
        if(slot!=null)availableRails.set(id(i,slot),quoted);
      }else missing.push({key:'unknown-'+item.id,i,k,category:'ride',day,label});
      continue;
    }
    // Older notes sometimes have a platform ticket in the visit but no
    // expense row. A ticket for photography is distinct from the train fare.
    if(j.mode==='visit'&&/(?:进站|入站|站台|月台)(?:参观)?(?:票|费|券)|入場券|駅入場料/.test(j.fare)&&
      !/无需|不需|免费|不入站|不进站|站外拍摄|已含/.test(j.fare)&&
      !(ref&&ref[0]===i&&j.turn===source?.requestId&&!stale&&
        [...estimate?.prices||[],...estimate?.missing||[]].some(x=>x.i===i&&x.k===ref[1]&&x.day===day))){
      missing.push({key:'platform-'+item.id,i,k:ref?.[1]??-1,category:'ticket',day,
        label:(j.to||j.from||item.title)+' · 站台票',lead:'先问车站能否入内拍摄，再核对票价和停留时限。'});
    }
    if(!ref||ref[0]!==i||j.turn!==source?.requestId||stale){
      const ticket=stale?undefined:visitTicket(item,day,i,source,days[i].items);
      if(ticket?.price){prices.push(ticket.price);continue}
      if(ticket?.issue){
        missing.push({key:'new-'+item.id,i,k:-1,category:'ticket',day,label,lead:ticket.issue,leadUrl:ticket.source});
        continue;
      }
      // Moving a shopping stop should not create a missing admission ticket
      // for discretionary spending. Keep actual ticket and cover charges.
      const optional=/购物|逛街|买手信|采购伴手礼/.test(item.title)&&
        /^(?:按|视|依)?(?:个人|实际|个人实际)消费(?:而定|为准)?[。.]?$/.test(j.fare.trim());
      if(j.mode==='visit'&&category==='ticket'&&j.fare&&!optional&&!/无需|免费|已含|不另|含在|自理|餐费|购物/.test(j.fare)&&!/站台票|入場券|入站票/.test(j.fare))
        missing.push({key:'new-'+item.id,i,k:-1,category,day,label,lead:'按新安排核对开放时间和费用。'});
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
    if(!covered){prices.push(quote);availableRails.set(id(i,k),quote);railPrices.set(item.id,quote)}
    else if(!estimate?.prices.some(p=>p.i===i&&p.k===k)&&!estimate?.missing.some(p=>p.i===i&&p.k===k)){
      missing.push({key:'through-'+item.id,i,k,category,day,label:label+' · 核对联票范围'});
    }
  }
  const relevant=(r:Expense)=>!stale&&days[r.i]&&r.day===travelDay(start,r.i)&&(r.k<0?
    (r.category==='stay'?r.i<days.length-1&&days[r.i].advice?.base===(result?.byDay?.get(r.i)??result)?.shape.days[r.i]?.base:
      r.category==='meal'&&days[r.i].advice?.food===(result?.byDay?.get(r.i)??result)?.shape.days[r.i]?.food):
    items.has(id(r.i,r.k))&&!availableRails.has(id(r.i,r.k)));
  const datedRails=railPrices.size;
  const dayPart=(p:Expense)=>p.k<0&&manualDays.has(p.i+'.'+p.category);
  const balance=(p:Expense):Expense=>({key:p.key,i:p.i,k:p.k,category:p.category,day:p.day,
    label:'其他餐费（不含已填金额）',lead:'已按活动列入自填餐费，原整日估算不再计入。请核对其余用餐。',leadUrl:p.leadUrl});
  for(const p of estimate?.prices||[])if(relevant(p)){
    if(dayPart(p)){if(p.category==='meal')missing.push(balance(p));continue}
    const key=id(p.i,p.k),item=items.get(key),ride=item?.journey;
    const stay=item&&p.category==='ticket'?continuousTicket(item,days[p.i].items,p,result?.byDay?.get(p.i)??result):undefined;
    if(stay?.issue){
      missing.push({key:p.key,category:p.category,i:p.i,k:p.k,day:p.day,label:p.label,lead:stay.issue,leadUrl:p.source});
      continue;
    }
    stay?.remarks?.forEach((text,key)=>remarks.set(key,text));
    prices.push(stay?.price||p);
    if(item&&ride?.mode==='train'&&p.category==='ride'&&p.unit==='person'&&p.low>0&&p.source&&
        !/通票|联票|通し|套票|一票|已付|已含|不另|合并|往返|不重复|含在|周游|PASS/i.test(ride.fare)){
      availableRails.set(key,p);railPrices.set(item.id,p);
    }
  }
  for(const p of estimate?.missing||[])if(relevant(p)){
    if(!dayPart(p))missing.push(p);
    else if(p.category==='meal')missing.push(balance(p));
  }
  // A changed daily meal/room plan cannot inherit the prior venue's figure
  // or its menu URL. Keep unpriced visits visible, without double counting
  // a whole day and a single paid meal.
  for(const [i,day] of days.entries()){
    for(const category of ['meal','stay'] as const){
      const entries=day.items.filter(t=>t.journey?.mode==='visit'&&visitExpense(t)===category&&
        (category==='meal'||/入住|过夜|住宿|房费/.test(t.title)));
      const advisory=category==='meal'?day.advice?.food:day.advice?.base;
      const original=(result?.byDay?.get(i)??result)?.shape.days[i];
      const lodging=category==='stay'&&i+1<days.length&&advisory;
      if((!entries.length&&!lodging&&!(category==='meal'&&advisory))||advisory===(category==='meal'?original?.food:original?.base)&&!stale)continue;
      const atDay=(x:Expense)=>x.i===i&&x.category===category;
      if(missing.some(atDay)||entries.length&&entries.every(t=>t.journey?.personalFare)||
          category==='stay'&&prices.some(atDay))continue;
      missing.push({key:'review-'+day.id+'-'+category,i,k:category==='meal'?-2:-1,category,
        day:travelDay(start,i),label:advisory||entries.map(t=>t.title).join('、'),
        lead:category==='meal'?'请按新地点或日期确认营业时间和未填的餐费。':'请重新核对房型、入住日期与税费。'});
    }
  }
  // A later rail check can discard yesterday's indexed prices. Never drop
  // the corresponding night or the rest of an unpriced day from the ledger.
  // Self-managed categories and an actual overnight on board stay excluded.
  const progress=result?.planning;
  if(progress&&progress.total===days.length&&days.length>1){
    for(const [i,d] of days.entries()){
      if(!d.items.length)continue;
      for(const category of ['stay','meal'] as const){
        const lodging=category==='stay';
        const label=lodging?d.advice?.base:d.advice?.food;
        if(lodging?(progress.ownStay||i===days.length-1||/机上过夜|夜行列车过夜|夜宿飞机|家中|自宅/.test(label||'')):
            (progress.ownMeals||!label&&(i===0||i===days.length-1)))continue;
        const current=(p:Expense)=>p.i===i&&p.category===category;
        if(missing.some(current)||prices.some(p=>current(p)&&(lodging||p.k<0&&!p.key.startsWith('manual-'))))continue;
        const part=!lodging&&prices.some(current);
        missing.push({key:'unpriced-'+d.id+'-'+category,i,k:lodging?-1:-2,category,day:travelDay(start,i),
          label:part?'其他餐费（不含已填金额）':label||(lodging?'住宿待定':'餐饮待定'),
          lead:lodging?'缺当晚房价，需核对入住人数、房型和含餐条件。':'核对当天未计入的餐费，排除住宿已含的餐次。'});
      }
    }
  }
  const daily=dailyLines(plan,missing,prices);
  for(const row of daily){
    const quote=allowanceQuote(row);
    if(!quote)continue;
    missing.splice(missing.indexOf(row.line),1);
    prices.push(quote);
  }
  const order=(a:Expense,b:Expense)=>a.i-b.i||(a.k<0?100-a.k:a.k)-(b.k<0?100-b.k:b.k);
  prices.sort(order);missing.sort(order);
  const passes=(estimate?.passes||[]).flatMap(pass=>{
    const used=new Set(pass.rides.map(([i,k])=>id(i,k)));
    const candidates=Array.from(availableRails).filter(([key,row])=>used.has(key)&&row.currency===pass.currency).map(([,v])=>v);
    if(!candidates.length||pass.length<1||!Number.isInteger(pass.length))return [];
    const sameCurrency=[...railPrices.values()].filter(v=>v.currency===pass.currency);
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
      const eligible=candidates.includes(r);
      return {label:r.label,day:r.day,key:r.key,low:r.low,eligible,included:eligible&&r.day>=highest.start&&r.day<=highest.end};
    });
    return [{...pass,...highest,windows,details,single:total}];
  });
  return {stale,prices,missing,daily,remarks,totals:sumExpenses(prices),passes,railCount:railPrices.size+manualRails,manualRails,datedRails,allRails};
}


export function expenseMatches(item:TripItem,i:number,result?:StudioResult){
  result=result?.byDay?.get(i)??result;
  const j=item.journey;
  return (v:Expense)=>v.i===i&&(
    v.key==='changed-'+item.id||v.key==='manual-'+item.id||v.key==='valid-'+item.id||v.key==='new-'+item.id||v.key==='unknown-'+item.id||v.key==='through-'+item.id||
    j?.original?.[0]===i&&j.turn===result?.requestId&&v.k===j.original[1]&&v.k>=0&&!v.key.startsWith('manual-')&&!v.key.startsWith('valid-')
  );
}
