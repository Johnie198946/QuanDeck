import { NODE_HEIGHT, NODE_WIDTH, type InspirationNode } from '../../src/data/inspirationCanvas';

export function workflowFrames(nodes: InspirationNode[]) {
  const frames = new Map<string, {width:number; height:number}>();
  function compact(node: InspirationNode) {
    return !node.dataset && !node.configuration && !node.methodCall && !node.resultCard;
  }
  const desiredHeight = (node: InspirationNode) => node.methodCall || node.resultCard ? 302 : node.dataset ? 280 : 244;
  for (const node of nodes) {
    let width = 284;
    let height = desiredHeight(node);
    const baseWidth = compact(node) ? 184 : NODE_WIDTH;
    const baseHeight = compact(node) ? 80 : NODE_HEIGHT;
    // Keep the original footprints usable on tightly arranged, manually positioned boards.
    for (const other of nodes) {
      if (other === node) continue;
      const dx = other.x - node.x;
      const dy = other.y - node.y;
      if (dx > 0 && dy < desiredHeight(node) && dy > -desiredHeight(other))
        width = Math.min(width, Math.max(baseWidth, dx - 20));
      if (dy > 0 && Math.abs(dx) < 284)
        height = Math.min(height, Math.max(baseHeight, dy - 18));
    }
    frames.set(node.noteId, {width, height});
  }
  return frames;
}

export const workflowPortOffset = (height:number) => Math.min(76, Math.round(height * .7));
