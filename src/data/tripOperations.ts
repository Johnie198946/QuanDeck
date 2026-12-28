import {sharedStopNote,sharedVisitAddress} from './tripEdits';
import {checkContext,type CheckFocus} from './tripRecheck';
import {clean,hasSecret} from './chat/privacy';
import {intentText} from './chat/channels';
import {mentionsTripDay,outsideTrip,sameTripRequest,priorEditorChange,tripCollection} from './tripContinuity';
import {initialVisitTime,suggestedStay,timeFix,previewTimes,visitChoices,nextOpenDay,timelineFor} from './tripTiming';
import {dayChoices,fixedReason,reviewDay,type TimeChoice} from './dayReflow';
import {clockLabel,clockMinutes,timeWindow,travelDay} from './travelTime';
import {placeItem,studioPlaces,type StudioResult,type StudioTurn} from './travelStudio';
import {newTripItem,type TripItem} from './tripPlan';
import type {KnowledgeNote} from './knowledgeNotes';

// The display channel is independent of what to do and what to look up.
// Day numbers in the Agent contract are one-based. IDs never come from it.
export type TripChange={kind:'adjust';target:string;day?:number;date?:string;start?:string;minutes?:number;shift?:number;add?:boolean};
export type TripOperation=TripChange|{kind:'review'|'transport';day?:number}|{kind:'facts'|'photos';day?:number;placeOnly?:true;focus?:CheckFocus}|
  {kind:'option';source:string;index:number;day?:number};
export const operationNames={adjust:'调整时段',review:'核对现有行程',transport:'核查交通',facts:'核查旅行资料',photos:'补查实景',option:'预填所选方案'};
export type TimeDraft=Pick<TimeChoice,'start'|'minutes'|'insertBefore'>;
export type TimeProposal={item:TripItem;day:number;choices:TimeChoice[];answer:string};
const compact=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/\s/g,'');
const safe=(s?:string)=>s&&!hasSecret(s)&&!/@|https?:|(?:\d[- ]?){7}/iu.test(s)?clean(s).replace(/\s+/g,' ').slice(0,90):'';

// Preserve explicit history, project, flight, writing and research requests.
// Only use this predicate to keep a scoped change out of whole-trip generation.
// A semantic pass still resolves the subject, operation and time.
export function singleStopRequest(text:string){
  const q=intentText(text);
  if(/(?:生成|制定|拟定|规划|编排).{0,12}(?:行程|日程|旅行计划|旅游计划)/u.test(q))return false;
  if(outsideTrip(q)||hasSecret(text)||/(?:查|搜|订|预订|购买).{0,10}(?:机票|航班)|行程单|旅行手册|报告|汇报|翻译|改写|整[份个趟]|重新生成|逐日|每天|所有地点/u.test(q))return false;
  // A request to arrange an entire day or a collection is still a plan.
  // “合理一点” is not a clock reading.
  const specific=/(?:\d{1,2}:\d\d|[二三四五六七八九十两\d]+点|[上下]午一点|一点半|[半\d一二三四五六七八九十两]+(?:分钟|小时)|午饭|午餐|早餐|晚餐|晚饭|一站)/u.test(q);
  if(!specific&&(tripCollection(q)||/行程|日程|路线|安排第.{1,3}天/u.test(q)))return false;
  return (specific||/第[一二三四五六七八九十两\d]+天/u.test(q))
    &&/(?:挪|移到|调整|改到|改为|改成|提前|推迟|延后|延长|缩短|加到|加进|加入|加一站|插入|安排|填入|排到|放到|排进)/u.test(q)
    &&!/(?:想去|收藏|这些).{0,18}(?:全部|都|一起).{0,6}安排/u.test(q);
}

// The old contract mixed alternatives into the checklist and did not bind
// its legs to any alternative. Extract labels for selection only. Never turn
// times found in prose into commands or assign a shared leg to every option.
export function writtenOptions(turn:StudioTurn){
  const s=turn.result?.shape;
  if(turn.mode!=='consult'||!s||turn.result?.alternatives?.length||turn.operation?.kind==='option'||turn.bookingFor||
    turn.dismissed||turn.error||turn.stopped||turn.workspace||turn.work||turn.reference||turn.direct||turn.channel)return [];
  const choices=new Map<string,{label:string;text:string;original:string}>();
  for(const text of [...s.check,...s.answer.split('\n')]){
    const m=text.trim().match(/^(?:[-*]\s+)?(?:\*\*)?(方案\s*[A-Z一二三四五六七八九\d])(?:\*\*)?[｜|:：、.．\s·・—-]+(.{2,650})$/iu);
    if(!m||hasSecret(text))continue;
    const label=m[1].replace(/\s/g,'').toUpperCase();
    if(!choices.has(label))choices.set(label,{label,text:m[2].trim(),original:text});
  }
  return [...choices.values()].slice(0,6);
}

