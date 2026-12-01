import '../../../ui/workbench/workflow-method.css';
import {revealMethodEditor} from '../../../ui/workbench/workflowMethodPosition';
import {useMemo} from 'react';
import {WorkflowNodeActions,WorkflowNodeFace,workflowKind} from '../../../ui/workbench/WorkflowNodeFace';
import {workflowFrames,workflowPortOffset} from '../../../ui/workbench/workflowNodeGeometry';
import "./inspiration-stage.css";
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import {
  NODE_HEIGHT,
  NODE_CAPABILITY_LABELS,
  NODE_WIDTH,
  ONSEN_LABELS,
  type CanvasPoint,
  type InspirationBoard,
  type InspirationNode,
} from "../../data/inspirationCanvas";
import { datasetCardFields } from "../../data/canvasDataset";
import { capabilityIcons } from "./CanvasNodeGroup";
import { CanvasCardSearch, InlineCardTitle } from "./CanvasCardControls";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { CanvasResultPreview, resultGlance } from "./CanvasResultContent";
import { methodToolLabels } from "../../data/canvasMethod";
import type { KnowledgeNote } from "../../data/knowledgeNotes";
import { CanvasRegionSelector } from "./CanvasRegionSelector";
import type { CanvasRunScope } from "../../data/canvasRegion";
import { Icon } from "../ui/Icon";

export type CanvasView = { title: string; note?: KnowledgeNote; typeLabel: string };
export type CanvasSelection = { kind: "note" | "link"; id: string } | null;
type Gesture =
  | { type: "move"; id: string; start: CanvasPoint; original: CanvasPoint }
  | { type: "wire"; id: string; start: CanvasPoint }
  | { type: "pan"; start: CanvasPoint; original: CanvasPoint };

function wirePath(a: CanvasPoint, b: CanvasPoint, belowCards?:number) {
  if (b.x >= a.x + (belowCards===undefined ? 65 : 12)) {
    const mid = (a.x + b.x) / 2;
    return {
      d: `M ${a.x} ${a.y} C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`,
      label: { x: mid, y: (a.y + b.y) / 2 },
    };
  }
  const below = belowCards ?? (Math.max(a.y, b.y) + NODE_HEIGHT / 2 + 45);
  return {
    d: `M ${a.x} ${a.y} C ${a.x + 48} ${a.y}, ${a.x + 48} ${below}, ${a.x} ${below} H ${b.x} C ${b.x - 48} ${below}, ${b.x - 48} ${b.y}, ${b.x} ${b.y}`,
    label: { x: (a.x + b.x) / 2, y: below },
  };
}
// Existing cards may have been manually arranged edge-to-edge at the original dimensions.
const compact = (node: InspirationNode) => !node.configuration && !node.dataset && !node.methodCall && !node.resultCard;
const baseNodeWidth = (node: InspirationNode) => !compact(node) ? NODE_WIDTH : 184;
const baseNodeHeight = (node: InspirationNode) => !compact(node) ? NODE_HEIGHT : 80;
function cardFields(node: InspirationNode, notes: Map<string,CanvasView>): [string, string][] {
  if (node.dataset) return datasetCardFields(node.dataset, id=>notes.get(id)?.title);
  if (node.methodCall) {
    const method = node.methodCall;
    const fields: [string,string][] = [["工具",method.hotelCheck ? "Booking · Agoda · Trip.com" : methodToolLabels[method.tool]], ["产出",method.output || "待填写"]];
    if (method.result) fields.push(["已有记录",method.result.text]);
    return fields;
  }
  const config = node.configuration;
  const method = node.idea?.method;
  if (config?.capability === "hotel" || config?.budget || config?.location || config?.onsen) {
    const budget = config.budget;
    const amount = budget && new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(budget.amount);
    const suffix = budget && { total: "总计", night: "每晚", person: "每人" }[budget.unit];
    const values: [string, string][] = [
      ["预算", budget ? `${amount} ${budget.currency} · ${suffix}` : "待定"],
      ["位置", config.location || "待定"],
    ];
    values.push(config.capability === "hotel" || config.onsen
      ? ["温泉", config.onsen ? ONSEN_LABELS[config.onsen] : "待定"]
      : ["要求", config.requirements || "待定"]);
    return values;
  }
  const rows: [string, string][] = [
    ["输入", method?.input || ""], ["输出", config?.output || method?.output || ""],
    ["验收", method?.standard || ""], ["要求", config?.requirements || ""],
  ];
  return rows.filter(([,value]) => value.trim()).slice(0,3);
}

