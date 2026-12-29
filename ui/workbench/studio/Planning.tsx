import {routeQuery} from '../../../desktop/app/travel-query.mjs';
import {SavedTime} from './TimeRail';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {recommendedPlaces} from '../../../src/data/tripBookings';
import {dayHeading} from '../../../src/data/travelStudio';
import {publishGuide,canSync} from '../../../src/data/studioStore';
import {nextProposal,tripBrief,tripDateChange} from '../../../src/data/tripBrief';
import {orderedIdeas} from '../../../src/data/placePreview';
import {useStudio,message} from './context';
import {PlaceTile} from './Explore';
import {centerNewRow,MoreIdeas,IdeaText} from './IdeaBatch';
import {dropText} from './PlaceCapture';
import {droppedPictures} from './CapturePhotos';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {Mark} from './StudioTools';
import {tripChecks} from '../../../src/data/studioConnections';

import {TripOriginals} from './TripOriginals';
import {ProjectReferenceButton} from './TripProjectPicker';
import {TripFeedback} from './TripUpdate';
import {SuggestRoute} from './SuggestRoute';
import {unappliedOutline} from '../../../src/data/tripOutline';
import {TripOutline} from './TripOutline';
import {TripFinder} from './TripFinder';
export function Proposal(){
  const {studio,preview}=useStudio();
  const turn=nextProposal(studio);
  const proposal=turn?.result;
  // Live drafts and partial previews belong to chat. The itinerary only
  // offers a review action when a complete proposal still needs a decision.
  if(!turn||!proposal)return null;
  return <button type="button" className="qds-proposal" onClick={()=>preview(turn)}>
    <Mark name="spark"/><span>查看 {proposal.shape.days.length} 天行程建议</span>
    <small>待你选择</small><Icon name="chevron-right" size={14}/>
  </button>;
}

