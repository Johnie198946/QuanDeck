import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {KnowledgeNote,NoteSelection} from '../../../src/data/knowledgeNotes';
import type {NoteReference} from '../../../src/data/noteDiscussion';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {Icon} from '../../../src/components/ui/Icon';
import type {NoteSendReceipt} from '../../../src/components/knowledge/NoteTaskDialog';
import type {FormatSource} from './FormatPane';
import type {WorkTarget} from '../ReadingDetailContext';
import {WorkAnnotation} from '../WorkAnnotation';
import {MessageSelection} from './MessageSelection';
import {useNoteOptions} from '../NoteOptions';
import {useDocumentImpact,type ImpactOptions} from '../DocumentImpact';
import './inspector.css';

export const EditingControls=createContext<ReactNode>(null);

// The editor owns the work list, the existing Chat owns the composer. Give the
// list a real place next to Chat history so neither covers the other or remounts.
type SidebarOptions={
  impact?:ImpactOptions;
  formatting:FormatSource;
  note:KnowledgeNote; editing:boolean; folded:boolean; empty:boolean; startInChat:boolean;
  reveal:()=>void; edit:(onReady?:()=>void)=>void; restoreView:()=>void; revealEditor?:()=>void;
};
export function useNoteSidebar({impact,formatting,note,editing,folded,reveal,edit,restoreView,empty,startInChat,revealEditor}:SidebarOptions){
  const id=useId();
  const travel=note.studio?.kind==='travel';
  const [host,mount]=useState<HTMLDivElement|null>(null);
  const [actions,mountActions]=useState<HTMLDivElement|null>(null);
  const options=useNoteOptions(revealEditor);
  const activity=formatting.activity;
  const [startOnList]=useState(!startInChat);
  const [list,show]=useState<boolean>();
  const [textDrop,showTextDrop]=useState(false);
  const [sent,announce]=useState<NoteSendReceipt>();
  // Acknowledgement copy is temporary. The task is projected from the ledger
  // independently of this timer, including after leaving the editor.
  useEffect(()=>{
    if(!sent)return;
    const timer=window.setTimeout(()=>announce(undefined),5000);
    return ()=>window.clearTimeout(timer);
  },[sent]);
  function dispatched(receipt:NoteSendReceipt){
    announce(receipt);
    chat();
  }
  const [request,requestWork]=useState<WorkTarget>();
  const [reference,attach]=useState<NoteReference>();
  const field=useRef<HTMLTextAreaElement>(null);
  const insert=useRef<((body:string,text:string,check:(note:KnowledgeNote)=>void)=>Promise<void>)>(undefined);
  // Reading a reply does not switch sidebar tabs or unfold the conversation.
  // A writing view without the note editor only needs it for the duration of the reader.
  function readResult(id:string){
    const open=()=>requestWork({id,closeReader:()=>{if(!editing)restoreView()}});
    if(editing)open();
    else edit(open);
  }
  function work(target?:WorkTarget){
    if(!travel&&!editing&&(!empty||target))edit();
    requestWork(target);
    show(true);
    reveal();
  }
  useEffect(()=>{
    if(formatting.workId)work({id:formatting.workId,exact:formatting.workId.startsWith('receipt:')});
  },[formatting.workId]);
  function chat(){show(false);reveal()}
  function locate(turnId:string){
    chat();
    requestAnimationFrame(()=>{
      const message=document.getElementById(id+'-reply-'+turnId);
      const original=message?.querySelector<HTMLDetailsElement>('details.qnp-original');
      if(original)original.open=true;
      message?.scrollIntoView({block:'start',inline:'nearest'});
      message?.focus({preventScroll:true});
    });
  }
  function cite(value:NoteReference){
    attach(value);
    chat();
    requestAnimationFrame(()=>field.current?.focus({preventScroll:true}));
  }
  const selected=(travel||editing||empty)&&(list??(startOnList&&(!activity?.rows.length||!!formatting.focusTodo)));
  const check=useDocumentImpact(note,impact,chat,locate);
  return {check,activity,insert,edit,openReceipt:formatting.openReceipt,prepare:editing?formatting.flush:undefined,
    sent,dispatched,announce,id,travel,note,host,mount,actions,mountActions,options,field,request,requestWork,reference,attach,
    selected,editing,visible:selected&&!folded,work,readResult,chat,cite,locate,revealEditor,textDrop,showTextDrop};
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
  if(!side||(!side.travel&&side.visible&&!selection))return done;
  const count=side.note.annotations?.length;
  return <>
    <button type="button" className="qds-comment-entry" aria-expanded={side.visible}
      aria-controls={side.id+'-work'} aria-label="查看批注与任务" title={selection?'给选段加批注':'查看批注与任务'}
      onMouseDown={e=>e.preventDefault()} onClick={()=>{
        if(selection){side.work({id:'annotation',selection});return}
        const previous=document.activeElement;
        side.work();
        requestAnimationFrame(()=>{
          // A click or a new selection can put the caret back in the editor
          // or the chat field before the sidebar's first frame.
          if(document.activeElement!==previous&&document.activeElement!==document.body)return;
          const pane=side.host?.querySelector<HTMLElement>('.qn-work');
          const draft=pane?.querySelector<HTMLElement>('.qn-work-annotation textarea');
          if(pane&&!draft)pane.scrollTop=0;
          (draft??pane)?.focus({preventScroll:true});
        });
      }}><Icon name="message" size={15}/><span>批注</span>{!!count&&<small>{count}</small>}</button>
    {done}
  </>;
}

