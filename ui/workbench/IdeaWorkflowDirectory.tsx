import { useMemo, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { activeMethodBoard, deleteMethodBoard, deleteMethodTemplate, referencingTasks, type MethodBoard } from '../../src/data/methodBoards';
import { type KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { InspirationBoard } from '../../src/data/inspirationCanvas';
import { useNoteCover, useCoverAlbum } from './coverStore';
import { workflows, workflowKey, type Workflow } from './taskMethodLinks';
import { TaskWorkflowThumbnail, workflowBoard } from './TaskWorkflowThumbnail';
import { DirectoryTitle } from './DirectoryTitle';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import type { WriteLibrary } from '../../src/components/knowledge/MethodLibraryDialog';

type Props={library:KnowledgeLibrary;pending:boolean;error:string;write:WriteLibrary;onCreate:()=>void;onTemplates:()=>void;
  onBoard:(id:string)=>void;onTemplate:(id:string)=>void;onTravel:()=>void};

export function BoardArt({entry,library,preferNodes=false}:{entry:MethodBoard;library:KnowledgeLibrary;preferNodes?:boolean}) {
  const first=entry.board.nodes.map(node=>node.idea?.source?.noteId || node.noteId).find(id=>library.notes.some(note=>note.id===id));
  const cover=useNoteCover(library.notes.find(note=>note.id===first)?.coverId);
  return <div className="qi-flow-art" aria-hidden="true">{cover&&!(preferNodes&&entry.board.nodes.length)?<img src={cover} alt=""/>:<MiniBoard board={entry.board}/>}</div>;
}
function MiniBoard({board}:{board:InspirationBoard}) {
  const nodes=board.nodes.slice(0,8);
  if(!nodes.length)return <div className="qi-empty-board"><Icon name="merge" size={28}/></div>;
  const left=Math.min(...nodes.map(n=>n.x)),top=Math.min(...nodes.map(n=>n.y));
  const width=Math.max(...nodes.map(n=>n.x))-left||1,height=Math.max(...nodes.map(n=>n.y))-top||1;
  const positions=new Map(nodes.map(node=>[node.noteId,{x:19+(node.x-left)/width*66,y:25.5+(node.y-top)/height*60}]));
  return <div className="qi-mini-board"><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%'}}>
    {board.links.map(link=>{const a=positions.get(link.from),b=positions.get(link.to);
      return a&&b?<line key={link.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#8a938a" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>:null;})}
  </svg>{nodes.map(node=><span key={node.noteId} style={{left:(8+(node.x-left)/width*66)+'%',top:(14+(node.y-top)/height*60)+'%'}}>
    <i/><i/></span>)}</div>;
}

export function TravelWorkflowArt() {
  const travelPhoto=useCoverAlbum()[1]?.url;
  return <div className="qi-flow-art"><img src={travelPhoto} alt=""/></div>;
}

export function IdeaWorkflowDirectory({library,pending,error,write,onCreate,onTemplates,onBoard,onTemplate,onTravel}:Props) {
  const cards = useMemo(() => workflows(library).filter(item => item.kind !== 'builtin' || !library.hideTravelTemplateCard), [library]);
  const current = activeMethodBoard(library);
  const [removing,setRemoving] = useState<Workflow>();
  const links = removing && removing.kind !== 'builtin' ? referencingTasks(library,removing.kind,removing.id) : [];
  const removalLabel = removing?.kind === 'builtin' ? '移除模板卡片' : removing?.kind === 'template' ? '删除模板' : '删除画布';
  async function remove() {
    if (!removing || pending) return;
    const saved = await write(fresh => {
      if (removing.kind === 'board') deleteMethodBoard(fresh,removing.id,links);
      else if (removing.kind === 'template') deleteMethodTemplate(fresh,removing.id,links);
      else fresh.hideTravelTemplateCard = true;
    }, removing.kind !== 'builtin');
    if (saved) setRemoving(undefined);
  }
  return <section className="qi-flow-directory" aria-label="画布与方法模板">
    <header className="qi-flow-hero-content">
      <DirectoryTitle icon="merge" tabIndex={-1}>画布与模板</DirectoryTitle>
      <div className="qi-flow-actions">
        <button type="button" className="qi-template-link" onClick={onTemplates}>查看全部模板<Icon name="chevron-right" size={14}/></button>
        <button type="button" className="qr-primary-action" onClick={onCreate} disabled={pending}><Icon name="plus" size={16}/>新建画布</button>
      </div>
    </header>
    <div className="qi-flow-shelves">
      <div className="qi-flow-gallery">{cards.map(item => {
          const board = item.kind === 'board';
          const builtin = item.kind === 'builtin';
          const selected = board && current?.id === item.id;
          const model = workflowBoard(item);
          const kind = board ? selected ? '当前画布' : '画布' : builtin ? '内置模板' : '方法模板';
          const detail = board || !item.summary ? model.nodes.length+' 张卡片 · '+model.links.length+' 条连线' : item.summary;
          return <article key={workflowKey(item)} className="qi-flow-card" data-kind={item.kind}>
            <button type="button" className="qi-flow-open" disabled={pending} onClick={() => board ? onBoard(item.id) : builtin ? onTravel() : onTemplate(item.id)}
              aria-label={(board ? '打开画布：' : builtin ? '使用模板：' : '查看模板：')+item.title}>
              <div className="qi-flow-preview" aria-hidden="true">{model.nodes.length
                ? <TaskWorkflowThumbnail flow={item} library={library} expanded/>
                : item.entry && <BoardArt entry={item.entry} library={library}/>}</div>
              <span className="qi-flow-caption">
                <span className="qi-flow-kind" data-current={selected || undefined}>{kind}</span>
                <strong>{item.title}</strong>
                <small>{detail}</small>
              </span>
            </button>
            <button type="button" className="qi-flow-delete" disabled={pending} onClick={() => setRemoving(item)}
              aria-label={(builtin ? '移除模板卡片' : board ? '删除画布' : '删除模板')+'「'+item.title+'」'}><Icon name="trash" size={15}/></button>
          </article>;
        })}</div>
      {removing && <ConfirmDialog destructive title={removalLabel} confirmLabel={removing.kind === 'builtin' ? '移除' : '删除'}
        text={removing.kind === 'builtin' ? '从首页移除「'+removing.title+'」？仍可从模板库使用。'
          : removalLabel+'「'+removing.title+'」？'+(links.length ? '将同时解除 '+links.length+' 项任务的工作流关联。' : '')}
        busy={pending} error={error} onConfirm={() => void remove()} onClose={() => {if (!pending) setRemoving(undefined);}}/>}
      {error && !removing && <p role="alert">{error}</p>}
    </div></section>;
}
