import {suggestOutcomeTemplate,type OutcomeNoteTemplate} from '../outcomeNoteTemplate';
import type {Query} from './catalog';
import type {Studio,StudioTurn} from '../travelStudio';
import type {EditionKind,WorkAction} from '../workNote';

// A channel describes this turn's deliverable. It never changes a project's saved template.
export type ChatChannel=Exclude<OutcomeNoteTemplate,'notebook'>;
export const channelNames={
  research:'研究报告', travel:'旅行规划', briefing:'工作汇报', management:'项目管理',
} as const satisfies Record<ChatChannel,string>;
export const isChannel=(key:unknown):key is ChatChannel=>typeof key==='string'&&Object.prototype.hasOwnProperty.call(channelNames,key);
export const channelFormat=(channel?:ChatChannel)=>channel&&channel!=='travel'?channelNames[channel]:undefined;
export const channelEdition=(channel?:ChatChannel):EditionKind|undefined=>channel==='research'?'study':
  channel==='travel'?undefined:channel;
export const editionChannel=(action?:WorkAction):ChatChannel|undefined=>action==='study'?'research':
  action==='briefing'||action==='management'?action:undefined;

const reports=/研究报告|调研报告|分析报告|洞察报告|文献综述|研究笔记|research report|market research/iu;
const brief=/工作(?:总结|汇报|报告|小结|复盘)|业务汇报|项目汇报|阶段汇报|管理层简报|[周月季年日]报|weekly report|(?:整理|改|写|做|转)成.{0,6}(?:汇报|简报)/iu;
const trip=/旅行规划|规划旅行|旅行计划|旅游计划|旅行手册|行程规划|游玩攻略/;
const management=/项目管理|项目台账|项目跟进|项目计划|项目看板|项目甘特图|project management/iu;
const switchTo=/(?:切换?[到为回]|换[到成回]|改[成为]|转(?:换)?[为成到]|整理[成为]|写[成为]|做[成为]|输出为|(?:写|做|准备|生成|起草)(?=一?[份篇页])|按)(?:一?[份篇页]|一个|新的|[「“《\s])*/u;
const makeReport=/(?:写|做|开始|输出|起草|准备|生成|整理|撰写|编制|产出|给我|制作|形成|汇总|改成|改为|转(?:换)?[成为]).{0,44}(?:报告|简报|汇报|综述|周报|月报|日报|年报)|(?:write|draft|prepare|create).{0,36}report/iu;
const projectReview=/(?:项目|任务).{0,24}(?:阻塞|卡[点在住]|风险|依赖|进度|里程碑|延期|逾期|推进|负责人|优先级|分工)|(?:跟进|跟踪|推进|拆解|管理|风险|延期|逾期|阻塞).{0,16}(?:项目|任务)|里程碑|任务依赖|前置依赖/u;
const research=/(?:市场|竞品|行业|用户|产品|专题|可行性)(?:分析|调研|研究)|(?:调研|研究|分析|对比|比较|评估).{0,30}(?:市场|行业|趋势|竞品|数据|论文|文献|策略|定价|商业模式|(?:任务|项目)管理(?:系统|软件|工具))|竞品对比|竞争格局/u;

/** A standalone switch only sets the next draft. It must not run a query or create a note. */
export function channelSwitch(text:string):ChatChannel|'auto'|undefined{
  const name=text.trim().match(/^(?:请|帮我|麻烦)?(?:切换?[到为回]|换[到成回]|转到|进入)\s*[「“《"]?(自动识别|自动|研究报告|旅行规划|工作汇报|项目管理)[」”》"]?(?:频道|模式)?[。！!]?$/u)?.[1];
  if(name?.startsWith('自动'))return 'auto';
  if(name)return (Object.keys(channelNames) as ChatChannel[]).find(k=>channelNames[k]===name);
}

function namedChannel(text:string):ChatChannel|undefined{
  if(reports.test(text))return 'research';
  if(brief.test(text))return 'briefing';
  if(management.test(text))return 'management';
  if(trip.test(text))return 'travel';
}

// The same explicit commands must survive both the intake and chat routers.
export const dispatchRequest=/(?:派发|派给|交给|安排给|派工|分派).{0,18}(?:Agent|智能体|Codex|Claude)|(?:派发|执行|继续执行)(?:这个|这条|已有的)?任务/iu;
export const newProject=/(?:新建|建|创建|新增|添加|建立)(?:一个|个|我的)?(?:新)?项目(?!任务|进展|资料|计划|台账|成员)/u;
export const projectWithGoal=new RegExp('^(?:请|帮我|请你|给我|麻烦|我想|我要|先|再|\\s)*'+newProject.source+
  /[^，,。；;\n]*[，,。；;\n]\s*(?:目标|用来|内容|希望)(?:是|为|[：:]|\s)/u.source,'u');

/** Read the requested output before subject words such as 旅游 or 机票.
 * Quoted material, a rejected format and the old half of “把 X 改成 Y” are not commands. */
