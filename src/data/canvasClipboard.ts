import { insertInspiration, type InspirationBoard, type InspirationNode } from './inspirationCanvas';

export interface CopiedCanvasCard { node: InspirationNode; title: string; originalNoteId?: string }
export const canvasCardMime = 'application/x-quandeck-canvas-card';
// The OS clipboard carries a reference, avoiding exposure of attached project files to unrelated apps.
let copied: {token: string; card: CopiedCanvasCard} | undefined;
export function copyCanvasCard(card: CopiedCanvasCard) {
  copied = {token:crypto.randomUUID(), card:structuredClone(card)};
  return copied.token;
}
export function readCopiedCanvasCard(token: string) {
  return copied && token === copied.token ? copied.card : undefined;
}
export function pasteCanvasCard(board: InspirationBoard, card: CopiedCanvasCard) {
  const node = structuredClone(card.node);
  node.noteId = 'card-' + crypto.randomUUID();
  const names = new Set(board.nodes.map(item => item.displayTitle || item.idea?.title));
  let title: string;
  for (let i = 2; ; i++) {
    const suffix = ' ' + i;
    title = card.title.slice(0,240 - suffix.length) + suffix;
    if (!names.has(title)) break;
  }
  if (node.displayTitle || !node.idea) node.displayTitle = title;
  else node.idea.title = title;
  if (node.methodCall) delete node.methodCall.result;
  if (node.resultCard) node.resultCard = {expectation:node.resultCard.expectation};
  // A legacy note node uses its note ID as its card ID. Preserve its live input after allocating a new ID.
  if (card.originalNoteId) {
    node.dataset ??= {sources:[]};
    if (!node.dataset.sources.some(source => source.kind === 'note' && source.noteId === card.originalNoteId)) {
      node.dataset.sources.push({kind:'note', id:crypto.randomUUID(), noteId:card.originalNoteId});
    }
  }
  insertInspiration(board,node.noteId);
  const slot = board.nodes[board.nodes.length-1];
  board.nodes[board.nodes.length-1] = {...node, x:slot.x, y:slot.y};
  return node.noteId;
}
