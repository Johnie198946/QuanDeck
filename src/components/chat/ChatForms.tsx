import {useRef,useState,type ReactNode} from 'react';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {toolLabels,type ToolCall} from '../../data/chat/catalog';
import {saveNoteAction,type SavedAction} from '../../state/chatActions';
import {createStudio,submitStudio} from '../../data/studioStore';
import {noteFormats} from '../../data/studioIntents';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {blankNote} from '../knowledge/noteDraft';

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
  return <ConfirmDialog title={title} text="" confirmLabel={confirm} onClose={close}
    onConfirm={()=>void submit()} error={issue} busy={busy}>{children}</ConfirmDialog>;
}

export function Choice({title,items,pick,close,empty,create}:{title:string;
  items:{id:string;title:string;detail?:string}[];pick:(id:string)=>void;close:()=>void;
  empty:ReactNode;create?:{label:string;run:()=>void};
}){
  const [choice,choose]=useState('');
  return <ConfirmDialog title={title} text={items.length?'':empty} onClose={close} confirmLabel="继续"
    confirmDisabled={!choice} onConfirm={()=>choice==='new:'?create?.run():pick(choice.slice(3))}>
    {(!!items.length||create)&&<select aria-label={title} value={choice} onChange={e=>choose(e.target.value)}>
      <option value="">请选择</option>
      {items.map(item=><option key={item.id} value={'id:'+item.id}>{[item.title,item.detail].filter(Boolean).join(' · ')}</option>)}
      {create&&<option value="new:">{create.label}</option>}
    </select>}
  </ConfirmDialog>;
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
    {creating&&connected&&<label>
      <input type="checkbox" checked={compose} onChange={e=>generate(e.target.checked)}/>保存后请默认 Agent 生成{format||'正文'}
    </label>}
    {creating&&(text.length+title.length>5900)&&<p>本次可保存 6000 字，含标题。当前正文 {text.length} 字。</p>}
  </Review>;
}
