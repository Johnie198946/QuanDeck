import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {newTripItem} from '../../../src/data/tripPlan';
import {dayHeading,travelDay} from '../../../src/data/travelStudio';
import {confirmBooking,publishGuide,canSync} from '../../../src/data/studioStore';
import {nextProposal,tripBrief,tripDateChange} from '../../../src/data/tripBrief';
import {orderedIdeas} from '../../../src/data/placePreview';
import {visitWindow} from '../../../src/data/maps/studioRoute';
import {useStudio,message} from './context';
import {PlanProgress} from './PlanProgress';
import {FlightReplies} from './StudioChat';
import {hasStudioFlights} from '../../../src/data/studioFlights';
import {PlaceTile} from './Explore';
import {MoreIdeas,IdeaText} from './IdeaBatch';
import {iconFor} from './Schedule';
import {Mark} from './StudioTools';
import {tripChecks} from '../../../src/data/studioConnections';

import {SuggestRoute} from './SuggestRoute';
export function Proposal(){
  const {studio,preview,jobs}=useStudio();
  const latest=[...studio.turns].reverse().find(t=>t.mode==='plan'&&!t.applied&&!t.stopped&&!t.dismissed);
  const current=jobs?.find(j=>j.id===latest?.id&&!j.cancelled&&j.progress.planning);
  const turn=nextProposal(studio);
  const proposal=turn?.result;
  const partial=proposal?.planning&&proposal.shape.days.length<proposal.planning.total;
  return <>
    {current&&<PlanProgress progress={current.progress} saved={latest?.candidates}/>}
    {turn&&proposal&&(!current||turn.id===latest?.id)&&<button type="button" className="qds-proposal" onClick={()=>preview(turn)}>
      <Mark name="spark"/><span>查看 {proposal.shape.days.length} 天行程建议</span>
      <small>{partial?'草稿':current?'可先采用':'待你选择'}</small><Icon name="chevron-right" size={14}/>
    </button>}
  </>;
}

