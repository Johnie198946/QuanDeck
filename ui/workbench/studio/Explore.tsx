import {StreetScene} from './StreetScene';
import {GooglePlaces} from './GooglePlaces';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {PlaceTime} from './TimeRail';
import {useCatalogSearch} from './CatalogSearch';
import {PrivateMaterials} from '../../../src/components/settings/PrivateMaterials';
import {coverList} from '../../../src/data/placePreview';
import {proposalPrompt} from './SuggestRoute';
import {centerNewRow} from './IdeaBatch';
import {routeLeaders} from '../../../src/data/tripRouteCards';
import {catalogView,placeFilter,searchRound} from '../../../src/data/tripCatalog';
import {TripFeedback,TripRecheck} from './TripUpdate';
import {venueChecks} from '../../../src/data/tripRecheck';
import {materialLabel} from '../../../src/data/materialLabel';
import {visitPin} from '../../../src/data/maps/personalPin';
import {VenueReview} from './VenueReview';
import {TravelDates} from './TravelDates';
import {AlbumReview} from './PlanReview';
import {itineraryAlbums,findingAlbums} from '../../../src/data/inspirationRequest';
import {sceneHint,relatedViewpoints} from '../../../src/data/placeContinuity';
import {useEffect,useId,useLayoutEffect,useRef,useState,useMemo} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {useSurfaceChange} from '../../../src/components/ui/surfaceMotion';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {Icon} from '../../../src/components/ui/Icon';
import {plannedVisits,routeArrival} from '../../../src/data/studioSchedule';
import {publicHours,mapCardFacts,catalogMapHint,discoveryOrder,inspirationQuery,subjectCover,nearbyPlaces,placeItem,pointUrl,travelDay,type StudioPlace} from '../../../src/data/travelStudio';
import {desktopHost} from '../../../src/integration/desktop';
import {mapOverview} from '../../../src/integration/placeLookup';
import {StopNote} from './StopNote';
import {editStudio,openIdeaAlbum} from '../../../src/data/studioStore';
import {Favorite} from './PlaceFavorite';
import {mapLink} from '../../../desktop/app/trip-map-link.mjs';
import {MapRouteCards} from './MapRouteCards';
import {placeDrop} from './PlaceCapture';
import {placeTitle} from '../../../src/data/tripPlaceCapture';
import {isRetailVenue,placeFit,placeService} from '../../../src/data/tripBookings';
import {Mark} from './StudioTools';
import {compactDate} from './Schedule';
import {guideAlbum} from '../../../src/data/atlasGuide';
import {DiningEvidence,usePlannedPlace,VisitIntro} from './PlannedPlace';
import {GuideReferences,useVisitGuide,VisitGuide,VisitSupplement} from './VisitGuide';
import {Gallery,Picture,PlaceCover,useGuide} from './Pictures';
import {useStudio,message,useTripSearch} from './context';
import './place-sheet.css';

export function PlaceTile({place,choose}:{place:StudioPlace;choose?:{label:string;act:()=>void}}){
  const {open,arrange,plan,studio,places,capturePlace}=useStudio();
  const visit=plannedVisits(plan,place.key)[0];
  const fit=placeFit(place,studio,plan);
  const info=place.profile;
  const map=mapCardFacts(place,plan);
  const osm=place.sources.some(([,label,url])=>url.startsWith('https://www.openstreetmap.org/')&&label.includes('© OpenStreetMap'));
  const dialogue=place.fromAnswer||studio.turns.some(t=>t.id===place.turn&&t.dialogue);
  const fee=info.fee?.trim(),hours=(map?.hours??publicHours(info))?.trim();
  const showVisit=place.suggested&&!placeService(place,plan)&&(fee||hours||!place.capture&&!dialogue&&info.ideaProof!==undefined);
  const title=placeTitle(place);
  const summary=place.capture?.fields.includes('intro')?info.intro:map?.summary??(place.summary||info.play||info.intro);
  const summaryId=useId();
  const description=summary?summaryId:undefined;
  const pass=!visit?routeArrival(plan,place.key):undefined;
  const camera=!visit&&!pass&&studio.favorites.includes(place.key)?relatedViewpoints(plan,places,place)[0]:undefined;
  const day=visit?.day??pass?.day??camera?.day??-1;
  const date=day>=0?travelDay(plan?.schedule?.startDate,day):'';
  return <article className="qds-tile" data-idea-key={place.key} {...placeDrop(capturePlace,place)}>
    <button type="button" className="qds-tile-open" aria-describedby={description} aria-label={'查看'+title} onClick={()=>open(place)}>
      <PlaceCover place={place} count>
        {day>=0&&<b>{date?compactDate(date,day):'第 '+(day+1)+' 天'} {pass?'途经':camera?.label||'已排'}</b>}
      </PlaceCover>
      <strong title={title}><Icon name={placeIcon(place.point.kind||place.kind,place.name)} size={15}/>{title}</strong>
      <span className="qds-meta">{[place.region,title!==place.name?place.name:place.kind].filter(Boolean).join(' · ')}</span>
      <PlaceTime place={place} date={date}/>
      {fit&&(map?.reason!==''||fit.label)&&<span className="qds-fit">{(fit.label||showVisit||info.catalogAt)&&<em>{fit.label||'推荐理由'}</em>}{fit.reason}</span>}
      {summary&&<span id={summaryId} className="qds-summary">{summary}</span>}
      {showVisit&&<span className="qds-visit">
        {(fee||!place.capture&&!osm)&&<span><span>门票</span><span>{fee||'待核实'}</span></span>}
        {(hours||!place.capture&&!osm)&&<span><span>开放时间</span><span>{hours||'待核实'}</span></span>}
      </span>}
    </button>
    {osm&&<a className="qds-meta qds-map-credit" target="_blank" rel="noreferrer" title={map?.snapshot||undefined}
      href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>}
    {osm&&map?.compactHours&&map.snapshot&&<time className="qds-snapshot"
      dateTime={map.snapshot.slice(0,10)} title={map.snapshot} aria-label={map.snapshot}>{map.snapshot.slice(0,10)}</time>}
    <Favorite place={place} description={description}/>
    {place.capture&&!choose&&<button type="button" className="qds-text qds-card-edit" aria-label={'编辑卡片 · '+title}
      onClick={()=>capturePlace({place})}><Icon name="pencil" size={13}/>编辑卡片</button>}
    {choose?<button type="button" className="qds-action qds-pick" aria-label={choose.label+' · '+place.name} onClick={choose.act}>
      {choose.label}<Icon name="chevron-right" size={13}/></button>:
      <button type="button" className="qds-round qds-add" aria-describedby={description} aria-label={(pass?'添加停留 · ':camera?'查看已排机位 · ':visit?'调整安排':'安排')+place.name}
        onClick={()=>camera?arrange(camera.item,camera.day):arrange(placeItem(place),pass?.day??fit?.day,undefined,undefined,place.added&&!visit?place:undefined)}><Icon name={visit||camera?'calendar':'plus'} size={15}/></button>}
  </article>;
}

