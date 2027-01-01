import {useEffectEvent,useLayoutEffect,useMemo,useRef,useState,type ComponentType} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {permittedLookup} from '../../../src/data/tripAtlas';
import {photoPolicy,placeSources} from '../../../desktop/app/travel-sources.mjs';
import {catalogArea} from '../../../src/data/tripPlaceScope';
import {catalogNameHint,catalogView,searchCatalog,type CatalogBatch} from '../../../src/data/tripCatalog';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {desktopHost} from '../../../src/integration/desktop';
import {useStudio} from './context';
import './catalog-search.css';

type Search={question:string;area:string;loading:boolean;batch?:CatalogBatch;issue?:string};

// Only an approach to the end of this pane requests more. Opening a
// short result set or appending a row must not drain the catalogue.
function MorePlaces({load}:{load:()=>void}){
  const next=useRef<HTMLButtonElement>(null);
  const advance=useEffectEvent(load);
  useLayoutEffect(()=>{
    const button=next.current;
    const pane=button?.closest<HTMLElement>('.qds-scroll');
    if(!button||!pane)return;
    let top=pane.scrollTop;
    const near=()=>{
      const end=button.getBoundingClientRect(),frame=pane.getBoundingClientRect();
      return end.top<=frame.bottom+120&&end.bottom>=frame.top;
    };
    const scroll=()=>{
      const down=pane.scrollTop>top;
      top=pane.scrollTop;
      if(down&&near())advance();
    };
    // A wide pane may fit the whole first batch without a scrollbar.
    const wheel=(e:WheelEvent)=>{
      if(e.deltaY>0&&!e.ctrlKey&&pane.scrollHeight-pane.scrollTop<=pane.clientHeight+1&&near())advance();
    };
    pane.addEventListener('scroll',scroll,{passive:true});
    pane.addEventListener('wheel',wheel,{passive:true});
    return ()=>{
      pane.removeEventListener('scroll',scroll);
      pane.removeEventListener('wheel',wheel);
    };
  },[]);
  return <button type="button" className="qds-action" ref={next}
    onClick={load}>查看更多地点<Icon name="chevron-down" size={14}/></button>;
}

function KnownPlaces({places,initiallyOpen,Tile}:{places:StudioPlace[];initiallyOpen:boolean;Tile:ComponentType<{place:StudioPlace}>}){
  const [open,setOpen]=useState(initiallyOpen);
  return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>本次旅行已有 · {places.length} 处</summary>
    {open&&<div className="qds-grid">{places.map(place=><Tile key={place.key} place={place}/>)}</div>}
  </details>;
}

