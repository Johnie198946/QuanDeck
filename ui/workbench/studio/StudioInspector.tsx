import {createContext,useContext,useId,useRef,useState,type ReactNode} from 'react';
import type {KnowledgeNote,NoteSelection} from '../../../src/data/knowledgeNotes';
import type {NoteReference} from '../../../src/data/noteDiscussion';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {Icon} from '../../../src/components/ui/Icon';
import type {WorkTarget} from '../ReadingDetailContext';
import {useNoteOptions} from '../NoteOptions';
import './inspector.css';

export const EditingControls=createContext<ReactNode>(null);

// The editor owns the work list, the existing Chat owns the composer. Give the
// list a real place next to Chat history so neither covers the other or remounts.
type SidebarOptions={
  note:KnowledgeNote; editing:boolean; folded:boolean; empty:boolean; startInChat:boolean;
  reveal:()=>void; edit:()=>void; revealEditor?:()=>void;
};
export function useNoteSidebar({note,editing,folded,reveal,edit,empty,startInChat,revealEditor}:SidebarOptions){
  const id=useId();
  const [host,mount]=useState<HTMLDivElement|null>(null);
  const [actions,mountActions]=useState<HTMLDivElement|null>(null);
  const options=useNoteOptions(revealEditor);
  const [list,show]=useState(!startInChat);
  const [request,requestWork]=useState<WorkTarget>();
  const [reference,attach]=useState<NoteReference>();
  const field=useRef<HTMLTextAreaElement>(null);
  function work(target?:WorkTarget){
    if(!editing&&(!empty||target))edit();
    requestWork(target);
    show(true);
    reveal();
  }
  function chat(){show(false);reveal()}
  function locate(turnId:string){
    chat();
    requestAnimationFrame(()=>{
      const message=document.getElementById(id+'-reply-'+turnId);
      message?.scrollIntoView({block:'start',inline:'nearest'});
      message?.focus({preventScroll:true});
    });
  }
  function cite(value:NoteReference){
    attach(value);
    chat();
    requestAnimationFrame(()=>field.current?.focus({preventScroll:true}));
  }
  const selected=(editing||empty)&&list;
  return {id,note,host,mount,actions,mountActions,options,field,request,requestWork,reference,attach,
    selected,editing,visible:selected&&!folded,work,chat,cite,locate};
}

export const NoteSidebar=createContext<ReturnType<typeof useNoteSidebar>|null>(null);
export const useSidebar=()=>useContext(NoteSidebar);

export function EmptyAnnotations(){
  return <div className="qds-note-empty">
    <Icon name="message" size={24}/>
    <strong>给文字留个批注</strong>
    <p>选中正文，点「批注」。保存后可以带到对话里继续讨论。</p>
  </div>;
}

export function InspectorActions({selection}:{selection?:NoteSelection}){
  const side=useSidebar();
  const done=useContext(EditingControls);
  if(!side)return done;
  const count=side.note.annotations?.length;
  return <>
    <button type="button" className="qds-comment-entry" aria-expanded={side.visible}
      aria-controls={side.id+'-work'} aria-label="查看批注与任务" title={selection?'给选段加批注':'查看批注与任务'}
      onMouseDown={e=>e.preventDefault()} onClick={()=>{
        if(selection){side.work({id:'annotation',selection});return}
        side.work();
        requestAnimationFrame(()=>{
          const pane=side.host?.querySelector<HTMLElement>('.qn-work');
          const draft=pane?.querySelector<HTMLElement>('.qn-work-annotation textarea');
          if(pane&&!draft)pane.scrollTop=0;
          (draft??pane)?.focus({preventScroll:true});
        });
      }}><Icon name="message" size={15}/><span>批注</span>{!!count&&<small>{count}</small>}</button>
    {done}
  </>;
}

export function NoteSidebarHead({extra,close,busy}:{extra:ReactNode;close:ReactNode;busy:boolean}){
  const side=useSidebar()!;
  const {selected,id}=side;
  return <>
    <div className="qds-side-head">
      <div className="qds-side-tabs qds-tabs" aria-label="笔记侧栏" role="tablist" onKeyDown={e=>{
        if(!['Home','End','ArrowRight','ArrowLeft'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;
        e.preventDefault();
        const list=e.key==='Home'||e.key!=='End'&&!selected;
        if(list)side.work();else side.chat();
        document.getElementById(id+(list?'-tab-work':'-tab-chat'))?.focus({preventScroll:true});
      }}>
        <button type="button" role="tab" id={id+'-tab-work'} aria-controls={id+'-work'}
          tabIndex={selected?0:-1} aria-selected={selected} onClick={()=>side.work()}>
          <Icon name="check-square" size={16}/>批注与任务</button>
        <button type="button" role="tab" id={id+'-tab-chat'} aria-controls={id+'-chat'}
          tabIndex={selected?-1:0} aria-selected={!selected} onClick={side.chat}>
          <Icon name="message" size={16}/>对话{busy&&<i title="正在回答" aria-label="正在回答"/>}</button>
      </div>
      <div className="qds-side-action" ref={side.mountActions} hidden={!selected}>
        {selected&&!side.editing&&<button type="button" className="qn-work-add-note" aria-label="添加批注"
          onClick={()=>side.work({id:'annotation'})}><Icon name="pencil" size={15}/>写批注</button>}
      </div>
      {!selected&&extra}
      {close}
    </div>
    <div ref={side.mount} role="tabpanel" id={id+'-work'} aria-labelledby={id+'-tab-work'}
      className="qds-inspector" hidden={!selected}>
      {selected&&!side.editing&&<EmptyAnnotations/>}
    </div>
  </>;
}

export function ReferencePreview({value,remove}:{value:NoteReference;remove?:()=>void}){
  const side=useSidebar();
  const source=value.kind==='annotation'&&side?.note.annotations?.find(item=>item.id===value.annotationId);
  const copy=value.kind==='annotation'?value.text:value.selection.quote;
  const quote=value.kind==='annotation'?value.selection?.quote:undefined;
  const label=value.kind==='annotation'?'批注':'原文';
  const title=quote?copy+'\n原文「'+quote+'」':copy;
  const content=<><Icon name={value.kind==='annotation'?'pencil':'document'} size={14}/>
    <b>{label}</b><span className="qds-cite-copy"><span>{copy}</span>{quote&&<small>原文「{quote}」</small>}</span></>;
  return <span className="qds-citation">
    {source&&side&&!remove?<button type="button" title={'回到批注 · '+title} onClick={()=>side.work({id:'manual:'+source.id})}>
      {content}<Icon name="chevron-right" size={13}/></button>:<span title={title}>{content}</span>}
    {remove&&<button type="button" className="qds-cite-remove" aria-label={'移除'+label+'引用'} title="移除引用"
      onClick={()=>{remove();side?.field.current?.focus()}}><Icon name="close" size={14}/></button>}
  </span>;
}

export function SaveReply({turn}:{turn:StudioTurn}){
  const side=useSidebar();
  if(!side||!(turn.result?.work?.answer||turn.result?.shape.answer)?.trim())return null;
  const saved=side.note.annotations?.find(a=>a.turnId===turn.id);
  return <button type="button" className="qds-save-reply" onClick={()=>{
    if(saved)side.work({id:'manual:'+saved.id});
    else side.work({id:'annotation',turnId:turn.id,selection:turn.reference?.selection??turn.work?.anchor});
  }}><Icon name={saved?'check':'pencil'} size={14}/>{saved?'查看批注':'存为批注'}</button>;
}
