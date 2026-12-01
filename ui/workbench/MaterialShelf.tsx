import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import type { OutcomeAction } from '../../src/components/homepage/ScheduleOutcomes';
import { ReviewSearch } from './ReviewSearch';
import { MaterialIcon, MaterialPreview } from './MaterialPreview';
import { materialsFor, type Material, type MaterialPart } from './outcomeMaterials';

type Handlers={openEntry:(entry:MaterialPart['entry'])=>void;onRecord:OutcomeAction;
  onOpenResult:(project:string,task:string,item?:string,id?:string)=>void};
function actions(item:Material,handlers:Handlers) {
  const {entry,todo}=item.part,result=item.delivery;
  const openSource=()=>result && 'projectId' in entry && entry.taskId
    ? handlers.onOpenResult(entry.projectId,entry.taskId,result.itemId,result.id) : handlers.openEntry(entry);
  const edit=todo && 'noteId' in entry ? ()=>handlers.onRecord(entry.noteId,todo,todo.followup&&!todo.followup.receivedAt?'receive':'record') : undefined;
  return {openSource,edit};
}

export function MaterialButtons({part,...handlers}:{part:MaterialPart}&Handlers) {
  const [selected,setSelected]=useState<string>();
  const files=materialsFor(part,false);
  const current=files.find(m=>m.id===selected);
  if(!files.length)return null;
  return <div className="qmat-inline">
    {files.map(m=><button key={m.id} type="button" aria-haspopup="dialog" aria-label={'预览材料：'+m.name}
      onClick={()=>setSelected(m.id)}><MaterialIcon item={m}/><span>{m.name}</span><small>{m.type}</small></button>)}
    {current&&<MaterialPreview key={current.id} item={current} onClose={()=>setSelected(undefined)} {...actions(current,handlers)}/>}
  </div>;
}

type Props=Handlers&{items:Material[];filters:ReactNode;query:string;onQuery:(v:string)=>void;limit:number;onMore:(n:number)=>void};
export function MaterialShelf({items,filters,query,onQuery,limit,onMore,...handlers}:Props) {
  const [search,setSearch]=useState(false),[selected,setSelected]=useState<string>();
  const searchTrigger=useRef(false);
  const needle=query.trim().toLocaleLowerCase();
  const found=items.filter(m=>[m.name,m.type,m.description,m.href,m.part.entry.title,m.part.entry.source,
    m.part.projectName,m.part.outcome?.purpose,m.part.latest,...m.part.uses.map(use=>use.title)].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle));
  const current=items.find(m=>m.id===selected);
  function restore(){
    setSelected(undefined);
    if(searchTrigger.current){searchTrigger.current=false;requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.qmat-shelf .qr-open-search')?.focus());}
  }
  return <section className="qh-shelf qr-outcomes qmat-shelf" aria-label="成果库">
    <div className="qh-shelf-bar qr-outcomes-tools">{filters}
      <ReviewSearch title="搜索成果" inputLabel="搜索成果" placeholder="搜索材料名称、类型或说明" open={search} onOpen={setSearch}
        query={query} onQuery={onQuery} empty="还没有可搜索的材料。" noMatches="没有找到匹配的材料。" selectedId={selected}
        entries={search?found.map(m=>({id:m.id,title:m.name,meta:m.type,excerpt:m.description||m.part.entry.title})):[]}
        onSelect={id=>{searchTrigger.current=true;setSelected(id);}}/>
    </div>
    {found.length ? <>
      <table className="qmat-table" aria-label="成果材料"><thead><tr><th scope="col">材料名称</th><th scope="col">类型</th><th scope="col">成果说明</th></tr></thead>
        <tbody>{found.slice(0,limit).map(m=><tr key={m.id} onClick={e=>{if(!(e.target as Element).closest('button')){e.currentTarget.querySelector('button')?.focus({preventScroll:true});setSelected(m.id);}}}>
          <td><button type="button" aria-label={'预览材料：'+m.name} aria-haspopup="dialog" onClick={()=>setSelected(m.id)}>
            <span className="qmat-icon"><MaterialIcon item={m}/></span><span>{m.name}</span></button></td>
          <td>{m.type}</td><td><span>{m.description || m.part.outcome?.purpose || '—'}</span></td>
        </tr>)}</tbody></table>
      {found.length>limit && <button type="button" className="qr-outcome-more" onClick={()=>onMore(limit+10)}>查看更多材料<Icon name="chevron-down" size={13}/></button>}
    </>:<div className="qmat-empty" role="status"><Icon name="folder" size={23}/><strong>{items.length?'没有匹配的材料':'暂无材料'}</strong></div>}
    {current&&<MaterialPreview key={current.id} item={current} onClose={restore} {...actions(current,handlers)}/>}
  </section>;
}
