import { createWorkflowCard } from './canvasCards';
import {isCanvasMethodResult, type CanvasMethodResult} from './canvasMethod';
import { connectInspirations, type InspirationBoard } from './inspirationCanvas';
import type { KnowledgeLibrary } from './knowledgeNotes';
import { editableMethodBoard, methodBoards } from './methodBoards';
import type { OutputAttachment } from './types';

import {regionResultIds, type CanvasRunScope} from './canvasRegion';

export function canvasRunIssue(board: InspirationBoard): string {
  return board.links.length ? '' : '先连接两张卡片，再运行画布。';
}

/** Resolve the whole selected board from storage. Coordinates do not affect the calculation. */
export function canvasWorkflowPlan(library: KnowledgeLibrary, boardId: string, scope?: CanvasRunScope) {
  const entry = methodBoards(library).find(board => board.id === boardId);
  if (!entry) throw Error('画布已移除。');
  const issue = canvasRunIssue(entry.board);
  if (issue) throw Error(issue);
  let included = entry.board.nodes;
  let links = entry.board.links;
  let outputIds: Set<string> | undefined;
  if (scope !== undefined) {
    if (!scope || !Array.isArray(scope.nodeIds) || !Array.isArray(scope.linkIds)) throw Error('局部运行选区无效。');
    const nodeIds = new Set(scope.nodeIds), linkIds = new Set(scope.linkIds);
    included = included.filter(n => nodeIds.has(n.noteId));
    links = links.filter(e => linkIds.has(e.id) && nodeIds.has(e.from) && nodeIds.has(e.to));
    if (included.length !== nodeIds.size || links.length !== linkIds.size) throw Error('选中卡片或连线已变更，请重新框选。');
    outputIds = new Set(regionResultIds(entry.board,scope));
    if (!outputIds.size) throw Error('请完整框住相连的方法、连线和输出结果卡。');
  }
  const available = new Map(library.notes.map(note => [note.id, note]));
  const notes = new Map<string, {id:string; title:string; body:string; revision:number; attachments:OutputAttachment[]}>();
  const files = new Map<string, OutputAttachment>();
  function addFile(file: OutputAttachment) {
    files.set(file.id, file);
  }
  function addNote(id: string) {
    if (notes.has(id)) return;
    const note = available.get(id);
    if (!note || note.archivedAt) throw Error('有卡片引用的笔记已移除或归档，请更新卡片后重试。');
    notes.set(id, {id, title:note.title, body:note.body, revision:note.revision, attachments:note.attachments});
    note.attachments.forEach(addFile);
  }
  const cards = included.map(({x, y, ...card}) => {
    if (!card.idea && (available.has(card.noteId) || !(card.dataset || card.configuration || card.resultCard || card.methodCall))) addNote(card.noteId);
    if (card.idea?.source) addNote(card.idea.source.noteId);
    if (card.idea?.method?.sourceNote) addNote(card.idea.method.sourceNote.id);
    const reference = card.idea?.reference;
    if (reference && 'file' in reference) addFile(reference.file);
    for (const source of card.dataset?.sources ?? []) {
      if (source.kind === 'note') addNote(source.noteId);
      if (source.kind === 'file') addFile(source.file);
    }
    if (card.resultCard?.failure) {
      const {failure, ...input} = card.resultCard;
      return {...card, resultCard: input};
    }
    return card;
  });
  const targets = cards.filter(card => card.resultCard && (!outputIds || outputIds.has(card.noteId))).map(card => ({
    id:card.noteId, title:card.displayTitle || card.idea?.title || '运行结果', expectation:card.resultCard!.expectation,
  }));
  return {id:boardId, title:entry.title, cards, links, notes:[...notes.values()], files:[...files.values()], targets};
}

export function saveCanvasWorkflowResults(library: KnowledgeLibrary, boardId: string, expected: string, results: CanvasMethodResult[], scope?: CanvasRunScope) {
  const plan = canvasWorkflowPlan(library, boardId, scope);
  if (JSON.stringify(plan) !== expected) throw Error('运行期间卡片、连线或引用的笔记已变更，请重新运行。');
  if (results.length !== Math.max(1, plan.targets.length) || !results.every(isCanvasMethodResult)) throw Error('Agent 结果格式或数量与结果卡不符。');
  const board = editableMethodBoard(library, boardId);
  const ids = plan.targets.map(t => t.id);
  if (!ids.length) {
    const id = crypto.randomUUID();
    createWorkflowCard(board,'result',id,'运行结果');
    const linked = new Set(board.links.flatMap(edge => [edge.from, edge.to]));
    const outgoing = new Set(board.links.map(edge => edge.from));
    const ends = plan.cards.filter(card => linked.has(card.noteId) && !outgoing.has(card.noteId));
    // In a fully cyclic workflow there is no unique end. Use its method(s) as the output port.
    const producers = ends.length ? ends : plan.cards.filter(card => linked.has(card.noteId) && card.methodCall);
    for (const producer of producers.length ? producers : [plan.cards.find(card => linked.has(card.noteId))!]) {
      connectInspirations(board, producer.noteId, id);
    }
    ids.push(id);
  }
  ids.forEach((id, index) => {
    const card = board.nodes.find(node => node.noteId === id)!;
    delete card.resultCard!.failure;
    card.resultCard!.result = results[index];
  });
  return {resultIds:ids};
}
