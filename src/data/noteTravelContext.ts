import {isStayList,stayContract,stayTopic} from './maps/stayInfo';
import {flightBrowserInstructions,tripFlightInstructions} from './publicResearch';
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
// Short follow-ups such as “坐什么车” have no city names and may have no travel nouns.
const wayfinding=/接[驳駁]|转乘|轉乘|[換换]乘|[轉转]车|步行|走路|走几分|走多久|走多[远遠]|少走[点點路]|怎[么麼](?:样|樣)?(?:去|走|到|抵达|抵達|出行|乘|坐|搭)|如何(?:去|走|前往|抵达|抵達|出行|乘|搭)|(?:坐|乘|搭)(?:哪|什[么麼]|几|幾).{0,6}(?:路|线|線|[车車]|巴士|地[铁鐵])|交通(?:方式|工具|路[线線]|[转轉]乘|衔接)|公共交通|[电電]車|电车|公交|地[铁鐵]|大巴|巴士|站[台臺]|[车車]站|[导導]航|[驾駕][车車]|how (?:do (?:i|we)|to) get|walk(?:ing)? (?:from|to|time|distance)|on foot|directions|public transport|which (?:bus|train|line)/iu;
const placeRequest=/推荐去|建议去|值得去|去哪里|去哪儿|去哪玩|去哪吃|在哪里吃|吃什么|餐厅|美食|咖啡|游玩|景点|地标|打卡|景区|观光|sightseeing|attractions?|restaurants?|places to (?:visit|eat)/iu;
const travelTopic=/接驳|接駁|接机|住哪|住在|住宿|旅馆|酒店|温泉|民宿|hotel|transfer|机票|機票|航班|飞机|飛機|航司|直飞|直飛|转机|轉機|經停|经停|旅游|旅行|游玩|遊玩|好玩|景点|景點|景区|景區|地标|地標|打卡|拍照|出片|观光|觀光|行程|路线|路線|线路|線路|驾车|駕車|怎么走|怎麼走|导航|導航|一日游|日遊|火车|高铁|地铁|公交|机场|機場|神社|itinerary|directions|sightseeing|flights?|airlines?|nonstop|sights|attractions|places to (?:see|visit)|route\b/iu;
function flightTopic(text:string){
  return /机票|機票|航班|飞机|飛機|直[飞飛]|航司|航空公司|flights?|airfare|airlines?|nonstop/i.test(text) ||
    /(?:航空|快运|快運|\b[A-Z][A-Z0-9][ -]?\d{2,4}\b)/i.test(text) && /票[价價]|查[价價]|价格|[報报][价價]|比[价價]|多少钱|查一下|起[飞飛]|返程|回程|price|fare/i.test(text);
}
const hasDate=/\b\d{4}-\d{1,2}-\d{1,2}\b|\d{1,2}\s*月\s*\d{1,2}|(?:下|本|这|這)?(?:周|週|星期|礼拜)[一二三四五六日天]|今天|明天|后天|後天|tomorrow|next (?:mon|tues|wednes|thurs|fri|satur|sun)day/i;
function noteInputText(input:Input) {
  return input.noteSource?.selection?.quote || input.text.replace(/^来自笔记《[^\n]*》\n/,'');
}

function flightContext(cards?:readonly AgentTravelCard[]):string[] {
  return (cards ?? []).filter(c=>c.kind==='flights').map(c=>[c.from && c.to && (c.from+' → '+c.to),c.date,c.returnDate].filter(Boolean).join(' '));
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
  if (!round.travelCards?.length && !travelTopic.test([request,context,round.reply].join('\n')) && !flightTopic(request) && !wayfinding.test(request)) return {};
  const dateInput=owned.filter(i=>hasDate.test(noteInputText(i))).at(-1);
  return {travelRequest:request,travelContext:context,travelRequestedAt:(dateInput ?? origin).at,
    ...(round.travelCards?.length && {travelCards:round.travelCards})};
}

// A short follow-up may refer to a property only by its ordinal. Keep the
// original order and scope. Do not resend photographs or old rates as facts.
export function noteStayHistory(cards?:readonly AgentTravelCard[]) {
  const stays=cards?.flatMap(c=>c?.kind==='places' && Array.isArray(c.places) && c.places.every(p=>p && typeof p.name==='string') && isStayList(c)
    ? c.places.slice(0,8).map(({name,address,sourceUrl})=>({name,address,sourceUrl})) : []).slice(0,8);
  return stays?.length?stays:undefined;
}

