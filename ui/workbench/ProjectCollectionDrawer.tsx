import { LoadingState } from '../../src/components/ui/LoadingState';
import {ProjectChoices} from '../../src/components/projects/ProjectChoices';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import {useEffect,useId,useMemo,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {CollectionTextPreview} from './CollectionTextPreview';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {chatHistory} from './projectChatStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {getProjectSpaceCollection} from './projectSpaceCollectionData';
import {ProjectSpaceCollection} from './ProjectSpaceCollection';
import {CollectionCalendar} from './CollectionCalendar';
import {TripPlanner} from './TripPlanner';
import type {TripImage,TripSource} from '../../src/data/tripPlan';
import type {Snapshot} from '../../src/data/types';

export interface CollectedReply {id:string;title:string;text:string;at:string; savedName?:string;images?:TripImage[]}
const tabs=[{id:'content',title:'内容'},{id:'chats',title:'对话'},{id:'travel',title:'旅行攻略'},{id:'calendar',title:'日历'}] as const;

export function ProjectCollectionDrawer({snapshot,entry,onClose,onRemove,initialView,pendingTripSource,onTravelViewChange}:{
  snapshot:Snapshot; entry:CollectedReply|null; onClose:()=>void; onRemove?:()=>Promise<void>; initialView?:'travel'; pendingTripSource?:TripSource; onTravelViewChange?:(active:boolean)=>void
}){
  const {library,ready,error:libraryError}=useKnowledgeLibrary();
  const savedChats=useMemo(()=>getProjectSpaceCollection(library,snapshot.project.id).filter(row=>row.source==='chat'),[library,snapshot.project.id]);
  const history=chatHistory(library.notes.find(n=>n.id===analysisNoteId(snapshot.project.id)));
  const [openChat,setOpenChat]=useState<string>();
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
  return <section className="qpa-collection qcl-drawer" aria-label={tab==='travel'?'旅行攻略':undefined} aria-labelledby={tab==='travel'?undefined:id}
    onKeyDown={event=>{if(event.key==='Escape' && !(event.target instanceof Element && event.target.closest('dialog[open]'))){event.stopPropagation();onClose();}}}>
    {tab==='travel'?<TripPlanner key={snapshot.project.id} snapshot={snapshot} pendingSource={pendingTripSource} entry={entry} onClose={onClose} onBack={()=>setTab('content')}/>:<>
    <header>
      <div className="qpa-collection-heading">
        <div className="qpa-collection-controls">
          <button data-qd-dismiss type="button" aria-label="关闭收藏抽屉" title="关闭收藏抽屉" onClick={onClose}><Icon name="close" size={20}/></button>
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
      <ProjectChoices snapshot={snapshot} library={library}/>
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
    {removing&&createPortal(<ConfirmDialog className="qcl-confirm" destructive title="移除收藏？" subject={entry?.title}
      text="该内容会从项目收藏移除，原始消息仍可在对话中查看。"
      confirmLabel="移除" busy={busy} error={error} onClose={()=>setRemoving(false)} onConfirm={()=>void remove()}/>,document.body)}
    <div className="qpa-collection-pane" tabIndex={0} id={id+'-panel'} role="tabpanel" aria-labelledby={id+'-'+tab}>
      {tab==='chats'?<section className="qcl-saved-chats"><h3>收藏的对话 <small>{savedChats.length}</small></h3>
        {libraryError?<p role="alert">{libraryError}</p>:!ready?<LoadingState>正在读取收藏</LoadingState>:savedChats.length?savedChats.map(row=>{
          const question=history.find(turn=>turn.id===row.sourceId)?.question;
          return <article key={row.id}><button type="button" aria-expanded={openChat===row.id} onClick={()=>setOpenChat(openChat===row.id?undefined:row.id)}>
            <Icon name="message" size={16}/><span><strong>{row.title}</strong><small>{snapshot.project.name} · {new Date(row.at).toLocaleDateString('zh-CN')}</small></span><Icon name="chevron-right" size={14}/></button>
            {openChat===row.id&&<div>{question && <blockquote>{question}</blockquote>}<CollectionTextPreview text={row.text} title={row.title}/></div>}</article>;
        }):<p>还没有收藏的对话。</p>}</section>:tab==='calendar'?<CollectionCalendar snapshot={snapshot} initialAt={entry?.at}/>:
        entry?<article className="qpa-collection-content"><CollectionTextPreview text={entry.text} title={entry.title}/></article>:
        <div className="qcl-drawer-collection"><ProjectSpaceCollection snapshot={snapshot}/></div>}
    </div></>}
  </section>;
}
