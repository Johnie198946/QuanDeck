import { ModalDialog } from '../../src/components/ui/ModalDialog';
import {NoteReplyInbox} from './NoteReplyInbox';
import {useState,useRef} from 'react';
import {MonthGrid,localTime} from './MonthGrid';
import {saveNoteDate} from '../../src/data/knowledgeStore';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { NoteCoverPicker } from './NoteCoverPicker';
import { Icon } from '../../src/components/ui/Icon';
import { useReadingDetail } from './ReadingDetailContext';
import {NoteOption,NoteOptions} from './NoteOptions';
import {useSidebar} from './studio/StudioInspector';
import './note-header.css';

export function ReviewNoteLead({ note, prepareCover, compact, backControl }: { backControl?:React.ReactNode; compact?:boolean; note: KnowledgeNote; prepareCover: () => Promise<KnowledgeNote | undefined> }) {
  const ctx = useReadingDetail();
  return <>
    {!compact&&backControl}
    <NoteCoverPicker noteId={note.id} title={ctx?.title || note.title} original={note.coverId}
      header cover={ctx?.cover} prepare={prepareCover}/>
  </>;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function ReviewNoteWhen({ note, at, prepare, compact }: { compact?:boolean; note:KnowledgeNote; at:string; prepare:()=>Promise<unknown> }) {
  const ctx = useReadingDetail();
  const side = useSidebar();
  const place = ctx?.headerPlace;
  const label = place?.label ?? '未记录地点';
  const date = new Date(note.noteDate || at);
  const [editing,setEditing]=useState(false);
  const [value,setValue]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const original=useRef<string|undefined>(undefined);
  async function apply(){
    setBusy(true);
    try{await prepare();await saveNoteDate(note.id,original.current,new Date(value).toISOString(),note);setEditing(false);}
    catch(err){setError(err instanceof Error?err.message:'日期保存失败');}
    finally{setBusy(false);}
  }
  const tools=<>
    <NoteOption className="qr-note-place" aria-label={(place?'查看地点或路线 · ':'配置地点 · ')+label} aria-haspopup={place?undefined:'dialog'}
      title={place?label:'添加笔记地点'} onSelectTool={source=>place ? place.open(source) : ctx?.configurePlace(source)}>
      <Icon name={place?.icon || 'map-pin'} size={13}/>
      <span>{compact&&!place?'添加笔记地点':label}</span>
    </NoteOption>
    {place && <NoteOption aria-label={place.editable?'编辑笔记地点':'添加笔记地点'} title={place.editable?'编辑笔记地点':'添加笔记地点'}
      aria-haspopup="dialog" onSelectTool={source=>ctx?.configurePlace(source)}><Icon name={place.editable?'pencil':'plus'} size={13}/>{compact&&(place.editable?'编辑笔记地点':'添加笔记地点')}</NoteOption>}
    <NoteOption aria-label="选择笔记日期时间" title="选择笔记日期时间" aria-haspopup="dialog" onSelectTool={()=>{original.current=note.noteDate;setValue(localTime(date));setError('');setEditing(true);}}><Icon name="clock" size={13} className="qr-head-clock"/>{compact&&'笔记时间'}<time dateTime={date.toISOString()}>{dateFormat.format(date)}</time></NoteOption>
    {editing && <ModalDialog className="qr-note-date-dialog qnb-card" aria-label="笔记日期时间"
    onDismiss={() => setEditing(false)} busy={busy}>
      <header><strong>笔记日期时间</strong><button data-qd-dismiss type="button" aria-label="关闭" disabled={busy} onClick={()=>setEditing(false)}><Icon name="close" size={16}/></button></header>
      <MonthGrid value={value} onChange={setValue}/><label>时间<input type="time" value={value.slice(11)} onChange={e=>{if(e.target.value)setValue(value.slice(0,11)+e.target.value);}}/></label>
      {error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={()=>void apply()}>完成</button></footer>
    </ModalDialog>}
    {ctx?.contents}
    {!compact && ctx?.toggleWriting && <button type="button" className="qr-writing-mode" aria-pressed={ctx.writing}
      aria-label={ctx.writing?'退出专注写作':'专注写作'} title={ctx.writing?'退出专注写作 (Esc)':'专注写作'}
      onMouseDown={event=>{if((document.activeElement as HTMLElement)?.isContentEditable)event.preventDefault();}}
      onClick={ctx.toggleWriting}>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M8.5 10H15.5m-7 4H13"/>
      </svg><span>{ctx.writing?'退出专注':'专注'}</span>
    </button>}
    {ctx?.taskReplies && <NoteReplyInbox inbox={ctx.taskReplies}/>}
    {!!ctx?.updates && <NoteOption aria-label="查看修改记录" title="查看修改记录" aria-pressed={ctx.current?.kind==='updates'}
      onSelectTool={source=>ctx.open({kind:'updates'},source)}><Icon name="list-bullets" size={16}/>{compact&&'修改记录'}</NoteOption>}
    {ctx&&<NoteOption className="qr-note-calendar" aria-label="查看日历" title="查看日历" aria-haspopup="dialog"
      onSelectTool={source=>ctx.open({kind:'calendar'},source)}><Icon name="calendar" size={16}/>{compact&&'查看日历'}</NoteOption>}
    {!!ctx?.files.length && <NoteOption aria-label="查看笔记附件" title="查看笔记附件" aria-pressed={ctx.current?.kind==='files'} onSelectTool={source=>ctx.open({kind:'files'},source)}><Icon name="attachment" size={14}/>{compact&&'笔记附件'}</NoteOption>}
  </>;
  if(compact&&side)return <NoteOptions.Provider value={side.options}>{tools}</NoteOptions.Provider>;
  return <div className="qr-note-when qd-header-controls qd-header-controls--compact" role="group" aria-label="地点与更新时间">{tools}</div>;
}
