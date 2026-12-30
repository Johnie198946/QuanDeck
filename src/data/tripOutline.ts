import {hasSecret,isLocalOnly} from './chat/privacy';
import {tripBrief} from './tripBrief';
import {activeTripSeed,activeTripFields,outsideTrip,sameTripRequest,tripStatements} from './tripContinuity';
import {resultPlaces,type Studio,type StudioTurn} from './travelStudio';
import {outlineDayText,outlineVisits} from './tripVisitWindows';
import {missingTripCards} from './tripPlaceScope';
import {travelDay} from './travelTime';
import type {TripPlan} from './tripPlan';

// Only the main process reads this scope, from the committed turn. Free text
// stays local. The catalogue transport accepts fixed public topic hashes only.
export function outlineScope(s:Studio,t:StudioTurn,plan?:TripPlan){
  if(s.kind!=='travel'||s.turns.at(-1)!==t||!sameTripRequest(s,t)||t.stopped||t.dismissed||t.result||
     !t.dialogue&&t.mode!=='plan'||t.reference||t.bookingFor||t.workspace||t.media||t.originalId||
     t.operation||t.work||t.channel||t.expansion||s.activePlanId||plan?.days.some(d=>d.items.length)||
     s.fromExisting&&!s.trip||s.work?.refs?.length||s.clips?.length||s.collected?.length)return;
  const q=t.question;
  if(!q||q.length>640||outsideTrip(q)||hasSecret(q)||isLocalOnly(q)||
     /酒店订单|机票|航班|签证|票价|班次|预订|预算|多少钱|天气预报|时刻表|开放时间|交通方式|翻译|取消|不要排|先不排|别排|只问|暂不安排|换一批|再推荐/.test(q))return;
  const brief=tripBrief(s,plan,t);
  const seed=s.fromExisting?activeTripFields(s)&&s.trip?.destination:activeTripSeed(s);
  const statements=[...new Set([seed,...tripStatements(s).slice(-8),q].filter((a):a is string=>!!a))];
  if(statements.some(a=>hasSecret(a)||isLocalOnly(a)||outsideTrip(a)||
    /[@#\\]|https?:|电话|姓名|住宅|家庭住址|私人|隐私|客户|联系人|地址|办公室|公司|护照|账号|订单|密码|小区|公寓|住处|工作地/.test(a)))return;
  const days=brief.days;
  if(!days){
    // An idea can precede a date. Only a plain first travel message is eligible.
    if(t.mode!=='ideas'||!t.dialogue||s.turns.length!==1||s.fromExisting||s.trip?.days||
      /不要|别去|不想|不去|只去|避开|查一下|帮我查|核实|联网|搜索|比较|为什么|怎么|哪里|哪些|吗|[？?]/u.test(q))return;
    return {statements:[q],discovery:true};
  }
  if(days>21||days<1)return;
  if(t.mode!=='plan'&&!/天|几日|日游|行程|安排|旅行|短暂|观光|少留|多留|待多久|玩|过夜|温泉|泡汤|雪|出发|往返|赏|想去|游览|度假|过年|春节|更喜欢|为主|主要|风景|trip|days?\b/i.test(q))return;
  return {days,statements,area:activeTripFields(s)?s.trip?.destination:undefined};
}

export type TripOutline={days:{area:string;label:string;ids:string[]}[];local?:boolean};

// The suggestion is a read-only projection of one turn. Resolve place IDs
// inside that receipt, never against a different turn with matching IDs.
export function currentOutline(s:Studio){
  // Browsing places alone cannot change or accept the draft.
  const turn=[...s.turns].reverse().find(t=>!((t.result??t.candidates)?.catalog?.search&&(t.result??t.candidates)?.requestId===t.id&&
    !t.stopped&&!t.dismissed&&sameTripRequest(s,t)));
  if(!turn||turn.dismissed||turn.stopped||!sameTripRequest(s,turn)||s.activePlanId)return;
  // A provisional preview must not survive a failed whole-route review.
  // Its individual places stay available through the original receipt.
  if(turn.result?.review?.left?.some(q=>q.kind==='backtrack'))return;
  const result=turn.result?.catalog?.outline?turn.result:turn.outline;
  const outline=result?.catalog?.outline;
  if(!result||!outline||result.requestId!==turn.id||!Array.isArray(outline.days)||!outline.days.length||
    outline.days.length>21||outline.days.length!==tripBrief(s).days)return;
  const places=resultPlaces(result);
  const days=outline.days.map((day,i)=>({...day,hint:outlineDayText(result.shape.answer,i+1),
    places:day.ids.flatMap(id=>places.filter(p=>p.profile.id===id))}));
  if(days.some(d=>d.places.length!==d.ids.length)||!places.length)return;
  return {id:turn.id,days,places,summary:result.shape.answer,local:outline.local,agent:!!result.stats?.length};
}

// A suggestion is available in the conversation and on the map until adopted.
// The chat can still link to individual visits after a manual change.
export function unappliedOutline(s:Studio,plan?:TripPlan){
  if(plan?.days.some(d=>d.items.length||d.title?.trim()||d.routeCard))return;
  const route=currentOutline(s);
  if(!plan||plan.days.length===route?.days.length)return route;
}

// On an explicit add, copy the verified points and covers the traveller saw
// into the new visits. The saved reply stays untouched. Never use a view
// built from a different note, an edited response or a superseded request.
export function outlineWithCards(current:Studio,saved:Studio|undefined,view:Studio){
  if(!saved||saved===view)return current;
  const shown=view.turns.at(-1)?.result;
  const base=saved.turns.at(-1)?.result;
  if(!shown||!base||shown===base||base.noteId!==shown.noteId||base.requestId!==shown.requestId||
     base.revision!==shown.revision||base.shape.answer!==shown.shape.answer)return current;
  const turn=current.turns.at(-1);
  if(!turn||missingTripCards(current,base.noteId)?.result!==turn.result||
     JSON.stringify(turn.result)!==JSON.stringify(base))return current;
  const identity=(rows:typeof base.shape.places)=>JSON.stringify(rows.map(([id,name,region,kind,summary,,local])=>
    [id,name,region,kind,summary,local]));
  if(identity(shown.shape.places)!==identity(base.shape.places))return current;
  const result={...base,shape:shown.shape,ground:shown.ground};
  return {...current,turns:current.turns.map(t=>t===turn?{...t,result}:t)};
}

export function applyOutline(plan:TripPlan,s:Studio,id:string){
  const route=unappliedOutline(s,plan);
  if(!route||route.id!==id)throw Error('行程或条件已有变化，请先查看最新安排。');
  for(const [index,day] of route.days.entries()){
    plan.days[index].title=day.label;
    plan.days[index].items=outlineVisits(day.places,travelDay(plan.schedule?.startDate,index),day.hint);
  }
}

// The first manual stop must not strand the rest of an unapplied route.
// A day with any user or guide content is always left intact.
export function remainingOutline(s:Studio,plan?:TripPlan){
  if(!plan||!plan.days.some(d=>d.items.length)||s.activePlanId||s.planning||
    plan.days.some(d=>d.title?.trim()||d.routeCard))return;
  const route=currentOutline(s);
  if(!route||plan.days.length!==route.days.length)return;
  const visits=plan.days.flatMap(d=>d.items.filter(t=>t.journey?.mode==='visit'));
  const rows=route.days.flatMap((d,i)=>{
    const day=plan.days[i];
    if(day.items.length||day.advice||day.allowance)return [];
    const places=d.places.filter(p=>!visits.some(t=>t.journey?.placeKey===p.key||
      p.point.openSource&&p.point.openSource===t.map?.from.openSource));
    if(d.places.length&&!places.length)return [];
    return [{i,places,hint:d.hint,title:places.length===d.places.length?d.label:d.area+' · '+places[0].name}];
  });
  return rows.length?{id:route.id,rows}:undefined;
}

export function fillOutline(plan:TripPlan,s:Studio,id:string){
  const rest=remainingOutline(s,plan);
  if(!rest||rest.id!==id)throw Error('行程或条件已有变化，请先查看最新安排。');
  for(const row of rest.rows){
    const day=plan.days[row.i];
    day.title=row.title;
    day.items=outlineVisits(row.places,travelDay(plan.schedule?.startDate,row.i),row.hint);
  }
}
