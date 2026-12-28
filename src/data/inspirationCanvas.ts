import { isCanvasLinkCondition, type CanvasLinkCondition } from "./canvasLinkConditions";
import { isCanvasDataset, type CanvasDataset } from "./canvasDataset";
import { isCanvasMethod, isCanvasMethodResult, type CanvasMethod, type CanvasMethodResult } from "./canvasMethod";
import type { OutputAttachment } from "./types";

export interface IdeaSource {
  noteId: string;
  revision: number;
  field: "body" | "title";
  start: number;
  end: number;
  digest: string;
}
export type IdeaReference = { url: string } | { file: OutputAttachment };
export interface CanvasIdea {
  title: string;
  detail: string;
  origin: "extracted" | "manual" | "reference";
  method?: import('./methodImport').MethodStepDetail;
  source?: IdeaSource;
  reference?: IdeaReference;
}
export interface IdeaCard { id: string; idea: CanvasIdea }

export function canRefreshInspiration(saved: CanvasIdea | undefined, next: CanvasIdea): boolean {
  return saved?.origin === "extracted" && next.origin === "extracted" &&
    !!next.source && saved.source?.noteId === next.source.noteId &&
    (saved.title !== next.title || saved.detail !== next.detail);
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export const NODE_CAPABILITIES = ["research", "plan", "filter", "book", "check", "hotel", "custom"] as const;
export type NodeCapability = typeof NODE_CAPABILITIES[number];
export const NODE_CAPABILITY_LABELS: Record<NodeCapability, string> = {
  research: "搜索资料",
  plan: "制定计划",
  filter: "筛选比较",
  book: "预订准备",
  check: "核对检查",
  hotel: "酒店筛选",
  custom: "自定义能力",
};
export const NODE_CONFIGURATION_LIMITS = { location: 500, requirements: 1800, output: 1000 } as const;
export const ONSEN_LABELS = { none: "不限温泉", prefer: "优先有温泉", required: "必须有温泉" } as const;
export interface NodeConfiguration {
  onsen?: keyof typeof ONSEN_LABELS;
  capability: NodeCapability;
  budget?: {
    amount: number;
    currency: "CNY" | "JPY" | "USD";
    unit: "total" | "night" | "person";
  };
  location?: string;
  requirements?: string;
  output?: string;
}

export function createNodeConfiguration(capability: NodeCapability = "custom"): NodeConfiguration {
  return { capability };
}

/** The query is data, never a URL supplied by the node. */
export function googleMapsSearchUrl(query: string): string | undefined {
  const location = query.trim();
  if (!location) return undefined;
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", location);
  return url.toString();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isNodeConfiguration(value: unknown): value is NodeConfiguration {
  if (!isObject(value) || !NODE_CAPABILITIES.includes(value.capability as NodeCapability) ||
      Object.keys(value).some(key => !["capability", "budget", "location", "requirements", "output", "onsen"].includes(key))) return false;
  for (const field of ["location", "requirements", "output"] as const) {
    const text = value[field];
    if (text !== undefined && (typeof text !== "string" || text.length > NODE_CONFIGURATION_LIMITS[field])) return false;
  }
  if (value.onsen !== undefined && (typeof value.onsen !== "string" || !Object.prototype.hasOwnProperty.call(ONSEN_LABELS, value.onsen))) return false;
  const budget = value.budget;
  return budget === undefined || (isObject(budget) &&
    Object.keys(budget).every(key => ["amount", "currency", "unit"].includes(key)) &&
    typeof budget.amount === "number" && Number.isFinite(budget.amount) && budget.amount >= 0 &&
    ["CNY", "JPY", "USD"].includes(budget.currency as string) &&
    ["total", "night", "person"].includes(budget.unit as string));
}

export interface InspirationNode extends CanvasPoint {
  // Existing files use noteId as their stable node and connection key.
  noteId: string;
  idea?: CanvasIdea;
  displayTitle?: string;
  resultCard?: { expectation: string; result?: CanvasMethodResult; failure?: {message:string; at:string} };
  configuration?: NodeConfiguration;
  // The map selection belongs to the node UI. Method inputs receive only
  // the existing location string from configuration, never the image data.
  locationPlace?: import('./maps/readingPlace').ReadingPlace;
  dataset?: CanvasDataset;
  // Lookup metadata belongs to this card, outside reusable method inputs.
  transitPlaces?:Partial<Record<'origin'|'destination',import('./maps/readingPlace').ReadingPlace>>;
  methodCall?: CanvasMethod;
}
export interface InspirationLink {
  id: string;
  from: string;
  to: string;
  label: string;
  detail: string;
  reverseDetail: string;
  conditions?: CanvasLinkCondition[];
}
export interface InspirationBoard {
  nodes: InspirationNode[];
  links: InspirationLink[];
}
export const emptyInspirationBoard = (): InspirationBoard => ({ nodes: [], links: [] });

function isCanvasIdea(idea: CanvasIdea): boolean {
  if (!idea || typeof idea.title !== "string" || !idea.title.trim() || typeof idea.detail !== "string") return false;
  if (idea.origin === "manual") return true;
  if (idea.origin === "reference") {
    const ref = idea.reference;
    if (!ref) return false;
    if ("url" in ref) {
      try {
        const url = new URL(ref.url);
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
      } catch { return false; }
    }
    const file = ref.file;
    return !!file && typeof file.id === "string" && typeof file.name === "string" && typeof file.type === "string" && Number.isSafeInteger(file.size) && file.size >= 0;
  }
  const src = idea.source;
  return idea.origin === "extracted" && !!src && typeof src.noteId === "string" && Number.isSafeInteger(src.revision) &&
    ["title", "body"].includes(src.field) && Number.isInteger(src.start) && Number.isInteger(src.end) &&
    src.start >= 0 && src.end > src.start && /^[a-f0-9]{64}$/.test(src.digest);
}

export function isInspirationBoard(value: unknown): value is InspirationBoard {
  if (
    !value ||
    typeof value !== "object" ||
    !("nodes" in value) ||
    !Array.isArray(value.nodes) ||
    !("links" in value) ||
    !Array.isArray(value.links)
  )
    return false;
  const nodeIds = new Set<string>();
  for (const node of value.nodes) {
    if (
      typeof node?.noteId !== "string" ||
      nodeIds.has(node.noteId) ||
      (node.idea !== undefined && !isCanvasIdea(node.idea)) ||
      (node.displayTitle !== undefined && (typeof node.displayTitle !== "string" || !node.displayTitle.trim() || node.displayTitle.length > 240)) ||
      (node.resultCard !== undefined && (!node.resultCard || typeof node.resultCard.expectation !== "string" ||
        node.resultCard.expectation.length > 2000 || (node.resultCard.failure !== undefined && (!node.resultCard.failure ||
          typeof node.resultCard.failure.message !== "string" || !Number.isFinite(Date.parse(node.resultCard.failure.at)))) || (node.resultCard.result !== undefined && !isCanvasMethodResult(node.resultCard.result)))) ||
      (node.dataset !== undefined && !isCanvasDataset(node.dataset)) ||
      (node.methodCall !== undefined && !isCanvasMethod(node.methodCall)) ||
      (node.configuration !== undefined && !isNodeConfiguration(node.configuration)) ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.y) ||
      node.x < 0 ||
      node.y < 0
    )
      return false;
    nodeIds.add(node.noteId);
  }
  const edgeIds = new Set<string>();
  const directions = new Set<string>();
  for (const edge of value.links) {
    if (
      !edge ||
      typeof edge.id !== "string" ||
      edgeIds.has(edge.id) ||
      edge.from === edge.to ||
      !nodeIds.has(edge.from) ||
      !nodeIds.has(edge.to) ||
      typeof edge.label !== "string" ||
      typeof edge.detail !== "string" ||
      (edge.conditions !== undefined && (!Array.isArray(edge.conditions) || !edge.conditions.every(isCanvasLinkCondition))) ||
      typeof edge.reverseDetail !== "string"
    )
      return false;
    const pair = JSON.stringify([edge.from, edge.to]);
    if (directions.has(pair)) return false;
    directions.add(pair);
    edgeIds.add(edge.id);
  }
  return true;
}

export const NODE_WIDTH = 248;
export const NODE_HEIGHT = 216;

export function insertInspiration(board: InspirationBoard, noteId: string, idea?: CanvasIdea) {
  if (idea && !isCanvasIdea(idea)) throw new Error("灵感缺少内容或来源");
  if (board.nodes.some((node) => node.noteId === noteId)) return;
  // Pick an unoccupied slot, including after notes have been moved or removed.
  for (let index = 0; ; index++) {
    const col = index % 3;
    const x = 36 + col * (NODE_WIDTH + 96);
    const y = 112 + Math.floor(index / 3) * (NODE_HEIGHT + 90) + (col % 2) * 40;
    if (
      board.nodes.every(
        (node) =>
          Math.abs(node.x - x) >= NODE_WIDTH + 16 || Math.abs(node.y - y) >= NODE_HEIGHT + 16,
      )
    ) {
      board.nodes.push({ noteId, x, y, ...(idea && { idea }) });
      return;
    }
  }
}

export function removeInspiration(board: InspirationBoard, noteId: string) {
  board.nodes = board.nodes.filter((node) => node.noteId !== noteId);
  board.links = board.links.filter((edge) => edge.from !== noteId && edge.to !== noteId);
}

export function connectInspirations(board: InspirationBoard, from: string, to: string) {
  if (from === to) throw new Error("请选择另一张卡片。");
  const source = board.nodes.find(node => node.noteId === from);
  const target = board.nodes.find(node => node.noteId === to);
  if (!source || !target)
    throw new Error("这张卡片已从画布移除。");
  const existing = board.links.find((link) => link.from === from && link.to === to);
  if (existing) return existing;
  const link: InspirationLink = {
    id: crypto.randomUUID(),
    from,
    to,
    label: source.methodCall ? "传递结果" : source.dataset ? "读取资料" : "接着",
    detail: "",
    reverseDetail: "",
  };
  board.links.push(link);
  return link;
}

export function reverseInspiration(board: InspirationBoard, id: string) {
  const edge = board.links.find((link) => link.id === id);
  if (!edge) return;
  if (board.links.some((link) => link.from === edge.to && link.to === edge.from))
    throw new Error("反方向已有连线，可选中那条线查看。");
  [edge.from, edge.to] = [edge.to, edge.from];
  [edge.detail, edge.reverseDetail] = [edge.reverseDetail, edge.detail];
}

export function describeInspiration(from: string, to: string, label: string) {
  switch (label.trim()) {
    case "读取资料":
      return "「" + to + "」读取「" + from + "」提供的资料。";
    case "传递结果":
      return "「" + from + "」取得的结果作为「" + to + "」的输入。";
    case "前往":
      return "先按「" + from + "」游玩，再前往「" + to + "」继续行程。";
    case "参考":
      return "处理「" + from + "」时，参考「" + to + "」里的做法。";
    case "补充":
      return "用「" + from + "」里的内容，补充「" + to + "」。";
    case "":
    case "接着":
      return "先做「" + from + "」，接着做「" + to + "」。";
    default:
      return "从「" + from + "」出发，通过「" + label.trim() + "」衔接「" + to + "」。";
  }
}
