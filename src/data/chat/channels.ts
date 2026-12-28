import {sameMethodScope} from '../requestMethods';
import {intentText,requestedChannel,switchTo,wantsDocument} from '../requestRouting';
import type {OutcomeNoteTemplate} from '../outcomeNoteTemplate';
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

export {intentText,requestedChannel,wantsDocument} from '../requestRouting';

/** A standalone switch only sets the next draft. It must not run a query or create a note. */
export function channelSwitch(text:string):ChatChannel|'auto'|undefined{
  const name=text.trim().match(/^(?:请|帮我|麻烦)?(?:切换?[到为回]|换[到成回]|转到|进入)\s*[「“《"]?(自动识别|自动|研究报告|旅行规划|工作汇报|项目管理)[」”》"]?(?:频道|模式)?[。！!]?$/u)?.[1];
  if(name?.startsWith('自动'))return 'auto';
  if(name)return (Object.keys(channelNames) as ChatChannel[]).find(k=>channelNames[k]===name);
}

// The same explicit commands must survive both the intake and chat routers.
export const dispatchRequest=/(?:派发|派给|交给|安排给|派工|分派).{0,18}(?:Agent|智能体|Codex|Claude)|(?:派发|执行|继续执行)(?:这个|这条|已有的)?任务/iu;
export const newProject=/(?:新建|建|创建|新增|添加|建立)(?:一个|个|我的)?(?:新)?项目(?!任务|进展|资料|计划|台账|成员)/u;
export const projectWithGoal=new RegExp('^(?:请|帮我|请你|给我|麻烦|我想|我要|先|再|\\s)*'+newProject.source+
  /[^，,。；;\n]*[，,。；;\n]\s*(?:目标|用来|内容|希望)(?:是|为|[：:]|\s)/u.source,'u');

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
  if(last&&studio.kind==='note'&&(!sameMethodScope(last,studio)||last.dismissed||last.memoryOmitted||last.direct||last.workspace||last.methodPlan?.stage==='clarify'))return;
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
