import {noteOwner} from '../../data/projections/noteDispatchScope';
import { ModalDialog } from '../ui/ModalDialog';
import { useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { analysisNoteId } from '../../../ui/workbench/projectAnalysisNotes';
import { directorySummary } from '../../../ui/workbench/projectDirectorySummary';
import { useNoteCover } from '../../../ui/workbench/coverStore';
import type { KnowledgeLibrary } from '../../data/knowledgeNotes';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ProjectCreatePage } from '../projects/ProjectCreatePage';
import { Icon } from '../ui/Icon';
import './note-favorites.css';

type Project = Snapshot['project'];
type Choice = {id:string; name:string; coverId?:string; description:string};

function ProjectPicture({coverId}: {coverId?:string}) {
  const url = useNoteCover(coverId ?? 'mist-2');
  return url ? <img src={url} alt="" className="qnf-picture"/> : <span className="qnf-picture"><Icon name="folder" size={20}/></span>;
}

export function NoteFavoriteDialog({noteId, excerpt, library, projects, onSave, onClose}: {
  noteId:string; excerpt:string; library:KnowledgeLibrary; projects:Snapshot[];
  onSave:(targets:Project[])=>Promise<void>; onClose:()=>void;
}) {
  const { api } = useWorkdeck();
  const saveButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Choice[]>([]);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const optionsId = useId();
  const choices = useMemo(() => {
    const notes = new Map(library.notes.filter(note=>!note.archivedAt).map(note=>[note.id,note]));
    const source=notes.get(noteId);
    const owner=source&&noteOwner(source,projects)?.project;
    const created = (project:Project) => Date.parse(project.createdAt ?? '') || 0;
    return projects.filter(row=>row.project.id && !row.project.deletedAt)
      .sort((a,b)=>Number(b.project.id===owner)-Number(a.project.id===owner)||created(b.project)-created(a.project))
      .map(row => {
        const project = row.project, note = notes.get(analysisNoteId(project.id));
        const summary=directorySummary(row,note);
        return {id:project.id, name:project.name, coverId:note?.coverId,
          description:summary.text || (summary.pending ? '等待分析完成' : '暂无项目描述')};
      });
  }, [projects, library.notes,noteId]);
  const term = query.trim().toLocaleLowerCase();
  const results = term ? choices.filter(row=>row.name.toLocaleLowerCase().includes(term)) : choices.slice(0,8);
  const selectedIds = new Set(selected.map(row=>row.id));
  useLayoutEffect(()=>{
    if (creating) return;
    const target = saveButton.current?.disabled ? search.current : saveButton.current;
    target?.focus({ preventScroll:true });
  },[creating]);
  function select(row:Choice) {
    setSelected(rows=>rows.some(existing=>existing.id===row.id) ? rows : [...rows,row]);
    setQuery(''); setActiveIndex(-1); setExpanded(false); setError('');
  }
  async function save() {
    if (lock.current || !selected.length) return;
    lock.current = true;
    setBusy(true); setError(''); setExpanded(false);
    try {
      const current = new Map((await api.listProjects()).filter(row=>!row.project.deletedAt).map(row=>[row.project.id,row.project]));
      const targets = selected.map(row=>{
        const project = current.get(row.id);
        if (!project) throw Error('「' + row.name + '」已不可用，请移除后重试。');
        return project;
      });
      await onSave(targets);
    } catch (cause) {setError(cause instanceof Error ? cause.message : '收藏保存失败，请重试。');}
    finally {lock.current = false; setBusy(false);}
  }

  return createPortal(<ModalDialog aria-label={creating ? '新建收藏项目' : '收藏到项目'}
    className={'qnf-dialog' + (creating ? ' qnf-creating' : '')} busy={creating || busy}
    onDismiss={()=>{ if (expanded) setExpanded(false); else onClose(); }}>
    {creating ? <ProjectCreatePage collectionNoteId={noteId} onCancel={()=>setCreating(false)} onCreated={(id,name)=>{
      select(choices.find(row=>row.id===id) ?? {id,name,description:'暂无项目描述'});
      setCreating(false);
    }}/> : <>
      <header className="qnf-head"><h2>收藏到项目</h2><button data-qd-dismiss aria-label="关闭收藏" type="button" disabled={busy}
        onMouseDown={event=>event.preventDefault()} onClick={onClose}><Icon name="close" size={18}/></button></header>
      <div className="qnf-body">
        <blockquote>{excerpt}</blockquote>
        <div className="qnf-field" onBlur={event=>{
          if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
        }}>
          <label><Icon name="search" size={16}/><input ref={search} type="text" autoComplete="off" role="combobox" aria-label="搜索项目名"
            aria-controls={expanded ? optionsId : undefined} aria-expanded={expanded} aria-autocomplete="list"
            aria-activedescendant={expanded && activeIndex>=0 && results[activeIndex] ? optionsId+'-'+activeIndex : undefined}
            placeholder="搜索项目名" value={query} disabled={busy}
            onClick={()=>setExpanded(true)} onFocus={()=>setExpanded(true)} onChange={e=>{setQuery(e.target.value);setActiveIndex(-1);setExpanded(true);}}
            onKeyDown={event=>{
              if(event.nativeEvent.isComposing) return;
              if(event.key==='ArrowDown' || event.key==='ArrowUp') {
                event.preventDefault(); setExpanded(true);
                const index = event.key==='ArrowDown' ? Math.min(results.length-1,activeIndex+1) : Math.max(0,activeIndex-1);
                setActiveIndex(index);
                document.getElementById(optionsId+'-'+index)?.scrollIntoView({block:'nearest'});
              } else if(event.key==='Enter' && expanded && results[activeIndex]) {
                event.preventDefault(); select(results[activeIndex]);
              }
            }}/></label>
          {expanded && <div className="qnf-dropdown">
            <ul id={optionsId} role="listbox" aria-label={term ? '搜索结果' : '最近创建的项目'} aria-multiselectable="true">
              {results.map((row,index)=><li key={row.id} role="option" aria-selected={selectedIds.has(row.id)} id={optionsId+'-'+index}
                data-active={index===activeIndex || undefined} onMouseDown={e=>e.preventDefault()} onClick={()=>select(row)}>
                <ProjectPicture coverId={row.coverId}/><span>{row.name}</span>{selectedIds.has(row.id) && <Icon name="check" size={14}/>}
              </li>)}
            </ul>
            {!results.length && <p>{term?'没有找到匹配的项目':'还没有项目'}</p>}
            <button type="button" className="qnf-create" onClick={()=>{setExpanded(false);setCreating(true);setError('');}}><Icon name="plus" size={15}/>创建新项目</button>
          </div>}
        </div>
        {!!selected.length && <ul className="qnf-cards" aria-label="已选项目">{selected.map(saved=>{
          const row = choices.find(item=>item.id===saved.id) ?? saved;
          return <li key={row.id}><ProjectPicture coverId={row.coverId}/><div><strong>{row.name}</strong><small>{row.description}</small></div>
            <button type="button" disabled={busy} aria-label={'移除「'+row.name+'」'} onClick={()=>{setSelected(rows=>rows.filter(item=>item.id!==row.id));setError('');}}><Icon name="close" size={15}/></button></li>;
        })}</ul>}
        {error && <p className="qnf-error" role="alert">{error}</p>}
      </div>
      <footer className="qnf-footer"><button ref={saveButton} type="button" disabled={!selected.length || busy} onClick={()=>void save()}>{busy?'正在收藏…':selected.length?'收藏到 '+selected.length+' 个项目':'收藏'}</button></footer>
    </>}
  </ModalDialog>,document.body);
}
