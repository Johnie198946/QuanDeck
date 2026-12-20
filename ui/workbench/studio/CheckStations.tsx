import {useEffect,useMemo,useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {InlineAiStatus} from '../../../src/components/ui/ai/InlineAiStatus';
import {desktopHost} from '../../../src/integration/desktop';
import {applyStations,uncheckedStations} from '../../../src/data/maps/uncheckedStations';
import {railCredit,railLicence,railSource} from '../../../src/data/maps/publicTrip';
import {mapStationName,personalStops,type StationRecord} from '../../../src/data/maps/personalPin';
import {planResult,pointUrl} from '../../../src/data/travelStudio';
import {setStudioPlan} from '../../../src/data/studioStore';
import {message,useStudio} from './context';

export function japanRail(studio:Parameters<typeof planResult>[0]){
  const result=planResult(studio);
  return !!result&&(/日本/.test(result.shape.area)||result.shape.sources.some(r=>/\.jp\//.test(r[2])));
}

export function CheckStations(){
  const {note,studio,plan}=useStudio();
  const [open,show]=useState(false);
  const pending=useMemo(()=>plan&&uncheckedStations(plan),[plan]);
  if(!pending?.size||!desktopHost()?.railStationPoint||!japanRail(studio))return null;
  return <>
    <button type="button" aria-haspopup="dialog" className="qds-btn qds-check-rail" onClick={()=>show(true)}>
      <Icon name="map-pin" size={15}/>核对车站</button>
    {open&&<StationDialog key={note.id} close={()=>show(false)} pending={pending}/>}
  </>;
}

function StationDialog({close,pending}:{close:()=>void;pending:ReturnType<typeof uncheckedStations>}){
  const {note,notify}=useStudio();
  const [start]=useState(()=>({note,stations:[...pending].slice(0,32).map(([label,days])=>{
    const items=[...days].flatMap(([i,p])=>personalStops(note.projectTripPlan!.days[i].items,p));
    return [label,days,mapStationName(label,items)] as const;
  })}));
  const [records,update]=useState<(StationRecord|null)[]>([]);
  const [omit,skip]=useState<string[]>([]);
  const [saving,save]=useState(false),[error,warn]=useState('');
  const chosen=records.filter((r):r is StationRecord=>!!r&&!omit.includes(r.label));
  const loading=records.length<start.stations.length;
  useEffect(()=>{
    let live=true;
    const run=async()=>{
      const lookup=desktopHost()?.railStationPoint;
      for(const [label,,query] of start.stations){
        if(!live)return;
        const hit=await lookup?.(query).catch(()=>null);
        if(live)update(rows=>[...rows,hit?.label===query?{...hit,label}:null]);
      }
    };
    void run();
    return ()=>{live=false};
  },[start]);
  const submit=async()=>{
    if(!chosen.length||loading||saving)return;
    save(true);
    try{
      await setStudioPlan(start.note,(plan,s)=>applyStations(plan,s,chosen));
      close();
      notify('已在行程和手册中补齐 '+chosen.length+' 个车站的位置，时间和费用不变。');
    }catch(e){warn(message(e))}finally{save(false)}
  };
  return <ModalDialog aria-label="核对全程车站" className="qds-modal qds-personal-pin" onDismiss={()=>{if(!saving)close()}} dismissOnBackdrop>
    <header><strong>核对全程车站</strong><DialogCloseButton label="返回地图" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      <p>按站区标在地图上。只补缺失的位置，保留原时间、车次和费用。</p>
      {loading&&<InlineAiStatus state="researching" label={'正在查铁路资料 · '+records.length+' / '+start.stations.length}/>}
      <div className="qds-pin-items">{start.stations.map(([label,days,query],i)=>{
        const hit=records[i];
        return <div key={label} className="qds-station-row">
          <label><input type="checkbox" disabled={!hit||saving} checked={!!hit&&!omit.includes(label)}
            onChange={e=>skip(e.target.checked?omit.filter(t=>t!==label):[...omit,label])}/>
            <span><strong>{label}</strong>{query!==label&&<small>按 {query} 查站区</small>}<small>第 {[...days.keys()].map(d=>d+1).join('、')} 天</small>
              <small>{hit?hit.lines.join(' · '):hit===null?'无法确定唯一站区，暂不标注':'查找中…'}</small></span></label>
          {hit&&<a href={pointUrl({...hit,openSource:railSource})} target="_blank" rel="noreferrer" aria-label={'在地图查看'+label}>地图 ↗</a>}
        </div>;
      })}</div>
      <small><a href={railSource} target="_blank" rel="noreferrer">{railCredit} ↗</a> · <a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a></small>
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer><button type="button" className="qds-text" disabled={saving} onClick={close}>取消</button>
      <button type="button" className="qr-primary-action" disabled={!chosen.length||loading||saving} onClick={()=>void submit()}>
        {chosen.length?'标到地图 · '+chosen.length+' 站':'标到地图'}</button></footer>
  </ModalDialog>;
}
