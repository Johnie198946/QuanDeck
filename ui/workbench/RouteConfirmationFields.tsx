import {useState} from 'react';
import {atlasModeNames,atlasStopForName,type AtlasMode,type AtlasRouteInput,type AtlasStop} from '../../src/data/maps/confirmedRoute';
import './route-confirmation.css';

function blankStop():AtlasStop{return {id:crypto.randomUUID(),label:''};}
function connect(route:AtlasRouteInput,stops:AtlasStop[]):AtlasRouteInput {
  return {...route,stops,legs:stops.slice(1).map((stop,i)=>{
    const old=route.legs.find(leg=>leg.from===stops[i].id && leg.to===stop.id);
    return old??{from:stops[i].id,to:stop.id,mode:'walking'};
  })};
}
export function RouteConfirmationFields({route,title,onChange}:{route?:AtlasRouteInput;title:string;onChange:(value:AtlasRouteInput)=>void}) {
  const [editing,setEditing]=useState(false);
  if(!route)return <button type="button" className="qtrip-sub" onClick={()=>{
    onChange(connect({title,stops:[],legs:[]},[blankStop(),blankStop()]));setEditing(true);
  }}>添加路线</button>;
  return <section className="qatlas-confirm-fields" aria-label="确认路线">
    <header><strong>路线</strong><button type="button" className="qtrip-link" onClick={()=>setEditing(!editing)}>{editing?'收起':'调整途经点与交通'}</button></header>
    <ol>{route.stops.map((stop,i)=>{
      const leg=route.legs[i-1];
      const changeStop=(patch:AtlasStop)=>onChange({...route,stops:route.stops.map((p,index)=>index===i?patch:p)});
      return <li key={stop.id}>
        {leg && (editing?<div className="qatlas-edit-service"><select aria-label={'第 '+i+' 段交通'} value={leg.mode} onChange={e=>{
          const mode=e.target.value as AtlasMode;
          onChange({...route,legs:route.legs.map((l,j)=>j===i-1?{...l,mode,label:atlasModeNames[mode],alternatives:undefined}:l)});
        }}>{Object.entries(atlasModeNames).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select>
          <input aria-label={'第 '+i+' 段线路名称'} value={leg.label??''} placeholder="线路或承运人" onChange={e=>onChange({...route,legs:route.legs.map((l,j)=>j===i-1?{...l,label:e.target.value}:l)})}/></div>
        :<small>{[leg,...leg.alternatives??[]].map(s=>s.label||atlasModeNames[s.mode]).join(' / ')}{leg.minutes?' · '+leg.minutes+' 分钟':''}</small>)}
        {editing?<div className="qatlas-edit-stop"><input required aria-label={'第 '+(i+1)+' 个地点'} value={stop.label} onChange={e=>changeStop(atlasStopForName(e.target.value,stop.id))}/>
          <input aria-label={'第 '+(i+1)+' 个地点特色'} value={stop.landmark??''} placeholder="地标或季节特色" onChange={e=>changeStop({...stop,landmark:e.target.value})}/>
          {route.stops.length>2&&<button type="button" className="qtrip-link" onClick={()=>onChange(connect(route,route.stops.filter(p=>p!==stop)))}>移除</button>}
        </div>:<span>{stop.label}</span>}
      </li>;
    })}</ol>
    {editing&&<button type="button" className="qtrip-sub" onClick={()=>onChange(connect(route,[...route.stops,blankStop()]))}>添加途经点</button>}
  </section>;
}
