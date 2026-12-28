import {useState} from 'react';
import {atlasModeNames,atlasStopForName,type AtlasMode,type AtlasRouteInput,type AtlasStop} from '../../src/data/maps/confirmedRoute';
import {editService,reconnect,routeStop} from '../../src/data/maps/routeEditing';
import type {ReadingPlace} from '../../src/data/maps/readingPlace';
import {PlaceThumb,ReadingPlaceSearch} from './ReadingPlaceSearch';
import {directPlace} from './placeSuggestions';
import {Icon} from '../../src/components/ui/Icon';
import './route-confirmation.css';

function blankStop():AtlasStop{return {id:crypto.randomUUID(),label:''};}
export function RouteConfirmationFields({route,title,places,onChange}:{route?:AtlasRouteInput;title:string;places:ReadingPlace[];onChange:(value:AtlasRouteInput)=>void}) {
  const [editing,setEditing]=useState(false);
  if(!route)return <button type="button" className="qtrip-sub" onClick={()=>{
    onChange(reconnect({title,stops:[],legs:[]},[blankStop(),blankStop()]));setEditing(true);
  }}>添加路线</button>;
  const {stops}=route;
  const update=(next:AtlasStop[])=>onChange(reconnect(route,next));
  function move(i:number,j:number){
    const next=stops.slice();
    [next[i],next[j]]=[next[j],next[i]];
    update(next);
  }
  return <section className="qatlas-confirm-fields" aria-label="确认路线">
    <header><strong>路线</strong><button type="button" className="qtrip-link" aria-expanded={editing} onClick={()=>setEditing(!editing)}>{editing?'收起':'调整途经点与交通'}</button></header>
    <ol>{stops.map((stop,i)=>{
      const leg=route.legs[i-1],name='第 '+(i+1)+' 个地点';
      const changeStop=(patch:AtlasStop)=>update(stops.map((p,index)=>index===i?patch:p));
      return <li key={stop.id}>
        {leg && (editing?<div className="qatlas-edit-service"><select aria-label={'第 '+i+' 段交通'} value={leg.mode} onChange={e=>{
          const mode=e.target.value as AtlasMode;
          onChange(editService(route,i-1,{mode,label:atlasModeNames[mode]}));
        }}>{Object.entries(atlasModeNames).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select>
          <input aria-label={'第 '+i+' 段线路名称'} value={leg.label??''} placeholder="线路或承运人" onChange={e=>onChange(editService(route,i-1,{mode:leg.mode,label:e.target.value}))}/></div>
        :<small>{[leg,...leg.alternatives??[]].map(s=>s.label||atlasModeNames[s.mode]).join(' / ')}{leg.minutes?' · '+leg.minutes+' 分钟':''}</small>)}
        <div className="qatlas-place">
          {stop.label?<PlaceThumb place={stop}/>:<span className="qatlas-point-index">{i+1}</span>}
          {editing?<ReadingPlaceSearch route places={places} inputLabel={name} placeholder={i===0?'起点':i===stops.length-1?'终点':'途经点'}
            initialQuery={stop.label} autoFocus={false} onChoose={(p,_,origin)=>changeStop(routeStop(p,stop.id,origin==='direct'))}
            onDirty={(_,text)=>{
              const {choice,error}=directPlace(text);
              changeStop(choice?routeStop(choice.place,stop.id,true):atlasStopForName(error?'':text,stop.id));
            }}/>:<strong>{stop.label}</strong>}
        </div>
        {editing&&<div className="qatlas-edit-stop">
          <input aria-label={name+'特色'} value={stop.landmark??''} placeholder="地标或季节特色" onChange={e=>changeStop({...stop,landmark:e.target.value})}/>
          <button type="button" disabled={!i} aria-label={'上移'+name} onClick={()=>move(i,i-1)}>↑</button>
          <button type="button" disabled={i===stops.length-1} aria-label={'下移'+name} onClick={()=>move(i,i+1)}>↓</button>
          {stops.length>2&&<button type="button" aria-label={'移除'+name} onClick={()=>update(stops.filter(p=>p!==stop))}><Icon name="close" size={14}/></button>}
        </div>}
      </li>;
    })}</ol>
    {editing&&<button type="button" className="qtrip-sub" onClick={()=>update([...stops.slice(0,-1),blankStop(),stops[stops.length-1]])}><Icon name="plus" size={14}/>添加途经点</button>}
  </section>;
}