export function InspirationStage({
  board,
  notes,
  selection,
  select,
  wireFrom,
  setWireFrom,
  connect,
  move,
  insert,
  openTemplates,
  renameCard,
  deleteCard,
  nodeEditor,
  runningIds, regionTool, closeRegion, runRegion, busy,
  edgeEditor,
}: {
  renameCard: (id:string, original:string, next:string)=>Promise<boolean>;
  deleteCard: (id:string)=>Promise<boolean>;
  nodeEditor?: ReactNode;
  runningIds: string[];
  regionTool: boolean;
  closeRegion: ()=>void;
  runRegion: (scope:CanvasRunScope)=>void;
  busy: boolean;
  edgeEditor?: ReactNode;
  board: InspirationBoard;
  notes: Map<string, CanvasView>;
  selection: CanvasSelection;
  select: (value: CanvasSelection) => void;
  wireFrom: string | null;
  setWireFrom: (id: string | null) => void;
  connect: (from: string, to: string) => void;
  move: (id: string, point: CanvasPoint) => Promise<void>;
  insert: () => void;
  openTemplates: () => void;
}) {
  const reviewNodes = document.documentElement.dataset.workbench === 'desktop';
  const frames = useMemo(()=>reviewNodes ? workflowFrames(board.nodes) : undefined,[board.nodes,reviewNodes]);
  const linked = useMemo(()=>{
    const incoming=new Set<string>(),outgoing=new Set<string>();
    if(reviewNodes)for(const link of board.links){incoming.add(link.to);outgoing.add(link.from);}
    return {incoming,outgoing};
  },[board.links,reviewNodes]);
  const nodeWidth = (node:InspirationNode)=>frames?.get(node.noteId)?.width ?? baseNodeWidth(node);
  const nodeHeight = (node:InspirationNode)=>frames?.get(node.noteId)?.height ?? baseNodeHeight(node);
  const frame = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const dragging = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<InspirationNode | null>(null);
  const [searching,setSearching] = useState(false);
  const [deleteId,setDeleteId] = useState<string>();
  const [removing,setRemoving] = useState(false);
  const [removeError,setRemoveError] = useState('');
  const [cursor, setCursor] = useState<CanvasPoint | null>(null);
  const [scale, setScale] = useState(1);
  const [viewport,setViewport] = useState({x:0,y:0,width:0,height:0});
  useEffect(()=>{
    const element=frame.current;
    if(!element)return;
    const update=()=>setViewport({x:element.scrollLeft,y:element.scrollTop,width:element.clientWidth,height:element.clientHeight});
    const observer=new ResizeObserver(update);observer.observe(element);
    element.addEventListener('scroll',update);update();
    return ()=>{observer.disconnect();element.removeEventListener('scroll',update);};
  },[]);
  function leftInset(element: HTMLElement) {
    return Number.parseFloat(getComputedStyle(element).paddingLeft) || 0;
  }

  function reveal(node: InspirationNode) {
    const element = frame.current;
    if (!element) return;
    const readableScale = Math.max(1, scale);
    setScale(readableScale);
    requestAnimationFrame(() => element.scrollTo(
      (node.x + nodeWidth(node) / 2) * readableScale - (element.clientWidth - leftInset(element)) / 2,
      nodeEditor ? node.y * readableScale - 12 : (node.y + nodeHeight(node) / 2) * readableScale - element.clientHeight / 2,
    ));
  }

  function zoom(next:number,anchor?:CanvasPoint) {
    const element=frame.current;
    if(!element)return;
    next=Math.max(.05,Math.min(1.8,next));
    const at=anchor??{x:element.clientWidth/2,y:element.clientHeight/2};
    const inset = leftInset(element);
    const point={x:(element.scrollLeft+at.x-inset)/scale,y:(element.scrollTop+at.y)/scale};
    setScale(next);
    requestAnimationFrame(()=>element.scrollTo(point.x*next-at.x+inset,point.y*next-at.y));
  }
  useEffect(()=>{
    const element=frame.current;
    if(!element)return;
    function wheel(event:WheelEvent) {
      if(!event.ctrlKey && !event.metaKey)return;
      event.preventDefault();
      const rect=element!.getBoundingClientRect();
      zoom(scale*Math.exp(-event.deltaY*.003),{x:event.clientX-rect.left,y:event.clientY-rect.top});
    }
    element.addEventListener('wheel',wheel,{passive:false});
    return ()=>element.removeEventListener('wheel',wheel);
  },[scale]);
  const marker = useId().replace(/:/g, "");
  const owner = nodeEditor && selection?.kind === "note" ? board.nodes.find(n => n.noteId === selection.id) : undefined;
  const expandedHeight = (node: InspirationNode) => owner?.noteId === node.noteId ? Math.min(nodeHeight(node), 94) : nodeHeight(node);
  const portY = (node: InspirationNode) => node.y + (reviewNodes ? workflowPortOffset(expandedHeight(node)) : compact(node) ? 40 : expandedHeight(node) - 19);
  const output = (node: InspirationNode) => ({ x: node.x + nodeWidth(node) + (reviewNodes ? 0 : 1), y: portY(node) });
  const input = (node: InspirationNode) => ({ x: node.x - (reviewNodes ? 0 : 1), y: portY(node) });
  const wireRoute = (from:InspirationNode,to:InspirationNode)=>wirePath(output(from),input(to),
    reviewNodes ? Math.max(from.y+expandedHeight(from),to.y+expandedHeight(to))+36 : undefined);

  const reviewMethod=!!owner?.methodCall && document.documentElement.dataset.workbench === 'desktop';
  const editWidth=reviewMethod
    ? Math.max(160,Math.min(470,viewport.width-(viewport.width<400 ? 16 : 80)))
    : Math.max(195, Math.min(390, viewport.width - 72));
  const editHeight=reviewMethod
    ? Math.max(125,Math.min(620,viewport.height-90))
    : Math.max(205,Math.min(460,viewport.height-94));
  const edge = edgeEditor && selection?.kind === "link" ? board.links.find(e => e.id === selection.id) : undefined;
  const from = edge && board.nodes.find(node => node.noteId === edge.from);
  const to = edge && board.nodes.find(node => node.noteId === edge.to);
  const edgeAnchor = from && to ? wireRoute(from,to).label : undefined;
  const editX = owner ? owner.x * scale : edgeAnchor ? Math.max(0, edgeAnchor.x * scale - editWidth / 2) : 0;
  const editY = owner ? (owner.y + expandedHeight(owner)) * scale - 1 : from && to && edgeAnchor ? Math.max(edgeAnchor.y, from.y + nodeHeight(from), to.y + nodeHeight(to)) * scale + 15 : 0;
  const editing = !!owner || !!edgeAnchor;
  // Open an unscaled editing surface beneath the card. Reserve its column without
  // rewriting the user's saved positions; dragging persists only the user's delta.
  const nodes = new Map(board.nodes.map(node => {
    const rendered = preview?.noteId === node.noteId ? preview : node;
    const beyondOwner = owner && rendered.x >= owner.x + nodeWidth(owner) - 4;
    const offsetX = beyondOwner ? Math.max(0, editWidth / scale - nodeWidth(owner)) : 0;
    const renderedX = rendered.x + offsetX;
    const belowPanel = editing && node !== owner && node !== from && node !== to &&
      (renderedX + nodeWidth(rendered)) * scale > editX - 8 && renderedX * scale < editX + editWidth + 8 &&
      (rendered.y + nodeHeight(rendered)) * scale > editY - 4;
    const renderedY = (editY + editHeight + 16) / scale + Math.max(0, rendered.y - editY / scale);
    return [node.noteId, belowPanel || offsetX ? {...rendered,x:renderedX,y:belowPanel ? renderedY : rendered.y} : rendered] as const;
  }));
  const width = Math.max(700, ...Array.from(nodes.values(), node => node.x + nodeWidth(node) + 64),
    editing ? (editX + editWidth + 20) / scale : 0);
  const regionGutter = regionTool ? 52 * scale : 0;
  const height = Math.max(560, ...Array.from(nodes.values(), node => node.y + nodeHeight(node) + 180),
    editing ? (editY + editHeight + 72) / scale : 0);
  const panel = useRef<HTMLElement>(null);
  const ownerId = owner?.noteId ?? edge?.id;
  useEffect(() => {
    if (!ownerId || !frame.current || !panel.current) return;
    const container = frame.current;
    const card = panel.current;
    if(reviewMethod)return revealMethodEditor(container,card);
    const adjust = requestAnimationFrame(() => {
      const view = container.getBoundingClientRect();
      const rect = card.getBoundingClientRect();
      const left = view.left + leftInset(container);
      const dx = rect.left < left || rect.right > view.right - 10 ? rect.left - left - 8 : 0;
      const dy = rect.top < view.top + 12 || rect.top + Math.min(rect.height, editHeight) > view.bottom - 44
        ? rect.top - view.top - Math.min(76, container.clientHeight - editHeight - 14) : 0;
      if (dx || dy) container.scrollBy(dx,dy);
      if (!card.contains(document.activeElement)) card.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(adjust);
  }, [ownerId,reviewMethod ? editWidth : 0,reviewMethod ? editHeight : 0]);

  function fit() {
    const element=frame.current;
    if(!element)return;
    select(null);
    const left=Math.max(0,Math.min(...board.nodes.map(node=>node.x))-35);
    const top=Math.max(0,Math.min(...board.nodes.map(node=>node.y))-35);
    const right=Math.max(...board.nodes.map(node=>node.x+nodeWidth(node)))+55;
    const persisted = new Map(board.nodes.map(node => [node.noteId,node]));
    const routes=board.links.flatMap(edge=>{
      const from=persisted.get(edge.from),to=persisted.get(edge.to);
      return from && to ? [wireRoute(from,to).label.y+30] : [];
    });
    const bottom=Math.max(...board.nodes.map(node=>node.y+nodeHeight(node)+30),...routes);
    const next=Math.max(.001,Math.min(1,(element.clientWidth-leftInset(element)-22)/(right-left),(element.clientHeight-70)/(bottom-top)));
    setScale(next);
    requestAnimationFrame(()=>element.scrollTo(Math.max(0,left*next-10),Math.max(0,top*next-10)));
  }
  function coords(event: PointerEvent): CanvasPoint {
    const rect = surface.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (![0,1].includes(event.button) || !event.isPrimary || !frame.current) return;
    const target = event.target as Element;
    if (target.closest(".qd-node-expanded, [data-card-action]")) return;
    if(event.button===1)event.preventDefault();
    const source = target.closest<HTMLElement>("[data-output]");
    const node = target.closest<HTMLElement>("[data-drag-note], [data-move-card]");
    const start = coords(event);
    if (wireFrom && node && !source && event.button===0 && !target.closest("button")) {
      const id = node.dataset.moveCard || node.dataset.dragNote;
      if(id && id!==wireFrom)connect(wireFrom,id);
      return;
    }
    if (source?.dataset.output && event.button===0) {
      const id = source.dataset.output;
      setWireFrom(id);
      setCursor(null);
      dragging.current = { type: "wire", id, start };
    } else if (node && !wireFrom && event.button===0) {
      const id = (node.dataset.dragNote || node.dataset.moveCard)!;
      const original = board.nodes.find(node => node.noteId === id)!;
      dragging.current = { type: "move", id, start, original };
    } else if ((event.button===1 || !target.closest("button, [data-edge]")) && board.nodes.length) {
      dragging.current = {
        type: "pan",
        start: { x: event.clientX, y: event.clientY },
        original: { x: frame.current.scrollLeft, y: frame.current.scrollTop },
      };
    } else return;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const gesture = dragging.current;
    if (!gesture) {
      if (wireFrom) setCursor(coords(event));
      return;
    }
    const point = coords(event);
    if (gesture.type === "wire") setCursor(point);
    if (gesture.type === "move")
      setPreview({
        ...board.nodes.find(node => node.noteId === gesture.id)!,
        x: Math.max(12, gesture.original.x + point.x - gesture.start.x),
        y: Math.max(12, gesture.original.y + point.y - gesture.start.y),
      });
    if (gesture.type === "pan")
      frame.current?.scrollTo(
        gesture.original.x + gesture.start.x - event.clientX,
        gesture.original.y + gesture.start.y - event.clientY,
      );
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const gesture = dragging.current;
    dragging.current = null;
    if (gesture?.type === "wire") {
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-input], [data-drag-note], [data-move-card]");
      const to = target?.dataset.input || target?.dataset.dragNote || target?.dataset.moveCard;
      if (target && surface.current?.contains(target) && to && to !== gesture.id)
        connect(gesture.id, to);
      else if (Math.hypot(coords(event).x - gesture.start.x, coords(event).y - gesture.start.y) > 6)
        setWireFrom(null);
    }
    setCursor(null);
    if (gesture?.type === "move") {
      const end = coords(event);
      const dx = end.x - gesture.start.x;
      const dy = end.y - gesture.start.y;
      if (Math.hypot(dx, dy) > 2) {
        const point = {
          x: Math.max(12, gesture.original.x + dx),
          y: Math.max(12, gesture.original.y + dy),
        };
        void move(gesture.id, point).finally(() => setPreview(null));
      } else {
        setPreview(null);
        select({ kind: "note", id: gesture.id });
      }
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function cancel() {
    dragging.current = null;
    setPreview(null);
    setCursor(null);
    setWireFrom(null);
  }

  return (
    <div
      className="qd-logic-stage qd-flow-stage"
      data-overview={scale < 0.72}
      style={{ "--flow-zoom-text": Math.min(2.5, 1 / scale) } as CSSProperties}
      onPointerDownCapture={e=>{
        if (!regionTool && e.button === 0 && !(e.target as Element).closest('button,[data-edge],[data-move-card],dialog,input,.qd-canvas-minimap,.qd-node-expanded')) {select(null); setWireFrom(null);}
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !(event.target as Element).closest("dialog")) { cancel(); select(null); }
      }}
    >
      <div className="qd-logic-stage-scroll" ref={frame} aria-label="灵感画布" tabIndex={0}>
        {!board.nodes.length ? (
          <div className="qd-logic-stage-empty">
            <div className="qd-logic-empty-symbol" aria-hidden="true">
              <Icon name="bulb" size={27} />
              <i />
              <Icon name="link" size={23} />
            </div>
            <h3>从哪一步开始？</h3>
            <div className="qd-flow-empty-actions">
              <button type="button" onClick={openTemplates}><Icon name="folder" size={16}/>选用模板</button>
              <button type="button" onClick={insert}><Icon name="bulb" size={16}/>从笔记提炼</button>
            </div>
          </div>
        ) : (
          <div
            className="qd-logic-stage-size"
            style={{ width: width * scale + regionGutter * 2, height: height * scale + regionGutter * 2 }}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerCancel={cancel}
          >
            <div
              ref={surface}
              className="qd-logic-stage-world"
              style={{ width, height, left:regionGutter, top:regionGutter, transform: `scale(${scale})` }}
            >
              <svg width={width} height={height} aria-hidden="true" className="qd-logic-wires">
                <defs>
                  {["idle", "active"].map((state) => (
                    <marker
                      key={state}
                      id={marker + state}
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="7"
                      markerHeight="7"
                      orient="auto"
                    >
                      <path className={"qd-logic-arrow " + state} d="M 0 1 L 10 5 L 0 9 z" />
                    </marker>
                  ))}
                </defs>
                {board.links.map((edge) => {
                  const from = nodes.get(edge.from),
                    to = nodes.get(edge.to);
                  if (!from || !to) return null;
                  const { d } = wireRoute(from,to);
                  const active = selection?.kind === "link" && selection.id === edge.id;
                  return (
                    <g
                      key={edge.id}
                      data-edge={edge.id}
                      onClick={() => select({ kind: "link", id: edge.id })}
                    >
                      <path
                        className={"qd-logic-wire " + (active ? "active" : "")}
                        d={d}
                        markerEnd={reviewNodes ? undefined : "url(#" + marker + (active ? "active" : "idle") + ")"}
                      />
                      <path className="qd-logic-wire-hit" d={d} />
                    </g>
                  );
                })}
                {cursor && wireFrom && nodes.has(wireFrom) && (
                  <path
                    className="qd-logic-wire preview"
                    d={wirePath(output(nodes.get(wireFrom)!), cursor).d}
                  />
                )}
              </svg>
              {board.links.map((edge) => {
                const from = nodes.get(edge.from),
                  to = nodes.get(edge.to);
                if (!from || !to) return null;
                const { label } = wireRoute(from,to);
                return (
                  <button
                    type="button"
                    className="qd-logic-wire-label"
                    data-edge-label={edge.id}
                    data-workflow-conditional={!!edge.conditions?.length || (!!edge.label && edge.label!=='接着')}
                    data-active={selection?.kind === "link" && edge.id === selection.id}
                    key={edge.id}
                    style={{ left: label.x, top: label.y, ...(to.x > from.x + nodeWidth(from) + 60 && {maxWidth:Math.min(115, to.x-from.x-nodeWidth(from)-12)}) }}
                    onClick={() => select({ kind: "link", id: edge.id })}
                    title={edge.conditions?.length ? (edge.label || "接着") + " · " + edge.conditions.length + " 项筛选条件" : edge.label || "接着"}
                    aria-label={`${notes.get(edge.from)?.title} → ${edge.label || "接着"} → ${notes.get(edge.to)?.title}${edge.conditions?.length ? " · " + edge.conditions.length + " 项筛选条件" : ""}`}
                  >
                    {edge.conditions?.length ? <><Icon name="sliders" size={12}/> {edge.conditions.length} 项筛选</> : edge.label || "接着"}{" "}
                    <span aria-hidden="true">{to.x < from.x ? "‹" : "›"}</span>
                  </button>
                );
              })}
              {Array.from(nodes.values(), (node) => {
                const running = runningIds.includes(node.noteId);
                const id = node.noteId,
                  note = notes.get(id),
                  title = note?.title || "原笔记已移除";
                const active = selection?.kind === "note" && selection.id === id;
                const config = node.configuration;
                const fields = cardFields(node,notes);
                const role = node.dataset ? "数据集" : node.methodCall ? "执行方法" : node.resultCard ? "结果卡" : config ? NODE_CAPABILITY_LABELS[config.capability] : node.idea?.method?.component || note?.typeLabel || "灵感";
                return (
                  <div
                    key={id}
                    data-compact={compact(node)}
                    data-workflow-node={reviewNodes ? workflowKind(node) : undefined}
                    data-workflow-in={reviewNodes && linked.incoming.has(id)}
                    data-workflow-out={reviewNodes && linked.outgoing.has(id)}
                    data-editing={owner?.noteId === id}
                    data-capability={node.resultCard ? "result" : node.dataset ? "dataset" : node.methodCall ? "method" : config?.capability || "custom"}
                    className="qd-logic-node"
                    data-selected={active}
                    data-source={wireFrom === id}
                    style={{ left: node.x, top: node.y, width: nodeWidth(node), height: expandedHeight(node), ...(reviewNodes && {"--qw-port-offset":workflowPortOffset(expandedHeight(node))+"px"}) } as CSSProperties}
                  >
                    <button
                      type="button"
                      className="qd-logic-port incoming"
                      data-input={id}
                      aria-label={"连入「" + title + "」"}
                      title={"连入「" + title + "」"}
                      onClick={() =>
                        wireFrom ? connect(wireFrom, id) : select({ kind: "note", id })
                      }
                    />
                    <div className="qd-logic-node-main" data-move-card={id}>
                    <button
                      type="button"
                      className="qd-flow-node-type"
                      aria-pressed={active}
                      aria-expanded={active && !!nodeEditor}
                      data-drag-note={id}
                      aria-label={"画布" + (node.resultCard ? "结果" : node.dataset ? "数据集" : node.methodCall && !node.idea?.method ? "方法" : node.idea ? "灵感" : "笔记") + "「" + title + "」"}
                      onClick={() =>
                        wireFrom && wireFrom !== id
                          ? connect(wireFrom, id)
                          : select({ kind: "note", id })
                      }
                      onKeyDown={(e) => {
                        const delta: Record<string, CanvasPoint> = {
                          ArrowLeft: { x: -16, y: 0 },
                          ArrowRight: { x: 16, y: 0 },
                          ArrowUp: { x: 0, y: -16 },
                          ArrowDown: { x: 0, y: 16 },
                        };
                        const step = delta[e.key];
                        if (step) {
                          e.preventDefault();
                          void move(id, {
                            x: Math.max(12, node.x + step.x),
                            y: Math.max(12, node.y + step.y),
                          });
                        }
                      }}
                    >
                        <Icon name={node.resultCard ? "inbox" : node.dataset ? "table" : node.methodCall ? "flask" : config ? capabilityIcons[config.capability] : node.idea?.origin === "reference" ? "link" : "bulb"} size={14}/>
                        {reviewNodes ? <span title={title}>{title}</span> : <><span>{role}</span><Icon name="grip" size={13}/></>}
                    </button>
                    {reviewNodes ? <>
                      <WorkflowNodeActions title={title} rename={(original,next)=>renameCard(id,original,next)} settings={!!(node.methodCall || node.configuration)}
                        open={()=>select({kind:'note',id})} remove={()=>{setRemoveError('');setDeleteId(id);}}/>
                      <WorkflowNodeFace node={node} views={notes} fields={fields} running={running} open={()=>select({kind:'note',id})}/>
                    </> : <>
                    <button type="button" data-card-action className="qd-card-delete" title={'删除「'+title+'」'} aria-label={'删除「'+title+'」'}
                      onClick={()=>{setRemoveError('');setDeleteId(id);}}><Icon name="trash" size={13}/></button>
                    <InlineCardTitle title={title} rename={(original,next)=>renameCard(id,original,next)}/>
                      <span className="qd-flow-node-body">
                        {node.resultCard ? <CanvasResultPreview card={node.resultCard} running={running}/> : fields.length > 0 ? fields.map(([label, value]) => (
                          <span key={label} className="qd-flow-field" title={value}>
                            <small>{label}</small><span>{value}</span>
                          </span>
                        )) : <span className="qd-flow-node-text">{node.idea?.detail || config?.requirements || note?.note?.title || "点击配置节点"}</span>}
                      </span>
                      {scale < .72 && !compact(node) && <span className="qd-flow-node-glance">{
                        node.resultCard ? resultGlance(node.resultCard,running) : node.dataset || node.methodCall
                          ? fields.map(([label,value]) => label+"："+value).join(" · ")
                          : config?.capability === "hotel"
                          ? [config.location, config.onsen && ONSEN_LABELS[config.onsen]].filter(Boolean).join(" · ") || "住宿条件待定"
                          : config?.output || node.idea?.method?.output || node.idea?.detail
                      }</span>}
                      <span className="qd-flow-node-ports"><span>输入</span><span>输出</span></span>
</>}
                    </div>
                    <button
                      type="button"
                      className="qd-logic-port outgoing"
                      data-output={id}
                      aria-label={"从「" + title + "」连出"}
                      title={"从「" + title + "」连出"}
                      onClick={(e) => {
                        if (e.detail === 0) setWireFrom(wireFrom === id ? null : id);
                      }}
                    />
                  </div>
                );
              })}
            </div>
            {regionTool && <CanvasRegionSelector board={board} surface={surface} scale={scale} busy={busy} run={runRegion} close={closeRegion}/>}
            {edgeAnchor && <i aria-hidden="true" className="qd-edge-editor-stem" style={{left:edgeAnchor.x * scale,top:edgeAnchor.y * scale + 7,height:editY - edgeAnchor.y * scale - 7}}/>}
            {editing && <section ref={panel} key={ownerId} className="qd-node-expanded" data-workflow-method={reviewMethod || undefined} tabIndex={-1} onKeyDown={event=>{
    if(!reviewMethod || event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing)return;
    event.stopPropagation();
    if(CSS.supports('selector(select:open)') && event.currentTarget.querySelector('select:open'))return;
    event.currentTarget.querySelector<HTMLButtonElement>('.qd-node-expanded-head button')?.click();
  }} aria-label={owner ? "展开卡片「" + notes.get(owner.noteId)?.title + "」" : "展开连线"}
              style={{left:editX,top:editY,width:editWidth,maxHeight:editHeight}}>
              {nodeEditor || edgeEditor}
            </section>}
          </div>
        )}
      </div>
      {!!board.nodes.length && <>
        <div className="qd-canvas-minimap" aria-label="画布导航图">
          <span>导航图</span>
          <svg viewBox={`0 0 ${width} ${height}`} role="button" tabIndex={0} aria-label="导航图定位，方向键平移，回车查看全部" onKeyDown={event=>{
            const delta:Record<string,CanvasPoint>={ArrowLeft:{x:-100,y:0},ArrowRight:{x:100,y:0},ArrowUp:{x:0,y:-100},ArrowDown:{x:0,y:100}};
            if(delta[event.key]){event.preventDefault();frame.current?.scrollBy(delta[event.key].x,delta[event.key].y);}
            if(event.key==='Enter' || event.key===' '){event.preventDefault();fit();}
          }} onClick={event=>{
            const matrix=event.currentTarget.getScreenCTM();
            if(!matrix)return;
            const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
            const target = (event.target as Element).closest<SVGElement>("[data-map-node]")?.dataset.mapNode;
            if (target && nodes.has(target)) {
              select({kind:"note",id:target});
              reveal(nodes.get(target)!);
              return;
            }
            frame.current?.scrollTo(point.x*scale-viewport.width/2,point.y*scale-viewport.height/2);
          }}>
            {board.links.map(link => {
              const from = nodes.get(link.from), to = nodes.get(link.to);
              return from && to && <path key={link.id} d={wireRoute(from,to).d}/>;
            })}
            {Array.from(nodes.values(),node=><rect key={node.noteId} data-map-node={node.noteId} x={node.x} y={node.y} width={nodeWidth(node)} height={expandedHeight(node)} className={selection?.id===node.noteId?'active':''}/>)}
            <rect className="qd-minimap-viewport" x={viewport.x/scale} y={viewport.y/scale} width={Math.min(width,viewport.width/scale)} height={Math.min(height,viewport.height/scale)}/>
          </svg>
        </div>
        <div className="qd-logic-zoom" aria-label="画布缩放">
          <button type="button" aria-label="查找卡片" title="查找卡片" onClick={()=>setSearching(true)}><Icon name="search" size={15}/></button>
          {selection?.kind === "note" && nodes.has(selection.id) && (
            <button type="button" aria-label="定位选中节点" title="定位选中节点" onClick={() => reveal(nodes.get(selection.id)!)}><Icon name="pin" size={15}/></button>
          )}
          <button aria-label="适应画布" title="适应画布" onClick={fit}><Icon name="expand" size={15}/></button>
          <button aria-label="缩小画布" disabled={scale<=.05} onClick={()=>zoom(scale-.1)}>−</button>
          <button aria-label="重置画布缩放" onClick={()=>zoom(1)}>{Math.max(1, Math.round(scale*100))}%</button>
          <button aria-label="放大画布" disabled={scale>=1.8} onClick={()=>zoom(scale+.1)}>＋</button>
        </div>
      </>}
      {searching && <CanvasCardSearch board={board} notes={notes} close={()=>setSearching(false)} pick={id=>{
        setSearching(false);
        select({kind:"note",id});
        const node = nodes.get(id);
        if(node)reveal(node);
      }}/>}
      {deleteId && nodes.has(deleteId) && <ConfirmDialog destructive title="删除卡片？" confirmLabel="删除"
        text={'从当前画布删除「'+notes.get(deleteId)?.title+'」及其 '+board.links.filter(edge=>edge.from===deleteId || edge.to===deleteId).length+' 条连线？'}
        busy={removing} error={removeError} onClose={()=>{if(!removing)setDeleteId(undefined);}}
        onConfirm={async ()=>{
          if(removing)return;
          setRemoving(true);
          try {
            if(await deleteCard(deleteId))setDeleteId(undefined);
            else setRemoveError('未能删除，请重试。');
          } finally {setRemoving(false);}
        }}/>}
      {wireFrom && (
        <div role="status" className="qd-logic-connect-tip">
          选择要连接的下一张卡片<button onClick={cancel}>取消连线</button>
        </div>
      )}
    </div>
  );
}