export interface ExploreState {latest?:string;word?:string;group?:string;limit?:number;round?:string;rows?:boolean;filter?:string;keys?:string[]}
export function Explore({saved=false,memory}:{saved?:boolean;memory:ExploreState}){
  const {places,studio,ask,busy,go,job,travelPrompt}=useStudio();
  const last=studio.turns.at(-1);
  const latestRoute=routeLeaders(places,last);
  const searchTurn=last&&!last.stopped&&!last.dismissed&&!last.operation&&!last.originalId&&
    (latestRoute.length||last.mode==='explore'||(last.result??last.candidates)?.catalog?.search)?last:undefined;
  const searching=!!job&&searchTurn?.id===job.id&&!searchTurn.result&&!searchTurn.candidates?.catalog?.ready;
  const latest=searchTurn?.id;
  // A completed lookup is its own round. Navigation, photo updates and
  // reopening the map must not undo a deliberate return to all places.
  const seen=useRef(memory.latest);
  const [word,input]=useState(memory.word||''),[group,choose]=useState(memory.group||''),[limit,more]=useState(memory.limit||6);
  const {submit}=useTripSearch(word.trim()||'根据我们刚才的想法，再找 6 个合适的真实地点，不要重复。');
  const [rows,layout]=useState(!!memory.rows),[filter,find]=useState(memory.filter||'');
  const [narrow,show]=useState(!!filter);
  const filterButton=useRef<HTMLButtonElement>(null);
  const [round,pick]=useState(memory.round||'');
  const catalog=useCatalogSearch(PlaceTile,saved);
  const filterInput=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{if(narrow)filterInput.current?.focus()},[narrow]);
  const routes=new Set(places.flatMap(p=>p.routeRanks?.map(([id])=>id)??[]));
  const rounds=[...studio.turns].reverse().filter(t=>!t.dismissed&&!t.stopped&&
    (t.result?.shape.places.length||t.candidates?.catalog?.ready||routes.has(t.id)));
  const current=rounds.find(t=>t.id===round)??(round===latest?searchTurn:undefined);
  useLayoutEffect(()=>{
    if(saved||!latest||seen.current===latest)return;
    seen.current=memory.latest=latest;
    choose('');more(6);find('');show(false);pick(latest);
  },[latest,saved,memory]);
  const ranked=useMemo(()=>{
    const batch=current?.result??current?.candidates;
    if(batch?.catalog?.search)return searchRound(places,batch);
    const originals=new Set(studio.collected?.filter(c=>!c.archived).map(c=>c.id));
    const turns=new Set(studio.turns.filter(t=>t.originalId&&originals.has(t.originalId)).map(t=>t.id));
    const keys=new Set(studio.collected?.flatMap(c=>c.archived?[]:c.placeKeys??[]));
    const added=(p:StudioPlace)=>!!(p.added||keys.has(p.key)||turns.has(p.turn)||p.rounds?.some(t=>turns.has(t)));
    return discoveryOrder(places,current?.question||studio.seed).sort((a,b)=>Number(added(b))-Number(added(a))||
      (added(a)?b.at.localeCompare(a.at):0));
  },[places,current,studio]);
  const leaders=saved?[]:current?routeLeaders(places,current):latestRoute;
  const pool=saved?places.filter(p=>studio.favorites.includes(p.key)):current?ranked.filter(p=>p.turn===round||p.rounds?.includes(round)):ranked;
  const active=leaders.length?[...leaders,...pool.filter(p=>!leaders.includes(p))]:pool;
  const regions=[...new Set(active.map(p=>p.region).filter(Boolean))];
  const groups=regions.length>4?[...new Set(active.map(p=>p.kind).filter(Boolean))]:regions;
  const query=filter.trim(),matches=placeFilter(query);
  const visible=active.filter(p=>(!group||!groups.includes(group)||p.region===group||p.kind===group)&&matches(p));
  // A place saved on the map is outside the search turn. Keep it accessible
  // without changing the user's filters or counting it as a search result.
  const imported=current&&!saved&&!query&&!group?places.filter(p=>p.capture?.url&&studio.favorites.includes(p.key)&&
    !active.some(a=>a.key===p.key)&&mapLink(p.capture.url)).sort((a,b)=>b.at.localeCompare(a.at)):[];
  const shown=Math.max(limit,leaders.filter(p=>visible.includes(p)).length);
  const list=visible.slice(0,shown);
  const grid=useSurfaceChange<HTMLDivElement>((rows?'list/':'grid/')+group,'page');
  // Removing a wish also removes the button that opened its detail sheet.
  // Restore the reading position only after a successful removal and after
  // the sheet closes. Space should open the next card, never remove it too.
  const reading=useRef<{button:HTMLElement;key:string;index:number}|undefined>(undefined);
  useLayoutEffect(()=>{
    const prior=reading.current,root=grid.current;
    const focus=document.activeElement;
    if(!prior||!root||focus===prior.button||focus?.closest('dialog.qds-place-sheet'))return;
    reading.current=undefined;
    if(!saved||focus!==document.body||studio.favorites.includes(prior.key))return;
    const tile=root.children[Math.min(prior.index,root.children.length-1)];
    const next=tile?.querySelector<HTMLButtonElement>('.qds-tile-open')??
      root.parentElement?.querySelector<HTMLButtonElement>(':scope > .qds-empty button');
    next?.focus({preventScroll:true});
    next?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  const firstNew=useRef<number|undefined>(undefined);
  useLayoutEffect(()=>{
    if(firstNew.current===undefined)return;
    centerNewRow(grid.current?.children[firstNew.current]);
    firstNew.current=undefined;
  },[limit]);
  useLayoutEffect(()=>{Object.assign(memory,{word,group,limit,round,rows,filter,keys:visible.map(p=>p.key)})},[memory,word,group,limit,round,rows,filter,visible]);
  function reset(){choose('');more(6);find('');show(false);pick('')}
  return <section className="qds-pad qds-explore">
    <div className="qds-heading qds-catalog-head" data-wishlist={saved||undefined}><h2>{saved?'想去清单':'探索目的地'}</h2>
      {!saved&&<button type="button" className="qds-action qds-wishes" data-favorite-target=""
        aria-label={'打开想去清单，已收藏 '+studio.favorites.length+' 处'} onClick={()=>go('saved')}>
        <Mark name="saved" size={15}/><span>想去</span><span className="qds-total">{studio.favorites.length}</span>
      </button>}
      {saved&&!!active.length&&!catalog.expanded&&<button type="button" className="qds-btn qds-wish-map"
        aria-label="看地图" title="看地图" onClick={()=>go('map')}><Icon name="map" size={15}/><span>看地图</span></button>}
      {catalog.field}
    </div>
    {catalog.results??<>
    <VenueReview/>
    {!saved&&!travelPrompt&&!catalog.expanded&&<form className="qds-discover" onSubmit={e=>{
      e.preventDefault();if(submit()){input('');reset()}
    }}><Mark name="spark" size={16}/><input aria-label="说说想玩什么" value={word} onChange={e=>input(e.target.value)}
      placeholder="说说想找的，比如拍车机位、小众温泉、少走路…" maxLength={2800}/>
      <button className="qr-primary-action" disabled={busy}>{searching?'查找中':'帮我找'}<Icon name="arrow-right" size={14}/></button>
    </form>}
    {!saved&&current&&<div className="qds-section-head qds-scope">
      <button className="qds-text" type="button" onClick={reset}><Icon name="chevron-left" size={12}/>全部探索</button>
      <span>{current.expansion?'更多地点':current.question}</span>
    </div>}
    {!saved&&<MapRouteCards/>}
    {!!imported.length&&<section aria-label="从地图添加">
      <div className="qds-heading"><h3>从地图添加</h3>
        <button className="qds-text" type="button" onClick={reset}>查看全部地点</button>
      </div>
      <div className="qds-grid">{imported.slice(0,3).map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </section>}
    <TripRecheck scope={saved?'saved':'explore'} rows={venueChecks(list,saved?'saved':'explore')}
      feedback={!saved&&<TripFeedback view="explore"/>}>
      {active.length>0&&<div className="qds-filters">
      <div className="qds-pills" role="group" aria-label="筛选地点">
        {['',...groups].map(r=><button type="button" key={r} aria-pressed={group===r} onClick={()=>{choose(r);more(6)}}
          aria-label={r||'全部'} title={r||[active.length+' 处',rounds[0]?.result?.stats?.[0]?.provider].filter(Boolean).join(' · ')}>
          {r&&groups!==regions&&<Icon name={placeIcon(r,r)} size={15}/>}{r||'全部'}{!r&&<span className="qds-total">{active.length}</span>}</button>)}
      </div>
      {narrow&&<input type="search" aria-label={saved?'在想去中找':'在结果中找'} placeholder={saved?'在想去中找':'在结果中找'}
        value={filter} ref={filterInput} onChange={e=>{find(e.target.value);more(6)}}
        onKeyDown={e=>{
          if(e.key!=='Escape'||e.nativeEvent.isComposing)return;
          e.preventDefault();e.stopPropagation();show(false);find('');filterButton.current?.focus();
        }}/>}
      <button type="button" ref={filterButton} className="qds-icon" aria-label={saved?'搜索想去清单':'筛选已找到的地点'}
        title={saved?'筛选已收藏的地点':'筛选已找到的地点'} aria-expanded={narrow} aria-pressed={narrow}
        onClick={()=>{show(!narrow);find('')}}><Icon name="sliders" size={15}/></button>
      <button type="button" className="qds-icon" aria-label={rows?'图片视图':'列表视图'} onClick={()=>layout(!rows)}><Icon name={rows?'picture':'list-bullets'} size={15}/></button>
      {saved&&<button type="button" className="qr-primary-action" disabled={busy} onClick={()=>ask('plan',proposalPrompt)}>排行程<Icon name="arrow-right" size={15}/></button>}
      </div>}
    </TripRecheck>
    <div className="qds-grid" ref={grid} data-rows={rows||undefined} onClickCapture={saved?e=>{
      const button=e.target instanceof Element?e.target.closest<HTMLButtonElement>('.qds-tile-open,.qds-fave'):null;
      const tile=button?.closest<HTMLElement>('[data-idea-key]');
      reading.current=button&&tile?.dataset.ideaKey&&(!e.detail||button.matches('.qds-tile-open'))?
        {button,key:tile.dataset.ideaKey,index:Array.from(e.currentTarget.children).indexOf(tile)}:undefined;
    }:undefined}>{list.map(place=><PlaceTile key={place.key} place={place}/>)}
    </div>
    {!saved&&!filter&&!group&&(!current||current.id===last?.id)&&<GooglePlaces request={last?.id}/>}
    {searching&&!saved&&!list.length&&<LoadingState>正在查找旅行地点</LoadingState>}
    {visible.length>shown&&<button type="button" className="qds-more qds-action" onClick={()=>{firstNew.current=shown;more(shown+6)}}>再看 {Math.min(visible.length-shown,6)} 处<Icon name="chevron-down" size={14}/></button>}
    {!list.length&&(saved||!searching)&&<div className="qds-empty">
      {saved?<Mark name="saved" size={23}/>:<Icon name="map" size={26}/>}
      <h3>{active.length||!saved&&current?'没找到匹配的地点':saved?'把心动的地方先存起来':'先说说你期待的体验'}</h3>
      {active.length?<button type="button" className="qds-action" onClick={()=>{reset();filterButton.current?.focus()}}>清除筛选</button>:saved?<><p>在地点库搜索，或去探索看看。点一下爱心，就能存到这里。</p>
        <button type="button" className="qr-primary-action" onClick={()=>go('explore')}>去探索</button></>:current?<p>换个关键词，或返回全部探索查看之前的地点。</p>:<p>搜索目的地，查看玩法、实景和路线，点爱心加入想去清单。</p>}</div>}
    </>}
  </section>;
}

const search=(p:StudioPlace,site:'social'|'web'|'image')=>{
  const key=encodeURIComponent((p.region+' '+(site==='social'?p.name:p.local)).trim());
  return site==='social'?'https://www.xiaohongshu.com/search_result?keyword='+key:'https://www.google.com/search?'+(site==='image'?'tbm=isch&':'')+'q='+key;
};
export function PlaceSheet({initial,close,photo}:{initial:StudioPlace;close:()=>void;photo?:string}){
  const {note,places,arrange,locate,ask,busy,plan,studio,capturePlace,pictureScope}=useStudio();
  const [stack,set]=useState<{place:StudioPlace;top:number}[]>([{place:initial,top:0}]);
  const current=stack.at(-1)!;
  const saved=catalogView(current.place,places.find(p=>p.key===current.place.key));
  const place=pictureScope?.view(saved)??saved;
  const {profile:p}=place;
  const visits=plannedVisits(plan,place.key);
  const scheduled=visits.length>0;
  const pass=scheduled?undefined:routeArrival(plan,place.key);
  const ideas=!p.localPicturesOnly&&(place.added?.lookup||!place.fromAnswer&&studio.turns.some(t=>t.id===place.turn&&!t.dialogue&&coverList(t.result??t.candidates)));
  const [fetching,setFetching]=useState(false);
  useEffect(()=>{
    const work=ideas&&openIdeaAlbum(note.id,place);
    setFetching(!!work);
    if(!work)return;
    let live=true;
    const done=()=>{if(live)setFetching(false)};
    void work.then(done,done);
    return ()=>{live=false};
  },[note.id,ideas,place.turn,p.id]);
  const cameras=scheduled?[]:relatedViewpoints(plan,places,place);
  const first=initial.key===place.key?photo:undefined;
  const {photos,guide,loading,issue,retry}=useGuide(place,p.photos.length<5||!p.address,first);
  const visit=useVisitGuide(place);
  const facts=useRef<HTMLDListElement>(null);
  const showFacts=()=>{
    facts.current?.focus({preventScroll:true});
    facts.current?.scrollIntoView({block:'start'});
  };
  const supplement=usePlannedPlace(place,scheduled&&!p.localPicturesOnly);
  const original=visit?guideAlbum(photos,visit.photos,first):photos;
  const album=!original.length&&supplement?.photo?[supplement.photo]:original;
  const [overview,showOverview]=useState<{key:string;text:string}>();
  const {lat,lon,placeId}=place.point;
  useEffect(()=>{
    if(p.localPicturesOnly||!place.added?.lookup||guide?.summary||p.intro||p.history)return;
    let active=true;
    void mapOverview(desktopHost(),place.point,place.region,!loading).then(text=>{
      if(active&&text)showOverview({key:place.key,text});
    }).catch(()=>{});
    return ()=>{active=false};
  },[place.key,place.region,lat,lon,placeId,guide?.summary,p.intro,p.history,p.localPicturesOnly,loading]);
  const excerpt=overview?.key===place.key?overview.text:undefined;
  const more=p.localPicturesOnly?[]:nearbyPlaces(place,places,stack.map(s=>s.place.key));
  const dialog=useRef<HTMLDialogElement>(null);
  const [leaving,leave]=useState(false);
  const dismiss=()=>effectsReduced()?close():leave(true);
  // ModalDialog releases focus immediately. Only the non-interactive visual
  // remains in the top layer while the native overlay transition runs.
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(!el||!leaving)return;
    const exit=el.getAnimations().find(a=>a instanceof CSSTransition&&a.transitionProperty==='opacity');
    if(!exit){close();return}
    const finish=()=>{if(dialog.current===el&&!el.open)close()};
    void exit.finished.then(finish,finish);
  },[leaving]);
  const box=useSurfaceChange<HTMLDivElement>(stack.length,'step');
  const previous=useRef(current);
  useLayoutEffect(()=>{
    const scroll=box.current;
    if(!scroll||previous.current===current)return;
    scroll.scrollTop=current.top;
    const origin=Array.from(scroll.querySelectorAll<HTMLButtonElement>('.qds-near button'))
      .find(button=>button.dataset.near===previous.current.place.key);
    (origin||dialog.current?.querySelector<HTMLButtonElement>('.qds-back'))?.focus({preventScroll:true});
    previous.current=current;
  },[current]);
  const back=()=>stack.length>1?set(prev=>prev.slice(0,-1)):dismiss();
  const service=placeService(place,plan),restaurant=service==='food'||!!supplement?.dining,hotel=service==='stay',station=/车站|站点|駅/.test(place.kind);
  const fit=placeFit(place,studio,plan);
  const map=mapCardFacts(place,plan);
  const address=(map?.address??(catalogMapHint(place)?'':p.address?.trim()))||(!place.capture?.fields.includes('address')&&guide?.address);
  const personal=visitPin(plan,place.point);
  const retail=isRetailVenue(place.kind);
  const feeTitle=restaurant?'人均参考':hotel?'住宿参考':station?'票价':retail?'消费参考':'门票与费用';
  const playTitle=map?'地图信息':restaurant?'点什么':hotel?'住在这里':station?'进站与换乘':'怎么玩';
  const proof=p.ideaProof;
  const play=map?.details??(proof===null?place.summary:p.play||place.summary);
  const article=proof&&place.sources.find(s=>s[0]===proof.source);
  const personalized=fit&&(map?.reason!==''||fit.label)&&(!visit?.reason||fit.label||proof||fit.day||p.fit?.start);
  const recommendation=<>
    {personalized&&<><h3>{visit?.reason?'与行程的关系':'推荐理由'}{fit.label&&' · '+fit.label}</h3><p>{fit.reason}</p></>}
    {play&&(!visit?.stops?.length||proof)&&<><h3>{proof&&visit?.stops?.length?'灵感玩法':playTitle}</h3><p>{play}</p></>}
  </>;
  const fallback=(key:'fee'|'hours'|'transport'|'tips'|'address',value?:string)=>
    place.capture?.fields.includes(key)?undefined:value;
  const fee=p.fee?.trim()||fallback('fee',visit?.fee);
  const hours=(map?.hours??publicHours(p))?.trim()||fallback('hours',visit?.hours||guide?.hours?.join(' · '));
  const missing=!place.capture&&!visit?'暂未核实':'';
  const rows=[['方位参考',map?.position?.text],[feeTitle,fee||(retail?'':missing)],['开放时间',hours||missing],
    ['交通',p.transport||fallback('transport',visit?.access||guide?.access)],['预约',p.booking],
    ['提醒',map?.tips||p.tips||fallback('tips',visit?.tips)]].filter(([,value])=>value?.trim());
  const checkFee=!retail&&!fee;
  const confirmVisit=visit&&!place.capture&&(checkFee||!hours);
  const showAddress=!place.capture||personal||address||place.pinLabel||place.point.placeId||lat!=null&&lon!=null;
  const mapHint=!personal&&!address&&!place.pinLabel&&catalogMapHint(place);
  return <ModalDialog aria-label={placeTitle(place)+' · 地点详情'} dialogRef={dialog} open={!leaving}
    fallbackFocus={'#qds-article [data-idea-key="'+CSS.escape(initial.key)+'"] .qds-tile-open'}
    className={'qds-modal qds-place-sheet'+(leaving?' qds-place-leaving':'')} onDismiss={back} dismissOnBackdrop>
    <header>{stack.length>1&&<button type="button" className="qds-action qds-back" onClick={back}><Icon name="chevron-left" size={16}/>返回</button>}
      <strong key={place.key}>{placeTitle(place)}</strong><Favorite key={'favorite-'+place.key} place={place}/><DialogCloseButton label="关闭详情" onClick={dismiss}/></header>
    <div className="qds-dialog-scroll" ref={box} key={place.key}>
      <Gallery intent={studio.seed} key={place.key} first={first} place={place} photos={album}
        reason={map?.reason??p.fit?.reason} loading={fetching||loading} issue={issue} retry={retry}/>
      <div className="qds-desc">
        <div className="qds-section-head">
          <span className="qds-meta">{[place.region,place.kind,place.capture?.title?place.name:place.local!==place.name?place.local:''].filter(Boolean).join(' · ')}</span>
          {places.some(item=>item.key===place.key)&&<button type="button" className="qds-text qds-edit-venue" onClick={()=>capturePlace({place:saved})}>
            <Icon name="pencil" size={14}/>{place.capture?'编辑资料':'补资料'}</button>}
        </div>
        <PlaceTime place={place} date={scheduled?travelDay(plan?.schedule?.startDate,visits[0].day):''} full/>
        {place.capture&&<div className="qds-captured-source">
          <span><Icon name="check" size={14}/>我的补充 · 仅本次旅行</span>
          {place.capture.url&&<a target="_blank" rel="noreferrer" href={place.capture.url}>{new URL(place.capture.url).hostname} <Icon name="external" size={12}/></a>}
        </div>}
        {showAddress&&<a href={pointUrl(personal||place.point)} target="_blank" rel="noreferrer" className="qds-address"><Icon name={placeIcon(place.point.kind||place.kind,place.name)} size={15}/>{mapHint||[personal&&'我的坐标',address,place.pinLabel&&'定位点 · '+place.pinLabel].filter(Boolean).join('　')||'在 Google 地图查看位置'}<Icon name="external" size={12}/></a>}
        {visits.map(v=><div className="qds-place-memo" key={v.item.id}>
          <button type="button" className="qds-text" onClick={()=>arrange(v.item,v.day)}>
            <Icon name="calendar" size={14}/>第 {v.day+1} 天　{v.item.visitTime?.start}<Icon name="chevron-right" size={12}/>
          </button><StopNote item={v.item}/>
        </div>)}
        {cameras.map(v=><button key={v.item.id} type="button" className="qds-action" onClick={()=>arrange(v.item,v.day)}>
          <Icon name="calendar" size={15}/>第 {v.day+1} 天 · {cameras.length>1&&v.item.visitTime?.start&&v.item.visitTime.start+' '}{v.item.title} <Icon name="chevron-right" size={14}/>
        </button>)}
        {visit?<VisitGuide guide={visit} onFacts={showFacts}>{recommendation}</VisitGuide>:recommendation}
        {p.streetScene&&!p.localPicturesOnly&&!personal&&!place.capture&&<StreetScene key={p.streetScene.page} scene={p.streetScene}/>}
        {restaurant&&<DiningEvidence key={place.key} place={place} entry={supplement?.dining}/>}
        {proof&&article&&<details className="qds-sources">
          <summary>{proof.matched?'玩法依据 · 已对照原文':'玩法依据 · 原文待复核'}</summary>
          <p>{proof.quote}</p>
          <a href={article[2]} target="_blank" rel="noreferrer">{article[1]} ↗</a>
        </details>}
        {p.season&&<p><b>最佳时节　</b>{p.season}</p>}
        {!p.intro&&!p.history&&!guide?.summary&&!excerpt&&<VisitIntro intro={supplement?.intro}/>}
        {(p.intro||p.history||guide?.summary||excerpt)&&<><h3>{p.history?'简介与由来':'关于这里'}</h3>
          <p>{p.intro||guide?.summary||excerpt}</p>{p.history&&<p>{p.history}</p>}
          {!p.intro&&!p.history&&<a className="qds-meta" target="_blank" rel="noreferrer" href={guide?.summary&&guide.summarySource||pointUrl(place.point)}>
            {guide?.summary&&guide.summaryProvider||'Google 地图'} ↗</a>}</>}
        {(rows.length>0||confirmVisit)&&<dl ref={facts} className={visit?'qds-atlas-guide-facts':undefined} tabIndex={visit?-1:undefined}>
          {rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          {confirmVisit&&<div><dt>行前确认</dt><dd>{checkFee&&!hours?'票价和开放时间':checkFee?'门票与费用':'开放时间'}待核实。可用下方“查开放时间与费用”核对出行当天的信息。</dd></div>}
        </dl>}
        {visit&&<GuideReferences guide={visit}/>}
        <div className="qds-actions qds-links">
          <a href={search(place,'social')} target="_blank" rel="noreferrer">小红书照片 <Icon name="external" size={11}/></a>
          <a href={search(place,'image')} target="_blank" rel="noreferrer">Google 图片 <Icon name="external" size={11}/></a>
          <button type="button" disabled={busy} onClick={()=>{close();ask('consult','请查 '+place.region+' '+(place.local||place.name)+' 的开放时间、费用和预约条件，注明出处。',undefined,{operation:{kind:'facts',placeOnly:true}})}}>查开放时间与费用</button>
          <button type="button" disabled={busy} onClick={()=>{close();ask('consult','请进一步核对 '+place.region+' '+(place.local||place.name)+' 的游玩和预约细节、官网开放时间与费用。沿用原地点的当地名称、地区、地址与机位，补充 5 至 8 张不同角度的实景照片，优先找对应季节的观光协会和运营方相册，注明出处和拍摄时间。',undefined,{operation:{kind:'photos',placeOnly:true}})}}>补查资料与实景</button>
          {p.links.map(([title,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{title} ↗</a>)}
        </div>
        {place.sources.length>0&&<details className="qds-sources"><summary>{place.sources.length+(map?.position?1:0)} 个来源 · {p.catalogAt?'地点库收录于 ':''}{new Date(p.catalogAt||place.at).toLocaleDateString('zh-CN')}</summary>
          {place.sources.map(([id,name,url])=><a key={url+id} target="_blank" rel="noreferrer" href={url}>{name||new URL(url).hostname} ↗</a>)}
          {map?.position&&<a target="_blank" rel="noreferrer" href={map.position.url}>方位参考 · {map.position.name} ↗</a>}
        </details>}
        {more.length>0&&<><h3>可以顺路去</h3><div className="qds-near">
          {more.map(({place:q,km})=><button type="button" key={q.key} data-near={q.key} onClick={()=>{
            const top=box.current?.scrollTop||0;
            set(prev=>[...prev.slice(0,-1),{place,top},{place:q,top:0}]);
          }}><PlaceCover place={q}/>
            <b>{q.name}</b><small>直线约 {km>=1?km.toFixed(1)+' km':Math.round(km*1000)+' m'}</small></button>)}
        </div></>}
        {/* 只在末尾追加迟到的攻略，避免推走已展开的来源或顺路地点。 */}
        <VisitSupplement place={place}/>
      </div>
    </div>
    <footer><button type="button" className="qds-action" onClick={()=>{close();locate(place)}}><Icon name="map" size={16}/>地图定位</button>
      <button type="button" className="qr-primary-action" onClick={()=>arrange(placeItem(saved),pass?.day??fit?.day,undefined,undefined,saved.added&&!scheduled?saved:undefined)}><Icon name={scheduled?'pencil':'plus'} size={16}/>{scheduled?'调整安排':pass?'添加停留':cameras.length?'另排一次':'安排到哪天'}</button></footer>
  </ModalDialog>;
}

export function Inspiration({memory}:{memory:{key?:string;term?:string;suggestion?:string}}){
  const {note,studio,result,places:all,open,notify,ask,busy,addMaterial,jobs}=useStudio();
  const places=useMemo(()=>discoveryOrder(all,studio.seed),[all,studio.seed]);
  // New batches can reorder the grid while a map or image search is open.
  // Keep the suggested subject stable without narrowing an all-places request.
  const initial=places.find(p=>p.key===memory.suggestion)||subjectCover(places,studio.seed)?.place||places[0];
  useLayoutEffect(()=>{if(initial)memory.suggestion=initial.key},[memory,initial?.key]);
  const defaultTerm=initial?inspirationQuery(initial,studio.seed):result?.shape.area||'';
  const [entry,searchFor]=useState(memory.term),[key,pick]=useState(memory.key);
  const gallery=useSurfaceChange<HTMLDivElement>(key||'','page');
  const focus=places.find(p=>p.key===key);
  const term=entry??defaultTerm;
  const request=itineraryAlbums(note.projectTripPlan,studio,places,focus,entry);
  const finding=findingAlbums(studio,jobs,places,request.question);
  useLayoutEffect(()=>{memory.key=key;memory.term=entry},[memory,key,entry]);
  const q=encodeURIComponent(term.trim());
  const map=focus?pointUrl(focus.point):entry===undefined&&initial?pointUrl(initial.point):'https://www.google.com/maps/search/?api=1&query='+q;
  const shots=(focus?[focus]:places).flatMap(p=>p.profile.photos.map((photo,i)=>({photo,p,i}))).sort((a,b)=>a.i-b.i);
  const refs=[...new Map(studio.turns.flatMap(t=>t.result?.shape.sources.map(([,name,url])=>[url,name] as const)||[])).entries()];
  return <section className="qds-pad qds-ideas">
    <div className="qds-heading"><h2>旅行灵感</h2><button type="button" className="qr-primary-action" onClick={addMaterial}><Icon name="plus" size={14}/>存灵感</button></div>
    <div className="qds-lookup">
      <label><Icon name="search" size={17}/><input aria-label="搜索照片或游记" value={term} onChange={e=>{pick(undefined);searchFor(e.target.value)}} placeholder="搜地点、机位或玩法"/></label>
      <div className="qds-actions">
        <PrivateMaterials initial={entry??focus?.name??''}/>
        <a target="_blank" rel="noreferrer" href={'https://www.xiaohongshu.com/search_result?keyword='+q}><Mark name="guide" size={14}/>小红书 <Icon name="external" size={11}/></a>
        <a target="_blank" rel="noreferrer" href={'https://www.google.com/search?tbm=isch&q='+q}><Icon name="picture" size={15}/>Google 图片 <Icon name="external" size={11}/></a>
        <a target="_blank" rel="noreferrer" href={'https://www.google.com/search?tbm=vid&q='+q}>视频 <Icon name="external" size={11}/></a>
        <a target="_blank" rel="noreferrer" href={map}><Icon name="map-pin" size={14}/>地图 <Icon name="external" size={11}/></a>
      </div>
    </div>
    <div className="qds-pills qds-topics" role="group" aria-label="按地点查看实景">
      <TravelDates active={JSON.stringify([key,places.map(p=>p.key)])} paging={['查看前面的地点','查看后面的地点']}>
      {focus&&<button type="button" onClick={()=>{pick(undefined);searchFor(undefined)}}>全部实景</button>}
      {places.map(p=><button key={p.key} type="button" aria-pressed={p.key===key}
        onClick={()=>{const clear=p.key===key;pick(clear?undefined:p.key);searchFor(clear?undefined:inspirationQuery(p,studio.seed))}}><Icon name={placeIcon(p.point.kind||p.kind,p.name)} size={15}/>{p.name}</button>)}
      </TravelDates>
    </div>
    <h3>我的灵感</h3>
    {!studio.clips.length&&<div className="qds-empty"><Mark name="guide" size={20}/><b>记下喜欢的拍摄角度，或存一条路线</b>
      <p>把链接或文字留在这里，排日程时一起参考。</p>
      <button className="qds-btn" type="button" onClick={addMaterial}>添加第一条</button></div>}
    {studio.clips.map(c=>{
      const {heading,host,detail}=materialLabel(c);
      return <div className="qds-clip" key={c.id}>
      <div className="qds-clip-copy">
        {c.url?<a target="_blank" rel="noreferrer" href={c.url}>{heading} ↗</a>:<strong>{heading}</strong>}
        {host&&host!==heading&&<small>{host}</small>}
        {detail&&(detail.length>90?<details><summary>查看说明</summary>{detail}</details>:<p>{detail}</p>)}
      </div>
      <button type="button" disabled={busy} className="qds-action" onClick={()=>ask('explore','参考这条灵感，找到实际可以到访的地点，查实景和怎么去。'+c.body+' '+c.url)}>查地点</button>
      <button type="button" aria-label="移除这条灵感" onClick={()=>void editStudio(note.id,(_,s)=>{s.clips=s.clips.filter(v=>v.id!==c.id)}).catch(e=>notify(message(e),true))}><Icon name="close" size={14}/></button>
    </div>})}
    {refs.length>0&&<details className="qds-sources qds-refs"><summary>规划时用过的资料 · {refs.length}</summary>{refs.map(([url,name])=>
      <a key={url} href={url} rel="noreferrer" target="_blank">{name} ↗</a>)}</details>}
    <AlbumReview/>
    <div className="qds-section-head"><h3>{focus?focus.name+' · '+shots.length+' 张实景':'地点实景'}</h3>
      <button className="qds-action" disabled={busy||finding} type="button" onClick={()=>ask('explore',request.question)}>{finding?'正在查找实景':request.label} <Icon name="arrow-right" size={13}/></button>
    </div>
    {shots.length>0&&<div className="qds-grid qds-inspiration" ref={gallery}>{shots.map(({p,photo})=>
      <button type="button" key={p.key+photo.url} onClick={()=>open(p,photo.url)}><span className="qds-visual"><Picture wait photos={[photo]} alt={photo.caption}/></span><b>{p.name}</b>{sceneHint(photo,studio.seed)&&<span className="qds-meta">{sceneHint(photo,studio.seed)}</span>}</button>)}</div>}
  </section>;
}