export function optionRequest(note:KnowledgeNote,turn:StudioTurn,index:number){
  const option=writtenOptions(turn)[index],plan=note.projectTripPlan;
  if(!option||!note.studio||!plan?.days.length||!sameTripRequest(note.studio,turn)||turn.result?.noteId!==note.id||
    turn.result?.requestId!==turn.id||turn.basedOnPlan!==undefined&&turn.basedOnPlan!==plan.revision)return;
  const before=priorEditorChange(turn);
  const day=before?dayIndex(note,before):turn.operation?.day?turn.operation.day-1:undefined;
  if(day!==undefined&&!plan.days[day])return;
  return {kind:'option' as const,source:turn.id,index,...day!==undefined&&{day:day+1}};
}

function selectedOption(note:KnowledgeNote,op:Extract<TripOperation,{kind:'option'}>){
  const source=note.studio?.turns.find(t=>t.id===op.source);
  const original=source&&optionRequest(note,source,op.index);
  if(!source||!original||original.day!==op.day)throw Error('方案或行程已变化，请按当前行程重新核对。');
  const {label,text}=writtenOptions(source)[op.index],s=source.result!.shape;
  const places=s.places.slice(0,12).map(p=>[...new Set([safe(p[1]),safe(p[6]),safe(p[2]),safe(p[3])])].filter(Boolean).join(' '));
  const goal=priorEditorChange(source);
  const common=s.check.filter(v=>/^(?:(?:各|两|三|四|上述|所有|以上)(?:套|种|个)?(?:方案|案)|都|共同)/.test(v)&&
    !/方案\s*[A-Z一二三四五六七八九\d]/iu.test(v)&&!hasSecret(v)).slice(0,3);
  const legs=s.legs.filter(l=>compact(l[3]).match(/^方案[a-z一二三四五六七八九\d](?![a-z\d])/u)?.[0]===compact(label))
    .slice(0,10).map(l=>[l[0],l[1],l[2],safe(l[4]),safe(l[5])].filter(Boolean).join(' '));
  return [goal&&'原目标 '+safe(goal.target)+' '+goal.start, '已选择 '+label+' '+text,...common,...legs,
    places.length&&'原回复中的地点，仅供按所选方案匹配名称',...places].filter(Boolean).join('\n');
}

function dayIndex(note:KnowledgeNote,op:TripOperation){
  const plan=note.projectTripPlan;
  if(op.kind==='adjust'&&op.date){
    const index=plan?.days.findIndex((_,i)=>travelDay(plan.schedule?.startDate,i)===op.date)??-1;
    return op.day!==undefined&&op.day!==index+1?-1:index;
  }
  return op.day===undefined?undefined:op.day-1;
}

