import {useMemo,useState} from 'react';
import {NoteExcerpt} from '../../src/components/knowledge/NoteExcerpt';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {resultParts,type ResultExcerpt} from '../../src/data/noteResultExcerpts';
import {workDocuments,type NoteWorkRow,type WorkText} from '../../src/data/projections/noteWork';
import {readWorkDocument} from '../../src/data/workDocument';
import {useReadingDetail} from './ReadingDetailContext';
import './work-excerpt.css';

const pageSize=40;

export function ExcerptIcon(){
  return <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M4 3.5h12M4 8h9M4 12.5h5M15 11v6m-3-3h6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round"/>
  </svg>;
}

export function WorkExcerptDialog({projectId,items,rows,onClose}:{
  projectId:string;items:WorkText[];rows:NoteWorkRow[];onClose:()=>void;
}){
  const {work}=useReadingDetail()!;
  // Freeze the versions shown when opening. A newer receipt must not silently
  // replace checked paragraphs, including while a local file is loading.
  const [initial]=useState(()=>({
    body:work.body,
    sources:items.map(item=>{
      const row=rows.find(row=>row.taskId===item.taskId)!;
      const choices:WorkText[]=[row.material!,...workDocuments(row)];
      return {title:row.heading??row.title,choices};
    }),
  }));
  const [sources,setSources]=useState(items);
  const [picked,setPicked]=useState(new Set<string>());
  const [limits,setLimits]=useState<Record<string,number>>({});
  const [query,search]=useState('');
  const [pending,setPending]=useState('');
  const [error,fail]=useState('');
  const groups=useMemo(()=>sources.map(item=>({item,parts:resultParts(item.text)})),[sources]);
  const choices=groups.flatMap(({item,parts})=>{
    const selected=parts.filter(p=>picked.has(item.id+':'+p.offset));
    return selected.length?[{item,parts:selected}]:[];
  });
  const count=choices.reduce((total,cut)=>total+cut.parts.length,0);
  const filter=query.trim().toLocaleLowerCase();
  const busy=!!pending;
  const canSearch=groups.reduce((n,g)=>n+g.parts.length,0)>8;
  const hits=groups.map(g=>g.parts.filter(p=>!filter||p.text.toLocaleLowerCase().includes(filter)));

  async function changeSource(index:number,id:string){
    const next=initial.sources[index].choices.find(item=>item.id===id);
    if(!next||busy)return;
    fail('');
    setPending(id);
    try{
      const item=next.document?{...next,text:await readWorkDocument(next.document)}:next;
      const previous=sources[index];
      setPicked(before=>new Set([...before].filter(key=>!key.startsWith(previous.id+':'))));
      setSources(before=>before.map((source,i)=>index===i?item:source));
      search('');
    }catch(reason){
      fail(reason instanceof Error?reason.message:'无法读取原件，请重试。');
    }finally{setPending('');}
  }

  async function append(cuts:ResultExcerpt[]){
    if(busy||!cuts.length)return;
    setPending('save');fail('');
    try{
      await work.revisionEdit.appendResult(projectId,cuts,initial.body);
      onClose();
    }catch(reason){
      fail(reason instanceof Error?reason.message:'未能加入笔记，请重试。');
    }finally{setPending('');}
  }

  const multiple=groups.length>1;
  function origin(i:number){
    const source=initial.sources[i],item=groups[i].item;
    if(source.choices.length<2)return null;
    return <label className="qn-excerpt-source" title={item.document?.name||'任务回复'}>
      <Icon name={item.document?'attachment':'message'} size={14}/>
      <span>{item.document?.name||'任务回复'}</span><Icon name="chevron-down" size={13}/>
      <select aria-label={'选段来源 · '+source.title} value={item.id}
        disabled={busy} onChange={e=>void changeSource(i,e.target.value)}>
        {source.choices.map(option=><option key={option.id} value={option.id}>{option.document?'原件 · '+option.document.name:'任务回复'}</option>)}
      </select>
    </label>;
  }

  return <ModalDialog className="qn-paper-dialog qn-excerpts" aria-label="选段加回笔记" onDismiss={onClose}
    busy={busy} initialFocus={canSearch?'input[type=search]':'input[type=checkbox]'} dismissOnBackdrop>
    <header>
      <h2>选段加回笔记</h2>
      {!multiple&&origin(0)}
      <DialogCloseButton label="关闭选段" onClick={onClose} disabled={busy}/>
    </header>
    {canSearch&&<label className="qn-excerpt-search"><Icon name="search" size={16}/>
      <input type="search" aria-label="搜索结果段落" value={query} onChange={e=>search(e.target.value)} placeholder="搜索段落" disabled={busy}/></label>}
    <div className="qn-excerpt-body">
      {groups.map(({item,parts},i)=>{
        const source=initial.sources[i];
        const limit=limits[item.id]??pageSize;
        return <section key={item.taskId} aria-label={source.title}>
          {multiple&&<div className="qn-excerpt-heading">
            <h3>{source.title}</h3>{origin(i)}
          </div>}
          {hits[i].slice(0,limit).map(part=>{
            const key=item.id+':'+part.offset;
            return <label className="qn-excerpt-part" key={key}>
              <input type="checkbox" disabled={busy} checked={picked.has(key)} onChange={e=>{
                const next=new Set(picked);
                if(e.target.checked)next.add(key);else next.delete(key);
                setPicked(next);fail('');
              }}/>
              <span className="qn-part-check" aria-hidden="true"><Icon name="check" size={13}/></span>
              <NoteExcerpt text={part.text} inertLinks/>
            </label>;
          })}
          {hits[i].length>limit&&<button type="button" className="qn-excerpt-more" disabled={busy}
            onClick={()=>setLimits({...limits,[item.id]:limit+pageSize})}>显示更多段落 · 还有 {hits[i].length-limit} 段</button>}
          {!hits[i].length&&<p className="qn-excerpt-empty">{parts.length?'没有匹配的段落':source.choices.length>1?'没有可选段落，请切换来源。':'这份结果没有可选的文字段落。'}</p>}
        </section>;
      })}
    </div>
    {error&&<p className="qn-excerpt-error" role="alert">{error}</p>}
    <footer>
      <span role="status" aria-live="polite">{pending&&pending!=='save'?'正在读取原件…':
        <span key={count}>已选 <strong>{count}</strong> 段</span>}</span>
      {count>0&&<button type="button" className="qn-excerpt-clear" disabled={busy}
        onClick={()=>{setPicked(new Set());fail('');}}>清空</button>}
      <button type="button" disabled={busy} className="qn-excerpt-cancel" onClick={onClose}>取消</button>
      <button type="button" disabled={!count||busy} className="qn-excerpt-append" onClick={()=>void append(choices)}>
        <ExcerptIcon/>{pending==='save'?'正在加入…':'加入笔记'}
      </button>
    </footer>
  </ModalDialog>;
}
