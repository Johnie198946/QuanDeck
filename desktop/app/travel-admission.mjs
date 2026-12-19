// A guest bath, public day admission and the reception desk can keep three
// different schedules. Keep the source for each interval. Never treat time
// spent cleaning or the hotel's arrival time as public opening hours.
const time=t=>typeof t==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
// Midnight at the end of the current service day is a valid boundary.
// 00:00 as a closing time does not by itself establish overnight service.
const closing=t=>t==='24:00'||time(t);
export function entryHours(rows,sources){
  const times=[],seen=new Set();
  if(!Array.isArray(rows))return times;
  for(const row of rows.slice(0,6)){
    if(!Array.isArray(row))continue;
    const [ref,role,start,end,last='',closed=[]]=row;
    if(!['operator','guide'].includes(role)||!time(start)||!closing(end)||end<=start||
      (last!==''&&(!closing(last)||last<start||last>end))||!Array.isArray(closed)||
      !closed.every(n=>Number.isInteger(n)&&n>=1&&n<=7))continue;
    const url=sources.find(r=>r[0]===ref)?.[2];
    const key=url?.split(/[?#]/)[0].replace(/\/+$/,'');
    if(!key||seen.has(key))continue;
    seen.add(key);
    times.push([ref,role,start,end,last,[...new Set(closed)].sort()]);
    if(times.length===3)break;
  }
  return times;
}
export function commonHours(rows){
  if(!rows.length)return;
  const start=rows.map(t=>t[2]).sort().at(-1);
  const end=rows.map(t=>t[3]).sort()[0];
  const last=rows.map(t=>t[4]||t[3]).sort()[0];
  const closed=[...new Set(rows.flatMap(t=>t[5]))].sort();
  return {start,end,last,closed,operator:rows.some(t=>t[1]==='operator'),count:rows.length};
}

export function publicBath(event,kind=''){
  if(event?.[2]!=='visit')return false;
  const text=String(event[3]||'');
  if(/住客|馆内|住店|客房|回旅馆|入住|退房|寄存|候车|确认|取行李|住宿|早餐|午餐|晚餐|不泡|不入浴|取消|不去/.test(text))return false;
  return /日归(?:入浴|温泉|泡汤|泡澡|浴场|浴池)|日帰り(?:入浴|温泉)|日間溫泉|日归泡温泉/.test(text)||
    /泡汤|入浴|泡澡|洗浴|温泉/.test(text)&&/日归|日帰り|公共浴场|外来入浴/.test(kind+' '+String(event[6]||''));
}

export function admissionIssue(plan,event,iso){
  if(event?.[2]!=='visit')return;
  const p=plan.places?.find(v=>v[0]===event[7]);
  if(!publicBath(event,p?.[3]))return;
  const profile=plan.profiles?.find(v=>v.id===event[7]);
  const label='「'+(p?.[1]||event[5]||event[3])+'」日归入浴';
  const hours=commonHours(entryHours(profile?.entryHours,plan.sources||[]));
  const verify='分别查设施经营方和当地观光页，核对清扫、休馆和最晚入场。';
  if(!hours)return {level:3,why:label+'缺可比的开放时间。'+verify};
  const day=new Date(iso+'T12:00Z').getUTCDay()||7;
  if(hours.closed.includes(day))return {level:8,why:label+'有来源标注周'+'一二三四五六日'[day-1]+'休馆。请换日并调整接送。'};
  if(hours.start>=hours.end||hours.start>hours.last)return {level:8,why:label+'各来源时段不相交，先核对适用日期或换活动。'};
  if(event[0]<hours.start||event[0]>hours.last||event[1]>hours.end)
    return {level:8,why:label+'原排 '+event[0]+'–'+event[1]+'，可参考 '+hours.start+'–'+hours.end+
      (hours.last<hours.end?'，最晚入场 '+hours.last:'')+'。把入浴、更衣、等车分开，联动调整接送。'};
  if(!hours.operator||hours.count<2)
    return {level:3,why:label+(hours.operator?'尚缺第二份依据。':'尚缺经营方依据。')+verify};
}
