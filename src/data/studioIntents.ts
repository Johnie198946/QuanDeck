import {channelFormat,intentText,previousChannel,requestedChannel,wantsDocument,type ChatChannel} from './chat/channels';
import {summaryIntent} from './chat/query';
import {hasSecret} from './chat/privacy';
import {isTripFlightSearch} from './studioFlights';
import {knownDestination,placeIdeaIntent,planIntent,sightseeingIntent,travelIntent,type Studio,type StudioMode} from './travelStudio';

/** Keep order stable for existing capture drafts. */
export const studioIntents=[
  {label:'记下灵感',hint:'从一张白纸开始',kind:'灵感笔记',output:undefined,placeholder:'写下一闪而过的想法…'},
  {label:'做研究报告',hint:'从数据到结论',kind:'研究报告',output:'study',placeholder:'你在研究什么？已有哪些数据或资料？'},
  {label:'规划旅行',hint:'从想法到出发',kind:'旅行手册',output:'travel',placeholder:'想到哪里，想怎么玩？时间、兴趣或一张照片里的地点都可以…'},
  {label:'准备工作汇报',hint:'从进展到下一步',kind:'工作汇报',output:'briefing',placeholder:'告诉我做了什么、进展和需要协调的事…'},
  {label:'项目管理',hint:'从目标到交付',kind:'项目管理',output:'management',placeholder:'想做什么项目？写下目标、时间或分工要求…'},
] as const;
export const noteFormats=studioIntents.map(o=>o.kind).filter(kind=>kind!=='旅行手册');

const destinationRequest=/(?:想去|打算去|准备去|计划去|想逛逛)\s*(?!掉|除|重|查|找|写|做|处理|开会|上班|改|分析|研究|学习|参加|拜访|办|了解|试|听|读|问|购买|买|下载|设置|更新)[\p{L}\p{M}][\p{L}\p{M}· -]{1,27}(?:[，。！？,!?]|$)/u;
export type StudioRoute={channel?:ChatChannel;mode:StudioMode;format?:Studio['format']};

// Resolve only conversational requests. A chosen tool, a selected passage and a direct
// command retain their own contracts. The trip setup screen always starts with ideas.
export function studioRoute(text:string,studio?:Studio,selected?:ChatChannel):StudioRoute{
  const intent=intentText(text);
  const current=selected||requestedChannel(text)||(summaryIntent(intent)?'briefing':undefined);
  if(!current&&/翻译|润色|改写|校对|去掉|去除|排版/.test(intent)&&!travelIntent(intent))return {mode:'note'};
  const request=intent.replace(/^(?:请|帮我)?(?:切换?[到为回]|换[到成回]|改[成为]|转[为到])(?:旅行规划|旅行计划|旅行)(?:频道|模式)?[,\s]*/u,'');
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
  const channel=current||(trip?'travel':studio?previousChannel(studio):undefined);
  if(channel==='travel'){
    const mode=!studio?'ideas':planIntent(request)?'plan':named||discovery?'ideas':'consult';
    return {channel,mode};
  }
  const format=channelFormat(channel);
  return {channel,format,mode:format&&wantsDocument(text)?'write':'note'};
}
