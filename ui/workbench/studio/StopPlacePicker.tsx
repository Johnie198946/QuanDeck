import {useMemo,useState} from 'react';
import {PlaceCover} from './Pictures';
import {pickerPlace} from '../../../src/data/maps/tripDestinations';
import {tripBrief} from '../../../src/data/tripBrief';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {atlasPlace} from '../../../src/data/tripCatalog';
import {tripSearchArea} from '../../../src/data/tripPlaceScope';
import {selectedPlace} from '../../../src/data/tripEdits';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {ReadingPlaceSearch} from '../ReadingPlaceSearch';
import {message,useStudio} from './context';
import {hasSecret} from '../../../src/data/chat/privacy';

type PickerProps={
  initial?:string;label?:string;searchOnOpen?:boolean;activity?:boolean;
  onName?:(value:string)=>void;
  onChoose:(place:StudioPlace)=>void;
  onText?:(text:string)=>void;
};

// Both the itinerary and a collected excerpt use the same online results,
// official map lookup, keyboard navigation and stale-response guard.
export function StopPlacePicker({initial='',onChoose,onName,onText,label,searchOnOpen=false,activity=false}:PickerProps){
  const {places,studio,plan}=useStudio();
  const [seed]=useState(initial);
  const [query,change]=useState(seed),[error,warn]=useState('');
  const points=useMemo<ReadingPlace[]>(()=>places.map(pickerPlace),[places]);
  const area=tripBrief(studio,plan).destination?.trim()||tripSearchArea(studio);
  const region=area.length<=40&&!hasSecret(area)&&/^[\p{L}\p{M}·\s-]+$/u.test(area)?area:'';
  const scheduled=new Set(plan?.days.flatMap(d=>d.items.map(t=>t.journey?.placeKey)));
  const saved=places.filter(p=>studio.favorites.includes(p.key));
  const quick=(saved.length?saved:places).slice().sort((a,b)=>Number(scheduled.has(a.key))-Number(scheduled.has(b.key))).slice(0,4);
  return <div className="qds-stop-search">
    <ReadingPlaceSearch picker textOnly={activity} placesOnly={!onText} places={points} initialQuery={seed} region={region}
      inputLabel={label} placeholder={onText?'活动名称、地点或地图链接':undefined} openInitially={searchOnOpen} onDirty={(_,value)=>{change(value);onName?.(value);warn('')}}
      onChoose={(point,text,origin,row)=>{
        if(origin==='manual'){onText?.(text);return}
        const local=points.indexOf(point);
        const hit=origin==='atlas'&&row&&atlasPlace(row,places);
        try{onChoose(local>=0?places[local]:hit||selectedPlace(point,region,places,origin))}
        catch(e){warn(message(e))}
      }}/>
    {error&&<div role="alert" className="qds-risk">{error}</div>}
    {!query.trim()&&quick.length>0&&<div className="qds-stop-recent">
      <span>{saved.length?'想去':'本次旅行'}</span>
      {quick.map(p=><button type="button" key={p.key} className="qds-stop-choice" aria-label={'选择'+p.name} onClick={()=>onChoose(p)}
        title={[p.name,p.profile.address||p.region].filter(Boolean).join(' · ')}><PlaceCover place={p} placeArt/><span>{p.name}</span></button>)}
    </div>}
  </div>;
}
