import {briefOriginal} from './taskBriefFields';
import {MAX_PARTICIPANTS,type ParallelPlan} from './parallelTask';
import type {Task} from './types';
import type {RuntimeAssistReceipt} from './runtimeContracts';

export type DispatchMode='auto'|'single';
export interface AgentPin {id:string; profile:string}
export interface TaskRouting {
  mode:DispatchMode|'manual';
  reason:string;
  /** Frozen identities, never credentials. A new account cannot silently inherit a running task. */
  pool:AgentPin[];
  handoffDisabled?:boolean;
  reference?:string;
  planner?:Pick<RuntimeAssistReceipt,'sourceSessionId'|'tool'|'actualTokens'|'finishedAt'>;
  pause?:{sessionId:string; message:string};
}
export interface WorkSplit {parts:string[]; reason:string; consult?:boolean; fixed?:boolean}
const serial='这项工作需要按顺序完成';
const simple='一位 Agent 可以直接完成';
const joint='各部分可以独立完成，最后统一核对';
const onlyOne=/(?:不(?:需要|要|用|允许)?|禁止|无需|别)(?:再|自动)?(?:并行|并发|拆分|分工|多[个位]?\s*agent)|单(?:人|个\s*agent|线程)执行|串行|(?:just|only|use)\s+(?:a\s+)?(?:single|one)\s+agent|do not (?:split|parallelize)/iu;
const sequential=/(?:先[^。\n]{1,180}(?:再|然后|接着|才能)|依次|然后|接下来|根据(?:该|上一步|分析|前述|其)?结果|据此|按(?:照)?顺序|逐步执行|等待.{0,24}(?:之后|完成|确认)|完成后|基于(?:前者|上一步|第一步|该结果)|\b(?:then|afterwards|one by one|sequentially|depends on)\b)/iu;
const sideEffects=/(?:下单|预订|订票|买票|支付|付款|转账|退款|发(?:送|布)(?:给|到|一封|邮件|短信|消息|线上|生产)|发邮件|发送(?:一份|一封)?(?:邮件|信息)|部署|上线|删除|清空|迁移数据库|推送|提交代码|合并到|覆盖原|修改同一|直接执行|\b(?:deploy|publish|pay|delete|purchase|book a|git push|send (?:the |an? )?(?:email|message))\b)/iu;
const independent=/并行|并发|分别|分工|各自|分头|同时|独立(?:检查|核对|分析|调研|复核)|并且|多(?:个|位)?\s*agent|\b(?:in parallel|independently|concurrently|separately)\b/iu;
const effort=/(?:分析|研究|调研|策划|策略|方案|规划|报告|论证|审计|评估|设计|重构|对比|比较|选型|实现|开发|构建|核查|可行性|风险|估算|竞品|预算|行程|搭建|调查|\b(?:build|design|investigate|implement|research|analyse|analyze|compare|evaluate|audit|strategy|plan|report|review)\b)/iu;
const research=/(?:调研|研究|选型|对比|比较|比较一下|竞品|横评|比选|\b(?:compare|research|benchmark)\b)/iu;
const simpleEdit=/^(?:请|帮我|麻烦|请你|给我|把|将|\s)*(?:翻译|润色|改写|缩写|扩写|总结|概括|提炼|解释|转写|校对|纠正|拼写|改个|重命名|转成|修改标题|查一下|回答|列出|合成一句|整理成一句|translate\b|summarize\b|rewrite\b|rename\b|explain\b)/iu;
const acts=/(?:调研|分析|收集|搜集|整理|核对|查证|核查|查询|查找|检查|研究|设计|实现|开发|测试|撰写|编写|写出|绘制|生成|做出|制定|梳理|制作|评估|估算|计算|核算|审计|排查|输出|对比|调查|复核|验证|搭建|审阅|给出|比较|预算|对照|规划|\b(?:design|implement|prepare|build|draft|compare|research|analyze|test|check|review|audit|assess|evaluate|write|verify)\b)/iu;
const endSummary=/(?:[,，。；;]\s*)?(?:并|再|然后|最后|最终|之后|并在最后|and\s+then|then)?\s*(?:统一|一起|综合)?(?:汇总|汇成|整合|合并成|归纳为|整理成一份|synthesize\b|combine into\b|consolidate\b)[^。；;\n]*$/iu;
const finalIntent=/^(?:(?:最后|最终|然后|再|据此|并在最后|并)?(?:统一)?(?:汇总|整合|合并|总结|(?:输出|生成|产出|给出|形成|整理为|写成|撰写)(?:一[张份个条篇]|结论|结果|推荐|报告|建议|对比表)|综合|synthesi[sz]e|consolidate)|(?:最后|最终|据此)(?:输出|给出|做成|整理|形成|生成|完成|撰写))/iu;
const listGoal=/(?:分析|调研|核查|评估|研究|调查|核实|检查|核对|规划|审查|设计|开发|实现|攻略|方案|计划|报告|比较|对比|选型|策划|包含|包括|覆盖|分为|涉及|从|考察|\b(?:review|evaluate|audit|develop|design|compare|check|analyze|research|plan)\b)/iu;
const dimensions=/(?:成本|收益|预算|时间|价格|市场|策略|用户|需求|竞品|风险|技术|渠道|运营|财务|产品|场地|交通|路线|行程|住宿|酒店|门票|景点|饮食|餐饮|文案|测试|架构|前端|后端|接口|安全|性能|数据|方案|可行性|合规|定价|受众|政策|营销|供应商|资源|质量|功能|设计|\b(?:costs?|risks?|marketing|security|performance|users?|design|finance|testing|operations?)\b)/iu;
const commonFolders=/(?:同一(?:个|份)?(?:文件|表格|文档|目录|分支)|原地修改|唯一原件|same (?:file|document|branch))/iu;
const normalize=(s:string)=>s.trim().replace(/^[\s·•*—–-]+|^(?:\(?\d{1,2}[.)、．）]|[一二三四五六七八九][、.])\s*/u,'').trim();
const unique=(values:string[])=>[...new Set(values.map(normalize).filter(s=>s.length>0 && !finalIntent.test(s)))];

