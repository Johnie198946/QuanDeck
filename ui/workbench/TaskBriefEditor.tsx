import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { fileSize } from '../../src/data/outputFiles';
import { fileKey, refKey, type BriefRef, type BriefSource } from '../../src/data/projections/taskBriefData';
import type { MaterialFile } from '../../src/data/projections/outcomeMaterials';
import { menuOffset, menuSide, menuSpace } from './menuPosition';

export type BriefDraft={text:string;files:MaterialFile[];refs:BriefRef[];uploads:File[];expected:number};
type Option={key:string;title:string;meta:string};

function BindingPicker({label,prompt,icon,options,onPick}:{label:string;prompt:string;icon:IconName;options:Option[];onPick:(key:string)=>void}) {
  const trigger=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null);
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[cursor,setCursor]=useState(0);
  const listId=useId(),normalized=query.trim().toLocaleLowerCase();
  const matches=options.filter(item=>(item.title+' '+item.meta).toLocaleLowerCase().includes(normalized));
  function close(restore=false){setOpen(false);if(restore)trigger.current?.focus({preventScroll:true});}
  function choose(key:string){onPick(key);close(true);}
  useLayoutEffect(()=>{
    const anchor=trigger.current,menu=popup.current;
    if(!open||!anchor||!menu)return;
    function position(){
      if(!anchor||!menu)return;
      const room=menuSpace(anchor);
      const panel=anchor.closest('.qat-scroll')?.getBoundingClientRect();
      if(panel){room.left=Math.max(room.left,panel.left+5);room.right=Math.min(room.right,panel.right-5);}
      if(panel&&(room.rect.bottom<panel.top||room.rect.top>panel.bottom)){setOpen(false);return;}
      const width=Math.min(270,Math.max(0,room.right-room.left));menu.style.width=width+'px';
      const list=menu.querySelector<HTMLElement>('[role=listbox]'),empty=menu.querySelector<HTMLElement>('[role=status]');
      const preferred=Math.min((input.current?.offsetHeight??0)+(list?.scrollHeight??0)+(empty?.offsetHeight??0)+2,230);
      const side=menuSide(room,preferred),height=Math.min(preferred,room[side]);
      menu.style.maxHeight=height+'px';
      const pos=menuOffset(room,width,height,side);menu.style.left=pos.left+'px';menu.style.top=pos.top+'px';
    }
    position();input.current?.focus({preventScroll:true});
    window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
    const vv=window.visualViewport;vv?.addEventListener('resize',position);vv?.addEventListener('scroll',position);
    return()=>{window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);vv?.removeEventListener('resize',position);vv?.removeEventListener('scroll',position);};
  },[open,matches.length]);
  useEffect(()=>{
    if(!open)return;
    const outside=(event:Event)=>{const el=event.target;if(el instanceof Node&&!popup.current?.contains(el)&&!trigger.current?.contains(el))setOpen(false);};
    document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);
    return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);};
  },[open]);
  useEffect(()=>{
    if(open)popup.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
  },[open,cursor]);
  function keys(e:KeyboardEvent<HTMLInputElement>){
    if(e.nativeEvent.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}
    else if(e.key==='Tab'){
      close(true);
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();setCursor(i=>Math.max(0,Math.min(matches.length-1,i+(e.key==='ArrowDown'?1:-1))));
    }else if(e.key==='Enter'){
      e.preventDefault();if(matches[cursor])choose(matches[cursor].key);
    }
  }
  return <><button type="button" className="qbg-chip" ref={trigger} aria-haspopup="listbox" aria-expanded={open}
    aria-controls={open?listId:undefined} onClick={()=>{if(open)close();else{setQuery('');setCursor(0);setOpen(true);}}}>
    <Icon name={icon} size={13}/>{label}</button>
    {open&&createPortal(<div className="qbg-picker" ref={popup}>
      <input ref={input} aria-label={prompt} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded="true" aria-controls={listId}
        aria-activedescendant={matches[cursor]?listId+cursor:undefined} placeholder={prompt} value={query}
        onChange={e=>{setQuery(e.target.value);setCursor(0);}} onKeyDown={keys}/>
      <div role="listbox" aria-label={label} id={listId}>{matches.map((item,i)=><div role="option" aria-selected={i===cursor} key={item.key} id={listId+i}
        onPointerDown={e=>e.preventDefault()} onClick={()=>choose(item.key)}><Icon name={icon} size={13}/>
        <span><strong>{item.title}</strong><small>{item.meta}</small></span></div>)}</div>
      {!matches.length&&<p role="status">{normalized?'没有匹配项':'暂无可添加项'}</p>}
    </div>,document.body)}
  </>;
}

