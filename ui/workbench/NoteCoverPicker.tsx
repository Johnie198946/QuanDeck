import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import {readGuidePhoto} from './projectGuideEdits';
import { useCoverAlbum, type CoverChoice } from './coverStore';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { desktopHost } from '../../src/integration/desktop';
import { saveNoteCover } from '../../src/data/knowledgeStore';
import './note-cover.css';

type CoverPickerProps = { noteId:string; title:string; original?:string; prepare?:()=>Promise<KnowledgeNote|undefined> };

export function NoteCoverPicker({header, cover, onOpenChange, ...props}: CoverPickerProps & {header?:boolean; cover?:string; onOpenChange?:(open:boolean)=>void}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const button = <button type="button" className={header ? 'qd-note-thumbnail qr-header-cover' : 'qr-cover-trigger'}
    ref={trigger} aria-label={'更换「'+props.title+'」的封面'} title="更换封面" aria-haspopup="dialog"
    aria-expanded={open} onClick={() => {setOpen(true);onOpenChange?.(true)}}>
    {header && cover ? <img src={cover} alt=""/> : <Icon name={header ? 'pencil' : 'picture'} size={16}/>}
  </button>;
  return <>
    {header ? button : <span className="qr-cover-trigger-area">{button}</span>}
    {open && <CoverDialog key={props.noteId} title={props.title} original={props.original} onSave={async choice=>{
      const seed=await props.prepare?.();
      await saveNoteCover(props.noteId,props.original,choice,seed);
    }} onClose={() => {
      setOpen(false); onOpenChange?.(false); trigger.current?.focus({preventScroll:true});
    }}/>}
  </>;
}

export function CoverDialog({title, original:initialCover, onSave, onClose}: {title:string;original?:string;onSave:(choice?:CoverChoice)=>Promise<void>;onClose:()=>void}) {
  const [original] = useState(initialCover);
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const heading = useId();
  const album = useCoverAlbum();
  const input = useRef<HTMLInputElement>(null);
  const [upload,setUpload] = useState<CoverChoice>();
  const noteCoverChoices = upload ? [upload,...album] : album;
  const [saving,setSaving] = useState(false);
  const selecting = useRef(false);
  const [waiting,setWaiting] = useState(false);
  const request = useRef(0);
  function stopPicker() {
    if (!selecting.current) return;
    selecting.current = false;
    request.current++;
    void desktopHost()?.cancelNoteCover?.().catch(() => {});
  }
  function cancelPicker() {
    stopPicker();
    setSaving(false);
    setWaiting(false);
  }
  const [draft,setDraft] = useState(original);
  const [error,setError] = useState('');
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const button = grid.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]') ?? grid.current?.querySelector('button');
    button?.focus({preventScroll:true});
    return () => { stopPicker(); node.close(); };
  }, []);
  function dismiss() {
    dialog.current?.close();
    onClose();
  }
  async function apply() {
    setSaving(true);
    try {
      await onSave(noteCoverChoices.find(choice => choice.id === draft));
      dismiss();
    }
    catch (cause) {setError(cause instanceof Error ? cause.message : '封面未保存，请重试。');setSaving(false);}
  }
  async function loadCover(select:()=>Promise<File | undefined>, native = false) {
    const ticket = ++request.current;
    selecting.current = native;
    setWaiting(native);
    setSaving(true);
    setError('');
    try {
      const file = await select();
      if (ticket !== request.current) return;
      selecting.current = false;
      setWaiting(false);
      if (!file) return;
      const choice = {id:'local-'+crypto.randomUUID(), url:await readGuidePhoto(file)};
      setUpload(choice);
      setDraft(choice.id);
    } catch (cause) {
      if (ticket !== request.current) return;
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '图片读取失败。');
    } finally {
      if (ticket === request.current) {
        selecting.current = false;
        setWaiting(false);
        setSaving(false);
      }
    }
  }
  function chooseUpload() {
    const chooseNoteCover = desktopHost()?.chooseNoteCover;
    if (!chooseNoteCover) {
      input.current?.click();
      return;
    }
    void loadCover(async () => {
      const photo = await chooseNoteCover();
      return photo ? new File([photo.bytes], photo.name, { type: photo.type }) : undefined;
    }, !!desktopHost()?.cancelNoteCover);
  }
  function arrow(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const columns = getComputedStyle(grid.current!).gridTemplateColumns.split(' ').length;
    const offsets: Record<string,number> = { ArrowRight:1, ArrowLeft:-1, ArrowDown:columns, ArrowUp:-columns, Home:-index, End:noteCoverChoices.length-index };
    if (!(event.key in offsets)) return;
    event.preventDefault();
    const next=Math.max(0,Math.min(noteCoverChoices.length,index+offsets[event.key]));
    grid.current?.querySelectorAll('button')[next]?.focus();
  }
  return createPortal(<dialog ref={dialog} className="qr-cover-dialog" aria-labelledby={heading}
    onCancel={event=>{event.preventDefault();if(waiting)cancelPicker();else if(!saving)dismiss();}}
    onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
    onDrop={event=>{
      const file=event.dataTransfer.files[0];
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (file && (!saving || waiting)) {
        stopPicker();
        void loadCover(async ()=>file);
      }
    }}
    onClick={event=>{
      if (saving || event.target !== dialog.current) return;
      const rect = dialog.current.getBoundingClientRect();
      if (event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) dismiss();
    }}>
    <header><button data-qd-dismiss type="button" aria-label="关闭封面选择" disabled={saving} onClick={dismiss}><Icon name="close" size={17}/></button>
      <h2 id={heading}>选择封面<span className="qr-cover-sr">，{title}</span></h2></header>
    <div className="qr-cover-scroll">
      <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={event=>{
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void loadCover(async () => file);
      }}/>
      <div className="qr-cover-grid" ref={grid} role="group" aria-label="封面照片">
      {noteCoverChoices.map(({id,url},i)=><button type="button" className="qr-cover-choice" key={id} disabled={saving}
        aria-label={'封面照片 '+(i+1)} aria-pressed={draft===id} onKeyDown={event=>arrow(event,i)}
        onClick={()=>{setDraft(id);setError('');}}>
        <img alt="" src={url} loading="lazy" decoding="async"/>
        {draft===id && <span className="qr-cover-check"><Icon name="check" size={13}/></span>}
      </button>)}
      <button type="button" className="qr-cover-choice qr-upload-cover" aria-label="上传图片" title="上传图片"
        disabled={saving} onKeyDown={event=>arrow(event,noteCoverChoices.length)} onClick={chooseUpload}><Icon name="plus" size={24}/></button>
    </div></div>
    {waiting && <p className="qr-cover-wait" role="status">正在打开系统选择器，也可以从访达拖入图片。</p>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={saving || !draft} onClick={()=>setDraft(undefined)}>移除封面</button>
      <button type="button" disabled={saving && !waiting} onClick={waiting ? cancelPicker : dismiss}>{waiting ? '停止等待' : '取消'}</button>
      <button type="button" className="qr-cover-apply" onClick={apply} disabled={saving || draft===original}>保存</button>
    </footer>
  </dialog>,document.body);
}
