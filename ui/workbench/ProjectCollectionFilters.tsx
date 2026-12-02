import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import type { CollectionTag } from '../../src/data/projectCollectionIndex';
import { CollectionGlyph, FormatGlyph } from './collectionPresentation';
import { collectionSourceLabels, type CollectionSource } from './projectSpaceCollectionData';

export type CollectionFacets={category:string;format:string;source:CollectionSource|'';tag:string};
export const clearFacets:CollectionFacets={category:'',format:'',source:'',tag:''};
type Choice={value:string;label:string;glyph?:ReactNode};

export function ProjectCollectionFilters({search,facets,onFacets,formats,sources,categories,tags}:{
  search:ReactNode;facets:CollectionFacets;onFacets:(value:CollectionFacets)=>void;
  formats:string[];sources:CollectionSource[];categories:string[];tags:CollectionTag[];
}) {
  const menu=useRef<HTMLDetailsElement>(null);
  const opener=useRef<HTMLElement>(null);
  const count=Object.values(facets).filter(Boolean).length;
  useEffect(()=>{
    const outside=(event:PointerEvent)=>{if(menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target))menu.current.open=false;};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape' && menu.current?.open){menu.current.open=false;opener.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[]);
  function group(key:keyof CollectionFacets,label:string,choices:Choice[]) {
    return choices.length>0 && <fieldset><legend>{label}</legend><div>{choices.map(choice=><button key={choice.value} type="button" aria-pressed={facets[key]===choice.value}
      onClick={()=>onFacets({...facets,[key]:facets[key]===choice.value?'':choice.value})}>{choice.glyph}{choice.label}</button>)}</div></fieldset>;
  }
  return <div className="qsc-tools">
    {search}
    <details className="qcf-filters" ref={menu}><summary ref={opener}><Icon name="sliders" size={15}/>筛选{count>0&&<b>{count}</b>}</summary>
      <div className="qcf-filter-menu">
        {group('format','格式',formats.map(format=>({value:format,label:format,glyph:<FormatGlyph format={format}/>})))}
        {group('source','来源',sources.map(source=>({value:source,label:collectionSourceLabels[source]})))}
        {group('tag','标签',tags.map(tag=>({value:tag.id,label:tag.name,glyph:<CollectionGlyph name={tag.icon} size={13}/>})))}
        {group('category','AI 分类',categories.map(value=>({value,label:value})))}
        <footer><button type="button" disabled={!count} onClick={()=>onFacets(clearFacets)}>重置</button><button type="button" onClick={()=>{if(menu.current)menu.current.open=false;opener.current?.focus();}}>完成</button></footer>
      </div>
    </details>
    {count>0 && <div className="qcf-active-filters">{Object.entries(facets).filter(([,value])=>value).map(([key,value])=><button key={key} type="button" onClick={()=>onFacets({...facets,[key]:''})}>
      {key==='source'?collectionSourceLabels[value as CollectionSource]:key==='tag'?tags.find(tag=>tag.id===value)?.name:value}<Icon name="close" size={12}/></button>)}</div>}
  </div>;
}