type Props={label:string;draft:BriefDraft;setDraft:(value:BriefDraft)=>void;candidates:MaterialFile[];sources:BriefSource[];error:string;
  saving:boolean;onCancel:()=>void;onEscape:()=>void;onSubmit:()=>Promise<void>};
export function TaskBriefEditor({label,draft,setDraft,candidates,sources,error,saving,onCancel,onEscape,onSubmit}:Props) {
  const upload=useRef<HTMLInputElement>(null);
  const fileOptions=useMemo(()=>candidates.filter(f=>!draft.files.some(used=>fileKey(used)===fileKey(f))).map(f=>({
    key:fileKey(f),title:f.file.name,meta:fileSize(f.file.size),
  })),[candidates,draft.files]);
  const resultOptions=useMemo(()=>sources.filter(s=>!draft.refs.some(used=>refKey(used)===refKey(s.ref))).map(s=>({
    key:refKey(s.ref),title:s.ref.title,meta:[s.ref.source,s.delivery?.label].filter(Boolean).join(' · '),
  })),[sources,draft.refs]);
  function submit(e:FormEvent){e.preventDefault();void onSubmit();}
  const selected=[
    ...draft.files.map(f=>({key:'file'+fileKey(f),label:f.file.name,remove:'移除附件：',icon:'attachment' as const,
      action:()=>setDraft({...draft,files:draft.files.filter(other=>fileKey(other)!==fileKey(f))})})),
    ...draft.uploads.map((file,i)=>({key:'upload'+i,label:file.name,remove:'移除待上传附件：',icon:'attachment' as const,
      action:()=>setDraft({...draft,uploads:draft.uploads.filter((_,index)=>index!==i)})})),
    ...draft.refs.map(ref=>({key:'ref'+refKey(ref),label:ref.title,remove:'移除引用：',icon:'link' as const,
      action:()=>setDraft({...draft,refs:draft.refs.filter(other=>refKey(other)!==refKey(ref))})})),
  ];
  return <form className="qbg-editor" aria-label={'编辑'+label} onSubmit={submit} onKeyDown={e=>{
    if(e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();if(!saving)onEscape();}
  }}>
    <fieldset disabled={saving}>
      <textarea rows={5} aria-label={label+'文字'} placeholder={'写下'+label+'…'} autoFocus value={draft.text} onChange={e=>setDraft({...draft,text:e.target.value})}/>
      {!!selected.length&&<div className="qbg-selected" role="group" aria-label="已绑定材料">{selected.map(item=><span key={item.key} className="qbg-tag">
        <Icon name={item.icon} size={12}/><span title={item.label}>{item.label}</span>
        <button type="button" title={item.remove+item.label} aria-label={item.remove+item.label} onClick={item.action}><Icon name="close" size={12}/></button></span>)}</div>}
      <div className="qbg-tools">
        <input hidden ref={upload} type="file" aria-label="添加附件" multiple accept="image/*,.html,.htm,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.pdf"
          onChange={e=>{const next=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';setDraft({...draft,uploads:[...draft.uploads,...next]});}}/>
        <button type="button" className="qbg-chip" onClick={()=>upload.current?.click()}><Icon name="attachment" size={13}/>上传附件</button>
        <BindingPicker label="项目附件" prompt="搜索项目附件" icon="folder" options={fileOptions} onPick={key=>{
          const selected=candidates.find(f=>fileKey(f)===key);if(selected)setDraft({...draft,files:[...draft.files,selected]});
        }}/>
        <BindingPicker label="引用成果" prompt="搜索任务成果" icon="link" options={resultOptions} onPick={key=>{
          const selected=sources.find(s=>refKey(s.ref)===key);if(selected)setDraft({...draft,refs:[...draft.refs,selected.ref]});
        }}/>
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer className="qbg-actions"><button type="button" onClick={onCancel}>取消</button><button type="submit" data-activity-control="action.brief" className="qbg-save">{saving?'保存中…':'保存'}</button></footer>
    </fieldset>
  </form>;
}
