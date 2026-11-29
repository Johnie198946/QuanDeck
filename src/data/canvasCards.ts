import { emptyCanvasDataset } from './canvasDataset';
import { emptyCanvasMethod } from './canvasMethod';
import { createNodeConfiguration, insertInspiration, NODE_CAPABILITY_LABELS, type InspirationBoard, type NodeCapability } from './inspirationCanvas';
import { createHotelConfiguration, createHotelIdea } from './japanTravelWorkflow';

export type WorkflowCardKind = NodeCapability | 'dataset' | 'method' | 'result';

export function createWorkflowCard(board: InspirationBoard, kind: WorkflowCardKind, id: string, name?: string) {
  if (board.nodes.some(node => node.noteId === id)) throw Error('画布中已有这张卡片。');
  const title = name?.trim() || (kind === 'dataset' ? '数据集' : kind === 'method' ? '方法' :
    kind === 'result' ? '结果' : NODE_CAPABILITY_LABELS[kind]);
  const idea = kind === 'hotel' ? createHotelIdea() : {origin:'manual' as const, title, detail:''};
  const base = name?.trim() || idea.title;
  if (base.length > 240) throw Error('卡片名称最多 240 个字符。');
  const names = new Set(board.nodes.map(node => node.displayTitle || node.idea?.title));
  idea.title = base;
  for (let i = 2; names.has(idea.title); i++) idea.title = base+' '+i;
  insertInspiration(board,id,idea);
  const node = board.nodes.find(item => item.noteId === id)!;
  switch (kind) {
    case 'result': node.resultCard = {expectation:''}; break;
    case 'dataset': node.dataset = emptyCanvasDataset(); break;
    case 'method': node.methodCall = emptyCanvasMethod(); break;
    case 'hotel': node.configuration = createHotelConfiguration(); break;
    default: node.configuration = createNodeConfiguration(kind);
  }
  return node;
}

export function renameCanvasCard(board: InspirationBoard, id: string, expected: string, next: string, originalNoteTitle?: string) {
  const node = board.nodes.find(item => item.noteId === id);
  if (!node) throw Error('这张卡片已删除。');
  const title = next.trim();
  if (!title || title.length > 240) throw Error('请输入不超过 240 个字符的卡片名称。');
  const current = node.displayTitle || node.idea?.title || originalNoteTitle || '原笔记已移除';
  if (current !== expected && current !== title) throw Error('卡片名称刚被修改，请重新打开后再试。');
  if (node.idea) node.idea.title = title;
  else node.displayTitle = title;
}
