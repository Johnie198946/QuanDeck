/** Persist semantic intent only. Components, HTML and executable templates are never command fields. */
export const outcomeNoteTemplates = ['notebook', 'travel', 'briefing', 'research', 'management'] as const;
export type OutcomeNoteTemplate = typeof outcomeNoteTemplates[number];

export function isOutcomeNoteTemplate(value: unknown): value is OutcomeNoteTemplate {
  return outcomeNoteTemplates.some(template => value === template);
}

export const templateLabels:Record<OutcomeNoteTemplate,string>={
  management:'项目管理',travel:'旅行攻略',briefing:'阶段性业务汇报',research:'研究笔记',notebook:'通用笔记',
};

/** A visible suggestion while creating the project. Never reclassify an existing
 * workspace from an imported file or an Agent response. */
export function suggestOutcomeTemplate(name:string,goal:string):OutcomeNoteTemplate|undefined{
  const intent=[goal.trim(),name.trim()].filter(Boolean).join(' ');
  if(!intent||/(?:不用|无需|不要|不做|不必).{0,8}(?:管理|跟踪|追踪|汇报|研究|旅行)/u.test(intent))return;
  if(/项目管理|进[度展程]跟[踪进]|[追跟]踪.{0,18}(?:项目|任务|进[度程展])|项目进[度展]管理|持续(?:跟进|跟踪|推进|更新)|里程碑|管[理好].{0,8}(?:任务|进度|待办)|(?:任务|资料).{0,8}(?:统筹|管理)|项目台账|project management|track (?:the )?progress/iu.test(intent))return 'management';
  if(requestsHtmlBrief(goal)||/工作汇报|业务汇报|阶段汇报|管理层简报/u.test(intent))return 'briefing';
  if(travelName.test(name)||/旅游攻略|旅行攻略|出游|行程规划|规划.{0,16}行程/u.test(goal))return 'travel';
  if(/研究报告|研究笔记|课题研究|文献综述|市场调研|竞品调研/u.test(intent))return 'research';
}

interface TemplateOwner { outcomeNoteTemplate?: OutcomeNoteTemplate }
interface ProjectIntent extends TemplateOwner { name?:string }
interface TaskIntent extends TemplateOwner { title?:string; originalTitle?:string; brief?:{deliverable:string} }

function explicitTemplate(project:TemplateOwner,tasks:readonly (TemplateOwner | undefined)[]) {
  if (isOutcomeNoteTemplate(project.outcomeNoteTemplate)) return project.outcomeNoteTemplate;
  const first = tasks[0]?.outcomeNoteTemplate;
  if (isOutcomeNoteTemplate(first) && tasks.every(task=>task?.outcomeNoteTemplate===first)) return first;
}

const travelName = /旅行|旅游|旅遊|自由行|自驾游|行程(?:攻略|计划|安排|规划|总表|表|\s*$)|[一二两三四五六七八九十\d]+日游|\b(?:trip|itinerary|vacation)\b/iu;
const htmlDocument = /HTML\s*(?:格式\s*)?(?:的\s*)?(?:汇报|简报|报告|笔记|briefing\b|brief\b|report\b|note\b)/iu;
const requestVerb = /(?:生成|交付|输出|制作|做成|写成|编写|撰写|整理成|导出|deliver|generate|create|produce|write)\s*(?:(?:一[篇份个页]|单页|独立|完整|an?)\s*)*$/iu;
const alternativeDeliverable = /(?:\b(?:pdf|docx?|xlsx?|pptx?|markdown|csv|json)\b|Word文档|演示文稿|编辑器|生成器|源代码|源码|代码库|网页组件|应用程序)/iu;
const negativeRequest = /(?:不要|不用|不必|无需|禁止|取消|请勿|避免|不再|别|without|instead of|do not|don't)/iu;

function requestsHtmlBrief(text:string) {
  return text.split(/[。！？.!?；;，,\n]/u).some(clause=>{
    const match=htmlDocument.exec(clause);
    if(!match || negativeRequest.test(clause))return false;
    const suffix=clause.slice(match.index+match[0].length).trim();
    if(/^(?:的)?(?:编辑器|生成器|组件|源码|源代码|代码|工具|软件)/u.test(suffix))return false;
    const prefix=clause.slice(0,match.index).trim();
    return requestVerb.test(prefix) || clause.trim()===match[0];
  });
}

/** Source requests, never generated output, may declare the format of an untyped legacy task. */
function requestedBriefing(project:ProjectIntent,tasks:readonly (TaskIntent | undefined)[]): 'briefing' | undefined {
  if(travelName.test(project.name??'') || tasks.some(task=>!task || task.outcomeNoteTemplate))return;
  if(requestsHtmlBrief(project.name??''))return 'briefing';
  if(tasks.length && tasks.every(task=>{
    const deliverable=task?.brief?.deliverable.trim();
    if(deliverable && requestsHtmlBrief(deliverable))return true;
    if(deliverable && (alternativeDeliverable.test(deliverable) || negativeRequest.test(deliverable) && /html/iu.test(deliverable)))return false;
    return requestsHtmlBrief(task?.title??'') || requestsHtmlBrief(task?.originalTitle?.split('\n')[0]??'');
  }))return 'briefing';
}

export function declaredOutcomeTemplate(project:ProjectIntent,tasks:readonly (TaskIntent | undefined)[]) {
  return explicitTemplate(project,tasks) ?? requestedBriefing(project,tasks);
}

/** Old projects may have a saved travel plan or map-rich collection, but no discriminator. */
export function projectOutcomeTemplate(
  project: TemplateOwner & {name: string},
  tasks: readonly TaskIntent[],
  collection: readonly {text: string}[],
  hasPlan: boolean,
): OutcomeNoteTemplate {
  const declared = explicitTemplate(project, tasks);
  if (declared) return declared;
  if (hasPlan) return 'travel';
  if (collection.length && travelName.test(project.name)) return 'travel';
  if (collection.some(item => /#qd-itinerary-v1=|https?:\/\/(?:www\.)?google\.[^/\s]+\/maps\/dir\//i.test(item.text))) return 'travel';
  return requestedBriefing(project,tasks) ?? 'notebook';
}
