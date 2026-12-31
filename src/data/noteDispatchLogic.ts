import { methodBoards, type MethodBoard } from './methodBoards';
import { describeInspiration, NODE_CAPABILITY_LABELS, ONSEN_LABELS, type CanvasIdea, type InspirationNode } from './inspirationCanvas';
import { visibleCanvasScope, type CanvasScope } from './canvasTaskMaterials';
import { formatCanvasCondition } from './canvasLinkConditions';
import { canvasMethodLines } from './canvasMethod';
import type { KnowledgeLibrary } from './knowledgeNotes';

/** The sending dialog shows the exact directed relationships the run will receive. */
export interface NoteLogicStep {
  id: string;
  from: string;
  to: string;
  fromTitle: string;
  toTitle: string;
  fromIdea?: string;
  toIdea?: string;
  label: string;
  detail: string;
}
export interface NoteDispatchSettings { agentId: string; automatic?: true; logic: NoteLogicStep[]; customTags?: string[] }

export function validNoteDispatch(settings: NoteDispatchSettings): boolean {
  if (!settings || (settings.automatic !== undefined && settings.automatic !== true) || typeof settings.agentId !== 'string' || !settings.agentId.trim() || settings.agentId.length > 160 ||
      !Array.isArray(settings.logic) || settings.logic.length > 300) return false;
  const tags = settings.customTags;
  if (tags !== undefined && (!Array.isArray(tags) || tags.length > 50 ||
      tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 1000) ||
      new Set(tags).size !== tags.length)) return false;
  const ids = new Set<string>();
  for (const edge of settings.logic) {
    if (!edge || [edge.id, edge.from, edge.to, edge.fromTitle, edge.toTitle, edge.label].some(
      field => typeof field !== 'string' || !field.trim() || field.length > 1000) ||
      [edge.fromIdea,edge.toIdea].some(value => value !== undefined && (typeof value !== 'string' || value.length > 10000)) ||
      typeof edge.detail !== 'string' || edge.detail.length > 6000 || ids.has(edge.id) || edge.from === edge.to) return false;
    ids.add(edge.id);
  }
  return JSON.stringify([settings.logic,tags]).length <= 64000;
}

function methodDetail(idea?:CanvasIdea) {
  if (!idea) return '';
  const step = idea.method;
  if (!step) return idea.detail;
  return [idea.detail, step.input && '输入：'+step.input, step.output && '输出：'+step.output,
    step.standard && '标准：'+step.standard, step.sourceTitle && '依据：'+step.sourceTitle,
    step.quote, step.url].filter(Boolean).join('\n');
}

export function nodeConfigurationLines(node?: InspirationNode) {
  const config = node?.configuration;
  if (!config) return [];
  const units = {total:'总预算',night:'每晚',person:'每人'};
  return [
    '节点能力：'+NODE_CAPABILITY_LABELS[config.capability],
    config.budget && '预算：'+config.budget.amount+' '+config.budget.currency+'（'+units[config.budget.unit]+'）',
    config.location && '位置（Google Maps 搜索）：'+config.location,
    config.onsen && '温泉偏好：'+ONSEN_LABELS[config.onsen],
    config.requirements && '特殊要求：'+config.requirements,
    config.output && '输出要求：'+config.output,
  ].filter(Boolean) as string[];
}

function canvasNodeLines(node?: InspirationNode) {
  const lines: string[] = [];
  if (node?.resultCard) lines.push('结果卡：'+(node.resultCard.expectation || '沿用方法的预期结果')+'。完整运行结果见任务附件「画布输入.json」。');
  if (node?.dataset) lines.push('数据集：'+node.dataset.sources.length+' 项，完整资料见任务附件「画布输入.json」。');
  if (node?.methodCall) lines.push(canvasMethodLines(node.methodCall).join('\n').slice(0,1800));
  return lines;
}

function nodeDetail(node?: InspirationNode) {
  return [methodDetail(node?.idea), ...nodeConfigurationLines(node), ...canvasNodeLines(node)].filter(Boolean).join('\n');
}