export function Ideas(){
  const {places,studio,plan,go,brief,ask,busy,addMaterial,preview,job,jobs}=useStudio();
  const suggested=nextProposal(studio);
  const setup=tripBrief(studio,plan);
  const change=studio.trip&&tripDateChange(studio.seed,setup);
  const saved=places.filter(p=>studio.favorites.includes(p.key));
  const more=orderedIdeas(studio,places).filter(p=>!studio.favorites.includes(p.key));
  const hasPlan=plan?.days.some(d=>d.items.length);
  const title=setup.destination||'我的旅行';
  const latest=studio.turns.at(-1);
  const ideas=latest?.mode==='ideas'&&latest.id===job?.id;
  return <section className="qds-pad qds-ideas">
    <div className="qds-heading"><h2>{title}</h2>
      <button className="qds-action" type="button" onClick={brief}><Icon name="pencil" size={14}/>修改条件</button>
    </div>
    <div className="qds-pref">
      <button type="button" onClick={brief}><Icon name="calendar" size={15}/>{setup.when||'日期待定'}{setup.days&&!setup.when?.includes(setup.days+' 天')?' · '+setup.days+' 天':''}</button>
      <button type="button" onClick={brief}><Icon name="user" size={15}/>{setup.companions||'添加同行人'}</button>
    </div>
    <div className="qds-intent">
      {change&&<div className="qds-intent-revision">
        <span>最初想法</span><span><Icon name="calendar" size={14}/>已调整
          <del>{change.before}</del><Icon name="arrow-right" size={13}/><strong>{change.after}</strong></span>
      </div>}
      <p>{studio.seed}</p>
      <div className="qds-actions">
        {!places.length&&<button type="button" className="qr-primary-action" disabled={busy} onClick={()=>ask('ideas','结合我的想法推荐 3 处地点，每处一句玩法。')}><Icon name="map-pin" size={14}/>找好玩的地方</button>}
        {!!saved.length&&<button type="button" className="qr-primary-action" onClick={()=>go('schedule')}><Icon name="list-bullets" size={14}/>去排行程 · {saved.length}</button>}
        <button type="button" className="qds-action" onClick={()=>go('inspire')}><Icon name="picture" size={14}/>找灵感</button>
        <button type="button" className="qds-action" onClick={addMaterial}><Icon name="attachment" size={14}/>加素材</button>
      </div>
    </div>
    {busy&&!ideas&&!job?.progress.planning&&<div className="qds-gather" role="status"><span aria-hidden="true"/>
      {latest?.mode==='plan'?'正在核对已选地点和旅行条件…':
        latest?.candidates?'可以先选想去的地点，实景图会陆续补齐。':'正在核对资料与地点…'}</div>}
    <Proposal/>
    {saved.length>0&&<>
      <div className="qds-heading"><h3>想去 · {saved.length}</h3>
        <button className="qds-text" type="button" onClick={()=>go('saved')}>查看全部<Icon name="chevron-right" size={13}/></button>
      </div>
      <div className="qds-grid">{saved.slice(0,6).map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </>}
    {!!more.length&&<>
      <div className="qds-heading"><h3>探索地点</h3>
        <button type="button" className="qds-text" onClick={()=>go('explore')}>查看全部 {places.length} 处<Icon name="chevron-right" size={13}/></button>
      </div>
      <div className="qds-grid">{more.map(p=><PlaceTile key={p.key} place={p}/>)}</div>
    </>}
    {ideas&&<><div className="qds-gather" role="status"><span aria-hidden="true"/>
      {job?.progress.text||'正在推荐地点和玩法…'}</div><IdeaText/></>}
    {!!places.length&&<MoreIdeas/>}
    {!busy&&jobs?.some(j=>j.background&&!j.cancelled&&!j.progress.planning)&&<div className="qds-gather" role="status">
      <span aria-hidden="true"/>{jobs.some(j=>j.background&&!j.cancelled&&!j.progress.planning&&!j.progress.coversReady)?
        '正在找封面和资料，可以先收藏或排行程。':'正在核对地点资料。点开卡片可查看更多照片。'}
    </div>}
    {studio.pendingCards?.map((card,i)=><ResultMarkdown documentBody text={card} key={i}/>)}
    <div className="qds-arrange-choice">
      <div><strong>{hasPlan?'接着排日程':'想怎么安排这趟旅行？'}</strong>
        <p className="qds-meta">{!hasPlan||!plan?saved.length?'打开行程，把想去的地点拖到对应日期。':'选好想去的地点后，可以自己排，也可以请 Agent 建议。':plan.days.length+' 天 · '+plan.days.reduce((n,d)=>n+d.items.length,0)+' 项安排'}</p>
      </div>
      <div className="qds-actions">
        <button type="button" className="qds-action" onClick={()=>go('schedule')}>{plan?'查看行程':'自己排'}</button>
        {suggested?<button type="button" className="qr-primary-action" onClick={()=>preview(suggested)}>查看行程建议</button>:
          <SuggestRoute/>}
      </div>
    </div>
  </section>;
}

export function Bookings(){
  const {note,studio,plan,go,arrange,notify}=useStudio();
  const [working,save]=useState(false);
  const flights=studio.turns.flatMap(t=>t.result&&hasStudioFlights(t.result.shape)?[t.result]:[]).reverse();
  const rows=plan?.days.flatMap((d,i)=>d.items.filter(t=>t.confirmedBooking||t.flight||t.category==='stay'||t.category==='food'||
    t.journey&&['flight','train','bus','boat'].includes(t.journey.mode)||/预订|酒店|旅馆|旅店|预约|住宿/.test(t.title)).map(t=>({i,t})))||[];
  async function toggle(id:string,value:boolean){
    if(working)return;
    save(true);
    try{await confirmBooking(note,id,value);notify(value?'这项预订已标记，重排时会保留时间':'已取消本地标记')}
    catch(e){notify(message(e),true)}finally{save(false)}
  }
  return <section className="qds-pad qds-bookings">
    <div className="qds-heading"><h2>预订</h2>
      <button type="button" className="qds-action" onClick={()=>arrange({...newTripItem(),category:'stay'})}><Icon name="plus" size={14}/>登记住宿</button>
    </div>
    <p className="qds-meta">在这里记录已订的行程。标记只用于规划，不会下单或取消订单。</p>
    {!rows.length&&<div className="qds-empty"><h3>还没有需要确认的安排</h3><button type="button" className="qds-action" onClick={()=>go('schedule')}>去排行程</button></div>}
    {rows.map(({i,t})=><div className="qds-booking" key={t.id}>
      <button type="button" onClick={()=>arrange(t,i)}><Icon name={iconFor(t)} size={19}/>
        <span><small>{travelDay(plan?.schedule?.startDate,i)||'第 '+(i+1)+' 天'}　{visitWindow(t)}</small>
          <b>{t.title}</b>{t.journey?.fare&&<small>{t.journey.fare}</small>}</span></button>
      <button type="button" disabled={working} aria-pressed={!!t.confirmedBooking} className="qds-action" onClick={()=>void toggle(t.id,!t.confirmedBooking)}>
        {t.confirmedBooking?<><Icon name="check" size={13}/>已确认</>:'标记已订'}</button>
    </div>)}
    <div className="qds-heading"><h3>交通与航班</h3><button type="button" className="qds-text" onClick={()=>go('traffic')}>核对交通<Icon name="chevron-right" size={13}/></button></div>
    {flights.map(r=><FlightReplies key={r.requestId} result={r}/>)}
    {!flights.length&&<p className="qds-meta">在对话中说出出发地、目的地和日期，这里会收集查到的航班。</p>}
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
