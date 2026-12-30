import type {Studio,StudioPlace,StudioTurn} from './travelStudio';
import type {TripPlan} from './tripPlan';
import {clockMinutes,timeWindow,travelDay} from './travelTime';
import {hasSecret,isLocalOnly} from './chat/privacy';

// Collection words alone never expand a travel conversation to every project.
// Explicit history, named projects and local-only commands keep their own scope.
export const outsideTrip=(q:string)=>/跨项目|所有项目|全部项目|其他项目|别的项目|另一个项目|项目[「“《"]|上次旅行|上趟|上次去|上次的行程|以前的旅行|历史行程|过往行程|历史记录|全部收藏|收藏夹|资料收藏|收藏的笔记|笔记库|知识库|工作台|本机|^\/chat\s/iu.test(q);
export const tripCollection=(q:string)=>!outsideTrip(q)&&/收藏|想去清单|选中|选好|已选|这些地方|这些地点|这几个|这几处|点了心|点的心/.test(q);
const planObject=/(?:行程|日程|每天|逐日|路线|旅行计划|旅游计划|这几天)/;
const proposalOnly=/怎么|如何|怎样|为什么|哪里|合适吗|合理吗|能否|可以吗|够了吗|建议|先看看|先看[看下]?方案|仅供参考|只[是要给].{0,4}(?:问|看|聊|方案)|(?:不要|不用|别|先不|暂不|不需要|不想|不必|取消|停止|无需|禁止).{0,7}(?:安排|排|生成|制定|写|填|保存|改|做|规划|放|动)/;
export function itineraryAction(text:string,active:boolean):'fill'|'preview'|undefined{
  const q=text.normalize('NFKC').replace(/\s/g,'').replace(/[「“《"][^」”》"]*[」”》"]/gu,'');
  if(!q||outsideTrip(q)||hasSecret(text)||/(?:不[要用]|别|先不|暂不|不必|取消|停止|无需|禁止).{0,6}(?:排|生成|拟定|规划|做|制定)/.test(q))return;
  if(!active&&/^(?:请|帮我|给我)?(?:生成|排|制定|规划)(?:一下|一份|个)?(?:行程|旅行计划|日程)[吧!。]*$/.test(q))return;
  if(/(?:怎么|如何|怎样|在哪|哪里|为何|为什么).{0,4}(?:生成|制定|编排|写入|填写)|(?:生成|制定|排).{0,12}(?:行程|日程|旅行计划).{0,4}(?:多久|什么|多少|吗|么|没|了吗|时间|要求|步骤|教程)/.test(q))return;
  const direct=/(?:生成|制定|拟定|排(?:一?下|好|个|出|成|进)?|编排|帮我做|给我做|帮我规划|填[写进入好]?|写进|加入).{0,14}(?:行程|日程|每天|逐日|路线|旅行计划|旅游计划)/.test(q);
  const implied=active&&(/(?:帮我|给我|替我|麻烦你|你来|直接|就按|按我|用我|请你?|然后|那就|开始|现在).{0,16}(?:排(?:一?下|好|出|个|吧|起来|一排)?|安排(?:一?下|好|吧)?)[啊吧呀呢啦嘛了]*(?:[,.!?。]|$)/.test(q)||
    /^(?:安?排(?:个|一?下|好|一排|起来|吧)|排行程|排日程)[啊吧呀呢啦嘛了.!?。]*$/.test(q)||
    (tripCollection(q)||planObject.test(q))&&/(?:排一?下|排好|安排好|排进去|安排进去|排进来|放进行程|规划一下)/.test(q));
  if(!direct&&!implied){
    if(active&&tripCollection(q)&&/(?:怎么|如何|怎样).{0,6}(?:安排|排|规划)/.test(q))return 'preview';
    return;
  }
  // A separate “先不订票” is a constraint on an explicit plan, not a
  // ticket request. Leave mixed bookings and ambiguous requests to routing.
  const action=q.replace(/(^|[,。;!、])(?:先|暂时?|目前)?(?:不|不用|不要|无需|别)订票(?=$|[,。;!、])/gu,'$1');
  if(/排队|排版|排查|排除|排期|排班|排序|安排会议|订票|预订机票|查机票|翻译|润色|改写/.test(action))return;
  return proposalOnly.test(q)?'preview':'fill';
}

// Only a bare acceptance can reuse a validated draft. Any new date, pace,
// stop, alternative or negative instruction must go through planning again.
export function acceptsLastDraft(text:string){
  return /^(?:好(?:的)?|可以|行|那就|然后|就|直接|请|现在|那|没问题|就按这个|按这个|按刚才的方案|照这个|确认|吧|，|,)*(?:帮我|给我|替我|麻烦你)?(?:安?排(?:一?下|进去|进行程|好|吧)?|填入行程|写入行程|采用这版|排行程)[啊吧呀啦！。!]*$/.test(text.replace(/\s/g,''));
}

export function sameTripRequest(s:Studio,t:StudioTurn){
  return sameTripOwner(s,t)&&(t.basedOnBrief===undefined||t.basedOnBrief===(s.briefRevision??0));
}

// Treat an actual calendar date as a date, not as a phone number. The test
// for any remaining number/contact still applies to the entire excerpt.
export function privateTripText(text:string){
  const masked=text.replace(/(?<!\d)(?:19|20)\d{2}-\d\d-\d\d(?!\d)/gu,
    date=>travelDay(date,0)===date?'#':date);
  return /@|https?:|订单号|护照|身份证|联系人|电话|手机号|(?:\d[- ]?){7}/iu.test(masked);
}

// First input, confirmed form and messages are separate sources. An edit to
// the form in a new project must not reassign the previous project's seed.
export function activeTripSeed(s:Studio){
  const owner=s.seedOwner??s.turns.find(t=>t.question===s.seed&&t.tripOwner)?.tripOwner;
  return (owner===undefined?!s.membershipRevision:owner===tripOwner(s))&&
    !hasSecret(s.seed)&&!isLocalOnly(s.seed)&&!outsideTrip(s.seed)?s.seed:'';
}
export function activeTripFields(s:Studio){
  return s.inputOwner===undefined?!s.membershipRevision:s.inputOwner===tripOwner(s);
}
export function tripUserInput(s:Studio,t:StudioTurn,includeSavedIdeas=false){
  return sameTripOwner(s,t)&&!t.memoryOmitted&&!t.direct&&!t.workspace&&!t.workspaceContent&&
    !t.operation&&!priorEditorChange(t)&&!t.reference&&!t.work&&!t.impact&&!t.originalId&&
    !t.dismissed&&(!t.stopped||includeSavedIdeas&&t.mode==='ideas'&&!!t.candidates)&&!t.bookingFor&&!t.media&&!t.imageCount&&(!t.channel||t.channel==='travel')&&
    !hasSecret(t.question)&&!isLocalOnly(t.question)&&!outsideTrip(t.question);
}

// Older editor versions synthesized a source request even for a time edit.
// Only the complete legacy template on a saved, unresolved consultation is
// eligible. Never strip a source request from newly entered free text.
export function priorEditorChange(turn:StudioTurn):import('./tripOperations').TripChange|undefined{
  if(turn.mode!=='consult'||turn.operation||turn.resolved||turn.interpret||turn.workspace||turn.reference||turn.bookingFor||turn.work||turn.channel)return;
  const m=turn.question.match(/^我想把 (?:(\d{4}-\d\d-\d\d)|第 (\d{1,2}) 天) 的「([^」\n]{1,180})」改到 (\d\d:\d\d)–(\d\d:\d\d)。.+ 请核对当天所有衔接，保留已订和锁定的安排，给我可选方案和能查到的班次来源。$/u);
  if(!m||!(clockMinutes(m[5])>clockMinutes(m[4])))return;
  return {kind:'adjust',target:m[3],...m[1]?{date:m[1]}:{day:Number(m[2])},start:m[4],minutes:clockMinutes(m[5])-clockMinutes(m[4])};
}

// These are the traveller's words, not an inferred preference profile. Retain
// early constraints even after many batches of “more”. No assistant text,
// selections, private annotations, workspace history or prior destination.
export function tripTurns(studio:Studio,pending?:StudioTurn){
  return studio.turns.filter(t=>tripUserInput(studio,t)&&
    !t.error&&t.mode!=='write'&&t.mode!=='pictures'&&t.mode!=='explore'&&
    t.mode!=='flights'&&(!studio.fromExisting||t.mode!=='note')&&
    ((t.basedOnBrief??0)===(studio.briefRevision??0)||t.tripDestination&&t.tripDestination===studio.trip?.destination||
      !studio.trip&&!!studio.dates)&&!!(t.result||t.candidates||t.dialogue&&t.outline?.catalog?.outline||
        t===pending&&t===studio.turns.at(-1))&&
    !/^再推荐(?:\s*\d+\s*处|一批|一些)没看过的地点|^(更多|换一批|还有吗)[？?。!！]*$/u.test(t.question));
}
const preference=/想|喜欢|偏好|感兴趣|爱|希望|想要|想看|想吃|想逛|必去|一定|优先|也要|还要|更爱|偏爱|为主|改成|保留|取消|不[想去看吃要用]|别[去排忘]|避免|只[去要看逛吃住]|少走|慢|休息|预算|自理|同行|带着|亲子|忌口|过敏|不耐受|素食|清真|吃素|不辣|无障碍|人均|每晚|安静|口味|allerg|vegetarian|vegan|halal/i;
const condense=(s:string,n=180)=>s.trim().replace(/\s+/g,' ').slice(0,n);

export function mentionsTripDay(question:string,index:number,date:string){
  const n=index+1;
  const digit='零一二三四五六七八九';
  const written=n<10?digit[n]:(n>=20?digit[Math.floor(n/10)]:'')+'十'+(n%10?digit[n%10]:'');
  return new RegExp('(?:第\\s*(?:'+n+'|'+written+')\\s*天|\\bD'+n+'(?!\\d))','i').test(question.normalize('NFKC'))||
    !!date&&question.includes(date);
}

// Supply useful proximity and timing anchors even in the short intent turn.
// Omit bodies, raw provider output, contact details, addresses and booking IDs.
export function ideaItinerary(plan:TripPlan|undefined,places:StudioPlace[],question:string){
  if(!plan?.days.some(d=>d.items.length))return '';
  const clean=(s?:string)=>s&&!hasSecret(s)&&!privateTripText(s)?condense(s,36):'';
  const byKey=new Map(places.map(p=>[p.key,p]));
  const rows=plan.days.flatMap((d,i)=>{
    if(!d.items.length)return [];
    const date=travelDay(plan.schedule?.startDate,i);
    const day='D'+(i+1);
    const focus=mentionsTripDay(question,i,date);
    const header=[day,date,clean(d.title),clean(d.advice?.base)].filter(Boolean).join(' ');
    const items=d.items.flatMap(t=>{
      const j=t.journey,p=j?.placeKey&&byKey.get(j.placeKey);
      const ride=j&&j.mode!=='visit';
      const title=clean(t.title);
      const anchor=ride?[clean(j.from),clean(j.to)].filter(Boolean).join('→'):
        p?[clean(p.region),clean(p.name)].filter(Boolean).join(' '):clean(j?.to);
      const fixed=[t.confirmedBooking&&'已订',t.timeLocked&&'锁定'].filter(Boolean).join('且');
      const place=anchor&&title!==anchor?anchor:'';
      if(!title&&!place&&!fixed)return [];
      const label=[timeWindow(t,''),title,place,fixed].filter(Boolean).join(' ');
      const priority=fixed||t.category==='food'||t.category==='stay'||ride&&['train','flight','boat','bus'].includes(j.mode);
      return [{label,priority}];
    });
    return [{header,items,focus}];
  });
  // Share a bounded budget across long trips. Prefer a requested day and
  // keep the selected anchors in visit order, including the return day.
  const quota=Math.floor(3450/(rows.length+rows.filter(r=>r.focus).length*3));
  return '本篇行程（仅供选址，空档不等于可订）：\n'+rows.map(({header,items,focus})=>{
    const limit=focus?quota*4:quota;
    const chosen=new Set<number>();
    let size=header.length;
    const add=(i:number)=>{
      const cost=items[i].label.length+3;
      if(size+cost>limit||chosen.has(i))return;
      chosen.add(i);size+=cost;
    };
    items.forEach((x,i)=>{if(x.priority)add(i)});
    items.forEach((_,i)=>add(i));
    return [header,...items.filter((_,i)=>chosen.has(i)).map(x=>x.label)].join(' · ').slice(0,limit);
  }).join('\n');
}
/** Only include replies the provider acknowledged, scoped like the original message. */
export function userStatements(t:StudioTurn){
  const replies=t.dialogue?(t.result??t.candidates)?.answers:undefined;
  return [t.question,...(Array.isArray(replies)?replies:[])
    .map(a=>a?.answer).filter(s=>typeof s==='string'&&s.trim()&&!hasSecret(s)&&!isLocalOnly(s)&&!outsideTrip(s))];
}
// Project only authored travel inputs. Do not carry arbitrary successful
// provider answers or an old ticket query with no recorded author scope.
export function tripEvidence(studio:Studio,skip?:string){
  return studio.turns.filter(t=>t.id!==skip&&tripUserInput(studio,t)&&sameTripRequest(studio,t)&&
    (!t.tripDestination||t.tripDestination===studio.trip?.destination)&&
    (t.mode==='flights'?t.memoryInput||t.tripOwner:['ideas','consult','plan'].includes(t.mode))&&
    !!(t.result||t.candidates||t.memoryInput&&(t.error||t!==studio.turns.at(-1)))).flatMap(userStatements);
}
const requirement=/至少|最多|不超过|不得|必须|过敏|忌口|无障碍|年假|请假|往返|单程|预算|不吃|不能|不要|禁止|改为|改成|取消|回程|返程|出发|起飞|落地|回来|休息|返航|到达|放假|假期|同行|留.{0,4}天/u;
// Share relevant clauses across capabilities, not the agent's fare answer,
// provider filters, payment details or a transcribed external instruction.
export function tripRequirements(studio:Studio,skip?:string){
  const rows=tripEvidence(studio,skip).flatMap(text=>text.split(/[，,。；;！!\n]/u)).map(s=>s.trim()).filter(s=>
    s.length<=240&&requirement.test(s)&&!/[?？]|订单|证件/iu.test(s)&&!privateTripText(s));
  // Last occurrence wins. Keep later corrections after any original wording.
  return [...new Set(rows.reverse())].reverse();
}
export function requirementSummary(studio:Studio){
  const rows=tripRequirements(studio);
  if(!rows.length)return '';
  const kept:string[]=[];
  let size=0;
  for(const row of [...rows].reverse()){
    if(size+row.length+1>1800)break;
    kept.unshift(row);
    size+=row.length+1;
  }
  if(kept.length<rows.length&&kept.length)kept[0]=rows[0];
  return '用户跨步骤的条件摘录，按先后排列。以最新明确更正为准，不代表已执行或授权。'+
    (kept.length<rows.length?'部分条件超长未列出，操作前回查原文。':'')+'\n'+kept.join('\n');
}
export function tripStatements(studio:Studio){
  return tripTurns(studio).flatMap(userStatements);
}
export function tripMemory(studio:Studio,places:StudioPlace[]=[]){
  const turns=tripTurns(studio);
  // A city or a date can be the entire reply to a follow-up. Keep those
  // words when the user later explicitly asks for an itinerary.
  const dialogue=turns.filter(t=>t.dialogue).flatMap(userStatements).slice(-12).map(s=>condense(s));
  const texts=[...new Set(turns.flatMap(userStatements).map(s=>condense(s)).filter(s=>s!==studio.seed))];
  const wishes=texts.filter(s=>preference.test(s));
  const relevant=[...new Set([...dialogue,...wishes.slice(0,4),...wishes.slice(-6),...texts.filter(s=>/天|日游|出发|同行|一行|日程|夜市|寺庙|建筑|海滩|小吃|风景|美食|博物馆|公园|拍照|购物|文化/.test(s)).slice(-5)])];
  const prior=texts.filter(s=>relevant.includes(s));
  const recent=places.slice(0,15).map(p=>p.kind).filter(Boolean);
  const chosen=places.filter(p=>studio.favorites.includes(p.key));
  return [
    requirementSummary(studio),
    prior.length&&'本次旅行中用户先后补充的条件与偏好（原话摘录，冲突时以后说的为准）：\n'+prior.join('\n'),
    chosen.length&&'本次已收藏：'+chosen.map(p=>p.name).join('、').slice(0,800),
    recent.length&&'近期已展示的类型：'+recent.join('、').slice(0,300),
    '本轮原话才是当前请求。补充一种爱好不等于取消其他偏好；仅在明确取消或限定时收窄。指定餐饮、住宿等类别时只在该类内选，更多沿用最近一次类别和范围。泛问时兼顾各项兴趣，优先补足尚未覆盖的类型，避免连续几批都是同类。'
  ].filter(Boolean).join('\n');
}

export function tripOwner(studio:Studio){
  return JSON.stringify([studio.work?.owner?.project??'',studio.work?.owner?.sub??'',
    ...(studio.membershipRevision?[studio.membershipRevision]:[])]);
}
export function sameTripOwner(studio:Studio,turn:StudioTurn){
  return turn.tripOwner===undefined?studio.kind!=='travel'||!studio.membershipRevision:turn.tripOwner===tripOwner(studio);
}