/** Standalone nodes travel through the existing supplementary-instruction field. */
function nodeInstructions(title: string, node: InspirationNode) {
  const parts = [methodDetail(node.idea), ...nodeConfigurationLines(node), ...canvasNodeLines(node)].filter(Boolean);
  if (!parts.length) return [title];
  // Each custom tag has a 1000-character limit. Keep long configurations intact
  // without changing the dispatch schema or cutting off a requirement.
  return parts.flatMap(part => {
    let remaining = [title,part].filter(Boolean).join('：');
    const chunks: string[] = [];
    while (remaining.length) {
      let end = Math.min(1000,remaining.length);
      if (end < remaining.length && /[\uD800-\uDBFF]/u.test(remaining[end-1])) end--;
      chunks.push(remaining.slice(0,end));
      remaining = remaining.slice(end);
    }
    return chunks;
  });
}

function boardLogicGroups(library:KnowledgeLibrary, entry:MethodBoard, template=false) {
  const notes = new Map(library.notes.filter(note => !note.archivedAt).map(note => [note.id, note]));
  const cards = new Map(entry.board.nodes.map(node => [node.noteId, node]));
  const scoped = (id:string) => entry.id === 'default' ? id : entry.id+':'+id;
  const cardTitle = (id:string) => cards.get(id)?.displayTitle || cards.get(id)?.idea?.title || notes.get(id)?.title || '未命名灵感';
  const cardExists = (id:string) => cards.get(id)?.idea || notes.has(id);
  const links = entry.board.links.filter(edge => cardExists(edge.from) && cardExists(edge.to));
  const neighbors = new Map<string, Set<string>>();
  for (const edge of links) for (const [node, other] of [[edge.from,edge.to],[edge.to,edge.from]]) {
    if (!neighbors.has(node)) neighbors.set(node, new Set());
    neighbors.get(node)!.add(other);
  }
  const visited = new Set<string>();
  const groups: {id:string; title:string; noteIds:string[]; steps:NoteLogicStep[]; instructions?:string[]; canvasScope?:CanvasScope}[] = [];
  for (const first of neighbors.keys()) {
    if (visited.has(first)) continue;
    const ids = new Set([first]);
    for (const id of ids) {
      visited.add(id);
      for (const next of neighbors.get(id) ?? []) ids.add(next);
    }
    const cardIds = [...ids].sort();
    const noteIds = [...new Set(cardIds.map(id => cards.get(id)?.idea?.source?.noteId ?? cards.get(id)?.idea?.method?.sourceNote?.id ?? (notes.has(id) ? id : '')).filter(Boolean))];
    const canvasScope = visibleCanvasScope(entry.board,entry.id,template,cardIds);
    const steps = links.filter(edge => ids.has(edge.from)).map(edge => {
      const fromTitle = cardTitle(edge.from);
      const toTitle = cardTitle(edge.to);
      const label = edge.label.trim() || '接着';
      const fromIdea = nodeDetail(cards.get(edge.from));
      const toIdea = nodeDetail(cards.get(edge.to));
      const description = edge.detail.trim() || describeInspiration(fromTitle,toTitle,label);
      const conditions = edge.conditions?.map(formatCanvasCondition).join('、');
      const detail = conditions ? [description, '同时满足：' + conditions].join('\n') : description;
      return { ...(fromIdea && {fromIdea}), ...(toIdea && {toIdea}), id:scoped(edge.id), from:scoped(edge.from), to:scoped(edge.to), fromTitle, toTitle, label,
        detail: detail.length <= 6000 || !conditions ? detail : '完整连线说明和筛选条件见任务附件「画布输入.json」。' };
    });
    const incoming = new Set(steps.map(step => step.to));
    const start = steps.find(step => !incoming.has(step.from)) ?? steps[0];
    groups.push({id:scoped(JSON.stringify(cardIds)),noteIds,steps,canvasScope,title:(entry.id === 'default' ? '' : entry.title+' · ')+start.fromTitle + ' → ' + start.toTitle + (steps.length > 1 ? ' 等 ' + steps.length + ' 条连线' : '')});
  }
  if (template) {
    const isolated=entry.board.nodes.filter(node=>!neighbors.has(node.noteId));
    const instructions=isolated.flatMap(node=>nodeInstructions(cardTitle(node.noteId),node));
    return [{id:'template:'+entry.id,title:'模板 · '+entry.title,noteIds:[...new Set(entry.board.nodes.map(node=>node.idea?.source?.noteId ?? node.idea?.method?.sourceNote?.id ?? (notes.has(node.noteId)?node.noteId:'')).filter(Boolean))],
      steps:groups.flatMap(group=>group.steps), instructions, canvasScope:visibleCanvasScope(entry.board,entry.id,true,entry.board.nodes.map(node=>node.noteId))}];
  }
  for (const node of entry.board.nodes) {
    if (!(node.configuration || node.dataset || node.methodCall || node.resultCard) || neighbors.has(node.noteId) || !cardExists(node.noteId)) continue;
    const sourceId = node.idea?.source?.noteId ?? node.idea?.method?.sourceNote?.id ?? (notes.has(node.noteId) ? node.noteId : '');
    groups.push({id:scoped(JSON.stringify([node.noteId])),title:(entry.id === 'default' ? '' : entry.title+' · ')+cardTitle(node.noteId),
      noteIds:sourceId ? [sourceId] : [],steps:[],canvasScope:visibleCanvasScope(entry.board,entry.id,false,[node.noteId]),instructions:nodeInstructions(cardTitle(node.noteId),node)});
  }
  return groups;
}


