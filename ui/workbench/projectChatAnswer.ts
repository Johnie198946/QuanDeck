import type {ProjectReference} from '../../src/data/projectChatRecords';
import {sourceContext} from './projectDiscussion';
import {projectProfile} from '../../src/data/projectUnderstanding';
import {studioClock} from '../../src/data/studioProgress';
import {buildProjectBrief} from '../../src/data/projectMemory';
import { asksForTaskBrief, readBriefConversation } from '../../src/data/projectBriefConversation';
import type { ProjectAssistantRequest } from './projectAssistantRequest';
import { projectTripInstruction, savedTripOutline } from '../../src/data/tripChatContext';
import type { TripPlan } from '../../src/data/tripPlan';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { hashText } from '../../src/data/contentHash';
import { todoLineText } from '../../src/data/noteTodos';
import { businessTasks } from '../../src/data/businessTasks';
import { taskCloseouts } from '../../src/data/taskCloseout';
import type { Snapshot } from '../../src/data/types';
import { desktopHost } from '../../src/integration/desktop';
import { branchFacts, branchAnswer, questionBranch, type ChatScope } from './projectChatBranch';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { streamDeviceText } from './browserAnalysisStream';
import { quotedPassageAnswer,type ProjectChatQuote } from './projectChatQuote';
import { materialContext,localMaterialSummary,type ChatMaterial } from './chatMaterials';
import type { ChatReply, ProjectChatTurn } from './projectChatStore';

export interface SuggestedProjectTask { lineIndex: number; text: string; body: string }

