import {alongRouteIdeas,routeQuery,withoutRouteFeedback} from '../../desktop/app/travel-query.mjs';
import {followIntent,planningTopic,pointDirections,travelRouteOutput,requestedEdition,outlineStage,type DeliveryStage} from './requestRouting';
import {sameMethodScope,studioRequest} from './requestMethods';
import {photoPurpose,type PhotoFile} from './photoBrief';
import {scopeKey} from './workNote';
import {itineraryAction,outsideTrip,sameTripRequest,tripCollection} from './tripContinuity';
import {singleStopRequest} from './tripOperations';
import {channelFormat,intentText,namedDraft,previousChannel,requestedChannel,turnChannel,usesPriorMaterial,type ChatChannel} from './chat/channels';
import {referenceIntent,refersToSavedItems,relativeTripReference,summaryIntent,asksProjectMemory,projectFollowUp} from './chat/query';
import {isFlightQuery} from './receiptFlightResults';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {hasFlightParameters,isTripFlightSearch} from './studioFlights';
import {suggestBrief} from './tripBrief';
import {knownDestination,placeIdeaIntent,planIntent,sightseeingIntent,travelIntent,type Studio,type StudioMode,type StudioDecision,type StudioIntent} from './travelStudio';

/** Keep order stable for existing capture drafts. */
export const studioIntents=[
  {label:'记下灵感',hint:'从一张白纸开始',kind:'灵感笔记',output:undefined,placeholder:'写下一闪而过的想法…'},
  {label:'做研究报告',hint:'从数据到结论',kind:'研究报告',output:'study',placeholder:'你在研究什么？已有哪些数据或资料？'},
  {label:'规划旅行',hint:'从想法到出发',kind:'旅行手册',output:'travel',placeholder:'想到哪里，想怎么玩？时间、兴趣或一张照片里的地点都可以…'},
  {label:'准备工作汇报',hint:'梳理进展与年度规划',kind:'工作汇报',output:'briefing',placeholder:'写下进展，或上传规划照片，说明汇报对象和需要的材料…'},
  {label:'起草项目计划',hint:'整理目标与分工',kind:'项目管理',output:'management',placeholder:'想做什么项目？写下目标、时间或分工要求…'},
] as const;
export const noteFormats=studioIntents.map(o=>o.kind).filter(kind=>kind!=='旅行手册');

const destinationRequest=/(想去|打算去|准备去|计划去|想逛逛)\s*(?!掉|除|重|查|找|写|做|处理|开会|上班|改|分析|研究|学习|参加|拜访|办|了解|试|听|读|问|购买|买|下载|设置|更新)([\p{L}\p{M}][\p{L}\p{M}· -]{1,27})(?:[，。！？,!?]|$)/u;
export type StudioRoute={channel?:ChatChannel;mode:StudioMode;format?:Studio['format'];stage?:DeliveryStage};

// Only a whole, unquoted destination opener is a preview. A trip with dates,
// companions or an itinerary is already planning work that the author can resume.
function bareDestination(text:string){
  const match=destinationRequest.exec(text);
  if(!match||match[1]==='计划去'||!/^(?:我(?:们)?)?$/.test(text.slice(0,match.index).trim())||
    match.index+match[0].length!==text.length||hasSecret(text)||isLocalOnly(text))return false;
  const place=match[2].trim();
  const brief=suggestBrief('想去'+place);
  return !!place&&brief.destination===place&&!brief.when&&!brief.companions&&!planIntent(text,true);
}