export function Ideas(){
  const {places,studio,plan,go,brief,ask,busy,job,jobs,mapPlaces,capturePlace}=useStudio();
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
      const text=event.clipboardData.getData('text/plain').trim();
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
  const saved=places.filter(p=>studio.favorites.includes(p.key));
  // A new card must be visible even if six places were already saved.
  const top=created&&saved.find(p=>p.key===created.key);
  const visible=[...top?[top]:[],...saved.filter(p=>p!==top&&p.capture).reverse(),...saved.filter(p=>p!==top&&!p.capture)];
  const {batch,latest:round}=recommendedPlaces(studio,places);
  const fresh=plan?.days.some(d=>d.items.length)&&round&&!round.expansion&&
    studio.turns.indexOf(round)>studio.turns.findIndex(t=>t.id===studio.activePlanId)?batch.filter(p=>!studio.favorites.includes(p.key)):[];
  const outline=unappliedOutline(studio,plan);
  const more=orderedIdeas(studio,places).filter(p=>!studio.favorites.includes(p.key)&&!fresh.includes(p)&&
    !(outline&&outline.places.some(item=>item.key===p.key)));
  const route=routeQuery(studio.seed);
  const title=setup.destination||'我的旅行';
  const scheduled=plan?.days.some(d=>d.items.length);
  const idea=studio.seed.replace(/^我?(想去|打算去|想逛逛|准备去|计划去)\s*/u,'').replace(/[。！!？?]+$/u,'').trim();
  const original=change||idea!==title&&idea!==title+'玩';
  const latest=studio.turns.at(-1);
  const ideas=latest?.mode==='ideas'&&latest.id===job?.id;
  const supplements=jobs?.filter(j=>j.background&&!j.cancelled&&!j.progress.planning&&
    !studio.turns.some(t=>t.id===j.id&&t.dialogue));
  return <section className="qds-pad qds-ideas" ref={panel}
    onDragOver={e=>{
      if(e.dataTransfer.types.some(type=>['text/plain','text/uri-list','Files'].includes(type)))e.preventDefault();
    }}
    onDrop={e=>{
      if(e.defaultPrevented||(e.target as Element).closest('input,textarea,[contenteditable]'))return;
      const files=droppedPictures(e.dataTransfer.files);
      const text=dropText(e);
      if(files.length||text){e.preventDefault();capturePlace({text,files,saved:reveal})}
    }}>
    <div className="qds-heading qds-trip-start">
      <div><h2>{title}</h2>
        <div className="qds-pref"><button type="button" onClick={brief} title="修改条件" aria-label="修改条件"><Icon name="calendar" size={14}/>
          {[setup.when,setup.days&&!setup.when?.includes(setup.days+' 天')?setup.days+' 天':'',setup.companions].filter(Boolean).join(' · ')||'添加日期与同行人'}
          <Icon name="chevron-down" size={12}/></button>
          <ProjectReferenceButton inline/>
        </div>
      </div>
      <div className="qds-actions qds-idea-actions">
        <div className="qds-idea-collect">
          <button type="button" className="qds-action qds-create-place" aria-haspopup="dialog"
            title="粘贴链接、拖入照片或手动填写" onClick={()=>capturePlace({saved:reveal})}>
            <Icon name="plus" size={16}/>建地点</button>
          {!!places.length&&!outline&&<MoreIdeas inHeader/>}
        </div>
        {outline?null:scheduled?<button type="button" className="qr-primary-action" onClick={()=>go('schedule')}>查看行程<Icon name="arrow-right" size={14}/></button>:
          !places.length?!busy&&<button type="button" className="qr-primary-action" onClick={()=>ask('ideas','结合刚才的讨论，推荐适合我的地点和体验。',undefined,{updateView:'ideas'})}><Icon name="map-pin" size={14}/>找好玩的地方</button>:
          !nextProposal(studio)&&<SuggestRoute primary/>}
      </div>
    </div>
    <TripFinder/>
    {!!saved.length&&<SavedTime places={saved}/>}
    {outline&&<TripOutline key={outline.id} route={outline}/>}
    {original&&!outline&&(!route||change)&&<div className="qds-intent">
      {change&&<div className="qds-intent-revision">
        <span>最初想法</span><span><Icon name="calendar" size={14}/>已调整
          <del>{change.before}</del><Icon name="arrow-right" size={13}/><strong>{change.after}</strong></span>
      </div>}
      {studio.seed.length>140?<details><summary>最初想法</summary><p>{studio.seed}</p></details>:<p>{studio.seed}</p>}
    </div>}
    <TripFeedback view="ideas"/>
    {busy&&!ideas&&!latest?.dialogue&&!latest?.updateView&&!job?.progress.planning&&<div className="qds-gather" role="status"><span aria-hidden="true"/>
      {latest?.mode==='plan'?'正在核对已选地点和旅行条件…':
        latest?.candidates?'可以先选想去的地点，实景图会陆续补齐。':'正在核对资料与地点…'}</div>}
    <Proposal/>
    <TripOriginals compact/>
    {!!fresh.length&&<section aria-label="最新推荐">
      <div className="qds-heading"><h3>这次推荐 · {fresh.length}</h3>
        <button className="qds-text" type="button" onClick={()=>mapPlaces(batch)}><Icon name="map" size={15}/>在地图上看</button>
      </div>
      <div className="qds-grid">{fresh.map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </section>}
    {!!saved.length&&<>
      <div className="qds-heading"><h3>想去</h3>
        <div className="qds-actions">
          {!scheduled&&!outline&&<button type="button" className="qds-action" onClick={()=>go('schedule')}><Icon name="list-bullets" size={14}/>去排行程 · {saved.length}</button>}
          <button className="qds-text" type="button" onClick={()=>go('saved')}>查看全部<Icon name="chevron-right" size={13}/></button>
        </div>
      </div>
      <div className="qds-grid">{visible.slice(0,6).map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </>}
    {!!more.length&&<>
      <div className="qds-heading"><h3>探索地点</h3>
        <button type="button" className="qds-text" onClick={()=>go('explore')}>查看全部 {places.length} 处<Icon name="chevron-right" size={13}/></button>
      </div>
      <div className="qds-grid">{more.map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </>}
    {ideas&&<>{!latest?.dialogue&&!latest?.updateView&&<div className="qds-gather" role="status"><span aria-hidden="true"/>
      {job?.progress.text||'正在推荐地点和玩法…'}</div>}<IdeaText/></>}
    {!busy&&!!supplements?.length&&<div className="qds-gather" role="status">
      <span aria-hidden="true"/>{supplements.some(j=>!j.progress.coversReady)?
        '正在找封面和资料，可以先收藏或排行程。':'正在核对地点资料。点开卡片可查看更多照片。'}
    </div>}
    {studio.pendingCards?.map((card,i)=><ResultMarkdown documentBody text={card} key={i}/>)}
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
