import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {editStudio} from '../../../src/data/studioStore';
import {matchTripPlaces} from '../../../src/data/tripCatalog';
import {keepPlace} from '../../../src/data/tripEdits';
import {placeItem,type StudioPlace} from '../../../src/data/travelStudio';
import {PlaceCover} from './Pictures';
import {useStudio,message} from './context';

export function TripFinder(){
  const {places,note,studio,addMaterial,open,arrange,day,ask,busy,go,notify}=useStudio();
  const [query,type]=useState('');
  const results=useMemo(()=>matchTripPlaces(query,places),[query,places]);
  async function save(place:StudioPlace){
    try{
      await editStudio(note.id,(_,s)=>{
        if(s.kind!=='travel'||(s.briefRevision??0)!==(studio.briefRevision??0))throw Error('旅行条件已变化，请重新搜索。');
        keepPlace(s,place);
        if(!s.favorites.includes(place.key))s.favorites.push(place.key);
      });
      notify('已加入想去，可以选择日期安排行程');
    }catch(e){notify(message(e),true)}
  }
  function explore(){
    if(!query.trim()||busy)return;
    ask('explore',query.trim(),undefined,{updateView:'explore'});go('explore');
  }
  return <section className="qds-trip-finder" aria-label="搜索与导入">
    <form className="qds-discover" onSubmit={e=>{
      e.preventDefault();
      if(results[0])open(results[0]);else explore();
    }}>
      <Icon name="search" size={17}/>
      <input type="search" aria-label="搜索旅行地点" placeholder="搜地点、景点或玩法" value={query} maxLength={260}
        onKeyDown={e=>{if(e.key==='Escape')type('')}} onChange={e=>type(e.target.value)}/>
      <button type="button" className="qds-action" onClick={addMaterial}><Icon name="attachment" size={15}/>导入攻略</button>
    </form>
    {!!query.trim()&&<div className="qds-trip-hits">
      <div className="qds-heading"><span role="status" className="qds-meta">{results.length?'本次旅行和地点库 · '+results.length+' 处':'本地未匹配，可换个词或去探索'}</span>
        <button type="button" className="qds-text" disabled={busy} onClick={explore}>去探索更多<Icon name="arrow-right" size={14}/></button>
      </div>
      {results.map(p=><div key={p.key}>
        <button type="button" className="qds-hit-info" onClick={()=>open(p)}>
          <PlaceCover place={p}/><span><b>{p.name}</b><small>{p.region} · {p.kind}</small></span>
        </button>
        {studio.favorites.includes(p.key)||places.some(a=>a.key===p.key)?
          <button type="button" className="qds-action" onClick={()=>arrange(placeItem(p),day)}>加入行程</button>:
          <button type="button" className="qds-action" onClick={()=>void save(p)}>加入想去</button>}
      </div>)}
    </div>}
  </section>;
}