const asksTripEdit=(v:string)=>/(?:我的?刚(?:刚|才)?(?:加|改|写|标|换|排)|(?:这|那|上|下|每|前|后)(?:一)?站|(?:我的?|行程|地点|站点|那条|这条|游玩|旅行|添加的?|写的?)备注|(?:备注|手动安排|手排).{0,6}(?:什么|哪|有|时间|提醒|冲突|行程|记得|注意))/u.test(v);
export function usesCurrentTrip(studio:Studio,text:string,mode?:StudioMode){
  if(studio.kind!=='travel')return false;
  if(asksTripEdit(text)&&!referenceIntent(text))return true;
  if(tripCollection(text)||mode==='plan'&&itineraryAction(text,true)||singleStopRequest(text))return true;
  // A possible ticket search belongs to this conversation unless a
  // historical lookup was requested. It can still resolve to another topic.
  if(mode==='flights'&&!referenceIntent(text))return true;
  if(studio.favorites.length&&refersToSavedItems(text))return true;
  const last=studio.turns.at(-1);
  if(last?.dialogue&&(mode==='ideas'||mode==='consult')){
    if(!referenceIntent(text))return true;
    // Feedback on the proposed route alone is not a request to search
    // previous trips. A separate reference to history must still win.
    if(last.result&&!last.stopped&&!last.dismissed&&!last.error&&!last.memoryOmitted&&sameTripRequest(studio,last)&&
      alongRouteIdeas(text)&&!outsideTrip(text)&&!/记录|笔记|资料|查找|搜索|回顾|参考|对比|结合|之前去|去过|住过/u.test(text)){
      if(!referenceIntent(withoutRouteFeedback(text)))return true;
    }
  }
  return last?.mode==='flights'&&!!last.result&&!last.dismissed&&!last.stopped&&!last.error&&
    (last.basedOnBrief==null||last.basedOnBrief===(studio.briefRevision||0))&&isFlightQuery(text)&&relativeTripReference(text);
}
export function startsTrip(text:string,selected?:ChatChannel){
  const intent=intentText(text);
  if(!selected&&businessVisit(intent))return false;
  const destination=destinationRequest.exec(intent);
  return selected?selected==='travel':!!destination&&/^(?:我(?:们)?)?(?:(?:今|明|后|\d{2,4})年)?(?:过年|新年|春节|国庆|五一|假期|暑假|寒假|周末|\d{1,2}月)?(?:我(?:们)?)?$/u.test(intent.slice(0,destination.index).trim())||
    planIntent(intent,true)||hasFlightParameters(intent)&&travelIntent(intent);
}

// A place is also a possible meeting venue. Wait for the actual travel request.
function businessVisit(text:string){
  return /(?:想去|打算去|准备去|计划去).{1,24}(?:开会|上班|参会|参展|拜访|参加.{0,6}(?:会|评审))/u.test(text)&&
    !travelIntent(text)&&!/怎么去|路线|交通|安排出差|航班|火车|酒店|住宿|车票|顺便玩/.test(text);
}

/** Plain chat owns one provider turn. Quoted passages, project references,
 * existing manuscripts and a chosen deliverable retain their context. */
export function previousClarification(studio?:Studio,admitted?:string){
  if(admitted&&studio?.turns.at(-1)?.id!==admitted)return;
  const turn=studio?.turns.at(admitted?-2:-1);
  if(studio?.kind!=='note'||!turn?.result?.clarification||turn.stopped||turn.error||turn.dismissed||
     turn.workspace||turn.reference||turn.memoryOmitted||turn.projectDecision==='resumed'||
     (turn.memoryScope??'')!==scopeKey(studio.work?.owner)||
     turn.work?.refs.some(key=>!studio.work?.refs.some(ref=>ref.key===key))||
     hasSecret(turn.question)||isLocalOnly(turn.question)||
     hasSecret(turn.result.shape.answer))return;
  return {question:turn.question.slice(0,600),ask:turn.result.shape.answer.slice(0,250)};
}

export function plainStudioChat(text:string,studio?:Studio,route=studioRoute(text,studio)){
  if(route.stage||previousClarification(studio))return false;
  if(studio?.kind==='travel'&&asksTripEdit(text))return false;
  return route.mode==='note'&&!route.channel&&!studio?.work&&!studio?.clips.length&&
    !studio?.fromExisting&&!studio?.generated&&(!studio?.format||studio.format==='灵感笔记')&&
    !usesPriorMaterial(text)&&!/(?:附件|素材|笔记|正文|选段|这篇|行程|帮我记|这段|文档|文章|草稿|上文)/u.test(text);
}

