import { createWorkflowCard } from './canvasCards';
import { emptyCanvasMethod, type CanvasFilterItem } from './canvasMethod';
import { connectInspirations, NODE_HEIGHT, NODE_WIDTH, type InspirationBoard } from './inspirationCanvas';

const normalized = (name: string) => name.trim().normalize('NFKC').toLowerCase();

export function remainingHotelCandidates(board: InspirationBoard, nodeId: string): CanvasFilterItem[] {
  const node = board.nodes.find(card => card.noteId === nodeId);
  const summary = node?.resultCard?.result?.filtered;
  if (!summary || node?.resultCard?.failure) return [];
  const candidates = [...summary.items, ...(summary.pendingItems ?? [])];
  const context = [node?.displayTitle, node?.idea?.title, node?.resultCard?.expectation, ...summary.conditions].join(' ');
  if (!/酒店|住宿|旅[馆館]|民宿|温泉|溫泉|hotel|lodging|onsen/iu.test(context)) return [];
  const targets = new Set(board.links.filter(link => link.from === nodeId).map(link => link.to));
  const seen = new Set(board.nodes.filter(card => targets.has(card.noteId) && card.methodCall?.hotelCheck)
    .map(card => normalized(card.methodCall!.hotelCheck!.name)));
  return candidates.filter(candidate => {
    const key = normalized(candidate.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Each property keeps its own sources and result; appending twice cannot duplicate a branch. */
export function appendHotelVerification(board: InspirationBoard, sourceId: string): string[] {
  const candidates = remainingHotelCandidates(board, sourceId);
  if (!candidates.length) return [];
  const source = board.nodes.find(card => card.noteId === sourceId)!;
  const ceilings = board.links.filter(link => link.to === sourceId)
    .flatMap(link => (link.conditions ?? []).filter(rule => rule.field === '每晚价格（人民币）' && rule.operator === 'lte')
      .map(rule => Number(rule.value)).filter(value => Number.isFinite(value) && value > 0));
  const maxNightlyCny = ceilings.length ? Math.min(...ceilings) : undefined;
  const methodX = source.x + NODE_WIDTH + 132;
  const resultX = methodX + NODE_WIDTH + 104;
  let y = source.y;
  const ids: string[] = [];
  for (const candidate of candidates) {
    while (board.nodes.some(card => Math.abs(card.y - y) < NODE_HEIGHT + 24 &&
      [methodX, resultX].some(x => Math.abs(card.x - x) < NODE_WIDTH + 24))) y += NODE_HEIGHT + 64;
    const method = createWorkflowCard(board, 'method', crypto.randomUUID(), '核实 ' + candidate.name.slice(0,215));
    Object.assign(method, { x: methodX, y });
    method.methodCall = {
      ...emptyCanvasMethod('custom'),
      hotelCheck: {name: candidate.name, ...(maxNightlyCny && {maxNightlyCny})},
      query: '在 Booking、Agoda 和 Trip.com 查找同一家酒店。',
      output: '逐个平台列出房价、温泉和房价是否含早，附酒店页面与核实依据。注明缺项。',
    };
    const result = createWorkflowCard(board, 'result', crypto.randomUUID(), candidate.name.slice(0,215) + ' · 核实结果');
    Object.assign(result, { x: resultX, y });
    result.resultCard!.expectation = '查看三个平台对这家酒店的核实结果与来源';
    const input = connectInspirations(board, sourceId, method.noteId);
    input.label = '核实候选';
    input.detail = candidate.name;
    connectInspirations(board, method.noteId, result.noteId);
    ids.push(method.noteId);
    y += NODE_HEIGHT + 64;
  }
  return ids;
}

export function updateHotelGroupStay(board: InspirationBoard, methodId: string,
  stay: NonNullable<ReturnType<typeof emptyCanvasMethod>['hotelCheck']>['stay']) {
  const sourceIds = new Set(board.links.filter(link => link.to === methodId &&
    board.nodes.some(card => card.noteId === link.from && card.resultCard)).map(link => link.from));
  const group = new Set(board.links.filter(link => sourceIds.has(link.from)).map(link => link.to));
  for (const { noteId, methodCall } of board.nodes) {
    if (noteId === methodId || !group.has(noteId) || !methodCall?.hotelCheck) continue;
    if (JSON.stringify(methodCall.hotelCheck.stay) === JSON.stringify(stay)) continue;
    if (stay) methodCall.hotelCheck.stay = {...stay};
    else delete methodCall.hotelCheck.stay;
    delete methodCall.result;
  }
}
