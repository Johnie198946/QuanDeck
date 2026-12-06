import { Icon } from '../ui/Icon';
import { memo, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { flowLines, type FlowDiagram as FlowData } from '../../data/flowDiagram';
import './flow-diagram.css';

interface Props { graph: FlowData; title: string; states?: Record<string, string>; onNode?: (id: string) => void }
const FlowSvg = memo(function FlowSvg({ graph, title, states, onNode }: Props) {
  const marker = `flow-arrow-${useId().replace(/:/g, '')}`;
  const nodeData = new Map(graph.nodes.map(n => [n.id, n]));
  return <svg className="qd-flow-svg" viewBox={`0 0 ${graph.layout.width} ${graph.layout.height}`} width={graph.layout.width} height={graph.layout.height} role="img" aria-label={title}>
    <title>{title}</title><desc>箭头表示有向关系，虚线表示返回或循环。下方提供相同的文字节点与连接关系。</desc>
    <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
    {graph.layout.edges.map(e => <g className={`qd-flow-edge${e.returnEdge ? ' is-return' : ''}`} key={e.index}>
      <path d={e.path} markerEnd={`url(#${marker})`} />
      {graph.edges[e.index].label && <text x={e.x} y={e.y} textAnchor="middle">{flowLines(graph.edges[e.index].label!).map((line, i, lines) => <tspan key={i} x={e.x} dy={i ? 16 : -(lines.length-1)*8}>{line}</tspan>)}</text>}
    </g>)}
    {graph.layout.nodes.map(box => {
      const n = nodeData.get(box.id)!;
      const action = onNode ? () => onNode(n.id) : undefined;
      return <g key={n.id} className={`qd-flow-node kind-${n.kind}${onNode ? ' is-action' : ''}`} role={onNode ? 'button' : undefined} tabIndex={onNode ? 0 : undefined} aria-label={`${n.label}${states?.[n.id] ? ` · ${states[n.id]}` : ''}${onNode ? '，打开任务' : ''}`} onClick={action} onKeyDown={onNode ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); action?.(); } } : undefined}>
        <title>{n.label}{n.detail ? `：${n.detail}` : ''}</title>
        <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={n.kind === 'start' || n.kind === 'end' ? 32 : 8} />
        {n.kind === 'decision' && <path className="qd-flow-decision" d={`M ${box.x+14} ${box.y+16} l 6 -6 l 6 6 l -6 6 z`} />}
        <text x={box.x+box.width/2} y={box.y+26} textAnchor="middle">{box.lines.map((line, index) => <tspan key={index} x={box.x+box.width/2} dy={index ? 22 : 0}>{line}</tspan>)}</text>
        {states?.[n.id] && <text className="qd-flow-state" x={box.x+box.width/2} y={box.y+box.height-10} textAnchor="middle">{states[n.id]}</text>}
      </g>;
    })}
  </svg>;
});

function FlowText({ graph, onNode, states }: Props) {
  return <details className="qd-flow-text"><summary>文字步骤与连接关系</summary><ol>{graph.nodes.map(n => <li key={n.id}>{onNode ? <button type="button" className="qd-link" onClick={() => onNode(n.id)}>{n.label}</button> : <strong>{n.label}</strong>}{states?.[n.id] && <span> · {states[n.id]}</span>}{n.detail && <p>{n.detail}</p>}<ul>{graph.edges.filter(e => e.from === n.id).map((e, i) => <li key={i}>{e.label ? `${e.label} → ` : '下一步 → '}{graph.nodes.find(target => target.id === e.to)?.label}</li>)}</ul></li>)}</ol></details>;
}

function FlowViewport(props: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const entry = props.graph.layout.nodes[0];
  useEffect(() => {
    const el = viewport.current;
    if (!el || !entry) return;
    // Keep the entry step readable on a narrow screen; the user can pan to branches.
    const center = () => { el.scrollLeft = Math.max(0, entry.x + entry.width / 2 - el.clientWidth / 2); };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(el);
    return () => observer.disconnect();
  }, [entry?.x, entry?.width]);
  return <div className="qd-flow-scroll" ref={viewport} tabIndex={0} aria-label="流程图，可横向和纵向滚动"><FlowSvg {...props} /></div>;
}

function ExpandedFlow(props: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return createPortal(<dialog className="qd-flow-dialog" ref={dialog} aria-label={`${props.title} · 放大流程图`} onCancel={event => { event.preventDefault(); event.stopPropagation(); props.onClose(); }}>
    <header><h2>{props.title}</h2><button data-qd-dismiss aria-label="关闭" autoFocus type="button" className="qd-btn ghost small" onClick={props.onClose}><Icon name="close" size={18}/></button></header>
    <FlowViewport {...props} />
    {props.graph.layout.edges.some(edge => edge.returnEdge) && <p className="qd-flow-legend">虚线箭头表示返回步骤。</p>}
    <FlowText {...props} />
  </dialog>, document.body);
}