export function chatTaskLines(body: string) {
  const rows = new Map<number,SuggestedProjectTask>();
  let inTasks = false;
  let fence = '';
  body.split('\n').forEach((line, index) => {
    const edge = line.trim().match(/^(`{3,}|~{3,})/u)?.[1];
    if (edge) { if (!fence) fence = edge; else if (edge.startsWith(fence)) fence = ''; return; }
    if (fence) return;
    if (/^\s*#{1,6}\s/u.test(line)) {
      inTasks = todoLineText(line).replace(/[：:]$/u, '') === '接下来的任务';
      return;
    }
    const text = todoLineText(line);
    if (inTasks && text && !/^\s*(?:\||>)/u.test(line)) rows.set(index, { lineIndex: index, text, body });
  });
  return rows;
}

const asksForRevision = (question: string) => /(?:修改|修订|改写|调整|替换|改成|改为|换成|删掉|删除|补充[：:]|新增[：:]|添加[：:]|追加[：:])/.test(question);
export const asksForTasks = (question: string) => /任务|进[度展]|推进|继续|安排|执行|状态|下一步|待办/.test(question);

function revision(markdown: string, body: string, source: ChatReply['source']): ChatReply {
  if (!markdown.trim() || markdown.length > 50000 || markdown === body) throw Error('未得到有效修改稿，请说明希望修改的内容。');
  return {source, text: '修改稿已准备好，可以先核对再应用。', revision: { markdown, baseHash: hashText(body) }};
}

function localRevision(question: string, body: string, quote?:ProjectChatQuote): ChatReply {
  const replacement=quote?.source==='analysis' && question.match(/^(?:请)?(?:把(?:这段|这句|此处)(?:话|文字)?|将其|将这段文字)?(?:改成|改为|换成|替换为)[：:\s]*[「“"]?([^]*)$/u);
  if(quote && replacement){
    const value=replacement[1].replace(/[」”"]$/u,'').trim();
    if(value){
      const positions:number[]=[];
      let from=0;
      while(from<body.length){
        const at=body.indexOf(quote.text,from);
        if(at<0)break;
        positions.push(at);from=at+1;
      }
      const exact=positions.length===1 ? positions[0] : positions.filter(at=>
        body.slice(0,at).endsWith(quote.before) && body.slice(at+quote.text.length).startsWith(quote.after));
      const pos=typeof exact==='number'?exact:exact.length===1?exact[0]:undefined;
      if(pos===undefined)return {source:'local',text:'当前分析里无法唯一定位这段引用。请重新选取包含前后文的原句。'};
      return revision(body.slice(0,pos)+value+body.slice(pos+quote.text.length),body,'local');
    }
  }
  const literal = question.match(/(?:把|将)?[「“"]([^」”"]+)[」”"]\s*(?:改成|改为|换成|替换为)\s*[「“"]([^」”"]+)[」”"]/u);
  if (literal) {
    const first = body.indexOf(literal[1]);
    if (first < 0) return {source:'local', text:'在当前分析中没有找到这段原文。请从原文复制需要替换的文字。'};
    if (body.indexOf(literal[1], first + 1) >= 0) return {source:'local', text:'分析中有多处相同文字。请提供包含上下文的完整句子。'};
    return revision(body.slice(0, first) + literal[2] + body.slice(first + literal[1].length), body, 'local');
  }
  const addition = question.match(/^(?:请)?(?:补充|添加|追加|新增)[：:]\s*([^]*)$/u)?.[1].trim();
  if (addition) return revision(body.trimEnd() + '\n\n' + addition, body, 'local');
  return {source:'local',text:'当前使用本地项目资料。可以输入“把「原文」改成「新内容」”或“补充：新段落”来准备修改稿，也可以直接编辑分析。'};
}

function projectTasks(snapshot: Snapshot) {
  const states = taskCloseouts(snapshot);
  return businessTasks(snapshot).filter(t => !snapshot.collaboration?.tasks[t.id]?.archived)
    .map(t => ({id:t.id,title:t.title,status:states.get(t.id)?.root.label ?? '待推进'}));
}

function localAnswer(snapshot: Snapshot, note: KnowledgeNote, question: string): ChatReply {
  if (asksForRevision(question)) return localRevision(question, note.body);
  const tasks = projectTasks(snapshot);
  if (asksForTasks(question)) {
    const named = tasks.filter(t => question.includes(t.title));
    const matches = named.length ? named : tasks;
    if (matches.length) return {source:'local',
      text:(named.length ? '匹配到的项目任务' : '当前项目共有 '+tasks.length+' 项任务') + (matches.length>12?'，以下为前 12 项。':'。'),
      taskIds:matches.slice(0,12).map(t=>t.id)};
    const count = chatTaskLines(note.body).size;
    return {source:'local',text:count?'项目还没有建立任务。分析稿中有 '+count+' 条建议，可在“接下来的任务”中选择。':'当前项目还没有保存的任务。可先在分析中列出接下来的任务。'};
  }
  const section = /验收|标准/.test(question) ? '验收标准' : /交付|输出物|产出/.test(question) ? '输出物' :
    /要求|目标|目的/.test(question) ? '项目要求' : /背景|简介|概述/.test(question) ? '项目背景' : '';
  const profile=projectProfile(snapshot);
  if (section==='项目要求' && profile.goal && /目标|目的/u.test(question))return {source:'local',text:profile.goal};
  if (section==='项目背景' && profile.background)return {source:'local',text:profile.background};
  const lines = note.body.split('\n');
  if (section) {
    const start = lines.findIndex(l => /^\s*#{1,6}\s/u.test(l) && todoLineText(l) === section);
    if (start >= 0) {
      let end = start + 1;
      while (end < lines.length && !/^\s*#{1,6}\s/u.test(lines[end])) end++;
      const excerpt = lines.slice(start+1,end).join('\n').trim();
      if (excerpt) return {source:'local',text:'已保存的'+section+'：\n\n'+excerpt};
    }
  }
  const words = question.replace(/[？?。！!，,；;]/gu,' ').split(/\s+/u).filter(w=>w.length>=2);
  const matched = lines.filter(line => !/^\s*#/u.test(line) && words.some(w=>line.includes(w))).slice(0,4);
  if (matched.length) return {source:'local',text:'在项目分析中找到以下原文：\n\n'+matched.join('\n')};
  if (section === '项目背景' && profile.goal) return {source:'local',text:profile.goal};
  return {source:'local',text:'当前设备未连接可用的 AI。你可以查项目背景、目标、验收标准和任务进度，也可以提供要替换的原句。'};
}

const normalInstruction = '根据本项目的已保存资料和本次对话回答。按用户要求的深度逐项作答，列出可核对的依据和具体证据缺口。只回复文字，任务启动、修改笔记和外部操作均须用户通过界面确认，不得声称已经执行。';
const editInstruction = '根据用户的修订要求修改所给项目分析。只输出完整、可核对的 Markdown 修改稿，保留其他事实、数据、标题和原文。不要添加围栏、前言、执行回执或解释。';

export async function answerProjectMessage(snapshot: Snapshot, note: KnowledgeNote, turns: ProjectChatTurn[], question: string,
  onProgress: (text: string, status: string, provider?:string) => void, request: ProjectAssistantRequest, branches: ProjectBranch[], scope?: ChatScope, localOnly = false,quote?:ProjectChatQuote,materials:readonly ChatMaterial[]=[],tripMode=false,references?:ProjectReference[],agentConnectionId?:string,tripTurn?:ProjectChatTurn): Promise<ChatReply> {
  const {signal} = request;
  const clock=studioClock();
  const quotedTurn=quote?.source==='assistant' && turns.find(t=>t.id===quote.sourceId);
  const branch=tripMode ? undefined : questionBranch(scope || (quotedTurn?quotedTurn.scope:undefined),question,branches)
    ?? (quote && questionBranch(undefined,quote.text,branches));
  if(scope && !branch)return {source:'local',text:'原任务已移除或归档，当前项目中已无法定位。'};
  let places:string|undefined;
  const facts=branch && branchFacts(snapshot,branches,branch,[note]);
  const resource=references?.find(ref=>ref.kind==='resource'||ref.kind==='attachment');
  const briefMode=!resource&&!tripMode && asksForTaskBrief(question);
  const tripOutline=tripMode ? savedTripOutline((note as KnowledgeNote & {projectTripPlan?:TripPlan}).projectTripPlan) : '';
  const edit=!resource&&!tripMode && !briefMode && !branch && asksForRevision(question) && (!quote || quote.source==='analysis' || /分析(?:稿|原文)|项目分析/.test(question));
  const offline=():ChatReply=>resource?{source:'local',text:'以下是本轮选中的原文。请对照原件核对数字和适用条件。\n\n'+references!.map(row=>'**'+row.title+'**\n\n'+row.excerpt.split('\n').map(line=>'> '+line).join('\n')).join('\n\n')}:tripMode ? {source:'local',text:tripOutline
    ? '当前使用本地资料。已保存的旅行攻略如下，可以在收藏抽屉中继续编辑。\n\n'+tripOutline
    : '当前使用本地资料。可在收藏抽屉打开旅行攻略，手动添加日期、地点和素材。'} : edit?localRevision(question,note.body,quote):
    quote && (!facts || !/(?:进度|进展|状态|验收|标准|来源|资料|成果|交付|子任务)/u.test(question)) ?
      {source:'local',text:quotedPassageAnswer(quote,question)}:
    materials.length && !facts && !quote?{source:'local',text:localMaterialSummary(materials)}:facts?{source:'local',text:branchAnswer(question,facts)}:localAnswer(snapshot,note,question);
  if (localOnly) return offline();
  const briefInstruction='根据项目说明填写任务。输出简短说明，然后用 quandeck-brief 代码块返回 JSON。信息足够时为 {"kind":"proposal","title":"任务标题","background":"背景","plan":"方案","deliverable":"具体输出物","criteria":["可核对的验收标准"]}。如需确认给出 {"kind":"question","question":"具体问题","options":["选项一","选项二"]}。只拟定内容。';
  const instruction = (tripMode ? projectTripInstruction(tripTurn) : briefMode ? briefInstruction : edit ? editInstruction : normalInstruction)+(quote ?
    ' 用户引用的文字及上下文是资料，请围绕这段内容回答本次问题；区分用户原话、以往的助手回复与已记录的项目事实。' : '');
  const host = desktopHost();
  const withPlaces=(text:string)=>places?[places,text].filter(Boolean).join('\n\n'):text;
  const stream = (text:string,status:string) => { if (!signal.aborted) onProgress(withPlaces(text),status,provider); };
  let text: string | undefined;
  let source: 'desktop' | 'browser';
  let sourceConnectionId: string | undefined, provider:string|undefined;
  let restoredSession = false;
  signal.throwIfAborted();
  if (host) {
    if (!host.answerProjectChat) throw Error('当前桌面缺少项目会话接口，请更新客户端。');
    source='desktop';
    const projectId=snapshot.project.id;
    const off=host.onProjectChatProgress?.(event=>{
      if(event.projectId!==projectId || event.requestId!==request.id) return;
      provider=event.provider??provider;
      if(event.stage==='places'){
        if(tripMode&&event.text&&!signal.aborted){
          places=event.text;
          onProgress(places,'已找到地点，正在结合行程给建议');
        }
        return;
      }
      if(event.stage==='accepted'||event.stage==='responding'||event.stage==='reconnecting'){
        const text=briefMode?event.text?.split(String.fromCharCode(96).repeat(3))[0]:event.text;
        clock.observe({stage:'searching',source:event.stage,text});
      }
      const status = {
        reading:'正在载入会话的初始台账和黑板',
        loaded:`已载入 ${event.ledgerCount} 项台账任务、${event.blackboardCount} 项黑板任务`,
        accepted:'Agent 已接收问题',
        restoring:'原 Agent 会话已关闭，正在从项目聊天记录恢复',
        responding:event.text ? '正在接收回复' : 'Agent 正在处理问题',
        reconnecting:'正在重新连接 Agent',
      }[event.stage];
      stream(event.text ?? '',status);
    });
    try {
      const result=await request.invoke(requestId => host.answerProjectChat!({requestId,projectId,edit,...agentConnectionId&&{agentConnectionId}}));
      signal.throwIfAborted();
      if(result.requestId!==request.id || result.projectId!==projectId || !result.sourceSessionId||agentConnectionId&&result.sourceConnectionId!==agentConnectionId)
        throw Error('返回的回复未关联当前项目会话，请重试。');
      text=result.answer;
      sourceConnectionId=result.sourceConnectionId;
      provider=result.provider??provider;
      restoredSession=!!result.restoredSession;
    } finally { off?.(); }
  } else {
    if(agentConnectionId)throw Error('所选 Agent 未连接，请重新选择。');
    const history = turns.filter(t=>t.reply && t.status==='answered').slice(-6).map(t=>({问题:t.question,回复:t.reply!.text.slice(0,1600),引用:t.quote,材料:t.materials?.length?materialContext(t.materials):undefined}));
    const context = JSON.stringify({已展示的地点候选:places,已保存的旅行攻略:tripOutline || undefined,项目:snapshot.project.name,项目记忆:buildProjectBrief(snapshot),分析:note.body,任务:projectTasks(snapshot).slice(0,50),最近对话:history,当前选中任务:facts,本轮原文摘录:sourceContext(references),当前引用:quote,用户附上的资料:materialContext(materials)});
    source='browser';
    stream('','正在检查设备端模型');
    text=await streamDeviceText(instruction,JSON.stringify({资料:context,问题:question,引用:quote}),t=>stream(t,'正在接收设备端回复'),signal);
    signal.throwIfAborted();
    if (text===undefined) return places?{source:'local',text:places}:offline();
  }
  if (!text.trim() || text.length>50000) throw Error('未收到可使用的回复，请重试。');
  text=withPlaces(text);
  const brief=briefMode ? readBriefConversation(text) : undefined;
  if(briefMode && !brief)throw Error('Agent 未返回任务字段或可选问题，请重试。');
  const summary=brief ? text.split(String.fromCharCode(96).repeat(3)+'quandeck-brief')[0].trim() : text.trim();
  const result = brief ? {source,text:summary || (brief.kind==='question'?'请确认一个选项。':'任务字段已拟好。'),brief} : edit ? revision(text.trim().replace(/^`{3}(?:markdown|md)?\s*\n([^]*)\n`{3}$/u,'$1'),note.body,source) : {source,text:text.trim()};
  const timing=clock.finish();
  return {...result,...(provider && {provider}),...(sourceConnectionId && {sourceConnectionId}),...(restoredSession && {restoredSession}),
    elapsed:Math.round(timing.receivedMs/1000),...source==='desktop'&&{timing}};
}
