import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { menuOffset, menuSide, menuSpace } from './menuPosition';
import { directPlace, keyOfPlace, localChoices, manualPlace, searchOnline, uniqueChoices, type PlaceChoice } from './placeSuggestions';
import type { ReadingPlace } from './readingPlace';
import { PlaceMapLinks } from './PlaceMapLinks';
import { desktopHost } from '../../src/integration/desktop';
import tile from './reading-shanghai-map.svg';

export function PlaceThumb({place}:{place:ReadingPlace}) {
  const {lat,lon}=place;
  let x=-1,y=-1;
  if (lat!==undefined && lon!==undefined && Math.abs(lat)<85) {
    x=((lon+180)/360*16384-13720)*768;
    y=((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*16384-6694)*768;
  }
  return <span className="qr-place-thumb" aria-hidden="true">
    {x>=0 && x<=768 && y>=0 && y<=768 && <svg viewBox={`${Math.min(678,Math.max(0,x-45))} ${Math.min(678,Math.max(0,y-45))} 90 90`}><image href={tile} width="768" height="768"/></svg>}
    <svg className="qr-place-pin" width="15" height="17" viewBox="0 0 16 20" fill="none">
      <path d="M14 7c0 4.1-6 10.7-6 10.7S2 11.1 2 7a6 6 0 1 1 12 0Z" fill="currentColor" stroke="white" strokeWidth="1.3"/>
      <circle cx="8" cy="7" r="2" fill="white"/>
    </svg>
  </span>;
}

export function ReadingPlaceSearch({places,onChoose,onDirty,initialQuery,inline=false}:{inline?:boolean;places:ReadingPlace[];initialQuery?:string;onChoose:(p:ReadingPlace)=>void;onDirty:(yes:boolean)=>void}) {
  const [query,setQuery]=useState(initialQuery??'');
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(0);
  const [remote,setRemote]=useState<PlaceChoice[]>([]);
  const host = desktopHost();
  const [provider,setProvider]=useState<'osm'|'google'|'amap'>('osm');
  const [configured,setConfigured]=useState({google:false,amap:false});
  const [apiKey,setApiKey]=useState('');
  const [editingKey,setEditingKey]=useState(false);
  const [savingKey,setSavingKey]=useState(false);
  useEffect(()=>{
    let live=true;
    host?.notePlaceStatus?.().then(status=>{if(live)setConfigured(status);}).catch(()=>{});
    return ()=>{live=false;};
  },[host]);
  const [looking,setLooking]=useState(false);
  const [message,setMessage]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const wrapper=useRef<HTMLDivElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const request=useRef<AbortController | undefined>(undefined);
  const composing=useRef(false);
  const id=useId();
  const trimmed=query.trim();
  const direct=useMemo(()=>directPlace(trimmed),[trimmed]);
  const local=useMemo(()=>direct.choice||direct.error ? [] : localChoices(trimmed,places),[trimmed,places,direct]);
  const matches=useMemo(()=>direct.choice ? [direct.choice] : uniqueChoices([...remote,...local]),[direct,remote,local]);
  const allowText=Boolean(trimmed && !direct.choice && !direct.error);
  const options=useMemo(()=>allowText ? [...matches,manualPlace(trimmed)] : matches,[trimmed,allowText,matches]);
  useLayoutEffect(()=>{
    input.current?.focus({preventScroll:true});
    if(initialQuery)input.current?.select();
  },[initialQuery]);
  useEffect(()=>()=>request.current?.abort(),[]);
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
    request.current?.abort();
    request.current=undefined;
    setQuery(text);setActive(0);setRemote([]);setLooking(false);setMessage('');
    setOpen(Boolean(text.trim()));
    onDirty(Boolean(text.trim()) && text.trim()!==initialQuery);
  }
  async function online() {
    if (!allowText || request.current) return;
    const controller=new AbortController();
    request.current=controller;
    setLooking(true);setMessage('');
    let timedOut=false;
    const timeout=window.setTimeout(()=>{timedOut=true;controller.abort();},9000);
    try {
      let found: PlaceChoice[];
      if (provider==='osm') found=await searchOnline(trimmed,controller.signal);
      else {
        if (!host?.searchNotePlace) throw Error('当前客户端未连接该地图服务。');
        const results=await host.searchNotePlace(provider,trimmed);
        found=results.map(place=>({place,detail:[provider==='google'?'Google Maps':'高德地图',place.address].filter(Boolean).join(' · '),origin:'online'}));
      }
      if (request.current!==controller || controller.signal.aborted) return;
      setRemote(found);setActive(0);
      setMessage(found.length ? `联网找到 ${found.length} 个地点` : '联网未找到匹配地点');
    } catch (error) {
      if (request.current===controller && (timedOut||!controller.signal.aborted))
        setMessage(timedOut ? '联网查找超时。' : error instanceof TypeError ? '地点服务暂时无法连接。' : error instanceof Error ? error.message : '地点服务暂时无法连接。');
    } finally {
      window.clearTimeout(timeout);
      if (request.current===controller) { request.current=undefined;setLooking(false); }
    }
  }
  async function saveKey(value:string) {
    if (provider==='osm' || !host?.configureNotePlace) return;
    setSavingKey(true);setMessage('');
    try {
      await host.configureNotePlace(provider,value);
      setConfigured(previous=>({...previous,[provider]:!!value.trim()}));setEditingKey(false);setApiKey('');
    } catch {setMessage('密钥未保存，请检查本机安全存储后重试。');}
    finally {setSavingKey(false);}
  }
  function keydown(event:KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229) return;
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
        onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}/>
      {query && <button type="button" className="qr-place-clear" aria-label="清除地点搜索" onMouseDown={e=>e.preventDefault()}
        onClick={()=>{edit('');input.current?.focus();}}><Icon name="close" size={12}/></button>}
    </div>
    {open && (!inline || trimmed) && <div ref={panel} className="qr-place-options" popover={inline?undefined:"manual"} onKeyDown={e=>{
      if (e.key==='Escape') {e.preventDefault();e.stopPropagation();setOpen(false);input.current?.focus();}
    }}>
      {(direct.error || (!matches.length && allowText)) && <p className="qr-place-hint" role="status">{direct.error||'本地未找到匹配地点'}</p>}
      <ul id={id} role="listbox" aria-label="地点搜索结果">
        {options.map((item,i)=><li key={item.origin+keyOfPlace(item.place)} role="option" id={id+'-'+i} aria-selected={active===i}
          onPointerMove={e=>{if(e.pointerType==='mouse') setActive(i);}}
          onMouseDown={e=>e.preventDefault()} onClick={()=>onChoose(item.place)}>
          <PlaceThumb place={item.place}/><span><strong>{item.origin==='manual'?'记录「'+item.place.label+'」':item.place.label}</strong><small>{item.detail}</small></span>
        </li>)}
      </ul>
      {allowText && <div className="qr-place-online">
        <PlaceMapLinks place={{label:trimmed}}/>
        {host?.searchNotePlace && <label>搜索服务 <select aria-label="地点搜索服务" value={provider} onChange={e=>{
          request.current?.abort();request.current=undefined;setRemote([]);setMessage('');setLooking(false);
          setApiKey('');setEditingKey(false);setProvider(e.target.value as typeof provider);
        }}><option value="osm">OpenStreetMap</option><option value="amap">高德地图</option><option value="google">Google 地图</option></select></label>}
        {provider!=='osm' && <button type="button" aria-expanded={editingKey} onClick={()=>{setEditingKey(!editingKey);setApiKey('');}}>{configured[provider]?'管理 Key':'配置 Key'}</button>}
        {provider!=='osm' && editingKey && <div className="qr-map-key">
          <input aria-label="地图 API Key" type="password" placeholder="API Key" value={apiKey} autoComplete="off" onChange={e=>setApiKey(e.target.value)}/>
          <button type="button" disabled={savingKey || !apiKey.trim()} onClick={()=>void saveKey(apiKey)}>保存</button>
          {configured[provider]&&<button type="button" disabled={savingKey} onClick={()=>void saveKey('')}>移除 Key</button>}
        </div>}
        {message && <small role="status">{message}</small>}
        <button type="button" disabled={looking || (provider!=='osm' && !configured[provider])} title={provider==='osm'?'通过 Photon 查询 OpenStreetMap':'使用所选地图服务'} onClick={online}><Icon name="search" size={14}/>{looking?'正在联网查找…':'联网查找'}</button>
      </div>}
      <small className="qr-place-credit">上海书城周边 · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>{' · '}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>{' · '}
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a></small>
    </div>}
  </div>;
}
