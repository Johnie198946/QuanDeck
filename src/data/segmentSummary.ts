import type {StudioResult} from './travelStudio';

// Complete the segmented reply from what was actually delivered. Keep the
// Agent's original text in raw. An early segment can mention future work,
// which would be misleading in a message attached to all completed days.
export function completeAnswer(result:StudioResult):StudioResult{
  const {planning,shape}=result;
  if(!planning||planning.total!==shape.days.length||!shape.days.length)return result;
  const checks=Array.from(new Set(shape.check));
  const stable=checks.length===shape.check.length?result:{...result,shape:{...shape,check:checks}};
  if(!/留待|下一段|后续(?:再|一?段)|本段|(?:^|[^a-z0-9])[pv]\d+(?![a-z0-9])/i.test(shape.answer))return stable;
  const stops=new Set(shape.days.flatMap(d=>d.events.filter(e=>e[2]==='visit').map(e=>e[7])));
  // A named street can satisfy a saved district without borrowing its pin.
  const scheduled=shape.places.slice(0,planning.selected).filter(p=>planning.omitted?
    !planning.omitted.includes(p[1]):stops.has(p[0])).map(p=>p[1]);
  const answer=shape.days.length+' 天的行程草案已排好，共 '+shape.days.reduce((n,d)=>n+d.events.length,0)+' 项安排。'+
    (scheduled.length?'已排入'+scheduled.slice(0,4).join('、')+(scheduled.length>4?'等 '+scheduled.length+' 处':'')+'。':'')+
    (planning.omitted?.length?'还没排入'+planning.omitted.join('、')+'。':'')+
    (planning.flexible?'日期尚未确定，班次和价格供参考。':'班次和费用按各段的核对结果为准。');
  return {...result,shape:{...stable.shape,answer}};
}
