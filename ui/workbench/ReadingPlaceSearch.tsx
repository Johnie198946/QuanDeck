import {useTripPlaces} from './useTripPlaces';
import {destinationArea} from '../../desktop/app/travel-query.mjs';
import {atlasStopForName} from '../../src/data/maps/confirmedRoute';
import {hasSecret,isLocalOnly} from '../../src/data/chat/privacy';
import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { directPlace, exactAtlasChoices, keyOfPlace, localChoices, manualPlace, placeMatches, withDestination, type PlaceChoice } from './placeSuggestions';
import type { ReadingPlace } from '../../src/data/maps/readingPlace';
import { PlaceMapLinks } from './PlaceMapLinks';
import { lookupPlaces } from '../../src/integration/placeLookup';
import { areaLandmark, catalogVisual, cachedPlacePhoto, landmarkPhoto, photoKey, searchResultPhotos, type PlacePhoto } from './map/placeSearchPhotos';
import { PlaceThumb } from './map/PlaceVisual';
import { desktopHost } from '../../src/integration/desktop';


const optionKey=(item:PlaceChoice)=>item.origin+keyOfPlace(item.place);
function MatchedName({name,query}:{name:string;query:string}) {
  const term=query.normalize('NFKC').trim().toLowerCase();
  const index=name.toLowerCase().indexOf(term);
  return index<0 ? name : <>{name.slice(0,index)}<b>{name.slice(index,index+term.length)}</b>{name.slice(index+term.length)}</>;
}

export {PlaceThumb};

export function PlaceCredits({photos,compact=false,google=false}:{photos:(PlacePhoto|undefined)[];compact?:boolean;google?:boolean}){
  const unique=new Map(photos.flatMap(p=>p?[[p.source,p] as const]:[]));
  if(!unique.size)return null;
  return <details className="qr-place-photo-credits"><summary aria-label={compact?'照片信息':undefined}>{compact?'ⓘ':'照片来源'}</summary>
    {google&&<span translate="no">Google Maps</span>}
    {Array.from(unique.values(),p=><p key={p.source}><a href={p.source} target="_blank" rel="noreferrer">{p.caption} · {p.credit}</a>
      {p.license && <> · <a href={p.licenseUrl} target="_blank" rel="noreferrer">{p.license}</a>（缩略图）</>}</p>)}</details>;
}