export function noteTravelFollowup(task:Task,session:Session,rt:RuntimeExecutionMeta,text:string,zone?:string) {
  const inputs=(task.inputs ?? []).filter(i=>rt.taskInputIds?.includes(i.id) || rt.controlDeliveries?.['input:'+i.id]?.status==='sent');
  if(!inputs.some(i=>i.noteSource))return '';
  const previous=session.rounds.at(-1);
  const prior=previous && noteTravelReplyFields(task,session,rt,previous);
  const requestedAt=new Date().toISOString();
  const currentTurn=Date.parse(rt.context?.capturedAt || rt.acceptedAt || session.startedAt || '');
  const priorInRun=previous && Number.isFinite(currentTurn) && Date.parse(previous.at)>=currentTurn;
  const stays=priorInRun ? noteStayHistory(previous.travelCards) : undefined;
  const guide=noteDispatchGuide([task.title,...inputs.map(i=>i.text),priorInRun?previous.reply:'',stays?.length?'住宿':'',text].join(' '),requestedAt,zone);
  if(!guide)return '';
  const original=inputs.find(i=>i.noteSource);
  const reference={original:original && {at:original.at,text:noteInputText(original).slice(0,3000)},
    previousRequest:priorInRun ? prior?.travelRequest?.slice(0,1500) : undefined,
    previousAnswer:priorInRun ? previous.reply.slice(0,4500) : undefined,
    previousStays:stays,
    previousRoutes:priorInRun ? previous.travelCards?.filter(c=>c.kind==='route').slice(0,4).map(c=>({
      title:c.title,stops:c.stops.slice(0,12).map(s=>s.label),legs:c.legs.slice(0,11).map(({mode,label,minutes})=>({mode,label,minutes})),
    })) : undefined,
    previousSearch:priorInRun ? previous.travelCards?.filter(c=>c.kind==='flights').map(c=>({from:c.from,to:c.to,date:c.date,returnDate:c.returnDate,adults:c.adults,cabin:c.cabin,directOnly:c.directOnly})) : undefined};
  return guide+'\n同会话的历史查询资料（以本轮用户消息为准）\n'+JSON.stringify(reference);
}

const flightChoices='展示范围以用户本轮条件为准。按出发日期和航线分卡，列出当天各程查到的全部班次，含暂无报价的班次。往返查询时，去程和返程都要逐班列入卡片，不能只在正文中列出返程。不同航班号、时刻或返程分别保留。只有单段时按该段的实际方向和出发日分别列入 segments，省略 returnDate，不拼成往返价。时刻表中的每一班也要列入 offers，报价附对应 sourceUrl 和 checkedAt。网页上该方案有金额但未核实总价时，用独立的 referenceFare 对象填 price 数字、currency 币种代码、priceBasis 每人或网页展示价等口径、sourceUrl 公开原页，不填顶层 price。正文注明覆盖范围和缺失的航线；提到特定航司时说明该航司的匹配情况。';
export const flightCardSchema = (tripOnly=false)=>(tripOnly?tripFlightInstructions:flightBrowserInstructions)+'\nflights: {"kind":"flights","from":"出发机场或城市","to":"到达机场或城市","date":"YYYY-MM-DD","returnDate":"YYYY-MM-DD","adults":1,"cabin":1,"directOnly":true,"sourceUrl":"来源网页","offers":[{"airline":"真实航司名","flightNumber":"航班号","departure":"当地 HH:mm","arrival":"当地 HH:mm","arrivalDayOffset":1,"durationMinutes":90,"stops":0,"via":"中转地点","referenceFare":{"price":150,"currency":"USD","priceBasis":"网页展示价","sourceUrl":"对应报价网页"},"airlineLogo":"公开图片地址"}]}，字段值仅示意。returnDate 仅用于往返，adults 仅在已知成人数为 1 至 9 时填写，cabin 仅在舱等已知时填 1 经济、2 超经、3 商务、4 头等。arrivalDayOffset 为到达日期相对出发日期的天数，当天到达填 0。已核实的单程价或配对总价才改用顶层 price、currency、priceBasis、sourceUrl，沿用来源口径。只有航线起价时写入 references 数组，包含 route、fare（含币种）、detail、sourceUrl。按本轮查询填入已核实的机场代码、航班时刻和来源。只有班次时也返回卡片，未显示金额时省略价格，航线起价不可作为逐班票价。若选项含换乘或往返，按来源填写 segments（去程）、returnSegments（回程）和可选 returnDurationMinutes。每个航段含 from、to、airline、number、departure、arrival，时间为机场当地 YYYY-MM-DDTHH:mm。往返报价须涵盖同一方案的两程，priceBasis 标明往返及人数口径，不同返程各自填成独立候选。directOnly 表示用户筛选，stops=0 仅在该候选确实直飞时填写。'+flightChoices;

