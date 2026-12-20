import {railSource,railLicence,railCredit} from '../../../src/data/maps/publicTrip';
import {desktopHost} from '../../../src/integration/desktop';
import {useEffect,useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import type {GoogleNotePoint} from '../../../src/data/noteMap';
import {mapStationName,nearestWalk,personalStops,pinMode,readPersonalPin,setPersonalPin,setStationPin,type StationRecord} from '../../../src/data/maps/personalPin';
import {setStudioPlan} from '../../../src/data/studioStore';
import {pointUrl,travelDay} from '../../../src/data/travelStudio';
import {message,useStudio} from './context';
import './personal-pin.css';

export function PersonalPin({point,day,close}:{point:GoogleNotePoint;day:number;close:()=>void}){
  const {note,notify}=useStudio();
  const [base]=useState(note);
  const [input,edit]=useState(point.personalPin?point.lat+', '+point.lon:'');
  const [saving,save]=useState(false),[warning,warn]=useState('');
  const plan=base.projectTripPlan;
  const items=personalStops(plan?.days[day]?.items||[],point);
  const rail=pinMode(items,point)==='rail';
  const query=rail?mapStationName(point.label,items):point.label;
  const [station,found]=useState<StationRecord|null>();
  useEffect(()=>{
    if(!rail)return;
    let active=true;
    const lookup=desktopHost()?.railStationPoint;
    found(undefined);
    if(lookup)void lookup(query).then(p=>{if(active)found(p?.label===query?{...p,label:point.label}:null)},()=>{if(active)found(null)});
    else found(null);
    return ()=>{active=false};
  },[rail,point.label,query]);
  const pair=rail?station:readPersonalPin(input);
  const near=pair&&nearestWalk(items,pair);
  const date=travelDay(plan?.schedule?.startDate,day);
  const submit=async(remove=false)=>{
    if(saving)return;
    save(true);warn('');
    try{
      await setStudioPlan(base,(plan,studio)=>station?setStationPin(plan,studio,day,point,station):
        setPersonalPin(plan,studio,day,point,remove?null:input));
      close();
      notify((remove?'已移除我的坐标':'已更新第 '+(day+1)+' 天的 '+items.length+' 项路线位置')+'，原时间和费用保留');
    }catch(e){warn(message(e))}finally{save(false)}
  };
  const title=rail?'核对换乘站':'我的坐标';
  return <ModalDialog aria-label={title} className="qds-modal qds-personal-pin" onDismiss={()=>{if(!saving)close()}} dismissOnBackdrop>
    <header><strong>{title}</strong><DialogCloseButton label="返回路线图" onClick={close}/></header>
    <form className="qds-dialog-scroll" id="qds-pin-form" onSubmit={e=>{e.preventDefault();if(pair)void submit()}}>
      <small>第 {day+1} 天　{date}</small><h3>{point.label}</h3>
      {rail?<div>
        {query!==point.label&&<small>按 {query} 查站区</small>}
        {station?<strong>{station.lines.join(' · ')}</strong>:<p role="status">{station===null?'没有匹配到唯一站区，请按站名查看地图。':'正在核对日本国土交通省铁路资料…'}</p>}
        <p>按站区定位。具体站台、检票口和换乘时间请查看运营方信息。</p>
        <small><a href={railSource} target="_blank" rel="noreferrer">{railCredit} ↗</a> · <a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a></small>
      </div>:<label>纬度，经度
        <input aria-label="纬度，经度" autoFocus value={input} onChange={e=>{edit(e.target.value);warn('')}} maxLength={70} placeholder="粘贴表格或地图中的两组小数"/>
      </label>}
      {pair?<div className="qds-pin-distance">
        <span>{near?'距'+near.label+'直线约 '+(near.km<1?Math.round(near.km*1000)+' 米':near.km.toFixed(1)+' 公里'):'核对这个点的实际位置'}</span>
        <a href={pointUrl({...point,lat:pair.lat,lon:pair.lon})} target="_blank" rel="noreferrer">地图预览 ↗</a>
      </div>:input&&<p role="alert">请用小数格式，纬度在前，经度在后。</p>}
      {near&&near.km>8&&<p role="alert">这段步行距离较长，请先核对经纬度和步行时间。</p>}
      <p>同步当天 {items.length} 项安排和导出地图。保留原时间和费用，步行距离请按实际道路复核。</p>
      <div className="qds-pin-items">{items.map(t=><div key={t.id}><time>{t.visitTime?.start}</time>{t.title}</div>)}</div>
      {warning&&<p role="alert">{warning}</p>}
    </form>
    <footer>{point.personalPin?<button type="button" className="qds-text" disabled={saving} onClick={()=>void submit(true)}>移除我的坐标</button>:
      <button type="button" className="qds-text" disabled={saving} onClick={close}>取消</button>}
      <button form="qds-pin-form" className="qr-primary-action" disabled={saving||!pair||!items.length} type="submit">{rail?'加入路线图':'保存坐标'}</button></footer>
  </ModalDialog>;
}
