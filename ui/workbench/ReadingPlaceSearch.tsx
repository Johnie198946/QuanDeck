import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { menuOffset, menuSide, menuSpace } from './menuPosition';
import { directPlace, keyOfPlace, localChoices, manualPlace, uniqueChoices, type PlaceChoice } from './placeSuggestions';
import type { ReadingPlace } from './readingPlace';
import { PlaceMapLinks } from './PlaceMapLinks';
import { searchGoogleNotePlaces } from './map/searchGoogleNotePlaces';
import { PlaceVisual } from './map/PlaceVisual';
import { desktopHost } from '../../src/integration/desktop';


export function PlaceThumb({place,resolve=false}:{place:ReadingPlace;resolve?:boolean}) {
  return <PlaceVisual place={place} resolve={resolve}/>;
}

export function ReadingPlaceSearch({places,onChoose,onDirty,initialQuery,inline=false}:{inline?:boolean;places:ReadingPlace[];initialQuery?:string;onChoose:(p:ReadingPlace)=>void;onDirty:(yes:boolean)=>void}) {
  const [query,setQuery]=useState(initialQuery??'');
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(0);
  const [remote,setRemote]=useState<PlaceChoice[]>([]);
  const host = desktopHost();
  const [looking,setLooking]=useState(false);
  const [message,setMessage]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const wrapper=useRef<HTMLDivElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [composing,setComposing]=useState(false);
  const id=useId();
  const trimmed=query.trim();
  const direct=useMemo(()=>directPlace(trimmed),[trimmed]);
  const local=useMemo(()=>direct.choice||direct.error ? [] : localChoices(trimmed,places,false),[trimmed,places,direct]);
  const matches=useMemo(()=>direct.choice ? [direct.choice] : uniqueChoices([...remote,...local]),[direct,remote,local]);
  const allowText=Boolean(trimmed && !direct.choice && !direct.error);
  const options=useMemo(()=>allowText ? [...matches,manualPlace(trimmed)] : matches,[trimmed,allowText,matches]);
  useLayoutEffect(()=>{
    input.current?.focus({preventScroll:true});
    if(initialQuery)input.current?.select();
  },[initialQuery]);
  useLayoutEffect(()=>{
    const popup=panel.current, field=input.current;
    if (inline || !open || !popup || !field) return;
    popup.showPopover?.();
    function position() {
      if (!field || !popup) return;
      const space=menuSpace(field);
      const width=Math.min(space.rect.width,space.right-space.left);
      const side=menuSide(space,Math.min(330,popup.scrollHeight));
      popup.style.width=width+'px';
      popup.style.maxHeight=Math.min(330,space[side])+'px';
      const offset=menuOffset(space,width,popup.offsetHeight,side);
      popup.style.left=offset.left+'px';
      popup.style.top=offset.top+'px';
    }
    position();
    let frame=0;
    const schedule=()=>{
      if (!frame) frame=requestAnimationFrame(()=>{frame=0;position();});
    };
    const resize=new ResizeObserver(schedule);
    resize.observe(popup); resize.observe(field);
    const viewport=window.visualViewport;
    const outside=(event:PointerEvent)=>{
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('scroll',position,true);
    window.addEventListener('resize',position);
    viewport?.addEventListener('resize',position);
    viewport?.addEventListener('scroll',position);
    return ()=>{
      cancelAnimationFrame(frame);resize.disconnect();
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('scroll',position,true);
      window.removeEventListener('resize',position);
      viewport?.removeEventListener('resize',position);
      viewport?.removeEventListener('scroll',position);
      if (popup.matches(':popover-open')) popup.hidePopover();
    };
  },[inline,open]);
  useLayoutEffect(()=>{
    if (!open) return;
    document.getElementById(id+'-'+active)?.scrollIntoView({block:'nearest'});
  },[active,open,id]);
  function edit(text:string) {
    setQuery(text);
    if(text.trim()!==trimmed) {setActive(0);setRemote([]);setMessage('');}
    setOpen(Boolean(text.trim()));
    onDirty(Boolean(text.trim()) && text.trim()!==initialQuery);
  }
  const canSearch=allowText && open && !composing;
  useEffect(()=>{
    if(!canSearch) {setLooking(false);return;}
    let active=true;
    const controller=new AbortController();
    setLooking(true);
    setMessage('');
    const delay=window.setTimeout(async()=>{
      try {
        let results;
        const timeout=window.setTimeout(()=>controller.abort(),6000);
        try {
          if(!host?.googleNoteMapFrame) throw Error('Google 地点查询不可用。');
          results=await searchGoogleNotePlaces(host.googleNoteMapFrame,trimmed,controller.signal);
        } catch(error) {
          if(!active)return;
          if(!host?.searchEgoNotePlaces)throw error;
          results=await host.searchEgoNotePlaces(trimmed);
        } finally {window.clearTimeout(timeout);}
        if(!active)return;
        setRemote(results.map(place=>({place,detail:['Google Maps',place.address].filter(Boolean).join(' · '),origin:'online'})));
        setActive(0);
        if(!results.length)setMessage('未找到匹配地点。');
      } catch(error) {
        if(active)setMessage(error instanceof TypeError?'地点服务暂时无法连接。':error instanceof Error?error.message:'地点服务暂时无法连接。');
      } finally {
        if(active)setLooking(false);
      }
    },400);
    return ()=>{active=false;window.clearTimeout(delay);controller.abort();};
  },[canSearch,host,trimmed]);
  function keydown(event:KeyboardEvent<HTMLInputElement>) {
    if (composing || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229) return;
    if (event.key==='Escape' && open) {
      event.preventDefault();event.stopPropagation();setOpen(false);
    } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      if (!open) {setOpen(true);setActive(event.key==='ArrowDown'?0:Math.max(0,options.length-1));}
      else if (options.length) setActive(i=>(i+(event.key==='ArrowDown'?1:-1)+options.length)%options.length);
    } else if (event.key==='Enter') {
      event.preventDefault();event.stopPropagation();
      if (open && options[active]) onChoose(options[active].place);
      else setOpen(true);
    }
  }
  return <div className="qr-place-search" ref={wrapper} onBlur={e=>{
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }}>
    <div className="qr-place-query">
      <input ref={input} role="combobox" aria-label="搜索地点或地址" placeholder="地点、地址或地图链接"
        value={query} autoComplete="off" enterKeyHint="search" aria-autocomplete="list" aria-expanded={open && (!inline || !!trimmed)}
        aria-controls={open && (!inline || trimmed)?id:undefined} aria-activedescendant={open&&options[active]?id+'-'+active:undefined}
        onChange={e=>edit(e.target.value)} onClick={()=>setOpen(true)} onKeyDown={keydown}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}/>
      {query && <button type="button" className="qr-place-clear" aria-label="清除地点搜索" onMouseDown={e=>e.preventDefault()}
        onClick={()=>{edit('');input.current?.focus();}}><Icon name="close" size={12}/></button>}
    </div>
    {open && (!inline || trimmed) && <div ref={panel} className="qr-place-options" popover={inline?undefined:"manual"} onKeyDown={e=>{
      if (e.key==='Escape') {e.preventDefault();e.stopPropagation();setOpen(false);input.current?.focus();}
    }}>
      {(direct.error || looking || message) && <p className="qr-place-hint" role="status">{direct.error || (looking?'正在搜索地点…':message)}</p>}
      <ul id={id} role="listbox" aria-label="地点搜索结果">
        {options.map((item,i)=><li key={item.origin+keyOfPlace(item.place)} role="option" id={id+'-'+i} aria-selected={active===i}
          onPointerMove={e=>{if(e.pointerType==='mouse') setActive(i);}}
          onMouseDown={e=>e.preventDefault()} onClick={()=>onChoose(item.place)}>
          <PlaceThumb place={item.place} resolve={item.origin==='online'}/><span><strong>{item.origin==='manual'?'记录「'+item.place.label+'」':item.place.label}</strong><small>{item.detail}</small></span>
        </li>)}
      </ul>
      {allowText && <div className="qr-place-online">
        <PlaceMapLinks place={{label:trimmed}}/>
      </div>}

    </div>}
  </div>;
}
