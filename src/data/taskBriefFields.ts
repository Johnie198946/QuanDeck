export const automaticAcceptanceCriterion = '根据任务目标拟定可核验的标准，逐项核对成果并说明依据。';

export function isDefaultAcceptanceCriterion(text: string) {
  return text === automaticAcceptanceCriterion || text === '交付内容满足任务目标，并由负责人核对。' ||
    text === '完成本任务目标，并给出可核对的成果与交接说明';
}

export interface TaskBriefFields {
  background: string;
  plan: string;
  deliverable: string;
  criteria: string[];
}

export function readTaskBriefFields(input: unknown): TaskBriefFields {
  if (!input || typeof input !== 'object') throw Error('任务内容格式无效。');
  const value = input as Record<string, unknown>;
  const field = (key: string) => {
    if (typeof value[key] !== 'string' || value[key].length > 6000) throw Error('单个任务字段最多 6000 字。');
    return value[key].trim();
  };
  if (!Array.isArray(value.criteria) || value.criteria.length > 50 ||
      value.criteria.some(item => typeof item !== 'string' || item.length > 2000)) throw Error('验收标准最多 50 条，每条最多 2000 字。');
  return {background:field('background'),plan:field('plan'),deliverable:field('deliverable'),
    criteria:value.criteria.map(item=>item.trim()).filter(Boolean)};
}

export function briefOriginal(title:string, brief:TaskBriefFields) {
  return [title,brief.background && '背景：'+brief.background,brief.plan && '方案：'+brief.plan,
    brief.deliverable && '输出物：'+brief.deliverable,brief.criteria.length && '验收标准：\n'+brief.criteria.join('\n')].filter(Boolean).join('\n\n');
}
