import { useId, type KeyboardEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';

export type TripView = 'itinerary' | 'ideas' | 'calendar';
const tabs = [
  {id:'itinerary',text:'行程',name:'行程（旅行攻略）'},
  {id:'ideas',text:'待安排',name:'待安排'},
  {id:'calendar',text:'日历',name:'日历'},
] as const;

interface Props {
  title:string; days:number; stops:number; ideas:number; view:TripView; mapOpen:boolean; busy:boolean;
  panelId:string; onClose:()=>void; onBack:()=>void; onCollect:()=>void; onRename:()=>void;
  onView:(view:TripView)=>void; onMap:()=>void;
}

export function TripMapIcon(){
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m2.5 5.5 6-2.5 7 2.5 6-2.5v15l-6 2.5-7-2.5-6 2.5zM8.5 3v15m7-12.5v15"/></svg>;
}

export function TripHeader({title,days,stops,ideas,view,mapOpen,busy,panelId,onClose,onBack,onCollect,onRename,onView,onMap}:Props){
  const id=useId();
  function keyboard(event:KeyboardEvent<HTMLButtonElement>,index:number){
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length].id;
    onView(next);
    document.getElementById(id+next)?.focus({preventScroll:true});
  }
  return <>
    <div className="qtrip-topbar">
      <button data-qd-dismiss type="button" className="qtrip-plain-icon" onClick={onClose} aria-label="关闭收藏抽屉" title="关闭收藏抽屉"><Icon name="close" size={20}/></button>
      <button type="button" className="qtrip-plain-icon" onClick={onBack} aria-label="返回项目收藏" title="返回项目收藏"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5v14m5-7h13m-7-6-6 6 6 6"/></svg></button>
      <div className="qtrip-top-actions">
        <button type="button" className="qtrip-sub" onClick={onCollect} disabled={busy}><Icon name="bookmark" size={15}/>从收藏添加</button>
        <button type="button" className="qtrip-round" onClick={onRename} disabled={busy} aria-label="修改攻略名称" title="修改攻略名称"><Icon name="pencil" size={15}/></button>
      </div>
    </div>
    <div className="qtrip-hero">
      <h2>{title}</h2>
      <div className="qtrip-facts" aria-label="行程概览">
        <span>{days} 天</span><span>{stops} 项行程</span>{ideas>0&&<span>{ideas} 项待安排</span>}
      </div>
    </div>
    <div className="qtrip-sections"><div className="qtrip-tablist" role="tablist" aria-label="旅行攻略视图" data-segment-motion="off">
      {tabs.map((tab,index)=><button type="button" key={tab.id} id={id+tab.id} role="tab" aria-label={tab.name}
        aria-controls={panelId} aria-selected={view===tab.id} tabIndex={view===tab.id?0:-1}
        onClick={()=>onView(tab.id)} onKeyDown={ev=>keyboard(ev,index)}>{tab.text}</button>)}
    </div><button type="button" className="qtrip-round" aria-label="地图" aria-pressed={mapOpen} disabled={busy} title={mapOpen?'收起地图':'查看行程地图'} onClick={onMap}>
      <TripMapIcon/>
    </button></div>
  </>;
}
