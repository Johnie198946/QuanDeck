import { createPortal } from 'react-dom';
import { useId, type KeyboardEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';

export type TripView = 'itinerary' | 'ideas' | 'calendar';
const tabs = [
  {id:'itinerary',text:'每日行程',icon:'list-numbers'},
  {id:'ideas',text:'想去',icon:'bookmark'},
  {id:'calendar',text:'日历',icon:'calendar'},
] as const;

interface Props {
  showOverview:boolean; title:string; showTitle:boolean; days?:number; stops:number; ideas:number; view:TripView; mapOpen:boolean; busy:boolean;
  mapButtonHost?:HTMLElement|null; panelId:string; onClose?:()=>void; onBack?:()=>void; onCollect:()=>void; onRename:()=>void;
  onView:(view:TripView)=>void; onMap:()=>void;
}

export function TripMapIcon(){
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m2.5 5.5 6-2.5 7 2.5 6-2.5v15l-6 2.5-7-2.5-6 2.5zM8.5 3v15m7-12.5v15"/></svg>;
}

export function TripHeader({showOverview,title,showTitle,days,stops,ideas,view,mapOpen,busy,panelId,mapButtonHost,onClose,onBack,onCollect,onRename,onView,onMap}:Props){
  const id=useId();
  function keyboard(event:KeyboardEvent<HTMLButtonElement>,index:number){
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length].id;
    onView(next);
    document.getElementById(id+next)?.focus({preventScroll:true});
  }
  const mapButton=<button type="button" className="qtrip-round qd-header-end" aria-label="地图" aria-pressed={mapOpen} disabled={busy} title={mapOpen?'收起地图':'查看行程地图'} onClick={onMap}>
      <TripMapIcon/>
    </button>;
  return <>
    {showOverview && <>
    <div className="qtrip-topbar">
      {onClose && <button data-qd-dismiss type="button" className="qtrip-plain-icon" onClick={onClose} aria-label="关闭收藏抽屉" title="关闭收藏抽屉"><Icon name="close" size={20}/></button>}
      {onBack && <button type="button" className="qtrip-plain-icon" onClick={onBack} aria-label="返回项目收藏" title="返回项目收藏"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5v14m5-7h13m-7-6-6 6 6 6"/></svg></button>}
      <div className="qtrip-top-actions">
        <button type="button" className="qtrip-sub" onClick={onCollect} disabled={busy}><Icon name="bookmark" size={15}/>从收藏添加</button>
        <button type="button" className="qtrip-round" onClick={onRename} disabled={busy} aria-label="修改攻略名称" title="修改攻略名称"><Icon name="pencil" size={15}/></button>
      </div>
    </div>
    <div className="qtrip-hero" data-compact={!showTitle || undefined}>
      {showTitle && <h2>{title}</h2>}
      <div className="qtrip-facts" aria-label="行程概览">
        <span>{days===undefined?'天数未定':days+' 天'}</span><span>{stops} 项行程</span>{ideas>0&&<span>{ideas} 项待安排</span>}
      </div>
    </div>
    </>}
    <div className="qtrip-sections qd-centered-header"><div className="qtrip-tablist qd-header-controls qd-header-center" role="tablist" aria-label="旅行攻略视图" data-segment-motion="off">
      {tabs.map((tab,index)=><button type="button" key={tab.id} id={id+tab.id} role="tab" aria-label={tab.text}
        disabled={busy} aria-controls={panelId} aria-selected={view===tab.id} tabIndex={view===tab.id?0:-1}
        onClick={()=>onView(tab.id)} onKeyDown={ev=>keyboard(ev,index)}><Icon name={tab.icon} size={15}/>{tab.text}</button>)}
    </div>{mapButtonHost===undefined ? mapButton : mapButtonHost && createPortal(mapButton,mapButtonHost)}</div>
  </>;
}