// The draft suggestion is not a decision. Only explicit choices and structured
// operations skip the model. Only a pending clarification may accompany a short reply.
export function studioIntent(text:string,studio:Studio|undefined,route:StudioRoute,selected?:ChatChannel,
  projectId=studio?.work?.owner?.project):StudioIntent|undefined{
  if(route.stage||route.channel==='briefing'&&planningTopic.test(intentText(text))||selected&&selected!=='travel'||hasSecret(text)||route.mode==='plan'&&(itineraryAction(text,studio?.kind==='travel')||planIntent(intentText(text),true))||
    route.mode==='flights'&&hasFlightParameters(text)||
    route.mode==='write'&&(namedDraft(text,route.channel)||requestedEdition(text,selected)||studioRequest(text,studio,selected).via==='context'))return;
  // A scoped recall already has a destination. The classifier has no
  // access to that memory and would add an entire extra provider round.
  if(projectId&&studio?.kind!=='travel'&&route.mode==='note'&&!selected&&asksProjectMemory(text))return;
  // Once the author chose the delivery workflow, ordinary follow-ups already
  // have an editor, action and scope. Do not classify the same job again.
  if(route.mode==='note'&&!selected&&studio?.kind!=='travel'){
    if(!route.channel&&(studio?.work?.production||studio?.work?.intake))return;
    // At Home the user can select a project before the note exists.
    if(projectId&&projectFollowUp(text)&&!requestedChannel(text))return;
  }
  const last=studio&&[...studio.turns].reverse().find(t=>!t.workspace&&!t.error&&!t.stopped&&!t.dismissed&&!t.direct&&!t.memoryOmitted&&
    (studio.kind==='travel'||sameMethodScope(t,studio))&&(t.result||t.candidates));
  // In a mixed work/travel note, inheriting the previous tab alone
  // cannot identify the recipient of a new, unrelated question.
  const mixed=studio?.turns.some(t=>!t.error&&!t.stopped&&!t.dismissed&&t.result&&
    ['research','briefing','management'].includes(turnChannel(t)??''));
  const ambiguous=studio&&mixed&&route.mode==='consult'&&!selected&&!travelIntent(text)&&
    requestedChannel(text)!=='travel'&&!knownDestination(studio,text);
  // A travel conversation already has a recipient. Keep short replies in
  // the same session without a separate classification or a forced itinerary.
  if(!ambiguous&&route.channel==='travel'&&(route.mode==='ideas'||route.mode==='consult')&&
     (studio?studio.kind==='travel'||!studio.work&&!studio.format:startsTrip(text,selected)||sightseeingIntent(text))&&
     !singleStopRequest(text)&&!asksTripEdit(text)&&!tripCollection(text)&&
     (!studio||selected==='travel'||startsTrip(text)||sightseeingIntent(text)||!last||last.dialogue||['ideas','consult','explore'].includes(last.mode)))return;
  const channel=last?turnChannel(last):undefined;
  const previous=channel==='travel'?last?.mode==='pictures'?'consult':last?.mode:channel;
  // A trip can also carry a project membership (studio.work).
  const scope=selected==='travel'?'travel':studio?.kind==='travel'?'trip':studio?.work?'work':'note';
  const clarification=!selected?previousClarification(studio):undefined;
  return {scope,previous:previous==='write'?undefined:previous,...clarification&&{clarification}};
}

export function decidedRoute(choice:StudioDecision,intent:StudioIntent):StudioRoute{
  const {route,draft,reuse}=choice;
  if(typeof draft==='boolean'&&typeof reuse==='boolean'){
    if(!draft&&(route==='ideas'||route==='consult'||route==='explore'||route==='plan'||route==='flights'))
      return {channel:'travel',mode:route};
    if(intent.scope!=='travel'&&(route==='research'||route==='briefing'||route==='management'||route==='note')){
      const channel=route==='note'?undefined:route;
      return {mode:draft?'write':'note',channel,format:channelFormat(channel)};
    }
  }
  throw Error('未能确认本轮回答方式，请重试或选择频道。');
}

