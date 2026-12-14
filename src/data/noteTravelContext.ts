import type {AgentTravelCard} from './agentTravelCards';
import type {RuntimeExecutionMeta} from './runtimeContracts';
import type {NoteExpansion} from './knowledgeNotes';
import type {Round,Session,Task} from './types';

export interface NoteTravelReplyFields {
  travelCards?:AgentTravelCard[];
  travelRequest?:string;
  travelContext?:string;
  travelRequestedAt?:string;
}
type Input=NonNullable<Task['inputs']>[number];
const travelTopic=/机票|機票|航班|航司|直飞|直飛|转机|轉機|經停|经停|旅游|旅行|游玩|遊玩|好玩|景点|景點|景区|景區|地标|地標|打卡|拍照|出片|观光|觀光|行程|路线|路線|线路|線路|驾车|駕車|怎么走|怎麼走|导航|導航|一日游|日遊|火车|高铁|地铁|公交|机场|機場|神社|itinerary|directions|sightseeing|flights?|airlines?|nonstop|sights|attractions|places to (?:see|visit)|route\b/iu;
const hasDate=/\b\d{4}-\d{1,2}-\d{1,2}\b|\d{1,2}\s*月\s*\d{1,2}|(?:下|本|这|這)?(?:周|週|星期|礼拜)[一二三四五六日天]|今天|明天|后天|後天|tomorrow|next (?:mon|tues|wednes|thurs|fri|satur|sun)day/i;
function noteInputText(input:Input) {
  return input.noteSource?.selection?.quote || input.text.replace(/^来自笔记《[^\n]*》\n/,'');
}

function flightContext(cards?:readonly AgentTravelCard[]):string[] {
  return (cards ?? []).filter(c=>c.kind==='flights').map(c=>[c.from && c.to && (c.from+' → '+c.to),c.date].filter(Boolean).join(' '));
}

export function noteExpansionTravelFields(expansion:NoteExpansion,expansions:readonly NoteExpansion[]=[]):NoteTravelReplyFields {
  const seen=new Set([expansion.id]);
  const parents:NoteExpansion[]=[];
  let parentId=expansion.parentAnswerId;
  while(parentId && !seen.has(parentId)) {
    const parent=expansions.find(row=>row.id===parentId);
    if(!parent || parent.discussionProjectId!==expansion.discussionProjectId)break;
    parents.push(parent);seen.add(parentId);parentId=parent.parentAnswerId;
  }
  const thread=[expansion,...parents];
  const dated=thread.find(r=>hasDate.test(r.question)) ?? thread.slice().reverse().find(r=>hasDate.test(r.selection.quote));
  const context=[expansion.selection.quote,...parents.slice(0,8).reverse().flatMap(r=>
    [r.question,...flightContext(r.travelCards),r.answer.slice(0,4000)])].join('\n');
  const anchor=dated || parents.at(-1) || expansion;
  return {travelCards:expansion.travelCards,travelRequest:expansion.question,travelRequestedAt:anchor.askedAt || anchor.at,travelContext:context};
}

/** Reconstruct the context as it was at this answer, from inputs actually carried by this run. */
export function noteTravelReplyFields(task:Task|undefined,session:Session,rt:RuntimeExecutionMeta,round:Round):NoteTravelReplyFields {
  const inputs=task?.inputs ?? [];
  if (!task || rt.purpose!=='execution' || rt.workItemId || session.linkedAsHistory) return {};
  const at=Date.parse(round.at);
  const owned=inputs.filter(i=>{
    if(Date.parse(i.at)>at) return false;
    if(rt.taskInputIds?.includes(i.id)) return true;
    const delivery=rt.controlDeliveries?.['input:'+i.id];
    return delivery?.status==='sent' && Date.parse(delivery.at)<=at &&
      (!i.annotationSource || i.annotationSource.sessionId===session.id && (!i.annotationSource.runId || i.annotationSource.runId===rt.runId));
  }).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const latest=owned.at(-1);
  const origin=owned.find(i=>i.noteSource);
  if(!latest || !origin)return {};
  const request=noteInputText(latest);
  const index=session.rounds.findIndex(r=>r.id===round.id);
  const start=Date.parse(rt.context?.capturedAt || rt.acceptedAt || session.startedAt || '');
  const earlier=session.rounds.slice(0,index<0?0:index).filter(r=>Number.isFinite(start) && Date.parse(r.at)>=start && Date.parse(r.at)<=at);
  const earlierInputs=owned.slice(0,-1);
  const context=[task.title,/^来自笔记《([^\n》]+)》/.exec(origin.text)?.[1],...earlierInputs.slice(-6).map(noteInputText),
    ...earlier.slice(-2).flatMap(r=>[...flightContext(r.travelCards),r.reply.slice(0,6000)])].filter(Boolean).join('\n');
  if (!round.travelCards?.length && !travelTopic.test([request,context,round.reply].join('\n'))) return {};
  const dateInput=owned.filter(i=>hasDate.test(noteInputText(i))).at(-1);
  return {travelRequest:request,travelContext:context,travelRequestedAt:(dateInput ?? origin).at,
    ...(round.travelCards?.length && {travelCards:round.travelCards})};
}

