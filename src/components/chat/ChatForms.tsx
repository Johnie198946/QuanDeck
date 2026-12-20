import {useRef,useState,type ReactNode} from 'react';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {toolLabels,type ToolCall} from '../../data/chat/catalog';
import {saveNoteAction,type SavedAction} from '../../state/chatActions';
import {createStudio,submitStudio} from '../../data/studioStore';
import {noteFormats} from '../../data/studioIntents';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {blankNote} from '../knowledge/noteDraft';
import {Icon} from '../ui/Icon';

export function Review({title,children,close,confirm='确认保存',run}:{
  title:string;children:ReactNode;close:()=>void;confirm?:string;run:()=>Promise<void>;
}){
  const [busy,setBusy]=useState(false),[issue,report]=useState('');
  const lock=useRef(false);
  async function submit(){
    if(lock.current)return;
    setBusy(true);lock.current=true;report('');
    try{await run()}catch(e){report(e instanceof Error?e.message:'未能保存，请重试。')}
    finally{setBusy(false);lock.current=false}
  }
  return <ModalDialog className="qchat-form" onDismiss={close} busy={busy} aria-label={title} initialFocus="input,textarea">
    <form onSubmit={e=>{e.preventDefault();void submit()}}>
      <header><h2>{title}</h2><DialogCloseButton label="关闭操作" onClick={close} disabled={busy}/></header>
      <div>{children}{issue&&<p role="alert">{issue}</p>}</div>
      <footer><button className="qd-btn ghost" type="button" disabled={busy} onClick={close}>取消</button>
        <button className="qr-primary-action" type="submit" disabled={busy}>{busy?'处理中…':confirm}</button></footer>
    </form>
  </ModalDialog>;
}

export function Choice({title,items,pick,close,empty,create}:{title:string;
  items:{id:string;title:string;detail?:string}[];pick:(id:string)=>void;close:()=>void;
  empty:string;create?:{label:string;run:()=>void};
}){
  const [query,search]=useState('');
  const matches=items.filter(row=>[row.title,row.detail].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <ModalDialog className="qchat-form" onDismiss={close} aria-label={title} initialFocus="input">
    <header><h2>{title}</h2><DialogCloseButton label="关闭选择" onClick={close}/></header>
    {!!items.length&&<input type="search" aria-label="筛选列表" placeholder="按名称或内容查找" value={query} onChange={e=>search(e.target.value)}/>}
    <div className="qchat-choices">{!matches.length&&<p>{items.length?'没有匹配项，换一个关键词。':empty}</p>}
      {matches.map(r=><button type="button" key={r.id} onClick={()=>pick(r.id)}>
        <span>{r.title}{r.detail&&<small>{r.detail}</small>}</span><Icon name="chevron-right" size={14}/>
      </button>)}
    </div>
    {create&&<footer><button type="button" className="qr-primary-action" onClick={create.run}>{create.label}</button></footer>}
  </ModalDialog>;
}

export function NoteForm({call,note,projectName,id,close,saved,connected}:{call:ToolCall;connected:boolean;note?:KnowledgeNote;
  projectName?:string;id:string;close:()=>void;saved:(action:SavedAction)=>void;
}){
  const {api,toast}=useWorkdeck();
  const [format,asFormat]=useState(call.format);
  const [compose,generate]=useState(false);
  const writing=connected&&compose;
  const {tool}=call;
  const [title,rename]=useState(call.title||'');
  const [text,edit]=useState(call.text||'');
  const appending=tool==='append';
  const creating=tool==='note';
  const titleField=tool==='rename'||creating;
  const draft=creating||appending||tool==='tripIdea';
  return <Review title={toolLabels[tool]} close={close} run={async()=>{
    if(creating){
      if(!text.trim())throw Error('请填写笔记内容。');
      const input=[title.trim()&&'# '+title.trim(),text.trim()].filter(Boolean).join('\n');
      if(input.length>6000)throw Error('标题和正文合计超过 6000 字，请缩短后保存。');
      const n=await createStudio(blankNote(id),input,false,!writing,format);
      saved({label:'已保存「'+n.title+'」',target:{page:'notes',id:n.id}});
      if(writing)void submitStudio(n,'write',input).catch(e=>toast(e instanceof Error?e.message:'请在笔记中重试','error'));
    }else{
      if(!note)throw Error('请重新选择笔记。');
      saved(await saveNoteAction(api,call,note,tool==='rename'?title:text));
    }
  }} confirm={writing?'保存并生成':tool==='collect'?'确认收藏':tool==='unstar'?'取消收藏':'确认保存'}>
    {note&&<p>「{note.title}」{projectName?' 的正文将收藏到「'+projectName+'」':''}</p>}
    {note&&appending&&<blockquote>{note.body.length>140?'…':''}{note.body.slice(-140)}</blockquote>}
    {creating&&<label>笔记类型<select value={format||''} onChange={e=>asFormat(noteFormats.find(k=>k===e.target.value))}>
      <option value="">普通笔记</option>
      {noteFormats.map(k=><option key={k} value={k}>{k}</option>)}
    </select></label>}
    {titleField&&<label>笔记标题{creating?'（选填）':''}<input value={title} maxLength={58} required={!creating}
      onChange={e=>rename(e.target.value)} placeholder={creating?'留空时从正文取标题':'输入新标题'}/></label>}
    {draft&&<label>{creating?'笔记正文':appending?'追加内容':'想去的地点'}<textarea value={text}
      required rows={tool==='tripIdea'?2:8} maxLength={tool==='tripIdea'?150:creating?6000:50000} onChange={e=>edit(e.target.value)}/></label>}
    {creating&&connected&&<label className="qchat-write">
      <input type="checkbox" checked={compose} onChange={e=>generate(e.target.checked)}/>保存后请默认 Agent 生成{format||'正文'}
    </label>}
    {creating&&(text.length+title.length>5900)&&<p>本次可保存 6000 字，含标题。当前正文 {text.length} 字。</p>}
  </Review>;
}
