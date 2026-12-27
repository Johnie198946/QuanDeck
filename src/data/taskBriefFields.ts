import {readPreparedMaterials,type PreparedMaterials} from './taskPreparation';
import {readOutcomeAction,type OutcomeActionSource} from './outcomeActions';
import { hashText } from './contentHash';
import type { ProjectCollectionItem } from './projections/projectSpaceCollection';

/** A source is identified by its project, item, excerpt and original files.
 * Keep the former excerpt-only fingerprint readable for pre-transfer tasks. */
export function collectionTaskReference(projectId: string, item: Pick<ProjectCollectionItem, 'id' | 'title' | 'text' | 'files'>) {
  const title = item.title.trim().slice(0, 160).replace(/[\uD800-\uDBFF]$/, '') || '未命名资料';
  const text = item.text.trim().replace(/!?\[([^\]]*)\]\((?:attachment:|data:|blob:)[^)]*\)/gi, '$1');
  const excerpt = text.length > 5000 ? text.slice(0, 5000).replace(/[\uD800-\uDBFF]$/, '') + '…（节选）' : text;
  const legacy = ['来自项目收藏《' + title + '》', excerpt, item.files?.length ? '附件保留在项目收藏中。' : ''].filter(Boolean).join('\n');
  const previous={background:legacy,fingerprint:hashText(JSON.stringify([projectId,item.id,legacy]))};
  const label=item.id.startsWith('agenda-result:')?'来自日程结果':item.id.startsWith('attachment:')?'项目附件':item.id.startsWith('note-work:')?
    ('document' in item&&item.document?'来自任务原件':'来自任务回执'):'来自项目收藏';
  const background=[label+'《'+title+'》',excerpt].filter(Boolean).join('\n');
  const files=item.files?.map(file=>[file.id,file.name,file.type,file.size,file.sha256]);
  // A change beyond the visible excerpt also invalidates a pending transfer.
  const fingerprint=hashText(JSON.stringify([projectId,item.id,item.title,item.text,files]));
  return {background,previous,fingerprint};
}

// A 6,000-character brief can still identify every selected source, even at
// the 20-source limit. The originals and reference hashes stay unabridged.
export function compactTaskExcerpt(text:string){
  return text.length>290?text.slice(0,284).replace(/[\uD800-\uDBFF]$/u,'')+'…（节选）':text;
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
  materialRefs?:string[];
  materialRequestId?:string;
  preparation?:PreparedMaterials;
  outcomeAction?:OutcomeActionSource;
}

export function readMaterialRefs(input:unknown){
  if(input===undefined)return;
  if(!Array.isArray(input)||!input.length||input.length>20||input.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))
    throw Error('请选择有效的项目资料，一次最多 20 份。');
  return [...new Set<string>(input)];
}

export function readTaskBriefFields(input: unknown, projectId?:string): TaskBriefFields {
  if (!input || typeof input !== 'object') throw Error('任务内容格式无效。');
  const value = input as Record<string, unknown>;
  const field = (key: string) => {
    if (typeof value[key] !== 'string' || value[key].length > 6000) throw Error('单个任务字段最多 6000 字。');
    return value[key].trim();
  };
  if (!Array.isArray(value.criteria) || value.criteria.length > 50 ||
      value.criteria.some(item => typeof item !== 'string' || item.length > 2000)) throw Error('验收标准最多 50 条，每条最多 2000 字。');
  const ref = value.collectionFingerprint;
  const materialRefs=readMaterialRefs(value.materialRefs);
  const request=value.materialRequestId;
  const preparation=readPreparedMaterials(value.preparation,projectId);
  return {...(materialRefs&&{materialRefs}),...(preparation&&{preparation}),
    ...(value.outcomeAction!==undefined&&{outcomeAction:readOutcomeAction(value.outcomeAction)}),
    ...(typeof request==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(request)&&{materialRequestId:request}),
    ...(typeof ref === 'string' && /^[a-f0-9]{64}$/.test(ref) && {collectionFingerprint:ref}),
    background:field('background'),plan:field('plan'),deliverable:field('deliverable'),
    criteria:value.criteria.map(item=>item.trim()).filter(Boolean)};
}

// Direct task creation keeps the original, formatted brief for audit. Only
// remove a suffix we can reproduce exactly, never split arbitrary user text.
export function taskRequestTitle(task:Pick<import('./types').Task,'title'|'originalTitle'|'brief'>) {
  const original=task.originalTitle||task.title;
  const suffix=task.brief&&briefOriginal('',task.brief);
  return suffix&&original.endsWith('\n\n'+suffix)?original.slice(0,-suffix.length-2):original;
}

export function briefOriginal(title:string, brief:TaskBriefFields) {
  return [title,brief.background && '背景：'+brief.background,brief.plan && '方案：'+brief.plan,
    brief.deliverable && '输出物：'+brief.deliverable,brief.criteria.length && '验收标准：\n'+brief.criteria.join('\n')].filter(Boolean).join('\n\n');
}
