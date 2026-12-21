import type {ReactNode,Ref} from 'react';
import {Icon,type IconName} from '../ui/Icon';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {ProgressBody} from './ProgressBody';

const stamp=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function ProgressCount({done,total,scoped=false,label}:{done:number;total:number;scoped?:boolean;label?:string}){
  return <div className="q-progress-count">
    <div role="progressbar" aria-label={label??(scoped?'关联任务完成度':'项目完成度')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      {total<=16 ? Array.from({length:total},(_,i)=><i key={i} data-done={i<done}/>) : <i data-done="true" style={{width:100*done/total+'%'}}/>}
    </div>
    <span>{scoped?'本篇完成':'已完成'} {done} / {total}</span>
  </div>;
}

/** Task inputs and schedule updates keep distinct owners, validation and retry
 * keys. Both compose progress with the same form and keyboard behaviour. */
type EditorProps = {
  value:string;change:(text:string)=>void;save:()=>void;label:string;placeholder:string;submit:string;
  busy:boolean; disabled?:boolean;id?:string;field?:Ref<HTMLTextAreaElement>;autoFocus?:boolean;readOnly?:boolean;
  children?:ReactNode;actions?:ReactNode;
};
export function ProgressEditor({value,change,save,submit,placeholder,label,busy,disabled,id,field,autoFocus,readOnly,children,actions}:EditorProps){
  const blocked=!!disabled||busy||!value.trim();
  return <form className="q-progress-editor" id={id} onSubmit={e=>{e.preventDefault();if(!blocked)save();}}
    onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing && (e.metaKey||e.ctrlKey)){e.preventDefault();if(!blocked)save();}}}>
    <textarea ref={field} autoFocus={autoFocus} aria-label={label} value={value} placeholder={placeholder}
      rows={2} disabled={busy} readOnly={readOnly} maxLength={2000} onChange={e=>change(e.target.value)}/>
    {children}
    {(actions||submit)&&<footer>{actions}
      {submit && <button type="submit" className="q-work-progress-submit qr-primary-action" disabled={blocked}
        title={submit+'（⌘ / Ctrl + Enter）'}>{submit}</button>}
    </footer>}
  </form>;
}

type EventProps={openNote?:(id:string)=>void;at:string;label:string;origin:string;icon:IconName;text:string;note?:KnowledgeNote;runId?:string;children?:ReactNode};
export function ProgressEvent({openNote,at,label,origin,icon,text,runId,note,children}:EventProps){
  return <li data-origin={origin}>
    <i><Icon name={icon} size={14}/></i>
    <div><div className="q-progress-event"><b>{label}</b>
      {Number.isFinite(Date.parse(at)) && <time dateTime={at}>{stamp.format(new Date(at))}</time>}</div>
      <ProgressBody text={text} runId={runId} note={note}/>{children}
      {openNote&&note&&!note.archivedAt&&<button className="q-progress-source" type="button" onClick={()=>openNote(note.id)}>
        <Icon name="document" size={13}/>来自《{note.title||'未命名笔记'}》<Icon name="arrow-right" size={13}/></button>}
    </div>
  </li>;
}