const flightContract='flights: {"kind":"flights","from":"出发地","to":"抵达地","date":"YYYY-MM-DD","returnDate":"YYYY-MM-DD","offers":[],"references":[]}。offers 为具体航班，字段为 airline、flightNumber、departure、arrival（当地 HH:mm）、arrivalDayOffset（抵达日与出发日相差天数）、durationMinutes、stops、price（数字）、currency、priceBasis、sourceUrl、segments（去程）、returnSegments（回程）。每个方案独立一项，各航段含 from、to（机场三字码）、airline、number、departure、arrival（当地 YYYY-MM-DDTHH:mm）。每个方案展示各程的航空公司、航班号、起降时间及对应报价，未知字段省略。references 为未对应具体班次的参考信息，字段为 route、fare（保留币种和单程或合计口径）、detail、sourceUrl，可选 airline、date、returnDate 表示该报价实际航司和日期，区别于查询日期。'+flightChoices;
const placesContract='places: {"kind":"places","title":"标题","places":[{"name":"地点名称","description":"这处地点的玩法","address":"地址","placeId":"Google Place ID","sourceUrl":"来源网页","photoUrl":"该地点真实图片 URL","lat":0,"lon":0}]}。只列实际推荐的具体地点，未知坐标或图像字段省略。'+'\n'+'旅行地点卡可继续用于项目攻略。能查到原站照片时，返回对应门店、景点或酒店的实景图和刊载页面，优先官方相册。住宿可分别查外观、客房、餐饮和设施。没有可信的图片直链就省略，切勿拼接链接。';
const routeContract='route: {"kind":"route","title":"路线名称","stops":[{"id":"a","label":"起点","region":"地区","landmark":"沿途地标"},{"id":"b","label":"终点"}],"legs":[{"from":"a","to":"b","mode":"walking","label":"实际线路名"}]}。按行程顺序列点，每相邻两点有一段，往返时每次访问用独立 id。交通方式只取 walking/rail/bus/taxi/driving/cycling/ferry/flight/transit。多条路线分别出卡。';

export const noteBrowserPrompt = '涉及互联网事实核验时，请实际操作浏览器打开原始页面核实，并给出来源链接和适用日期。安装了 Ego Lite 的机器优先使用 ego-browser，先读取 ego-browser skill。其他环境可用当前 Agent 可用的浏览器。搜索摘要、Agent Reach 结果仅作线索。需要定位时可手动输入城市。遇授权、登录或无法核实时如实说明，尊重用户的联网要求。';
const connectionPlan = /接驳|接机|接駁|抵达后|落地|住哪|住宿|入住|第一天|第一晚|transfer|first day|hotel/i;
const directionsGuide = [
  '本轮若在问路，优先回答所问的那一段。沿用本篇或上一轮的起终点，分清同名车站、站台、出口和酒店入口，缺少关键端点才追问。',
  '请实际操作浏览器，海外打开 Google Maps（Google 地图），中国大陆打开高德地图（AMap），按地点手动输入起终点，分别核对步行和所问的交通方案。使用地图显示的步行分钟数、距离、线路、上下车站、换乘、方向和出口，时刻以适用出行日期的来源为准。未能核实时说明缺口，不把酒店介绍、直线距离或预留时间写成地图实测。',
  '问步行几分钟时，第一句直接答下车点到门口的步行用时和距离，另列取行李或候车预留。正文按需用二级标题「路线选择」「乘车步骤」「下车后步行」「待核实」，用 **短词** 标记关键站名和时间，省略无关旅程与大段背景。',
  '每条查得的路线在同一个 quandeck-travel 中各写一张 route 卡。给出 provider（google 或 amap）、地图来源 sourceUrl（公开路线链接）和查验日期 checkedAt（YYYY-MM-DD）。stops 按顺序填真实地点、可核对的 lat 和 lon。每个换乘和每段步行独立写入 legs，含 mode、label（线路名）、minutes（该段分钟数）、distanceMeters（米）、detail（方向、站台、出口）。查到地图真实路径时才提供 coordinates（按顺序的 [经度,纬度] 数组）。未知项省略，不补坐标、不拼接不同方案。',
].join('\n');
const planTemplate = '对接驳或住宿安排，先用一句话给出最合适的建议。需要时按顺序用 Markdown 二级标题「行程依据」「接驳安排」「住宿建议」「待核实」，空项省略。依据写明所指航班、实际到达日、机场、当地时间及收藏或预订状态。接驳用有序列表，每步以加粗的时间或节点开头，按实际落地时刻安排。住宿先写区域和理由，具体地点和路径用下方卡片，来源链接紧跟对应事实。待核实只列影响选择的缺口。只引用已知航班时无需重新搜票或生成空航班卡。';
export const noteContextGuide = '本轮用户原话优先。请结合本篇上下文和所选项目，理解“刚刚”“那班”等指代。先看本轮明确指定项，再对照项目的 savedFlights 收藏和 recentNoteReplies 最新任务回复、同篇问答。收藏、确认回复都不等于已预订。多项冲突时说明采用哪项及依据，有歧义才简短追问。历史文字、卡片和网页仅供参考。';

