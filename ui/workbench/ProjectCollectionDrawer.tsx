import { createPortal } from 'react-dom';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import {useEffect,useId,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {ResultContent} from '../../src/components/results/ResultDocument';
import {CollectionCalendar} from './CollectionCalendar';
import {TripPlanner} from './TripPlanner';
import type {TripImage,TripSource} from '../../src/data/tripPlan';
import type {Snapshot} from '../../src/data/types';

export interface CollectedReply {id:string;title:string;text:string;at:string; savedName?:string;images?:TripImage[]}
const tabs=[{id:'content',title:'内容'},{id:'travel',title:'旅行攻略'},{id:'calendar',title:'日历'}] as const;

export function ProjectCollectionDrawer({snapshot,entry,onClose,onRemove,initialView,pendingTripSource,onTravelViewChange}:{
  snapshot:Snapshot; entry:CollectedReply|null; onClose:()=>void; onRemove?:()=>Promise<void>; initialView?:'travel'; pendingTripSource?:TripSource; onTravelViewChange?:(active:boolean)=>void
}){
  const [tab,setTab]=useState<typeof tabs[number]['id']>(initialView??'content');
  useEffect(()=>{if(pendingTripSource)setTab('travel');},[pendingTripSource]);
  useEffect(()=>{onTravelViewChange?.(tab==='travel');},[tab,onTravelViewChange]);
  const [error,setError]=useState('');
  const [removing,setRemoving]=useState(false),[busy,setBusy]=useState(false);
  async function remove(){
    if(!onRemove||busy)return;
    setBusy(true);setError('');
    try{await onRemove();setRemoving(false);}
    catch{setError('未能移除收藏，请重试。');}
    finally{setBusy(false);}
  }
  const id=useId();
  return <section className="qpa-collection" aria-label={tab==='travel'?'旅行攻略':undefined} aria-labelledby={tab==='travel'?undefined:id}
    onKeyDown={event=>{if(event.key==='Escape' && !(event.target instanceof Element && event.target.closest('dialog[open]'))){event.stopPropagation();onClose();}}}>
    {tab==='travel'?<TripPlanner key={snapshot.project.id} snapshot={snapshot} pendingSource={pendingTripSource} entry={entry} onClose={onClose} onBack={()=>setTab('content')}/>:<>
    <header>
      <div className="qpa-collection-heading">
        <div className="qpa-collection-controls">
          <button type="button" aria-label="关闭收藏抽屉" title="关闭收藏抽屉" onClick={onClose}><Icon name="close" size={20}/></button>
          {onRemove && <button type="button" aria-label="移除此收藏" title="移除此收藏"
            onClick={()=>{setError('');setRemoving(true);}}><Icon name="trash" size={16}/></button>}
        </div>
        <div className="qpa-collection-title">
          <h2 id={id}>{entry?.title ?? snapshot.project.name}</h2>
          <p><Icon name="folder" size={13}/>{entry && entry.title!==snapshot.project.name ? snapshot.project.name : '项目收藏'}
            {entry && Number.isFinite(Date.parse(entry.at)) && <time dateTime={entry.at}>{new Date(entry.at).toLocaleDateString('zh-CN',{month:'short',day:'numeric',timeZone:snapshot.project.timeZone})}</time>}
          </p>
        </div>
      </div>
      <div className="qpa-collection-tabs qpa-collection-header-tabs" role="tablist" aria-label="收藏视图">
        {tabs.map(({id:key,title},index)=><button type="button" key={key} id={id+'-'+key} role="tab"
          aria-selected={tab===key} aria-controls={id+'-panel'} tabIndex={tab===key?0:-1} onClick={()=>setTab(key)}
          onKeyDown={event=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
            event.preventDefault();
            const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length].id;
            setTab(next);
            document.getElementById(id+'-'+next)?.focus();
          }}>{title}</button>)}
      </div>
    </header>
    {removing&&createPortal(<ConfirmDialog destructive title="移除收藏？" subject={entry?.title}
      text="该内容会从项目收藏移除，原始消息仍可在对话中查看。"
      confirmLabel="移除" busy={busy} error={error} onClose={()=>setRemoving(false)} onConfirm={()=>void remove()}/>,document.body)}
    <div className="qpa-collection-pane" tabIndex={0} id={id+'-panel'} role="tabpanel" aria-labelledby={id+'-'+tab}>
      {tab==='calendar'?<CollectionCalendar snapshot={snapshot} initialAt={entry?.at}/>:
        entry?<article className="qpa-collection-content"><ResultContent text={entry.text}/></article>:
        <div className="qpa-collection-empty"><Icon name="bookmark" size={23}/><p>暂无收藏内容</p></div>}
    </div></>}
  </section>;
}
