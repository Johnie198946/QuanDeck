import type {TripDay,TripItem} from './tripPlan';
import {clockLabel,clockMinutes} from './travelTime';
import {visitExpense} from './studioBudget';

// Generated day summaries and day rates refer to a particular meal or room.
// Use the activities as the authority after moving one. Ignore reordering,
// timing, captions and price-only edits. The original remains in Sources.
function stops(items:TripItem[],part:'meal'|'stay'){
  return items.filter(item=>item.journey?.mode==='visit'&&visitExpense(item)===part&&
    (part!=='stay'||/入住|过夜|住宿|房费|办理入住/.test(item.title)));
}
function address(item:TripItem){
  return item.journey?.to||item.map?.from.label||'';
}
function identity(items:TripItem[]){
  return JSON.stringify(items.map(x=>[x.id,x.journey?.placeKey||address(x)]).sort());
}

const slots=[/早餐|早饭/,/午餐|午饭/,/下午茶/,/晚餐|晚饭|晚膳/];
function mealList(original:TripItem[],latest:TripItem[],food:string,baseChanged:boolean){
  const current=latest.map(it=>{
    const venue=address(it);
    return it.title+(venue&&venue!==it.title?' · '+venue:'');
  });
  // Leave independent meal tips intact. Old prices or a recommendation that
  // joins two changed venues must not follow the visit to its new address.
  const changed=[...original,...latest].filter(it=>{
    const other=(latest.includes(it)?original:latest).find(x=>x.id===it.id);
    return !other||identity([other])!==identity([it]);
  });
  if(!baseChanged&&changed.every(t=>slots.some(rx=>rx.test(t.title)))){
    const hints=food.split(/[。；;\n]|，(?=(?:早餐|早饭|午餐|午饭|下午茶|晚餐|晚饭|晚膳))/).map(t=>t.trim()).filter(Boolean);
    for(const rx of slots){
      if(changed.some(it=>rx.test(it.title)))continue;
      const same=hints.filter(line=>rx.test(line)&&slots.every(rule=>rule===rx||!rule.test(line)));
      if(same.length!==1)continue;
      const i=latest.findIndex(t=>rx.test(t.title));
      if(i===-1)current.push(same[0]);
      else if(latest.filter(t=>rx.test(t.title)).length===1)current[i]=same[0];
    }
  }
  const rank=(line:string)=>{
    const i=slots.findIndex(rx=>rx.test(line));
    return i<0?slots.length:i;
  };
  return current.sort((a,b)=>rank(a)-rank(b)).join('；')||'用餐安排待定';
}

// Only refresh an arithmetic statement when the exact arrival AND gap
// match this adjacent service. Quoted schedules, cutoffs and personal notes
// are not estimates that we can silently move.
function captureGaps(day:TripDay){
  const pairs=day.items.flatMap((row,i)=>{
    const next=day.items[i+1],a=row.visitTime,b=next?.visitTime;
    if(!a||!b||!row.journey||row.journey.customDetail||!['train','bus','boat'].includes(next.journey?.mode||'')||
      !/距(?:离)?(?:列车|火车|开车|发车)/.test(row.body))return [];
    const end=clockMinutes(a.start)+a.minutes,dep=clockMinutes(b.start);
    return [{id:row.id,next:next.id,body:row.body,end,dep,stop:row.journey.to}];
  });
  return ()=>{
    for(const pair of pairs){
      const index=day.items.findIndex(row=>row.id===pair.id);
      const row=day.items[index],next=day.items[index+1];
      if(!row?.visitTime||!next?.visitTime||next.id!==pair.next||row.body!==pair.body||
          row.journey?.customDetail||row.journey?.to!==pair.stop)continue;
      const end=clockMinutes(row.visitTime.start)+row.visitTime.minutes,dep=clockMinutes(next.visitTime.start);
      if(end===pair.end&&dep===pair.dep||!Number.isFinite(end+dep)||dep<end)continue;
      row.body=pair.body.replace(/(^|[。；;\n，,])(\d{1,2}[:：]\d{2})(到站(?:后)?|抵达车站|到达车站|前完成进站准备|前到达候车处|前到站台)([，,]?距(?:离)?(?:列车|火车|开车|发车))(\d{1,3})分钟(?=[。；;，,]|$)/gu,
        (raw,lead,at,action,link,minutes)=>{
          if(clockMinutes(at.replace('：',':').padStart(5,'0'))!==pair.end||pair.dep-pair.end!==Number(minutes))return raw;
          if(action.startsWith('前')&&pair.end!==end)return raw;
          return lead+clockLabel(end)+action+link+(dep-end)+'分钟';
        });
    }
  };
}

export function captureVisitAdvice(day:TripDay){
  const updateGaps=captureGaps(day);
  const before=day.items.slice();
  return ()=>{
    updateGaps();
    for(const part of ['meal','stay'] as const){
      const original=stops(before,part),latest=stops(day.items,part);
      if(identity(original)===identity(latest))continue;
      const advice=day.advice??={base:'',food:'',tip:''};
      if(part==='meal'){
        advice.food=mealList(original,latest,advice.food||'',identity(stops(before,'stay'))!==identity(stops(day.items,'stay')));
      }else{
        const base=latest.at(-1);
        advice.base=base?address(base)||base.title:'住宿待定';
      }
    }
  };
}