export function changeProposal(note:KnowledgeNote,change:TripChange,question?:string):TimeProposal|{answer:string;choices?:never;item?:never;day?:never}{
  const plan=note.projectTripPlan,studio=note.studio;
  if(!plan||!studio||!plan.days.length)return {answer:'请先在行程里选好日期。'};
  const name=compact(change.target);
  if(!name||hasSecret(name))return {answer:'请告诉我要调整的那一站的名称。'};
  const index=dayIndex(note,change);
  if(index!==undefined&&!plan.days[index])return {answer:'这一天不在当前行程里，请确认日期。'};
  const places=studioPlaces(studio);
  const labels=(v:string)=>compact(v).replace(/^(?:参观|游览|逛|游玩|前往|品尝|到访|打卡)/u,'');
  const matches=(s?:string)=>!!s&&(compact(s)===name||labels(s)===labels(name));
  const points=places.filter(p=>matches(p.name)||matches(p.local));
  const rows=plan.days.flatMap((d,day)=>d.items.filter(t=>matches(t.title)||matches(t.journey?.to)&&t.journey?.mode==='visit'||
    t.journey?.mode==='visit'&&points.some(p=>p.key===t.journey?.placeKey)).map(item=>({item,day})));
  const onDay=rows.filter(r=>r.day===index);
  const options=onDay.length?onDay:rows;
  if(options.length>1&&!change.add||change.add&&onDay.length)return {answer:'当前行程里有同名安排。请在行程里选择具体那一站。'};
  const existing=change.add?undefined:options[0];
  const day=index??existing?.day??(plan.days.length===1?0:undefined);
  if(day===undefined)return {answer:'想把「'+change.target+'」排在哪一天？'};
  if(!existing&&points.length>1)return {answer:'找到多个同名地点，请从想去清单选择具体地点。'};
  if(!existing&&!points.length&&!change.add)return {answer:'行程和已选地点里找不到「'+change.target+'」。要新增一站，请说明日期和时间。'};
  if(!existing&&!points.length&&question!==undefined&&!compact(question).includes(name))
    return {answer:'请提供要新增的具体地点名称，再为你预填时间。'};
  const item=existing?.item??(points.length?placeItem(points[0]):newTripItem(change.target));
  const reason=fixedReason(item);
  if(reason)return {answer:'「'+item.title+'」'+(reason==='固定班次'?'是':'')+reason+'，已保留原安排。请先在行程中核对。'};
  const prior=item.visitTime;
  if(change.shift!==undefined&&!prior)return {answer:'这项还没有开始时间。请告诉我希望几点开始。'};
  const date=travelDay(plan.schedule?.startDate,day);
  const timing=!item.reviewAddress&&item.journey?.mode==='visit'?
    places.find(p=>p.key===item.journey?.placeKey)?.profile.timing:undefined;
  const minutes=change.minutes??prior?.minutes??suggestedStay(timing)??60;
  const start=change.start??(prior?clockLabel(clockMinutes(prior.start)+(change.shift??0)):
    timing&&change.add?initialVisitTime(plan.days[day],item,minutes,timing,date,undefined,places):'');
  if(!start)return {answer:'「'+item.title+'」希望几点开始？'};
  if(!Number.isFinite(clockMinutes(start))||!Number.isInteger(minutes)||minutes<=0||clockMinutes(start)+minutes>=1440)
    return {answer:'这个时段超出了当天，请核对开始时间和停留时长。'};
  if(existing?.day===day&&prior?.start===start&&prior.minutes===minutes)return {answer:'「'+item.title+'」已经在 '+timeWindow(item)+'，无需重复填写。'};
  const check=reviewDay(plan,item,day,start,minutes);
  const choices=visitChoices(dayChoices(plan,item,day,start,minutes),timing,date,{day:plan.days[day],item,places});
  const {main,message}=previewTimes(plan.days[day],item,start,minutes,check,places,date,plan.days[day+1],plan.days[day-1]);
  if(!choices.length&&timing){
    const fix=timeFix(plan,item,day,date,start,minutes,timing,check,main,places);
    if(fix)choices.push({...fix,shifts:[]});
  }
  const when=date||'第 '+(day+1)+' 天';
  const other=!choices.length&&!check.issues.length&&nextOpenDay(plan,item,day,plan.days.length,date,minutes,timing,main);
  if(other){
    const {day:target,...slot}=other;
    return {item,day:target,choices:[{...slot,shifts:[]}],
      answer:[when+' · '+item.title,message,'可以预览第 '+(target+1)+' 天 '+slot.start+'。住宿和次日交通还需核对，保存后才会改动。'].join('\n')};
  }
  const answer=[when+' · '+item.title,message,choices.length?'选择时段可预览调整，保存后才会改动行程。':'没有找到能保留原有约束的时段。可以换一天或修改停留时长。'].filter(Boolean).join('\n');
  return {item,day,choices,answer};
}

export function currentOperation(note:KnowledgeNote,turn:StudioTurn){
  return !!turn.operation&&!!note.studio&&sameTripRequest(note.studio,turn)&&turn.basedOnPlan===(note.projectTripPlan?.revision??0);
}

