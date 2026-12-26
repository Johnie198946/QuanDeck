import { useId, useMemo, type CSSProperties } from 'react';
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/data/inspirationCanvas';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import { createJapanTravelWorkflow } from '../../src/data/japanTravelWorkflow';
import type { Workflow } from '../../src/data/projections/taskMethodLinks';

// This is the same unsaved template the ideas page imports. A preview never inserts it into a board.
let travelTemplate:ReturnType<typeof createJapanTravelWorkflow>|undefined;
export function workflowBoard(flow:Workflow) {
  return flow.kind==='builtin'?(travelTemplate??=createJapanTravelWorkflow()):flow.entry.board;
}

export function TaskWorkflowThumbnail({flow,library,expanded=false}:{flow:Workflow;library:KnowledgeLibrary;expanded?:boolean}) {
  const board=workflowBoard(flow),id=useId();
  const layout=useMemo(()=>{
    const nodes=board.nodes;
    if(!nodes.length)return;
    const minX=Math.min(...nodes.map(n=>n.x)),maxX=Math.max(...nodes.map(n=>n.x));
    const minY=Math.min(...nodes.map(n=>n.y)),maxY=Math.max(...nodes.map(n=>n.y));
    const width=480,height=expanded ? 164 : 130,padding=14;
    const boxWidth=Math.min(136,(width-padding*2)*NODE_WIDTH/(maxX-minX+NODE_WIDTH));
    const boxHeight=maxY===minY ? 37 : Math.min(expanded ? 44 : 34,Math.max(expanded ? 26 : 17,(height-40)*NODE_HEIGHT/(maxY-minY+NODE_HEIGHT)));
    const notes=new Map(library.notes.map(note=>[note.id,note.title]));
    const boxes=nodes.map(node=>{
      const x=maxX===minX?width/2:(padding+boxWidth/2+(node.x-minX)/(maxX-minX)*(width-padding*2-boxWidth));
      const y=maxY===minY?height/2:(padding+boxHeight/2+(node.y-minY)/(maxY-minY)*(height-padding*2-boxHeight));
      const kind=node.dataset?'data':node.resultCard?'result':node.methodCall||node.idea?.method?'method':'note';
      const title=node.displayTitle||node.idea?.title||notes.get(node.noteId)||'未命名卡片';
      return {id:node.noteId,x,y,kind,title};
    });
    return {boxes,byId:new Map(boxes.map(box=>[box.id,box])),boxWidth,boxHeight,width,height};
  },[board,library.notes,expanded]);
  if(!layout)return <div className="qtm-art qtm-blank-art" aria-label="空画布"><span>空画布</span></div>;
  const {boxes,byId,boxWidth,boxHeight,width,height}=layout;
  const fs=Math.min(13,Math.max(expanded ? 9.5 : 8,boxWidth/7.5));
  const chars=Math.max(2,Math.floor((boxWidth-14)/fs));
  return <div className="qtm-art"><svg viewBox={'0 0 '+width+' '+height} role="img" aria-label={flow.title+'工作流，'+boxes.length+' 个节点，'+board.links.length+' 条连线'}>
    <defs><marker id={id} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0 L6 3 L0 6 Z" fill="#768a83"/></marker></defs>
    {board.links.map(link=>{
      const from=byId.get(link.from),to=byId.get(link.to);
      if(!from||!to)return null;
      const sign=to.x>=from.x?1:-1;
      const start=from.x+sign*boxWidth/2,end=to.x-sign*boxWidth/2;
      const bend=Math.max(8,Math.abs(end-start)*.42)*sign;
      return <path key={link.id} className="qtm-edge" pathLength="1"
        style={{'--qtm-delay': Math.round(200 * from.x / width) + 'ms'} as CSSProperties} d={`M${start},${from.y} C${start+bend},${from.y} ${end-bend},${to.y} ${end},${to.y}`} markerEnd={'url(#'+id+')'}/>;
    })}
    {boxes.map(box=>{
      const text=Array.from(box.title);
      const multiline=expanded && boxHeight >= 2*fs+3 && text.length>chars;
      const limit=multiline ? chars*2 : chars;
      const label=text.length>limit ? [...text.slice(0,limit-1),'…'] : text;
      return <g key={box.id} className="qtm-node" data-kind={box.kind} transform={`translate(${box.x-boxWidth/2},${box.y-boxHeight/2})`}>
      <title>{box.title}</title><rect className="qtm-node-box" width={boxWidth} height={boxHeight} rx="4"/>
      <path className="qtm-node-mark" d={`M3.5 5 V${boxHeight-5}`}/>
      <text x="8" y={boxHeight/2-(multiline ? fs*.55 : 0)} dominantBaseline="central" fontSize={fs}>
        {multiline ? <><tspan>{label.slice(0,chars).join('')}</tspan><tspan x="8" dy={fs*1.1}>{label.slice(chars).join('')}</tspan></> : label.join('')}
      </text>
    </g>;})}
  </svg></div>;
}