/** Use the compact route only when it expresses every node and edge of the source. */
function linearSteps(graph: FlowData) {
  if (graph.edges.length !== graph.nodes.length - 1 || graph.edges.some(edge => edge.label) || graph.nodes.some(node => node.kind === 'decision')) return;
  const first = graph.nodes.find(node => graph.edges.every(edge => edge.to !== node.id));
  if (!first) return;
  const steps = [first];
  while (steps.length < graph.nodes.length) {
    const outgoing = graph.edges.filter(edge => edge.from === steps.at(-1)!.id);
    const next = outgoing.length === 1 && graph.nodes.find(node => node.id === outgoing[0].to);
    if (!next || steps.includes(next)) return;
    steps.push(next);
  }
  return steps;
}

/** Small silhouette of the actual graph, including disconnected nodes and return paths. */
function FlowMap({ graph }: { graph: FlowData }) {
  return <svg className="qd-flow-map" viewBox={`0 0 ${graph.layout.width} ${graph.layout.height}`} aria-hidden="true">
    {graph.layout.edges.map(edge => <path key={edge.index} d={edge.path} className={edge.returnEdge ? 'is-return' : undefined} />)}
    {graph.layout.nodes.map(node => <rect key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} rx={18}/>)}
  </svg>;
}

function NodeName({ node, states, onNode }: Pick<Props, 'states' | 'onNode'> & { node: FlowData['nodes'][number] }) {
  const label = <><span className="qd-flow-name">{node.label}</span>{states?.[node.id] && <small>{states[node.id]}</small>}</>;
  const title = [node.label, node.detail, states?.[node.id]].filter(Boolean).join(' · ');
  return onNode
    ? <button type="button" className="qd-flow-stop" title={title} onClick={() => onNode(node.id)}>{label}</button>
    : <span className="qd-flow-stop" title={title}>{label}</span>;
}

function BranchPreview({ graph, onNode, states }: Props) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const outgoing = new Map(graph.nodes.map(node => [node.id, [] as FlowData['edges']]));
  graph.edges.forEach(edge => outgoing.get(edge.from)?.push(edge));
  const source = graph.layout.nodes.find(node => outgoing.get(node.id)!.length > 1)?.id ?? graph.edges[0]?.from;
  return <div className="qd-flow-overview">
    <FlowMap graph={graph}/>
    {source ? <div className="qd-flow-junction">
      <NodeName node={nodes.get(source)!} states={states} onNode={onNode}/>
      <div className="qd-flow-exits" role="list" aria-label="后续步骤">
        {outgoing.get(source)!.slice(0, 3).map(({ to, label }, index) => <div className="qd-flow-exit" role="listitem" key={index}>
          {label && <span className="qd-flow-condition" title={label}>{label}</span>}
          <NodeName node={nodes.get(to)!} states={states} onNode={onNode}/>
        </div>)}
      </div>
    </div> : <div className="qd-flow-islands">{graph.nodes.slice(0, 3).map(node => <NodeName key={node.id} node={node} states={states} onNode={onNode}/>)}</div>}
  </div>;
}

export const FlowDiagram = memo(function FlowDiagram({ graph, title, states, onNode }: Props) {
  const [expanded, setExpanded] = useState(false);
  const open = () => setExpanded(true);
  const steps = linearSteps(graph);
  const visibleSteps = steps && (steps.length > 4 ? [steps[0], steps[1], undefined, steps.at(-1)!] : steps);
  return <div className="qd-flow" data-flow-diagram="1" role="group" aria-label={title}>
    <div className="qd-flow-toolbar">
      <span><Icon name="merge" size={15}/>{graph.nodes.length} 个步骤{!steps && ` · ${graph.edges.length} 条连线`}</span>
      <button type="button" aria-haspopup="dialog" className="qd-flow-expand" aria-label="放大流程图" onClick={open}><Icon name="expand" size={13}/>展开</button>
    </div>
    {visibleSteps ? <div className="qd-flow-track" role="list" aria-label="流程顺序">
      {visibleSteps.map((node, index) => <div role="listitem" key={node ? 'step-' + node.id : 'omitted'} className="qd-flow-station">
        {index > 0 && <Icon name="arrow-right" size={13}/>}
        {node ? <NodeName node={node} states={states} onNode={onNode}/> :
          <button type="button" className="qd-flow-omitted" onClick={open} aria-label={`查看中间 ${graph.nodes.length - 3} 个步骤`}>＋{graph.nodes.length - 3} 步</button>}
      </div>)}
    </div> : <BranchPreview title={title} graph={graph} states={states} onNode={onNode}/>}
    {expanded && <ExpandedFlow graph={graph} title={title} states={states} onClose={() => setExpanded(false)}
      onNode={onNode && (id => { setExpanded(false); onNode(id); })}/>}
  </div>;
});
