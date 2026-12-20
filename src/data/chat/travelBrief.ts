import type {Citation,Reading} from './catalog';
import {citation,distinct,insight,label,paragraphs,plain,section,short} from './evidenceText';
import {chatTripBrief} from './travel';
import {historySubject} from './query';

function candidateRoute(rows:Citation[],saved:Citation[],days?:number){
  const grouped=new Map<string,Citation[]>(),cite=citation(rows);
  for(const r of saved){
    const name=r.region||'';
    const key=([...grouped.keys()].find(k=>k.length>=2&&name.startsWith(k))||name);
    grouped.set(key,[...grouped.get(key)||[],r]);
  }
  const groups=[...grouped].slice(0,4);
  if(!groups.length)return [];
  const split=days&&days>=groups.length*2+2;
  let start=2;
  const lines=groups.map(([name,places],i)=>{
    const size=split?Math.floor((days!-2)/groups.length)+Number(i<(days!-2)%groups.length):0;
    const prefix=size?'第 '+start+'–'+(start+size-1)+' 天':'候选 '+(i+1);
    start+=size;
    const coast=places.some(p=>/海况|乘船|出海|渡轮|海岛/.test(p.excerpt));
    const choice=coast?'把需要乘船的活动分开安排，另备不出海的替代方案。':
      places.length>1?'先核对开放时间与转场耗时，尽量分天游览。':'先核对开放时间和住宿地往返耗时。';
    const picks=places.slice(0,3).map(p=>label(p,46)+' '+cite(p)).join('、');
    return prefix+(name?' · '+plain(name):'')+'，可选 '+picks+'。'+choice;
  });
  if(split)lines.push('第 1 天以抵达和休息为主，第 '+days+' 天只保留返程。跨区当天减少景点，留足接驳时间。');
  return lines;
}

/** Plans, bookings and wish lists have distinct meanings even when all three name the same place. */
export function travelBrief({matches:rows,query,summary}:Reading){
  const cite=citation(rows);
  const plans=rows.filter(r=>!!r.itinerary);
  const saved=distinct(rows.filter(r=>r.status==='想去'),r=>r.note+':'+r.title);
  const days=rows.filter(r=>r.status==='原行程');
  const next=historySubject(query.text)!==query.text?chatTripBrief(query.text):undefined;
  const destination=next?.destination&&!/一些|几个|新的|参考|建议|推荐|以前|出行条件|需要|候选/.test(next.destination)?plain(next.destination):'';
  const templates=plans.filter(r=>r.destination||!destination&&saved.some(v=>v.note===r.note));
  const plan=templates.sort((a,b)=>Number(b.itinerary!.dated)-Number(a.itinerary!.dated)||b.itinerary!.days-a.itinerary!.days)[0];
  const place=destination||plan?.itinerary?.destination;
  const linked=templates.filter(r=>r===plan||r.destination||place&&r.title.includes(place));
  const selected=plan?saved.filter(r=>linked.some(v=>v.note===r.note)):destination?[]:saved.filter(r=>r.note===saved[0].note);
  const unique=(r:Citation)=>r.title.trim().normalize('NFKC').toLowerCase();
  const planned=distinct(selected.filter(r=>r.visit).sort((a,b)=>a.visit!.day-b.visit!.day||
    (a.visit!.start||'').localeCompare(b.visit!.start||'')),unique);
  const choices=distinct(selected.filter(r=>!planned.some(v=>unique(v)===unique(r))),unique);
  const length=next?.days||plan?.itinerary?.days;
  const old=plans.filter(r=>!linked.includes(r));
  const summaryOf=(r:Citation)=>label(r)+' · '+insight(r,128)+' '+cite(r);
  const evidence=old.slice(0,5).map(summaryOf);
  const arranged=distinct(days.filter(r=>!planned.some(v=>v.note===r.note)),r=>r.note||r.id).slice(0,4).map(r=>label(r)+' · '+insight(r,86)+' '+cite(r));
  const other=saved.filter(r=>!selected.includes(r)&&!r.visit).slice(0,5).map(r=>label(r)+' '+cite(r));
  const useful=distinct(rows.filter(r=>!['trip','activity','alert','inbox','file'].includes(r.kind)&&!saved.includes(r)&&
    !r.destination&&!r.itinerary&&insight(r)),r=>r.note||r.project||r.title);
  const raw=useful.length||plans.length?useful:rows;
  const notes=raw.slice(0,plans.length?2:6).map(r=>label(r,48)+' · '+insight(r,116)+' '+cite(r));
  const pointers:string[]=[];
  const dense=old.find(r=>r.itinerary&&r.itinerary.filled&&r.itinerary.items>=r.itinerary.filled*6);
  const spare=old.find(r=>r.itinerary&&r.itinerary.filled>0&&r.itinerary.filled<r.itinerary.days);
  if(dense)pointers.push('「'+label(dense)+'」的安排较密。新行程每天先定一个重点，第二个地点留作备选。 '+cite(dense));
  if(spare)pointers.push('「'+label(spare)+'」保留了空白日。这次可预留半天到一天，用于转场、休息或天气变化。 '+cite(spare));
  const stops=[...choices,...planned];
  const route=candidateRoute(rows,stops,length);
  const placed=planned.map(r=>{
    const v=r.visit!;
    const gap=v.gap===undefined?'':v.gap<0?'。和下一项重叠 '+(-v.gap)+' 分钟，请核对时段':
      '。到下一项只留 '+v.gap+' 分钟，请核对转场时间';
    return '第 '+v.day+' 天 '+(v.start||'时间待定')+' · '+label(r)+(v.minutes?'（'+v.minutes+' 分钟）':'')+
      (v.booked?'，已标记预订':'')+gap+' '+cite(...selected.filter(t=>unique(t)===unique(r)));
  });
  const proposal=route.length?route:[
    '先确定抵达和返程时段，中间按住宿区域选点。每天先排一个主要活动和一个可取消的备选。'+
      (old.length?' 可对照「'+label(old[0])+'」的安排。 '+cite(old[0]):''),
  ];
  const intro=plan?summaryOf(plan)+(plan.itinerary?.filled===0?' 这份计划还没有排入每日行程。':''):'';
  const draft='新行程建议'+(place?' · '+short(place,32):'')+(length?'（'+(next?.days?'按本次':'暂沿用原计划的 ')+length+' 天）':'');
  const suggest=/参考|下次|下回|推荐|规划|建议|再去|新行程|安排一下|借鉴/.test(query.text);
  return paragraphs([summary,intro,section('同一目的地的其他计划 · 分开核对日期',linked.filter(r=>r!==plan).map(summaryOf)),
    section('已排入原计划的收藏点',placed),choices.length>0&&'想去清单（候选） · '+choices.slice(0,8).map(r=>label(r)+' '+cite(r)).join('、'),
    suggest&&section(draft,proposal),suggest&&section('以前的安排能借鉴什么',pointers),
    section('其他想去地点',other),section('原计划 · 不代表实际到访',evidence),section('原来排入的活动',arranged),
    !plans.length&&section('相关记录',notes),
    '请重新确认出发和返程日期、同行人数、预算、交通与开放时间。收藏不能证明已预订，旧订单也只适用于原日期。']);
}
