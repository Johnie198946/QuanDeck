import {useCallback,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {ReceiptNote} from '../../../src/components/results/receiptMarkdownSections';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {TripItem} from '../../../src/data/tripPlan';
import {planResult,studioPlaces,type StudioMode,type StudioPlace} from '../../../src/data/travelStudio';
import {submitStudio,watchStudio,studioJob,undoDraft,canSync} from '../../../src/data/studioStore';
import {StudioContext,tabs,type Tab,message} from './context';
import {Explore,Inspiration,PlaceSheet} from './Explore';
import {Journey,Calendar,Transit} from './Journey';
import {StudioChat} from './StudioChat';
import {PlanEditor} from './PlanEditor';
import {Document,Sources,ExportDocument,TextEditor} from './Document';
import './studio.css';

const glyph:Record<Tab,IconName>={body:'box',traffic:'train',guide:'bookmark',schedule:'list-bullets',explore:'map-pin',
  saved:'star',calendar:'calendar',map:'map',inspire:'picture',sources:'link'};
const full:Tab[]=['body','guide','explore','saved','schedule','map','calendar','traffic','inspire','sources'];
const plain:Tab[]=['body','sources'];
type Tools={note:KnowledgeNote;back:()=>void;editor:()=>void};

export function StudioWorkspace({note,back,editor}:Tools){
  const studio=note.studio!,plan=note.projectTripPlan;
  const travel=studio.kind==='travel',result=planResult(studio);
  const {toast}=useWorkdeck();
  const job=useSyncExternalStore(watchStudio,()=>studioJob(note.id));
  const [tab,show]=useState<Tab>('body');
  const [current,setDay]=useState(0);
  const savedPositions=useRef<Partial<Record<Tab,number>>>({});
  const [legId,setLeg]=useState<string>();
  const selectDay=useCallback((index:number)=>{
    setDay(index);setLeg(undefined);
    savedPositions.current.traffic=0;
  },[]);
  const day=Math.max(0,Math.min(current,(plan?.days.length??1)-1));
  const [collapsed,hide]=useState(false),[focus,expand]=useState(false);
  const panel=useRef<HTMLElement>(null);
  const [compact,setCompact]=useState(false);
  useLayoutEffect(()=>{
    if(!panel.current)return;
    const measure=(width:number)=>{
      const narrow=width>0&&width<=760;
      setCompact(narrow);
      if(narrow&&!studioJob(note.id))hide(true);
    };
    measure(panel.current.clientWidth);
    const watcher=new ResizeObserver(([entry])=>measure(entry.contentRect.width));
    watcher.observe(panel.current);
    return ()=>watcher.disconnect();
  },[note.id]);
  const [edit,editing]=useState(false),[download,saveAs]=useState(false);
  const [sheet,view]=useState<{p:StudioPlace;photo?:string}>();
  const [located,locate]=useState<StudioPlace>();
  const [picker,arrange]=useState<{item?:TripItem;day?:number}>();
  const [quote,setQuote]=useState('');
  const main=useRef<HTMLDivElement>(null),nav=useRef<HTMLElement>(null);
  const pending=useRef(job?.id);
  const folded=collapsed||focus;
  const notice=useCallback((s:string,error=false)=>toast(s,error?'error':undefined),[toast]);
  const go=useCallback((next:Tab)=>{
    if(main.current)savedPositions.current[tab]=main.current.scrollTop;
    if(next!=='map')locate(undefined);
    show(next);
    if(compact||next==='map'||next==='schedule')hide(true);
  },[tab,compact]);
  const ask=useCallback((mode:StudioMode,q:string,pics?:string[])=>{
    hide(false);expand(false);
    void submitStudio(note,mode,q,pics).catch(e=>notice(message(e),true));
  },[note,notice]);
  const places=useMemo(()=>studioPlaces(studio),[studio]);
  // Restore the reader's own scroll position, including when following a pin
  // from a location sheet. A background lookup never changes an unrelated tab.
  useLayoutEffect(()=>{
    if(main.current)main.current.scrollTop=savedPositions.current[tab]||0;
    nav.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[tab]);
  useLayoutEffect(()=>{
    if(job){pending.current=job.id;return}
    if(!pending.current)return;
    const done=studio.turns.find(t=>t.id===pending.current);
    if(!done?.result&&!done?.error)return;
    pending.current=undefined;
    if(!done.result)return;
    if(done.applied){
      savedPositions.current.body=0;
      if(compact)hide(true);
      if(tab==='body')main.current?.scrollTo(0,0);
      else if(!edit)go('body');
      selectDay(0);
    }else if(done.mode==='explore'&&done.result.shape.places.length&&['body','inspire','explore'].includes(tab))go('explore');
  },[job,studio,go,edit,tab,compact,selectDay]);
  const latest=[...studio.turns].reverse().find(t=>t.applied);
  const items=travel?full.filter(t=>t!=='guide'||tab==='guide'||!!plan&&(!result||!canSync(note))):plain;
  const reversible=!!latest?.previous&&canSync(note)&&(latest.mode!=='plan'||latest.planRevision===plan?.revision);
  const openChat=()=>{expand(false);hide(false)};
  const toggleChat=()=>folded?openChat():hide(true);
  const enter=(p:StudioPlace,photo?:string)=>view({p,photo});
  const chooseLeg=(id:string,index:number)=>{
    setDay(index);setLeg(id);savedPositions.current.traffic=0;
    if(tab==='traffic')savedPositions.current.schedule=0;
    else go('traffic');
  };
  const tools={note,studio,plan,result,places,go,tab,day,selectDay,legId,chooseLeg,busy:!!job,ask,
    open:enter,locate:(p:StudioPlace)=>{locate(p);go('map')},
    arrange:(item:TripItem,day?:number)=>arrange({item,day}),dates:()=>arrange({}),notify:notice};
  return <ReceiptNote.Provider value={note}><StudioContext.Provider value={tools}>
    <section ref={panel} className="qds-work" aria-label="一起梳理与笔记" data-focus={focus||undefined} data-folded={folded||undefined}
      onKeyDown={e=>{
        if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
          if(focus)expand(false);
          else if(compact&&!folded)hide(true);
        }
      }}>
      <header className="qds-header">
        <button className="qds-text" type="button" onClick={back}><Icon name="chevron-left" size={16}/>帮你记</button>
        <Icon name="chevron-right" size={12}/>
        <button className="qds-name" type="button" onClick={()=>editing(true)} title={note.title}>{note.title||'未命名笔记'}<Icon name="chevron-down" size={12}/></button>
        <span className="qds-state"><Icon name="check" size={13}/>已存本机</span>
        {reversible&&<button type="button" className="qds-icon" title="撤销最近一次成稿" aria-label="撤销最近一次成稿" disabled={!!job}
          onClick={()=>void undoDraft(note).then(()=>{go('body');notice('已撤销成稿，回复仍在对话中')},e=>notice(message(e),true))}>
          <Icon name="undo" size={16}/></button>}
        <button className="qds-icon" type="button" aria-label="导出笔记" title="导出笔记" onClick={()=>saveAs(true)}><Icon name="external" size={16}/></button>
        <button className="qds-text" type="button" onClick={()=>expand(!focus)} aria-pressed={focus}><Icon name={focus?'contract':'expand'} size={15}/>{focus?'退出专注':'专注'}</button>
        <button className="qds-icon" type="button" onClick={editor} title="打开完整笔记编辑器" aria-label="打开完整笔记编辑器"><Icon name="pencil" size={16}/></button>
      </header>
      <div className="qds-desk">
        {compact&&!folded&&<button type="button" aria-label="回到笔记" className="qds-veil" tabIndex={-1} onClick={()=>hide(true)}/>}
        <StudioChat hidden={folded} job={job} close={toggleChat} quote={quote} clear={()=>setQuote('')}/>
        <div className="qds-paper" inert={compact&&!folded}>
          <div className="qds-toolbar">
            {folded&&<button className="qds-icon" type="button" aria-label="展开一起梳理" title="展开一起梳理" onClick={toggleChat}><Icon name="message" size={16}/></button>}
            <nav className="qds-tabs" aria-label="笔记视图" role="tablist" ref={nav} onKeyDown={e=>{
              if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
              const i=e.key==='Home'?0:e.key==='End'?items.length-1:(items.indexOf(tab)+(e.key==='ArrowLeft'?-1:1)+items.length)%items.length;
              e.preventDefault();go(items[i]);nav.current?.querySelectorAll('button')[i]?.focus();
            }}>
              {items.map(t=><button type="button" key={t} role="tab" aria-selected={tab===t}
                id={'qds-tab-'+t} aria-controls="qds-article" tabIndex={t===tab?0:-1}
                onClick={()=>{if(t==='map')locate(undefined);go(t)}}><Icon name={glyph[t]} size={14}/>{tabs[t]}{t==='saved'&&studio.favorites.length>0&&' '+studio.favorites.length}</button>)}
            </nav>
            <button className="qr-primary-action qds-edit" type="button" onClick={()=>editing(true)} aria-label="编辑正文"><Icon name="pencil" size={14}/><span>编辑正文</span></button>
          </div>
          <div className="qds-scroll" ref={main} id="qds-article" role="tabpanel" aria-labelledby={'qds-tab-'+tab}>
            {tab==='body'||tab==='guide'?<Document key={tab} job={job} edit={()=>editing(true)}
              quote={v=>{setQuote(v);openChat()}}/>:tab==='explore'||tab==='saved'?<Explore key={tab} saved={tab==='saved'}/>:
              tab==='inspire'?<Inspiration/>:tab==='calendar'?<Calendar/>:tab==='traffic'?<Transit/>:
              tab==='schedule'||tab==='map'?<Journey key={tab} located={located} clear={()=>locate(undefined)}/>:<Sources/>}
          </div>
        </div>
      </div>
      {edit&&<TextEditor close={()=>editing(false)} editor={editor}/>}
      {download&&<ExportDocument close={()=>saveAs(false)}/>}
      {sheet&&<PlaceSheet initial={sheet.p} photo={sheet.photo} close={()=>view(undefined)}/>}
      {picker&&<PlanEditor item={picker.item} initialDay={picker.day} close={()=>arrange(undefined)} applied={()=>{arrange(undefined);view(undefined)}}/>}
    </section>
  </StudioContext.Provider></ReceiptNote.Provider>;
}
