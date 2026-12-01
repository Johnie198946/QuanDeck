import {readTaskBriefFields,type TaskBriefFields} from './taskBriefFields';

export type BriefConversation =
  | {kind:'question';question:string;options:string[]}
  | {kind:'proposal';title:string;fields:TaskBriefFields};

export const asksForTaskBrief = (question:string) =>
  /(?:填写|填好|填入|填充|帮我填|补全|生成|整理).{0,20}(?:任务|内容|字段|背景|方案|输出物|验收标准)|(?:根据|基于).{0,18}项目说明.{0,18}(?:填|写|生成)/u.test(question);

export function readBriefConversation(text:string): BriefConversation | undefined {
  const block=/\x60{3}quandeck-brief\s*\n([\s\S]*?)\n\x60{3}/u.exec(text);
  if (!block) return;
  let value;
  try {value=JSON.parse(block[1]);} catch {throw Error('Agent 返回的任务卡片格式不正确，请重试。');}
  if (value?.kind==='question' && typeof value.question==='string' && value.question.trim() &&
      value.question.length<=300 && Array.isArray(value.options) && value.options.length>=2 &&
      value.options.length<=5 && new Set(value.options.map((option:unknown)=>typeof option==='string' ? option.trim() : option)).size===value.options.length && value.options.every((option:unknown)=>typeof option==='string' && option.trim().length>0 && option.length<=160))
    return {kind:'question',question:value.question.trim(),options:[...new Set<string>(value.options.map((option:string)=>option.trim()))]};
  if (value?.kind==='proposal' && typeof value.title==='string' && value.title.trim() && value.title.length<=120) {
    const fields=readTaskBriefFields(value);
    if (fields.background && fields.plan && fields.deliverable && fields.criteria.length)
      return {kind:'proposal',title:value.title.trim(),fields};
  }
  throw Error('Agent 回复里缺少可用的任务字段或选项，请重试。');
}