// This control deliberately lives outside the composer. Submitting it can
// only read the catalogue, even while a recommendation is still running.
export function useCatalogSearch(Tile:ComponentType<{place:StudioPlace}>,saved=false){
  const {note,studio,places,cardCovers,pictureScope,capturePlace,open}=useStudio();
  const [created,reveal]=useState<string>();
  const local=pictureScope?.local;
  const [expanded,expand]=useState(false);
  const [value,edit]=useState('');
  const [search,setSearch]=useState<Search>();
  const request=useRef<symbol|null>(null);
  const input=useRef<HTMLInputElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const composing=useRef(false);
  const [lastArea,rememberArea]=useState('');
  const contextArea=useMemo(()=>expanded?catalogArea(studio):'',[expanded,studio]);
  useLayoutEffect(()=>{
    expand(false);edit('');setSearch(undefined);rememberArea('');reveal(undefined);composing.current=false;
    return ()=>{request.current=null};
  },[note.id,studio.briefRevision,studio.membershipRevision,local]);
  useLayoutEffect(()=>{if(expanded)input.current?.focus()},[expanded]);
  // The empty state and its opener are gone after saving. Wait for the
  // stored card and the original search button before opening its sheet.
  useLayoutEffect(()=>{
    if(!created)return;
    const place=places.find(p=>p.key===created);
    if(!place)return;
    reveal(undefined);
    if(!trigger.current?.getClientRects().length)return;
    trigger.current.focus({preventScroll:true});
    open(place);
  },[created,places,open]);
  function close(focus=true){
    request.current=null;composing.current=false;rememberArea('');
    setSearch(undefined);edit('');expand(false);
    if(focus)trigger.current?.focus({preventScroll:true});
  }
  async function find(question:string,area:string,prior?:CatalogBatch){
    if(!question||composing.current||request.current)return;
    const query=local&&!placeSources(question).localOnly?question+'，禁止联网':question;
    if(!permittedLookup({kind:'catalog',question,area})||!permittedLookup({kind:'catalog',question:query,area})){
      setSearch({question,area,loading:false,issue:'请输入地名或想玩的内容，别附上链接或私人信息。'});
      return;
    }
    const id=Symbol();
    request.current=id;
    const active=()=>request.current===id;
    setSearch({question,area,loading:true,batch:prior});
    try{
      const batch=await searchCatalog(query,area,places,desktopHost()?.travelPlaces,active,prior);
      if(!active())return;
      if(!batch.unavailable)cardCovers?.include(batch.knownCovers);
      if(batch.city&&!batch.city.includes('、'))rememberArea(batch.city);
      setSearch({question,area,loading:false,batch});
    }catch{
      if(active())setSearch({question,area,loading:false,batch:{fresh:[],known:[],...prior,unavailable:true}});
    }finally{
      if(active())request.current=null;
    }
  }
  const batch=search?.batch;
  const city=batch?.city;
  const hint=useMemo(()=>{
    if(!search||!batch?.unrecognized||batch.notice||batch.fresh.length||batch.known.length||local)return;
    const sources=placeSources(search.question);
    if(!sources.explicit&&sources.cloud&&sources.google&&photoPolicy(search.question))
      return catalogNameHint(search.question);
  },[search,batch,local]);
  function searchCity(name:string){
    edit(name);
    input.current?.focus();
    void find(name,'');
  }
  function emptyActions(){
    if(!search||!batch)return null;
    // Starting a new query with just the city would discard this turn's
    // source exclusions and picture constraints. Keep the text editable.
    const sources=placeSources(search.question);
    const ordinary=!local&&sources.cloud&&sources.google&&!sources.wantsGoogle&&photoPolicy(search.question);
    return <div className="qds-empty-actions">
      {hint&&<button type="button" className="qds-action"
        onClick={()=>searchCity(hint.city)}>查{hint.country} · {hint.city}</button>}
      {ordinary&&!batch.notice&&city&&batch.filtered?<button type="button" className="qds-action"
        onClick={()=>searchCity(city)}>查看{city}全部地点</button>:
        <button type="button" className="qds-action" onClick={()=>{
          input.current?.focus();input.current?.select();
        }}>修改搜索词</button>}
      {ordinary&&!batch.known.length&&!batch.fresh.length&&<button type="button" className="qds-action"
        aria-haspopup="dialog" onClick={()=>capturePlace({manual:true,saved:p=>{close(false);reveal(p.key)}})}>
        <Icon name="map-pin-plus" size={16}/>手动添加地点
      </button>}
    </div>;
  }
  const field=<form className="qds-catalog-search" role="search" aria-label="地点库" data-expanded={expanded||undefined}
    onSubmit={e=>{
      e.preventDefault();
      if(!expanded||composing.current)return;
      void find(value.trim(),lastArea||contextArea);
    }}
    onKeyDown={e=>{
      if(e.key!=='Escape'||!expanded||composing.current||e.nativeEvent.isComposing)return;
      e.preventDefault();e.stopPropagation();close();
    }}
    onBlur={e=>{
      if(!e.currentTarget.contains(e.relatedTarget)&&!value.trim()&&!search)close(false);
    }}>
    <button type="button" className="qds-action" ref={trigger} aria-label="搜索地点库" aria-expanded={expanded}
      tabIndex={expanded?-1:0} onClick={()=>{expand(true);input.current?.focus()}}>
      <Icon name="search" size={16}/><span>{saved?'地点库':'搜索'}</span>
    </button>
    {expanded&&<>
      <input ref={input} type="search" aria-label="在地点库搜索" placeholder={saved?'搜城市、景点或店名':(lastArea||contextArea||'京都')+'还有哪些好玩的地方？'} maxLength={110}
        value={value} autoComplete="off" enterKeyHint="search"
        onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
        onChange={e=>{request.current=null;edit(e.target.value);setSearch(undefined)}}/>
      <button type="button" className="qds-icon" aria-label="关闭地点搜索" onClick={()=>close()}><Icon name="close" size={15}/></button>
      <button type="submit" className="qds-round" aria-label="查找地点" disabled={!value.trim()||search?.loading}>
        <Icon name="arrow-right" size={16}/>
      </button>
    </>}
  </form>;
  const current=useMemo(()=>new Map(places.map(p=>[p.key,p])),[places]);
  const resume=()=>{if(search)void find(search.question,search.area,batch)};
  const results=search&&<section className="qds-catalog-hits" aria-label="地点库搜索结果" aria-busy={search.loading}>
    <div className="qds-section-head">
      <span className="qds-meta" role="status">{batch?.around?batch.around+'附近':city||'地点库'}{!!batch?.fresh.length&&' · 已加载 '+batch.fresh.length+' 处新地点'}</span>
      <button type="button" className="qds-text" onClick={()=>close()}><Icon name="chevron-left" size={13}/>返回列表</button>
    </div>
    {batch?.notice&&!batch.unrecognized&&<p className="qds-meta" role="status">{batch.notice}</p>}
    {!!batch?.fresh.length&&<div className="qds-grid">{batch.fresh.map(p=>
      <Tile key={p.key} place={catalogView(p,current.get(p.key))}/>)}</div>}
    {search.loading?(batch?<div className="qds-catalog-tail"><LoadingState size="inline">正在加载更多地点</LoadingState></div>:
      <LoadingState>正在查找地点</LoadingState>):
      search.issue||batch?.unavailable?<div className={batch?.fresh.length?'qds-catalog-tail qds-meta':'qds-empty'} role="status">
        <p>{search.issue||(batch?.issue==='denied'?'地点库未允许本次查询':
          batch?.issue==='limited'?'地点查询过于频繁，请稍后重试':
          batch?.issue==='timeout'?'地点查询超时，请重试':'暂时连不上地点库')}</p>
        {batch?.unavailable&&batch.issue!=='denied'&&<button type="button" className="qds-action" onClick={resume}>重试</button>}
      </div>:batch?.unrecognized?<div className="qds-empty" role="status">
        <p>{hint?'这个简称可能指不同地方，请确认目的地。':batch.notice||'地点库没认出地点。试试城市名或具体景点，例如「京都 清水寺」。'}</p>
        {emptyActions()}
      </div>:batch?.nextPage!==undefined?<div className="qds-catalog-tail">
        {!batch.fresh.length&&<span className="qds-meta">还没找到新地点</span>}
        <MorePlaces load={resume}/>
      </div>:batch?.fresh.length?<div className="qds-catalog-tail qds-meta" role="status">
        已显示全部 {batch.fresh.length} 处新地点
      </div>:<div className="qds-empty" role="status">
        <p>{batch?.known.length?'找到的地点已在本次旅行中':'地点库里暂时没有匹配的地点'}</p>
        {(!batch?.known.length||city&&batch.filtered)&&emptyActions()}
      </div>}
    {!!batch?.known.length&&<KnownPlaces Tile={Tile} places={batch.known.map(p=>catalogView(p,current.get(p.key)))}
      initiallyOpen={!batch.fresh.length&&!search.loading&&!batch.unavailable&&batch.nextPage===undefined}/>}
  </section>;
  return {field,expanded,results};
}
