import {useEffect,useRef,useState} from 'react';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {lookupTripPlaces,type VisitCard} from '../../../src/data/tripAtlas';
import {compareDiningPage,diningPage,visitRequest} from '../../../src/data/tripVisits';
import {useOnline} from '../../../src/components/layout/useOnline';
import {desktopHost} from '../../../src/integration/desktop';
import {useStudio} from './context';

export function usePlannedPlace(place:StudioPlace,enabled=true){
  const {note,studio,plan,jobs}=useStudio();
  const online=useOnline();
  const request=enabled&&!jobs?.some(j=>j.id===place.turn&&j.cancelled)&&visitRequest(place,studio,plan,online);
  const key=request?JSON.stringify([note.id,place.turn,place.key,request]):'';
  const [shown,show]=useState<{key:string;value?:VisitCard}>();
  useEffect(()=>{
    if(!request)return;
    let active=true;
    void lookupTripPlaces(request,desktopHost()?.travelPlaces).then(reply=>{
      if(active)show({key,value:reply.supplement});
    });
    return ()=>{active=false};
  },[key]);
  return key&&shown?.key===key?shown.value:undefined;
}

export function VisitIntro({intro}:Pick<VisitCard,'intro'>){
  if(!intro)return null;
  return <>
    <h3>关于这里</h3>
    <p>{intro.text}</p>
    <div className="qds-atlas-guide-refs">
      <a href={intro.source} target="_blank" rel="noreferrer">{intro.credit} ↗</a>
      {intro.license&&<a href={intro.license} target="_blank" rel="noreferrer">{intro.adapted?'中文改写':'摘录'} · CC BY-SA 4.0 ↗</a>}
    </div>
  </>;
}

export function DiningEvidence({place,entry}:{place:StudioPlace;entry?:VisitCard['dining']}){
  const [raw,set]=useState(''),[status,report]=useState(''),[busy,wait]=useState(false);
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++},[]);
  const read=desktopHost()?.readTripGuide;
  async function check(){
    if(!read||busy)return;
    const url=diningPage(raw);
    if(!url){report('请使用不含登录信息的公开 HTTPS 链接。');return}
    const current=++generation.current;
    wait(true);report('');
    try{
      const page=await read(url,'place');
      if(current===generation.current)report(compareDiningPage(place,page,entry));
    }catch{
      if(current===generation.current)report('暂时读不到该页面，请打开原页核对。');
    }finally{if(current===generation.current)wait(false)}
  }
  if(!entry&&!read)return null;
  return <section aria-label="门店与菜单">
    {entry&&<>
      <h3>门店与菜单</h3>
      <p>{entry.description}</p>
      <div className="qds-atlas-guide-refs">
        <a href={entry.site} target="_blank" rel="noreferrer">{entry.branch} · 官网 ↗</a>
        {entry.menu!==entry.site&&<a href={entry.menu} target="_blank" rel="noreferrer">{entry.scope==='shared'?'品牌菜单':'门店菜单'} ↗</a>}
        <span>{entry.checked} 核对 · 当日供应以门店为准</span>
      </div>
    </>}
    {read&&<details className="qds-sources">
      <summary>核对门店官网或菜单</summary>
      <form className="qds-dining-check" onSubmit={e=>{e.preventDefault();void check()}}>
        <input type="url" aria-label="门店官网或菜单链接" placeholder="粘贴门店的公开 HTTPS 链接" value={raw}
          maxLength={2048} autoComplete="off" required onChange={e=>{set(e.target.value);report('');wait(false);generation.current++}}/>
        <button type="submit" className="qds-action" disabled={busy}>{busy?'读取中…':'核对'}</button>
      </form>
      <p className="qds-meta" role="status">{status||'只读取这个页面，对照店名、地址和菜单。结果不写入行程。'}</p>
    </details>}
  </section>;
}