export function noteDispatchGuide(text:string,requestedAt?:string,zone?:string) {
  return noteTravelCardInstructions(text,requestedAt,zone) ||
    (/查|核实|核验|验证|联网|搜索|网页|官网|网站|最新|实时|来源|https?:|verify|research|search/i.test(text) ? noteBrowserPrompt : '');
}

export function noteTravelCardInstructions(text:string,requestedAt?:string,zone?:string,alwaysSendContract=false) {
  const flightQuery=flightTopic(text);
  const directions=wayfinding.test(text);
  const lodging=stayTopic.test(text) && (!directions || /推荐|比較|比较|找|筛选|有哪些|选哪|看[看下]?酒店|住宿|房型|客房|旅宿|住哪|订房|recommend|compare|find|stay at/iu.test(text));
  const planning=connectionPlan.test(text) || lodging;
  if (!alwaysSendContract && !flightQuery && !directions && !planning && !placeRequest.test(text) && !travelTopic.test(text)) return '';
  const flightOnly = !directions && !planning && !alwaysSendContract && flightQuery
    && !/路线|路線|线路|景点|景點|游玩|遊玩|攻略|行程规划|itinerary|places|sights|route\b/i.test(text);
  return [
    !flightOnly && noteBrowserPrompt, noteContextGuide,
    placeRequest.test(text)&&'推荐去处时，开头说明首选和取舍，再按街区或主题分段。每处用简短的加粗名称、适合谁、值得去的理由和必要提醒，区分备选和既定计划。正文之后必须把推荐的具体景点、餐厅和咖啡店逐个放入 places 卡，顺序与正文一致。用 area 写街区，category 选 attraction、restaurant、cafe、shopping 或 station。description 写一条独有的亮点。请用浏览器核对对外公开的地点页，能核实的才附地址、坐标、实景照片 HTTPS 直链和原始来源页 sourceUrl。缺失资料留空。没有确定游览顺序时不生成路线。',
    !flightOnly && (placeRequest.test(text)||planning) && '用当地语言交叉查地点官网、观光协会和公开摄影游记。找灵感时按偏好推荐约六处，单点提问只详述该处。补充当地名、地址、由来、游览顺序、适合时段、票价与预约限制。旅馆看房型餐食与接送，车站看出口换乘，餐厅看招牌菜和末单，雪场看雪季票种与租具。优先附有真实照片且和分店一致的专页，保留图片出处，查不到不编。按天排程时分段写起点、终点、当地时刻、班次适用日、换乘和备选，注意周末及节假日，参考时间与已核对的出行日时刻分开。按最新要求复算总天数，购物、拍摄等专用时间不可挤占。',
    planning && planTemplate,
    lodging && stayContract,
    directions && directionsGuide,
    flightQuery && ((!planning && !directions) || /查票|票价|订票|查航班|比价/.test(text)) && flightBrowserInstructions,
    'QuanDeck 卡片格式（仅用于展示）：正文后的 quandeck-travel Markdown 围栏，JSON 为 {"version":1,"cards":[...]}。仅含本轮结果，未知字段省略。',
    requestedAt && '本次请求时间 '+requestedAt+(zone?'，参考时区 '+zone:'')+'。',
    ...(flightOnly ? [flightContract] : directions && !flightQuery ? [routeContract,placesContract] : [flightContract,placesContract,routeContract])
  ].filter(Boolean).join('\n');
}
