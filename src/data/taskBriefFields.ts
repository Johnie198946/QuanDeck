import { hashText } from './contentHash';
import type { ProjectCollectionItem } from './projections/projectSpaceCollection';

/** Copy only the visible excerpt. Files stay in the collection. A title match
 * alone cannot attribute a task to one of several similar saved items. */
export function collectionTaskReference(projectId: string, item: Pick<ProjectCollectionItem, 'id' | 'title' | 'text' | 'files'>) {
  const title = item.title.trim().slice(0, 160).replace(/[\uD800-\uDBFF]$/, '') || '未命名资料';
  const text = item.text.trim().replace(/!?\[([^\]]*)\]\((?:attachment:|data:|blob:)[^)]*\)/gi, '$1');
  const excerpt = text.length > 5000 ? text.slice(0, 5000).replace(/[\uD800-\uDBFF]$/, '') + '…（节选）' : text;
  const background = ['来自项目收藏《' + title + '》', excerpt, item.files?.length ? '附件保留在项目收藏中。' : ''].filter(Boolean).join('\n');
  return { background, fingerprint: hashText(JSON.stringify([projectId, item.id, background])) };
}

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
  collectionFingerprint?: string;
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
  const ref = value.collectionFingerprint;
  return {...(typeof ref === 'string' && /^[a-f0-9]{64}$/.test(ref) && {collectionFingerprint:ref}),
    background:field('background'),plan:field('plan'),deliverable:field('deliverable'),
    criteria:value.criteria.map(item=>item.trim()).filter(Boolean)};
}

export function briefOriginal(title:string, brief:TaskBriefFields) {
  return [title,brief.background && '背景：'+brief.background,brief.plan && '方案：'+brief.plan,
    brief.deliverable && '输出物：'+brief.deliverable,brief.criteria.length && '验收标准：\n'+brief.criteria.join('\n')].filter(Boolean).join('\n\n');
}
