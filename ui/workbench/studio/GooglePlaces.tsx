import {createContext,useContext,useLayoutEffect,useState,type ReactNode} from 'react';
import type {StudioProgress} from '../../../src/data/travelStudio';
import {useStudio} from './context';
import './google-places.css';

type View=NonNullable<StudioProgress['googlePlaces']>;
type Display={owner:string;request:string;view:View};
const Context=createContext<Display|undefined>(undefined);

// This is a display surface only. Neither the saved turn nor a background
// repository receives Places content, coordinates or a copy of these links.
export function LivePlaces({children}:{children:ReactNode}){
  const {note,studio,jobs}=useStudio();
  const [visible,setVisible]=useState<Display>();
  const latest=studio.kind==='travel'?studio.turns.at(-1):undefined;
  const job=jobs?.find(j=>j.id===latest?.id);
  const current=latest&&!latest.stopped&&!latest.dismissed&&!latest.error&&!job?.cancelled?latest.id:undefined;
  const owner=note.id;
  const view=job?.progress.googlePlaces;
  useLayoutEffect(()=>{
    if(current&&view)setVisible({owner,request:current,view});
    else setVisible(old=>old&&old.owner===owner&&old.request===current?old:undefined);
  },[owner,current,view]);
  const value=visible&&visible.owner===owner&&visible.request===current?visible:undefined;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

const messages={
  unconfigured:'在地图服务设置中配置支持 Places API (New) 的密钥后可查询。',
  disabled:'旅行检索尚未启用 Google Places。可在地图服务设置中开启。',
  denied:'无法获得地点查询授权，请检查自动加载和 Places API (New) 权限。',
  timeout:'地点查询超时。',limited:'已达到地点查询限额。',unavailable:'暂时无法查询地点。',
  empty:'在本次指定的地区和分类中未找到地点。',hit:''
};
export function GooglePlaces({request}:{request?:string}){
  const current=useContext(Context);
  if(!current||current.request!==request)return null;
  const {items,status,partial}=current.view;
  const paired=items.filter(v=>v.matched),fresh=items.filter(v=>!v.matched);
  const rows=(list:View['items'])=>list.map(item=><div className="qds-google-place" key={item.url}>
    <a href={item.url} target="_blank" rel="noopener noreferrer">
      <strong>{item.label}</strong>
      {item.details&&<span>{item.details}</span>}
      {item.address&&<span>{item.address}</span>}
    </a>
    {!!item.hours?.length&&<details>
      <summary>每周营业时间</summary>
      {item.hours.map((time,i)=><span key={i}>{time}</span>)}
    </details>}
    {item.attributions.map(({provider,href},i)=>href?
      <a key={i} className="qds-meta" href={href} target="_blank" rel="noopener noreferrer">{provider}</a>:
      <small key={i}>{provider}</small>)}
  </div>);
  return <section className="qds-google-places" aria-label="Google Maps">
    <header><strong lang="en" translate="no">Google Maps</strong>
      {items.length>0&&<span className="qds-meta">在地图中查看</span>}
    </header>
    {rows(fresh)}
    {!!paired.length&&<details><summary>已在上方列出 · {paired.length} 处</summary>{rows(paired)}</details>}
    {(partial||status!=='hit')&&<p className="qds-meta" role="status">{messages[partial??status]}</p>}
  </section>;
}