export function choiceSummary(choice:TimeChoice){
  const {start,minutes,shifts}=choice;
  return {time:start+'–'+clockLabel(clockMinutes(start)+minutes),effect:!shifts.length?'其他安排不变':
    shifts.length===1?shifts[0].title+' 改至 '+shifts[0].to+'–'+shifts[0].end:'顺延 '+shifts.length+' 项，第一项为'+shifts[0].title};
}

// The selector already parsed the change. The app can check every row and
// prepare the editor without asking a second model to regenerate the plan.
export function changeReceipt(note:KnowledgeNote,turn:StudioTurn,stats:StudioResult['stats'],raw=''):StudioResult{
  if(!currentOperation(note,turn)||turn.operation?.kind!=='adjust')throw Error('行程已变化，请在当前行程重新调整。');
  const {answer}=changeProposal(note,turn.operation,turn.question);
  return {mode:'consult',requestId:turn.id,noteId:note.id,revision:note.revision,sourceIds:[note.id+'@'+note.revision],
    stats,raw,at:new Date().toISOString(),shape:{answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}};
}

// Front end and trusted desktop admission use this same projection. Never
// send old prompts, booking details, attachment contents or the whole project.
export function operationContext(note:KnowledgeNote,turn:StudioTurn){
  if(!turn.interpret?.itinerary||!singleStopRequest(turn.question))return;
  const plan=note.projectTripPlan;
  const days=plan?.days.flatMap((_,index)=>mentionsTripDay(turn.question,index,travelDay(plan.schedule?.startDate,index))?[index+1]:[])??[];
  return tripOperationContext(note,{...turn,operation:{kind:'review',...days.length===1&&{day:days[0]}}}).slice(0,2400);
}
export function tripOperationContext(note:KnowledgeNote,turn:StudioTurn){
  const op=turn.operation,plan=note.projectTripPlan;
  if(!op||!currentOperation(note,turn))throw Error('行程或旅行条件已变化，请按最新安排重试。');
  const focus=dayIndex(note,op);
  if(focus!==undefined&&plan?.days.length&&!plan.days[focus])throw Error('请确认要核对的行程日期。');
  const trip=note.studio?.trip;
  if((op.kind==='facts'||op.kind==='photos')&&op.placeOnly){
    const destination=[safe(trip?.destination),plan?.schedule?.startDate||safe(trip?.when),plan?.days.length&&plan.days.length+' 天'].filter(Boolean).join(' · ');
    return op.kind==='facts'&&op.focus?[destination,checkContext(note,op.focus)].filter(Boolean).join('\n'):destination;
  }
  const places=op.kind==='review'&&note.studio?studioPlaces(note.studio):[];
  const rows=(plan?.days??[]).flatMap((d,i)=>{
    if(focus!==undefined&&focus!==i)return [];
    // Only facts derived from this day's already shareable fields. Never
    // bring a private booking description or another day into a review.
    const date=travelDay(plan?.schedule?.startDate,i);
    const checks=op.kind==='review'?timelineFor(d.items.map(t=>({...t,title:safe(t.title),body:'',
      travelerNote:sharedStopNote(t)})),places,date).alerts
      .filter(a=>['access','deadline','connect','closed','cutoff','early','close','last','notice','departure'].includes(a.code))
      .slice(0,4).map(a=>safe(a.text)).filter(Boolean):[];
    return [['第 '+(i+1)+' 天',date,safe(d.title)].filter(Boolean).join(' '),
      ...d.items.map((it,n)=>['#'+(n+1),timeWindow(it),safe(it.title),it.userEdited&&'手动安排',fixedReason(it),it.journey?.mode,
        it.journey?.mode!=='visit'&&it.journey&&[safe(it.journey.from),safe(it.journey.to)].filter(Boolean).join('→'),
        op.kind==='review'&&sharedVisitAddress(it,note.studio,turn.question),
        it.reviewTime&&'时间待核',(op.kind==='review'||op.kind==='option'||op.kind==='adjust')&&sharedStopNote(it)].filter(Boolean).join(' ')),
      ...checks.map(line=>'用时参考（需复核） '+line)];
  });
  const info=[safe(trip?.destination),safe(trip?.companions)].filter(Boolean).join(' · ');
  const text=[info,op.kind==='option'&&selectedOption(note,op),...rows].filter(Boolean).join('\n');
  return text.length<=11800?text:text.slice(0,11800)+'\n行程过长，仅提供前段。未列出的日期需另行指定。';
}