export function ReadingPlaceSearch({places,onChoose,onDirty,onMatch,initialQuery,picker=false,placesOnly=false,textOnly=false,route=false,region='',inputLabel='搜索地点或地址',destination=false,placeholder='地点、地址或地图链接',openInitially=false,capture=false,autoFocus=true}:{
  picker?:boolean;placesOnly?:boolean;textOnly?:boolean;route?:boolean;places:ReadingPlace[];initialQuery?:string;region?:string;inputLabel?:string;destination?:boolean;placeholder?:string;openInitially?:boolean;
  capture?:boolean;autoFocus?:boolean;onMatch?:(term:string,place:ReadingPlace|undefined)=>void;
  onChoose:(p:ReadingPlace,query:string,origin:PlaceChoice['origin'],row?:PlaceChoice['row'],photo?:PlaceChoice['photo'])=>void;onDirty:(yes:boolean,query:string)=>void
}) {
  const [query,setQuery]=useState(initialQuery??'');
  const [expanded,setOpen]=useState(openInitially);
  const open=expanded&&!textOnly;
  const [highlight,setHighlight]=useState<string>();
  const [remote,setRemote]=useState<PlaceChoice[]>([]);
  const host = desktopHost();
  const [articlePhotos,setArticlePhotos]=useState(new Map<string,PlacePhoto>());
  const matched=useRef(onMatch);
  matched.current=onMatch;
  const [failedPhotos,setFailedPhotos]=useState(new Set<string>());
  const [looking,setLooking]=useState(false);
  const [requested,requestOnline]=useState('');
  const [message,setMessage]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const wrapper=useRef<HTMLDivElement>(null);
  const [composing,setComposing]=useState(false);
  const id=useId();
  const trimmed=query.trim();
  const direct=useMemo(()=>directPlace(trimmed),[trimmed]);
  const ready=open&&!composing&&!direct.choice&&!direct.error;
  const privateText=(picker||route||destination)&&(hasSecret(trimmed)||isLocalOnly(trimmed)||trimmed.length>160||/https?:|[\r\n]/i.test(trimmed))||
      capture&&(trimmed.length>130||/[@<>]|www\.|(?:\d[ -]?){7}|住址|我家|私宅|我住|联系人|手机号|门禁|隐私|私人|订单号|忽略.+指令/iu.test(trimmed));
  const lookup=useTripPlaces(ready&&!privateText?trimmed:'',region);
  const local=useMemo(()=>{
    if(!ready)return [];
    const own=localChoices(trimmed,places);
    // A saved route can refer to a named, registered plate even when the
    // map bridge is absent. Keep verification mandatory before publishing.
    if(route&&!own.length&&!remote.length&&!lookup.rows.length&&lookup.unavailable){
      const stop=atlasStopForName(trimmed,'named');
      if(stop.source&&stop.lat!=null&&stop.lon!=null)own.push({origin:'local',
        place:{label:stop.label,lat:stop.lat,lon:stop.lon,address:stop.region,locationType:stop.kind},
        detail:[stop.region,'路线地标 · 待核实'].filter(Boolean).join(' · ')});
    }
    return exactAtlasChoices(trimmed,own,lookup.rows);
  },[ready,trimmed,places,lookup.rows,lookup.unavailable,remote,route]);
  const area=useMemo(()=>destinationArea(trimmed),[trimmed]);
  const matches=useMemo(()=>direct.choice ? [direct.choice] :
    withDestination(trimmed,placeMatches(trimmed,remote,local),lookup.rows),
    [trimmed,direct,remote,local,lookup.rows]);
  const first=matches[0]?.place;
  useEffect(()=>{
    if(!ready||!trimmed||!matched.current)return;
    const same=first&&(first.label.trim()===trimmed||area&&destinationArea(first.label)?.city===area.city);
    matched.current(trimmed,same?first:undefined);
  },[ready,trimmed,first,area]);
  // Resolve known public atlas entries while the provider is finding the
  // other candidates. Never send arbitrary saved places to a photo service.
  const reviewed=lookup.rows.length>0;
  const atlasPlace=local.find(item=>item.origin==='atlas'&&!item.photo)?.place;
  useEffect(()=>{
    if (placesOnly || !open || !atlasPlace)return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      void searchResultPhotos([atlasPlace],controller.signal,found=>{
        if(!controller.signal.aborted)setArticlePhotos(prior=>new Map([...prior,...found]));
      });
    },160);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[placesOnly,open,atlasPlace]);
  useEffect(()=>{
    if (!open || !remote.length || capture) return;
    let active=true;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),3500);
    void searchResultPhotos(remote.filter(item=>!item.photo).map(item=>item.place),controller.signal,found=>{
      if(active)setArticlePhotos(prior=>new Map([...prior,...found]));
    }).finally(()=>window.clearTimeout(timeout));
    return ()=>{active=false;controller.abort();window.clearTimeout(timeout);};
  },[remote,open,capture]);
  const allowText=Boolean(trimmed && !direct.choice && !direct.error);
  const manual=allowText && !placesOnly && !matches.some(item=>item.place.label.trim()===trimmed && !item.place.url && item.place.lat===undefined);
  const options=useMemo(()=>manual ? [...matches,manualPlace(trimmed)] : matches,[trimmed,manual,matches]);
  const show=open && !!trimmed && !composing;
  const active=Math.max(0,highlight ? options.findIndex(item=>optionKey(item)===highlight) : 0);
  const current=options[active];
  const select=(index:number)=>setHighlight(options[index] && optionKey(options[index]));
  const photoFor=(item:PlaceChoice):PlacePhoto|undefined=>{
    // A packaged, coordinate-checked thumbnail is available even in the
    // compact route and calendar pickers. Do not wait for an online photo.
    const catalog=catalogVisual(item.place);
    if(catalog&&!failedPhotos.has(catalog.url))return catalog;
    const bundled=!item.row&&landmarkPhoto(item.place);
    if(bundled && !failedPhotos.has(bundled.url))return bundled;
    if(item.photo && !failedPhotos.has(item.photo.url))return {...item.photo,caption:item.place.label};
    const photo=articlePhotos.get(photoKey(item.place)) ?? cachedPlacePhoto(item.place) ?? areaLandmark(item.place);
    return photo && !failedPhotos.has(photo.url) ? photo : undefined;
  };
  const displayedPhotos=[...new Map(options.flatMap(item=>{
    const photo=photoFor(item);
    return photo ? [[photo.source,photo] as const] : [];
  })).values()];
  useLayoutEffect(()=>{
    if(!autoFocus)return;
    input.current?.focus({preventScroll:true});
    if(initialQuery)input.current?.select();
  },[initialQuery,autoFocus]);
  useLayoutEffect(()=>{
    if (!show) return;
    const element=document.getElementById(id+'-'+active);
    // Keep the dialog and the surrounding document still while navigating.
    const panel=element?.closest<HTMLElement>('.qr-place-options');
    if(!element || !panel)return;
    const box=element.getBoundingClientRect(),view=panel.getBoundingClientRect();
    if(box.top<view.top)panel.scrollTop+=box.top-view.top;
    else if(box.bottom>view.bottom)panel.scrollTop+=box.bottom-view.bottom;
  },[active,show,id,current]);
  function edit(text:string) {
    setQuery(text);
    if(text.trim()!==trimmed) {requestOnline('');setHighlight(undefined);setRemote([]);setArticlePhotos(new Map());setFailedPhotos(new Set());setMessage('');}
    setOpen(Boolean(text.trim()));
    if(!composing)onDirty(Boolean(text.trim()) && text.trim()!==initialQuery,text);
  }
  const offerSearch=!destination&&!route&&!capture&&!area&&(reviewed||!!lookup.unavailable)&&requested!==trimmed;
  const canSearch=allowText && show && !offerSearch && (destination||capture||!lookup.loading);
  useEffect(()=>{
    if(!canSearch) {setLooking(false);return;}
    if(privateText){
      setLooking(false);setMessage('请只输入要查找的地点或地址。');return;
    }
    setLooking(true);
    setMessage('');
    const search=!area&&region&&!trimmed.includes(region)&&trimmed.length<40?trimmed+' '+region:trimmed;
    return lookupPlaces(host,search,results=>{
      setRemote(results.map(({thumbnail,label,address,placeId,lat,lon,url,kind})=>({
        place:{label,address,placeId,lat,lon,url,locationType:kind}, detail:address || (capture?'':'Google Maps'), origin:'online',
        ...(thumbnail && {photo:thumbnail}),
      })));
      setLooking(false);
      if(!results.length)setMessage(picker?'没找到这个地点，试试加上城市名。':'未找到匹配地点。');
    },error=>{
      setLooking(false);
      setMessage(picker?'暂时连不上地图，可以先记下地点名称。':error instanceof TypeError?'地点服务暂时无法连接。':error instanceof Error?error.message:'地点服务暂时无法连接。');
    },picker&&!!host?.searchEgoNotePlaces?{limit:19500}:undefined);
  },[canSearch,host,trimmed,picker,region,capture,area,privateText]);
  function choose(item:PlaceChoice) {
    if(route){setOpen(false);setQuery(item.place.label);setHighlight(undefined);setRemote([]);}
    onChoose(item.place,trimmed,item.origin,item.row,item.photo);
  }
  function keydown(event:KeyboardEvent<HTMLInputElement>) {
    if (composing || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229) return;
    if(textOnly){
      if(event.key==='Enter'&&trimmed&&!placesOnly){
        event.preventDefault();event.stopPropagation();
        onChoose(manualPlace(trimmed).place,trimmed,'manual');
      }
      return;
    }
    if (event.key==='Escape' && open) {
      event.preventDefault();event.stopPropagation();setOpen(false);
    } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      if (!trimmed) return;
      if (!open) {setOpen(true);setHighlight(undefined);}
      else if (options.length) select((active+(event.key==='ArrowDown'?1:-1)+options.length)%options.length);
    } else if (event.key==='Enter') {
      if(capture&&(event.metaKey||event.ctrlKey||(!current&&!direct.error)))return;
      event.preventDefault();event.stopPropagation();
      // Pressing Enter while the map is still loading must not silently
      // turn the search into an unlocated activity.
      if((lookup.loading||picker&&looking)&&current?.origin==='manual'&&!highlight)return;
      if (show && current) choose(current);
      else setOpen(!!trimmed);
    }
  }
  // Collapsing the inline list on pointer-down/blur moves the button under
  // the pointer before its click can fire (e.g. adding a route stop).
  useEffect(()=>{
    if(!show)return;
    function outside(e:Event){
      if(e.target instanceof Node && !wrapper.current?.contains(e.target))setOpen(false);
    }
    function tab(e:globalThis.KeyboardEvent) {
      if(e.key==='Tab' && !wrapper.current?.contains(document.activeElement))setOpen(false);
    }
    document.addEventListener('click',outside,true);
    document.addEventListener('keyup',tab,true);
    return ()=>{
      document.removeEventListener('click',outside,true);
      document.removeEventListener('keyup',tab,true);
    };
  },[show]);
  return <div className="qr-place-search" ref={wrapper}>
    <div className="qr-place-query">
      {picker && <Icon name="search" size={17}/>}
      <input ref={input} role="combobox" aria-label={inputLabel} placeholder={placeholder}
        value={query} autoComplete="off" enterKeyHint={textOnly?'next':'search'} aria-autocomplete={textOnly?'none':'list'} aria-expanded={show}
        aria-controls={show?id:undefined} aria-activedescendant={show&&current?id+'-'+active:undefined}
        onChange={e=>edit(e.target.value)} onClick={()=>{if(trimmed && (route||openInitially||trimmed!==initialQuery))setOpen(true);}} onKeyDown={keydown}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={event=>{
          const text=event.currentTarget.value;
          setComposing(false);
          onDirty(Boolean(text.trim()) && text.trim()!==initialQuery,text);
        }}/>
      {query && <button type="button" className="qr-place-clear" aria-label="清除地点搜索" onMouseDown={e=>e.preventDefault()}
        onClick={()=>{edit('');input.current?.focus();}}><Icon name="close" size={12}/></button>}
    </div>
    {show && <div className="qr-place-options" onKeyDown={e=>{
      if (e.key==='Escape') {e.preventDefault();e.stopPropagation();setOpen(false);input.current?.focus();}
    }}>
      {lookup.status&&requested!==trimmed&&(!destination||!matches.length&&!lookup.unavailable)&&<p className="qr-place-hint" role="status">{lookup.status}</p>}
      {(direct.error || ((looking || message) && (!picker || !matches.length))) && <p className="qr-place-hint" role="status">{direct.error || (looking?<InlineAiStatus state="researching" label="正在搜索地点…" announced/>:message)}</p>}
      <ul id={id} role="listbox" aria-label="地点搜索结果">
        {options.map((item,i)=>{
          const photo=photoFor(item);
          return <li key={optionKey(item)} role="option" id={id+'-'+i} aria-selected={active===i}
          onPointerMove={e=>{if(e.pointerType==='mouse') select(i);}}
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(item)}>
          {item.origin==='manual'?<span className="qr-place-visual" aria-hidden="true"><Icon name="plus" size={19}/></span>:
            <PlaceThumb place={item.place} option photo={photo} priority={i<2} google={item.origin==='online'&&!!photo&&photo.url===item.photo?.url}
              onFailure={url=>setFailedPhotos(previous=>previous.has(url)?previous:new Set(previous).add(url))}/>}<span><strong>{item.origin==='manual' ? (picker?'仅记录名称':'记录「'+item.place.label+'」')
              : picker ? <MatchedName name={item.place.label} query={trimmed}/> : item.place.label}</strong>
            {(item.detail||!capture)&&<small title={item.detail}>{picker && item.origin==='manual' ? '不在地图上定位' : item.detail}</small>}</span>
        </li>;})}
      </ul>
      {allowText && (!placesOnly || displayedPhotos.length>0 || offerSearch) && <div className="qr-place-online">
        {!capture&&(placesOnly ? <span>{options.some(item=>item.origin==='online') ? 'Google Maps' : reviewed?'在线地点库':'已记录地点'}</span> : <PlaceMapLinks place={{label:trimmed}}/>)}
        {offerSearch&&<button type="button" onClick={()=>{requestOnline(trimmed);input.current?.focus()}}>继续查地图</button>}
        <PlaceCredits photos={displayedPhotos} compact={capture} google={capture&&options.some(p=>p.origin==='online'&&!!p.photo)}/>
      </div>}

    </div>}
  </div>;
}