function TravelAnnotations(){
  const side=useSidebar()!;
  const {note,request,requestWork}=side;
  const [editing,edit]=useState<string>();
  const rows=[...note.annotations??[]].reverse();
  const previous=rows.find(r=>r.id===editing);
  const form=request?.id==='annotation';
  const finish=(id?:string)=>{edit(undefined);requestWork(id?{id:'manual:'+id}:undefined)};
  const target=useRef<HTMLDivElement>(null);
  useEffect(()=>{target.current?.scrollIntoView({block:'nearest'})},[request]);
  return <div className="qn-work qds-trip-comments">
    {form||previous?<WorkAnnotation key={JSON.stringify([request,editing])} message={request?.message}
      turnId={request?.turnId} previous={previous&&{...previous,id:'manual:'+previous.id}}
      standalone={{note,finish}}/>:!rows.length?<div className="qds-note-empty">
      <strong>给对话留个批注</strong><p>选中一句话添加批注。需要讨论时，点「带到对话」。</p></div>:
      rows.map(a=><div key={a.id} className="qn-work-manual" ref={request?.id==='manual:'+a.id?target:undefined}
        data-selected={request?.id==='manual:'+a.id||undefined}>
        {a.message&&<blockquote>{a.message.quote}</blockquote>}<p>{a.text}</p>
        <div className="qn-work-actions-line">
          <button type="button" onClick={()=>side.cite({kind:'annotation',annotationId:a.id,text:a.text,message:a.message})}>
            <Icon name="message" size={15}/>带到对话</button>
          {a.turnId&&<button type="button" onClick={()=>side.locate(a.turnId!)}>原对话</button>}
          <button type="button" onClick={()=>edit(a.id)}>修改批注</button>
        </div>
      </div>)}
  </div>;
}

export function NoteSidebarHead({extra,close,busy}:{extra:ReactNode;close:ReactNode;busy:boolean}){
  const side=useSidebar()!;
  const {selected,id}=side;
  return <>
    <MessageSelection/>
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
          <Icon name={side.travel?"pencil":"check-square"} size={16}/>{side.travel?'批注'+(side.note.annotations?.length?' · '+side.note.annotations.length:''):'批注与任务'}</button>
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
      {selected&&(side.travel?<TravelAnnotations/>:!side.editing&&<EmptyAnnotations/>)}
    </div>
  </>;
}

export function ReferencePreview({value,remove}:{value:NoteReference;remove?:()=>void}){
  const side=useSidebar();
  const source=value.kind==='annotation'&&side?.note.annotations?.find(item=>item.id===value.annotationId);
  const copy=value.kind==='annotation'?value.text:value.kind==='message'?value.message.quote:value.selection.quote;
  const quote=value.kind==='annotation'?value.message?.quote||value.selection?.quote:undefined;
  const label=value.kind==='annotation'?'批注':value.kind==='message'?'对话':'原文';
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
  const saved=side.note.annotations?.find(a=>a.turnId===turn.id&&!a.message);
  return <button type="button" className="qds-save-reply" title={saved?'在本篇笔记中查看':'保存到本篇的批注，可编辑、追问或回到原对话'} onClick={()=>{
    if(saved)side.work({id:'manual:'+saved.id});
    else side.work({id:'annotation',turnId:turn.id,selection:turn.reference?.selection??turn.work?.anchor});
  }}><Icon name={saved?'check':'pencil'} size={14}/>{saved?'查看批注':'存为批注'}</button>;
}
