import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {pendingAlbums,attachAlbums} from '../../../src/data/planAlbums';
import {InlineAiStatus} from '../../../src/components/ui/ai/InlineAiStatus';
import {albumVenue,itineraryAlbums,findingAlbums} from '../../../src/data/inspirationRequest';
import {reviewAlbumTargets} from '../../../src/data/reviewAlbumTargets';
import {reviewRows} from '../../../src/data/checkedSegments';
import {replaceRide,setStudioPlan} from '../../../src/data/studioStore';
import {planResult,pointUrl} from '../../../src/data/travelStudio';
import {Picture} from './Pictures';
import {useStudio,message} from './context';
import './plan-review.css';

export function AlbumReview({suggest=false}:{suggest?:boolean}){
  const {studio,note,plan,places,busy,ask,notify,jobs}=useStudio();
  const rows=useMemo(()=>pendingAlbums(plan,studio,places),[plan,studio,places]);
  const [chosen,choose]=useState<string[]|null>(null);
  const [saving,save]=useState(false),[error,report]=useState('');
  if(!rows.length){
    if(!suggest||!plan?.days.length||!studio.activePlanId)return null;
    const stops=new Set(plan.days.flatMap(d=>d.items.flatMap(t=>
      t.journey?.mode==='visit'&&t.journey.placeKey?[t.journey.placeKey]:[])));
    const missing=places.filter(p=>albumVenue(p)&&stops.has(p.key)&&!p.profile.photos.length);
    const base=planResult(studio);
    const count=missing.length+(base?.planning?reviewAlbumTargets(plan,base).size:0);
    if(!count)return null;
    const request=itineraryAlbums(plan,studio,missing);
    if(findingAlbums(studio,jobs,missing,request.question))return <InlineAiStatus state="researching" label="正在查找行程实景"/>;
    return <div className="qds-review-strip"><button type="button" disabled={busy}
      onClick={()=>ask('explore',request.question)}>
      <Icon name="picture" size={16}/><span>行程中有 {count} 处尚未保存实景照片</span>
      <b>{request.label}</b><Icon name="chevron-right" size={14}/></button></div>;
  }
  const close=()=>{if(!saving){choose(null);report('')}};
  const active=rows.filter(row=>chosen?.includes(row.token));
  const submit=async()=>{
    if(saving||!chosen||!active.length||busy)return;
    save(true);
    try{
      await setStudioPlan(note,(current,s)=>{attachAlbums(current,s,chosen)});
      choose(null);
      notify('已同步 '+active.length+' 处实景和地点。原时段与费用保留。');
    }catch(e){report(message(e))}finally{save(false)}
  };
  return <div className="qds-review-strip">
    <button type="button" onClick={()=>{report('');choose(rows.filter(r=>r.verified).map(r=>r.token))}}>
      <Icon name="picture" size={16}/><span>找到了 {rows.length} 处同名地点的实景</span>
      <b>核对并同步</b><Icon name="chevron-right" size={14}/>
    </button>
    {chosen&&<ModalDialog className="qds-modal qds-plan-review" aria-label="同步行程实景" onDismiss={close} dismissOnBackdrop>
      <header><strong>同步行程实景</strong><DialogCloseButton onClick={close} label="关闭实景核对"/></header>
      <div className="qds-dialog-scroll">
        <p>选择要更新的地点。行程、地图和手册会同步照片与地点，列车班次和轨道保持不变。</p>
        <div className="qds-album-check">
          <button className="qds-text" type="button" disabled={saving} onClick={()=>choose(
            active.length===rows.length?[]:rows.map(r=>r.token))}>{active.length===rows.length?'取消全选':'全选'}</button>
          <span>已选 {active.length} / {rows.length}</span>
        </div>
        {rows.map(({day,token,prior,next,verified,photosOnly})=><div className="qds-album-pair" key={token}>
          <label>
            <input type="checkbox" disabled={saving} checked={chosen.includes(token)}
              onChange={e=>choose(e.target.checked?[...chosen,token]:chosen.filter(k=>k!==token))}/>
            <span className="qds-album-thumb"><Picture alt={next.name} photos={next.profile.photos}/></span>
            <span><small>第 {day+1} 天 · {next.profile.photos.length} 张实景</small>
              <strong>{prior.name===next.name?next.name:prior.name+' → '+next.name}</strong>
              {photosOnly?<small>只同步实景，保留交通站点和路线</small>:verified?<small>地址和原页一致</small>:<small>原地点 · {prior.profile.address||prior.point.address||prior.name}</small>}
            </span>
          </label>
          <div><a href={pointUrl(next.point)} target="_blank" rel="noreferrer"><Icon name={placeIcon(next.point.kind||next.kind,next.name)} size={14}/>
            {next.profile.address||next.region+' '+next.local} ↗</a>
            <a target="_blank" rel="noreferrer" href={next.profile.photos.find(v=>v.page.startsWith('https://'))?.page}>照片出处 ↗</a>
          </div>
        </div>)}
        <p>保留原时间和费用。位置有变动时请核对步行时长。</p>
        {error&&<p role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="qds-action" disabled={saving} onClick={close}>稍后处理</button>
        <button type="button" className="qr-primary-action" onClick={()=>void submit()}
          disabled={busy||!active.length||saving||active.length!==chosen.length}>同步 {active.length} 处</button></footer>
    </ModalDialog>}
  </div>;
}

export function RouteReview(){
  const {studio,note,plan,arrange,chooseLeg,notify,selectDay,foldDay}=useStudio();
  const [opened,show]=useState(false),[saving,save]=useState(false),[error,report]=useState('');
  const result=planResult(studio);
  const rows=useMemo(()=>plan&&result?reviewRows(plan,result):[],[plan,result]);
  if(!rows.length)return null;
  const close=()=>{if(!saving){show(false);report('')}};
  const jump=(i:number,id:string)=>{
    close();selectDay(i);foldDay('schedule/'+id,false);
    requestAnimationFrame(()=>document.getElementById('qds-agenda-'+id)?.scrollIntoView({block:'start'}));
  };
  const accept=async(id:string,i:number,start:string,end:string)=>{
    if(saving)return;
    save(true);
    try{
      await replaceRide(note,id,i,start,end);
      show(false);report('');selectDay(i);
      notify('已改乘 '+start+' 的班次。可撤销这次调整。');
    }catch(e){report(message(e))}finally{save(false)}
  };
  return <div className="qds-review-strip">
    <button type="button" onClick={()=>show(true)}>
      <Icon name="ride-rail" size={16}/><span>复核后有 {rows.length} 天可调整，当前安排已保留</span>
      <b>查看建议</b><Icon name="chevron-right" size={14}/></button>
    {opened&&<ModalDialog className="qds-modal qds-plan-review" aria-label="复核建议" onDismiss={close} dismissOnBackdrop>
      <header><strong>复核建议</strong><DialogCloseButton onClick={close} label="关闭建议"/></header>
      <div className="qds-dialog-scroll">
        <p>按你当前的日程对照。改乘前会再检查前后衔接，每次只修改你选的一段。</p>
        {rows.map(({i,day,changes})=><section className="qds-check-day" key={day.id}>
          <button type="button" className="qds-text" disabled={saving} onClick={()=>jump(i,day.id)}>
            第 {i+1} 天 · {day.title||'查看当天安排'} <Icon name="chevron-right" size={14}/></button>
          {!changes.length&&<p>路线或当天的安排有变化，请对照原日程核实。</p>}
          {changes.map(({item,before,start,end,offer,why})=><div key={item.id}>
            <strong>{item.journey?.mode==='visit'?item.title:item.journey?.from+' → '+item.journey?.to}</strong>
            <span>当前 {before}</span>
            <b>建议 {start}–{end}</b>
            {offer?<a href={offer.url} target="_blank" rel="noreferrer">
              {offer.train||offer.line||'参考班次'} · {offer.fare!=null?'¥'+offer.fare.toLocaleString('en-US')+' 日元':'票价待查'} ↗</a>:
              <small>建议时段，尚未核实</small>}
            {why&&<small>{why}</small>}
            <button className="qds-action" type="button" disabled={saving} onClick={()=>{
              if(offer&&!why){void accept(item.id,i,start,end);return}
              close();
              if(item.journey?.mode==='train')chooseLeg(item.id,i);
              else arrange(item,i);
            }}>{offer&&!why?'改乘 '+start:item.journey?.mode==='train'?'看衔接':'核对安排'}</button>
          </div>)}
        </section>)}
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer><button className="qds-action" type="button" disabled={saving} onClick={close}>保留当前安排</button></footer>
    </ModalDialog>}
  </div>;
}
