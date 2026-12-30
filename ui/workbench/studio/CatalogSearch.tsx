import {useLayoutEffect,useMemo,useRef,useState,type ComponentType} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {permittedLookup} from '../../../src/data/tripAtlas';
import {catalogArea} from '../../../src/data/tripPlaceScope';
import {searchCatalog,type CatalogBatch} from '../../../src/data/tripCatalog';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {desktopHost} from '../../../src/integration/desktop';
import {useStudio} from './context';
import './catalog-search.css';

type Search={question:string;area:string;loading:boolean;batch?:CatalogBatch;issue?:string};

// This control deliberately lives outside the composer. Submitting it can
// only read the catalogue, even while a recommendation is still running.
export function useCatalogSearch(Tile:ComponentType<{place:StudioPlace}>){
  const {note,studio,places}=useStudio();
  const [expanded,expand]=useState(false);
  const [value,edit]=useState('');
  const [search,setSearch]=useState<Search>();
  const input=useRef<HTMLInputElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const generation=useRef(0);
  const composing=useRef(false);
  const [lastArea,rememberArea]=useState('');
  const contextArea=useMemo(()=>expanded?catalogArea(studio):'',[expanded,studio]);
  useLayoutEffect(()=>{
    expand(false);edit('');setSearch(undefined);rememberArea('');composing.current=false;
    return ()=>{generation.current++};
  },[note.id,studio.briefRevision,studio.membershipRevision]);
  useLayoutEffect(()=>{if(expanded)input.current?.focus()},[expanded]);
  function close(focus=true){
    generation.current++;composing.current=false;rememberArea('');
    setSearch(undefined);edit('');expand(false);
    if(focus)trigger.current?.focus({preventScroll:true});
  }
  async function find(question:string,area:string,prior?:CatalogBatch){
    if(!question||composing.current)return;
    const id=++generation.current;
    const active=()=>generation.current===id;
    if(!permittedLookup({kind:'catalog',question,area})){
      setSearch({question,area,loading:false,issue:'请输入地名或想玩的内容，别附上链接或私人信息。'});
      return;
    }
    setSearch({question,area,loading:true,batch:prior});
    try{
      const batch=await searchCatalog(question,area,places,desktopHost()?.travelPlaces,active,prior);
      if(!active())return;
      if(batch.city&&!batch.city.includes('、'))rememberArea(batch.city);
      setSearch({question,area,loading:false,batch});
    }catch{
      if(active())setSearch({question,area,loading:false,batch:prior,issue:'地点库暂时不可用，请稍后重试。'});
    }
  }
  const batch=search?.batch;
  const city=batch?.city;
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
      <Icon name="search" size={16}/><span>搜索</span>
    </button>
    {expanded&&<>
      <input ref={input} type="search" aria-label="在地点库搜索" placeholder={(lastArea||contextArea||'京都')+'还有哪些好玩的地方？'} maxLength={110}
        value={value} autoComplete="off" enterKeyHint="search"
        onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
        onChange={e=>{generation.current++;edit(e.target.value);setSearch(undefined)}}/>
      <button type="button" className="qds-icon" aria-label="关闭地点搜索" onClick={()=>close()}><Icon name="close" size={15}/></button>
      <button type="submit" className="qds-round" aria-label="查找地点" disabled={!value.trim()||search?.loading}>
        <Icon name="arrow-right" size={16}/>
      </button>
    </>}
  </form>;
  const cards=(list:StudioPlace[])=><div className="qds-grid">{list.map(p=>
    <Tile key={p.key} place={places.find(item=>item.key===p.key)??p}/>)}</div>;
  const results=search&&<section className="qds-catalog-hits" aria-label="地点库搜索结果" aria-busy={search.loading}>
    <div className="qds-section-head">
      <span className="qds-meta" role="status">{batch?.around?batch.around+'附近':city||'地点库'}{!!batch?.fresh.length&&' · '+batch.fresh.length+' 处新地点'}</span>
      <button type="button" className="qds-text" onClick={()=>close()}><Icon name="chevron-left" size={13}/>返回列表</button>
    </div>
    {!!batch?.fresh.length&&cards(batch.fresh)}
    {search.loading?<LoadingState>正在查找地点</LoadingState>:
      search.issue||batch?.unavailable?<div className="qds-empty" role="status">
        <p>{search.issue||'暂时连不上地点库'}</p>
        {batch?.unavailable&&<button type="button" className="qds-action"
          onClick={()=>void find(search.question,search.area,batch)}>重试</button>}
      </div>:batch?.unrecognized?<div className="qds-empty" role="status">
        <p>没认出地点，试试「京都还有哪些寺庙？」</p>
      </div>:batch?.nextPage!==undefined?<button type="button" className="qds-more qds-action"
        onClick={()=>void find(search.question,search.area,batch)}>查看更多地点<Icon name="chevron-down" size={14}/></button>:
      !batch?.fresh.length&&<div className="qds-empty" role="status">
        <p>{batch?.known.length?'找到的地点已在本次旅行中':'地点库里暂时没有匹配的地点'}</p>
        {city&&batch?.filtered&&<button type="button" className="qds-action"
          onClick={()=>{edit(city);void find(city,'')}}>查看{city}全部地点</button>}
      </div>}
    {!!batch?.known.length&&<details open={!batch.fresh.length&&!search.loading}>
      <summary>本次旅行已有 · {batch.known.length} 处</summary>
      {cards(batch.known)}
    </details>}
  </section>;
  return {field,expanded,results};
}