// Resolve only conversational requests. A chosen tool, a selected passage and a direct
// command retain their own contracts. The trip setup screen always starts with ideas.
export function studioRoute(text:string,studio?:Studio,selected?:ChatChannel):StudioRoute{
  const intent=intentText(text);
  const {edition,stage,channel:requested}=studioRequest(text,studio,selected);
  if(stage==='clarify')return {mode:'note',stage};
  if(outlineStage(stage))return {channel:requested,mode:'note',format:channelFormat(requested),stage};
  const contextualRoute=!selected&&studio?.kind==='travel'&&requested==='briefing'&&planningTopic.test(intent)&&
    (travelRouteOutput(intent,true)||pointDirections(intent))&&!/汇报|简报|产品|业务|年度|战略|项目|技术|工作|研发/.test(intent);
  const current=contextualRoute?'travel':requested||(summaryIntent(intent)?'briefing':undefined);
  if(!current&&businessVisit(intent))return {mode:'note'};
  if(!current&&/翻译|润色|改写|校对|去掉|去除|排版/.test(intent)&&!travelIntent(intent))return {mode:'note'};
  const request=intent.replace(/^(?:请|帮我)?(?:切换?[到为回]|换[到成回]|改[成为]|转[为到])(?:旅行规划|旅行计划|旅行)(?:频道|模式)?[,\s]*/u,'');
  const action=itineraryAction(request,studio?.kind==='travel');
  // Resolve "plan first, then check flights" before ticket words can
  // redirect the entire request. Single-stop edits retain their own flow.
  if(action&&(!current||current==='travel')&&(current==='travel'||studio?.kind==='travel'||travelIntent(intent)||destinationRequest.test(intent))&&
    !singleStopRequest(text)&&!hasSecret(text)&&!isLocalOnly(text))return {channel:'travel',mode:'plan'};
  if(studio?.kind==='travel'&&(!current||current==='travel')&&(singleStopRequest(text)||asksTripEdit(text)&&!referenceIntent(text)&&!planIntent(request)))
    return {channel:'travel',mode:'consult'};
  const discovery=placeIdeaIntent(request)&&!/结论|论据|观点|汇报|数据|来源|证据|文稿|进度|项目|风险|任务|建议呢|标题|竞品/.test(request);
  // A ticket follow-up can be just a passenger count. Keep the flight handler's
  // own rules and send the unmodified question, including cabin and stop limits.
  if(studio&&(!current||current==='travel')&&!discovery&&!hasSecret(text)&&!/^\/(?:本机|chat|工作台)\s/iu.test(text.trim())&&
    isTripFlightSearch(studio,intent||text))return {channel:'travel',mode:'flights'};
  const named=studio?.kind==='travel'&&knownDestination(studio,intent);
  // A legacy “I want to go to …” capture could have been stored as a plain
  // conversation. Recover only a user-authored request, never an imported body.
  const legacyTrip=discovery&&studio&&!studio.fromExisting&&!studio.format&&!studio.work&&
    studio.turns[0]?.question===studio.seed&&destinationRequest.test(intentText(studio.seed));
  const trip=named||travelIntent(intent)||destinationRequest.test(intent)||sightseeingIntent(intent)||
    studio?.kind==='travel'&&discovery||legacyTrip;
  const channel=current||(trip?'travel':studio&&!outlineStage(studio.turns.at(-1)?.methodPlan?.stage)?previousChannel(studio):undefined);
  if(channel==='travel'){
    const mode=action?'plan':!studio?'ideas':planIntent(request)?'plan':
      tripCollection(request)?'consult':named||discovery?'ideas':'consult';
    return {channel,mode};
  }
  const format=channelFormat(channel);
  return {channel,format,mode:format&&edition?'write':'note'};
}

// Home, Notes and the two editors use the same draft decision. Use only the
// author's text here, before adding quoted selections and pasted URL suffixes.
export function studioInput(text:string,{studio,selected,images=[],direct=false}:{
  studio?:Studio;selected?:ChatChannel;images?:PhotoFile[];direct?:boolean;
}={}){
  const auto=studioRoute(text,studio);
  const route=selected?studioRoute(text,studio,selected):auto;
  const purpose=photoPurpose(text,images,selected,direct,studio);
  const photoChannel=purpose==='notes'?undefined:purpose;
  const reuse=(outlineStage(route.stage)||route.mode==='write')&&studioRequest(text,studio,selected).via==='context';
  const follow=!direct&&!selected&&!images.length&&studio?.kind!=='travel'&&!hasSecret(text)&&!isLocalOnly(text)?followIntent(text):undefined;
  const discovery=!follow&&!studio&&!selected&&!direct&&!images.length&&!route.stage&&route.channel==='travel'&&
    route.mode==='ideas'&&text.trim().length<=64&&(bareDestination(text.trim())||!!routeQuery(text));
  return {auto,route,purpose,photoChannel,reuse,discovery,...follow&&{follow}};
}

export function intentChannel(index:number):ChatChannel|undefined{
  const output=studioIntents[index]?.output;
  return output==='study'?'research':output;
}
