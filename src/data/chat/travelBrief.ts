import type {Citation,Reading} from './catalog';
import {citation,distinct,insight,label,paragraphs,plain,section,short} from './evidenceText';
import {chatTripBrief} from './travel';
import {historySubject} from './query';
import {planOverlaps,planSelection} from './itineraryEvidence';

function candidateRoute(rows:Citation[],selection:ReturnType<typeof planSelection>,days?:number){
  const {choices,planned,plan,area,sources,uncertain}=selection;
  const grouped=new Map<string,Citation[]>(),cite=citation(rows);
  for(const r of choices){
    const key=area(r);
    grouped.set(key,[...grouped.get(key)||[],r]);
  }
  const visits=planned.filter(r=>!plan||r.note===plan.note);
  const groups=[...grouped].sort(([a],[b])=>Number(visits.some(r=>area(r)===b))-Number(visits.some(r=>area(r)===a))).slice(0,4);
  const lines:string[]=[];
  const tight=visits.find(r=>r.visit!.gap!==undefined);
  if(tight){
    const next=visits.find(r=>r.visit!.day===tight.visit!.day&&r.visit!.start&&r.visit!.start>(tight.visit!.start||''));
    lines.push('先核对第 '+tight.visit!.day+' 天的抵达和入场时间。若无法衔接，保留「'+label(tight)+'」，把'+
      (next?'「'+label(next)+'」':'下一站')+'移到下午或另一天，预留出入口和排队时间。 '+cite(tight,next));
  }
  for(const [name,places] of groups){
    const same=visits.find(r=>name&&area(r)===name);
    const coast=places.some(p=>/海况|乘船|出海|渡轮|海岛/.test(p.excerpt));
    const choice=coast?'先查往返交通和船班，需乘船的活动分天安排，另备不出海的方案。':
      same?'优先放在另一个空白日，避免挤进第 '+same.visit!.day+' 天。':'确认开放时间和住宿地往返耗时后再选。';
    const picks=places.slice(0,3).map(p=>label(p,46)+(uncertain(p)?'（入口待核对）':'')+' '+cite(...sources(p))).join('、');
    const prefix=name?plain(name):'候选地点';
    lines.push(prefix+'可选 '+picks+'。'+choice+(same?' '+cite(same):''));
  }
  if(groups.length>1)lines.push((days&&days<=groups.length+1?'天数有限，选一个区域即可。':'可只选一地慢游。')+
    '如要跨区，先确认交通，再把转场日和返程前一晚留空。');
  return lines;
}

/** Plans, bookings and wish lists have distinct meanings even when all three name the same place. */
export function travelBrief({matches:rows,query,summary}:Reading){
  const cite=citation(rows);
  const days=rows.filter(r=>r.status==='原行程');
  const next=historySubject(query.text)!==query.text?chatTripBrief(query.text):undefined;
  const destination=next?.destination&&!/一些|几个|新的|参考|建议|推荐|以前|出行条件|需要|候选/.test(next.destination)?plain(next.destination):'';
  const selection=planSelection(rows,destination);
  const {plan,place,linked,selected,old,planned,choices,plans,saved,sources,uncertain}=selection;
  const length=next?.days||plan?.itinerary?.days;
  const summaryOf=(r:Citation)=>label(r)+' · '+insight(r,128)+' '+cite(r);
  const overlaps=planOverlaps(plans).slice(0,5).map(({first,second,span})=>
    '「'+label(first)+'」与「'+label(second)+'」在 '+span+' 日期重叠。请核对采用哪份安排，避免重复排入。 '+cite(first,second));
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
  const route=candidateRoute(rows,selection,length);
  const conflicts=distinct(selected.filter(uncertain),r=>r.venueGroup||r.id).map(r=>{
    const aliases=sources(r);
    return aliases.map(p=>label(p)).join(' 与 ')+' 当地名称相同，但地址未能对应。暂按一站备选，核对入口后再排。 '+cite(...aliases);
  });
  const placed=planned.map(r=>{
    const v=r.visit!;
    const gap=v.gap===undefined?'':v.gap<0?'。和下一项重叠 '+(-v.gap)+' 分钟，请核对时段':
      '。到下一项只留 '+v.gap+' 分钟，请核对转场时间';
    const owner=linked.find(p=>p.note===r.note);
    return (owner&&owner!==plan?'「'+label(owner)+'」':'')+'第 '+v.day+' 天 '+(v.start||'时间待定')+' · '+label(r)+(v.minutes?'（'+v.minutes+' 分钟）':'')+
      (v.booked?'，已标记预订':'')+gap+' '+cite(r,owner);
  });
  const proposal=route.length?route:[
    '先确定抵达和返程时段，中间按住宿区域选点。每天先排一个主要活动和一个可取消的备选。'+
      (old.length?' 可对照「'+label(old[0])+'」的安排。 '+cite(old[0]):''),
  ];
  const intro=plan?summaryOf(plan)+(plan.itinerary?.filled===0?' 这份计划还没有排入每日行程。':''):'';
  const draft='新行程建议'+(place?' · '+short(place,32):'')+(length?'（'+(next?.days?'按本次':'暂沿用原计划的 ')+length+' 天）':'');
  const suggest=/参考|下次|下回|推荐|规划|建议|再去|新行程|安排一下|借鉴/.test(query.text);
  return paragraphs([summary,intro,section('同一目的地的其他计划 · 分开核对日期',linked.filter(r=>r!==plan).map(summaryOf)),
    linked.length>1&&'各版的同行人、日期和预订状态分开计算。请以本次确认的条件为准。',
    section('日期重叠，需分开核对',overlaps),section('已排入原计划的收藏点',placed),choices.length>0&&'想去清单（候选） · '+choices.slice(0,8).map(r=>label(r)+' '+cite(...sources(r))).join('、'),
    section('同名地点需要核对',conflicts),
    suggest&&section(draft,proposal),suggest&&section('以前的安排能借鉴什么',pointers),
    section('其他想去地点',other),section('原计划 · 不代表实际到访',evidence),section('原来排入的活动',arranged),
    !plans.length&&section('相关记录',notes),
    '请重新确认出发和返程日期、同行人数、预算、交通与开放时间。收藏不能证明已预订，旧订单也只适用于原日期。']);
}