export function noteTravelFollowup(task:Task,session:Session,rt:RuntimeExecutionMeta,text:string,zone?:string) {
  const inputs=(task.inputs ?? []).filter(i=>rt.taskInputIds?.includes(i.id) || rt.controlDeliveries?.['input:'+i.id]?.status==='sent');
  if(!inputs.some(i=>i.noteSource))return '';
  const previous=session.rounds.at(-1);
  const prior=previous && noteTravelReplyFields(task,session,rt,previous);
  const requestedAt=new Date().toISOString();
  const guide=noteTravelCardInstructions([task.title,...inputs.map(i=>i.text),previous?.reply,text].join(' '),requestedAt,zone);
  if(!guide)return '';
  const original=inputs.find(i=>i.noteSource);
  const currentTurn=Date.parse(rt.context?.capturedAt || rt.acceptedAt || session.startedAt || '');
  const priorInRun=previous && Number.isFinite(currentTurn) && Date.parse(previous.at)>=currentTurn;
  const reference={original:original && {at:original.at,text:noteInputText(original).slice(0,3000)},
    previousRequest:priorInRun ? prior?.travelRequest?.slice(0,1500) : undefined,
    previousAnswer:priorInRun ? previous.reply.slice(0,4500) : undefined,
    previousSearch:priorInRun ? previous.travelCards?.filter(c=>c.kind==='flights').map(c=>({from:c.from,to:c.to,date:c.date,directOnly:c.directOnly})) : undefined};
  return guide+'\n同会话的历史查询资料（以本轮用户消息为准）\n'+JSON.stringify(reference);
}

const schema=[
  'flights: {"kind":"flights","from":"出发机场或城市","to":"到达机场或城市","date":"YYYY-MM-DD","returnDate":"YYYY-MM-DD","adults":1,"cabin":1,"directOnly":true,"sourceUrl":"来源网页","offers":[{"airline":"真实航司名","flightNumber":"航班号","departure":"当地 HH:mm","arrival":"当地 HH:mm","arrivalDayOffset":1,"durationMinutes":90,"stops":0,"via":"中转地点","price":150,"currency":"USD","priceBasis":"成人单程参考价","sourceUrl":"对应报价网页","airlineLogo":"公开图片地址"}]}，字段值仅示意。returnDate 仅用于往返，adults 仅在已知成人数为 1 至 9 时填写，cabin 仅在舱等已知时填 1 经济、2 超经、3 商务、4 头等。priceBasis 沿用来源口径。查机票时逐行读取指定日期的公开订票结果，列全符合筛选的在售航班和逐班价格来源，核对停飞和经停，填入已核实的三字机场码。每班独立核对，只查到航司时只填航司，价格日历的起价不绑定到具体候选。若选项含换乘或往返，按来源填写 segments（去程）、returnSegments（回程）和可选 returnDurationMinutes。每个航段含 from、to、airline、number、departure、arrival，时间为机场当地 YYYY-MM-DDTHH:mm。往返候选必须包含同一报价覆盖的两程，priceBasis 标明往返及人数口径；不同返程各自填成独立候选。directOnly 表示用户筛选，stops=0 仅在该候选确实直飞时填写。',
  'places: {"kind":"places","title":"标题","places":[{"name":"地点名称","description":"这处地点的玩法","address":"地址","placeId":"Google Place ID","sourceUrl":"来源网页","photoUrl":"该地点真实图片 URL","lat":0,"lon":0}]}。只列实际推荐的具体地点，未知坐标或图像字段省略。',
  'route: {"kind":"route","title":"路线名称","stops":[{"id":"a","label":"起点","region":"地区","landmark":"沿途地标"},{"id":"b","label":"终点"}],"legs":[{"from":"a","to":"b","mode":"walking","label":"实际线路名"}]}。按行程顺序列点，每相邻两点有一段，往返时每次访问用独立 id。交通方式只取 walking/rail/bus/taxi/driving/cycling/ferry/flight/transit。多条路线分别出卡。'
];

export function noteTravelCardInstructions(text:string,requestedAt?:string,zone?:string,alwaysSendContract=false) {
  if (!alwaysSendContract && !travelTopic.test(text)) return '';
  return [
    'QuanDeck 帮你记旅行回执：当本次回答提供航班候选、具体游玩点或行程路线，在正常回答及引用之后，追加一个 quandeck-travel Markdown 围栏。JSON 为 {"version":1,"cards":[...]}。根据用户意图填入对应卡片；“列出来”、筛选或继续上一轮时同样执行。同期有多种结果可出多种卡。无旅行结果或需要先澄清时只回答用户。需要查机票时，由你自行联网，独立查询用户提供的各个出发地。只给出发日时，可以按单程、1 位成人、经济舱先查，并说明假设。',
    '沿用同一对话仍适用的航线、出发日、人数和舱等；以最新要求筛选。保持各项的来源、币种、实际查询口径，未知字段省略。示例及历史报价不可充当最新查询。地点链接使用按真实地点与城市查询的 Google Maps，路线链接包含起终点及交通方式。',
    requestedAt && '本次请求时间 '+requestedAt+(zone?'，参考时区 '+zone:'')+'。请按提出日期要求的那轮消息解释相对日期并填入绝对日期。',
    ...schema
  ].filter(Boolean).join('\n');
}
