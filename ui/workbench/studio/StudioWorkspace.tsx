import {useCallback,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {DocumentContents} from '../DocumentContents';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {ReceiptNote} from '../../../src/components/results/receiptMarkdownSections';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {TripItem} from '../../../src/data/tripPlan';
import {planResult,studioPlaces,type StudioMode,type StudioPlace,type StudioTurn} from '../../../src/data/travelStudio';
import {submitStudio,watchStudio,studioJob,undoDraft,canSync} from '../../../src/data/studioStore';
import {byItem,tripRows} from '../../../src/data/studioTable';
import {StudioContext,tabs,type Tab,message} from './context';
import {Explore,Inspiration,PlaceSheet,type ExploreState} from './Explore';
import {Transit} from './Journey';
import {Schedule,Calendar} from './Schedule';
import {Budget} from './Budget';
import {MapPage} from './MapPage';
import {StudioChat,Draft} from './StudioChat';
import {Attach,Choices,ComposeAs,History,Mark} from './StudioTools';
import {PlanEditor} from './PlanEditor';
import {Document,Sources,ExportDocument,TextEditor} from './Document';
import {WorkWorkspace} from '../worknote/WorkWorkspace';
import './studio.css';
import './workspace.css';
import './itinerary.css';

const glyph:Record<Tab,IconName>={body:'box',traffic:'train',guide:'bookmark',schedule:'list-bullets',explore:'map-pin',
  saved:'star',calendar:'calendar',map:'map',inspire:'picture',sources:'link'};
const full=Object.keys(tabs) as Tab[];
const plain:Tab[]=['body','sources'];
type Tools={progressId?:string;openTask?:(project:string,task:string)=>void;note:KnowledgeNote;back:()=>void;editor:()=>void};

export function StudioWorkspace(props:Tools&{notes:KnowledgeNote[]}){
  if(props.note.studio?.kind==='note'&&props.note.studio.work)return <WorkWorkspace {...props}/>;
  return <StudioContent {...props}/>;
}
function StudioContent({note,back,editor}:Tools){
  const studio=note.studio!,plan=note.projectTripPlan;
  const travel=studio.kind==='travel',result=planResult(studio);
  const {toast}=useWorkdeck();
  const job=useSyncExternalStore(watchStudio,()=>studioJob(note.id));
  const [tab,show]=useState<Tab>('body');
  const [current,setDay]=useState(0);
  const filters=useRef<{explore:ExploreState;saved:ExploreState}>({explore:{},saved:{}});
  const ideaFilter=useRef<{key?:string;term?:string}>({});
  const savedPositions=useRef<Partial<Record<Tab,number>>>({});
  const [legId,setLeg]=useState<string>();
  const [closedDays,setClosedDays]=useState<Set<string>>(()=>new Set());
  const foldDay=useCallback((key:string,closed:boolean)=>{
    setClosedDays(prev=>{
      if(prev.has(key)===closed)return prev;
      const next=new Set(prev);
      if(closed)next.add(key);else next.delete(key);
      return next;
    });
  },[]);
  const selectDay=useCallback((index:number)=>{
    setDay(index);setLeg(undefined);
    savedPositions.current.traffic=0;
  },[]);
  const day=Math.max(0,Math.min(current,(plan?.days.length??1)-1));
  const [collapsed,hide]=useState(false),[focus,expand]=useState(false);
  const panel=useRef<HTMLElement>(null);
  const [compact,setCompact]=useState(false);
  const [width,resize]=useState(37);
  const [past,history]=useState(false),[viewing,viewDraft]=useState<StudioTurn>();
  const [costs,estimate]=useState(false);
  const [material,adding]=useState(false);
  const manualCollapse=useRef(false);
  const narrowRef=useRef(false);
  const paired=tab==='body'||tab==='sources';
  useLayoutEffect(()=>{
    if(!panel.current)return;
    const measure=(width:number)=>{
      if(width<=0)return;
      const narrow=width<=840;
      if(narrow===narrowRef.current)return;
      narrowRef.current=narrow;setCompact(narrow);
      hide(narrow?!studioJob(note.id):!paired||manualCollapse.current);
    };
    measure(panel.current.clientWidth);
    const watcher=new ResizeObserver(([entry])=>measure(entry.contentRect.width));
    watcher.observe(panel.current);
    return ()=>watcher.disconnect();
  },[note.id,paired]);
  const [edit,editing]=useState<boolean|string>(false),[download,saveAs]=useState(false);
  const [sheet,view]=useState<{p:StudioPlace;photo?:string}>();
  const [located,locate]=useState<StudioPlace>();
  const [mapOrigin,remember]=useState<Tab>('schedule'),[single,mapScope]=useState(false);
  const [picker,arrange]=useState<{item?:TripItem;day?:number}>();
  const [quote,setQuote]=useState('');
  const main=useRef<HTMLDivElement>(null),nav=useRef<HTMLElement>(null);
  const pending=useRef(job?.id);
  const folded=collapsed||focus;
  const notice=useCallback((s:string,error=false)=>toast(s,error?'error':undefined),[toast]);
  const go=useCallback((next:Tab)=>{
    if(main.current)savedPositions.current[tab]=main.current.scrollTop;
    if(next!=='map'){locate(undefined);mapScope(false)}else if(tab!=='map')remember(tab);
    show(next);
    hide(compact||!['body','sources'].includes(next)||manualCollapse.current);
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
  const draft=job&&!studio.manual&&!studio.generated&&studio.turns.some(t=>t.id===job.id&&t.mode==='plan');
  const name=draft?job.progress.preview?.shape.title||job.progress.title||'旅行手册草稿':note.title||'未命名笔记';
  const latest=[...studio.turns].reverse().find(t=>t.applied);
  const items=travel?full:plain;
  const reversible=!!latest?.previous&&canSync(note)&&(latest.mode!=='plan'||latest.planRevision===plan?.revision);
  const openChat=()=>{manualCollapse.current=false;expand(false);hide(false)};
  const toggleChat=()=>{if(folded)openChat();else{if(paired&&!compact)manualCollapse.current=true;hide(true)}};
  const undo=reversible?()=>void undoDraft(note).then(()=>{go('body');notice('已撤销成稿，回复仍在对话中')},e=>notice(message(e),true)):undefined;
  const adjust=(value:number)=>resize(Math.min(60,Math.max(25,value)));
  const enter=(p:StudioPlace,photo?:string)=>view({p,photo});
  const chooseLeg=(id:string,index:number)=>{
    setDay(index);setLeg(id);savedPositions.current.traffic=0;
    if(plan?.days[index])foldDay('schedule/'+plan.days[index].id,false);
    if(tab==='traffic')savedPositions.current.schedule=0;
    else go('traffic');
  };
  const table=useMemo(()=>tripRows(note),[note]);
  const entries=useMemo(()=>byItem(table),[table]);
  const tools={note,studio,closedDays,foldDay,plan,result,places,entries,ledger:table.ledger,go,tab,day,selectDay,legId,chooseLeg,busy:!!job,ask,
    budget:()=>estimate(true),addMaterial:()=>adding(true),mapDay:(i:number)=>{selectDay(i);mapScope(true);go('map')},open:enter,locate:(p:StudioPlace)=>{locate(p);go('map')},
    arrange:(item:TripItem,day?:number)=>arrange({item,day}),dates:()=>arrange({}),notify:notice};
  return <ReceiptNote.Provider value={note}><StudioContext.Provider value={tools}>
    <section ref={panel} className="qds-work" aria-label="一起梳理与笔记" data-focus={focus||undefined} data-folded={folded||undefined} data-compact={compact||undefined}
      onKeyDown={e=>{
        if(e.key==='Escape'&&!document.querySelector('dialog[open],.qd-popover')){
          if(focus)expand(false);
          else if(compact&&!folded)hide(true);
        }
      }}>
      <header className="qds-header">
        <button className="qds-text" type="button" onClick={back}>帮你记</button>
        <Icon name="chevron-right" size={12}/>
        <button className="qds-name" type="button" onClick={()=>editing(true)} title={name}>{name}<Icon name="chevron-down" size={12}/></button>
        <span className="qds-state"><Icon name="check" size={13}/>{job?'已保存提问':'已存本机'}</span>
        <button type="button" className="qds-icon" title="成稿记录" aria-label="成稿记录" onClick={()=>history(true)}><Mark name="history" size={17}/></button>
        <button className="qds-icon" type="button" aria-label="导出笔记" title="导出笔记" onClick={()=>saveAs(true)}><Mark name="download" size={17}/></button>
        <button className="qds-icon" type="button" onClick={()=>expand(!focus)} aria-pressed={focus}
          aria-label={focus?'退出专注':'专注'} title={focus?'退出专注':'专注'}><Icon name={focus?'contract':'expand'} size={17}/></button>
        <Choices name="更多" button="qds-icon" trigger={<Mark name="more" size={17}/>} options={[
          {icon:'pencil',name:'编辑正文',run:()=>editing(true)},
          {icon:'box',name:'打开完整笔记编辑器',run:editor},
          {icon:'link',name:'来源与素材',run:()=>go('sources')},
          {icon:'message',name:folded?'一起梳理':'收起对话',run:toggleChat}
        ]}/>
      </header>
      {compact&&!focus&&<div className="qds-mobile" role="group" aria-label="切换工作区">
        <button type="button" aria-pressed={!folded} onClick={openChat}><Icon name="message" size={14}/>对话</button>
        <button type="button" aria-pressed={folded} onClick={()=>hide(true)}><Mark name="body" size={14}/>{tabs[tab]}</button>
      </div>}
      <div className="qds-desk" style={{'--qds-part':width+'%'} as React.CSSProperties}>
        <StudioChat hidden={folded} job={job} close={toggleChat} quote={quote} clear={()=>setQuote('')}/>
        {!compact&&!folded&&<div className="qds-resize" role="separator" aria-label="调整对话宽度" title="拖动调整宽度，双击恢复"
          aria-orientation="vertical" aria-valuemin={25} aria-valuemax={60} aria-valuenow={Math.round(width)} tabIndex={0}
          onKeyDown={e=>{
            if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;
            e.preventDefault();adjust(e.key==='Home'?25:e.key==='End'?60:e.key==='Enter'?37:width+(e.key==='ArrowRight'?2:-2));
          }} onDoubleClick={()=>resize(37)} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId)}}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
            const area=panel.current!.getBoundingClientRect();
            adjust((e.clientX-area.left)*100/area.width);
          }}/>}
        <div className="qds-paper" hidden={compact&&!folded}>
          <div className="qds-toolbar">
            {folded&&!compact&&<button className="qds-icon" type="button" aria-label="展开一起梳理" title="展开一起梳理" onClick={toggleChat}><Icon name="message" size={16}/></button>}
            <nav className="qds-tabs" aria-label="笔记视图" role="tablist" ref={nav} onKeyDown={e=>{
              if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
              const i=e.key==='Home'?0:e.key==='End'?items.length-1:(items.indexOf(tab)+(e.key==='ArrowLeft'?-1:1)+items.length)%items.length;
              e.preventDefault();go(items[i]);nav.current?.querySelectorAll('button')[i]?.focus();
            }}>
              {items.map(t=><button type="button" key={t} role="tab" aria-selected={tab===t}
                id={'qds-tab-'+t} aria-controls="qds-article" tabIndex={t===tab?0:-1}
                onClick={()=>{if(t==='map'){locate(undefined);mapScope(false)}go(t)}}>{t==='body'||t==='guide'||t==='saved'||t==='inspire'?<Mark name={t==='inspire'?'guide':t} size={14}/>:<Icon name={glyph[t]} size={14}/>}{tabs[t]}{t==='saved'&&studio.favorites.length>0&&' '+studio.favorites.length}</button>)}
            </nav>
            {(tab==='body'||tab==='guide')&&<DocumentContents key={note.id+'-'+tab} reader={main} plan={plan}
              visitDay={i=>{if(tab==='guide'&&plan?.days[i])foldDay('guide/'+plan.days[i].id,false);selectDay(i)}}/>}
            {tab==='body'?<ComposeAs/>:<button className="qr-primary-action qds-edit" type="button" onClick={()=>editing(true)} aria-label="编辑正文"><Icon name="pencil" size={14}/><span>编辑正文</span></button>}
          </div>
          <div className="qds-scroll" data-view={tab} ref={main} id="qds-article" role="tabpanel" aria-labelledby={'qds-tab-'+tab}>
            {tab==='body'||tab==='guide'?<Document key={tab} job={job} undo={undo} edit={part=>editing(part||true)}
              quote={v=>{setQuote(v);openChat()}}/>:tab==='explore'||tab==='saved'?<Explore key={tab} memory={filters.current[tab]} saved={tab==='saved'}/>:
              tab==='inspire'?<Inspiration memory={ideaFilter.current}/>:tab==='calendar'?<Calendar/>:tab==='traffic'?<Transit/>:
              tab==='schedule'?<Schedule/>:tab==='map'?<MapPage key={located?.key||String(single)} located={located} origin={mapOrigin} single={single} keys={mapOrigin==='explore'||mapOrigin==='saved'?filters.current[mapOrigin].keys:undefined}/>:<Sources append={value=>editing('\n\n'+value)}/>}
          </div>
        </div>
      </div>
      {costs&&<Budget close={()=>estimate(false)}/>}
      {material&&<Attach close={()=>adding(false)}/>}
      {past&&<History choose={t=>{history(false);viewDraft(t)}} close={()=>history(false)}/>}
      {viewing&&<Draft turn={viewing} close={()=>viewDraft(undefined)}/>}
      {edit&&<TextEditor append={typeof edit==='string'?edit:undefined} close={()=>editing(false)} editor={editor}/>}
      {download&&<ExportDocument close={()=>saveAs(false)}/>}
      {sheet&&<PlaceSheet initial={sheet.p} photo={sheet.photo} close={()=>view(undefined)}/>}
      {picker&&<PlanEditor item={picker.item} initialDay={picker.day} close={()=>arrange(undefined)} applied={()=>{arrange(undefined);view(undefined)}}/>}
    </section>
  </StudioContext.Provider></ReceiptNote.Provider>;
}
