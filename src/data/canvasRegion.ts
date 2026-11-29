import type { CanvasPoint, InspirationBoard } from './inspirationCanvas';

export interface CanvasRunScope { nodeIds: string[]; linkIds: string[] }
export interface CanvasBounds { left: number; top: number; right: number; bottom: number }
export function dragBounds(a: CanvasPoint, b: CanvasPoint): CanvasBounds {
  return {left:Math.min(a.x,b.x), top:Math.min(a.y,b.y), right:Math.max(a.x,b.x), bottom:Math.max(a.y,b.y)};
}
function contains(outer: CanvasBounds, inner: CanvasBounds | undefined) {
  return inner !== undefined && inner.left >= outer.left && inner.top >= outer.top &&
    inner.right <= outer.right && inner.bottom <= outer.bottom;
}

export function regionResultIds(board: InspirationBoard, scope: CanvasRunScope): string[] {
  const selected = new Set(scope.nodeIds);
  const inside = new Set(scope.linkIds);
  const next = new Map<string,string[]>();
  for (const edge of board.links) {
    if (!inside.has(edge.id) || !selected.has(edge.from) || !selected.has(edge.to)) continue;
    if (!next.has(edge.from)) next.set(edge.from, []);
    next.get(edge.from)!.push(edge.to);
  }
  const queue = board.nodes.filter(node => selected.has(node.noteId) && node.methodCall).map(node => node.noteId);
  const seen = new Set(queue);
  const reached = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    for (const id of next.get(queue[i]) ?? []) {
      reached.add(id);
      if (!seen.has(id)) { seen.add(id); queue.push(id); }
    }
  }
  return board.nodes.filter(node => node.resultCard && reached.has(node.noteId)).map(node => node.noteId);
}

/** Check the rendered wire including backward bends and its label, not just the end ports. */
export function enclosedRunScope(board: InspirationBoard, box: CanvasBounds, cards: Map<string, CanvasBounds>,
  wires: Map<string, CanvasBounds>): CanvasRunScope | undefined {
  const nodeIds = board.nodes.filter(node => contains(box, cards.get(node.noteId))).map(node => node.noteId);
  const inside = new Set(nodeIds);
  const linkIds = board.links.filter(edge => inside.has(edge.from) && inside.has(edge.to) && contains(box,wires.get(edge.id))).map(edge => edge.id);
  const scope = {nodeIds,linkIds};
  return regionResultIds(board,scope).length ? scope : undefined;
}
