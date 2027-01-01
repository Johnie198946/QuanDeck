import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {KnowledgeLibrary,KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {Snapshot,OutputAttachment} from '../../../src/data/types';
import {fileSize} from '../../../src/data/outputFiles';
import {attributedChoices,materialNotes,type TaskNoteFile} from '../../../src/data/taskExcerpts';
import {materialNames,type MaterialKind,type PreparedMaterials} from '../../../src/data/taskPreparation';
import {projectMaterialChoices,taskMaterial} from '../../../src/data/projectTaskMaterials';
import type {ProjectCollectionItem} from '../../../src/data/projections/projectSpaceCollection';
import {ExcerptPicker} from './PreparationFields';
import {I} from './common';

type Props={
  project?:Snapshot;library:KnowledgeLibrary;value:PreparedMaterials;kind:MaterialKind;
  change:(patch:Partial<PreparedMaterials>)=>void;onSource:(row:ProjectCollectionItem)=>void;
  noteFiles:TaskNoteFile[];onNoteFile:(note:KnowledgeNote,file:OutputAttachment)=>void;
  initialCollection?:boolean;
};
const contains=(s:string,q:string)=>s.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase());

function NoteQuotes({note,back,noteFiles,onNoteFile,...props}:{note:KnowledgeNote;back:()=>void}&Pick<Props,'value'|'kind'|'change'|'noteFiles'|'onNoteFile'>){
  const choices=useMemo(()=>attributedChoices(note),[note]);
  return <>
    <div className="qtm-current">
      <button type="button" onClick={back} aria-label="返回笔记列表"><I n="chevron-left"/>其他笔记</button>
      <strong title={note.title}>{note.title||'未命名笔记'}</strong>
    </div>
    {!!note.attachments.length&&<details className="qtm-originals" open={!choices.length||undefined}>
      <summary>笔记附件 · {note.attachments.length} <small>单独选择</small></summary>
      {note.attachments.map(file=>{
        const selected=noteFiles.some(row=>row.noteId===note.id&&row.file.id===file.id);
        return <button type="button" key={file.id} onClick={()=>onNoteFile(note,file)} aria-pressed={selected}>
          <I n={selected?'check':'attachment'} size={14}/><span>{file.name}</span><small>{fileSize(file.size)}</small>
        </button>;
      })}
    </details>}
    {!!choices.length&&<ExcerptPicker choices={choices} {...props}/>}
    {!choices.length&&!note.attachments.length&&<p className="helper">这篇笔记没有可选内容。</p>}
  </>;
}

function BodyChoice({note,value,kind,change,inspect,hasBody}:Pick<Props,'value'|'kind'|'change'>&{
  note:KnowledgeNote;inspect:()=>void;hasBody:boolean;
}){
  // Don't parse a library of long notes on every search keystroke. Only
  // calculate the total for a note with a selection, or on the first click.
  const readBody=()=>attributedChoices(note).filter(row=>row.source==='正文');
  const body=useMemo(()=>hasBody?readBody():[],[hasBody,note]);
  const selected=new Set(value.excerpts.map(row=>row.key));
  const all=body.length>0&&body.every(row=>selected.has(row.key));
  const name=note.title||'未命名笔记';
  const action=all?'移除正文':note.body.trim()?'加入正文':note.attachments.length?'选附件':'选素材';
  function toggle(){
    if(all){
      const keys=new Set(body.map(row=>row.key));
      change({excerpts:value.excerpts.filter(row=>!keys.has(row.key))});
      return;
    }
    const add=(body.length?body:readBody()).filter(row=>!selected.has(row.key));
    if(add.length)change({excerpts:[...value.excerpts,...add.map(row=>({...row,kind}))]});
    else inspect();
  }
  return <button type="button" aria-label={action+' · '+name} aria-pressed={all}
    title={all?'移除这篇笔记的全部正文，保留单独选中的待办和附件':'只加入正文，不含待办、附加素材和附件'}
    onClick={toggle}>{all?<><I n="check" size={13}/>已加正文</>:action}</button>;
}

