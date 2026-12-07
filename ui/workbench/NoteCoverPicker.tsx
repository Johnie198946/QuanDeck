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

export function NoteCoverPicker({header, cover, ...props}: CoverPickerProps & {header?:boolean; cover?:string}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const button = <button type="button" className={header ? 'qd-note-thumbnail qr-header-cover' : 'qr-cover-trigger'}
    ref={trigger} aria-label={'更换「'+props.title+'」的封面'} title="更换封面" aria-haspopup="dialog"
    aria-expanded={open} onClick={() => setOpen(true)}>
    {header && cover ? <img src={cover} alt=""/> : <Icon name={header ? 'pencil' : 'picture'} size={16}/>}
  </button>;
  return <>
    {header ? button : <span className="qr-cover-trigger-area">{button}</span>}
    {open && <CoverDialog key={props.noteId} title={props.title} original={props.original} onSave={async choice=>{
      const seed=await props.prepare?.();
      await saveNoteCover(props.noteId,props.original,choice,seed);
    }} onClose={() => {
      setOpen(false); trigger.current?.focus({preventScroll:true});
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
  const [draft,setDraft] = useState(original);
  const [error,setError] = useState('');
  const [folder,setFolder] = useState<string[]>();
  const [entries,setEntries] = useState<{name:string;folder:boolean}[]>();
  const host = desktopHost();
  useEffect(()=>{
    if (!folder || !host?.browseNoteCovers) return;
    let active = true;
    setEntries(undefined);
    setError('');
    const timer = window.setTimeout(()=>{
      if (active) setError('读取文件夹超时，可以返回或选择其他文件夹。');
    },5000);
    void host.browseNoteCovers(folder).then(items=>{
      if(!active) return;
      setEntries(items.sort((a,b)=>Number(b.folder)-Number(a.folder) || a.name.localeCompare(b.name,undefined,{numeric:true})));
      setError('');
    }).catch(()=>{
      if (active) {setEntries([]);setError('无法读取这个文件夹，可以返回或选择其他文件夹。');}
    }).finally(()=>window.clearTimeout(timer));
    return ()=>{active=false;window.clearTimeout(timer);};
  },[folder,host]);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const button = grid.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]') ?? grid.current?.querySelector('button');
    button?.focus({preventScroll:true});
    return () => node.close();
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
  async function loadCover(select:()=>Promise<File | undefined>) {
    setSaving(true);
    setError('');
    try {
      const file = await select();
      if (!file) return;
      const choice = {id:'local-'+crypto.randomUUID(), url:await readGuidePhoto(file)};
      setUpload(choice);
      setDraft(choice.id);
      setFolder(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '图片读取失败。');
    } finally {
      setSaving(false);
    }
  }
  function chooseUpload() {
    if (host?.browseNoteCovers && host.readNoteCover) setFolder([]);
    else input.current?.click();
  }
  function chooseFile(name:string) {
    const readPhoto = host?.readNoteCover;
    if (!folder || !readPhoto) return;
    void loadCover(async ()=>{
      let timer: number | undefined;
      try {
        const photo = await Promise.race([readPhoto([...folder,name]), new Promise<never>((_,reject)=>{
          timer = window.setTimeout(()=>reject(Error('读取图片超时，请重试或拖入已下载的图片。')),8000);
        })]);
        return new File([photo.bytes],photo.name,{type:photo.type});
      } finally { window.clearTimeout(timer); }
    });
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
    onCancel={event=>{event.preventDefault();if(!saving){if(folder) {setFolder(undefined);setError('');} else dismiss();}}}
    onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
    onDrop={event=>{
      const file=event.dataTransfer.files[0];
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (!saving && file) void loadCover(async ()=>file);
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
      {folder ? <section className="qr-cover-files" aria-label="本机封面图片">
        <nav aria-label="封面文件夹">
          <button type="button" disabled={saving} onClick={()=>{setFolder(undefined);setError('');}}>返回封面</button>
          <button type="button" aria-label="上一级文件夹" disabled={saving || !folder.length}
            onClick={()=>setFolder(folder.slice(0,-1))}>上一级</button>
          <strong>{folder.at(-1) ?? '个人文件夹'}</strong>
        </nav>
        {!entries && !error && <p role="status">正在读取文件夹…</p>}
        {entries?.length === 0 && !error && <p>这个文件夹没有图片。</p>}
        {entries && <ul>{entries.map(entry=><li key={entry.name}>
          <button type="button" disabled={saving} onClick={()=>entry.folder ? setFolder([...folder,entry.name]) : chooseFile(entry.name)}>
            <Icon name={entry.folder?'folder':'picture'} size={16}/><span>{entry.name}</span>
          </button>
        </li>)}</ul>}
      </section> : <div className="qr-cover-grid" ref={grid} role="group" aria-label="封面照片">
      {noteCoverChoices.map(({id,url},i)=><button type="button" className="qr-cover-choice" key={id} disabled={saving}
        aria-label={'封面照片 '+(i+1)} aria-pressed={draft===id} onKeyDown={event=>arrow(event,i)}
        onClick={()=>{setDraft(id);setError('');}}>
        <img alt="" src={url} loading="lazy" decoding="async"/>
        {draft===id && <span className="qr-cover-check"><Icon name="check" size={13}/></span>}
      </button>)}
      <button type="button" className="qr-cover-choice qr-upload-cover" aria-label="上传图片" title="上传图片"
        disabled={saving} onKeyDown={event=>arrow(event,noteCoverChoices.length)} onClick={chooseUpload}><Icon name="plus" size={24}/></button>
    </div>}</div>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={saving || !!folder || !draft} onClick={()=>setDraft(undefined)}>移除封面</button>
      <button type="button" disabled={saving} onClick={dismiss}>取消</button>
      <button type="button" className="qr-cover-apply" onClick={apply} disabled={saving || !!folder || draft===original}>保存</button>
    </footer>
  </dialog>,document.body);
}
