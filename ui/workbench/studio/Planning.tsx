import {travelDropCue} from './travelDrop';
import {GooglePlaces} from './GooglePlaces';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import {routeQuery} from '../../../desktop/app/travel-query.mjs';
import {useCatalogSearch} from './CatalogSearch';
import {Activity,Component,createRef,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {useGridFavorites} from './favoriteMotion';
import {routeLeaders} from '../../../src/data/tripRouteCards';
import {shareTextLinks} from '../../../src/data/notePaste';
import {recommendedPlaces} from '../../../src/data/tripBookings';
import {dayHeading} from '../../../src/data/travelStudio';
import {publishGuide,canSync} from '../../../src/data/studioStore';
import {tripBrief,tripDateChange} from '../../../src/data/tripBrief';
import {orderedIdeas} from '../../../src/data/placePreview';
import {useStudio,message} from './context';
import {PlaceTile} from './Explore';
import {MapRouteCards} from './MapRouteCards';
import {centerNewRow,MoreIdeas,IdeaText} from './IdeaBatch';
import {CreatePlaceButton,dropText} from './PlaceCapture';
import {droppedPictures} from './CapturePhotos';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {tripChecks} from '../../../src/data/studioConnections';

import {TripOriginals} from './TripOriginals';
import {ProjectReferenceButton} from './TripProjectPicker';
import {TripFeedback} from './TripUpdate';
import {SuggestRoute} from './SuggestRoute';
import {TripFinder} from './TripFinder';

type DiscoveryProps={places:StudioPlace[];favorites:ReadonlySet<string>;total:number;showAll:()=>void;featured?:boolean};
type ReadingPosition={slot:number;top:number;focus:boolean};

// Saving an idea moves a tile between two grids in the same commit. Measure
// the visible slot just before that commit, even if persistence was slow.
class DiscoveryGrid extends Component<DiscoveryProps,{keys:string[]},ReadingPosition|null>{
  state={keys:[] as string[]};
  // Keep the last slot while the reader finishes this batch. Don't create
  // an empty recommendations section on a subsequent visit to the note.
  static getDerivedStateFromProps({places}:DiscoveryProps){
    return places.length?{keys:places.map(p=>p.key)}:null;
  }

  private grid=createRef<HTMLDivElement>();
  private all=createRef<HTMLButtonElement>();

  getSnapshotBeforeUpdate(before:DiscoveryProps):ReadingPosition|null{
    const grid=this.grid.current,frame=grid?.closest('.qds-scroll')?.getBoundingClientRect();
    if(!grid||!frame||before.favorites.size>=this.props.favorites.size)return null;
    // Only the grid that lost a card may adjust the shared scroll position.
    if(!before.places.some(p=>!before.favorites.has(p.key)&&this.props.favorites.has(p.key)))return null;
    const bounds=grid.getBoundingClientRect();
    if(bounds.bottom<=frame.top||bounds.top>=frame.bottom)return null;
    const focused=document.activeElement;
    const slots=Array.from(grid.children);
    const active=slots.findIndex(tile=>tile.contains(focused));
    const focus=active>=0&&!!focused?.matches('.qds-fave')&&this.props.favorites.has(before.places[active]?.key);
    const slot=focus?active:slots.findIndex(tile=>tile.getBoundingClientRect().bottom>frame.top);
    if(slot<0)return null;
    const top=slots[slot].getBoundingClientRect().top;
    return top<frame.bottom?{slot,top,focus}:null;
  }

  componentDidUpdate(_prev:DiscoveryProps,_state:unknown,position?:ReadingPosition|null){
    const grid=this.grid.current,scroller=grid?.closest<HTMLElement>('.qds-scroll');
    if(!grid||!scroller)return;
    if(!position){
      if(this.props.places.length>_prev.places.length)grid.style.paddingBottom='';
      return;
    }
    const tile=grid.children[Math.min(position.slot,grid.children.length-1)];
    if(!tile)return;
    grid.style.paddingBottom='';
    const target=scroller.scrollTop+tile.getBoundingClientRect().top-position.top;
    // A short final row needs just enough room to stay above the fold.
    const gap=target+scroller.clientHeight-scroller.scrollHeight;
    if(gap>0)grid.style.paddingBottom=Math.ceil(gap)+'px';
    // Writing the same pixel cancels a smooth scroll to a newly requested
    // batch when the favourite pulse finishes just after “more”.
    if(Math.abs(scroller.scrollTop-target)>=.5)scroller.scrollTop=target;
    if(position.focus){
      (tile.querySelector<HTMLElement>('.qds-fave')??this.all.current)?.focus({preventScroll:true});
    }
  }

  render(){
    const {places,total,showAll,favorites,featured}=this.props;
    if(!places.length&&(!this.state.keys.length||!this.state.keys.every(key=>favorites.has(key))))return null;
    return <>
      <div className="qds-heading"><h3>{featured?'这次推荐 · '+places.length:'探索地点'}</h3>
        <button type="button" className="qds-text" ref={this.all} onClick={showAll}>
          {featured?<><Icon name="map" size={15}/>在地图上看</>:<>查看全部 {total} 处<Icon name="chevron-right" size={13}/></>}
        </button>
      </div>
      <div className="qds-grid" ref={this.grid} role="group" aria-label={featured?'这次推荐':'探索地点'}>
        {places.length?places.map(p=><PlaceTile key={p.key} place={p}/>):<p className="qds-meta" role="status">这批地点都已加入想去。</p>}
      </div>
    </>;
  }
}

export function Ideas(){
  const {note,places,studio,plan,go,ask,busy,job,jobs,mapPlaces,capturePlace}=useStudio();
  const catalog=useCatalogSearch(PlaceTile);
  const panel=useRef<HTMLElement>(null);
  const [created,reveal]=useState<StudioPlace>();
  const focused=useRef<StudioPlace>(undefined);
  // The right pane accepts a shared link even when the selected tab still
  // has focus. Editors, the conversation and existing cards own their paste.
  useEffect(()=>{
    function paste(event:ClipboardEvent){
      const root=panel.current,el=event.target;
      if(!root?.offsetWidth||event.defaultPrevented||!event.clipboardData||document.querySelector('dialog[open]')||
        !(el instanceof HTMLElement)||el.isContentEditable||el.closest('input,textarea,select,[contenteditable],.qds-tile')||
        el!==document.body&&!root.contains(el)&&!el.closest('#qds-tab-ideas,#qds-article'))return;
      const text=shareTextLinks(event.clipboardData.getData('text/plain').trim());
      const files=droppedPictures(event.clipboardData.files);
      if(!files.length&&!/https?:\/\//iu.test(text))return;
      event.preventDefault();
      capturePlace({text,files,saved:reveal});
    }
    document.addEventListener('paste',paste);
    return ()=>document.removeEventListener('paste',paste);
  },[capturePlace]);
  useLayoutEffect(()=>{
    if(!created||created===focused.current)return;
    const tile=Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-idea-key]')??[]).find(el=>el.dataset.ideaKey===created.key);
    if(!tile)return;
    tile.querySelector<HTMLButtonElement>('.qds-tile-open')?.focus({preventScroll:true});
    centerNewRow(tile);
    focused.current=created;
  },[created,places]);
  const setup=tripBrief(studio,plan);
  const change=studio.trip&&tripDateChange(studio.seed,setup);
  const inGrid=useGridFavorites(note.id,studio.favorites);
  const saved=places.filter(p=>inGrid.has(p.key));
  // A new card must be visible even if six places were already saved.
  const top=created&&saved.find(p=>p.key===created.key);
  const savedGrid=[...top?[top]:[],...saved.filter(p=>p!==top&&p.capture).reverse(),...saved.filter(p=>p!==top&&!p.capture)];
  const {batch,latest:round}=recommendedPlaces(studio,places);
  const latest=studio.turns.at(-1);
  const leaders=routeLeaders(places,latest);
  const featured=leaders.length?leaders:plan?.days.some(d=>d.items.length)&&round&&!round.expansion&&
    studio.turns.indexOf(round)>studio.turns.findIndex(t=>t.id===studio.activePlanId)?batch:[];
  const fresh=featured.filter(p=>!inGrid.has(p.key));
  // Recommendations already in the wishlist must remain reachable even
  // when there were six or more older saves. Render each key only once.
  const picked=leaders.filter(p=>inGrid.has(p.key));
  const visible=[...picked,...savedGrid.filter(p=>!picked.includes(p))].slice(0,Math.max(6,picked.length));
  const more=orderedIdeas(studio,places).filter(p=>!inGrid.has(p.key)&&!fresh.includes(p));
  if(leaders.length&&latest){
    const recent=(p:StudioPlace)=>Number(p.turn===latest.id||!!p.rounds?.includes(latest.id));
    more.sort((a,b)=>recent(b)-recent(a));
  }
  // Reveal a newly completed answer once. Restoring the tab, favouriting
  // a card or decoding a late image must not move the reader again.
  const lead=leaders.length?latest?.id:undefined;
  const seen=useRef(lead);
  useLayoutEffect(()=>{
    if(lead&&seen.current!==lead){
      const heading=panel.current?.querySelector('[data-route-lead]');
      const pane=heading?.closest('.qds-scroll');
      if(heading&&pane&&heading.getBoundingClientRect().top<pane.getBoundingClientRect().top)
        heading.scrollIntoView({block:'start',behavior:'instant'});
    }
    seen.current=lead;
  },[lead]);
  const route=routeQuery(studio.seed);
  const title=setup.destination||'我的旅行';
  const scheduled=plan?.days.some(d=>d.items.length);
  const idea=studio.seed.replace(/^我?(想去|打算去|想逛逛|准备去|计划去)\s*/u,'').replace(/[。！!？?]+$/u,'').trim();
  const original=change||idea!==title&&idea!==title+'玩';
  const ideas=latest?.mode==='ideas'&&latest.id===job?.id;
  const firstIdeas=ideas&&!places.length&&!scheduled&&!latest.outline&&!latest.updateView&&!latest.candidates&&
    !latest.stopped&&!latest.error&&!latest.result&&job&&!job.cancelled&&!job.progress.ideas?.length;
  const supplements=jobs?.filter(j=>j.background&&!j.cancelled&&!j.progress.planning&&
    !studio.turns.some(t=>t.id===j.id&&t.dialogue));
  return <section className="qds-pad qds-ideas" ref={panel} {...travelDropCue('ideas')}
    onDragOver={e=>{
      if(e.dataTransfer.types.some(type=>['text/plain','text/uri-list','Files'].includes(type)))e.preventDefault();
    }}
    onDrop={e=>{
      if(e.defaultPrevented||(e.target as Element).closest('input,textarea,[contenteditable]'))return;
      const files=droppedPictures(e.dataTransfer.files);
      const text=dropText(e);
      if(files.length||text){e.preventDefault();capturePlace({text,files,saved:reveal})}
    }}>
    <div className="qds-heading qds-trip-start qds-catalog-head">
      <div><h2>{title}</h2><ProjectReferenceButton inline/></div>
      <div className="qds-actions qds-idea-actions">
        <div className="qds-idea-collect">
          <CreatePlaceButton onClick={()=>capturePlace({saved:reveal})}/>
          {!!places.length&&<MoreIdeas inHeader gridMoving={studio.favorites.some(key=>!inGrid.has(key))}/>}
        </div>
        {scheduled?<button type="button" className="qr-primary-action" onClick={()=>go('schedule')}>查看行程<Icon name="arrow-right" size={14}/></button>:
          !places.length?!busy&&<button type="button" className="qr-primary-action" onClick={()=>ask('ideas','结合刚才的讨论，推荐适合我的地点和体验。',undefined,{updateView:'ideas'})}><Icon name="map-pin" size={14}/>找好玩的地方</button>:
          <SuggestRoute primary/>}
      </div>
      {catalog.field}
    </div>
    <Activity mode={catalog.expanded?'hidden':'visible'}><TripFinder/></Activity>
    {catalog.results??<>
    {latest?.dialogue&&<IdeaText/>}
    {original&&(!route||change)&&(!latest?.dialogue||change||!places.length&&!busy)&&<div className="qds-intent">
      {change&&<div className="qds-intent-revision">
        <span>最初想法</span><span><Icon name="calendar" size={14}/>已调整
          <del>{change.before}</del><Icon name="arrow-right" size={13}/><strong>{change.after}</strong></span>
      </div>}
      {studio.seed.length>140?<details><summary>最初想法</summary><p>{studio.seed}</p></details>:<p>{studio.seed}</p>}
    </div>}
    <TripFeedback view="ideas"/>
    <GooglePlaces request={latest?.id}/>
    {busy&&!ideas&&!latest?.dialogue&&!latest?.updateView&&!job?.progress.planning&&<div className="qds-gather" role="status"><LoadingDots/>
      {latest?.mode==='plan'?'正在核对已选地点和旅行条件…':
        latest?.candidates?'可以先选想去的地点，实景图会陆续补齐。':'正在核对资料与地点…'}</div>}
    <TripOriginals compact/>
    <MapRouteCards/>
    {!!fresh.length&&<section aria-label="最新推荐" data-route-lead={lead}>
      <DiscoveryGrid featured places={fresh} favorites={inGrid} total={fresh.length} showAll={()=>mapPlaces(featured)}/>
    </section>}
    {!!saved.length&&<>
      <div className="qds-heading"><h3 data-favorite-target="">想去</h3>
        <div className="qds-actions">
          {!scheduled&&<button type="button" className="qds-action" onClick={()=>go('schedule')}><Icon name="list-bullets" size={14}/>去排行程 · {saved.length}</button>}
          <button className="qds-text" type="button" onClick={()=>go('saved')}>查看全部<Icon name="chevron-right" size={13}/></button>
        </div>
      </div>
      <div className="qds-grid">{visible.map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </>}
    {!!places.length&&<DiscoveryGrid places={more} favorites={inGrid} total={places.length} showAll={()=>go('explore')}/>}
    {firstIdeas?<LoadingState>正在寻找适合这趟旅行的地点</LoadingState>:ideas&&!latest?.dialogue&&<>{!latest?.updateView&&<div className="qds-gather" role="status"><LoadingDots/>
      {job?.progress.text||'正在推荐地点和玩法…'}</div>}<IdeaText/></>}
    {!busy&&!!supplements?.length&&<div className="qds-gather" role="status">
      <LoadingDots/>{supplements.some(j=>!j.progress.coversReady)?
        '正在找封面和资料，可以先收藏或排行程。':'正在核对地点资料。点开卡片可查看更多照片。'}
    </div>}
    {studio.pendingCards?.map((card,i)=><ResultMarkdown documentBody text={card} key={i}/>)}
    </>}
  </section>;
}

export function FinishGuide({close}:{close:()=>void}){
  const {note,plan,studio,go,notify,result,ledger,budget,selectDay,chooseLeg,foldDay}=useStudio();
  const [base,review]=useState(note),[busy,pending]=useState(false),[issue,warn]=useState('');
  const separate=!canSync(note)&&!!note.body;
  const checks=plan?tripChecks(plan,result):[];
  const changed=note.revision!==base.revision||plan?.revision!==base.projectTripPlan?.revision||
    studio.activePlanId!==base.studio?.activePlanId||studio.planning!==base.studio?.planning;
  function inspect(){
    const first=checks[0];
    close();
    if(first?.day&&first.id)chooseLeg(first.id,first.day-1);
    else if(first?.day){selectDay(first.day-1);go('traffic')}
    else go('sources');
  }
  function visitDay(i:number){
    const day=plan?.days[i];
    if(!day)return;
    close();foldDay('schedule/'+day.id,false);selectDay(i);go('schedule');
    requestAnimationFrame(()=>document.getElementById('qds-agenda-'+day.id)?.scrollIntoView({block:'start'}));
  }
  async function finish(){
    if(busy)return;
    if(changed){review(note);warn('');return}
    pending(true);
    try{await publishGuide(note,separate);close();go('body');notify('手册已生成，调整行程会同步更新')}
    catch(e){pending(false);warn(message(e))}
  }
  return <ModalDialog className="qds-modal qds-finish" aria-label="生成旅行文档" onDismiss={close} busy={busy}>
    <header><strong>{studio.generated?'更新旅行文档':'生成旅行文档'}</strong><DialogCloseButton label="返回行程" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      <h3>{plan?.title||note.title}</h3>
      <div className="qds-guide-overview">
        {checks.length>0&&<button type="button" disabled={busy} onClick={inspect}>
          <Icon name="alert" size={14}/>{checks.length} 处待核对<Icon name="chevron-right" size={12}/></button>}
        {ledger.missing.length>0&&<button type="button" disabled={busy} onClick={()=>{close();budget()}}>
          <Icon name="table" size={14}/>{ledger.missing.length} 项待询价<Icon name="chevron-right" size={12}/></button>}
      </div>
      <p>手册会跟随行程更新，保留你补充的内容。{ledger.missing.length>0?'待询价项目不计入小计。':''}</p>
      {plan?.days.map((d,i)=><button type="button" disabled={busy} className="qds-finish-row" key={d.id} onClick={()=>visitDay(i)}>
        <span>{dayHeading(d,i,plan.schedule?.startDate)}</span>
        <small>{d.items.length?d.items.length+' 项':'留白'}</small><Icon name="chevron-right" size={13}/>
      </button>)}
      {separate&&<details><summary>{base.studio?.generated?'保留独立编辑的原文，可在成稿记录查阅':'保留原文，放在手册末尾'}</summary><p>{note.body}</p></details>}
    </div>
    {(changed||issue)&&<div role="status" className="qds-guide-change">{changed?'内容刚刚更新，请核对最新行程后再生成。':issue}</div>}
    <footer><button type="button" className="qds-action" disabled={busy} onClick={close}>继续调整</button>
      <button type="button" className="qr-primary-action" disabled={busy} onClick={()=>void finish()}>{changed?'已核对最新行程':separate?'保留原文并生成':'生成可编辑文档'}</button></footer>
  </ModalDialog>;
}