function LibrarySources({project,library,value,change,kind,noteFiles,onNoteFile}:Props){
  const [query,search]=useState('');
  const [noteId,open]=useState('');
  const list=useRef<HTMLDivElement>(null);
  const last=useRef('');
  const [limit,show]=useState(30);
  const notes=useMemo(()=>materialNotes(library,project?.project.id),[library,project?.project.id]);
  const note=notes.find(n=>n.id===noteId);
  const rows=useMemo(()=>query.trim()?notes.filter(n=>contains(n.title,query)||contains(n.body,query)||
    n.studio?.clips?.some(clip=>contains(clip.title,query)||contains(clip.body??'',query))):notes,[query,notes]);
  const picked=new Map<string,number>();
  for(const row of noteFiles)picked.set(row.noteId,(picked.get(row.noteId)??0)+1);
  const bodies=new Set<string>();
  for(const row of value.excerpts)if(row.note){
    picked.set(row.note.id,(picked.get(row.note.id)??0)+1);
    if(row.source==='正文')bodies.add(row.note.id);
  }
  useLayoutEffect(()=>{
    if(!last.current)return;
    // Focus the newly mounted view once, before a user can type in search.
    list.current?.querySelector<HTMLElement>(noteId?'.qtm-current button':'[data-last]')?.focus();
  },[noteId]);
  return <div ref={list} className="qtm-library">
    {note?<NoteQuotes key={note.id} note={note} value={value} noteFiles={noteFiles} onNoteFile={onNoteFile} kind={kind} change={change} back={()=>{
      open('');
    }}/>:<>
      <label className="find"><I n="search" size={15}/><input type="search" aria-label="搜索笔记" placeholder="搜索笔记标题或正文"
        value={query} onChange={e=>{search(e.target.value);show(30)}}/></label>
      <div className="qprep-options qtm-list" aria-label="可选笔记">
        {rows.slice(0,limit).map(n=>{
          const count=picked.get(n.id);
          const owner=n.studio?.work?.owner?.project;
          const where=owner&&(owner===project?.project.id?'本项目':'其他项目');
          const name=n.title||'未命名笔记';
          const inspect=()=>{last.current=n.id;open(n.id)};
          return <div className="qtm-note-entry" key={n.id}>
            <button type="button" aria-label={'从笔记取材 · '+name} data-last={last.current===n.id||undefined}
              onClick={inspect}>
            <span><I n="document" size={15}/><strong>{name}</strong><I n="chevron-right" size={15}/></span>
            <small>{[where,n.updatedAt.slice(0,10),count?'已选 '+count+' 项':n.attachments.length?n.attachments.length+' 份附件':''].filter(Boolean).join(' · ')}</small>
            </button>
            <BodyChoice note={n} value={value} kind={kind} change={change} inspect={inspect} hasBody={bodies.has(n.id)}/>
          </div>;
        })}
        {rows.length>limit&&<button type="button" className="accentBtn" onClick={()=>show(limit+30)}>显示更多笔记</button>}
        {!rows.length&&<p className="helper">{query?'没有匹配的笔记。试试标题或正文里的关键词。':'还没有已保存的笔记。可以直接写素材或添加文件。'}</p>}
      </div>
    </>}
  </div>;
}

function ProjectSources({project,library,value,onSource}:Props&{project:Snapshot}){
  const [query,search]=useState('');
  const items=useMemo(()=>projectMaterialChoices(project,library).map(item=>({
    item,key:taskMaterial(project.project.id,item).fingerprint})),[library,project]);
  const matching=items.filter(({item})=>contains(item.title+' '+item.text,query));
  const selected=new Set(value.excerpts.map(row=>row.key));
  return <>
    <label className="find"><I n="search" size={15}/><input type="search" aria-label="搜索项目资料" placeholder="搜索项目资料"
      value={query} onChange={e=>search(e.target.value)}/></label>
    <div className="qprep-options qtm-list" aria-label="可选项目资料">
      {matching.map(({item,key})=><button type="button" key={key} aria-pressed={selected.has(key)} onClick={()=>onSource(item)}>
        <span><I n={item.files?.length?'attachment':'document'} size={15}/><strong>{item.title}</strong><I n={selected.has(key)?'check':'plus'}/></span>
        <small>{item.id.startsWith('agenda-result:')&&'日程结果 · '}{item.files?.length?item.files.length+' 份原件 · 随任务附上':item.text.length>5000?'文字节选':'文字'}</small>
      </button>)}
      {!matching.length&&<p className="helper">{query?'没有匹配的项目资料。':'这个项目还没有资料，可以添加文件或从笔记取材。'}</p>}
    </div>
  </>;
}

export function TaskMaterialSources(props:Props){
  const {project,kind,initialCollection}=props;
  const [collection,pick]=useState(!!initialCollection);
  return <>
    <div className="qprep-title">
      {project?<div className="seg" role="group" aria-label="素材来源" data-segment-control="">
        <button type="button" aria-pressed={!collection} onClick={()=>pick(false)}>帮你记</button>
        <button type="button" aria-pressed={collection} onClick={()=>pick(true)}>项目资料</button>
      </div>:<h3>从帮你记取材</h3>}
      <small>加入「{materialNames[kind]}」</small>
    </div>
    {project&&collection?<ProjectSources {...props} project={project}/>:<LibrarySources {...props}/>}
  </>;
}
