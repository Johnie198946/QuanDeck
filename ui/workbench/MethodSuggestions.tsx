import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface Props {
  busy:boolean; matches:{id:string;title:string}[]; query:string; onQuery:(value:string)=>void;
  editing:boolean;setEditing:(editing:boolean)=>void; addMethod:(id:string)=>void; addCustom:()=>void;
}

export function WorkspaceMenuBody({children}:{children:ReactNode}) {
  return document.documentElement.dataset.workbench === 'desktop' ? <div className="qr-workspace-menu-body">{children}</div> : <>{children}</>;
}

export function MethodSuggestions({busy,matches,query,onQuery,editing,setEditing,addMethod,addCustom}:Props) {
  const list=useId(), input=useRef<HTMLInputElement>(null);
  const [active,setActive]=useState(-1);
  useEffect(()=>{
    const element=input.current;
    const close=()=>{setEditing(false);setActive(-1);};
    element?.addEventListener('qr-dismiss-suggestions',close);
    return()=>element?.removeEventListener('qr-dismiss-suggestions',close);
  },[setEditing]);
  const options=[...matches.map(m=>({id:m.id,title:m.title})),...(query.trim()?[{id:'',title:'添加补充「'+query.trim()+'」'}]:[])];
  const open=editing && options.length>0;
  function pick(index:number){
    const item=options[index];
    if(!item || busy)return;
    if(item.id)addMethod(item.id);else addCustom();
    setActive(-1);
  }
  function navigate(e:KeyboardEvent<HTMLInputElement>) {
    if(e.nativeEvent.isComposing || e.keyCode===229)return;
    if(e.key==='Escape' && editing){e.preventDefault();e.stopPropagation();onQuery('');setEditing(false);setActive(-1);return;}
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      if(!options.length)return;
      e.preventDefault();setEditing(true);
      const next=e.key==='ArrowDown'?(active+1)%options.length:(active<=0?options.length-1:active-1);
      setActive(next);
      requestAnimationFrame(()=>document.getElementById(list+'-'+next)?.scrollIntoView({block:'nearest'}));return;
    }
    if(e.key==='Enter'){
      e.preventDefault();
      if(open && active>=0 && active<options.length){pick(active);return;}
      const exact=matches.find(m=>m.title===query.trim());if(exact)addMethod(exact.id);else addCustom();
      setActive(-1);
    }
  }
  return <><input id="qd-method-search" ref={input} placeholder="搜索帮你想的思路，或写下补充并按回车" maxLength={1000}
    disabled={busy} autoComplete="off" value={query} role="combobox" aria-expanded={open} aria-autocomplete="list"
    aria-controls={open?list:undefined} aria-activedescendant={open && active>=0 && active<options.length?list+'-'+active:undefined}
    onFocus={()=>{setEditing(true);setActive(-1);}} onClick={()=>setEditing(true)} onChange={e=>{onQuery(e.target.value);setEditing(true);setActive(-1);}} onKeyDown={navigate}/>
    {open && <div id={list} className="qd-method-options" role="listbox" aria-label="可用执行思路">{options.map((option,index)=>
      <button key={option.id||'custom'} id={list+'-'+index} type="button" role="option" tabIndex={-1}
        aria-selected={index===active} onPointerMove={()=>setActive(index)}
        onMouseDown={e=>e.preventDefault()} onClick={()=>pick(index)}>{option.title}</button>)}</div>}</>;
}