export function noteLogicGroups(library:KnowledgeLibrary) {
  const boards=methodBoards(library).flatMap(entry=>boardLogicGroups(library,entry));
  const templates=(library.methodTemplates??[]).filter(template=>template.board.nodes.length).flatMap(template=>boardLogicGroups(library,template,true));
  return [...boards,...templates];
}

export type NoteLogicGroup = ReturnType<typeof noteLogicGroups>[number];

export function findNoteLogicGroups(groups: NoteLogicGroup[], query: string) {
  const normalize = (value:string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu,'');
  const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
  if (!terms.length) return groups;
  const rank = (value:string, term:string) => {
    if (value.includes(term)) return 2;
    let position=0;
    for (const letter of value) if (letter === term[position] && ++position === term.length) return 1;
    return 0;
  };
  return groups.map(group => {
    const title = normalize(group.title);
    const content = [...(group.instructions??[]).map(normalize), ...group.steps.map(step => normalize(
      [step.fromTitle,step.toTitle,step.label,step.detail,step.fromIdea,step.toIdea].filter(Boolean).join(' ')
    ))];
    const matches = terms.map(term => Math.max(rank(title, term) * 2, ...content.map(text => rank(text,term))));
    return {group,score:matches.includes(0) ? 0 : matches.reduce((sum,n)=>sum+n,0)};
  }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score).map(row=>row.group);
}

/** Methods can request a real file even if the original note asks only for an answer. */
export function noteMethodMaterials(steps: NoteLogicStep[] = [], tags: string[] = []) {
  return [...tags, ...steps.flatMap(step=>[step.fromTitle,step.fromIdea,step.label,step.detail,step.toTitle,step.toIdea].filter(Boolean))].join('\n');
}

export function noteLogicPrompt(steps: NoteLogicStep[] = [], tags: string[] = []) {
  if (!steps.length && !tags.length) return '';
  const ideas = new Map<string,string>();
  for (const step of steps) {
    if (step.fromIdea) ideas.set(step.from, step.fromTitle+'：'+step.fromIdea);
    if (step.toIdea) ideas.set(step.to, step.toTitle+'：'+step.toIdea);
  }
  return '\n\n' + [
    '以所选笔记片段作为需求和背景。只完成本次认领事项，运用下列做法形成对应的成果。',
    steps.length && '帮你想 · 执行思路\n' + steps.map(step =>
      '「' + step.fromTitle + '」—' + step.label + '→「' + step.toTitle + '」：' + step.detail).join('\n'),
    ideas.size && '灵感卡片上的要点\n' + [...ideas.values()].join('\n'),
    tags.length && '用户补充\n' + tags.map(tag => '- '+tag).join('\n'),
    '提交前核对选段事实、方法步骤和用户补充是否都落实到答案。缺少的依据请写明；直接给出成果。',
  ].filter(Boolean).join('\n\n');
}