/** An explicitly selected short task can be sent as-is. A quoted answer,
 * arbitrary passage, method, attachment or whole document is never a planner prompt. */
export function selectedNoteGoal(task:Task) {
  const work=task.noteWork;
  if(!work?.independent || work.instruction || work.units.length!==1)return;
  const goal=work.units[0].trim();
  if(goal.length>500 || !/^(?:请你?|帮我|需要|完成|调研|比较|对比|分别|同时|并行|分析|检查|评估|核实|核算|整理|设计|规划|实现|开发|研究|调查|核对|review\b|check\b|research\b|compare\b|analyze\b)/iu.test(goal))return;
  return task.inputs?.some(({noteSource:n})=>n?.selection?.quote.trim()===goal &&
    !n.answerRef && !n.receiptSource && !n.ideaRun) ? goal : undefined;
}

export function taskObjective(task:Task) {
  // Only task instructions participate. Documents, quoted notes and project memory are context, never routing commands.
  const notes=task.inputs?.some(row=>!!row.noteSource);
  const suffix=task.brief && briefOriginal('',task.brief);
  const original=task.originalTitle || task.title;
  const primary=notes ? task.noteWork?.instruction || selectedNoteGoal(task) : !task.brief || !suffix ? original :
    original.endsWith('\n\n'+suffix) ? original.slice(0,-suffix.length-2) : task.title;
  const input=(task.inputs??[]).filter(row=>!row.noteSource && !row.annotationSource && !row.continuation &&
    !row.autoReviewCheckpointId && !row.materialRefs?.length && !row.blockedSessionId).map(row=>row.text);
  return [...new Set([primary,task.brief?.plan,task.brief?.deliverable,...input].filter((v):v is string=>!!v?.trim()))].join('\n');
}

