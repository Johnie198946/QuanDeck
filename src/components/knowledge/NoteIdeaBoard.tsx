import {useMemo,useRef,useState} from 'react';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {noteIdeaCards} from '../../../ui/workbench/NoteBlocks';
import {IdeaWires} from './NoteIdeaConnections';

export function NoteIdeaBoard({note,startId,onBack}:{note:KnowledgeNote;startId:string;onBack:()=>void}) {
  const root=useRef<HTMLDivElement>(null);
  const {edges,cards}=useMemo(()=>{
    const cards=noteIdeaCards(note.body);
    const edges=(note.ideaFlow?.connections ?? []).filter(edge=>cards.has(edge.from) && cards.has(edge.to));
    const linked=new Set([startId]);
    const queue=[startId];
    for (const id of queue) {
      for (const edge of edges) {
        const neighbor=edge.from===id ? edge.to : edge.to===id ? edge.from : undefined;
        if(!neighbor || linked.has(neighbor))continue;
        linked.add(neighbor);
        queue.push(neighbor);
      }
    }
    return {edges:edges.filter(edge=>linked.has(edge.from) && linked.has(edge.to)),
      cards:[...cards.values()].filter(card=>linked.has(card.id))};
  },[note.body,note.ideaFlow,startId]);
  const orderKey='quandeck.idea-flow-order.'+JSON.stringify([note.id,cards.map(card=>card.id).sort()[0] ?? startId]);
  const [order,setOrder]=useState<string[]>(()=>{
    try {
      const value:unknown=JSON.parse(localStorage.getItem(orderKey) ?? '[]');
      return Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'):[];
    } catch { return []; }
  });
  const rank=new Map(order.map((id,index)=>[id,index]));
  const view=[...cards].sort((a,b)=>(rank.get(a.id) ?? order.length)-(rank.get(b.id) ?? order.length));
  function move(index:number,step:number) {
    const next=view.map(card=>card.id);
    [next[index],next[index+step]]=[next[index+step],next[index]];
    setOrder(next);
    try {localStorage.setItem(orderKey,JSON.stringify(next));} catch { /* The visible arrangement still works. */ }
  }
  return <section className="qn-idea-board">
    <header className="qn-idea-actions"><button type="button" onClick={onBack}>返回帮你记</button><h1>{note.title || '笔记思路'}</h1></header>
    <div className="qn-idea-board-grid" ref={root}>
      {view.map((card,index)=><article key={card.id} data-idea-card={card.id}>
        <header className="qn-idea-actions"><span className="qn-idea-kind">{card.task?'任务':'想法'}</span>
          <button type="button" disabled={!index} onClick={()=>move(index,-1)}>上移</button>
          <button type="button" disabled={index===view.length-1} onClick={()=>move(index,1)}>下移</button>
        </header>
        <p>{card.text || '空白卡片'}</p>
        {(note.ideaFlow?.outputs[card.id] ?? []).map(output=><p key={output.id}>结论 · {output.text}</p>)}
        {edges.filter(edge=>edge.to===card.id).map(edge=><p key={JSON.stringify([edge.from,edge.input?.id])}>{edge.input?'引用 · '+edge.input.text:'待选结论'}</p>)}
      </article>)}
      {!!edges.length && <IdeaWires root={root} connections={edges}/>}
      {!cards.length && <p>这篇笔记暂无已连接的卡片。</p>}
    </div>
  </section>;
}
