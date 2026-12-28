import {useTripPlaces} from '../useTripPlaces';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {matchTripPlaces} from '../../../src/data/tripCatalog';
import {tripSearchArea} from '../../../src/data/tripPlaceScope';
import {newTripItem} from '../../../src/data/tripPlan';
import {plannedVisits} from '../../../src/data/studioSchedule';
import {placeItem} from '../../../src/data/travelStudio';
import {guideLink} from '../../../src/data/tripMaterials';
import {TripCollector} from './TripOriginals';
import {PlaceCover} from './Pictures';
import {Favorite} from './PlaceFavorite';
import {useStudio,useTripSearch} from './context';

export function TripFinder(){
  const {travelPrompt,places,studio,plan,locate,capturePlace,open,arrange,day,busy,go,showDay}=useStudio();
  const [query,type]=useState('');
  const [active,highlight]=useState(-1);
  const id=useId();
  const area=tripSearchArea(studio);
  const {route,submit:explore}=useTripSearch(query);
  const lookup=useTripPlaces(route||travelPrompt?'':query,area);
  const results=useMemo(()=>matchTripPlaces(query,places,false,lookup.rows),[query,places,lookup.rows]);
  const text=query.trim();
  const [importing,showImport]=useState(false);
  const autoImport=useRef<number|undefined>(undefined);
  const link=guideLink(text);
  useEffect(()=>{
    if(!link||travelPrompt)return;
    autoImport.current=window.setTimeout(()=>showImport(true),450);
    return ()=>window.clearTimeout(autoImport.current);
  },[link,travelPrompt]);
  function update(value:string){type(value);highlight(-1)}
  // This is the compact canvas fallback. The split view already has the
  // conversation for questions, links and attachments. Do not create two
  // concurrent live lookups, or discard a half-typed picker on collapse.
  if(travelPrompt&&!importing)return null;
  return <section className="qds-trip-finder" aria-label="搜索与导入">
    {importing&&<TripCollector guide initial={link||(/^https?:/i.test(text)?text:'')} close={()=>showImport(false)} saved={()=>update('')}/>}
    <form className="qds-discover" onSubmit={e=>{
      e.preventDefault();
      const place=results[active]??results[0];
      if(link||/^https?:/i.test(text))showImport(true);
      else if(route){if(explore())update('')}
      else if(place)open(place);
      else if(text)capturePlace({text,saved:()=>update('')});
    }}>
      <Icon name="search" size={17}/>
      <input type="search" aria-label="搜索旅行地点" placeholder="搜地点、玩法或粘贴链接" value={query} maxLength={2048}
        aria-controls={text?id:undefined} aria-activedescendant={results[active]?id+'-'+active:undefined}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Escape'){update('');return}
          if(!results.length||!['ArrowDown','ArrowUp'].includes(e.key))return;
          e.preventDefault();
          const i=e.key==='ArrowDown'?(active+1)%results.length:(active<=0?results.length:active)-1;
          highlight(i);
          document.getElementById(id+'-'+i)?.scrollIntoView({block:'nearest'});
        }} onChange={e=>update(e.target.value)}/>
      {!!studio.favorites.length&&<button type="button" className="qds-text" onClick={()=>go('saved')}>想去 {studio.favorites.length}</button>}
      <button type="button" className="qds-action" aria-haspopup="dialog" onClick={()=>showImport(true)}><Icon name="attachment" size={15}/>导入攻略</button>
    </form>
    {!!text&&<div className="qds-trip-hits" id={id}>
      <div className="qds-heading"><span role="status" className="qds-meta">{route?route.join(' → '):lookup.status||(results.length?(lookup.rows.length?'在线地点库':'本次旅行')+' · '+results.length+' 处':'未找到匹配地点')}</span>
        {link||/^https?:/i.test(text)?<button type="button" className="qds-text" onClick={()=>showImport(true)}>预览攻略</button>:
        <button type="button" className="qds-text" disabled={busy||text.length>260} onClick={explore}>{route?'沿线找地点':'去探索更多'}<Icon name="arrow-right" size={14}/></button>}
      </div>
      {results.map((p,i)=>{
        const scheduled=plannedVisits(plan,p.key)[0]?.day??-1;
        return <div key={p.key} id={id+'-'+i} data-active={active===i||undefined}>
          <button type="button" className="qds-hit-info" onClick={()=>open(p)}>
            <PlaceCover place={p}/><span><b>{p.name}</b><small>{p.region} · {p.kind}</small></span>
          </button>
          <button type="button" className="qds-text" aria-label={'地图查看 '+p.name} onClick={()=>locate(p)}><Icon name="map-pin" size={15}/></button>
          <Favorite place={p} search/>
          {scheduled>=0?<button type="button" className="qds-text" onClick={()=>showDay(scheduled)}>第 {scheduled+1} 天<Icon name="chevron-right" size={14}/></button>:
            <button type="button" className="qds-action" onClick={()=>arrange(placeItem(p),day,undefined,undefined,p.added?p:undefined)}>加入行程</button>}
        </div>;
      })}
      {!route&&!results.length&&(link||!lookup.loading&&text.length<=180&&!/^https?:/i.test(text))&&<div className="qds-actions">
        <button type="button" className="qds-action" onClick={()=>{window.clearTimeout(autoImport.current);capturePlace({text,saved:()=>update('')})}}><Icon name="map-pin" size={14}/>创建地点</button>
        {!link&&<button type="button" className="qds-action" onClick={()=>arrange(newTripItem(text),day)}><Icon name="plus" size={14}/>作为自定义安排加入行程</button>}
      </div>}
    </div>}
  </section>;
}