export function intentText(text:string,quote=' '){
  return text.trim().normalize('NFKC').replace(/[《「“‘"][^》」”’"\n]{1,160}[》」”’"]/gu,quote)
    .replace(/(?:不要|不用|无需|别(?:再|查|做|写|看|给|找|推荐|生成)|不生成|不做|不想|先不|暂不|不需要)[^,。;!?\n]{0,32}?(?=,|。|;|!|\?|只|改成|换成|而是|$)/gu,'')
    .replace(/^[,\s。;!?]+/u,'');
}

export function requestedChannel(text:string):ChatChannel|undefined{
  const s=intentText(text);
  if(!s)return;
  const output=s.split(switchTo);
  for(let i=output.length-1;i>0;i--){
    const named=namedChannel(output[i].slice(0,18).split(/[,。;!?\n]/)[0]);
    if(named)return named;
  }
  if(brief.test(s)&&!reports.test(s)||/(?:向|给|跟).{0,8}(?:领导|老板|高层|经理|团队|上级).{0,10}(?:汇报|简报)/.test(s))return 'briefing';
  if(reports.test(s)||research.test(s))return 'research';
  if(management.test(s)||projectReview.test(s))return /总结|回顾|复盘/.test(s)?'briefing':'management';
  if(trip.test(s))return 'travel';
  const suggestion=suggestOutcomeTemplate('',s);
  return suggestion==='notebook'?undefined:suggestion;
}

export function wantsDocument(text:string){
  const s=intentText(text);
  return (makeReport.test(s)||/(?:做|写|制作|起草|生成|编制|整理成|改成|转成|给我|制定).{0,30}项目(?:管理|计划|看板)/u.test(s))
    &&!/(?:怎么写|写法|模板|例子|范文|只[看要]提纲|打开|新建|保存到)/u.test(s);
}

// A suggested topic alone is too weak to open an editor. Reserve the direct
// path for a creation or conversion with an explicit output at the end.
export function namedDraft(text:string,channel?:ChatChannel){
  const s=intentText(text).replace(/[。!]+$/u,'');
  const action=s.match(switchTo);
  if(!channel||!action||!s.endsWith(channelNames[channel]))return false;
  const before=s.slice(0,action.index);
  return /^(?:请|帮我|麻烦|\s)*$/u.test(before)||usesPriorMaterial(s);
}

export const usesNoteBody=(text:string)=>/(?:这(?:篇|条|份|次|趟|个)?|当前|本次|本篇|这次的|上面的|现有|原来的|结合|根据|按照|参考|把|将)(?:笔记|正文|原文|文档|行程|旅行|原稿)/.test(text);
export const mentionsLastAnswer=(text:string)=>/刚才|上一?[轮条版]|前面/.test(text);
export const usesLastAnswer=(text:string)=>mentionsLastAnswer(text)||!usesNoteBody(text)&&usesPriorMaterial(text);
export const usesPriorMaterial=(text:string)=>usesNoteBody(text)||/刚才|上(?:一?[轮条版段篇]|面|述)|前面|这(?:些|个|次的|里的)?(?:对话|内容|材料|结论|草稿|答复|报告|汇报|方案)|这(?:篇|份|段|版)|当前对话|(?:根据|参考).{0,10}(?:对话|内容|材料|结论|报告)/.test(text)||
  /(?:^(?:请|帮我|再|直接)*|(?:把|将).{0,18})(?:改|整理|写|转换?|做)[成为]/.test(text);

export function previousChannel(studio:Studio):ChatChannel|undefined{
  const last=[...studio.turns].reverse().find(t=>!t.error&&!t.stopped&&(t.result||t.candidates));
  return last&&turnChannel(last)|| (studio.kind==='travel'?'travel':editionChannel(studio.work?.edition?.kind)||
    (studio.format==='研究报告'?'research':studio.format==='工作汇报'?'briefing':studio.format==='项目管理'?'management':undefined));
}
export function turnChannel(turn:StudioTurn):ChatChannel|undefined{
  return isChannel(turn.channel)?turn.channel:turn.mode==='write'||turn.mode==='note'?editionChannel(turn.work?.action):'travel';
}

// The data query and the answer format are distinct. A combined query keeps each part.
export type AnswerProfile=ChatChannel|'reference';
export function workspaceChannels(query:Query):AnswerProfile[]{
  if(isChannel(query.channel))return [query.channel];
  if(query.parts)return [...new Set(query.parts.flatMap(workspaceChannels))];
  const requested=requestedChannel(query.text);
  if(requested&&wantsDocument(query.text))return [requested];
  if(query.kind==='summary')return ['briefing'];
  if(query.kind==='travel'||query.kind==='management')return [query.kind];
  if(requested)return [requested];
  if(query.kind==='reference')return ['reference'];
  if(query.kind==='tasks'||query.kind==='projects')return ['management'];
  return [];
}
