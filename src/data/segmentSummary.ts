import {clockLabel,clockMinutes} from './travelTime';
import type {TripPlan} from './tripPlan';
import type {StudioResult} from './travelStudio';

// Complete the segmented reply from what was actually delivered. Keep the
// Agent's original text in raw. An early segment can mention future work,
// which would be misleading in a message attached to all completed days.
export function completeAnswer(result:StudioResult):StudioResult{
  const {planning,shape}=result;
  if(result.mode==='explore'&&shape.places.length){
    // Only resolve explicit card labels at the start of a line. Leave
    // product codes, citations, links and the source response untouched.
    const answer=shape.answer.replace(/^([ \t]*(?:[-*] )?)([pv]\d+)(?=[：:])/gm,(text,bullet,id)=>{
      const matches=shape.places.filter(row=>row[0]===id);
      return matches.length===1&&matches[0][1]?bullet+matches[0][1]:text;
    });
    return answer===shape.answer?result:{...result,shape:{...shape,answer}};
  }
  if(!planning||planning.total!==shape.days.length||!shape.days.length)return result;
  const checks=Array.from(new Set(shape.check));
  // Reviews return patches; the preview and handbook contain the whole trip.
  const full=shape.answer.replace(/(?:以下|下方|本轮|此次|这次)(?:是|为)?(?:仅|只)(?:替换|调整|修改|修订)第\s*[\d\s、，,至和与\-–]+天[，,；;。]?/gu,'');
  const stable=checks.length===shape.check.length&&full===shape.answer?result:{...result,shape:{...shape,answer:full,check:checks}};
  // Each planning batch contributes one flattened line. A multiline review
  // can instead be a complete rewrite. Only collapse joined batch replies.
  const joined=result.mode==='plan'&&planning.total>1&&isBatchReply(full,result.raw);
  if(!joined&&full.trim()&&!/留待|下一段|后续(?:再|一?段)|本段|(?:^|[^a-z0-9])[pv]\d+(?![a-z0-9])/i.test(shape.answer))return stable;
  const answer=planReceipt(result);
  return answer===stable.shape.answer?stable:{...result,shape:{...stable.shape,answer}};
}
function isBatchReply(answer:string,raw:string){
  const lines=answer.trim().split(/\r?\n/).filter(Boolean);
  if(lines.length<2)return false;
  // For old receipts without raw data, require explicit forward planning.
  if(!raw&&/后续\s*(?:逐日|[一二三四五六七八九十\d]+\s*天)|下一批/.test(answer))return true;
  const batches=raw?.split(/\r?\n\r?\n/);
  if(!batches||batches.length<lines.length)return false;
  let cursor=0;
  for(const line of lines){
    const quoted=JSON.stringify(line).slice(1,-1);
    while(cursor<batches.length&&!batches[cursor].includes(quoted))cursor++;
    if(cursor===batches.length)return false;
    cursor++;
  }
  return true;
}
function overnightRoute(areas:(string|undefined)[]){
  const nights:{place:string;count:number}[]=[];
  for(const area of areas){
    const place=area?.trim();
    if(!place||place.length>32||/[\n。；]|待定|未定|自行安排|夜行|不住宿|不留宿|连住|[一二三四五六七八九十\d]\s*晚|^市区$|^当地$|^市中心$/.test(place))return '';
    const last=nights.at(-1);
    if(last?.place===place)last.count++;
    else nights.push({place,count:1});
  }
  const route=nights.map(n=>n.place+' '+n.count+' 晚').join(' → ');
  return route.length<=160?route:'';
}

function planReceipt(result:StudioResult){
  const {shape,planning}=result;
  if(!planning)return shape.answer;
  const route=!planning.ownStay&&overnightRoute(shape.days.slice(0,-1).map(d=>d.base));
  if(result.review?.left.some(issue=>issue.level>=40))return shape.days.length+' 天行程草稿。'+(route||'');
  if(route)return shape.days.length+' 天行程'+(planning.flexible?'，按预计时段安排':'')+'。\n'+route;
  const stops=new Set(shape.days.flatMap(d=>d.events.filter(e=>e[2]==='visit').map(e=>e[7])));
  // A named street can satisfy a saved district without borrowing its pin.
  const scheduled=shape.places.slice(0,planning.selected).filter(p=>planning.omitted?
    !planning.omitted.includes(p[1]):stops.has(p[0])).map(p=>p[1]);
  return shape.days.length+' 天的行程草案已排好，共 '+shape.days.reduce((n,d)=>n+d.events.length,0)+' 项安排。'+
    (scheduled.length?'已排入'+scheduled.slice(0,4).join('、')+(scheduled.length>4?'等 '+scheduled.length+' 处':'')+'。':'')+
    (planning.omitted?.length?'还没排入'+planning.omitted.join('、')+'。':'')+
    (planning.flexible?'日期尚未确定，班次和价格供参考。':'班次和费用按各段的核对结果为准。');
}

// A chat receipt describes what was offered. A handbook describes only
// the adopted days. Consecutive nights combine, return visits stay separate.
export function itineraryLead(plan:TripPlan,result:StudioResult){
  const {planning,shape}=result;
  if(result.mode!=='plan'||!planning||planning.total!==shape.days.length||shape.answer!==planReceipt(result))return shape.answer;
  const count=plan.days.reduce((n,d)=>n+d.items.length,0);
  const intro=plan.days.length+' 天，共 '+count+' 项安排。';
  const route=!planning.ownStay&&overnightRoute(plan.days.slice(0,-1).map(d=>d.advice?.base));
  return route?intro+'建议落脚顺序为'+route+'。':intro;
}

export function reviewTargets(plan:TripPlan,result:StudioResult){
  if(!result.planning?.corrections||plan.schedule?.startDate!==result.shape.start)return [];
  return result.planning.corrections.flatMap(({i,items})=>{
    const day=plan.days[i];
    if(!day)return [];
    const changes=items.flatMap(({k,start,end})=>{
      const original=result.shape.days[i]?.events[k];
      const item=day.items.find(v=>v.journey?.turn===result.requestId&&v.journey.original?.[0]===i&&v.journey.original[1]===k);
      const j=item?.journey,visit=item?.visitTime;
      if(!original||!item||!j||!visit||j.mode!==original[2]||j.from!==original[4]||j.to!==original[5])return [];
      const finish=clockLabel(clockMinutes(visit.start)+visit.minutes);
      if(start===visit.start&&end===finish)return [];
      return [{item,start,end,finish,original,visit,j}];
    });
    return changes.length||!items.length?[{i,day,changes}]:[];
  });
}

export const advisoryFor=(days:{i:number}[])=>'复核建议调整第 '+days.map(c=>c.i+1).join('、')+' 天。已保留采用的时段，可在「行程」核对建议。';

// Match only the exact application notice. Ordinary warnings, including
// similar ones in the author's words, must survive accepting a proposal.
export function currentChecks(plan:TripPlan,result:StudioResult){
  const list=result.shape.check,initial=result.planning?.corrections;
  if(!initial?.length)return list;
  const advisory=advisoryFor(initial);
  if(!list.includes(advisory))return list;
  const left=reviewTargets(plan,result);
  if(left.length===initial.length)return list;
  return list.flatMap(line=>line!==advisory?[line]:left.length?[advisoryFor(left)]:[]);
}