export const namedAgent=(goal:string)=>goal.match(/(?:只(?:允许|能|可)?(?:交给|用|使用)|仅(?:限|用|使用))\s*(codex|claude(?: code)?|antigravity|hermes|opencode|workbuddy|dsh)\b|\b(codex|claude(?: code)?|antigravity|hermes|opencode|workbuddy|dsh)\s+only\b/iu)?.slice(1).find(Boolean)?.toLowerCase().replace(' code','');
export const noAutoHandoff=(goal:string)=>!!namedAgent(goal) || /(?:不要|不许|不得|禁止|不允许|别)(?:自动)?(?:切换|换用|换|转交|交接|接力|接手)|(?:do not|don't|no)\s+(?:switch|handoff|failover)/iu.test(goal);

/** Local decisions are cheap and deterministic. Only uncertain, substantial requests
 * are eligible for an isolated semantic classification. */
export function splitObjective(raw:string):WorkSplit {
  if (!raw.trim() || raw.length>12000) return {parts:[],reason:simple,fixed:true};
  const goal=raw.trim().replace(/https?:\/\/[^\s，。；]+/giu,'').replace(/(?:^|\n)\s*>\s*[^\n]*/gu,'');
  const body=goal.replace(endSummary,'').replace(/[，,、。；;.\s]+$/u,'');
  const explicit=independent.test(body);
  if (onlyOne.test(goal) || noAutoHandoff(goal)) return {parts:[],reason:'按要求由一位 Agent 执行',fixed:true};
  if (sideEffects.test(goal) || commonFolders.test(goal) || sequential.test(body))
    return {parts:[],reason:serial,fixed:true};
  if (simpleEdit.test(body) && (!explicit || /[：:“「『《]|\b(?:translate|summarize|rewrite)\b/iu.test(body))) return {parts:[],reason:simple};
  const bullet=/^(?:[-*•]\s*|\(?\d{1,2}[)）、．.]\s*|[一二三四五六七八九][、.])/u;
  const lines=body.split(/\n+|[；;。]+|(?<!\d)(?=\d{1,2}[)、）．])/u).map(s=>s.trim()).filter(Boolean);
  const list=lines.filter(line=>bullet.test(line));
  const cleaned=body.replace(/(?:请|帮我)?(?:并行|并发|分头|分工|分别|同时)(?:处理|完成|执行|安排)?[：:\s]*/gu,'');
  let parts:string[]=[];
  if(list.length>=2 && (explicit || list.every(item=>acts.test(item)))) parts=unique(list);
  if(parts.length<2){
    const chunks=unique(cleaned.split(/[；;。\n]+|[，,]|以及|同时|另外|并且|并(?=核|调|估|计|制|写|分|审|设|开|研|查|测|评|编|收|排|验)|\s+(?:and also|and|also)\s+/iu));
    const actions=chunks.filter(chunk=>acts.test(chunk));
    if(actions.length>=2 && (explicit || chunks.length===actions.length || effort.test(body)))parts=actions;
  }
  if (parts.length<2 && (research.test(body) || explicit || listGoal.test(body))) {
    // Scope titles stay verbatim. Split enumerated subjects, not prose or a chain of dependent actions.
    const groups=cleaned.split(/[：:，,。；;\n]/u).map(phrase=>unique(phrase.split(/、|以及|与|和|及|\s+(?:vs\.?|and|versus)\s+/iu)));
    const group=groups.find(row=>row.length>=2 && row.every(s=>s.length<=90) &&
      (explicit || research.test(body) || row.every(s=>dimensions.test(s) || acts.test(s))));
    if(group){
      const values=unique(group.map((entry,i)=>i?entry:entry.replace(/^(?:(?:请你?|帮我|请帮我|对|从|做一下|并行|分别|分头|独立|同时)\s*)*(?:调研|研究|对比|分析|比较|检查|核对|评估|设计|开发|实现|编写|整理|查找|包含|包括|考察|覆盖|compare|research|analyze|check|build|design|implement)\s*/iu,'')));
      if(values.length>=2)parts=values;
    }
  }
  if(parts.length<2 && explicit && !simpleEdit.test(body)){
    const chunks=unique(cleaned.split(/[；;，,。\n]+/u));
    if(chunks.length>=2 && chunks.every(s=>s.length<=180))parts=chunks;
  }
  if (parts.length>=2 && parts.length<=12 && parts.every(s=>s.length<=300))
    return {parts,reason:joint};
  if (explicit && body.length>3) return {parts:alternativeFocus(body),reason:'按要求交叉核对'};
  const multiple=research.test(body) && /(?:[两二三四五六七八九十几多\d]+[家款个种项处地座套份组位]|竞品|供应商|选型|\b(?:two|three|four|multiple|competitors)\b)/iu.test(body);
  if(multiple && !/^(?:分析|检查|审阅)?(?:这|一)份/u.test(body))
    return {parts:['核对各候选对象的关键事实、指标、来源及可比性','独立核查各候选的局限、隐性成本和实际使用差异，提出选型依据'],reason:'分开核对事实和取舍'};
  return {parts:[],reason:simple,consult:body.length>=18 && effort.test(body)};
}

function alternativeFocus(goal:string) {
  if (research.test(goal)) return ['核查原始资料、关键数据与来源，标明缺口','从反例、风险和适用条件独立核实，给出取舍建议'];
  if (/软件|功能|前端|后端|程序|开发|代码|实现|重构|\b(?:code|api|frontend|backend|implement|build)\b/iu.test(goal))
    return ['实现核心改动并记录改动范围','依据原始需求独立设计测试、查找边界条件和兼容风险，只产出验证材料'];
  return ['依据原始要求完成主要交付并说明依据','独立推演可行性、反例和遗漏，给出具体修正建议'];
}

export function assignmentTexts(parts:string[],limit:number) {
  const count=Math.min(MAX_PARTICIPANTS,limit,parts.length);
  if(count<2)return [];
  const rows=Array.from({length:count},()=>[] as string[]);
  parts.forEach((part,i)=>rows[i%count].push(part));
  const assignments=rows.map(row=>row.join('；'));
  return assignments.every(s=>s.length<=1100)?assignments:[];
}

export function suggestedPlan(agents:ReadonlyMap<string,string>,preferred:string,goal:string):ParallelPlan|undefined {
  const ids=Array.from(agents.keys());
  const first=ids.includes(preferred)?preferred:ids[0];
  const order=[first,...ids.filter(id=>id!==first)];
  const parts=assignmentTexts(splitObjective(goal).parts,ids.length);
  if (!parts.length || !first)return;
  return {coordinatorId:first,assignments:parts.map((instruction,i)=>({agentId:order[i],instruction}))};
}
